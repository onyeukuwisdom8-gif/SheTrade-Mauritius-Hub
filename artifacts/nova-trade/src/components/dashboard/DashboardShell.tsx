import { useState, useEffect, useRef, useCallback } from 'react';
import {
  LayoutDashboard,
  CandlestickChart,
  UserCircle,
  History,
  Shield,
  Mail,
  Bell,
  Star,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  ChevronLeft,
  LineChart,
  PieChart,
  ClipboardList,
  Wallet,
  Receipt,
  FileText,
  TrendingUp,
  MoreHorizontal,
  BarChart3,
  Activity,
  Clock3,
  UserCheck,
  Bot,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';
import TradingDashboard from '@/components/TradingDashboard';
import OverviewTab from '@/components/dashboard/OverviewTab';
import AccountTab from '@/components/dashboard/AccountTab';
import HistoryTab from '@/components/dashboard/HistoryTab';
import MessagesTab from '@/components/dashboard/MessagesTab';
import WatchlistTab from '@/components/dashboard/WatchlistTab';
import NotificationsTab from '@/components/dashboard/NotificationsTab';
import AdminPanel from '@/components/admin/AdminPanel';
import AdminErrorBoundary from '@/components/admin/AdminErrorBoundary';
import MarketsTab from '@/components/dashboard/MarketsTab';
import LiveChartTab from '@/components/dashboard/LiveChartTab';
import MambaTab from '@/components/dashboard/MambaTab';
import PortfolioTab from '@/components/dashboard/PortfolioTab';
import OrdersTab from '@/components/dashboard/OrdersTab';
import WalletTab from '@/components/dashboard/WalletTab';
import TransactionsTab from '@/components/dashboard/TransactionsTab';
import StatementsTab from '@/components/dashboard/StatementsTab';
import PositionsTab from '@/components/dashboard/PositionsTab';
import PerformanceTab from '@/components/dashboard/PerformanceTab';
import AccountLockedScreen from '@/components/dashboard/AccountLockedScreen';
import type { ToastType } from '@/components/Toast';
import { useQueryClient } from '@tanstack/react-query';

export type DashboardTab =
  | 'overview'
  | 'trade'
  | 'mamba'
  | 'markets'
  | 'live-chart'
  | 'portfolio'
  | 'positions'
  | 'orders'
  | 'wallet'
  | 'transactions'
  | 'performance'
  | 'statements'
  | 'history'
  | 'account'
  | 'messages'
  | 'watchlist'
  | 'notifications'
  | 'admin';

interface Props {
  onExit: () => void;
  notify: (type: ToastType, message: string) => void;
}

function AccountReviewPanel({ displayName }: { displayName: string }) {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto">
      <div className="rounded-2xl border border-gold-500/25 bg-gradient-to-br from-gold-500/10 via-surface-2 to-surface-2 p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold-400/15">
          <Clock3 className="h-6 w-6 text-gold-300" />
        </div>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-gold-300">Account review</p>
        <h1 className="mt-2 text-2xl font-bold text-ink sm:text-3xl">
          Welcome, {displayName}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-soft/65">
          Your email is verified and your SheTrade account has been created. An administrator must approve your account before financial features are enabled.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface/60 p-4">
            <UserCheck className="h-5 w-5 text-bull" />
            <p className="mt-3 text-sm font-semibold text-ink">Identity received</p>
            <p className="mt-1 text-xs leading-5 text-ink-soft/55">Your verified Clerk sign-in is connected to your SheTrade profile.</p>
          </div>
          <div className="rounded-xl border border-border bg-surface/60 p-4">
            <Clock3 className="h-5 w-5 text-gold-300" />
            <p className="mt-3 text-sm font-semibold text-ink">Approval pending</p>
            <p className="mt-1 text-xs leading-5 text-ink-soft/55">Trading, wallets, transfers, and financial history will appear after approval.</p>
          </div>
        </div>
        <p className="mt-6 text-xs text-ink-soft/50">
          You can update your profile and read account messages while your application is under review.
        </p>
      </div>
    </div>
  );
}

export default function DashboardShell({ onExit, notify }: Props) {
  const { user, profile, signOut, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [tradeSymbol, setTradeSymbol] = useState('EUR/USD');
  const [tradeSide, setTradeSide] = useState<'long' | 'short'>('long');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [walletRefreshKey, setWalletRefreshKey] = useState(0);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const triggerWalletRefresh = useCallback(() => {
    setWalletRefreshKey((k) => k + 1);
  }, []);

  const refreshUserQueries = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['/api/nova/dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['/api/notifications'] }),
    ]);
  }, [queryClient]);

  useEffect(() => {
    if (!user || (tab !== 'overview' && tab !== 'notifications')) return;
    void refreshUserQueries();
  }, [user, tab, refreshUserQueries]);

  useEffect(() => {
    if (!user) return;

    let refreshing = false;
    const refreshAccountState = async () => {
      if (document.visibilityState !== 'visible' || refreshing) return;
      refreshing = true;
      try {
        triggerWalletRefresh();
        await refreshUserQueries();
        await refreshProfile();
        window.dispatchEvent(new CustomEvent('nova:account-updated'));
      } finally {
        refreshing = false;
      }
    };
    const timer = window.setInterval(() => void refreshAccountState(), 30_000);

    return () => {
      window.clearInterval(timer);
    };
  }, [user, triggerWalletRefresh, refreshUserQueries, refreshProfile]);

  const isDark = theme === 'dark';
  const isAdmin = profile?.is_admin ?? false;
  const isUnderReview = !isAdmin && String(profile?.status ?? '').toUpperCase() !== 'ACTIVE';

  const displayName = profile?.username || profile?.first_name || (user?.email?.split('@')[0] ?? 'Trader');

  useEffect(() => {
    if (!isAdmin && tab === 'admin') setTab('overview');
  }, [isAdmin, tab]);

  const handleSignOut = async () => {
    await signOut();
    onExit();
  };

  // Primary nav items (always visible on desktop sidebar)
  const primaryNavItems: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'mamba', label: 'Mamba Robot', icon: Bot },
    { id: 'markets', label: 'Markets', icon: LineChart },
    { id: 'live-chart', label: 'Live Chart', icon: Activity },
    { id: 'trade', label: 'Trade', icon: CandlestickChart },
    { id: 'portfolio', label: 'Portfolio', icon: PieChart },
    { id: 'positions', label: 'Positions', icon: BarChart3 },
    { id: 'orders', label: 'Orders', icon: ClipboardList },
    { id: 'wallet', label: 'Wallet', icon: Wallet },
    { id: 'transactions', label: 'Transactions', icon: Receipt },
    { id: 'performance', label: 'Performance', icon: TrendingUp },
  ];

  // Secondary nav items (inside "More" dropdown on desktop, in hamburger on mobile)
  const secondaryNavItems: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'statements', label: 'Statements', icon: FileText },
    { id: 'history', label: 'History', icon: History },
    { id: 'watchlist', label: 'Watchlist', icon: Star },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'account', label: 'Account', icon: UserCircle },
    { id: 'messages', label: 'Messages', icon: Mail },
  ];

  // Mobile bottom nav items
  const bottomNavItems: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Home', icon: LayoutDashboard },
    { id: 'markets', label: 'Markets', icon: LineChart },
    { id: 'trade', label: 'Trade', icon: CandlestickChart },
    { id: 'portfolio', label: 'Portfolio', icon: PieChart },
    { id: 'wallet', label: 'Wallet', icon: Wallet },
  ];

  if (isAdmin) {
    secondaryNavItems.push({ id: 'admin', label: 'Admin Panel', icon: Shield });
  }

  const visiblePrimaryNavItems = isUnderReview
    ? primaryNavItems.filter((item) => item.id === 'overview')
    : primaryNavItems;
  const visibleSecondaryNavItems = isUnderReview
    ? secondaryNavItems.filter((item) => item.id === 'notifications' || item.id === 'account' || item.id === 'messages')
    : secondaryNavItems;
  const visibleBottomNavItems = isUnderReview
    ? bottomNavItems.filter((item) => item.id === 'overview')
    : bottomNavItems;
  const allNavItems = [...visiblePrimaryNavItems, ...visibleSecondaryNavItems];

  const c = {
    bg: isDark ? '#070A12' : '#F8FAFC',
    panel: isDark ? '#0D1320' : '#FFFFFF',
    panel2: isDark ? '#10182A' : '#F1F5F9',
    border: isDark ? '#1A2235' : '#E2E8F0',
    text: isDark ? '#FFFFFF' : '#1F2937',
    textDim: isDark ? '#6B7280' : '#94A3B8',
    hover: isDark ? '#131A2A' : '#F1F5F9',
    gold: '#D4A843',
  };

  useEffect(() => {
    setMobileNavOpen(false);
    setMoreMenuOpen(false);
  }, [tab]);

  // Close "More" menu on outside click
  useEffect(() => {
    if (!moreMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [moreMenuOpen]);

  const isSecondaryActive = visibleSecondaryNavItems.some((i) => i.id === tab);

  // If the user's account is locked, show the lock screen instead of the dashboard
  if (profile?.account_locked && !isAdmin) {
    return <AccountLockedScreen onExit={onExit} notify={notify} />;
  }

  // Trade tab uses the full-screen TradingDashboard layout (no sidebar)
  if (tab === 'trade') {
    return <TradingDashboard onExit={() => setTab('overview')} initialSymbol={tradeSymbol} initialSide={tradeSide} />;
  }

  const renderNavButton = (item: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }, onClick?: () => void) => (
    <button
      key={item.id}
      onClick={() => {
        setTab(item.id);
        onClick?.();
      }}
      className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-colors"
      style={{
        background: tab === item.id ? c.hover : 'transparent',
        color: tab === item.id ? c.gold : c.textDim,
      }}
    >
      <item.icon className="w-4 h-4 shrink-0" />
      {item.label}
      {item.id === 'admin' && (
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-gold-500/20 text-gold-300 font-bold">ADMIN</span>
      )}
      {item.id === 'mamba' && (
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded font-bold" style={{ background: 'rgba(22,199,132,0.2)', color: '#16C784' }}>NEW</span>
      )}
    </button>
  );

  return (
    <div className="min-h-screen flex" style={{ background: c.bg }}>
      {/* Desktop sidebar */}
      <aside
        className="hidden lg:flex flex-col w-64 shrink-0 border-r"
        style={{ borderColor: c.border, background: c.panel }}
      >
        <div className="px-5 py-5 border-b flex items-center justify-between" style={{ borderColor: c.border }}>
          <button onClick={onExit} className="flex items-center gap-2 hover:opacity-70 transition-opacity">
            <SheTradeLogoSVG height={36} variant="full" />
          </button>
        </div>

        <div className="px-4 py-4 border-b" style={{ borderColor: c.border }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-sm shrink-0">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold truncate" style={{ color: c.text }}>{displayName}</div>
              <div className="text-xs truncate" style={{ color: c.textDim }}>{user?.email}</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visiblePrimaryNavItems.map((item) => renderNavButton(item))}

          {/* More dropdown */}
          <div className="relative pt-2" ref={moreMenuRef}>
            <button
              onClick={() => setMoreMenuOpen(!moreMenuOpen)}
              className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-colors"
              style={{
                background: isSecondaryActive ? c.hover : 'transparent',
                color: isSecondaryActive ? c.gold : c.textDim,
              }}
            >
              <MoreHorizontal className="w-4 h-4 shrink-0" />
              More
              <ChevronLeft
                className={`w-3.5 h-3.5 ml-auto transition-transform ${moreMenuOpen ? '-rotate-90' : ''}`}
              />
            </button>
            {moreMenuOpen && (
              <div className="mt-1 space-y-1 pl-2 border-l" style={{ borderColor: c.border }}>
                {visibleSecondaryNavItems.map((item) => renderNavButton(item))}
              </div>
            )}
          </div>
        </nav>

        <div className="px-3 py-4 border-t space-y-1" style={{ borderColor: c.border }}>
          <button
            onClick={toggleTheme}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-colors hover:opacity-70"
            style={{ color: c.textDim }}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {isDark ? 'Light Mode' : 'Dark Mode'}
          </button>
          <button
            onClick={handleSignOut}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-colors hover:opacity-70"
            style={{ color: c.textDim }}
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile sidebar overlay */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileNavOpen(false)} />
          <aside
            className="relative flex flex-col w-72 max-w-[85vw] border-r"
            style={{ borderColor: c.border, background: c.panel }}
          >
            <div className="px-5 py-5 border-b flex items-center justify-between" style={{ borderColor: c.border }}>
              <SheTradeLogoSVG height={32} variant="full" />
              <button onClick={() => setMobileNavOpen(false)} className="p-1" style={{ color: c.textDim }}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-4 py-4 border-b" style={{ borderColor: c.border }}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-sm shrink-0">
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate" style={{ color: c.text }}>{displayName}</div>
                  <div className="text-xs truncate" style={{ color: c.textDim }}>{user?.email}</div>
                </div>
              </div>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {allNavItems.map((item) => renderNavButton(item))}
            </nav>
            <div className="px-3 py-4 border-t space-y-1" style={{ borderColor: c.border }}>
              <button
                onClick={toggleTheme}
                className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium hover:opacity-70"
                style={{ color: c.textDim }}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {isDark ? 'Light Mode' : 'Dark Mode'}
              </button>
              <button
                onClick={handleSignOut}
                className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium hover:opacity-70"
                style={{ color: c.textDim }}
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header
          className="relative flex items-center justify-between px-4 py-3 border-b shrink-0"
          style={{ borderColor: c.border, background: c.panel }}
        >
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg"
              style={{ color: c.textDim }}
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={onExit}
              className="flex items-center gap-1 text-xs font-medium hover:opacity-70 transition-opacity"
              style={{ color: c.textDim }}
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to site</span>
            </button>
          </div>
          {tab === 'live-chart' && (
            <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-center">
              <div className="text-xs sm:text-sm font-bold whitespace-nowrap" style={{ color: c.text }}>
                SheTrade Premium Hub
              </div>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              onClick={() => setTab('notifications')}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition-colors lg:hidden"
              style={{ borderColor: c.border, color: c.textDim, background: c.panel }}
              title="Notifications"
              aria-label="Open notifications"
            >
              <Bell className="h-5 w-5" />
            </button>
            <button
              onClick={() => setTab('notifications')}
              className="relative hidden rounded-lg border p-2 transition-colors lg:inline-flex"
              style={{ borderColor: c.border, color: c.textDim }}
              title="Notifications"
              aria-label="Open notifications"
            >
              <Bell className="w-4 h-4" />
            </button>
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg border transition-colors"
              style={{ borderColor: c.border, color: c.textDim }}
              title="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <div className="hidden sm:flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xs">
                {displayName.charAt(0).toUpperCase()}
              </div>
              <span className="text-sm font-medium" style={{ color: c.text }}>{displayName}</span>
            </div>
          </div>
        </header>

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto pb-16 lg:pb-0">
          {isUnderReview ? (
            tab === 'notifications' ? <NotificationsTab /> :
            tab === 'account' ? <AccountTab notify={notify} /> :
            tab === 'messages' ? <MessagesTab /> :
            <AccountReviewPanel displayName={displayName} />
          ) : (
            <>
              {tab === 'overview' && <OverviewTab onNavigate={setTab} refreshKey={walletRefreshKey} />}
              {tab === 'mamba' && <MambaTab notify={notify} onNavigate={setTab} />}
              {tab === 'markets' && <MarketsTab />}
              {tab === 'live-chart' && <LiveChartTab />}
              {tab === 'portfolio' && <PortfolioTab />}
              {tab === 'positions' && <PositionsTab />}
              {tab === 'wallet' && <WalletTab notify={notify} onBalanceChange={triggerWalletRefresh} />}
              {tab === 'orders' && <OrdersTab />}
              {tab === 'transactions' && <TransactionsTab notify={notify} />}
              {tab === 'performance' && <PerformanceTab />}
              {tab === 'history' && <HistoryTab />}
              {tab === 'statements' && <StatementsTab notify={notify} />}
              {tab === 'watchlist' && <WatchlistTab notify={notify} onTrade={(symbol, side) => { setTradeSymbol(symbol); setTradeSide(side); setTab('trade'); }} />}
              {tab === 'notifications' && <NotificationsTab />}
              {tab === 'account' && <AccountTab notify={notify} />}
              {tab === 'messages' && <MessagesTab />}
            </>
          )}
          {tab === 'admin' && isAdmin && (
            <AdminErrorBoundary>
              <AdminPanel notify={notify} />
            </AdminErrorBoundary>
          )}
        </div>

        {/* Mobile bottom navigation */}
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t"
          style={{ borderColor: c.border, background: c.panel }}
        >
          {visibleBottomNavItems.map((item) => {
            const active = tab === item.id || (tab === 'live-chart' && item.id === 'markets');
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className="flex flex-col items-center gap-1 py-2.5 px-2 flex-1 transition-colors"
                style={{ color: active ? c.gold : c.textDim }}
              >
                <item.icon className="w-5 h-5" />
                <span className="text-[10px] font-medium">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
