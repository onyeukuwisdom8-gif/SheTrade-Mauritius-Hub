import { useState, useCallback, useEffect, useRef } from 'react';
import {
  Shield, Users, Search, ChevronRight, ArrowLeft, Mail, Send,
  TrendingUp, Wallet, BarChart3, Activity, Save, Loader2, MessageSquare,
  UserCircle, History, X, LineChart, PieChart, Plus, Trash2, Edit3, Eye, EyeOff, DollarSign,
  LayoutDashboard, Bell, Settings as SettingsIcon, FileText, Lock, Unlock, Check, XCircle,
  Banknote, Bitcoin, ArrowDownCircle, ArrowUpCircle, AlertTriangle, MessageCircle,
  Menu,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatPrice, reloadInstrumentsFromDB, type InstrumentCategory } from '@/lib/forex-engine';
import type { ToastType } from '@/components/Toast';
import { useAuth } from '@/lib/auth-context';
import { useAdminRpc } from '@/lib/admin-rpc';
import type {
  AdminUserWithLocks, BalanceAdjustment, DepositAccount, CryptoWallet,
  WithdrawalRequest, AdminNotification, AdminSetting, ActivityLog, ApprovalStatus,
  DepositRequest, AdminCustomerDetail,
} from '@/lib/admin-types';
import AdminLiveChartTab from './AdminLiveChartTab';
import AdminOperationsTab from './AdminOperationsTab';
import MambaAdminTab from './MambaAdminTab';
import ClientCodesTab from './ClientCodesTab';
import { Bot, KeyRound } from 'lucide-react';
const STATUS_COLORS: Record<ApprovalStatus, string> = {
  draft: 'bg-ink-soft/10 text-ink-soft/60 border-ink-soft/20',
  pending: 'bg-gold-500/10 text-gold-300 border-gold-500/30',
  approved: 'bg-bull/10 text-bull border-bull/30',
  disabled: 'bg-bear/10 text-bear border-bear/30',
};

const WITHDRAWAL_STATUS_COLORS: Record<string, string> = {
  pending: 'bg-gold-500/10 text-gold-300 border-gold-500/30',
  approved: 'bg-bull/10 text-bull border-bull/30',
  denied: 'bg-bear/10 text-bear border-bear/30',
  completed: 'bg-accent/10 text-accent border-accent/30',
};

const CUSTOMER_STATUS_OPTIONS = [
  { value: 'UNDER_REVIEW', label: 'Under Review' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'CONTACT_SUPPORT', label: 'Contact Support' },
  { value: 'TAX_PAYMENT_PROOF_REQUIRED', label: 'Tax Payment Proof Required' },
  { value: 'TRADING_LOSS_INSURANCE_FEE_REQUIRED', label: 'Trading & Loss Insurance Fee Required' },
  { value: 'ACCOUNT_INACTIVE', label: 'Account Inactive' },
  { value: 'ACCOUNT_UPGRADE_REQUIRED', label: 'Account Upgrade Required' },
  { value: 'COMPLETE_KYC_VERIFICATION', label: 'Complete KYC Verification' },
] as const;

const CUSTOMER_STATUS_STYLES: Record<string, string> = {
  UNDER_REVIEW: 'bg-gold-500/10 text-gold-300 border-gold-500/30',
  ACTIVE: 'bg-bull/10 text-bull border-bull/30',
  SUSPENDED: 'bg-bear/10 text-bear border-bear/30',
  CONTACT_SUPPORT: 'bg-accent/10 text-accent border-accent/30',
  TAX_PAYMENT_PROOF_REQUIRED: 'bg-gold-500/10 text-gold-300 border-gold-500/30',
  TRADING_LOSS_INSURANCE_FEE_REQUIRED: 'bg-gold-500/10 text-gold-300 border-gold-500/30',
  ACCOUNT_INACTIVE: 'bg-ink-soft/10 text-ink-soft/60 border-ink-soft/20',
  ACCOUNT_UPGRADE_REQUIRED: 'bg-accent/10 text-accent border-accent/30',
  COMPLETE_KYC_VERIFICATION: 'bg-gold-500/10 text-gold-300 border-gold-500/30',
};

const formatCustomerMoney = (value: number | null | undefined, currency = 'USD') => {
  const amount = Number(value ?? 0);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
};
const customerStatusLabel = (status: string) =>
  CUSTOMER_STATUS_OPTIONS.find(option => option.value === status)?.label ?? status;

interface Props {
  notify: (type: ToastType, message: string) => void;
}

type AdminView =
  | 'overview' | 'users' | 'messages' | 'portfolio' | 'markets' | 'live-chart'
  | 'customers' | 'operations' | 'deposits' | 'deposit_requests' | 'crypto' | 'withdrawals' | 'notifications'
  | 'settings' | 'reports' | 'activity' | 'mamba' | 'client-codes';

interface AdminUser {
  id: string;
  first_name: string;
  last_name: string;
  username: string;
  phone: string;
  country: string;
  referral_code: string;
  is_admin: boolean;
  created_at: string;
  cash_balance: number;
  starting_balance: number;
  open_positions: number;
  email: string;
}

interface UserDetail {
  id: string;
  first_name: string;
  last_name: string;
  username: string;
  phone: string;
  country: string;
  referral_code: string;
  is_admin: boolean;
  created_at: string;
  email: string;
  cash_balance: number;
  starting_balance: number;
  open_positions: number;
  total_positions: number;
  status: string;
  total_profit: number;
  admin_pnl_override: number | null;
  account_locked: boolean;
  account_lock_message: string;
  withdrawal_locked: boolean;
  withdrawal_lock_message: string;
}

interface AdminPosition {
  id: string;
  symbol: string;
  side: string;
  size: number;
  entry_price: number;
  exit_price?: number | null;
  pnl?: number | null;
  status: string;
  created_at: string;
  closed_at: string | null;
}

interface CustomerTxn {
  id: string;
  tx_id: string | null;
  type: string;
  amount: number;
  currency: string;
  status: string;
  description: string | null;
  direction: string | null;
  balance_after: number | null;
  created_at: string;
}

interface CustomerNotif {
  id: string;
  type: string;
  title: string;
  body: string | null;
  read: boolean;
  created_at: string;
}

interface ConversationMessage {
  id: string;
  from_admin: boolean;
  sender_id: string | null;
  subject: string;
  body: string;
  admin_read: boolean;
  user_read: boolean;
  created_at: string;
}

interface ConversationSummary {
  user_id: string;
  username: string;
  first_name: string;
  last_name: string;
  last_body: string;
  last_at: string;
  unread_count: number;
}

interface PortfolioOverrideRow {
  cash_balance: number;
  starting_balance: number;
  trading_balance: number;
  pending_balance: number;
  total_deposits: number;
  total_withdrawals: number;
  total_profit: number;
  admin_total_balance_override: number | null;
  admin_cash_balance: number | null;
  admin_starting_balance: number | null;
  admin_trading_balance: number | null;
  admin_equity_override: number | null;
  admin_pnl_override: number | null;
  admin_portfolio_value_override: number | null;
  admin_override_active: boolean;
}

interface DbInstrumentRow {
  id: string;
  symbol: string;
  name: string;
  category: string;
  base_price: number;
  pip_size: number;
  volatility: number;
  is_visible: boolean;
  admin_price: number | null;
  price_override_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface InstrumentFormData {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  basePrice: string;
  pipSize: string;
  volatility: string;
  isVisible: boolean;
  adminPrice: string;
  priceOverrideActive: boolean;
  sortOrder: string;
}

const emptyInstrumentForm: InstrumentFormData = {
  symbol: '', name: '', category: 'Forex', basePrice: '', pipSize: '0.0001',
  volatility: '0.0003', isVisible: true, adminPrice: '', priceOverrideActive: false, sortOrder: '0',
};

const INSTRUMENT_CATEGORIES: InstrumentCategory[] = ['Forex', 'Crypto', 'Stocks', 'Commodities', 'Indices'];

const STATUS_OPTIONS: ApprovalStatus[] = ['draft', 'pending', 'approved', 'disabled'];

export default function AdminPanel({ notify }: Props) {
  const { user, profile, loading: authLoading } = useAuth();
  const { rpcWithRetry, requestWithRetry, adminPreflight } = useAdminRpc();
  const [view, setView] = useState<AdminView>('overview');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<UserDetail | null>(null);
  const [userPositions, setUserPositions] = useState<AdminPosition[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ first_name: '', last_name: '', username: '', phone: '', country: '' });
  const [savingProfile, setSavingProfile] = useState(false);

  // Conversations
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [convLoading, setConvLoading] = useState(true);
  const [selectedConvUserId, setSelectedConvUserId] = useState<string | null>(null);
  const [convMessages, setConvMessages] = useState<ConversationMessage[]>([]);
  const [convMsgLoading, setConvMsgLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Stats
  const [totalUsers, setTotalUsers] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const loadedForUserRef = useRef<string | null>(null);
  const detailRequestRef = useRef(0);
  const conversationRequestRef = useRef(0);
  const [adminAccessReady, setAdminAccessReady] = useState(false);
  const [adminAccessChecking, setAdminAccessChecking] = useState(false);
  const [accessCheckNonce, setAccessCheckNonce] = useState(0);
  const [adminAccessError, setAdminAccessError] = useState<{ code?: string; message?: string } | null>(null);

  // Portfolio overrides
  const [overrideUserId, setOverrideUserId] = useState<string | null>(null);
  const [overrideForm, setOverrideForm] = useState({
    totalBalance: '', cash: '', starting: '', trading: '', equity: '', pnl: '',
    portfolioValue: '', pendingBalance: '', totalDeposits: '', totalWithdrawals: '',
    totalProfit: '', active: false,
  });
  const [overrideLoading, setOverrideLoading] = useState(false);
  const [overrideSaving, setOverrideSaving] = useState(false);

  // Market instruments
  const [instruments, setInstruments] = useState<DbInstrumentRow[]>([]);
  const [instrumentsLoading, setInstrumentsLoading] = useState(false);
  const [editingInstrument, setEditingInstrument] = useState<DbInstrumentRow | null>(null);
  const [instrumentForm, setInstrumentForm] = useState<InstrumentFormData>(emptyInstrumentForm);
  const [instrumentSaving, setInstrumentSaving] = useState(false);
  const [showInstrumentForm, setShowInstrumentForm] = useState(false);

  // Customer management
  const [customers, setCustomers] = useState<AdminUserWithLocks[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerStatusFilter, setCustomerStatusFilter] = useState('all');
  const [customerVerificationFilter, setCustomerVerificationFilter] = useState('all');
  const [customerSort, setCustomerSort] = useState<'registered_desc' | 'registered_asc' | 'name_asc'>('registered_desc');
  const [customerPage, setCustomerPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState<AdminUserWithLocks | null>(null);
  const [balanceAdjustments, setBalanceAdjustments] = useState<BalanceAdjustment[]>([]);
  const [showBalanceModal, setShowBalanceModal] = useState(false);
  const [adjustForm, setAdjustForm] = useState({ metric: 'balance' as 'balance' | 'pnl', operation: 'increase' as 'set' | 'increase' | 'decrease', amount: '', description: '' });
  const [balanceSaving, setBalanceSaving] = useState(false);
  const [showLockModal, setShowLockModal] = useState<'withdrawal' | null>(null);
  const [lockForm, setLockForm] = useState({ locked: false, message: '' });
  const [positionActionModal, setPositionActionModal] = useState<{ id: string, action: 'status' | 'delete', status?: string } | null>(null);
  const [positionActionDescription, setPositionActionDescription] = useState('');
  const [lockSaving, setLockSaving] = useState(false);
  const [customerTxns, setCustomerTxns] = useState<CustomerTxn[]>([]);
  const [customerNotifs, setCustomerNotifs] = useState<CustomerNotif[]>([]);
  const [customerDetail, setCustomerDetail] = useState<AdminCustomerDetail | null>(null);
  const [customerDetailLoading, setCustomerDetailLoading] = useState(false);
  const [statusSavingUserId, setStatusSavingUserId] = useState<string | null>(null);

  // Deposit management
  const [depositAccounts, setDepositAccounts] = useState<DepositAccount[]>([]);
  const [depositsLoading, setDepositsLoading] = useState(false);
  const [showDepositForm, setShowDepositForm] = useState(false);
  const [depositForm, setDepositForm] = useState({ bank_name: '', account_name: '', account_number: '', routing_number: '', swift_code: '', country: '', currency: 'USD', status: 'draft' as ApprovalStatus });
  const [depositSaving, setDepositSaving] = useState(false);
  const [editingDepositId, setEditingDepositId] = useState<string | null>(null);

  // Crypto wallet management
  const [cryptoWallets, setCryptoWallets] = useState<CryptoWallet[]>([]);
  const [cryptoLoading, setCryptoLoading] = useState(false);
  const [showCryptoForm, setShowCryptoForm] = useState(false);
  const [cryptoForm, setCryptoForm] = useState({ coin: '', network: '', address: '', label: '', status: 'draft' as ApprovalStatus });
  const [cryptoSaving, setCryptoSaving] = useState(false);
  const [editingCryptoId, setEditingCryptoId] = useState<string | null>(null);

  // Deposit request management
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);
  const [depositRequestsLoading, setDepositRequestsLoading] = useState(false);
  const [depositReqFilter, setDepositReqFilter] = useState<string>('all');
  const [depositReqDenyReason, setDepositReqDenyReason] = useState('');
  const [depositReqProcessing, setDepositReqProcessing] = useState(false);
  const [showDepositReqModal, setShowDepositReqModal] = useState<DepositRequest | null>(null);
  const [depositReqAction, setDepositReqAction] = useState<'approve' | 'deny' | null>(null);

  // Withdrawal management
  const [withdrawalRequests, setWithdrawalRequests] = useState<WithdrawalRequest[]>([]);
  const [withdrawalsLoading, setWithdrawalsLoading] = useState(false);
  const [withdrawalFilter, setWithdrawalFilter] = useState<string>('all');
  const [showWithdrawalModal, setShowWithdrawalModal] = useState<WithdrawalRequest | null>(null);
  const [withdrawalAction, setWithdrawalAction] = useState<'approve' | 'deny' | null>(null);
  const [withdrawalCode, setWithdrawalCode] = useState('');
  const [withdrawalDenyReason, setWithdrawalDenyReason] = useState('');
  const [withdrawalProcessing, setWithdrawalProcessing] = useState(false);

  // Admin notifications
  const [adminNotifications, setAdminNotifications] = useState<AdminNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [showNotifForm, setShowNotifForm] = useState(false);
  const [notifForm, setNotifForm] = useState({ title: '', body: '', image_url: '', published: false });
  const [notifSaving, setNotifSaving] = useState(false);
  const [editingNotifId, setEditingNotifId] = useState<string | null>(null);

  // Admin settings
  const [adminSettings, setAdminSettings] = useState<AdminSetting[]>([]);
  const [settingsForm, setSettingsForm] = useState({ whatsapp_number: '', whatsapp_display_name: '', telegram_username: '', telegram_display_name: '' });
  const [settingsSaving, setSettingsSaving] = useState(false);

  // Activity logs
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityFilter, setActivityFilter] = useState('all');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    const { data, error } = await rpcWithRetry<AdminUser[]>('get_all_users');
    if (error) { const msg = (error as { message?: string })?.message || 'Could not load users.'; notify('error', msg); setLoading(false); return; }
    setUsers(data ?? []);
    setLoading(false);
  }, [notify, rpcWithRetry]);

  const loadStats = useCallback(async () => {
    const [countRes, unreadRes] = await Promise.all([
      rpcWithRetry<number>('get_user_count'),
      rpcWithRetry<number>('admin_get_unread_count'),
    ]);
    if (countRes.data !== null) setTotalUsers(countRes.data);
    if (unreadRes.data !== null) setUnreadCount(unreadRes.data);
  }, [rpcWithRetry]);

  const loadConversations = useCallback(async () => {
    setConvLoading(true);
    const { data, error } = await rpcWithRetry<ConversationSummary[]>('admin_get_conversations');
    if (error) { const msg = (error as { message?: string })?.message || 'Could not load conversations.'; notify('error', msg); setConvLoading(false); return; }
    setConversations(data ?? []);
    setConvLoading(false);
  }, [notify, rpcWithRetry]);

  const loadCustomers = useCallback(async () => {
    setCustomersLoading(true);
    const { data, error } = await rpcWithRetry<AdminUserWithLocks[]>('admin_get_customers');
    if (error) { notify('error', 'Could not load customers.'); setCustomersLoading(false); return; }
    setCustomers(data ?? []);
    setCustomersLoading(false);
  }, [notify, rpcWithRetry]);

  const loadDepositAccounts = useCallback(async () => {
    setDepositsLoading(true);
    const { data, error } = await requestWithRetry(() =>
      supabase.from('deposit_accounts').select('*').order('created_at', { ascending: false }));
    setDepositsLoading(false);
    if (error) { notify('error', 'Could not load deposit accounts.'); return; }
    setDepositAccounts((data ?? []) as DepositAccount[]);
  }, [notify, requestWithRetry]);

  const loadCryptoWallets = useCallback(async () => {
    setCryptoLoading(true);
    const { data, error } = await requestWithRetry(() =>
      supabase.from('crypto_wallets').select('*').order('created_at', { ascending: false }));
    setCryptoLoading(false);
    if (error) { notify('error', 'Could not load crypto wallets.'); return; }
    setCryptoWallets((data ?? []) as CryptoWallet[]);
  }, [notify, requestWithRetry]);

  const loadDepositRequests = useCallback(async () => {
    setDepositRequestsLoading(true);
    const { data, error } = await rpcWithRetry<DepositRequest[]>('admin_get_deposit_requests');
    setDepositRequestsLoading(false);
    if (error) { notify('error', 'Could not load deposit requests.'); return; }
    setDepositRequests(data ?? []);
  }, [notify, rpcWithRetry]);

  const loadWithdrawalRequests = useCallback(async () => {
    setWithdrawalsLoading(true);
    const { data, error } = await requestWithRetry(() =>
      supabase.from('withdrawal_requests').select('*').order('created_at', { ascending: false }));
    setWithdrawalsLoading(false);
    if (error) { notify('error', 'Could not load withdrawal requests.'); return; }
    setWithdrawalRequests((data ?? []) as WithdrawalRequest[]);
  }, [notify, requestWithRetry]);

  const loadAdminNotifications = useCallback(async () => {
    setNotificationsLoading(true);
    const { data, error } = await rpcWithRetry<AdminNotification[]>('admin_get_notifications');
    setNotificationsLoading(false);
    if (error) { notify('error', 'Could not load notifications.'); return; }
    setAdminNotifications((data ?? []) as AdminNotification[]);
  }, [notify, rpcWithRetry]);

  useEffect(() => {
    if (!user?.id || !profile?.is_admin || !adminAccessReady) return;
    const refreshAdminData = async () => {
      const preflight = await adminPreflight();
      if (preflight.error || !preflight.data?.ok) {
        loadedForUserRef.current = null;
        setAdminAccessReady(false);
        setAdminAccessError(preflight.error ?? { message: 'Company access could not be verified.' });
        return;
      }
      await Promise.all([
        loadUsers(),
        loadCustomers(),
        loadStats(),
        loadConversations(),
        loadDepositRequests(),
        loadWithdrawalRequests(),
        loadAdminNotifications(),
      ]);
    };
    // No automatic refresh interval: load once here; afterwards admin
    // data updates only via the manual refresh control, in place.
    void refreshAdminData();
  }, [
    user?.id,
    profile?.is_admin,
    adminAccessReady,
    adminPreflight,
    loadUsers,
    loadCustomers,
    loadStats,
    loadConversations,
    loadDepositRequests,
    loadWithdrawalRequests,
    loadAdminNotifications,
  ]);

  const loadAdminSettings = useCallback(async () => {
    const { data, error } = await requestWithRetry(() => supabase.from('admin_settings').select('*'));
    if (error) { notify('error', 'Could not load company settings.'); return; }
    setAdminSettings((data ?? []) as AdminSetting[]);
  }, [notify, requestWithRetry]);

  const loadActivityLogs = useCallback(async () => {
    setActivityLoading(true);
    const { data, error } = await rpcWithRetry<(ActivityLog & { target_name: string })[]>('admin_get_activity_logs', { p_limit: 200, p_offset: 0 });
    setActivityLoading(false);
    if (error) { notify('error', 'Could not load activity logs.'); return; }
    setActivityLogs((data ?? []) as ActivityLog[]);
  }, [notify, rpcWithRetry]);

  const loadInstruments = useCallback(async () => {
    setInstrumentsLoading(true);
    const { data, error } = await rpcWithRetry<DbInstrumentRow[]>('admin_get_all_instruments');
    setInstrumentsLoading(false);
    if (error) { notify('error', 'Could not load market instruments.'); return; }
    setInstruments(data ?? []);
  }, [notify, rpcWithRetry]);

  useEffect(() => {
    if (authLoading || !user?.id || !profile?.is_admin || loadedForUserRef.current === user.id) return;
    let active = true;
    const loadAdminData = async () => {
      if (!active) return;
      setAdminAccessChecking(true);
      setAdminAccessError(null);
      setAdminAccessReady(false);
      const preflight = await adminPreflight();
      if (!active) return;
      setAdminAccessChecking(false);
      if (preflight.error || !preflight.data?.ok) {
        setAdminAccessError(preflight.error ?? { message: 'Company access could not be verified.' });
        setLoading(false);
        setConvLoading(false);
        return;
      }
      setAdminAccessReady(true);
      loadedForUserRef.current = user.id;
      await Promise.all([
        loadUsers(), loadStats(), loadConversations(),
        loadCustomers(), loadDepositAccounts(), loadCryptoWallets(),
        loadWithdrawalRequests(), loadDepositRequests(), loadAdminNotifications(), loadAdminSettings(),
        loadActivityLogs(), loadInstruments(),
      ]);
    };
    loadAdminData();
    return () => { active = false; };
  }, [authLoading, user?.id, profile?.is_admin, adminPreflight, loadUsers, loadStats, loadConversations, loadCustomers, loadDepositAccounts, loadCryptoWallets, loadWithdrawalRequests, loadDepositRequests, loadAdminNotifications, loadAdminSettings, loadActivityLogs, loadInstruments, accessCheckNonce]);

  // Initialize settings form from settings data
  useEffect(() => {
    const get = (key: string) => adminSettings.find(s => s.key === key)?.value || '';
    setSettingsForm({
      whatsapp_number: get('whatsapp_number'),
      whatsapp_display_name: get('whatsapp_display_name'),
      telegram_username: get('telegram_username'),
      telegram_display_name: get('telegram_display_name'),
    });
  }, [adminSettings]);

  const loadUserDetail = async (userId: string) => {
    const requestId = ++detailRequestRef.current;
    setDetailLoading(true);
    setSelectedUserId(userId);
    setUserDetail(null);
    setUserPositions([]);
    const [detailRes, posRes] = await Promise.all([
      rpcWithRetry<UserDetail[]>('get_user_detail', { target_user_id: userId }),
      rpcWithRetry<AdminPosition[]>('get_user_positions_admin', { target_user_id: userId }),
    ]);
    if (requestId !== detailRequestRef.current) return;
    if (detailRes.error || posRes.error) {
      notify('error', detailRes.error?.message ?? posRes.error?.message ?? 'Could not load customer details.');
      setDetailLoading(false);
      return;
    }
    if (detailRes.data && Array.isArray(detailRes.data) && detailRes.data.length > 0) {
      const d = detailRes.data[0] as UserDetail;
      setUserDetail(d);
      setEditForm({ first_name: d.first_name ?? '', last_name: d.last_name ?? '', username: d.username ?? '', phone: d.phone ?? '', country: d.country ?? '' });
    }
    setUserPositions((posRes.data as AdminPosition[]) ?? []);
    setDetailLoading(false);
  };

  const loadConversation = async (userId: string) => {
    const requestId = ++conversationRequestRef.current;
    setSelectedConvUserId(userId);
    setConvMsgLoading(true);
    const { data, error } = await rpcWithRetry<ConversationMessage[]>('admin_get_conversation', { target_user_id: userId });
    if (requestId !== conversationRequestRef.current) return;
    if (error) { const msg = (error as { message?: string })?.message || 'Could not load conversation.'; notify('error', msg); setConvMsgLoading(false); return; }
    setConvMessages(data ?? []);
    await rpcWithRetry<void>('admin_mark_conversation_read', { target_user_id: userId });
    loadConversations();
    loadStats();
    setConvMsgLoading(false);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setSavingProfile(true);
    const { error } = await rpcWithRetry<void>('admin_update_profile', {
      target_user_id: selectedUserId,
      p_first_name: editForm.first_name, p_last_name: editForm.last_name,
      p_username: editForm.username, p_phone: editForm.phone, p_country: editForm.country,
    });
    setSavingProfile(false);
    if (error) { notify('error', 'Could not update user profile.'); }
    else { notify('success', 'User profile updated.'); setEditing(false); loadUserDetail(selectedUserId); loadUsers(); }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvUserId || !replyText.trim()) return;
    setSendingReply(true);
    const { error } = await rpcWithRetry<void>('admin_send_message', { target_user_id: selectedConvUserId, p_body: replyText.trim() });
    setSendingReply(false);
    if (error) { notify('error', 'Could not send message.'); }
    else { setReplyText(''); loadConversation(selectedConvUserId); notify('success', 'Message sent.'); }
  };

  const handlePositionStatus = (positionId: string, status: string) => {
    setPositionActionModal({ id: positionId, action: 'status', status });
    setPositionActionDescription('');
  };

  const handleDeletePosition = (positionId: string) => {
    setPositionActionModal({ id: positionId, action: 'delete' });
    setPositionActionDescription('');
  };

  const handleConfirmPositionAction = async () => {
    if (!positionActionModal || !positionActionDescription.trim()) return;

    if (positionActionModal.action === 'status') {
      const { error } = await rpcWithRetry<void>('admin_update_position_status', {
        p_id: positionActionModal.id,
        p_status: positionActionModal.status,
        p_description: positionActionDescription.trim()
      });
      if (error) { notify('error', 'Could not update position.'); return; }
      notify('success', 'Position updated.');
    } else if (positionActionModal.action === 'delete') {
      const { error } = await rpcWithRetry<void>('admin_delete_position', {
        p_id: positionActionModal.id,
        p_description: positionActionDescription.trim()
      });
      if (error) { notify('error', 'Could not delete position.'); return; }
      notify('success', 'Position deleted.');
    }

    setPositionActionModal(null);
    setPositionActionDescription('');
    if (selectedUserId) loadUserDetail(selectedUserId);
  };

  const loadPortfolioOverrides = async (userId: string) => {
    setOverrideUserId(userId);
    setOverrideLoading(true);
    const { data, error } = await rpcWithRetry<PortfolioOverrideRow[]>('admin_get_portfolio_overrides', { target_user_id: userId });
    setOverrideLoading(false);
    if (error || !data || !data.length) { notify('error', 'Could not load portfolio overrides.'); return; }
    const o = data[0];
    setOverrideForm({
      totalBalance: o.admin_total_balance_override != null ? String(o.admin_total_balance_override) : '',
      cash: o.admin_cash_balance != null ? String(o.admin_cash_balance) : '',
      starting: o.admin_starting_balance != null ? String(o.admin_starting_balance) : '',
      trading: o.admin_trading_balance != null ? String(o.admin_trading_balance) : '',
      equity: o.admin_equity_override != null ? String(o.admin_equity_override) : '',
      pnl: o.admin_pnl_override != null ? String(o.admin_pnl_override) : '',
      portfolioValue: o.admin_portfolio_value_override != null ? String(o.admin_portfolio_value_override) : '',
      pendingBalance: o.pending_balance != null ? String(o.pending_balance) : '',
      totalDeposits: o.total_deposits != null ? String(o.total_deposits) : '',
      totalWithdrawals: o.total_withdrawals != null ? String(o.total_withdrawals) : '',
      totalProfit: o.total_profit != null ? String(o.total_profit) : '',
      active: o.admin_override_active ?? false,
    });
  };

  const handleSaveOverrides = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideUserId) return;
    setOverrideSaving(true);
    const { error } = await rpcWithRetry<void>('admin_set_portfolio_overrides', {
      target_user_id: overrideUserId,
      p_total_balance: overrideForm.totalBalance ? Number(overrideForm.totalBalance) : null,
      p_cash: overrideForm.cash ? Number(overrideForm.cash) : null,
      p_starting: overrideForm.starting ? Number(overrideForm.starting) : null,
      p_trading: overrideForm.trading ? Number(overrideForm.trading) : null,
      p_equity: overrideForm.equity ? Number(overrideForm.equity) : null,
      p_pnl: overrideForm.pnl ? Number(overrideForm.pnl) : null,
      p_portfolio_value: overrideForm.portfolioValue ? Number(overrideForm.portfolioValue) : null,
      p_pending_balance: overrideForm.pendingBalance ? Number(overrideForm.pendingBalance) : 0,
      p_total_deposits: overrideForm.totalDeposits ? Number(overrideForm.totalDeposits) : 0,
      p_total_withdrawals: overrideForm.totalWithdrawals ? Number(overrideForm.totalWithdrawals) : 0,
      p_total_profit: overrideForm.totalProfit ? Number(overrideForm.totalProfit) : 0,
      p_active: overrideForm.active,
    });
    setOverrideSaving(false);
    if (error) { notify('error', 'Could not save portfolio overrides.'); }
    else { notify('success', 'Portfolio overrides saved.'); }
  };

  const handleSaveInstrument = async (e: React.FormEvent) => {
    e.preventDefault();
    setInstrumentSaving(true);
    const { error } = await rpcWithRetry<void>('admin_upsert_instrument', {
      p_symbol: instrumentForm.symbol, p_name: instrumentForm.name, p_category: instrumentForm.category,
      p_base_price: Number(instrumentForm.basePrice), p_pip_size: Number(instrumentForm.pipSize),
      p_volatility: Number(instrumentForm.volatility), p_is_visible: instrumentForm.isVisible,
      p_admin_price: instrumentForm.adminPrice ? Number(instrumentForm.adminPrice) : null,
      p_price_override_active: instrumentForm.priceOverrideActive, p_sort_order: Number(instrumentForm.sortOrder) || 0,
    });
    setInstrumentSaving(false);
    if (error) { notify('error', 'Could not save instrument.'); }
    else { notify('success', 'Instrument saved.'); setShowInstrumentForm(false); setEditingInstrument(null); setInstrumentForm(emptyInstrumentForm); loadInstruments(); reloadInstrumentsFromDB(); }
  };

  const handleDeleteInstrument = async (symbol: string) => {
    if (!confirm(`Delete instrument ${symbol}?`)) return;
    const { error } = await rpcWithRetry<void>('admin_delete_instrument', { p_symbol: symbol });
    if (error) { notify('error', 'Could not delete instrument.'); }
    else { notify('success', 'Instrument deleted.'); loadInstruments(); reloadInstrumentsFromDB(); }
  };

  const startEditInstrument = (inst: DbInstrumentRow) => {
    setEditingInstrument(inst);
    setInstrumentForm({
      symbol: inst.symbol, name: inst.name, category: inst.category as InstrumentCategory,
      basePrice: String(inst.base_price), pipSize: String(inst.pip_size), volatility: String(inst.volatility),
      isVisible: inst.is_visible, adminPrice: inst.admin_price != null ? String(inst.admin_price) : '',
      priceOverrideActive: inst.price_override_active, sortOrder: String(inst.sort_order),
    });
    setShowInstrumentForm(true);
  };

  const startAddInstrument = () => { setEditingInstrument(null); setInstrumentForm(emptyInstrumentForm); setShowInstrumentForm(true); };

  // ===== Customer Management Handlers =====
  const filteredCustomers = customers
    .filter(c => {
      const q = customerSearch.trim().toLowerCase();
      const searchable = [
        c.first_name, c.last_name, c.username, c.email, c.id,
        c.account_id, c.portfolio_id, c.wallet_id, c.clerk_user_id,
      ].filter(Boolean).join(' ').toLowerCase();
      return (!q || searchable.includes(q))
        && (customerStatusFilter === 'all' || c.status === customerStatusFilter)
        && (customerVerificationFilter === 'all' || c.verification_status === customerVerificationFilter);
    })
    .sort((a, b) => {
      if (customerSort === 'name_asc') {
        return `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`);
      }
      const difference = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return customerSort === 'registered_asc' ? difference : -difference;
    });
  const customerPageSize = 25;
  const customerPageCount = Math.max(1, Math.ceil(filteredCustomers.length / customerPageSize));
  const visibleCustomers = filteredCustomers.slice((customerPage - 1) * customerPageSize, customerPage * customerPageSize);
  useEffect(() => {
    setCustomerPage(1);
  }, [customerSearch, customerStatusFilter, customerVerificationFilter, customerSort]);

  const handleBalanceAdjust = async () => {
    if (!selectedCustomer || !adjustForm.amount || !adjustForm.description.trim()) return;
    const amt = Number(adjustForm.amount);
    const invalidAmount = !Number.isFinite(amt)
      || (adjustForm.operation !== 'set' && amt <= 0)
      || (adjustForm.metric === 'balance' && amt < 0);
    if (invalidAmount) {
      notify('error', adjustForm.metric === 'balance' ? 'Balance cannot be negative.' : 'Enter a valid amount.');
      return;
    }

    setBalanceSaving(true);

    const { data, error } = await requestWithRetry<{ previous: number; next: number; delta: number }>(() =>
      supabase.rpc('admin_adjust_customer_metric', {
        user_id: selectedCustomer.id,
        metric_type: adjustForm.metric,
        amount: amt,
        operation: adjustForm.operation,
        description: adjustForm.description.trim(),
      }),
    );

    setBalanceSaving(false);

    if (error) {
      const msg = (error as { message?: string })?.message || `Could not adjust ${adjustForm.metric}.`;
      notify('error', msg);
      return;
    }

    if (!data) {
      notify('error', `Could not adjust ${adjustForm.metric}.`);
      return;
    }
    const result = data;
    const customerPatch = adjustForm.metric === 'balance'
      ? { cash_balance: result.next }
      : { admin_pnl_override: result.next, total_profit: result.next };
    setSelectedCustomer(current => current ? { ...current, ...customerPatch } : current);
    setCustomers(current => current.map(customer => customer.id === selectedCustomer.id ? { ...customer, ...customerPatch } : customer));
    setShowBalanceModal(false);
    setAdjustForm({ metric: 'balance', operation: 'increase', amount: '', description: '' });
    notify('success', `${adjustForm.metric === 'balance' ? 'Balance' : 'Profit/Loss'} adjusted successfully.`);

    // Refresh selected customer and list
    loadCustomers();
    loadCustomerDetailData(selectedCustomer.id);
  };

  const handleToggleAccountLock = async () => {
    if (!selectedCustomer) return;
    const isLocked = !selectedCustomer.account_locked;
    setLockSaving(true);
    const { error } = await rpcWithRetry<void>('admin_set_account_lock', {
      p_user_id: selectedCustomer.id,
      p_locked: isLocked,
      p_message: isLocked ? 'Account suspended by the company.' : '',
      p_description: isLocked ? 'Company suspended account' : 'Company unsuspended account',
    });
    setLockSaving(false);
    if (error) {
      notify('error', 'Could not update account suspension status.');
      return;
    }

    notify('success', isLocked ? 'Account suspended.' : 'Account unsuspended.');
    setSelectedCustomer(current => current ? {
      ...current,
      account_locked: isLocked,
      account_lock_message: isLocked ? 'Account suspended by the company.' : '',
      status: isLocked ? 'SUSPENDED' : current.status === 'UNDER_REVIEW' ? 'UNDER_REVIEW' : 'ACTIVE',
    } : current);
    setCustomers(current => current.map(customer => customer.id === selectedCustomer.id ? {
      ...customer,
      account_locked: isLocked,
      account_lock_message: isLocked ? 'Account suspended by the company.' : '',
      status: isLocked ? 'SUSPENDED' : customer.status === 'UNDER_REVIEW' ? 'UNDER_REVIEW' : 'ACTIVE',
    } : customer));
    loadCustomers();
    if (selectedCustomer) loadCustomerDetailData(selectedCustomer.id);
  };

  const handleCustomerStatusChange = async (customer: AdminUserWithLocks, status: string) => {
    if (status === customer.status || statusSavingUserId) return;
    let reason = '';
    if (customer.status === 'UNDER_REVIEW' && status === 'ACTIVE') {
      const confirmed = window.confirm(`Authorize ${customer.email || `${customer.first_name} ${customer.last_name}`}'s account? This provisions one wallet and portfolio and enables trading and funding.`);
      if (!confirmed) return;
      reason = window.prompt('Enter the approval reason for the audit log:', 'Application reviewed and authorized')?.trim() ?? '';
      if (!reason) {
        notify('error', 'An approval reason is required.');
        return;
      }
    }
    setStatusSavingUserId(customer.id);
    const { error } = await rpcWithRetry<void>('admin_set_customer_status', {
      p_user_id: customer.id,
      p_status: status,
      ...(reason ? { p_reason: reason } : {}),
    });
    setStatusSavingUserId(null);
    if (error) {
      notify('error', 'Could not update customer status.');
      return;
    }
    setCustomers(current => current.map(item => item.id === customer.id ? {
      ...item,
      status,
      account_locked: status === 'SUSPENDED' ? true : status === 'ACTIVE' ? false : item.account_locked,
    } : item));
    setSelectedCustomer(current => current?.id === customer.id
      ? { ...current, status, account_locked: status === 'SUSPENDED' ? true : status === 'ACTIVE' ? false : current.account_locked }
      : current);
    notify('success', status === 'ACTIVE' && customer.status === 'UNDER_REVIEW'
      ? 'Customer authorized and account provisioned.'
      : 'Customer status updated.');
    if (status === 'ACTIVE' && customer.status === 'UNDER_REVIEW') {
      void loadCustomerDetailData(customer.id);
    }
  };

  const openLockModal = (type: 'withdrawal') => {
    if (!selectedCustomer) return;
    setLockForm({ locked: selectedCustomer.withdrawal_locked, message: selectedCustomer.withdrawal_lock_message });
    setShowLockModal(type);
  };

  const handleSaveLock = async () => {
    if (!selectedCustomer || !showLockModal) return;
    setLockSaving(true);
    const { error } = await rpcWithRetry<void>('admin_set_withdrawal_lock', {
      p_user_id: selectedCustomer.id, p_locked: lockForm.locked, p_message: lockForm.message,
    });
    setLockSaving(false);
    if (error) { notify('error', 'Could not update lock status.'); return; }
    setSelectedCustomer({ ...selectedCustomer, withdrawal_locked: lockForm.locked, withdrawal_lock_message: lockForm.message });
    setCustomers(prev => prev.map(c => c.id === selectedCustomer.id ? { ...c, withdrawal_locked: lockForm.locked, withdrawal_lock_message: lockForm.message } : c));
    setShowLockModal(null);
    notify('success', 'Withdrawal lock updated.');
    loadActivityLogs();
  };

  const loadCustomerAdjustments = async (userId: string) => {
    const { data, error } = await rpcWithRetry<BalanceAdjustment[]>('admin_get_balance_adjustments', { p_user_id: userId });
    if (error) { return; }
    setBalanceAdjustments(data ?? []);
  };

  const loadCustomerDetailData = async (userId: string) => {
    setCustomerDetailLoading(true);
    setSelectedUserId(userId);
    setCustomerDetail(null);
    const { data, error } = await rpcWithRetry<AdminCustomerDetail>('admin_get_customer_detail', { p_user_id: userId });
    if (error || !data) {
      notify('error', (error as { message?: string })?.message || 'Could not load customer detail.');
      setCustomerDetailLoading(false);
      return;
    }
    setCustomerDetail(data);
    setSelectedCustomer(data.customer);
    setBalanceAdjustments(data.balance_adjustments as BalanceAdjustment[]);
    setCustomerTxns(data.transactions as CustomerTxn[]);
    setCustomerNotifs(data.notifications as CustomerNotif[]);
    setUserPositions(data.trades as AdminPosition[]);
    setCustomerDetailLoading(false);
  };

  const customerAdjustments = selectedCustomer
    ? balanceAdjustments.filter(a => a.user_id === selectedCustomer.id)
    : [];

  // ===== Deposit Management Handlers =====
  const handleSaveDeposit = async () => {
    if (!depositForm.bank_name || !depositForm.account_name || !depositForm.account_number) return;
    setDepositSaving(true);
    const { data, error } = await rpcWithRetry<string>('admin_upsert_deposit_account', {
      p_id: editingDepositId || null,
      p_bank_name: depositForm.bank_name, p_account_name: depositForm.account_name,
      p_account_number: depositForm.account_number, p_routing_number: depositForm.routing_number,
      p_swift_code: depositForm.swift_code, p_country: depositForm.country,
      p_currency: depositForm.currency, p_status: depositForm.status,
    });
    setDepositSaving(false);
    if (error) { notify('error', 'Could not save deposit account.'); return; }
    notify('success', editingDepositId ? 'Deposit account updated.' : 'Deposit account created.');
    setShowDepositForm(false);
    setEditingDepositId(null);
    setDepositForm({ bank_name: '', account_name: '', account_number: '', routing_number: '', swift_code: '', country: '', currency: 'USD', status: 'draft' });
    loadDepositAccounts();
    loadActivityLogs();
  };

  const handleDepositStatusChange = async (id: string, status: ApprovalStatus) => {
    const { error } = await rpcWithRetry<void>('admin_set_deposit_status', { p_id: id, p_status: status });
    if (error) { notify('error', 'Could not change deposit account status.'); return; }
    setDepositAccounts(prev => prev.map(d => d.id === id ? { ...d, status, updated_at: new Date().toISOString() } : d));
    notify('success', `Deposit account status changed to ${status}.`);
    loadActivityLogs();
  };

  const handleDeleteDeposit = async (id: string) => {
    if (!confirm('Delete this deposit account?')) return;
    const { error } = await rpcWithRetry<void>('admin_delete_deposit_account', { p_id: id });
    if (error) { notify('error', 'Could not delete deposit account.'); return; }
    setDepositAccounts(prev => prev.filter(d => d.id !== id));
    notify('success', 'Deposit account deleted.');
    loadActivityLogs();
  };

  const startEditDeposit = (d: DepositAccount) => {
    setEditingDepositId(d.id);
    setDepositForm({ bank_name: d.bank_name, account_name: d.account_name, account_number: d.account_number, routing_number: d.routing_number, swift_code: d.swift_code, country: d.country, currency: d.currency, status: d.status });
    setShowDepositForm(true);
  };

  // ===== Crypto Wallet Handlers =====
  const handleSaveCrypto = async () => {
    if (!cryptoForm.coin || !cryptoForm.network || !cryptoForm.address) return;
    setCryptoSaving(true);
    const { data, error } = await rpcWithRetry<string>('admin_upsert_crypto_wallet', {
      p_id: editingCryptoId || null,
      p_coin: cryptoForm.coin, p_network: cryptoForm.network, p_address: cryptoForm.address,
      p_label: cryptoForm.label, p_status: cryptoForm.status,
    });
    setCryptoSaving(false);
    if (error) { notify('error', 'Could not save crypto wallet.'); return; }
    notify('success', editingCryptoId ? 'Crypto wallet updated.' : 'Crypto wallet added.');
    setShowCryptoForm(false);
    setEditingCryptoId(null);
    setCryptoForm({ coin: '', network: '', address: '', label: '', status: 'draft' });
    loadCryptoWallets();
    loadActivityLogs();
  };

  const handleCryptoStatusChange = async (id: string, status: ApprovalStatus) => {
    const { error } = await rpcWithRetry<void>('admin_set_crypto_status', { p_id: id, p_status: status });
    if (error) { notify('error', 'Could not change crypto wallet status.'); return; }
    setCryptoWallets(prev => prev.map(c => c.id === id ? { ...c, status, updated_at: new Date().toISOString() } : c));
    notify('success', `Crypto wallet status changed to ${status}.`);
    loadActivityLogs();
  };

  const handleDeleteCrypto = async (id: string) => {
    if (!confirm('Delete this crypto wallet?')) return;
    const { error } = await rpcWithRetry<void>('admin_delete_crypto_wallet', { p_id: id });
    if (error) { notify('error', 'Could not delete crypto wallet.'); return; }
    setCryptoWallets(prev => prev.filter(c => c.id !== id));
    notify('success', 'Crypto wallet deleted.');
    loadActivityLogs();
  };

  const startEditCrypto = (c: CryptoWallet) => {
    setEditingCryptoId(c.id);
    setCryptoForm({ coin: c.coin, network: c.network, address: c.address, label: c.label, status: c.status });
    setShowCryptoForm(true);
  };

  // ===== Withdrawal Management Handlers =====
  const filteredWithdrawals = withdrawalRequests.filter(w =>
    withdrawalFilter === 'all' || w.status === withdrawalFilter
  );

  const handleWithdrawalAction = async () => {
    if (!showWithdrawalModal || !withdrawalAction) return;
    if (withdrawalAction === 'approve' && !withdrawalCode.trim()) {
      notify('error', 'Verification code is required to approve.');
      return;
    }
    if (withdrawalAction === 'deny' && !withdrawalDenyReason.trim()) {
      notify('error', 'Please provide a reason for denying.');
      return;
    }
    setWithdrawalProcessing(true);
    const fn = withdrawalAction === 'approve' ? 'admin_approve_withdrawal' : 'admin_deny_withdrawal';
    const args = withdrawalAction === 'approve'
      ? { p_id: showWithdrawalModal.id, p_verification_code: withdrawalCode.trim() }
      : { p_id: showWithdrawalModal.id, p_reason: withdrawalDenyReason.trim() };
    const { error } = await rpcWithRetry<void>(fn, args);
    setWithdrawalProcessing(false);
    if (error) { notify('error', `Could not ${withdrawalAction} withdrawal.`); return; }
    setWithdrawalRequests(prev => prev.map(w => {
      if (w.id !== showWithdrawalModal.id) return w;
      if (withdrawalAction === 'approve') {
        return { ...w, status: 'approved', verified: true, verification_code: withdrawalCode.trim(), approved_by: null, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      } else {
        return { ...w, status: 'denied', denied_reason: withdrawalDenyReason.trim(), updated_at: new Date().toISOString() };
      }
    }));
    setShowWithdrawalModal(null);
    setWithdrawalAction(null);
    setWithdrawalCode('');
    setWithdrawalDenyReason('');
    notify('success', `Withdrawal ${withdrawalAction === 'approve' ? 'approved' : 'denied'} successfully.`);
    loadActivityLogs();
  };

  const completeWithdrawal = async (id: string) => {
    const { error } = await rpcWithRetry<void>('admin_complete_withdrawal', { p_id: id });
    if (error) { notify('error', 'Could not mark withdrawal as completed.'); return; }
    setWithdrawalRequests(prev => prev.map(w => w.id === id ? { ...w, status: 'completed', updated_at: new Date().toISOString() } : w));
    notify('success', 'Withdrawal marked as completed.');
    loadActivityLogs();
  };

  // ===== Deposit Request Handlers =====
  const filteredDepositReqs = depositRequests.filter(d =>
    depositReqFilter === 'all' || d.status === depositReqFilter
  );

  const approveDepositRequest = async (id: string) => {
    setDepositReqProcessing(true);
    const { error } = await rpcWithRetry<void>('admin_approve_deposit', { p_id: id });
    setDepositReqProcessing(false);
    if (error) { const msg = (error as { message?: string })?.message || 'Could not approve deposit.'; notify('error', msg); return; }
    setDepositRequests(prev => prev.map(d => d.id === id ? { ...d, status: 'completed', updated_at: new Date().toISOString() } : d));
    setShowDepositReqModal(null);
    setDepositReqAction(null);
    notify('success', 'Deposit approved. Balance credited to user.');
    loadActivityLogs();
    loadCustomers();
  };

  const denyDepositRequest = async (id: string, reason: string) => {
    if (!reason.trim()) { notify('error', 'Please provide a reason for denial.'); return; }
    setDepositReqProcessing(true);
    const { error } = await rpcWithRetry<void>('admin_deny_deposit', { p_id: id, p_reason: reason.trim() });
    setDepositReqProcessing(false);
    if (error) { notify('error', 'Could not deny deposit request.'); return; }
    setDepositRequests(prev => prev.map(d => d.id === id ? { ...d, status: 'denied', denied_reason: reason.trim(), updated_at: new Date().toISOString() } : d));
    setShowDepositReqModal(null);
    setDepositReqAction(null);
    setDepositReqDenyReason('');
    notify('success', 'Deposit request denied.');
    loadActivityLogs();
  };

  // ===== Company Notifications Handlers =====
  const handleSaveNotification = async () => {
    if (!notifForm.title || !notifForm.body) return;
    setNotifSaving(true);
    const { error } = await rpcWithRetry<void>('admin_upsert_notification', {
      p_id: editingNotifId || null,
      p_title: notifForm.title, p_body: notifForm.body,
      p_image_url: notifForm.image_url, p_published: notifForm.published,
    });
    setNotifSaving(false);
    if (error) { notify('error', 'Could not save notification.'); return; }
    notify('success', editingNotifId ? 'Notification updated.' : 'Notification created.');
    setShowNotifForm(false);
    setEditingNotifId(null);
    setNotifForm({ title: '', body: '', image_url: '', published: false });
    loadAdminNotifications();
    loadActivityLogs();
  };

  const handleToggleNotifPublish = async (id: string) => {
    const { error } = await rpcWithRetry<void>('admin_toggle_notification_publish', { p_id: id });
    if (error) { notify('error', 'Could not update notification visibility.'); return; }
    setAdminNotifications(prev => prev.map(n => n.id === id ? { ...n, published: !n.published, updated_at: new Date().toISOString() } : n));
    notify('success', 'Notification visibility updated.');
    loadActivityLogs();
  };

  const handleDeleteNotif = async (id: string) => {
    if (!confirm('Delete this notification?')) return;
    const { error } = await rpcWithRetry<void>('admin_delete_notification', { p_id: id });
    if (error) { notify('error', 'Could not delete notification.'); return; }
    setAdminNotifications(prev => prev.filter(n => n.id !== id));
    notify('success', 'Notification deleted.');
    loadActivityLogs();
  };

  const startEditNotif = (n: AdminNotification) => {
    setEditingNotifId(n.id);
    setNotifForm({ title: n.title, body: n.body, image_url: n.image_url, published: n.published });
    setShowNotifForm(true);
  };

  // ===== Company Settings Handlers =====
  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    const { error } = await rpcWithRetry<void>('admin_save_settings', { p_settings: settingsForm });
    setSettingsSaving(false);
    if (error) { notify('error', 'Could not save company settings.'); return; }
    notify('success', 'Company settings saved.');
    loadAdminSettings();
    loadActivityLogs();
  };

  // ===== Navigation =====
  const navSections: { section: string; items: { id: AdminView; label: string; icon: typeof Shield }[] }[] = [
    {
      section: 'Main',
      items: [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'customers', label: 'Customers', icon: Users },
        { id: 'messages', label: 'Messages', icon: Mail },
        { id: 'portfolio', label: 'Portfolios', icon: Wallet },
        { id: 'operations', label: 'Operations', icon: Activity },
        { id: 'markets', label: 'Markets', icon: BarChart3 },
        { id: 'live-chart', label: 'Live Chart Control', icon: Activity },
      ],
    },
    {
      section: 'Mamba Robot',
      items: [
        { id: 'mamba', label: 'Mamba Robot', icon: Bot },
      ],
    },
    {
      section: 'Client Codes',
      items: [
        { id: 'client-codes', label: 'Client Codes', icon: KeyRound },
      ],
    },
    {
      section: 'Finance',
      items: [
        { id: 'deposits', label: 'Deposit Accounts', icon: Banknote },
        { id: 'deposit_requests', label: 'Deposit Requests', icon: ArrowDownCircle },
        { id: 'crypto', label: 'Crypto Wallets', icon: Bitcoin },
        { id: 'withdrawals', label: 'Withdrawals', icon: ArrowUpCircle },
      ],
    },
    {
      section: 'Communication',
      items: [
        { id: 'notifications', label: 'Notifications', icon: Bell },
      ],
    },
    {
      section: 'System',
      items: [
        { id: 'reports', label: 'Reports', icon: FileText },
        { id: 'activity', label: 'Activity Logs', icon: Activity },
        { id: 'settings', label: 'Company Settings', icon: SettingsIcon },
      ],
    },
  ];

  const allNavItems = navSections.flatMap(s => s.items);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    setSidebarOpen(false);
  }, [view]);

  const filteredUsers = users.filter((u) => {
    const q = search.toLowerCase();
    return u.first_name?.toLowerCase().includes(q) || u.last_name?.toLowerCase().includes(q) ||
      u.username?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
  });

  const stats = [
    { icon: Users, label: 'Total Users', value: totalUsers.toString(), color: 'text-gold-300' },
    { icon: MessageSquare, label: 'Unread Messages', value: unreadCount.toString(), color: unreadCount > 0 ? 'text-bear' : 'text-ink-soft/50' },
    { icon: Activity, label: 'Active Conversations', value: conversations.length.toString(), color: 'text-bull' },
    { icon: ArrowUpCircle, label: 'Pending Withdrawals', value: withdrawalRequests.filter(w => w.status === 'pending').length.toString(), color: 'text-gold-300' },
    { icon: ArrowDownCircle, label: 'Pending Deposits', value: depositRequests.filter(d => d.status === 'pending').length.toString(), color: 'text-bull' },
  ];

  const renderNavButton = (item: { id: AdminView; label: string; icon: typeof Shield }) => (
    <button
      key={item.id}
      onClick={() => setView(item.id)}
      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
        view === item.id ? 'bg-gold-500/15 text-gold-300' : 'text-ink-soft/60 hover:text-ink hover:bg-surface-3'
      }`}
    >
      <item.icon className="w-4 h-4 shrink-0" />
      {item.label}
      {item.id === 'messages' && unreadCount > 0 && (
        <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded bg-bear text-white">{unreadCount}</span>
      )}
      {item.id === 'withdrawals' && withdrawalRequests.filter(w => w.status === 'pending').length > 0 && (
        <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded bg-gold-500/20 text-gold-300">
          {withdrawalRequests.filter(w => w.status === 'pending').length}
        </span>
      )}
      {item.id === 'deposit_requests' && depositRequests.filter(d => d.status === 'pending').length > 0 && (
        <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded bg-bull/20 text-bull">
          {depositRequests.filter(d => d.status === 'pending').length}
        </span>
      )}
    </button>
  );

  // ===== Render =====
  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-surface">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-surface p-8 text-center">
        <div className="w-16 h-16 rounded-full bg-gold-500/10 flex items-center justify-center mb-4">
          <Shield className="w-8 h-8 text-gold-300" />
        </div>
        <h2 className="text-lg font-bold text-ink mb-2">Session Expired</h2>
        <p className="text-sm text-ink-soft/60 max-w-md mb-4">
          Your session has expired or is no longer valid. Please sign in again to access the company panel.
        </p>
      </div>
    );
  }

  if (!profile?.is_admin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-surface p-8 text-center">
        <div className="w-16 h-16 rounded-full bg-bear/10 flex items-center justify-center mb-4">
          <Shield className="w-8 h-8 text-bear" />
        </div>
        <h2 className="text-lg font-bold text-ink mb-2">Access Denied</h2>
        <p className="text-sm text-ink-soft/60">You do not have permission to view the company panel.</p>
      </div>
    );
  }

  if (!adminAccessReady) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-surface p-8 text-center">
        <div className="w-16 h-16 rounded-full bg-gold-500/10 flex items-center justify-center mb-4">
          <Shield className="w-8 h-8 text-gold-300" />
        </div>
        <h2 className="text-lg font-bold text-ink mb-2">
          {adminAccessError?.code === 'ADMIN_MFA_REQUIRED'
            ? 'Company MFA required'
            : adminAccessChecking
              ? 'Verifying company access'
              : 'Company access unavailable'}
        </h2>
        <p className="text-sm text-ink-soft/60 max-w-md">
          {adminAccessError?.code === 'ADMIN_MFA_REQUIRED'
            ? 'Complete a recent verified second factor in Clerk before accessing sensitive company data.'
            : adminAccessChecking
              ? 'Sensitive Company data will load only after the server confirms your current role and MFA state.'
              : adminAccessError?.message ?? 'The server could not verify company access. No sensitive Company requests were started.'}
         </p>
         <button
           type="button"
           onClick={() => { loadedForUserRef.current = null; setAccessCheckNonce((n) => n + 1); }}
           disabled={adminAccessChecking}
           className="mt-5 inline-flex items-center justify-center rounded-lg border border-gold-400/40 px-4 py-2 text-sm font-semibold text-gold-300 hover:bg-gold-500/10 disabled:cursor-not-allowed disabled:opacity-50"
         >
           Retry verification
         </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-surface">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-border bg-surface-2">
        <div className="px-5 py-5 border-b border-border flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gold-500/15 flex items-center justify-center">
            <Shield className="w-5 h-5 text-gold-300" />
          </div>
          <div>
            <div className="text-sm font-bold text-ink">Company Panel</div>
            <div className="text-xs text-ink-soft/50">SheTrade Premium Hub</div>
          </div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
          {navSections.map(section => (
            <div key={section.section}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/30 px-3 mb-2">{section.section}</div>
              <div className="space-y-1">{section.items.map(renderNavButton)}</div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} />
          <aside className="relative flex flex-col w-72 max-w-[85vw] border-r border-border bg-surface-2 overflow-y-auto">
            <div className="px-5 py-5 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-lg bg-gold-500/15 flex items-center justify-center">
                  <Shield className="w-5 h-5 text-gold-300" />
                </div>
                <div>
                  <div className="text-sm font-bold text-ink">Company Panel</div>
                  <div className="text-xs text-ink-soft/50">SheTrade Premium Hub</div>
                </div>
              </div>
              <button onClick={() => setSidebarOpen(false)} className="p-1 text-ink-soft/40"><X className="w-5 h-5" /></button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-6">
              {navSections.map(section => (
                <div key={section.section}>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/30 px-3 mb-2">{section.section}</div>
                  <div className="space-y-1">{section.items.map(renderNavButton)}</div>
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface-2 shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-2 rounded-lg text-ink-soft/60">
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold text-ink">{allNavItems.find(i => i.id === view)?.label || 'Overview'}</h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs">
                {(user?.email?.charAt(0) || 'A').toUpperCase()}
              </div>
              <span className="text-sm font-medium text-ink">{user?.email}</span>
            </div>
          </div>
        </header>

        {/* Content area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {/* ===== OVERVIEW ===== */}
          {view === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {stats.map(s => (
                  <div key={s.label} className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-2 sm:mb-3">
                      <s.icon className={`w-4 h-4 sm:w-5 sm:h-5 ${s.color}`} />
                      <span className="text-xs sm:text-sm font-medium text-ink-soft/50">{s.label}</span>
                    </div>
                    <div className={`text-xl sm:text-2xl font-bold ${s.color}`}>{s.value}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-surface-2 rounded-xl border border-border p-5">
                  <h3 className="text-sm font-bold text-ink mb-4">Recent Customers</h3>
                  {loading ? (
                    <div className="flex justify-center py-8"><div className="animate-spin w-6 h-6 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
                  ) : customers.length === 0 ? (
                    <p className="text-sm text-ink-soft/50 text-center py-4">No customers yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {customers.slice(0, 8).map(c => (
                        <button key={c.id} onClick={() => { setView('customers'); setSelectedCustomer(c); loadCustomerDetailData(c.id); }}
                          className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-surface-3 transition-colors text-left">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs">
                              {(c.username || c.first_name || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <div className="text-sm font-medium text-ink">{c.first_name} {c.last_name}</div>
                              <div className="text-xs text-ink-soft/50">{c.email}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {c.account_locked && <Lock className="w-3.5 h-3.5 text-bear" />}
                            <ChevronRight className="w-4 h-4 text-ink-soft/30" />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-surface-2 rounded-xl border border-border p-5">
                  <h3 className="text-sm font-bold text-ink mb-4">Pending Withdrawals</h3>
                  {withdrawalRequests.filter(w => w.status === 'pending').length === 0 ? (
                    <p className="text-sm text-ink-soft/50 text-center py-4">No pending withdrawals.</p>
                  ) : (
                    <div className="space-y-2">
                      {withdrawalRequests.filter(w => w.status === 'pending').map(w => {
                        const cust = customers.find(c => c.id === w.user_id);
                        return (
                          <button key={w.id} onClick={() => setView('withdrawals')}
                            className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-surface-3 transition-colors text-left">
                            <div>
                              <div className="text-sm font-medium text-ink">{cust ? `${cust.first_name} ${cust.last_name}` : 'Unknown'}</div>
                              <div className="text-xs text-ink-soft/50">${w.amount.toLocaleString()} - {w.method}</div>
                            </div>
                            <span className="text-xs font-bold px-2 py-1 rounded bg-gold-500/10 text-gold-300 border border-gold-500/30">PENDING</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="bg-surface-2 rounded-xl border border-border p-5">
                  <h3 className="text-sm font-bold text-ink mb-4">Pending Deposits</h3>
                  {depositRequests.filter(d => d.status === 'pending').length === 0 ? (
                    <p className="text-sm text-ink-soft/50 text-center py-4">No pending deposits.</p>
                  ) : (
                    <div className="space-y-2">
                      {depositRequests.filter(d => d.status === 'pending').map(d => (
                        <button key={d.id} onClick={() => setView('deposit_requests')}
                          className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-surface-3 transition-colors text-left">
                          <div>
                            <div className="text-sm font-medium text-ink">{d.user_name || 'Unknown'}</div>
                            <div className="text-xs text-ink-soft/50">${d.amount.toLocaleString()} - {d.method}</div>
                          </div>
                          <span className="text-xs font-bold px-2 py-1 rounded bg-bull/10 text-bull border border-bull/30">PENDING</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===== CUSTOMERS ===== */}
          {view === 'customers' && !selectedCustomer && (
            <div className="space-y-4">
              <div className="flex flex-col lg:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
                  <input type="text" value={customerSearch} onChange={e => setCustomerSearch(e.target.value)}
                    placeholder="Search name, email, user ID, account ID..."
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface-2 text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                </div>
                <select value={customerStatusFilter} onChange={e => setCustomerStatusFilter(e.target.value)}
                  className="rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-ink">
                  <option value="all">All account statuses</option>
                  {CUSTOMER_STATUS_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <select value={customerVerificationFilter} onChange={e => setCustomerVerificationFilter(e.target.value)}
                  className="rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-ink">
                  <option value="all">All verification states</option>
                  <option value="verified">Verified</option>
                  <option value="pending">Pending</option>
                  <option value="unlinked">Unlinked</option>
                </select>
                <select value={customerSort} onChange={e => setCustomerSort(e.target.value as typeof customerSort)}
                  className="rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-ink">
                  <option value="registered_desc">Newest first</option>
                  <option value="registered_asc">Oldest first</option>
                  <option value="name_asc">Name A–Z</option>
                </select>
              </div>
              <div className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
                <div className="flex items-center gap-2 mb-2">
                  <Activity className="w-5 h-5 text-bull" />
                  <span className="text-xs sm:text-sm font-medium uppercase tracking-wider text-ink-soft/50">Active</span>
                </div>
                <div className="text-2xl font-bold text-bull">
                  {customers.filter(customer => customer.status === 'ACTIVE' && !customer.account_locked).length}
                </div>
              </div>
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                {customersLoading ? (
                  <div className="flex justify-center py-12"><div className="animate-spin w-6 h-6 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
                ) : filteredCustomers.length === 0 ? (
                  <div className="px-5 py-12 text-center">
                    <Users className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" />
                    <p className="text-sm text-ink-soft/50">No customers found.</p>
                  </div>
                ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-[1380px] w-full text-sm whitespace-nowrap">
                    <thead>
                      <tr className="border-b border-border">
                         {['User ID', 'Account ID', 'Name', 'Email', 'Country', 'Currency', 'Balance', 'Registered', 'Verification', 'Status', 'Set Status'].map(column => (
                          <th key={column} className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                       {visibleCustomers.map(c => (
                        <tr key={c.id} onClick={() => { setSelectedCustomer(c); loadCustomerDetailData(c.id); }}
                          className="border-b border-border/50 hover:bg-surface-3/30 cursor-pointer">
                          <td className="px-4 py-3 font-mono text-xs text-ink-soft/60">{c.id}</td>
                          <td className="px-4 py-3 font-mono text-xs text-ink-soft/60">{c.account_id || '—'}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs">
                                {(c.username || c.first_name || 'U').charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-medium text-ink">{c.first_name} {c.last_name}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-ink-soft/60">{c.email}</td>
                          <td className="px-4 py-3 text-ink-soft/60">{c.country || '—'}</td>
                          <td className="px-4 py-3 text-ink-soft/60">{c.currency || 'USD'}</td>
                          <td className="px-4 py-3 font-mono text-ink-soft/60">
                            {c.status === 'UNDER_REVIEW'
                              ? '—'
                              : `$${(c.cash_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </td>
                          <td className="px-4 py-3 text-ink-soft/60">
                            {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                              c.verification_status === 'verified'
                                ? 'bg-bull/10 text-bull border-bull/30'
                                : 'bg-gold-500/10 text-gold-300 border-gold-500/30'
                            }`}>
                              {c.verification_status ?? 'unknown'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                              CUSTOMER_STATUS_STYLES[c.status] ?? CUSTOMER_STATUS_STYLES.ACCOUNT_INACTIVE
                            }`}>
                              {CUSTOMER_STATUS_OPTIONS.find(option => option.value === c.status)?.label ?? c.status}
                            </span>
                          </td>
                          <td className="px-4 py-3" onClick={event => event.stopPropagation()}>
                            <select
                              aria-label={`Set status for ${c.first_name} ${c.last_name}`}
                              value={c.status}
                              disabled={statusSavingUserId !== null}
                              onChange={event => handleCustomerStatusChange(c, event.target.value)}
                              className="min-w-[280px] rounded-lg border border-border bg-surface-3 px-3 py-2 text-xs font-medium text-ink outline-none focus:border-gold-500/50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {CUSTOMER_STATUS_OPTIONS.map(option => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                )}
              </div>
               {filteredCustomers.length > 0 && (
                 <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-ink-soft/60">
                   <span>Showing {(customerPage - 1) * customerPageSize + 1}–{Math.min(customerPage * customerPageSize, filteredCustomers.length)} of {filteredCustomers.length}</span>
                   <div className="flex items-center gap-2">
                     <button onClick={() => setCustomerPage(page => Math.max(1, page - 1))} disabled={customerPage === 1}
                       className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">Previous</button>
                     <span>Page {customerPage} of {customerPageCount}</span>
                     <button onClick={() => setCustomerPage(page => Math.min(customerPageCount, page + 1))} disabled={customerPage === customerPageCount}
                       className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">Next</button>
                   </div>
                 </div>
               )}
            </div>
          )}

          {/* Customer detail */}
          {view === 'customers' && selectedCustomer && (
            <div className="space-y-6">
              <button onClick={() => setSelectedCustomer(null)}
                className="inline-flex items-center gap-1 text-sm font-medium text-ink-soft/60 hover:text-ink">
                <ArrowLeft className="w-4 h-4" /> Back to customers
              </button>

              {/* Profile header */}
              <div className="bg-surface-2 rounded-xl border border-border p-5">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xl">
                      {(selectedCustomer.username || selectedCustomer.first_name || 'U').charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-lg font-bold text-ink">{selectedCustomer.first_name} {selectedCustomer.last_name}</div>
                      <div className="text-sm text-ink-soft/50">{selectedCustomer.email}</div>
                      <div className="text-xs text-ink-soft/40 mt-1">Joined {new Date(selectedCustomer.created_at).toLocaleDateString()}</div>
                    </div>
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
                  {[
                    { icon: Wallet, label: 'Cash Balance', value: `$${(selectedCustomer.cash_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                    { icon: TrendingUp, label: 'Starting Balance', value: `$${(selectedCustomer.starting_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                    { icon: DollarSign, label: 'Profit / Loss', value: `$${(selectedCustomer.admin_pnl_override ?? selectedCustomer.total_profit ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                    { icon: BarChart3, label: 'Open Positions', value: (selectedCustomer.open_positions ?? 0).toString() },
                    { icon: Shield, label: 'Account Status', value: selectedCustomer.account_locked ? 'Suspended' : customerStatusLabel(selectedCustomer.status) },
                    { icon: History, label: 'Country', value: selectedCustomer.country || '—' },
                  ].map(s => (
                    <div key={s.label} className="bg-surface-3 rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <s.icon className="w-3.5 h-3.5 text-gold-300" />
                        <span className="text-[10px] font-medium text-ink-soft/50 uppercase tracking-wider">{s.label}</span>
                      </div>
                      <div className="text-sm font-bold text-ink">{s.value}</div>
                    </div>
                  ))}
                </div>

                {customerDetail && customerDetail.identity.account_status !== 'UNDER_REVIEW' && (
                  <div className="space-y-4 mb-6">
                    <div>
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <h3 className="text-sm font-bold text-ink">Authoritative financial state</h3>
                        <span className="text-[11px] text-ink-soft/50">
                          {customerDetail.financial.currency} · live valuation {customerDetail.valuation.generated_at ? new Date(String(customerDetail.valuation.generated_at)).toLocaleTimeString() : '—'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
                        {[
                          ['Available Balance', customerDetail.financial.available_balance],
                          ['Trading Balance', customerDetail.financial.trading_balance],
                          ['Reserved Funds', customerDetail.financial.reserved_funds],
                          ['Equity', customerDetail.financial.equity],
                          ['Buying Power', customerDetail.financial.buying_power],
                          ['Realized P/L', customerDetail.financial.realized_pnl],
                          ['Unrealized P/L', customerDetail.financial.unrealized_pnl],
                          ['Total P/L', customerDetail.financial.total_pnl],
                          ['Pending Balance', customerDetail.financial.pending_balance],
                          ['Total Deposits', customerDetail.financial.total_deposits],
                        ].map(([label, value]) => (
                          <div key={label} className="bg-surface-3 rounded-lg p-3">
                            <div className="text-[10px] font-medium text-ink-soft/50 uppercase tracking-wider mb-1">{label}</div>
                            <div className={`text-sm font-bold ${
                              String(label).includes('P/L')
                                ? Number(value) >= 0 ? 'text-bull' : 'text-bear'
                                : 'text-ink'
                            }`}>
                              {formatCustomerMoney(Number(value), customerDetail.financial.currency)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="rounded-lg border border-border/70 bg-surface-3/50 p-4">
                        <div className="text-xs font-bold uppercase tracking-wider text-ink-soft/50 mb-3">Identity and verification</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          {[
                            ['Profile ID', customerDetail.identity.profile_id],
                            ['Clerk User ID', customerDetail.identity.clerk_user_id],
                            ['Username', customerDetail.identity.username],
                            ['Phone', customerDetail.identity.phone],
                            ['Verification', customerDetail.identity.verification_status],
                            ['Account Status', customerDetail.identity.account_status],
                            ['Country', customerDetail.identity.country],
                            ['Last Activity', customerDetail.identity.last_activity_at ? new Date(customerDetail.identity.last_activity_at).toLocaleString() : '—'],
                          ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                              <div className="text-ink-soft/40 mb-1">{label}</div>
                              <div className="font-mono text-ink truncate" title={String(value ?? '—')}>{value || '—'}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border/70 bg-surface-3/50 p-4">
                        <div className="text-xs font-bold uppercase tracking-wider text-ink-soft/50 mb-3">Provisioning and account records</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          {[
                            ['Account ID', customerDetail.provisioning.account_id],
                            ['Portfolio ID', customerDetail.provisioning.portfolio_id],
                            ['Wallet ID', customerDetail.provisioning.wallet_id],
                            ['Currency', customerDetail.provisioning.currency],
                            ['Portfolio', customerDetail.provisioning.portfolio_provisioned ? 'Provisioned' : 'Not Provisioned'],
                            ['Wallet', customerDetail.provisioning.wallet_provisioned ? 'Provisioned' : 'Not Provisioned'],
                          ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                              <div className="text-ink-soft/40 mb-1">{label}</div>
                              <div className={`font-mono truncate ${String(value) === 'Not Provisioned' ? 'text-gold-300' : 'text-ink'}`} title={String(value ?? '—')}>{value || '—'}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                {customerDetail?.identity.account_status === 'UNDER_REVIEW' && (
                  <div className="mb-6 rounded-lg border border-gold-500/30 bg-gold-500/5 p-4">
                    <div className="flex items-start gap-3">
                      <Shield className="mt-0.5 h-5 w-5 shrink-0 text-gold-300" />
                      <div>
                        <div className="text-sm font-bold text-ink">Authorization required</div>
                        <p className="mt-1 text-sm leading-5 text-ink-soft/70">
                          This customer is verified by Clerk but has no operational account yet. Wallet, portfolio, balances, and trading access remain disabled until approval.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap gap-2">
                  {selectedCustomer.status === 'UNDER_REVIEW' && (
                    <button onClick={() => void handleCustomerStatusChange(selectedCustomer, 'ACTIVE')}
                      className="inline-flex items-center gap-2 rounded-lg border border-bull/30 px-4 py-2 text-xs font-semibold text-bull transition-colors hover:bg-bull/10">
                      <Check className="h-4 w-4" /> Authorize Customer
                    </button>
                  )}
                  {selectedCustomer.status !== 'UNDER_REVIEW' && <button onClick={() => setShowBalanceModal(true)}
                    className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 border border-gold-500/30 px-4 py-2 rounded-lg hover:bg-gold-500/10 transition-colors">
                    <DollarSign className="w-4 h-4" /> Adjust Metric
                  </button>}
                  <button onClick={handleToggleAccountLock} disabled={lockSaving}
                    className={`inline-flex items-center gap-2 text-xs font-semibold px-4 py-2 rounded-lg border transition-colors disabled:opacity-50 ${
                      selectedCustomer.account_locked
                        ? 'text-bear border-bear/30 hover:bg-bear/10'
                        : 'text-bull border-bull/30 hover:bg-bull/10'
                    }`}>
                    {lockSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : (selectedCustomer.account_locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />)}
                    {selectedCustomer.account_locked ? 'Unsuspend Account' : 'Suspend Account'}
                  </button>
                  <button onClick={() => openLockModal('withdrawal')}
                    className={`inline-flex items-center gap-2 text-xs font-semibold px-4 py-2 rounded-lg border transition-colors ${
                      selectedCustomer.withdrawal_locked
                        ? 'text-bear border-bear/30 hover:bg-bear/10'
                        : 'text-bull border-bull/30 hover:bg-bull/10'
                    }`}>
                    {selectedCustomer.withdrawal_locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                    {selectedCustomer.withdrawal_locked ? 'Withdrawals Locked' : 'Withdrawals Open'}
                  </button>
                  <button onClick={() => { setView('messages'); loadConversation(selectedCustomer.id); }}
                    className="inline-flex items-center gap-2 text-xs font-semibold text-ink-soft/60 border border-border px-4 py-2 rounded-lg hover:bg-surface-3 transition-colors">
                    <Mail className="w-4 h-4" /> Message
                  </button>
                </div>

                {/* Lock messages */}
                {(selectedCustomer.account_locked || selectedCustomer.withdrawal_locked) && (
                  <div className="mt-4 space-y-2">
                    {selectedCustomer.account_locked && (
                      <div className="flex items-start gap-2 p-3 rounded-lg bg-bear/5 border border-bear/20">
                        <AlertTriangle className="w-4 h-4 text-bear flex-shrink-0 mt-0.5" />
                        <div>
                          <div className="text-xs font-bold text-bear">Account Lock Message</div>
                          <div className="text-sm text-ink-soft/70">{selectedCustomer.account_lock_message}</div>
                        </div>
                      </div>
                    )}
                    {selectedCustomer.withdrawal_locked && (
                      <div className="flex items-start gap-2 p-3 rounded-lg bg-bear/5 border border-bear/20">
                        <AlertTriangle className="w-4 h-4 text-bear flex-shrink-0 mt-0.5" />
                        <div>
                          <div className="text-xs font-bold text-bear">Withdrawal Lock Message</div>
                          <div className="text-sm text-ink-soft/70">{selectedCustomer.withdrawal_lock_message}</div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Balance adjustment history */}
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="px-5 py-4 border-b border-border">
                  <h3 className="text-sm font-bold text-ink">Balance Adjustment History ({customerAdjustments.length})</h3>
                </div>
                {customerAdjustments.length === 0 ? (
                  <div className="px-5 py-8 text-center">
                    <History className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" />
                    <p className="text-sm text-ink-soft/50">No balance adjustments yet.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Date</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Amount</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Previous</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">New Balance</th>
                          <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customerAdjustments.map(a => (
                          <tr key={a.id} className="border-b border-border/50">
                            <td className="px-5 py-3 text-xs text-ink-soft/50">{new Date(a.created_at).toLocaleString()}</td>
                            <td className={`px-4 py-3 text-right font-mono font-bold ${a.amount > 0 ? 'text-bull' : 'text-bear'}`}>
                              {a.amount > 0 ? '+' : ''}${a.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-ink-soft/60 hidden sm:table-cell">
                              ${a.previous_balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-ink hidden sm:table-cell">
                              ${a.new_balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-ink-soft/60">{a.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Customer positions */}
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">Trades / Positions ({userPositions.length})</h3>
                  </div>
                  <span className="text-[11px] text-ink-soft/50">Closing settles through the authoritative trade engine.</span>
                </div>
                {customerDetailLoading ? (
                  <div className="px-5 py-8 text-center">
                    <div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div>
                  </div>
                ) : userPositions.length === 0 ? (
                  <div className="px-5 py-8 text-center text-sm text-ink-soft/50">No positions recorded.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          {['Symbol', 'Side', 'Size', 'Entry', 'Current / Exit', 'Value', 'Reserved', 'P&L', 'Status', 'Action'].map(column => (
                            <th key={column} className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">{column}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {userPositions.map(position => {
                          const live = ((customerDetail?.valuation as { positions?: Array<Record<string, any>> } | undefined)?.positions ?? [])
                            .find((item) => String(item.id) === position.id);
                          const isOpen = position.status === 'open';
                          const currentOrExit = isOpen
                            ? (position.side === 'long' ? live?.bid : live?.ask)
                            : position.exit_price;
                          const livePnl = isOpen ? live?.unrealized_pnl : position.pnl;
                          return (
                          <tr key={position.id} className="border-b border-border/50">
                            <td className="px-4 py-3 font-bold text-ink">{position.symbol}</td>
                            <td className="px-4 py-3">
                              <span className={`text-xs font-bold px-2 py-1 rounded ${position.side === 'long' ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>
                                {position.side.toUpperCase()}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-ink-soft/70">{position.size.toLocaleString()}</td>
                            <td className="px-4 py-3 font-mono text-ink-soft/70">{formatPrice(position.symbol, position.entry_price)}</td>
                            <td className="px-4 py-3 font-mono text-ink-soft/70">
                              {currentOrExit == null ? '—' : formatPrice(position.symbol, Number(currentOrExit))}
                            </td>
                            <td className="px-4 py-3 font-mono text-ink-soft/70">
                              {live?.market_value == null ? '—' : formatCustomerMoney(Number(live.market_value), customerDetail?.financial.currency)}
                            </td>
                            <td className="px-4 py-3 font-mono text-ink-soft/70">
                              {live?.reserved_funds == null ? '—' : formatCustomerMoney(Number(live.reserved_funds), customerDetail?.financial.currency)}
                            </td>
                            <td className={`px-4 py-3 font-mono ${(Number(livePnl ?? 0)) >= 0 ? 'text-bull' : 'text-bear'}`}>
                              {livePnl == null ? '—' : `${Number(livePnl) >= 0 ? '+' : ''}${Number(livePnl).toLocaleString()}`}
                            </td>
                            <td className="px-4 py-3 text-xs text-ink-soft/70">{position.status}</td>
                            <td className="px-4 py-3">
                              {position.status === 'open' && (
                                <button onClick={() => handlePositionStatus(position.id, 'closed')}
                                  className="text-xs font-semibold text-bull border border-bull/30 px-2.5 py-1.5 rounded-lg hover:bg-bull/10">
                                  Close
                                </button>
                              )}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Transaction History */}
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                  <History className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">Transaction History ({customerTxns.length})</h3>
                </div>
                {customerDetailLoading ? (
                  <div className="px-5 py-8 text-center">
                    <div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div>
                  </div>
                ) : customerTxns.length === 0 ? (
                  <div className="px-5 py-8 text-center">
                    <History className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" />
                    <p className="text-sm text-ink-soft/50">No transactions yet.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[400px]">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-surface-2">
                        <tr className="border-b border-border">
                          <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Type</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Amount</th>
                          <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Status</th>
                          <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Description</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Balance After</th>
                          <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customerTxns.map(t => (
                          <tr key={t.id} className="border-b border-border/50">
                            <td className="px-5 py-3">
                              <span className="font-bold text-ink capitalize">{(t.type || '').replace(/_/g, ' ')}</span>
                              {t.direction && (
                                <span className={`ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded ${t.direction === 'credit' ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>
                                  {t.direction}
                                </span>
                              )}
                            </td>
                            <td className={`px-4 py-3 text-right font-mono font-bold ${t.direction === 'credit' ? 'text-bull' : 'text-bear'}`}>
                              {t.direction === 'credit' ? '+' : '-'}${t.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 hidden sm:table-cell">
                              <span className={`text-xs font-bold capitalize ${t.status === 'completed' ? 'text-bull' : t.status === 'pending' ? 'text-gold-300' : 'text-bear'}`}>
                                {t.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-ink-soft/50 hidden lg:table-cell max-w-xs truncate">
                              {t.description ?? '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-ink-soft/60 hidden md:table-cell">
                              {t.balance_after != null ? `${t.balance_after.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                            </td>
                            <td className="px-5 py-3 text-xs text-ink-soft/50 whitespace-nowrap">
                              {new Date(t.created_at).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Customer Notifications */}
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                  <Bell className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">Customer Notifications ({customerNotifs.length})</h3>
                </div>
                {customerDetailLoading ? (
                  <div className="px-5 py-8 text-center">
                    <div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div>
                  </div>
                ) : customerNotifs.length === 0 ? (
                  <div className="px-5 py-8 text-center">
                    <Bell className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" />
                    <p className="text-sm text-ink-soft/50">No notifications yet.</p>
                  </div>
                ) : (
                  <div className="max-h-[400px] overflow-y-auto divide-y divide-border/50">
                    {customerNotifs.map(n => (
                      <div key={n.id} className={`flex items-start gap-3 px-5 py-3 ${!n.read ? 'bg-gold-500/5' : ''}`}>
                        <div className={`flex-shrink-0 w-2 h-2 rounded-full mt-2 ${n.read ? 'bg-ink-soft/20' : 'bg-gold-400'}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-ink">{n.title}</span>
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-surface-3 text-ink-soft/50 capitalize">{n.type}</span>
                          </div>
                          {n.body && <p className="text-xs text-ink-soft/60 mt-1 leading-relaxed">{n.body}</p>}
                          <div className="text-[10px] text-ink-soft/40 mt-1">{new Date(n.created_at).toLocaleString()}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Orders */}
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                  <FileText className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">Orders ({customerDetail?.orders.length ?? 0})</h3>
                </div>
                {customerDetailLoading ? (
                  <div className="px-5 py-8 text-center"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div></div>
                ) : !customerDetail?.orders.length ? (
                  <div className="px-5 py-8 text-center text-sm text-ink-soft/50">No orders recorded.</div>
                ) : (
                  <div className="overflow-x-auto max-h-[400px]">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-surface-2"><tr className="border-b border-border">
                        {['Symbol', 'Side', 'Type', 'Quantity', 'Price', 'Status', 'Created'].map(column => <th key={column} className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">{column}</th>)}
                      </tr></thead>
                      <tbody>{customerDetail.orders.map(order => (
                        <tr key={String(order.id)} className="border-b border-border/50">
                          <td className="px-4 py-3 font-bold text-ink">{String(order.symbol ?? '—')}</td>
                          <td className="px-4 py-3 text-xs uppercase text-ink-soft/70">{String(order.side ?? '—')}</td>
                          <td className="px-4 py-3 text-xs text-ink-soft/70">{String(order.order_type ?? order.type ?? 'market')}</td>
                          <td className="px-4 py-3 font-mono text-ink-soft/70">{Number(order.quantity ?? 0).toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono text-ink-soft/70">{order.price == null ? '—' : formatPrice(String(order.symbol ?? ''), Number(order.price))}</td>
                          <td className="px-4 py-3 text-xs text-ink-soft/70">{String(order.status ?? '—')}</td>
                          <td className="px-4 py-3 text-xs text-ink-soft/50 whitespace-nowrap">{order.created_at ? new Date(String(order.created_at)).toLocaleString() : '—'}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Accounting events and simulated operations */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                  <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                    <DollarSign className="w-4 h-4 text-gold-300" />
                    <h3 className="text-sm font-bold text-ink">Accounting Events ({customerDetail?.accounting_events.length ?? 0})</h3>
                  </div>
                  {!customerDetail?.accounting_events.length ? (
                    <div className="px-5 py-8 text-center text-sm text-ink-soft/50">No accounting events recorded.</div>
                  ) : (
                    <div className="max-h-[360px] overflow-y-auto divide-y divide-border/50">
                      {customerDetail.accounting_events.map(event => (
                        <div key={String(event.id)} className="px-5 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-bold text-ink">{String(event.event_type ?? 'accounting event').replace(/_/g, ' ')}</span>
                            <span className={`font-mono text-xs font-bold ${String(event.direction) === 'credit' ? 'text-bull' : 'text-bear'}`}>
                              {String(event.direction) === 'credit' ? '+' : '-'}{formatCustomerMoney(Number(event.amount), customerDetail.financial.currency)}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-ink-soft/50 flex flex-wrap gap-x-3 gap-y-1">
                            <span>{String(event.source ?? 'system')}</span>
                            <span>Balance after {formatCustomerMoney(Number(event.balance_after), customerDetail.financial.currency)}</span>
                            <span>{event.created_at ? new Date(String(event.created_at)).toLocaleString() : '—'}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                  <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                    <Activity className="w-4 h-4 text-gold-300" />
                    <h3 className="text-sm font-bold text-ink">Simulated Operations ({customerDetail?.operations.length ?? 0})</h3>
                  </div>
                  {!customerDetail?.operations.length ? (
                    <div className="px-5 py-8 text-center text-sm text-ink-soft/50">No simulated operations recorded.</div>
                  ) : (
                    <div className="max-h-[360px] overflow-y-auto divide-y divide-border/50">
                      {customerDetail.operations.map(operation => (
                        <div key={String(operation.id)} className="px-5 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-bold text-ink">{String(operation.kind ?? 'operation')}</span>
                            <span className="text-[11px] font-bold uppercase text-gold-300">{String(operation.status ?? '—')}</span>
                          </div>
                          <div className="text-xs text-ink-soft/60 mt-1">{String(operation.description ?? 'Simulated operation')}</div>
                          <div className="mt-1 text-[11px] text-ink-soft/50">
                            Allocation {formatCustomerMoney(Number(operation.allocation), String(operation.currency ?? customerDetail.financial.currency))} · Return {operation.actual_return == null ? '—' : formatCustomerMoney(Number(operation.actual_return), String(operation.currency ?? customerDetail.financial.currency))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Audit events */}
              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="px-5 py-4 border-b border-border flex items-center gap-2">
                  <Shield className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">Audit Events ({customerDetail?.audit_events.length ?? 0})</h3>
                </div>
                {!customerDetail?.audit_events.length ? (
                  <div className="px-5 py-8 text-center text-sm text-ink-soft/50">No audit events recorded.</div>
                ) : (
                  <div className="overflow-x-auto max-h-[420px]">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-surface-2"><tr className="border-b border-border">
                        {['Action', 'Actor', 'Details', 'Date'].map(column => <th key={column} className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">{column}</th>)}
                      </tr></thead>
                      <tbody>{customerDetail.audit_events.map(event => (
                        <tr key={String(event.id)} className="border-b border-border/50">
                          <td className="px-4 py-3 font-semibold text-ink">{String(event.action ?? '—').replace(/_/g, ' ')}</td>
                          <td className="px-4 py-3 font-mono text-xs text-ink-soft/60">{String(event.actor_id ?? 'system')}</td>
                          <td className="px-4 py-3 text-xs text-ink-soft/60 max-w-[460px] truncate" title={JSON.stringify(event.details ?? {})}>{JSON.stringify(event.details ?? {})}</td>
                          <td className="px-4 py-3 text-xs text-ink-soft/50 whitespace-nowrap">{event.created_at ? new Date(String(event.created_at)).toLocaleString() : '—'}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
          {view === 'deposits' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-ink">Deposit Account Management</h2>
                  <p className="text-sm text-ink-soft/60 mt-1">Manage bank accounts for customer deposits with approval workflow.</p>
                </div>
                <button onClick={() => { setEditingDepositId(null); setDepositForm({ bank_name: '', account_name: '', account_number: '', routing_number: '', swift_code: '', country: '', currency: 'USD', status: 'draft' }); setShowDepositForm(true); }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg hover:shadow-gold-500/25 transition-all">
                  <Plus className="w-4 h-4" /> Add Bank Account
                </button>
              </div>

              {showDepositForm && (
                <form onSubmit={e => { e.preventDefault(); handleSaveDeposit(); }} className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">{editingDepositId ? 'Edit Bank Account' : 'New Bank Account'}</h3>
                    <button type="button" onClick={() => setShowDepositForm(false)}><X className="w-4 h-4 text-ink-soft/60" /></button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Bank Name</label>
                      <input type="text" required value={depositForm.bank_name} onChange={e => setDepositForm({ ...depositForm, bank_name: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Account Name</label>
                      <input type="text" required value={depositForm.account_name} onChange={e => setDepositForm({ ...depositForm, account_name: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Account Number</label>
                      <input type="text" required value={depositForm.account_number} onChange={e => setDepositForm({ ...depositForm, account_number: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Routing Number</label>
                      <input type="text" value={depositForm.routing_number} onChange={e => setDepositForm({ ...depositForm, routing_number: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">SWIFT Code</label>
                      <input type="text" value={depositForm.swift_code} onChange={e => setDepositForm({ ...depositForm, swift_code: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Country</label>
                      <input type="text" value={depositForm.country} onChange={e => setDepositForm({ ...depositForm, country: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Currency</label>
                      <select value={depositForm.currency} onChange={e => setDepositForm({ ...depositForm, currency: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink">
                        <option>USD</option><option>EUR</option><option>GBP</option><option>JPY</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Status</label>
                      <select value={depositForm.status} onChange={e => setDepositForm({ ...depositForm, status: e.target.value as ApprovalStatus })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink">
                        {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" disabled={depositSaving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg disabled:opacity-50">
                      {depositSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Bank</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Account</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">SWIFT</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Currency</th>
                        <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                        <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {depositsLoading ? (
                        <tr><td colSpan={6} className="text-center py-8"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div></td></tr>
                      ) : depositAccounts.length === 0 ? (
                        <tr><td colSpan={6} className="text-center py-8 text-sm text-ink-soft/50">No deposit accounts yet.</td></tr>
                      ) : depositAccounts.map(d => (
                        <tr key={d.id} className="border-b border-border/50 hover:bg-surface-3/30">
                          <td className="px-5 py-3">
                            <div className="font-medium text-ink">{d.bank_name}</div>
                            <div className="text-xs text-ink-soft/40">{d.country}</div>
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell">
                            <div className="font-mono text-ink-soft/60">{d.account_number}</div>
                            <div className="text-xs text-ink-soft/40">{d.account_name}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-ink-soft/60 hidden md:table-cell">{d.swift_code || '—'}</td>
                          <td className="px-4 py-3 text-ink-soft/60 hidden lg:table-cell">{d.currency}</td>
                          <td className="px-4 py-3 text-center">
                            <select value={d.status} onChange={e => handleDepositStatusChange(d.id, e.target.value as ApprovalStatus)}
                              className={`text-xs font-bold px-2 py-1 rounded border ${STATUS_COLORS[d.status]} bg-transparent cursor-pointer`}>
                              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                            </select>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => startEditDeposit(d)} className="p-1.5 rounded-lg hover:bg-surface-3 text-ink-soft hover:text-ink"><Edit3 className="w-4 h-4" /></button>
                              <button onClick={() => handleDeleteDeposit(d.id)} className="p-1.5 rounded-lg hover:bg-surface-3 text-bear/70 hover:text-bear"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===== DEPOSIT REQUESTS ===== */}
          {view === 'deposit_requests' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-ink">Deposit Requests</h2>
                <p className="text-sm text-ink-soft/60 mt-1">Review and approve/deny customer deposit requests. Approving credits the user's balance.</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {['all', 'pending', 'completed', 'denied'].map(f => (
                  <button key={f} onClick={() => setDepositReqFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      depositReqFilter === f ? 'bg-gold-500/15 text-gold-300' : 'text-ink-soft/60 hover:bg-surface-3'
                    }`}>
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                    {f !== 'all' && (
                      <span className="ml-1 text-ink-soft/40">({depositRequests.filter(d => d.status === f).length})</span>
                    )}
                  </button>
                ))}
              </div>

              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Customer</th>
                        <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Amount</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Method</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Date</th>
                        <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                        <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {depositRequestsLoading ? (
                        <tr><td colSpan={6} className="text-center py-8"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div></td></tr>
                      ) : filteredDepositReqs.length === 0 ? (
                        <tr><td colSpan={6} className="text-center py-8 text-sm text-ink-soft/50">No deposit requests found.</td></tr>
                      ) : filteredDepositReqs.map(d => (
                        <tr key={d.id} className="border-b border-border/50 hover:bg-surface-3/30">
                          <td className="px-5 py-3">
                            <div className="font-medium text-ink">{d.user_name || 'Unknown'}</div>
                            <div className="text-xs text-ink-soft/40">{d.user_email}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-ink">
                            ${d.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell">
                            <span className="inline-flex items-center gap-1 text-xs text-ink-soft/60">
                              {d.method === 'crypto' ? <Bitcoin className="w-3.5 h-3.5" /> : <Banknote className="w-3.5 h-3.5" />}
                              {d.method}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-ink-soft/50 hidden md:table-cell">{new Date(d.created_at).toLocaleDateString()}</td>
                          <td className="px-4 py-3 text-center">
                            <span className={`text-xs font-bold px-2 py-1 rounded border ${WITHDRAWAL_STATUS_COLORS[d.status] || 'bg-ink-soft/10 text-ink-soft/60 border-ink-soft/20'}`}>
                              {d.status}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right">
                            {d.status === 'pending' && (
                              <div className="flex items-center justify-end gap-2">
                                <button onClick={() => { setShowDepositReqModal(d); setDepositReqAction('approve'); }}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-bull border border-bull/30 px-3 py-1.5 rounded-lg hover:bg-bull/10 transition-colors">
                                  <Check className="w-3.5 h-3.5" /> Approve
                                </button>
                                <button onClick={() => { setShowDepositReqModal(d); setDepositReqAction('deny'); }}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-bear border border-bear/30 px-3 py-1.5 rounded-lg hover:bg-bear/10 transition-colors">
                                  <XCircle className="w-3.5 h-3.5" /> Deny
                                </button>
                              </div>
                            )}
                            {d.status === 'denied' && (
                              <div className="text-xs text-bear/70 max-w-xs truncate" title={d.denied_reason}>{d.denied_reason}</div>
                            )}
                            {d.status === 'completed' && (
                              <span className="text-xs text-accent font-bold">Credited</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Deposit request action modal */}
              {showDepositReqModal && depositReqAction && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                  <div className="absolute inset-0 bg-black/60" onClick={() => { setShowDepositReqModal(null); setDepositReqAction(null); setDepositReqDenyReason(''); }} />
                  <div className="relative bg-surface-2 rounded-xl border border-border p-6 w-full max-w-md space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-ink">
                        {depositReqAction === 'approve' ? 'Approve Deposit' : 'Deny Deposit'}
                      </h3>
                      <button onClick={() => { setShowDepositReqModal(null); setDepositReqAction(null); }}><X className="w-4 h-4 text-ink-soft/60" /></button>
                    </div>
                    <div className="bg-surface-3 rounded-lg p-3 space-y-1">
                      <div className="text-sm text-ink">Customer: <span className="font-bold">{showDepositReqModal.user_name}</span></div>
                      <div className="text-sm text-ink">Amount: <span className="font-bold">${showDepositReqModal.amount.toLocaleString()}</span></div>
                      <div className="text-xs text-ink-soft/60">Method: {showDepositReqModal.method}</div>
                    </div>
                    {depositReqAction === 'approve' ? (
                      <p className="text-sm text-ink-soft/60">Approving will credit <span className="font-bold text-bull">${showDepositReqModal.amount.toLocaleString()}</span> to {showDepositReqModal.user_name}'s cash balance.</p>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-ink-soft/70 mb-1">Reason for Denial</label>
                        <textarea value={depositReqDenyReason} onChange={e => setDepositReqDenyReason(e.target.value)}
                          placeholder="Explain why this deposit is being denied..."
                          rows={3}
                          className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink resize-none" />
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button onClick={() => { setShowDepositReqModal(null); setDepositReqAction(null); setDepositReqDenyReason(''); }}
                        className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">Cancel</button>
                      <button
                        onClick={() => {
                          if (depositReqAction === 'approve') approveDepositRequest(showDepositReqModal.id);
                          else denyDepositRequest(showDepositReqModal.id, depositReqDenyReason);
                        }}
                        disabled={depositReqProcessing || (depositReqAction === 'deny' && !depositReqDenyReason.trim())}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-semibold text-sm disabled:opacity-50 ${
                          depositReqAction === 'approve'
                            ? 'bg-bull text-white hover:shadow-lg'
                            : 'bg-bear text-white hover:shadow-lg'
                        }`}>
                        {depositReqProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                        {depositReqAction === 'approve' ? 'Confirm Approval' : 'Confirm Denial'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===== CRYPTO WALLETS ===== */}
          {view === 'crypto' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-ink">Crypto Wallet Management</h2>
                  <p className="text-sm text-ink-soft/60 mt-1">Manage cryptocurrency wallet addresses with approval workflow.</p>
                </div>
                <button onClick={() => { setEditingCryptoId(null); setCryptoForm({ coin: '', network: '', address: '', label: '', status: 'draft' }); setShowCryptoForm(true); }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg hover:shadow-gold-500/25 transition-all">
                  <Plus className="w-4 h-4" /> Add Wallet
                </button>
              </div>

              {showCryptoForm && (
                <form onSubmit={e => { e.preventDefault(); handleSaveCrypto(); }} className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">{editingCryptoId ? 'Edit Wallet' : 'New Crypto Wallet'}</h3>
                    <button type="button" onClick={() => setShowCryptoForm(false)}><X className="w-4 h-4 text-ink-soft/60" /></button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Coin</label>
                      <input type="text" required placeholder="Bitcoin, USDT, etc." value={cryptoForm.coin} onChange={e => setCryptoForm({ ...cryptoForm, coin: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Network</label>
                      <input type="text" required placeholder="ERC-20, TRC-20, BTC..." value={cryptoForm.network} onChange={e => setCryptoForm({ ...cryptoForm, network: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Label</label>
                      <input type="text" value={cryptoForm.label} onChange={e => setCryptoForm({ ...cryptoForm, label: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Wallet Address</label>
                      <input type="text" required value={cryptoForm.address} onChange={e => setCryptoForm({ ...cryptoForm, address: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-soft/70 mb-1">Status</label>
                      <select value={cryptoForm.status} onChange={e => setCryptoForm({ ...cryptoForm, status: e.target.value as ApprovalStatus })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink">
                        {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" disabled={cryptoSaving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg disabled:opacity-50">
                      {cryptoSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Coin</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Network</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Address</th>
                        <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                        <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cryptoLoading ? (
                        <tr><td colSpan={6} className="text-center py-8"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div></td></tr>
                      ) : cryptoWallets.length === 0 ? (
                        <tr><td colSpan={6} className="text-center py-8 text-sm text-ink-soft/50">No crypto wallets yet.</td></tr>
                      ) : cryptoWallets.map(c => (
                        <tr key={c.id} className="border-b border-border/50 hover:bg-surface-3/30">
                          <td className="px-5 py-3">
                            <div className="font-medium text-ink">{c.coin}</div>
                            <div className="text-xs text-ink-soft/40">{c.label}</div>
                          </td>
                          <td className="px-4 py-3 text-ink-soft/60 hidden sm:table-cell">{c.network}</td>
                          <td className="px-4 py-3 font-mono text-xs text-ink-soft/60 hidden md:table-cell max-w-xs truncate">{c.address}</td>
                          <td className="px-4 py-3 text-center">
                            <select value={c.status} onChange={e => handleCryptoStatusChange(c.id, e.target.value as ApprovalStatus)}
                              className={`text-xs font-bold px-2 py-1 rounded border ${STATUS_COLORS[c.status]} bg-transparent cursor-pointer`}>
                              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                            </select>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => startEditCrypto(c)} className="p-1.5 rounded-lg hover:bg-surface-3 text-ink-soft hover:text-ink"><Edit3 className="w-4 h-4" /></button>
                              <button onClick={() => handleDeleteCrypto(c.id)} className="p-1.5 rounded-lg hover:bg-surface-3 text-bear/70 hover:text-bear"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===== WITHDRAWALS ===== */}
          {view === 'withdrawals' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-ink">Withdrawal Management</h2>
                <p className="text-sm text-ink-soft/60 mt-1">Review and approve/deny customer withdrawal requests. All withdrawals require verification and approval.</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {['all', 'pending', 'approved', 'denied', 'completed'].map(f => (
                  <button key={f} onClick={() => setWithdrawalFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      withdrawalFilter === f ? 'bg-gold-500/15 text-gold-300' : 'text-ink-soft/60 hover:bg-surface-3'
                    }`}>
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                    {f !== 'all' && (
                      <span className="ml-1 text-ink-soft/40">({withdrawalRequests.filter(w => w.status === f).length})</span>
                    )}
                  </button>
                ))}
              </div>

              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Customer</th>
                        <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Amount</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Method</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Date</th>
                        <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                        <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {withdrawalsLoading ? (
                        <tr><td colSpan={6} className="text-center py-8"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div></td></tr>
                      ) : filteredWithdrawals.length === 0 ? (
                        <tr><td colSpan={6} className="text-center py-8 text-sm text-ink-soft/50">No withdrawal requests found.</td></tr>
                      ) :
                      filteredWithdrawals.map(w => {
                        const cust = customers.find(c => c.id === w.user_id);
                        return (
                          <tr key={w.id} className="border-b border-border/50 hover:bg-surface-3/30">
                            <td className="px-5 py-3">
                              <div className="font-medium text-ink">{cust ? `${cust.first_name} ${cust.last_name}` : 'Unknown'}</div>
                              <div className="text-xs text-ink-soft/40">{cust?.email}</div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-ink">
                              ${w.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 hidden sm:table-cell">
              <span className="inline-flex items-center gap-1 text-xs text-ink-soft/60">
                {w.method === 'crypto' ? <Bitcoin className="w-3.5 h-3.5" /> : <Banknote className="w-3.5 h-3.5" />}
                {w.method}
              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-ink-soft/50 hidden md:table-cell">{new Date(w.created_at).toLocaleDateString()}</td>
                            <td className="px-4 py-3 text-center">
                              <span className={`text-xs font-bold px-2 py-1 rounded border ${WITHDRAWAL_STATUS_COLORS[w.status]}`}>
                                {w.status}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right">
                              {w.status === 'pending' && (
                                <div className="flex items-center justify-end gap-2">
                                  <button onClick={() => { setShowWithdrawalModal(w); setWithdrawalAction('approve'); }}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-bull border border-bull/30 px-3 py-1.5 rounded-lg hover:bg-bull/10 transition-colors">
                                    <Check className="w-3.5 h-3.5" /> Approve
                                  </button>
                                  <button onClick={() => { setShowWithdrawalModal(w); setWithdrawalAction('deny'); }}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-bear border border-bear/30 px-3 py-1.5 rounded-lg hover:bg-bear/10 transition-colors">
                                    <XCircle className="w-3.5 h-3.5" /> Deny
                                  </button>
                                </div>
                              )}
                              {w.status === 'approved' && (
                                <button onClick={() => completeWithdrawal(w.id)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent border border-accent/30 px-3 py-1.5 rounded-lg hover:bg-accent/10 transition-colors">
                                  <Check className="w-3.5 h-3.5" /> Mark Completed
                                </button>
                              )}
                              {w.status === 'denied' && (
                                <div className="text-xs text-bear/70 max-w-xs truncate" title={w.denied_reason}>{w.denied_reason}</div>
                              )}
                              {w.status === 'completed' && (
                                <span className="text-xs text-accent font-bold">Completed</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Withdrawal action modal */}
              {showWithdrawalModal && withdrawalAction && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                  <div className="absolute inset-0 bg-black/60" onClick={() => { setShowWithdrawalModal(null); setWithdrawalAction(null); setWithdrawalCode(''); setWithdrawalDenyReason(''); }} />
                  <div className="relative bg-surface-2 rounded-xl border border-border p-6 w-full max-w-md space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-ink">
                        {withdrawalAction === 'approve' ? 'Approve Withdrawal' : 'Deny Withdrawal'}
                      </h3>
                      <button onClick={() => { setShowWithdrawalModal(null); setWithdrawalAction(null); }}><X className="w-4 h-4 text-ink-soft/60" /></button>
                    </div>
                    <div className="bg-surface-3 rounded-lg p-3 space-y-1">
                      <div className="text-sm text-ink">Amount: <span className="font-bold">${showWithdrawalModal.amount.toLocaleString()}</span></div>
                      <div className="text-xs text-ink-soft/60">Method: {showWithdrawalModal.method}</div>
                      <div className="text-xs text-ink-soft/60">Verification: {showWithdrawalModal.verified ? 'Verified' : 'Not verified'}</div>
                    </div>
                    {withdrawalAction === 'approve' ? (
                      <div>
                        <label className="block text-xs font-medium text-ink-soft/70 mb-1">Verification Code</label>
                        <input type="text" value={withdrawalCode} onChange={e => setWithdrawalCode(e.target.value)}
                          placeholder="Enter verification code..."
                          className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
                        <p className="text-xs text-ink-soft/40 mt-1">A withdrawal cannot be marked as successful without a valid verification code.</p>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-ink-soft/70 mb-1">Reason for Denial</label>
                        <textarea value={withdrawalDenyReason} onChange={e => setWithdrawalDenyReason(e.target.value)}
                          placeholder="Explain why this withdrawal is being denied..."
                          rows={3}
                          className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink resize-none" />
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button onClick={() => { setShowWithdrawalModal(null); setWithdrawalAction(null); setWithdrawalCode(''); setWithdrawalDenyReason(''); }}
                        className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">Cancel</button>
                      <button onClick={handleWithdrawalAction} disabled={withdrawalProcessing}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-semibold text-sm disabled:opacity-50 ${
                          withdrawalAction === 'approve'
                            ? 'bg-bull text-white hover:shadow-lg'
                            : 'bg-bear text-white hover:shadow-lg'
                        }`}>
                        {withdrawalProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                        {withdrawalAction === 'approve' ? 'Confirm Approval' : 'Confirm Denial'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===== ADMIN NOTIFICATIONS ===== */}
          {view === 'notifications' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-ink">Company Notifications</h2>
                  <p className="text-sm text-ink-soft/60 mt-1">Publish announcements to all customers. Only the company can write; customers can only read published notifications.</p>
                </div>
                <button onClick={() => { setEditingNotifId(null); setNotifForm({ title: '', body: '', image_url: '', published: false }); setShowNotifForm(true); }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg transition-all">
                  <Plus className="w-4 h-4" /> New Notification
                </button>
              </div>

              {showNotifForm && (
                <form onSubmit={e => { e.preventDefault(); handleSaveNotification(); }} className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">{editingNotifId ? 'Edit Notification' : 'New Notification'}</h3>
                    <button type="button" onClick={() => setShowNotifForm(false)}><X className="w-4 h-4 text-ink-soft/60" /></button>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">Title</label>
                    <input type="text" required value={notifForm.title} onChange={e => setNotifForm({ ...notifForm, title: e.target.value })}
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">Body</label>
                    <textarea required value={notifForm.body} onChange={e => setNotifForm({ ...notifForm, body: e.target.value })}
                      rows={4}
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink resize-none" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">Image URL (optional)</label>
                    <input type="text" value={notifForm.image_url} onChange={e => setNotifForm({ ...notifForm, image_url: e.target.value })}
                      placeholder="https://..."
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                    {notifForm.image_url && (
                      <div className="mt-2 rounded-lg overflow-hidden border border-border max-w-xs">
                        <img src={notifForm.image_url} alt="Preview" className="w-full h-auto" />
                      </div>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={notifForm.published} onChange={e => setNotifForm({ ...notifForm, published: e.target.checked })}
                      className="w-4 h-4 accent-gold-500" />
                    Publish immediately (customers will see this)
                  </label>
                  <div className="flex justify-end">
                    <button type="submit" disabled={notifSaving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg disabled:opacity-50">
                      {notifSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3">
                {notificationsLoading ? (
                  <div className="flex justify-center py-12"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
                ) : adminNotifications.length === 0 ? (
                  <div className="px-5 py-12 text-center"><p className="text-sm text-ink-soft/50">No notifications yet.</p></div>
                ) :
                adminNotifications.map(n => (
                  <div key={n.id} className="bg-surface-2 rounded-xl border border-border p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-2">
                          <h3 className="text-sm font-bold text-ink">{n.title}</h3>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                            n.published ? 'bg-bull/10 text-bull border-bull/30' : 'bg-ink-soft/10 text-ink-soft/60 border-ink-soft/20'
                          }`}>
                            {n.published ? 'PUBLISHED' : 'DRAFT'}
                          </span>
                        </div>
                        <p className="text-sm text-ink-soft/70 leading-relaxed">{n.body}</p>
                        {n.image_url && (
                          <div className="mt-3 rounded-lg overflow-hidden border border-border max-w-sm">
                            <img src={n.image_url} alt={n.title} className="w-full h-auto" />
                          </div>
                        )}
                        <div className="text-xs text-ink-soft/40 mt-2">{new Date(n.created_at).toLocaleString()}</div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button onClick={() => handleToggleNotifPublish(n.id)}
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors ${
                            n.published ? 'text-ink-soft/60 border-border hover:bg-surface-3' : 'text-bull border-bull/30 hover:bg-bull/10'
                          }`}>
                          {n.published ? <><EyeOff className="w-3.5 h-3.5" /> Unpublish</> : <><Eye className="w-3.5 h-3.5" /> Publish</>}
                        </button>
                        <button onClick={() => startEditNotif(n)} className="p-1.5 rounded-lg hover:bg-surface-3 text-ink-soft hover:text-ink"><Edit3 className="w-4 h-4" /></button>
                        <button onClick={() => handleDeleteNotif(n.id)} className="p-1.5 rounded-lg hover:bg-surface-3 text-bear/70 hover:text-bear"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ===== ADMIN SETTINGS ===== */}
          {view === 'settings' && (
            <div className="space-y-6 max-w-2xl">
              <div>
                <h2 className="text-xl font-semibold text-ink">Company Settings</h2>
                <p className="text-sm text-ink-soft/60 mt-1">Configure support contact details shown to customers when their account is locked.</p>
              </div>

              <div className="bg-surface-2 rounded-xl border border-border p-5 space-y-5">
                <div className="flex items-center gap-2 pb-3 border-b border-border">
                  <MessageCircle className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">WhatsApp Support</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">WhatsApp Number</label>
                    <input type="text" value={settingsForm.whatsapp_number} onChange={e => setSettingsForm({ ...settingsForm, whatsapp_number: e.target.value })}
                      placeholder="+1 234 567 8900"
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">Display Name</label>
                    <input type="text" value={settingsForm.whatsapp_display_name} onChange={e => setSettingsForm({ ...settingsForm, whatsapp_display_name: e.target.value })}
                      placeholder="SheTrade Support"
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                  </div>
                </div>
              </div>

              <div className="bg-surface-2 rounded-xl border border-border p-5 space-y-5">
                <div className="flex items-center gap-2 pb-3 border-b border-border">
                  <Send className="w-4 h-4 text-gold-300" />
                  <h3 className="text-sm font-bold text-ink">Telegram Support</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">Telegram Username</label>
                    <input type="text" value={settingsForm.telegram_username} onChange={e => setSettingsForm({ ...settingsForm, telegram_username: e.target.value })}
                      placeholder="@SheTradeSupport"
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-soft/70 mb-1">Display Name</label>
                    <input type="text" value={settingsForm.telegram_display_name} onChange={e => setSettingsForm({ ...settingsForm, telegram_display_name: e.target.value })}
                      placeholder="SheTrade Official"
                      className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button onClick={handleSaveSettings} disabled={settingsSaving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg hover:shadow-gold-500/25 disabled:opacity-50">
                  {settingsSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Settings
                </button>
              </div>
            </div>
          )}

          {/* ===== REPORTS ===== */}
          {view === 'reports' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-ink">Reports</h2>
                <p className="text-sm text-ink-soft/60 mt-1">Summary of platform activity and financial overview.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {[
                  { label: 'Total Customer Balance', value: `${customers.reduce((s, c) => s + (c.cash_balance ?? 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, icon: Wallet, color: 'text-gold-300' },
                  { label: 'Pending Withdrawals', value: `${withdrawalRequests.filter(w => w.status === 'pending').reduce((s, w) => s + w.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, icon: ArrowUpCircle, color: 'text-gold-300' },
                  { label: 'Approved Withdrawals', value: `${withdrawalRequests.filter(w => w.status === 'approved' || w.status === 'completed').reduce((s, w) => s + w.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, icon: Check, color: 'text-bull' },
                  { label: 'Locked Accounts', value: customers.filter(c => c.account_locked).length.toString(), icon: Lock, color: 'text-bear' },
                ].map(r => (
                  <div key={r.label} className="bg-surface-2 rounded-xl border border-border p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-2 sm:mb-3">
                      <r.icon className={`w-4 h-4 sm:w-5 sm:h-5 ${r.color}`} />
                      <span className="text-xs sm:text-sm font-medium text-ink-soft/50">{r.label}</span>
                    </div>
                    <div className={`text-lg sm:text-xl font-bold ${r.color}`}>{r.value}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-surface-2 rounded-xl border border-border p-5">
                  <h3 className="text-sm font-bold text-ink mb-4">Withdrawal Status Breakdown</h3>
                  <div className="space-y-3">
                    {['pending', 'approved', 'denied', 'completed'].map(s => {
                      const count = withdrawalRequests.filter(w => w.status === s).length;
                      const pct = withdrawalRequests.length > 0 ? (count / withdrawalRequests.length) * 100 : 0;
                      return (
                        <div key={s}>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-ink-soft/60 capitalize">{s}</span>
                            <span className="text-ink font-bold">{count} ({pct.toFixed(0)}%)</span>
                          </div>
                          <div className="h-2 rounded-full bg-surface-3 overflow-hidden">
                            <div className={`h-full rounded-full ${WITHDRAWAL_STATUS_COLORS[s].split(' ')[0]}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-surface-2 rounded-xl border border-border p-5">
                  <h3 className="text-sm font-bold text-ink mb-4">Deposit Account Status</h3>
                  <div className="space-y-3">
                    {STATUS_OPTIONS.map(s => {
                      const count = depositAccounts.filter(d => d.status === s).length;
                      const pct = depositAccounts.length > 0 ? (count / depositAccounts.length) * 100 : 0;
                      return (
                        <div key={s}>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-ink-soft/60 capitalize">{s}</span>
                            <span className="text-ink font-bold">{count} ({pct.toFixed(0)}%)</span>
                          </div>
                          <div className="h-2 rounded-full bg-surface-3 overflow-hidden">
                            <div className={`h-full rounded-full ${STATUS_COLORS[s].split(' ')[0]}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===== ACTIVITY LOGS ===== */}
          {view === 'activity' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-ink">Activity / Audit Logs</h2>
                <p className="text-sm text-ink-soft/60 mt-1">Complete audit trail of all company actions.</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {['all', 'balance_adjustment', 'account_lock', 'withdrawal_lock', 'withdrawal_approve', 'deposit_account_status', 'notification_published', 'settings_update'].map(f => (
                  <button key={f} onClick={() => setActivityFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      activityFilter === f ? 'bg-gold-500/15 text-gold-300' : 'text-ink-soft/60 hover:bg-surface-3'
                    }`}>
                    {f === 'all' ? 'All' : f.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}
                  </button>
                ))}
              </div>

              <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Action</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Target</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Details</th>
                        <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">IP</th>
                        <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activityLoading ? (
                        <tr><td colSpan={5} className="text-center py-8"><div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full mx-auto"></div></td></tr>
                      ) : activityLogs.filter(l => activityFilter === 'all' || l.action === activityFilter).length === 0 ? (
                        <tr><td colSpan={5} className="text-center py-8 text-sm text-ink-soft/50">No activity logs found.</td></tr>
                      ) :
                      activityLogs.filter(l => activityFilter === 'all' || l.action === activityFilter).map(log => {
                        const cust = customers.find(c => c.id === log.target_user_id);
                        return (
                          <tr key={log.id} className="border-b border-border/50 hover:bg-surface-3/30">
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2">
                                <Activity className="w-3.5 h-3.5 text-gold-300" />
                                <span className="text-xs font-medium text-ink">{log.action.replace(/_/g, ' ')}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-ink-soft/60 hidden sm:table-cell">
                              {cust ? `${cust.first_name} ${cust.last_name}` : '—'}
                            </td>
                            <td className="px-4 py-3 text-xs text-ink-soft/50 hidden md:table-cell">
                              {Object.entries(log.details).slice(0, 3).map(([k, v]) => (
                                <span key={k} className="mr-2">{k}: {String(v).slice(0, 30)}</span>
                              ))}
                            </td>
                            <td className="px-4 py-3 text-xs text-ink-soft/40 font-mono hidden lg:table-cell">{log.ip_address}</td>
                            <td className="px-5 py-3 text-xs text-ink-soft/50">{new Date(log.created_at).toLocaleString()}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===== USERS (existing) ===== */}
          {view === 'users' && !selectedUserId && (
            <div className="space-y-4">
              <div className="relative max-w-md">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
                <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, username, or email..."
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface-2 text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
              </div>
              {loading ? (
                <div className="flex justify-center py-12"><div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
              ) : filteredUsers.length === 0 ? (
                <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
                  <Users className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
                  <p className="text-sm text-ink-soft/50">No users found.</p>
                </div>
              ) : (
                <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Name</th>
                          <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Email</th>
                          <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Country</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Balance</th>
                          <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden lg:table-cell">Positions</th>
                          <th className="px-5 py-3"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredUsers.map(u => (
                          <tr key={u.id} onClick={() => loadUserDetail(u.id)} className="border-b border-border/50 hover:bg-surface-3/30 cursor-pointer">
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs">
                                  {(u.username || u.first_name || 'U').charAt(0).toUpperCase()}
                                </div>
                                <div>
                                  <div className="font-medium text-ink flex items-center gap-2">
                                    {u.first_name} {u.last_name}
                                    {u.is_admin && <span className="text-[10px] px-1.5 py-0.5 rounded bg-gold-500/20 text-gold-300 font-bold">COMPANY</span>}
                                  </div>
                                  <div className="text-xs text-ink-soft/40 sm:hidden">{u.email}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-ink-soft/60 hidden sm:table-cell">{u.email}</td>
                            <td className="px-4 py-3 text-ink-soft/60 hidden md:table-cell">{u.country || '—'}</td>
                            <td className="px-4 py-3 text-right font-mono text-ink-soft/60 hidden lg:table-cell">
                              ${(u.cash_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-right text-ink-soft/60 hidden lg:table-cell">{u.open_positions ?? 0}</td>
                            <td className="px-5 py-3 text-right"><ChevronRight className="w-4 h-4 text-ink-soft/30" /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {view === 'users' && selectedUserId && (
            <div className="space-y-6">
              <button onClick={() => { setSelectedUserId(null); setUserDetail(null); setEditing(false); }}
                className="inline-flex items-center gap-1 text-sm font-medium text-ink-soft/60 hover:text-ink">
                <ArrowLeft className="w-4 h-4" /> Back to users
              </button>
              {detailLoading ? (
                <div className="flex justify-center py-12"><div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
              ) : userDetail && (
                <>
                  <div className="bg-surface-2 rounded-xl border border-border p-5">
                    <div className="flex items-start justify-between mb-6">
                      <div className="flex items-center gap-4">
                        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xl">
                          {(userDetail.username || userDetail.first_name || 'U').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="text-lg font-bold text-ink flex items-center gap-2">
                            {userDetail.first_name} {userDetail.last_name}
                            {userDetail.is_admin && <span className="text-[10px] px-1.5 py-0.5 rounded bg-gold-500/20 text-gold-300 font-bold">COMPANY</span>}
                          </div>
                          <div className="text-sm text-ink-soft/50">{userDetail.email}</div>
                          <div className="text-xs text-ink-soft/40 mt-1">Joined {new Date(userDetail.created_at).toLocaleDateString()}</div>
                        </div>
                      </div>
                      {!editing && (
                        <button onClick={() => setEditing(true)} className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 border border-gold-500/30 px-3 py-2 rounded-lg hover:bg-gold-500/10 transition-colors">
                          <Save className="w-3.5 h-3.5" /> Edit Profile
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                      {[
                        { icon: Wallet, label: 'Cash Balance', value: `$${(userDetail.cash_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                        { icon: TrendingUp, label: 'Starting Balance', value: `$${(userDetail.starting_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                        { icon: BarChart3, label: 'Open Positions', value: (userDetail.open_positions ?? 0).toString() },
                        { icon: History, label: 'Total Positions', value: (userDetail.total_positions ?? 0).toString() },
                      ].map(s => (
                        <div key={s.label} className="bg-surface-3 rounded-lg p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <s.icon className="w-3.5 h-3.5 text-gold-300" />
                            <span className="text-[10px] font-medium text-ink-soft/50 uppercase tracking-wider">{s.label}</span>
                          </div>
                          <div className="text-sm font-bold text-ink">{s.value}</div>
                        </div>
                      ))}
                    </div>
                    {editing ? (
                      <form onSubmit={handleSaveProfile} className="space-y-4">
                        <div className="grid sm:grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">First Name</label>
                            <input type="text" value={editForm.first_name} onChange={e => setEditForm({ ...editForm, first_name: e.target.value })} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Last Name</label>
                            <input type="text" value={editForm.last_name} onChange={e => setEditForm({ ...editForm, last_name: e.target.value })} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Username</label>
                          <input type="text" value={editForm.username} onChange={e => setEditForm({ ...editForm, username: e.target.value })} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Phone</label>
                          <input type="tel" value={editForm.phone} onChange={e => setEditForm({ ...editForm, phone: e.target.value })} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Country</label>
                          <input type="text" value={editForm.country} onChange={e => setEditForm({ ...editForm, country: e.target.value })} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                        </div>
                        <div className="flex items-center gap-3 pt-2">
                          <button type="submit" disabled={savingProfile} className="inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-4 py-2 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60">
                            {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Changes
                          </button>
                          <button type="button" onClick={() => setEditing(false)} className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <div className="grid sm:grid-cols-2 gap-4">
                        {[
                          { label: 'Username', value: userDetail.username || '—' },
                          { label: 'Phone', value: userDetail.phone || '—' },
                          { label: 'Country', value: userDetail.country || '—' },
                          { label: 'Referral Code', value: userDetail.referral_code || '—' },
                        ].map(f => (
                          <div key={f.label}>
                            <div className="text-xs font-semibold text-ink-soft/50 uppercase tracking-wider mb-1">{f.label}</div>
                            <div className="text-sm text-ink">{f.value}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="mt-6 pt-5 border-t border-border">
                      <button onClick={() => { setView('messages'); loadConversation(selectedUserId); }} className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 border border-gold-500/30 px-4 py-2 rounded-lg hover:bg-gold-500/10 transition-colors">
                        <Mail className="w-4 h-4" /> View Conversation
                      </button>
                    </div>
                  </div>
                  <div className="bg-surface-2 rounded-xl border border-border overflow-hidden">
                    <div className="px-5 py-4 border-b border-border">
                      <h3 className="text-sm font-bold text-ink">Account Activity ({userPositions.length})</h3>
                    </div>
                    {userPositions.length === 0 ? (
                      <div className="px-5 py-8 text-center">
                        <History className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" />
                        <p className="text-sm text-ink-soft/50">No trading activity.</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border">
                              <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Symbol</th>
                              <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Side</th>
                              <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Size</th>
                              <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Entry</th>
                              <th className="text-left px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Status</th>
                              <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Date</th>
                              <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {userPositions.map(p => (
                              <tr key={p.id} className="border-b border-border/50">
                                <td className="px-5 py-3 font-bold text-ink">{p.symbol}</td>
                                <td className="px-4 py-3">
                                  <span className={`text-xs font-bold px-2 py-1 rounded ${p.side === 'long' ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear'}`}>{p.side.toUpperCase()}</span>
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{p.size.toLocaleString()}</td>
                                <td className="px-4 py-3 text-right font-mono text-ink-soft/70">{formatPrice(p.symbol, p.entry_price)}</td>
                                <td className="px-4 py-3">
                                  <select value={p.status} onChange={e => handlePositionStatus(p.id, e.target.value)}
                                    className="text-xs rounded border border-border bg-surface px-2 py-1 text-ink">
                                    <option value="open">open</option>
                                    <option value="closed">closed</option>
                                    <option value="cancelled">cancelled</option>
                                  </select>
                                </td>
                                <td className="px-5 py-3 text-xs text-ink-soft/50 hidden sm:table-cell">{new Date(p.created_at).toLocaleDateString()}</td>
                                <td className="px-5 py-3 text-right">
                                  <button onClick={() => handleDeletePosition(p.id)} className="p-1.5 rounded-lg text-bear/70 hover:text-bear hover:bg-bear/10" title="Delete position">
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ===== MESSAGES (existing) ===== */}
          {view === 'messages' && (
            <div className="flex gap-4 h-[calc(100vh-280px)] min-h-[400px]">
              <div className={`${selectedConvUserId ? 'hidden lg:flex' : 'flex'} flex-col w-full lg:w-80 shrink-0 bg-surface-2 rounded-xl border border-border overflow-hidden`}>
                <div className="px-4 py-3 border-b border-border space-y-2">
                  <h3 className="text-sm font-bold text-ink">Conversations</h3>
                  <select
                    value=""
                    onChange={e => { if (e.target.value) loadConversation(e.target.value); }}
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-ink"
                    aria-label="Start conversation with user"
                  >
                    <option value="">Start a new conversation…</option>
                    {users.filter(candidate => candidate.id !== user?.id).map(candidate => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.first_name || candidate.last_name ? `${candidate.first_name} ${candidate.last_name}`.trim() : candidate.email || candidate.id}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1 overflow-y-auto">
                  {convLoading ? (
                    <div className="flex justify-center py-8"><div className="animate-spin w-6 h-6 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
                  ) : conversations.length === 0 ? (
                    <div className="p-4 text-center"><Mail className="w-8 h-8 text-ink-soft/20 mx-auto mb-2" /><p className="text-sm text-ink-soft/50">No conversations yet.</p></div>
                  ) : (
                    conversations.map(c => (
                      <button key={c.user_id} onClick={() => loadConversation(c.user_id)}
                        className={`flex items-start gap-3 w-full p-3 border-b border-border/50 hover:bg-surface-3/30 transition-colors text-left ${selectedConvUserId === c.user_id ? 'bg-surface-3/50' : ''}`}>
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs shrink-0">
                          {(c.username || c.first_name || 'U').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-ink truncate">{c.first_name} {c.last_name}</span>
                            {c.unread_count > 0 && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-bear text-white flex-shrink-0 ml-2">{c.unread_count}</span>}
                          </div>
                          <div className="text-xs text-ink-soft/50 truncate mt-0.5">{c.last_body}</div>
                          <div className="text-[10px] text-ink-soft/30 mt-1">{new Date(c.last_at).toLocaleString()}</div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
              {selectedConvUserId ? (
                <div className="flex-1 flex flex-col bg-surface-2 rounded-xl border border-border overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                    <div className="flex items-center gap-3">
                      <button onClick={() => setSelectedConvUserId(null)} className="lg:hidden text-ink-soft/40 hover:text-ink"><X className="w-5 h-5" /></button>
                      {(() => {
                        const c = conversations.find(c => c.user_id === selectedConvUserId);
                        const usr = users.find(u => u.id === selectedConvUserId);
                        const name = c ? `${c.first_name} ${c.last_name}` : usr ? `${usr.first_name} ${usr.last_name}` : 'User';
                        return (
                          <>
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs">{name.charAt(0).toUpperCase()}</div>
                            <div>
                              <div className="text-sm font-bold text-ink">{name}</div>
                              <div className="text-xs text-ink-soft/50">{usr?.email || c?.username || ''}</div>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                    <button onClick={() => { setView('users'); loadUserDetail(selectedConvUserId); }} className="inline-flex items-center gap-1 text-xs font-medium text-gold-300 hover:text-gold-200">
                      <UserCircle className="w-4 h-4" /> View Profile
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {convMsgLoading ? (
                      <div className="flex justify-center py-8"><div className="animate-spin w-6 h-6 border-2 border-gold-300 border-t-transparent rounded-full"></div></div>
                    ) : convMessages.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-full text-center">
                        <MessageSquare className="w-10 h-10 text-ink-soft/20 mb-3" />
                        <p className="text-sm text-ink-soft/50">No messages in this conversation yet.</p>
                        <p className="text-xs text-ink-soft/40 mt-1">Send a message below to start the conversation.</p>
                      </div>
                    ) : (
                      convMessages.map(m => (
                        <div key={m.id} className={`flex ${m.from_admin ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[75%] rounded-xl px-4 py-2.5 ${m.from_admin ? 'bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950' : 'bg-surface-3 text-ink border border-border'}`}>
                            <div className="text-xs font-bold mb-1 opacity-70">{m.from_admin ? 'Company' : 'User'}</div>
                            <div className="text-sm leading-relaxed">{m.body}</div>
                            <div className={`text-[10px] mt-1 ${m.from_admin ? 'text-navy-950/50' : 'text-ink-soft/40'}`}>{new Date(m.created_at).toLocaleString()}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleSendReply} className="p-3 border-t border-border flex items-center gap-2">
                    <input type="text" value={replyText} onChange={e => setReplyText(e.target.value)} placeholder="Type your reply..."
                      className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all" />
                    <button type="submit" disabled={sendingReply || !replyText.trim()} className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60">
                      {sendingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="hidden lg:flex flex-1 items-center justify-center bg-surface-2 rounded-xl border border-border">
                  <div className="text-center"><Mail className="w-12 h-12 text-ink-soft/20 mx-auto mb-3" /><p className="text-sm text-ink-soft/50">Select a conversation to view messages.</p></div>
                </div>
              )}
            </div>
          )}

          {/* ===== PORTFOLIO (existing) ===== */}
          {view === 'portfolio' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-ink">Portfolio Overrides</h2>
                <p className="text-sm text-ink-soft/60 mt-1">Control a user's displayed balances, equity, and P/L.</p>
              </div>
              <div className="bg-surface-2 rounded-xl border border-border p-4">
                <label className="block text-xs font-medium text-ink-soft/70 mb-2">Select User</label>
                <select value={overrideUserId ?? ''} onChange={e => { setOverrideUserId(e.target.value); if (e.target.value) loadPortfolioOverrides(e.target.value); }} className="flex-1 bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink">
                  <option value="">Choose a user…</option>
                  {users.map(u => <option key={u.id} value={u.id}>{u.email} ({[u.first_name, u.last_name].filter(Boolean).join(' ') || 'No name'})</option>)}
                </select>
              </div>
              {overrideUserId && (
                <form onSubmit={handleSaveOverrides} className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
                  {overrideLoading ? (
                    <div className="flex items-center gap-2 text-sm text-ink-soft/60"><Loader2 className="w-4 h-4 animate-spin" /> Loading overrides…</div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3 pb-3 border-b border-border">
                        <input id="override-active" type="checkbox" checked={overrideForm.active} onChange={e => setOverrideForm({ ...overrideForm, active: e.target.checked })} className="w-4 h-4 accent-gold-500" />
                        <label htmlFor="override-active" className="text-sm font-medium text-ink">Override active</label>
                        <span className="text-xs text-ink-soft/50">When on, company values replace computed values on the user's dashboard. Top Total Balance is controlled independently.</span>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        {[
                          { key: 'totalBalance', label: 'Top Total Balance (USD)', icon: DollarSign },
                          { key: 'cash', label: 'Cash Balance', icon: DollarSign },
                          { key: 'starting', label: 'Starting Balance', icon: Wallet },
                          { key: 'trading', label: 'Trading Balance', icon: BarChart3 },
                          { key: 'equity', label: 'Equity Override', icon: LineChart },
                          { key: 'pnl', label: 'P/L Override', icon: Activity },
                          { key: 'portfolioValue', label: 'Portfolio Value', icon: PieChart },
                          { key: 'pendingBalance', label: 'Pending Balance', icon: History },
                          { key: 'totalDeposits', label: 'Total Deposits', icon: ArrowDownCircle },
                          { key: 'totalWithdrawals', label: 'Total Withdrawals', icon: ArrowUpCircle },
                          { key: 'totalProfit', label: 'Total Profit', icon: TrendingUp },
                        ].map(f => (
                          <div key={f.key}>
                            <label className="block text-xs font-medium text-ink-soft/70 mb-1">{f.label}</label>
                            <input type="number" step="any" value={overrideForm[f.key as keyof typeof overrideForm] as string} onChange={e => setOverrideForm({ ...overrideForm, [f.key]: e.target.value })} placeholder="—" className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-end">
                        <button type="submit" disabled={overrideSaving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 text-ink font-semibold text-sm hover:bg-gold-400 disabled:opacity-50">
                          {overrideSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Overrides
                        </button>
                      </div>
                    </>
                  )}
                </form>
              )}
            </div>
          )}
          {view === 'operations' && <AdminOperationsTab users={users} notify={notify} rpc={rpcWithRetry} />}

          {/* ===== MAMBA ROBOT ===== */}
          {view === 'mamba' && <MambaAdminTab notify={notify} />}

          {/* ===== CLIENT CODES ===== */}
          {view === 'client-codes' && <ClientCodesTab notify={notify} users={users} />}

          {/* ===== MARKETS (existing) ===== */}
          {view === 'markets' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-semibold text-ink">Market Instruments</h2>
                  <p className="text-sm text-ink-soft/60 mt-1">Manage trading instruments, visibility, and price overrides.</p>
                </div>
                <button onClick={startAddInstrument} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 text-ink font-semibold text-sm hover:bg-gold-400"><Plus className="w-4 h-4" /> Add Instrument</button>
              </div>
              {showInstrumentForm && (
                <form onSubmit={handleSaveInstrument} className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">{editingInstrument ? 'Edit Instrument' : 'New Instrument'}</h3>
                    <button type="button" onClick={() => { setShowInstrumentForm(false); setEditingInstrument(null); }}><X className="w-4 h-4 text-ink-soft/60" /></button>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Symbol</label><input type="text" required disabled={!!editingInstrument} value={instrumentForm.symbol} onChange={e => setInstrumentForm({ ...instrumentForm, symbol: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono disabled:opacity-50" /></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Name</label><input type="text" required value={instrumentForm.name} onChange={e => setInstrumentForm({ ...instrumentForm, name: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" /></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Category</label><select value={instrumentForm.category} onChange={e => setInstrumentForm({ ...instrumentForm, category: e.target.value as InstrumentCategory })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink">{INSTRUMENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Base Price</label><input type="number" step="any" required value={instrumentForm.basePrice} onChange={e => setInstrumentForm({ ...instrumentForm, basePrice: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" /></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Pip Size</label><input type="number" step="any" required value={instrumentForm.pipSize} onChange={e => setInstrumentForm({ ...instrumentForm, pipSize: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" /></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Volatility</label><input type="number" step="any" required value={instrumentForm.volatility} onChange={e => setInstrumentForm({ ...instrumentForm, volatility: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" /></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Sort Order</label><input type="number" value={instrumentForm.sortOrder} onChange={e => setInstrumentForm({ ...instrumentForm, sortOrder: e.target.value })} className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" /></div>
                    <div><label className="block text-xs font-medium text-ink-soft/70 mb-1">Company Price (override)</label><input type="number" step="any" value={instrumentForm.adminPrice} onChange={e => setInstrumentForm({ ...instrumentForm, adminPrice: e.target.value })} placeholder="—" className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" /></div>
                    <div className="flex items-end gap-4">
                      <label className="flex items-center gap-2 text-xs font-medium text-ink-soft/70"><input type="checkbox" checked={instrumentForm.isVisible} onChange={e => setInstrumentForm({ ...instrumentForm, isVisible: e.target.checked })} className="w-4 h-4 accent-gold-500" />Visible</label>
                      <label className="flex items-center gap-2 text-xs font-medium text-ink-soft/70"><input type="checkbox" checked={instrumentForm.priceOverrideActive} onChange={e => setInstrumentForm({ ...instrumentForm, priceOverrideActive: e.target.checked })} className="w-4 h-4 accent-gold-500" />Price Override</label>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" disabled={instrumentSaving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 text-ink font-semibold text-sm hover:bg-gold-400 disabled:opacity-50">
                      {instrumentSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Instrument
                    </button>
                  </div>
                </form>
              )}
              {instrumentsLoading ? (
                <div className="flex items-center gap-2 text-sm text-ink-soft/60 py-8"><Loader2 className="w-4 h-4 animate-spin" /> Loading instruments…</div>
              ) : (
                <div className="overflow-x-auto bg-surface-2 rounded-xl border border-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-ink-soft/60">
                        <th className="px-4 py-3 font-medium">Symbol</th><th className="px-4 py-3 font-medium">Name</th><th className="px-4 py-3 font-medium">Category</th>
                        <th className="px-4 py-3 font-medium text-right">Base Price</th><th className="px-4 py-3 font-medium text-right">Volatility</th>
                        <th className="px-4 py-3 font-medium text-center">Visible</th><th className="px-4 py-3 font-medium text-center">Price Override</th><th className="px-4 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {instruments.map(inst => (
                        <tr key={inst.id} className="border-b border-border/50 hover:bg-surface-3/50">
                          <td className="px-4 py-3 font-mono font-semibold text-ink">{inst.symbol}</td>
                          <td className="px-4 py-3 text-ink-soft">{inst.name}</td>
                          <td className="px-4 py-3 text-ink-soft">{inst.category}</td>
                          <td className="px-4 py-3 text-right font-mono text-ink">{formatPrice(inst.symbol, Number(inst.base_price))}</td>
                          <td className="px-4 py-3 text-right font-mono text-ink-soft">{Number(inst.volatility).toFixed(4)}</td>
                          <td className="px-4 py-3 text-center">{inst.is_visible ? <Eye className="w-4 h-4 text-bull mx-auto" /> : <EyeOff className="w-4 h-4 text-ink-soft/40 mx-auto" />}</td>
                          <td className="px-4 py-3 text-center">{inst.price_override_active && inst.admin_price != null ? <span className="text-xs font-mono text-gold-300">${formatPrice(inst.symbol, Number(inst.admin_price))}</span> : <span className="text-xs text-ink-soft/40">—</span>}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => startEditInstrument(inst)} className="p-1.5 rounded-lg hover:bg-surface-3 text-ink-soft hover:text-ink"><Edit3 className="w-4 h-4" /></button>
                              <button onClick={() => handleDeleteInstrument(inst.symbol)} className="p-1.5 rounded-lg hover:bg-surface-3 text-bear/70 hover:text-bear"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {view === 'live-chart' && <AdminLiveChartTab notify={notify} rpc={rpcWithRetry} />}
        </div>
      </div>

      {/* ===== MODALS ===== */}

      {/* Adjust Metric Modal */}
      {showBalanceModal && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowBalanceModal(false)} />
          <div className="relative bg-surface-2 rounded-xl border border-border p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">Adjust Metric - {selectedCustomer.first_name} {selectedCustomer.last_name}</h3>
              <button onClick={() => setShowBalanceModal(false)}><X className="w-4 h-4 text-ink-soft/60" /></button>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft/70 mb-1">Target Metric</label>
              <select
                value={adjustForm.metric}
                onChange={e => setAdjustForm({ ...adjustForm, metric: e.target.value as 'balance' | 'pnl' })}
                className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink"
              >
                <option value="balance">Account Balance</option>
                <option value="pnl">Profit/Loss (P&L)</option>
              </select>
            </div>

            <div className="bg-surface-3 rounded-lg p-3">
              <div className="text-xs text-ink-soft/50">Current {adjustForm.metric === 'balance' ? 'Balance' : 'P&L'}</div>
              <div className="text-lg font-bold text-ink">
                ${adjustForm.metric === 'balance'
                  ? (selectedCustomer.cash_balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                  : (selectedCustomer.admin_pnl_override ?? selectedCustomer.total_profit ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                }
              </div>
            </div>

            <div className="flex gap-2">
              <button onClick={() => setAdjustForm({ ...adjustForm, operation: 'increase' })}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${adjustForm.operation === 'increase' ? 'bg-bull/15 text-bull border border-bull/30' : 'bg-surface-3 text-ink-soft/60 border border-border'}`}>
                <ArrowDownCircle className="w-4 h-4 inline mr-1" /> Increase
              </button>
              <button onClick={() => setAdjustForm({ ...adjustForm, operation: 'decrease' })}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${adjustForm.operation === 'decrease' ? 'bg-bear/15 text-bear border border-bear/30' : 'bg-surface-3 text-ink-soft/60 border border-border'}`}>
                <ArrowUpCircle className="w-4 h-4 inline mr-1" /> Decrease
              </button>
              <button onClick={() => setAdjustForm({ ...adjustForm, operation: 'set' })}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${adjustForm.operation === 'set' ? 'bg-gold-500/15 text-gold-300 border border-gold-500/30' : 'bg-surface-3 text-ink-soft/60 border border-border'}`}>
                <Edit3 className="w-4 h-4 inline mr-1" /> Set
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft/70 mb-1">Amount (USD)</label>
              <input type="number" step="any" min={adjustForm.metric === 'pnl' && adjustForm.operation === 'set' ? undefined : 0} value={adjustForm.amount} onChange={e => setAdjustForm({ ...adjustForm, amount: e.target.value })}
                placeholder="0.00"
                className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft/70 mb-1">Description <span className="text-bear">*</span></label>
              <textarea value={adjustForm.description} onChange={e => setAdjustForm({ ...adjustForm, description: e.target.value })}
                placeholder="Reason for adjustment (required)..."
                rows={2}
                className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink resize-none" />
            </div>

            <div className="flex justify-end gap-2">
              <button onClick={() => setShowBalanceModal(false)} className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">Cancel</button>
              <button onClick={handleBalanceAdjust} disabled={balanceSaving || !adjustForm.amount || !adjustForm.description.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg disabled:opacity-50">
                {balanceSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Position Action Description Modal */}
      {positionActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setPositionActionModal(null)} />
          <div className="relative bg-surface-2 rounded-xl border border-border p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">
                {positionActionModal.action === 'status' ? 'Update Position Status' : 'Delete Position'}
              </h3>
              <button onClick={() => setPositionActionModal(null)}><X className="w-4 h-4 text-ink-soft/60" /></button>
            </div>

            <p className="text-sm text-ink-soft/70">
              Please provide a reason for {positionActionModal.action === 'status' ? `changing status to ${positionActionModal.status}` : 'deleting this position'}. The customer will be notified.
            </p>

            <div>
              <label className="block text-xs font-medium text-ink-soft/70 mb-1">Description <span className="text-bear">*</span></label>
              <textarea value={positionActionDescription} onChange={e => setPositionActionDescription(e.target.value)}
                placeholder="Reason for this action (required)..."
                rows={3}
                autoFocus
                className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink resize-none" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPositionActionModal(null)} className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">Cancel</button>
              <button onClick={handleConfirmPositionAction} disabled={!positionActionDescription.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg disabled:opacity-50">
                <Save className="w-4 h-4" /> Confirm Action
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lock modal */}
      {showLockModal && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowLockModal(null)} />
          <div className="relative bg-surface-2 rounded-xl border border-border p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">
                Withdrawal Lock - {selectedCustomer.first_name} {selectedCustomer.last_name}
              </h3>
              <button onClick={() => setShowLockModal(null)}><X className="w-4 h-4 text-ink-soft/60" /></button>
            </div>
            <div className="flex items-center gap-3 p-3 rounded-lg bg-surface-3">
              <button onClick={() => setLockForm({ ...lockForm, locked: !lockForm.locked })}
                className={`relative w-12 h-6 rounded-full transition-colors ${lockForm.locked ? 'bg-bear' : 'bg-bull'}`}>
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${lockForm.locked ? 'translate-x-6' : 'translate-x-0.5'}`} />
              </button>
              <span className="text-sm font-medium text-ink">
                {lockForm.locked ? 'Locked' : 'Unlocked'}
              </span>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-soft/70 mb-1">
                Withdrawal Lock Message
              </label>
              <textarea value={lockForm.message} onChange={e => setLockForm({ ...lockForm, message: e.target.value })}
                placeholder="Message shown to customer when withdrawals are locked..."
                rows={3}
                className="w-full bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink resize-none" />
              <p className="text-xs text-ink-soft/40 mt-1">This message will be displayed to the customer along with your WhatsApp/Telegram contact details.</p>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowLockModal(null)} className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">Cancel</button>
              <button onClick={handleSaveLock} disabled={lockSaving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg disabled:opacity-50">
                {lockSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
