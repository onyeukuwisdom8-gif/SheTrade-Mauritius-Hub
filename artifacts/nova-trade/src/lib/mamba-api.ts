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
  placeTrade: (args: { symbol: string; direction: "long" | "short"; duration_minutes: number }) =>
    request<{
      trade: MambaTrade;
      execution_configured: boolean;
      execution_label: string;
      execution_note?: string;
      allowance: { used: number; limit: number; remaining: number; reset_at: string } | null;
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
      return request<{ subscriptions: Array<MambaSubscription & { full_name: string | null; email: string | null; username: string | null; account_balance: number; trades_used_today: number; trades_limit_today: number; total_trades: number }>; total: number; limit: number; offset: number }>(
        `/admin/subscriptions${suffix ? `?${suffix}` : ""}`,
      );
    },
    getUserProfile: (userId: string) =>
      request<{
        profile: Record<string, unknown>; account_balance: number;
        subscriptions: MambaSubscription[]; trades: MambaTrade[];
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
    approveAnnual: (id: string, note = "") =>
      request<{ request: MambaAnnualRequest; note: string }>(`/admin/annual-requests/${encodeURIComponent(id)}/approve`, {
        method: "POST", body: JSON.stringify({ note }),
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
  },
};

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `mamba-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
