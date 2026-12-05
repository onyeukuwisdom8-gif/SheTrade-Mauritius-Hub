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
import type { MambaPackage, MambaSubscription, MambaTrade, MambaAnnualRequest, MambaTradeRecord, MambaAdminAuditEntry, MambaRobotSettings } from "@/lib/mamba-api";
import { formatMoney } from "@/lib/money";
import type { ToastType } from "@/components/Toast";

type AdminMambaView = "overview" | "subscribers" | "trades" | "annual" | "packages" | "controls" | "audit";

interface AdminSubscription extends MambaSubscription {
  full_name: string | null;
  email: string | null;
  username: string | null;
  account_balance: number;
  mamba_balance: number;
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

  const [annualRequests, setAnnualRequests] = useState<Array<MambaAnnualRequest & { full_name: string | null; email: string | null }>>([]);
  const [annualPrices, setAnnualPrices] = useState<Record<string, string>>({});
  const [annualNotes, setAnnualNotes] = useState<Record<string, string>>({});
  const [packages, setPackages] = useState<MambaPackage[]>([]);

  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [configBusy, setConfigBusy] = useState(false);

  // ---- MAMBA ROBOT v2 admin state ----
  // Robot trade records monitor (replaces the v1 trade list in the Trades view)
  const [tradeRecords, setTradeRecords] = useState<MambaTradeRecord[]>([]);
  const [tradeRecordsTotal, setTradeRecordsTotal] = useState(0);
  const [tradeRecordsPage, setTradeRecordsPage] = useState(0);
  const [tradeRecordsStatus, setTradeRecordsStatus] = useState("");
  const [tradeRecordsUser, setTradeRecordsUser] = useState("");
  const [tradeRecordsSymbol, setTradeRecordsSymbol] = useState("");
  // Robot settings (subscriptions on/off, pause all trading)
  const [settings, setSettings] = useState<MambaRobotSettings | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);
  // v2 audit log
  const [v2Audit, setV2Audit] = useState<MambaAdminAuditEntry[]>([]);
  const [v2AuditTotal, setV2AuditTotal] = useState(0);
  const [v2AuditPage, setV2AuditPage] = useState(0);
  const [v2AuditAction, setV2AuditAction] = useState("");
  const [v2AuditTarget, setV2AuditTarget] = useState("");
  // Settle due trades
  const [settleReason, setSettleReason] = useState("Scheduled settlement sweep");
  const [settleBusy, setSettleBusy] = useState(false);
  const [settleResult, setSettleResult] = useState<string | null>(null);
  // Target window: one subscriber's open trades
  const [targetUserId, setTargetUserId] = useState<string | null>(null);
  const [targetData, setTargetData] = useState<{
    subscription: MambaSubscription;
    user: { id: string; full_name: string | null; email: string | null } | null;
    runs_active: boolean;
    flow_direction: string | null;
    open_trades: MambaTradeRecord[];
    can_open_today: boolean;
  } | null>(null);
  const [targetLoading, setTargetLoading] = useState(false);
  const [targetInputs, setTargetInputs] = useState<Record<string, { price: string; reason: string }>>({});
  const [targetBusy, setTargetBusy] = useState(false);
  const [openTodayReason, setOpenTodayReason] = useState("");
  const [runsError, setRunsError] = useState<string | null>(null);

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

  const loadTradeRecords = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getTradeRecords({
        limit: PAGE_SIZE,
        offset: tradeRecordsPage * PAGE_SIZE,
        status: tradeRecordsStatus || undefined,
        user_id: tradeRecordsUser.trim() || undefined,
        symbol: tradeRecordsSymbol.trim() || undefined,
      });
      setTradeRecords(r.trades);
      setTradeRecordsTotal(r.total);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load robot trade records.");
    }
  }, [tradeRecordsPage, tradeRecordsStatus, tradeRecordsUser, tradeRecordsSymbol, notify]);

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
      const r = await mambaApi.admin.getV2AuditLog({
        limit: PAGE_SIZE,
        offset: v2AuditPage * PAGE_SIZE,
        action: v2AuditAction.trim() || undefined,
        target_user_id: v2AuditTarget.trim() || undefined,
      });
      setV2Audit(r.logs);
      setV2AuditTotal(r.total);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load audit log.");
    }
  }, [v2AuditPage, v2AuditAction, v2AuditTarget, notify]);

  const loadSettings = useCallback(async () => {
    try {
      const r = await mambaApi.admin.getSettings();
      setSettings(r.settings);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load Mamba robot settings.");
    }
  }, [notify]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    await Promise.all([loadOverview(), loadSubscriptions(), loadTradeRecords(), loadAnnual(), loadPackages(), loadConfig(), loadAudit(), loadSettings()]);
    setLoading(false);
  }, [loadOverview, loadSubscriptions, loadTradeRecords, loadAnnual, loadPackages, loadConfig, loadAudit, loadSettings]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Reload list views when their paging/filter changes.
  useEffect(() => { void loadSubscriptions(); }, [loadSubscriptions]);
  useEffect(() => { void loadTradeRecords(); }, [loadTradeRecords]);
  useEffect(() => { void loadAudit(); }, [loadAudit]);

  // Prefill each pending annual request's approved price with 12× the monthly package price.
  useEffect(() => {
    setAnnualPrices((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const r of annualRequests) {
        if (r.status !== "pending" || next[r.id] !== undefined) continue;
        const pkg = packages.find((p) => p.id === r.package_id);
        if (pkg) {
          next[r.id] = String(pkg.price_usd * 12);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [annualRequests, packages]);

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
      if (kind === "approve") {
        const price = Number(annualPrices[id]);
        if (!Number.isFinite(price) || price <= 0) {
          notify("error", "Enter the approved price (USD) before approving — the backend charges this price at activation.");
          return;
        }
        await mambaApi.admin.approveAnnual(id, annualNotes[id]?.trim() ?? "", price);
      }
      if (kind === "decline") await mambaApi.admin.declineAnnual(id, annualNotes[id]?.trim() ?? "");
      if (kind === "activate") await mambaApi.admin.activateAnnual(id);
      notify("success", `Annual request ${kind}d.`);
      await loadAnnual();
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : `Unable to ${kind} the request.`);
    }
  };

  // ---- MAMBA ROBOT v2: runs + targets ----
  const requireRunsReason = (): string | null => {
    const reason = actionReason.trim();
    if (reason.length < 3) {
      setRunsError("A reason of at least 3 characters is required for this action.");
      return null;
    }
    setRunsError(null);
    return reason;
  };

  const runSetRuns = async (subId: string, direction: "increase" | "decrease") => {
    const reason = requireRunsReason();
    if (!reason) return;
    setActionBusy(true);
    try {
      const result = await mambaApi.admin.setRuns(subId, direction, reason);
      notify("success", result.already_active ? "Runs were already active for this subscription." : `Trade runs activated (${direction === "increase" ? "BUY" : "SELL"}).`);
      setActionReason("");
      if (selectedUserId) await openUserProfile(selectedUserId);
      await loadSubscriptions();
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to activate runs.");
    } finally {
      setActionBusy(false);
    }
  };

  const runStopRuns = async (subId: string) => {
    const reason = requireRunsReason();
    if (!reason) return;
    if (!window.confirm("Stop this subscription's trade runs? Open trades keep running to their 24h close.")) return;
    setActionBusy(true);
    try {
      const result = await mambaApi.admin.stopRuns(subId, reason);
      notify("success", result.already_stopped ? "Runs were already stopped." : "Trade runs stopped.");
      setActionReason("");
      if (selectedUserId) await openUserProfile(selectedUserId);
      await loadSubscriptions();
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to stop runs.");
    } finally {
      setActionBusy(false);
    }
  };

  const openTargetWindow = async (userId: string) => {
    setTargetUserId(userId);
    setTargetData(null);
    setTargetLoading(true);
    try {
      const data = await mambaApi.admin.getOpenTrades(userId);
      setTargetData(data);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load open trades.");
      setTargetUserId(null);
    } finally {
      setTargetLoading(false);
    }
  };

  const runOpenTodayTrades = async () => {
    if (!targetUserId) return;
    const reason = openTodayReason.trim();
    if (reason.length < 3) {
      notify("error", "A reason of at least 3 characters is required to open today's trades.");
      return;
    }
    setTargetBusy(true);
    try {
      const result = await mambaApi.admin.openTodayTrades(targetUserId, reason);
      notify("success", result.already_open ? "Today's trades are already open." : `Opened ${result.opened.length} trade${result.opened.length === 1 ? "" : "s"} for today.`);
      await openTargetWindow(targetUserId);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to open today's trades.");
    } finally {
      setTargetBusy(false);
    }
  };

  const runSetTradeTarget = async (trade: MambaTradeRecord) => {
    const input = targetInputs[trade.id] ?? { price: "", reason: "" };
    const price = Number(input.price);
    if (!Number.isFinite(price) || price <= 0) {
      notify("error", "Enter a target price greater than zero.");
      return;
    }
    if (input.reason.trim().length < 3) {
      notify("error", "A reason of at least 3 characters is required to set a target.");
      return;
    }
    setTargetBusy(true);
    try {
      await mambaApi.admin.setTradeTarget(trade.id, price, input.reason.trim());
      notify("success", `Target ${price} saved for ${trade.provider_trade_id}. The trade now reads live.`);
      if (targetUserId) await openTargetWindow(targetUserId);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to save the target.");
    } finally {
      setTargetBusy(false);
    }
  };

  // ---- MAMBA ROBOT v2: settings + settle ----
  const updateRobotSettings = async (patch: Partial<Omit<MambaRobotSettings, "id">>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setSettingsBusy(true);
    try {
      const result = await mambaApi.admin.updateSettings(patch, "Company changed robot settings from the Controls view.");
      setSettings(result.settings);
      notify("success", "Mamba robot settings updated.");
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to update settings.");
    } finally {
      setSettingsBusy(false);
    }
  };

  const runSettleDueTrades = async () => {
    const reason = settleReason.trim() || "Scheduled settlement sweep";
    if (reason.length < 3) {
      notify("error", "A reason of at least 3 characters is required for settlement.");
      return;
    }
    setSettleBusy(true);
    setSettleResult(null);
    try {
      const result = await mambaApi.admin.settleDueTrades(reason);
      setSettleResult(`Settled ${result.settled} · held ${result.held} · skipped ${result.skipped} (checked ${result.checked}).`);
      notify("success", `Settlement sweep done: ${result.settled} settled, ${result.held} held, ${result.skipped} skipped.`);
      await loadTradeRecords();
      await loadOverview();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to settle due trades.");
    } finally {
      setSettleBusy(false);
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
        <Loader2 className="h-5 w-5 animate-spin" /> Loading Mamba Robot company panel…
      </div>
    );
  }
  if (error && !overview) {
    return (
      <div className="rounded-2xl border border-bear/30 bg-bear/5 p-6 text-center">
        <p className="font-bold text-ink">Mamba Robot company panel is unavailable</p>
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
              Execution: <span className="font-bold text-emerald-400">Live — subscriber trades open at once on real market prices</span> · external execution provider not connected.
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
          <Stat label="Robot trade records today" value={String(o.trade_records_today ?? 0)} accent="#16C784" />
          <Stat label="Robot trade records total" value={String(o.trade_records_total ?? 0)} />
          <Stat label="Open robot trade records" value={String(o.open_trade_records ?? 0)} accent="#D4A843" />
          <Stat label="Execution status" value={o.execution_configured ? String(o.execution_provider ?? "Configured") : "Awaiting live execution configuration"} accent="#D4A843" />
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
                <p className="text-sm text-ink-soft/60">Mamba balance: <span className="font-bold text-ink">{formatMoney(Number(userProfile.mamba_balance ?? 0))}</span></p>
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
                  <p className="mt-1 text-xs text-ink-soft/55">
                    Trade runs: <span className="font-bold text-ink">{sub.runs_active ? `ACTIVE (${sub.flow_direction === "decrease" ? "SELL" : "BUY"})` : "not activated"}</span>
                    {sub.term ? ` · Term: ${sub.term}` : ""}
                    {sub.charged_amount !== undefined && sub.charged_amount !== null ? ` · Charged: ${formatMoney(sub.charged_amount)}` : ""}
                  </p>
                  {runsError && (
                    <p className="mt-2 rounded-lg border border-bear/30 bg-bear/5 px-3 py-2 text-xs font-bold text-bear">{runsError}</p>
                  )}
                  <div className="mt-3">
                    <input
                      value={actionReason}
                      onChange={(e) => setActionReason(e.target.value)}
                      placeholder="Reason (recorded in the audit log)…"
                      className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
                    />
                  </div>
                  {/* MAMBA ROBOT v2: runs + target actions (reason ≥ 3 chars, required) */}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      disabled={actionBusy}
                      onClick={() => void runSetRuns(sub.id, "increase")}
                      className="rounded-lg bg-bull/15 px-3 py-2 text-xs font-bold text-bull disabled:opacity-40"
                    >
                      Activate runs — Increase (BUY)
                    </button>
                    <button
                      disabled={actionBusy}
                      onClick={() => void runSetRuns(sub.id, "decrease")}
                      className="rounded-lg bg-bull/15 px-3 py-2 text-xs font-bold text-bull disabled:opacity-40"
                    >
                      Activate runs — Decrease (SELL)
                    </button>
                    <button
                      disabled={actionBusy}
                      onClick={() => void runStopRuns(sub.id)}
                      className="rounded-lg bg-bear/15 px-3 py-2 text-xs font-bold text-bear disabled:opacity-40"
                    >
                      Stop runs
                    </button>
                    <button
                      disabled={actionBusy}
                      onClick={() => void openTargetWindow(sub.user_id ?? "")}
                      className="rounded-lg bg-gold-300 px-3 py-2 text-xs font-bold text-navy-950 disabled:opacity-40"
                    >
                      Target
                    </button>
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
              {/* ---- MAMBA ROBOT v2: Target window (one subscriber's open trades) ---- */}
              {targetUserId && (
                <div className="rounded-xl border border-gold-500/30 bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">
                      Target window — {targetData?.user?.full_name ?? targetData?.user?.email ?? targetUserId}
                    </p>
                    <button onClick={() => { setTargetUserId(null); setTargetData(null); }} className="text-xs font-bold text-ink-soft/60 underline">Close</button>
                  </div>
                  {targetLoading || !targetData ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft/60"><Loader2 className="h-4 w-4 animate-spin" /> Loading open trades…</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <p className="text-xs text-ink-soft/60">
                        {targetData.subscription.package_name} · Runs: <span className="font-bold text-ink">{targetData.runs_active ? `ACTIVE (${targetData.flow_direction === "decrease" ? "SELL" : "BUY"})` : "not active"}</span>
                      </p>
                      {targetData.runs_active && targetData.open_trades.length === 0 && (
                        <div className="rounded-lg border border-border bg-surface-2 p-3">
                          <p className="text-sm text-ink-soft/70">Runs are active but no trades are open yet today.</p>
                          <input
                            value={openTodayReason}
                            onChange={(e) => setOpenTodayReason(e.target.value)}
                            placeholder="Reason (≥ 3 characters)…"
                            className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
                          />
                          <button
                            disabled={targetBusy}
                            onClick={() => void runOpenTodayTrades()}
                            className="mt-2 rounded-lg bg-gold-300 px-4 py-2 text-xs font-bold text-navy-950 disabled:opacity-40"
                          >
                            {targetBusy ? "Opening…" : "Open today's trades"}
                          </button>
                        </div>
                      )}
                      {targetData.open_trades.map((t) => {
                        const input = targetInputs[t.id] ?? { price: t.target_price !== null ? String(t.target_price) : "", reason: "" };
                        const liveResult = t.live_result;
                        return (
                          <div key={t.id} className="rounded-lg border border-border bg-surface-2 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-bold text-ink">{t.asset_name} · {t.asset_symbol} <span className="font-mono text-xs text-ink-soft/50">{t.provider_trade_id}</span></p>
                              <span className={`text-xs font-black ${t.direction === "SELL" ? "text-bear" : "text-bull"}`}>{t.direction}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft/70">
                              <span>{t.asset_category}</span>
                              <span>Stake: <span className="font-bold text-ink">{formatMoney(t.stake_amount)}</span></span>
                              <span>Opened at: <span className="font-bold text-ink">{t.opening_price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</span></span>
                              <span>Live now: <span className="font-bold text-ink">{t.live_price !== null ? t.live_price.toLocaleString("en-US", { maximumFractionDigits: 5 }) : "Price unavailable"}</span></span>
                              {liveResult !== null && (
                                <span className="font-bold" style={{ color: liveResult >= 0 ? "#16C784" : "#F6465D" }}>
                                  {liveResult >= 0 ? "+" : ""}{formatMoney(liveResult)} live
                                </span>
                              )}
                              {!t.reading_live && <span>{t.live_reading_note ?? "Live reading starts once the target is set."}</span>}
                            </div>
                            {t.target_price !== null && (
                              <p className="mt-1 text-xs text-ink-soft/60">Current target: <span className="font-bold text-ink">{t.target_price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</span>{t.target_reason ? ` · ${t.target_reason}` : ""}</p>
                            )}
                            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={input.price}
                                onChange={(e) => setTargetInputs((prev) => ({ ...prev, [t.id]: { ...input, price: e.target.value } }))}
                                placeholder="Target price"
                                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
                              />
                              <input
                                value={input.reason}
                                onChange={(e) => setTargetInputs((prev) => ({ ...prev, [t.id]: { ...input, reason: e.target.value } }))}
                                placeholder="Reason (≥ 3 characters)…"
                                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
                              />
                              <button
                                disabled={targetBusy}
                                onClick={() => void runSetTradeTarget(t)}
                                className="rounded-lg bg-bull/15 px-4 py-2 text-xs font-bold text-bull disabled:opacity-40"
                              >
                                Save target
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {targetData.open_trades.length === 0 && !targetData.runs_active && (
                        <p className="text-sm text-ink-soft/50">No open trades — activate the trade runs first.</p>
                      )}
                    </div>
                  )}
                </div>
              )}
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
            <select value={tradeRecordsStatus} onChange={(e) => { setTradeRecordsStatus(e.target.value); setTradeRecordsPage(0); }} className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink">
              <option value="">All statuses</option>
              <option value="EXECUTING">Open (executing)</option>
              <option value="SETTLED">Settled</option>
              <option value="HELD">Held</option>
            </select>
            <input
              value={tradeRecordsUser}
              onChange={(e) => { setTradeRecordsUser(e.target.value); setTradeRecordsPage(0); }}
              placeholder="Filter by user ID…"
              className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink"
            />
            <input
              value={tradeRecordsSymbol}
              onChange={(e) => { setTradeRecordsSymbol(e.target.value); setTradeRecordsPage(0); }}
              placeholder="Filter by asset (e.g. EURUSD)…"
              className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink"
            />
            <a
              href={mambaApi.admin.exportTradeRecordsUrl(tradeRecordsStatus)}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-xs font-bold text-ink"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
            <span className="text-xs text-ink-soft/50">{tradeRecordsTotal} robot trades</span>
          </div>
          {/* Settle due trades */}
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
            <input
              value={settleReason}
              onChange={(e) => setSettleReason(e.target.value)}
              placeholder="Settlement reason (≥ 3 characters)…"
              className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
            />
            <button
              disabled={settleBusy}
              onClick={() => void runSettleDueTrades()}
              className="rounded-lg bg-gold-300 px-4 py-2 text-xs font-bold text-navy-950 disabled:opacity-40"
            >
              {settleBusy ? "Settling…" : "Settle due trades"}
            </button>
            {settleResult && <span className="text-xs font-bold text-bull">{settleResult}</span>}
          </div>
          <p className="mt-3 rounded-lg border border-gold-500/25 bg-gold-500/5 p-3 text-xs leading-5 text-ink-soft/70">
            Trades stay <span className="font-bold text-gold-300">pending / awaiting live execution configuration</span> until a real
            execution provider is connected. Admins cannot change market prices, falsify results, or convert losing
            trades into winning trades — opening/closing prices and results are set only by the execution provider.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-ink-soft/50">
                  <th className="pb-2 pr-3">Reference</th>
                  <th className="pb-2 pr-3">User</th>
                  <th className="pb-2 pr-3">Asset</th>
                  <th className="pb-2 pr-3">Direction</th>
                  <th className="pb-2 pr-3">Stake</th>
                  <th className="pb-2 pr-3">Opened</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2">Result</th>
                </tr>
              </thead>
              <tbody>
                {tradeRecords.map((t) => (
                  <tr key={t.id} className="border-t border-border">
                    <td className="py-3 pr-3 font-mono text-xs font-bold text-ink">{t.provider_trade_id}</td>
                    <td className="py-3 pr-3 font-mono text-xs text-ink-soft/60">{String(t.user_id ?? "").slice(0, 12)}…</td>
                    <td className="py-3 pr-3 font-bold text-ink">{t.asset_name}<span className="block text-xs font-normal text-ink-soft/50">{t.asset_symbol} · {t.asset_category}</span></td>
                    <td className={`py-3 pr-3 font-bold ${t.direction === "SELL" ? "text-bear" : "text-bull"}`}>{t.direction}</td>
                    <td className="py-3 pr-3 text-ink">{formatMoney(t.stake_amount)}</td>
                    <td className="py-3 pr-3 text-ink-soft/70">{new Date(t.opened_at).toLocaleString()}</td>
                    <td className="py-3 pr-3">{statusPill(t.status)}</td>
                    <td className="py-3 font-bold" style={{ color: t.result_amount === null ? undefined : t.result_amount >= 0 ? "#16C784" : "#F6465D" }}>
                      {t.result_amount === null ? "—" : `${t.result_amount >= 0 ? "+" : ""}${formatMoney(t.result_amount)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {tradeRecords.length === 0 && <p className="py-8 text-center text-sm text-ink-soft/50">No robot trade records match this filter.</p>}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button disabled={tradeRecordsPage === 0} onClick={() => setTradeRecordsPage((p) => Math.max(0, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
            <span className="text-xs text-ink-soft/50">Page {tradeRecordsPage + 1} · {tradeRecordsTotal} total</span>
            <button disabled={(tradeRecordsPage + 1) * PAGE_SIZE >= tradeRecordsTotal} onClick={() => setTradeRecordsPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}

      {view === "annual" && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <p className="text-sm text-ink-soft/60">
            Annual plans default to 12 × the monthly price. Approve a request at the price you set — the backend
            charges exactly that price at activation — then activate it to start a 365-day subscription. Declined
            requests cannot be activated.
          </p>
          <div className="mt-4 space-y-3">
            {annualRequests.length === 0 && <p className="py-6 text-center text-sm text-ink-soft/50">No annual requests.</p>}
            {annualRequests.map((r) => (
              <div key={r.id} className="rounded-xl border border-border bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-ink">{r.full_name ?? r.email ?? r.user_id} — {r.package_name}</p>
                    <p className="text-xs text-ink-soft/55">
                      Requested {new Date(r.requested_at).toLocaleDateString()}
                      {r.review_note ? ` · Note: ${r.review_note}` : ""}
                      {r.activated_subscription_id ? " · Activated" : ""}
                      {r.approved_price_usd !== undefined && r.approved_price_usd !== null ? ` · Approved price: ${formatMoney(r.approved_price_usd)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {statusPill(r.status)}
                    {r.status === "approved" && !r.activated_subscription_id && (
                      <button onClick={() => void annualAction(r.id, "activate")} className="rounded-lg bg-gold-300 px-3 py-2 text-xs font-bold text-navy-950">Activate & charge wallet</button>
                    )}
                  </div>
                </div>
                {r.status === "pending" && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-[180px_1fr_auto_auto]">
                    <label className="block">
                      <span className="text-xs font-bold text-ink-soft/60">Approved price (USD)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={annualPrices[r.id] ?? ""}
                        onChange={(e) => setAnnualPrices((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="12× monthly"
                        className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-bold text-ink-soft/60">Note</span>
                      <input
                        value={annualNotes[r.id] ?? ""}
                        onChange={(e) => setAnnualNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="Note for the user (optional)…"
                        className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
                      />
                    </label>
                    <button onClick={() => void annualAction(r.id, "approve")} className="self-end rounded-lg bg-bull/15 px-4 py-2 text-xs font-bold text-bull">Approve at this price</button>
                    <button onClick={() => void annualAction(r.id, "decline")} className="self-end rounded-lg bg-bear/15 px-4 py-2 text-xs font-bold text-bear">Decline</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {view === "packages" && (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft/60">
              {packages.length} packages. The catalogue is read-only — packages cannot be created, edited, archived,
              or restored from the company panel. Subscriptions snapshot package details at purchase time.
            </p>
            <span className="rounded-full bg-gold-500/15 px-3 py-1 text-xs font-bold text-gold-300">READ-ONLY</span>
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
                  <th className="pb-2">Sold</th>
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
                    <td className="py-3 text-ink">{p.subscription_count ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "controls" && (
        <div className="space-y-4">
          {/* MAMBA ROBOT v2: robot settings — each change asks for confirmation */}
          <div className="rounded-2xl border border-border bg-surface-2 p-4 sm:p-5">
            <p className="font-bold text-ink">Robot settings (v2)</p>
            <p className="mt-1 text-sm text-ink-soft/60">
              These control the v2 subscription and trading flow. Every change is confirmed before it is applied and
              recorded in the audit log.
            </p>
            {settings ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-4">
                  <div>
                    <p className="font-bold text-ink">New subscriptions</p>
                    <p className="mt-1 text-xs text-ink-soft/60">When off, nobody can subscribe to a Mamba package.</p>
                    <p className="mt-1 text-xs font-bold" style={{ color: settings.subscriptions_enabled ? "#16C784" : "#F6465D" }}>
                      {settings.subscriptions_enabled ? "ON" : "OFF"}
                    </p>
                  </div>
                  <button
                    disabled={settingsBusy}
                    onClick={() => void updateRobotSettings(
                      { subscriptions_enabled: !settings.subscriptions_enabled },
                      settings.subscriptions_enabled
                        ? "Turn OFF new Mamba subscriptions? Nobody will be able to buy a Mamba package until you turn them back on."
                        : "Turn ON new Mamba subscriptions? Users will be able to buy Mamba packages again.",
                    )}
                    className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink disabled:opacity-40"
                  >
                    {settings.subscriptions_enabled ? "Turn off" : "Turn on"}
                  </button>
                </div>
                <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-4">
                  <div>
                    <p className="font-bold text-ink">Pause all Mamba trading</p>
                    <p className="mt-1 text-xs text-ink-soft/60">Pauses robot trading for every subscriber.</p>
                    <p className="mt-1 text-xs font-bold" style={{ color: settings.globally_paused ? "#F6465D" : "#16C784" }}>
                      {settings.globally_paused ? "PAUSED" : "RUNNING"}
                    </p>
                  </div>
                  <button
                    disabled={settingsBusy}
                    onClick={() => void updateRobotSettings(
                      { globally_paused: !settings.globally_paused },
                      settings.globally_paused
                        ? "Resume all Mamba trading? Robot trading will run again for every subscriber with active runs."
                        : "PAUSE all Mamba trading? Robot trading stops for every subscriber until you resume it.",
                    )}
                    className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-ink disabled:opacity-40"
                  >
                    {settings.globally_paused ? "Resume trading" : "Pause trading"}
                  </button>
                </div>
                <div className="rounded-xl border border-border bg-surface p-4 text-sm">
                  <p className="font-bold text-ink">Live execution</p>
                  <p className="mt-1 text-xs text-ink-soft/60">
                    Execution enabled: <span className="font-bold text-ink">{settings.execution_enabled ? "Yes" : "No"}</span>
                    {" · "}Provider: <span className="font-bold text-gold-300">{settings.execution_provider_name || "none (not configured)"}</span>
                  </p>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-ink-soft/50">Robot settings could not be loaded.</p>
            )}
          </div>
          <div className="rounded-2xl border border-bear/30 bg-bear/5 p-4 sm:p-5">
            <p className="flex items-center gap-2 font-bold text-ink"><ShieldAlert className="h-5 w-5 text-bear" /> Global Mamba controls</p>
            <p className="mt-1 text-sm text-ink-soft/60">Every change here is written to the immutable audit log with your company identity, timestamp, and reason. Emergency actions ask for confirmation.</p>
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
            Immutable record of every Mamba company intervention — company, action, target user, timestamp, and reason.
            Entries cannot be edited or deleted from the company panel.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input
              value={v2AuditAction}
              onChange={(e) => { setV2AuditAction(e.target.value); setV2AuditPage(0); }}
              placeholder="Filter by action (e.g. mamba_runs_activate)…"
              className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink"
            />
            <input
              value={v2AuditTarget}
              onChange={(e) => { setV2AuditTarget(e.target.value); setV2AuditPage(0); }}
              placeholder="Filter by target user ID…"
              className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink"
            />
            <span className="text-xs text-ink-soft/50">{v2AuditTotal} entries</span>
          </div>
          <div className="mt-4 space-y-2">
            {v2Audit.length === 0 && <p className="py-6 text-center text-sm text-ink-soft/50">No audit entries match this filter.</p>}
            {v2Audit.map((log) => (
              <div key={log.id} className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-ink">{log.action}</p>
                  <p className="text-xs text-ink-soft/50">{new Date(log.created_at).toLocaleString()}</p>
                </div>
                <p className="mt-0.5 text-xs text-ink-soft/60">
                  Company: {log.admin_email ?? log.admin_id} · Target user: {log.target_user_id ?? "—"}
                  {log.reason ? ` · Reason: ${log.reason}` : ""}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button disabled={v2AuditPage === 0} onClick={() => setV2AuditPage((p) => Math.max(0, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
            <span className="text-xs text-ink-soft/50">Page {v2AuditPage + 1} · {v2AuditTotal} entries</span>
            <button disabled={(v2AuditPage + 1) * PAGE_SIZE >= v2AuditTotal} onClick={() => setV2AuditPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
