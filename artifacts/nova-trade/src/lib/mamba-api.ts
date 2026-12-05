/**
 * MAMBA ROBOT — typed client for /api/nova/mamba.
 * Same-origin fetch with Clerk-cookie auth (same pattern as the Nova client).
 */

const API = "/api/nova/mamba";

export const MAMBA_EXECUTION_PENDING_LABEL = "Awaiting live execution configuration";

export interface MambaPackage {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price_usd: number;
  duration_days: number;
  trades_per_day: number;
  max_daily_volume_usd: number;
  asset_categories: string[];
  strategy_access_level: string;
  risk_features: string[];
  trade_history_days: number;
  priority_execution: string;
  features: string[];
  sort_order: number;
  is_active: boolean;
  is_archived: boolean;
  subscription_count?: number;
}

export interface MambaSubscription {
  id: string;
  user_id: string | null;
  package_id: string;
  package_name: string;
  status: string;
  price_paid_usd: number;
  currency: string;
  is_annual: boolean;
  trades_per_day: number;
  max_daily_volume_usd: number;
  activated_at: string;
  expires_at: string;
  suspended_at: string | null;
  cancelled_at: string | null;
  suspended_reason: string | null;
  paused_by_admin: boolean;
  // MAMBA ROBOT v2
  term?: string;
  charged_amount?: number;
  runs_active?: boolean;
  flow_direction?: string | null;
  runs_activated_at?: string | null;
  runs_activated_by?: string | null;
}

/** MAMBA ROBOT v2 subscription terms. Quarterly / Half year / Annual are 10% off. */
export type MambaTerm = "MONTHLY" | "QUARTERLY" | "HALF_YEAR" | "ANNUAL";
export const MAMBA_V2_TERMS: Record<MambaTerm, { label: string; days: number; multiplier: string; note: string }> = {
  MONTHLY: { label: "Monthly", days: 30, multiplier: "1× monthly price", note: "Full price" },
  QUARTERLY: { label: "Quarterly", days: 90, multiplier: "3× monthly price", note: "10% off" },
  HALF_YEAR: { label: "Half year", days: 180, multiplier: "6× monthly price", note: "10% off" },
  ANNUAL: { label: "Annual", days: 365, multiplier: "12× monthly price", note: "10% off" },
};

/** One robot trade record (v2). Reference is MB-1000, MB-1001, ... */
export interface MambaTradeRecord {
  id: string;
  user_id: string | null;
  subscription_id: string;
  provider_trade_id: string;
  asset_symbol: string;
  asset_name: string;
  asset_category: string;
  direction: string;
  trade_date: string;
  seq: number;
  opened_at: string;
  closes_at: string;
  closed_at: string | null;
  duration_seconds: number;
  status: string;
  stake_amount: number;
  score_at_open: number | null;
  score_label_at_open: string | null;
  target_price: number | null;
  target_set_at: string | null;
  target_set_by: string | null;
  target_reason: string | null;
  opening_price: number;
  closing_price: number | null;
  result_amount: number | null;
  fees: number;
  price_source: string;
  price_unavailable: boolean;
  // Live fields (computed at read time)
  live_price: number | null;
  live_result: number | null;
  reading_live: boolean;
  live_reading_note: string | null;
  time_left_seconds: number;
}

export interface MambaMarketFlowAsset {
  asset_symbol: string;
  asset_name: string;
  category: string;
  direction: string | null;
  price: number | null;
  price_available: boolean;
  score: number | null;
  score_label: string | null;
  price_source: string;
  trade_ref: string | null;
  reading_live: boolean;
  note?: string;
}

export interface MambaMarketFlow {
  has_subscription: boolean;
  runs_active: boolean;
  flow_direction: string | null;
  subscription: MambaSubscription | null;
  trade_date: string;
  allowance: number;
  trades_opened_today: number;
  trades: MambaTradeRecord[];
  assets: MambaMarketFlowAsset[];
  note: string | null;
}

export interface MambaDepositRequest {
  id: string;
  user_id: string | null;
  amount: number;
  method: string | null;
  status: string;
  reference: string | null;
  admin_notes: string | null;
  processed_by: string | null;
  processed_at: string | null;
  is_mamba: boolean;
  created_at: string;
  updated_at: string;
}

export interface MambaRobotSettings {
  id: string;
  subscriptions_enabled: boolean;
  execution_enabled: boolean;
  globally_paused: boolean;
  execution_provider_name: string;
}

export interface MambaAdminAuditEntry {
  id: string;
  admin_id: string;
  admin_email: string | null;
  target_user_id: string | null;
  action: string;
  reason: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface MambaAllowance {
  date: string;
  limit: number;
  used: number;
  remaining: number;
  reset_at: string;
  next_trade_available: string;
}

export interface MambaTrade {
  id: string;
  user_id: string | null;
  reference: string;
  subscription_id: string | null;
  symbol: string;
  direction: string;
  duration_minutes: number;
  status: string;
  execution_status: string;
  requested_price: number | null;
  opening_price: number | null;
  closing_price: number | null;
  result: string | null;
  pnl: number | null;
  fee: number;
  provider_ref: string | null;
  error_message: string | null;
  placed_at: string;
  executed_at: string | null;
  completed_at: string | null;
}

export interface MambaAnnualRequest {
  id: string;
  user_id: string | null;
  package_id: string;
  package_name: string;
  status: string;
  requested_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_note: string | null;
  activated_subscription_id: string | null;
  // MAMBA ROBOT v2: price the admin set when approving (charged at activation).
  approved_price_usd?: number | null;
}

export interface MambaStatus {
  execution_configured: boolean;
  execution_label: string;
  global_trading_paused: boolean;
  emergency_shutdown: boolean;
  new_subscriptions_enabled: boolean;
  subscription: MambaSubscription | null;
  allowance: MambaAllowance | null;
  totals: { total: number; completed: number; pending: number; failed: number; cancelled: number };
  wallet_balance: number;
  // MAMBA ROBOT v2: the Mamba-earmarked slice of the account.
  mamba_balance: number;
  annual_requests: MambaAnnualRequest[];
}

export interface MambaPublicConfig {
  execution_configured: boolean;
  execution_provider: string;
  execution_label: string;
  global_trading_paused: boolean;
  emergency_shutdown: boolean;
  new_subscriptions_enabled: boolean;
  automated_execution_enabled: boolean;
  permitted_assets: string[];
  allowed_durations_minutes: number[];
  daily_reset_timezone: string;
}

export class MambaApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "MambaApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new MambaApiError(
      typeof body?.error === "string" ? body.error : `Request failed (${response.status})`,
      response.status,
      typeof body?.code === "string" ? body.code : undefined,
      body?.details ?? undefined,
    );
  }
  return body as T;
}

export const mambaApi = {
  getStatus: () => request<MambaStatus>("/status"),
  getPublicConfig: () => request<MambaPublicConfig>("/config/public"),
  getPackages: (search = "") =>
    request<{ packages: MambaPackage[]; count: number }>(`/packages${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  getPackage: (id: string) => request<{ package: MambaPackage }>(`/packages/${encodeURIComponent(id)}`),
  getQuote: (symbol: string) =>
    request<{ symbol: string; price: number | null; price_available: boolean; source: string; as_of: string; note?: string }>(
      `/quote?symbol=${encodeURIComponent(symbol)}`,
    ),
  subscribe: (packageId: string, idempotencyKey: string) =>
    request<{ subscription: MambaSubscription; type: string; balance: { newAvailable: number; newCash: number; newTotal: number; currency: string }; idempotency_key: string; duplicate?: boolean }>("/subscribe", {
      method: "POST",
      body: JSON.stringify({ package_id: packageId, idempotency_key: idempotencyKey }),
    }),
  // ---- MAMBA ROBOT v2: Subscribe with a term (paid from the Mamba balance) ----
  subscribeWithTerm: (packageId: string, term: MambaTerm, idempotencyKey: string) =>
    request<{
      subscription: MambaSubscription; type: string; term: MambaTerm; charged_amount: number;
      balance: { newAvailable: number; newCash: number; newTotal: number; newMambaBalance: number; currency: string } | null;
      duplicate?: boolean; idempotency_key: string;
    }>("/subscribe", {
      method: "POST",
      body: JSON.stringify({ package_id: packageId, term, idempotency_key: idempotencyKey }),
    }),
  getMarketFlow: () => request<MambaMarketFlow>("/market-flow"),
  getTradeRecords: (params: { limit?: number; offset?: number; status?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.limit) q.set("limit", String(params.limit));
    if (params.offset) q.set("offset", String(params.offset));
    if (params.status) q.set("status", params.status);
    const suffix = q.toString();
    return request<{ trades: MambaTradeRecord[]; total: number; limit: number; offset: number }>(`/trade-records${suffix ? `?${suffix}` : ""}`);
  },
  createMambaDeposit: (args: { amount: number; payment_reference: string; method?: string }) =>
    request<{ deposit_request: MambaDepositRequest; note: string }>("/deposits", {
      method: "POST",
      body: JSON.stringify({ amount: args.amount, payment_reference: args.payment_reference, method: args.method ?? "bank" }),
    }),
  getMambaDeposits: () => request<{ deposits: MambaDepositRequest[] }>("/deposits"),
  getAnnualRequests: () => request<{ requests: MambaAnnualRequest[] }>("/annual-requests"),
  submitAnnualRequest: (packageId: string) =>
    request<{ request: MambaAnnualRequest; annual_price_usd: number; note: string }>("/annual-request", {
      method: "POST",
      body: JSON.stringify({ package_id: packageId }),
    }),
  getTrades: (params: { limit?: number; offset?: number; status?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.limit) q.set("limit", String(params.limit));
    if (params.offset) q.set("offset", String(params.offset));
    if (params.status) q.set("status", params.status);
    const suffix = q.toString();
    return request<{ trades: MambaTrade[]; total: number; limit: number; offset: number }>(`/trades${suffix ? `?${suffix}` : ""}`);
  },
  placeTrade: (args: { symbol: string; direction: "long" | "short" }) =>
    request<{
      trade: MambaTradeRecord;
      trade_record: MambaTradeRecord;
      execution_configured: boolean;
      execution_label: string;
      allowance: { used: number; limit: number; remaining: number; reset_at: string } | null;
      message?: string;
    }>("/trades", { method: "POST", body: JSON.stringify(args) }),

  // ---- Admin ----
  admin: {
    getOverview: () =>
      request<{
        total_subscribers: number; active_subscriptions: number; expired_subscriptions: number;
        suspended_subscriptions: number; pending_annual_requests: number;
        total_subscription_revenue_usd: number; total_trades: number; active_trades: number;
        completed_trades: number; failed_trades: number; cancelled_trades: number;
        trades_today: number; revenue_today_usd: number; execution_configured: boolean;
        execution_provider: string; global_trading_paused: boolean; emergency_shutdown: boolean;
        new_subscriptions_enabled: boolean; automated_execution_enabled: boolean;
        // MAMBA ROBOT v2 robot trade records
        trade_records_today: number; trade_records_total: number; open_trade_records: number;
      }>("/admin/overview"),
    getSubscriptions: (params: { limit?: number; offset?: number; status?: string; search?: string; sort?: string; order?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.limit) q.set("limit", String(params.limit));
      if (params.offset) q.set("offset", String(params.offset));
      if (params.status) q.set("status", params.status);
      if (params.search) q.set("search", params.search);
      if (params.sort) q.set("sort", params.sort);
      if (params.order) q.set("order", params.order);
      const suffix = q.toString();
      return request<{ subscriptions: Array<MambaSubscription & { full_name: string | null; email: string | null; username: string | null; account_balance: number; mamba_balance: number; trades_used_today: number; trades_limit_today: number; total_trades: number }>; total: number; limit: number; offset: number }>(
        `/admin/subscriptions${suffix ? `?${suffix}` : ""}`,
      );
    },
    getUserProfile: (userId: string) =>
      request<{
        profile: Record<string, unknown>; account_balance: number; mamba_balance: number;
        subscriptions: MambaSubscription[]; trades: MambaTrade[]; trade_records: MambaTradeRecord[];
        annual_requests: MambaAnnualRequest[]; subscription_transactions: Array<Record<string, unknown>>;
      }>(`/admin/subscriptions/${encodeURIComponent(userId)}`),
    subscriptionAction: (id: string, action: string, extra: Record<string, unknown> = {}) =>
      request<{ subscription: MambaSubscription }>(`/admin/subscriptions/${encodeURIComponent(id)}/action`, {
        method: "POST",
        body: JSON.stringify({ action, ...extra }),
      }),
    getTrades: (params: { limit?: number; offset?: number; status?: string; user_id?: string; symbol?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.limit) q.set("limit", String(params.limit));
      if (params.offset) q.set("offset", String(params.offset));
      if (params.status) q.set("status", params.status);
      if (params.user_id) q.set("user_id", params.user_id);
      if (params.symbol) q.set("symbol", params.symbol);
      const suffix = q.toString();
      return request<{ trades: MambaTrade[]; total: number; limit: number; offset: number }>(`/admin/trades${suffix ? `?${suffix}` : ""}`);
    },
    getAnnualRequests: (status = "") =>
      request<{ requests: Array<MambaAnnualRequest & { full_name: string | null; email: string | null }> }>(
        `/admin/annual-requests${status ? `?status=${encodeURIComponent(status)}` : ""}`,
      ),
    approveAnnual: (id: string, note = "", approvedPriceUsd?: number) =>
      request<{ request: MambaAnnualRequest; note: string }>(`/admin/annual-requests/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        body: JSON.stringify({ note, ...(approvedPriceUsd !== undefined ? { approved_price_usd: approvedPriceUsd } : {}) }),
      }),
    declineAnnual: (id: string, note = "") =>
      request<{ request: MambaAnnualRequest }>(`/admin/annual-requests/${encodeURIComponent(id)}/decline`, {
        method: "POST", body: JSON.stringify({ note }),
      }),
    activateAnnual: (id: string) =>
      request<{ subscription: MambaSubscription; balance: { newAvailable: number } }>(`/admin/annual-requests/${encodeURIComponent(id)}/activate`, {
        method: "POST", body: JSON.stringify({}),
      }),
    getPackages: () => request<{ packages: MambaPackage[] }>("/admin/packages"),
    createPackage: (body: Record<string, unknown>) =>
      request<{ package: MambaPackage }>("/admin/packages", { method: "POST", body: JSON.stringify(body) }),
    updatePackage: (id: string, body: Record<string, unknown>) =>
      request<{ package: MambaPackage }>(`/admin/packages/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
    archivePackage: (id: string) =>
      request<{ package: MambaPackage }>(`/admin/packages/${encodeURIComponent(id)}/archive`, { method: "POST", body: JSON.stringify({}) }),
    restorePackage: (id: string) =>
      request<{ package: MambaPackage }>(`/admin/packages/${encodeURIComponent(id)}/restore`, { method: "POST", body: JSON.stringify({}) }),
    getConfig: () =>
      request<{ config: Record<string, unknown>; execution_configured: boolean }>("/admin/config"),
    setConfig: (key: string, value: unknown) =>
      request<{ config: Record<string, unknown> }>("/admin/config", { method: "PATCH", body: JSON.stringify({ key, value }) }),
    getAuditLog: (params: { limit?: number; offset?: number; action?: string; target_user_id?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.limit) q.set("limit", String(params.limit));
      if (params.offset) q.set("offset", String(params.offset));
      if (params.action) q.set("action", params.action);
      if (params.target_user_id) q.set("target_user_id", params.target_user_id);
      const suffix = q.toString();
      return request<{ logs: Array<Record<string, unknown>>; total: number; limit: number; offset: number }>(
        `/admin/audit-log${suffix ? `?${suffix}` : ""}`,
      );
    },
    exportTradesUrl: (status = "") => `${API}/admin/export/trades${status ? `?status=${encodeURIComponent(status)}` : ""}`,

    // ---- MAMBA ROBOT v2: runs, targets, trade records, settings, audit ----
    setRuns: (subscriptionId: string, direction: "increase" | "decrease", reason: string) =>
      request<{ subscription: MambaSubscription; already_active: boolean }>(
        `/admin/subscriptions/${encodeURIComponent(subscriptionId)}/runs`,
        { method: "POST", body: JSON.stringify({ direction, reason }) },
      ),
    stopRuns: (subscriptionId: string, reason: string) =>
      request<{ subscription: MambaSubscription; already_stopped: boolean }>(
        `/admin/subscriptions/${encodeURIComponent(subscriptionId)}/runs/stop`,
        { method: "POST", body: JSON.stringify({ reason }) },
      ),
    getOpenTrades: (userId: string) =>
      request<{
        subscription: MambaSubscription;
        user: { id: string; full_name: string | null; email: string | null } | null;
        runs_active: boolean; flow_direction: string | null;
        open_trades: MambaTradeRecord[]; can_open_today: boolean;
      }>(`/admin/subscriptions/${encodeURIComponent(userId)}/open-trades`),
    openTodayTrades: (userId: string, reason: string) =>
      request<{
        opened: MambaTradeRecord[]; already_open: boolean; trade_date: string;
        total_stake: number; skipped: Array<{ asset: string; reason: string }>;
      }>(`/admin/subscriptions/${encodeURIComponent(userId)}/open-today`, {
        method: "POST", body: JSON.stringify({ reason }),
      }),
    setTradeTarget: (tradeId: string, targetPrice: number, reason: string) =>
      request<{ trade: MambaTradeRecord }>(`/admin/trade-records/${encodeURIComponent(tradeId)}/target`, {
        method: "POST", body: JSON.stringify({ target_price: targetPrice, reason }),
      }),
    getTradeRecords: (params: { limit?: number; offset?: number; status?: string; user_id?: string; symbol?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.limit) q.set("limit", String(params.limit));
      if (params.offset) q.set("offset", String(params.offset));
      if (params.status) q.set("status", params.status);
      if (params.user_id) q.set("user_id", params.user_id);
      if (params.symbol) q.set("symbol", params.symbol);
      const suffix = q.toString();
      return request<{ trades: MambaTradeRecord[]; total: number; limit: number; offset: number }>(
        `/admin/trade-records${suffix ? `?${suffix}` : ""}`,
      );
    },
    exportTradeRecordsUrl: (status = "") => `${API}/admin/export/trade-records${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    getSettings: () =>
      request<{ settings: MambaRobotSettings; execution_configured: boolean }>("/admin/settings"),
    updateSettings: (patch: Partial<Omit<MambaRobotSettings, "id">>, reason: string) =>
      request<{ settings: MambaRobotSettings }>("/admin/settings", {
        method: "PATCH", body: JSON.stringify({ ...patch, reason }),
      }),
    getV2AuditLog: (params: { limit?: number; offset?: number; action?: string; target_user_id?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.limit) q.set("limit", String(params.limit));
      if (params.offset) q.set("offset", String(params.offset));
      if (params.action) q.set("action", params.action);
      if (params.target_user_id) q.set("target_user_id", params.target_user_id);
      const suffix = q.toString();
      return request<{ logs: MambaAdminAuditEntry[]; total: number; limit: number; offset: number }>(
        `/admin/audit${suffix ? `?${suffix}` : ""}`,
      );
    },
    settleDueTrades: (reason: string, limit = 200) =>
      request<{ settled: number; held: number; skipped: number; checked: number; trades: MambaTradeRecord[] }>(
        "/admin/settle", { method: "POST", body: JSON.stringify({ reason, limit }) },
      ),
  },
};

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `mamba-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
