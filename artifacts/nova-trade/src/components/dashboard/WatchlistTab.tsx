import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import {
  Star,
  TrendingUp,
  TrendingDown,
  Plus,
  X,
  Search,
  DollarSign,
  Bitcoin,
  Coins,
  BarChart3,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Bell,
  StickyNote,
  ChevronRight,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import { supabase } from '@/lib/supabase';
import {
  INSTRUMENTS,
  forexEngine,
  formatPrice,
  generateCandles,
  type PriceTick,
  type InstrumentCategory,
  type Timeframe,
} from '@/lib/forex-engine';
import CandlestickChart from '@/components/CandlestickChart';
import type { ToastType } from '@/components/Toast';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface WatchlistItem {
  id: string;
  symbol: string;
  sort_order: number;
  notes: string | null;
  added_price: number | null;
}

interface PriceAlert {
  id: string;
  symbol: string;
  condition: 'above' | 'below';
  target_price: number;
  triggered: boolean;
  created_at: string;
}

type CategoryTab = 'All' | InstrumentCategory;

const CATEGORY_TABS: { id: CategoryTab; label: string; icon: typeof DollarSign }[] = [
  { id: 'All', label: 'All', icon: Star },
  { id: 'Forex', label: 'Forex', icon: DollarSign },
  { id: 'Crypto', label: 'Crypto', icon: Bitcoin },
  { id: 'Stocks', label: 'Stocks', icon: Coins },
  { id: 'Commodities', label: 'Commodities', icon: BarChart3 },
  { id: 'Indices', label: 'Indices', icon: TrendingUp },
];

const SPARKLINE_COUNT = 40;
const SPARKLINE_TF: Timeframe = '1m';

interface Props {
  notify?: (type: ToastType, message: string) => void;
  onTrade?: (symbol: string, side: 'long' | 'short') => void;
}

export default function WatchlistTab({ notify, onTrade }: Props) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [sparklines, setSparklines] = useState<Map<string, number[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [showAdd, setShowAdd] = useState(false);
  const [activeCategory, setActiveCategory] = useState<CategoryTab>('All');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<'custom' | 'symbol' | 'price' | 'change'>('custom');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [addCategory, setAddCategory] = useState<InstrumentCategory | 'All'>('All');
  const [addSearch, setAddSearch] = useState('');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [drawerTimeframe, setDrawerTimeframe] = useState<Timeframe>('15m');
  const [noteDraft, setNoteDraft] = useState('');
  const [alertCondition, setAlertCondition] = useState<'above' | 'below'>('above');
  const [alertPrice, setAlertPrice] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [addingAlert, setAddingAlert] = useState(false);
  const triggeredAlerts = useRef<Set<string>>(new Set());
  const dragItem = useRef<string | null>(null);
  const [dragOverItem, setDragOverItem] = useState<string | null>(null);

  const c = useMemo(
    () => ({
      bg: isDark ? '#070A12' : '#F8FAFC',
      panel: isDark ? '#0D1320' : '#FFFFFF',
      panel2: isDark ? '#10182A' : '#F1F5F9',
      border: isDark ? '#1A2235' : '#E2E8F0',
      text: isDark ? '#FFFFFF' : '#1F2937',
      textDim: isDark ? '#6B7280' : '#94A3B8',
      hover: isDark ? '#131A2A' : '#F1F5F9',
      bull: '#16C784',
      bear: '#EA3943',
      gold: '#D4A843',
    }),
    [isDark],
  );

  // Load watchlist + alerts from DB
  useEffect(() => {
    const load = async () => {
      if (!user) return;
      setLoadError(null);
      const [wlRes, alRes] = await Promise.all([
        supabase.from('watchlist_items').select('id, symbol, sort_order, notes, added_price').eq('user_id', user.id).order('sort_order', { ascending: true }),
        supabase.from('price_alerts').select('id, symbol, condition, target_price, triggered, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
      ]);
      const failure = wlRes.error ?? alRes.error;
      if (failure) {
        setLoadError(failure.message);
        setLoading(false);
        return;
      }
      setWatchlist((wlRes.data as WatchlistItem[]) ?? []);
      setAlerts((alRes.data as PriceAlert[]) ?? []);
      setLoading(false);
    };
    load();
  }, [user, retryKey]);

  // Subscribe to live prices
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

  // Generate sparkline data for watchlist symbols
  useEffect(() => {
    const map = new Map<string, number[]>();
    for (const item of watchlist) {
      const candles = generateCandles(item.symbol, SPARKLINE_TF, SPARKLINE_COUNT);
      map.set(item.symbol, candles.map((cd) => cd.close));
    }
    setSparklines(map);
  }, [watchlist]);

  // Live-update sparklines from ticks
  useEffect(() => {
    const unsub = forexEngine.subscribeAll((tick) => {
      setSparklines((prev) => {
        const existing = prev.get(tick.symbol);
        if (!existing) return prev;
        const next = [...existing.slice(-SPARKLINE_COUNT + 1), tick.bid];
        const map = new Map(prev);
        map.set(tick.symbol, next);
        return map;
      });
    });
    return unsub;
  }, []);

  // Check price alerts on every price update
  useEffect(() => {
    if (!user || alerts.length === 0) return;
    for (const alert of alerts) {
      if (alert.triggered) continue;
      const tick = prices.get(alert.symbol);
      if (!tick) continue;
      const price = tick.bid;
      const shouldFire =
        (alert.condition === 'above' && price >= alert.target_price) ||
        (alert.condition === 'below' && price <= alert.target_price);
      if (shouldFire && !triggeredAlerts.current.has(alert.id)) {
        triggeredAlerts.current.add(alert.id);
        supabase.from('price_alerts').update({ triggered: true }).eq('id', alert.id);
        setAlerts((prev) => prev.map((a) => (a.id === alert.id ? { ...a, triggered: true } : a)));
        notify?.('info', `Price alert: ${alert.symbol} is now ${alert.condition} ${formatPrice(alert.symbol, alert.target_price)}`);
      }
    }
  }, [prices, alerts, user, notify]);

  const handleAdd = useCallback(
    async (symbol: string) => {
      if (!user) return;
      const maxOrder = watchlist.length > 0 ? Math.max(...watchlist.map((w) => w.sort_order)) : -1;
      const currentPrice = forexEngine.getPrice(symbol)?.bid ?? null;
      const { data, error } = await supabase
        .from('watchlist_items')
        .insert({ user_id: user.id, symbol, sort_order: maxOrder + 1, added_price: currentPrice })
        .select('id, symbol, sort_order, notes, added_price')
        .single();
      if (error) {
        notify?.('error', error.message);
      } else if (data) {
        setWatchlist((prev) => [...prev, data as WatchlistItem]);
      }
    },
    [user, watchlist],
  );

  const handleRemove = useCallback(async (id: string, symbol: string) => {
    if (!user) return;
    const itemResult = await supabase.from('watchlist_items').delete().eq('id', id);
    const alertResult = await supabase.from('price_alerts').delete().eq('symbol', symbol).eq('user_id', user.id);
    if (itemResult.error || alertResult.error) {
      notify?.('error', itemResult.error?.message ?? alertResult.error?.message ?? 'Could not remove this watchlist item.');
      return;
    }
    setWatchlist((prev) => prev.filter((w) => w.id !== id));
    setAlerts((prev) => prev.filter((a) => a.symbol !== symbol));
    if (selectedSymbol === symbol) setSelectedSymbol(null);
  }, [selectedSymbol, user, notify]);

  const handleDragStart = (id: string) => {
    dragItem.current = id;
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    setDragOverItem(id);
  };

  const handleDrop = async (targetId: string) => {
    const sourceId = dragItem.current;
    if (!sourceId || sourceId === targetId) return;
    const sourceIdx = watchlist.findIndex((w) => w.id === sourceId);
    const targetIdx = watchlist.findIndex((w) => w.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const reordered = [...watchlist];
    const [moved] = reordered.splice(sourceIdx, 1);
    reordered.splice(targetIdx, 0, moved);
    const withOrder = reordered.map((w, i) => ({ ...w, sort_order: i }));
    setWatchlist(withOrder);
    dragItem.current = null;
    setDragOverItem(null);
    if (user) {
      for (const w of withOrder) {
        const { error } = await supabase.from('watchlist_items').update({ sort_order: w.sort_order }).eq('id', w.id);
        if (error) {
          setWatchlist(watchlist);
          notify?.('error', error.message);
          break;
        }
      }
    }
  };

  const toggleSort = (key: typeof sortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'symbol' ? 'asc' : 'desc');
    }
  };

  const saveNote = async () => {
    if (!user || !selectedSymbol) return;
    const item = watchlist.find((w) => w.symbol === selectedSymbol);
    if (!item) return;
    setSavingNote(true);
    const { error } = await supabase.from('watchlist_items').update({ notes: noteDraft || null }).eq('id', item.id);
    if (error) {
      notify?.('error', error.message);
      setSavingNote(false);
      return;
    }
    setWatchlist((prev) => prev.map((w) => (w.id === item.id ? { ...w, notes: noteDraft || null } : w)));
    setSavingNote(false);
    notify?.('success', 'Note saved');
  };

  const addAlert = async () => {
    if (!user || !selectedSymbol) return;
    const target = parseFloat(alertPrice);
    if (!target || target <= 0) return;
    setAddingAlert(true);
    const { data, error } = await supabase
      .from('price_alerts')
      .insert({ user_id: user.id, symbol: selectedSymbol, condition: alertCondition, target_price: target })
      .select('id, symbol, condition, target_price, triggered, created_at')
      .single();
    if (error) {
      notify?.('error', error.message);
    } else if (data) {
      setAlerts((prev) => [data as PriceAlert, ...prev]);
      setAlertPrice('');
      notify?.('success', `Alert set: ${selectedSymbol} ${alertCondition} ${formatPrice(selectedSymbol, target)}`);
    }
    setAddingAlert(false);
  };

  const deleteAlert = async (id: string) => {
    const { error } = await supabase.from('price_alerts').delete().eq('id', id);
    if (error) {
      notify?.('error', error.message);
      return;
    }
    setAlerts((prev) => prev.filter((a) => a.id !== id));
    triggeredAlerts.current.delete(id);
  };

  const resetAlert = async (id: string) => {
    const { error } = await supabase.from('price_alerts').update({ triggered: false }).eq('id', id);
    if (error) {
      notify?.('error', error.message);
      return;
    }
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, triggered: false } : a)));
    triggeredAlerts.current.delete(id);
  };

  // Filter by category
  const filteredWatchlist = useMemo(() => {
    let list = watchlist;
    if (activeCategory !== 'All') {
      list = list.filter((w) => {
        const inst = INSTRUMENTS.find((i) => i.symbol === w.symbol);
        return inst?.category === activeCategory;
      });
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((w) => {
        const inst = INSTRUMENTS.find((i) => i.symbol === w.symbol);
        return w.symbol.toLowerCase().includes(q) || (inst?.name ?? '').toLowerCase().includes(q);
      });
    }
    if (sortKey !== 'custom') {
      const sorted = [...list].sort((a, b) => {
        const ta = prices.get(a.symbol);
        const tb = prices.get(b.symbol);
        if (sortKey === 'symbol') return sortDir === 'asc' ? a.symbol.localeCompare(b.symbol) : b.symbol.localeCompare(a.symbol);
        if (sortKey === 'price') return sortDir === 'asc' ? (ta?.bid ?? 0) - (tb?.bid ?? 0) : (tb?.bid ?? 0) - (ta?.bid ?? 0);
        if (sortKey === 'change') return sortDir === 'asc' ? (ta?.change ?? 0) - (tb?.change ?? 0) : (tb?.change ?? 0) - (ta?.change ?? 0);
        return 0;
      });
      return sorted;
    }
    return list;
  }, [watchlist, activeCategory, search, sortKey, sortDir, prices]);

  // Instruments available to add
  const availableToAdd = useMemo(() => {
    let list = INSTRUMENTS;
    if (addCategory !== 'All') list = list.filter((i) => i.category === addCategory);
    if (addSearch.trim()) {
      const q = addSearch.toLowerCase();
      list = list.filter((i) => i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q));
    }
    return list.filter((i) => !watchlist.some((w) => w.symbol === i.symbol));
  }, [watchlist, addCategory, addSearch]);

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: watchlist.length };
    for (const item of watchlist) {
      const inst = INSTRUMENTS.find((i) => i.symbol === item.symbol);
      if (inst) counts[inst.category] = (counts[inst.category] ?? 0) + 1;
    }
    return counts;
  }, [watchlist]);

  // Drawer data
  const selectedInst = selectedSymbol ? INSTRUMENTS.find((i) => i.symbol === selectedSymbol) : undefined;
  const selectedTick = selectedSymbol ? prices.get(selectedSymbol) : undefined;
  const selectedAlerts = selectedSymbol ? alerts.filter((a) => a.symbol === selectedSymbol) : [];
  const selectedItem = selectedSymbol ? watchlist.find((w) => w.symbol === selectedSymbol) : undefined;

  // Sync note draft when drawer opens
  useEffect(() => {
    if (selectedItem) {
      setNoteDraft(selectedItem.notes ?? '');
    }
  }, [selectedSymbol]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync alert condition default with current price
  useEffect(() => {
    if (selectedTick) {
      setAlertCondition(selectedTick.change >= 0 ? 'above' : 'below');
    }
  }, [selectedSymbol]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); setRetryKey((value) => value + 1); }} />;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6" style={{ background: c.bg, color: c.text }}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold mb-1">Watchlist</h1>
          <p className="text-sm" style={{ color: c.textDim }}>
            Track forex pairs, cryptocurrencies, stocks, and more — with price alerts and personal notes.
          </p>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-2 font-bold text-xs px-4 py-2.5 rounded-lg transition-all hover:shadow-lg"
          style={{ background: `linear-gradient(135deg, ${c.gold}, #B8902F)`, color: isDark ? '#070A12' : '#1A1A2E' }}
        >
          <Plus className="w-4 h-4" />
          Add Symbol
        </button>
      </div>

      {/* Summary bar */}
      {watchlist.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SummaryCard label="Tracking" value={watchlist.length.toString()} icon={Star} c={c} />
          <SummaryCard
            label="Gainers"
            value={watchlist.filter((w) => (prices.get(w.symbol)?.change ?? 0) >= 0).length.toString()}
            icon={TrendingUp}
            color={c.bull}
            c={c}
          />
          <SummaryCard
            label="Losers"
            value={watchlist.filter((w) => (prices.get(w.symbol)?.change ?? 0) < 0).length.toString()}
            icon={TrendingDown}
            color={c.bear}
            c={c}
          />
          <SummaryCard
            label="Active Alerts"
            value={alerts.filter((a) => !a.triggered).length.toString()}
            icon={Bell}
            color={c.gold}
            c={c}
          />
        </div>
      )}

      {/* Add panel */}
      {showAdd && (
        <div className="rounded-xl border p-4" style={{ borderColor: c.border, background: c.panel }}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold">Add to watchlist</h3>
            <button onClick={() => setShowAdd(false)} style={{ color: c.textDim }} className="hover:opacity-70">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {(['All', 'Forex', 'Crypto', 'Stocks', 'Commodities', 'Indices'] as const).map((cat) => (
              <button
                key={cat}
                onClick={() => setAddCategory(cat)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors"
                style={{
                  borderColor: addCategory === cat ? `${c.gold}80` : c.border,
                  background: addCategory === cat ? `${c.gold}15` : 'transparent',
                  color: addCategory === cat ? c.gold : c.textDim,
                }}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: c.textDim }} />
            <input
              type="text"
              value={addSearch}
              onChange={(e) => setAddSearch(e.target.value)}
              placeholder="Search instruments..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border outline-none"
              style={{ borderColor: c.border, background: c.panel2, color: c.text }}
            />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[320px] overflow-y-auto">
            {availableToAdd.map((inst) => {
              const tick = prices.get(inst.symbol);
              const change = tick?.change ?? 0;
              const pos = change >= 0;
              return (
                <button
                  key={inst.symbol}
                  onClick={() => handleAdd(inst.symbol)}
                  className="flex items-center justify-between rounded-lg border p-3 transition-colors text-left"
                  style={{ borderColor: c.border, background: c.panel2 }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = `${c.gold}60`)}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = c.border)}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{inst.symbol}</div>
                    <div className="text-xs truncate" style={{ color: c.textDim }}>{inst.name}</div>
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    {tick && <div className="text-xs font-mono font-bold">{formatPrice(inst.symbol, tick.bid)}</div>}
                    <div className="text-[10px] font-mono" style={{ color: pos ? c.bull : c.bear }}>
                      {pos ? '+' : ''}{change.toFixed(2)}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          {availableToAdd.length === 0 && (
            <p className="text-sm text-center py-4" style={{ color: c.textDim }}>
              {watchlist.length === INSTRUMENTS.length
                ? 'All available instruments are already on your watchlist.'
                : 'No instruments match your search.'}
            </p>
          )}
        </div>
      )}

      {/* Category tabs + search */}
      {watchlist.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {CATEGORY_TABS.map((t) => {
              const count = categoryCounts[t.id] ?? 0;
              const show = t.id === 'All' || count > 0;
              if (!show) return null;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveCategory(t.id)}
                  className="flex items-center gap-2 px-3.5 py-2 text-sm font-semibold rounded-lg border transition-colors"
                  style={{
                    borderColor: activeCategory === t.id ? `${c.gold}80` : c.border,
                    background: activeCategory === t.id ? `${c.gold}15` : 'transparent',
                    color: activeCategory === t.id ? c.gold : c.textDim,
                  }}
                >
                  <t.icon className="w-4 h-4" />
                  {t.label}
                  <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: c.panel2, color: c.textDim }}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: c.textDim }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search watchlist..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border outline-none"
              style={{ borderColor: c.border, background: c.panel, color: c.text }}
            />
          </div>
        </div>
      )}

      {/* Watchlist grid */}
      {watchlist.length === 0 ? (
        <div className="rounded-xl border p-12 text-center" style={{ borderColor: c.border, background: c.panel }}>
          <Star className="w-12 h-12 mx-auto mb-4" style={{ color: c.textDim, opacity: 0.3 }} />
          <p className="text-sm mb-4" style={{ color: c.textDim }}>
            Your watchlist is empty. Add forex pairs, cryptocurrencies, stocks, and more to start tracking.
          </p>
          <button onClick={() => setShowAdd(true)} className="text-sm font-semibold transition-colors" style={{ color: c.gold }}>
            Add your first symbol
          </button>
        </div>
      ) : filteredWatchlist.length === 0 ? (
        <div className="rounded-xl border p-12 text-center" style={{ borderColor: c.border, background: c.panel }}>
          <p className="text-sm" style={{ color: c.textDim }}>No items match your filters.</p>
        </div>
      ) : (
        <>
          {/* Sort controls */}
          <div className="flex items-center gap-3 text-xs" style={{ color: c.textDim }}>
            <span>Sort by:</span>
            {(['custom', 'symbol', 'price', 'change'] as const).map((key) => (
              <button
                key={key}
                onClick={() => toggleSort(key)}
                className="font-semibold capitalize transition-colors"
                style={{ color: sortKey === key ? c.gold : c.textDim }}
              >
                {key === 'custom' ? 'Order' : key}
                {sortKey === key && (sortDir === 'asc' ? ' ↑' : ' ↓')}
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredWatchlist.map((item) => {
              const inst = INSTRUMENTS.find((i) => i.symbol === item.symbol);
              const tick = prices.get(item.symbol);
              const change = tick?.change ?? 0;
              const pos = change >= 0;
              const sparkData = sparklines.get(item.symbol) ?? [];
              const isDragging = dragOverItem === item.id;
              const itemAlerts = alerts.filter((a) => a.symbol === item.symbol && !a.triggered);
              const hasNote = !!item.notes;
              const sinceAdded = item.added_price && tick ? ((tick.bid - item.added_price) / item.added_price) * 100 : null;

              return (
                <div
                  key={item.id}
                  draggable={sortKey === 'custom'}
                  onDragStart={() => handleDragStart(item.id)}
                  onDragOver={(e) => handleDragOver(e, item.id)}
                  onDrop={() => handleDrop(item.id)}
                  onDragEnd={() => { dragItem.current = null; setDragOverItem(null); }}
                  onClick={() => setSelectedSymbol(item.symbol)}
                  className="rounded-xl border p-5 transition-all cursor-pointer"
                  style={{
                    borderColor: isDragging ? `${c.gold}80` : c.border,
                    background: c.panel,
                    opacity: isDragging ? 0.5 : 1,
                  }}
                  onMouseEnter={(e) => { if (!isDragging) e.currentTarget.style.borderColor = `${c.gold}40`; }}
                  onMouseLeave={(e) => { if (!isDragging) e.currentTarget.style.borderColor = c.border; }}
                >
                  {/* Header row */}
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      {sortKey === 'custom' && (
                        <GripVertical
                          className="w-4 h-4 shrink-0"
                          style={{ color: c.textDim, opacity: 0.4 }}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold truncate">{item.symbol}</span>
                          {inst && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0" style={{ background: c.panel2, color: c.textDim }}>
                              {inst.category}
                            </span>
                          )}
                          {itemAlerts.length > 0 && (
                            <span className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0" style={{ background: `${c.gold}15`, color: c.gold }}>
                              <Bell className="w-2.5 h-2.5" />
                              {itemAlerts.length}
                            </span>
                          )}
                          {hasNote && (
                            <span className="shrink-0" style={{ color: c.textDim }}>
                              <StickyNote className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="text-xs truncate" style={{ color: c.textDim }}>{inst?.name ?? item.symbol}</div>
                      </div>
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleRemove(item.id, item.symbol); }}
                      className="p-1 rounded transition-colors hover:opacity-70"
                      style={{ color: c.textDim }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Price + change */}
                  <div className="flex items-end justify-between mb-3">
                    <div>
                      <div className="text-xl font-mono font-bold">{tick ? formatPrice(item.symbol, tick.bid) : '—'}</div>
                      <div className="flex items-center gap-1 text-xs font-mono font-semibold mt-0.5" style={{ color: pos ? c.bull : c.bear }}>
                        {pos ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                        {pos ? '+' : ''}{change.toFixed(2)}%
                      </div>
                      {sinceAdded !== null && (
                        <div className="text-[10px] font-mono mt-0.5" style={{ color: sinceAdded >= 0 ? c.bull : c.bear }}>
                          Since added: {sinceAdded >= 0 ? '+' : ''}{sinceAdded.toFixed(2)}%
                        </div>
                      )}
                    </div>
                    {sparkData.length > 1 && (
                      <Sparkline data={sparkData} color={pos ? c.bull : c.bear} width={100} height={40} />
                    )}
                  </div>

                  {/* Bid / Ask + High / Low */}
                  <div className="grid grid-cols-2 gap-2 pt-3 border-t" style={{ borderColor: c.border }}>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: c.textDim }}>Bid</div>
                      <div className="text-xs font-mono font-bold" style={{ color: c.bull }}>{tick ? formatPrice(item.symbol, tick.bid) : '—'}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: c.textDim }}>Ask</div>
                      <div className="text-xs font-mono font-bold" style={{ color: c.bear }}>{tick ? formatPrice(item.symbol, tick.ask) : '—'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: c.textDim }}>Session High</div>
                      <div className="text-xs font-mono">{tick ? formatPrice(item.symbol, tick.high) : '—'}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: c.textDim }}>Session Low</div>
                      <div className="text-xs font-mono">{tick ? formatPrice(item.symbol, tick.low) : '—'}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => onTrade?.(item.symbol, 'long')} className="flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-bold transition-colors" style={{ background: `${c.bull}15`, color: c.bull }}>
                      <ArrowUp className="w-3.5 h-3.5" /> Buy
                    </button>
                    <button onClick={() => onTrade?.(item.symbol, 'short')} className="flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-bold transition-colors" style={{ background: `${c.bear}15`, color: c.bear }}>
                      <ArrowDown className="w-3.5 h-3.5" /> Sell
                    </button>
                  </div>
                  <div className="flex items-center justify-center gap-1 mt-2 text-[10px]" style={{ color: c.textDim }}>
                    Click for chart & alerts <ChevronRight className="w-3 h-3" />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ─── Detail Drawer ─────────────────────────────────────────────── */}
      {selectedSymbol && selectedInst && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/50"
            onClick={() => setSelectedSymbol(null)}
          />
          {/* Drawer */}
          <div
            className="fixed right-0 top-0 bottom-0 z-50 w-full sm:w-[560px] overflow-y-auto"
            style={{ background: c.panel, borderLeft: `1px solid ${c.border}` }}
          >
            {/* Drawer header */}
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: c.border, background: c.panel }}>
              <div className="flex items-center gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-bold">{selectedInst.symbol}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ background: c.panel2, color: c.textDim }}>
                      {selectedInst.category}
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: c.textDim }}>{selectedInst.name}</div>
                </div>
                {selectedTick && (
                  <div className="ml-4">
                    <div className="text-xl font-mono font-bold">{formatPrice(selectedInst.symbol, selectedTick.bid)}</div>
                    <div className="flex items-center gap-1 text-xs font-mono font-semibold" style={{ color: selectedTick.change >= 0 ? c.bull : c.bear }}>
                      {selectedTick.change >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                      {selectedTick.change >= 0 ? '+' : ''}{selectedTick.change.toFixed(2)}%
                    </div>
                  </div>
                )}
              </div>
              <button onClick={() => setSelectedSymbol(null)} className="p-2 rounded-lg hover:opacity-70" style={{ color: c.textDim }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Chart */}
            <div className="px-3 py-3">
              <div className="rounded-xl border overflow-hidden" style={{ borderColor: c.border }}>
                <div className="h-[340px]">
                  <CandlestickChart
                    symbol={selectedInst.symbol}
                    timeframe={drawerTimeframe}
                    onTimeframeChange={setDrawerTimeframe}
                  />
                </div>
              </div>
            </div>

            {/* OHLCV stats */}
            {selectedTick && (
              <div className="px-5 pb-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-px rounded-xl overflow-hidden border" style={{ borderColor: c.border, background: c.border }}>
                  <StatBlock label="Bid" value={formatPrice(selectedInst.symbol, selectedTick.bid)} color={c.bull} bg={c.panel} />
                  <StatBlock label="Ask" value={formatPrice(selectedInst.symbol, selectedTick.ask)} color={c.bear} bg={c.panel} />
                  <StatBlock label="High" value={formatPrice(selectedInst.symbol, selectedTick.high)} bg={c.panel} />
                  <StatBlock label="Low" value={formatPrice(selectedInst.symbol, selectedTick.low)} bg={c.panel} />
                </div>
                {selectedItem?.added_price && (
                  <div className="mt-2 text-xs text-center py-2 rounded-lg" style={{ background: c.panel2, color: c.textDim }}>
                    Added at {formatPrice(selectedInst.symbol, selectedItem.added_price)} —{' '}
                    <span style={{ color: (selectedTick.bid - selectedItem.added_price) >= 0 ? c.bull : c.bear }}>
                      {selectedTick.bid >= selectedItem.added_price ? '+' : ''}
                      {(((selectedTick.bid - selectedItem.added_price) / selectedItem.added_price) * 100).toFixed(2)}% since added
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Price Alerts section */}
            <div className="px-5 pb-4">
              <div className="flex items-center gap-2 mb-3">
                <Bell className="w-4 h-4" style={{ color: c.gold }} />
                <h3 className="text-sm font-bold">Price Alerts</h3>
                <span className="text-xs" style={{ color: c.textDim }}>({selectedAlerts.length} active)</span>
              </div>

              {/* Add alert form */}
              <div className="flex gap-2 mb-3">
                <select
                  value={alertCondition}
                  onChange={(e) => setAlertCondition(e.target.value as 'above' | 'below')}
                  className="px-2 py-2 text-sm rounded-lg border outline-none"
                  style={{ borderColor: c.border, background: c.panel2, color: c.text }}
                >
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
                <input
                  type="number"
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  placeholder="Target price"
                  className="flex-1 px-3 py-2 text-sm rounded-lg border outline-none font-mono"
                  style={{ borderColor: c.border, background: c.panel2, color: c.text }}
                />
                <button
                  onClick={addAlert}
                  disabled={addingAlert || !alertPrice}
                  className="px-4 py-2 text-sm font-bold rounded-lg transition-all disabled:opacity-40"
                  style={{ background: c.gold, color: isDark ? '#070A12' : '#1A1A2E' }}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Alert list */}
              {selectedAlerts.length === 0 ? (
                <p className="text-xs text-center py-3" style={{ color: c.textDim }}>
                  No alerts for {selectedInst.symbol}. Set a price above to get notified.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between rounded-lg border p-3"
                      style={{ borderColor: alert.triggered ? `${c.bull}40` : c.border, background: c.panel2 }}
                    >
                      <div className="flex items-center gap-2">
                        {alert.triggered ? (
                          <CheckCircle2 className="w-4 h-4" style={{ color: c.bull }} />
                        ) : (
                          <Bell className="w-4 h-4" style={{ color: c.gold }} />
                        )}
                        <div>
                          <div className="text-sm font-mono font-semibold">
                            {alert.condition === 'above' ? '↑ Above' : '↓ Below'} {formatPrice(alert.symbol, alert.target_price)}
                          </div>
                          <div className="text-[10px]" style={{ color: c.textDim }}>
                            {alert.triggered ? 'Triggered' : 'Watching'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {alert.triggered && (
                          <button
                            onClick={() => resetAlert(alert.id)}
                            className="text-xs px-2 py-1 rounded transition-colors"
                            style={{ color: c.gold }}
                          >
                            Reset
                          </button>
                        )}
                        <button
                          onClick={() => deleteAlert(alert.id)}
                          className="p-1 rounded transition-colors hover:opacity-70"
                          style={{ color: c.textDim }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Notes section */}
            <div className="px-5 pb-8">
              <div className="flex items-center gap-2 mb-3">
                <StickyNote className="w-4 h-4" style={{ color: c.gold }} />
                <h3 className="text-sm font-bold">Personal Notes</h3>
              </div>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={`Add a note about ${selectedInst.symbol}... e.g. "Watching for breakout above resistance"`
}
                rows={4}
                className="w-full px-3 py-2 text-sm rounded-lg border outline-none resize-none"
                style={{ borderColor: c.border, background: c.panel2, color: c.text }}
              />
              <button
                onClick={saveNote}
                disabled={savingNote}
                className="mt-2 px-4 py-2 text-sm font-bold rounded-lg transition-all disabled:opacity-40"
                style={{ background: c.panel2, border: `1px solid ${c.border}`, color: c.text }}
              >
                {savingNote ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Sparkline component ────────────────────────────────────────────────────

function Sparkline({ data, color, width, height }: { data: number[]; color: string; width: number; height: number }) {
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const stepX = width / (data.length - 1);

  const points = data.map((v, i) => {
    const x = i * stepX;
    const y = height - ((v - min) / range) * (height - 4) - 2;
    return `${x},${y}`;
  });

  const pathD = `M ${points.join(' L ')}`;
  const areaD = `${pathD} L ${width},${height} L 0,${height} Z`;
  const gradId = `spark-${color.replace('#', '')}`;

  return (
    <svg width={width} height={height} className="overflow-visible">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gradId})`} />
      <path d={pathD} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// ─── Summary card ────────────────────────────────────────────────────────────

function SummaryCard({
  label,
  value,
  icon: Icon,
  color,
  c,
}: {
  label: string;
  value: string;
  icon: typeof Star;
  color?: string;
  c: { panel: string; border: string; text: string; textDim: string };
}) {
  return (
    <div className="rounded-xl border p-4 flex items-center gap-3" style={{ borderColor: c.border, background: c.panel }}>
      <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: color ? `${color}15` : c.panel }}>
        <Icon className="w-5 h-5" style={{ color: color ?? c.text }} />
      </div>
      <div>
        <div className="text-lg font-bold">{value}</div>
        <div className="text-xs" style={{ color: c.textDim }}>{label}</div>
      </div>
    </div>
  );
}

// ─── Stat block ─────────────────────────────────────────────────────────────

function StatBlock({ label, value, color, bg }: { label: string; value: string; color?: string; bg: string }) {
  return (
    <div className="px-4 py-3" style={{ background: bg }}>
      <div className="text-[10px] uppercase tracking-wider" style={{ color: '#94A3B8' }}>{label}</div>
      <div className="text-sm font-mono font-bold mt-0.5" style={{ color: color ?? undefined }}>{value}</div>
    </div>
  );
}
