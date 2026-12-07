import { useEffect, useState, useMemo } from 'react';
import { TrendingUp, TrendingDown, Filter, ArrowUpRight, ArrowDownRight, BarChart3, Save, XCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLiveValuation } from '@/lib/use-live-valuation';
import { supabase } from '@/lib/supabase';
import { formatPrice, INSTRUMENTS } from '@/lib/forex-engine';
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
  stop_loss: number | null;
  take_profit: number | null;
}

interface ClosePositionResult {
  success: boolean;
  position_id: string;
  new_cash: number;
  pnl: number;
  exit_price: number;
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function pnlColor(v: number): string {
  return v >= 0 ? 'text-bull' : 'text-bear';
}

type FilterType = 'all' | 'open' | 'closed';

export default function PositionsTab() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const [positions, setPositions] = useState<Position[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterType>('open');
  const [riskDrafts, setRiskDrafts] = useState<Record<string, { stopLoss: string; takeProfit: string }>>({});
  const [savingRisk, setSavingRisk] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const liveValuation = useLiveValuation();

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      setLoadError(null);
      const { data, error } = await supabase
        .from('positions')
        .select('id, symbol, side, size, entry_price, exit_price, pnl, status, created_at, closed_at, stop_loss, take_profit')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) {
        setLoadError(error.message);
        setLoading(false);
        return;
      }
      const loaded = (data as Position[]) ?? [];
      setPositions(loaded);
      setRiskDrafts(Object.fromEntries(loaded.filter((p) => p.status === 'open').map((p) => [p.id, {
        stopLoss: p.stop_loss?.toString() ?? '',
        takeProfit: p.take_profit?.toString() ?? '',
      }])));
      setLoading(false);
    };
    load();
  }, [user, retryKey]);

  const stats = useMemo(() => {
    let openCount = 0;
    let closedCount = 0;
    let totalUnrealized = 0;
    let totalRealized = 0;

    positions.forEach((p) => {
      if (p.status === 'open') {
        openCount++;
        const valued = liveValuation?.positions.find((item) => item.id === p.id);
        totalUnrealized += valued?.unrealized_pnl ?? 0;
      } else {
        closedCount++;
        totalRealized += Number((p as Position & { pnl?: number | null }).pnl ?? 0);
      }
    });

    return { openCount, closedCount, totalUnrealized, totalRealized, total: positions.length };
  }, [positions, liveValuation]);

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
    const { error } = await supabase.rpc('update_position_risk', {
      p_position_id: position.id,
      p_stop_loss: stopLoss,
      p_take_profit: takeProfit,
    });
    if (error) setLoadError(error.message);
    else setPositions((prev) => prev.map((p) => p.id === position.id ? { ...p, stop_loss: stopLoss, take_profit: takeProfit } : p));
    setSavingRisk(null);
  };

  const closePosition = async (position: Position) => {
    if (!user || position.status !== 'open') return;
    const valued = liveValuation?.positions.find((item) => item.id === position.id);
    setClosingId(position.id);
    // The server settles the close at its own authoritative stream quote;
    // the exit price sent here is only a reference. Fall back to the entry
    // price when the live valuation has not loaded yet instead of silently
    // doing nothing.
    const exitPrice = valued
      ? (position.side === 'long' ? valued.bid : valued.ask)
      : position.entry_price;
    const { data, error } = await supabase.rpc('close_position', {
      p_position_id: position.id,
      p_exit_price: exitPrice,
    });
    const result = data as ClosePositionResult | null;
    if (error) {
      setLoadError(error.message);
    } else if (result?.success) {
      setPositions((prev) => prev.map((p) => p.id === position.id ? {
        ...p,
        status: 'closed',
        exit_price: result.exit_price,
        pnl: result.pnl,
        closed_at: new Date().toISOString(),
      } : p));
      window.dispatchEvent(new Event('nova:account-updated'));
    } else {
      setLoadError('The position could not be closed. Refresh and try again.');
    }
    setClosingId(null);
  };

  const filterButtons: { label: string; value: FilterType; count: number }[] = [
    { label: 'Open', value: 'open', count: stats.openCount },
    { label: 'Closed', value: 'closed', count: stats.closedCount },
    { label: 'All', value: 'all', count: stats.total },
  ];

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); setRetryKey((value) => value + 1); }} />;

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
            {pnlSign(stats.totalUnrealized)}{money(stats.totalUnrealized)}
          </div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingDown className="w-4 h-4 text-bear" />
            <span className="text-xs font-medium text-ink-soft/50">Realized P/L</span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono ${pnlColor(stats.totalRealized)}`}>
            {pnlSign(stats.totalRealized)}{money(stats.totalRealized)}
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
                  const valued = liveValuation?.positions.find((item) => item.id === p.id);
                  const current = valued?.mark_price ?? p.entry_price;
                  const isClosed = p.status === 'closed';
                  const refPrice = isClosed && p.exit_price != null ? p.exit_price : current;
                  const pnl = isClosed
                    ? Number((p as Position & { pnl?: number | null }).pnl ?? 0)
                    : (valued?.unrealized_pnl ?? 0);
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
                            <button
                              onClick={() => closePosition(p)}
                              disabled={closingId === p.id}
                              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold disabled:opacity-40 ${
                                p.side === 'long'
                                  ? 'text-bear hover:bg-bear/10'
                                  : 'text-bull hover:bg-bull/10'
                              }`}
                              title={p.side === 'long' ? 'Sell this long position' : 'Buy to cover this short position'}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              {closingId === p.id
                                ? 'Closing…'
                                : p.side === 'long'
                                  ? 'Sell Long'
                                  : 'Buy Short to Cover'}
                            </button>
                          </div>
                        )}
                        {isClosed && <span className="text-[10px] text-ink-soft/40">{p.stop_loss ? `SL ${formatPrice(p.symbol, p.stop_loss)}` : ''}</span>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span className={`inline-flex items-center gap-1 font-mono font-semibold text-xs ${pnlColor(pnl)}`}>
                          {pnl >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                          {pnlSign(pnl)}{money(pnl)}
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
