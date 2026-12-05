import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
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
import { withdrawalCodesApi, CODE_STEPS, CODE_STEP_LABELS, type CodeStep, WithdrawalCodesApiError } from '@/lib/withdrawal-codes-api';
import { ShieldCheck, KeyRound } from 'lucide-react';
import type { ToastType } from '@/components/Toast';
import { formatMoney } from '@/lib/money';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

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

function cryptoAmount(v: number, symbol: string): string {
  const inst = INSTRUMENTS.find((i) => i.symbol === symbol);
  const decimals = inst && inst.basePrice < 1 ? 4 : inst && inst.basePrice < 100 ? 2 : 6;
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
}

type ModalType = 'deposit' | 'withdraw' | 'transfer' | 'transfer_user' | null;

export default function WalletTab({ notify, onBalanceChange }: Props) {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [cryptoBalances, setCryptoBalances] = useState<CryptoBalance[]>([]);
  const [transactions, setTransactions] = useState<WalletTx[]>([]);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalType>(null);
  const [amount, setAmount] = useState('');
  const [transferDirection, setTransferDirection] = useState<'to_trading' | 'to_cash'>('to_trading');
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  // Deposit state
  const [depositMethod, setDepositMethod] = useState<'bank' | 'crypto'>('bank');
  const [depositAccounts, setDepositAccounts] = useState<DepositAccount[]>([]);
  const [cryptoWallets, setCryptoWallets] = useState<CryptoWallet[]>([]);
  const [paymentMethodsLoading, setPaymentMethodsLoading] = useState(false);
  const [paymentMethodsError, setPaymentMethodsError] = useState<string | null>(null);
  const [selectedDepositAccount, setSelectedDepositAccount] = useState<string>('');
  const [selectedCryptoWallet, setSelectedCryptoWallet] = useState<string>('');
  const [paymentProof, setPaymentProof] = useState<File | null>(null);

  // Withdraw state
  const [withdrawMethod, setWithdrawMethod] = useState<'bank' | 'crypto'>('bank');
  const [withdrawDestAccount, setWithdrawDestAccount] = useState('');
  const [withdrawDestAddress, setWithdrawDestAddress] = useState('');

  // Withdrawal code verification state (6 codes, one at a time, in order).
  const [verifyWithdrawalId, setVerifyWithdrawalId] = useState<string | null>(null);
  const [verifyStep, setVerifyStep] = useState<CodeStep>('cot');
  const [verifyAmount, setVerifyAmount] = useState(0);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyAttemptsLeft, setVerifyAttemptsLeft] = useState<number | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyDone, setVerifyDone] = useState(false);

  const resetVerification = useCallback(() => {
    setVerifyWithdrawalId(null);
    setVerifyStep('cot');
    setVerifyAmount(0);
    setVerifyCode('');
    setVerifyError(null);
    setVerifyAttemptsLeft(null);
    setVerifyBusy(false);
    setVerifyDone(false);
  }, []);

  // User transfer state
  const [transferRecipient, setTransferRecipient] = useState('');

  // Pending requests
  const [pendingDeposits, setPendingDeposits] = useState<DepositRequest[]>([]);
  const [pendingWithdrawals, setPendingWithdrawals] = useState<WithdrawalRequest[]>([]);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoadError(null);
    const [portRes, cryptoRes, txRes, depReqRes, withReqRes] = await Promise.all([
      supabase.from('portfolios').select('cash_balance, trading_balance, starting_balance').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1).maybeSingle(),
      supabase.from('crypto_balances').select('id, symbol, balance').eq('user_id', user.id).order('symbol', { ascending: true }),
      supabase.from('wallet_transactions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100),
      supabase.from('deposit_requests').select('id, amount, method, status, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('withdrawal_requests').select('id, amount, method, status, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
    ]);

    const failure = portRes.error ?? cryptoRes.error ?? txRes.error ?? depReqRes.error ?? withReqRes.error;
    if (failure) {
      setLoadError(failure.message);
      setLoading(false);
      return;
    }
    if (portRes.data) {
      setPortfolio(portRes.data as Portfolio);
    }
    setCryptoBalances((cryptoRes.data as CryptoBalance[]) ?? []);
    setTransactions((txRes.data as WalletTx[]) ?? []);
    setPendingDeposits((depReqRes.data as DepositRequest[]) ?? []);
    setPendingWithdrawals((withReqRes.data as WithdrawalRequest[]) ?? []);
    setLoading(false);
  }, [user]);

  const loadPaymentMethods = useCallback(async () => {
    setPaymentMethodsLoading(true);
    setPaymentMethodsError(null);
    try {
      const response = await fetch('/api/nova/payment-methods', {
        credentials: 'include',
        cache: 'no-store',
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof body.error === 'string' ? body.error : 'Could not load deposit instructions.');
      }
      setDepositAccounts(Array.isArray(body.bankAccounts) ? body.bankAccounts as DepositAccount[] : []);
      setCryptoWallets(Array.isArray(body.cryptoWallets) ? body.cryptoWallets as CryptoWallet[] : []);
    } catch (error) {
      setPaymentMethodsError(error instanceof Error ? error.message : 'Could not load deposit instructions.');
    } finally {
      setPaymentMethodsLoading(false);
    }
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
    if (!user || !portfolio || submitLockRef.current) return;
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
    submitLockRef.current = true;
    setSubmitting(true);
    const submissionStartedAt = Date.now();
    try {
      let uploadedProof: Record<string, unknown> | null = null;
      if (paymentProof) {
        const { data: upload, error: uploadError } = await supabase.rpc('request_deposit_proof_upload', {
          p_file_name: paymentProof.name,
          p_content_type: paymentProof.type,
          p_size: paymentProof.size,
        });
        if (uploadError || !upload?.uploadUrl || !upload?.objectPath) {
          throw new Error(uploadError?.message || 'Could not prepare the payment proof upload.');
        }
        const uploadResponse = await fetch(upload.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': paymentProof.type },
          body: paymentProof,
        });
        if (!uploadResponse.ok) throw new Error('Payment proof upload failed. Please try again.');
        uploadedProof = {
          object_path: upload.objectPath,
          file_name: paymentProof.name,
          content_type: paymentProof.type,
          size: paymentProof.size,
        };
      }

      const methodDetails = depositMethod === 'bank'
        ? { account_id: selectedDepositAccount }
        : { wallet_id: selectedCryptoWallet };
      const { data, error } = await supabase.rpc('request_deposit', {
        p_amount: amt,
        p_method: depositMethod,
        p_method_details: methodDetails,
        p_payment_proof: uploadedProof,
      });
      if (error || !data) throw new Error(error?.message || 'Deposit request failed. Please try again.');

      setAmount('');
      setSelectedDepositAccount('');
      setSelectedCryptoWallet('');
      setPaymentProof(null);
      const minimumLoadingTime = 700;
      const remainingLoadingTime = minimumLoadingTime - (Date.now() - submissionStartedAt);
      if (remainingLoadingTime > 0) {
        await new Promise((resolve) => setTimeout(resolve, remainingLoadingTime));
      }
      setModal(null);
      notify('success', 'Deposit request submitted successfully and is pending admin approval.');
      await loadData();
      onBalanceChange?.();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Deposit request failed. Please try again.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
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
    const result = data as { id?: string; new_balance?: number; verification_required?: boolean; next_step?: CodeStep };
    if (result.new_balance != null) setPortfolio({ ...portfolio, cash_balance: result.new_balance });
    setAmount('');
    setWithdrawDestAccount('');
    setWithdrawDestAddress('');
    // The withdrawal is created PENDING. It only completes after the user
    // passes the 6 verification codes, one at a time, in order. Keep the
    // modal open on the code screen instead of closing it.
    if (result.verification_required && result.id) {
      setVerifyWithdrawalId(result.id);
      setVerifyStep(result.next_step ?? 'cot');
      setVerifyAmount(amt);
      setVerifyCode('');
      setVerifyError(null);
      setVerifyAttemptsLeft(null);
      setVerifyDone(false);
      loadData();
      return;
    }
    setModal(null);
    notify('success', `Withdrawal request of ${money(amt)} submitted and is pending admin approval. Your balance will change after approval.`);
    loadData();
    onBalanceChange?.();
  };

  const handleVerifyCode = async () => {
    if (!verifyWithdrawalId || !verifyCode.trim()) return;
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      const result = await withdrawalCodesApi.verifyCode(verifyWithdrawalId, verifyStep, verifyCode.trim());
      setVerifyCode('');
      setVerifyAttemptsLeft(null);
      if (result.next_step === 'complete') {
        setVerifyDone(true);
        if (result.balance != null) setPortfolio((prev) => (prev ? { ...prev, cash_balance: parseFloat(result.balance!) } : prev));
        loadData();
        onBalanceChange?.();
        return;
      }
      setVerifyStep(result.next_step);
    } catch (err) {
      const message = err instanceof WithdrawalCodesApiError ? err.message : 'Verification failed. Please try again.';
      setVerifyError(message);
      const remaining = (err as WithdrawalCodesApiError)?.details?.attempts_remaining;
      setVerifyAttemptsLeft(typeof remaining === 'number' ? remaining : null);
    } finally {
      setVerifyBusy(false);
    }
  };

  const resumeVerification = async (withdrawalId: string) => {
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      const state = await withdrawalCodesApi.getVerification(withdrawalId);
      if (state.status !== 'pending') {
        notify('error', `This withdrawal is already ${state.status}.`);
        loadData();
        return;
      }
      if (state.locked) {
        notify('error', 'This withdrawal is locked after too many failed attempts. Contact support.');
        return;
      }
      setVerifyWithdrawalId(withdrawalId);
      setVerifyStep(state.current_step);
      setVerifyAmount(state.amount);
      setVerifyCode('');
      setVerifyAttemptsLeft(null);
      setVerifyDone(false);
      setModal('withdraw');
    } catch (err) {
      notify('error', err instanceof WithdrawalCodesApiError ? err.message : 'Could not load the verification state.');
    } finally {
      setVerifyBusy(false);
    }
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
    notify('success', `Transferred ${money(amt)} ${transferDirection === 'to_trading' ? 'to trading' : 'to cash'}`);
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
    notify('success', `Transferred ${money(amt)} to ${transferRecipient.trim()}`);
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

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); void loadData(); }} />;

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
          onClick={() => { setModal('deposit'); setAmount(''); setDepositMethod('bank'); void loadPaymentMethods(); }}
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
                  <span className="text-sm text-ink">Deposit {money(d.amount)} via {d.method}</span>
                </div>
                <span className="text-xs font-semibold text-gold-300">Awaiting Confirmation</span>
              </div>
            ))}
            {pendingWithdrawals.filter((w) => w.status === 'pending').map((w) => (
              <div key={w.id} className="flex items-center justify-between gap-2 p-3 rounded-lg bg-surface-2 border border-border">
                <div className="flex items-center gap-2 min-w-0">
                  <ArrowUpFromLine className="w-4 h-4 text-bear flex-shrink-0" />
                  <span className="text-sm text-ink">Withdrawal {money(w.amount)} via {w.method}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void resumeVerification(w.id)}
                  disabled={verifyBusy}
                  className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold-500/15 border border-gold-500/40 text-gold-300 text-xs font-bold hover:bg-gold-500/25 transition-colors disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Verify Codes
                </button>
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
                  <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Value ({currency})</th>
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
                      <td className="px-5 py-3 text-right font-mono font-bold text-ink">{money(value)}</td>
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
          <div className="text-base sm:text-lg font-bold text-bull font-mono">{money(totalDeposits)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <ArrowUpFromLine className="w-4 h-4 text-bear" />
            <span className="text-xs font-medium text-ink-soft/50">Total Withdrawals</span>
          </div>
          <div className="text-base sm:text-lg font-bold text-bear font-mono">{money(totalWithdrawals)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <Wallet className="w-4 h-4 text-gold-300" />
            <span className="text-xs font-medium text-ink-soft/50">Starting Balance</span>
          </div>
          <div className="text-base sm:text-lg font-bold text-ink font-mono">{money(startingBalance)}</div>
        </div>
        <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-2">
            <Coins className="w-4 h-4 text-blue-400" />
            <span className="text-xs font-medium text-ink-soft/50">Net Funding</span>
          </div>
          <div className={`text-base sm:text-lg font-bold font-mono ${totalDeposits - totalWithdrawals >= 0 ? 'text-bull' : 'text-bear'}`}>
            {totalDeposits - totalWithdrawals >= 0 ? '+' : '-'}{money(Math.abs(totalDeposits - totalWithdrawals))}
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
                        {t.type === 'withdraw' || t.type === 'transfer_out' ? '-' : '+'}{money(t.amount)}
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
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { if (!submitting && !verifyBusy) { resetVerification(); setModal(null); } }}>
          <div className="flex max-h-[100dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-border bg-surface-2 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold text-ink">{verifyWithdrawalId ? 'Verify Withdrawal' : modalTitles[modal]}</h3>
              <button type="button" disabled={submitting || verifyBusy} onClick={() => { resetVerification(); setModal(null); }} className="text-ink-soft/40 hover:text-ink transition-colors disabled:opacity-40">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Withdrawal code verification: one code at a time, in order. */}
            {modal === 'withdraw' && verifyWithdrawalId ? (
              <div>
                {verifyDone ? (
                  <div className="py-6 text-center">
                    <CheckCircle2 className="w-12 h-12 text-bull mx-auto" />
                    <h4 className="mt-4 text-base font-bold text-ink">Withdrawal completed</h4>
                    <p className="mt-2 text-sm text-ink-soft/60">
                      {money(verifyAmount)} has been withdrawn. Your balance has been updated.
                    </p>
                    <button
                      type="button"
                      onClick={() => { resetVerification(); setModal(null); }}
                      className="mt-6 w-full min-h-12 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-sm px-5 py-3 rounded-xl hover:shadow-lg hover:shadow-gold-500/25 transition-all"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="mb-4 flex items-center gap-3 rounded-lg border border-border bg-surface-3 p-3">
                      <ShieldCheck className="w-5 h-5 text-gold-300 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-bold text-ink">Withdrawal of {money(verifyAmount)}</p>
                        <p className="text-xs text-ink-soft/60">Enter the verification codes to complete this withdrawal.</p>
                      </div>
                    </div>

                    {/* Progress: Step X of 6 */}
                    <div className="mb-4">
                      <div className="flex items-center justify-between text-xs font-semibold text-ink-soft/60">
                        <span>Step {CODE_STEPS.indexOf(verifyStep) + 1} of 6</span>
                        <span>{CODE_STEP_LABELS[verifyStep]}</span>
                      </div>
                      <div className="mt-2 flex gap-1">
                        {CODE_STEPS.map((s, i) => (
                          <div
                            key={s}
                            className={`h-1.5 flex-1 rounded-full ${i < CODE_STEPS.indexOf(verifyStep) ? 'bg-gold-500' : i === CODE_STEPS.indexOf(verifyStep) ? 'bg-gold-300' : 'bg-border'}`}
                          />
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {CODE_STEPS.map((s) => (
                          <span
                            key={s}
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${s === verifyStep ? 'bg-gold-500/15 text-gold-300' : 'text-ink-soft/40'}`}
                          >
                            {CODE_STEP_LABELS[s]}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mb-4">
                      <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                        <KeyRound className="w-3.5 h-3.5" />
                        {CODE_STEP_LABELS[verifyStep]}
                      </label>
                      <input
                        type="text"
                        value={verifyCode}
                        onChange={(e) => { setVerifyCode(e.target.value); setVerifyError(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') void handleVerifyCode(); }}
                        placeholder={`Enter your ${CODE_STEP_LABELS[verifyStep]}`}
                        autoFocus
                        autoComplete="off"
                        disabled={verifyBusy}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all font-mono"
                      />
                      {verifyError && (
                        <p className="mt-2 text-sm font-semibold text-bear" role="alert">
                          {verifyError}
                          {verifyAttemptsLeft != null && verifyAttemptsLeft > 0 && (
                            <span className="font-normal"> ({verifyAttemptsLeft} {verifyAttemptsLeft === 1 ? 'attempt' : 'attempts'} left)</span>
                          )}
                        </p>
                      )}
                      <p className="mt-2 text-[11px] text-ink-soft/45">
                        Enter the code exactly as given to you by the admin. If a code has not been set for you yet, contact support.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleVerifyCode()}
                      disabled={verifyBusy || !verifyCode.trim()}
                      className="w-full min-h-12 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-sm px-5 py-3 rounded-xl hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {verifyBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      {verifyBusy ? 'Verifying...' : verifyStep === 'pin' ? 'Verify & Complete Withdrawal' : 'Verify & Continue'}
                    </button>
                  </>
                )}
              </div>
            ) : (
            <>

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

                {paymentMethodsLoading && (
                  <div className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-surface-3 p-3 text-xs text-ink-soft/60" role="status">
                    <Loader2 className="h-4 w-4 animate-spin text-gold-300" />
                    Loading approved deposit instructions…
                  </div>
                )}
                {paymentMethodsError && (
                  <div className="mb-4 rounded-lg border border-bear/25 bg-bear/5 p-3" role="alert">
                    <p className="text-xs text-bear">{paymentMethodsError}</p>
                    <button type="button" onClick={() => void loadPaymentMethods()} className="mt-2 text-xs font-semibold text-gold-300 hover:text-gold-200">
                      Try again
                    </button>
                  </div>
                )}

                {!paymentMethodsLoading && !paymentMethodsError && depositMethod === 'bank' && (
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
                      <div className="mt-3 grid grid-cols-1 gap-3 p-4 rounded-lg bg-surface-3 border border-border">
                        <div className="text-xs font-bold text-ink-soft/60 uppercase tracking-wider mb-2">Payment Instructions</div>
                        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                          <span className="text-ink-soft/50">Account Name</span>
                          <div className="flex min-w-0 max-w-full items-center gap-2">
                            <span className="break-words font-mono text-ink">{selectedBank.account_name}</span>
                            <button onClick={() => copyToClipboard(selectedBank.account_name)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                          <span className="text-ink-soft/50">Account Number</span>
                          <div className="flex min-w-0 max-w-full items-center gap-2">
                            <span className="break-all font-mono text-ink">{selectedBank.account_number}</span>
                            <button onClick={() => copyToClipboard(selectedBank.account_number)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {selectedBank.routing_number && (
                          <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                            <span className="text-ink-soft/50">Routing Number</span>
                            <div className="flex min-w-0 max-w-full items-center gap-2">
                              <span className="break-all font-mono text-ink">{selectedBank.routing_number}</span>
                              <button onClick={() => copyToClipboard(selectedBank.routing_number!)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                        {selectedBank.swift_code && (
                          <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                            <span className="text-ink-soft/50">SWIFT Code</span>
                            <div className="flex min-w-0 max-w-full items-center gap-2">
                              <span className="break-all font-mono text-ink">{selectedBank.swift_code}</span>
                              <button onClick={() => copyToClipboard(selectedBank.swift_code!)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="pt-2 mt-2 border-t border-border">
                          <p className="text-xs text-gold-300">Send exactly {money(parseFloat(amount) || 0)} to the account above. Your balance will be credited after admin confirms receipt.</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!paymentMethodsLoading && !paymentMethodsError && depositMethod === 'crypto' && (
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
                      <div className="mt-3 grid grid-cols-1 gap-3 p-4 rounded-lg bg-surface-3 border border-border">
                        <div className="text-xs font-bold text-ink-soft/60 uppercase tracking-wider mb-2">Payment Instructions</div>
                        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                          <span className="text-ink-soft/50">Coin</span>
                          <span className="font-mono text-ink">{selectedCrypto.coin}</span>
                        </div>
                        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                          <span className="text-ink-soft/50">Network</span>
                          <span className="font-mono text-ink">{selectedCrypto.network}</span>
                        </div>
                        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                          <span className="text-ink-soft/50">Address</span>
                          <div className="flex min-w-0 max-w-full items-start gap-2">
                            <span className="break-all font-mono text-ink text-xs">{selectedCrypto.address}</span>
                            <button onClick={() => copyToClipboard(selectedCrypto.address)} className="text-ink-soft/30 hover:text-gold-300 transition-colors">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="pt-2 mt-2 border-t border-border">
                          <p className="text-xs text-gold-300">Send {money(parseFloat(amount) || 0)} worth of {selectedCrypto.coin} to the address above. Your balance will be credited after admin confirms receipt.</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="mb-4">
                  <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
                    Payment Proof <span className="normal-case text-ink-soft/40">(optional)</span>
                  </label>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => setPaymentProof(e.target.files?.[0] ?? null)}
                    className="block w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink file:mr-3 file:rounded-md file:border-0 file:bg-gold-500/15 file:px-3 file:py-1.5 file:font-semibold file:text-gold-300"
                  />
                  <p className="mt-1.5 text-[11px] text-ink-soft/45">JPG, PNG, WebP, or PDF up to 10 MB.</p>
                </div>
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
                    <p className="text-xs text-bear">After submitting, you will enter 6 verification codes (COT, IMF, TAX, APT, NRT, PIN) one at a time. The amount is deducted only after the last code is accepted.</p>
                  </div>
                </div>
              </>
            )}

            {/* Amount input */}
            <div className="mb-4">
              <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
                Amount ({currency})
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
                  {money(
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
              type="button"
              aria-label={modal === 'deposit' && submitting ? 'Submitting deposit request' : undefined}
              aria-busy={modal === 'deposit' ? submitting : undefined}
              onClick={() => {
                if (modal === 'deposit') handleDeposit();
                else if (modal === 'withdraw') handleWithdraw();
                else if (modal === 'transfer_user') handleUserTransfer();
                else handleTransfer();
              }}
              disabled={submitting || !amount || parseFloat(amount) <= 0}
              className="sticky bottom-0 z-10 w-full min-h-12 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-sm px-5 py-3 rounded-xl hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {modal === 'deposit' && (submitting ? 'Submitting...' : 'Submit Deposit Request')}
              {modal === 'withdraw' && 'Submit Withdrawal Request'}
              {modal === 'transfer' && 'Confirm Transfer'}
              {modal === 'transfer_user' && 'Send to User'}
            </button>
            </>
            )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
