import { pgTable, text, boolean, numeric, timestamp, jsonb, integer, date, uniqueIndex, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/*
 * Nova's former Supabase schema was deliberately permissive (most records are
 * extensions of a user record). Keeping the shared operational columns here
 * makes the migration easy to evolve while retaining the names consumed by
 * the existing client.
 */
const common = {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};
const accountFields = {
  firstName: text("first_name"), lastName: text("last_name"), username: text("username"),
  phone: text("phone"), country: text("country"), email: text("email"),
  role: text("role").default("USER"), status: text("status").default("ACTIVE"),
  isAdmin: boolean("is_admin").default(false).notNull(),
  referralCode: text("referral_code"), accountLocked: boolean("account_locked").default(false),
  accountLockMessage: text("account_lock_message"), withdrawalLocked: boolean("withdrawal_locked").default(false),
  withdrawalLockMessage: text("withdrawal_lock_message"),
};
const moneyFields = {
  cashBalance: numeric("cash_balance", { precision: 24, scale: 8 }).default("0"),
  startingBalance: numeric("starting_balance", { precision: 24, scale: 8 }).default("0"),
  tradingBalance: numeric("trading_balance", { precision: 24, scale: 8 }).default("0"),
  totalBalance: numeric("total_balance", { precision: 24, scale: 8 }).default("0"),
  availableBalance: numeric("available_balance", { precision: 24, scale: 8 }).default("0"),
};
export const profiles = pgTable("profiles", { ...common, ...accountFields });
export const portfolios = pgTable("portfolios", {
  ...common, ...moneyFields, accountNumber: text("account_number"), currency: text("currency").default("USD"),
  pendingBalance: numeric("pending_balance", { precision: 24, scale: 8 }).default("0"),
  totalDeposits: numeric("total_deposits", { precision: 24, scale: 8 }).default("0"),
  totalWithdrawals: numeric("total_withdrawals", { precision: 24, scale: 8 }).default("0"),
  totalProfit: numeric("total_profit", { precision: 24, scale: 8 }).default("0"),
  // MAMBA ROBOT v2: the Mamba-earmarked slice of the account. A Mamba deposit
  // credits both the main balance and this column; Mamba charges deduct from
  // both. See MAMBA_V2_NOTES.md section 1 (no separate account_balances table).
  mambaBalance: numeric("mamba_balance", { precision: 24, scale: 8 }).default("0"),
  adminTotalBalanceOverride: numeric("admin_total_balance_override", { precision: 24, scale: 8 }),
  adminCashBalance: numeric("admin_cash_balance", { precision: 24, scale: 8 }),
  adminStartingBalance: numeric("admin_starting_balance", { precision: 24, scale: 8 }),
  adminTradingBalance: numeric("admin_trading_balance", { precision: 24, scale: 8 }),
  adminEquityOverride: numeric("admin_equity_override", { precision: 24, scale: 8 }),
  adminPnlOverride: numeric("admin_pnl_override", { precision: 24, scale: 8 }),
  adminPortfolioValueOverride: numeric("admin_portfolio_value_override", { precision: 24, scale: 8 }),
  adminOverrideActive: boolean("admin_override_active").default(false).notNull(),
}, (table) => [
  uniqueIndex("portfolios_user_id_unique").on(table.userId),
]);
export const wallets = pgTable("wallets", { ...common, ...moneyFields, address: text("address"), currency: text("currency").default("USD"), mambaBalance: numeric("mamba_balance", { precision: 24, scale: 8 }).default("0") });
export const walletTransactions = pgTable("wallet_transactions", { ...common, ...moneyFields, amount: numeric("amount", { precision: 24, scale: 8 }), type: text("type"), description: text("description"), status: text("status"), reference: text("reference"), metadata: jsonb("metadata") });
export const portfolioHoldings = pgTable("portfolio_holdings", { ...common, symbol: text("symbol"), quantity: numeric("quantity", { precision: 24, scale: 8 }), averagePrice: numeric("average_price", { precision: 24, scale: 8 }), currentPrice: numeric("current_price", { precision: 24, scale: 8 }), metadata: jsonb("metadata") });
export const positions = pgTable("positions", { ...common, symbol: text("symbol"), side: text("side"), size: numeric("size", { precision: 24, scale: 8 }), entryPrice: numeric("entry_price", { precision: 24, scale: 8 }), exitPrice: numeric("exit_price", { precision: 24, scale: 8 }), stopLoss: numeric("stop_loss", { precision: 24, scale: 8 }), takeProfit: numeric("take_profit", { precision: 24, scale: 8 }), pnl: numeric("pnl", { precision: 24, scale: 8 }), status: text("status").default("open"), closedAt: timestamp("closed_at", { withTimezone: true }), metadata: jsonb("metadata"), leverage: numeric("leverage", { precision: 12, scale: 4 }), orderPrice: numeric("order_price", { precision: 24, scale: 8 }), currentPrice: numeric("current_price", { precision: 24, scale: 8 }) });
export const orders = pgTable("orders", { ...common, symbol: text("symbol"), side: text("side"), type: text("type"), quantity: numeric("quantity", { precision: 24, scale: 8 }), price: numeric("price", { precision: 24, scale: 8 }), orderPrice: numeric("order_price", { precision: 24, scale: 8 }), status: text("status").default("pending"), metadata: jsonb("metadata") });
export const watchlistItems = pgTable("watchlist_items", { ...common, symbol: text("symbol"), metadata: jsonb("metadata") });
export const priceAlerts = pgTable("price_alerts", { ...common, symbol: text("symbol"), targetPrice: numeric("target_price", { precision: 24, scale: 8 }), condition: text("condition"), triggered: boolean("triggered").default(false), active: boolean("active").default(true) });
export const notifications = pgTable("notifications", { ...common, title: text("title"), message: text("message"), read: boolean("read").default(false).notNull(), type: text("type"), metadata: jsonb("metadata") });
export const messages = pgTable("messages", { ...common, subject: text("subject"), message: text("message"), body: text("body"), sender: text("sender"), senderId: text("sender_id"), fromAdmin: boolean("from_admin").default(false), userRead: boolean("user_read").default(false), adminRead: boolean("admin_read").default(false), metadata: jsonb("metadata") });
export const depositRequests = pgTable("deposit_requests", { ...common, amount: numeric("amount", { precision: 24, scale: 8 }), method: text("method"), status: text("status").default("pending"), reference: text("reference"), adminNotes: text("admin_notes"), processedBy: text("processed_by"), processedAt: timestamp("processed_at", { withTimezone: true }), metadata: jsonb("metadata"), isMamba: boolean("is_mamba").default(false).notNull() });
export const withdrawalRequests = pgTable("withdrawal_requests", { ...common, amount: numeric("amount", { precision: 24, scale: 8 }), method: text("method"), status: text("status").default("pending"), reference: text("reference"), adminNotes: text("admin_notes"), processedBy: text("processed_by"), processedAt: timestamp("processed_at", { withTimezone: true }), metadata: jsonb("metadata") });
export const depositAccounts = pgTable("deposit_accounts", { ...common, bankName: text("bank_name"), accountName: text("account_name"), accountNumber: text("account_number"), routingNumber: text("routing_number"), swiftCode: text("swift_code"), country: text("country"), currency: text("currency"), status: text("status").default("approved"), metadata: jsonb("metadata") });
export const cryptoWallets = pgTable("crypto_wallets", { ...common, coin: text("coin"), network: text("network"), address: text("address"), label: text("label"), status: text("status").default("approved") });
export const cryptoBalances = pgTable("crypto_balances", { ...common, symbol: text("symbol"), balance: numeric("balance", { precision: 32, scale: 12 }).default("0") });
export const platformSettings = pgTable("platform_settings", { ...common, key: text("key"), value: text("value"), metadata: jsonb("metadata") });
export const marketInstruments = pgTable("market_instruments", { ...common, symbol: text("symbol"), name: text("name"), category: text("category"), basePrice: numeric("base_price", { precision: 24, scale: 8 }), pipSize: numeric("pip_size", { precision: 24, scale: 12 }), volatility: numeric("volatility", { precision: 24, scale: 8 }), adminPrice: numeric("admin_price", { precision: 24, scale: 8 }), priceOverrideActive: boolean("price_override_active").default(false), sortOrder: integer("sort_order").default(0), isVisible: boolean("is_visible").default(true), active: boolean("active").default(true), metadata: jsonb("metadata") });
export const supportMessages = pgTable("support_messages", { ...common, subject: text("subject"), message: text("message"), status: text("status").default("open"), metadata: jsonb("metadata") });
export const accountVerificationRequests = pgTable("account_verification_requests", { ...common, status: text("status").default("pending"), notes: text("notes"), metadata: jsonb("metadata") });
export const userDocuments = pgTable("user_documents", { ...common, name: text("name"), type: text("type"), url: text("url"), status: text("status").default("pending"), metadata: jsonb("metadata") });
export const adminNotifications = pgTable("admin_notifications", { ...common, title: text("title"), message: text("message"), read: boolean("read").default(false), metadata: jsonb("metadata") });
export const adminSettings = pgTable("admin_settings", { ...common, key: text("key"), value: text("value"), metadata: jsonb("metadata") });
export const activityLogs = pgTable("activity_logs", { ...common, actorId: text("actor_id"), action: text("action"), targetUserId: text("target_user_id"), details: jsonb("details") });
export const balanceAdjustments = pgTable("balance_adjustments", { ...common, adminId: text("admin_id"), amount: numeric("amount", { precision: 24, scale: 8 }), reason: text("reason"), direction: text("direction"), balanceAfter: numeric("balance_after", { precision: 24, scale: 8 }) });
export const simulatedOperations = pgTable("simulated_operations", {
  ...common,
  createdBy: text("created_by"),
  kind: text("kind").notNull(),
  status: text("status").default("pending").notNull(),
  currency: text("currency").default("USD").notNull(),
  allocation: numeric("allocation", { precision: 24, scale: 8 }).default("0").notNull(),
  expectedReturn: numeric("expected_return", { precision: 24, scale: 8 }).default("0").notNull(),
  actualReturn: numeric("actual_return", { precision: 24, scale: 8 }),
  description: text("description"),
  simulated: boolean("simulated").default(true).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  settlesAt: timestamp("settles_at", { withTimezone: true }),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  settledAt: timestamp("settled_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  settlementKey: text("settlement_key"),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("simulated_operations_settlement_key_unique").on(table.settlementKey),
]);
export const accountingEvents = pgTable("accounting_events", {
  ...common,
  operationId: text("operation_id"),
  eventType: text("event_type").notNull(),
  amount: numeric("amount", { precision: 24, scale: 8 }).notNull(),
  direction: text("direction").notNull(),
  currency: text("currency").default("USD").notNull(),
  balanceAfter: numeric("balance_after", { precision: 24, scale: 8 }).notNull(),
  availableAfter: numeric("available_after", { precision: 24, scale: 8 }).notNull(),
  source: text("source").default("system").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("accounting_events_idempotency_key_unique").on(table.idempotencyKey),
]);

/*
 * MAMBA ROBOT — premium automated asset-trading feature.
 *
 * Honesty rule (do not weaken): no live execution provider is configured.
 * Mamba trades are recorded as trade intents/requests with
 * execution_status = "awaiting_live_execution_configuration". Opening price,
 * closing price, result and pnl stay NULL until a real provider executes the
 * trade. Never fabricate market prices or trade outcomes.
 */
export const mambaPackages = pgTable("mamba_packages", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  priceUsd: numeric("price_usd", { precision: 24, scale: 2 }).notNull(),
  durationDays: integer("duration_days").default(30).notNull(),
  tradesPerDay: integer("trades_per_day").notNull(),
  maxDailyVolumeUsd: numeric("max_daily_volume_usd", { precision: 24, scale: 2 }).notNull(),
  assetCategories: jsonb("asset_categories").$type<string[]>().default([]).notNull(),
  strategyAccessLevel: text("strategy_access_level").default("starter").notNull(),
  riskFeatures: jsonb("risk_features").$type<string[]>().default([]).notNull(),
  tradeHistoryDays: integer("trade_history_days").default(30).notNull(),
  priorityExecution: text("priority_execution").default("standard").notNull(),
  features: jsonb("features").$type<string[]>().default([]).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  isArchived: boolean("is_archived").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("mamba_packages_slug_unique").on(table.slug),
  uniqueIndex("mamba_packages_name_unique").on(table.name),
]);
export const mambaSubscriptions = pgTable("mamba_subscriptions", {
  ...common,
  packageId: text("package_id").notNull(),
  packageName: text("package_name").notNull(),
  status: text("status").default("active").notNull(),
  pricePaidUsd: numeric("price_paid_usd", { precision: 24, scale: 2 }).notNull(),
  currency: text("currency").default("USD").notNull(),
  isAnnual: boolean("is_annual").default(false).notNull(),
  annualRequestId: text("annual_request_id"),
  tradesPerDay: integer("trades_per_day").notNull(),
  maxDailyVolumeUsd: numeric("max_daily_volume_usd", { precision: 24, scale: 2 }).notNull(),
  activatedAt: timestamp("activated_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  suspendedReason: text("suspended_reason"),
  pausedByAdmin: boolean("paused_by_admin").default(false).notNull(),
  // MAMBA ROBOT v2: term pricing + runs state.
  term: text("term").default("MONTHLY").notNull(),
  chargedAmount: numeric("charged_amount", { precision: 24, scale: 8 }).default("0").notNull(),
  runsActive: boolean("runs_active").default(false).notNull(),
  flowDirection: text("flow_direction"),
  runsActivatedAt: timestamp("runs_activated_at", { withTimezone: true }),
  runsActivatedBy: text("runs_activated_by"),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("mamba_subscriptions_user_active_unique").on(table.userId).where(sql`status = 'active'`),
  index("mamba_subscriptions_user_idx").on(table.userId),
  index("mamba_subscriptions_status_idx").on(table.status),
  index("mamba_subscriptions_expires_idx").on(table.expiresAt),
]);
export const mambaSubscriptionTransactions = pgTable("mamba_subscription_transactions", {
  ...common,
  subscriptionId: text("subscription_id"),
  walletTransactionId: text("wallet_transaction_id"),
  type: text("type").notNull(),
  amount: numeric("amount", { precision: 24, scale: 2 }).notNull(),
  currency: text("currency").default("USD").notNull(),
  status: text("status").default("completed").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("mamba_subscription_transactions_idempotency_unique").on(table.idempotencyKey),
]);
export const mambaDailyAllowances = pgTable("mamba_daily_allowances", {
  ...common,
  subscriptionId: text("subscription_id").notNull(),
  allowanceDate: text("allowance_date").notNull(),
  tradesLimit: integer("trades_limit").notNull(),
  tradesUsed: integer("trades_used").default(0).notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("mamba_daily_allowances_user_date_unique").on(table.userId, table.allowanceDate),
]);
export const mambaTrades = pgTable("mamba_trades", {
  ...common,
  reference: text("reference").notNull(),
  subscriptionId: text("subscription_id"),
  symbol: text("symbol").notNull(),
  direction: text("direction").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  status: text("status").default("pending").notNull(),
  executionStatus: text("execution_status").default("awaiting_live_execution_configuration").notNull(),
  requestedPrice: numeric("requested_price", { precision: 24, scale: 8 }),
  openingPrice: numeric("opening_price", { precision: 24, scale: 8 }),
  closingPrice: numeric("closing_price", { precision: 24, scale: 8 }),
  result: text("result"),
  pnl: numeric("pnl", { precision: 24, scale: 8 }),
  fee: numeric("fee", { precision: 24, scale: 8 }).default("0"),
  providerRef: text("provider_ref"),
  errorMessage: text("error_message"),
  placedAt: timestamp("placed_at", { withTimezone: true }).defaultNow().notNull(),
  executedAt: timestamp("executed_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("mamba_trades_reference_unique").on(table.reference),
]);
export const mambaAnnualRequests = pgTable("mamba_annual_requests", {
  ...common,
  packageId: text("package_id").notNull(),
  packageName: text("package_name").notNull(),
  status: text("status").default("pending").notNull(),
  requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: text("reviewed_by"),
  reviewNote: text("review_note"),
  activatedSubscriptionId: text("activated_subscription_id"),
  // MAMBA ROBOT v2: price the admin sets when approving (charged at activation).
  approvedPriceUsd: numeric("approved_price_usd", { precision: 24, scale: 8 }),
  metadata: jsonb("metadata"),
});
export const mambaAuditLogs = pgTable("mamba_audit_logs", {
  id: text("id").primaryKey(),
  adminId: text("admin_id").notNull(),
  adminEmail: text("admin_email"),
  action: text("action").notNull(),
  targetUserId: text("target_user_id"),
  targetId: text("target_id"),
  targetType: text("target_type"),
  reason: text("reason"),
  details: jsonb("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
export const mambaConfig = pgTable("mamba_config", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  value: jsonb("value"),
  updatedBy: text("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("mamba_config_key_unique").on(table.key),
]);

/*
 * CLIENT WITHDRAWAL CODES — the 6 codes the admin sets per user for
 * withdrawal verification, in order: COT, IMF, TAX, APT, NRT, PIN.
 * A code column is NULL when the admin has not set that code. One row per
 * user (user_id is the profile id). The stored codes are only ever returned
 * to an admin; the user-facing verification endpoint only ever says whether
 * a submitted code was correct.
 */
export const clientWithdrawalCodes = pgTable("client_withdrawal_codes", {
  userId: text("user_id").primaryKey(),
  cotCode: text("cot_code"),
  imfCode: text("imf_code"),
  taxCode: text("tax_code"),
  aptCode: text("apt_code"),
  nrtCode: text("nrt_code"),
  pinCode: text("pin_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertProfileSchema = createInsertSchema(profiles);
export type Profile = typeof profiles.$inferSelect;
export type Portfolio = typeof portfolios.$inferSelect;
export type InsertProfile = z.infer<typeof insertProfileSchema>;
export type MambaPackage = typeof mambaPackages.$inferSelect;
export type MambaSubscription = typeof mambaSubscriptions.$inferSelect;
export type MambaSubscriptionTransaction = typeof mambaSubscriptionTransactions.$inferSelect;
export type MambaDailyAllowance = typeof mambaDailyAllowances.$inferSelect;
export type MambaTrade = typeof mambaTrades.$inferSelect;
export type MambaAnnualRequest = typeof mambaAnnualRequests.$inferSelect;
export type MambaAuditLog = typeof mambaAuditLogs.$inferSelect;
export type MambaConfig = typeof mambaConfig.$inferSelect;
export type ClientWithdrawalCodes = typeof clientWithdrawalCodes.$inferSelect;

/*
 * MAMBA ROBOT v2 — trade records (the robot's daily trades), robot settings
 * (single row), and the v2 admin audit log. See MAMBA_V2_NOTES.md.
 * provider_trade_id is MB-1000, MB-1001, ... from the mamba_trade_ref_seq
 * sequence (migration 0005). Prices come only from the platform market
 * stream; price_source records that honestly.
 */
export const mambaTradeRecords = pgTable("mamba_trade_records", {
  ...common,
  subscriptionId: text("subscription_id").notNull(),
  providerTradeId: text("provider_trade_id").notNull(),
  assetSymbol: text("asset_symbol").notNull(),
  assetName: text("asset_name").notNull(),
  assetCategory: text("asset_category").notNull(),
  direction: text("direction").notNull(),
  tradeDate: date("trade_date").notNull(),
  seq: integer("seq").notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true }).defaultNow().notNull(),
  closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  durationSeconds: integer("duration_seconds").default(86400).notNull(),
  status: text("status").default("EXECUTING").notNull(),
  stakeAmount: numeric("stake_amount", { precision: 24, scale: 8 }).notNull(),
  scoreAtOpen: numeric("score_at_open", { precision: 6, scale: 2 }),
  scoreLabelAtOpen: text("score_label_at_open"),
  targetPrice: numeric("target_price", { precision: 24, scale: 8 }),
  targetSetAt: timestamp("target_set_at", { withTimezone: true }),
  targetSetBy: text("target_set_by"),
  targetReason: text("target_reason"),
  openingPrice: numeric("opening_price", { precision: 24, scale: 8 }).notNull(),
  closingPrice: numeric("closing_price", { precision: 24, scale: 8 }),
  resultAmount: numeric("result_amount", { precision: 24, scale: 8 }),
  fees: numeric("fees", { precision: 24, scale: 8 }).default("0").notNull(),
  priceSource: text("price_source").default("platform-market-stream").notNull(),
  priceUnavailable: boolean("price_unavailable").default(false).notNull(),
  metadata: jsonb("metadata"),
}, (table) => [
  uniqueIndex("mamba_trade_records_provider_trade_id_unique").on(table.providerTradeId),
  uniqueIndex("mamba_trade_records_day_seq_unique").on(table.subscriptionId, table.tradeDate, table.seq),
  index("mamba_trade_records_user_idx").on(table.userId),
  index("mamba_trade_records_status_idx").on(table.status),
  index("mamba_trade_records_subscription_idx").on(table.subscriptionId),
]);
export const mambaRobotSettings = pgTable("mamba_robot_settings", {
  id: text("id").primaryKey(),
  subscriptionsEnabled: boolean("subscriptions_enabled").default(true).notNull(),
  executionEnabled: boolean("execution_enabled").default(false).notNull(),
  globallyPaused: boolean("globally_paused").default(false).notNull(),
  executionProviderName: text("execution_provider_name").default("none").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
export const mambaAdminAudit = pgTable("mamba_admin_audit", {
  id: text("id").primaryKey(),
  adminId: text("admin_id").notNull(),
  adminEmail: text("admin_email"),
  targetUserId: text("target_user_id"),
  action: text("action").notNull(),
  reason: text("reason").notNull(),
  details: jsonb("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("mamba_admin_audit_target_idx").on(table.targetUserId),
  index("mamba_admin_audit_action_idx").on(table.action),
]);
export type MambaTradeRecord = typeof mambaTradeRecords.$inferSelect;
export type MambaRobotSettings = typeof mambaRobotSettings.$inferSelect;
export type MambaAdminAudit = typeof mambaAdminAudit.$inferSelect;