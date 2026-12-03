import { useEffect, useState, useMemo } from 'react';
import {
  TrendingUp,
  Wallet,
  DollarSign,
  Bitcoin,
  Coins,
  PieChart,
  BarChart3,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { forexEngine, formatPrice, INSTRUMENTS, type PriceTick, type InstrumentCategory } from '@/lib/forex-engine';
import { useTheme } from '@/lib/theme-context';

interface Position {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  entry_price: number;
  exit_price: number | null;
  status: string;
  created_at: string;
  closed_at: string | null;
}

interface Portfolio {
  cash_balance: number;
  starting_balance: number;
  admin_cash_balance: number | null;
  admin_starting_balance: number | null;
  admin_trading_balance: number | null;
  admin_equity_override: number | null;
  admin_pnl_override: number | null;
  admin_portfolio_value_override: number | null;
  admin_override_active: boolean;
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

function money(v: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function pnlColor(v: number): string {
  return v >= 0 ? '#16C784' : '#EA3943';
}

const CATEGORY_META: Record<InstrumentCategory, { icon: typeof DollarSign; color: string; bg: string }> = {
  Forex: { icon: DollarSign, color: '#D4A843', bg: 'rgba(212,168,67,0.15)' },
  Crypto: { icon: Bitcoin, color: '#F7931A', bg: 'rgba(247,147,26,0.15)' },
  Stocks: { icon: Coins, color: '#16C784', bg: 'rgba(22,199,132,0.15)' },
  Commodities: { icon: DollarSign, color: '#E5C042', bg: 'rgba(229,192,66,0.15)' },
  Indices: { icon: BarChart3, color: '#4DA3FF', bg: 'rgba(77,163,255,0.15)' },
};

export default function PortfolioTab() {
  const { user } = useAuth();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [openPositions, setOpenPositions] = useState<Position[]>([]);
  const [closedPositions, setClosedPositions] = useState<Position[]>([]);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [loading, setLoading] = useState(true);

  const c = useMemo(
    () => ({
      bg: isDark ? '#070A12' : '#F8FAFC',
      panel: isDark ? '#0D1320' : '#FFFFFF',
      panel2: isDark ? '#10182A' : '#F1F5F9',
      border: isDark ? '#1A2235' : '#E2E8F0',
      text: isDark ? '#FFFFFF' : '#1F2937',
      textDim: isDark ? '#6B7280' : '#94A3B8',
      hover: isDark ? '#131A2A' : '#F1F5F9',
    }),
    [isDark],
  );

  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      const [portRes, openRes, closedRes] = await Promise.all([
        supabase.from('portfolios').select('cash_balance, starting_balance, admin_cash_balance, admin_starting_balance, admin_trading_balance, admin_equity_override, admin_pnl_override, admin_portfolio_value_override, admin_override_active').eq('user_id', user.id).maybeSingle(),
        supabase.from('positions').select('*').eq('user_id', user.id).eq('status', 'open').order('created_at', { ascending: false }),
        supabase.from('positions').select('*').eq('user_id', user.id).eq('status', 'closed').order('closed_at', { ascending: false }).limit(50),
      ]);
      if (portRes.data) {
        setPortfolio(portRes.data as Portfolio);
      } else if (!portRes.error) {
        const { data: newPort } = await supabase
          .from('portfolios')
          .insert({ user_id: user.id, cash_balance: 0, starting_balance: 0 })
          .select('cash_balance, starting_balance, admin_cash_balance, admin_starting_balance, admin_trading_balance, admin_equity_override, admin_pnl_override, admin_portfolio_value_override, admin_override_active')
          .maybeSingle();
        if (newPort) setPortfolio(newPort as Portfolio);
      }
      setOpenPositions((openRes.data as Position[]) ?? []);
      setClosedPositions((closedRes.data as Position[]) ?? []);
      setLoading(false);
    };
    loadData();
  }, [user]);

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

  // ── Calculations ──────────────────────────────────────────────────────────

  const cashBalance = portfolio?.cash_balance ?? 0;
  const startingBalance = portfolio?.starting_balance ?? 0;
  const tradingBalance = portfolio?.admin_trading_balance ?? 0;

  // Apply admin overrides when active
  const override = portfolio?.admin_override_active;
  const effCash = override && portfolio?.admin_cash_balance != null ? portfolio.admin_cash_balance : cashBalance;
  const effStarting = override && portfolio?.admin_starting_balance != null ? portfolio.admin_starting_balance : startingBalance;
  const effTrading = override && portfolio?.admin_trading_balance != null ? portfolio.admin_trading_balance : tradingBalance;

  const { marketValue, unrealizedPnl, byCategory } = useMemo(() => {
    let mv = 0;
    let up = 0;
    const cats: Record<string, { value: number; pnl: number; count: number }> = {
      Forex: { value: 0, pnl: 0, count: 0 },
      Crypto: { value: 0, pnl: 0, count: 0 },
      Stocks: { value: 0, pnl: 0, count: 0 },
      Commodities: { value: 0, pnl: 0, count: 0 },
      Indices: { value: 0, pnl: 0, count: 0 },
    };
    openPositions.forEach((p) => {
      const tick = prices.get(p.symbol);
      const current = tick?.bid ?? p.entry_price;
      const diff = p.side === 'long' ? current - p.entry_price : p.entry_price - current;
      const pnlVal = diff * p.size;
      const value = current * p.size;
      mv += value;
      up += pnlVal;
      const inst = INSTRUMENT_MAP.get(p.symbol);
      const cat = inst?.category ?? 'Forex';
      if (cats[cat]) {
        cats[cat].value += value;
        cats[cat].pnl += pnlVal;
        cats[cat].count += 1;
      }
    });
    return { marketValue: mv, unrealizedPnl: up, byCategory: cats };
  }, [openPositions, prices]);

  const realizedPnl = useMemo(() => {
    return closedPositions.reduce((sum, p) => {
      if (p.exit_price != null) {
        const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
        return sum + diff * p.size;
      }
      return sum;
    }, 0);
  }, [closedPositions]);

  const totalEquity = override && portfolio?.admin_equity_override != null
    ? portfolio.admin_equity_override
    : effCash + marketValue + effTrading;
  const totalPnl = override && portfolio?.admin_pnl_override != null
    ? portfolio.admin_pnl_override
    : unrealizedPnl + realizedPnl;
  const totalPnlPct = effStarting > 0 ? (totalPnl / effStarting) * 100 : 0;

  // Allocation percentages
  const allocation = useMemo(() => {
    const total = cashBalance + marketValue;
    if (total <= 0) return [];
    const items: { label: string; value: number; pct: number; color: string }[] = [];
    if (cashBalance > 0) items.push({ label: 'Cash', value: cashBalance, pct: (cashBalance / total) * 100, color: '#6B7280' });
    (['Forex', 'Crypto', 'Stocks'] as InstrumentCategory[]).forEach((cat) => {
      const d = byCategory[cat];
      if (d.value > 0) items.push({ label: cat, value: d.value, pct: (d.value / total) * 100, color: CATEGORY_META[cat].color });
    });
    return items;
  }, [cashBalance, marketValue, byCategory]);

  // Performance history: build equity curve from closed positions + current open
  const performanceHistory = useMemo(() => {
    const points: { date: string; equity: number; label: string }[] = [];
    let runningCash = startingBalance;
    const sorted = [...closedPositions].sort((a, b) => new Date(a.closed_at ?? a.created_at).getTime() - new Date(b.closed_at ?? b.created_at).getTime());

    // Starting point
    points.push({ date: 'Start', equity: startingBalance, label: 'Starting Balance' });

    sorted.forEach((p) => {
      const closeDate = p.closed_at ?? p.created_at;
      if (p.exit_price != null) {
        const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
        runningCash += diff * p.size;
      }
      points.push({
        date: new Date(closeDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        equity: runningCash,
        label: p.symbol,
      });
    });

    // Current equity point (cash + open positions market value)
    const currentEquity = runningCash + marketValue;
    points.push({ date: 'Now', equity: currentEquity, label: 'Current' });

    return points;
  }, [closedPositions, startingBalance, marketValue]);

  // Donut chart math
  const donutSegments = useMemo(() => {
    if (allocation.length === 0) return [];
    let cumulative = 0;
    return allocation.map((item) => {
      const startAngle = (cumulative / 100) * 360;
      cumulative += item.pct;
      const endAngle = (cumulative / 100) * 360;
      return { ...item, startAngle, endAngle };
    });
  }, [allocation]);

  // Sparkline path for performance history
  const sparklinePath = useMemo(() => {
    if (performanceHistory.length < 2) return '';
    const w = 600;
    const h = 160;
    const pad = 10;
    const values = performanceHistory.map((p) => p.equity);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const stepX = (w - pad * 2) / (performanceHistory.length - 1);
    return performanceHistory
      .map((p, i) => {
        const x = pad + i * stepX;
        const y = pad + (h - pad * 2) - ((p.equity - min) / range) * (h - pad * 2);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [performanceHistory]);

  const sparklineArea = useMemo(() => {
    if (!sparklinePath) return '';
    const w = 600;
    const h = 160;
    const pad = 10;
    const stepX = (w - pad * 2) / (performanceHistory.length - 1);
    const lastX = pad + (performanceHistory.length - 1) * stepX;
    const bottomY = pad + (h - pad * 2);
    const firstX = pad;
    return `${sparklinePath} L${lastX.toFixed(1)},${bottomY.toFixed(1)} L${firstX.toFixed(1)},${bottomY.toFixed(1)} Z`;
  }, [sparklinePath, performanceHistory]);

  const sparklinePoints = useMemo(() => {
    if (performanceHistory.length < 2) return [];
    const w = 600;
    const h = 160;
    const pad = 10;
    const values = performanceHistory.map((p) => p.equity);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const stepX = (w - pad * 2) / (performanceHistory.length - 1);
    return performanceHistory.map((p, i) => ({
      x: pad + i * stepX,
      y: pad + (h - pad * 2) - ((p.equity - min) / range) * (h - pad * 2),
      ...p,
    }));
  }, [performanceHistory]);

  const [hoverPoint, setHoverPoint] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  const summaryCards = [
    { icon: Wallet, label: 'Total Value', value: `${money(totalEquity)}`, color: '#D4A843' },
    { icon: DollarSign, label: 'Cash', value: `${money(effCash)}`, color: isDark ? '#FFFFFF' : '#1F2937' },
    { icon: PieChart, label: 'Invested', value: `${money(override && portfolio?.admin_portfolio_value_override != null ? portfolio.admin_portfolio_value_override : marketValue)}`, color: isDark ? '#FFFFFF' : '#1F2937' },
    { icon: TrendingUp, label: 'Unrealized P/L', value: `${pnlSign(unrealizedPnl)}${money(unrealizedPnl)}`, color: pnlColor(unrealizedPnl) },
    { icon: Activity, label: 'Realized P/L', value: `${pnlSign(realizedPnl)}${money(realizedPnl)}`, color: pnlColor(realizedPnl) },
    { icon: BarChart3, label: 'Total Return', value: `${pnlSign(totalPnl)}${money(totalPnl)} (${pnlSign(totalPnlPct)}${totalPnlPct.toFixed(2)}%)`, color: pnlColor(totalPnl) },
  ];

  const categoryCards = (['Forex', 'Crypto', 'Stocks'] as InstrumentCategory[]).map((cat) => {
    const meta = CATEGORY_META[cat];
    const d = byCategory[cat];
    return { cat, meta, data: d };
  });

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6" style={{ background: c.bg, color: c.text }}>
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold mb-1">Portfolio</h1>
        <p className="text-sm" style={{ color: c.textDim }}>
          Complete portfolio breakdown, allocation, and performance.
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {summaryCards.map((s) => (
          <div key={s.label} className="rounded-xl border p-5" style={{ borderColor: c.border, background: c.panel }}>
            <div className="flex items-center gap-2 mb-3">
              <s.icon className="w-4 h-4" style={{ color: s.color }} />
              <span className="text-xs font-medium" style={{ color: c.textDim }}>{s.label}</span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono" style={{ color: s.color }}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Allocation donut + Category breakdown */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Allocation donut */}
        <div className="rounded-2xl border p-6" style={{ borderColor: c.border, background: c.panel }}>
          <h2 className="text-sm font-bold uppercase tracking-wider mb-6" style={{ color: c.textDim }}>Asset Allocation</h2>
          {allocation.length === 0 ? (
            <div className="py-12 text-center">
              <PieChart className="w-10 h-10 mx-auto mb-3" style={{ color: c.textDim, opacity: 0.3 }} />
              <p className="text-sm" style={{ color: c.textDim }}>No allocation data yet.</p>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-8">
              {/* Donut SVG */}
              <div className="relative shrink-0">
                <svg width="180" height="180" viewBox="0 0 180 180" className="-rotate-90">
                  {donutSegments.map((seg, i) => {
                    const radius = 70;
                    const cx = 90;
                    const cy = 90;
                    const startRad = (seg.startAngle * Math.PI) / 180;
                    const endRad = (seg.endAngle * Math.PI) / 180;
                    const x1 = cx + radius * Math.cos(startRad);
                    const y1 = cy + radius * Math.sin(startRad);
                    const x2 = cx + radius * Math.cos(endRad);
                    const y2 = cy + radius * Math.sin(endRad);
                    const largeArc = seg.endAngle - seg.startAngle > 180 ? 1 : 0;
                    return (
                      <path
                        key={i}
                        d={`M${x1},${y1} A${radius},${radius} 0 ${largeArc} 1 ${x2},${y2}`}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="22"
                        strokeLinecap="round"
                      />
                    );
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xs" style={{ color: c.textDim }}>Total</span>
                  <span className="text-lg font-bold font-mono" style={{ color: c.text }}>${money(totalEquity)}</span>
                </div>
              </div>
              {/* Legend */}
              <div className="flex-1 space-y-3 w-full">
                {allocation.map((item) => (
                  <div key={item.label} className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full shrink-0" style={{ background: item.color }} />
                    <span className="text-sm font-medium flex-1" style={{ color: c.text }}>{item.label}</span>
                    <span className="text-sm font-mono" style={{ color: c.textDim }}>{item.pct.toFixed(1)}%</span>
                    <span className="text-sm font-mono font-bold" style={{ color: c.text }}>${money(item.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Category breakdown */}
        <div className="rounded-2xl border p-6" style={{ borderColor: c.border, background: c.panel }}>
          <h2 className="text-sm font-bold uppercase tracking-wider mb-6" style={{ color: c.textDim }}>By Asset Class</h2>
          <div className="space-y-4">
            {categoryCards.map(({ cat, meta, data }) => {
              const Icon = meta.icon;
              const has = data.count > 0;
              return (
                <div key={cat} className="flex items-center gap-4 p-4 rounded-xl" style={{ background: c.panel2 }}>
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: meta.bg }}>
                    <Icon className="w-5 h-5" style={{ color: meta.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-bold" style={{ color: c.text }}>{cat}</span>
                      <span className="text-xs" style={{ color: c.textDim }}>{data.count} {data.count === 1 ? 'position' : 'positions'}</span>
                    </div>
                    {has ? (
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-mono" style={{ color: c.textDim }}>${money(data.value)}</span>
                        <span className="text-sm font-mono font-bold" style={{ color: pnlColor(data.pnl) }}>
                          {pnlSign(data.pnl)}${money(data.pnl)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs" style={{ color: c.textDim, opacity: 0.6 }}>No open positions</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Performance history chart */}
      <div className="rounded-2xl border p-6" style={{ borderColor: c.border, background: c.panel }}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Performance History</h2>
          <div className="flex items-center gap-2 text-sm font-mono font-bold" style={{ color: pnlColor(totalPnl) }}>
            {totalPnl >= 0 ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
            {pnlSign(totalPnl)}${money(totalPnl)} ({pnlSign(totalPnlPct)}{totalPnlPct.toFixed(2)}%)
          </div>
        </div>
        {performanceHistory.length < 2 ? (
          <div className="py-12 text-center">
            <BarChart3 className="w-10 h-10 mx-auto mb-3" style={{ color: c.textDim, opacity: 0.3 }} />
            <p className="text-sm" style={{ color: c.textDim }}>No performance data yet. Close a trade to start building your history.</p>
          </div>
        ) : (
          <div className="relative">
            <svg viewBox="0 0 600 160" className="w-full h-auto" preserveAspectRatio="none" style={{ minHeight: '160px' }}>
              {/* Grid lines */}
              {[0.25, 0.5, 0.75].map((frac) => (
                <line key={frac} x1="10" y1={10 + frac * 140} x2="590" y2={10 + frac * 140} stroke={c.border} strokeWidth="1" strokeDasharray="4 4" />
              ))}
              {/* Area fill */}
              <path d={sparklineArea} fill={totalPnl >= 0 ? 'rgba(22,199,132,0.1)' : 'rgba(234,57,67,0.1)'} />
              {/* Line */}
              <path d={sparklinePath} fill="none" stroke={pnlColor(totalPnl)} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {/* Points */}
              {sparklinePoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r={hoverPoint === i ? 5 : 3}
                  fill={pnlColor(totalPnl)}
                  stroke={c.panel}
                  strokeWidth="2"
                  className="cursor-pointer transition-all"
                  onMouseEnter={() => setHoverPoint(i)}
                  onMouseLeave={() => setHoverPoint(null)}
                />
              ))}
              {/* Hover tooltip */}
              {hoverPoint != null && sparklinePoints[hoverPoint] && (
                <g>
                  <line
                    x1={sparklinePoints[hoverPoint].x}
                    y1="10"
                    x2={sparklinePoints[hoverPoint].x}
                    y2="150"
                    stroke={c.textDim}
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    opacity="0.5"
                  />
                </g>
              )}
            </svg>
            {/* Tooltip overlay */}
            {hoverPoint != null && sparklinePoints[hoverPoint] && (
              <div
                className="absolute pointer-events-none px-3 py-2 rounded-lg text-xs font-mono shadow-lg border"
                style={{
                  background: c.panel2,
                  borderColor: c.border,
                  color: c.text,
                  left: `${(sparklinePoints[hoverPoint].x / 600) * 100}%`,
                  top: 0,
                  transform: 'translateX(-50%)',
                  whiteSpace: 'nowrap',
                }}
              >
                <div style={{ color: c.textDim }}>{sparklinePoints[hoverPoint].date}</div>
                <div className="font-bold">${money(sparklinePoints[hoverPoint].equity)}</div>
                {sparklinePoints[hoverPoint].label !== 'Current' && sparklinePoints[hoverPoint].label !== 'Starting Balance' && (
                  <div style={{ color: c.textDim, fontSize: '10px' }}>{sparklinePoints[hoverPoint].label}</div>
                )}
              </div>
            )}
            {/* X-axis labels */}
            <div className="flex justify-between mt-2 px-2">
              {performanceHistory.map((p, i) => {
                const showLabel = i === 0 || i === performanceHistory.length - 1 || i % Math.ceil(performanceHistory.length / 6) === 0;
                if (!showLabel) return <span key={i} />;
                return (
                  <span key={i} className="text-[10px]" style={{ color: c.textDim }}>{p.date}</span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Open positions */}
      <div className="rounded-2xl border overflow-hidden" style={{ borderColor: c.border, background: c.panel }}>
        <div className="px-5 py-4 border-b" style={{ borderBottom: `1px solid ${c.border}` }}>
          <h2 className="text-sm font-bold" style={{ color: c.text }}>Open Positions ({openPositions.length})</h2>
        </div>
        {openPositions.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm" style={{ color: c.textDim }}>No open positions.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${c.border}` }}>
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Symbol</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Side</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Size</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Entry</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider hidden sm:table-cell" style={{ color: c.textDim }}>Current</th>
                  <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>P/L</th>
                </tr>
              </thead>
              <tbody>
                {openPositions.map((p) => {
                  const tick = prices.get(p.symbol);
                  const current = tick?.bid ?? p.entry_price;
                  const diff = p.side === 'long' ? current - p.entry_price : p.entry_price - current;
                  const pnlVal = diff * p.size;
                  const inst = INSTRUMENT_MAP.get(p.symbol);
                  return (
                    <tr key={p.id} style={{ borderBottom: `1px solid ${c.border}` }}>
                      <td className="px-5 py-3">
                        <div className="font-bold" style={{ color: c.text }}>{p.symbol}</div>
                        <div className="text-[10px]" style={{ color: c.textDim }}>{inst?.name ?? ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-bold px-2 py-1 rounded" style={{
                          background: p.side === 'long' ? 'rgba(22,199,132,0.15)' : 'rgba(234,57,67,0.15)',
                          color: p.side === 'long' ? '#16C784' : '#EA3943',
                        }}>
                          {p.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono" style={{ color: c.textDim }}>{p.size.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right font-mono" style={{ color: c.textDim }}>{formatPrice(p.symbol, p.entry_price)}</td>
                      <td className="px-4 py-3 text-right font-mono hidden sm:table-cell" style={{ color: c.text }}>{tick ? formatPrice(p.symbol, current) : '—'}</td>
                      <td className="px-5 py-3 text-right font-mono font-semibold" style={{ color: pnlColor(pnlVal) }}>
                        {pnlVal >= 0 ? '+' : ''}{money(pnlVal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Closed positions */}
      <div className="rounded-2xl border overflow-hidden" style={{ borderColor: c.border, background: c.panel }}>
        <div className="px-5 py-4 border-b" style={{ borderBottom: `1px solid ${c.border}` }}>
          <h2 className="text-sm font-bold" style={{ color: c.text }}>Closed Positions ({closedPositions.length})</h2>
        </div>
        {closedPositions.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm" style={{ color: c.textDim }}>No closed positions yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${c.border}` }}>
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Symbol</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Side</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Size</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Entry</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider hidden sm:table-cell" style={{ color: c.textDim }}>Exit</th>
                  <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>P/L</th>
                </tr>
              </thead>
              <tbody>
                {closedPositions.map((p) => {
                  let pnlVal = 0;
                  if (p.exit_price != null) {
                    const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
                    pnlVal = diff * p.size;
                  }
                  const pos = pnlVal >= 0;
                  const inst = INSTRUMENT_MAP.get(p.symbol);
                  return (
                    <tr key={p.id} style={{ borderBottom: `1px solid ${c.border}` }}>
                      <td className="px-5 py-3">
                        <div className="font-bold" style={{ color: c.text }}>{p.symbol}</div>
                        <div className="text-[10px]" style={{ color: c.textDim }}>{inst?.name ?? ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-bold px-2 py-1 rounded" style={{
                          background: p.side === 'long' ? 'rgba(22,199,132,0.15)' : 'rgba(234,57,67,0.15)',
                          color: p.side === 'long' ? '#16C784' : '#EA3943',
                        }}>
                          {p.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono" style={{ color: c.textDim }}>{p.size.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right font-mono" style={{ color: c.textDim }}>{formatPrice(p.symbol, p.entry_price)}</td>
                      <td className="px-4 py-3 text-right font-mono hidden sm:table-cell" style={{ color: c.textDim }}>
                        {p.exit_price != null ? formatPrice(p.symbol, p.exit_price) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold" style={{ color: pnlColor(pnlVal) }}>
                        {p.exit_price != null ? `${pos ? '+' : ''}${money(pnlVal)}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
