import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Zap,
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
import { mambaApi, newIdempotencyKey, MambaApiError, MAMBA_EXECUTION_PENDING_LABEL, MAMBA_V2_TERMS } from "@/lib/mamba-api";
import type { MambaPackage, MambaStatus, MambaTrade, MambaTerm, MambaMarketFlow, MambaTradeRecord, MambaDepositRequest } from "@/lib/mamba-api";
import MambaLiveValueChart from "./MambaLiveValueChart";
import { formatMoney } from "@/lib/money";
import type { DashboardTab } from "@/components/dashboard/DashboardShell";
import type { ToastType } from "@/components/Toast";
import { DashboardErrorState, DashboardLoadingState } from "./DashboardDataState";

type MambaView = "robot" | "terminal" | "marketplace" | "history" | "subscription";

function formatTimeLeft(seconds: number): string {
  if (seconds <= 0) return "Closing…";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m ${s}s left`;
  return `${s}s left`;
}

function scoreLabelFor(score: number | null): string | null {
  if (score === null || score === undefined) return null;
  if (score >= 60) return "Favourable";
  if (score >= 40) return "Watch closely";
  return "Not favourable";
}

function scoreColor(score: number | null): string {
  if (score === null || score === undefined) return DARK.dim;
  if (score >= 60) return DARK.green;
  if (score >= 40) return DARK.gold;
  return DARK.red;
}

/** v2 term total: Monthly = price; Quarterly = price×3×0.9; Half year = price×6×0.9; Annual = price×12×0.9. */
function termTotal(price: number, term: MambaTerm): number {
  if (term === "MONTHLY") return price;
  if (term === "QUARTERLY") return price * 3 * 0.9;
  if (term === "HALF_YEAR") return price * 6 * 0.9;
  return price * 12 * 0.9;
}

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
  const [view, setView] = useState<MambaView>("robot");
  const [status, setStatus] = useState<MambaStatus | null>(null);
  const [packages, setPackages] = useState<MambaPackage[]>([]);
  const [trades, setTrades] = useState<MambaTrade[]>([]);
  const [tradesTotal, setTradesTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // ---- MAMBA ROBOT v2 state ----
  const [flow, setFlow] = useState<MambaMarketFlow | null>(null);
  const [records, setRecords] = useState<MambaTradeRecord[]>([]);
  const [recordsTotal, setRecordsTotal] = useState(0);
  const [recordsPage, setRecordsPage] = useState(0);
  const [recordsStatus, setRecordsStatus] = useState("");
  const [deposits, setDeposits] = useState<MambaDepositRequest[]>([]);
  const [depositAmount, setDepositAmount] = useState("");
  const [depositRef, setDepositRef] = useState("");
  const [depositBusy, setDepositBusy] = useState(false);
  const [selectedTrade, setSelectedTrade] = useState<MambaTradeRecord | null>(null);
  // Term subscribe state
  const [subscribePackage, setSubscribePackage] = useState<MambaPackage | null>(null);
  const [subscribeTerm, setSubscribeTerm] = useState<MambaTerm>("MONTHLY");
  const [subscribeBusy, setSubscribeBusy] = useState(false);
  const [subscribeError, setSubscribeError] = useState<string | null>(null);
  const [subscribeShortfall, setSubscribeShortfall] = useState<{ balance: number; price: number; shortfall: number } | null>(null);

  // Trading terminal state
  const [symbol, setSymbol] = useState("EURUSD");
  const [direction, setDirection] = useState<"long" | "short">("long");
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
      const [s, p, t, f, r, d] = await Promise.all([
        mambaApi.getStatus(),
        mambaApi.getPackages(),
        mambaApi.getTrades({ limit: 50 }),
        // v2 endpoints fail soft: a v2 failure must never take down the v1 tab.
        mambaApi.getMarketFlow().catch(() => null),
        mambaApi.getTradeRecords({ limit: 25 }).catch(() => null),
        mambaApi.getMambaDeposits().catch(() => null),
      ]);
      setStatus(s);
      setPackages(p.packages);
      setTrades(t.trades);
      setTradesTotal(t.total);
      if (f) setFlow(f);
      if (r) {
        setRecords(r.trades);
        setRecordsTotal(r.total);
      }
      if (d) setDeposits(d.deposits);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load Mamba Robot.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadRecords = useCallback(async (page: number, statusFilter: string) => {
    try {
      const r = await mambaApi.getTradeRecords({ limit: 25, offset: page * 25, status: statusFilter || undefined });
      setRecords(r.trades);
      setRecordsTotal(r.total);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to load robot trade history.");
    }
  }, [notify]);

  useEffect(() => {
    if (!loading) void loadRecords(recordsPage, recordsStatus);
  }, [recordsPage, recordsStatus, loading, loadRecords]);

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
      const result = await mambaApi.placeTrade({ symbol, direction });
      notify(
        "success",
        result.message || `Your trade is live (${result.trade.provider_trade_id}). It runs for 24 hours and settles at the real price.`,
      );
      setStatus((s) => (s ? { ...s, allowance: result.allowance ? { ...s.allowance!, ...result.allowance, next_trade_available: result.allowance.remaining > 0 ? "now" : result.allowance.reset_at } : s.allowance } : s));
      // Refresh the live flow + robot trades so the new trade shows at once,
      // and open its live detail below.
      await loadAll();
      setSelectedTrade(result.trade);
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
      // Mamba subscriptions are paid from the Mamba balance. When it cannot
      // cover the price, show the shortfall and send the user to the Mamba
      // deposit form — never a false "success".
      if (e instanceof MambaApiError && (e.code === "INSUFFICIENT_WALLET_BALANCE" || e.code === "INSUFFICIENT_MAMBA_BALANCE") && e.details) {
        setInsufficient({
          balance: Number(e.details.mamba_balance ?? e.details.balance ?? 0),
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

  // ---- MAMBA ROBOT v2: Mamba deposit ----
  const submitMambaDeposit = async () => {
    const amount = Number(depositAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify("error", "Enter a deposit amount greater than zero.");
      return;
    }
    if (!depositRef.trim()) {
      notify("error", "Enter your payment reference (transaction hash or sender).");
      return;
    }
    setDepositBusy(true);
    try {
      const result = await mambaApi.createMambaDeposit({ amount, payment_reference: depositRef.trim() });
      notify("success", result.note || "Mamba deposit submitted. Nothing is credited until the Company approves it.");
      setDepositAmount("");
      setDepositRef("");
      const d = await mambaApi.getMambaDeposits().catch(() => null);
      if (d) setDeposits(d.deposits);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Unable to submit the Mamba deposit.");
    } finally {
      setDepositBusy(false);
    }
  };

  // ---- MAMBA ROBOT v2: subscribe with a term (paid from the Mamba balance) ----
  const subscribeWithTerm = async () => {
    if (!subscribePackage) return;
    setSubscribeBusy(true);
    setSubscribeError(null);
    setSubscribeShortfall(null);
    try {
      const result = await mambaApi.subscribeWithTerm(subscribePackage.id, subscribeTerm, newIdempotencyKey());
      notify(
        "success",
        `${subscribePackage.name} subscribed (${MAMBA_V2_TERMS[subscribeTerm].label}). Active until ${new Date(result.subscription.expires_at).toLocaleDateString()}.`,
      );
      setSubscribePackage(null);
      await loadAll();
    } catch (e) {
      if (e instanceof MambaApiError && e.code === "ACTIVE_SUBSCRIPTION_EXISTS") {
        // Show the server's friendly message verbatim — it names the package and expiry.
        setSubscribeError(e.message);
      } else if (e instanceof MambaApiError && e.code === "INSUFFICIENT_MAMBA_BALANCE" && e.details) {
        setSubscribeShortfall({
          balance: Number(e.details.mamba_balance ?? 0),
          price: Number(e.details.price ?? termTotal(subscribePackage.price_usd, subscribeTerm)),
          shortfall: Number(e.details.shortfall ?? 0),
        });
        setSubscribeError(e.message);
      } else {
        setSubscribeError(e instanceof Error ? e.message : "Unable to subscribe.");
      }
    } finally {
      setSubscribeBusy(false);
    }
  };

  const scrollToDepositForm = () => {
    setSubscribePackage(null);
    setSubscribeShortfall(null);
    setView("robot");
    window.setTimeout(() => {
      document.getElementById("mamba-deposit-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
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
  const openTrades = (flow?.trades ?? []).filter((t) => t.status === "EXECUTING");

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

      {/* Mamba balance card — top of the Mamba section */}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border p-4" style={{ borderColor: "rgba(212,168,67,0.45)", background: "linear-gradient(135deg, rgba(212,168,67,0.14), rgba(22,199,132,0.06))" }}>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: DARK.gold }}>
            <Wallet className="h-3.5 w-3.5" /> Mamba balance
          </p>
          <p className="mt-2 text-2xl font-black tabular-nums">{formatMoney(status?.mamba_balance ?? 0)}</p>
          <p className="mt-1 text-xs leading-5" style={{ color: DARK.dim }}>
            Mamba subscriptions are paid from this balance. Fund it with a Mamba deposit below — nothing is credited until the Company approves it.
          </p>
        </div>
        <div className="rounded-2xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel }}>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>
            <Wallet className="h-3.5 w-3.5" /> Main wallet balance
          </p>
          <p className="mt-2 text-2xl font-black tabular-nums">{formatMoney(status?.wallet_balance ?? 0)}</p>
          <p className="mt-1 text-xs leading-5" style={{ color: DARK.dim }}>
            Legacy Mamba activation (30-day, wallet-paid) still uses this balance. Your Mamba balance is a separate, earmarked slice.
          </p>
        </div>
      </div>

      {/* Execution honesty banner — always visible */}
      <div className="mt-5 flex gap-3 rounded-xl border p-4" style={{ borderColor: "rgba(212,168,67,0.4)", background: "rgba(212,168,67,0.08)" }}>
        <AlertTriangle className="h-5 w-5 shrink-0" style={{ color: DARK.gold }} />
        <div className="text-sm leading-6">
          <p className="font-bold" style={{ color: DARK.gold }}>Live — trades open right away on real market prices</p>
          <p style={{ color: DARK.dim }}>
            Trades you place open live at the real market price and run for 24 hours. After 24 hours they settle at
            the real price and any profit goes to your Mamba balance. The live result follows the real price — it can
            go up or down. Subscriptions, wallet payments, allowances, and history below are fully live.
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
                ? "Mamba Robot trading is paused by the company."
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
          ["robot", "Robot Dashboard"],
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

      {/* ============ ROBOT DASHBOARD (v2) ============ */}
      {view === "robot" && (
        <div className="mt-4 space-y-4">
          {/* Mamba deposit form */}
          <div id="mamba-deposit-form" className="rounded-2xl border p-5" style={{ borderColor: "rgba(212,168,67,0.45)", background: DARK.panel }}>
            <h2 className="flex items-center gap-2 text-lg font-black" style={{ color: DARK.gold }}>
              <Wallet className="h-5 w-5" /> Fund your Mamba balance
            </h2>
            <p className="mt-1 text-sm leading-6" style={{ color: DARK.dim }}>
              Send your payment, then tell us the amount and your payment reference below. Your Mamba deposit stays
              PENDING — nothing is credited until the Company approves it.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Amount (USD)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  placeholder="e.g. 700"
                  className="mt-2 w-full rounded-lg border px-3 py-2.5 text-sm font-bold"
                  style={{ background: DARK.panel2, borderColor: DARK.border, color: DARK.text }}
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Payment reference (transaction hash or sender)</label>
                <input
                  value={depositRef}
                  onChange={(e) => setDepositRef(e.target.value)}
                  placeholder="e.g. 0x… or your name / sender"
                  className="mt-2 w-full rounded-lg border px-3 py-2.5 text-sm font-bold"
                  style={{ background: DARK.panel2, borderColor: DARK.border, color: DARK.text }}
                />
              </div>
            </div>
            <button
              onClick={submitMambaDeposit}
              disabled={depositBusy}
              className="mt-4 w-full rounded-xl py-3.5 text-base font-black tracking-wide disabled:opacity-50 sm:w-auto sm:px-10"
              style={{ background: "linear-gradient(135deg, #D4A843, #B08A2E)", color: "#1A1405", boxShadow: "0 0 24px rgba(212,168,67,0.3)" }}
            >
              {depositBusy ? "Submitting…" : "I HAVE PAID"}
            </button>

            {/* Mamba deposit history */}
            <div className="mt-5">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>My Mamba deposits</p>
              {deposits.length === 0 ? (
                <p className="text-sm" style={{ color: DARK.dim }}>No Mamba deposits yet.</p>
              ) : (
                <div className="space-y-2">
                  {deposits.map((d) => (
                    <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
                      <div>
                        <p className="font-bold">Mamba deposit · {formatMoney(d.amount)}</p>
                        <p className="text-xs" style={{ color: DARK.dim }}>
                          {new Date(d.created_at).toLocaleString()}
                          {d.reference ? ` · Ref: ${d.reference}` : ""}
                        </p>
                        {d.status.toLowerCase() === "denied" && d.admin_notes && (
                          <p className="mt-1 text-xs font-bold" style={{ color: DARK.red }}>Declined: {d.admin_notes}</p>
                        )}
                        {d.status.toLowerCase() === "pending" && (
                          <p className="mt-1 text-xs" style={{ color: DARK.gold }}>Pending — nothing is credited until the Company approves it.</p>
                        )}
                      </div>
                      {statusPill(d.status)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* No subscription yet */}
          {!flow?.has_subscription && (
            <div className="rounded-2xl border p-5 text-center" style={{ borderColor: DARK.border, background: DARK.panel }}>
              <Bot className="mx-auto h-8 w-8" style={{ color: DARK.dim }} />
              <p className="mt-3 font-black">No active Mamba subscription yet</p>
              <p className="mt-1 text-sm" style={{ color: DARK.dim }}>
                Fund your Mamba balance above, then choose a package and a term in the Marketplace to subscribe.
              </p>
              <button onClick={() => setView("marketplace")} className="mt-4 rounded-lg px-5 py-2.5 text-sm font-black" style={{ background: DARK.green, color: "#04120B" }}>
                Browse the 50 packages
              </button>
            </div>
          )}

          {/* Market flow + open trades: once the user has a subscription */}
          {flow?.has_subscription && (
            <>
              <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-black">Today&apos;s market flow</h2>
                  <span className="text-xs font-bold" style={{ color: DARK.dim }}>
                    {flow.trade_date} · {flow.trades_opened_today} / {flow.allowance} trades opened today
                    {flow.flow_direction ? ` · Robot direction: ${flow.flow_direction === "decrease" ? "SELL" : "BUY"}` : ""}
                  </span>
                </div>
                {(flow.assets ?? []).length === 0 ? (
                  <p className="mt-4 text-sm" style={{ color: DARK.dim }}>No assets in today&apos;s flow yet.</p>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {(flow.assets ?? []).map((a) => {
                      const label = a.score_label ?? scoreLabelFor(a.score);
                      return (
                        <div key={a.asset_symbol} className="rounded-xl border p-4" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-black">{a.asset_name}</p>
                              <p className="text-xs" style={{ color: DARK.dim }}>{a.category} · {a.asset_symbol}</p>
                            </div>
                            {a.direction ? (
                              <span className="rounded-full px-2.5 py-1 text-xs font-black" style={{ background: a.direction === "SELL" ? "rgba(246,70,93,0.15)" : "rgba(22,199,132,0.15)", color: a.direction === "SELL" ? DARK.red : DARK.green }}>
                                {a.direction}
                              </span>
                            ) : (
                              <span className="text-xs font-bold" style={{ color: DARK.dim }}>—</span>
                            )}
                          </div>
                          <div className="mt-3 flex items-end justify-between">
                            <div>
                              {a.price_available && a.price !== null ? (
                                <p className="text-xl font-black tabular-nums">{a.price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</p>
                              ) : (
                                <div>
                                  <p className="text-base font-bold" style={{ color: DARK.gold }}>Price unavailable</p>
                                  {a.note && <p className="mt-0.5 text-xs leading-5" style={{ color: DARK.dim }}>{a.note}</p>}
                                </div>
                              )}
                            </div>
                            {a.score !== null && a.score !== undefined && (
                              <div className="text-right">
                                <p className="text-lg font-black tabular-nums" style={{ color: scoreColor(a.score) }}>{a.score}</p>
                                {label && <p className="text-xs font-bold" style={{ color: scoreColor(a.score) }}>{label}</p>}
                              </div>
                            )}
                          </div>
                          {a.trade_ref && (
                            <p className="mt-2 font-mono text-xs" style={{ color: DARK.dim }}>Trade {a.trade_ref}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Trades the robot placed for you */}
              <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
                <h2 className="text-lg font-black">Trades the robot placed for you</h2>
                <p className="mt-1 text-xs" style={{ color: DARK.dim }}>Tap a trade to follow its live value below.</p>
                {openTrades.length === 0 ? (
                  <p className="mt-4 text-sm" style={{ color: DARK.dim }}>
                    No open trades right now. Place a trade above and it opens live right away.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {openTrades.map((t) => {
                      const selected = selectedTrade?.id === t.id;
                      const label = t.score_label_at_open ?? scoreLabelFor(t.score_at_open);
                      return (
                        <button
                          key={t.id}
                          onClick={() => setSelectedTrade(selected ? null : t)}
                          className="w-full rounded-xl border p-4 text-left"
                          style={{ borderColor: selected ? DARK.green : DARK.border, background: selected ? "rgba(22,199,132,0.06)" : DARK.panel2 }}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-black">{t.asset_name} · {t.asset_symbol}</p>
                              <p className="text-xs" style={{ color: DARK.dim }}>
                                {t.asset_category} · {t.direction === "SELL" ? "SELL" : "BUY"} · stake {formatMoney(t.stake_amount)} · {t.provider_trade_id}
                              </p>
                            </div>
                            <span className="rounded-full px-2.5 py-1 text-xs font-black" style={{ background: t.direction === "SELL" ? "rgba(246,70,93,0.15)" : "rgba(22,199,132,0.15)", color: t.direction === "SELL" ? DARK.red : DARK.green }}>
                              {t.direction}
                            </span>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                            {t.score_at_open !== null && t.score_at_open !== undefined ? (
                              <span>
                                Score <span className="font-black tabular-nums" style={{ color: scoreColor(t.score_at_open) }}>{t.score_at_open}</span>
                                {label && <span className="font-bold" style={{ color: scoreColor(t.score_at_open) }}> · {label}</span>}
                              </span>
                            ) : (
                              <span style={{ color: DARK.dim }}>No score at open</span>
                            )}
                            <span className="font-bold" style={{ color: DARK.gold }}>{formatTimeLeft(t.time_left_seconds)}</span>
                          </div>
                          {t.reading_live ? (
                            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                              <span style={{ color: DARK.dim }}>
                                Live price <span className="font-black tabular-nums" style={{ color: DARK.text }}>{t.live_price !== null ? t.live_price.toLocaleString("en-US", { maximumFractionDigits: 5 }) : "—"}</span>
                              </span>
                              {t.live_result !== null && (
                                <span className="font-black tabular-nums" style={{ color: t.live_result >= 0 ? DARK.green : DARK.red }}>
                                  {t.live_result >= 0 ? "+" : ""}{formatMoney(t.live_result)} live
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="mt-2 text-sm" style={{ color: DARK.dim }}>
                              Opening price <span className="font-black tabular-nums" style={{ color: DARK.text }}>{t.opening_price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</span>
                              <span className="ml-2">{t.live_reading_note ?? "Live reading starts once the target is set."}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {selectedTrade && (
                  <div className="mt-4 space-y-4">
                    {/* Position detail — like the Positions page: side, size, entry, live P/L */}
                    <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-black">{selectedTrade.asset_name} · {selectedTrade.asset_symbol}</h3>
                          <p className="text-xs" style={{ color: DARK.dim }}>{selectedTrade.provider_trade_id} · opened {new Date(selectedTrade.opened_at).toLocaleString()}</p>
                        </div>
                        <span className="rounded-full px-2.5 py-1 text-xs font-black" style={{ background: selectedTrade.direction === "SELL" ? "rgba(246,70,93,0.15)" : "rgba(22,199,132,0.15)", color: selectedTrade.direction === "SELL" ? DARK.red : DARK.green }}>
                          {selectedTrade.direction}
                        </span>
                      </div>
                      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Side</p>
                          <p className="mt-0.5 font-black" style={{ color: selectedTrade.direction === "SELL" ? DARK.red : DARK.green }}>{selectedTrade.direction === "SELL" ? "SELL" : "BUY"}</p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Stake</p>
                          <p className="mt-0.5 font-black tabular-nums">{formatMoney(selectedTrade.stake_amount)}</p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Entry price</p>
                          <p className="mt-0.5 font-black tabular-nums">{selectedTrade.opening_price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Live price</p>
                          <p className="mt-0.5 font-black tabular-nums">{selectedTrade.live_price !== null ? selectedTrade.live_price.toLocaleString("en-US", { maximumFractionDigits: 5 }) : "—"}</p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Unrealized P/L</p>
                          <p className="mt-0.5 font-black tabular-nums" style={{ color: selectedTrade.live_result === null ? DARK.dim : selectedTrade.live_result >= 0 ? DARK.green : DARK.red }}>
                            {selectedTrade.live_result === null ? "—" : `${selectedTrade.live_result >= 0 ? "+" : ""}${formatMoney(selectedTrade.live_result)}`}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Status</p>
                          <p className="mt-0.5 font-black" style={{ color: DARK.green }}>Open</p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Time left</p>
                          <p className="mt-0.5 font-black" style={{ color: DARK.gold }}>{formatTimeLeft(selectedTrade.time_left_seconds)}</p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Score at open</p>
                          <p className="mt-0.5 font-black" style={{ color: scoreColor(selectedTrade.score_at_open) }}>
                            {selectedTrade.score_at_open !== null && selectedTrade.score_at_open !== undefined ? `${selectedTrade.score_at_open}${selectedTrade.score_label_at_open ? ` · ${selectedTrade.score_label_at_open}` : ""}` : "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Price source</p>
                          <p className="mt-0.5 font-black">{selectedTrade.price_source}</p>
                        </div>
                      </div>
                      <p className="mt-4 text-xs leading-5" style={{ color: DARK.dim }}>
                        Settles after 24 hours at the real price — any profit goes to your Mamba balance.
                      </p>
                    </div>
                    <MambaLiveValueChart key={selectedTrade.id} trade={selectedTrade} />
                  </div>
                )}
              </div>

              {/* Full robot trade history */}
              <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel }}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-black">Robot trade history</h2>
                  <div className="flex items-center gap-2">
                    <select
                      value={recordsStatus}
                      onChange={(e) => { setRecordsStatus(e.target.value); setRecordsPage(0); }}
                      className="rounded-lg border px-3 py-2 text-sm font-bold"
                      style={{ background: DARK.panel2, borderColor: DARK.border, color: DARK.text }}
                    >
                      <option value="">All statuses</option>
                      <option value="EXECUTING">Open</option>
                      <option value="SETTLED">Settled</option>
                      <option value="HELD">Held</option>
                    </select>
                    <span className="text-xs" style={{ color: DARK.dim }}>{recordsTotal} trades</span>
                  </div>
                </div>
                {records.length === 0 ? (
                  <p className="mt-4 text-sm" style={{ color: DARK.dim }}>No robot trades recorded yet.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-sm">
                      <thead>
                        <tr style={{ color: DARK.dim }} className="text-xs uppercase tracking-wider">
                          <th className="pb-2 pr-3 font-bold">Reference</th>
                          <th className="pb-2 pr-3 font-bold">Asset</th>
                          <th className="pb-2 pr-3 font-bold">Direction</th>
                          <th className="pb-2 pr-3 font-bold">Stake</th>
                          <th className="pb-2 pr-3 font-bold">Opened</th>
                          <th className="pb-2 pr-3 font-bold">Status</th>
                          <th className="pb-2 font-bold">Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {records.map((t) => (
                          <tr key={t.id} className="border-t" style={{ borderColor: DARK.border }}>
                            <td className="py-3 pr-3 font-mono text-xs font-bold">{t.provider_trade_id}</td>
                            <td className="py-3 pr-3 font-bold">{t.asset_name}<span className="block text-xs font-normal" style={{ color: DARK.dim }}>{t.asset_category}</span></td>
                            <td className="py-3 pr-3 font-bold" style={{ color: t.direction === "SELL" ? DARK.red : DARK.green }}>{t.direction}</td>
                            <td className="py-3 pr-3 tabular-nums">{formatMoney(t.stake_amount)}</td>
                            <td className="py-3 pr-3" style={{ color: DARK.dim }}>{new Date(t.opened_at).toLocaleString()}</td>
                            <td className="py-3 pr-3">{statusPill(t.status)}</td>
                            <td className="py-3 font-bold tabular-nums" style={{ color: t.result_amount === null ? DARK.dim : t.result_amount >= 0 ? DARK.green : DARK.red }}>
                              {t.result_amount === null ? "—" : `${t.result_amount >= 0 ? "+" : ""}${formatMoney(t.result_amount)}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="mt-4 flex items-center justify-between">
                  <button disabled={recordsPage === 0} onClick={() => setRecordsPage((p) => Math.max(0, p - 1))} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-40" style={{ borderColor: DARK.border, color: DARK.dim }}>Previous</button>
                  <span className="text-xs" style={{ color: DARK.dim }}>Page {recordsPage + 1} · {recordsTotal} total</span>
                  <button disabled={(recordsPage + 1) * 25 >= recordsTotal} onClick={() => setRecordsPage((p) => p + 1)} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-40" style={{ borderColor: DARK.border, color: DARK.dim }}>Next</button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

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
                <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: DARK.dim }}>Trade length</label>
                <div className="mt-2 rounded-lg border px-3 py-2.5 text-sm font-bold" style={{ background: DARK.panel2, borderColor: DARK.border, color: DARK.text }}>
                  24 hours — settles at the real price
                </div>
              </div>
            </div>

            <button
              onClick={placeTrade}
              disabled={placing || !hasActiveSub || allowanceExhausted || tradingBlocked}
              className="mt-5 w-full rounded-xl py-4 text-base font-black tracking-wide transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              style={{ background: "linear-gradient(135deg, #16C784, #0B8A5C)", color: "#04120B", boxShadow: "0 0 28px rgba(22,199,132,0.35)" }}
            >
              {placing ? "Opening your trade…" : "PLACE MAMBA TRADE"}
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
              Your trade opens live right away at the real market price and runs for 24 hours. After 24 hours it
              settles at the real price and any profit goes to your Mamba balance. Trade allowances are permitted
              executions, not guaranteed profits or returns.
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
                <div className="flex justify-between"><span style={{ color: DARK.dim }}>Execution</span><span className="font-bold" style={{ color: hasActiveSub ? DARK.green : DARK.gold }}>{hasActiveSub ? "Live — real market prices" : MAMBA_EXECUTION_PENDING_LABEL}</span></div>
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
                recorded automatically. Every trade you place opens live at the real market price, runs for 24 hours,
                and settles at the real price with any profit going to your Mamba balance.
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
                      {isCurrent ? "Current plan" : subscription ? "Add robot" : "ACTIVATE SUBSCRIPTION"}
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
                  {/* v2: Subscribe with a term — paid from the Mamba balance */}
                  <button
                    onClick={() => {
                      setSubscribePackage(pkg);
                      setSubscribeTerm("MONTHLY");
                      setSubscribeError(null);
                      setSubscribeShortfall(null);
                    }}
                    className="mt-2 w-full rounded-lg border py-2.5 text-sm font-black"
                    style={{ borderColor: "rgba(212,168,67,0.55)", color: DARK.gold, background: "rgba(212,168,67,0.08)" }}
                  >
                    Subscribe — choose a term
                  </button>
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
                <h3 className="text-lg font-black">{subscription ? "Add" : "Activate"} {selectedPackage.name}</h3>
                <div className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Price</span><span className="font-black">{formatMoney(selectedPackage.price_usd)} / month</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Duration</span><span className="font-bold">30 days</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Daily trades</span><span className="font-bold">{selectedPackage.trades_per_day} / day</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Mamba balance</span><span className="font-bold">{formatMoney(status?.mamba_balance ?? 0)}</span></div>
                  <div className="flex justify-between"><span style={{ color: DARK.dim }}>Expires</span><span className="font-bold">{new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString()}</span></div>
                </div>
                {insufficient && (
                  <div className="mt-4 rounded-xl border p-4" style={{ borderColor: "rgba(246,70,93,0.45)", background: "rgba(246,70,93,0.08)" }}>
                    <p className="flex items-center gap-2 font-black" style={{ color: DARK.red }}><XCircle className="h-4 w-4" /> INSUFFICIENT MAMBA BALANCE</p>
                    <div className="mt-2 space-y-1 text-sm">
                      <p style={{ color: DARK.dim }}>Mamba balance: <span className="font-bold" style={{ color: DARK.text }}>{formatMoney(insufficient.balance)}</span></p>
                      <p style={{ color: DARK.dim }}>Subscription price: <span className="font-bold" style={{ color: DARK.text }}>{formatMoney(insufficient.price)}</span></p>
                      <p style={{ color: DARK.dim }}>Still needed: <span className="font-bold" style={{ color: DARK.red }}>{formatMoney(insufficient.shortfall)}</span></p>
                    </div>
                    <button
                      onClick={scrollToDepositForm}
                      className="mt-3 w-full rounded-lg py-2.5 text-sm font-black"
                      style={{ background: DARK.gold, color: "#1A1405" }}
                    >
                      Go to the Mamba deposit form
                    </button>
                  </div>
                )}
                <p className="mt-3 text-[11px] leading-5" style={{ color: DARK.dim }}>
                  The price is deducted from your Mamba balance exactly once. You can own more than one robot at
                  once — each one is paid for separately from your Mamba balance. Trade allowances are permitted
                  executions, not guaranteed profits or returns.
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
          {/* v2: Subscribe with a term (paid from the Mamba balance) */}
          {subscribePackage && (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => !subscribeBusy && setSubscribePackage(null)}>
              <div
                className="w-full max-w-md rounded-2xl border p-6"
                style={{ borderColor: DARK.border, background: DARK.panel }}
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-lg font-black">Subscribe to {subscribePackage.name}</h3>
                <p className="mt-1 text-sm" style={{ color: DARK.dim }}>
                  Monthly price {formatMoney(subscribePackage.price_usd)} · {subscribePackage.trades_per_day} trades per day. Paid from your Mamba balance ({formatMoney(status?.mamba_balance ?? 0)} available).
                </p>
                <div className="mt-4 space-y-2">
                  {(Object.keys(MAMBA_V2_TERMS) as MambaTerm[]).map((term) => {
                    const info = MAMBA_V2_TERMS[term];
                    const total = termTotal(subscribePackage.price_usd, term);
                    const active = subscribeTerm === term;
                    return (
                      <button
                        key={term}
                        onClick={() => setSubscribeTerm(term)}
                        className="flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left"
                        style={{ borderColor: active ? DARK.gold : DARK.border, background: active ? "rgba(212,168,67,0.1)" : DARK.panel2 }}
                      >
                        <span>
                          <span className="block text-sm font-black" style={{ color: active ? DARK.gold : DARK.text }}>{info.label} · {info.days} days</span>
                          <span className="block text-xs" style={{ color: DARK.dim }}>{info.multiplier} · {info.note}</span>
                        </span>
                        <span className="text-base font-black tabular-nums">{formatMoney(total)}</span>
                      </button>
                    );
                  })}
                </div>
                {(subscribeError || subscribeShortfall) && (
                  <div className="mt-4 rounded-xl border p-4" style={{ borderColor: "rgba(246,70,93,0.45)", background: "rgba(246,70,93,0.08)" }}>
                    <p className="font-black" style={{ color: DARK.red }}>{subscribeError ?? "Unable to subscribe."}</p>
                    {subscribeShortfall && (
                      <div className="mt-2 space-y-1 text-sm">
                        <p style={{ color: DARK.dim }}>Mamba balance: <span className="font-bold" style={{ color: DARK.text }}>{formatMoney(subscribeShortfall.balance)}</span></p>
                        <p style={{ color: DARK.dim }}>Subscription price: <span className="font-bold" style={{ color: DARK.text }}>{formatMoney(subscribeShortfall.price)}</span></p>
                        <p style={{ color: DARK.dim }}>Still needed: <span className="font-bold" style={{ color: DARK.red }}>{formatMoney(subscribeShortfall.shortfall)}</span></p>
                        <button
                          onClick={scrollToDepositForm}
                          className="mt-3 w-full rounded-lg py-2.5 text-sm font-black"
                          style={{ background: DARK.gold, color: "#1A1405" }}
                        >
                          Go to the Mamba deposit form
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <p className="mt-3 text-[11px] leading-5" style={{ color: DARK.dim }}>
                  The total is deducted from your Mamba balance exactly once. Trade allowances are permitted executions,
                  not guaranteed profits or returns.
                </p>
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => setSubscribePackage(null)}
                    disabled={subscribeBusy}
                    className="flex-1 rounded-lg border py-3 text-sm font-bold"
                    style={{ borderColor: DARK.border, color: DARK.dim }}
                  >
                    Cancel
                  </button>
                  {!subscribeShortfall && (
                    <button
                      onClick={() => void subscribeWithTerm()}
                      disabled={subscribeBusy}
                      className="flex-1 rounded-lg py-3 text-sm font-black disabled:opacity-50"
                      style={{ background: "linear-gradient(135deg, #D4A843, #B08A2E)", color: "#1A1405" }}
                    >
                      {subscribeBusy ? "Processing…" : `Confirm · ${formatMoney(termTotal(subscribePackage.price_usd, subscribeTerm))}`}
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
              Annual plans cost 12 × the monthly price and require company approval. Submit a request below;
              after approval, the company activates it and your wallet is charged once.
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
