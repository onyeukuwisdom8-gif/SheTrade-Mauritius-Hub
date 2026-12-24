import { Router, type Request, type Response } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { and, eq, ne, inArray, asc, desc, or, sql } from "drizzle-orm";
import { db } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { getCurrentMarketPrice, getCurrentMarketQuote, issueMarketTicket, setMarketControl } from "../market-stream";
import { createPrivateUploadUrl } from "../lib/objectStorage";
import { getCountryData } from "countries-list";
import { calculateLiveValuation } from "../lib/live-valuation";
import { hasServerAuthorizedAdminAccess, DESIGNATED_ADMIN_EMAIL } from "../lib/admin-security";
import { isDatabaseFailure } from "../lib/database-errors";
import { getTableAccessPolicy, sanitizePublicPaymentMethodRow } from "../lib/table-access";
import { depositCredit } from "../lib/mamba-v2";
import { getMarketPrices } from "../lib/market-prices";

const tables: Record<string, any> = {
  profiles: schema.profiles, portfolios: schema.portfolios, wallets: schema.wallets,
  wallet_transactions: schema.walletTransactions, portfolio_holdings: schema.portfolioHoldings,
  positions: schema.positions, orders: schema.orders, watchlist_items: schema.watchlistItems,
  price_alerts: schema.priceAlerts, notifications: schema.notifications, messages: schema.messages,
  deposit_requests: schema.depositRequests, withdrawal_requests: schema.withdrawalRequests,
  deposit_accounts: schema.depositAccounts, crypto_wallets: schema.cryptoWallets,
  crypto_balances: schema.cryptoBalances, platform_settings: schema.platformSettings,
  market_instruments: schema.marketInstruments, support_messages: schema.supportMessages,
  account_verification_requests: schema.accountVerificationRequests, user_documents: schema.userDocuments,
  admin_notifications: schema.adminNotifications, admin_settings: schema.adminSettings,
};
const rpcOnlyUserWriteTables = new Set([
  "portfolios", "wallets", "wallet_transactions", "portfolio_holdings",
  "crypto_balances", "deposit_requests", "withdrawal_requests", "orders", "positions",
]);
const userProfileWriteFields = new Set(["firstName", "lastName", "username", "phone", "country"]);
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (key: string) => key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const numericFields = new Set([
  "cashBalance", "startingBalance", "tradingBalance", "totalBalance", "availableBalance",
  "pendingBalance", "totalDeposits", "totalWithdrawals", "totalProfit",
  "adminTotalBalanceOverride", "adminCashBalance", "adminStartingBalance",
  "adminTradingBalance", "adminEquityOverride", "adminPnlOverride",
  "adminPortfolioValueOverride", "amount", "balance", "quantity", "averagePrice",
  "currentPrice", "basePrice", "adminPrice", "pipSize", "volatility", "size",
  "entryPrice", "exitPrice", "stopLoss", "takeProfit", "pnl", "marginUsed",
  "leverage", "price", "targetPrice", "allocation", "expectedReturn", "actualReturn",
  "balanceAfter", "availableAfter",
]);
const output = (row: Record<string, unknown>) => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [
    snake(key),
    numericFields.has(key) && value != null ? Number(value) : value,
  ]),
);
const input = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).map(([k, v]) => [camel(k), v]));
const decimalScale = 8n;
function decimalUnits(value: unknown, label: string, { positive = false, nonNegative = false } = {}) {
  const raw = String(value ?? "").trim();
  if (!/^-?(?:\d+)(?:\.\d{1,8})?$/.test(raw)) throw new NovaRpcError(`${label} must be a finite decimal number.`);
  const negative = raw.startsWith("-");
  if (negative && (positive || nonNegative)) throw new NovaRpcError(`${label} must not be negative.`);
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = unsigned.split(".");
  const units = BigInt(whole) * 10n ** decimalScale + BigInt(fraction.padEnd(Number(decimalScale), "0") || "0");
  if (positive && units <= 0n) throw new NovaRpcError(`${label} must be positive.`);
  if (nonNegative && units < 0n) throw new NovaRpcError(`${label} must not be negative.`);
  return negative ? -units : units;
}
const unitsString = (units: bigint) => {
  const negative = units < 0n;
  const absolute = negative ? -units : units;
  const whole = absolute / 10n ** decimalScale;
  const fraction = (absolute % 10n ** decimalScale).toString().padStart(Number(decimalScale), "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fraction ? `.${fraction}` : ""}`;
};
const decimalProduct = (left: bigint, right: bigint) => {
  const denominator = 10n ** decimalScale;
  const sign = (left < 0n) !== (right < 0n) ? -1n : 1n;
  const absolute = (left < 0n ? -left : left) * (right < 0n ? -right : right);
  return sign * ((absolute + denominator / 2n) / denominator);
};
const decimalNumber = (units: bigint) => Number(unitsString(units));
async function syncCanonicalWallet(tx: any, userId: string, values: {
  cash: bigint; trading: bigint; total: bigint; available: bigint;
}) {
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
const orderOutput = (row: Record<string, any>) => {
  const value = output(row);
  const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {};
  return {
    ...value,
    order_type: row.type ?? metadata.orderType ?? "market",
    rejection_reason: metadata.rejectionReason ?? null,
    position_id: metadata.positionId ?? null,
    executed_at: metadata.executedAt ?? null,
  };
};
async function assertVisibleInstrument(reader: Pick<typeof db, "select">, symbol: string) {
  const rows = await reader.select({ id: schema.marketInstruments.id }).from(schema.marketInstruments).limit(1);
  if (!rows.length) return;
  const visible = (await reader.select({ id: schema.marketInstruments.id }).from(schema.marketInstruments).where(and(
    eq(schema.marketInstruments.symbol, symbol),
    eq(schema.marketInstruments.active, true),
    eq(schema.marketInstruments.isVisible, true),
  )).limit(1))[0];
  if (!visible) throw new NovaRpcError("This market instrument is not currently available.");
}
function orderArgs(args: Record<string, unknown>) {
  const symbol = normalizeMarketSymbol(String(args.p_symbol ?? args.symbol ?? ""));
  const requestedSide = String(args.p_side ?? args.side ?? "").trim().toLowerCase();
  const side = requestedSide === "buy" ? "long" : requestedSide === "sell" ? "short" : requestedSide;
  const quantity = decimalUnits(args.p_quantity ?? args.quantity ?? args.p_size ?? args.size, "Order quantity", { positive: true });
  const price = decimalUnits(args.p_price ?? args.price ?? args.p_limit_price ?? args.limit_price, "Order price", { positive: true });
  if (side !== "long" && side !== "short") throw new NovaRpcError("Order side must be long or short.");
  return { symbol, side, quantity, price };
}
async function settleOpenPosition(tx: any, userId: string, values: {
  symbol: string; side: "long" | "short"; size: number | bigint | string; entryPrice: number | bigint | string;
  stopLoss?: number | bigint | string | null; takeProfit?: number | bigint | string | null;
}) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
  const entryPrice = typeof values.entryPrice === "bigint" ? values.entryPrice : decimalUnits(values.entryPrice, "Entry price", { positive: true });
  const size = typeof values.size === "bigint" ? values.size : decimalUnits(values.size, "Position size", { positive: true });
  if (entryPrice <= 0n || size <= 0n) throw new NovaRpcError("Position size and entry price must be positive.");
  const reservedMargin = decimalProduct(entryPrice, size);
  const portfolio = await getCanonicalPortfolio(tx, userId);
  if (!portfolio) throw new NovaRpcError("Trading portfolio not found.", 404);
  const cash = decimalUnits(portfolio.cashBalance ?? "0", "Cash balance", { nonNegative: true });
  const available = decimalUnits(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance", { nonNegative: true });
  const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  // Available cash is the buying-power gate. `total_balance` is derived state
  // and must not reject a trade when the settled cash and available cash are
  // both sufficient.
  if (cash < reservedMargin || available < reservedMargin) {
    throw new NovaRpcError("Insufficient available balance.");
  }
  const newCash = cash - reservedMargin;
  const newAvailable = available - reservedMargin;
  const newTotal = newCash + trading;
  const positionId = crypto.randomUUID();
  const metadata = {
    reservedMargin: unitsString(reservedMargin), margin: unitsString(reservedMargin),
    symbol: values.symbol, side: values.side, entryPrice: unitsString(entryPrice), size: unitsString(size),
  };
  await tx.update(schema.portfolios).set({
    cashBalance: unitsString(newCash), availableBalance: unitsString(newAvailable), totalBalance: unitsString(newTotal),
  }).where(eq(schema.portfolios.id, portfolio.id));
  await syncCanonicalWallet(tx, userId, { cash: newCash, trading, total: newTotal, available: newAvailable });
  await tx.insert(schema.positions).values({
    id: positionId, userId, symbol: values.symbol, side: values.side,
    size: unitsString(size), entryPrice: unitsString(entryPrice),
    stopLoss: values.stopLoss == null ? null : String(values.stopLoss),
    takeProfit: values.takeProfit == null ? null : String(values.takeProfit),
    status: "open", metadata,
  });
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId, amount: unitsString(-reservedMargin), type: "position_open",
    description: `Reserved margin for ${values.side} ${unitsString(size)} ${values.symbol}`, status: "completed",
    reference: positionId, metadata: { ...metadata, direction: "debit", balanceAfter: unitsString(newCash) },
  });
  await tx.insert(schema.accountingEvents).values({
    id: crypto.randomUUID(), userId, eventType: "TRADE_RESERVATION",
    amount: unitsString(-reservedMargin), direction: "debit",
    currency: String(portfolio.currency ?? "USD").toUpperCase(),
    balanceAfter: unitsString(newCash), availableAfter: unitsString(newAvailable),
    source: "trade", idempotencyKey: `${positionId}:reservation`,
    metadata: { positionId, symbol: values.symbol, side: values.side, size: unitsString(size), entryPrice: unitsString(entryPrice) },
  });
  await tx.insert(schema.notifications).values({
    id: crypto.randomUUID(), userId, title: "Trade opened",
    message: `${values.side === "long" ? "Long" : "Short"} position opened for ${unitsString(size)} ${values.symbol}.`,
    type: "trade", read: false,
    metadata: { positionId, symbol: values.symbol, side: values.side, entryPrice: unitsString(entryPrice), reservedMargin: unitsString(reservedMargin) },
  });
  await tx.insert(schema.activityLogs).values({
    id: crypto.randomUUID(), userId, actorId: userId, targetUserId: userId,
    action: "trade_opened",
    details: { positionId, symbol: values.symbol, side: values.side, size: unitsString(size), entryPrice: unitsString(entryPrice) },
  });
  return {
    positionId,
    newCash: decimalNumber(newCash),
    newAvailable: decimalNumber(newAvailable),
    newTotal: decimalNumber(newTotal),
    newTrading: decimalNumber(trading),
    reservedMargin: unitsString(reservedMargin),
  };
}
async function settleClosePosition(tx: any, userId: string, positionId: string, requestedExitPrice: number | string | null, context: {
  actorId?: string;
  description?: string;
} = {}) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
  const position = (await tx.select().from(schema.positions).where(and(
    eq(schema.positions.id, positionId), eq(schema.positions.userId, userId),
  )).limit(1))[0] as any;
  if (!position) throw new NovaRpcError("Position not found.", 404);
  if (position.status !== "open") throw new NovaRpcError("Position is already closed.", 409);
  const side = position.side === "buy" ? "long" : position.side === "sell" ? "short" : position.side;
  if (side !== "long" && side !== "short") throw new NovaRpcError("Position has an invalid side.");
  const entryPrice = decimalUnits(position.entryPrice, "Entry price", { positive: true });
  const size = decimalUnits(position.size, "Position size", { positive: true });
  const positionSymbol = normalizeMarketSymbol(String(position.symbol ?? ""));
  const marketControlResolution = await getEffectiveMarketControl(positionSymbol, userId, tx);
  const metadata = position.metadata && typeof position.metadata === "object" ? position.metadata as Record<string, unknown> : {};
  // The reserve is by definition entryPrice x size. Legacy positions can
  // carry non-numeric margin metadata (same tolerance as live-valuation.ts),
  // so never let a corrupt stored value block a close: use the stored value
  // only when it parses as a positive decimal, otherwise recompute it.
  const storedReserved = metadata.reservedMargin ?? metadata.margin;
  const computedReserved = decimalProduct(entryPrice, size);
  let reservedMargin = computedReserved;
  if (storedReserved != null) {
    try {
      const parsedReserved = decimalUnits(storedReserved, "Reserved margin", { nonNegative: true });
      if (parsedReserved > 0n) reservedMargin = parsedReserved;
    } catch {
      reservedMargin = computedReserved;
    }
  }
  const control = marketControlResolution.control;
  const activeControl = marketControlResolution.key != null || control.direction !== "neutral";
  const quote = getCurrentMarketQuote(positionSymbol, userId);
  const streamPrice = side === "long" ? quote.bid : quote.ask;
  const effectiveExitPrice = decimalUnits(String(streamPrice), "Execution price", { positive: true });
  if (!Number.isFinite(quote.timestamp) || quote.timestamp <= 0 || Date.now() - quote.timestamp > 10_000) {
    throw new NovaRpcError("Current market pricing is unavailable. Please try again.", 503);
  }
  const pnl = side === "long"
    ? decimalProduct(effectiveExitPrice - entryPrice, size)
    : decimalProduct(entryPrice - effectiveExitPrice, size);
  const portfolio = await getCanonicalPortfolio(tx, userId);
  if (!portfolio) throw new NovaRpcError("Trading portfolio not found.", 404);
  const currentCash = decimalUnits(portfolio.cashBalance ?? "0", "Cash balance", { nonNegative: true });
  const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  const totalProfit = decimalUnits(portfolio.totalProfit ?? "0", "Total profit");
  const newCash = currentCash + reservedMargin + pnl;
  const newAvailable = newCash;
  const newTotal = newCash + trading;
  if (newCash < 0n) throw new NovaRpcError("Closing this position would create a negative balance.");
  const newTotalProfit = totalProfit + pnl;
  const closedAt = new Date();
  const releaseCash = currentCash + reservedMargin;
  const actorId = context.actorId ?? userId;
  const currency = String(portfolio.currency ?? "USD").toUpperCase();
  const resultEventType = pnl > 0n ? "TRADE_PROFIT" : pnl < 0n ? "TRADE_LOSS" : "TRADE_BREAK_EVEN";
  const resultDirection = pnl > 0n ? "credit" : pnl < 0n ? "debit" : "neutral";
  const closeMetadata = {
    ...metadata, reservedMargin: unitsString(reservedMargin), requestedExitPrice: requestedExitPrice == null ? null : String(requestedExitPrice),
    effectiveExitPrice: unitsString(effectiveExitPrice), exitPrice: unitsString(effectiveExitPrice),
    appliedDirection: control.direction, controlKey: marketControlResolution.key, controlUpdatedAt: control.updatedAt,
    controlTimestamp: control.updatedAt, pnl: unitsString(pnl),
    closedAt: closedAt.toISOString(), direction: pnl >= 0n ? "credit" : "debit", balanceAfter: unitsString(newCash),
    actorId, settlementSource: actorId === userId ? "trade" : "admin_trade",
  };
  const closedRows = await tx.update(schema.positions).set({
    status: "closed", closedAt, exitPrice: unitsString(effectiveExitPrice),
    pnl: unitsString(pnl), metadata: closeMetadata,
  }).where(and(
    eq(schema.positions.id, positionId), eq(schema.positions.userId, userId), eq(schema.positions.status, "open"),
  )).returning();
  if (!closedRows.length) throw new NovaRpcError("Position is already closed.", 409);
  await tx.update(schema.portfolios).set({
    cashBalance: unitsString(newCash), availableBalance: unitsString(newAvailable),
    totalBalance: unitsString(newTotal), totalProfit: unitsString(newTotalProfit),
  }).where(eq(schema.portfolios.id, portfolio.id));
  await syncCanonicalWallet(tx, userId, { cash: newCash, trading, total: newTotal, available: newAvailable });
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId, amount: unitsString(reservedMargin + pnl), type: "position_close",
    description: `Closed ${side} ${unitsString(size)} ${position.symbol ?? ""}`, status: "completed",
    reference: positionId, metadata: closeMetadata,
  });
  await tx.insert(schema.accountingEvents).values([
    {
      id: crypto.randomUUID(), userId, eventType: "TRADE_RELEASE",
      amount: unitsString(reservedMargin), direction: "credit", currency,
      balanceAfter: unitsString(releaseCash), availableAfter: unitsString(releaseCash),
      source: actorId === userId ? "trade" : "admin_trade",
      idempotencyKey: `${positionId}:release`,
      metadata: { positionId, symbol: position.symbol, side, reservedMargin: unitsString(reservedMargin), actorId },
    },
    {
      id: crypto.randomUUID(), userId, eventType: resultEventType,
      amount: unitsString(pnl), direction: resultDirection, currency,
      balanceAfter: unitsString(newCash), availableAfter: unitsString(newAvailable),
      source: actorId === userId ? "trade" : "admin_trade",
      idempotencyKey: `${positionId}:result`,
      metadata: { positionId, symbol: position.symbol, side, pnl: unitsString(pnl), exitPrice: unitsString(effectiveExitPrice), actorId },
    },
  ]);
  await tx.insert(schema.notifications).values({
    id: crypto.randomUUID(), userId,
    title: actorId === userId ? "Trade closed" : "Trade closed by company",
    message: context.description?.trim() || `Closed ${side} position for ${unitsString(size)} ${position.symbol ?? ""}.`,
    type: "trade", read: false,
    metadata: { positionId, side, symbol: position.symbol, pnl: unitsString(pnl), exitPrice: unitsString(effectiveExitPrice), actorId },
  });
  await tx.insert(schema.activityLogs).values({
    id: crypto.randomUUID(), userId, actorId, targetUserId: userId,
    action: actorId === userId ? "trade_closed" : "trade_closed_by_admin",
    details: {
      positionId, symbol: position.symbol, side, pnl: unitsString(pnl),
      exitPrice: unitsString(effectiveExitPrice), settlement: "authoritative",
      ...(context.description?.trim() ? { description: context.description.trim() } : {}),
    },
  });
  return {
    positionId,
    userId,
    side,
    symbol: position.symbol,
    newCash: decimalNumber(newCash),
    newAvailable: decimalNumber(newAvailable),
    newTotal: decimalNumber(newTotal),
    newTrading: decimalNumber(trading),
    pnl: decimalNumber(pnl),
    exitPrice: decimalNumber(effectiveExitPrice),
    requestedExitPrice: requestedExitPrice == null ? null : Number(requestedExitPrice),
    releasedMargin: decimalNumber(reservedMargin),
    settlementAmount: decimalNumber(reservedMargin + pnl),
    controlDirection: control.direction,
    usedAuthoritativePrice: activeControl,
  };
}
const normalizePortfolioBalancePatch = (values: Record<string, unknown>) => {
  const normalized = { ...values };
  const balance = normalized.cashBalance ?? normalized.totalBalance;
  if (balance != null) {
    normalized.cashBalance = balance;
    normalized.totalBalance = balance;
    normalized.availableBalance = balance;
  }
  return normalized;
};
const PRIMARY_ADMIN_EMAIL = DESIGNATED_ADMIN_EMAIL;
const normalizeEmail = (value?: string | null) => value?.trim().toLowerCase() ?? "";
const profileEmailEquals = (email: string) => sql`lower(trim(${schema.profiles.email})) = ${email}`;
const adminOnlyRpcs = new Set(["get_user_count", "get_all_users", "get_user_detail", "get_user_positions_admin"]);
const accountEventStreams = new Map<string, Set<Response>>();

type MarketDirection = "buy" | "neutral" | "sell" | "real" | "smart";
type DatabaseMarketControl = {
  symbol: string;
  direction: MarketDirection;
  volatility: number;
  tickIntervalMs: number;
  targetPrice: number | null;
  updatedAt: string;
  userId?: string;
  durationMinutes: number | null;
  expiresAt: string | null;
};
type MarketControlResolution = {
  control: DatabaseMarketControl;
  key: string | null;
};

const marketDirections = new Set<MarketDirection>(["buy", "neutral", "sell", "real", "smart"]);
const normalizeMarketSymbol = (symbol: string) => {
  const normalized = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!normalized) throw new NovaRpcError("A market symbol is required.");
  return normalized;
};
const marketControlKey = (symbol: string, userId?: string | null) =>
  `synthetic_market_${normalizeMarketSymbol(symbol)}${userId ? `_${userId.trim()}` : ""}`;

function parseDatabaseMarketControl(value: unknown, symbol: string): DatabaseMarketControl | null {
  let parsed: unknown;
  try {
    parsed = typeof value === "string" ? JSON.parse(value) : value;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed as Record<string, unknown>;
  const direction = candidate.direction;
  if (typeof direction !== "string" || !marketDirections.has(direction as MarketDirection)) return null;
  const volatilityValue = Number(candidate.volatility ?? 1);
  const tickIntervalValue = Number(candidate.tickIntervalMs ?? 600);
  if (!Number.isFinite(volatilityValue) || !Number.isFinite(tickIntervalValue)) return null;
  const targetPriceValue = candidate.targetPrice ?? candidate.target_price;
  const targetPrice = targetPriceValue == null ? null : Number(targetPriceValue);
  if (targetPrice != null && (!Number.isFinite(targetPrice) || targetPrice <= 0)) return null;
  if (direction === "smart" && targetPrice == null) return null;
  const expiresAt = candidate.expiresAt == null ? null : String(candidate.expiresAt);
  if (expiresAt != null) {
    const expiryTime = Date.parse(expiresAt);
    if (!Number.isFinite(expiryTime) || expiryTime <= Date.now()) return null;
  }
  const updatedAt = typeof candidate.updatedAt === "string" && candidate.updatedAt
    ? candidate.updatedAt : new Date().toISOString();
  const durationValue = candidate.durationMinutes == null ? null : Number(candidate.durationMinutes);
  return {
    symbol: normalizeMarketSymbol(symbol),
    direction: direction as MarketDirection,
    volatility: Math.min(3, Math.max(0.25, volatilityValue)),
    tickIntervalMs: Math.min(2000, Math.max(250, tickIntervalValue)),
    targetPrice,
    updatedAt,
    ...(typeof candidate.userId === "string" && candidate.userId.trim() ? { userId: candidate.userId.trim() } : {}),
    durationMinutes: durationValue != null && Number.isFinite(durationValue) && durationValue > 0 ? durationValue : null,
    expiresAt,
  };
}

type MarketControlReader = Pick<typeof db, "select">;

async function getEffectiveMarketControl(
  symbol: string,
  userId?: string | null,
  reader: MarketControlReader = db,
): Promise<MarketControlResolution> {
  const normalizedSymbol = normalizeMarketSymbol(symbol);
  const normalizedUserId = userId?.trim() || undefined;
  const keys = normalizedUserId
    ? [marketControlKey(normalizedSymbol, normalizedUserId), marketControlKey(normalizedSymbol)]
    : [marketControlKey(normalizedSymbol)];
  for (const key of keys) {
    const row = (await reader.select().from(schema.adminSettings).where(eq(schema.adminSettings.key, key)).limit(1))[0];
    if (!row) continue;
    const control = parseDatabaseMarketControl(row.value, normalizedSymbol);
    if (control) return { control, key };
  }
  return {
    control: {
      symbol: normalizedSymbol,
      direction: "neutral",
      volatility: 1,
      tickIntervalMs: 600,
      updatedAt: new Date().toISOString(),
      targetPrice: null,
      durationMinutes: null,
      expiresAt: null,
    },
    key: null,
  };
}

class NovaRpcError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "NovaRpcError";
  }
}

function broadcastAccountEvent(userId: string, event: string, payload: Record<string, unknown> = {}) {
  const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const stream of accountEventStreams.get(userId) ?? []) stream.write(message);
}

async function adjustCustomerMetric(input: {
  adminId: string;
  userId: string;
  metric: "balance" | "pnl";
  operation: "set" | "increase" | "decrease";
  amount: string | number;
  description: string;
}) {
  const description = input.description.trim();
  if (!description) throw new Error("A description is required.");
  const amount = decimalUnits(input.amount, "Adjustment amount", {
    nonNegative: input.metric === "balance",
    positive: input.operation !== "set",
  });
  return db.transaction(async (tx) => {
    const profile = (await tx.select({ status: schema.profiles.status }).from(schema.profiles)
      .where(eq(schema.profiles.id, input.userId)).limit(1))[0];
    if (String(profile?.status ?? "").toUpperCase() !== "ACTIVE") {
      throw new NovaRpcError("Balance and P/L adjustments require an active customer account.", 403);
    }
    let portfolio = (await tx.select().from(schema.portfolios)
      .where(eq(schema.portfolios.userId, input.userId))
      .orderBy(asc(schema.portfolios.createdAt))
      .limit(1))[0] as any;
    if (!portfolio) {
      portfolio = (await tx.insert(schema.portfolios)
        .values({ id: crypto.randomUUID(), userId: input.userId })
        .returning())[0] as any;
      portfolio ??= (await tx.select().from(schema.portfolios)
        .where(eq(schema.portfolios.userId, input.userId))
        .orderBy(asc(schema.portfolios.createdAt))
        .limit(1))[0] as any;
    }
    const previous = decimalUnits(
      input.metric === "balance"
        ? portfolio.cashBalance ?? "0"
        : portfolio.adminPnlOverride ?? portfolio.totalProfit ?? "0",
      input.metric === "balance" ? "Customer balance" : "Customer P/L",
      { nonNegative: input.metric === "balance" },
    );
    const next = input.operation === "set"
      ? amount
      : previous + (input.operation === "increase" ? amount : -amount);
    if (input.metric === "balance" && next < 0n) throw new Error("Balance cannot be negative.");
    const delta = next - previous;
    const patch = input.metric === "balance"
      ? {
          cashBalance: unitsString(next),
          availableBalance: unitsString(next),
          totalBalance: unitsString(next),
          ...(portfolio.adminOverrideActive
            ? { adminCashBalance: unitsString(next), adminTotalBalanceOverride: unitsString(next) }
            : {}),
        }
      : { totalProfit: unitsString(next), adminPnlOverride: unitsString(next) };
    await tx.update(schema.portfolios).set(patch).where(eq(schema.portfolios.id, portfolio.id));
    if (input.metric === "balance") {
      await tx.insert(schema.balanceAdjustments).values({
        id: crypto.randomUUID(), userId: input.userId, adminId: input.adminId,
        amount: unitsString(delta), direction: delta >= 0n ? "credit" : "debit",
        reason: description, balanceAfter: unitsString(next),
      });
      const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
      await syncCanonicalWallet(tx, input.userId, {
        cash: next, trading, total: next + trading, available: next,
      });
    }
    await tx.insert(schema.walletTransactions).values({
      id: crypto.randomUUID(), userId: input.userId, amount: unitsString(delta),
      type: input.metric === "balance" ? "admin_balance_adjustment" : "admin_pnl_adjustment",
      description, status: "completed",
      metadata: {
        metric: input.metric, operation: input.operation,
        previousValue: unitsString(previous), newValue: unitsString(next),
        balanceAfter: unitsString(next), direction: delta >= 0n ? "credit" : "debit",
      },
    });
    await tx.insert(schema.notifications).values({
      id: crypto.randomUUID(), userId: input.userId,
      title: input.metric === "balance" ? "Account balance updated" : "Profit/Loss updated",
      message: description, type: "account", read: false,
       metadata: {
         metric: input.metric, operation: input.operation,
         previousValue: unitsString(previous), newValue: unitsString(next),
       },
    });
    await tx.insert(schema.activityLogs).values({
      id: crypto.randomUUID(), userId: input.userId, actorId: input.adminId,
      targetUserId: input.userId, action: input.metric === "balance" ? "balance_adjustment" : "pnl_adjustment",
      details: {
        description,
        operation: input.operation,
        previousValue: unitsString(previous),
        newValue: unitsString(next),
        delta: unitsString(delta),
      },
    });
    return { previous: unitsString(previous), next: unitsString(next), delta: unitsString(delta) };
  });
}

const operationStatuses = new Set(["pending", "active", "completed", "settled", "cancelled", "failed"]);
const operationTransitions: Record<string, string[]> = {
  activate: ["pending"],
  complete: ["active"],
  cancel: ["pending", "active", "completed"],
  settle: ["completed"],
};

async function settleSimulatedOperation(tx: any, operationId: string, actorId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${operationId}))`);
  await tx.execute(sql`select id from simulated_operations where id = ${operationId} for update`);
  const operation = (await tx.select().from(schema.simulatedOperations)
    .where(eq(schema.simulatedOperations.id, operationId)).limit(1))[0] as any;
  if (!operation) throw new NovaRpcError("Simulated operation not found.", 404);
  if (operation.status === "settled") return { operation, events: [], alreadySettled: true };
  if (operation.status !== "completed") throw new NovaRpcError("Only completed operations can be settled.", 409);
  const operationOwner = (await tx.select({ status: schema.profiles.status }).from(schema.profiles)
    .where(eq(schema.profiles.id, String(operation.userId))).limit(1))[0];
  if (String(operationOwner?.status ?? "").toUpperCase() !== "ACTIVE") {
    throw new NovaRpcError("The customer must be authorized before a simulated operation can settle.", 403);
  }

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${String(operation.userId)}))`);
  const portfolio = await getCanonicalPortfolio(tx, String(operation.userId));
  if (!portfolio) throw new NovaRpcError("Trading portfolio not found.", 404);
  const allocation = decimalUnits(operation.allocation, "Operation allocation", { positive: true });
  const actualReturn = decimalUnits(operation.actualReturn ?? "0", "Operation result");
  let cash = decimalUnits(portfolio.cashBalance ?? "0", "Cash balance", { nonNegative: true });
  let available = decimalUnits(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance", { nonNegative: true });
  const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  const currency = String(operation.currency ?? portfolio.currency ?? "USD").toUpperCase();
  const events: any[] = [];

  const applyEvent = async (amount: bigint, eventType: string, keySuffix: string, description: string) => {
    const nextCash = cash + amount;
    const nextAvailable = available + amount;
    if (nextCash < 0n || nextAvailable < 0n) throw new NovaRpcError("Operation settlement would create a negative available balance.");
    const eventId = crypto.randomUUID();
    const direction = amount >= 0n ? "credit" : "debit";
    const idempotencyKey = `${operation.id}:${keySuffix}`;
    const balanceAfter = unitsString(nextCash);
    const availableAfter = unitsString(nextAvailable);
    const event = (await tx.insert(schema.accountingEvents).values({
      id: eventId, userId: operation.userId, operationId: operation.id, eventType,
      amount: unitsString(amount), direction, currency, balanceAfter, availableAfter,
      source: "system_simulated", idempotencyKey,
      metadata: { simulated: true, actorId, operationKind: operation.kind },
    }).returning())[0];
    await tx.update(schema.portfolios).set({
      cashBalance: balanceAfter, availableBalance: availableAfter,
      totalBalance: unitsString(nextCash + trading),
    }).where(eq(schema.portfolios.id, portfolio.id));
    await syncCanonicalWallet(tx, String(operation.userId), {
      cash: nextCash, available: nextAvailable, trading, total: nextCash + trading,
    });
    await tx.insert(schema.walletTransactions).values({
      id: crypto.randomUUID(), userId: operation.userId, amount: unitsString(amount),
      type: "simulated_operation", description, status: "completed", reference: operation.id,
      metadata: {
        source: "system_simulated", simulated: true, operationId: operation.id,
        eventType, direction, balanceAfter, availableAfter,
      },
    });
    cash = nextCash;
    available = nextAvailable;
    events.push(event);
  };

  await applyEvent(allocation, "OPERATION_ALLOCATION", "allocation", `Simulated capital allocation: ${operation.description ?? operation.kind}`);
  await applyEvent(
    actualReturn,
    actualReturn >= 0n ? "OPERATION_RETURN" : "OPERATION_LOSS",
    "result",
    `Simulated operation result: ${operation.description ?? operation.kind}`,
  );
  const settledAt = new Date();
  const updatedOperation = (await tx.update(schema.simulatedOperations).set({
    status: "settled", settledAt, updatedAt: settledAt,
  }).where(and(eq(schema.simulatedOperations.id, operation.id), eq(schema.simulatedOperations.status, "completed"))).returning())[0];
  if (!updatedOperation) throw new NovaRpcError("Operation settlement was already completed.", 409);
  await tx.insert(schema.notifications).values({
    id: crypto.randomUUID(), userId: operation.userId,
    title: "Simulated operation settled",
    message: `${operation.description ?? operation.kind} settled. This is simulated account activity.`,
    type: "simulated_operation", metadata: { operationId: operation.id, simulated: true },
  });
  await tx.insert(schema.activityLogs).values({
    id: crypto.randomUUID(), actorId, targetUserId: operation.userId,
    action: "simulated_operation_settled",
    details: { operationId: operation.id, eventCount: events.length, simulated: true },
  });
  return { operation: updatedOperation, events, alreadySettled: false };
}
type AuthIdentity = {
  userId: string | null;
  clerkUserId: string | null;
  isAdmin: boolean;
  profileEmail: string | null;
  profileStatus: string | null;
  claims: any;
  databaseUnavailable: boolean;
};

async function auth(req: Request): Promise<AuthIdentity> {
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
    req.log.warn({ err: error, clerkUserId: a.userId }, "Nova profile lookup unavailable");
    return {
      userId: a.userId,
      clerkUserId: a.userId,
      isAdmin: false,
      profileEmail: null,
      profileStatus: null,
      claims,
      databaseUnavailable: true,
    };
  }
}

function respondDatabaseUnavailable(res: Response) {
  res.status(503).json({
    error: "The production database is currently unavailable. Please try again later.",
    code: "PRODUCTION_DATABASE_UNAVAILABLE",
  });
}

async function requireAdminMfa(req: Request, res: Response, identity?: Awaited<ReturnType<typeof auth>>) {
  const actor = identity ?? await auth(req);
  if (actor.databaseUnavailable) { respondDatabaseUnavailable(res); return null; }
  if (!actor.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  if (!actor.isAdmin) { res.status(403).json({ error: "Company access required." }); return null; }
  if (!hasServerAuthorizedAdminAccess(actor.isAdmin, actor.profileEmail, actor.claims)) {
    res.status(403).json({ error: "A recent verified second factor is required for company access.", code: "ADMIN_MFA_REQUIRED" });
    return null;
  }
  return actor;
}
async function requireUser(req: Request, res: Response): Promise<string | null> {
  const identity = await auth(req);
  if (identity.databaseUnavailable) { respondDatabaseUnavailable(res); return null; }
  const { userId } = identity;
  if (!userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  return userId;
}
async function requireActiveUser(req: Request, res: Response): Promise<string | null> {
  const identity = await auth(req);
  if (identity.databaseUnavailable) { respondDatabaseUnavailable(res); return null; }
  if (!identity.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  if (!identity.isAdmin && String(identity.profileStatus ?? "").toUpperCase() !== "ACTIVE") {
    res.status(403).json({
      error: "Your account is under review. Financial access will be enabled after company approval.",
      code: "ACCOUNT_UNDER_REVIEW",
    });
    return null;
  }
  return identity.userId;
}
/**
 * The ISO 4217 currency for an ISO alpha-2 country code (NG -> NGN, US -> USD),
 * or null when the country is missing or has no single ISO currency.
 * A customer's account currency always follows the country they chose at
 * registration; balances are stored as plain numbers in that currency and
 * are never converted — there is no FX conversion anywhere in the system.
 */
function currencyForCountry(countryCode: string | null | undefined): string | null {
  const code = String(countryCode ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  try {
    const currency = getCountryData(code as any)?.currency?.[0]?.toUpperCase() ?? "";
    return /^[A-Z]{3}$/.test(currency) ? currency : null;
  } catch {
    return null;
  }
}
async function jit(userId: string, details?: { email?: string; firstName?: string; lastName?: string; currency?: string }) {
  const normalizedUserId = userId.trim();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${normalizedUserId}))`);
    let profile = await tx.select().from(schema.profiles).where(or(
      eq(schema.profiles.userId, normalizedUserId),
      eq(schema.profiles.id, normalizedUserId),
    )).orderBy(asc(schema.profiles.createdAt), asc(schema.profiles.id)).limit(1);
    const email = normalizeEmail(details?.email);
    const isPrimaryAdmin = email === PRIMARY_ADMIN_EMAIL;
    if (!profile[0] && email) {
      profile = await tx.select().from(schema.profiles).where(profileEmailEquals(email))
        .orderBy(asc(schema.profiles.createdAt), asc(schema.profiles.id)).limit(1);
      if (profile[0]) {
        if (profile[0].userId && profile[0].userId !== normalizedUserId) {
          throw new NovaRpcError("This email is already linked to another authenticated account.", 409);
        }
        await tx.update(schema.profiles).set({
          userId: normalizedUserId,
          email,
          status: isPrimaryAdmin ? "ACTIVE" : "UNDER_REVIEW",
          ...(isPrimaryAdmin ? { role: "SUPER_ADMIN", isAdmin: true } : {}),
        }).where(eq(schema.profiles.id, profile[0].id));
        profile = await tx.select().from(schema.profiles).where(eq(schema.profiles.id, profile[0].id)).limit(1);
      }
    }
    if (!profile[0]) {
      await tx.insert(schema.profiles).values({
        id: normalizedUserId, userId: normalizedUserId, email,
        firstName: details?.firstName ?? "", lastName: details?.lastName ?? "",
        status: isPrimaryAdmin ? "ACTIVE" : "UNDER_REVIEW",
        role: isPrimaryAdmin ? "SUPER_ADMIN" : "USER", isAdmin: isPrimaryAdmin,
      }).onConflictDoNothing();
      profile = await tx.select().from(schema.profiles).where(or(
        eq(schema.profiles.id, normalizedUserId),
        eq(schema.profiles.userId, normalizedUserId),
      )).orderBy(asc(schema.profiles.createdAt), asc(schema.profiles.id)).limit(1);
    } else if (isPrimaryAdmin && (profile[0].role !== "SUPER_ADMIN" || !profile[0].isAdmin)) {
      await tx.update(schema.profiles).set({
        email: PRIMARY_ADMIN_EMAIL,
        role: "SUPER_ADMIN",
        isAdmin: true,
      }).where(eq(schema.profiles.id, profile[0].id));
      profile = await tx.select().from(schema.profiles).where(eq(schema.profiles.id, profile[0].id)).limit(1);
    } else if (profile[0]?.status === "PENDING" && !isPrimaryAdmin) {
      await tx.update(schema.profiles).set({ status: "UNDER_REVIEW" }).where(eq(schema.profiles.id, profile[0].id));
      profile = await tx.select().from(schema.profiles).where(eq(schema.profiles.id, profile[0].id)).limit(1);
    }
    if (profile[0] && (isPrimaryAdmin || String(profile[0].status).toUpperCase() === "ACTIVE")) {
      const profileId = profile[0].id;
      // The account currency follows the country the customer chose. Accounts
      // created before this fix were defaulted to USD; correct that default
      // (and only that default) so existing customers see their own currency.
      const countryCurrency = currencyForCountry(profile[0].country);
      const currency = countryCurrency ?? (details?.currency?.toUpperCase() || "USD");
      const existingPortfolio = (await tx.select({ id: schema.portfolios.id, currency: schema.portfolios.currency }).from(schema.portfolios)
        .where(eq(schema.portfolios.userId, profileId))
        .orderBy(asc(schema.portfolios.createdAt), asc(schema.portfolios.id)).limit(1))[0];
      if (!existingPortfolio) {
        await tx.insert(schema.portfolios).values({ id: crypto.randomUUID(), userId: profileId, currency });
      } else if (countryCurrency && ["USD", ""].includes(String(existingPortfolio.currency ?? "").toUpperCase())) {
        await tx.update(schema.portfolios).set({ currency: countryCurrency }).where(eq(schema.portfolios.id, existingPortfolio.id));
      }
      const existingWallet = (await tx.select({ id: schema.wallets.id, currency: schema.wallets.currency }).from(schema.wallets)
        .where(eq(schema.wallets.userId, profileId))
        .orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id)).limit(1))[0];
      if (!existingWallet) {
        await tx.insert(schema.wallets).values({ id: crypto.randomUUID(), userId: profileId, currency });
      } else if (countryCurrency && ["USD", ""].includes(String(existingWallet.currency ?? "").toUpperCase())) {
        await tx.update(schema.wallets).set({ currency: countryCurrency }).where(eq(schema.wallets.id, existingWallet.id));
      }
    }
    return profile[0];
  });
}
const nova = Router();

nova.post("/registration/pending", async (req, res) => {
  const body = req.body ?? {};
  const email = normalizeEmail(body.email);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: "A valid email address is required." }); return;
  }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${email}))`);
    const existing = (await tx.select().from(schema.profiles)
      .where(profileEmailEquals(email))
      .orderBy(asc(schema.profiles.createdAt), asc(schema.profiles.id)).limit(1))[0];
    if (existing) {
      if (String(existing.status ?? "").toUpperCase() === "ACTIVE" && existing.userId?.startsWith("user_")) {
        throw new NovaRpcError("An account with this email already exists.", 409);
      }
      await tx.update(schema.profiles).set({
        email,
        firstName: typeof body.firstName === "string" ? body.firstName.trim() : existing.firstName,
        lastName: typeof body.lastName === "string" ? body.lastName.trim() : existing.lastName,
        username: typeof body.username === "string" ? body.username.trim().toLowerCase() : existing.username,
        phone: typeof body.phone === "string" ? body.phone.trim() : existing.phone,
        country: typeof body.country === "string" ? body.country.trim().toUpperCase() : existing.country,
        status: "PENDING",
      }).where(eq(schema.profiles.id, existing.id));
      return { email, status: "PENDING" };
    }
    await tx.insert(schema.profiles).values({
      id: crypto.randomUUID(),
      email,
      firstName: typeof body.firstName === "string" ? body.firstName.trim() : "",
      lastName: typeof body.lastName === "string" ? body.lastName.trim() : "",
      username: typeof body.username === "string" ? body.username.trim().toLowerCase() : null,
      phone: typeof body.phone === "string" ? body.phone.trim() : null,
      country: typeof body.country === "string" ? body.country.trim().toUpperCase() : null,
      role: "USER",
      status: "PENDING",
      isAdmin: false,
    });
    return { email, status: "PENDING" };
  });
  res.status(201).json(result);
});

nova.post("/registration/status", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.json({ needsVerification: false }); return;
  }
  const profile = (await db.select({
    status: schema.profiles.status,
    userId: schema.profiles.userId,
  }).from(schema.profiles).where(profileEmailEquals(email)).limit(1))[0];
  const hasClerkIdentity = Boolean(profile?.userId?.startsWith("user_"));
  res.json({
    needsVerification: String(profile?.status ?? "").toUpperCase() === "PENDING" || (Boolean(profile) && !hasClerkIdentity),
  });
});

nova.use(async (req, _res, next) => {
  const a = await auth(req);
  if (a.databaseUnavailable) { next(); return; }
  if (a.userId) {
    const c = a.claims ?? {};
    const identityId = a.clerkUserId ?? a.userId;
    let details = { email: c.email ?? c.email_address ?? a.profileEmail, firstName: c.first_name ?? c.firstName, lastName: c.last_name ?? c.lastName };
    if (!details.email) {
      const clerkUser = await clerkClient.users.getUser(identityId);
      const primaryEmail = clerkUser.emailAddresses.find((email) => email.id === clerkUser.primaryEmailAddressId)?.emailAddress;
      details = { email: primaryEmail, firstName: clerkUser.firstName ?? undefined, lastName: clerkUser.lastName ?? undefined };
    }
    await jit(identityId, details);
  }
  next();
});

nova.get("/me", async (req, res) => {
  const userId = await requireUser(req, res); if (!userId) return;
  const profile = await jit(userId);
  const portfolio = profile
    ? (await db.select({ currency: schema.portfolios.currency }).from(schema.portfolios)
      .where(eq(schema.portfolios.userId, profile.id)).orderBy(asc(schema.portfolios.createdAt)).limit(1))[0]
    : null;
  const wallet = profile && !portfolio
    ? (await db.select({ currency: schema.wallets.currency }).from(schema.wallets)
      .where(eq(schema.wallets.userId, profile.id)).orderBy(asc(schema.wallets.createdAt)).limit(1))[0]
    : null;
  res.json({ user: profile ? { ...output(profile as any), currency: portfolio?.currency ?? wallet?.currency ?? "USD" } : null });
});

nova.get("/payment-methods", async (req, res): Promise<void> => {
  const userId = await requireUser(req, res);
  if (!userId) return;

  try {
    const [bankAccounts, cryptoWallets] = await Promise.all([
      db.select({
        id: schema.depositAccounts.id,
        bank_name: schema.depositAccounts.bankName,
        account_name: schema.depositAccounts.accountName,
        account_number: schema.depositAccounts.accountNumber,
        routing_number: schema.depositAccounts.routingNumber,
        swift_code: schema.depositAccounts.swiftCode,
        country: schema.depositAccounts.country,
        currency: schema.depositAccounts.currency,
      }).from(schema.depositAccounts)
        .where(eq(schema.depositAccounts.status, "approved"))
        .orderBy(asc(schema.depositAccounts.bankName), asc(schema.depositAccounts.id)),
      db.select({
        id: schema.cryptoWallets.id,
        coin: schema.cryptoWallets.coin,
        network: schema.cryptoWallets.network,
        address: schema.cryptoWallets.address,
        label: schema.cryptoWallets.label,
      }).from(schema.cryptoWallets)
        .where(eq(schema.cryptoWallets.status, "approved"))
        .orderBy(asc(schema.cryptoWallets.coin), asc(schema.cryptoWallets.network), asc(schema.cryptoWallets.id)),
    ]);

    res.json({ bankAccounts, cryptoWallets });
  } catch (error) {
    if (isDatabaseFailure(error)) {
      respondDatabaseUnavailable(res);
      return;
    }
    req.log.error({ err: error }, "Unable to load approved payment methods");
    res.status(500).json({ error: "Unable to load deposit instructions. Please try again." });
  }
});

nova.post("/profile/preferences", async (req, res) => {
  const userId = await requireUser(req, res); if (!userId) return;
  const body = req.body ?? {};
  const countryValue = body.country ?? body.countryCode ?? body.country_code;
  const country = typeof countryValue === "string" ? countryValue.trim().toUpperCase() : "";
  let countryData: ReturnType<typeof getCountryData>;
  try {
    countryData = getCountryData(country as any);
    if (!countryData?.iso3 || countryData.iso2 !== country) throw new Error("Unknown country");
  } catch {
    res.status(400).json({ error: "A valid ISO alpha-2 country code is required." }); return;
  }
  const currency = countryData.currency?.[0]?.toUpperCase() ?? "";
  if (!/^[A-Z]{3}$/.test(currency)) {
    res.status(400).json({ error: "The selected country does not have a supported ISO 4217 currency." }); return;
  }
  const profile = await jit(userId);
  if (!profile) { res.status(404).json({ error: "Profile not found." }); return; }
  const submittedEmail = normalizeEmail(body.email);
  if (submittedEmail && submittedEmail !== normalizeEmail(profile.email)) {
    res.status(409).json({ error: "Registration details do not match the signed-in account." }); return;
  }
  const profileId = profile.id;
  const firstName = typeof body.firstName === "string" ? body.firstName.trim() : undefined;
  const lastName = typeof body.lastName === "string" ? body.lastName.trim() : undefined;
  const username = typeof body.username === "string" ? body.username.trim() : undefined;
  const phone = typeof body.phone === "string" ? body.phone.trim() : undefined;
  const referralCode = typeof body.referralCode === "string" ? body.referralCode.trim() : undefined;
  try {
    await db.transaction(async (tx) => {
      await tx.update(schema.profiles).set({
        country, ...(firstName !== undefined ? { firstName } : {}),
        ...(lastName !== undefined ? { lastName } : {}),
        ...(username !== undefined ? { username } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(referralCode !== undefined ? { referralCode } : {}),
      }).where(eq(schema.profiles.id, profileId));
      // The currency always follows the country the customer chose, whatever
      // their account status. An account under review has no portfolio/wallet
      // rows yet, so the update touches nothing until approval creates them
      // (with the country currency). Existing rows are re-derived on every
      // save, so an account stuck on USD is fixed the next time the customer
      // saves their country in Account Settings.
      const portfolios = await tx.select({ id: schema.portfolios.id }).from(schema.portfolios)
        .where(eq(schema.portfolios.userId, profileId)).orderBy(asc(schema.portfolios.createdAt));
      if (portfolios.length) {
        await tx.update(schema.portfolios).set({ currency }).where(eq(schema.portfolios.userId, profileId));
      } else if (String(profile.status).toUpperCase() === "ACTIVE" || profile.isAdmin) {
        await tx.insert(schema.portfolios).values({ id: crypto.randomUUID(), userId: profileId, currency });
      }
      const wallets = await tx.select({ id: schema.wallets.id }).from(schema.wallets)
        .where(eq(schema.wallets.userId, profileId)).orderBy(asc(schema.wallets.createdAt));
      if (wallets.length) {
        await tx.update(schema.wallets).set({ currency }).where(eq(schema.wallets.userId, profileId));
      } else if (String(profile.status).toUpperCase() === "ACTIVE" || profile.isAdmin) {
        await tx.insert(schema.wallets).values({ id: crypto.randomUUID(), userId: profileId, currency });
      }
    });
    res.json({ country, currency, countryName: countryData.name });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Unable to save profile preferences." });
  }
});

// Real current prices (TwelveData when keyed, else Yahoo). This is the
// fallback that was missing when the Railway WebSocket host disappeared:
// the browser polls this in place, no page refresh, and every quote carries
// its upstream timestamp/source. Nothing here is simulated.
nova.get("/market-prices", async (req, res) => {
  const raw = typeof req.query.symbols === "string" ? req.query.symbols : "";
  const symbols = raw.split(",").map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9.]{1,12}(\/[A-Z]{3,5})?$/.test(x)).slice(0, 48);
  if (symbols.length === 0) return res.status(400).json({ error: "symbols query parameter is required" });
  try {
    const { prices, missing } = await getMarketPrices(symbols);
    res.setHeader("Cache-Control", "public, s-maxage=8, stale-while-revalidate=20");
    return res.json({ prices, missing, generatedAt: new Date().toISOString() });
  } catch {
    return res.status(502).json({ error: "price feed unavailable", prices: [], missing: symbols });
  }
});

nova.get("/market-stream-ticket", async (req, res) => {
  const identity = await auth(req);
  // Public visitors may view the synthetic market tape. An anonymous ticket
  // is global-only and cannot access user-scoped controls or account data.
  res.json({ ticket: issueMarketTicket(identity.databaseUnavailable ? null : identity.userId), path: "/api/market-stream" });
});

nova.get("/admin-preflight", async (req, res) => {
  const actor = await requireAdminMfa(req, res);
  if (!actor) return;
  // This endpoint deliberately performs no Admin data fan-out. It is only a
  // server-authoritative gate before the Admin UI starts its parallel loads.
  res.json({ data: { ok: true, role: "SUPER_ADMIN" } });
});

nova.get("/account-events", async (req, res) => {
  // This endpoint only prompts the client to refresh; it does not read or
  // return profile data. Check Clerk identity directly to avoid waiting on the
  // database-backed profile lookup used by financial routes.
  if (!getAuth(req).userId) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  // Keep legacy EventSource clients fresh without leaving an HTTP request open
  // for minutes. EventSource honors this retry delay and reconnects to refresh.
  res.write(`retry: 30000\nevent: account-update\ndata: {"reason":"poll"}\n\n`);
  res.end();
});

nova.all("/dashboard", async (req, res) => {
  const userId = await requireActiveUser(req, res); if (!userId) return;
  const portfolio = await getCanonicalPortfolio(db, userId);
  const wallet = await getCanonicalWallet(db, userId);
  const transactions = await db.select().from(schema.walletTransactions).where(eq(schema.walletTransactions.userId, userId)).orderBy(desc(schema.walletTransactions.createdAt)).limit(10);
  const holdings = await db.select().from(schema.portfolioHoldings).where(eq(schema.portfolioHoldings.userId, userId)).limit(50);
  const openPositions = await db.select().from(schema.positions).where(and(
    eq(schema.positions.userId, userId), eq(schema.positions.status, "open"),
  )).orderBy(desc(schema.positions.createdAt)).limit(200);
  const p = portfolio as any; const w = wallet as any;
  const cashBalance = Number(p?.cashBalance ?? 0);
  const availableBalance = Number(p?.availableBalance ?? p?.cashBalance ?? 0);
  const totalBalance = Number(p?.totalBalance ?? p?.cashBalance ?? 0);
  const currency = String(p?.currency ?? w?.currency ?? "USD").toUpperCase();
  const account = { id: w?.id ?? p?.id ?? userId, user_id: userId, account_number: p?.accountNumber ?? p?.id ?? w?.address ?? null, currency,
    available_balance: availableBalance, cash_balance: cashBalance, total_balance: totalBalance,
    trading_balance: Number(p?.tradingBalance ?? 0),
    pending_balance: Number(p?.pendingBalance ?? 0), total_deposits: Number(p?.totalDeposits ?? 0), total_withdrawals: Number(p?.totalWithdrawals ?? 0), total_profit: Number(p?.totalProfit ?? 0) };
  const valuation = calculateLiveValuation(openPositions as any[], p ?? {}, userId);
  res.json({ account, portfolio: p ? output(p) : null, valuation, recentTransactions: transactions.map((x) => output(x as any)), investments: holdings.map((x) => output(x as any)) });
});

nova.get("/valuation", async (req, res) => {
  const userId = await requireActiveUser(req, res); if (!userId) return;
  const portfolio = await getCanonicalPortfolio(db, userId);
  const openPositions = await db.select().from(schema.positions).where(and(
    eq(schema.positions.userId, userId), eq(schema.positions.status, "open"),
  )).orderBy(desc(schema.positions.createdAt)).limit(200);
  res.json({ valuation: calculateLiveValuation(openPositions as any[], (portfolio as any) ?? {}, userId) });
});

/**
 * Shared withdrawal-approval engine.
 *
 * Deducts the amount from the customer's canonical portfolio, syncs the
 * wallet, records the wallet transaction, the accounting event and the
 * activity log, and marks the request "approved". Runs inside the caller's
 * transaction (tx) so the caller can add its own steps around it — the
 * client-codes verification router marks the request "completed" right
 * after this returns, inside the same transaction.
 *
 * Used by the company RPC (admin_approve_withdrawal) and by the client-codes
 * verification router, so the money movement is identical in both paths.
 * Throws NovaRpcError on a missing request or insufficient funds. A
 * non-pending request returns { alreadyProcessed: true } instead of throwing.
 */
export async function approveWithdrawalRequestTx(tx: any, requestId: string, actorId: string, reason: string | null) {
  await tx.execute(sql`select id from withdrawal_requests where id = ${requestId} for update`);
  const request = (await tx.select().from(schema.withdrawalRequests).where(eq(schema.withdrawalRequests.id, requestId)).limit(1))[0] as any;
  if (!request) throw new NovaRpcError("Withdrawal request not found.", 404);
  if (request.status !== "pending") return { status: request.status, alreadyProcessed: true };
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${request.userId}))`);
  const amount = decimalUnits(request.amount, "Withdrawal amount", { positive: true });
  const portfolio = (await tx.select().from(schema.portfolios).where(eq(schema.portfolios.userId, request.userId))
    .orderBy(asc(schema.portfolios.createdAt)).limit(1))[0] as any;
  if (!portfolio) throw new NovaRpcError("Customer portfolio not found.", 404);
  const currentCash = decimalUnits(portfolio.cashBalance ?? "0", "Customer balance", { nonNegative: true });
  const currentAvailable = decimalUnits(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance", { nonNegative: true });
  const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
  if (currentAvailable < amount || currentCash < amount) throw new NovaRpcError("Withdrawal cannot be approved: insufficient available funds.", 409);
  const nextCash = currentCash - amount;
  const nextAvailable = currentAvailable - amount;
  const currentWithdrawals = decimalUnits(portfolio.totalWithdrawals ?? "0", "Withdrawal total", { nonNegative: true });
  const nextWithdrawals = currentWithdrawals + amount;
  await tx.update(schema.portfolios).set({
    cashBalance: unitsString(nextCash), availableBalance: unitsString(nextAvailable), totalBalance: unitsString(nextCash + trading),
    totalWithdrawals: unitsString(nextWithdrawals), updatedAt: new Date(),
  }).where(eq(schema.portfolios.id, portfolio.id));
  await syncCanonicalWallet(tx, request.userId, {
    cash: nextCash, trading, total: nextCash + trading, available: nextAvailable,
  });
  await tx.insert(schema.walletTransactions).values({
    id: crypto.randomUUID(), userId: request.userId, amount: unitsString(-amount), type: "withdraw",
    description: `Withdrawal request ${requestId} approved`, status: "completed", reference: requestId,
    metadata: { direction: "debit", balanceAfter: unitsString(nextCash), requestId, approvedBy: actorId },
  });
  await tx.insert(schema.accountingEvents).values({
    id: crypto.randomUUID(), userId: request.userId, eventType: "WITHDRAWAL",
    amount: unitsString(-amount), direction: "debit", currency: String(portfolio.currency ?? "USD").toUpperCase(),
    balanceAfter: unitsString(nextCash), availableAfter: unitsString(nextAvailable),
    source: "admin_withdrawal", idempotencyKey: `${requestId}:withdrawal`,
    metadata: { requestId, amount: unitsString(amount), approvedBy: actorId },
  });
  await tx.update(schema.withdrawalRequests).set({
    status: "approved", adminNotes: reason, processedBy: actorId, processedAt: new Date(),
  }).where(and(eq(schema.withdrawalRequests.id, requestId), eq(schema.withdrawalRequests.status, "pending")));
  await tx.insert(schema.activityLogs).values({
    id: crypto.randomUUID(), userId: request.userId, actorId, targetUserId: request.userId,
    action: "withdrawal_approved", details: { requestId, amount: unitsString(amount), balanceAfter: unitsString(nextCash) },
  });
  return { status: "approved", alreadyProcessed: false, balance: unitsString(nextCash) };
}

nova.post("/rpc/:name", async (req, res) => {
  const args = req.body ?? {}; const name = req.params.name;
  try {
    if (name === "get_visible_instruments") {
      try {
        let rows = await db.select().from(schema.marketInstruments).where(and(eq(schema.marketInstruments.active, true), eq(schema.marketInstruments.isVisible, true)));
        if (!rows.length) {
          const defaults = [{ symbol: "EURUSD", name: "EUR/USD", category: "forex", basePrice: "1.08" }, { symbol: "GBPUSD", name: "GBP/USD", category: "forex", basePrice: "1.27" }, { symbol: "USDJPY", name: "USD/JPY", category: "forex", basePrice: "150" }];
          await db.insert(schema.marketInstruments).values(defaults.map((x) => ({ ...x, id: crypto.randomUUID(), active: true, isVisible: true }))).onConflictDoNothing();
          rows = await db.select().from(schema.marketInstruments).where(and(eq(schema.marketInstruments.active, true), eq(schema.marketInstruments.isVisible, true)));
        }
        res.json({ data: rows.map((x) => output(x as any)) }); return;
      } catch (error) {
        req.log.warn({ err: error, rpc: name }, "Visible instrument lookup unavailable");
        respondDatabaseUnavailable(res); return;
      }
    }
    const userId = await requireUser(req, res); if (!userId) return;
    const actor = await auth(req);
    if (actor.databaseUnavailable) { respondDatabaseUnavailable(res); return; }
    if (name.startsWith("admin_") || adminOnlyRpcs.has(name)) {
      if (!await requireAdminMfa(req, res, actor)) return;
    }
    const activeUserRpcs = new Set([
      "ensure_wallet", "record_pending_order", "record_rejected_order", "record_executed_order",
      "cancel_pending_order", "update_position_risk", "execute_pending_order",
      "process_transfer", "process_user_transfer", "open_position", "close_position",
      "request_deposit_proof_upload", "request_deposit", "request_withdrawal",
    ]);
    if (activeUserRpcs.has(name) && !actor.isAdmin) {
      const activeUserId = await requireActiveUser(req, res);
      if (!activeUserId) return;
    }
    if (name === "get_user_operations" || name === "get_operation_events" || name === "admin_get_operations" || name === "admin_get_operation_events") {
      const requestedTargetUserId = args.p_user_id ?? args.user_id ?? args.target_user_id;
      const targetUserId = name.startsWith("admin_")
        ? (requestedTargetUserId == null || String(requestedTargetUserId).trim() === "" ? null : String(requestedTargetUserId))
        : userId;
      if (name.endsWith("operation_events")) {
        const operationId = String(args.p_operation_id ?? args.operation_id ?? "");
        const operation = (await db.select().from(schema.simulatedOperations).where(and(
          eq(schema.simulatedOperations.id, operationId),
          ...(targetUserId ? [eq(schema.simulatedOperations.userId, targetUserId)] : []),
        )).limit(1))[0];
        if (!operation) throw new NovaRpcError("Simulated operation not found.", 404);
        const events = await db.select().from(schema.accountingEvents)
          .where(eq(schema.accountingEvents.operationId, operationId))
          .orderBy(asc(schema.accountingEvents.createdAt));
        res.json({ data: events.map((event) => output(event as any)) }); return;
      }
      const conditions = targetUserId ? [eq(schema.simulatedOperations.userId, targetUserId)] : [];
      const status = String(args.p_status ?? args.status ?? "").trim().toLowerCase();
      if (status && operationStatuses.has(status)) conditions.push(eq(schema.simulatedOperations.status, status));
      const operations = await db.select().from(schema.simulatedOperations)
        .where(and(...conditions)).orderBy(desc(schema.simulatedOperations.createdAt)).limit(Math.min(500, Math.max(1, Number(args.p_limit ?? args.limit ?? 100))));
      res.json({ data: operations.map((operation) => output(operation as any)) }); return;
    }
    if (name === "admin_create_operation") {
      const targetUserId = String(args.p_user_id ?? args.user_id ?? args.target_user_id ?? "");
      const kind = String(args.p_kind ?? args.kind ?? "capital_allocation").trim();
      const description = String(args.p_description ?? args.description ?? "").trim();
      const allocation = decimalUnits(args.p_allocation ?? args.allocation, "Operation allocation", { positive: true });
      const expectedReturn = decimalUnits(args.p_expected_return ?? args.expected_return ?? "0", "Expected return");
      if (!targetUserId || !kind) throw new NovaRpcError("A target user and operation kind are required.");
      const target = (await db.select({ id: schema.profiles.id, status: schema.profiles.status }).from(schema.profiles).where(eq(schema.profiles.id, targetUserId)).limit(1))[0];
      if (!target) throw new NovaRpcError("Target user not found.", 404);
      if (String(target.status).toUpperCase() !== "ACTIVE") {
        throw new NovaRpcError("The customer must be authorized before receiving simulated account operations.", 403);
      }
      const row = (await db.insert(schema.simulatedOperations).values({
        id: crypto.randomUUID(), userId: targetUserId, createdBy: userId, kind,
        status: "pending", currency: String(args.p_currency ?? args.currency ?? "USD").toUpperCase(),
        allocation: unitsString(allocation), expectedReturn: unitsString(expectedReturn),
        description: description || null, simulated: true,
        startsAt: args.p_starts_at ? new Date(String(args.p_starts_at)) : null,
        settlesAt: args.p_settles_at ? new Date(String(args.p_settles_at)) : null,
        settlementKey: crypto.randomUUID(),
        metadata: { simulated: true, createdBy: userId },
      }).returning())[0];
      await db.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), actorId: userId, targetUserId,
        action: "simulated_operation_created",
        details: { operationId: row.id, kind, allocation: unitsString(allocation), simulated: true },
      });
      res.json({ data: output(row as any) }); return;
    }
    if (name === "admin_operation_action") {
      const operationId = String(args.p_operation_id ?? args.operation_id ?? "");
      const action = String(args.p_action ?? args.action ?? "").trim().toLowerCase();
      if (!operationId || !operationTransitions[action]) throw new NovaRpcError("Invalid operation action.");
      if (action === "settle") {
        const result = await db.transaction((tx) => settleSimulatedOperation(tx, operationId, userId));
        if (!result.alreadySettled) broadcastAccountEvent(String(result.operation.userId), "account-update", {
          metric: "simulated-operation", operation_id: operationId,
        });
        res.json({ data: { ...output(result.operation as any), already_settled: result.alreadySettled, events: result.events.map((event: any) => output(event)) } }); return;
      }
      const current = (await db.select().from(schema.simulatedOperations)
        .where(eq(schema.simulatedOperations.id, operationId)).limit(1))[0] as any;
      if (!current) throw new NovaRpcError("Simulated operation not found.", 404);
      const operationOwner = (await db.select({ status: schema.profiles.status }).from(schema.profiles)
        .where(eq(schema.profiles.id, String(current.userId))).limit(1))[0];
      if (String(operationOwner?.status ?? "").toUpperCase() !== "ACTIVE") {
        throw new NovaRpcError("The customer must be authorized before changing a simulated operation.", 403);
      }
      if (!operationTransitions[action].includes(String(current.status))) {
        throw new NovaRpcError(`Cannot ${action} an operation in ${current.status} status.`, 409);
      }
      const now = new Date();
      const patch: Record<string, unknown> = {
        status: action === "activate" ? "active" : action === "complete" ? "completed" : action === "cancel" ? "cancelled" : "failed",
        updatedAt: now,
      };
      if (action === "activate") patch.activatedAt = now;
      if (action === "complete") {
        patch.completedAt = now;
        patch.actualReturn = unitsString(decimalUnits(args.p_actual_return ?? args.actual_return ?? current.expectedReturn ?? "0", "Actual return"));
      }
      if (action === "cancel") patch.cancelledAt = now;
      const row = (await db.update(schema.simulatedOperations).set(patch as any)
        .where(and(eq(schema.simulatedOperations.id, operationId), eq(schema.simulatedOperations.status, current.status))).returning())[0];
      if (!row) throw new NovaRpcError("Operation changed before the action completed.", 409);
      await db.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), actorId: userId, targetUserId: String(row.userId),
        action: `simulated_operation_${action}`,
        details: { operationId, status: row.status, simulated: true },
      });
      res.json({ data: output(row as any) }); return;
    }
    if (name === "admin_get_portfolio_overrides" || name === "admin_set_portfolio_overrides") {
      const target = String(args.target_user_id ?? args.p_user_id ?? userId);
      if (name === "admin_set_portfolio_overrides") {
        const targetProfile = (await db.select({ status: schema.profiles.status }).from(schema.profiles)
          .where(eq(schema.profiles.id, target)).limit(1))[0];
        if (!targetProfile) throw new NovaRpcError("Customer not found.", 404);
        if (String(targetProfile.status ?? "").toUpperCase() !== "ACTIVE") {
          throw new NovaRpcError("Portfolio overrides require an active customer account.", 403);
        }
        const map: Record<string, string> = {
          p_total_balance: "adminTotalBalanceOverride", p_cash: "adminCashBalance",
          p_starting: "adminStartingBalance", p_trading: "adminTradingBalance",
          p_equity: "adminEquityOverride", p_pnl: "adminPnlOverride",
          p_portfolio_value: "adminPortfolioValueOverride", p_pending_balance: "pendingBalance",
          p_total_deposits: "totalDeposits", p_total_withdrawals: "totalWithdrawals",
          p_total_profit: "totalProfit", p_active: "adminOverrideActive",
        };
        const patch = Object.fromEntries(Object.entries(map).filter(([k]) => k in args).map(([k, v]) => [v, args[k]]));
        const requestedBalance = args.p_cash ?? args.p_total_balance;
        if (requestedBalance != null) {
          Object.assign(patch, {
            cashBalance: requestedBalance,
            totalBalance: requestedBalance,
            availableBalance: requestedBalance,
            adminCashBalance: requestedBalance,
            adminTotalBalanceOverride: requestedBalance,
          });
        }
        let portfolio = (await db.select().from(schema.portfolios)
          .where(eq(schema.portfolios.userId, target))
          .orderBy(asc(schema.portfolios.createdAt))
          .limit(1))[0];
        if (!portfolio) {
          portfolio = (await db.insert(schema.portfolios)
            .values({ id: crypto.randomUUID(), userId: target })
            .returning())[0];
          portfolio ??= (await db.select().from(schema.portfolios)
            .where(eq(schema.portfolios.userId, target))
            .orderBy(asc(schema.portfolios.createdAt))
            .limit(1))[0];
        }
        if (!portfolio) throw new Error("Could not create portfolio.");
        await db.update(schema.portfolios).set(patch as any).where(eq(schema.portfolios.id, portfolio.id));
      }
      const row = (await db.select().from(schema.portfolios)
        .where(eq(schema.portfolios.userId, target))
        .orderBy(asc(schema.portfolios.createdAt))
        .limit(1))[0];
      res.json({ data: row ? [output(row as any)] : [] }); return;
    }
    if (name === "admin_get_market_control") {
      const symbol = normalizeMarketSymbol(String(args.p_symbol ?? "EURUSD"));
      const targetUserId = args.p_user_id == null && args.user_id == null
        ? undefined : String(args.p_user_id ?? args.user_id);
      const { control } = await getEffectiveMarketControl(symbol, targetUserId);
      res.json({ data: { ...control, currentPrice: getCurrentMarketPrice(symbol, targetUserId) } }); return;
    }
    if (name === "admin_set_market_control") {
      const directionValue = String(args.p_direction ?? "neutral");
      if (!marketDirections.has(directionValue as MarketDirection)) { res.status(400).json({ error: "Invalid market direction." }); return; }
      const direction = directionValue as MarketDirection;
      const targetUserValue = args.p_user_id ?? args.user_id;
      const targetUserId = targetUserValue == null || String(targetUserValue).trim() === "" ? undefined : String(targetUserValue).trim();
      const durationValue = args.p_duration_minutes ?? args.duration_minutes ?? args.durationMinutes;
      const durationMinutes = durationValue == null ? undefined : Number(durationValue);
      if (durationMinutes != null && (!Number.isFinite(durationMinutes) || durationMinutes <= 0)) {
        res.status(400).json({ error: "Duration must be a positive number of minutes." }); return;
      }
      const expiryValue = args.p_expires_at ?? args.expires_at ?? args.expiresAt;
      const requestedExpiresAt = expiryValue == null ? undefined : new Date(String(expiryValue));
      if (requestedExpiresAt && Number.isNaN(requestedExpiresAt.getTime())) {
        res.status(400).json({ error: "Expiration must be a valid date." }); return;
      }
      const volatility = Number(args.p_volatility ?? args.volatility ?? 1);
      const tickIntervalMs = Number(args.p_tick_interval_ms ?? args.tick_interval_ms ?? 600);
      if (!Number.isFinite(volatility) || !Number.isFinite(tickIntervalMs)) {
        res.status(400).json({ error: "Volatility and tick interval must be finite numbers." }); return;
      }
      const normalizedSymbol = normalizeMarketSymbol(String(args.p_symbol ?? "EURUSD"));
      const targetPriceValue = args.p_target_price ?? args.target_price ?? args.targetPrice;
      const targetPrice = targetPriceValue == null || targetPriceValue === "" ? null : Number(targetPriceValue);
      if (direction === "smart" && (targetPrice == null || !Number.isFinite(targetPrice) || targetPrice <= 0)) {
        res.status(400).json({ error: "Smart Trend requires a finite positive target price." }); return;
      }
      if (targetPrice != null && (!Number.isFinite(targetPrice) || targetPrice <= 0)) {
        res.status(400).json({ error: "Target price must be finite and positive." }); return;
      }
      const updatedAt = new Date().toISOString();
      const expiresAt = durationMinutes != null
        ? new Date(Date.now() + durationMinutes * 60_000).toISOString()
        : requestedExpiresAt?.toISOString() ?? null;
      const control: DatabaseMarketControl = {
        symbol: normalizedSymbol,
        direction,
        volatility: Math.min(3, Math.max(0.25, volatility)),
        tickIntervalMs: Math.min(2000, Math.max(250, tickIntervalMs)),
        targetPrice,
        updatedAt,
        ...(targetUserId ? { userId: targetUserId } : {}),
        durationMinutes: durationMinutes ?? null,
        expiresAt,
      };
      const key = marketControlKey(normalizedSymbol, targetUserId);
      const existing = (await db.select().from(schema.adminSettings).where(eq(schema.adminSettings.key, key)).limit(1))[0];
      if (existing) await db.update(schema.adminSettings).set({ value: JSON.stringify(control) }).where(eq(schema.adminSettings.id, existing.id));
      else await db.insert(schema.adminSettings).values({ id: crypto.randomUUID(), key, value: JSON.stringify(control) });
      setMarketControl(control);
      res.json({ data: control }); return;
    }
    if (name === "get_market_control") {
      const symbol = normalizeMarketSymbol(String(args.p_symbol ?? args.symbol ?? "EURUSD"));
      const { control } = await getEffectiveMarketControl(symbol, userId);
      res.json({ data: control }); return;
    }
    if (name === "record_pending_order" || name === "record_rejected_order" || name === "record_executed_order") {
      const { symbol, side, quantity, price } = orderArgs(args);
      await assertVisibleInstrument(db, symbol);
      const orderType = String(args.p_order_type ?? args.order_type ?? "market").toLowerCase();
      if (orderType !== "market" && orderType !== "limit") throw new NovaRpcError("Invalid order type.");
      if (name === "record_pending_order" && orderType !== "limit") throw new NovaRpcError("Only limit orders can be pending.");
      const positionId = args.p_position_id == null ? null : String(args.p_position_id);
      const rejectionReason = args.p_rejection_reason == null ? null : String(args.p_rejection_reason).trim();
      if (name === "record_rejected_order" && !rejectionReason) throw new NovaRpcError("A rejection reason is required.");
      if (name === "record_executed_order") {
        if (!positionId) throw new NovaRpcError("An executed order must reference its position.");
        const position = (await db.select({ id: schema.positions.id, userId: schema.positions.userId, status: schema.positions.status, symbol: schema.positions.symbol, side: schema.positions.side, size: schema.positions.size, entryPrice: schema.positions.entryPrice })
          .from(schema.positions).where(eq(schema.positions.id, positionId)).limit(1))[0];
        if (!position || position.userId !== userId) throw new NovaRpcError("Position not found.", 404);
        if (position.status !== "open") throw new NovaRpcError("Only an open position can be linked to an executed order.");
        if (normalizeMarketSymbol(String(position.symbol)) !== symbol || String(position.side) !== side ||
            decimalUnits(position.size, "Position size") !== quantity || decimalUnits(position.entryPrice, "Entry price") !== price) {
          throw new NovaRpcError("Executed order values must match the server position.");
        }
        const existing = (await db.select().from(schema.orders).where(and(
          eq(schema.orders.userId, userId),
          sql`${schema.orders.metadata}->>'positionId' = ${positionId}`,
        )).limit(1))[0];
        if (existing) { res.json({ data: orderOutput(existing as any) }); return; }
      }
      const status = name === "record_pending_order" ? "pending" : name === "record_rejected_order" ? "rejected" : "executed";
      const metadata = {
        orderType, ...(positionId ? { positionId } : {}),
        ...(rejectionReason ? { rejectionReason } : {}),
        ...(status !== "pending" ? { executedAt: new Date().toISOString() } : {}),
      };
      const row = (await db.insert(schema.orders).values({
        id: crypto.randomUUID(), userId, symbol, side, type: orderType,
        quantity: unitsString(quantity), price: unitsString(price), status, metadata,
      }).returning())[0];
      res.json({ data: orderOutput(row as any) }); return;
    }
    if (name === "cancel_pending_order") {
      const id = String(args.p_order_id ?? args.order_id ?? args.p_id ?? "");
      if (!id) throw new NovaRpcError("An order id is required.");
      const rows = await db.update(schema.orders).set({
        status: "cancelled",
        metadata: sql`coalesce(${schema.orders.metadata}, '{}'::jsonb) || ${JSON.stringify({ executedAt: new Date().toISOString() })}::jsonb`,
      }).where(and(eq(schema.orders.id, id), eq(schema.orders.userId, userId), eq(schema.orders.status, "pending"))).returning();
      if (!rows.length) throw new NovaRpcError("Pending order not found or already settled.", 409);
      res.json({ data: orderOutput(rows[0] as any) }); return;
    }
    if (name === "update_position_risk") {
      const id = String(args.p_position_id ?? args.position_id ?? args.p_id ?? "");
      if (!id) throw new NovaRpcError("A position id is required.");
      const stopLossRaw = args.p_stop_loss ?? args.stop_loss;
      const takeProfitRaw = args.p_take_profit ?? args.take_profit;
      const stopLoss = stopLossRaw == null || stopLossRaw === "" ? null : decimalUnits(stopLossRaw, "Stop loss", { positive: true });
      const takeProfit = takeProfitRaw == null || takeProfitRaw === "" ? null : decimalUnits(takeProfitRaw, "Take profit", { positive: true });
      const position = (await db.select().from(schema.positions).where(and(
        eq(schema.positions.id, id), eq(schema.positions.userId, userId), eq(schema.positions.status, "open"),
      )).limit(1))[0] as any;
      if (!position) throw new NovaRpcError("Open position not found.", 404);
      const entry = decimalUnits(position.entryPrice, "Entry price", { positive: true });
      const side = position.side === "buy" ? "long" : position.side === "sell" ? "short" : position.side;
      if (side !== "long" && side !== "short") throw new NovaRpcError("Position has an invalid side.");
      if (side === "long" && ((stopLoss != null && stopLoss >= entry) || (takeProfit != null && takeProfit <= entry))) {
        throw new NovaRpcError("Long stop loss must be below entry and take profit must be above entry.");
      }
      if (side === "short" && ((stopLoss != null && stopLoss <= entry) || (takeProfit != null && takeProfit >= entry))) {
        throw new NovaRpcError("Short stop loss must be above entry and take profit must be below entry.");
      }
      const row = (await db.update(schema.positions).set({
        stopLoss: stopLoss == null ? null : unitsString(stopLoss),
        takeProfit: takeProfit == null ? null : unitsString(takeProfit),
      }).where(and(eq(schema.positions.id, id), eq(schema.positions.userId, userId), eq(schema.positions.status, "open"))).returning())[0];
      if (!row) throw new NovaRpcError("Position is already closed.", 409);
      res.json({ data: output(row as any) }); return;
    }
    if (name === "execute_pending_order") {
      const orderId = String(args.p_order_id ?? args.order_id ?? args.p_id ?? "");
      if (!orderId) throw new NovaRpcError("An order id is required.");
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${orderId}))`);
        const order = (await tx.select().from(schema.orders).where(and(
          eq(schema.orders.id, orderId), eq(schema.orders.userId, userId),
        )).limit(1))[0] as any;
        if (!order) throw new NovaRpcError("Order not found.", 404);
        if (order.status !== "pending") throw new NovaRpcError("Pending order is already settled.", 409);
        const symbol = normalizeMarketSymbol(String(order.symbol ?? ""));
        await assertVisibleInstrument(tx, symbol);
        const side = order.side === "buy" ? "long" : order.side === "sell" ? "short" : order.side;
        const size = decimalUnits(order.quantity, "Order quantity", { positive: true });
        const limitPrice = decimalUnits(order.price, "Limit price", { positive: true });
        if (side !== "long" && side !== "short") {
          throw new NovaRpcError("Pending order has invalid trade values.");
        }
        const quote = getCurrentMarketQuote(symbol, userId);
        const marketPrice = decimalUnits(String(side === "long" ? quote.ask : quote.bid), "Execution price", { positive: true });
        const triggered = side === "long" ? marketPrice <= limitPrice : marketPrice >= limitPrice;
        if (!triggered) throw new NovaRpcError("The limit price has not been reached.", 409);
        try {
          const settlement = await settleOpenPosition(tx, userId, { symbol, side, size, entryPrice: marketPrice });
          const metadata = order.metadata && typeof order.metadata === "object" ? order.metadata as Record<string, unknown> : {};
          const updated = (await tx.update(schema.orders).set({
            status: "executed",
            metadata: {
               ...metadata, orderType: order.type ?? "limit", positionId: settlement.positionId,
               limitPrice: unitsString(limitPrice), executionPrice: unitsString(marketPrice),
              executedAt: new Date().toISOString(),
            },
          }).where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId), eq(schema.orders.status, "pending"))).returning())[0];
          if (!updated) throw new NovaRpcError("Pending order is already settled.", 409);
          return {
            order: orderOutput(updated as any), positionId: settlement.positionId,
            newCash: settlement.newCash, executionPrice: decimalNumber(marketPrice),
          };
        } catch (error) {
          if (!(error instanceof NovaRpcError) || !error.message.toLowerCase().includes("insufficient")) throw error;
          const metadata = order.metadata && typeof order.metadata === "object" ? order.metadata as Record<string, unknown> : {};
          const updated = (await tx.update(schema.orders).set({
            status: "rejected",
            metadata: { ...metadata, rejectionReason: "Insufficient funds at execution time", executedAt: new Date().toISOString() },
          }).where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId), eq(schema.orders.status, "pending"))).returning())[0];
          return {
            order: orderOutput(updated as any), positionId: null,
            newCash: null, newAvailable: null, newTotal: null, newTrading: null,
            executionPrice: null,
          };
        }
      });
      if (result.positionId) broadcastAccountEvent(userId, "account-update", { metric: "trade", position_id: result.positionId });
      res.json({
        data: {
          success: Boolean(result.positionId), ...result.order, position_id: result.positionId,
            new_cash: result.newCash, new_available: result.newAvailable,
            new_total: result.newTotal, new_trading: result.newTrading,
            execution_price: result.executionPrice,
        },
      }); return;
    }
    if (name === "process_transfer") {
      const amount = decimalUnits(args.p_amount ?? args.amount, "Transfer amount", { positive: true });
      const direction = String(args.p_direction ?? args.direction ?? "");
      if (direction !== "to_trading" && direction !== "to_cash") {
        res.status(400).json({ error: "Transfer direction must be to_trading or to_cash." }); return;
      }
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
        const transferProfile = (await tx.select({
          status: schema.profiles.status,
          accountLocked: schema.profiles.accountLocked,
        }).from(schema.profiles).where(eq(schema.profiles.id, userId)).limit(1))[0];
        if (
          String(transferProfile?.status ?? "").toUpperCase() !== "ACTIVE"
          || transferProfile?.accountLocked
        ) {
          throw new NovaRpcError("Your account is not authorized for transfers.", 403);
        }
        const portfolio = (await tx.select().from(schema.portfolios)
          .where(eq(schema.portfolios.userId, userId)).orderBy(asc(schema.portfolios.createdAt)).limit(1))[0];
        if (!portfolio) throw new NovaRpcError("Portfolio not found.", 404);
        const cash = decimalUnits(portfolio.cashBalance ?? "0", "Cash balance", { nonNegative: true });
        const available = decimalUnits(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance", { nonNegative: true });
        const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
        const source = direction === "to_trading" ? available : trading;
        if (source < amount) throw new NovaRpcError(`Insufficient ${direction === "to_trading" ? "cash" : "trading"} balance.`);
        if (direction === "to_trading" && cash < amount) throw new NovaRpcError("Insufficient cash balance.");
        const newCash = direction === "to_trading" ? cash - amount : cash + amount;
        const newAvailable = direction === "to_trading" ? available - amount : available + amount;
        const newTrading = direction === "to_trading" ? trading + amount : trading - amount;
        await tx.update(schema.portfolios).set({
          cashBalance: unitsString(newCash), tradingBalance: unitsString(newTrading),
          availableBalance: unitsString(newAvailable), totalBalance: unitsString(newCash + newTrading),
          updatedAt: new Date(),
        }).where(eq(schema.portfolios.id, portfolio.id));
        await syncCanonicalWallet(tx, userId, {
          cash: newCash, trading: newTrading, total: newCash + newTrading, available: newAvailable,
        });
        await tx.insert(schema.walletTransactions).values({
          id: crypto.randomUUID(), userId, amount: unitsString(amount), type: "internal_transfer",
          description: direction === "to_trading" ? "Transferred cash to trading balance" : "Transferred trading balance to cash",
          status: "completed", metadata: {
            direction, newCash: unitsString(newCash), newTrading: unitsString(newTrading),
            balanceAfter: unitsString(newAvailable),
          },
        });
        return { newCash: decimalNumber(newCash), newTrading: decimalNumber(newTrading) };
      });
      broadcastAccountEvent(userId, "account-update", { metric: "balance" });
      res.json({ data: { success: true, new_cash: result.newCash, new_trading: result.newTrading } }); return;
    }
    if (name === "process_user_transfer") {
      const amount = decimalUnits(args.p_amount ?? args.amount, "Transfer amount", { positive: true });
      const identifier = String(args.p_recipient_identifier ?? "").trim().toLowerCase();
      if (!identifier) { res.status(400).json({ error: "A recipient email or username is required." }); return; }
      const matches = await db.select().from(schema.profiles).where(or(
        profileEmailEquals(identifier), sql`lower(trim(${schema.profiles.username})) = ${identifier}`,
      )).limit(2);
      if (matches.length !== 1) {
        res.status(matches.length ? 409 : 404).json({ error: matches.length ? "Recipient identifier is ambiguous." : "Recipient not found." }); return;
      }
      const recipientId = matches[0].id;
      if (recipientId === userId) { res.status(400).json({ error: "You cannot transfer funds to yourself." }); return; }
      const result = await db.transaction(async (tx) => {
        for (const lockId of [userId, recipientId].sort()) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockId}))`);
        }
        const transferProfiles = await tx.select({
          id: schema.profiles.id,
          status: schema.profiles.status,
          accountLocked: schema.profiles.accountLocked,
        }).from(schema.profiles).where(inArray(schema.profiles.id, [userId, recipientId]));
        const senderProfile = transferProfiles.find((profile) => profile.id === userId);
        const recipientProfile = transferProfiles.find((profile) => profile.id === recipientId);
        if (
          String(senderProfile?.status ?? "").toUpperCase() !== "ACTIVE"
          || senderProfile?.accountLocked
        ) {
          throw new NovaRpcError("Your account is not authorized for transfers.", 403);
        }
        if (
          String(recipientProfile?.status ?? "").toUpperCase() !== "ACTIVE"
          || recipientProfile?.accountLocked
        ) {
          throw new NovaRpcError("The recipient account is not authorized to receive transfers.", 403);
        }
        const sender = (await tx.select().from(schema.portfolios)
          .where(eq(schema.portfolios.userId, userId)).orderBy(asc(schema.portfolios.createdAt)).limit(1))[0];
        const recipient = (await tx.select().from(schema.portfolios)
          .where(eq(schema.portfolios.userId, recipientId)).orderBy(asc(schema.portfolios.createdAt)).limit(1))[0];
        if (!sender || !recipient) throw new NovaRpcError("Both accounts must have an active portfolio.", 409);
        const senderCash = decimalUnits(sender.cashBalance ?? "0", "Sender balance", { nonNegative: true });
        const senderAvailable = decimalUnits(sender.availableBalance ?? sender.cashBalance ?? "0", "Sender available balance", { nonNegative: true });
        if (senderAvailable < amount || senderCash < amount) throw new NovaRpcError("Insufficient available balance.");
        const recipientCash = decimalUnits(recipient.cashBalance ?? "0", "Recipient balance", { nonNegative: true });
        const recipientAvailable = decimalUnits(recipient.availableBalance ?? recipient.cashBalance ?? "0", "Recipient available balance", { nonNegative: true });
        const senderTrading = decimalUnits(sender.tradingBalance ?? "0", "Sender trading balance", { nonNegative: true });
        const recipientTrading = decimalUnits(recipient.tradingBalance ?? "0", "Recipient trading balance", { nonNegative: true });
        const senderNext = senderCash - amount;
        const senderAvailableNext = senderAvailable - amount;
        const recipientNext = recipientCash + amount;
        const recipientAvailableNext = recipientAvailable + amount;
        await tx.update(schema.portfolios).set({
          cashBalance: unitsString(senderNext), availableBalance: unitsString(senderAvailableNext),
          totalBalance: unitsString(senderNext + senderTrading),
          updatedAt: new Date(),
        }).where(eq(schema.portfolios.id, sender.id));
        await tx.update(schema.portfolios).set({
          cashBalance: unitsString(recipientNext), availableBalance: unitsString(recipientNext),
          totalBalance: unitsString(recipientNext + recipientTrading),
          updatedAt: new Date(),
        }).where(eq(schema.portfolios.id, recipient.id));
        await syncCanonicalWallet(tx, userId, {
          cash: senderNext, trading: senderTrading, total: senderNext + senderTrading, available: senderAvailableNext,
        });
        await syncCanonicalWallet(tx, recipientId, {
          cash: recipientNext, trading: recipientTrading, total: recipientNext + recipientTrading, available: recipientAvailableNext,
        });
        await tx.insert(schema.walletTransactions).values([
          { id: crypto.randomUUID(), userId, amount: unitsString(-amount), type: "user_transfer", description: "Transfer sent", status: "completed", metadata: { direction: "debit", balanceAfter: unitsString(senderNext), recipientUserId: recipientId } },
          { id: crypto.randomUUID(), userId: recipientId, amount: unitsString(amount), type: "user_transfer", description: "Transfer received", status: "completed", metadata: { direction: "credit", balanceAfter: unitsString(recipientNext), senderUserId: userId } },
        ]);
        return { senderNext: decimalNumber(senderNext) };
      });
      broadcastAccountEvent(userId, "account-update", { metric: "balance" });
      broadcastAccountEvent(recipientId, "account-update", { metric: "balance" });
      res.json({ data: { success: true, new_balance: result.senderNext } }); return;
    }
    if (name === "ensure_wallet") {
      const wallet = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
        let current = (await tx.select().from(schema.wallets).where(eq(schema.wallets.userId, userId))
          .orderBy(asc(schema.wallets.createdAt)).limit(1))[0];
        if (!current) current = (await tx.insert(schema.wallets).values({ id: crypto.randomUUID(), userId }).returning())[0];
        return current;
      });
      res.json({ data: output(wallet as any) }); return;
    }
    if (name === "open_position") {
      const symbol = normalizeMarketSymbol(String(args.p_symbol ?? args.symbol ?? ""));
      await assertVisibleInstrument(db, symbol);
      const requestedSide = String(args.p_side ?? args.side ?? "").trim().toLowerCase();
      const side = requestedSide === "buy" ? "long" : requestedSide === "sell" ? "short" : requestedSide;
      const size = decimalUnits(args.p_size ?? args.size, "Position size", { positive: true });
      // Entry price is derived from the server-authoritative market quote
      // below; client-provided display prices are intentionally ignored.
      const stopLossValue = args.p_stop_loss ?? args.stop_loss;
      const takeProfitValue = args.p_take_profit ?? args.take_profit;
      const stopLoss = stopLossValue == null || stopLossValue === "" ? null : decimalUnits(stopLossValue, "Stop loss", { positive: true });
      const takeProfit = takeProfitValue == null || takeProfitValue === "" ? null : decimalUnits(takeProfitValue, "Take profit", { positive: true });
      if (side !== "long" && side !== "short") throw new NovaRpcError("Position side must be long or short.");
      const quote = getCurrentMarketQuote(symbol, userId);
      const entryPrice = decimalUnits(String(side === "long" ? quote.ask : quote.bid), "Entry price", { positive: true });
      if (side === "long" && ((stopLoss != null && stopLoss >= entryPrice) || (takeProfit != null && takeProfit <= entryPrice))) {
        throw new NovaRpcError("Long stop loss must be below entry and take profit must be above entry.");
      }
      if (side === "short" && ((stopLoss != null && stopLoss <= entryPrice) || (takeProfit != null && takeProfit >= entryPrice))) {
        throw new NovaRpcError("Short stop loss must be above entry and take profit must be below entry.");
      }
      const result = await db.transaction(async (tx) => {
        const settlement = await settleOpenPosition(tx, userId, { symbol, side, size, entryPrice, stopLoss, takeProfit });
        await tx.insert(schema.orders).values({
          id: crypto.randomUUID(), userId, symbol, side, type: "market",
          quantity: unitsString(size), price: unitsString(entryPrice), status: "executed",
          metadata: { orderType: "market", positionId: settlement.positionId, executedAt: new Date().toISOString() },
        });
        return settlement;
      });
      broadcastAccountEvent(userId, "account-update", { metric: "trade", position_id: result.positionId });
      res.json({ data: {
        success: true, position_id: result.positionId, new_cash: result.newCash,
        new_available: result.newAvailable, new_total: result.newTotal,
        new_trading: result.newTrading, reserved_margin: result.reservedMargin,
         entry_price: decimalNumber(entryPrice), pnl: 0,
      } }); return;
    }
    if (name === "close_position") {
      const id = String(args.p_position_id ?? args.position_id ?? args.id ?? "");
      const requestedExitPriceRaw = args.p_exit_price ?? args.exit_price;
      if (!id) throw new NovaRpcError("A position id is required.");
      const requestedExitPrice = requestedExitPriceRaw == null || requestedExitPriceRaw === ""
        ? null
        : decimalNumber(decimalUnits(requestedExitPriceRaw, "Exit price", { positive: true }));
      const result = await db.transaction((tx) => settleClosePosition(tx, userId, id, requestedExitPrice));
      broadcastAccountEvent(userId, "account-update", { metric: "trade", position_id: id });
      res.json({ data: {
        success: true,
        position_id: id,
        new_cash: result.newCash,
        pnl: result.pnl,
        exit_price: result.exitPrice,
         requested_exit_price: result.requestedExitPrice,
         effective_exit_price: result.exitPrice,
         released_margin: result.releasedMargin,
         settlement_amount: result.settlementAmount,
         control_direction: result.controlDirection,
         used_authoritative_price: result.usedAuthoritativePrice,
      } }); return;
    }
    if (name === "request_deposit_proof_upload") {
      const fileName = String(args.p_file_name ?? args.file_name ?? "").trim();
      const contentType = String(args.p_content_type ?? args.content_type ?? "").trim().toLowerCase();
      const size = Number(args.p_size ?? args.size ?? 0);
      const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
      if (!fileName || !allowedTypes.has(contentType) || !Number.isFinite(size) || size <= 0 || size > 10 * 1024 * 1024) {
        throw new NovaRpcError("Payment proof must be a JPG, PNG, WebP, or PDF file no larger than 10 MB.");
      }
      const upload = await createPrivateUploadUrl();
      res.json({ data: { ...upload, file_name: fileName, content_type: contentType, size } }); return;
    }
    if (name === "request_deposit" || name === "request_withdrawal") {
      const amountUnits = decimalUnits(args.p_amount ?? args.amount, name === "request_deposit" ? "Deposit amount" : "Withdrawal amount", { positive: true });
      const method = String(args.p_method ?? args.method ?? "bank");
      const details = (args.p_method_details ?? args.method_details ?? {}) as Record<string, unknown>;
      const proof = (args.p_payment_proof ?? args.payment_proof ?? null) as Record<string, unknown> | null;
      if (name === "request_deposit") {
        if (method !== "bank" && method !== "crypto") throw new NovaRpcError("Invalid deposit method.");
        const destinationId = String(method === "bank" ? details.account_id ?? "" : details.wallet_id ?? "");
        const destination = method === "bank"
          ? (await db.select().from(schema.depositAccounts).where(and(
              eq(schema.depositAccounts.id, destinationId), eq(schema.depositAccounts.status, "approved"),
            )).limit(1))[0]
          : (await db.select().from(schema.cryptoWallets).where(and(
              eq(schema.cryptoWallets.id, destinationId), eq(schema.cryptoWallets.status, "approved"),
            )).limit(1))[0];
        if (!destination) throw new NovaRpcError("The selected deposit destination is not available.");
        if (proof && !String(proof.object_path ?? "").startsWith("/objects/uploads/")) {
          throw new NovaRpcError("Invalid payment proof.");
        }
      }
      const table = name === "request_deposit" ? schema.depositRequests : schema.withdrawalRequests;
      if (name === "request_withdrawal") {
        const profile = (await db.select({ withdrawalLocked: schema.profiles.withdrawalLocked }).from(schema.profiles)
          .where(eq(schema.profiles.id, userId)).limit(1))[0];
        if (profile?.withdrawalLocked) throw new NovaRpcError("Withdrawals are currently locked for this account.", 403);
      }
      const destinationDetails = name === "request_withdrawal"
        ? (args.p_destination_details ?? args.destination_details ?? details)
        : details;
      const row = (await db.insert(table).values({
        id: crypto.randomUUID(), userId, amount: unitsString(amountUnits), method, status: "pending",
        metadata: name === "request_deposit"
          ? { methodDetails: details, paymentProof: proof }
          : {
              // Destination the user typed (bank details or crypto address).
              methodDetails: destinationDetails,
              // Client-codes verification state. The withdrawal stays pending
              // until the user passes all 6 codes in order (cot -> imf ->
              // tax -> apt -> nrt -> pin). Progress lives here so no extra
              // table is needed for the per-withdrawal state.
              verification: {
                currentStep: "cot",
                failedAttempts: { cot: 0, imf: 0, tax: 0, apt: 0, nrt: 0, pin: 0 },
                locked: false,
              },
            },
      }).returning())[0];
      if (name === "request_withdrawal") {
        res.json({ data: { ...output(row as any), verification_required: true, next_step: "cot" } }); return;
      }
      res.json({ data: output(row as any) }); return;
    }
    if (name === "get_user_count") { const rows = await db.select().from(schema.profiles); res.json({ data: rows.length }); return; }
    if (name === "get_all_users") { const rows = await db.select().from(schema.profiles); res.json({ data: rows.map((x) => output(x as any)) }); return; }
    if (name === "admin_get_customers") {
      const [profiles, portfolios, wallets, allPositions] = await Promise.all([
        db.select().from(schema.profiles), db.select().from(schema.portfolios),
        db.select().from(schema.wallets), db.select().from(schema.positions),
      ]);
      const byUser = new Map<string | null, (typeof portfolios)[number]>();
       for (const portfolio of portfolios.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))) {
        if (!byUser.has(portfolio.userId)) byUser.set(portfolio.userId, portfolio);
      }
      const walletByUser = new Map<string | null, (typeof wallets)[number]>();
       for (const wallet of wallets.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))) {
        if (!walletByUser.has(wallet.userId)) walletByUser.set(wallet.userId, wallet);
      }
      const openByUser = new Map<string, number>();
      for (const position of allPositions) if (position.userId && position.status === "open") openByUser.set(position.userId, (openByUser.get(position.userId) ?? 0) + 1);
      res.json({ data: profiles.map((profile) => output({
        ...profile, ...(byUser.get(profile.id) ?? {}),
        id: profile.id, userId: profile.id,
        firstName: profile.firstName ?? "", lastName: profile.lastName ?? "", email: profile.email ?? "",
        cashBalance: Number(byUser.get(profile.id)?.cashBalance ?? 0),
        totalBalance: Number(byUser.get(profile.id)?.cashBalance ?? 0),
        startingBalance: Number(byUser.get(profile.id)?.startingBalance ?? 0),
        totalProfit: Number(byUser.get(profile.id)?.totalProfit ?? 0),
        adminPnlOverride: byUser.get(profile.id)?.adminPnlOverride == null ? null : Number(byUser.get(profile.id)?.adminPnlOverride),
        accountLocked: Boolean(profile.accountLocked), accountLockMessage: profile.accountLockMessage ?? "",
        withdrawalLocked: Boolean(profile.withdrawalLocked), withdrawalLockMessage: profile.withdrawalLockMessage ?? "",
        openPositions: openByUser.get(profile.id) ?? 0,
        portfolioId: byUser.get(profile.id)?.id ?? null,
        accountId: byUser.get(profile.id)?.accountNumber ?? byUser.get(profile.id)?.id ?? walletByUser.get(profile.id)?.address ?? walletByUser.get(profile.id)?.id ?? null,
        walletId: walletByUser.get(profile.id)?.id ?? null,
        clerkUserId: profile.userId ?? null,
        verificationStatus: String(profile.status ?? "").toUpperCase() === "PENDING"
          ? "pending"
          : profile.userId ? "verified" : "unlinked",
      } as any)) }); return;
    }
    if (name === "admin_get_customer_detail") {
      const target = String(args.p_user_id ?? args.target_user_id ?? "");
      if (!target) throw new NovaRpcError("A customer is required.");
      const profile = (await db.select().from(schema.profiles)
        .where(eq(schema.profiles.id, target)).limit(1))[0];
      if (!profile) throw new NovaRpcError("Customer not found.", 404);

      const [portfolio, wallet, positions, orders, transactions, accountingEvents, operations, notifications, adjustments, auditEvents, depositRequests, withdrawalRequests] = await Promise.all([
        getCanonicalPortfolio(db, target),
        getCanonicalWallet(db, target),
        db.select().from(schema.positions).where(eq(schema.positions.userId, target)).orderBy(desc(schema.positions.createdAt)),
        db.select().from(schema.orders).where(eq(schema.orders.userId, target)).orderBy(desc(schema.orders.createdAt)),
        db.select().from(schema.walletTransactions).where(eq(schema.walletTransactions.userId, target)).orderBy(desc(schema.walletTransactions.createdAt)).limit(500),
        db.select().from(schema.accountingEvents).where(eq(schema.accountingEvents.userId, target)).orderBy(desc(schema.accountingEvents.createdAt)).limit(500),
        db.select().from(schema.simulatedOperations).where(eq(schema.simulatedOperations.userId, target)).orderBy(desc(schema.simulatedOperations.createdAt)).limit(500),
        db.select().from(schema.notifications).where(eq(schema.notifications.userId, target)).orderBy(desc(schema.notifications.createdAt)).limit(200),
        db.select().from(schema.balanceAdjustments).where(eq(schema.balanceAdjustments.userId, target)).orderBy(desc(schema.balanceAdjustments.createdAt)).limit(200),
        db.select().from(schema.activityLogs).where(or(eq(schema.activityLogs.targetUserId, target), eq(schema.activityLogs.userId, target))).orderBy(desc(schema.activityLogs.createdAt)).limit(500),
        db.select().from(schema.depositRequests).where(eq(schema.depositRequests.userId, target)).orderBy(desc(schema.depositRequests.createdAt)).limit(200),
        db.select().from(schema.withdrawalRequests).where(eq(schema.withdrawalRequests.userId, target)).orderBy(desc(schema.withdrawalRequests.createdAt)).limit(200),
      ]);

      const canonicalPortfolio = portfolio as any;
      const canonicalWallet = wallet as any;
      const valuation = calculateLiveValuation(positions as any[], canonicalPortfolio ?? {}, target);
      const realizedPnl = positions.reduce((sum, position) => {
        if (String(position.status ?? "").toLowerCase() !== "closed" || position.pnl == null) return sum;
        return sum + decimalUnits(position.pnl, "Realized P/L");
      }, 0n);
      const lastActivity = [
        profile.createdAt, canonicalPortfolio?.updatedAt, canonicalWallet?.updatedAt,
        ...orders.map((row) => row.updatedAt ?? row.createdAt),
        ...transactions.map((row) => row.createdAt),
        ...accountingEvents.map((row) => row.createdAt),
        ...operations.map((row) => row.updatedAt ?? row.createdAt),
        ...notifications.map((row) => row.createdAt),
        ...auditEvents.map((row) => row.createdAt),
      ].filter(Boolean).reduce<Date | null>((latest, value) => {
        const candidate = value instanceof Date ? value : new Date(String(value));
        return !latest || candidate > latest ? candidate : latest;
      }, null);
      const financial = {
        currency: String(canonicalPortfolio?.currency ?? canonicalWallet?.currency ?? "USD").toUpperCase(),
        cash_balance: Number(canonicalPortfolio?.cashBalance ?? 0),
        available_balance: valuation.available_balance,
        trading_balance: valuation.trading_balance,
        reserved_funds: valuation.reserved_funds,
        equity: valuation.equity,
        buying_power: valuation.available_balance,
        realized_pnl: decimalNumber(realizedPnl),
        unrealized_pnl: valuation.unrealized_pnl,
        total_pnl: decimalNumber(realizedPnl) + valuation.unrealized_pnl,
        total_balance: Number(canonicalPortfolio?.totalBalance ?? 0),
        pending_balance: Number(canonicalPortfolio?.pendingBalance ?? 0),
        total_deposits: Number(canonicalPortfolio?.totalDeposits ?? 0),
        total_withdrawals: Number(canonicalPortfolio?.totalWithdrawals ?? 0),
      };
      const customer = {
        ...profile, ...(canonicalPortfolio ?? {}),
        id: profile.id, userId: profile.id,
        firstName: profile.firstName ?? "", lastName: profile.lastName ?? "", email: profile.email ?? "",
        cashBalance: financial.cash_balance, totalBalance: financial.total_balance,
        startingBalance: Number(canonicalPortfolio?.startingBalance ?? 0),
        totalProfit: financial.realized_pnl,
        adminPnlOverride: canonicalPortfolio?.adminPnlOverride == null ? null : Number(canonicalPortfolio.adminPnlOverride),
        accountLocked: Boolean(profile.accountLocked), accountLockMessage: profile.accountLockMessage ?? "",
        withdrawalLocked: Boolean(profile.withdrawalLocked), withdrawalLockMessage: profile.withdrawalLockMessage ?? "",
        openPositions: positions.filter((position) => position.status === "open").length,
        portfolioId: canonicalPortfolio?.id ?? null,
        accountId: canonicalPortfolio?.accountNumber ?? canonicalPortfolio?.id ?? canonicalWallet?.address ?? canonicalWallet?.id ?? null,
        walletId: canonicalWallet?.id ?? null,
        clerkUserId: profile.userId ?? null,
        verificationStatus: String(profile.status ?? "").toUpperCase() === "PENDING"
          ? "pending" : profile.userId ? "verified" : "unlinked",
      };
      const transactionOutput = (row: any) => ({
        ...output(row),
        direction: row.metadata?.direction ?? null,
        balance_after: row.metadata?.balanceAfter == null ? null : Number(row.metadata.balanceAfter),
      });
      const adjustmentOutput = (row: any) => {
        const amount = Number(row.amount ?? 0);
        const after = Number(row.balanceAfter ?? 0);
        return { ...output(row), amount, previous_balance: after - amount, new_balance: after };
      };
      res.json({
        data: {
          customer: output(customer as any),
          identity: {
            profile_id: profile.id,
            clerk_user_id: profile.userId ?? null,
            email: profile.email ?? null,
            username: profile.username ?? null,
            first_name: profile.firstName ?? "",
            last_name: profile.lastName ?? "",
            phone: profile.phone ?? null,
            country: profile.country ?? null,
            verification_status: customer.verificationStatus,
            account_status: profile.status ?? "ACTIVE",
            created_at: profile.createdAt,
            last_activity_at: lastActivity,
          },
          financial,
          provisioning: {
            portfolio_id: canonicalPortfolio?.id ?? null,
            wallet_id: canonicalWallet?.id ?? null,
            account_id: canonicalPortfolio?.accountNumber ?? canonicalPortfolio?.id ?? canonicalWallet?.address ?? canonicalWallet?.id ?? null,
            portfolio_provisioned: Boolean(canonicalPortfolio),
            wallet_provisioned: Boolean(canonicalWallet),
            currency: financial.currency,
          },
          valuation,
          positions: positions.map((row) => output(row as any)),
          trades: positions.map((row) => output(row as any)),
          orders: orders.map((row) => orderOutput(row as any)),
          transactions: transactions.map(transactionOutput),
          accounting_events: accountingEvents.map((row) => output(row as any)),
          operations: operations.map((row) => output(row as any)),
          notifications: notifications.map((row) => ({ ...output(row as any), body: row.message })),
          balance_adjustments: adjustments.map(adjustmentOutput),
          audit_events: auditEvents.map((row) => output(row as any)),
          deposit_requests: depositRequests.map((row) => output(row as any)),
          withdrawal_requests: withdrawalRequests.map((row) => output(row as any)),
        },
      });
      return;
    }
    if (name === "get_user_detail") {
      const target = String(args.target_user_id);
      const [profile, portfolio, userPositions] = await Promise.all([
        db.select().from(schema.profiles).where(eq(schema.profiles.id, target)).limit(1),
        db.select().from(schema.portfolios)
          .where(eq(schema.portfolios.userId, target))
          .orderBy(asc(schema.portfolios.createdAt))
          .limit(1),
        db.select().from(schema.positions).where(eq(schema.positions.userId, target)),
      ]);
      const row = profile[0] ? {
        ...profile[0], ...(portfolio[0] ?? {}),
        id: profile[0].id, userId: profile[0].id,
        openPositions: userPositions.filter((position) => position.status === "open").length,
        totalPositions: userPositions.length,
      } : null;
      res.json({ data: row ? [output(row as any)] : [] }); return;
    }
    if (name === "get_user_positions_admin") { const rows = await db.select().from(schema.positions).where(eq(schema.positions.userId, String(args.target_user_id))); res.json({ data: rows.map((x) => output(x as any)) }); return; }
    if (name === "admin_get_all_instruments") { const rows = await db.select().from(schema.marketInstruments); res.json({ data: rows.map((x) => output(x as any)) }); return; }
    if (name === "admin_get_deposit_requests") { const rows = await db.select().from(schema.depositRequests); res.json({ data: rows.map((x) => output(x as any)) }); return; }
    if (name === "admin_get_user_transactions") { const rows = await db.select().from(schema.walletTransactions).where(eq(schema.walletTransactions.userId, String(args.p_user_id))).orderBy(desc(schema.walletTransactions.createdAt)); res.json({ data: rows.map((x) => ({ ...output(x as any), direction: (x.metadata as any)?.direction, balance_after: Number((x.metadata as any)?.balanceAfter ?? 0) })) }); return; }
    if (name === "admin_get_user_notifications") { const rows = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, String(args.p_user_id))).orderBy(desc(schema.notifications.createdAt)); res.json({ data: rows.map((x) => ({ ...output(x as any), body: x.message })) }); return; }
    if (name === "admin_get_activity_logs") { const rows = await db.select().from(schema.activityLogs).orderBy(desc(schema.activityLogs.createdAt)).limit(Number(args.p_limit ?? 200)); res.json({ data: rows.map((x) => output(x as any)) }); return; }
    if (name === "admin_get_balance_adjustments") { const rows = await db.select().from(schema.balanceAdjustments).where(eq(schema.balanceAdjustments.userId, String(args.p_user_id))).orderBy(desc(schema.balanceAdjustments.createdAt)); res.json({ data: rows.map((x) => { const amount = Number(x.amount ?? 0), after = Number(x.balanceAfter ?? 0); return { ...output(x as any), amount, previous_balance: after - amount, new_balance: after }; }) }); return; }
    if (name === "admin_get_unread_count") { const rows = await db.select().from(schema.messages).where(eq(schema.messages.adminRead, false)); res.json({ data: rows.length }); return; }
    if (name === "admin_get_conversation") {
      const rows = await db.select().from(schema.messages).where(eq(schema.messages.userId, String(args.target_user_id))).orderBy(schema.messages.createdAt);
      res.json({ data: rows.map((x) => output(x as any)) }); return;
    }
    if (name === "admin_get_conversations") {
      const [messageRows, profileRows] = await Promise.all([
        db.select().from(schema.messages).orderBy(desc(schema.messages.createdAt)),
        db.select().from(schema.profiles),
      ]);
      const profilesById = new Map(profileRows.map((profile) => [profile.id, profile]));
      const grouped = new Map<string, { user_id: string; username: string; first_name: string; last_name: string; last_body: string; last_at: Date; unread_count: number }>();
      for (const message of messageRows) {
        if (!message.userId) continue;
        const existing = grouped.get(message.userId);
        if (!existing) {
          const profile = profilesById.get(message.userId);
          grouped.set(message.userId, {
            user_id: message.userId, username: profile?.username ?? "",
            first_name: profile?.firstName ?? "", last_name: profile?.lastName ?? "",
            last_body: message.body ?? message.message ?? "", last_at: message.createdAt,
            unread_count: !message.fromAdmin && !message.adminRead ? 1 : 0,
          });
        } else if (!message.fromAdmin && !message.adminRead) {
          existing.unread_count += 1;
        }
      }
      res.json({ data: Array.from(grouped.values()).map((row) => ({ ...row, last_at: row.last_at.toISOString() })) }); return;
    }
    if (name === "admin_mark_conversation_read") { await db.update(schema.messages).set({ adminRead: true }).where(eq(schema.messages.userId, String(args.target_user_id))); res.json({ data: null }); return; }
    if (name === "admin_send_message") { const row = (await db.insert(schema.messages).values({ id: crypto.randomUUID(), userId: String(args.target_user_id), body: String(args.p_body ?? ""), message: String(args.p_body ?? ""), sender: "admin", fromAdmin: true, adminRead: true, userRead: false }).returning())[0]; res.json({ data: output(row as any) }); return; }
    if (name === "admin_save_settings") {
      const settings = args.p_settings && typeof args.p_settings === "object" ? args.p_settings as Record<string, unknown> : {};
      for (const [key, value] of Object.entries(settings)) {
        const serialized = typeof value === "string" ? value : JSON.stringify(value);
        const old = (await db.select().from(schema.adminSettings).where(eq(schema.adminSettings.key, key)).limit(1))[0];
        if (old) await db.update(schema.adminSettings).set({ value: serialized }).where(eq(schema.adminSettings.id, old.id));
        else await db.insert(schema.adminSettings).values({ id: crypto.randomUUID(), key, value: serialized });
        if (key.startsWith("synthetic_market_")) {
          let candidate: unknown;
          try { candidate = JSON.parse(serialized); } catch { candidate = null; }
          const candidateSymbol = candidate && typeof candidate === "object" && typeof (candidate as Record<string, unknown>).symbol === "string"
            ? String((candidate as Record<string, unknown>).symbol) : key.slice("synthetic_market_".length).split("_")[0];
          const control = parseDatabaseMarketControl(candidate, candidateSymbol);
          if (control) setMarketControl(control);
        }
      }
      res.json({ data: settings }); return;
    }
    if (name === "admin_adjust_customer_metric" || name === "admin_adjust_balance") {
      const rawAmount = args.p_amount ?? args.amount ?? 0;
      const legacyAmount = decimalUnits(rawAmount, "Adjustment amount");
      const requestedMetric = name === "admin_adjust_balance" ? "balance" : String(args.p_metric ?? args.metric_type ?? "balance");
      const requestedOperation = name === "admin_adjust_balance" ? (legacyAmount >= 0n ? "increase" : "decrease") : String(args.p_operation ?? args.operation ?? "increase");
      const targetUserId = String(args.p_user_id ?? args.user_id ?? "");
      if (!["balance", "pnl"].includes(requestedMetric) || !["set", "increase", "decrease"].includes(requestedOperation)) {
        res.status(400).json({ error: "Invalid customer adjustment." }); return;
      }
      if (!targetUserId) { res.status(400).json({ error: "A customer is required." }); return; }
      const result = await adjustCustomerMetric({
        adminId: userId, userId: targetUserId,
        metric: requestedMetric as "balance" | "pnl",
        operation: requestedOperation as "set" | "increase" | "decrease",
        amount: name === "admin_adjust_balance"
          ? unitsString(legacyAmount < 0n ? -legacyAmount : legacyAmount)
          : String(args.p_amount ?? args.amount ?? ""),
        description: String(args.p_description ?? args.description ?? args.p_reason ?? ""),
      });
      broadcastAccountEvent(targetUserId, "account-update", { metric: requestedMetric });
      res.json({ data: result }); return;
    }
    if (name === "admin_upsert_instrument") { const v: any = { id: crypto.randomUUID(), symbol: args.p_symbol, name: args.p_name, category: args.p_category, basePrice: String(args.p_base_price ?? 0), pipSize: String(args.p_pip_size ?? 0), volatility: String(args.p_volatility ?? 0), isVisible: args.p_is_visible !== false, adminPrice: args.p_admin_price == null ? null : String(args.p_admin_price), priceOverrideActive: Boolean(args.p_price_override_active), sortOrder: Number(args.p_sort_order ?? 0), active: true }; const old = (await db.select().from(schema.marketInstruments).where(eq(schema.marketInstruments.symbol, String(v.symbol))).limit(1))[0]; if (old) await db.update(schema.marketInstruments).set(v).where(eq(schema.marketInstruments.id, old.id)); else await db.insert(schema.marketInstruments).values(v); res.json({ data: String(v.symbol) }); return; }
    if (name === "admin_upsert_deposit_account") { const v: any = { id: args.p_id ?? crypto.randomUUID(), bankName: args.p_bank_name, accountName: args.p_account_name, accountNumber: args.p_account_number, routingNumber: args.p_routing_number, swiftCode: args.p_swift_code, country: args.p_country, currency: args.p_currency, status: args.p_status ?? "approved" }; await db.insert(schema.depositAccounts).values(v).onConflictDoUpdate({ target: schema.depositAccounts.id, set: v }); res.json({ data: v.id }); return; }
    if (name === "admin_upsert_crypto_wallet") { const v: any = { id: args.p_id ?? crypto.randomUUID(), coin: args.p_coin, network: args.p_network, address: args.p_address, label: args.p_label, status: args.p_status ?? "approved" }; await db.insert(schema.cryptoWallets).values(v).onConflictDoUpdate({ target: schema.cryptoWallets.id, set: v }); res.json({ data: v.id }); return; }
    if (name === "admin_get_notifications") {
      const rows = await db.select().from(schema.adminNotifications).orderBy(desc(schema.adminNotifications.createdAt));
      res.json({
        data: rows.map((row) => ({
          ...output(row as any),
          body: row.message ?? "",
          image_url: typeof row.metadata === "object" && row.metadata
            ? String((row.metadata as Record<string, unknown>).image_url ?? "")
            : "",
          published: Boolean(typeof row.metadata === "object" && row.metadata
            ? (row.metadata as Record<string, unknown>).published
            : false),
        })),
      });
      return;
    }
    if (name === "admin_upsert_notification") {
      const id = String(args.p_id ?? crypto.randomUUID());
      const metadata = {
        image_url: String(args.p_image_url ?? ""),
        published: Boolean(args.p_published),
      };
      const values: any = {
        id,
        title: String(args.p_title ?? "").trim(),
        message: String(args.p_body ?? args.p_message ?? "").trim(),
        metadata,
      };
      await db.insert(schema.adminNotifications).values(values).onConflictDoUpdate({
        target: schema.adminNotifications.id,
        set: { title: values.title, message: values.message, metadata, updatedAt: new Date() },
      });
      res.json({ data: id });
      return;
    }
    if (name === "admin_toggle_notification_publish") {
      const notification = (await db.select().from(schema.adminNotifications)
        .where(eq(schema.adminNotifications.id, String(args.p_id))).limit(1))[0] as any;
      if (!notification) { res.status(404).json({ error: "Notification not found." }); return; }
      const metadata = typeof notification.metadata === "object" && notification.metadata
        ? notification.metadata as Record<string, unknown>
        : {};
      await db.update(schema.adminNotifications).set({
        metadata: { ...metadata, published: !Boolean(metadata.published) },
        updatedAt: new Date(),
      }).where(eq(schema.adminNotifications.id, notification.id));
      res.json({ data: null });
      return;
    }
    if (name === "admin_delete_notification") {
      await db.delete(schema.adminNotifications).where(eq(schema.adminNotifications.id, String(args.p_id)));
      res.json({ data: null });
      return;
    }
    if (name === "admin_set_deposit_status" || name === "admin_approve_deposit" || name === "admin_deny_deposit") {
      const requestId = String(args.p_id ?? "");
      if (!requestId) throw new NovaRpcError("A deposit request id is required.");
      const requestedStatus = name === "admin_set_deposit_status" ? String(args.p_status ?? "") : "";
      if (name === "admin_set_deposit_status" && !["approved", "denied"].includes(requestedStatus)) {
        throw new NovaRpcError("Deposit status must be approved or denied.");
      }
      const approving = name === "admin_approve_deposit" || requestedStatus === "approved";
      const reason = args.p_reason == null ? null : String(args.p_reason).trim();
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select id from deposit_requests where id = ${requestId} for update`);
        const request = (await tx.select().from(schema.depositRequests).where(eq(schema.depositRequests.id, requestId)).limit(1))[0] as any;
        if (!request) throw new NovaRpcError("Deposit request not found.", 404);
        if (request.status !== "pending") return { status: request.status, alreadyProcessed: true };
        if (!approving) {
          await tx.update(schema.depositRequests).set({
            status: "denied", adminNotes: reason || "Deposit request denied.", processedBy: userId, processedAt: new Date(),
          }).where(and(eq(schema.depositRequests.id, requestId), eq(schema.depositRequests.status, "pending")));
          await tx.insert(schema.activityLogs).values({
            id: crypto.randomUUID(), userId: request.userId, actorId: userId, targetUserId: request.userId,
            action: "deposit_rejected", details: { requestId, amount: String(request.amount), reason: reason || "Deposit request denied." },
          });
          return { status: "denied", alreadyProcessed: false };
        }
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${request.userId}))`);
        const amount = decimalUnits(request.amount, "Deposit amount", { positive: true });
        const portfolio = (await tx.select().from(schema.portfolios).where(eq(schema.portfolios.userId, request.userId))
          .orderBy(asc(schema.portfolios.createdAt)).limit(1))[0] as any;
        if (!portfolio) throw new NovaRpcError("Customer portfolio not found.", 404);
        const currentCash = decimalUnits(portfolio.cashBalance ?? "0", "Customer balance", { nonNegative: true });
        const currentAvailable = decimalUnits(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance", { nonNegative: true });
        const trading = decimalUnits(portfolio.tradingBalance ?? "0", "Trading balance", { nonNegative: true });
        const nextCash = currentCash + amount;
        const nextAvailable = currentAvailable + amount;
        const currentDeposits = decimalUnits(portfolio.totalDeposits ?? "0", "Deposit total", { nonNegative: true });
        const nextDeposits = currentDeposits + amount;
        await tx.update(schema.portfolios).set({
          cashBalance: unitsString(nextCash), availableBalance: unitsString(nextAvailable), totalBalance: unitsString(nextCash + trading),
          totalDeposits: unitsString(nextDeposits), updatedAt: new Date(),
        }).where(eq(schema.portfolios.id, portfolio.id));
        await syncCanonicalWallet(tx, request.userId, {
          cash: nextCash, trading, total: nextCash + trading, available: nextAvailable,
        });
        await tx.insert(schema.walletTransactions).values({
          id: crypto.randomUUID(), userId: request.userId, amount: unitsString(amount), type: "deposit",
          description: `Deposit request ${requestId} approved`, status: "completed", reference: requestId,
          metadata: { direction: "credit", balanceAfter: unitsString(nextCash), requestId, approvedBy: userId },
        });
        await tx.insert(schema.accountingEvents).values({
          id: crypto.randomUUID(), userId: request.userId, eventType: "CAPITAL_ALLOCATION",
          amount: unitsString(amount), direction: "credit", currency: String(portfolio.currency ?? "USD").toUpperCase(),
          balanceAfter: unitsString(nextCash), availableAfter: unitsString(nextAvailable),
          source: "admin_deposit", idempotencyKey: `${requestId}:capital_allocation`,
          metadata: { requestId, amount: unitsString(amount), approvedBy: userId },
        });
        // MAMBA ROBOT v2: a Mamba deposit credits the Mamba balance too, in
        // the same transaction, exactly once (same pending guard + lock).
        // Declined deposits never reach this branch, so declining credits nothing.
        if (request.isMamba) {
          await depositCredit(tx, request, userId);
        }
        await tx.update(schema.depositRequests).set({
          status: "completed", adminNotes: reason, processedBy: userId, processedAt: new Date(),
        }).where(and(eq(schema.depositRequests.id, requestId), eq(schema.depositRequests.status, "pending")));
        await tx.insert(schema.activityLogs).values({
          id: crypto.randomUUID(), userId: request.userId, actorId: userId, targetUserId: request.userId,
          action: "deposit_approved", details: { requestId, amount: unitsString(amount), balanceAfter: unitsString(nextCash) },
        });
        return { status: "completed", alreadyProcessed: false, balance: unitsString(nextCash) };
      });
      broadcastAccountEvent(String((await db.select({ userId: schema.depositRequests.userId }).from(schema.depositRequests).where(eq(schema.depositRequests.id, requestId)).limit(1))[0]?.userId ?? ""), "account-update", { metric: "balance" });
      res.json({ data: { success: true, ...result } }); return;
    }
    if (name === "admin_approve_withdrawal" || name === "admin_deny_withdrawal") {
      const requestId = String(args.p_id ?? "");
      if (!requestId) throw new NovaRpcError("A withdrawal request id is required.");
      const approving = name === "admin_approve_withdrawal";
      const reason = args.p_reason == null ? null : String(args.p_reason).trim();
      const result = await db.transaction(async (tx) => {
        if (!approving) {
          await tx.execute(sql`select id from withdrawal_requests where id = ${requestId} for update`);
          const request = (await tx.select().from(schema.withdrawalRequests).where(eq(schema.withdrawalRequests.id, requestId)).limit(1))[0] as any;
          if (!request) throw new NovaRpcError("Withdrawal request not found.", 404);
          if (request.status !== "pending") return { status: request.status, alreadyProcessed: true };
          await tx.update(schema.withdrawalRequests).set({
            status: "denied", adminNotes: reason || "Withdrawal request denied.", processedBy: userId, processedAt: new Date(),
          }).where(and(eq(schema.withdrawalRequests.id, requestId), eq(schema.withdrawalRequests.status, "pending")));
          await tx.insert(schema.activityLogs).values({
            id: crypto.randomUUID(), userId: request.userId, actorId: userId, targetUserId: request.userId,
            action: "withdrawal_rejected", details: { requestId, amount: String(request.amount), reason: reason || "Withdrawal request denied." },
          });
          return { status: "denied", alreadyProcessed: false };
        }
        return approveWithdrawalRequestTx(tx, requestId, userId, reason);
      });
      const withdrawalUserId = (await db.select({ userId: schema.withdrawalRequests.userId })
        .from(schema.withdrawalRequests).where(eq(schema.withdrawalRequests.id, requestId)).limit(1))[0]?.userId;
      if (withdrawalUserId) broadcastAccountEvent(withdrawalUserId, "account-update", { metric: "balance" });
      res.json({ data: { success: true, ...result } }); return;
    }
    if (name === "admin_complete_withdrawal") {
      const requestId = String(args.p_id ?? "");
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${requestId}))`);
        const rows = await tx.update(schema.withdrawalRequests)
          .set({ status: "completed", processedBy: userId, processedAt: new Date() })
          .where(and(eq(schema.withdrawalRequests.id, requestId), eq(schema.withdrawalRequests.status, "approved")))
          .returning();
        if (!rows.length) throw new NovaRpcError("Only an approved withdrawal can be completed.", 409);
        await tx.insert(schema.activityLogs).values({
          id: crypto.randomUUID(), userId: rows[0].userId, actorId: userId, targetUserId: rows[0].userId,
          action: "withdrawal_completed", details: { requestId },
        });
        return rows[0];
      });
      if (result.userId) broadcastAccountEvent(result.userId, "account-update", { metric: "withdrawal" });
      res.json({ data: { success: true, status: "completed" } }); return;
    }
    if (name === "admin_delete_deposit_account") { await db.delete(schema.depositAccounts).where(eq(schema.depositAccounts.id, String(args.p_id))); res.json({ data: null }); return; }
    if (name === "admin_delete_crypto_wallet") { await db.delete(schema.cryptoWallets).where(eq(schema.cryptoWallets.id, String(args.p_id))); res.json({ data: null }); return; }
    if (name === "admin_set_crypto_status") { await db.update(schema.cryptoWallets).set({ status: args.p_status }).where(eq(schema.cryptoWallets.id, String(args.p_id))); res.json({ data: null }); return; }
    if (name === "admin_delete_instrument") { await db.delete(schema.marketInstruments).where(eq(schema.marketInstruments.symbol, String(args.p_symbol))); res.json({ data: null }); return; }
    if (name === "admin_update_position_status") {
      const positionId = String(args.p_id);
      const status = String(args.p_status);
      const description = String(args.p_description ?? "").trim();
      if (!["open", "closed", "cancelled"].includes(status)) { res.status(400).json({ error: "Invalid position status." }); return; }
      if (!description) { res.status(400).json({ error: "A description is required." }); return; }
      const position = (await db.select().from(schema.positions).where(eq(schema.positions.id, positionId)).limit(1))[0];
      if (!position?.userId) { res.status(404).json({ error: "Position not found." }); return; }
      if (status === "closed") {
        if (position.status !== "open") { res.status(409).json({ error: "Only an open position can be settled." }); return; }
        await db.transaction(async (tx) => {
          await settleClosePosition(tx, position.userId!, positionId, null, {
            actorId: userId,
            description,
          });
        });
      } else {
        if (position.status === "open" && status === "cancelled") {
          res.status(409).json({ error: "Open positions must be closed through the settlement engine before they can be removed." }); return;
        }
        if (position.status === "closed") { res.status(409).json({ error: "A settled position cannot be reopened or cancelled." }); return; }
        await db.update(schema.positions).set({ status, closedAt: null }).where(and(
          eq(schema.positions.id, positionId), eq(schema.positions.status, String(position.status ?? "")),
        ));
        await db.insert(schema.notifications).values({ id: crypto.randomUUID(), userId: position.userId, title: `Trade ${status}`, message: description, type: "trade", read: false });
        await db.insert(schema.activityLogs).values({ id: crypto.randomUUID(), userId: position.userId, actorId: userId, targetUserId: position.userId, action: "trade_modification", details: { description, positionId, status } });
      }
      broadcastAccountEvent(position.userId, "account-update", { metric: "trade" });
      res.json({ data: null }); return;
    }
    if (name === "admin_delete_position") {
      const positionId = String(args.p_id);
      const description = String(args.p_description ?? "").trim();
      if (!description) { res.status(400).json({ error: "A description is required." }); return; }
      const position = (await db.select().from(schema.positions).where(eq(schema.positions.id, positionId)).limit(1))[0];
      if (!position?.userId) { res.status(404).json({ error: "Position not found." }); return; }
      if (position.status === "open") {
        res.status(409).json({ error: "Open positions must be closed through the settlement engine before they can be deleted." }); return;
      }
      await db.delete(schema.positions).where(eq(schema.positions.id, positionId));
      await db.insert(schema.notifications).values({ id: crypto.randomUUID(), userId: position.userId, title: "Trade removed", message: description, type: "trade", read: false });
      await db.insert(schema.activityLogs).values({ id: crypto.randomUUID(), userId: position.userId, actorId: userId, targetUserId: position.userId, action: "trade_modification", details: { description, positionId, deleted: true } });
      broadcastAccountEvent(position.userId, "account-update", { metric: "trade" });
      res.json({ data: null }); return;
    }
    if (name === "admin_update_profile") {
      const target = String(args.target_user_id);
      const patch = {
        firstName: args.p_first_name == null ? undefined : String(args.p_first_name),
        lastName: args.p_last_name == null ? undefined : String(args.p_last_name),
        username: args.p_username == null ? undefined : String(args.p_username),
        phone: args.p_phone == null ? undefined : String(args.p_phone),
        country: args.p_country == null ? undefined : String(args.p_country),
      };
      await db.update(schema.profiles).set(patch).where(eq(schema.profiles.id, target));
      res.json({ data: null }); return;
    }
    if (name === "admin_set_customer_status") {
      const target = String(args.p_user_id ?? args.target_user_id ?? "");
      const status = String(args.p_status ?? "");
      const allowedStatuses = new Set([
        "UNDER_REVIEW",
        "ACTIVE",
        "SUSPENDED",
        "CONTACT_SUPPORT",
        "TAX_PAYMENT_PROOF_REQUIRED",
        "TRADING_LOSS_INSURANCE_FEE_REQUIRED",
        "ACCOUNT_INACTIVE",
        "ACCOUNT_UPGRADE_REQUIRED",
        "COMPLETE_KYC_VERIFICATION",
      ]);
      if (!allowedStatuses.has(status)) { res.status(400).json({ error: "Invalid customer status." }); return; }
      const reason = String(args.p_reason ?? "").trim();
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${target}))`);
        const targetProfile = (await tx.select().from(schema.profiles).where(eq(schema.profiles.id, target)).limit(1))[0];
        if (!targetProfile) throw new NovaRpcError("Customer not found.", 404);
        if (targetProfile.isAdmin) throw new NovaRpcError("Company account status cannot be changed here.");
        const previousStatus = String(targetProfile.status ?? "").toUpperCase();
        const accountLocked = status === "SUSPENDED" ? true : status === "ACTIVE" ? false : targetProfile.accountLocked;
        if (status === "ACTIVE") {
          if (previousStatus !== "UNDER_REVIEW" && previousStatus !== "ACTIVE") {
            throw new NovaRpcError("Only customers under review can be authorized here. Restore suspended accounts through the account lock workflow.", 409);
          }
          if (previousStatus === "UNDER_REVIEW" && !reason) throw new NovaRpcError("An approval reason is required.", 400);
        }
        if (status === "SUSPENDED" && previousStatus !== "ACTIVE") {
          throw new NovaRpcError("Only active customer accounts can be suspended.", 409);
        }
        let provisioned = false;
        if (status === "ACTIVE") {
          // The account currency follows the country the customer chose at
          // registration, so a newly authorized account is provisioned in
          // their own currency instead of defaulting to USD.
          const currency = currencyForCountry(targetProfile.country)
            ?? (await tx.select({ currency: schema.portfolios.currency }).from(schema.portfolios)
              .where(eq(schema.portfolios.userId, target)).orderBy(asc(schema.portfolios.createdAt), asc(schema.portfolios.id)).limit(1))[0]?.currency
            ?? (await tx.select({ currency: schema.wallets.currency }).from(schema.wallets)
              .where(eq(schema.wallets.userId, target)).orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id)).limit(1))[0]?.currency
            ?? "USD";
          const portfolio = (await tx.select({ id: schema.portfolios.id }).from(schema.portfolios)
            .where(eq(schema.portfolios.userId, target)).orderBy(asc(schema.portfolios.createdAt), asc(schema.portfolios.id)).limit(1))[0];
          if (!portfolio) {
            await tx.insert(schema.portfolios).values({ id: crypto.randomUUID(), userId: target, currency });
            provisioned = true;
          }
          const wallet = (await tx.select({ id: schema.wallets.id }).from(schema.wallets)
            .where(eq(schema.wallets.userId, target)).orderBy(asc(schema.wallets.createdAt), asc(schema.wallets.id)).limit(1))[0];
          if (!wallet) {
            await tx.insert(schema.wallets).values({ id: crypto.randomUUID(), userId: target, currency });
            provisioned = true;
          }
        }
        await tx.update(schema.profiles).set({ status, accountLocked }).where(eq(schema.profiles.id, target));
        if (previousStatus !== status || provisioned) {
          await tx.insert(schema.activityLogs).values({
            id: crypto.randomUUID(), userId: target, actorId: userId, targetUserId: target,
            action: status === "ACTIVE" && previousStatus === "UNDER_REVIEW"
              ? "customer_authorized"
              : status === "SUSPENDED"
                ? "account_lock"
                : "customer_status_update",
            details: {
              previousStatus: targetProfile.status, status, reason: reason || null, provisioned,
              ...(status === "SUSPENDED" ? { locked: true, source: "customer_status" } : {}),
            },
          });
        }
        if (status === "ACTIVE" && previousStatus === "UNDER_REVIEW") {
          await tx.insert(schema.notifications).values({
            id: crypto.randomUUID(), userId: target, title: "Account authorized",
            message: "Your Nova Trade account has been reviewed and authorized. Trading and account funding are now available.",
            type: "account", read: false,
          });
        }
        return { alreadyActive: previousStatus === "ACTIVE" && status === "ACTIVE", provisioned };
      });
      broadcastAccountEvent(target, "account-update", { metric: "account-status" });
      res.json({ data: { ...result } }); return;
    }
    if (name === "admin_set_account_lock" || name === "admin_set_withdrawal_lock") {
      const target = String(args.p_user_id ?? args.target_user_id);
      const isWithdrawal = name.includes("withdrawal");
      const lockValue = args.p_locked;
      if (lockValue !== true && lockValue !== false && lockValue !== "true" && lockValue !== "false") {
        throw new NovaRpcError("A valid lock state is required.");
      }
      const locked = lockValue === true || lockValue === "true";
      const description = String(args.p_description ?? args.p_message ?? (locked ? "Your account has been suspended." : "Your account has been restored.")).trim();
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${target}))`);
        const targetProfile = (await tx.select().from(schema.profiles).where(eq(schema.profiles.id, target)).limit(1))[0];
        if (!targetProfile) throw new NovaRpcError("Customer not found.", 404);
        if (!isWithdrawal && targetProfile.isAdmin) throw new NovaRpcError("Company accounts cannot be suspended here.", 400);

        let patch: Record<string, unknown>;
        const currentStatus = String(targetProfile.status ?? "").toUpperCase();
        if (isWithdrawal) {
          patch = { withdrawalLocked: locked, withdrawalLockMessage: args.p_message ?? null };
        } else if (locked) {
          if (currentStatus !== "ACTIVE" || targetProfile.accountLocked) {
            throw new NovaRpcError("Only an active, unlocked customer account can be suspended.", 409);
          }
          patch = {
            accountLocked: true,
            accountLockMessage: args.p_message ?? null,
            status: "SUSPENDED",
          };
        } else {
          // The profile has no prior-status column. Require a matching server
          // audit event written by the suspension workflow before restoring
          // ACTIVE; this prevents PENDING/REJECTED/review states from being
          // promoted by an unlock request.
          if (currentStatus !== "SUSPENDED" || !targetProfile.accountLocked) {
            throw new NovaRpcError("Only a legitimately suspended active account can be restored.", 409);
          }
          const latestLock = (await tx.select({ details: schema.activityLogs.details })
            .from(schema.activityLogs)
            .where(and(
              eq(schema.activityLogs.targetUserId, target),
              eq(schema.activityLogs.action, "account_lock"),
            ))
            .orderBy(desc(schema.activityLogs.createdAt))
            .limit(1))[0];
          const lockDetails = latestLock?.details && typeof latestLock.details === "object"
            ? latestLock.details as Record<string, unknown>
            : null;
          if (
            lockDetails?.locked !== true
            || String(lockDetails.previousStatus ?? "").toUpperCase() !== "ACTIVE"
          ) {
            throw new NovaRpcError("This account cannot be safely restored without an active-account suspension record.", 409);
          }
          patch = {
            accountLocked: false,
            accountLockMessage: args.p_message ?? null,
            status: "ACTIVE",
          };
        }
        await tx.update(schema.profiles).set(patch as any).where(eq(schema.profiles.id, target));
        await tx.insert(schema.notifications).values({
          id: crypto.randomUUID(), userId: target,
          title: locked ? "Account suspended" : "Account restored",
          message: description, type: "security", read: false,
        });
        await tx.insert(schema.activityLogs).values({
          id: crypto.randomUUID(), userId: target, actorId: userId, targetUserId: target,
          action: isWithdrawal ? "withdrawal_lock" : "account_lock",
          details: {
            description, locked,
            ...(isWithdrawal ? {} : { previousStatus: currentStatus, source: "account_lock" }),
          },
        });
      });
      broadcastAccountEvent(target, "account-update", { metric: isWithdrawal ? "withdrawal-lock" : "account-status" });
      res.json({ data: null }); return;
    }
    if (name === "admin_approve_withdrawal" || name === "admin_deny_withdrawal") { await db.update(schema.withdrawalRequests).set({ status: name.includes("approve") ? "approved" : "denied", adminNotes: args.p_reason }).where(eq(schema.withdrawalRequests.id, String(args.p_id))); res.json({ data: null }); return; }
    if (name.startsWith("admin_")) { res.status(400).json({ error: `Unsupported company operation: ${name}` }); return; }
    res.status(404).json({ error: `Unknown RPC function: ${name}` });
   } catch (error) {
    if (isDatabaseFailure(error)) { respondDatabaseUnavailable(res); return; }
     req.log.error({ err: error, rpc: name }, "Nova RPC failed");
     if (error instanceof NovaRpcError) {
       res.status(error.statusCode).json({ error: error.message });
     } else {
       res.status(400).json({ error: "RPC operation failed." });
     }
   }
});

nova.all("/table/:table", async (req, res) => {
  const tableName = req.params.table; const table = tables[tableName];
  if (!table) { res.status(404).json({ error: "Unknown Nova table." }); return; }
  const identity = await auth(req);
  if (identity.databaseUnavailable) { respondDatabaseUnavailable(res); return; }
  const { userId } = identity;
  if (!userId) { res.status(401).json({ error: "Authentication required." }); return; }
  const accessPolicy = getTableAccessPolicy(tableName, req.method, identity.isAdmin);
  let isAdmin = accessPolicy.isAdmin;
  if (accessPolicy.requiresAdminAccess) {
    if (!await requireAdminMfa(req, res, identity)) return;
    isAdmin = true;
  }
  if (!isAdmin && rpcOnlyUserWriteTables.has(tableName)) {
    const activeUserId = await requireActiveUser(req, res);
    if (!activeUserId) return;
  }
  const filters = Object.entries(req.query).filter(([k]) => {
    if (["select", "order", "limit", "offset", "head", "count", "single", "maybeSingle"].includes(k) || k.startsWith("or.")) return false;
    // The authenticated profile ID is authoritative for user-owned rows.
    // Legacy clients still send Clerk's subject as user_id; applying both IDs
    // makes legitimate rows disappear when profiles.id !== profiles.user_id.
    if (!isAdmin && table.userId && camel(k) === "userId") return false;
    return true;
  });
  const where = filters.map(([k, raw]) => {
    const value = String(Array.isArray(raw) ? raw[0] : raw);
    const match = value.match(/^([a-z]+)\.(.*)$/); const op = match?.[1] ?? "eq"; const payload = match?.[2] ?? value;
    const col = table[camel(k)]; if (!col) return null;
    if (op === "neq") return ne(col, payload);
    if (op === "in") return inArray(col, payload.split(","));
    return eq(col, payload);
  }).filter(Boolean) as any[];
  if (!isAdmin && accessPolicy.publicPaymentRead && table.status) {
    where.push(eq(table.status, "approved"));
  }
  if (!isAdmin && table.userId) {
    where.push(tableName === "profiles" ? eq(table.id, userId) : eq(table.userId, userId));
  }
  try {
    if (req.method === "GET" || req.method === "HEAD") {
      let q: any = db.select().from(table); if (where.length) q = q.where(and(...where));
      const order = String(req.query.order ?? (tableName === "portfolios" ? "created_at.asc" : "created_at.desc")); const [col, direction] = order.split(".");
      if (table[camel(col)]) q = q.orderBy(direction === "asc" ? table[camel(col)] : desc(table[camel(col)]));
      if (req.query.limit) q = q.limit(Math.min(Number(req.query.limit), 500)); if (req.query.offset) q = q.offset(Number(req.query.offset));
      const rows = await q;
      let data = rows.map((row: any) => {
        const value = tableName === "orders" ? orderOutput(row) : output(row);
        if (accessPolicy.publicPaymentRead) return sanitizePublicPaymentMethodRow(tableName, value);
        if (tableName === "notifications") return { ...value, body: row.message };
        return value;
      });
      const selected = String(req.query.select ?? "*").split(",").map((x) => x.trim());
      if (selected[0] !== "*") data = data.map((r: Record<string, unknown>) => Object.fromEntries(selected.filter((k) => k in r).map((k) => [k, r[k]])));
      if (req.method === "HEAD" || req.query.head === "true") { res.json({ data: null, count: data.length }); return; }
      res.json({ data: req.query.single === "true" ? (data[0] ?? null) : data, count: data.length });
      return;
    }
    if (rpcOnlyUserWriteTables.has(tableName)) {
      res.status(405).json({ error: "This financial resource can only be changed through its validated operation." }); return;
    }
    if (!isAdmin && tableName === "profiles" && req.method !== "PATCH" && req.method !== "PUT") {
      res.status(405).json({ error: "Profiles can only be updated through the authenticated profile operation." }); return;
    }
    if (req.method === "POST") {
      const payloads = Array.isArray(req.body) ? req.body : [req.body ?? {}];
      const values = payloads.map((body: any) => {
        let v: any = input(body);
        if (tableName === "portfolios") v = normalizePortfolioBalancePatch(v);
        v.id ??= crypto.randomUUID();
        if (!isAdmin && table.userId) v.userId = userId;
        return v;
      });
      const inserted: any = await db.insert(table).values(values).onConflictDoNothing().returning();
      res.status(201).json({ data: inserted.map((row: any) => output(row)) }); return;
    }
    if (req.method === "PATCH" || req.method === "PUT") {
      let changes = input(req.body ?? {});
      if (!isAdmin && tableName === "profiles") {
        changes = Object.fromEntries(Object.entries(changes).filter(([key]) => userProfileWriteFields.has(key)));
        if (!Object.keys(changes).length) {
          res.status(400).json({ error: "No editable profile fields were provided." }); return;
        }
      }
      if (tableName === "portfolios") changes = normalizePortfolioBalancePatch(changes);
      let q: any = db.update(table).set(changes); if (where.length) q = q.where(and(...where));
      const row = (await q.returning())[0]; res.json({ data: row ? output(row) : null }); return;
    }
    if (req.method === "DELETE") {
      let q: any = db.delete(table); if (where.length) q = q.where(and(...where)); await q; res.json({ data: null }); return;
    }
    res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    req.log.error({ err: error, table: tableName }, "Nova API operation failed");
    if (isDatabaseFailure(error)) { respondDatabaseUnavailable(res); return; }
    res.status(400).json({ error: "Database operation failed." });
  }
});
export default nova;