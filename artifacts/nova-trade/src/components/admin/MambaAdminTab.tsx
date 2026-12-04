import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Users,
  Activity,
  DollarSign,
  AlertTriangle,
  Search,
  RefreshCw,
  ShieldAlert,
  Pause,
  Play,
  Ban,
  Download,
  ChevronLeft,
  ChevronRight,
  Loader2,
  CheckCircle2,
  XCircle,
  Package,
  ScrollText,
  Settings2,
} from "lucide-react";
import { mambaApi, MambaApiError } from "@/lib/mamba-api";
import type { MambaPackage, MambaSubscription, MambaTrade, MambaAnnualRequest } from "@/lib/mamba-api";
import { formatMoney } from "@/lib/money";
import type { ToastType } from "@/components/Toast";

type AdminMambaView = "overview" | "subscribers" | "trades" | "annual" | "packages" | "controls" | "audit";

interface AdminSubscription extends MambaSubscription {
  full_name: string | null;
  email: string | null;
  username: string | null;
  account_balance: number;
  trades_used_today: number;
  trades_limit_today: number;
  total_trades: number;
}

interface Props {
  notify: (type: ToastType, message: string) => void;
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2 p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft/50">{label}</p>
      <p className="mt-1 text-xl font-bold text-ink" style={accent ? { color: accent } : undefined}>{value}</p>
    </div>
  );
}

function statusPill(status: string) {
  const map: Record<string, string> = {
    active: "bg-bull/10 text-bull",
    pending: "bg-gold-500/10 text-gold-300",
    expired: "bg-surface-3 text-ink-soft/60",
    suspended: "bg-bear/10 text-bear",
    approved: "bg-bull/10 text-bull",
    declined: "bg-bear/10 text-bear",
    completed: "bg-bull/10 text-bull",
    failed: "bg-bear/10 text-bear",
    cancelled: "bg-surface-3 text-ink-soft/60",
    executing: "bg-bull/10 text-bull",
  };
  const cls = map[status.toLowerCase()] ?? "bg-surface-3 text-ink-soft/60";
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${cls}`}>{status}</span>;
}

const PAGE_SIZE = 25;

export default function MambaAdminTab({ notify }: Props) {
  const [view, setView] = useState<AdminMambaView>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [subscriptions, setSubscriptions] = useState<AdminSubscription[]>([]);
  const [subsTotal, setSubsTotal] = useState(0);
  const [subsPage, setSubsPage] = useState(0);
  const [subsSearch, setSubsSearch] = useState("");
  const [subsStatus, setSubsStatus] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [actionReason, setActionReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const [trades, setTrades] = useState<MambaTrade[]>([]);
  const [tradesTotal, setTradesTotal] = useState(0);
  const [tradesPage, setTradesPage] = useState(0);
  const [tradesStatus, setTradesStatus] = useState("");

  const [annualRequests, setAnnualRequests] = useState<Array<MambaAnnualRequest & { full_name: string | null; email: string | null }>>([]);
  const [packages, setPackages] = useState<MambaPackage[]>([]);
  const [editingPackage, setEditingPackage] = useState<MambaPackage | null>(null);
  const [creatingPackage, setCreatingPackage] = useState(false);
  const [packageForm, setPackageForm] = useState<Record<string, string>>({});
  const [packageSaving, setPackageSaving] = useState(false);

  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [configBusy, setConfigBusy] = useState(false);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(0);

  const loadOverview = useCallback(async () => {
    try {
      const o = await mambaApi.admin.getOverview();
      setOverview(o as unknown as Record<string, unknown>);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load Mamba overview.");
    }
  }, []);

  const loadSubscriptions = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getSubscriptions({
        limit: PAGE_SIZE,
        offset: subsPage * PAGE_SIZE,
        status: subsStatus || undefined,
        search: subsSearch.trim() || undefined,
      });
      setSubscriptions(r.subscriptions);
      setSubsTotal(r.total);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load subscribers.");
    }
  }, [subsPage, subsStatus, subsSearch, notify]);

  const loadTrades = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getTrades({ limit: PAGE_SIZE, offset: tradesPage * PAGE_SIZE, status: tradesStatus || undefined });
      setTrades(r.trades);
      setTradesTotal(r.total);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load trades.");
    }
  }, [tradesPage, tradesStatus, notify]);

  const loadAnnual = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getAnnualRequests();
      setAnnualRequests(r.requests);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load annual requests.");
    }
  }, [notify]);

  const loadPackages = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getPackages();
      setPackages(r.packages);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load packages.");
    }
  }, [notify]);

  const loadConfig = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getConfig();
      setConfig(r.config);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load Mamba config.");
    }
  }, [notify]);

  const loadAudit = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getAuditLog({ limit: PAGE_SIZE, offset: auditPage * PAGE_SIZE });
      setAuditLogs(r.logs);
      setAuditTotal(r.total);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load audit log.");
    }
  }, [auditPage, notify]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    await Promise.all([loadOverview(), loadSubscriptions(), loadTrades(), loadAnnual(), loadPackages(), loadConfig(), loadAudit()]);
    setLoading(false);
  }, [loadOverview, loadSubscriptions, loadTrades, loadAnnual, loadPackages, loadConfig, loadAudit]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Reload list views when their paging/filter changes.
  useEffect(() => { void loadSubscriptions(); }, [loadSubscriptions]);
  useEffect(() => { void loadTrades(); }, [loadTrades]);
  useEffect(() => { void loadAudit(); }, [loadAudit]);

  const openUserProfile = async (userId: string) => {
    setSelectedUserId(userId);
    setProfileLoading(true);
    try {
      const p = await mambaApi.admin.getUserProfile(userId);
      setUserProfile(p);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load user profile.");
      setSelectedUserId(null);
    } finally {
      setProfileLoading(false);
    }
  };

  const runSubscriptionAction = async (subId: string, action: string, extra: Record<string, unknown> = {}) => {
    if ((action === "suspend" || action === "cancel") && !window.confirm(`Are you sure you want to ${action} this subscription? This is recorded in the audit log.`)) {
      return;
    }
    setActionBusy(true);
    try {
      await mambaApi.admin.subscriptionAction(subId, action, { reason: actionReason.trim() || undefined, ...extra });
      notify("success", `Subscription ${action} completed.`);
      setActionReason("");
      await openUserProfile(selectedUserId!);
      await loadSubscriptions();
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed.");
    } finally {
      setActionBusy(false);
    }
  };

  const setConfigValue = async (key: string, value: unknown) => {
    if (key === "emergency_shutdown" && value === true && !window.confirm("EMERGENCY SHUTDOWN will block ALL Mamba trading immediately. Continue?")) {
      return;
    }
    setConfigBusy(true);
    try {
      await mambaApi.admin.setConfig(key, value);
      setConfig((c) => ({ ...c, [key]: value }));
      notify("success", `Mamba setting updated: ${key}.`);
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to update setting.");
    } finally {
      setConfigBusy(false);
    }
  };

  const annualAction = async (id: string, kind: "approve" | "decline" | "activate") => {
    try {
      if (kind === "approve") await mambaApi.admin.approveAnnual(id);
      if (kind === "decline") await mambaApi.admin.declineAnnual(id);
      if (kind === "activate") await mambaApi.admin.activateAnnual(id);
      notify("success", `Annual request ${kind}d.`);
      await loadAnnual();
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : `Unable to ${kind} the request.`);
    }
  };

  const startEditPackage = (pkg: MambaPackage | null) => {
    setEditingPackage(pkg);
    setCreatingPackage(pkg === null);
    setPackageForm(
      pkg
        ? {
            name: pkg.name,
            price_usd: String(pkg.price_usd),
            trades_per_day: String(pkg.trades_per_day),
            duration_days: String(pkg.duration_days),
            max_daily_volume_usd: String(pkg.max_daily_volume_usd),
            asset_categories: pkg.asset_categories.join(", "),
            strategy_access_level: pkg.strategy_access_level,
            risk_features: pkg.risk_features.join(", "),
            trade_history_days: String(pkg.trade_history_days),
            priority_execution: pkg.priority_execution,
            features: pkg.features.join(", "),
            sort_order: String(pkg.sort_order),
            description: pkg.description ?? "",
          }
        : {
            name: "", price_usd: "", trades_per_day: "", duration_days: "30",
            max_daily_volume_usd: "", asset_categories: "Forex majors",
            strategy_access_level: "starter", risk_features: "Stop-loss protection",
            trade_history_days: "30", priority_execution: "standard",
            features: "Automated trading access", sort_order: "", description: "",
          },
    );
  };

  const savePackage = async () => {
    const split = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);
    const body: Record<string, unknown> = {
      name: packageForm.name,
      price_usd: Number(packageForm.price_usd),
      trades_per_day: Number(packageForm.trades_per_day),
      duration_days: Number(packageForm.duration_days || 30),
      max_daily_volume_usd: Number(packageForm.max_daily_volume_usd || 0),
      asset_categories: split(packageForm.asset_categories),
      strategy_access_level: packageForm.strategy_access_level,
      risk_features: split(packageForm.risk_features),
      trade_history_days: Number(packageForm.trade_history_days || 30),
      priority_execution: packageForm.priority_execution,
      features: split(packageForm.features),
      sort_order: Number(packageForm.sort_order || 0),
      description: packageForm.description,
    };
    setPackageSaving(true);
    try {
      if (creatingPackage) {
        await mambaApi.admin.createPackage(body);
        notify("success", "Package created.");
      } else if (editingPackage) {
        await mambaApi.admin.updatePackage(editingPackage.id, body);
        notify("success", "Package updated. Existing subscriptions are not changed.");
      }
      setEditingPackage(null);
      setCreatingPackage(false);
      await loadPackages();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to save package.");
    } finally {
      setPackageSaving(false);
    }
  };

  const navItems: Array<{ id: AdminMambaView; label: string; icon: typeof Bot }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "subscribers", label: "Subscribers", icon: Users },
    { id: "trades", label: "Trades", icon: Bot },
    { id: "annual", label: "Annual Requests", icon: CheckCircle2 },
    { id: "packages", label: "Packages", icon: Package },
    { id: "controls", label: "Global Controls", icon: Settings2 },
    { id: "audit", label: "Audit Log", icon: ScrollText },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 text-sm text-ink-soft/60">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading Mamba Robot admin…
      </div>
    );
  }
  if (error && !overview) {
    return (
      <div className="rounded-2xl border border-bear/30 bg-bear/5 p-6 text-center">
        <p className="font-bold text-ink">Mamba Robot admin is unavailable</p>
        <p className="mt-1 text-sm text-ink-soft/60">{error}</p>
        <button onClick={() => void loadAll()} className="mt-4 rounded-lg bg-gold-300 px-4 py-2 text-sm font-bold text-navy-950">Retry</button>
      </div>
    );
  }

  const o = (overview ?? {}) as Record<string, number | boolean | string>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: "linear-gradient(135deg, #16C784, #0B5E3F)" }}>
            <Bot className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-ink">Mamba Robot</h2>
            <p className="text-xs text-ink-soft/55">
              Execution: <span className="font-bold text-gold-300">Awaiting live execution configuration</span> — trades are recorded as requests only.
            </p>
          </div>
        </div>
        <button onClick={() => void loadAll()} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink-soft/70">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setView(item.id)}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold ${view === item.id ? "bg-gold-500/15 text-gold-300" : "text-ink-soft/60 hover:bg-surface-3"}`}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
            {item.id === "annual" && Number(o.pending_annual_requests ?? 0) > 0 && (
              <span className="rounded-full bg-bear/15 px-1.5 py-0.5 text-[10px] font-black text-bear">{Number(o.pending_annual_requests)}</span>
            )}
          </button>
        ))}
      </div>

      {view === "overview" && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Total subscribers" value={String(o.total_subscribers ?? 0)} />
          <Stat label="Active subscriptions" value={String(o.active_subscriptions ?? 0)} accent="#16C784" />
          <Stat label="Expired subscriptions" value={String(o.expired_subscriptions ?? 0)} />
          <Stat label="Suspended" value={String(o.suspended_subscriptions ?? 0)} accent="#F6465D" />
          <Stat label="Pending annual requests" value={String(o.pending_annual_requests ?? 0)} accent="#D4A843" />
          <Stat label="Subscription revenue" value={formatMoney(Number(o.total_subscription_revenue_usd ?? 0))} accent="#D4A843" />
          <Stat label="Total trades" value={String(o.total_trades ?? 0)} />
          <Stat label="Active trades" value={String(o.active_trades ?? 0)} />
          <Stat label="Completed trades" value={String(o.completed_trades ?? 0)} />
          <Stat label="Failed trades" value={String(o.failed_trades ?? 0)} accent="#F6465D" />
          <Stat label="Trades today" value={String(o.trades_today ?? 0)} />
          <Stat label="Revenue today" value={formatMoney(Number(o.revenue_today_usd ?? 0))} />
        </div>
      )}

      {view === "subscribers" && !selectedUserId && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/40" />
              <input
                value={subsSearch}
                onChange={(e) => { setSubsSearch(e.target.value); setSubsPage(0); }}
                placeholder="Search name, email, username, or user ID…"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 pl-10 text-sm text-ink"
              />
            </div>
            <select value={subsStatus} onChange={(e) => { setSubsStatus(e.target.value); setSubsPage(0); }} className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink">
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="suspended">Suspended</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <span className="text-xs text-ink-soft/50">{subsTotal} subscriber{subsTotal === 1 ? "" : "s"}</span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-ink-soft/50">
                  <th className="pb-2 pr-3">User</th>
                  <th className="pb-2 pr-3">Package</th>
                  <th className="pb-2 pr-3">Amount</th>
                  <th className="pb-2 pr-3">Activated</th>
                  <th className="pb-2 pr-3">Expires</th>
                  <th className="pb-2 pr-3">Today</th>
                  <th className="pb-2 pr-3">Trades</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((s) => (
                  <tr key={s.id} className="cursor-pointer border-t border-border hover:bg-surface-3/50" onClick={() => void openUserProfile(s.user_id ?? "")}>
                    <td className="py-3 pr-3">
                      <p className="font-bold text-ink">{s.full_name ?? s.username ?? "—"}</p>
                      <p className="text-xs text-ink-soft/50">{s.email ?? s.user_id}</p>
                      <p className="text-xs text-ink-soft/50">Balance: {formatMoney(s.account_balance)}</p>
                    </td>
                    <td className="py-3 pr-3 font-semibold text-ink">{s.package_name}</td>
                    <td className="py-3 pr-3 font-mono text-ink">{formatMoney(s.price_paid_usd)}</td>
                    <td className="py-3 pr-3 text-ink-soft/70">{new Date(s.activated_at).toLocaleDateString()}</td>
                    <td className="py-3 pr-3 text-ink-soft/70">{new Date(s.expires_at).toLocaleDateString()}</td>
                    <td className="py-3 pr-3 font-bold text-ink">{s.trades_used_today} / {s.trades_limit_today}</td>
                    <td className="py-3 pr-3 text-ink">{s.total_trades}</td>
                    <td className="py-3">{statusPill(s.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {subscriptions.length === 0 && <p className="py-8 text-center text-sm text-ink-soft/50">No subscribers match this filter.</p>}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button disabled={subsPage === 0} onClick={() => setSubsPage((p) => Math.max(0, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
            <span className="text-xs text-ink-soft/50">Page {subsPage + 1} · {subsTotal} total</span>
            <button disabled={(subsPage + 1) * PAGE_SIZE >= subsTotal} onClick={() => setSubsPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}

      {view === "subscribers" && selectedUserId && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <button onClick={() => { setSelectedUserId(null); setUserProfile(null); }} className="inline-flex items-center gap-1 text-sm font-bold text-gold-300">
            <ChevronLeft className="h-4 w-4" /> Back to subscribers
          </button>
          {profileLoading || !userProfile ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft/60"><Loader2 className="h-4 w-4 animate-spin" /> Loading user profile…</p>
          ) : (
            <div className="mt-4 space-y-5">
              <div>
                <p className="text-lg font-bold text-ink">
                  {[userProfile.profile?.first_name, userProfile.profile?.last_name].filter(Boolean).join(" ") || userProfile.profile?.username || "User"}
                </p>
                <p className="text-sm text-ink-soft/60">{String(userProfile.profile?.email ?? "")} · {selectedUserId}</p>
                <p className="text-sm text-ink-soft/60">Wallet balance: <span className="font-bold text-ink">{formatMoney(Number(userProfile.account_balance ?? 0))}</span></p>
              </div>
              {(userProfile.subscriptions as MambaSubscription[]).map((sub) => (
                <div key={sub.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">{sub.package_name} · {formatMoney(sub.price_paid_usd)} {sub.is_annual ? "/ year" : "/ month"}</p>
                    {statusPill(sub.status)}
                  </div>
                  <p className="mt-1 text-xs text-ink-soft/55">
                    {new Date(sub.activated_at).toLocaleDateString()} → {new Date(sub.expires_at).toLocaleDateString()} · {sub.trades_per_day} trades/day
                    {sub.paused_by_admin ? " · ACCESS PAUSED" : ""}
                  </p>
                  <div className="mt-3">
                    <input
                      value={actionReason}
                      onChange={(e) => setActionReason(e.target.value)}
                      placeholder="Reason (recorded in the audit log)…"
                      className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {([
                      ["activate", "Activate"], ["suspend", "Suspend"], ["resume", "Resume"],
                      ["pause_access", "Pause access"], ["reinstate_access", "Reinstate access"], ["cancel", "Cancel"],
                    ] as Array<[string, string]>).map(([action, label]) => (
                      <button
                        key={action}
                        disabled={actionBusy}
                        onClick={() => void runSubscriptionAction(sub.id, action)}
                        className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink hover:bg-surface-3 disabled:opacity-40"
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      disabled={actionBusy}
                      onClick={() => {
                        const days = window.prompt("Extend by how many days?", "30");
                        if (days !== null) void runSubscriptionAction(sub.id, "extend", { days: Number(days) });
                      }}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink hover:bg-surface-3 disabled:opacity-40"
                    >
                      Extend expiry
                    </button>
                    <button
                      disabled={actionBusy}
                      onClick={() => {
                        const pkg = window.prompt("New package ID (e.g. mamba-gold)?", "");
                        if (pkg) void runSubscriptionAction(sub.id, "upgrade", { package_id: pkg.trim() });
                      }}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink hover:bg-surface-3 disabled:opacity-40"
                    >
                      Change package
                    </button>
                    <button
                      disabled={actionBusy}
                      onClick={() => {
                        const n = window.prompt("New daily trade allowance?", String(sub.trades_per_day));
                        if (n !== null) void runSubscriptionAction(sub.id, "adjust_allowance", { trades_per_day: Number(n) });
                      }}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink hover:bg-surface-3 disabled:opacity-40"
                    >
                      Adjust daily allowance
                    </button>
                  </div>
                </div>
              ))}
              <div>
                <p className="mb-2 text-sm font-bold text-ink">Recent Mamba trades ({(userProfile.trades as MambaTrade[]).length})</p>
                {(userProfile.trades as MambaTrade[]).length === 0 ? (
                  <p className="text-sm text-ink-soft/50">No trades recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {(userProfile.trades as MambaTrade[]).slice(0, 10).map((t) => (
                      <div key={t.id} className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 text-sm">
                        <span className="font-mono text-xs font-bold text-ink">{t.reference} · {t.symbol} {t.direction} · {t.duration_minutes}m</span>
                        {statusPill(t.status)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {view === "trades" && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <select value={tradesStatus} onChange={(e) => { setTradesStatus(e.target.value); setTradesPage(0); }} className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink">
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="executing">Executing</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <a
              href={mambaApi.admin.exportTradesUrl(tradesStatus)}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-xs font-bold text-ink"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
            <span className="text-xs text-ink-soft/50">{tradesTotal} trades</span>
          </div>
          <p className="mt-3 rounded-lg border border-gold-500/25 bg-gold-500/5 p-3 text-xs leading-5 text-ink-soft/70">
            Trades stay <span className="font-bold text-gold-300">pending / awaiting live execution configuration</span> until a real
            execution provider is connected. Admins cannot change market prices, falsify results, or convert losing
            trades into winning trades — opening/closing prices and results are set only by the execution provider.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-ink-soft/50">
                  <th className="pb-2 pr-3">Reference</th>
                  <th className="pb-2 pr-3">User</th>
                  <th className="pb-2 pr-3">Asset</th>
                  <th className="pb-2 pr-3">Direction</th>
                  <th className="pb-2 pr-3">Duration</th>
                  <th className="pb-2 pr-3">Placed</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t) => (
                  <tr key={t.id} className="border-t border-border">
                    <td className="py-3 pr-3 font-mono text-xs font-bold text-ink">{t.reference}</td>
                    <td className="py-3 pr-3 font-mono text-xs text-ink-soft/60">{String(t.user_id ?? "").slice(0, 12)}…</td>
                    <td className="py-3 pr-3 font-bold text-ink">{t.symbol}</td>
                    <td className="py-3 pr-3 text-ink">{t.direction}</td>
                    <td className="py-3 pr-3 text-ink">{t.duration_minutes}m</td>
                    <td className="py-3 pr-3 text-ink-soft/70">{new Date(t.placed_at).toLocaleString()}</td>
                    <td className="py-3">{statusPill(t.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {trades.length === 0 && <p className="py-8 text-center text-sm text-ink-soft/50">No trades match this filter.</p>}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button disabled={tradesPage === 0} onClick={() => setTradesPage((p) => Math.max(0, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
            <span className="text-xs text-ink-soft/50">Page {tradesPage + 1} · {tradesTotal} total</span>
            <button disabled={(tradesPage + 1) * PAGE_SIZE >= tradesTotal} onClick={() => setTradesPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}

      {view === "annual" && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <p className="text-sm text-ink-soft/60">
            Annual plans cost 12 × the monthly price. Approve a request first, then activate it — activation charges
            the user's wallet once and starts a 365-day subscription. Declined requests cannot be activated.
          </p>
          <div className="mt-4 space-y-3">
            {annualRequests.length === 0 && <p className="py-6 text-center text-sm text-ink-soft/50">No annual requests.</p>}
            {annualRequests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
                <div>
                  <p className="font-bold text-ink">{r.full_name ?? r.email ?? r.user_id} — {r.package_name}</p>
                  <p className="text-xs text-ink-soft/55">
                    Requested {new Date(r.requested_at).toLocaleDateString()}
                    {r.review_note ? ` · Note: ${r.review_note}` : ""}
                    {r.activated_subscription_id ? " · Activated" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {statusPill(r.status)}
                  {r.status === "pending" && (
                    <>
                      <button onClick={() => void annualAction(r.id, "approve")} className="rounded-lg bg-bull/15 px-3 py-2 text-xs font-bold text-bull">Approve</button>
                      <button onClick={() => void annualAction(r.id, "decline")} className="rounded-lg bg-bear/15 px-3 py-2 text-xs font-bold text-bear">Decline</button>
                    </>
                  )}
                  {r.status === "approved" && !r.activated_subscription_id && (
                    <button onClick={() => void annualAction(r.id, "activate")} className="rounded-lg bg-gold-300 px-3 py-2 text-xs font-bold text-navy-950">Activate & charge wallet</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {view === "packages" && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft/60">
              {packages.length} packages. Edits never change existing subscriptions — subscriptions snapshot package
              details at purchase time.
            </p>
            <button onClick={() => startEditPackage(null)} className="rounded-lg bg-gold-300 px-4 py-2 text-sm font-bold text-navy-950">+ Create package</button>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-ink-soft/50">
                  <th className="pb-2 pr-3">Package</th>
                  <th className="pb-2 pr-3">Price / mo</th>
                  <th className="pb-2 pr-3">Trades / day</th>
                  <th className="pb-2 pr-3">Strategy</th>
                  <th className="pb-2 pr-3">Priority</th>
                  <th className="pb-2 pr-3">Sold</th>
                  <th className="pb-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {packages.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="py-3 pr-3">
                      <p className="font-bold text-ink">{p.name}</p>
                      <p className="text-xs text-ink-soft/50">{p.is_archived ? "Archived" : p.is_active ? "Active" : "Disabled"}</p>
                    </td>
                    <td className="py-3 pr-3 font-mono text-ink">{formatMoney(p.price_usd)}</td>
                    <td className="py-3 pr-3 text-ink">{p.trades_per_day}</td>
                    <td className="py-3 pr-3 text-ink">{p.strategy_access_level}</td>
                    <td className="py-3 pr-3 text-ink">{p.priority_execution}</td>
                    <td className="py-3 pr-3 text-ink">{p.subscription_count ?? 0}</td>
                    <td className="py-3">
                      <div className="flex gap-2">
                        <button onClick={() => startEditPackage(p)} className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-ink">Edit</button>
                        {p.is_archived ? (
                          <button onClick={async () => { await mambaApi.admin.restorePackage(p.id); notify("success", "Package restored."); await loadPackages(); }} className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-ink">Restore</button>
                        ) : (
                          <button onClick={async () => { if (window.confirm(`Archive ${p.name}? It will no longer be sold.`)) { await mambaApi.admin.archivePackage(p.id); notify("success", "Package archived."); await loadPackages(); } }} className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-bear">Archive</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(editingPackage !== null || creatingPackage) && (
            <div className="mt-5 rounded-xl border border-gold-500/30 bg-surface p-4">
              <p className="font-bold text-ink">{creatingPackage ? "Create package" : `Edit ${editingPackage?.name}`}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {([
                  ["name", "Name"], ["price_usd", "Price / month (USD)"], ["trades_per_day", "Trades per day"],
                  ["duration_days", "Duration (days)"], ["max_daily_volume_usd", "Max daily volume (USD)"],
                  ["strategy_access_level", "Strategy access level"], ["priority_execution", "Priority execution (standard/priority/vip)"],
                  ["trade_history_days", "Trade history (days)"], ["sort_order", "Sort order"],
                ] as Array<[string, string]>).map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="text-xs font-bold text-ink-soft/60">{label}</span>
                    <input
                      value={packageForm[key] ?? ""}
                      onChange={(e) => setPackageForm((f) => ({ ...f, [key]: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
                    />
                  </label>
                ))}
                <label className="block sm:col-span-2">
                  <span className="text-xs font-bold text-ink-soft/60">Asset categories (comma-separated)</span>
                  <input value={packageForm.asset_categories ?? ""} onChange={(e) => setPackageForm((f) => ({ ...f, asset_categories: e.target.value }))} className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs font-bold text-ink-soft/60">Risk features (comma-separated)</span>
                  <input value={packageForm.risk_features ?? ""} onChange={(e) => setPackageForm((f) => ({ ...f, risk_features: e.target.value }))} className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs font-bold text-ink-soft/60">Features (comma-separated)</span>
                  <input value={packageForm.features ?? ""} onChange={(e) => setPackageForm((f) => ({ ...f, features: e.target.value }))} className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs font-bold text-ink-soft/60">Description</span>
                  <input value={packageForm.description ?? ""} onChange={(e) => setPackageForm((f) => ({ ...f, description: e.target.value }))} className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink" />
                </label>
              </div>
              <div className="mt-4 flex gap-2">
                <button onClick={() => void savePackage()} disabled={packageSaving} className="rounded-lg bg-gold-300 px-4 py-2 text-sm font-bold text-navy-950 disabled:opacity-50">
                  {packageSaving ? "Saving…" : creatingPackage ? "Create package" : "Save changes"}
                </button>
                <button onClick={() => { setEditingPackage(null); setCreatingPackage(false); }} className="rounded-lg border border-border px-4 py-2 text-sm font-bold text-ink">Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}

      {view === "controls" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-bear/30 bg-bear/5 p-4 sm:p-5">
            <p className="flex items-center gap-2 font-bold text-ink"><ShieldAlert className="h-5 w-5 text-bear" /> Global Mamba controls</p>
            <p className="mt-1 text-sm text-ink-soft/60">Every change here is written to the immutable audit log with your admin identity, timestamp, and reason. Emergency actions ask for confirmation.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {([
                ["global_trading_paused", "Pause all Mamba trading", "Blocks new Mamba trades for everyone.", Pause],
                ["emergency_shutdown", "Emergency shutdown", "Blocks ALL Mamba trading immediately.", Ban],
                ["new_subscriptions_enabled", "Enable new subscriptions", "When off, nobody can buy a Mamba package.", CheckCircle2],
                ["automated_execution_enabled", "Enable automated execution", "Kept off until a live execution provider is connected.", Play],
              ] as Array<[string, string, string, typeof Pause]>).map(([key, label, desc, Icon]) => {
                const on = Boolean(config[key]);
                const isEnableToggle = key === "new_subscriptions_enabled" || key === "automated_execution_enabled";
                const active = isEnableToggle ? on : !on;
                return (
                  <div key={key} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-4">
                    <div>
                      <p className="flex items-center gap-2 font-bold text-ink"><Icon className="h-4 w-4" style={{ color: active ? "#16C784" : "#F6465D" }} />{label}</p>
                      <p className="mt-1 text-xs text-ink-soft/60">{desc}</p>
                      <p className="mt-1 text-xs font-bold" style={{ color: active ? "#16C784" : "#F6465D" }}>{active ? "ON" : "OFF"}</p>
                    </div>
                    <button
                      disabled={configBusy}
                      onClick={() => void setConfigValue(key, !on)}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink disabled:opacity-40"
                    >
                      {isEnableToggle ? (on ? "Disable" : "Enable") : on ? "Resume" : "Pause"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
            <p className="font-bold text-ink">Trading configuration</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-bold text-ink-soft/60">Permitted assets (comma-separated symbols)</span>
                <input
                  defaultValue={Array.isArray(config.permitted_assets) ? (config.permitted_assets as string[]).join(", ") : ""}
                  onBlur={(e) => {
                    const list = e.target.value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
                    if (JSON.stringify(list) !== JSON.stringify(config.permitted_assets)) void setConfigValue("permitted_assets", list);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-ink-soft/60">Allowed durations in minutes (comma-separated)</span>
                <input
                  defaultValue={Array.isArray(config.allowed_durations_minutes) ? (config.allowed_durations_minutes as number[]).join(", ") : ""}
                  onBlur={(e) => {
                    const list = e.target.value.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
                    if (JSON.stringify(list) !== JSON.stringify(config.allowed_durations_minutes)) void setConfigValue("allowed_durations_minutes", list);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-ink-soft/60">Max risk per trade (%)</span>
                <input
                  type="number"
                  defaultValue={String(config.max_risk_per_trade_pct ?? 2)}
                  onBlur={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n !== config.max_risk_per_trade_pct) void setConfigValue("max_risk_per_trade_pct", n);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
                />
              </label>
              <div className="rounded-lg border border-border bg-surface p-3 text-sm">
                <p className="font-bold text-ink">Execution provider</p>
                <p className="text-xs text-ink-soft/60">
                  Current: <span className="font-bold text-gold-300">{String(config.execution_provider ?? "none")} (not configured)</span>.
                  A real provider can only be registered in server code and tested before this changes.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {view === "audit" && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <p className="text-sm text-ink-soft/60">
            Immutable record of every Mamba admin intervention — administrator, action, target, timestamp, and reason.
            Entries cannot be edited or deleted from the admin panel.
          </p>
          <div className="mt-4 space-y-2">
            {auditLogs.length === 0 && <p className="py-6 text-center text-sm text-ink-soft/50">No audit entries yet.</p>}
            {auditLogs.map((log) => (
              <div key={String(log.id)} className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-ink">{String(log.action)}</p>
                  <p className="text-xs text-ink-soft/50">{new Date(String(log.created_at)).toLocaleString()}</p>
                </div>
                <p className="mt-0.5 text-xs text-ink-soft/60">
                  Admin: {String(log.admin_email ?? log.admin_id)} · Target: {String(log.target_user_id ?? log.target_id ?? "—")}
                  {log.reason ? ` · Reason: ${String(log.reason)}` : ""}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button disabled={auditPage === 0} onClick={() => setAuditPage((p) => Math.max(0, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
            <span className="text-xs text-ink-soft/50">Page {auditPage + 1} · {auditTotal} entries</span>
            <button disabled={(auditPage + 1) * PAGE_SIZE >= auditTotal} onClick={() => setAuditPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
