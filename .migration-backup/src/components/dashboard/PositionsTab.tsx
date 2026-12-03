import { useEffect, useState, useMemo } from 'react';
import { TrendingUp, TrendingDown, Filter, ArrowUpRight, ArrowDownRight, BarChart3, Save, XCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { forexEngine, formatPrice, INSTRUMENTS, type PriceTick } from '@/lib/forex-engine';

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
  stop_loss: number | null;
  take_profit: number | null;
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

function money(v: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function pnlColor(v: number): string {
  return v >= 0 ? 'text-bull' : 'text-bear';
}

type FilterType = 'all' | 'open' | 'closed';

export default function PositionsTab() {
  const { user } = useAuth();
  const [positions, setPositions] = useState<Position[]>([]);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterType>('open');
  const [riskDrafts, setRiskDrafts] = useState<Record<string, { stopLoss: string; takeProfit: string }>>({});
  const [savingRisk, setSavingRisk] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      const { data } = await supabase
        .from('positions')
        .select('id, symbol, side, size, entry_price, exit_price, status, created_at, closed_at, stop_loss, take_profit')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      const loaded = (data as Position[]) ?? [];
      setPositions(loaded);
      setRiskDrafts(Object.fromEntries(loaded.filter((p) => p.status === 'open').map((p) => [p.id, {
        stopLoss: p.stop_loss?.toString() ?? '',
        takeProfit: p.take_profit?.toString() ?? '',
      }])));
      setLoading(false);
    };
    load();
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

  const stats = useMemo(() => {
    let openCount = 0;
    let closedCount = 0;
    let totalUnrealized = 0;
    let totalRealized = 0;

    positions.forEach((p) => {
      if (p.status === 'open') {
        openCount++;
        const tick = prices.get(p.symbol);
        const current = tick?.bid ?? p.entry_price;
        const diff = p.side === 'long' ? current - p.entry_price : p.entry_price - current;
        totalUnrealized += diff * p.size;
      } else {
        closedCount++;
        if (p.exit_price != null) {
          const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
          totalRealized += diff * p.size;
        }
      }
    });

    return { openCount, closedCount, totalUnrealized, totalRealized, total: positions.length };
  }, [positions, prices]);

  const filteredPositions = useMemo(() => {
    if (filter === 'all') return positions;
    return positions.filter((p) => p.status === filter);
  }, [positions, filter]);

  const saveRisk = async (position: Position) => {
    const draft = riskDrafts[position.id] ?? { stopLoss: '', takeProfit: '' };
    const stopLoss = draft.stopLoss ? Number(draft.stopLoss) : null;
    const takeProfit = draft.takeProfit ? Number(draft.takeProfit) : null;
    if ((stopLoss !== null && (!Number.isFinite(stopLoss) || stopLoss <= 0)) || (takeProfit !== null && (!Number.isFinite(takeProfit) || takeProfit <= 0))) return;
    if (stopLoss !== null && takeProfit !== null && position.side === 'long' && stopLoss >= takeProfit) return;
    if (stopLoss !== null && takeProfit !== null && position.side === 'short' && stopLoss <= takeProfit) return;
    setSavingRisk(position.id);
    const { error } = await supabase.from('positions').update({ stop_loss: stopLoss, take_profit: takeProfit }).eq('id', position.id).eq('user_id', user?.id ?? '');
    if (!error) setPositions((prev) => prev.map((p) => p.id === position.id ? { ...p, stop_loss: stopLoss, take_profit: takeProfit } : p));
    setSavingRisk(null);
  };

  const closePosition = async (position: Position) => {
    if (!user || position.status !== 'open') return;
    const tick = prices.get(position.symbol);
    if (!tick) return;
    setClosingId(position.id);
    const exitPrice = position.side === 'long' ? tick.bid : tick.ask;
    const { data, error } = await supabase.rpc('close_position', {
      p_position_id: position.id,
      p_exit_price: exitPrice,
    });
    if (!error && data?.success) {
      setPositions((prev) => prev.map((p) => p.id === position.id ? { ...p, status: 'closed', exit_price: exitPrice, closed_at: new Date().toISOString() } : p));
    }
    setClosingId(null);
  };

  const filterButtons: { label: string; value: FilterType; count: number }[] = [
    { label: 'Open', value: 'open', count: stats.openCount },
    { label: 'Closed', value: 'closed', count: stats.closedCount },
    { label: 'All', value: 'all', count: stats.total },
  ];

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 pb-24 lg:pb-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Positions</h1>
        <p className="text-sm text-ink-soft/50">All your open and closed trading positions.</p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <BarChart3 className="w-4 h-4 text-gold-300" />
            <span className="text-xs font-medium text-ink-soft/50">Total Positions</span>
          </div>
          <div className="text-lg sm:text-xl font-bold text-ink font-mono">{stats.total}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp className="w-4 h-4 text-bull" />
            <span className="text-xs font-medium text-ink-soft/50">Open</span>
          </div>
          <div className="text-lg sm:text-xl font-bold text-ink font-mono">{stats.openCount}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingDown className="w-4 h-4 text-gold-300" />
            <span className="text-xs font-medium text-ink-soft/50">Unrealized P/L</span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono ${pnlColor(stats.totalUnrealized)}`}>
            {pnlSign(stats.totalUnrealized)}${money(stats.totalUnrealized)}
          </div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingDown className="w-4 h-4 text-bear" />
            <span className="text-xs font-medium text-ink-soft/50">Realized P/L</span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono ${pnlColor(stats.totalRealized)}`}>
            {pnlSign(stats.totalRealized)}${money(stats.totalRealized)}
          </div>
        </div>
      </div>

      {/* Filter buttons */}
      <div className="flex items-center gap-2 flex-wrap">
        <Filter className="w-4 h-4 text-ink-soft/40" />
        {filterButtons.map((btn) => (
          <button
            key={btn.value}
            onClick={() => setFilter(btn.value)}
            className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors ${
              filter === btn.value
                ? 'bg-gold-500/15 border-gold-500/40 text-gold-300'
                : 'bg-surface-2 border-border text-ink-soft/60 hover:text-ink hover:border-border-strong'
            }`}
          >
            {btn.label}
            <span className="ml-1.5 opacity-60">{btn.count}</span>
          </button>
        ))}
      </div>

      {/* Positions table */}
      {filteredPositions.length === 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <BarChart3 className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">
            {filter === 'open'
              ? 'No open positions. Start trading to see your active positions here.'
              : filter === 'closed'
              ? 'No closed positions yet.'
              : 'No positions yet.'}
          </p>
        </div>
      ) : (
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Symbol</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Side</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Size</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Entry</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Current/Exit</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Risk controls</th>
                  <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">P/L</th>
                </tr>
              </thead>
              <tbody>
                {filteredPositions.map((p) => {
                  const tick = prices.get(p.symbol);
                  const current = tick?.bid ?? p.entry_price;
                  const isClosed = p.status === 'closed';
                  const refPrice = isClosed && p.exit_price != null ? p.exit_price : current;
                  const diff = p.side === 'long' ? refPrice - p.entry_price : p.entry_price - refPrice;
                  const pnl = diff * p.size;
                  return (
                    <tr key={p.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="font-bold text-ink">{p.symbol}</div>
                        <div className="text-[10px] text-ink-soft/40">{INSTRUMENT_MAP.get(p.symbol)?.name ?? ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-bold px-2 py-1 rounded ${p.side === 'long' ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>
                          {p.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{p.size.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{formatPrice(p.symbol, p.entry_price)}</td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70 hidden sm:table-cell">
                        {isClosed && p.exit_price != null ? formatPrice(p.symbol, p.exit_price) : formatPrice(p.symbol, current)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-medium ${isClosed ? 'text-ink-soft/50' : 'text-gold-300'}`}>
                          {p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {!isClosed && (
                          <div className="flex items-center justify-end gap-1.5">
                            <input aria-label={`Stop loss for ${p.symbol}`} type="number" placeholder="SL" value={riskDrafts[p.id]?.stopLoss ?? ''} onChange={(e) => setRiskDrafts((prev) => ({ ...prev, [p.id]: { ...(prev[p.id] ?? { stopLoss: '', takeProfit: '' }), stopLoss: e.target.value } }))} className="w-20 px-2 py-1 text-[10px] rounded border border-border bg-surface-3 text-ink font-mono" />
                            <input aria-label={`Take profit for ${p.symbol}`} type="number" placeholder="TP" value={riskDrafts[p.id]?.takeProfit ?? ''} onChange={(e) => setRiskDrafts((prev) => ({ ...prev, [p.id]: { ...(prev[p.id] ?? { stopLoss: '', takeProfit: '' }), takeProfit: e.target.value } }))} className="w-20 px-2 py-1 text-[10px] rounded border border-border bg-surface-3 text-ink font-mono" />
                            <button onClick={() => saveRisk(p)} disabled={savingRisk === p.id} className="p-1.5 rounded text-gold-300 hover:bg-gold-500/10 disabled:opacity-40" title="Save risk controls"><Save className="w-3.5 h-3.5" /></button>
                            <button onClick={() => closePosition(p)} disabled={closingId === p.id} className="p-1.5 rounded text-bear hover:bg-bear/10 disabled:opacity-40" title="Close position"><XCircle className="w-3.5 h-3.5" /></button>
                          </div>
                        )}
                        {isClosed && <span className="text-[10px] text-ink-soft/40">{p.stop_loss ? `SL ${formatPrice(p.symbol, p.stop_loss)}` : ''}</span>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span className={`inline-flex items-center gap-1 font-mono font-semibold text-xs ${pnlColor(pnl)}`}>
                          {pnl >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                          {pnlSign(pnl)}${money(pnl)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
