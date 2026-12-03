import { useEffect, useState, useMemo } from 'react';
import {
  ClipboardList,
  Clock,
  CheckCircle2,
  XCircle,
  Ban,
  Filter,
  ArrowUpRight,
  ArrowDownRight,
  Download,
  Zap,
  Crosshair,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { formatPrice, INSTRUMENTS } from '@/lib/forex-engine';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface Order {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  order_type: 'market' | 'limit';
  quantity: number;
  price: number;
  status: 'pending' | 'executed' | 'cancelled' | 'rejected';
  rejection_reason: string | null;
  position_id: string | null;
  created_at: string;
  executed_at: string | null;
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

type StatusFilter = 'all' | 'pending' | 'executed' | 'cancelled' | 'rejected';

const STATUS_CONFIG: Record<Order['status'], { icon: typeof Clock; color: string; bg: string; label: string }> = {
  pending: { icon: Clock, color: '#D4A843', bg: 'rgba(212,168,67,0.12)', label: 'Pending' },
  executed: { icon: CheckCircle2, color: '#16C784', bg: 'rgba(22,199,132,0.12)', label: 'Executed' },
  cancelled: { icon: Ban, color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: 'Cancelled' },
  rejected: { icon: XCircle, color: '#EA3943', bg: 'rgba(234,57,67,0.12)', label: 'Rejected' },
};

export default function OrdersTab() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const loadOrders = async () => {
      if (!user) return;
      setLoadError(null);
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) {
        setLoadError(error.message);
      } else {
        setOrders((data as Order[]) ?? []);
      }
      setLoading(false);
    };
    loadOrders();
  }, [user, retryKey]);

  const stats = useMemo(() => {
    return {
      total: orders.length,
      pending: orders.filter((o) => o.status === 'pending').length,
      executed: orders.filter((o) => o.status === 'executed').length,
      cancelled: orders.filter((o) => o.status === 'cancelled').length,
      rejected: orders.filter((o) => o.status === 'rejected').length,
    };
  }, [orders]);

  const cancelOrder = async (orderId: string) => {
    if (!user) return;
    const { error } = await supabase.rpc('cancel_pending_order', { p_order_id: orderId });
    if (error) {
      setLoadError(error.message);
      return;
    }
    setOrders((prev) => prev.map((order) => order.id === orderId ? { ...order, status: 'cancelled' } : order));
    window.dispatchEvent(new Event('nova:account-updated'));
  };

  const filteredOrders = useMemo(() => {
    if (filter === 'all') return orders;
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  const filterButtons: { label: string; value: StatusFilter; count: number }[] = [
    { label: 'All', value: 'all', count: stats.total },
    { label: 'Pending', value: 'pending', count: stats.pending },
    { label: 'Executed', value: 'executed', count: stats.executed },
    { label: 'Cancelled', value: 'cancelled', count: stats.cancelled },
    { label: 'Rejected', value: 'rejected', count: stats.rejected },
  ];

  const exportCsv = () => {
    const headers = ['Symbol', 'Side', 'Type', 'Quantity', 'Price', 'Status', 'Rejection Reason', 'Created', 'Executed'];
    const rows = filteredOrders.map((o) => [
      o.symbol,
      o.side,
      o.order_type,
      o.quantity.toString(),
      o.price.toString(),
      o.status,
      o.rejection_reason ?? '',
      new Date(o.created_at).toISOString(),
      o.executed_at ? new Date(o.executed_at).toISOString() : '',
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'orders.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); setRetryKey((value) => value + 1); }} />;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Orders</h1>
          <p className="text-sm text-ink-soft/50">All your orders — pending, executed, cancelled, and rejected.</p>
        </div>
        {orders.length > 0 && (
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 hover:text-gold-200 border border-gold-500/30 px-3 py-2 rounded-lg hover:bg-gold-500/10 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        )}
      </div>

      {/* Summary stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {([
          { key: 'pending', label: 'Pending', icon: Clock, color: '#D4A843' },
          { key: 'executed', label: 'Executed', icon: CheckCircle2, color: '#16C784' },
          { key: 'cancelled', label: 'Cancelled', icon: Ban, color: '#6B7280' },
          { key: 'rejected', label: 'Rejected', icon: XCircle, color: '#EA3943' },
        ] as const).map((s) => (
          <div key={s.key} className="bg-surface-2 rounded-xl border border-border p-5">
            <div className="flex items-center gap-2 mb-3">
              <s.icon className="w-4 h-4" style={{ color: s.color }} />
              <span className="text-xs font-medium text-ink-soft/50">{s.label}</span>
            </div>
            <div className="text-xl font-bold text-ink font-mono">{stats[s.key]}</div>
          </div>
        ))}
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <ClipboardList className="w-4 h-4 text-ink-soft/50" />
            <span className="text-xs font-medium text-ink-soft/50">Total</span>
          </div>
          <div className="text-xl font-bold text-ink font-mono">{stats.total}</div>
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

      {/* Orders table */}
      {filteredOrders.length === 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <ClipboardList className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">
            {orders.length === 0
              ? 'No orders yet. Place a trade from the Trade tab to see your orders here.'
              : 'No orders match this filter.'}
          </p>
        </div>
      ) : (
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Asset</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Type</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Side</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Qty</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Price</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Date</th>
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Reason</th>
                  <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((o) => {
                  const inst = INSTRUMENT_MAP.get(o.symbol);
                  const statusCfg = STATUS_CONFIG[o.status];
                  const StatusIcon = statusCfg.icon;
                  return (
                    <tr key={o.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="font-bold text-ink">{o.symbol}</div>
                        <div className="text-[10px] text-ink-soft/40">{inst?.name ?? ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 text-xs font-medium ${o.order_type === 'market' ? 'text-gold-300' : 'text-blue-400'}`}>
                          {o.order_type === 'market' ? <Zap className="w-3 h-3" /> : <Crosshair className="w-3 h-3" />}
                          {o.order_type === 'market' ? 'Market' : 'Limit'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 text-xs font-bold ${o.side === 'long' ? 'text-bull' : 'text-bear'}`}>
                          {o.side === 'long' ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                          {o.side === 'long' ? 'Buy' : 'Sell'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{o.quantity.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{formatPrice(o.symbol, o.price)}</td>
                      <td className="px-4 py-3">
                        <span
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 rounded"
                          style={{ background: statusCfg.bg, color: statusCfg.color }}
                        >
                          <StatusIcon className="w-3 h-3" />
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-soft/50 hidden md:table-cell">
                        {new Date(o.created_at).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 text-xs text-bear/70 hidden lg:table-cell">
                        {o.rejection_reason ?? ''}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {o.status === 'pending' && <button onClick={() => cancelOrder(o.id)} className="text-xs font-semibold text-bear hover:text-red-300 transition-colors">Cancel</button>}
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
