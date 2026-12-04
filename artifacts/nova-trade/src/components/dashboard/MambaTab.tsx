import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Zap,
  Clock3,
  CalendarDays,
  TrendingUp,
  Wallet,
  ShieldCheck,
  AlertTriangle,
  Search,
  ArrowUpRight,
  ArrowDownRight,
  Moon,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Crown,
  Lock,
  ChevronDown,
  Scale,
  Sparkles,
} from "lucide-react";
import { mambaApi, newIdempotencyKey, MambaApiError, MAMBA_EXECUTION_PENDING_LABEL } from "@/lib/mamba-api";
import type { MambaPackage, MambaStatus, MambaTrade } from "@/lib/mamba-api";
import { formatMoney } from "@/lib/money";
import type { DashboardTab } from "@/components/dashboard/DashboardShell";
import type { ToastType } from "@/components/Toast";
import { DashboardErrorState, DashboardLoadingState } from "./DashboardDataState";

type MambaView = "terminal" | "marketplace" | "history" | "subscription";

interface Props {
  notify: (type: ToastType, message: string) => void;
  onNavigate: (tab: DashboardTab) => void;
}

const DARK = {
  bg: "#05070D",
  panel: "#0B0F1A",
  panel2: "#101623",
  border: "#1C2436",
  text: "#F1F5F9",
  dim: "#8B98AD",
  green: "#16C784",
  gold: "#D4A843",
  red: "#F6465D",
};

function daysLeft(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function statusPill(status: string) {
  const map: Record<string, { bg: string; fg: string; label: string }> = {
    pending: { bg: "rgba(212,168,67,0.15)", fg: "#D4A843", label: "Pending" },
    executing: { bg: "rgba(22,199,132,0.15)", fg: "#16C784", label: "Executing" },
    completed: { bg: "rgba(22,199,132,0.15)", fg: "#16C784", label: "Completed" },
    cancelled: { bg: "rgba(139,152,173,0.15)", fg: "#8B98AD", label: "Cancelled" },
    failed: { bg: "rgba(246,70,93,0.15)", fg: "#F6465D", label: "Failed" },
    active: { bg: "rgba(22,199,132,0.15)", fg: "#16C784", label: "Active" },
    expired: { bg: "rgba(139,152,173,0.15)", fg: "#8B98AD", label: "Expired" },
    suspended: { bg: "rgba(246,70,93,0.15)", fg: "#F6465D", label: "Suspended" },
  };
  const s = map[status.toLowerCase()] ?? { bg: "rgba(139,152,173,0.15)", fg: "#8B98AD", label: status };
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: s.bg, color: s.fg }}>
      {s.label}
    </span>
  );
}

export default function MambaTab({ notify, onNavigate }: Props) {
  const [view, setView] = useState<MambaView>("terminal");
  const [status, setStatus] = useState<MambaStatus | null>(null);
  const [packages, setPackages] = useState<MambaPackage[]>([]);
  const [trades, setTrades] = useState<MambaTrade[]>([]);
  const [tradesTotal, setTradesTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Trading terminal state
  const [symbol, setSymbol] = useState("EURUSD");
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [duration, setDuration] = useState(15);
  const [quote, setQuote] = useState<{ price: number | null; asOf: string } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [priceTrail, setPriceTrail] = useState<number[]>([]);
  const [placing, setPlacing] = useState(false);

  // Marketplace state
  const [search, setSearch] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [selectedPackage, setSelectedPackage] = useState<MambaPackage | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [insufficient, setInsufficient] = useState<{ balance: number; price: number; shortfall: number } | null>(null);

  // Annual request state
  const [annualPackageId, setAnnualPackageId] = useState("");
  const [annualSubmitting, setAnnualSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [s, p, t] = await Promise.all([
        mambaApi.getStatus(),
        mambaApi.getPackages(),
        mambaApi.getTrades({ limit: 50 }),
      ]);
      setStatus(s);
      setPackages(p.packages);
      setTrades(t.trades);
      setTradesTotal(t.total);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load Mamba Robot.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadAll();
  }, [loadAll]);

  const assets = useMemo(() => {
    const fromStatus = (status as unknown as { permitted_assets?: string[] } | null)?.permitted_assets;
    return fromStatus && fromStatus.length ? fromStatus : ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "BTCUSD", "ETHUSD"];
  }, [status]);

  const loadQuote = useCallback(async () => {
    setQuoteLoading(true);
    try {
      const q = await mambaApi.getQuote(symbol);
      setQuote({ price: q.price, asOf: q.as_of });
      if (q.price !== null) {
        setPriceTrail((trail) => [...trail.slice(-39), q.price as number]);
      }
    } catch {
      setQuote(null);
    } finally {
      setQuoteLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    setPriceTrail([]);
    void loadQuote();
    const timer = window.setInterval(() => void loadQuote(), 10_000);
    return () => window.clearInterval(timer);
  }, [loadQuote]);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? packages.filter((p) => p.name.toLowerCase().includes(q) || p.asset_categories.some((c) => c.toLowerCase().includes(q)))
      : packages;
    return [...list].sort((a, b) => (sortDir === "asc" ? a.price_usd - b.price_usd : b.price_usd - a.price_usd));
  }, [packages, search, sortDir]);

  const compareList = useMemo(
    () => compareIds.map((id) => packages.find((p) => p.id === id)).filter((p): p is MambaPackage => Boolean(p)),
    [compareIds, packages],
  );

  const toggleCompare = (id: string) => {
    setCompareIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : ids.length >= 3 ? ids : [...ids, id],
    );
  };

  const subscription = status?.subscription ?? null;
  const allowance = status?.allowance ?? null;
  const hasActiveSub = subscription?.status === "active";
  const allowanceExhausted = allowance ? allowance.remaining <= 0 : false;
  const tradingBlocked =
    status?.emergency_shutdown || status?.global_trading_paused || subscription?.paused_by_admin || false;

  const placeTrade = async () => {
    if (!hasActiveSub) {
      notify("error", "Activate a Mamba subscription first.");
      setView("marketplace");
      return;
    }
    setPlacing(true);
    try {
      const result = await mambaApi.placeTrade({ symbol, direction, duration_minutes: duration });
      notify(
        "success",
        `Trade request recorded (${result.trade.reference}). ${result.execution_label}. No position has been opened.`,
      );
      setStatus((s) => (s ? { ...s, allowance: result.allowance ? { ...s.allowance!, ...result.allowance, next_trade_available: result.allowance.remaining > 0 ? "now" : result.allowance.reset_at } : s.allowance, totals: { ...s.totals, total: s.totals.total + 1, pending: s.totals.pending + 1 } } : s));
      const t = await mambaApi.getTrades({ limit: 50 });
      setTrades(t.trades);
      setTradesTotal(t.total);
    } catch (e) {
      if (e instanceof MambaApiError && e.code === "DAILY_LIMIT_REACHED") {
        notify("error", "Daily trade limit reached. Your next allowance becomes available after the daily reset.");
      } else {
        notify("error", e instanceof Error ? e.message : "Unable to place the trade.");
      }
    } finally {
      setPlacing(false);
    }
  };

  const activatePackage = async (pkg: MambaPackage) => {
    setConfirming(true);
    setInsufficient(null);
    try {
      const result = await mambaApi.subscribe(pkg.id, newIdempotencyKey());
      notify("success", `${pkg.name} activated. ${pkg.trades_per_day} Mamba trades per day for 30 days.`);
      setSelectedPackage(null);
      await loadAll();
    } catch (e) {
      if (e instanceof MambaApiError && e.code === "INSUFFICIENT_WALLET_BALANCE" && e.details) {
        setInsufficient({
          balance: Number(e.details.balance ?? 0),
          price: Number(e.details.price ?? pkg.price_usd),
          shortfall: Number(e.details.shortfall ?? 0),
        });
      } else {
        notify("error", e instanceof Error ? e.message : "Unable to activate the subscription.");
      }
    } finally {
      setConfirming(false);
    }
  };

  const submitAnnual = async () => {
    if (!annualPackageId) {
      notify("error", "Choose a package for the annual request.");
      return;
    }
    setAnnualSubmitting(true);
    try {
      const result = await mambaApi.submitAnnualRequest(annualPackageId);
      notify("success", `Annual request submitted for ${result.request.package_name}. Status: pending approval. Annual price: ${formatMoney(result.annual_price_usd)}.`);
      setAnnualPackageId("");
      await loadAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to submit the annual request.");
    } finally {
      setAnnualSubmitting(false);
    }
  };

  const sparkline = useMemo(() => {
    if (priceTrail.length < 2) return null;
    const min = Math.min(...priceTrail);
    const max = Math.max(...priceTrail);
    const span = max - min || 1;
    const points = priceTrail
      .map((v, i) => `${(i / (priceTrail.length - 1)) * 100},${34 - ((v - min) / span) * 30}`)
      .join(" ");
    const up = priceTrail[priceTrail.length - 1] >= priceTrail[0];
    return { points, up };
  }, [priceTrail]);

  if (loading) return <DashboardLoadingState />;
  if (error && !status) {
    return (
      <DashboardErrorState
        message={`Mamba Robot is unavailable: ${error}`}
        onRetry={() => {
          setLoading(true);
          setError(null);
          void loadAll();
        }}
      />
    );
  }

  const remainingDays = daysLeft(subscription?.expires_at);
  const allowancePct = allowance ? Math.round((allowance.used / Math.max(1, allowance.limit)) * 100) : 0;

  return (
    <div className="min-h-full p-4 sm:p-6 lg:p-8" style={{ background: DARK.bg, color: DARK.text }}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: "linear-gradient(135deg, #16C784, #0B5E3F)", boxShadow: "0 0 24px rgba(22,199,132,0.45)" }}>
              <Bot className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight sm:text-3xl">MAMBA ROBOT</h1>
              <p className="text-sm" style={{ color: DARK.dim }}>Activate. Trade. Relax. Let Mamba Handle the Market.</p>
            </div>
          </div>
        </div>
        <button
          onClick={refresh}
          className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold"
          style={{ borderColor: DARK.border, color: DARK.dim, background: DARK.panel }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {/* Execution honesty banner — always visible */}
      <div className="mt-5 flex gap-3 rounded-xl border p-4" style={{ borderColor: "rgba(212,168,67,0.4)", background: "rgba(212,168,67,0.08)" }}>
        <AlertTriangle className="h-5 w-5 shrink-0" style={{ color: DARK.gold }} />
        <div className="text-sm leading-6">
          <p className="font-bold" style={{ color: DARK.gold }}>{MAMBA_EXECUTION_PENDING_LABEL}</p>
          <p style={{ color: DARK.dim }}>
            Live trade execution is not connected yet. Trades you place are recorded as requests and stay pending —
            no market position is opened, and no win, loss, price, or profit is calculated until a live execution
            provider is connected and tested. Subscriptions, wallet payments, allowances, and history below are fully live.
          </p>
        </div>
      </div>

      {/* Global pause / shutdown notice */}
      {tradingBlocked && (
        <div className="mt-4 flex gap-3 rounded-xl border p-4" style={{ borderColor: "rgba(246,70,93,0.4)", background: "rgba(246,70,93,0.08)" }}>
          <Lock className="h-5 w-5 shrink-0" style={{ color: DARK.red }} />
          <p className="text-sm leading-6" style={{ color: DARK.dim }}>
            {status?.emergency_shutdown
              ? "Mamba Robot is under an emergency shutdown. New trades are blocked."
              : status?.global_trading_paused
                ? "Mamba Robot trading is paused by an administrator."
                : "Mamba Robot access is paused for your account. Contact support."}
          </p>
        </div>
      )}

      {/* Status cards */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Subscription</p>
          <div className="mt-2 flex items-center gap-2">
            {subscription ? statusPill(subscription.status) : <span className="text-sm font-bold">No subscription</span>}
          </div>
          <p className="mt-2 text-sm font-semibold">{subscription?.package_name ?? "—"}</p>
          <p className="text-xs" style={{ color: DARK.dim }}>
            {subscription ? `${formatMoney(subscription.price_paid_usd)} / ${subscription.is_annual ? "year" : "month"}` : "Choose a package below"}
          </p>
        </div>
        <div className="rounded-2xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Daily Mamba allowance</p>
          <p className="mt-2 text-xl font-black">
            {allowance ? `${allowance.remaining} / ${allowance.limit}` : "—"}
            <span className="ml-1 text-xs font-semibold" style={{ color: DARK.dim }}>trades left</span>
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full" style={{ background: DARK.panel2 }}>
            <div className="h-full rounded-full" style={{ width: `${100 - allowancePct}%`, background: DARK.green }} />
          </div>
          <p className="mt-2 text-xs" style={{ color: DARK.dim }}>
            {allowance ? (allowance.remaining > 0 ? `${allowance.used} used today` : `Limit reached — resets ${new Date(allowance.reset_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} UTC`) : "Activate a subscription to trade"}
          </p>
        </div>
        <div className="rounded-2xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Subscription expires</p>
          <p className="mt-2 text-xl font-black">
            {subscription ? `${remainingDays ?? 0}d left` : "—"}
          </p>
          <p className="mt-2 flex items-center gap-1 text-xs" style={{ color: DARK.dim }}>
            <CalendarDays className="h-3.5 w-3.5" />
            {subscription ? new Date(subscription.expires_at).toLocaleDateString() : "No active subscription"}
          </p>
        </div>
        <div className="rounded-2xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Completed trades</p>
          <p className="mt-2 text-xl font-black">{status?.totals.completed ?? 0}</p>
          <p className="mt-2 flex items-center gap-1 text-xs" style={{ color: DARK.dim }}>
            <TrendingUp className="h-3.5 w-3.5" /> {status?.totals.total ?? 0} total recorded
          </p>
        </div>
      </div>

      {/* View tabs */}
      <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
        {([
          ["terminal", "Trading Terminal"],
          ["marketplace", "Subscription Marketplace"],
          ["history", "Trade History"],
          ["subscription", "My Subscription"],
        ] as Array<[MambaView, string]>).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className="whitespace-nowrap rounded-lg px-4 py-2 text-sm font-bold transition-colors"
            style={{
              background: view === id ? DARK.green : DARK.panel,
              color: view === id ? "#04120B" : DARK.dim,
              border: `1px solid ${view === id ? DARK.green : DARK.border}`,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ============ TERMINAL ============ */}
      {view === "terminal" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-5">
          {/* Trade panel */}
          <div className="rounded-2xl border p-5 lg:col-span-3" style={{ borderColor: DARK.border, background: DARK.panel }}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">Mamba Trading Terminal</h2>
              <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: DARK.green }}>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: DARK.green }} />
                  <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: DARK.green }} />
                </span>
                LIVE MARKET DATA
              </span>
            </div>

            <label className="mt-5 block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Asset</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {assets.map((a) => (
                <button
                  key={a}
                  onClick={() => setSymbol(a)}
                  className="rounded-lg px-3 py-2 text-sm font-bold"
                  style={{
                    background: symbol === a ? "rgba(22,199,132,0.15)" : DARK.panel2,
                    color: symbol === a ? DARK.green : DARK.dim,
                    border: `1px solid ${symbol === a ? DARK.green : DARK.border}`,
                  }}
                >
                  {a}
                </button>
              ))}
            </div>

            <div className="mt-4 flex items-end justify-between rounded-xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Live price · {symbol}</p>
                {quoteLoading && !quote ? (
                  <p className="mt-1 flex items-center gap-2 text-2xl font-black"><Loader2 className="h-5 w-5 animate-spin" /> Loading…</p>
                ) : quote?.price !== null && quote?.price !== undefined ? (
                  <p className="mt-1 text-3xl font-black tabular-nums">{quote.price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</p>
                ) : (
                  <p className="mt-1 text-lg font-bold" style={{ color: DARK.gold }}>No live price available</p>
                )}
                <p className="mt-1 text-xs" style={{ color: DARK.dim }}>
                  {quote?.asOf ? `As of ${new Date(quote.asOf).toLocaleTimeString()}` : "Platform market data"} · updates every 10s
                </p>
              </div>
              {sparkline && (
                <svg viewBox="0 0 100 36" className="h-12 w-32 shrink-0" preserveAspectRatio="none" aria-hidden="true">
                  <polyline points={sparkline.points} fill="none" stroke={sparkline.up ? DARK.green : DARK.red} strokeWidth="1.5" />
                </svg>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Direction</label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setDirection("long")}
                    className="flex items-center justify-center gap-1 rounded-lg py-2.5 text-sm font-bold"
                    style={{ background: direction === "long" ? "rgba(22,199,132,0.2)" : DARK.panel2, color: direction === "long" ? DARK.green : DARK.dim, border: `1px solid ${direction === "long" ? DARK.green : DARK.border}` }}
                  >
                    <ArrowUpRight className="h-4 w-4" /> Long
                  </button>
                  <button
                    onClick={() => setDirection("short")}
                    className="flex items-center justify-center gap-1 rounded-lg py-2.5 text-sm font-bold"
                    style={{ background: direction === "short" ? "rgba(246,70,93,0.2)" : DARK.panel2, color: direction === "short" ? DARK.red : DARK.dim, border: `1px solid ${direction === "short" ? DARK.red : DARK.border}` }}
                  >
                    <ArrowDownRight className="h-4 w-4" /> Short
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Duration</label>
                <div className="relative mt-2">
                  <select
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="w-full appearance-none rounded-lg border px-3 py-2.5 text-sm font-bold"
                    style={{ background: DARK.panel2, borderColor: DARK.border, color: DARK.text }}
                  >
                    {[1, 5, 15, 30, 60, 240].map((m) => (
                      <option key={m} value={m}>{m >= 60 ? `${m / 60} hour${m > 60 ? "s" : ""}` : `${m} minute${m > 1 ? "s" : ""}`}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: DARK.dim }} />
                </div>
              </div>
            </div>

            <button
              onClick={placeTrade}
              disabled={placing || !hasActiveSub || allowanceExhausted || tradingBlocked}
              className="mt-5 w-full rounded-xl py-4 text-base font-black tracking-wide transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              style={{ background: "linear-gradient(135deg, #16C784, #0B8A5C)", color: "#04120B", boxShadow: "0 0 28px rgba(22,199,132,0.35)" }}
            >
              {placing ? "Recording trade request…" : "PLACE MAMBA TRADE"}
            </button>
            {!hasActiveSub && (
              <p className="mt-2 text-center text-xs" style={{ color: DARK.dim }}>
                Activate a subscription in the Marketplace to place Mamba trades.
              </p>
            )}
            {hasActiveSub && allowanceExhausted && (
              <p className="mt-2 text-center text-xs font-bold" style={{ color: DARK.gold }}>
                DAILY TRADE LIMIT REACHED — your next allowance becomes available after the daily reset ({allowance ? new Date(allowance.reset_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""} UTC).
              </p>
            )}
            <p className="mt-3 text-center text-[11px] leading-5" style={{ color: DARK.dim }}>
              Trades are recorded as requests while live execution is being connected. No position is opened and no
              result is calculated until then. Trade allowances are permitted executions, not guaranteed profits or returns.
            </p>
          </div>

          {/* Right column: robot activity + sleep section */}
          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
              <h3 className="flex items-center gap-2 text-base font-black"><Zap className="h-4 w-4" style={{ color: DARK.green }} /> Robot activity</h3>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Status</span><span className="font-bold">{hasActiveSub ? (tradingBlocked ? "Paused" : "Armed") : "Inactive"}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Trades today</span><span className="font-bold">{allowance ? `${allowance.used} / ${allowance.limit}` : "—"}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Next reset</span><span className="font-bold">{allowance ? new Date(allowance.reset_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " UTC" : "—"}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Execution</span><span className="font-bold" style={{ color: DARK.gold }}>{MAMBA_EXECUTION_PENDING_LABEL}</span></div>
              </div>
              <div className="mt-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Recent trade requests</p>
                {trades.length === 0 ? (
                  <p className="text-sm" style={{ color: DARK.dim }}>No Mamba trades yet. Place your first trade above.</p>
                ) : (
                  <div className="space-y-2">
                    {trades.slice(0, 4).map((t) => (
                      <div key={t.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
                        <div>
                          <p className="font-bold">{t.symbol} · {t.direction === "long" ? "Long" : "Short"}</p>
                          <p className="text-xs" style={{ color: DARK.dim }}>{t.reference} · {t.duration_minutes}m</p>
                        </div>
                        {statusPill(t.status)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl border p-5" style={{ borderColor: "rgba(212,168,67,0.35)", background: "linear-gradient(135deg, rgba(212,168,67,0.12), rgba(22,199,132,0.06))" }}>
              <h3 className="flex items-center gap-2 text-base font-black"><Moon className="h-4 w-4" style={{ color: DARK.gold }} /> PLACE TRADE AND GO TO SLEEP</h3>
              <p className="mt-3 text-sm leading-6" style={{ color: DARK.dim }}>
                Activate an eligible Mamba strategy and let the robot watch the market for you. You do not need to
                monitor every movement — your daily allowance, risk limits, and trade history are enforced and
                recorded automatically. When live execution is connected, approved strategies run on your behalf
                within the limits of your subscription.
              </p>
              <button
                onClick={() => setView("marketplace")}
                className="mt-4 inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-black"
                style={{ background: DARK.gold, color: "#1A1405" }}
              >
                <Sparkles className="h-4 w-4" /> Browse subscriptions
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ MARKETPLACE ============ */}
      {view === "marketplace" && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: DARK.dim }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search packages or asset categories…"
                className="w-full rounded-lg border py-2.5 pl-10 pr-3 text-sm"
                style={{ background: DARK.panel, borderColor: DARK.border, color: DARK.text }}
              />
            </div>
            <button
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              className="rounded-lg border px-3 py-2.5 text-sm font-bold"
              style={{ borderColor: DARK.border, background: DARK.panel, color: DARK.dim }}
            >
              Price: {sortDir === "asc" ? "Low → High" : "High → Low"}
            </button>
            <span className="text-sm" style={{ color: DARK.dim }}>{filteredPackages.length} of 50 packages</span>
          </div>

          {compareList.length > 0 && (
            <div className="mt-4 rounded-2xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel }}>
              <p className="flex items-center gap-2 text-sm font-black"><Scale className="h-4 w-4" style={{ color: DARK.gold }} /> Compare packages</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {compareList.map((p) => (
                  <div key={p.id} className="rounded-xl border p-3 text-sm" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
                    <p className="font-black">{p.name}</p>
                    <p className="mt-1 text-lg font-black" style={{ color: DARK.gold }}>{formatMoney(p.price_usd)}<span className="text-xs font-semibold" style={{ color: DARK.dim }}>/mo</span></p>
                    <p style={{ color: DARK.dim }}>{p.trades_per_day} trades/day · {p.priority_execution} execution</p>
                    <p style={{ color: DARK.dim }}>{p.asset_categories.join(", ")}</p>
                    <button onClick={() => toggleCompare(p.id)} className="mt-2 text-xs font-bold underline" style={{ color: DARK.red }}>Remove</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredPackages.map((pkg) => {
              const isCurrent = subscription?.package_id === pkg.id && hasActiveSub;
              const isPremium = pkg.price_usd >= 18999;
              return (
                <div
                  key={pkg.id}
                  className="flex flex-col rounded-2xl border p-5"
                  style={{
                    borderColor: isCurrent ? DARK.green : isPremium ? "rgba(212,168,67,0.45)" : DARK.border,
                    background: DARK.panel,
                    boxShadow: isCurrent ? "0 0 24px rgba(22,199,132,0.2)" : undefined,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-1.5 text-base font-black">
                        {isPremium && <Crown className="h-4 w-4" style={{ color: DARK.gold }} />}
                        {pkg.name}
                      </p>
                      <p className="text-xs" style={{ color: DARK.dim }}>{pkg.strategy_access_level} strategy · {pkg.priority_execution} execution</p>
                    </div>
                    {isCurrent && <span className="rounded-full px-2 py-0.5 text-[11px] font-black" style={{ background: "rgba(22,199,132,0.2)", color: DARK.green }}>CURRENT</span>}
                  </div>
                  <p className="mt-3 text-3xl font-black" style={{ color: isPremium ? DARK.gold : DARK.text }}>
                    {formatMoney(pkg.price_usd)}
                    <span className="text-sm font-semibold" style={{ color: DARK.dim }}> / month</span>
                  </p>
                  <p className="mt-1 text-sm font-bold" style={{ color: DARK.green }}>{pkg.trades_per_day} Mamba trades per day</p>
                  <p className="mt-1 text-xs" style={{ color: DARK.dim }}>Max daily volume {formatMoney(pkg.max_daily_volume_usd)} · 30 days · renews monthly</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {pkg.asset_categories.map((c) => (
                      <span key={c} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: DARK.panel2, color: DARK.dim }}>{c}</span>
                    ))}
                  </div>
                  <ul className="mt-3 flex-1 space-y-1.5 text-[13px]" style={{ color: DARK.dim }}>
                    {pkg.features.slice(0, 5).map((f) => (
                      <li key={f} className="flex items-start gap-1.5"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: DARK.green }} />{f}</li>
                    ))}
                    <li className="flex items-start gap-1.5"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: DARK.green }} />Trade history ({pkg.trade_history_days} days)</li>
                  </ul>
                  <div className="mt-4 flex gap-2">
                    <button
                      onClick={() => setSelectedPackage(pkg)}
                      className="flex-1 rounded-lg py-2.5 text-sm font-black"
                      style={{
                        background: isCurrent ? DARK.panel2 : "linear-gradient(135deg, #16C784, #0B8A5C)",
                        color: isCurrent ? DARK.dim : "#04120B",
                        border: `1px solid ${isCurrent ? DARK.border : "transparent"}`,
                      }}
                    >
                      {isCurrent ? "Current plan" : subscription ? "Upgrade" : "ACTIVATE SUBSCRIPTION"}
                    </button>
                    <button
                      onClick={() => toggleCompare(pkg.id)}
                      className="rounded-lg border px-3 py-2.5 text-xs font-bold"
                      style={{ borderColor: compareIds.includes(pkg.id) ? DARK.gold : DARK.border, color: compareIds.includes(pkg.id) ? DARK.gold : DARK.dim, background: DARK.panel2 }}
                      title="Compare (up to 3)"
                    >
                      {compareIds.includes(pkg.id) ? "✓ Compare" : "Compare"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {filteredPackages.length === 0 && (
            <div className="mt-8 rounded-2xl border p-8 text-center" style={{ borderColor: DARK.border, background: DARK.panel }}>
              <p className="font-bold">No packages match “{search}”.</p>
              <p className="mt-1 text-sm" style={{ color: DARK.dim }}>Try a different search, or clear it to see all 50 packages.</p>
              <button onClick={() => setSearch("")} className="mt-4 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: DARK.green, color: "#04120B" }}>Show all packages</button>
            </div>
          )}

          {/* Confirm activation */}
          {selectedPackage && (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => !confirming && setSelectedPackage(null)}>
              <div
                className="w-full max-w-md rounded-2xl border p-6"
                style={{ borderColor: DARK.border, background: DARK.panel }}
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-lg font-black">{subscription ? "Upgrade to" : "Activate"} {selectedPackage.name}</h3>
                <div className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Price</span><span className="font-black">{formatMoney(selectedPackage.price_usd)} / month</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Duration</span><span className="font-bold">30 days</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Daily trades</span><span className="font-bold">{selectedPackage.trades_per_day} / day</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Wallet balance</span><span className="font-bold">{formatMoney(status?.wallet_balance ?? 0)}</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Expires</span><span className="font-bold">{new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString()}</span></div>
                </div>
                {insufficient && (
                  <div className="mt-4 rounded-xl border p-4" style={{ borderColor: "rgba(246,70,93,0.45)", background: "rgba(246,70,93,0.08)" }}>
                    <p className="flex items-center gap-2 font-black" style={{ color: DARK.red }}><XCircle className="h-4 w-4" /> INSUFFICIENT WALLET BALANCE</p>
                    <div className="mt-2 space-y-1 text-sm">
                      <p style={{ color: DARK.dim }}>Available balance: <span className="font-bold" style={{ color: DARK.text }}>{formatMoney(insufficient.balance)}</span></p>
                      <p style={{ color: DARK.dim }}>Subscription price: <span className="font-bold" style={{ color: DARK.text }}>{formatMoney(insufficient.price)}</span></p>
                      <p style={{ color: DARK.dim }}>Still needed: <span className="font-bold" style={{ color: DARK.red }}>{formatMoney(insufficient.shortfall)}</span></p>
                    </div>
                    <button
                      onClick={() => onNavigate("wallet")}
                      className="mt-3 w-full rounded-lg py-2.5 text-sm font-black"
                      style={{ background: DARK.gold, color: "#1A1405" }}
                    >
                      FUND MY ACCOUNT
                    </button>
                  </div>
                )}
                <p className="mt-3 text-[11px] leading-5" style={{ color: DARK.dim }}>
                  The price is deducted from your wallet exactly once. Trade allowances are permitted executions,
                  not guaranteed profits or returns.
                </p>
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => setSelectedPackage(null)}
                    disabled={confirming}
                    className="flex-1 rounded-lg border py-3 text-sm font-bold"
                    style={{ borderColor: DARK.border, color: DARK.dim }}
                  >
                    Cancel
                  </button>
                  {!insufficient && (
                    <button
                      onClick={() => void activatePackage(selectedPackage)}
                      disabled={confirming}
                      className="flex-1 rounded-lg py-3 text-sm font-black disabled:opacity-50"
                      style={{ background: "linear-gradient(135deg, #16C784, #0B8A5C)", color: "#04120B" }}
                    >
                      {confirming ? "Processing…" : "Confirm & activate"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============ HISTORY ============ */}
      {view === "history" && (
        <div className="mt-4 rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black">Mamba trade history</h2>
            <span className="text-sm" style={{ color: DARK.dim }}>{tradesTotal} trade{tradesTotal === 1 ? "" : "s"} recorded</span>
          </div>
          {trades.length === 0 ? (
            <div className="mt-6 rounded-xl border p-8 text-center" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
              <Bot className="mx-auto h-8 w-8" style={{ color: DARK.dim }} />
              <p className="mt-3 font-bold">No Mamba trades yet</p>
              <p className="mt-1 text-sm" style={{ color: DARK.dim }}>Your placed trade requests will appear here with their reference, asset, direction, and status.</p>
              <button onClick={() => setView("terminal")} className="mt-4 rounded-lg px-4 py-2 text-sm font-black" style={{ background: DARK.green, color: "#04120B" }}>Go to the terminal</button>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr style={{ color: DARK.dim }} className="text-xs uppercase tracking-wider">
                    <th className="pb-2 pr-3 font-bold">Reference</th>
                    <th className="pb-2 pr-3 font-bold">Asset</th>
                    <th className="pb-2 pr-3 font-bold">Direction</th>
                    <th className="pb-2 pr-3 font-bold">Duration</th>
                    <th className="pb-2 pr-3 font-bold">Placed</th>
                    <th className="pb-2 pr-3 font-bold">Status</th>
                    <th className="pb-2 font-bold">Execution</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((t) => (
                    <tr key={t.id} className="border-t" style={{ borderColor: DARK.border }}>
                      <td className="py-3 pr-3 font-mono text-xs font-bold">{t.reference}</td>
                      <td className="py-3 pr-3 font-bold">{t.symbol}</td>
                      <td className="py-3 pr-3">{t.direction === "long" ? "Long" : "Short"}</td>
                      <td className="py-3 pr-3">{t.duration_minutes}m</td>
                      <td className="py-3 pr-3" style={{ color: DARK.dim }}>{new Date(t.placed_at).toLocaleString()}</td>
                      <td className="py-3 pr-3">{statusPill(t.status)}</td>
                      <td className="py-3 text-xs" style={{ color: DARK.gold }}>
                        {t.execution_status === "awaiting_live_execution_configuration" ? MAMBA_EXECUTION_PENDING_LABEL : t.execution_status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 text-[11px] leading-5" style={{ color: DARK.dim }}>
            Opening price, closing price, result, and profit stay empty until a live execution provider executes a
            trade. Nothing here is a simulated or demo result.
          </p>
        </div>
      )}

      {/* ============ SUBSCRIPTION ============ */}
      {view === "subscription" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
            <h2 className="flex items-center gap-2 text-lg font-black"><ShieldCheck className="h-5 w-5" style={{ color: DARK.green }} /> My subscription</h2>
            {subscription ? (
              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Package</span><span className="font-black">{subscription.package_name}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Status</span>{statusPill(subscription.status)}</div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Price paid</span><span className="font-bold">{formatMoney(subscription.price_paid_usd)} {subscription.is_annual ? "/ year" : "/ month"}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Activated</span><span className="font-bold">{new Date(subscription.activated_at).toLocaleDateString()}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Expires</span><span className="font-bold">{new Date(subscription.expires_at).toLocaleDateString()}</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Days remaining</span><span className="font-bold">{remainingDays ?? 0} days</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Daily allowance</span><span className="font-bold">{subscription.trades_per_day} trades / day</span></div>
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Wallet balance</span><span className="font-bold">{formatMoney(status?.wallet_balance ?? 0)}</span></div>
                <div className="flex gap-2 pt-2">
                  <button onClick={() => setView("marketplace")} className="flex-1 rounded-lg py-2.5 text-sm font-black" style={{ background: DARK.gold, color: "#1A1405" }}>Upgrade plan</button>
                  <button onClick={() => setView("marketplace")} className="flex-1 rounded-lg border py-2.5 text-sm font-bold" style={{ borderColor: DARK.border, color: DARK.dim }}>Renew</button>
                </div>
                {remainingDays !== null && remainingDays <= 5 && (
                  <p className="rounded-lg border p-3 text-xs leading-5" style={{ borderColor: "rgba(212,168,67,0.4)", background: "rgba(212,168,67,0.08)", color: DARK.gold }}>
                    Your subscription expires soon. Renew from the Marketplace to keep trading without interruption. On expiry, new Mamba trades are blocked but your history is preserved.
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4">
                <p className="text-sm" style={{ color: DARK.dim }}>You do not have a Mamba subscription yet.</p>
                <button onClick={() => setView("marketplace")} className="mt-3 rounded-lg px-4 py-2.5 text-sm font-black" style={{ background: DARK.green, color: "#04120B" }}>Browse the 50 packages</button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
            <h2 className="flex items-center gap-2 text-lg font-black"><CalendarDays className="h-5 w-5" style={{ color: DARK.gold }} /> Annual subscription</h2>
            <p className="mt-2 text-sm leading-6" style={{ color: DARK.dim }}>
              Annual plans cost 12 × the monthly price and require administrator approval. Submit a request below;
              after approval, an administrator activates it and your wallet is charged once.
            </p>
            <label className="mt-4 block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Package</label>
            <div className="relative mt-2">
              <select
                value={annualPackageId}
                onChange={(e) => setAnnualPackageId(e.target.value)}
                className="w-full appearance-none rounded-lg border px-3 py-2.5 text-sm font-bold"
                style={{ background: DARK.panel2, borderColor: DARK.border, color: DARK.text }}
              >
                <option value="">Select a package…</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} — {formatMoney(p.price_usd)}/mo · {formatMoney(p.price_usd * 12)}/yr</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: DARK.dim }} />
            </div>
            <button
              onClick={submitAnnual}
              disabled={annualSubmitting || !annualPackageId}
              className="mt-3 w-full rounded-lg py-2.5 text-sm font-black disabled:opacity-50"
              style={{ background: DARK.gold, color: "#1A1405" }}
            >
              {annualSubmitting ? "Submitting…" : "Submit annual request"}
            </button>
            <div className="mt-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>My annual requests</p>
              {(status?.annual_requests ?? []).length === 0 ? (
                <p className="text-sm" style={{ color: DARK.dim }}>No annual requests yet.</p>
              ) : (
                <div className="space-y-2">
                  {(status?.annual_requests ?? []).map((r) => (
                    <div key={r.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
                      <div>
                        <p className="font-bold">{r.package_name}</p>
                        <p className="text-xs" style={{ color: DARK.dim }}>{new Date(r.requested_at).toLocaleDateString()}{r.review_note ? ` · ${r.review_note}` : ""}</p>
                      </div>
                      {statusPill(r.status === "approved" ? "active" : r.status === "declined" ? "failed" : "pending")}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <p className="mt-6 flex items-center gap-2 text-xs" style={{ color: DARK.dim }}>
        <Wallet className="h-3.5 w-3.5" />
        Wallet balance: {formatMoney(status?.wallet_balance ?? 0)} · All Mamba charges use your existing SheTrade wallet. Daily allowances reset at 00:00 UTC.
      </p>
    </div>
  );
}
