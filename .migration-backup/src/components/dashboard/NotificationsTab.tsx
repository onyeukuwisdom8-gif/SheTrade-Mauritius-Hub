import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Trash2,
  Info,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  TrendingUp,
  TrendingDown,
  ArrowDownToLine,
  ArrowUpFromLine,
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  Filter,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  read: boolean;
  created_at: string;
}

type Category = 'all' | 'trade' | 'deposit' | 'withdrawal' | 'verification' | 'security' | 'account';

const CATEGORY_CONFIG: Record<Category, { label: string; icon: typeof Info; types: string[] }> = {
  all: { label: 'All', icon: Bell, types: [] },
  trade: { label: 'Trades', icon: TrendingUp, types: ['trade', 'trade_open', 'trade_close', 'position'] },
  deposit: { label: 'Deposits', icon: ArrowDownToLine, types: ['deposit', 'deposit_success', 'deposit_pending'] },
  withdrawal: { label: 'Withdrawals', icon: ArrowUpFromLine, types: ['withdrawal', 'withdrawal_success', 'withdrawal_pending'] },
  verification: { label: 'Verification', icon: UserCheck, types: ['verification', 'kyc', 'verification_approved', 'verification_rejected'] },
  security: { label: 'Security', icon: ShieldAlert, types: ['security', 'security_alert', 'login', 'password'] },
  account: { label: 'Account', icon: Info, types: ['account', 'info', 'success', 'warning', 'error'] },
};

const typeConfig: Record<string, { icon: typeof Info; color: string; bg: string }> = {
  info: { icon: Info, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  success: { icon: CheckCircle2, color: 'text-bull', bg: 'bg-bull/10' },
  warning: { icon: AlertTriangle, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  error: { icon: AlertCircle, color: 'text-bear', bg: 'bg-bear/10' },
  trade: { icon: TrendingUp, color: 'text-bull', bg: 'bg-bull/10' },
  trade_open: { icon: TrendingUp, color: 'text-blue-400', bg: 'bg-blue-500/10' },
  trade_close: { icon: TrendingDown, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  deposit: { icon: ArrowDownToLine, color: 'text-bull', bg: 'bg-bull/10' },
  deposit_success: { icon: ArrowDownToLine, color: 'text-bull', bg: 'bg-bull/10' },
  deposit_pending: { icon: ArrowDownToLine, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  withdrawal: { icon: ArrowUpFromLine, color: 'text-bear', bg: 'bg-bear/10' },
  withdrawal_success: { icon: ArrowUpFromLine, color: 'text-bear', bg: 'bg-bear/10' },
  withdrawal_pending: { icon: ArrowUpFromLine, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  verification: { icon: UserCheck, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  verification_approved: { icon: ShieldCheck, color: 'text-bull', bg: 'bg-bull/10' },
  verification_rejected: { icon: AlertCircle, color: 'text-bear', bg: 'bg-bear/10' },
  security: { icon: ShieldAlert, color: 'text-bear', bg: 'bg-bear/10' },
  security_alert: { icon: ShieldAlert, color: 'text-bear', bg: 'bg-bear/10' },
  login: { icon: ShieldCheck, color: 'text-blue-400', bg: 'bg-blue-500/10' },
  password: { icon: ShieldAlert, color: 'text-gold-300', bg: 'bg-gold-500/10' },
  account: { icon: Info, color: 'text-gold-300', bg: 'bg-gold-500/10' },
};

function getNotificationCategory(type: string): Category {
  for (const [cat, cfg] of Object.entries(CATEGORY_CONFIG)) {
    if (cat === 'all') continue;
    if (cfg.types.includes(type)) return cat as Category;
  }
  return 'account';
}

export default function NotificationsTab() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<Category>('all');

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from('notifications')
      .select('id, type, title, body, read, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setNotifications((data as Notification[]) ?? []);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  // Realtime: instantly update when new notifications arrive
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('notifications-changes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, () => {
        loadNotifications();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, () => {
        loadNotifications();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, loadNotifications]);

  const handleMarkRead = async (id: string) => {
    await supabase.from('notifications').update({ read: true }).eq('id', id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const handleMarkAllRead = async () => {
    if (!user) return;
    await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleDelete = async (id: string) => {
    await supabase.from('notifications').delete().eq('id', id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: notifications.length };
    for (const n of notifications) {
      const cat = getNotificationCategory(n.type);
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    if (activeCategory === 'all') return notifications;
    return notifications.filter((n) => getNotificationCategory(n.type) === activeCategory);
  }, [notifications, activeCategory]);

  const categoryTabs = Object.keys(CATEGORY_CONFIG) as Category[];

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 pb-24 lg:pb-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Notifications</h1>
          <p className="text-sm text-ink-soft/50">
            {unreadCount > 0 ? `You have ${unreadCount} unread notification${unreadCount > 1 ? 's' : ''}.` : 'All caught up.'}
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-2 text-xs font-semibold text-gold-300 hover:text-gold-200 border border-gold-500/30 px-3 py-2 rounded-lg hover:bg-gold-500/10 transition-colors"
          >
            <CheckCheck className="w-4 h-4" />
            Mark all read
          </button>
        )}
      </div>

      {/* Category filter tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        <Filter className="w-4 h-4 text-ink-soft/40" />
        {categoryTabs.map((cat) => {
          const count = categoryCounts[cat] ?? 0;
          if (cat !== 'all' && count === 0) return null;
          const cfg = CATEGORY_CONFIG[cat];
          const active = activeCategory === cat;
          return (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors ${
                active
                  ? 'bg-gold-500/15 border-gold-500/40 text-gold-300'
                  : 'bg-surface-2 border-border text-ink-soft/60 hover:text-ink hover:border-border-strong'
              }`}
            >
              <cfg.icon className="w-3.5 h-3.5" />
              {cfg.label}
              <span className="ml-0.5 opacity-60">{count}</span>
            </button>
          );
        })}
      </div>

      {filteredNotifications.length === 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <Bell className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">
            {notifications.length === 0
              ? 'No notifications yet. You\'ll see trade updates, deposits, withdrawals, verification updates, security alerts, and important account notifications here.'
              : 'No notifications in this category.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotifications.map((n) => {
            const cfg = typeConfig[n.type] ?? typeConfig.info;
            const Icon = cfg.icon;
            return (
              <div
                key={n.id}
                className={`flex items-start gap-4 bg-surface-2 rounded-xl border p-4 transition-colors ${
                  n.read ? 'border-border' : 'border-gold-500/30 bg-gold-500/5'
                }`}
              >
                <div className={`flex-shrink-0 w-10 h-10 rounded-lg ${cfg.bg} flex items-center justify-center`}>
                  <Icon className={`w-5 h-5 ${cfg.color}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-ink">{n.title}</span>
                    {!n.read && <span className="w-2 h-2 rounded-full bg-gold-400 flex-shrink-0"></span>}
                  </div>
                  {n.body && <p className="text-sm text-ink-soft/60 mt-1 leading-relaxed">{n.body}</p>}
                  <div className="text-xs text-ink-soft/40 mt-2">{new Date(n.created_at).toLocaleString()}</div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {!n.read && (
                    <button onClick={() => handleMarkRead(n.id)} className="p-2 rounded-lg text-ink-soft/40 hover:text-bull hover:bg-bull/10 transition-colors" title="Mark as read">
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                  <button onClick={() => handleDelete(n.id)} className="p-2 rounded-lg text-ink-soft/40 hover:text-bear hover:bg-bear/10 transition-colors" title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
