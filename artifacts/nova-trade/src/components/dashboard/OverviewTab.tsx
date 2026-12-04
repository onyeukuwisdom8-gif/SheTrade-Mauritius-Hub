import { useEffect, useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  BarChart3,
  Eye,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Bell,
  Mail,
  LineChart,
  Coins,
  Bitcoin,
  DollarSign,
  PieChart,
  Shield,
  Zap,
  ArrowRight,
  Plus,
  Receipt,
  ClipboardList,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLiveValuation } from '@/lib/use-live-valuation';
import { supabase } from '@/lib/supabase';
import { forexEngine, formatPrice, INSTRUMENTS, type PriceTick } from '@/lib/forex-engine';
import type { DashboardTab } from '@/components/dashboard/DashboardShell';
import MambaOverviewCard from '@/components/dashboard/MambaOverviewCard';
import { useQuery } from '@tanstack/react-query';
import { formatMoney } from '@/lib/money';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface Account {
  account_number: string | null;
  currency: string;
  available_balance: number;
  cash_balance?: number;
  total_balance: number;
  pending_balance: number;
  total_deposits: number;
  total_withdrawals: number;
  total_profit: number;
}

interface PortfolioOverride {
  cash_balance: number;
  total_balance: number;
  starting_balance: number;
  trading_balance?: number;
  admin_total_balance_override: number | null;
  admin_cash_balance: number | null;
  admin_starting_balance: number | null;
  admin_trading_balance: number | null;
  admin_equity_override: number | null;
  admin_pnl_override: number | null;
  admin_portfolio_value_override: number | null;
  admin_override_active: boolean;
}

interface Position {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  entry_price: number;
  status: string;
  created_at: string;
  closed_at: string | null;
}

interface Props {
  onNavigate: (tab: DashboardTab) => void;
  refreshKey: number;
}

const INSTRUMENT_CATEGORIES = INSTRUMENTS.reduce<Record<string, string>>((acc, i) => {
  acc[i.symbol] = i.category;
  return acc;
}, {});

function pnlClass(v: number): string {
  return v >= 0 ? 'text-bull' : 'text-bear';
}

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default function OverviewTab({ onNavigate, refreshKey }: Props) {
  const { user, profile, loadDashboard } = useAuth();
  const [positions, setPositions] = useState<Position[]>([]);
  const [recentActivity, setRecentActivity] = useState<Position[]>([]);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [unreadMsgs, setUnreadMsgs] = useState(0);
  const [showWelcome, setShowWelcome] = useState(false);
  const [loading, setLoading] = useState(true);
  const [secondaryError, setSecondaryError] = useState<string | null>(null);
  const dashboardQuery = useQuery({
    queryKey: ['/api/nova/dashboard'],
    queryFn: async () => {
      const result = await loadDashboard();
      if (!result.data) throw new Error(result.error ?? 'Unable to load dashboard.');
      return result.data;
    },
    enabled: Boolean(user),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const account = (dashboardQuery.data?.account ?? null) as Account | null;
  const portfolio = (dashboardQuery.data?.portfolio ?? null) as PortfolioOverride | null;
  const liveValuation = useLiveValuation(dashboardQuery.data?.valuation ?? null);
  const currency = account?.currency ?? profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);

  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      setSecondaryError(null);
      const [posRes, activityRes, notifRes, msgRes] = await Promise.all([
        supabase.from('positions').select('id, symbol, side, size, entry_price, status, created_at, closed_at').eq('user_id', user.id).eq('status', 'open').order('created_at', { ascending: false }).limit(5),
        supabase.from('positions').select('id, symbol, side, size, entry_price, status, created_at, closed_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(6),
        fetch('/api/notifications?unread=true', { credentials: 'include', cache: 'no-store' })
          .then(async (response) => {
            const body = await response.json();
            return { count: response.ok ? Number(body.count ?? 0) : 0, error: response.ok ? null : (body.error ?? 'Unable to load notifications.') };
          })
          .catch(() => ({ count: 0, error: 'Unable to reach notifications.' })),
        supabase.from('messages').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('user_read', false).eq('from_admin', true),
      ]);

      const failure = posRes.error ?? activityRes.error ?? msgRes.error ?? notifRes.error;
      if (failure) {
        setSecondaryError(typeof failure === 'string' ? failure : failure.message);
        setLoading(false);
        return;
      }
      if (posRes.data) setPositions(posRes.data as Position[]);
      if (activityRes.data) setRecentActivity(activityRes.data as Position[]);
      setUnreadNotifs(notifRes.count ?? 0);
      setUnreadMsgs(msgRes.count ?? 0);
      setLoading(false);
    };
    loadData();
  }, [user, refreshKey]);

  useEffect(() => {
    const unsub = forexEngine.subscribeAll((tick) => {
      setPrices((prev) => {
        const next = new Map(prev);
        next.set(tick.symbol, tick);
        return next;
      });
    });
    return unsub;
  }, []);

  const displayName = profile?.username || profile?.first_name || 'Trader';
  const firstName = profile?.first_name || '';
  const welcomeKey = user ? `shetrade-welcome-${user.id}` : '';

  useEffect(() => {
    if (!user?.created_at || !welcomeKey) return;
    const accountAge = Date.now() - new Date(user.created_at).getTime();
    setShowWelcome(accountAge < 24 * 60 * 60 * 1000 && localStorage.getItem(welcomeKey) !== 'dismissed');
  }, [user?.created_at, welcomeKey]);
  const override = portfolio?.admin_override_active ?? false;
  const effCash = override && portfolio?.admin_cash_balance != null ? portfolio.admin_cash_balance : (portfolio?.cash_balance ?? account?.available_balance ?? 0);
  const totalBalance = Number(account?.total_balance ?? portfolio?.total_balance ?? account?.cash_balance ?? portfolio?.cash_balance ?? 0);
  const displayedTotalBalance = Number.isFinite(totalBalance) ? totalBalance : 0;
  const effStarting = override && portfolio?.admin_starting_balance != null ? portfolio.admin_starting_balance : (portfolio?.starting_balance ?? account?.total_deposits ?? 0);

  const positionMetrics = useMemo(() => {
    const byCategory: Record<string, { value: number; pnl: number; count: number }> = {
      Forex: { value: 0, pnl: 0, count: 0 },
      Crypto: { value: 0, pnl: 0, count: 0 },
      Stocks: { value: 0, pnl: 0, count: 0 },
      Commodities: { value: 0, pnl: 0, count: 0 },
      Indices: { value: 0, pnl: 0, count: 0 },
    };

    for (const valued of liveValuation?.positions ?? []) {
      const cat = INSTRUMENT_CATEGORIES[valued.symbol] ?? 'Forex';
      if (byCategory[cat]) {
        byCategory[cat].value += valued.market_value;
        byCategory[cat].pnl += valued.unrealized_pnl;
        byCategory[cat].count += 1;
      }
    }

    return {
      marketValue: liveValuation?.market_value ?? 0,
      unrealizedPnl: liveValuation?.unrealized_pnl ?? 0,
      byCategory,
    };
  }, [liveValuation]);

  const effTrading = override && portfolio?.admin_trading_balance != null ? portfolio.admin_trading_balance : (portfolio?.trading_balance ?? 0);
  const completeBalance = effCash + effTrading + positionMetrics.marketValue;
  const equity = override && portfolio?.admin_equity_override != null ? portfolio.admin_equity_override : (liveValuation?.equity ?? completeBalance);
  const portfolioValue = override && portfolio?.admin_portfolio_value_override != null ? portfolio.admin_portfolio_value_override : positionMetrics.marketValue;
  const todayPnl = override && portfolio?.admin_pnl_override != null ? portfolio.admin_pnl_override : (account?.total_profit ?? 0);
  const todayPnlPct = effStarting > 0 ? (todayPnl / effStarting) * 100 : 0;
  const isProfit = todayPnl >= 0;

  const topMovers = useMemo(() => {
    return INSTRUMENTS
      .map((inst) => {
        const tick = prices.get(inst.symbol);
        if (!tick) return null;
        const pct = tick.change;
        return { symbol: inst.symbol, bid: tick.bid, pct, category: inst.category };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
      .slice(0, 4);
  }, [prices]);

  if (dashboardQuery.isLoading || loading) return <DashboardLoadingState />;
  if (dashboardQuery.isError) return <DashboardErrorState message={dashboardQuery.error instanceof Error ? dashboardQuery.error.message : 'Dashboard data is temporarily unavailable.'} onRetry={() => void dashboardQuery.refetch()} />;
  if (secondaryError) return <DashboardErrorState message={secondaryError} onRetry={() => { setLoading(true); window.dispatchEvent(new Event('nova:account-updated')); }} />;

  const quickActions: { icon: typeof BarChart3; label: string; desc: string; tab: DashboardTab; color: string; bg: string }[] = [
    { icon: BarChart3, label: 'Trade', desc: 'Open a new position', tab: 'trade', color: 'text-gold-300', bg: 'bg-gold-500/10' },
    { icon: Eye, label: 'Watchlist', desc: 'Track your markets', tab: 'watchlist', color: 'text-bull', bg: 'bg-bull/10' },
    { icon: Wallet, label: 'Wallet', desc: 'Deposit & withdraw', tab: 'wallet', color: 'text-gold-300', bg: 'bg-gold-500/10' },
    { icon: ClipboardList, label: 'Orders', desc: 'Pending & filled', tab: 'orders', color: 'text-bull', bg: 'bg-bull/10' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      {/* Greeting */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink">
            {firstName ? `Welcome, ${firstName}` : `Welcome back, ${displayName}`}
          </h1>
          <p className="text-sm text-ink-soft/50 mt-0.5">Here's your account overview.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-bull/10 text-bull border border-bull/20">
            <Shield className="w-3.5 h-3.5" />
            {account?.account_number ?? 'Account pending'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-gold-500/10 text-gold-300 border border-gold-500/20">
            <Zap className="w-3.5 h-3.5" />
            {account?.currency ?? 'USD'} account
          </span>
        </div>
      </div>

      {showWelcome && (
        <div className="relative overflow-hidden rounded-2xl border border-gold-500/25 bg-gradient-to-r from-gold-500/10 via-surface-2 to-bull/5 p-5 sm:p-6">
          <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-gold-400/10 blur-2xl" />
          <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-11 h-11 rounded-xl bg-gold-400/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-gold-300" />
            </div>
            <div className="flex-1">
              <div className="text-sm font-bold text-ink">Your trading account is ready</div>
              <p className="text-xs text-ink-soft/55 mt-1">Your account is ready. Explore the markets or place your first practice trade with your available balance of {money(effCash)}.</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button onClick={() => onNavigate('trade')} className="px-4 py-2 rounded-lg bg-gold-300 text-navy-950 text-xs font-bold hover:bg-gold-200 transition-colors">Start trading</button>
              <button
                onClick={() => {
                  localStorage.setItem(welcomeKey, 'dismissed');
                  setShowWelcome(false);
                }}
                className="text-xs font-medium text-ink-soft/45 hover:text-ink transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAMBA ROBOT — prominent section on every user's dashboard */}
      <MambaOverviewCard onNavigate={onNavigate} />

      {/* Hero balance card */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-surface-2 via-surface-2 to-gold-500/5 p-6 sm:p-8">
        <div className="absolute top-0 right-0 w-64 h-64 bg-gold-500/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />
        <div className="relative flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-10">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-3">
              <Wallet className="w-5 h-5 text-gold-300" />
              <span className="text-sm font-medium text-ink-soft/60 uppercase tracking-wider">Total Balance</span>
            </div>
            <div className="flex items-baseline gap-2 mb-4">
              <span className="text-4xl sm:text-5xl font-bold text-ink font-mono tracking-tight">{money(displayedTotalBalance)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold ${isProfit ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>
                {isProfit ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                {pnlSign(todayPnl)}{money(todayPnl)}
                <span className="text-xs opacity-70">({pnlSign(todayPnlPct)}{todayPnlPct.toFixed(2)}%)</span>
              </div>
              <span className="text-xs text-ink-soft/40">Today's P/L</span>
            </div>
          </div>

          {/* Mini balance breakdown */}
          <div className="grid grid-cols-3 gap-3 lg:gap-4 lg:border-l lg:border-border lg:pl-8 lg:min-w-[400px]">
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <DollarSign className="w-3.5 h-3.5 text-ink-soft/40" />
                <span className="text-[11px] font-medium text-ink-soft/50 uppercase tracking-wide">Cash</span>
              </div>
              <div className="text-base sm:text-lg font-bold text-ink font-mono">{money(effCash)}</div>
            </div>
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <PieChart className="w-3.5 h-3.5 text-ink-soft/40" />
                <span className="text-[11px] font-medium text-ink-soft/50 uppercase tracking-wide">Positions</span>
              </div>
              <div className="text-base sm:text-lg font-bold text-ink font-mono">{money(portfolioValue)}</div>
            </div>
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <Activity className="w-3.5 h-3.5 text-ink-soft/40" />
                <span className="text-[11px] font-medium text-ink-soft/50 uppercase tracking-wide">Unrealized</span>
              </div>
              <div className={`text-base sm:text-lg font-bold font-mono ${pnlClass(positionMetrics.unrealizedPnl)}`}>
                {pnlSign(positionMetrics.unrealizedPnl)}{money(positionMetrics.unrealizedPnl)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {quickActions.map((action) => (
          <button
            key={action.label}
            onClick={() => onNavigate(action.tab)}
            className="group flex flex-col gap-3 bg-surface-2 rounded-xl border border-border p-4 sm:p-5 hover:border-gold-500/40 hover:shadow-lg hover:shadow-gold-500/5 transition-all text-left"
          >
            <div className={`w-10 h-10 rounded-lg ${action.bg} flex items-center justify-center`}>
              <action.icon className={`w-5 h-5 ${action.color}`} />
            </div>
            <div>
              <div className="text-sm font-bold text-ink">{action.label}</div>
              <div className="text-xs text-ink-soft/40 mt-0.5">{action.desc}</div>
            </div>
            <ArrowRight className="w-4 h-4 text-ink-soft/30 group-hover:text-gold-300 group-hover:translate-x-0.5 transition-all" />
          </button>
        ))}
      </div>

      {/* Secondary stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        {[
          { icon: LineChart, label: 'Equity', value: money(equity) },
          { icon: Receipt, label: 'Total Deposits', value: money(effStarting) },
          { icon: BarChart3, label: 'Open Positions', value: `${positions.length}` },
          { icon: Bell, label: 'Alerts', value: `${unreadNotifs + unreadMsgs}`, highlight: unreadNotifs + unreadMsgs > 0 },
        ].map((s) => (
          <div key={s.label} className="bg-surface-2 rounded-xl border border-border p-4">
            <div className="flex items-center gap-2 mb-2">
              <s.icon className="w-4 h-4 text-ink-soft/40" />
              <span className="text-xs font-medium text-ink-soft/50">{s.label}</span>
              {s.highlight && (
                <span className="ml-auto w-2 h-2 rounded-full bg-gold-400 animate-pulse" />
              )}
            </div>
            <div className="text-lg font-bold text-ink font-mono">{s.value}</div>
          </div>
        ))}
      </div>

      {/* Market movers + Category breakdown */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Top movers */}
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-gold-300" />
              <h2 className="text-sm font-bold text-ink">Top Movers</h2>
            </div>
            <button onClick={() => onNavigate('markets')} className="text-xs font-medium text-gold-300 hover:text-gold-200 flex items-center gap-1">
              Markets <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {topMovers.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <LineChart className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" />
              <p className="text-xs text-ink-soft/40">Loading live prices...</p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {topMovers.map((m) => {
                const up = m.pct >= 0;
                return (
                  <div key={m.symbol} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-3/30 transition-colors">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-ink">{m.symbol}</div>
                      <div className="text-[10px] text-ink-soft/40 font-medium uppercase">{m.category}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-mono font-semibold text-ink">{formatPrice(m.symbol, m.bid)}</div>
                      <div className={`text-xs font-mono ${up ? 'text-bull' : 'text-bear'}`}>
                        {up ? '+' : ''}{m.pct.toFixed(2)}%
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Category breakdown */}
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-2">
              <PieChart className="w-4 h-4 text-gold-300" />
              <h2 className="text-sm font-bold text-ink">Portfolio Breakdown</h2>
            </div>
            <button onClick={() => onNavigate('portfolio')} className="text-xs font-medium text-gold-300 hover:text-gold-200 flex items-center gap-1">
              Details <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="p-4 space-y-3">
            {[
              { icon: DollarSign, label: 'Forex', data: positionMetrics.byCategory.Forex, accent: 'text-bull' },
              { icon: Bitcoin, label: 'Crypto', data: positionMetrics.byCategory.Crypto, accent: 'text-gold-300' },
              { icon: Coins, label: 'Stocks', data: positionMetrics.byCategory.Stocks, accent: 'text-bull' },
            ].map((c) => {
              const has = c.data.count > 0;
              const pct = portfolioValue > 0 ? (c.data.value / portfolioValue) * 100 : 0;
              return (
                <div key={c.label} className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-surface-3 flex items-center justify-center shrink-0">
                    <c.icon className={`w-4 h-4 ${c.accent}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-medium text-ink">{c.label}</span>
                      <span className="text-xs font-mono text-ink-soft/50">
                        {has ? money(c.data.value) : '—'}
                      </span>
                    </div>
                    {has ? (
                      <div className="h-1.5 rounded-full bg-surface-3 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${c.data.pnl >= 0 ? 'bg-bull/60' : 'bg-bear/60'}`}
                          style={{ width: `${Math.max(pct, 3)}%` }}
                        />
                      </div>
                    ) : (
                      <div className="text-[11px] text-ink-soft/30">No positions</div>
                    )}
                  </div>
                  {has && (
                    <div className={`text-xs font-mono font-semibold shrink-0 ${pnlClass(c.data.pnl)}`}>
                      {pnlSign(c.data.pnl)}{money(c.data.pnl)}
                    </div>
                  )}
                </div>
              );
            })}
            {positions.length === 0 && (
              <div className="pt-2 pb-1 text-center">
                <p className="text-xs text-ink-soft/40 mb-3">No positions yet. Start trading to see your allocation.</p>
                <button onClick={() => onNavigate('trade')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-gold-300 hover:text-gold-200">
                  <Plus className="w-4 h-4" /> Open first position
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Open positions + Recent activity */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Open positions preview */}
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <h2 className="text-sm font-bold text-ink">Open Positions</h2>
            <button onClick={() => onNavigate('positions')} className="text-xs font-medium text-gold-300 hover:text-gold-200 flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {positions.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <BarChart3 className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
              <p className="text-sm text-ink-soft/50">No open positions.</p>
              <button onClick={() => onNavigate('trade')} className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-gold-300 hover:text-gold-200">
                <Plus className="w-4 h-4" /> Start trading
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Symbol</th>
                    <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Side</th>
                    <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Size</th>
                    <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Entry</th>
                    <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Current</th>
                    <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((p) => {
                    const valued = liveValuation?.positions.find((item) => item.id === p.id);
                    const current = valued?.mark_price ?? p.entry_price;
                    const pnlVal = valued?.unrealized_pnl ?? 0;
                    const pos = pnlVal >= 0;
                    return (
                      <tr key={p.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                        <td className="px-5 py-3 font-bold text-ink">{p.symbol}</td>
                        <td className="px-4 py-3">
                          <span className={`text-xs font-bold px-2 py-1 rounded ${p.side === 'long' ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>
                            {p.side.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{p.size.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{formatPrice(p.symbol, p.entry_price)}</td>
                        <td className="px-5 py-3 text-right font-mono text-ink">{valued ? formatPrice(p.symbol, current) : '—'}</td>
                        <td className="px-5 py-3 text-right hidden sm:table-cell">
                          <span className={`inline-flex items-center gap-1 font-mono font-semibold text-xs ${pos ? 'text-bull' : 'text-bear'}`}>
                            {pos ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                            {pos ? '+' : ''}{money(pnlVal)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent activity */}
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <h2 className="text-sm font-bold text-ink">Recent Activity</h2>
            <button onClick={() => onNavigate('history')} className="text-xs font-medium text-gold-300 hover:text-gold-200 flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {recentActivity.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <Activity className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
              <p className="text-sm text-ink-soft/50">No recent activity yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {recentActivity.map((p) => {
                const tick = prices.get(p.symbol);
                const current = tick?.bid ?? p.entry_price;
                const diff = p.side === 'long' ? (current - p.entry_price) : (p.entry_price - current);
                const pnlVal = diff * p.size;
                const isOpen = p.status === 'open';
                const cat = INSTRUMENT_CATEGORIES[p.symbol] ?? 'Forex';
                return (
                  <div key={p.id} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-3/30 transition-colors">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${p.side === 'long' ? 'bg-bull/10' : 'bg-bear/10'}`}>
                      {p.side === 'long' ? <TrendingUp className="w-4 h-4 text-bull" /> : <TrendingDown className="w-4 h-4 text-bear" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-ink">{p.symbol}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-3 text-ink-soft/50 font-medium">{cat}</span>
                      </div>
                      <div className="text-xs text-ink-soft/50">
                        {p.side === 'long' ? 'Bought' : 'Sold'} {p.size.toLocaleString()} · {timeAgo(p.created_at)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-sm font-mono font-semibold ${isOpen ? pnlClass(pnlVal) : 'text-ink-soft/60'}`}>
                        {isOpen ? `${pnlSign(pnlVal)}${money(pnlVal)}` : 'Closed'}
                      </div>
                      {isOpen && (
                        <div className="text-[10px] text-ink-soft/40 font-medium uppercase">{p.status}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Notifications + Messages strip */}
      {(unreadNotifs > 0 || unreadMsgs > 0) && (
        <div className="grid sm:grid-cols-2 gap-4">
          {unreadNotifs > 0 && (
            <button onClick={() => onNavigate('notifications')} className="flex items-center gap-3 bg-surface-2 rounded-xl border border-gold-500/20 p-4 hover:border-gold-500/40 transition-colors text-left">
              <div className="w-10 h-10 rounded-lg bg-gold-500/10 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5 text-gold-300" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-ink">{unreadNotifs} unread notification{unreadNotifs !== 1 ? 's' : ''}</div>
                <div className="text-xs text-ink-soft/40">Tap to view</div>
              </div>
              <ArrowRight className="w-4 h-4 text-ink-soft/30" />
            </button>
          )}
          {unreadMsgs > 0 && (
            <button onClick={() => onNavigate('messages')} className="flex items-center gap-3 bg-surface-2 rounded-xl border border-bull/20 p-4 hover:border-bull/40 transition-colors text-left">
              <div className="w-10 h-10 rounded-lg bg-bull/10 flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5 text-bull" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-ink">{unreadMsgs} unread message{unreadMsgs !== 1 ? 's' : ''}</div>
                <div className="text-xs text-ink-soft/40">Tap to view</div>
              </div>
              <ArrowRight className="w-4 h-4 text-ink-soft/30" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
