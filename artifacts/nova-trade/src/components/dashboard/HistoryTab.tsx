import { useEffect, useState, useMemo } from 'react';
import { History, Filter, ArrowUpRight, ArrowDownRight, Download } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { formatPrice, INSTRUMENTS } from '@/lib/forex-engine';
import { formatMoney } from '@/lib/money';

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

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function pnlColor(v: number): string {
  return v >= 0 ? 'text-bull' : 'text-bear';
}

type FilterType = 'all' | 'open' | 'closed' | 'winning' | 'losing';

export default function HistoryTab() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const [positions, setPositions] = useState<Position[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    const refresh = () => setRefreshKey((value) => value + 1);
    window.addEventListener('nova:account-updated', refresh);
    return () => {
      window.removeEventListener('nova:account-updated', refresh);
    };
  }, [user]);

  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      setError(null);
      const { data, error: queryError } = await supabase
        .from('positions')
        .select('id, symbol, side, size, entry_price, exit_price, pnl, status, created_at, closed_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      if (queryError) {
        setError(queryError.message || 'Unable to load trading history.');
        setLoading(false);
        return;
      }
      setPositions((data as Position[]) ?? []);
      setLoading(false);
    };
    loadData();
  }, [user, refreshKey]);

  const stats = useMemo(() => {
    const totalTrades = positions.length;
    let openCount = 0;
    let closedCount = 0;
    let wins = 0;
    let losses = 0;
    let totalPnl = 0;
    let bestTrade = 0;
    let worstTrade = 0;

    positions.forEach((p) => {
      if (p.status === 'open') {
        openCount++;
      } else if (p.status === 'closed') {
        closedCount++;
        const pnl = Number(p.pnl ?? 0);
        totalPnl += pnl;
        if (pnl >= 0) wins++;
        else losses++;
        if (pnl > bestTrade) bestTrade = pnl;
        if (pnl < worstTrade) worstTrade = pnl;
      }
    });

    const winRate = closedCount > 0 && (wins + losses) > 0 ? (wins / (wins + losses)) * 100 : 0;

    return { totalTrades, openCount, closedCount, wins, losses, totalPnl, bestTrade, worstTrade, winRate };
  }, [positions]);

  const filteredPositions = useMemo(() => {
    let rows: Position[];
    switch (filter) {
      case 'open':
        rows = positions.filter((p) => p.status === 'open');
        break;
      case 'closed':
        rows = positions.filter((p) => p.status === 'closed');
        break;
      case 'winning':
        rows = positions.filter((p) => p.status === 'closed' && Number(p.pnl ?? 0) >= 0);
        break;
      case 'losing':
        rows = positions.filter((p) => p.status === 'closed' && Number(p.pnl ?? 0) < 0);
        break;
      default:
        rows = positions;
    }
    const normalizedSearch = search.trim().toLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    return rows.filter((position) => {
      const createdTime = new Date(position.created_at).getTime();
      return (!normalizedSearch || position.symbol.toLowerCase().includes(normalizedSearch))
        && (fromTime === null || createdTime >= fromTime)
        && (toTime === null || createdTime <= toTime);
    });
  }, [positions, filter, search, dateFrom, dateTo]);

  const filterButtons: { label: string; value: FilterType; count: number }[] = [
    { label: 'All', value: 'all', count: stats.totalTrades },
    { label: 'Open', value: 'open', count: stats.openCount },
    { label: 'Closed', value: 'closed', count: stats.closedCount },
    { label: 'Winners', value: 'winning', count: stats.wins },
    { label: 'Losers', value: 'losing', count: stats.losses },
  ];

  const exportCsv = () => {
    const headers = ['Symbol', 'Side', 'Size', 'Entry Price', 'Exit Price', 'Status', 'P/L', 'Opened', 'Closed'];
    const rows = filteredPositions.map((p) => {
      let pnl = '';
      if (p.status === 'closed') pnl = Number(p.pnl ?? 0).toFixed(8);
      return [
        p.symbol,
        p.side,
        p.size.toString(),
        p.entry_price.toString(),
        p.exit_price?.toString() ?? '',
        p.status,
        pnl,
        new Date(p.created_at).toISOString(),
        p.closed_at ? new Date(p.closed_at).toISOString() : '',
      ];
    });
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trading-history.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 flex min-h-[400px] items-center justify-center">
        <div className="max-w-md rounded-xl border border-bear/30 bg-bear/5 p-6 text-center">
          <p className="text-sm font-semibold text-bear">{error}</p>
          <button onClick={() => setRefreshKey((value) => value + 1)} className="mt-4 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-3">
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Account Activity</h1>
          <p className="text-sm text-ink-soft/50">Your complete trading history with performance analytics.</p>
        </div>
        {positions.length > 0 && (
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 hover:text-gold-200 border border-gold-500/30 px-3 py-2 rounded-lg hover:bg-gold-500/10 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        )}
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-4">
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="text-xs font-medium text-ink-soft/50 mb-2">Total Trades</div>
          <div className="text-xl font-bold text-ink font-mono">{stats.totalTrades}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="text-xs font-medium text-ink-soft/50 mb-2">Win Rate</div>
          <div className="text-xl font-bold text-ink font-mono">{stats.winRate.toFixed(1)}%</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="text-xs font-medium text-ink-soft/50 mb-2">Wins / Losses</div>
          <div className="text-xl font-bold font-mono">
            <span className="text-bull">{stats.wins}</span>
            <span className="text-ink-soft/30 mx-1">/</span>
            <span className="text-bear">{stats.losses}</span>
          </div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="text-xs font-medium text-ink-soft/50 mb-2">Realized P/L</div>
          <div className={`text-xl font-bold font-mono ${pnlColor(stats.totalPnl)}`}>
            {pnlSign(stats.totalPnl)}{money(stats.totalPnl)}
          </div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="text-xs font-medium text-ink-soft/50 mb-2">Best Trade</div>
          <div className="text-xl font-bold text-bull font-mono">
            {stats.bestTrade !== 0 ? `${pnlSign(stats.bestTrade)}${money(stats.bestTrade)}` : '—'}
          </div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="text-xs font-medium text-ink-soft/50 mb-2">Worst Trade</div>
          <div className="text-xl font-bold text-bear font-mono">
            {stats.worstTrade !== 0 ? `-${money(Math.abs(stats.worstTrade))}` : '—'}
          </div>
        </div>
      </div>

      {/* Filter buttons */}
      <div className="space-y-3">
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
        <div className="grid gap-2 sm:grid-cols-3">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search asset" aria-label="Search trade history by asset" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink outline-none focus:border-gold-500/50" />
          <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} aria-label="Trade history start date" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink outline-none focus:border-gold-500/50" />
          <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} aria-label="Trade history end date" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink outline-none focus:border-gold-500/50" />
        </div>
      </div>

      {/* History table */}
      {filteredPositions.length === 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <History className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">
            {positions.length === 0
              ? 'No trading activity yet. Your position history will appear here.'
              : 'No positions match this filter.'}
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
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Exit</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">P/L</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Opened</th>
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Closed</th>
                </tr>
              </thead>
              <tbody>
                {filteredPositions.map((p) => {
                  const pnl = p.status === 'closed' ? Number(p.pnl ?? 0) : null;
                  const inst = INSTRUMENT_MAP.get(p.symbol);
                  const isOpen = p.status === 'open';
                  return (
                    <tr key={p.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="font-bold text-ink">{p.symbol}</div>
                        <div className="text-[10px] text-ink-soft/40">{inst?.name ?? ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-bold px-2 py-1 rounded ${p.side === 'long' ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>
                          {p.side === 'long'
                            ? p.status === 'closed' ? 'BUY / LONG → SELL LONG' : 'BUY / LONG'
                            : p.status === 'closed' ? 'SELL / SHORT → BUY TO COVER' : 'SELL / SHORT'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{p.size.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{formatPrice(p.symbol, p.entry_price)}</td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70 hidden sm:table-cell">
                        {p.exit_price != null ? formatPrice(p.symbol, p.exit_price) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-medium ${isOpen ? 'text-gold-300' : 'text-ink-soft/50'}`}>
                          {p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {pnl != null ? (
                          <span className={`inline-flex items-center gap-1 font-mono font-semibold text-xs ${pnlColor(pnl)}`}>
                            {pnl >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                            {pnlSign(pnl)}{money(pnl)}
                          </span>
                        ) : (
                          <span className="text-ink-soft/30">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-soft/50 hidden md:table-cell">
                        {new Date(p.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-3 text-xs text-ink-soft/50 hidden lg:table-cell">
                        {p.closed_at ? new Date(p.closed_at).toLocaleDateString() : '—'}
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
