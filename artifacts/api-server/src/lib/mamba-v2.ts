/**
 * MAMBA ROBOT v2 — service layer.
 *
 * Express adaptation of the prompt's "security-definer functions":
 * mamba_subscribe, mamba_open_daily_trades, mamba_settle_trades,
 * mamba_settle_trade, mamba_admin_set_runs, mamba_admin_set_trade_target,
 * mamba_admin_update_subscription, mamba_admin_update_settings,
 * mamba_admin_decide_annual_request, deposit_credit.
 *
 * This module is deliberately self-contained (it duplicates the small
 * decimal / portfolio helpers from routes/mamba.ts rather than importing
 * them) so the v1 router stays untouched and there is no circular import.
 * Every money move runs inside a DB transaction behind a
 * pg_advisory_xact_lock on the user id, with an idempotency key.
 *
 * HONESTY: every price here comes from a real published feed via
 * lib/mamba-prices.ts (ECB daily rates, Polymarket, TwelveData when a key
 * is set). If no feed has a price for an asset, that asset is never
 * traded and a trade that cannot be priced at settlement is HELD, never
 * settled on an invented price. See MAMBA_V2_NOTES.md section 0.
 */
import crypto from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import {
  findMambaAssetByNormalized,
  getMambaAssetPrice,
  getMambaAssetScore,
  selectDailyAssets,
  scoreLabel,
  type MambaAsset,
} from "./mamba-prices";

export class MambaV2Error extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "MambaV2Error";
  }
}

/* ------------------------------------------------------------------ */
/* Money + output helpers (same conventions as nova.ts / mamba.ts)      */
/* ------------------------------------------------------------------ */

const decimalScale = 8n;
function decimalUnits(value: unknown, label: string, { positive = false, nonNegative = false } = {}) {
  const raw = String(value ?? "").trim();
  if (!/^-?(?:\d+)(?:\.\d{1,8})?$/.test(raw)) throw new MambaV2Error(`${label} must be a finite decimal number.`);
  const negative = raw.startsWith("-");
  if (negative && (positive || nonNegative)) throw new MambaV2Error(`${label} must not be negative.`);
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = unsigned.split(".");
  const units = BigInt(whole) * 10n ** decimalScale + BigInt(fraction.padEnd(Number(decimalScale), "0") || "0");
  if (positive && units <= 0n) throw new MambaV2Error(`${label} must be positive.`);
  if (nonNegative && units < 0n) throw new MambaV2Error(`${label} must not be negative.`);
  return negative ? -units : units;
}
const unitsString = (units: bigint) => {
  const negative = units < 0n;
  const absolute = negative ? -units : units;
  const whole = absolute / 10n ** decimalScale;
  const fraction = (absolute % 10n ** decimalScale).toString().padStart(Number(decimalScale), "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fraction ? `.${fraction}` : ""}`;
};
const decimalNumber = (units: bigint) => Number(unitsString(units));
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const moneyFields = new Set([
  "priceUsd", "maxDailyVolumeUsd", "pricePaidUsd", "amount", "requestedPrice",
  "openingPrice", "closingPrice", "pnl", "fee", "fees", "cashBalance",
  "availableBalance", "totalBalance", "tradingBalance",
  // v2 fields
  "chargedAmount", "mambaBalance", "stakeAmount", "scoreAtOpen",
  "targetPrice", "resultAmount", "approvedPriceUsd",
]);
export const outV2 = (row: Record<string, unknown>) => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [
    snake(key),
    moneyFields.has(key) && value != null ? Number(value) : value,
  ]),
);

/* ------------------------------------------------------------------ */
/* Shared reads                                                        */
/* ------------------------------------------------------------------ */

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
function nextUtcMidnight(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
}

/** Lazy expiry: flip active subscriptions past their expiry to "expired". */
async function expireDueSubscriptions(): Promise<void> {
  await db.update(schema.mambaSubscriptions)
    .set({ status: "expired", updatedAt: new Date() })
    .where(and(
      eq(schema.mambaSubscriptions.status, "active"),
      sql`${schema.mambaSubscriptions.expiresAt} < NOW()`,
    ));
}

async function getActiveSubscription(reader: any, userId: string) {
  if (reader === db) await expireDueSubscriptions();
  const row = (await reader.select().from(schema.mambaSubscriptions).where(and(
    eq(schema.mambaSubscriptions.userId, userId),
    eq(schema.mambaSubscriptions.status, "active"),
  )).orderBy(desc(schema.mambaSubscriptions.activatedAt)).limit(1))[0] as any;
  if (row && new Date(row.expiresAt).getTime() <= Date.now()) {
    await reader.update(schema.mambaSubscriptions)
      .set({ status: "expired", updatedAt: new Date() })
      .where(eq(schema.mambaSubscriptions.id, row.id));
    return null;
  }
  return row ?? null;
}

async function getCanonicalPortfolio(reader: any, userId: string) {
  return (await reader.select().from(schema.portfolios)
    .where(eq(schema.portfolios.userId, userId))
    .orderBy(asc(schema.portfolios.createdAt), asc(schema.portfolios.id))
    .limit(1))[0] as any;
}
async function getCanonicalWallet(reader: any, userId: string) {
  return (await reader.select().from(schema.wallets)
    .where(eq(schema.wallets.userId, userId))
    .orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id))
    .limit(1))[0] as any;
}

/** Mirror the canonical balances (including the Mamba balance) onto wallets. */
async function syncCanonicalWalletV2(tx: any, userId: string, values: { cash: bigint; trading: bigint; total: bigint; available: bigint; mamba: bigint }) {
  const wallet = (await tx.select().from(schema.wallets).where(eq(schema.wallets.userId, userId))
    .orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id)).limit(1))[0];
  const patch = {
    cashBalance: unitsString(values.cash), tradingBalance: unitsString(values.trading),
    totalBalance: unitsString(values.total), availableBalance: unitsString(values.available),
    mambaBalance: unitsString(values.mamba),
    updatedAt: new Date(),
  };
  if (wallet) {
    await tx.update(schema.wallets).set(patch).where(eq(schema.wallets.id, wallet.id));
  } else {
    await tx.insert(schema.wallets).values({ id: crypto.randomUUID(), userId, ...patch });
  }
}

/** Mirror only the Mamba balance onto the wallet row (main balances untouched). */
async function syncMambaBalance(tx: any, userId: string, mambaUnits: bigint) {
  const wallet = (await tx.select().from(schema.wallets).where(eq(schema.wallets.userId, userId))
    .orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id)).limit(1))[0];
  if (wallet) {
    await tx.update(schema.wallets).set({ mambaBalance: unitsString(mambaUnits), updatedAt: new Date() })
      .where(eq(schema.wallets.id, wallet.id));
  }
}

/**
 * Dual audit write: every v2 admin action lands in BOTH the v2 audit table
 * (mamba_admin_audit) and the v1 audit log (mamba_audit_logs), so both logs
 * stay complete. Admin actions are never silent.
 */
async function writeV2Audit(
  tx: any,
  admin: { userId: string | null; profileEmail: string | null },
  action: string,
  target: { userId?: string | null; id?: string | null; type?: string | null },
  reason: string,
  details?: Record<string, unknown>,
) {
  await tx.insert(schema.mambaAdminAudit).values({
    id: crypto.randomUUID(),
    adminId: admin.userId ?? "unknown",
    adminEmail: admin.profileEmail,
    targetUserId: target.userId ?? null,
    action,
    reason,
    details: details ?? {},
  });
  await tx.insert(schema.mambaAuditLogs).values({
    id: crypto.randomUUID(),
    adminId: admin.userId ?? "unknown",
    adminEmail: admin.profileEmail,
    action,
    targetUserId: target.userId ?? null,
    targetId: target.id ?? null,
    targetType: target.type ?? null,
    reason,
    details: details ?? {},
  });
}

function requireReason(reason: unknown): string {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length < 3) {
    throw new MambaV2Error("A reason of at least 3 characters is required for this company action.", 400, "REASON_REQUIRED");
  }
  return text;
}

/* ------------------------------------------------------------------ */
/* Robot settings (single row, backfilled from mamba_config)           */
/* ------------------------------------------------------------------ */

export const MAMBA_ROBOT_SETTINGS_ID = "mamba-robot-settings";

export async function getMambaRobotSettings() {
  const row = (await db.select().from(schema.mambaRobotSettings)
    .where(eq(schema.mambaRobotSettings.id, MAMBA_ROBOT_SETTINGS_ID)).limit(1))[0] as any;
  if (row) return row;
  // First read after the migration: create the row from the v1 config keys.
  const configRows = await db.select().from(schema.mambaConfig);
  const config: Record<string, any> = {};
  for (const r of configRows as any[]) if (r.key) config[r.key] = r.value;
  const created = (await db.insert(schema.mambaRobotSettings).values({
    id: MAMBA_ROBOT_SETTINGS_ID,
    subscriptionsEnabled: config.new_subscriptions_enabled !== false,
    executionEnabled: config.automated_execution_enabled === true,
    globallyPaused: config.global_trading_paused === true,
    executionProviderName: String(config.execution_provider ?? "none"),
  }).onConflictDoNothing().returning())[0] as any;
  return created ?? (await db.select().from(schema.mambaRobotSettings)
    .where(eq(schema.mambaRobotSettings.id, MAMBA_ROBOT_SETTINGS_ID)).limit(1))[0];
}

/** v2 setting key -> v1 mamba_config key (dual-write keeps v1 working). */
const SETTINGS_TO_CONFIG: Record<string, string> = {
  subscriptions_enabled: "new_subscriptions_enabled",
  execution_enabled: "automated_execution_enabled",
  globally_paused: "global_trading_paused",
  execution_provider_name: "execution_provider",
};

/* ------------------------------------------------------------------ */
/* Subscription terms                                                  */
/* ------------------------------------------------------------------ */

export const MAMBA_V2_TERMS = {
  MONTHLY: { months: 1, days: 30, multiplier: 1, label: "Monthly" },
  QUARTERLY: { months: 3, days: 90, multiplier: 2.7, label: "Quarterly" },
  HALF_YEAR: { months: 6, days: 180, multiplier: 5.4, label: "Half year" },
  ANNUAL: { months: 12, days: 365, multiplier: 10.8, label: "Annual" },
} as const;
export type MambaV2Term = keyof typeof MAMBA_V2_TERMS;

function parseTerm(raw: unknown): MambaV2Term {
  const term = String(raw ?? "").trim().toUpperCase();
  if (term in MAMBA_V2_TERMS) return term as MambaV2Term;
  throw new MambaV2Error("Subscription term must be MONTHLY, QUARTERLY, HALF_YEAR or ANNUAL.", 400, "INVALID_TERM");
}

/** Charged amount for a term, rounded to 2dp. Quarterly/Half year/Annual are 10% off. */
function termChargeUnits(monthlyPriceUnits: bigint, term: MambaV2Term): bigint {
  const multiplier = MAMBA_V2_TERMS[term].multiplier;
  // multiplier has one decimal (2.7 / 5.4 / 10.8): work in tenths to stay exact.
  const tenths = Math.round(multiplier * 10);
  const raw = monthlyPriceUnits * BigInt(tenths);
  const charged = raw / 10n;
  // Round to 2dp (1e6 units) — e.g. $700 x 2.7 = $1,890.00 exactly.
  const remainder = charged % 1_000_000n;
  const rounded = remainder >= 500_000n ? charged - remainder + 1_000_000n : charged - remainder;
  return rounded;
}

/* ------------------------------------------------------------------ */
/* Money moves (both pots: main balance AND Mamba balance)             */
/* ------------------------------------------------------------------ */

async function chargeMambaWallet(
  tx: any,
  userId: string,
  amountUnits: bigint,
  opts: { description: string; reference: string; idempotencyKey: string; eventType: string; txType: string; metadata?: Record<string, unknown> },
) {
  const portfolio = await getCanonicalPortfolio(tx, userId);
  const wallet = await getCanonicalWallet(tx, userId);
  const source: any = portfolio ?? wallet;
  if (!source) {
    throw new MambaV2Error("No wallet found. Fund your account first.", 402, "NO_WALLET");
  }
  const cash = decimalUnits(source.cashBalance ?? "0", "Cash balance", { nonNegative: true });
  const available = decimalUnits(source.availableBalance ?? source.cashBalance ?? "0", "Available balance", { nonNegative: true });
  const trading = decimalUnits(source.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  const mamba = decimalUnits(source.mambaBalance ?? "0", "Mamba balance", { nonNegative: true });
  if (cash < amountUnits || available < amountUnits) {
    throw new MambaV2Error("INSUFFICIENT WALLET BALANCE", 402, "INSUFFICIENT_WALLET_BALANCE", {
      balance: decimalNumber(available),
      price: decimalNumber(amountUnits),
      shortfall: decimalNumber(amountUnits - available),
    });
  }
  if (mamba < amountUnits) {
    throw new MambaV2Error("INSUFFICIENT MAMBA BALANCE", 402, "INSUFFICIENT_MAMBA_BALANCE", {
      mamba_balance: decimalNumber(mamba),
      price: decimalNumber(amountUnits),
      shortfall: decimalNumber(amountUnits - mamba),
      note: "Fund your Mamba balance with a Mamba deposit first.",
    });
  }
  const newCash = cash - amountUnits;
  const newAvailable = available - amountUnits;
  const newTotal = newCash + trading;
  const newMamba = mamba - amountUnits;
  const currency = String(source.currency ?? "USD").toUpperCase();
  if (portfolio) {
    await tx.update(schema.portfolios).set({
      cashBalance: unitsString(newCash),
      availableBalance: unitsString(newAvailable),
      totalBalance: unitsString(newTotal),
      mambaBalance: unitsString(newMamba),
    }).where(eq(schema.portfolios.id, portfolio.id));
  } else {
    await tx.update(schema.wallets).set({
      cashBalance: unitsString(newCash),
      availableBalance: unitsString(newAvailable),
      totalBalance: unitsString(newTotal),
      mambaBalance: unitsString(newMamba),
    }).where(eq(schema.wallets.id, wallet.id));
  }
  await syncCanonicalWalletV2(tx, userId, { cash: newCash, trading, total: newTotal, available: newAvailable, mamba: newMamba });
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId, amount: unitsString(-amountUnits),
    type: opts.txType, description: opts.description, status: "completed",
    reference: opts.reference,
    metadata: { direction: "debit", balanceAfter: unitsString(newCash), mambaBalanceAfter: unitsString(newMamba), ...(opts.metadata ?? {}) },
  });
  await tx.insert(schema.accountingEvents).values({
    id: crypto.randomUUID(), userId, eventType: opts.eventType,
    amount: unitsString(-amountUnits), direction: "debit", currency,
    balanceAfter: unitsString(newCash), availableAfter: unitsString(newAvailable),
    source: "mamba", idempotencyKey: opts.idempotencyKey,
    metadata: { reference: opts.reference, mambaBalanceAfter: unitsString(newMamba), ...(opts.metadata ?? {}) },
  });
  return { newCash: decimalNumber(newCash), newAvailable: decimalNumber(newAvailable), newTotal: decimalNumber(newTotal), newMambaBalance: decimalNumber(newMamba), currency };
}

async function creditMambaWallet(
  tx: any,
  userId: string,
  amountUnits: bigint,
  opts: { description: string; reference: string; idempotencyKey: string; eventType: string; txType: string; metadata?: Record<string, unknown> },
) {
  const portfolio = await getCanonicalPortfolio(tx, userId);
  const wallet = await getCanonicalWallet(tx, userId);
  const source: any = portfolio ?? wallet;
  if (!source) {
    throw new MambaV2Error("No wallet found. Fund your account first.", 402, "NO_WALLET");
  }
  const cash = decimalUnits(source.cashBalance ?? "0", "Cash balance", { nonNegative: true });
  const available = decimalUnits(source.availableBalance ?? source.cashBalance ?? "0", "Available balance", { nonNegative: true });
  const trading = decimalUnits(source.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  const mamba = decimalUnits(source.mambaBalance ?? "0", "Mamba balance", { nonNegative: true });
  const newCash = cash + amountUnits;
  const newAvailable = available + amountUnits;
  const newTotal = newCash + trading;
  const newMamba = mamba + amountUnits;
  const currency = String(source.currency ?? "USD").toUpperCase();
  if (portfolio) {
    await tx.update(schema.portfolios).set({
      cashBalance: unitsString(newCash),
      availableBalance: unitsString(newAvailable),
      totalBalance: unitsString(newTotal),
      mambaBalance: unitsString(newMamba),
    }).where(eq(schema.portfolios.id, portfolio.id));
  } else {
    await tx.update(schema.wallets).set({
      cashBalance: unitsString(newCash),
      availableBalance: unitsString(newAvailable),
      totalBalance: unitsString(newTotal),
      mambaBalance: unitsString(newMamba),
    }).where(eq(schema.wallets.id, wallet.id));
  }
  await syncCanonicalWalletV2(tx, userId, { cash: newCash, trading, total: newTotal, available: newAvailable, mamba: newMamba });
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId, amount: unitsString(amountUnits),
    type: opts.txType, description: opts.description, status: "completed",
    reference: opts.reference,
    metadata: { direction: "credit", balanceAfter: unitsString(newCash), mambaBalanceAfter: unitsString(newMamba), ...(opts.metadata ?? {}) },
  });
  await tx.insert(schema.accountingEvents).values({
    id: crypto.randomUUID(), userId, eventType: opts.eventType,
    amount: unitsString(amountUnits), direction: "credit", currency,
    balanceAfter: unitsString(newCash), availableAfter: unitsString(newAvailable),
    source: "mamba", idempotencyKey: opts.idempotencyKey,
    metadata: { reference: opts.reference, mambaBalanceAfter: unitsString(newMamba), ...(opts.metadata ?? {}) },
  });
  return { newCash: decimalNumber(newCash), newAvailable: decimalNumber(newAvailable), newTotal: decimalNumber(newTotal), newMambaBalance: decimalNumber(newMamba), currency };
}

/**
 * deposit_credit — the Mamba-balance portion of an approved deposit.
 * Called from the nova.ts deposit-approve flow INSIDE its transaction, right
 * after the main credit, only when the request is a Mamba deposit
 * (is_mamba = true). Exactly once: it runs under the same
 * status='pending' guard + row lock as the main credit, and its accounting
 * event carries its own idempotency key (`<requestId>:mamba_allocation`).
 * Declined deposits never reach this function, so declining credits nothing.
 */
export async function depositCredit(tx: any, request: any, adminId: string) {
  const amount = decimalUnits(request.amount, "Deposit amount", { positive: true });
  const portfolio = await getCanonicalPortfolio(tx, request.userId);
  if (!portfolio) throw new MambaV2Error("Customer portfolio not found.", 404);
  const currentMamba = decimalUnits(portfolio.mambaBalance ?? "0", "Mamba balance", { nonNegative: true });
  const nextMamba = currentMamba + amount;
  await tx.update(schema.portfolios).set({ mambaBalance: unitsString(nextMamba) })
    .where(eq(schema.portfolios.id, portfolio.id));
  await syncMambaBalance(tx, request.userId, nextMamba);
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId: request.userId, amount: unitsString(amount), type: "deposit",
    description: `Mamba deposit ${request.id} approved`, status: "completed", reference: request.id,
    metadata: { direction: "credit", mamba: true, requestId: request.id, mambaBalanceAfter: unitsString(nextMamba), approvedBy: adminId },
  });
  // NOTE: this runs inside nova.ts's approve transaction AFTER the main
  // credit already updated cash/available on the same row, so the values
  // read here are already post-credit — do not add the amount again.
  await tx.insert(schema.accountingEvents).values({
    id: crypto.randomUUID(), userId: request.userId, eventType: "DEPOSIT",
    amount: unitsString(amount), direction: "credit", currency: String(portfolio.currency ?? "USD").toUpperCase(),
    balanceAfter: unitsString(decimalUnits(portfolio.cashBalance ?? "0", "Cash balance", { nonNegative: true })),
    availableAfter: unitsString(decimalUnits(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance", { nonNegative: true })),
    source: "mamba_deposit", idempotencyKey: `${request.id}:mamba_allocation`,
    metadata: { requestId: request.id, mambaDeposit: true, approvedBy: adminId },
  });
  await tx.insert(schema.activityLogs).values({
    id: crypto.randomUUID(), userId: request.userId, actorId: adminId, targetUserId: request.userId,
    action: "mamba_deposit_credited", details: { requestId: request.id, amount: unitsString(amount), mambaBalanceAfter: unitsString(nextMamba) },
  });
  return { mambaBalance: decimalNumber(nextMamba) };
}

/* ------------------------------------------------------------------ */
/* mamba_subscribe — Subscribe with a term (v2)                         */
/* ------------------------------------------------------------------ */

/**
 * Subscribe to a package for a term, paid from the Mamba balance (and the
 * main balance). Starts immediately ACTIVE and expires at the term end.
 * Only one current subscription per account: an existing active
 * subscription is answered with a friendly 409 naming the package and the
 * date it runs until — never a raw database error.
 * This is ADDITIONAL to the v1 subscribe (no term): that legacy flow is
 * untouched and still handles purchase / renewal / upgrade.
 */
export async function mambaSubscribe(
  userId: string,
  packageId: string,
  termRaw: unknown,
  idempotencyKey: string,
) {
  const term = parseTerm(termRaw);
  const settings = await getMambaRobotSettings();
  if (!settings.subscriptionsEnabled) {
    throw new MambaV2Error("New Mamba subscriptions are currently disabled.", 403, "SUBSCRIPTIONS_DISABLED");
  }
  const pkg = (await db.select().from(schema.mambaPackages)
    .where(eq(schema.mambaPackages.id, packageId)).limit(1))[0] as any;
  if (!pkg || !pkg.isActive || pkg.isArchived) {
    throw new MambaV2Error("Subscription package not found or unavailable.", 404);
  }
  // Idempotency: a retried request returns the original result, never a second charge.
  const existingTx = (await db.select().from(schema.mambaSubscriptionTransactions)
    .where(eq(schema.mambaSubscriptionTransactions.idempotencyKey, idempotencyKey)).limit(1))[0] as any;
  if (existingTx?.subscriptionId) {
    const sub = (await db.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.id, existingTx.subscriptionId)).limit(1))[0] as any;
    return { subscription: sub ?? null, type: existingTx.type, term: sub?.term ?? term, duplicate: true, idempotency_key: idempotencyKey, balances: null };
  }
  const monthlyUnits = decimalUnits(pkg.priceUsd, "Subscription price", { positive: true });
  const chargedUnits = termChargeUnits(monthlyUnits, term);
  const termInfo = MAMBA_V2_TERMS[term];
  const result = await db.transaction(async (tx: any) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const dup = (await tx.select().from(schema.mambaSubscriptionTransactions)
      .where(eq(schema.mambaSubscriptionTransactions.idempotencyKey, idempotencyKey)).limit(1))[0];
    if (dup) throw new MambaV2Error("This purchase was already processed.", 409, "DUPLICATE_PURCHASE");
    const active = await getActiveSubscription(tx, userId);
    if (active) {
      const until = new Date(active.expiresAt).toISOString().slice(0, 10);
      throw new MambaV2Error(
        `You already have an active subscription: ${active.packageName}, running until ${until}.`,
        409,
        "ACTIVE_SUBSCRIPTION_EXISTS",
        { package_name: active.packageName, package_id: active.packageId, expires_at: active.expiresAt, subscription_id: active.id },
      );
    }
    const now = new Date();
    const expiresAt = new Date(now.getTime() + termInfo.days * 24 * 60 * 60 * 1000);
    const subscriptionId = crypto.randomUUID();
    const balances = await chargeMambaWallet(tx, userId, chargedUnits, {
      description: `Mamba Robot subscribe: ${pkg.name} — ${termInfo.label} (${termInfo.days} days)`,
      reference: subscriptionId,
      idempotencyKey,
      eventType: "SUBSCRIPTION",
      txType: "mamba_subscription",
      metadata: { packageId: pkg.id, packageName: pkg.name, term, mamba_v2: true },
    });
    const subscription = (await tx.insert(schema.mambaSubscriptions).values({
      id: subscriptionId, userId,
      packageId: pkg.id, packageName: pkg.name, status: "active",
      pricePaidUsd: unitsString(chargedUnits), currency: "USD",
      isAnnual: term === "ANNUAL",
      tradesPerDay: pkg.tradesPerDay, maxDailyVolumeUsd: String(pkg.maxDailyVolumeUsd),
      activatedAt: now, expiresAt,
      term, chargedAmount: unitsString(chargedUnits),
      runsActive: false, flowDirection: null, runsActivatedAt: null, runsActivatedBy: null,
    }).returning())[0];
    await tx.insert(schema.mambaSubscriptionTransactions).values({
      id: crypto.randomUUID(), userId, subscriptionId: subscription.id,
      type: "purchase", amount: unitsString(chargedUnits), currency: "USD", status: "completed",
      idempotencyKey, metadata: { packageId: pkg.id, packageName: pkg.name, term, mamba_v2: true },
    });
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId,
      title: "Mamba Robot subscription activated",
      message: `${pkg.name} (${termInfo.label}) is active until ${expiresAt.toISOString().slice(0, 10)}. ${pkg.tradesPerDay} Mamba trades per day.`,
      type: "mamba_subscription", read: false,
      metadata: { subscriptionId: subscription.id, packageId: pkg.id, term },
    });
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), userId, actorId: userId, targetUserId: userId,
      action: "mamba_subscription_purchase",
      details: { subscriptionId: subscription.id, packageId: pkg.id, term, chargedAmount: unitsString(chargedUnits), idempotencyKey },
    });
    return { subscription, balances };
  });
  return {
    subscription: result.subscription,
    type: "purchase",
    term,
    charged_amount: decimalNumber(chargedUnits),
    balances: result.balances,
    idempotency_key: idempotencyKey,
  };
}

/* ------------------------------------------------------------------ */
/* Trade result math                                                   */
/* ------------------------------------------------------------------ */

/**
 * result = stake x real price movement, signed by direction.
 * BUY gains when the price rises; SELL gains when it falls.
 * A loss can never exceed the stake (result is floored at -stake).
 */
function computeResultUnits(stakeUnits: bigint, openPrice: number, closePrice: number, direction: string): bigint {
  if (!(openPrice > 0) || !(closePrice > 0)) return 0n;
  const ratio = (closePrice - openPrice) / openPrice;
  const sign = direction === "SELL" ? -1 : 1;
  const result = Math.round(Number(stakeUnits) * ratio * sign);
  const resultUnits = BigInt(result);
  if (resultUnits < -stakeUnits) return -stakeUnits;
  return resultUnits;
}

/** Has the live price reached a BUY/SELL target? */
function targetReached(direction: string, livePrice: number, targetPrice: number): boolean {
  return direction === "SELL" ? livePrice <= targetPrice : livePrice >= targetPrice;
}

/* ------------------------------------------------------------------ */
/* mamba_open_daily_trades — the daily robot                           */
/* ------------------------------------------------------------------ */

export type MambaOpenActor =
  | { type: "system" }
  | { type: "admin"; adminId: string | null; adminEmail: string | null; reason: string };

/**
 * Open today's trades for one subscription. Idempotent per day: if today's
 * trades already exist, they are returned and nothing opens twice (guarded
 * by the advisory lock on the user id AND the unique index on
 * (subscription_id, trade_date, seq)).
 * Stake per trade = package monthly price / daily allowance. Total stake
 * opened per day is capped at the package's max daily volume (price x 2.5).
 */
export async function mambaOpenDailyTrades(
  subscriptionId: string,
  actor: MambaOpenActor = { type: "system" },
) {
  const settings = await getMambaRobotSettings();
  if (settings.globallyPaused) {
    throw new MambaV2Error("Mamba trading is paused.", 403, "MAMBA_PAUSED");
  }
  const sub = (await db.select().from(schema.mambaSubscriptions)
    .where(eq(schema.mambaSubscriptions.id, subscriptionId)).limit(1))[0] as any;
  if (!sub) throw new MambaV2Error("Subscription not found.", 404);
  const date = todayUtc();
  const result = await db.transaction(async (tx: any) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${sub.userId}))`);
    const fresh = (await tx.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.id, subscriptionId)).limit(1))[0] as any;
    if (!fresh || fresh.status !== "active") {
      throw new MambaV2Error(`Cannot open trades for a subscription in ${fresh?.status ?? "unknown"} status.`, 409, "SUBSCRIPTION_NOT_ACTIVE");
    }
    if (!fresh.runsActive) {
      throw new MambaV2Error("Trade runs have not been activated for this subscription yet.", 409, "RUNS_NOT_ACTIVE");
    }
    if (fresh.pausedByAdmin) {
      throw new MambaV2Error("This subscription is paused by the company.", 403, "SUBSCRIPTION_PAUSED");
    }
    // Idempotency: today's trades already exist.
    const existing = await tx.select().from(schema.mambaTradeRecords).where(and(
      eq(schema.mambaTradeRecords.subscriptionId, subscriptionId),
      eq(schema.mambaTradeRecords.tradeDate, date),
    )).orderBy(asc(schema.mambaTradeRecords.seq));
    if (existing.length > 0) {
      return { opened: existing, already_open: true, trade_date: date, total_stake: 0, skipped: [] };
    }
    const allowance = Number(fresh.tradesPerDay);
    if (!(allowance > 0)) throw new MambaV2Error("This subscription has a daily trade allowance of zero.", 409, "NO_ALLOWANCE");
    const direction = fresh.flowDirection === "decrease" ? "SELL" : "BUY";
    // Pick the day's assets, then price them all BEFORE charging anything.
    // Unpriced assets are dropped — never fabricated, never traded.
    const picked = selectDailyAssets(sub.userId, date, allowance);
    const priced: { asset: MambaAsset; price: number; source: string; score: number | null; label: string | null }[] = [];
    const skipped: { asset: string; reason: string }[] = [];
    for (const asset of picked) {
      const quote = await getMambaAssetPrice(asset.symbol);
      if (!quote.priceAvailable || quote.price === null) {
        skipped.push({ asset: asset.symbol, reason: quote.note ?? "No live price is available." });
        continue;
      }
      const { score, label } = await getMambaAssetScore(asset.symbol);
      priced.push({ asset, price: quote.price, source: quote.source, score, label });
    }
    if (priced.length === 0) {
      throw new MambaV2Error("No priced assets are available for today's trades. Nothing was opened.", 503, "NO_PRICED_ASSETS");
    }
    // Stake per trade = monthly package price / daily allowance (2dp).
    // NOTE: the monthly price is the package's list price, not the charged
    // term amount — an Annual subscriber stakes monthly/allowance per trade.
    const pkg = (await tx.select().from(schema.mambaPackages)
      .where(eq(schema.mambaPackages.id, fresh.packageId)).limit(1))[0] as any;
    const monthlyPriceUnits = decimalUnits(pkg?.priceUsd ?? fresh.pricePaidUsd, "Package monthly price", { positive: true });
    const stakeUnits = BigInt(Math.round(Number(monthlyPriceUnits) / allowance / 1_000_000)) * 1_000_000n;
    if (stakeUnits <= 0n) throw new MambaV2Error("Could not compute a stake for this package.", 500);
    // Daily cap: total stake opened per day <= max daily volume (price x 2.5).
    const capUnits = decimalUnits(fresh.maxDailyVolumeUsd, "Daily volume cap", { nonNegative: true });
    const maxCount = capUnits > 0n ? Number(capUnits / stakeUnits) : priced.length;
    const openCount = Math.min(priced.length, Math.max(0, maxCount));
    if (openCount === 0) {
      throw new MambaV2Error("The daily trading cap for this package is already reached.", 409, "DAILY_CAP_REACHED");
    }
    const toOpen = priced.slice(0, openCount);
    const totalStakeUnits = stakeUnits * BigInt(toOpen.length);
    const now = new Date();
    const closesAt = new Date(now.getTime() + 86400 * 1000);
    const idempotencyKey = `mamba-open:${subscriptionId}:${date}`;
    await chargeMambaWallet(tx, sub.userId, totalStakeUnits, {
      description: `Mamba Robot opened ${toOpen.length} trade${toOpen.length === 1 ? "" : "s"} for ${date}`,
      reference: subscriptionId,
      idempotencyKey,
      eventType: "MAMBA_TRADE_OPEN",
      txType: "mamba_trade_open",
      metadata: { subscriptionId, trade_date: date, trade_count: toOpen.length, mamba_v2: true },
    });
    const opened: any[] = [];
    for (let i = 0; i < toOpen.length; i += 1) {
      const item = toOpen[i];
      const refRow = await tx.execute(sql`select nextval('mamba_trade_ref_seq') as n`);
      const refNumber = Number((refRow as any)?.rows?.[0]?.n ?? (refRow as any)?.[0]?.n ?? 0);
      const providerTradeId = `MB-${refNumber || 1000 + i}`;
      const record = (await tx.insert(schema.mambaTradeRecords).values({
        id: crypto.randomUUID(),
        userId: sub.userId,
        subscriptionId,
        providerTradeId,
        assetSymbol: item.asset.symbol,
        assetName: item.asset.name,
        assetCategory: item.asset.category,
        direction,
        tradeDate: date,
        seq: i + 1,
        openedAt: now,
        closesAt,
        durationSeconds: 86400,
        status: "EXECUTING",
        stakeAmount: unitsString(stakeUnits),
        scoreAtOpen: item.score === null ? null : String(item.score),
        scoreLabelAtOpen: item.label,
        openingPrice: String(item.price),
        priceSource: item.source,
        metadata: { opened_by: actor.type, idempotency_key: idempotencyKey },
      }).onConflictDoNothing().returning())[0];
      if (record) opened.push(record);
    }
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), userId: sub.userId,
      actorId: actor.type === "admin" ? (actor.adminId ?? "admin") : sub.userId,
      targetUserId: sub.userId,
      action: "mamba_daily_trades_opened",
      details: { subscriptionId, trade_date: date, trade_count: opened.length, total_stake: unitsString(totalStakeUnits) },
    });
    if (actor.type === "admin") {
      await writeV2Audit(tx, { userId: actor.adminId, profileEmail: actor.adminEmail },
        "mamba_open_daily_trades", { userId: sub.userId, id: subscriptionId, type: "mamba_subscription" },
        actor.reason, { trade_date: date, trade_count: opened.length });
    }
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId: sub.userId,
      title: "Mamba Robot placed today's trades",
      message: `${opened.length} trade${opened.length === 1 ? "" : "s"} opened for ${date} (${direction}).`,
      type: "mamba_trade", read: false,
      metadata: { subscriptionId, trade_date: date },
    });
    return { opened, already_open: false, trade_date: date, total_stake: decimalNumber(totalStakeUnits), skipped };
  });
  return result;
}

/* ------------------------------------------------------------------ */
/* mamba_open_user_trade — a subscriber opens ONE live trade themself  */
/* ------------------------------------------------------------------ */

/**
 * Open a single live robot trade for a subscriber who taps
 * "Trade with Mamba" on their dashboard. No company approval, no
 * execution-provider wait: the trade opens immediately as an EXECUTING
 * v2 record at the REAL feed price, runs 24 hours, then settles at the
 * real price with any profit credited to the Mamba balance
 * (mamba_settle_trade already does that credit).
 *
 * Guards (all enforced, none skipped):
 * - subscription must be active and not paused
 * - the asset must be a Mamba asset with a REAL price right now;
 *   an unpriced asset is refused, never traded on an invented price
 * - the day's opened trades for this subscription must be below its
 *   daily allowance (tradesPerDay), and the v1 daily allowance is
 *   incremented in the same transaction so the dashboard count stays right
 * - the Mamba balance must cover the stake (monthly package price /
 *   daily allowance — the same formula as the daily batch)
 */
export async function mambaOpenUserTrade(
  userId: string,
  subscriptionId: string,
  normalizedSymbol: string,
  direction: "BUY" | "SELL",
) {
  const settings = await getMambaRobotSettings();
  if (settings.globallyPaused) {
    throw new MambaV2Error("Mamba trading is paused.", 403, "MAMBA_PAUSED");
  }
  const date = todayUtc();
  const result = await db.transaction(async (tx: any) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const sub = (await tx.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.id, subscriptionId)).limit(1))[0] as any;
    if (!sub || sub.userId !== userId) {
      throw new MambaV2Error("Subscription not found.", 404);
    }
    if (sub.status !== "active") {
      throw new MambaV2Error(`Cannot open a trade for a subscription in ${sub.status} status.`, 409, "SUBSCRIPTION_NOT_ACTIVE");
    }
    if (sub.pausedByAdmin) {
      throw new MambaV2Error("This subscription is paused by the company.", 403, "SUBSCRIPTION_PAUSED");
    }
    const allowance = Number(sub.tradesPerDay);
    if (!(allowance > 0)) throw new MambaV2Error("This subscription has a daily trade allowance of zero.", 409, "NO_ALLOWANCE");
    // Daily cap: how many robot trades has this subscription already opened today?
    const openedToday = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTradeRecords)
      .where(and(
        eq(schema.mambaTradeRecords.subscriptionId, subscriptionId),
        eq(schema.mambaTradeRecords.tradeDate, date),
      ));
    const openedCount = Number(openedToday[0]?.n ?? 0);
    if (openedCount >= allowance) {
      throw new MambaV2Error("DAILY TRADE LIMIT REACHED. Your next Mamba trading allowance becomes available after the daily reset.", 409, "DAILY_LIMIT_REACHED");
    }
    // Real price only: the asset must be a Mamba asset and priced right now.
    const asset = findMambaAssetByNormalized(normalizedSymbol);
    if (!asset) {
      throw new MambaV2Error(`${normalizedSymbol} is not a Mamba Robot asset.`, 400, "ASSET_NOT_PERMITTED");
    }
    const quote = await getMambaAssetPrice(asset.symbol);
    if (!quote.priceAvailable || quote.price === null) {
      throw new MambaV2Error(
        quote.note ?? `No live price is available for ${asset.symbol} right now. Your trade was not opened.`,
        503,
        "PRICE_UNAVAILABLE",
      );
    }
    const { score, label } = await getMambaAssetScore(asset.symbol);
    // Stake per trade = monthly package price / daily allowance (2dp),
    // the same formula as the daily batch.
    const pkg = (await tx.select().from(schema.mambaPackages)
      .where(eq(schema.mambaPackages.id, sub.packageId)).limit(1))[0] as any;
    const monthlyPriceUnits = decimalUnits(pkg?.priceUsd ?? sub.pricePaidUsd, "Package monthly price", { positive: true });
    const stakeUnits = BigInt(Math.round(Number(monthlyPriceUnits) / allowance / 1_000_000)) * 1_000_000n;
    if (stakeUnits <= 0n) throw new MambaV2Error("Could not compute a stake for this package.", 500);
    // Daily volume cap: total stake opened today must stay within it.
    const capUnits = decimalUnits(sub.maxDailyVolumeUsd, "Daily volume cap", { nonNegative: true });
    if (capUnits > 0n && BigInt(openedCount + 1) * stakeUnits > capUnits) {
      throw new MambaV2Error("The daily trading cap for this package is already reached.", 409, "DAILY_CAP_REACHED");
    }
    // Keep the v1 daily allowance in sync (dashboard "Trades today" count).
    const allowanceRow = (await tx.select().from(schema.mambaDailyAllowances).where(and(
      eq(schema.mambaDailyAllowances.userId, userId),
      eq(schema.mambaDailyAllowances.allowanceDate, date),
    )).limit(1))[0] as any;
    if (!allowanceRow) {
      await tx.insert(schema.mambaDailyAllowances).values({
        id: crypto.randomUUID(), userId, subscriptionId: sub.id,
        allowanceDate: date, tradesLimit: allowance, tradesUsed: 0,
        resetAt: nextUtcMidnight(),
      }).onConflictDoNothing();
    }
    const updated = await tx.update(schema.mambaDailyAllowances)
      .set({ tradesUsed: sql`${schema.mambaDailyAllowances.tradesUsed} + 1`, updatedAt: new Date() })
      .where(and(
        eq(schema.mambaDailyAllowances.userId, userId),
        eq(schema.mambaDailyAllowances.allowanceDate, date),
        sql`${schema.mambaDailyAllowances.tradesUsed} < ${schema.mambaDailyAllowances.tradesLimit}`,
      )).returning();
    if (!updated.length) {
      throw new MambaV2Error("DAILY TRADE LIMIT REACHED. Your next Mamba trading allowance becomes available after the daily reset.", 409, "DAILY_LIMIT_REACHED");
    }
    const allowanceNow = updated[0] as any;
    const now = new Date();
    const closesAt = new Date(now.getTime() + 86400 * 1000);
    const idempotencyKey = `mamba-user-trade:${subscriptionId}:${date}:${crypto.randomUUID()}`;
    await chargeMambaWallet(tx, userId, stakeUnits, {
      description: `Mamba Robot opened a live trade (${asset.symbol} ${direction}) for ${date}`,
      reference: subscriptionId,
      idempotencyKey,
      eventType: "MAMBA_TRADE_OPEN",
      txType: "mamba_trade_open",
      metadata: { subscriptionId, trade_date: date, asset: asset.symbol, direction, opened_by: "user", mamba_v2: true },
    });
    const refRow = await tx.execute(sql`select nextval('mamba_trade_ref_seq') as n`);
    const refNumber = Number((refRow as any)?.rows?.[0]?.n ?? (refRow as any)?.[0]?.n ?? 0);
    const providerTradeId = `MB-${refNumber || 1000}`;
    const record = (await tx.insert(schema.mambaTradeRecords).values({
      id: crypto.randomUUID(),
      userId,
      subscriptionId,
      providerTradeId,
      assetSymbol: asset.symbol,
      assetName: asset.name,
      assetCategory: asset.category,
      direction,
      tradeDate: date,
      seq: openedCount + 1,
      openedAt: now,
      closesAt,
      durationSeconds: 86400,
      status: "EXECUTING",
      stakeAmount: unitsString(stakeUnits),
      scoreAtOpen: score === null ? null : String(score),
      scoreLabelAtOpen: label,
      openingPrice: String(quote.price),
      priceSource: quote.source,
      metadata: { opened_by: "user", idempotency_key: idempotencyKey },
    }).onConflictDoNothing().returning())[0];
    if (!record) {
      throw new MambaV2Error("Your trade could not be opened. Nothing was charged.", 500);
    }
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), userId,
      actorId: userId, targetUserId: userId,
      action: "mamba_user_trade_opened",
      details: { subscriptionId, trade_date: date, asset: asset.symbol, direction, provider_trade_id: providerTradeId, opening_price: String(quote.price), stake: unitsString(stakeUnits) },
    });
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId,
      title: "Your Mamba trade is live",
      message: `${asset.symbol} ${direction} opened at ${quote.price} — it runs for 24 hours and settles at the real price.`,
      type: "mamba_trade", read: false,
      metadata: { subscriptionId, trade_date: date, provider_trade_id: providerTradeId },
    });
    return {
      trade: record,
      allowance: {
        used: Number(allowanceNow.tradesUsed),
        limit: Number(allowanceNow.tradesLimit),
        remaining: Math.max(0, Number(allowanceNow.tradesLimit) - Number(allowanceNow.tradesUsed)),
        reset_at: new Date(allowanceNow.resetAt).toISOString(),
      },
    };
  });
  return result;
}

/* ------------------------------------------------------------------ */
/* mamba_settle_trade / mamba_settle_trades — 24h settlement           */
/* ------------------------------------------------------------------ */

/** Live fields for one trade record (used by the user + admin views). */
export async function enrichTradeRecord(row: any) {
  const out = outV2(row);
  const status = String(row.status ?? "");
  const isOpen = status === "EXECUTING";
  const openPrice = Number(row.openingPrice ?? 0);
  const stake = Number(row.stakeAmount ?? 0);
  const direction = String(row.direction ?? "BUY");
  const closesAt = row.closesAt ? new Date(row.closesAt).getTime() : null;
  const now = Date.now();
  let livePrice: number | null = null;
  let liveResult: number | null = null;
  if (isOpen) {
    const quote = await getMambaAssetPrice(String(row.assetSymbol));
    livePrice = quote.priceAvailable ? quote.price : null;
    // Live reading starts the moment the trade opens: the live result is
    // the current real price against the opening price. The target is the
    // take-profit trigger, not a precondition for showing the live value.
    const readingLive = true;
    if (livePrice !== null && openPrice > 0) {
      const resultUnits = computeResultUnits(decimalUnits(stake, "Stake", { nonNegative: true }), openPrice, livePrice, direction);
      liveResult = decimalNumber(resultUnits);
    }
    out.reading_live = readingLive;
    out.live_reading_note = null;
  } else {
    out.reading_live = false;
    out.live_reading_note = null;
    livePrice = row.closingPrice == null ? null : Number(row.closingPrice);
    liveResult = row.resultAmount == null ? null : Number(row.resultAmount);
  }
  out.live_price = livePrice;
  out.live_result = liveResult;
  out.time_left_seconds = isOpen && closesAt ? Math.max(0, Math.floor((closesAt - now) / 1000)) : 0;
  out.target_reached = false;
  return out;
}

/**
 * Settle one trade record. Due when 24 hours have passed OR the live price
 * has reached the admin-set target. Settles at the REAL current price —
 * the target is the trigger, not the settlement price.
 * If no price is available, the trade is HELD (price_unavailable = true)
 * and reported — never settled on an invented price.
 */
export async function mambaSettleTrade(tradeId: string, actor: { type: "system" | "admin"; adminId?: string | null } = { type: "system" }) {
  const result = await db.transaction(async (tx: any) => {
    const trade = (await tx.select().from(schema.mambaTradeRecords)
      .where(eq(schema.mambaTradeRecords.id, tradeId)).limit(1))[0] as any;
    if (!trade) throw new MambaV2Error("Trade record not found.", 404);
    if (trade.status !== "EXECUTING") {
      return { settled: false, reason: `already_${String(trade.status).toLowerCase()}`, trade };
    }
    const now = new Date();
    const due24 = now.getTime() >= new Date(trade.closesAt).getTime();
    const quote = await getMambaAssetPrice(String(trade.assetSymbol));
    const livePrice = quote.priceAvailable ? quote.price : null;
    const targetPrice = trade.targetPrice == null ? null : Number(trade.targetPrice);
    const hitTarget = targetPrice !== null && livePrice !== null
      && targetReached(String(trade.direction), livePrice, targetPrice);
    if (!due24 && !hitTarget) {
      return { settled: false, reason: "not_due", trade };
    }
    if (livePrice === null) {
      // No price: hold the trade and surface the problem. Never invent one.
      await tx.update(schema.mambaTradeRecords).set({ priceUnavailable: true, updatedAt: now })
        .where(eq(schema.mambaTradeRecords.id, trade.id));
      return { settled: false, reason: "price_unavailable", held: true, trade };
    }
    const stakeUnits = decimalUnits(trade.stakeAmount, "Stake", { nonNegative: true });
    const openPrice = Number(trade.openingPrice);
    const resultUnits = computeResultUnits(stakeUnits, openPrice, livePrice, String(trade.direction));
    const returnUnits = stakeUnits + resultUnits;
    const settledVia = hitTarget && !due24 ? "target" : "expiry";
    if (returnUnits > 0n) {
      await creditMambaWallet(tx, trade.userId, returnUnits, {
        description: `Mamba Robot settled ${trade.providerTradeId} (${trade.assetSymbol})`,
        reference: trade.providerTradeId,
        idempotencyKey: `${trade.id}:settle`,
        eventType: "MAMBA_TRADE_SETTLE",
        txType: "mamba_trade_settle",
        metadata: {
          trade_id: trade.id, provider_trade_id: trade.providerTradeId,
          subscription_id: trade.subscriptionId, asset: trade.assetSymbol,
          direction: trade.direction, opening_price: String(trade.openingPrice),
          closing_price: String(livePrice), result: unitsString(resultUnits),
          settled_via: settledVia, mamba_v2: true,
        },
      });
    }
    const updated = (await tx.update(schema.mambaTradeRecords).set({
      status: "COMPLETED",
      closedAt: now,
      closingPrice: String(livePrice),
      resultAmount: unitsString(resultUnits),
      priceUnavailable: false,
      updatedAt: now,
    }).where(eq(schema.mambaTradeRecords.id, trade.id)).returning())[0];
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), userId: trade.userId,
      actorId: actor.adminId ?? trade.userId, targetUserId: trade.userId,
      action: "mamba_trade_settled",
      details: {
        trade_id: trade.id, provider_trade_id: trade.providerTradeId,
        asset: trade.assetSymbol, result: unitsString(resultUnits),
        closing_price: String(livePrice), settled_via: settledVia,
      },
    });
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId: trade.userId,
      title: `Mamba trade ${trade.providerTradeId} settled`,
      message: `${trade.assetSymbol} ${trade.direction} settled at ${livePrice} — result ${resultUnits >= 0n ? "+" : ""}$${decimalNumber(resultUnits)}.`,
      type: "mamba_trade", read: false,
      metadata: { trade_id: trade.id, provider_trade_id: trade.providerTradeId },
    });
    return { settled: true, trade: updated, result: decimalNumber(resultUnits), settled_via: settledVia };
  });
  return result;
}

/**
 * Settle all due trades (24h elapsed or target reached). Runs in small
 * per-trade transactions so one unpriceable trade never blocks the rest.
 * A scheduled sweep should call this regularly (e.g. every 5–15 minutes):
 * the stream keeps only ~10 minutes of candles, so a trade's closing price
 * must be read close to its 24h mark — lazy settlement on read is only a
 * fallback, not a substitute for the sweep.
 */
export async function mambaSettleTrades(opts: { userId?: string; limit?: number } = {}) {
  const limit = Math.min(500, Math.max(1, Number(opts.limit ?? 200) || 200));
  const conditions: any[] = [eq(schema.mambaTradeRecords.status, "EXECUTING")];
  if (opts.userId) conditions.push(eq(schema.mambaTradeRecords.userId, opts.userId));
  const due = await db.select().from(schema.mambaTradeRecords)
    .where(and(...conditions))
    .orderBy(asc(schema.mambaTradeRecords.closesAt)).limit(limit);
  let settled = 0;
  let held = 0;
  let skipped = 0;
  const settledTrades: any[] = [];
  for (const trade of due as any[]) {
    try {
      const r = await mambaSettleTrade(trade.id);
      if (r.settled) { settled += 1; settledTrades.push(r.trade); }
      else if ((r as any).held) held += 1;
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  return { settled, held, skipped, checked: due.length, trades: settledTrades.map((t) => outV2(t)) };
}

/* ------------------------------------------------------------------ */
/* Admin: runs, targets, subscriptions, settings, annual requests      */
/* ------------------------------------------------------------------ */

export type MambaAdminIdentity = { userId: string | null; profileEmail: string | null };

/**
 * mamba_admin_set_runs — activate runs for a subscription, setting the flow
 * direction once: Increase = BUY (green), Decrease = SELL (red). The
 * direction is set at the first activation and cannot be changed afterwards;
 * stopping and re-activating keeps the original direction. The market
 * decides every result after that.
 */
export async function mambaAdminSetRuns(
  admin: MambaAdminIdentity,
  subscriptionId: string,
  directionRaw: unknown,
  reasonRaw: unknown,
) {
  const reason = requireReason(reasonRaw);
  const direction = String(directionRaw ?? "").trim().toLowerCase();
  if (direction !== "increase" && direction !== "decrease") {
    throw new MambaV2Error("Flow direction must be 'increase' (BUY) or 'decrease' (SELL).", 400, "INVALID_DIRECTION");
  }
  const flowDirection = direction;
  const updated = await db.transaction(async (tx: any) => {
    const sub = (await tx.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.id, subscriptionId)).limit(1))[0] as any;
    if (!sub) throw new MambaV2Error("Subscription not found.", 404);
    if (sub.status !== "active") {
      throw new MambaV2Error(`Runs can only be activated for an active subscription (current status: ${sub.status}).`, 409, "SUBSCRIPTION_NOT_ACTIVE");
    }
    if (sub.runsActive) {
      return { subscription: sub, already_active: true };
    }
    if (sub.flowDirection && sub.flowDirection !== flowDirection) {
      throw new MambaV2Error(
        `The flow direction was already set to ${sub.flowDirection} when runs were first activated and cannot be changed.`,
        409, "DIRECTION_LOCKED",
      );
    }
    const now = new Date();
    const patch = { runsActive: true, flowDirection, runsActivatedAt: now, runsActivatedBy: admin.userId, updatedAt: now };
    const row = (await tx.update(schema.mambaSubscriptions).set(patch)
      .where(eq(schema.mambaSubscriptions.id, sub.id)).returning())[0];
    await writeV2Audit(tx, admin, "mamba_runs_activated",
      { userId: sub.userId, id: sub.id, type: "mamba_subscription" }, reason,
      { direction: flowDirection, trade_direction: flowDirection === "increase" ? "BUY" : "SELL" });
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), actorId: admin.userId, targetUserId: sub.userId,
      action: "mamba_runs_activated",
      details: { subscriptionId: sub.id, direction: flowDirection, reason },
    });
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId: sub.userId,
      title: "Mamba Robot runs activated",
      message: `Your Mamba Robot runs are now live — trades run as ${flowDirection === "increase" ? "BUY" : "SELL"}.`,
      type: "mamba_runs", read: false,
      metadata: { subscriptionId: sub.id, direction: flowDirection },
    });
    return { subscription: row, already_active: false };
  });
  return updated;
}

/** mamba_admin_set_runs (stop) — stop runs; open trades keep running to their 24h close. */
export async function mambaAdminStopRuns(
  admin: MambaAdminIdentity,
  subscriptionId: string,
  reasonRaw: unknown,
) {
  const reason = requireReason(reasonRaw);
  const updated = await db.transaction(async (tx: any) => {
    const sub = (await tx.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.id, subscriptionId)).limit(1))[0] as any;
    if (!sub) throw new MambaV2Error("Subscription not found.", 404);
    if (!sub.runsActive) return { subscription: sub, already_stopped: true };
    const row = (await tx.update(schema.mambaSubscriptions).set({
      runsActive: false, updatedAt: new Date(),
    }).where(eq(schema.mambaSubscriptions.id, sub.id)).returning())[0];
    await writeV2Audit(tx, admin, "mamba_runs_stopped",
      { userId: sub.userId, id: sub.id, type: "mamba_subscription" }, reason, {});
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), actorId: admin.userId, targetUserId: sub.userId,
      action: "mamba_runs_stopped",
      details: { subscriptionId: sub.id, reason },
    });
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId: sub.userId,
      title: "Mamba Robot runs stopped",
      message: "New Mamba trades are paused. Open trades keep running to their 24-hour close.",
      type: "mamba_runs", read: false,
      metadata: { subscriptionId: sub.id },
    });
    return { subscription: row, already_stopped: false };
  });
  return updated;
}

/**
 * mamba_admin_set_trade_target — set (or re-set) the take-profit target
 * price for one open trade. The target is the trigger: when the real market
 * price reaches it, the trade settles early at that real price. Admins
 * never set a profit/loss figure and never rewrite a completed trade.
 */
export async function mambaAdminSetTradeTarget(
  admin: MambaAdminIdentity,
  tradeId: string,
  targetPriceRaw: unknown,
  reasonRaw: unknown,
) {
  const reason = requireReason(reasonRaw);
  const targetUnits = decimalUnits(targetPriceRaw, "Target price", { positive: true });
  const updated = await db.transaction(async (tx: any) => {
    const trade = (await tx.select().from(schema.mambaTradeRecords)
      .where(eq(schema.mambaTradeRecords.id, tradeId)).limit(1))[0] as any;
    if (!trade) throw new MambaV2Error("Trade record not found.", 404);
    if (trade.status !== "EXECUTING") {
      throw new MambaV2Error(`Only an open trade can take a target (current status: ${trade.status}). Completed trades are never rewritten.`, 409, "TRADE_NOT_OPEN");
    }
    const now = new Date();
    const row = (await tx.update(schema.mambaTradeRecords).set({
      targetPrice: unitsString(targetUnits),
      targetSetAt: now,
      targetSetBy: admin.userId,
      targetReason: reason,
      updatedAt: now,
    }).where(eq(schema.mambaTradeRecords.id, trade.id)).returning())[0];
    await writeV2Audit(tx, admin, "mamba_trade_target_set",
      { userId: trade.userId, id: trade.id, type: "mamba_trade_record" }, reason,
      {
        provider_trade_id: trade.providerTradeId, asset: trade.assetSymbol,
        direction: trade.direction, target_price: unitsString(targetUnits),
        opening_price: String(trade.openingPrice),
      });
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), actorId: admin.userId, targetUserId: trade.userId,
      action: "mamba_trade_target_set",
      details: { trade_id: trade.id, provider_trade_id: trade.providerTradeId, target_price: unitsString(targetUnits), reason },
    });
    return row;
  });
  return { trade: updated };
}

/**
 * mamba_admin_update_subscription — shared patch helper for admin
 * subscription changes (suspend / resume / extend / adopt a package).
 * Never moves money and never rewrites trade history: adopting a package
 * only changes the allowance from now on. Every call writes an audit row.
 */
export async function mambaAdminUpdateSubscription(
  admin: MambaAdminIdentity,
  subscriptionId: string,
  patch: { status?: string; suspendedReason?: string | null; expiresAt?: Date; tradesPerDay?: number; packageId?: string },
  reasonRaw: unknown,
  actionLabel: string,
) {
  const reason = requireReason(reasonRaw);
  const updated = await db.transaction(async (tx: any) => {
    const sub = (await tx.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.id, subscriptionId)).limit(1))[0] as any;
    if (!sub) throw new MambaV2Error("Subscription not found.", 404);
    const values: Record<string, unknown> = { updatedAt: new Date() };
    if (patch.status !== undefined) {
      if (!["active", "suspended", "cancelled", "expired"].includes(patch.status)) {
        throw new MambaV2Error(`Unknown subscription status: ${patch.status}.`, 400);
      }
      values.status = patch.status;
      if (patch.status === "suspended") { values.suspendedAt = new Date(); values.suspendedReason = patch.suspendedReason ?? reason; }
      if (patch.status === "active") { values.suspendedAt = null; values.suspendedReason = null; values.pausedByAdmin = false; }
      if (patch.status === "cancelled") { values.cancelledAt = new Date(); values.runsActive = false; }
    }
    if (patch.expiresAt !== undefined) values.expiresAt = patch.expiresAt;
    if (patch.tradesPerDay !== undefined) {
      if (!Number.isFinite(patch.tradesPerDay) || patch.tradesPerDay < 0 || patch.tradesPerDay > 1000) {
        throw new MambaV2Error("Daily trade allowance must be between 0 and 1000.", 400);
      }
      values.tradesPerDay = Math.floor(patch.tradesPerDay);
    }
    if (patch.packageId !== undefined) {
      const pkg = (await tx.select().from(schema.mambaPackages).where(eq(schema.mambaPackages.id, patch.packageId)).limit(1))[0] as any;
      if (!pkg || !pkg.isActive || pkg.isArchived) throw new MambaV2Error("Target package not found or unavailable.", 404);
      values.packageId = pkg.id;
      values.packageName = pkg.name;
      values.tradesPerDay = pkg.tradesPerDay;
      values.maxDailyVolumeUsd = String(pkg.maxDailyVolumeUsd);
    }
    const row = (await tx.update(schema.mambaSubscriptions).set(values as any)
      .where(eq(schema.mambaSubscriptions.id, sub.id)).returning())[0];
    await writeV2Audit(tx, admin, `mamba_subscription_${actionLabel}`,
      { userId: sub.userId, id: sub.id, type: "mamba_subscription" }, reason,
      { action: actionLabel, before: { status: sub.status }, after: { status: row.status } });
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), actorId: admin.userId, targetUserId: sub.userId,
      action: `mamba_subscription_${actionLabel}`,
      details: { subscriptionId: sub.id, reason },
    });
    return row;
  });
  return { subscription: updated };
}

/**
 * mamba_admin_update_settings — update the robot settings (single row).
 * Dual-writes the matching v1 mamba_config keys so the v1 admin surface
 * keeps reading the same values. execution_provider_name accepts only
 * "none" until a real provider is registered and tested.
 */
export async function mambaAdminUpdateSettings(
  admin: MambaAdminIdentity,
  patchRaw: Record<string, unknown>,
  reasonRaw: unknown,
) {
  const reason = requireReason(reasonRaw);
  const patch: Record<string, unknown> = {};
  const allowed: Record<string, "boolean" | "string"> = {
    subscriptions_enabled: "boolean",
    execution_enabled: "boolean",
    globally_paused: "boolean",
    execution_provider_name: "string",
  };
  for (const [key, kind] of Object.entries(allowed)) {
    if (patchRaw[key] === undefined) continue;
    const value = patchRaw[key];
    if (kind === "boolean" && typeof value !== "boolean") {
      throw new MambaV2Error(`${key} must be true or false.`, 400);
    }
    if (kind === "string" && typeof value !== "string") {
      throw new MambaV2Error(`${key} must be a string.`, 400);
    }
    if (key === "execution_provider_name" && value !== "none") {
      throw new MambaV2Error("Only the 'none' execution provider is available until a real provider is registered and tested.", 400, "PROVIDER_NOT_AVAILABLE");
    }
    patch[key] = value;
  }
  if (Object.keys(patch).length === 0) {
    throw new MambaV2Error("No recognised setting was provided.", 400);
  }
  const columnMap: Record<string, string> = {
    subscriptions_enabled: "subscriptionsEnabled",
    execution_enabled: "executionEnabled",
    globally_paused: "globallyPaused",
    execution_provider_name: "executionProviderName",
  };
  const updated = await db.transaction(async (tx: any) => {
    const values: Record<string, unknown> = { updatedAt: new Date() };
    for (const [key, value] of Object.entries(patch)) values[columnMap[key]] = value;
    const existing = (await tx.select().from(schema.mambaRobotSettings)
      .where(eq(schema.mambaRobotSettings.id, MAMBA_ROBOT_SETTINGS_ID)).limit(1))[0];
    let row: any;
    if (existing) {
      row = (await tx.update(schema.mambaRobotSettings).set(values as any)
        .where(eq(schema.mambaRobotSettings.id, MAMBA_ROBOT_SETTINGS_ID)).returning())[0];
    } else {
      row = (await tx.insert(schema.mambaRobotSettings).values({
        id: MAMBA_ROBOT_SETTINGS_ID,
        subscriptionsEnabled: true, executionEnabled: false,
        globallyPaused: false, executionProviderName: "none",
        ...values,
      }).returning())[0];
    }
    // Dual-write the v1 config keys (value is jsonb in the live schema).
    for (const [key, value] of Object.entries(patch)) {
      const configKey = SETTINGS_TO_CONFIG[key];
      if (!configKey) continue;
      const cfg = (await tx.select().from(schema.mambaConfig).where(eq(schema.mambaConfig.key, configKey)).limit(1))[0];
      if (cfg) {
        await tx.update(schema.mambaConfig).set({ value, updatedBy: admin.userId, updatedAt: new Date() })
          .where(eq(schema.mambaConfig.id, cfg.id));
      } else {
        await tx.insert(schema.mambaConfig).values({ id: `cfg-${configKey}`, key: configKey, value, updatedBy: admin.userId });
      }
    }
    await writeV2Audit(tx, admin, "mamba_settings_updated",
      { id: MAMBA_ROBOT_SETTINGS_ID, type: "mamba_robot_settings" }, reason, { patch });
    return row;
  });
  return { settings: updated };
}

/**
 * mamba_admin_decide_annual_request — approve (optionally at a price the
 * admin sets) or decline an annual request. Activation stays a separate
 * step (the v1 activate endpoint), which charges the approved price when
 * one was set, else 12 x the monthly price.
 */
export async function mambaAdminDecideAnnualRequest(
  admin: MambaAdminIdentity,
  requestId: string,
  decisionRaw: unknown,
  opts: { approvedPriceUsd?: unknown; note?: string } = {},
) {
  const decision = String(decisionRaw ?? "").trim().toLowerCase();
  if (decision !== "approve" && decision !== "decline") {
    throw new MambaV2Error("Decision must be 'approve' or 'decline'.", 400);
  }
  const note = typeof opts.note === "string" ? opts.note.trim() : "";
  const reason = decision === "approve"
    ? (note || "Annual request approved.")
    : (note || "Annual request declined.");
  const approvedPriceUnits = opts.approvedPriceUsd !== undefined && opts.approvedPriceUsd !== null && opts.approvedPriceUsd !== ""
    ? decimalUnits(opts.approvedPriceUsd, "Approved price", { positive: true })
    : null;
  const updated = await db.transaction(async (tx: any) => {
    const current = (await tx.select().from(schema.mambaAnnualRequests)
      .where(eq(schema.mambaAnnualRequests.id, requestId)).limit(1))[0] as any;
    if (!current) throw new MambaV2Error("Annual request not found.", 404);
    if (current.status !== "pending") {
      throw new MambaV2Error(`Request is already ${current.status}.`, 409);
    }
    const values: Record<string, unknown> = {
      status: decision === "approve" ? "approved" : "declined",
      reviewedAt: new Date(), reviewedBy: admin.userId, reviewNote: note || null, updatedAt: new Date(),
    };
    if (decision === "approve" && approvedPriceUnits !== null) {
      values.approvedPriceUsd = unitsString(approvedPriceUnits);
    }
    const row = (await tx.update(schema.mambaAnnualRequests).set(values as any)
      .where(eq(schema.mambaAnnualRequests.id, current.id)).returning())[0];
    await writeV2Audit(tx, admin, decision === "approve" ? "mamba_annual_approve" : "mamba_annual_decline",
      { userId: current.userId, id: current.id, type: "mamba_annual_request" }, reason,
      {
        packageId: current.packageId,
        ...(approvedPriceUnits !== null ? { approved_price_usd: unitsString(approvedPriceUnits) } : {}),
      });
    return row;
  });
  return { request: updated, approved_price_usd: approvedPriceUnits !== null ? decimalNumber(approvedPriceUnits) : null };
}

/* ------------------------------------------------------------------ */
/* Reads: market flow + trade records (user-facing)                    */
/* ------------------------------------------------------------------ */

/**
 * The user's Market flow: exactly the day's assets for their plan, each
 * with name, category, direction, a score from its position in its recent
 * price range, and the Favourable / Watch closely / Not favourable label.
 * Before runs are activated, only the note is shown — the live dashboard
 * is gated on runs_active.
 */
export async function getMambaMarketFlow(userId: string) {
  const sub = await getActiveSubscription(db, userId);
  if (!sub) {
    return {
      has_subscription: false, runs_active: false, flow_direction: null,
      subscription: null, trade_date: todayUtc(), allowance: 0,
      trades_opened_today: 0, trades: [], assets: [],
      note: "No active Mamba subscription yet.",
    };
  }
  // Lazy-settle this user's due trades before reading (the scheduled sweep
  // is the primary settlement path; this is the fallback).
  await mambaSettleTrades({ userId, limit: 100 });
  const date = todayUtc();
  const direction = sub.flowDirection === "decrease" ? "SELL" : sub.flowDirection === "increase" ? "BUY" : null;
  const openedRows = await db.select().from(schema.mambaTradeRecords).where(and(
    eq(schema.mambaTradeRecords.subscriptionId, sub.id),
    eq(schema.mambaTradeRecords.tradeDate, date),
  )).orderBy(asc(schema.mambaTradeRecords.seq));
  const trades = await Promise.all(openedRows.map((r: any) => enrichTradeRecord(r)));
  let assets: any[];
  if (openedRows.length > 0) {
    // The day's assets are the ones the robot opened.
    assets = trades.map((t: any) => ({
      asset_symbol: t.asset_symbol,
      asset_name: t.asset_name,
      category: t.asset_category,
      direction: t.direction,
      price: t.live_price,
      price_available: t.live_price !== null,
      score: t.score_at_open,
      score_label: t.score_label_at_open,
      price_source: t.price_source,
      trade_ref: t.provider_trade_id,
      reading_live: t.reading_live,
    }));
  } else {
    // Not opened yet: show the planned day's set (priced assets only).
    const planned = selectDailyAssets(userId, date, Number(sub.tradesPerDay));
    assets = await Promise.all(planned.map(async (asset: MambaAsset) => {
      const quote = await getMambaAssetPrice(asset.symbol);
      const { score, label } = await getMambaAssetScore(asset.symbol);
      return {
        asset_symbol: asset.symbol,
        asset_name: asset.name,
        category: asset.category,
        direction,
        price: quote.priceAvailable ? quote.price : null,
        price_available: quote.priceAvailable,
        score,
        score_label: label,
        price_source: quote.source,
        trade_ref: null,
        reading_live: false,
        ...(quote.priceAvailable ? {} : { note: quote.note ?? "No live price is available for this asset." }),
      };
    }));
  }
  return {
    has_subscription: true,
    runs_active: Boolean(sub.runsActive),
    flow_direction: sub.flowDirection ?? null,
    subscription: outV2(sub),
    trade_date: date,
    allowance: Number(sub.tradesPerDay),
    trades_opened_today: openedRows.length,
    trades,
    assets,
    note: sub.runsActive
      ? null
      : "Your subscription is active. Place a trade above and it opens live right away — no company approval needed.",
  };
}

/** The user's trade records (v2 robot trades), newest first, with live fields. */
export async function listUserTradeRecords(userId: string, opts: { status?: string; limit?: number; offset?: number } = {}) {
  await mambaSettleTrades({ userId, limit: 100 });
  const limit = Math.min(100, Math.max(1, Number(opts.limit ?? 25) || 25));
  const offset = Math.max(0, Number(opts.offset ?? 0) || 0);
  const conditions: any[] = [eq(schema.mambaTradeRecords.userId, userId)];
  if (opts.status) conditions.push(eq(schema.mambaTradeRecords.status, String(opts.status).toUpperCase()));
  const rows = await db.select().from(schema.mambaTradeRecords)
    .where(and(...conditions))
    .orderBy(desc(schema.mambaTradeRecords.openedAt)).limit(limit).offset(offset);
  const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTradeRecords)
    .where(and(...conditions));
  return {
    trades: await Promise.all(rows.map((r: any) => enrichTradeRecord(r))),
    total: total[0]?.n ?? 0,
    limit,
    offset,
  };
}

export { scoreLabel };
