import { useEffect, useState, useMemo } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowLeftRight,
  TrendingUp,
  TrendingDown,
  Receipt,
  Percent,
  Download,
  Search,
  Clock,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  Filter,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import type { ToastType } from '@/components/Toast';
import { Wallet } from 'lucide-react';
import { formatMoney } from '@/lib/money';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface Props {
  notify: (type: ToastType, message: string) => void;
}

interface Txn {
  id: string;
  tx_id: string | null;
  type: string;
  amount: number;
  currency: string;
  status: string;
  description: string | null;
  direction: 'credit' | 'debit' | null;
  reference_id: string | null;
  balance_after: number | null;
  created_at: string;
}

type TxConfig = { icon: typeof ArrowDownToLine; color: string; bg: string; label: string };
type StatusConfig = { icon: typeof Clock; color: string; label: string };

const TX_CONFIG: Record<string, TxConfig> = {
  deposit: { icon: ArrowDownToLine, color: '#16C784', bg: 'rgba(22,199,132,0.12)', label: 'Deposit' },
  withdraw: { icon: ArrowUpFromLine, color: '#EA3943', bg: 'rgba(234,57,67,0.12)', label: 'Withdrawal' },
  trade_open: { icon: TrendingUp, color: '#4DA3FF', bg: 'rgba(77,163,255,0.12)', label: 'Trade Open' },
  trade_close: { icon: TrendingDown, color: '#D4A843', bg: 'rgba(212,168,67,0.12)', label: 'Trade Close' },
  fee: { icon: Receipt, color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: 'Fee' },
  commission: { icon: Percent, color: '#F7931A', bg: 'rgba(247,147,26,0.12)', label: 'Commission' },
  transfer_in: { icon: ArrowLeftRight, color: '#16C784', bg: 'rgba(22,199,132,0.12)', label: 'Transfer In' },
  transfer_out: { icon: ArrowLeftRight, color: '#4DA3FF', bg: 'rgba(77,163,255,0.12)', label: 'Transfer Out' },
  admin_balance_adjustment: { icon: Wallet, color: '#D4A843', bg: 'rgba(212,168,67,0.12)', label: 'Balance Adjustment' },
  admin_pnl_adjustment: { icon: TrendingUp, color: '#D4A843', bg: 'rgba(212,168,67,0.12)', label: 'Profit/Loss Adjustment' },
};

const STATUS_CONFIG: Record<string, StatusConfig> = {
  pending: { icon: Clock, color: '#D4A843', label: 'Pending' },
  completed: { icon: CheckCircle2, color: '#16C784', label: 'Completed' },
  failed: { icon: XCircle, color: '#EA3943', label: 'Failed' },
};

const UNKNOWN_TX_CONFIG: TxConfig = {
  icon: Receipt,
  color: '#6B7280',
  bg: 'rgba(107,114,128,0.12)',
  label: 'Transaction',
};

const UNKNOWN_STATUS_CONFIG: StatusConfig = {
  icon: Clock,
  color: '#6B7280',
  label: 'Unknown',
};

type TypeFilter = 'all' | 'deposit' | 'withdraw' | 'trade_open' | 'fee' | 'commission' | 'transfer_in';

export default function TransactionsTab({ notify }: Props) {
  void notify;
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cashBalance, setCashBalance] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      setLoadError(null);
      const { data: txData, error: txError } = await supabase
        .from('wallet_transactions')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      if (txError) {
        setLoadError(txError.message);
        setLoading(false);
        return;
      }
      setTxns(((txData as Txn[]) ?? []).map((transaction) => ({
        ...transaction,
        amount: Number(transaction.amount ?? 0),
        balance_after: transaction.balance_after == null ? null : Number(transaction.balance_after),
      })));
      const { data: port, error: portError } = await supabase
        .from('portfolios')
        .select('cash_balance, admin_cash_balance, admin_override_active')
        .eq('user_id', user.id)
        .maybeSingle();
      if (portError) {
        setLoadError(portError.message);
        setLoading(false);
        return;
      }
      if (port) {
        const p = port as { cash_balance: number; admin_cash_balance: number | null; admin_override_active: boolean };
        setCashBalance(p.admin_override_active && p.admin_cash_balance != null ? p.admin_cash_balance : p.cash_balance);
      }
      setLoading(false);
    };
    load();
  }, [user, retryKey]);

  const stats = useMemo(() => {
    const creditTotal = txns.filter((t) => t.direction === 'credit' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
    const debitTotal = txns.filter((t) => t.direction === 'debit' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
    return {
      total: txns.length,
      deposits: txns.filter((t) => t.type === 'deposit').length,
      withdrawals: txns.filter((t) => t.type === 'withdraw').length,
      trades: txns.filter((t) => t.type === 'trade_open' || t.type === 'trade_close').length,
      fees: txns.filter((t) => t.type === 'fee').length,
      commissions: txns.filter((t) => t.type === 'commission').length,
      transfers: txns.filter((t) => t.type === 'transfer_in' || t.type === 'transfer_out').length,
      creditTotal,
      debitTotal,
    };
  }, [txns]);

  const filteredTxns = useMemo(() => {
    let result = txns;
    if (filter !== 'all') result = result.filter((t) => t.type === filter);
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      result = result.filter((t) =>
        (t.tx_id ?? '').toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q) ||
        t.type.toLowerCase().includes(q) ||
        t.currency.toLowerCase().includes(q)
      );
    }
    return result;
  }, [txns, filter, search]);

  const filterButtons: { label: string; value: TypeFilter; count: number }[] = [
    { label: 'All', value: 'all', count: stats.total },
    { label: 'Deposits', value: 'deposit', count: stats.deposits },
    { label: 'Withdrawals', value: 'withdraw', count: stats.withdrawals },
    { label: 'Trades', value: 'trade_open', count: stats.trades },
    { label: 'Fees', value: 'fee', count: stats.fees },
    { label: 'Commissions', value: 'commission', count: stats.commissions },
    { label: 'Transfers', value: 'transfer_in', count: stats.transfers },
  ];

  const copyTxId = (txId: string) => {
    navigator.clipboard.writeText(txId);
    setCopiedId(txId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const exportCsv = () => {
    const headers = ['Transaction ID', 'Type', 'Direction', 'Amount', 'Currency', 'Status', 'Description', 'Balance After', 'Date'];
    const rows = filteredTxns.map((t) => [
      t.tx_id ?? '',
      t.type,
      t.direction ?? '',
      t.amount.toString(),
      t.currency,
      t.status,
      t.description ?? '',
      t.balance_after != null ? t.balance_after.toString() : '',
      new Date(t.created_at).toISOString(),
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); setRetryKey((value) => value + 1); }} />;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Transactions</h1>
          <p className="text-sm text-ink-soft/50">Complete ledger of deposits, withdrawals, trades, fees, commissions, and transfers.</p>
        </div>
        {txns.length > 0 && (
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 hover:text-gold-200 border border-gold-500/30 px-3 py-2 rounded-lg hover:bg-gold-500/10 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        )}
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <Wallet className="w-4 h-4 text-gold-300" />
            <span className="text-xs font-medium text-ink-soft/50">Total Balance</span>
          </div>
          <div className="text-lg sm:text-xl font-bold text-ink font-mono">{money(cashBalance ?? 0)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <ArrowUpFromLine className="w-4 h-4 text-bear" />
            <span className="text-xs font-medium text-ink-soft/50">Total Outflow</span>
          </div>
          <div className="text-lg sm:text-xl font-bold text-bear font-mono">{money(stats.debitTotal)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <Receipt className="w-4 h-4 text-gold-300" />
            <span className="text-xs font-medium text-ink-soft/50">Net Flow</span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono ${stats.creditTotal - stats.debitTotal >= 0 ? 'text-bull' : 'text-bear'}`}>
            {stats.creditTotal - stats.debitTotal >= 0 ? '+' : '-'}{money(Math.abs(stats.creditTotal - stats.debitTotal))}
          </div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-3">
            <ArrowLeftRight className="w-4 h-4 text-blue-400" />
            <span className="text-xs font-medium text-ink-soft/50">Total Transactions</span>
          </div>
          <div className="text-lg sm:text-xl font-bold text-ink font-mono">{stats.total}</div>
        </div>
      </div>

      {/* Search + filter bar */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ID, description, or type..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-surface-2 text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
          />
        </div>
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
      </div>

      {/* Transactions table */}
      {filteredTxns.length === 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <Receipt className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">
            {txns.length === 0
              ? 'No transactions yet. Make a deposit, place a trade, or transfer funds to see activity here.'
              : 'No transactions match your search or filter.'}
          </p>
        </div>
      ) : (
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Type</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Tx ID</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Amount</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Description</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Balance After</th>
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredTxns.map((t) => {
                  const txCfg = TX_CONFIG[t.type] ?? {
                    ...UNKNOWN_TX_CONFIG,
                    label: t.type
                      ? t.type.split('_').filter(Boolean).map((part) => part[0]?.toUpperCase() + part.slice(1)).join(' ')
                      : UNKNOWN_TX_CONFIG.label,
                  };
                  const TxIcon = txCfg.icon;
                  const statusCfg = STATUS_CONFIG[t.status] ?? {
                    ...UNKNOWN_STATUS_CONFIG,
                    label: t.status
                      ? t.status[0]?.toUpperCase() + t.status.slice(1)
                      : UNKNOWN_STATUS_CONFIG.label,
                  };
                  const StatusIcon = statusCfg.icon;
                  const isCredit = t.direction === 'credit';
                  return (
                    <tr key={t.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: txCfg.bg }}>
                            <TxIcon className="w-4 h-4" style={{ color: txCfg.color }} />
                          </div>
                          <span className="font-bold text-ink whitespace-nowrap">{txCfg.label}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        {t.tx_id && (
                          <button
                            onClick={() => copyTxId(t.tx_id!)}
                            className="inline-flex items-center gap-1.5 text-xs font-mono text-ink-soft/60 hover:text-gold-300 transition-colors"
                          >
                            {t.tx_id}
                            {copiedId === t.tx_id ? (
                              <Check className="w-3 h-3 text-bull" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1 font-mono font-bold" style={{ color: isCredit ? '#16C784' : '#EA3943' }}>
                          {isCredit ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                          {isCredit ? '+' : '-'}{money(t.amount)}
                        </span>
                        <div className="text-[10px] text-ink-soft/40 mt-0.5">{t.currency}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: statusCfg.color }}>
                          <StatusIcon className="w-3 h-3" />
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-soft/50 hidden lg:table-cell max-w-xs truncate">
                        {t.description ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/60 hidden sm:table-cell">
                        {t.balance_after != null ? money(t.balance_after) : '—'}
                      </td>
                      <td className="px-5 py-3 text-xs text-ink-soft/50 whitespace-nowrap">
                        {new Date(t.created_at).toLocaleString()}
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
