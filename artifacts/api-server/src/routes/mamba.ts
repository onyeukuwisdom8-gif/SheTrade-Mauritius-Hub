/**
 * MAMBA ROBOT — API router (mounted at /api/nova/mamba).
 *
 * User endpoints: status, packages, quote, subscribe, annual requests, trades.
 * Admin endpoints (requireAdminMfa, same as the rest of Nova): overview,
 * subscriptions, trades, packages, config, audit log, CSV export.
 *
 * HONESTY RULE: no live execution provider is configured. Placed trades are
 * recorded as trade intents with execution_status =
 * "awaiting_live_execution_configuration". Opening/closing price, result and
 * pnl stay NULL until a real provider executes the trade. The subscription,
 * wallet, allowance, admin and history systems are fully real.
 *
 * Money is handled with the same BigInt decimal helpers as nova.ts
 * (scale 8). Wallet deductions run inside a DB transaction behind a
 * pg_advisory_xact_lock on the user id, and every deduction carries an
 * idempotency key so a retried request can never double-charge.
 */
import { Router, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { getCurrentMarketPrice } from "../market-stream";
import { findMambaAssetByNormalized, getMambaAssetPrice } from "../lib/mamba-prices";
import { hasServerAuthorizedAdminAccess } from "../lib/admin-security";
import { isDatabaseFailure } from "../lib/database-errors";
import {
  getMambaExecutionProvider,
  isMambaExecutionConfigured,
  type MambaDirection,
} from "../lib/mamba-execution";
import {
  MambaV2Error,
  enrichTradeRecord,
  getMambaMarketFlow,
  getMambaRobotSettings,
  listUserTradeRecords,
  mambaAdminDecideAnnualRequest,
  mambaAdminSetRuns,
  mambaAdminSetTradeTarget,
  mambaAdminStopRuns,
  mambaAdminUpdateSettings,
  mambaOpenDailyTrades,
  mambaSettleTrades,
  mambaSubscribe,
  outV2,
} from "../lib/mamba-v2";

const mamba = Router();

/** User-facing label for the unconfigured execution state. Use it verbatim in the UI. */
export const MAMBA_EXECUTION_PENDING_LABEL = "Awaiting live execution configuration";
export const MAMBA_EXECUTION_PENDING_STATUS = "awaiting_live_execution_configuration";

class MambaError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "MambaError";
  }
}

/* ------------------------------------------------------------------ */
/* Auth (mirrors nova.ts)                                              */
/* ------------------------------------------------------------------ */

type MambaIdentity = {
  userId: string | null;
  clerkUserId: string | null;
  isAdmin: boolean;
  profileEmail: string | null;
  profileStatus: string | null;
  claims: any;
  databaseUnavailable: boolean;
};

async function mambaAuth(req: Request): Promise<MambaIdentity> {
  const a = getAuth(req);
  const claims = a.sessionClaims as any;
  if (!a.userId) {
    return { userId: null, clerkUserId: null, isAdmin: false, profileEmail: null, profileStatus: null, claims, databaseUnavailable: false };
  }
  try {
    const p = (await db.select().from(schema.profiles).where(or(
      eq(schema.profiles.id, a.userId),
      eq(schema.profiles.userId, a.userId),
    )).orderBy(asc(schema.profiles.createdAt), asc(schema.profiles.id)).limit(1))[0] as any;
    return {
      userId: p?.id ?? a.userId,
      clerkUserId: a.userId,
      isAdmin: Boolean(p?.isAdmin || p?.role === "ADMIN" || p?.role === "SUPER_ADMIN"),
      profileEmail: p?.email ?? null,
      profileStatus: p?.status ?? null,
      claims,
      databaseUnavailable: false,
    };
  } catch (error) {
    req.log.warn({ err: error, clerkUserId: a.userId }, "Mamba profile lookup unavailable");
    return { userId: a.userId, clerkUserId: a.userId, isAdmin: false, profileEmail: null, profileStatus: null, claims, databaseUnavailable: true };
  }
}

function respondDbUnavailable(res: Response) {
  res.status(503).json({
    error: "The production database is currently unavailable. Please try again later.",
    code: "PRODUCTION_DATABASE_UNAVAILABLE",
  });
}

async function requireMambaAdmin(req: Request, res: Response, identity?: MambaIdentity) {
  const actor = identity ?? await mambaAuth(req);
  if (actor.databaseUnavailable) { respondDbUnavailable(res); return null; }
  if (!actor.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  if (!actor.isAdmin) { res.status(403).json({ error: "Administrator access required." }); return null; }
  if (!hasServerAuthorizedAdminAccess(actor.isAdmin, actor.profileEmail, actor.claims)) {
    res.status(403).json({ error: "A recent verified second factor is required for administrator access.", code: "ADMIN_MFA_REQUIRED" });
    return null;
  }
  return actor;
}

async function requireMambaUser(req: Request, res: Response): Promise<string | null> {
  const identity = await mambaAuth(req);
  if (identity.databaseUnavailable) { respondDbUnavailable(res); return null; }
  if (!identity.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  return identity.userId;
}

async function requireMambaActiveUser(req: Request, res: Response): Promise<string | null> {
  const identity = await mambaAuth(req);
  if (identity.databaseUnavailable) { respondDbUnavailable(res); return null; }
  if (!identity.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  if (!identity.isAdmin && String(identity.profileStatus ?? "").toUpperCase() !== "ACTIVE") {
    res.status(403).json({
      error: "Your account is under review. Financial access will be enabled after administrator approval.",
      code: "ACCOUNT_UNDER_REVIEW",
    });
    return null;
  }
  return identity.userId;
}

/* ------------------------------------------------------------------ */
/* Money + output helpers (same conventions as nova.ts)                */
/* ------------------------------------------------------------------ */

const decimalScale = 8n;
function decimalUnits(value: unknown, label: string, { positive = false, nonNegative = false } = {}) {
  const raw = String(value ?? "").trim();
  if (!/^-?(?:\d+)(?:\.\d{1,8})?$/.test(raw)) throw new MambaError(`${label} must be a finite decimal number.`);
  const negative = raw.startsWith("-");
  if (negative && (positive || nonNegative)) throw new MambaError(`${label} must not be negative.`);
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = unsigned.split(".");
  const units = BigInt(whole) * 10n ** decimalScale + BigInt(fraction.padEnd(Number(decimalScale), "0") || "0");
  if (positive && units <= 0n) throw new MambaError(`${label} must be positive.`);
  if (nonNegative && units < 0n) throw new MambaError(`${label} must not be negative.`);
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
  "openingPrice", "closingPrice", "pnl", "fee", "cashBalance", "availableBalance",
  "totalBalance", "tradingBalance",
  // MAMBA ROBOT v2 fields
  "chargedAmount", "mambaBalance", "stakeAmount", "scoreAtOpen",
  "targetPrice", "resultAmount", "approvedPriceUsd",
]);
const out = (row: Record<string, unknown>) => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [
    snake(key),
    moneyFields.has(key) && value != null ? Number(value) : value,
  ]),
);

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
async function syncCanonicalWallet(tx: any, userId: string, values: { cash: bigint; trading: bigint; total: bigint; available: bigint }) {
  const wallet = (await tx.select().from(schema.wallets).where(eq(schema.wallets.userId, userId))
    .orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id)).limit(1))[0];
  const patch = {
    cashBalance: unitsString(values.cash), tradingBalance: unitsString(values.trading),
    totalBalance: unitsString(values.total), availableBalance: unitsString(values.available),
    updatedAt: new Date(),
  };
  if (wallet) {
    await tx.update(schema.wallets).set(patch).where(eq(schema.wallets.id, wallet.id));
  } else {
    await tx.insert(schema.wallets).values({ id: crypto.randomUUID(), userId, ...patch });
  }
}

/* ------------------------------------------------------------------ */
/* Config (mamba_config table, with safe defaults)                     */
/* ------------------------------------------------------------------ */

export const MAMBA_CONFIG_DEFAULTS: Record<string, unknown> = {
  global_trading_paused: false,
  emergency_shutdown: false,
  new_subscriptions_enabled: true,
  automated_execution_enabled: false,
  permitted_assets: ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "BTCUSD", "ETHUSD"],
  allowed_durations_minutes: [1, 5, 15, 30, 60, 240],
  max_risk_per_trade_pct: 2,
  daily_reset_timezone: "UTC",
  execution_provider: "none",
};

async function getMambaConfig(): Promise<Record<string, any>> {
  const rows = await db.select().from(schema.mambaConfig);
  const config: Record<string, any> = { ...MAMBA_CONFIG_DEFAULTS };
  for (const row of rows as any[]) {
    if (row.key) config[row.key] = row.value;
  }
  return config;
}

const CONFIG_VALUE_KIND: Record<string, "boolean" | "string[]" | "number[]" | "number" | "string"> = {
  global_trading_paused: "boolean",
  emergency_shutdown: "boolean",
  new_subscriptions_enabled: "boolean",
  automated_execution_enabled: "boolean",
  permitted_assets: "string[]",
  allowed_durations_minutes: "number[]",
  max_risk_per_trade_pct: "number",
  daily_reset_timezone: "string",
  execution_provider: "string",
};

/* ------------------------------------------------------------------ */
/* Shared Mamba helpers                                                */
/* ------------------------------------------------------------------ */

/** UTC calendar day (YYYY-MM-DD). Daily allowances reset on UTC midnight. */
function todayUtc(): string {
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
  // Sweep expired rows only on the pool connection; inside a transaction the
  // expiry flip happens on the same tx below, so we never block on ourselves.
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

async function getOrCreateAllowance(tx: any, userId: string, subscription: any) {
  const date = todayUtc();
  const existing = (await tx.select().from(schema.mambaDailyAllowances).where(and(
    eq(schema.mambaDailyAllowances.userId, userId),
    eq(schema.mambaDailyAllowances.allowanceDate, date),
  )).limit(1))[0];
  if (existing) return existing;
  const row = {
    id: crypto.randomUUID(), userId, subscriptionId: subscription.id,
    allowanceDate: date, tradesLimit: subscription.tradesPerDay, tradesUsed: 0,
    resetAt: nextUtcMidnight(),
  };
  await tx.insert(schema.mambaDailyAllowances).values(row).onConflictDoNothing();
  return (await tx.select().from(schema.mambaDailyAllowances).where(and(
    eq(schema.mambaDailyAllowances.userId, userId),
    eq(schema.mambaDailyAllowances.allowanceDate, date),
  )).limit(1))[0];
}

async function writeAuditLog(
  tx: any,
  admin: { userId: string | null; profileEmail: string | null },
  action: string,
  target: { userId?: string | null; id?: string | null; type?: string | null },
  reason?: string | null,
  details?: Record<string, unknown>,
) {
  await tx.insert(schema.mambaAuditLogs).values({
    id: crypto.randomUUID(),
    adminId: admin.userId ?? "unknown",
    adminEmail: admin.profileEmail,
    action,
    targetUserId: target.userId ?? null,
    targetId: target.id ?? null,
    targetType: target.type ?? null,
    reason: reason ?? null,
    details: details ?? {},
  });
}

function mambaErrorHandler(error: unknown, req: Request, res: Response) {
  if (error instanceof MambaError || error instanceof MambaV2Error) {
    res.status(error.statusCode).json({
      error: error.message,
      ...(error.code ? { code: error.code } : {}),
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }
  if (isDatabaseFailure(error)) { respondDbUnavailable(res); return; }
  req.log.error({ err: error }, "Mamba API operation failed");
  res.status(500).json({ error: "An unexpected server error occurred." });
}

function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/* ------------------------------------------------------------------ */
/* Public config (no secrets)                                          */
/* ------------------------------------------------------------------ */

mamba.get("/config/public", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const config = await getMambaConfig();
    res.json({
      execution_configured: isMambaExecutionConfigured(),
      execution_provider: String(config.execution_provider ?? "none"),
      execution_label: MAMBA_EXECUTION_PENDING_LABEL,
      global_trading_paused: Boolean(config.global_trading_paused),
      emergency_shutdown: Boolean(config.emergency_shutdown),
      new_subscriptions_enabled: Boolean(config.new_subscriptions_enabled),
      automated_execution_enabled: Boolean(config.automated_execution_enabled),
      permitted_assets: (config.permitted_assets ?? []) as string[],
      allowed_durations_minutes: (config.allowed_durations_minutes ?? []) as number[],
      daily_reset_timezone: String(config.daily_reset_timezone ?? "UTC"),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: status                                                        */
/* ------------------------------------------------------------------ */

mamba.get("/status", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    await expireDueSubscriptions();
    const config = await getMambaConfig();
    const subscription = (await db.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.userId, userId))
      .orderBy(desc(schema.mambaSubscriptions.activatedAt)).limit(1))[0] as any;
    const active = subscription?.status === "active" ? subscription : null;
    let allowance: any = null;
    if (active) {
      const date = todayUtc();
      allowance = (await db.select().from(schema.mambaDailyAllowances).where(and(
        eq(schema.mambaDailyAllowances.userId, userId),
        eq(schema.mambaDailyAllowances.allowanceDate, date),
      )).limit(1))[0] as any;
      if (!allowance) {
        allowance = {
          allowance_date: date, trades_limit: active.tradesPerDay, trades_used: 0,
          reset_at: nextUtcMidnight().toISOString(),
        };
      } else {
        allowance = out(allowance as any);
      }
    }
    const tradeCounts = await db.select({
      status: schema.mambaTrades.status,
      n: sql<number>`count(*)::int`,
    }).from(schema.mambaTrades).where(eq(schema.mambaTrades.userId, userId))
      .groupBy(schema.mambaTrades.status);
    const totals = { total: 0, completed: 0, pending: 0, failed: 0, cancelled: 0 };
    for (const row of tradeCounts) {
      totals.total += row.n;
      if (row.status === "completed") totals.completed = row.n;
      if (row.status === "pending" || row.status === "executing") totals.pending += row.n;
      if (row.status === "failed") totals.failed = row.n;
      if (row.status === "cancelled") totals.cancelled = row.n;
    }
    const portfolio = await getCanonicalPortfolio(db, userId);
    const wallet = await getCanonicalWallet(db, userId);
    const walletBalance = Number(portfolio?.availableBalance ?? portfolio?.cashBalance ?? wallet?.availableBalance ?? wallet?.cashBalance ?? 0);
    // MAMBA ROBOT v2: the Mamba balance is the Mamba-earmarked slice of the
    // account (portfolios.mamba_balance, mirrored onto wallets).
    const mambaBalance = Number(portfolio?.mambaBalance ?? wallet?.mambaBalance ?? 0);
    const annualRequests = await db.select().from(schema.mambaAnnualRequests)
      .where(eq(schema.mambaAnnualRequests.userId, userId))
      .orderBy(desc(schema.mambaAnnualRequests.requestedAt)).limit(10);
    res.json({
      execution_configured: isMambaExecutionConfigured(),
      execution_label: MAMBA_EXECUTION_PENDING_LABEL,
      global_trading_paused: Boolean(config.global_trading_paused),
      emergency_shutdown: Boolean(config.emergency_shutdown),
      new_subscriptions_enabled: Boolean(config.new_subscriptions_enabled),
      subscription: subscription ? out(subscription) : null,
      allowance: allowance
        ? {
            date: allowance.allowance_date,
            limit: Number(allowance.trades_limit),
            used: Number(allowance.trades_used),
            remaining: Math.max(0, Number(allowance.trades_limit) - Number(allowance.trades_used)),
            reset_at: allowance.reset_at instanceof Date ? allowance.reset_at.toISOString() : allowance.reset_at,
            next_trade_available: Number(allowance.trades_used) < Number(allowance.trades_limit)
              ? "now"
              : (allowance.reset_at instanceof Date ? allowance.reset_at.toISOString() : allowance.reset_at),
          }
        : null,
      totals,
      wallet_balance: walletBalance,
      mamba_balance: mambaBalance,
      annual_requests: annualRequests.map((r: any) => out(r)),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: packages                                                      */
/* ------------------------------------------------------------------ */

mamba.get("/packages", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const search = String(req.query.search ?? "").trim();
    const conditions = [
      eq(schema.mambaPackages.isActive, true),
      eq(schema.mambaPackages.isArchived, false),
    ];
    if (search) conditions.push(ilike(schema.mambaPackages.name, `%${search}%`));
    const rows = await db.select().from(schema.mambaPackages)
      .where(and(...conditions))
      .orderBy(asc(schema.mambaPackages.sortOrder), asc(schema.mambaPackages.priceUsd));
    res.json({ packages: rows.map((r: any) => out(r)), count: rows.length });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.get("/packages/:id", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const row = (await db.select().from(schema.mambaPackages)
      .where(eq(schema.mambaPackages.id, req.params.id)).limit(1))[0] as any;
    if (!row || !row.isActive || row.isArchived) {
      res.status(404).json({ error: "Subscription package not found." });
      return;
    }
    res.json({ package: out(row) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: live quote (platform market data only — never invented)        */
/* ------------------------------------------------------------------ */

mamba.get("/quote", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const symbol = normalizeSymbol(String(req.query.symbol ?? ""));
    if (!symbol) { res.status(400).json({ error: "A market symbol is required." }); return; }
    // MAMBA ROBOT v2 assets are priced ONLY from real feeds (ECB daily,
    // Polymarket, TwelveData) — never the simulated platform stream. The
    // v2 live-value chart polls this endpoint, so a simulated price must
    // never reach a v2 trade here. Other symbols keep the legacy stream
    // behaviour (v1 display only; v1 trades never execute or settle).
    const v2Asset = findMambaAssetByNormalized(symbol);
    if (v2Asset) {
      const quote = await getMambaAssetPrice(v2Asset.symbol);
      res.json({
        symbol,
        price: quote.priceAvailable ? quote.price : null,
        price_available: quote.priceAvailable,
        source: quote.source,
        as_of: quote.asOf ?? new Date().toISOString(),
        ...(quote.priceAvailable ? {} : { note: quote.note ?? "No live price is available for this asset right now." }),
      });
      return;
    }
    const raw = getCurrentMarketPrice(symbol, userId);
    const price = typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : null;
    res.json({
      symbol,
      price,
      price_available: price !== null,
      source: "platform-market-stream",
      as_of: new Date().toISOString(),
      ...(price === null ? { note: "No live price is available for this asset right now." } : {}),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Wallet deduction (shared by subscribe + annual activation)          */
/* ------------------------------------------------------------------ */

async function chargeWallet(
  tx: any,
  userId: string,
  priceUnits: bigint,
  opts: { description: string; reference: string; idempotencyKey: string; metadata?: Record<string, unknown> },
) {
  const portfolio = await getCanonicalPortfolio(tx, userId);
  const wallet = await getCanonicalWallet(tx, userId);
  const source: any = portfolio ?? wallet;
  if (!source) {
    throw new MambaError("No wallet found. Fund your account first.", 402, "NO_WALLET");
  }
  const cash = decimalUnits(source.cashBalance ?? "0", "Cash balance", { nonNegative: true });
  const available = decimalUnits(source.availableBalance ?? source.cashBalance ?? "0", "Available balance", { nonNegative: true });
  const trading = decimalUnits(source.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  if (cash < priceUnits || available < priceUnits) {
    throw new MambaError("INSUFFICIENT WALLET BALANCE", 402, "INSUFFICIENT_WALLET_BALANCE", {
      balance: decimalNumber(available),
      price: decimalNumber(priceUnits),
      shortfall: decimalNumber(priceUnits - available),
    });
  }
  const newCash = cash - priceUnits;
  const newAvailable = available - priceUnits;
  const newTotal = newCash + trading;
  const currency = String(source.currency ?? "USD").toUpperCase();
  if (portfolio) {
    await tx.update(schema.portfolios).set({
      cashBalance: unitsString(newCash),
      availableBalance: unitsString(newAvailable),
      totalBalance: unitsString(newTotal),
    }).where(eq(schema.portfolios.id, portfolio.id));
  } else {
    await tx.update(schema.wallets).set({
      cashBalance: unitsString(newCash),
      availableBalance: unitsString(newAvailable),
      totalBalance: unitsString(newTotal),
    }).where(eq(schema.wallets.id, wallet.id));
  }
  await syncCanonicalWallet(tx, userId, { cash: newCash, trading, total: newTotal, available: newAvailable });
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId, amount: unitsString(-priceUnits),
    type: "mamba_subscription", description: opts.description, status: "completed",
    reference: opts.reference,
    metadata: { direction: "debit", balanceAfter: unitsString(newCash), ...(opts.metadata ?? {}) },
  });
  await tx.insert(schema.accountingEvents).values({
    id: crypto.randomUUID(), userId, eventType: "MAMBA_SUBSCRIPTION",
    amount: unitsString(-priceUnits), direction: "debit", currency,
    balanceAfter: unitsString(newCash), availableAfter: unitsString(newAvailable),
    source: "mamba", idempotencyKey: opts.idempotencyKey,
    metadata: { reference: opts.reference, ...(opts.metadata ?? {}) },
  });
  return { newCash: decimalNumber(newCash), newAvailable: decimalNumber(newAvailable), newTotal: decimalNumber(newTotal), currency };
}

/* ------------------------------------------------------------------ */
/* User: subscribe / renew / upgrade                                   */
/* ------------------------------------------------------------------ */

mamba.post("/subscribe", async (req, res) => {
  try {
    const userId = await requireMambaActiveUser(req, res);
    if (!userId) return;
    // MAMBA ROBOT v2: a `term` switches to the Subscribe flow — four plans
    // paid from the Mamba balance (Monthly / Quarterly / Half year / Annual),
    // starting immediately ACTIVE. Without `term` the legacy v1 flow below
    // runs unchanged (purchase / renewal / upgrade, 30 days).
    const term = req.body?.term;
    if (typeof term === "string" && term.trim()) {
      const packageId = String(req.body?.package_id ?? req.body?.packageId ?? "").trim();
      if (!packageId) { res.status(400).json({ error: "A subscription package is required." }); return; }
      const idempotencyKey = String(req.body?.idempotency_key ?? req.body?.idempotencyKey ?? "").trim() || crypto.randomUUID();
      const result = await mambaSubscribe(userId, packageId, term, idempotencyKey);
      res.status(201).json({
        subscription: result.subscription ? out(result.subscription as any) : null,
        type: result.type,
        term: result.term,
        charged_amount: result.charged_amount,
        balance: result.balances,
        duplicate: (result as any).duplicate ?? false,
        idempotency_key: idempotencyKey,
      });
      return;
    }
    const config = await getMambaConfig();
    if (!config.new_subscriptions_enabled) {
      res.status(403).json({ error: "New Mamba subscriptions are currently disabled.", code: "SUBSCRIPTIONS_DISABLED" });
      return;
    }
    const packageId = String(req.body?.package_id ?? req.body?.packageId ?? "").trim();
    if (!packageId) { res.status(400).json({ error: "A subscription package is required." }); return; }
    const idempotencyKey = String(req.body?.idempotency_key ?? req.body?.idempotencyKey ?? "").trim() || crypto.randomUUID();
    const pkg = (await db.select().from(schema.mambaPackages)
      .where(eq(schema.mambaPackages.id, packageId)).limit(1))[0] as any;
    if (!pkg || !pkg.isActive || pkg.isArchived) {
      res.status(404).json({ error: "Subscription package not found or unavailable." });
      return;
    }
    // Idempotency: a retried request returns the original result, never a second charge.
    const existingTx = (await db.select().from(schema.mambaSubscriptionTransactions)
      .where(eq(schema.mambaSubscriptionTransactions.idempotencyKey, idempotencyKey)).limit(1))[0] as any;
    if (existingTx?.subscriptionId) {
      const sub = (await db.select().from(schema.mambaSubscriptions)
        .where(eq(schema.mambaSubscriptions.id, existingTx.subscriptionId)).limit(1))[0] as any;
      res.json({ subscription: sub ? out(sub) : null, type: existingTx.type, duplicate: true, idempotency_key: idempotencyKey });
      return;
    }
    const priceUnits = decimalUnits(pkg.priceUsd, "Subscription price", { positive: true });
    const result = await db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
      const dup = (await tx.select().from(schema.mambaSubscriptionTransactions)
        .where(eq(schema.mambaSubscriptionTransactions.idempotencyKey, idempotencyKey)).limit(1))[0];
      if (dup) throw new MambaError("This purchase was already processed.", 409, "DUPLICATE_PURCHASE");
      const current = (await tx.select().from(schema.mambaSubscriptions)
        .where(eq(schema.mambaSubscriptions.userId, userId))
        .orderBy(desc(schema.mambaSubscriptions.activatedAt)).limit(1))[0] as any;
      const now = new Date();
      const durationMs = Number(pkg.durationDays) * 24 * 60 * 60 * 1000;
      let type = "purchase";
      let subscriptionId = crypto.randomUUID();
      let activatedAt = now;
      let expiresAt = new Date(now.getTime() + durationMs);
      if (current && current.status === "active") {
        if (current.packageId === pkg.id) {
          type = "renewal";
          subscriptionId = current.id;
          activatedAt = new Date(current.activatedAt);
          // Renewal extends from the current expiry so no paid days are lost.
          expiresAt = new Date(Math.max(new Date(current.expiresAt).getTime(), now.getTime()) + durationMs);
        } else {
          type = "upgrade";
          subscriptionId = current.id;
          activatedAt = now;
          expiresAt = new Date(now.getTime() + durationMs);
        }
      } else if (current) {
        type = current.packageId === pkg.id ? "renewal" : "purchase";
        subscriptionId = current.id;
        activatedAt = now;
        expiresAt = new Date(now.getTime() + durationMs);
      }
      const balances = await chargeWallet(tx, userId, priceUnits, {
        description: `Mamba Robot ${type}: ${pkg.name} ($${Number(pkg.priceUsd).toLocaleString("en-US")})`,
        reference: subscriptionId,
        idempotencyKey,
        metadata: { packageId: pkg.id, packageName: pkg.name, mambaType: type },
      });
      const subValues = {
        userId,
        packageId: pkg.id,
        packageName: pkg.name,
        status: "active",
        pricePaidUsd: String(pkg.priceUsd),
        currency: "USD",
        isAnnual: false,
        tradesPerDay: pkg.tradesPerDay,
        maxDailyVolumeUsd: String(pkg.maxDailyVolumeUsd),
        activatedAt,
        expiresAt,
        suspendedAt: null,
        cancelledAt: null,
        suspendedReason: null,
        pausedByAdmin: false,
        updatedAt: now,
      };
      let subscription: any;
      if (current && (type === "renewal" || type === "upgrade" || current.id === subscriptionId)) {
        subscription = (await tx.update(schema.mambaSubscriptions).set(subValues)
          .where(eq(schema.mambaSubscriptions.id, subscriptionId)).returning())[0];
      } else {
        subscription = (await tx.insert(schema.mambaSubscriptions).values({ id: subscriptionId, ...subValues }).returning())[0];
      }
      await tx.insert(schema.mambaSubscriptionTransactions).values({
        id: crypto.randomUUID(), userId, subscriptionId: subscription.id,
        type, amount: String(pkg.priceUsd), currency: "USD", status: "completed",
        idempotencyKey, metadata: { packageId: pkg.id, packageName: pkg.name },
      });
      await tx.insert(schema.notifications).values({
        id: crypto.randomUUID(), userId,
        title: type === "renewal" ? "Mamba Robot subscription renewed" : type === "upgrade" ? "Mamba Robot subscription upgraded" : "Mamba Robot subscription activated",
        message: `${pkg.name} is active until ${expiresAt.toISOString().slice(0, 10)}. ${pkg.tradesPerDay} Mamba trades per day.`,
        type: "mamba_subscription", read: false,
        metadata: { subscriptionId: subscription.id, packageId: pkg.id },
      });
      await tx.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), userId, actorId: userId, targetUserId: userId,
        action: `mamba_subscription_${type}`,
        details: { subscriptionId: subscription.id, packageId: pkg.id, price: String(pkg.priceUsd), idempotencyKey },
      });
      return { subscription, type, balances };
    });
    res.status(201).json({
      subscription: out(result.subscription),
      type: result.type,
      balance: result.balances,
      idempotency_key: idempotencyKey,
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: annual subscription requests                                  */
/* ------------------------------------------------------------------ */

mamba.get("/annual-requests", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const rows = await db.select().from(schema.mambaAnnualRequests)
      .where(eq(schema.mambaAnnualRequests.userId, userId))
      .orderBy(desc(schema.mambaAnnualRequests.requestedAt)).limit(50);
    res.json({ requests: rows.map((r: any) => out(r)) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/annual-request", async (req, res) => {
  try {
    const userId = await requireMambaActiveUser(req, res);
    if (!userId) return;
    const packageId = String(req.body?.package_id ?? req.body?.packageId ?? "").trim();
    if (!packageId) { res.status(400).json({ error: "A subscription package is required." }); return; }
    const pkg = (await db.select().from(schema.mambaPackages)
      .where(eq(schema.mambaPackages.id, packageId)).limit(1))[0] as any;
    if (!pkg || !pkg.isActive || pkg.isArchived) {
      res.status(404).json({ error: "Subscription package not found or unavailable." });
      return;
    }
    const pending = (await db.select().from(schema.mambaAnnualRequests).where(and(
      eq(schema.mambaAnnualRequests.userId, userId),
      eq(schema.mambaAnnualRequests.packageId, packageId),
      eq(schema.mambaAnnualRequests.status, "pending"),
    )).limit(1))[0];
    if (pending) {
      res.status(409).json({ error: "You already have a pending annual request for this package.", code: "ANNUAL_REQUEST_PENDING" });
      return;
    }
    // Annual price: 12 x the monthly price. Payment is only taken after an
    // administrator approves the request (see admin annual activation).
    const annualPriceUsd = Number(pkg.priceUsd) * 12;
    const row = (await db.insert(schema.mambaAnnualRequests).values({
      id: crypto.randomUUID(), userId, packageId: pkg.id, packageName: pkg.name,
      status: "pending",
      metadata: { annualPriceUsd, monthlyPriceUsd: Number(pkg.priceUsd) },
    }).returning())[0];
    res.status(201).json({
      request: out(row as any),
      annual_price_usd: annualPriceUsd,
      note: "Annual subscriptions require administrator approval. You will be notified when your request is reviewed.",
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: trades (history + place a trade intent)                       */
/* ------------------------------------------------------------------ */

mamba.get("/trades", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const status = String(req.query.status ?? "").trim().toLowerCase();
    const conditions = [eq(schema.mambaTrades.userId, userId)];
    if (status) conditions.push(eq(schema.mambaTrades.status, status));
    const rows = await db.select().from(schema.mambaTrades)
      .where(and(...conditions))
      .orderBy(desc(schema.mambaTrades.placedAt)).limit(limit).offset(offset);
    const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTrades)
      .where(and(...conditions));
    res.json({ trades: rows.map((r: any) => out(r)), total: total[0]?.n ?? 0, limit, offset });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/trades", async (req, res) => {
  try {
    const userId = await requireMambaActiveUser(req, res);
    if (!userId) return;
    const config = await getMambaConfig();
    if (config.emergency_shutdown) {
      res.status(403).json({ error: "Mamba Robot trading is under an emergency shutdown.", code: "EMERGENCY_SHUTDOWN" });
      return;
    }
    if (config.global_trading_paused) {
      res.status(403).json({ error: "Mamba Robot trading is paused.", code: "TRADING_PAUSED" });
      return;
    }
    const symbol = normalizeSymbol(String(req.body?.symbol ?? ""));
    const directionRaw = String(req.body?.direction ?? "").trim().toLowerCase();
    const direction: MambaDirection = directionRaw === "short" || directionRaw === "sell" ? "short" : directionRaw === "long" || directionRaw === "buy" ? "long" : "" as any;
    const durationMinutes = Number(req.body?.duration_minutes ?? req.body?.durationMinutes);
    if (!symbol) { res.status(400).json({ error: "A trading asset is required." }); return; }
    if (direction !== "long" && direction !== "short") { res.status(400).json({ error: "Trade direction must be long or short." }); return; }
    const permittedAssets = (config.permitted_assets ?? []) as string[];
    if (permittedAssets.length && !permittedAssets.includes(symbol)) {
      res.status(400).json({ error: `${symbol} is not a permitted Mamba Robot asset.`, code: "ASSET_NOT_PERMITTED" });
      return;
    }
    const allowedDurations = (config.allowed_durations_minutes ?? []) as number[];
    if (allowedDurations.length && !allowedDurations.includes(durationMinutes)) {
      res.status(400).json({ error: `Trade duration must be one of: ${allowedDurations.join(", ")} minutes.`, code: "DURATION_NOT_ALLOWED" });
      return;
    }
    // Asset must be a visible instrument on the platform (same rule as trading).
    const instrumentRows = await db.select({ id: schema.marketInstruments.id }).from(schema.marketInstruments).limit(1);
    if (instrumentRows.length) {
      const visible = (await db.select({ id: schema.marketInstruments.id }).from(schema.marketInstruments).where(and(
        eq(schema.marketInstruments.symbol, symbol),
        eq(schema.marketInstruments.active, true),
        eq(schema.marketInstruments.isVisible, true),
      )).limit(1))[0];
      if (!visible) {
        res.status(400).json({ error: "This market instrument is not currently available.", code: "INSTRUMENT_UNAVAILABLE" });
        return;
      }
    }
    const subscription = await getActiveSubscription(db, userId);
    if (!subscription) {
      res.status(403).json({ error: "An active Mamba Robot subscription is required to place a trade.", code: "NO_ACTIVE_SUBSCRIPTION" });
      return;
    }
    if (subscription.pausedByAdmin) {
      res.status(403).json({ error: "Mamba Robot access is paused for your account. Contact support.", code: "ACCOUNT_PAUSED" });
      return;
    }
    // Real market quote at request time — null when no live price exists.
    const rawQuote = getCurrentMarketPrice(symbol, userId);
    const quotePrice = typeof rawQuote === "number" && Number.isFinite(rawQuote) && rawQuote > 0 ? rawQuote : null;
    const date = todayUtc();
    const reference = `MMB-${date.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const provider = getMambaExecutionProvider();
    const trade = await db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
      // Re-check the subscription inside the lock (it may have been suspended).
      const live = (await tx.select().from(schema.mambaSubscriptions)
        .where(eq(schema.mambaSubscriptions.id, subscription.id)).limit(1))[0] as any;
      if (!live || live.status !== "active" || new Date(live.expiresAt).getTime() <= Date.now()) {
        throw new MambaError("Your Mamba subscription is no longer active.", 403, "SUBSCRIPTION_INACTIVE");
      }
      if (live.pausedByAdmin) {
        throw new MambaError("Mamba Robot access is paused for your account. Contact support.", 403, "ACCOUNT_PAUSED");
      }
      const allowance = await getOrCreateAllowance(tx, userId, live);
      if (Number(allowance.tradesUsed) >= Number(allowance.tradesLimit)) {
        throw new MambaError("DAILY TRADE LIMIT REACHED. Your next Mamba trading allowance becomes available after the daily reset.", 409, "DAILY_LIMIT_REACHED", {
          trades_used: Number(allowance.tradesUsed),
          trades_limit: Number(allowance.tradesLimit),
          reset_at: new Date(allowance.resetAt).toISOString(),
        });
      }
      const row = (await tx.insert(schema.mambaTrades).values({
        id: crypto.randomUUID(), userId, reference, subscriptionId: live.id,
        symbol, direction, durationMinutes,
        status: "pending",
        executionStatus: MAMBA_EXECUTION_PENDING_STATUS,
        requestedPrice: quotePrice === null ? null : String(quotePrice),
        // opening_price, closing_price, result, pnl intentionally stay NULL:
        // no execution provider is configured, so nothing has been executed.
        fee: "0",
        metadata: {
          allowanceDate: date,
          quoteSource: "platform-market-stream",
          quoteAvailable: quotePrice !== null,
          executionProvider: provider.name,
          executionConfigured: provider.configured,
        },
      }).returning())[0];
      // Race-safe decrement: only succeeds while allowance remains.
      const updated = await tx.update(schema.mambaDailyAllowances)
        .set({ tradesUsed: sql`${schema.mambaDailyAllowances.tradesUsed} + 1`, updatedAt: new Date() })
        .where(and(
          eq(schema.mambaDailyAllowances.id, allowance.id),
          sql`${schema.mambaDailyAllowances.tradesUsed} < ${schema.mambaDailyAllowances.tradesLimit}`,
        )).returning();
      if (!updated.length) {
        throw new MambaError("DAILY TRADE LIMIT REACHED. Your next Mamba trading allowance becomes available after the daily reset.", 409, "DAILY_LIMIT_REACHED", {
          trades_used: Number(allowance.tradesUsed),
          trades_limit: Number(allowance.tradesLimit),
          reset_at: new Date(allowance.resetAt).toISOString(),
        });
      }
      await tx.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), userId, actorId: userId, targetUserId: userId,
        action: "mamba_trade_placed",
        details: { tradeId: row.id, reference, symbol, direction, durationMinutes, requestedPrice: quotePrice },
      });
      return row;
    });
    // Execution handoff (outside the transaction). The default provider is the
    // no-op provider, so this records the awaiting-configuration outcome and
    // does NOT invent an execution, price, or result.
    let executionNote: string | undefined;
    try {
      const outcome = await provider.placeTrade({
        reference, userId, symbol, direction, durationMinutes, requestedPrice: quotePrice,
      });
      executionNote = outcome.message;
      if (provider.configured && outcome.outcome === "accepted") {
        await db.update(schema.mambaTrades).set({
          status: "executing", providerRef: outcome.providerRef ?? null,
          executedAt: new Date(), updatedAt: new Date(),
        }).where(eq(schema.mambaTrades.id, trade.id));
      } else if (provider.configured && outcome.outcome === "failed") {
        await db.update(schema.mambaTrades).set({
          status: "failed", errorMessage: outcome.message, updatedAt: new Date(),
        }).where(eq(schema.mambaTrades.id, trade.id));
      }
    } catch (error) {
      executionNote = "The execution provider could not be reached. Your trade request is recorded and pending.";
    }
    const fresh = (await db.select().from(schema.mambaTrades).where(eq(schema.mambaTrades.id, trade.id)).limit(1))[0] as any;
    const allowanceNow = (await db.select().from(schema.mambaDailyAllowances).where(and(
      eq(schema.mambaDailyAllowances.userId, userId),
      eq(schema.mambaDailyAllowances.allowanceDate, date),
    )).limit(1))[0] as any;
    res.status(201).json({
      trade: out(fresh),
      execution_configured: provider.configured,
      execution_label: MAMBA_EXECUTION_PENDING_LABEL,
      execution_note: executionNote,
      allowance: allowanceNow ? {
        used: Number(allowanceNow.tradesUsed),
        limit: Number(allowanceNow.tradesLimit),
        remaining: Math.max(0, Number(allowanceNow.tradesLimit) - Number(allowanceNow.tradesUsed)),
        reset_at: new Date(allowanceNow.resetAt).toISOString(),
      } : null,
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: MAMBA ROBOT v2 — Market flow, trade records, deposits         */
/* ------------------------------------------------------------------ */

/**
 * GET /market-flow — the day's assets for the user's plan, each with name,
 * category, direction, a score from its position in its recent price range
 * and the Favourable / Watch closely / Not favourable label. Before runs
 * are activated the response carries only the note that the dashboard goes
 * live once the company approves the trade runs.
 */
mamba.get("/market-flow", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const flow = await getMambaMarketFlow(userId);
    res.json(flow);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** GET /trade-records — the user's v2 robot trades, newest first, with live fields. */
mamba.get("/trade-records", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const status = typeof req.query.status === "string" ? req.query.status.trim() : undefined;
    const limit = Number(req.query.limit ?? 25);
    const offset = Number(req.query.offset ?? 0);
    const result = await listUserTradeRecords(userId, { status, limit, offset });
    res.json(result);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/**
 * POST /deposits — create a Mamba deposit request (amount + payment
 * reference + gold I HAVE PAID button in the UI). Creates a PENDING
 * deposit request flagged is_mamba = true and labelled "Mamba deposit".
 * Nothing credits on submission — only a Super Admin approval credits the
 * account, exactly once (see the nova.ts deposit-approve flow).
 */
mamba.post("/deposits", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "A deposit amount greater than zero is required." });
      return;
    }
    const paymentReference = typeof req.body?.payment_reference === "string"
      ? req.body.payment_reference.trim()
      : typeof req.body?.paymentReference === "string" ? req.body.paymentReference.trim() : "";
    if (!paymentReference) {
      res.status(400).json({ error: "A payment reference (transaction hash or sender) is required." });
      return;
    }
    const method = typeof req.body?.method === "string" && req.body.method.trim()
      ? req.body.method.trim() : "bank";
    const row = (await db.insert(schema.depositRequests).values({
      id: crypto.randomUUID(), userId,
      amount: String(amount), method, status: "pending",
      reference: paymentReference, isMamba: true,
      metadata: { mamba_deposit: true, label: "Mamba deposit" },
    }).returning())[0] as any;
    res.status(201).json({ deposit_request: out(row), note: "Your Mamba deposit request is pending. Nothing is credited until a Super Admin approves it." });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** GET /deposits — the user's deposit requests, including Mamba deposits and decline reasons. */
mamba.get("/deposits", async (req, res) => {
  try {
    const userId = await requireMambaUser(req, res);
    if (!userId) return;
    const rows = await db.select().from(schema.depositRequests)
      .where(eq(schema.depositRequests.userId, userId))
      .orderBy(desc(schema.depositRequests.createdAt)).limit(100);
    res.json({ deposits: rows.map((r: any) => out(r)) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: overview                                                     */
/* ------------------------------------------------------------------ */

mamba.get("/admin/overview", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    await expireDueSubscriptions();
    const [subscribers, activeSubs, expiredSubs, suspendedSubs, pendingAnnual, revenue, trades, todayTrades, todayRevenue, v2TodayTrades, v2TotalTrades, v2OpenTrades] = await Promise.all([
      db.select({ n: sql<number>`count(distinct ${schema.mambaSubscriptions.userId})::int` }).from(schema.mambaSubscriptions),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaSubscriptions).where(eq(schema.mambaSubscriptions.status, "active")),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaSubscriptions).where(eq(schema.mambaSubscriptions.status, "expired")),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaSubscriptions).where(eq(schema.mambaSubscriptions.status, "suspended")),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaAnnualRequests).where(eq(schema.mambaAnnualRequests.status, "pending")),
      db.select({ total: sql<string>`coalesce(sum(${schema.mambaSubscriptionTransactions.amount}), 0)` })
        .from(schema.mambaSubscriptionTransactions)
        .where(eq(schema.mambaSubscriptionTransactions.status, "completed")),
      db.select({ status: schema.mambaTrades.status, n: sql<number>`count(*)::int` }).from(schema.mambaTrades).groupBy(schema.mambaTrades.status),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTrades)
        .where(sql`${schema.mambaTrades.placedAt} >= date_trunc('day', now())`),
      db.select({ total: sql<string>`coalesce(sum(${schema.mambaSubscriptionTransactions.amount}), 0)` })
        .from(schema.mambaSubscriptionTransactions)
        .where(and(
          eq(schema.mambaSubscriptionTransactions.status, "completed"),
          sql`${schema.mambaSubscriptionTransactions.createdAt} >= date_trunc('day', now())`,
        )),
      // MAMBA ROBOT v2: robot trade records (separate from v1 trade intents).
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTradeRecords)
        .where(sql`${schema.mambaTradeRecords.openedAt} >= date_trunc('day', now())`),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTradeRecords),
      db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTradeRecords)
        .where(eq(schema.mambaTradeRecords.status, "EXECUTING")),
    ]);
    const tradeByStatus: Record<string, number> = { total: 0, pending: 0, executing: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const row of trades) {
      tradeByStatus.total += row.n;
      if (row.status in tradeByStatus) tradeByStatus[row.status] = row.n;
    }
    const config = await getMambaConfig();
    res.json({
      total_subscribers: subscribers[0]?.n ?? 0,
      active_subscriptions: activeSubs[0]?.n ?? 0,
      expired_subscriptions: expiredSubs[0]?.n ?? 0,
      suspended_subscriptions: suspendedSubs[0]?.n ?? 0,
      pending_annual_requests: pendingAnnual[0]?.n ?? 0,
      total_subscription_revenue_usd: Number(revenue[0]?.total ?? 0),
      total_trades: tradeByStatus.total,
      active_trades: (tradeByStatus.pending ?? 0) + (tradeByStatus.executing ?? 0),
      completed_trades: tradeByStatus.completed ?? 0,
      failed_trades: tradeByStatus.failed ?? 0,
      cancelled_trades: tradeByStatus.cancelled ?? 0,
      trades_today: todayTrades[0]?.n ?? 0,
      revenue_today_usd: Number(todayRevenue[0]?.total ?? 0),
      // MAMBA ROBOT v2 robot trades.
      trade_records_today: v2TodayTrades[0]?.n ?? 0,
      trade_records_total: v2TotalTrades[0]?.n ?? 0,
      open_trade_records: v2OpenTrades[0]?.n ?? 0,
      execution_configured: isMambaExecutionConfigured(),
      execution_provider: String(config.execution_provider ?? "none"),
      global_trading_paused: Boolean(config.global_trading_paused),
      emergency_shutdown: Boolean(config.emergency_shutdown),
      new_subscriptions_enabled: Boolean(config.new_subscriptions_enabled),
      automated_execution_enabled: Boolean(config.automated_execution_enabled),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: subscriptions                                                */
/* ------------------------------------------------------------------ */

mamba.get("/admin/subscriptions", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    await expireDueSubscriptions();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const status = String(req.query.status ?? "").trim().toLowerCase();
    const search = String(req.query.search ?? "").trim();
    const sort = String(req.query.sort ?? "activated_at");
    const order = String(req.query.order ?? "desc").toLowerCase() === "asc" ? asc : desc;
    const conditions: any[] = [];
    if (status) conditions.push(eq(schema.mambaSubscriptions.status, status));
    if (search) {
      const matchedProfiles = await db.select({ id: schema.profiles.id }).from(schema.profiles).where(or(
        ilike(schema.profiles.email, `%${search}%`),
        ilike(schema.profiles.firstName, `%${search}%`),
        ilike(schema.profiles.lastName, `%${search}%`),
        ilike(schema.profiles.username, `%${search}%`),
      )).limit(500);
      const ids = matchedProfiles.map((p: any) => p.id);
      conditions.push(or(
        inArray(schema.mambaSubscriptions.userId, ids),
        ilike(schema.mambaSubscriptions.packageName, `%${search}%`),
        ilike(schema.mambaSubscriptions.userId, `%${search}%`),
      ));
    }
    const sortCol =
      sort === "expires_at" ? schema.mambaSubscriptions.expiresAt
      : sort === "price" ? schema.mambaSubscriptions.pricePaidUsd
      : schema.mambaSubscriptions.activatedAt;
    const rows = await db.select().from(schema.mambaSubscriptions)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(order(sortCol)).limit(limit).offset(offset);
    const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaSubscriptions)
      .where(conditions.length ? and(...conditions) : undefined);
    // Enrich with profile + wallet balance (batched, no N+1).
    const userIds = [...new Set(rows.map((r: any) => r.userId).filter(Boolean))];
    const profiles = userIds.length
      ? await db.select().from(schema.profiles).where(inArray(schema.profiles.id, userIds))
      : [];
    const wallets = userIds.length
      ? await db.select().from(schema.wallets).where(inArray(schema.wallets.userId, userIds))
      : [];
    const portfolios = userIds.length
      ? await db.select().from(schema.portfolios).where(inArray(schema.portfolios.userId, userIds))
      : [];
    const profileById = new Map(profiles.map((p: any) => [p.id, p]));
    const balanceByUser = new Map<string, number>();
    const mambaByUser = new Map<string, number>();
    for (const p of portfolios as any[]) {
      balanceByUser.set(p.userId, Number(p.availableBalance ?? p.cashBalance ?? 0));
      mambaByUser.set(p.userId, Number(p.mambaBalance ?? 0));
    }
    for (const w of wallets as any[]) {
      if (!balanceByUser.has(w.userId)) balanceByUser.set(w.userId, Number(w.availableBalance ?? w.cashBalance ?? 0));
      if (!mambaByUser.has(w.userId)) mambaByUser.set(w.userId, Number(w.mambaBalance ?? 0));
    }
    const date = todayUtc();
    const allowances = rows.length
      ? await db.select().from(schema.mambaDailyAllowances).where(and(
        eq(schema.mambaDailyAllowances.allowanceDate, date),
        inArray(schema.mambaDailyAllowances.userId, userIds),
      ))
      : [];
    const allowanceByUser = new Map(allowances.map((a: any) => [a.userId, a]));
    const tradeCounts = rows.length
      ? await db.select({ userId: schema.mambaTrades.userId, n: sql<number>`count(*)::int` })
        .from(schema.mambaTrades)
        .where(inArray(schema.mambaTrades.userId, userIds))
        .groupBy(schema.mambaTrades.userId)
      : [];
    const tradesByUser = new Map(tradeCounts.map((t: any) => [t.userId, t.n]));
    const enriched = rows.map((r: any) => {
      const profile: any = profileById.get(r.userId);
      const allowance: any = allowanceByUser.get(r.userId);
      return {
        ...out(r),
        full_name: profile ? [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.username || null : null,
        email: profile?.email ?? null,
        username: profile?.username ?? null,
        account_balance: balanceByUser.get(r.userId) ?? 0,
        mamba_balance: mambaByUser.get(r.userId) ?? 0,
        trades_used_today: allowance ? Number(allowance.tradesUsed) : 0,
        trades_limit_today: allowance ? Number(allowance.tradesLimit) : Number(r.tradesPerDay),
        total_trades: tradesByUser.get(r.userId) ?? 0,
      };
    });
    res.json({ subscriptions: enriched, total: total[0]?.n ?? 0, limit, offset });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.get("/admin/subscriptions/:userId", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const targetUserId = req.params.userId;
    const profile = (await db.select().from(schema.profiles).where(eq(schema.profiles.id, targetUserId)).limit(1))[0] as any;
    if (!profile) { res.status(404).json({ error: "User not found." }); return; }
    const subscriptions = await db.select().from(schema.mambaSubscriptions)
      .where(eq(schema.mambaSubscriptions.userId, targetUserId))
      .orderBy(desc(schema.mambaSubscriptions.activatedAt));
    const portfolio = await getCanonicalPortfolio(db, targetUserId);
    const wallet = await getCanonicalWallet(db, targetUserId);
    const trades = await db.select().from(schema.mambaTrades)
      .where(eq(schema.mambaTrades.userId, targetUserId))
      .orderBy(desc(schema.mambaTrades.placedAt)).limit(50);
    const annualRequests = await db.select().from(schema.mambaAnnualRequests)
      .where(eq(schema.mambaAnnualRequests.userId, targetUserId))
      .orderBy(desc(schema.mambaAnnualRequests.requestedAt)).limit(20);
    const subTransactions = await db.select().from(schema.mambaSubscriptionTransactions)
      .where(eq(schema.mambaSubscriptionTransactions.userId, targetUserId))
      .orderBy(desc(schema.mambaSubscriptionTransactions.createdAt)).limit(50);
    // MAMBA ROBOT v2: robot trade records + Mamba balance for this user.
    const tradeRecords = await db.select().from(schema.mambaTradeRecords)
      .where(eq(schema.mambaTradeRecords.userId, targetUserId))
      .orderBy(desc(schema.mambaTradeRecords.openedAt)).limit(50);
    res.json({
      profile: out(profile),
      account_balance: Number(portfolio?.availableBalance ?? portfolio?.cashBalance ?? wallet?.availableBalance ?? wallet?.cashBalance ?? 0),
      mamba_balance: Number(portfolio?.mambaBalance ?? wallet?.mambaBalance ?? 0),
      subscriptions: subscriptions.map((s: any) => out(s)),
      trades: trades.map((t: any) => out(t)),
      trade_records: await Promise.all(tradeRecords.map((t: any) => enrichTradeRecord(t))),
      annual_requests: annualRequests.map((r: any) => out(r)),
      subscription_transactions: subTransactions.map((t: any) => out(t)),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

const SUBSCRIPTION_ACTIONS = new Set([
  "activate", "suspend", "resume", "extend", "upgrade", "downgrade",
  "adjust_allowance", "pause_access", "reinstate_access", "cancel",
]);

mamba.post("/admin/subscriptions/:id/action", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const action = String(req.body?.action ?? "").trim().toLowerCase();
    if (!SUBSCRIPTION_ACTIONS.has(action)) {
      res.status(400).json({ error: `Unknown subscription action: ${action}` });
      return;
    }
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    const result = await db.transaction(async (tx: any) => {
      const sub = (await tx.select().from(schema.mambaSubscriptions)
        .where(eq(schema.mambaSubscriptions.id, req.params.id)).limit(1))[0] as any;
      if (!sub) throw new MambaError("Subscription not found.", 404);
      const now = new Date();
      const patch: Record<string, unknown> = { updatedAt: now };
      if (action === "activate" || action === "resume") {
        if (sub.status === "expired") throw new MambaError("An expired subscription cannot be resumed. Renew it instead.", 409);
        patch.status = "active";
        patch.suspendedAt = null;
        patch.suspendedReason = null;
        patch.pausedByAdmin = false;
      } else if (action === "suspend") {
        if (sub.status !== "active") throw new MambaError(`Cannot suspend a subscription in ${sub.status} status.`, 409);
        patch.status = "suspended";
        patch.suspendedAt = now;
        patch.suspendedReason = reason || null;
      } else if (action === "extend") {
        const days = Number(req.body?.days);
        if (!Number.isFinite(days) || days <= 0 || days > 3650) throw new MambaError("Extension days must be between 1 and 3650.");
        patch.expiresAt = new Date(new Date(sub.expiresAt).getTime() + days * 24 * 60 * 60 * 1000);
      } else if (action === "upgrade" || action === "downgrade") {
        const packageId = String(req.body?.package_id ?? req.body?.packageId ?? "").trim();
        const pkg = (await tx.select().from(schema.mambaPackages).where(eq(schema.mambaPackages.id, packageId)).limit(1))[0] as any;
        if (!pkg || !pkg.isActive || pkg.isArchived) throw new MambaError("Target package not found or unavailable.", 404);
        // Admin package changes never move money and never rewrite history:
        // the subscription simply adopts the new package's allowance from now on.
        patch.packageId = pkg.id;
        patch.packageName = pkg.name;
        patch.tradesPerDay = pkg.tradesPerDay;
        patch.maxDailyVolumeUsd = String(pkg.maxDailyVolumeUsd);
      } else if (action === "adjust_allowance") {
        const tradesPerDay = Number(req.body?.trades_per_day ?? req.body?.tradesPerDay);
        if (!Number.isFinite(tradesPerDay) || tradesPerDay < 0 || tradesPerDay > 1000) {
          throw new MambaError("Daily trade allowance must be between 0 and 1000.");
        }
        patch.tradesPerDay = tradesPerDay;
        // Apply to today's allowance row too, so the change takes effect immediately.
        await tx.update(schema.mambaDailyAllowances)
          .set({ tradesLimit: tradesPerDay, updatedAt: now })
          .where(and(
            eq(schema.mambaDailyAllowances.subscriptionId, sub.id),
            eq(schema.mambaDailyAllowances.allowanceDate, todayUtc()),
          ));
      } else if (action === "pause_access") {
        patch.pausedByAdmin = true;
      } else if (action === "reinstate_access") {
        patch.pausedByAdmin = false;
      } else if (action === "cancel") {
        patch.status = "cancelled";
        patch.cancelledAt = now;
      }
      const updated = (await tx.update(schema.mambaSubscriptions).set(patch as any)
        .where(eq(schema.mambaSubscriptions.id, sub.id)).returning())[0];
      await writeAuditLog(tx, admin, `mamba_subscription_${action}`, {
        userId: sub.userId, id: sub.id, type: "mamba_subscription",
      }, reason, { action, packageId: patch.packageId ?? sub.packageId, before: { status: sub.status }, after: { status: updated.status } });
      await tx.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), actorId: admin.userId, targetUserId: sub.userId,
        action: `mamba_subscription_${action}`,
        details: { subscriptionId: sub.id, reason: reason || null },
      });
      return updated;
    });
    res.json({ subscription: out(result as any) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: trades                                                       */
/* ------------------------------------------------------------------ */

mamba.get("/admin/trades", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const status = String(req.query.status ?? "").trim().toLowerCase();
    const userId = String(req.query.user_id ?? "").trim();
    const symbol = normalizeSymbol(String(req.query.symbol ?? ""));
    const conditions: any[] = [];
    if (status) conditions.push(eq(schema.mambaTrades.status, status));
    if (userId) conditions.push(eq(schema.mambaTrades.userId, userId));
    if (symbol) conditions.push(eq(schema.mambaTrades.symbol, symbol));
    const rows = await db.select().from(schema.mambaTrades)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaTrades.placedAt)).limit(limit).offset(offset);
    const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTrades)
      .where(conditions.length ? and(...conditions) : undefined);
    res.json({ trades: rows.map((r: any) => out(r)), total: total[0]?.n ?? 0, limit, offset });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: annual requests                                              */
/* ------------------------------------------------------------------ */

mamba.get("/admin/annual-requests", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const status = String(req.query.status ?? "").trim().toLowerCase();
    const conditions: any[] = [];
    if (status) conditions.push(eq(schema.mambaAnnualRequests.status, status));
    const rows = await db.select().from(schema.mambaAnnualRequests)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaAnnualRequests.requestedAt)).limit(200);
    const userIds = [...new Set(rows.map((r: any) => r.userId).filter(Boolean))];
    const profiles = userIds.length
      ? await db.select().from(schema.profiles).where(inArray(schema.profiles.id, userIds))
      : [];
    const profileById = new Map(profiles.map((p: any) => [p.id, p]));
    res.json({
      requests: rows.map((r: any) => {
        const profile: any = profileById.get(r.userId);
        return {
          ...out(r),
          full_name: profile ? [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.username || null : null,
          email: profile?.email ?? null,
        };
      }),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/admin/annual-requests/:id/approve", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    // MAMBA ROBOT v2: the admin may approve at a price they set
    // (approved_price_usd); activation charges that price when set.
    const { request, approved_price_usd } = await mambaAdminDecideAnnualRequest(admin, req.params.id, "approve", {
      approvedPriceUsd: req.body?.approved_price_usd ?? req.body?.approvedPriceUsd,
      note,
    });
    res.json({
      request: out(request as any),
      note: approved_price_usd !== null
        ? `Approved at $${Number(approved_price_usd).toLocaleString("en-US")}. Activate it from this request to charge that price and start the 365-day subscription.`
        : "Approved. Activate it from this request to charge 12 x the monthly price and start the 365-day subscription.",
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/admin/annual-requests/:id/decline", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    const { request } = await mambaAdminDecideAnnualRequest(admin, req.params.id, "decline", { note });
    res.json({ request: out(request as any) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/admin/annual-requests/:id/activate", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const idempotencyKey = String(req.body?.idempotency_key ?? req.body?.idempotencyKey ?? "").trim() || crypto.randomUUID();
    const request = (await db.select().from(schema.mambaAnnualRequests)
      .where(eq(schema.mambaAnnualRequests.id, req.params.id)).limit(1))[0] as any;
    if (!request) { res.status(404).json({ error: "Annual request not found." }); return; }
    if (request.status !== "approved") {
      res.status(409).json({ error: `Only an approved annual request can be activated (current status: ${request.status}).` });
      return;
    }
    const pkg = (await db.select().from(schema.mambaPackages)
      .where(eq(schema.mambaPackages.id, request.packageId)).limit(1))[0] as any;
    if (!pkg) { res.status(404).json({ error: "Package not found." }); return; }
    // MAMBA ROBOT v2: charge the admin-set approved price when one was set,
    // else 12 x the monthly price (the v1 behaviour).
    const annualPriceUsd = request.approvedPriceUsd ? Number(request.approvedPriceUsd) : Number(pkg.priceUsd) * 12;
    const priceLabel = request.approvedPriceUsd
      ? `$${annualPriceUsd.toLocaleString("en-US")} (admin-approved price)`
      : `12 x $${Number(pkg.priceUsd).toLocaleString("en-US")}`;
    const priceUnits = decimalUnits(annualPriceUsd, "Annual price", { positive: true });
    const result = await db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${request.userId}))`);
      const active = await getActiveSubscription(tx, request.userId);
      if (active) {
        throw new MambaError("The user already has an active Mamba subscription. Suspend or cancel it before activating an annual plan.", 409, "ACTIVE_SUBSCRIPTION_EXISTS");
      }
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
      const balances = await chargeWallet(tx, request.userId, priceUnits, {
        description: `Mamba Robot annual: ${pkg.name} (${priceLabel})`,
        reference: request.id,
        idempotencyKey,
        metadata: { packageId: pkg.id, packageName: pkg.name, mambaType: "annual" },
      });
      const subscription = (await tx.insert(schema.mambaSubscriptions).values({
        id: crypto.randomUUID(), userId: request.userId,
        packageId: pkg.id, packageName: pkg.name, status: "active",
        pricePaidUsd: String(annualPriceUsd), currency: "USD",
        isAnnual: true, annualRequestId: request.id,
        tradesPerDay: pkg.tradesPerDay, maxDailyVolumeUsd: String(pkg.maxDailyVolumeUsd),
        activatedAt: now, expiresAt,
        term: "ANNUAL", chargedAmount: String(annualPriceUsd),
      }).returning())[0];
      await tx.insert(schema.mambaSubscriptionTransactions).values({
        id: crypto.randomUUID(), userId: request.userId, subscriptionId: subscription.id,
        type: "annual", amount: String(annualPriceUsd), currency: "USD", status: "completed",
        idempotencyKey, metadata: { packageId: pkg.id, packageName: pkg.name, annualRequestId: request.id, term: "ANNUAL" },
      });
      await tx.update(schema.mambaAnnualRequests).set({
        activatedSubscriptionId: subscription.id, updatedAt: now,
      }).where(eq(schema.mambaAnnualRequests.id, request.id));
      await tx.insert(schema.notifications).values({
        id: crypto.randomUUID(), userId: request.userId,
        title: "Mamba Robot annual subscription activated",
        message: `${pkg.name} annual plan is active until ${expiresAt.toISOString().slice(0, 10)}. ${pkg.tradesPerDay} Mamba trades per day.`,
        type: "mamba_subscription", read: false,
        metadata: { subscriptionId: subscription.id, packageId: pkg.id, annual: true },
      });
      await writeAuditLog(tx, admin, "mamba_annual_activate", {
        userId: request.userId, id: subscription.id, type: "mamba_subscription",
      }, null, { annualRequestId: request.id, packageId: pkg.id, annualPriceUsd });
      return { subscription, balances };
    });
    res.status(201).json({ subscription: out(result.subscription as any), balance: result.balances });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: packages                                                     */
/* ------------------------------------------------------------------ */

mamba.get("/admin/packages", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const rows = await db.select().from(schema.mambaPackages)
      .orderBy(asc(schema.mambaPackages.sortOrder), asc(schema.mambaPackages.priceUsd));
    const counts = await db.select({
      packageId: schema.mambaSubscriptions.packageId,
      n: sql<number>`count(*)::int`,
    }).from(schema.mambaSubscriptions).groupBy(schema.mambaSubscriptions.packageId);
    const countByPackage = new Map(counts.map((c: any) => [c.packageId, c.n]));
    res.json({
      packages: rows.map((r: any) => ({
        ...out(r),
        subscription_count: countByPackage.get(r.id) ?? 0,
      })),
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: packages — READ-ONLY in MAMBA ROBOT v2                         */
/* The 50-package catalogue is fixed by the product spec. Package writes */
/* (create / update / archive / restore) are rejected; the GET endpoints */
/* above stay as the read-only catalogue.                                */
/* ------------------------------------------------------------------ */

const catalogueReadOnly = (_req: Request, res: Response) => {
  res.status(403).json({ error: "The Mamba package catalogue is read-only.", code: "CATALOGUE_READ_ONLY" });
};

mamba.post("/admin/packages", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    catalogueReadOnly(req, res);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.patch("/admin/packages/:id", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    catalogueReadOnly(req, res);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/admin/packages/:id/archive", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    catalogueReadOnly(req, res);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.post("/admin/packages/:id/restore", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    catalogueReadOnly(req, res);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: global config + controls                                     */
/* ------------------------------------------------------------------ */

mamba.get("/admin/config", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const config = await getMambaConfig();
    res.json({ config, execution_configured: isMambaExecutionConfigured() });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

mamba.patch("/admin/config", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const key = String(req.body?.key ?? "").trim();
    const value = req.body?.value;
    const kind = CONFIG_VALUE_KIND[key];
    if (!kind) { res.status(400).json({ error: `Unknown Mamba config key: ${key}` }); return; }
    if (value === undefined) { res.status(400).json({ error: "A config value is required." }); return; }
    if (kind === "boolean" && typeof value !== "boolean") { res.status(400).json({ error: `${key} must be true or false.` }); return; }
    if (kind === "number" && typeof value !== "number") { res.status(400).json({ error: `${key} must be a number.` }); return; }
    if (kind === "string" && typeof value !== "string") { res.status(400).json({ error: `${key} must be a string.` }); return; }
    if (kind === "string[]" && (!Array.isArray(value) || !value.every((v) => typeof v === "string"))) {
      res.status(400).json({ error: `${key} must be an array of strings.` }); return;
    }
    if (kind === "number[]" && (!Array.isArray(value) || !value.every((v) => typeof v === "number" && Number.isFinite(v)))) {
      res.status(400).json({ error: `${key} must be an array of numbers.` }); return;
    }
    if (key === "execution_provider" && value !== "none") {
      res.status(400).json({ error: "Only the 'none' execution provider is available until a real provider is registered and tested." });
      return;
    }
    const row = await db.transaction(async (tx: any) => {
      const id = `cfg-${key}`;
      const existing = (await tx.select().from(schema.mambaConfig).where(eq(schema.mambaConfig.key, key)).limit(1))[0];
      let saved: any;
      if (existing) {
        saved = (await tx.update(schema.mambaConfig).set({ value, updatedBy: admin.userId, updatedAt: new Date() })
          .where(eq(schema.mambaConfig.id, existing.id)).returning())[0];
      } else {
        saved = (await tx.insert(schema.mambaConfig).values({ id, key, value, updatedBy: admin.userId }).returning())[0];
      }
      await writeAuditLog(tx, admin, "mamba_config_changed", { id: key, type: "mamba_config" }, null, { key, value });
      return saved;
    });
    res.json({ config: { [key]: row.value } });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: audit log (read-only — no update/delete endpoint exists)     */
/* ------------------------------------------------------------------ */

mamba.get("/admin/audit-log", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const action = String(req.query.action ?? "").trim();
    const targetUserId = String(req.query.target_user_id ?? "").trim();
    const conditions: any[] = [];
    if (action) conditions.push(eq(schema.mambaAuditLogs.action, action));
    if (targetUserId) conditions.push(eq(schema.mambaAuditLogs.targetUserId, targetUserId));
    const rows = await db.select().from(schema.mambaAuditLogs)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaAuditLogs.createdAt)).limit(limit).offset(offset);
    const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaAuditLogs)
      .where(conditions.length ? and(...conditions) : undefined);
    res.json({ logs: rows.map((r: any) => out(r)), total: total[0]?.n ?? 0, limit, offset });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: CSV export                                                   */
/* ------------------------------------------------------------------ */

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

mamba.get("/admin/export/trades", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const status = String(req.query.status ?? "").trim().toLowerCase();
    const userId = String(req.query.user_id ?? "").trim();
    const conditions: any[] = [];
    if (status) conditions.push(eq(schema.mambaTrades.status, status));
    if (userId) conditions.push(eq(schema.mambaTrades.userId, userId));
    const rows = await db.select().from(schema.mambaTrades)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaTrades.placedAt)).limit(5000);
    const header = ["reference", "user_id", "subscription_id", "symbol", "direction", "duration_minutes", "status", "execution_status", "requested_price", "opening_price", "closing_price", "result", "pnl", "fee", "provider_ref", "placed_at", "completed_at"];
    const lines = [header.join(",")];
    for (const r of rows as any[]) {
      lines.push(header.map((h) => csvCell(r[h] ?? (h === "placed_at" ? r.placedAt : h === "completed_at" ? r.completedAt : ""))).join(","));
    }
    await db.insert(schema.mambaAuditLogs).values({
      id: crypto.randomUUID(), adminId: admin.userId ?? "unknown", adminEmail: admin.profileEmail,
      action: "mamba_export_trades", targetUserId: userId || null, targetId: null, targetType: "mamba_trades",
      reason: null, details: { rows: rows.length, status: status || null },
    });
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="mamba-trades-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(lines.join("\n"));
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: MAMBA ROBOT v2 — runs, targets, trade records, settings      */
/* Every action requires a reason (>= 3 chars) and writes an audit row.*/
/* ------------------------------------------------------------------ */

/** Activate runs for a subscription (direction set once: increase=BUY, decrease=SELL). */
mamba.post("/admin/subscriptions/:id/runs", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const result = await mambaAdminSetRuns(
      { userId: admin.userId, profileEmail: admin.profileEmail },
      req.params.id,
      req.body?.direction,
      req.body?.reason,
    );
    res.json({ subscription: out(result.subscription as any), already_active: (result as any).already_active ?? false });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** Stop runs for a subscription (open trades keep running to their 24h close). */
mamba.post("/admin/subscriptions/:id/runs/stop", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const result = await mambaAdminStopRuns(
      { userId: admin.userId, profileEmail: admin.profileEmail },
      req.params.id,
      req.body?.reason,
    );
    res.json({ subscription: out(result.subscription as any), already_stopped: (result as any).already_stopped ?? false });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** The Target window: one subscriber's open trades, one by one, with live prices/results. */
mamba.get("/admin/subscriptions/:userId/open-trades", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const targetUserId = req.params.userId;
    const subscription = (await db.select().from(schema.mambaSubscriptions)
      .where(and(
        eq(schema.mambaSubscriptions.userId, targetUserId),
        eq(schema.mambaSubscriptions.status, "active"),
      )).orderBy(desc(schema.mambaSubscriptions.activatedAt)).limit(1))[0] as any;
    if (!subscription) {
      res.status(404).json({ error: "No active subscription found for this user." });
      return;
    }
    const rows = await db.select().from(schema.mambaTradeRecords)
      .where(and(
        eq(schema.mambaTradeRecords.subscriptionId, subscription.id),
        eq(schema.mambaTradeRecords.status, "EXECUTING"),
      )).orderBy(asc(schema.mambaTradeRecords.seq));
    const profile = (await db.select().from(schema.profiles).where(eq(schema.profiles.id, targetUserId)).limit(1))[0] as any;
    res.json({
      subscription: out(subscription),
      user: profile ? {
        id: profile.id,
        full_name: [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.username || null,
        email: profile.email ?? null,
      } : null,
      runs_active: Boolean(subscription.runsActive),
      flow_direction: subscription.flowDirection ?? null,
      open_trades: await Promise.all(rows.map((r: any) => enrichTradeRecord(r))),
      can_open_today: Boolean(subscription.runsActive) && rows.length === 0,
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** "Open today's trades" — opens the day's trades immediately when runs are active and none are open. */
mamba.post("/admin/subscriptions/:userId/open-today", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (reason.length < 3) {
      res.status(400).json({ error: "A reason of at least 3 characters is required for this admin action.", code: "REASON_REQUIRED" });
      return;
    }
    const targetUserId = req.params.userId;
    const subscription = (await db.select().from(schema.mambaSubscriptions)
      .where(and(
        eq(schema.mambaSubscriptions.userId, targetUserId),
        eq(schema.mambaSubscriptions.status, "active"),
      )).orderBy(desc(schema.mambaSubscriptions.activatedAt)).limit(1))[0] as any;
    if (!subscription) {
      res.status(404).json({ error: "No active subscription found for this user." });
      return;
    }
    const result = await mambaOpenDailyTrades(subscription.id, {
      type: "admin", adminId: admin.userId, adminEmail: admin.profileEmail, reason,
    });
    res.status(201).json({
      opened: await Promise.all(result.opened.map((r: any) => enrichTradeRecord(r))),
      already_open: result.already_open,
      trade_date: result.trade_date,
      total_stake: (result as any).total_stake ?? 0,
      skipped: (result as any).skipped ?? [],
    });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** Set the take-profit target price for one open trade. */
mamba.post("/admin/trade-records/:id/target", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const result = await mambaAdminSetTradeTarget(
      { userId: admin.userId, profileEmail: admin.profileEmail },
      req.params.id,
      req.body?.target_price ?? req.body?.targetPrice,
      req.body?.reason,
    );
    res.json({ trade: await enrichTradeRecord(result.trade) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** Trades monitor: every robot trade record, with filters. */
mamba.get("/admin/trade-records", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const status = String(req.query.status ?? "").trim().toUpperCase();
    const userId = String(req.query.user_id ?? "").trim();
    const symbol = String(req.query.symbol ?? "").trim();
    const conditions: any[] = [];
    if (status) conditions.push(eq(schema.mambaTradeRecords.status, status));
    if (userId) conditions.push(eq(schema.mambaTradeRecords.userId, userId));
    if (symbol) conditions.push(eq(schema.mambaTradeRecords.assetSymbol, symbol));
    const rows = await db.select().from(schema.mambaTradeRecords)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaTradeRecords.openedAt)).limit(limit).offset(offset);
    const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaTradeRecords)
      .where(conditions.length ? and(...conditions) : undefined);
    res.json({ trades: await Promise.all(rows.map((r: any) => enrichTradeRecord(r))), total: total[0]?.n ?? 0, limit, offset });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** CSV export of the robot trade records (MB-1000, MB-1001, ...). */
mamba.get("/admin/export/trade-records", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const status = String(req.query.status ?? "").trim().toUpperCase();
    const userId = String(req.query.user_id ?? "").trim();
    const conditions: any[] = [];
    if (status) conditions.push(eq(schema.mambaTradeRecords.status, status));
    if (userId) conditions.push(eq(schema.mambaTradeRecords.userId, userId));
    const rows = await db.select().from(schema.mambaTradeRecords)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaTradeRecords.openedAt)).limit(5000);
    const header = ["provider_trade_id", "user_id", "subscription_id", "asset_symbol", "asset_name", "asset_category", "direction", "trade_date", "status", "stake_amount", "score_at_open", "score_label_at_open", "target_price", "opening_price", "closing_price", "result_amount", "fees", "price_source", "opened_at", "closed_at"];
    const lines = [header.join(",")];
    for (const r of rows as any[]) {
      lines.push(header.map((h) => csvCell(r[h] ?? "")).join(","));
    }
    await db.insert(schema.mambaAuditLogs).values({
      id: crypto.randomUUID(), adminId: admin.userId ?? "unknown", adminEmail: admin.profileEmail,
      action: "mamba_export_trade_records", targetUserId: userId || null, targetId: null, targetType: "mamba_trade_records",
      reason: null, details: { rows: rows.length, status: status || null },
    });
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="mamba-trade-records-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(lines.join("\n"));
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** Robot settings (single row). */
mamba.get("/admin/settings", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const settings = await getMambaRobotSettings();
    res.json({ settings: outV2(settings as any), execution_configured: isMambaExecutionConfigured() });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** Update robot settings (subscriptions on/off, pause all trading). Confirmation lives in the UI. */
mamba.patch("/admin/settings", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const result = await mambaAdminUpdateSettings(
      { userId: admin.userId, profileEmail: admin.profileEmail },
      req.body ?? {},
      req.body?.reason,
    );
    res.json({ settings: outV2(result.settings as any) });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** v2 audit log (every admin action with admin, target user, action, reason, time). */
mamba.get("/admin/audit", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const action = String(req.query.action ?? "").trim();
    const targetUserId = String(req.query.target_user_id ?? "").trim();
    const conditions: any[] = [];
    if (action) conditions.push(eq(schema.mambaAdminAudit.action, action));
    if (targetUserId) conditions.push(eq(schema.mambaAdminAudit.targetUserId, targetUserId));
    const rows = await db.select().from(schema.mambaAdminAudit)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.mambaAdminAudit.createdAt)).limit(limit).offset(offset);
    const total = await db.select({ n: sql<number>`count(*)::int` }).from(schema.mambaAdminAudit)
      .where(conditions.length ? and(...conditions) : undefined);
    res.json({ logs: rows.map((r: any) => out(r)), total: total[0]?.n ?? 0, limit, offset });
  } catch (error) { mambaErrorHandler(error, req, res); }
});

/** Settle all due robot trades now (the scheduled sweep hits this endpoint). */
mamba.post("/admin/settle", async (req, res) => {
  try {
    const admin = await requireMambaAdmin(req, res);
    if (!admin) return;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (reason.length < 3) {
      res.status(400).json({ error: "A reason of at least 3 characters is required for this admin action.", code: "REASON_REQUIRED" });
      return;
    }
    const result = await mambaSettleTrades({ limit: Number(req.body?.limit ?? 200) });
    await db.insert(schema.mambaAuditLogs).values({
      id: crypto.randomUUID(), adminId: admin.userId ?? "unknown", adminEmail: admin.profileEmail,
      action: "mamba_settle_sweep", targetUserId: null, targetId: null, targetType: "mamba_trade_records",
      reason, details: { settled: result.settled, held: result.held, skipped: result.skipped },
    });
    res.json(result);
  } catch (error) { mambaErrorHandler(error, req, res); }
});

export default mamba;
