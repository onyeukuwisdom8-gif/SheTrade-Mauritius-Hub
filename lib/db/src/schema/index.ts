import { pgTable, text, boolean, numeric, timestamp, jsonb, integer, uniqueIndex } from "drizzle-orm/pg-core";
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
export const wallets = pgTable("wallets", { ...common, ...moneyFields, address: text("address"), currency: text("currency").default("USD") });
export const walletTransactions = pgTable("wallet_transactions", { ...common, ...moneyFields, amount: numeric("amount", { precision: 24, scale: 8 }), type: text("type"), description: text("description"), status: text("status"), reference: text("reference"), metadata: jsonb("metadata") });
export const portfolioHoldings = pgTable("portfolio_holdings", { ...common, symbol: text("symbol"), quantity: numeric("quantity", { precision: 24, scale: 8 }), averagePrice: numeric("average_price", { precision: 24, scale: 8 }), currentPrice: numeric("current_price", { precision: 24, scale: 8 }), metadata: jsonb("metadata") });
export const positions = pgTable("positions", { ...common, symbol: text("symbol"), side: text("side"), size: numeric("size", { precision: 24, scale: 8 }), entryPrice: numeric("entry_price", { precision: 24, scale: 8 }), exitPrice: numeric("exit_price", { precision: 24, scale: 8 }), stopLoss: numeric("stop_loss", { precision: 24, scale: 8 }), takeProfit: numeric("take_profit", { precision: 24, scale: 8 }), pnl: numeric("pnl", { precision: 24, scale: 8 }), status: text("status").default("open"), closedAt: timestamp("closed_at", { withTimezone: true }), metadata: jsonb("metadata"), leverage: numeric("leverage", { precision: 12, scale: 4 }), orderPrice: numeric("order_price", { precision: 24, scale: 8 }), currentPrice: numeric("current_price", { precision: 24, scale: 8 }) });
export const orders = pgTable("orders", { ...common, symbol: text("symbol"), side: text("side"), type: text("type"), quantity: numeric("quantity", { precision: 24, scale: 8 }), price: numeric("price", { precision: 24, scale: 8 }), orderPrice: numeric("order_price", { precision: 24, scale: 8 }), status: text("status").default("pending"), metadata: jsonb("metadata") });
export const watchlistItems = pgTable("watchlist_items", { ...common, symbol: text("symbol"), metadata: jsonb("metadata") });
export const priceAlerts = pgTable("price_alerts", { ...common, symbol: text("symbol"), targetPrice: numeric("target_price", { precision: 24, scale: 8 }), condition: text("condition"), triggered: boolean("triggered").default(false), active: boolean("active").default(true) });
export const notifications = pgTable("notifications", { ...common, title: text("title"), message: text("message"), read: boolean("read").default(false).notNull(), type: text("type"), metadata: jsonb("metadata") });
export const messages = pgTable("messages", { ...common, subject: text("subject"), message: text("message"), body: text("body"), sender: text("sender"), senderId: text("sender_id"), fromAdmin: boolean("from_admin").default(false), userRead: boolean("user_read").default(false), adminRead: boolean("admin_read").default(false), metadata: jsonb("metadata") });
export const depositRequests = pgTable("deposit_requests", { ...common, amount: numeric("amount", { precision: 24, scale: 8 }), method: text("method"), status: text("status").default("pending"), reference: text("reference"), adminNotes: text("admin_notes"), processedBy: text("processed_by"), processedAt: timestamp("processed_at", { withTimezone: true }), metadata: jsonb("metadata") });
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

export const insertProfileSchema = createInsertSchema(profiles);
export type Profile = typeof profiles.$inferSelect;
export type Portfolio = typeof portfolios.$inferSelect;
export type InsertProfile = z.infer<typeof insertProfileSchema>;