import { useEffect, useState, useMemo, useCallback } from 'react';
import {
  Wallet,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowLeftRight,
  Bitcoin,
  Download,
  TrendingUp,
  TrendingDown,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  X,
  DollarSign,
  Coins,
  Plus,
  Minus,
  User,
  Building2,
  Copy,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { forexEngine, formatPrice, INSTRUMENTS, type PriceTick } from '@/lib/forex-engine';
import type { ToastType } from '@/components/Toast';

interface Portfolio {
  cash_balance: number;
  trading_balance: number;
  starting_balance: number;
}

interface CryptoBalance {
  id: string;
  symbol: string;
  balance: number;
}

interface WalletTx {
  id: string;
  tx_id: string | null;
  type: 'deposit' | 'withdraw' | 'transfer_in' | 'transfer_out';
  amount: number;
  currency: string;
  status: 'pending' | 'completed' | 'failed';
  description: string | null;
  created_at: string;
  direction: string | null;
  balance_after: number | null;
}

interface DepositAccount {
  id: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  routing_number: string | null;
  swift_code: string | null;
  country: string | null;
  currency: string;
}

interface CryptoWallet {
  id: string;
  coin: string;
  network: string;
  address: string;
  label: string | null;
}

interface DepositRequest {
  id: string;
  amount: number;
  method: string;
  status: string;
  created_at: string;
}

interface WithdrawalRequest {
  id: string;
  amount: number;
  method: string;
  status: string;
  created_at: string;
}

interface Props {
  notify: (type: ToastType, message: string) => void;
  onBalanceChange?: () => void;
}

const TX_CONFIG: Record<string, { icon: typeof ArrowDownToLine; color: string; bg: string; label: string }> = {
  deposit: { icon: ArrowDownToLine, color: '#16C784', bg: 'rgba(22,199,132,0.12)', label: 'Deposit' },
  withdraw: { icon: ArrowUpFromLine, color: '#EA3943', bg: 'rgba(234,57,67,0.12)', label: 'Withdrawal' },
  transfer_in: { icon: ArrowLeftRight, color: '#D4A843', bg: 'rgba(212,168,67,0.12)', label: 'Transfer In' },
  transfer_out: { icon: ArrowLeftRight, color: '#4DA3FF', bg: 'rgba(77,163,255,0.12)', label: 'Transfer Out' },
  trade_open: { icon: TrendingUp, color: '#4DA3FF', bg: 'rgba(77,163,255,0.12)', label: 'Trade Open' },
  trade_close: { icon: TrendingDown, color: '#D4A843', bg: 'rgba(212,168,67,0.12)', label: 'Trade Close' },
};
const TX_DEFAULT = { icon: ArrowLeftRight, color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: 'Transaction' };

const STATUS_CONFIG: Record<string, { icon: typeof Clock; color: string; label: string }> = {
  pending: { icon: Clock, color: '#D4A843', label: 'Pending' },
  completed: { icon: CheckCircle2, color: '#16C784', label: 'Completed' },
  failed: { icon: XCircle, color: '#EA3943', label: 'Failed' },
};
const STATUS_DEFAULT = { icon: Clock, color: '#6B7280', label: 'Unknown' };

function money(v: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function cryptoAmount(v: number, symbol: string): string {
  const inst = INSTRUMENTS.find((i) => i.symbol === symbol);
  const decimals = inst && inst.basePrice < 1 ? 4 : inst && inst.basePrice < 100 ? 2 : 6;
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
}

type ModalType = 'deposit' | 'withdraw' | 'transfer' | 'transfer_user' | null;

export default function WalletTab({ notify, onBalanceChange }: Props) {
  const { user } = useAuth();
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [cryptoBalances, setCryptoBalances] = useState<CryptoBalance[]>([]);
  const [transactions, setTransactions] = useState<WalletTx[]>([]);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<ModalType>(null);
  const [amount, setAmount] = useState('');
  const [transferDirection, setTransferDirection] = useState<'to_trading' | 'to_cash'>('to_trading');
  const [submitting, setSubmitting] = useState(false);

  // Deposit state
  const [depositMethod, setDepositMethod] = useState<'bank' | 'crypto'>('bank');
  const [depositAccounts, setDepositAccounts] = useState<DepositAccount[]>([]);
  const [cryptoWallets, setCryptoWallets] = useState<CryptoWallet[]>([]);
  const [selectedDepositAccount, setSelectedDepositAccount] = useState<string>('');
  const [selectedCryptoWallet, setSelectedCryptoWallet] = useState<string>('');

  // Withdraw state
  const [withdrawMethod, setWithdrawMethod] = useState<'bank' | 'crypto'>('bank');
  const [withdrawDestAccount, setWithdrawDestAccount] = useState('');
  const [withdrawDestAddress, setWithdrawDestAddress] = useState('');

  // User transfer state
  const [transferRecipient, setTransferRecipient] = useState('');

  // Pending requests
  const [pendingDeposits, setPendingDeposits] = useState<DepositRequest[]>([]);
  const [pendingWithdrawals, setPendingWithdrawals] = useState<WithdrawalRequest[]>([]);

  const loadData = useCallback(async () => {
    if (!user) return;
    const [portRes, cryptoRes, txRes, depReqRes, withReqRes] = await Promise.all([
      supabase.from('portfolios').select('cash_balance, trading_balance, starting_balance').eq('user_id', user.id).maybeSingle(),
      supabase.from('crypto_balances').select('id, symbol, balance').eq('user_id', user.id).order('symbol', { ascending: true }),
      supabase.from('wallet_transactions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100),
      supabase.from('deposit_requests').select('id, amount, method, status, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('withdrawal_requests').select('id, amount, method, status, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
    ]);

    if (portRes.data) {
      setPortfolio(portRes.data as Portfolio);
    } else if (!portRes.error) {
      const { data: newPort } = await supabase
        .from('portfolios')
        .insert({ user_id: user.id, cash_balance: 0, starting_balance: 0, trading_balance: 0 })
        .select('cash_balance, trading_balance, starting_balance')
        .maybeSingle();
      if (newPort) setPortfolio(newPort as Portfolio);
    }
    setCryptoBalances((cryptoRes.data as CryptoBalance[]) ?? []);
    setTransactions((txRes.data as WalletTx[]) ?? []);
    setPendingDeposits((depReqRes.data as DepositRequest[]) ?? []);
    setPendingWithdrawals((withReqRes.data as WithdrawalRequest[]) ?? []);
    setLoading(false);
  }, [user]);

  const loadPaymentMethods = useCallback(async () => {
    const [bankRes, cryptoRes] = await Promise.all([
      supabase.from('deposit_accounts').select('id, bank_name, account_name, account_number, routing_number, swift_code, country, currency').eq('status', 'approved'),
      supabase.from('crypto_wallets').select('id, coin, network, address, label').eq('status', 'approved'),
    ]);
    setDepositAccounts((bankRes.data as DepositAccount[]) ?? []);
    setCryptoWallets((cryptoRes.data as CryptoWallet[]) ?? []);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Realtime: refresh when any wallet-related table changes
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('wallet-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_transactions', filter: `user_id=eq.${user.id}` }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deposit_requests', filter: `user_id=eq.${user.id}` }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawal_requests', filter: `user_id=eq.${user.id}` }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'portfolios', filter: `user_id=eq.${user.id}` }, () => loadData())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, loadData]);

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

  const cashBalance = portfolio?.cash_balance ?? 0;
  const tradingBalance = portfolio?.trading_balance ?? 0;
  const startingBalance = portfolio?.starting_balance ?? 0;

  const cryptoValue = useMemo(() => {
    return cryptoBalances.reduce((sum, cb) => {
      const tick = prices.get(cb.symbol);
      const price = tick?.bid ?? 0;
      return sum + price * cb.balance;
    }, 0);
  }, [cryptoBalances, prices]);

  const totalDeposits = useMemo(() => {
    return transactions.filter((t) => t.type === 'deposit' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
  }, [transactions]);

  const totalWithdrawals = useMemo(() => {
    return transactions.filter((t) => t.type === 'withdraw' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
  }, [transactions]);

  const handleDeposit = async () => {
    if (!user || !portfolio) return;
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      notify('error', 'Enter a valid amount');
      return;
    }
    if (depositMethod === 'bank' && !selectedDepositAccount) {
      notify('error', 'Select a bank account');
      return;
    }
    if (depositMethod === 'crypto' && !selectedCryptoWallet) {
      notify('error', 'Select a crypto wallet');
      return;
    }
    setSubmitting(true);
    const methodDetails = depositMethod === 'bank'
      ? { account_id: selectedDepositAccount }
      : { wallet_id: selectedCryptoWallet };
    const { data, error } = await supabase.rpc('request_deposit', {
      p_amount: amt,
      p_method: depositMethod,
      p_method_details: methodDetails,
    });
    setSubmitting(false);
    if (error || !data) {
      notify('error', error?.message || 'Deposit request failed. Please try again.');
      return;
    }
    setAmount('');
    setModal(null);
    notify('success', `Deposit request of $${money(amt)} submitted. Your balance will be credited once admin confirms the payment.`);
    loadData();
    onBalanceChange?.();
  };

  const handleWithdraw = async () => {
    if (!user || !portfolio) return;
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      notify('error', 'Enter a valid amount');
      return;
    }
    if (amt > cashBalance) {
      notify('error', 'Insufficient cash balance');
      return;
    }
    if (withdrawMethod === 'bank' && !withdrawDestAccount.trim()) {
      notify('error', 'Enter your bank account details');
      return;
    }
    if (withdrawMethod === 'crypto' && !withdrawDestAddress.trim()) {
      notify('error', 'Enter your crypto wallet address');
      return;
    }
    setSubmitting(true);
    const destDetails = withdrawMethod === 'bank'
      ? { account_details: withdrawDestAccount.trim() }
      : { wallet_address: withdrawDestAddress.trim() };
    const { data, error } = await supabase.rpc('request_withdrawal', {
      p_amount: amt,
      p_method: withdrawMethod,
      p_destination_details: destDetails,
    });
    setSubmitting(false);
    if (error || !data) {
      notify('error', error?.message || 'Withdrawal failed. Please try again.');
      return;
    }
    const result = data as { new_balance: number };
    setPortfolio({ ...portfolio, cash_balance: result.new_balance });
    setAmount('');
    setWithdrawDestAccount('');
    setWithdrawDestAddress('');
    setModal(null);
    notify('success', `Withdrawal request of $${money(amt)} submitted. $${money(amt)} has been deducted and is pending admin approval.`);
    loadData();
    onBalanceChange?.();
  };

  const handleTransfer = async () => {
    if (!user || !portfolio) return;
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      notify('error', 'Enter a valid amount');
      return;
    }
    setSubmitting(true);
    const { data, error } = await supabase.rpc('process_transfer', { p_amount: amt, p_direction: transferDirection });
    setSubmitting(false);
    if (error || !data) {
      notify('error', error?.message || 'Transfer failed. Please try again.');
      return;
    }
    const result = data as { new_cash: number; new_trading: number };
    setPortfolio({ ...portfolio, cash_balance: result.new_cash, trading_balance: result.new_trading });
    setAmount('');
    setModal(null);
    notify('success', `Transferred $${money(amt)} ${transferDirection === 'to_trading' ? 'to trading' : 'to cash'}`);
    loadData();
    onBalanceChange?.();
  };

  const handleUserTransfer = async () => {
    if (!user || !portfolio) return;
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      notify('error', 'Enter a valid amount');
      return;
    }
    if (!transferRecipient.trim()) {
      notify('error', 'Enter recipient email or username');
      return;
    }
    if (amt > cashBalance) {
      notify('error', 'Insufficient cash balance');
      return;
    }
    setSubmitting(true);
    const { data, error } = await supabase.rpc('process_user_transfer', {
      p_amount: amt,
      p_recipient_identifier: transferRecipient.trim(),
    });
    setSubmitting(false);
    if (error || !data) {
      notify('error', error?.message || 'Transfer failed. Please try again.');
      return;
    }
    const result = data as { new_balance: number };
    setPortfolio({ ...portfolio, cash_balance: result.new_balance });
    setAmount('');
    setTransferRecipient('');
    setModal(null);
    notify('success', `Transferred $${money(amt)} to ${transferRecipient.trim()}`);
    loadData();
    onBalanceChange?.();
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      notify('success', 'Copied to clipboard');
    }).catch(() => {
      notify('error', 'Could not copy');
    });
  };

  const exportCsv = () => {
    const headers = ['Type', 'Amount', 'Currency', 'Status', 'Description', 'Date'];
    const rows = transactions.map((t) => [
      t.type,
      t.amount.toString(),
      t.currency,
      t.status,
      t.description ?? '',
      new Date(t.created_at).toISOString(),
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wallet-transactions.csv';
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

  const modalTitles: Record<Exclude<ModalType, null>, string> = {
    deposit: 'Deposit Funds',
    withdraw: 'Withdraw Funds',
    transfer: 'Transfer Between Balances',
    transfer_user: 'Transfer to Another User',
  };

  const selectedBank = depositAccounts.find((a) => a.id === selectedDepositAccount);
  const selectedCrypto = cryptoWallets.find((w) => w.id === selectedCryptoWallet);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Wallet</h1>
          <p className="text-sm text-ink-soft/50">Manage your balances, deposits, withdrawals, and transfers.</p>
        </div>
        {transactions.length > 0 && (
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 hover:text-gold-200 border border-gold-500/30 px-3 py-2 rounded-lg hover:bg-gold-500/10 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        )}
      </div>

      {/* Action buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          onClick={() => { setModal('deposit'); setAmount(''); setDepositMethod('bank'); loadPaymentMethods(); }}
          className="flex items-center justify-center gap-2 bg-gradient-to-r from-bull to-bull-dark text-white font-bold text-sm px-4 py-3 rounded-xl hover:shadow-lg hover:shadow-bull/25 transition-all"
        >
          <ArrowDownToLine className="w-4 h-4" />
          Deposit
        </button>
        <button
          onClick={() => { setModal('withdraw'); setAmount(''); setWithdrawMethod('bank'); }}
          className="flex items-center justify-center gap-2 bg-gradient-to-r from-bear to-bear-dark text-white font-bold text-sm px-4 py-3 rounded-xl hover:shadow-lg hover:shadow-bear/25 transition-all"
        >
          <ArrowUpFromLine className="w-4 h-4" />
          Withdraw
        </button>
        <button
          onClick={() => { setModal('transfer'); setAmount(''); setTransferDirection('to_trading'); }}
          className="flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-sm px-4 py-3 rounded-xl hover:shadow-lg hover:shadow-gold-500/25 transition-all"
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span className="hidden sm:inline">Transfer</span>
          <span className="sm:hidden">Move</span>
        </button>
        <button
          onClick={() => { setModal('transfer_user'); setAmount(''); setTransferRecipient(''); }}
          className="flex items-center justify-center gap-2 bg-surface-2 border border-border text-ink font-bold text-sm px-4 py-3 rounded-xl hover:bg-surface-3 transition-all"
        >
          <User className="w-4 h-4" />
          <span className="hidden sm:inline">Send to User</span>
          <span className="sm:hidden">Send</span>
        </button>
      </div>

      {/* Pending requests */}
      {(pendingDeposits.filter((d) => d.status === 'pending').length > 0 || pendingWithdrawals.filter((w) => w.status === 'pending').length > 0) && (
        <div className="bg-gold-500/5 border border-gold-500/20 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Clock className="w-4 h-4 text-gold-300" />
            <h3 className="text-sm font-bold text-ink">Pending Requests</h3>
          </div>
          <div className="space-y-2">
            {pendingDeposits.filter((d) => d.status === 'pending').map((d) => (
              <div key={d.id} className="flex items-center justify-between p-3 rounded-lg bg-surface-2 border border-border">
                <div className="flex items-center gap-2">
                  <ArrowDownToLine className="w-4 h-4 text-bull" />
                  <span className="text-sm text-ink">Deposit ${money(d.amount)} via {d.method}</span>
                </div>
                <span className="text-xs font-semibold text-gold-300">Awaiting Confirmation</span>
              </div>
            ))}
            {pendingWithdrawals.filter((w) => w.status === 'pending').map((w) => (
              <div key={w.id} className="flex items-center justify-between p-3 rounded-lg bg-surface-2 border border-border">
                <div className="flex items-center gap-2">
                  <ArrowUpFromLine className="w-4 h-4 text-bear" />
                  <span className="text-sm text-ink">Withdrawal ${money(w.amount)} via {w.method}</span>
                </div>
                <span className="text-xs font-semibold text-gold-300">Awaiting Approval</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Crypto balances */}
      <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-sm font-bold text-ink">Crypto Balances</h2>
          <span className="text-xs text-ink-soft/50">{cryptoBalances.filter((c) => c.balance > 0).length} active</span>
        </div>
        {cryptoBalances.length === 0 || cryptoBalances.every((c) => c.balance === 0) ? (
          <div className="px-5 py-12 text-center">
            <Bitcoin className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
            <p className="text-sm text-ink-soft/50">No crypto holdings yet. Trade crypto instruments to build your balance.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Asset</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Balance</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Price</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">24h Change</th>
                  <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Value (USD)</th>
                </tr>
              </thead>
              <tbody>
                {cryptoBalances.filter((c) => c.balance > 0).map((cb) => {
                  const tick = prices.get(cb.symbol);
                  const price = tick?.bid ?? 0;
                  const value = price * cb.balance;
                  const change = tick?.change ?? 0;
                  const inst = INSTRUMENTS.find((i) => i.symbol === cb.symbol);
                  return (
                    <tr key={cb.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-gold-500/10 flex items-center justify-center">
                            <Bitcoin className="w-4 h-4 text-gold-300" />
                          </div>
                          <div>
                            <div className="font-bold text-ink">{cb.symbol}</div>
                            <div className="text-[10px] text-ink-soft/40">{inst?.name ?? ''}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-ink">{cryptoAmount(cb.balance, cb.symbol)}</td>
                      <td className="px-4 py-3 text-right font-mono text-ink-soft/70 hidden sm:table-cell">
                        {tick ? formatPrice(cb.symbol, price) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right hidden sm:table-cell">
                        {tick && (
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${change >= 0 ? 'text-bull' : 'text-bear'}`}>
                            {change >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                            {change >= 0 ? '+' : ''}{change.toFixed(2)}%
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-bold text-ink">${money(value)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Funding summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <ArrowDownToLine className="w-4 h-4 text-bull" />
            <span className="text-xs font-medium text-ink-soft/50">Total Deposits</span>
          </div>
          <div className="text-base sm:text-lg font-bold text-bull font-mono">${money(totalDeposits)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <ArrowUpFromLine className="w-4 h-4 text-bear" />
            <span className="text-xs font-medium text-ink-soft/50">Total Withdrawals</span>
          </div>
          <div className="text-base sm:text-lg font-bold text-bear font-mono">${money(totalWithdrawals)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <Wallet className="w-4 h-4 text-gold-300" />
            <span className="text-xs font-medium text-ink-soft/50">Starting Balance</span>
          </div>
          <div className="text-base sm:text-lg font-bold text-ink font-mono">${money(startingBalance)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <Coins className="w-4 h-4 text-blue-400" />
            <span className="text-xs font-medium text-ink-soft/50">Net Funding</span>
          </div>
          <div className={`text-base sm:text-lg font-bold font-mono ${totalDeposits - totalWithdrawals >= 0 ? 'text-bull' : 'text-bear'}`}>
            {totalDeposits - totalWithdrawals >= 0 ? '+' : '-'}${money(Math.abs(totalDeposits - totalWithdrawals))}
          </div>
        </div>
      </div>

      {/* Funding history */}
      <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-sm font-bold text-ink">Funding History</h2>
          <span className="text-xs text-ink-soft/50">{transactions.length} transactions</span>
        </div>
        {transactions.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <Clock className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
            <p className="text-sm text-ink-soft/50">No funding history yet. Make a deposit or transfer to get started.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Type</th>
                  <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Amount</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                  <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Description</th>
                  <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Date</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => {
                  const txCfg = TX_CONFIG[t.type] ?? TX_DEFAULT;
                  const TxIcon = txCfg.icon;
                  const statusCfg = STATUS_CONFIG[t.status] ?? STATUS_DEFAULT;
                  const StatusIcon = statusCfg.icon;
                  return (
                    <tr key={t.id} className="border-b border-border/50 hover:bg-surface-3/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: txCfg.bg }}>
                            <TxIcon className="w-4 h-4" style={{ color: txCfg.color }} />
                          </div>
                          <span className="font-bold text-ink">{txCfg.label}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold" style={{ color: txCfg.color }}>
                        {t.type === 'withdraw' || t.type === 'transfer_out' ? '-' : '+'}${money(t.amount)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: statusCfg.color }}>
                          <StatusIcon className="w-3 h-3" />
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-soft/50 hidden md:table-cell">{t.description ?? '—'}</td>
                      <td className="px-5 py-3 text-xs text-ink-soft/50">{new Date(t.created_at).toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setModal(null)}>
          <div className="bg-surface-2 rounded-2xl border border-border p-6 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold text-ink">{modalTitles[modal]}</h3>
              <button onClick={() => setModal(null)} className="text-ink-soft/40 hover:text-ink transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Transfer direction (internal) */}
            {modal === 'transfer' && (
              <div className="mb-4">
                <label className="text-xs font-semibold text-ink-soft/60 mb-2 block uppercase tracking-wider">Direction</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setTransferDirection('to_trading')}
                    className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-bold transition-all ${
                      transferDirection === 'to_trading'
                        ? 'bg-gold-500/15 border-gold-500/40 text-gold-300'
                        : 'border-border text-ink-soft/60 hover:text-ink'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Cash → Trading
                  </button>
                  <button
                    onClick={() => setTransferDirection('to_cash')}
                    className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-bold transition-all ${
                      transferDirection === 'to_cash'
                        ? 'bg-gold-500/15 border-gold-500/40 text-gold-300'
                        : 'border-border text-ink-soft/60 hover:text-ink'
                    }`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                    Trading → Cash
                  </button>
                </div>
              </div>
            )}

            {/* User transfer recipient */}
            {modal === 'transfer_user' && (
              <div className="mb-4">
                <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Recipient Email or Username</label>
                <input
                  type="text"
                  value={transferRecipient}
                  onChange={(e) => setTransferRecipient(e.target.value)}
                  placeholder="user@example.com or @username"
                  autoFocus
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
                />
              </div>
            )}

            {/* Deposit method selection */}
            {modal === 'deposit' && (
              <>
                <div className="mb-4">
                  <label className="text-xs font-semibold text-ink-soft/60 mb-2 block uppercase tracking-wider">Payment Method</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setDepositMethod('bank')}
                      className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-bold transition-all ${
                        depositMethod === 'bank'
                          ? 'bg-bull/10 border-bull/30 text-bull'
                          : 'border-border text-ink-soft/60 hover:text-ink'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      Bank Transfer
                    </button>
                    <button
                      onClick={() => setDepositMethod('crypto')}
                      className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-bold transition-all ${
                        depositMethod === 'crypto'
                          ? 'bg-gold-500/15 border-gold-500/40 text-gold-300'
                          : 'border-border text-ink-soft/60 hover:text-ink'
                      }`}
                    >
                      <Bitcoin className="w-3.5 h-3.5" />
                      Cryptocurrency
                    </button>
                  </div>
                </div>

                {depositMethod === 'bank' && (
                  <div className="mb-4">
                    <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Select Bank Account</label>
                    {depositAccounts.length === 0 ? (
                      <div className="flex items-center gap-2 p-3 rounded-lg bg-surface-3 border border-border">
                        <AlertCircle className="w-4 h-4 text-gold-300 flex-shrink-0" />
                        <span className="text-xs text-ink-soft/60">No bank accounts available yet. Please check back later or contact support.</span>
                      </div>
                    ) : (
                      <select
                        value={selectedDepositAccount}
                        onChange={(e) => setSelectedDepositAccount(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
                      >
                        <option value="">Select an account...</option>
                        {depositAccounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.bank_name} — {a.account_number}</option>
                        ))}
                      </select>
                    )}
                    {selectedBank && (
                      <div className="mt-3 p-4 rounded-lg bg-surface-3 border border-border space-y-2">
                        <div className="text-xs font-bold text-ink-soft/60 uppercase tracking-wider mb-2">Payment Instructions</div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-ink-soft/50">Account Name</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-ink">{selectedBank.account_name}</span>
                            <button onClick={() => copyToClipboard(selectedBank.account_name)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-ink-soft/50">Account Number</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-ink">{selectedBank.account_number}</span>
                            <button onClick={() => copyToClipboard(selectedBank.account_number)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {selectedBank.routing_number && (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-ink-soft/50">Routing Number</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-ink">{selectedBank.routing_number}</span>
                              <button onClick={() => copyToClipboard(selectedBank.routing_number)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                        {selectedBank.swift_code && (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-ink-soft/50">SWIFT Code</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-ink">{selectedBank.swift_code}</span>
                              <button onClick={() => copyToClipboard(selectedBank.swift_code)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 mt-2 border-t border-border">
                          <p className="text-xs text-gold-300">Send exactly ${money(parseFloat(amount) || 0)} to the account above. Your balance will be credited after admin confirms receipt.</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {depositMethod === 'crypto' && (
                  <div className="mb-4">
                    <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Select Crypto Wallet</label>
                    {cryptoWallets.length === 0 ? (
                      <div className="flex items-center gap-2 p-3 rounded-lg bg-surface-3 border border-border">
                        <AlertCircle className="w-4 h-4 text-gold-300 flex-shrink-0" />
                        <span className="text-xs text-ink-soft/60">No crypto wallets available yet. Please check back later or contact support.</span>
                      </div>
                    ) : (
                      <select
                        value={selectedCryptoWallet}
                        onChange={(e) => setSelectedCryptoWallet(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
                      >
                        <option value="">Select a wallet...</option>
                        {cryptoWallets.map((w) => (
                          <option key={w.id} value={w.id}>{w.coin} ({w.network})</option>
                        ))}
                      </select>
                    )}
                    {selectedCrypto && (
                      <div className="mt-3 p-4 rounded-lg bg-surface-3 border border-border space-y-2">
                        <div className="text-xs font-bold text-ink-soft/60 uppercase tracking-wider mb-2">Payment Instructions</div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-ink-soft/50">Coin</span>
                          <span className="font-mono text-ink">{selectedCrypto.coin}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-ink-soft/50">Network</span>
                          <span className="font-mono text-ink">{selectedCrypto.network}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-ink-soft/50">Address</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-ink text-xs">{selectedCrypto.address.slice(0, 12)}...{selectedCrypto.address.slice(-8)}</span>
                            <button onClick={() => copyToClipboard(selectedCrypto.address)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="pt-2 mt-2 border-t border-border">
                          <p className="text-xs text-gold-300">Send ${money(parseFloat(amount) || 0)} worth of {selectedCrypto.coin} to the address above. Your balance will be credited after admin confirms receipt.</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Withdraw method selection */}
            {modal === 'withdraw' && (
              <>
                <div className="mb-4">
                  <label className="text-xs font-semibold text-ink-soft/60 mb-2 block uppercase tracking-wider">Withdrawal Method</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setWithdrawMethod('bank')}
                      className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-bold transition-all ${
                        withdrawMethod === 'bank'
                          ? 'bg-bear/10 border-bear/30 text-bear'
                          : 'border-border text-ink-soft/60 hover:text-ink'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      Bank Transfer
                    </button>
                    <button
                      onClick={() => setWithdrawMethod('crypto')}
                      className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-bold transition-all ${
                        withdrawMethod === 'crypto'
                          ? 'bg-gold-500/15 border-gold-500/40 text-gold-300'
                          : 'border-border text-ink-soft/60 hover:text-ink'
                      }`}
                    >
                      <Bitcoin className="w-3.5 h-3.5" />
                      Cryptocurrency
                    </button>
                  </div>
                </div>
                <div className="mb-4">
                  <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
                    {withdrawMethod === 'bank' ? 'Bank Account Details' : 'Crypto Wallet Address'}
                  </label>
                  <textarea
                    value={withdrawMethod === 'bank' ? withdrawDestAccount : withdrawDestAddress}
                    onChange={(e) => withdrawMethod === 'bank' ? setWithdrawDestAccount(e.target.value) : setWithdrawDestAddress(e.target.value)}
                    placeholder={withdrawMethod === 'bank' ? 'Bank name, account holder, account number, routing/SWIFT...' : 'Your crypto wallet address...'}
                    rows={3}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all resize-none"
                  />
                </div>
                <div className="mb-4 p-3 rounded-lg bg-bear/5 border border-bear/20">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-bear flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-bear">The amount will be deducted from your balance immediately. If admin denies the request, the full amount will be refunded.</p>
                  </div>
                </div>
              </>
            )}

            {/* Amount input */}
            <div className="mb-4">
              <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
                Amount (USD)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                autoFocus={modal === 'transfer' || modal === 'transfer_user'}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all font-mono"
              />
              <div className="flex gap-1.5 mt-2">
                {[50, 100, 250, 500].map((s) => (
                  <button
                    key={s}
                    onClick={() => setAmount(s.toString())}
                    className="flex-1 py-1 text-[10px] rounded border border-border text-ink-soft/60 hover:text-ink transition-colors"
                  >
                    ${s}
                  </button>
                ))}
              </div>
            </div>

            {/* Balance preview */}
            <div className="mb-4 p-3 rounded-lg bg-surface-3 border border-border">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-soft/50">
                  {modal === 'deposit' && 'Current balance: '}
                  {modal === 'withdraw' && 'Balance after: '}
                  {modal === 'transfer' && transferDirection === 'to_trading' && 'Cash after: '}
                  {modal === 'transfer' && transferDirection === 'to_cash' && 'Trading after: '}
                  {modal === 'transfer_user' && 'Balance after: '}
                </span>
                <span className="font-mono font-bold text-ink">
                  ${money(
                    modal === 'deposit'
                      ? cashBalance
                      : modal === 'withdraw'
                      ? cashBalance - (parseFloat(amount) || 0)
                      : modal === 'transfer_user'
                      ? cashBalance - (parseFloat(amount) || 0)
                      : transferDirection === 'to_trading'
                      ? cashBalance - (parseFloat(amount) || 0)
                      : tradingBalance - (parseFloat(amount) || 0)
                  )}
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                if (modal === 'deposit') handleDeposit();
                else if (modal === 'withdraw') handleWithdraw();
                else if (modal === 'transfer_user') handleUserTransfer();
                else handleTransfer();
              }}
              disabled={submitting || !amount || parseFloat(amount) <= 0}
              className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-sm px-5 py-3 rounded-xl hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {modal === 'deposit' && 'Submit Deposit Request'}
              {modal === 'withdraw' && 'Submit Withdrawal Request'}
              {modal === 'transfer' && 'Confirm Transfer'}
              {modal === 'transfer_user' && 'Send to User'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
