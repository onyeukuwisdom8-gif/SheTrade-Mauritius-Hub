import { useEffect, useState, useMemo, useRef } from 'react';
import {
  FileText,
  Receipt,
  Download,
  Printer,
  Calendar,
  ChevronDown,
  Check,
  Wallet,
  BarChart3,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import { supabase } from '@/lib/supabase';
import { formatPrice, INSTRUMENTS } from '@/lib/forex-engine';
import type { ToastType } from '@/components/Toast';
import { formatMoney } from '@/lib/money';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface Props {
  notify: (type: ToastType, message: string) => void;
}

type StatementType = 'account' | 'trading' | 'transaction';

interface Portfolio {
  cash_balance: number;
  starting_balance: number;
  trading_balance: number;
  created_at: string;
}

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

interface Txn {
  id: string;
  tx_id: string | null;
  type: string;
  amount: number;
  currency: string;
  status: string;
  description: string | null;
  direction: 'credit' | 'debit' | null;
  balance_after: number | null;
  created_at: string;
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

const STATEMENT_TYPES: { id: StatementType; label: string; icon: typeof FileText; description: string }[] = [
  { id: 'account', label: 'Account Statement', icon: Wallet, description: 'Portfolio balances, equity, and account summary' },
  { id: 'trading', label: 'Trading Statement', icon: BarChart3, description: 'Open & closed positions, P/L breakdown, and performance' },
  { id: 'transaction', label: 'Transaction Statement', icon: Receipt, description: 'Deposits, withdrawals, fees, and all wallet activity' },
];

const DATE_RANGES = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'ytd', label: 'Year to date', days: 0 },
  { id: 'all', label: 'All time', days: -1 },
];

function pnlSign(v: number): string {
  return v >= 0 ? '+' : '';
}

function pnlColor(v: number): string {
  return v >= 0 ? '#16C784' : '#EA3943';
}

export default function StatementsTab({ notify }: Props) {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [statementType, setStatementType] = useState<StatementType>('account');
  const [rangeId, setRangeId] = useState('30d');
  const [showRangeDropdown, setShowRangeDropdown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const printRef = useRef<HTMLDivElement>(null);

  const c = useMemo(
    () => ({
      currency,
      bg: isDark ? '#070A12' : '#F8FAFC',
      panel: isDark ? '#0D1320' : '#FFFFFF',
      panel2: isDark ? '#10182A' : '#F1F5F9',
      border: isDark ? '#1A2235' : '#E2E8F0',
      text: isDark ? '#FFFFFF' : '#1F2937',
      textDim: isDark ? '#6B7280' : '#94A3B8',
      hover: isDark ? '#131A2A' : '#F1F5F9',
      gold: '#D4A843',
      bull: '#16C784',
      bear: '#EA3943',
    }),
    [isDark, currency],
  );

  const dateRange = useMemo(() => {
    const range = DATE_RANGES.find((r) => r.id === rangeId)!;
    const end = new Date();
    let start: Date;
    if (range.days === -1) {
      start = new Date(2000, 0, 1);
    } else if (range.days === 0) {
      start = new Date(new Date().getFullYear(), 0, 1);
    } else {
      start = new Date();
      start.setDate(start.getDate() - range.days);
    }
    return { start, end, label: range.label };
  }, [rangeId]);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      setLoadError(null);
      const [portRes, posRes, txnRes] = await Promise.all([
        supabase.from('portfolios').select('cash_balance, starting_balance, trading_balance, created_at').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1).maybeSingle(),
        supabase.from('positions').select('id, symbol, side, size, entry_price, exit_price, status, created_at, closed_at').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('wallet_transactions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      ]);
      const failure = portRes.error ?? posRes.error ?? txnRes.error;
      if (failure) {
        setLoadError(failure.message);
        setLoading(false);
        return;
      }
      if (portRes.data) setPortfolio(portRes.data as Portfolio);
      setPositions((posRes.data as Position[]) ?? []);
      setTxns((txnRes.data as Txn[]) ?? []);
      setLoading(false);
    };
    load();
  }, [user, retryKey]);

  // Filter data by date range
  const filteredTxns = useMemo(() => {
    return txns.filter((t) => {
      const d = new Date(t.created_at);
      return d >= dateRange.start && d <= dateRange.end;
    });
  }, [txns, dateRange]);

  const filteredPositions = useMemo(() => {
    return positions.filter((p) => {
      const d = new Date(p.created_at);
      return d >= dateRange.start && d <= dateRange.end;
    });
  }, [positions, dateRange]);

  // Computed stats
  const accountStats = useMemo(() => {
    const cashBalance = Number(portfolio?.cash_balance ?? 0);
    const startingBalance = Number(portfolio?.starting_balance ?? 0);
    const tradingBalance = Number(portfolio?.trading_balance ?? 0);
    const totalEquity = cashBalance + tradingBalance;
    const totalReturn = totalEquity - startingBalance;
    const totalReturnPct = startingBalance > 0 ? (totalReturn / startingBalance) * 100 : 0;

    let openPositionsValue = 0;
    let realizedPnl = 0;
    let unrealizedPnl = 0;

    for (const p of positions) {
      if (p.status === 'open') {
        const inst = INSTRUMENT_MAP.get(p.symbol);
        const currentPrice = inst?.basePrice ?? p.entry_price;
        const diff = p.side === 'long' ? currentPrice - p.entry_price : p.entry_price - currentPrice;
        unrealizedPnl += diff * p.size;
        openPositionsValue += p.size * currentPrice;
      } else if (p.exit_price != null) {
        const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
        realizedPnl += diff * p.size;
      }
    }

    return {
      cashBalance,
      startingBalance,
      tradingBalance,
      totalEquity,
      totalReturn,
      totalReturnPct,
      openPositionsValue,
      realizedPnl,
      unrealizedPnl,
      accountAge: portfolio?.created_at ? Math.max(1, Math.floor((Date.now() - new Date(portfolio.created_at).getTime()) / (1000 * 60 * 60 * 24))) : 0,
    };
  }, [portfolio, positions]);

  const tradingStats = useMemo(() => {
    const totalTrades = filteredPositions.length;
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

    const closedChronological = [...filteredPositions]
      .filter((p) => p.status === 'closed' && p.exit_price != null)
      .sort((a, b) => new Date(a.closed_at ?? a.created_at).getTime() - new Date(b.closed_at ?? b.created_at).getTime());

    for (const p of closedChronological) {
      if (p.exit_price == null) continue;
      const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
      const pnl = diff * p.size;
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

    filteredPositions.forEach((p) => {
      if (p.status === 'open') openCount++;
      else closedCount++;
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
      bestTrade, worstTrade, winRate, profitFactor, avgTrade, grossProfit, grossLoss,
      avgWin: avgWinVal, avgLoss: avgLossVal, expectancy, payoffRatio,
      largestWinStreak, largestLossStreak,
    };
  }, [filteredPositions]);

  const txnStats = useMemo(() => {
    const creditTotal = filteredTxns.filter((t) => t.direction === 'credit' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
    const debitTotal = filteredTxns.filter((t) => t.direction === 'debit' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
    const byType: Record<string, { count: number; total: number }> = {};
    filteredTxns.forEach((t) => {
      if (!byType[t.type]) byType[t.type] = { count: 0, total: 0 };
      byType[t.type].count++;
      byType[t.type].total += t.direction === 'credit' ? t.amount : -t.amount;
    });
    return {
      total: filteredTxns.length,
      creditTotal,
      debitTotal,
      netFlow: creditTotal - debitTotal,
      byType,
    };
  }, [filteredTxns]);

  const accountName = profile?.username || profile?.first_name || (user?.email?.split('@')[0] ?? 'Trader');
  const accountEmail = user?.email ?? '';
  const statementDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const statementId = `ST-${Date.now().toString(36).toUpperCase().slice(0, 10)}`;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadCsv = () => {
    let headers: string[] = [];
    let rows: string[][] = [];

    if (statementType === 'account') {
      headers = ['Field', 'Value'];
      rows = [
        ['Account Holder', accountName],
        ['Email', accountEmail],
        ['Statement Date', statementDate],
        ['Starting Balance', money(accountStats.startingBalance)],
        ['Cash Balance', money(accountStats.cashBalance)],
        ['Trading Balance', money(accountStats.tradingBalance)],
        ['Total Equity', money(accountStats.totalEquity)],
        ['Total Return', money(accountStats.totalReturn)],
        ['Return %', `${accountStats.totalReturnPct.toFixed(2)}%`],
        ['Realized P/L', money(accountStats.realizedPnl)],
        ['Unrealized P/L', money(accountStats.unrealizedPnl)],
      ];
    } else if (statementType === 'trading') {
      headers = ['Symbol', 'Side', 'Size', 'Entry Price', 'Exit Price', 'Status', 'P/L', 'Opened', 'Closed'];
      rows = filteredPositions.map((p) => {
        let pnl = '';
        if (p.exit_price != null) {
          const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
          pnl = (diff * p.size).toFixed(2);
        }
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
    } else {
      headers = ['Transaction ID', 'Type', 'Direction', 'Amount', 'Currency', 'Status', 'Description', 'Balance After', 'Date'];
      rows = filteredTxns.map((t) => [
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
    }

    const csv = [headers, ...rows].map((r) => r.map((cell) => `"${cell}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${statementType}-statement-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Statement downloaded as CSV');
  };

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); setRetryKey((value) => value + 1); }} />;

  return (
    <>
      {/* Screen-only controls */}
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 print:hidden" style={{ background: c.bg, color: c.text }}>
        {/* Header */}
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold mb-1">Statements</h1>
          <p className="text-sm" style={{ color: c.textDim }}>
            Generate and download formal account, trading, and transaction statements for your records.
          </p>
        </div>

        {/* Statement type selector */}
        <div className="grid sm:grid-cols-3 gap-4">
          {STATEMENT_TYPES.map((st) => {
            const active = statementType === st.id;
            return (
              <button
                key={st.id}
                onClick={() => setStatementType(st.id)}
                className="text-left rounded-xl border p-5 transition-all"
                style={{
                  borderColor: active ? `${c.gold}80` : c.border,
                  background: active ? `${c.gold}08` : c.panel,
                }}
                onMouseEnter={(e) => { if (!active) e.currentTarget.style.borderColor = `${c.gold}40`; }}
                onMouseLeave={(e) => { if (!active) e.currentTarget.style.borderColor = c.border; }}
              >
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: active ? `${c.gold}15` : c.panel2 }}>
                    <st.icon className="w-5 h-5" style={{ color: active ? c.gold : c.textDim }} />
                  </div>
                  <span className="text-sm font-bold" style={{ color: active ? c.gold : c.text }}>{st.label}</span>
                  {active && <Check className="w-4 h-4 ml-auto" style={{ color: c.gold }} />}
                </div>
                <p className="text-xs" style={{ color: c.textDim }}>{st.description}</p>
              </button>
            );
          })}
        </div>

        {/* Date range + actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="relative">
            <button
              onClick={() => setShowRangeDropdown(!showRangeDropdown)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg border transition-colors"
              style={{ borderColor: c.border, background: c.panel, color: c.text }}
            >
              <Calendar className="w-4 h-4" style={{ color: c.textDim }} />
              {dateRange.label}
              <ChevronDown className="w-4 h-4" style={{ color: c.textDim }} />
            </button>
            {showRangeDropdown && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowRangeDropdown(false)} />
                <div className="absolute top-full mt-1 left-0 z-20 rounded-lg border shadow-xl py-1 min-w-[180px]" style={{ borderColor: c.border, background: c.panel }}>
                  {DATE_RANGES.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => { setRangeId(r.id); setShowRangeDropdown(false); }}
                      className="flex items-center justify-between w-full px-3 py-2 text-sm transition-colors text-left"
                      style={{ color: rangeId === r.id ? c.gold : c.text }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = c.hover)}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      {r.label}
                      {rangeId === r.id && <Check className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg border transition-colors"
              style={{ borderColor: c.border, background: c.panel, color: c.text }}
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Download CSV</span>
            </button>
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-lg transition-all"
              style={{ background: `linear-gradient(135deg, ${c.gold}, #B8902F)`, color: isDark ? '#070A12' : '#1A1A2E' }}
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Print / Save PDF</span>
            </button>
          </div>
        </div>

        {/* Statement preview */}
        <div className="rounded-xl border overflow-hidden" style={{ borderColor: c.border, background: c.panel }}>
          <div ref={printRef}>
            <StatementDocument
              type={statementType}
              accountName={accountName}
              accountEmail={accountEmail}
              statementDate={statementDate}
              statementId={statementId}
              dateRange={dateRange}
              accountStats={accountStats}
              tradingStats={tradingStats}
              txnStats={txnStats}
              positions={filteredPositions}
              txns={filteredTxns}
              isDark={isDark}
              c={c}
            />
          </div>
        </div>
      </div>

      {/* Print-only document */}
      <div className="hidden print:block">
        <StatementDocument
          type={statementType}
          accountName={accountName}
          accountEmail={accountEmail}
          statementDate={statementDate}
          statementId={statementId}
          dateRange={dateRange}
          accountStats={accountStats}
          tradingStats={tradingStats}
          txnStats={txnStats}
          positions={filteredPositions}
          txns={filteredTxns}
          isDark={false}
          c={c}
        />
      </div>
    </>
  );
}

// ─── Statement Document ─────────────────────────────────────────────────────

interface AccountStats {
  cashBalance: number;
  startingBalance: number;
  tradingBalance: number;
  totalEquity: number;
  totalReturn: number;
  totalReturnPct: number;
  openPositionsValue: number;
  realizedPnl: number;
  unrealizedPnl: number;
  accountAge: number;
}

interface TradingStats {
  totalTrades: number;
  openCount: number;
  closedCount: number;
  wins: number;
  losses: number;
  totalPnl: number;
  totalVolume: number;
  bestTrade: number;
  worstTrade: number;
  winRate: number;
  profitFactor: number;
  avgTrade: number;
  grossProfit: number;
  grossLoss: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  payoffRatio: number;
  largestWinStreak: number;
  largestLossStreak: number;
}

interface TxnStats {
  total: number;
  creditTotal: number;
  debitTotal: number;
  netFlow: number;
  byType: Record<string, { count: number; total: number }>;
}

interface StatementDocumentProps {
  type: StatementType;
  accountName: string;
  accountEmail: string;
  statementDate: string;
  statementId: string;
  dateRange: { start: Date; end: Date; label: string };
  accountStats: AccountStats;
  tradingStats: TradingStats;
  txnStats: TxnStats;
  positions: Position[];
  txns: Txn[];
  isDark: boolean;
  c: Record<string, string>;
}

function StatementDocument(props: StatementDocumentProps) {
  const { type, accountName, accountEmail, statementDate, statementId, dateRange, accountStats, tradingStats, txnStats, positions, txns, isDark, c } = props;
  const currency = c.currency;

  const fmtDate = (d: Date) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const periodLabel = `${fmtDate(dateRange.start)} – ${fmtDate(dateRange.end)}`;

  const titleMap = {
    account: 'Account Statement',
    trading: 'Trading Statement',
    transaction: 'Transaction Statement',
  };

  return (
    <div style={{ background: isDark ? '#0D1320' : '#FFFFFF', color: isDark ? '#FFFFFF' : '#1F2937', minHeight: '500px' }} className="print:bg-white print:text-black">
      {/* Document header */}
      <div className="px-6 sm:px-10 py-6 border-b" style={{ borderColor: c.border }}>
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <FileText className="w-5 h-5" style={{ color: c.gold }} />
              <h2 className="text-lg font-bold">{titleMap[type]}</h2>
            </div>
            <div className="text-xs" style={{ color: c.textDim }}>Statement ID: {statementId}</div>
          </div>
          <div className="text-right text-xs" style={{ color: c.textDim }}>
            <div className="font-bold" style={{ color: c.text }}>SheTrade</div>
            <div>Generated: {statementDate}</div>
            <div>Period: {periodLabel}</div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <div style={{ color: c.textDim }}>Account Holder</div>
            <div className="font-bold mt-0.5">{accountName}</div>
          </div>
          <div>
            <div style={{ color: c.textDim }}>Email</div>
            <div className="font-bold mt-0.5 truncate">{accountEmail}</div>
          </div>
          <div>
            <div style={{ color: c.textDim }}>Account Age</div>
            <div className="font-bold mt-0.5">{accountStats.accountAge} days</div>
          </div>
          <div>
            <div style={{ color: c.textDim }}>Currency</div>
            <div className="font-bold mt-0.5">{currency}</div>
          </div>
        </div>
      </div>

      {/* Statement body */}
      <div className="px-6 sm:px-10 py-6">
        {type === 'account' && <AccountStatementBody stats={accountStats} positions={positions.filter((p) => p.status === 'open')} c={c} />}
        {type === 'trading' && <TradingStatementBody stats={tradingStats} positions={positions} c={c} />}
        {type === 'transaction' && <TransactionStatementBody stats={txnStats} txns={txns} c={c} />}
      </div>

      {/* Footer */}
      <div className="px-6 sm:px-10 py-4 border-t text-xs" style={{ borderColor: c.border, color: c.textDim }}>
        <p className="mb-1">
          This statement is generated electronically by SheTrade and is for informational purposes only.
          Prices shown are from the simulated trading environment and do not represent real market values.
        </p>
        <p>SheTrade Virtual Trading Platform — Statement ID: {statementId}</p>
      </div>
    </div>
  );
}

// ─── Account Statement Body ─────────────────────────────────────────────────

function AccountStatementBody({ stats, positions, c }: { stats: AccountStats; positions: Position[]; c: Record<string, string> }) {
  const money = (v: number) => formatMoney(v, c.currency);
  return (
    <div className="space-y-6">
      {/* Balance summary */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Portfolio Summary</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-px rounded-lg overflow-hidden border" style={{ borderColor: c.border, background: c.border }}>
          <SummaryRow label="Starting Balance" value={money(stats.startingBalance)} c={c} />
          <SummaryRow label="Cash Balance" value={money(stats.cashBalance)} c={c} />
          <SummaryRow label="Trading Balance" value={money(stats.tradingBalance)} c={c} />
          <SummaryRow label="Total Equity" value={money(stats.totalEquity)} bold c={c} />
          <SummaryRow
            label="Total Return"
            value={`${pnlSign(stats.totalReturn)}${money(stats.totalReturn)}`}
            color={pnlColor(stats.totalReturn)}
            bold
            c={c}
          />
          <SummaryRow
            label="Return %"
            value={`${pnlSign(stats.totalReturnPct)}${stats.totalReturnPct.toFixed(2)}%`}
            color={pnlColor(stats.totalReturnPct)}
            bold
            c={c}
          />
        </div>
      </div>

      {/* P/L breakdown */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Profit / Loss Breakdown</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-px rounded-lg overflow-hidden border" style={{ borderColor: c.border, background: c.border }}>
          <SummaryRow
            label="Realized P/L"
            value={`${pnlSign(stats.realizedPnl)}${money(stats.realizedPnl)}`}
            color={pnlColor(stats.realizedPnl)}
            c={c}
          />
          <SummaryRow
            label="Unrealized P/L"
            value={`${pnlSign(stats.unrealizedPnl)}${money(stats.unrealizedPnl)}`}
            color={pnlColor(stats.unrealizedPnl)}
            c={c}
          />
          <SummaryRow label="Open Positions Value" value={money(stats.openPositionsValue)} c={c} />
        </div>
      </div>

      {/* Open positions snapshot */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Open Positions</h3>
        <OpenPositionsTable positions={positions} c={c} />
      </div>
    </div>
  );
}

// ─── Trading Statement Body ──────────────────────────────────────────────────

function TradingStatementBody({ stats, positions, c }: { stats: TradingStats; positions: Position[]; c: Record<string, string> }) {
  const money = (v: number) => formatMoney(v, c.currency);
  return (
    <div className="space-y-6">
      {/* Performance summary */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Performance Summary</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px rounded-lg overflow-hidden border" style={{ borderColor: c.border, background: c.border }}>
          <SummaryRow label="Total Trades" value={stats.totalTrades.toString()} c={c} />
          <SummaryRow label="Open" value={stats.openCount.toString()} c={c} />
          <SummaryRow label="Closed" value={stats.closedCount.toString()} c={c} />
          <SummaryRow label="Win Rate" value={`${stats.winRate.toFixed(1)}%`} c={c} />
          <SummaryRow label="Wins" value={stats.wins.toString()} color="#16C784" c={c} />
          <SummaryRow label="Losses" value={stats.losses.toString()} color="#EA3943" c={c} />
          <SummaryRow label="Profit Factor" value={stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2)} c={c} />
          <SummaryRow label="Total Volume" value={money(stats.totalVolume)} c={c} />
          <SummaryRow
            label="Net P/L"
            value={`${pnlSign(stats.totalPnl)}${money(stats.totalPnl)}`}
            color={pnlColor(stats.totalPnl)}
            bold
            c={c}
          />
          <SummaryRow
            label="Avg Trade"
            value={`${pnlSign(stats.avgTrade)}${money(stats.avgTrade)}`}
            color={pnlColor(stats.avgTrade)}
            c={c}
          />
          <SummaryRow
            label="Best Trade"
            value={stats.bestTrade !== 0 ? `${pnlSign(stats.bestTrade)}${money(stats.bestTrade)}` : '—'}
            color="#16C784"
            c={c}
          />
          <SummaryRow
            label="Worst Trade"
            value={stats.worstTrade !== 0 ? `-${money(Math.abs(stats.worstTrade))}` : '—'}
            color="#EA3943"
            c={c}
          />
          <SummaryRow
            label="Avg Win"
            value={stats.avgWin > 0 ? `+${money(stats.avgWin)}` : '—'}
            color="#16C784"
            c={c}
          />
          <SummaryRow
            label="Avg Loss"
            value={stats.avgLoss > 0 ? `-${money(stats.avgLoss)}` : '—'}
            color="#EA3943"
            c={c}
          />
          <SummaryRow
            label="Expectancy"
            value={`${pnlSign(stats.expectancy)}${money(stats.expectancy)}`}
            color={pnlColor(stats.expectancy)}
            c={c}
          />
          <SummaryRow label="Payoff Ratio" value={stats.payoffRatio.toFixed(2)} c={c} />
          <SummaryRow label="Win Streak" value={stats.largestWinStreak.toString()} color="#16C784" c={c} />
          <SummaryRow label="Loss Streak" value={stats.largestLossStreak.toString()} color="#EA3943" c={c} />
        </div>
      </div>

      {/* Positions table */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Position History</h3>
        <PositionsTable positions={positions} c={c} />
      </div>
    </div>
  );
}

// ─── Transaction Statement Body ─────────────────────────────────────────────

function TransactionStatementBody({ stats, txns, c }: { stats: TxnStats; txns: Txn[]; c: Record<string, string> }) {
  const money = (v: number) => formatMoney(v, c.currency);
  return (
    <div className="space-y-6">
      {/* Flow summary */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Cash Flow Summary</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px rounded-lg overflow-hidden border" style={{ borderColor: c.border, background: c.border }}>
          <SummaryRow label="Total Transactions" value={stats.total.toString()} c={c} />
          <SummaryRow label="Total Inflow" value={money(stats.creditTotal)} color="#16C784" c={c} />
          <SummaryRow label="Total Outflow" value={money(stats.debitTotal)} color="#EA3943" c={c} />
          <SummaryRow
            label="Net Flow"
            value={`${pnlSign(stats.netFlow)}${money(Math.abs(stats.netFlow))}`}
            color={pnlColor(stats.netFlow)}
            bold
            c={c}
          />
        </div>
      </div>

      {/* Breakdown by type */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Breakdown by Type</h3>
        <div className="rounded-lg border overflow-hidden" style={{ borderColor: c.border }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${c.border}` }}>
                <th className="text-left px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Type</th>
                <th className="text-right px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Count</th>
                <th className="text-right px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Net Amount</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(stats.byType).map(([type, data]) => (
                <tr key={type} style={{ borderBottom: `1px solid ${c.border}` }}>
                  <td className="px-4 py-2.5 capitalize font-medium">{type.replace(/_/g, ' ')}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{data.count}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold" style={{ color: data.total >= 0 ? '#16C784' : '#EA3943' }}>
                    {data.total >= 0 ? '+' : '-'}{money(Math.abs(data.total))}
                  </td>
                </tr>
              ))}
              {Object.keys(stats.byType).length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-sm" style={{ color: c.textDim }}>
                    No transactions in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Transactions table */}
      <div>
        <h3 className="text-sm font-bold uppercase tracking-wider mb-3" style={{ color: c.textDim }}>Transaction Ledger</h3>
        <TransactionsTable txns={txns} c={c} />
      </div>
    </div>
  );
}

// ─── Shared components ───────────────────────────────────────────────────────

function SummaryRow({ label, value, color, bold, c }: { label: string; value: string; color?: string; bold?: boolean; c: Record<string, string> }) {
  return (
    <div className="px-4 py-3" style={{ background: c.panel }}>
      <div className="text-[10px] uppercase tracking-wider" style={{ color: c.textDim }}>{label}</div>
      <div className="text-sm font-mono mt-0.5" style={{ color: color ?? c.text, fontWeight: bold ? 700 : 600 }}>{value}</div>
    </div>
  );
}

function PositionsTable({ positions, c }: { positions: Position[]; c: Record<string, string> }) {
  const money = (v: number) => formatMoney(v, c.currency);
  if (positions.length === 0) {
    return <EmptyTable message="No positions in this period." c={c} />;
  }
  return (
    <div className="rounded-lg border overflow-x-auto" style={{ borderColor: c.border }}>
      <table className="w-full text-sm">
        <thead>
          <tr style={{ borderBottom: `1px solid ${c.border}` }}>
            <th className="text-left px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Symbol</th>
            <th className="text-left px-3 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Side</th>
            <th className="text-right px-3 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Size</th>
            <th className="text-right px-3 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Entry</th>
            <th className="text-right px-3 py-2.5 text-xs font-bold uppercase tracking-wider hidden sm:table-cell" style={{ color: c.textDim }}>Exit</th>
            <th className="text-left px-3 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Status</th>
            <th className="text-right px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>P/L</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            let pnl: number | null = null;
            if (p.exit_price != null) {
              const diff = p.side === 'long' ? p.exit_price - p.entry_price : p.entry_price - p.exit_price;
              pnl = diff * p.size;
            }
            return (
              <tr key={p.id} style={{ borderBottom: `1px solid ${c.border}` }}>
                <td className="px-4 py-2.5 font-bold">{p.symbol}</td>
                <td className="px-3 py-2.5">
                  <span className="text-xs font-bold" style={{ color: p.side === 'long' ? '#16C784' : '#EA3943' }}>
                    {p.side.toUpperCase()}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">{p.size.toLocaleString()}</td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">{formatPrice(p.symbol, p.entry_price)}</td>
                <td className="px-3 py-2.5 text-right font-mono text-xs hidden sm:table-cell">
                  {p.exit_price != null ? formatPrice(p.symbol, p.exit_price) : '—'}
                </td>
                <td className="px-3 py-2.5 text-xs" style={{ color: p.status === 'open' ? c.gold : c.textDim }}>{p.status}</td>
                <td className="px-4 py-2.5 text-right font-mono font-bold text-xs" style={{ color: pnl != null ? pnlColor(pnl) : c.textDim }}>
                  {pnl != null ? `${pnlSign(pnl)}${money(pnl)}` : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TransactionsTable({ txns, c }: { txns: Txn[]; c: Record<string, string> }) {
  const money = (v: number) => formatMoney(v, c.currency);
  if (txns.length === 0) {
    return <EmptyTable message="No transactions in this period." c={c} />;
  }
  return (
    <div className="rounded-lg border overflow-x-auto" style={{ borderColor: c.border }}>
      <table className="w-full text-sm">
        <thead>
          <tr style={{ borderBottom: `1px solid ${c.border}` }}>
            <th className="text-left px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Type</th>
            <th className="text-left px-3 py-2.5 text-xs font-bold uppercase tracking-wider hidden md:table-cell" style={{ color: c.textDim }}>Tx ID</th>
            <th className="text-right px-3 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Amount</th>
            <th className="text-left px-3 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Status</th>
            <th className="text-right px-3 py-2.5 text-xs font-bold uppercase tracking-wider hidden sm:table-cell" style={{ color: c.textDim }}>Balance After</th>
            <th className="text-left px-4 py-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Date</th>
          </tr>
        </thead>
        <tbody>
          {txns.map((t) => {
            const isCredit = t.direction === 'credit';
            return (
              <tr key={t.id} style={{ borderBottom: `1px solid ${c.border}` }}>
                <td className="px-4 py-2.5 capitalize font-medium">{t.type.replace(/_/g, ' ')}</td>
                <td className="px-3 py-2.5 hidden md:table-cell font-mono text-xs" style={{ color: c.textDim }}>{t.tx_id ?? '—'}</td>
                <td className="px-3 py-2.5 text-right font-mono font-bold text-xs" style={{ color: isCredit ? '#16C784' : '#EA3943' }}>
                  {isCredit ? '+' : '-'}{money(t.amount)}
                </td>
                <td className="px-3 py-2.5 text-xs" style={{ color: t.status === 'completed' ? '#16C784' : t.status === 'pending' ? c.gold : '#EA3943' }}>
                  {t.status}
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs hidden sm:table-cell" style={{ color: c.textDim }}>
                  {t.balance_after != null ? money(t.balance_after) : '—'}
                </td>
                <td className="px-4 py-2.5 text-xs whitespace-nowrap" style={{ color: c.textDim }}>
                  {new Date(t.created_at).toLocaleDateString()}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OpenPositionsTable({ positions, c }: { positions: Position[]; c: Record<string, string> }) {
  if (positions.length === 0) {
    return <EmptyTable message="No open positions." c={c} />;
  }
  return <PositionsTable positions={positions} c={c} />;
}

function EmptyTable({ message, c }: { message: string; c: Record<string, string> }) {
  return (
    <div className="rounded-lg border p-8 text-center text-sm" style={{ borderColor: c.border, color: c.textDim }}>
      {message}
    </div>
  );
}
