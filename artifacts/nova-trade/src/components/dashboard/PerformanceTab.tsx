import { useEffect, useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Target,
  Award,
  Activity,
  Percent,
  DollarSign,
  BarChart3,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { INSTRUMENTS } from '@/lib/forex-engine';
import { formatMoney } from '@/lib/money';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface Position {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  entry_price: number;
  exit_price: number | null;
  pnl: number | null;
  status: string;
  created_at: string;
  closed_at: string | null;
}

interface Portfolio {
  cash_balance: number;
  starting_balance: number;
  trading_balance: number;
  created_at: string;
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function pnlColor(v: number): string {
  return v >= 0 ? 'text-bull' : 'text-bear';
}

export default function PerformanceTab() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const [positions, setPositions] = useState<Position[]>([]);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const refresh = () => setRefreshKey((value) => value + 1);
    window.addEventListener('nova:account-updated', refresh);
    return () => {
      window.removeEventListener('nova:account-updated', refresh);
    };
  }, [user]);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      setLoadError(null);
      const [posRes, portRes] = await Promise.all([
        supabase.from('positions').select('id, symbol, side, size, entry_price, exit_price, pnl, status, created_at, closed_at').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('portfolios').select('cash_balance, starting_balance, trading_balance, created_at').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1).maybeSingle(),
      ]);
      const failure = posRes.error ?? portRes.error;
      if (failure) {
        setLoadError(failure.message);
        setLoading(false);
        return;
      }
      setPositions((posRes.data as Position[]) ?? []);
      if (portRes.data) setPortfolio(portRes.data as Portfolio);
      setLoading(false);
    };
    load();
  }, [user, refreshKey]);

  const stats = useMemo(() => {
    const totalTrades = positions.length;
    let openCount = 0;
    let closedCount = 0;
    let wins = 0;
    let losses = 0;
    let totalPnl = 0;
    let totalVolume = 0;
    let bestTrade = 0;
    let worstTrade = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let avgWin = 0;
    let avgLoss = 0;
    let largestWinStreak = 0;
    let largestLossStreak = 0;
    let currentStreak = 0;
    let currentStreakType: 'win' | 'loss' | null = null;

    const closedChronological = [...positions]
      .filter((p) => p.status === 'closed' && p.exit_price != null)
      .sort((a, b) => new Date(a.closed_at ?? a.created_at).getTime() - new Date(b.closed_at ?? b.created_at).getTime());

    for (const p of closedChronological) {
      const pnl = Number(p.pnl ?? 0);
      totalPnl += pnl;
      totalVolume += p.size * p.entry_price;

      if (pnl >= 0) {
        wins++;
        grossProfit += pnl;
        avgWin += pnl;
        if (currentStreakType === 'win') {
          currentStreak++;
        } else {
          currentStreakType = 'win';
          currentStreak = 1;
        }
        if (currentStreak > largestWinStreak) largestWinStreak = currentStreak;
      } else {
        losses++;
        grossLoss += Math.abs(pnl);
        avgLoss += Math.abs(pnl);
        if (currentStreakType === 'loss') {
          currentStreak++;
        } else {
          currentStreakType = 'loss';
          currentStreak = 1;
        }
        if (currentStreak > largestLossStreak) largestLossStreak = currentStreak;
      }

      if (pnl > bestTrade) bestTrade = pnl;
      if (pnl < worstTrade) worstTrade = pnl;
    }

    positions.forEach((p) => {
      if (p.status === 'open') openCount++;
      else if (p.status === 'closed') closedCount++;
    });

    const winRate = closedCount > 0 && (wins + losses) > 0 ? (wins / (wins + losses)) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
    const avgTrade = closedCount > 0 ? totalPnl / closedCount : 0;
    const avgWinVal = wins > 0 ? avgWin / wins : 0;
    const avgLossVal = losses > 0 ? avgLoss / losses : 0;
    const expectancy = (winRate / 100) * avgWinVal - (1 - winRate / 100) * avgLossVal;
    const payoffRatio = avgLossVal > 0 ? avgWinVal / avgLossVal : 0;

    return {
      totalTrades, openCount, closedCount, wins, losses, totalPnl, totalVolume,
      bestTrade, worstTrade, winRate, profitFactor, avgTrade, avgWin: avgWinVal, avgLoss: avgLossVal,
      grossProfit, grossLoss, expectancy, payoffRatio, largestWinStreak, largestLossStreak,
    };
  }, [positions]);

  // Equity curve data (cumulative P/L over closed trades)
  const equityCurve = useMemo(() => {
    const closed = positions
      .filter((p) => p.status === 'closed' && p.exit_price != null)
      .sort((a, b) => new Date(a.closed_at ?? a.created_at).getTime() - new Date(b.closed_at ?? b.created_at).getTime());

    const startingBalance = Number(portfolio?.starting_balance ?? 0);
    let cumulative = startingBalance;
    const points: { x: number; y: number; label: string }[] = [{ x: 0, y: startingBalance, label: 'Start' }];

    closed.forEach((p, i) => {
      cumulative += Number(p.pnl ?? 0);
      points.push({
        x: i + 1,
        y: cumulative,
        label: new Date(p.closed_at ?? p.created_at).toLocaleDateString(),
      });
    });

    return points;
  }, [positions, portfolio]);

  // Performance by symbol
  const bySymbol = useMemo(() => {
    const map: Record<string, { trades: number; wins: number; pnl: number; volume: number }> = {};
    positions.forEach((p) => {
      if (p.status !== 'closed') return;
      if (!map[p.symbol]) map[p.symbol] = { trades: 0, wins: 0, pnl: 0, volume: 0 };
      const pnl = Number(p.pnl ?? 0);
      map[p.symbol].trades++;
      map[p.symbol].pnl += pnl;
      map[p.symbol].volume += p.size * p.entry_price;
      if (pnl >= 0) map[p.symbol].wins++;
    });
    return Object.entries(map).sort((a, b) => b[1].pnl - a[1].pnl);
  }, [positions]);

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); setRefreshKey((value) => value + 1); }} />;

  const metricCards = [
    { icon: BarChart3, label: 'Total Trades', value: stats.totalTrades.toString(), color: 'text-ink' },
    { icon: Target, label: 'Win Rate', value: `${stats.winRate.toFixed(1)}%`, color: stats.winRate >= 50 ? 'text-bull' : 'text-bear' },
    { icon: TrendingUp, label: 'Wins', value: stats.wins.toString(), color: 'text-bull' },
    { icon: TrendingDown, label: 'Losses', value: stats.losses.toString(), color: 'text-bear' },
    { icon: DollarSign, label: 'Net P/L', value: `${pnlSign(stats.totalPnl)}${money(stats.totalPnl)}`, color: stats.totalPnl >= 0 ? 'text-bull' : 'text-bear' },
    { icon: Activity, label: 'Profit Factor', value: stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2), color: stats.profitFactor >= 1 ? 'text-bull' : 'text-bear' },
    { icon: Percent, label: 'Avg Trade', value: `${pnlSign(stats.avgTrade)}${money(stats.avgTrade)}`, color: stats.avgTrade >= 0 ? 'text-bull' : 'text-bear' },
    { icon: Zap, label: 'Expectancy', value: `${pnlSign(stats.expectancy)}${money(stats.expectancy)}`, color: stats.expectancy >= 0 ? 'text-bull' : 'text-bear' },
    { icon: Award, label: 'Best Trade', value: stats.bestTrade !== 0 ? `${pnlSign(stats.bestTrade)}${money(stats.bestTrade)}` : '—', color: 'text-bull' },
    { icon: TrendingDown, label: 'Worst Trade', value: stats.worstTrade !== 0 ? `-${money(Math.abs(stats.worstTrade))}` : '—', color: 'text-bear' },
    { icon: TrendingUp, label: 'Avg Win', value: stats.avgWin > 0 ? money(stats.avgWin) : '—', color: 'text-bull' },
    { icon: TrendingDown, label: 'Avg Loss', value: stats.avgLoss > 0 ? `-${money(stats.avgLoss)}` : '—', color: 'text-bear' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 pb-24 lg:pb-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Performance</h1>
        <p className="text-sm text-ink-soft/50">Detailed trading analytics and performance metrics.</p>
      </div>

      {stats.closedCount === 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <BarChart3 className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">
            No closed trades yet. Close some positions to see your performance analytics here.
          </p>
        </div>
      ) : (
        <>
          {/* Metrics grid */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {metricCards.map((m) => (
              <div key={m.label} className="bg-surface-2 rounded-xl border border-border p-5">
                <div className="flex items-center gap-2 mb-3">
                  <m.icon className={`w-4 h-4 ${m.color}`} />
                  <span className="text-xs font-medium text-ink-soft/50">{m.label}</span>
                </div>
                <div className={`text-lg sm:text-xl font-bold font-mono ${m.color}`}>{m.value}</div>
              </div>
            ))}
          </div>

          {/* Equity curve */}
          {equityCurve.length > 1 && (
            <div className="bg-surface-2 rounded-xl border border-border p-5">
              <h2 className="text-sm font-bold text-ink mb-4">Equity Curve</h2>
              <EquityCurveChart points={equityCurve} startingBalance={Number(portfolio?.starting_balance ?? 0)} currency={currency} />
            </div>
          )}

          {/* Streaks & ratios */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface-2 rounded-xl border border-border p-5">
              <div className="text-xs font-medium text-ink-soft/50 mb-2">Win Streak</div>
              <div className="text-xl font-bold text-bull font-mono">{stats.largestWinStreak}</div>
            </div>
            <div className="bg-surface-2 rounded-xl border border-border p-5">
              <div className="text-xs font-medium text-ink-soft/50 mb-2">Loss Streak</div>
              <div className="text-xl font-bold text-bear font-mono">{stats.largestLossStreak}</div>
            </div>
            <div className="bg-surface-2 rounded-xl border border-border p-5">
              <div className="text-xs font-medium text-ink-soft/50 mb-2">Payoff Ratio</div>
              <div className="text-xl font-bold text-ink font-mono">{stats.payoffRatio.toFixed(2)}</div>
            </div>
            <div className="bg-surface-2 rounded-xl border border-border p-5">
              <div className="text-xs font-medium text-ink-soft/50 mb-2">Total Volume</div>
              <div className="text-xl font-bold text-ink font-mono">{money(stats.totalVolume)}</div>
            </div>
          </div>

          {/* By symbol breakdown */}
          {bySymbol.length > 0 && (
            <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
              <div className="px-5 py-4 border-b border-border">
                <h2 className="text-sm font-bold text-ink">Performance by Instrument</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Symbol</th>
                      <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Trades</th>
                      <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Win Rate</th>
                      <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Volume</th>
                      <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Net P/L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bySymbol.map(([symbol, data]) => (
                      <tr key={symbol} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                        <td className="px-5 py-3">
                          <div className="font-bold text-ink">{symbol}</div>
                          <div className="text-[10px] text-ink-soft/40">{INSTRUMENT_MAP.get(symbol)?.name ?? ''}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{data.trades}</td>
                        <td className="px-4 py-3 text-right font-mono text-ink-soft/70">
                          {data.trades > 0 ? `${((data.wins / data.trades) * 100).toFixed(0)}%` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-ink-soft/70 hidden sm:table-cell">{money(data.volume)}</td>
                        <td className="px-5 py-3 text-right">
                          <span className={`font-mono font-bold text-xs ${pnlColor(data.pnl)}`}>
                            {pnlSign(data.pnl)}{money(data.pnl)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── Equity Curve Chart ─────────────────────────────────────────────────────

function EquityCurveChart({ points, startingBalance, currency }: { points: { x: number; y: number; label: string }[]; startingBalance: number; currency: string }) {
  const width = 800;
  const height = 200;
  const padding = { top: 20, right: 20, bottom: 30, left: 60 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const values = points.map((p) => p.y);
  const minVal = Math.min(...values, startingBalance);
  const maxVal = Math.max(...values, startingBalance);
  const range = maxVal - minVal || 1;

  const xScale = (i: number) => padding.left + (i / (points.length - 1 || 1)) * chartW;
  const yScale = (v: number) => padding.top + ((maxVal - v) / range) * chartH;

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)},${yScale(p.y)}`).join(' ');
  const areaD = `${pathD} L ${xScale(points.length - 1)},${padding.top + chartH} L ${padding.left},${padding.top + chartH} Z`;

  const isPositive = points[points.length - 1].y >= startingBalance;
  const lineColor = isPositive ? '#16C784' : '#EA3943';

  // Grid lines
  const gridLines = 4;

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ minWidth: '400px' }}>
        <defs>
          <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={lineColor} stopOpacity="0.2" />
            <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Grid */}
        {Array.from({ length: gridLines + 1 }).map((_, i) => {
          const y = padding.top + (chartH / gridLines) * i;
          const val = maxVal - (range / gridLines) * i;
          return (
            <g key={i}>
              <line x1={padding.left} y1={y} x2={padding.left + chartW} y2={y} stroke="currentColor" strokeWidth="0.5" className="text-ink-soft/10" />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" className="text-ink-soft/40" fontSize="10" fontFamily="monospace">
                {formatMoney(val, currency)}
              </text>
            </g>
          );
        })}

        {/* Starting balance line */}
        <line
          x1={padding.left}
          y1={yScale(startingBalance)}
          x2={padding.left + chartW}
          y2={yScale(startingBalance)}
          stroke="#D4A843"
          strokeWidth="1"
          strokeDasharray="4 4"
          opacity="0.5"
        />

        {/* Area + line */}
        <path d={areaD} fill="url(#equityGrad)" />
        <path d={pathD} fill="none" stroke={lineColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

        {/* End point */}
        <circle cx={xScale(points.length - 1)} cy={yScale(points[points.length - 1].y)} r="4" fill={lineColor} />
      </svg>
    </div>
  );
}
