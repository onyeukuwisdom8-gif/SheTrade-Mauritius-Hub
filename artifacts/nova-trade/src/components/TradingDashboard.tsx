import { useState, useEffect, useMemo, useRef } from 'react';
import { Search, Plus, X, ArrowUpRight, ArrowDownRight, Wallet, TrendingUp, TrendingDown, LogOut, ChevronLeft, DollarSign, Bitcoin, Coins } from 'lucide-react';
import { INSTRUMENTS, forexEngine, formatPrice, type PriceTick, type Timeframe, type InstrumentCategory } from '@/lib/forex-engine';
import { useAuth, type LiveValuation } from '@/lib/auth-context';
import { useLiveValuation } from '@/lib/use-live-valuation';
import { useTheme } from '@/lib/theme-context';
import { supabase } from '@/lib/supabase';
import CandlestickChart from '@/components/CandlestickChart';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';
import { formatMoney } from '@/lib/money';

interface Position {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  entry_price: number;
  status: string;
  created_at: string;
  stop_loss: number | null;
  take_profit: number | null;
}

interface WatchItem {
  id: string;
  symbol: string;
}

const DEFAULT_WATCHLIST = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'BTC/USD', 'ETH/USD', 'AAPL', 'TSLA', 'NVDA'];

const CATEGORY_TABS: { id: InstrumentCategory; label: string; icon: typeof DollarSign }[] = [
  { id: 'Forex', label: 'Forex', icon: DollarSign },
  { id: 'Crypto', label: 'Crypto', icon: Bitcoin },
  { id: 'Stocks', label: 'Stocks', icon: Coins },
];

export default function TradingDashboard({ onExit, initialSymbol = 'EUR/USD', initialSide = 'long' }: { onExit: () => void; initialSymbol?: string; initialSide?: 'long' | 'short' }) {
  const { user, profile, signOut, loadDashboard } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const [selectedSymbol, setSelectedSymbol] = useState(initialSymbol);
  const [activeCategory, setActiveCategory] = useState<InstrumentCategory>('Forex');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [watchlist, setWatchlist] = useState<WatchItem[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [portfolio, setPortfolio] = useState<{
    cash_balance: number;
    available_balance: number;
    total_balance: number;
    trading_balance: number;
    starting_balance: number;
  } | null>(null);
  const [initialValuation, setInitialValuation] = useState<LiveValuation | null>(null);
  const liveValuation = useLiveValuation(initialValuation);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [orderSize, setOrderSize] = useState('10000');
  const [orderSide, setOrderSide] = useState<'long' | 'short'>(initialSide);
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const closingPositionIds = useRef(new Set<string>());
  const [closingPositionId, setClosingPositionId] = useState<string | null>(null);
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [orderMsg, setOrderMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [streamState, setStreamState] = useState(forexEngine.getConnectionState());
  const [pendingOrders, setPendingOrders] = useState<{ id: string; symbol: string; side: 'long' | 'short'; quantity: number; price: number; order_type: 'limit' }[]>([]);
  const executingPendingOrderIds = useRef(new Set<string>());

  const isFreshQuote = (tick?: PriceTick) =>
    Boolean(tick && streamState === 'connected' && Date.now() - tick.timestamp <= 5_000);

  // Theme-aware colors
  const c = useMemo(
    () => ({
      bg: isDark ? '#070A12' : '#F8FAFC',
      panel: isDark ? '#0D1320' : '#FFFFFF',
      border: isDark ? '#1A2235' : '#E2E8F0',
      text: isDark ? '#FFFFFF' : '#1F2937',
      textDim: isDark ? '#6B7280' : '#94A3B8',
      hover: isDark ? '#131A2A' : '#F1F5F9',
    }),
    [isDark],
  );

  // Subscribe to all price updates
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

  useEffect(() => forexEngine.subscribeConnection(setStreamState), []);

  // Load watchlist + positions + portfolio from Supabase
  useEffect(() => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);

    (async () => {
      const errors: string[] = [];
      // The dashboard endpoint selects the same canonical portfolio used by
      // the order/settlement transaction. Do not read an arbitrary duplicate
      // portfolio through maybeSingle().
      const dashboardResult = await loadDashboard();
      if (dashboardResult.error || !dashboardResult.data) {
        errors.push('account');
      } else {
        const account = dashboardResult.data.account;
        const port = dashboardResult.data.portfolio;
        setPortfolio({
          cash_balance: Number(account.cash_balance ?? port?.cash_balance ?? 0),
          available_balance: Number(account.available_balance ?? port?.cash_balance ?? 0),
          total_balance: Number(account.total_balance ?? port?.cash_balance ?? 0),
          trading_balance: Number(account.trading_balance ?? port?.trading_balance ?? 0),
          starting_balance: Number(port?.starting_balance ?? 0),
        });
        setInitialValuation(dashboardResult.data.valuation ?? null);
      }

      // Watchlist
      const watchlistResult = await supabase.from('watchlist_items').select('*').eq('user_id', user.id).order('sort_order');
      if (watchlistResult.error) {
        errors.push('watchlist');
      } else if (watchlistResult.data && watchlistResult.data.length > 0) {
        const wl = watchlistResult.data;
        setWatchlist(wl.map((w: any) => ({ id: w.id, symbol: w.symbol })));
      } else {
        // Seed default watchlist
        const inserts = DEFAULT_WATCHLIST.map((sym, i) => ({ user_id: user.id, symbol: sym, sort_order: i }));
        const seededResult = await supabase.from('watchlist_items').insert(inserts).select('*');
        if (seededResult.error || !seededResult.data) {
          errors.push('watchlist');
        } else {
          setWatchlist(seededResult.data.map((w: any) => ({ id: w.id, symbol: w.symbol })));
        }
      }

      // Positions
      const positionsResult = await supabase.from('positions').select('*').eq('user_id', user.id).eq('status', 'open').order('created_at', { ascending: false });
      if (positionsResult.error || !positionsResult.data) {
        errors.push('positions');
      } else {
        setPositions(positionsResult.data.map((p: any) => ({ ...p, entry_price: Number(p.entry_price) })) as Position[]);
      }

      if (errors.length > 0) {
        setLoadError('Some trading data could not be loaded. Refresh and try again before placing an order.');
      }
      setLoading(false);
    })();
  }, [user, loadAttempt]);

  // Compute portfolio value (cash + unrealized P&L)
  const portfolioStats = useMemo(() => {
    const cash = liveValuation?.cash_balance ?? portfolio?.cash_balance ?? 0;
    const unrealizedPnL = liveValuation?.unrealized_pnl ?? 0;
    const totalValue = liveValuation?.equity ?? cash + unrealizedPnL;
    const starting = portfolio?.starting_balance ?? 0;
    const totalPnL = liveValuation?.total_pnl ?? totalValue - starting;
    const totalPnLPercent = (totalPnL / starting) * 100;
    return { cash, unrealizedPnL, totalValue, totalPnL, totalPnLPercent };
  }, [liveValuation, portfolio]);

  const addSymbol = async (symbol: string) => {
    if (!user || watchlist.some((w) => w.symbol === symbol)) return;
    const { data } = await supabase.from('watchlist_items').insert({ user_id: user.id, symbol }).select('*').single();
    if (data) setWatchlist((prev) => [...prev, { id: data.id, symbol }]);
    setShowSearch(false);
    setSearchQuery('');
  };

  const removeSymbol = async (id: string) => {
    await supabase.from('watchlist_items').delete().eq('id', id);
    setWatchlist((prev) => prev.filter((w) => w.id !== id));
  };

  const placeOrder = async () => {
    if (!user || !portfolio) return;
    const size = parseFloat(orderSize);
    if (!size || size <= 0) {
      setOrderMsg({ type: 'error', text: 'Enter a valid order size' });
      return;
    }

    const tick = prices.get(selectedSymbol);
    if (orderType === 'market' && !tick) {
      setOrderMsg({ type: 'error', text: 'No price available for this instrument' });
      return;
    }
    if (orderType === 'market' && !isFreshQuote(tick)) {
      setOrderMsg({ type: 'error', text: 'Live prices are temporarily unavailable. Trading is paused until the market stream reconnects.' });
      return;
    }

    if (orderType === 'limit') {
      const lmtPrice = parseFloat(limitPrice);
      if (!lmtPrice || lmtPrice <= 0) {
        setOrderMsg({ type: 'error', text: 'Enter a valid limit price' });
        return;
      }

      // Insert pending order
      const { data: newOrder, error: newOrderError } = await supabase.rpc('record_pending_order', {
        p_symbol: selectedSymbol, p_side: orderSide, p_order_type: 'limit',
        p_quantity: size, p_price: lmtPrice,
      });

      if (newOrderError || !newOrder) {
        setOrderMsg({ type: 'error', text: newOrderError?.message || 'The limit order could not be placed.' });
      } else {
        setPendingOrders((prev) => [...prev, newOrder as typeof prev[number]]);
        setOrderMsg({ type: 'success', text: `Limit order placed: ${orderSide === 'long' ? 'Buy' : 'Sell'} ${size.toLocaleString()} ${selectedSymbol} @ ${formatPrice(selectedSymbol, lmtPrice)}` });
        setTimeout(() => setOrderMsg(null), 4000);
      }
      return;
    }

    // Market order
    const entryPrice = orderSide === 'long' ? tick!.ask : tick!.bid;

    // Use server-side RPC for atomic position creation + balance update
    const { data: rpcResult, error: rpcError } = await supabase.rpc('open_position', {
      p_symbol: selectedSymbol,
      p_side: orderSide,
      p_size: size,
      p_entry_price: entryPrice,
    });

    if (rpcError || !rpcResult?.success) {
      await supabase.rpc('record_rejected_order', {
        p_symbol: selectedSymbol, p_side: orderSide, p_order_type: 'market',
        p_quantity: size, p_price: entryPrice,
        p_rejection_reason: (rpcError as { message?: string })?.message || 'Order failed',
      });
      setOrderMsg({ type: 'error', text: (rpcError as { message?: string })?.message || 'Order failed' });
      return;
    }

    const newPosId = rpcResult.position_id as string;
    const newCash = Number(rpcResult.new_cash);
    const serverEntryPrice = Number(rpcResult.entry_price ?? entryPrice);

    // Update SL/TP if provided (RPC doesn't handle these)
    let riskError = false;
    if (stopLoss || takeProfit) {
      const riskResult = await supabase.rpc('update_position_risk', {
        p_position_id: newPosId,
        p_stop_loss: stopLoss ? Number(stopLoss) : null,
        p_take_profit: takeProfit ? Number(takeProfit) : null,
      });
      riskError = Boolean(riskResult.error);
    }

    setPositions((prev) => [{
      id: newPosId,
      symbol: selectedSymbol,
      side: orderSide,
      size,
      entry_price: serverEntryPrice,
      status: 'open',
      created_at: new Date().toISOString(),
      stop_loss: riskError ? null : (stopLoss ? Number(stopLoss) : null),
      take_profit: riskError ? null : (takeProfit ? Number(takeProfit) : null),
    } as Position, ...prev]);
    setPortfolio({
      ...portfolio,
      cash_balance: Number(rpcResult.new_cash ?? newCash),
      available_balance: Number(rpcResult.new_available ?? rpcResult.new_cash ?? newCash),
      total_balance: Number(rpcResult.new_total ?? rpcResult.new_cash ?? newCash),
      trading_balance: Number(rpcResult.new_trading ?? portfolio.trading_balance),
    });

    setOrderMsg({
      type: riskError ? 'error' : 'success',
      text: riskError
        ? 'Order executed, but the stop-loss/take-profit values were not accepted for the server execution price.'
        : `${orderSide === 'long' ? 'Bought' : 'Sold'} ${size.toLocaleString()} ${selectedSymbol} @ ${formatPrice(selectedSymbol, serverEntryPrice)}`,
    });
    setStopLoss('');
    setTakeProfit('');
    setTimeout(() => setOrderMsg(null), 4000);
  };

  // Check pending limit orders against current prices for auto-execution
  useEffect(() => {
    if (!user || !portfolio || streamState !== 'connected' || pendingOrders.length === 0) return;
    pendingOrders.forEach((ord) => {
      const tick = prices.get(ord.symbol);
      if (!tick || !isFreshQuote(tick)) return;
      const shouldExecute =
        ord.side === 'long'
          ? tick.ask <= ord.price
          : tick.bid >= ord.price;
      if (shouldExecute) {
        executePendingOrder(ord);
      }
    });
  }, [prices, pendingOrders, user, portfolio, streamState]);

  const executePendingOrder = async (ord: { id: string; symbol: string; side: 'long' | 'short'; quantity: number; price: number; order_type: 'limit' }) => {
    if (!user || !portfolio || executingPendingOrderIds.current.has(ord.id)) return;
    executingPendingOrderIds.current.add(ord.id);
    const entryPrice = ord.price;

    try {
      const { data: rpcResult, error: rpcError } = await supabase.rpc('execute_pending_order', { p_order_id: ord.id });

      if (rpcError || !rpcResult?.success) {
        setOrderMsg({ type: 'error', text: rpcError?.message || rpcResult?.error || 'A pending order could not be executed. It remains pending.' });
        return;
      }

      const newPosId = rpcResult.position_id as string;
      const newCash = Number(rpcResult.new_cash);
      const executionPrice = Number(rpcResult.execution_price ?? entryPrice);

      setPositions((prev) => [{
        id: newPosId,
        symbol: ord.symbol,
        side: ord.side,
        size: ord.quantity,
        entry_price: executionPrice,
        status: 'open',
        created_at: new Date().toISOString(),
        stop_loss: null,
        take_profit: null,
      } as Position, ...prev]);
      setPortfolio({
        ...portfolio,
        cash_balance: Number(rpcResult.new_cash ?? newCash),
        available_balance: Number(rpcResult.new_available ?? rpcResult.new_cash ?? newCash),
        total_balance: Number(rpcResult.new_total ?? rpcResult.new_cash ?? newCash),
        trading_balance: Number(rpcResult.new_trading ?? portfolio.trading_balance),
      });
      setPendingOrders((prev) => prev.filter((o) => o.id !== ord.id));
    } finally {
      executingPendingOrderIds.current.delete(ord.id);
    }
  };

  const cancelPendingOrder = async (ordId: string) => {
    await supabase.rpc('cancel_pending_order', { p_order_id: ordId });
    setPendingOrders((prev) => prev.filter((o) => o.id !== ordId));
  };

  // Load pending orders on mount
  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase.from('orders').select('*').eq('user_id', user.id).eq('status', 'pending');
      if (data) setPendingOrders(data as typeof pendingOrders);
    })();
  }, [user]);

  const closePosition = async (pos: Position) => {
    if (!user || closingPositionIds.current.has(pos.id)) return;
    closingPositionIds.current.add(pos.id);
    setClosingPositionId(pos.id);
    setOrderMsg(null);
    const tick = prices.get(pos.symbol);
    if (!tick) {
      closingPositionIds.current.delete(pos.id);
      setClosingPositionId(null);
      setOrderMsg({ type: 'error', text: `A current ${pos.symbol} price is not available. Try again shortly.` });
      return;
    }
    const valued = liveValuation?.positions.find((item) => item.id === pos.id);
    if (!valued) {
      closingPositionIds.current.delete(pos.id);
      setClosingPositionId(null);
      setOrderMsg({ type: 'error', text: `A current ${pos.symbol} valuation is not available. Try again shortly.` });
      return;
    }
    const exitPrice = pos.side === 'long' ? valued.bid : valued.ask;

    // Use server-side RPC for atomic position close + balance update
    const { data: rpcResult, error: rpcError } = await supabase.rpc('close_position', {
      p_position_id: pos.id,
      p_exit_price: exitPrice,
    });
    if (rpcError || !rpcResult?.success) {
      closingPositionIds.current.delete(pos.id);
      setClosingPositionId(null);
      setOrderMsg({ type: 'error', text: rpcError?.message || rpcResult?.error || 'The position could not be closed.' });
      return;
    }

    if (portfolio) {
      const newCash = Number(rpcResult.new_cash);
      setPortfolio({
        ...portfolio,
        cash_balance: Number(rpcResult.new_cash ?? newCash),
        available_balance: Number(rpcResult.new_available ?? rpcResult.new_cash ?? newCash),
        total_balance: Number(rpcResult.new_total ?? rpcResult.new_cash ?? newCash),
        trading_balance: Number(rpcResult.new_trading ?? portfolio.trading_balance),
      });
    }

    setPositions((prev) => prev.filter((p) => p.id !== pos.id));
    closingPositionIds.current.delete(pos.id);
    setClosingPositionId(null);
    setOrderMsg({
      type: 'success',
      text: `${pos.side === 'long' ? 'Sold long' : 'Bought short to cover'} ${pos.size.toLocaleString()} ${pos.symbol}.`,
    });
  };

  useEffect(() => {
    if (!user || !portfolio) return;
    positions.forEach((pos) => {
      const tick = prices.get(pos.symbol);
      if (!tick) return;
      const triggerStop = pos.stop_loss !== null && (pos.side === 'long' ? tick.bid <= pos.stop_loss : tick.ask >= pos.stop_loss);
      const triggerTarget = pos.take_profit !== null && (pos.side === 'long' ? tick.bid >= pos.take_profit : tick.ask <= pos.take_profit);
      if (triggerStop || triggerTarget) void closePosition(pos);
    });
  }, [prices, positions, portfolio]);

  const handleSignOut = async () => {
    await signOut();
    onExit();
  };

  const filteredInstruments = INSTRUMENTS.filter(
    (i) => i.category === activeCategory && (i.symbol.toLowerCase().includes(searchQuery.toLowerCase()) || i.name.toLowerCase().includes(searchQuery.toLowerCase())),
  );

  const categoryWatchlist = watchlist.filter((w) => {
    const inst = INSTRUMENTS.find((i) => i.symbol === w.symbol);
    return inst?.category === activeCategory;
  });

  const handleCategoryChange = (cat: InstrumentCategory) => {
    setActiveCategory(cat);
    const firstInCat = INSTRUMENTS.find((i) => i.category === cat);
    if (firstInCat) setSelectedSymbol(firstInCat.symbol);
  };

  const selectedPrice = prices.get(selectedSymbol);
  const selectedQuoteFresh = isFreshQuote(selectedPrice);

  const fmtMoney = (v: number) => formatMoney(v, currency);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: c.bg }}>
        <div className="text-center">
          <div className="animate-spin w-10 h-10 border-2 border-gold-300 border-t-transparent rounded-full mx-auto mb-4"></div>
          <p style={{ color: c.textDim }} className="text-sm">Loading trading dashboard...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: c.bg }}>
        <div className="max-w-md text-center">
          <p className="text-lg font-semibold mb-2" style={{ color: c.text }}>Trading data unavailable</p>
          <p className="text-sm mb-5" style={{ color: c.textDim }}>{loadError}</p>
          <button
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            className="px-4 py-2 rounded-lg text-sm font-semibold"
            style={{ background: '#D4A843', color: '#111827' }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: c.bg }}>
      {/* Top bar */}
      <header className="flex items-center justify-between px-3 sm:px-4 py-2.5 border-b shrink-0" style={{ borderColor: c.border, background: c.panel }}>
        <div className="flex items-center gap-3">
          <button onClick={onExit} className="flex items-center gap-1 text-xs font-medium hover:opacity-70 transition-opacity" style={{ color: c.textDim }}>
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Back to site</span>
          </button>
          <div className="hidden sm:block">
            <SheTradeLogoSVG height={32} variant="full" />
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* Portfolio summary */}
          <div className="hidden md:flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5" style={{ color: c.textDim }} />
              <span style={{ color: c.textDim }}>Equity:</span>
              <span className="font-mono font-bold" style={{ color: c.text }}>{fmtMoney(portfolioStats.totalValue)}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {portfolioStats.totalPnL >= 0 ? <TrendingUp className="w-3.5 h-3.5 text-bull" /> : <TrendingDown className="w-3.5 h-3.5 text-bear" />}
              <span className="font-mono font-bold" style={{ color: portfolioStats.totalPnL >= 0 ? '#16C784' : '#EA3943' }}>
                {portfolioStats.totalPnL >= 0 ? '+' : ''}{fmtMoney(portfolioStats.totalPnL)} ({portfolioStats.totalPnLPercent.toFixed(2)}%)
              </span>
            </div>
          </div>

          {/* Theme toggle */}
          <button onClick={toggleTheme} className="p-2 rounded-lg border transition-colors" style={{ borderColor: c.border, color: c.textDim }}
            title="Toggle theme">
            {isDark ? (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
            )}
          </button>

          {/* Sign out */}
          <button onClick={handleSignOut} className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors" style={{ borderColor: c.border, color: c.textDim }}>
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {/* Mobile portfolio bar */}
      <div className="md:hidden flex items-center justify-around px-3 py-2 border-b text-xs" style={{ borderColor: c.border, background: c.panel }}>
        <div>
          <span style={{ color: c.textDim }}>Equity: </span>
          <span className="font-mono font-bold" style={{ color: c.text }}>{fmtMoney(portfolioStats.totalValue)}</span>
        </div>
        <div className="font-mono font-bold" style={{ color: portfolioStats.totalPnL >= 0 ? '#16C784' : '#EA3943' }}>
          {portfolioStats.totalPnL >= 0 ? '+' : ''}{fmtMoney(portfolioStats.totalPnL)} ({portfolioStats.totalPnLPercent.toFixed(2)}%)
        </div>
      </div>

      {/* Main 3-column layout */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Watchlist */}
        <aside className="w-full lg:w-64 xl:w-72 shrink-0 border-b lg:border-b-0 lg:border-r flex flex-col" style={{ borderColor: c.border, background: c.panel, maxHeight: '40vh' }}>
          {/* Asset category selector */}
          <div className="flex border-b" style={{ borderColor: c.border }}>
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => handleCategoryChange(tab.id)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold transition-colors border-b-2"
                style={{
                  borderColor: activeCategory === tab.id ? '#D4A843' : 'transparent',
                  color: activeCategory === tab.id ? '#D4A843' : c.textDim,
                }}
              >
                <tab.icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between px-3 py-2.5 border-b" style={{ borderColor: c.border }}>
            <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>{activeCategory} Watchlist</h3>
            <button onClick={() => setShowSearch(!showSearch)} className="p-1 rounded hover:opacity-70" style={{ color: c.textDim }}>
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {showSearch && (
            <div className="px-3 py-2 border-b" style={{ borderColor: c.border }}>
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: c.textDim }} />
                <input
                  autoFocus
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search instruments..."
                  className="w-full pl-7 pr-2 py-1.5 text-xs rounded-lg border outline-none"
                  style={{ borderColor: c.border, background: c.bg, color: c.text }}
                />
              </div>
              <div className="mt-2 max-h-48 overflow-y-auto space-y-0.5">
                {filteredInstruments.map((inst) => (
                  <button
                    key={inst.symbol}
                    onClick={() => addSymbol(inst.symbol)}
                    className="w-full flex items-center justify-between px-2 py-1.5 text-xs rounded hover:opacity-80"
                    style={{ background: c.hover, color: c.text }}
                  >
                    <span className="font-medium">{inst.symbol}</span>
                    <span style={{ color: c.textDim }} className="text-[10px]">{inst.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {categoryWatchlist.map((item) => {
              const tick = prices.get(item.symbol);
              const isSelected = selectedSymbol === item.symbol;
              const pos = positions.find((p) => p.symbol === item.symbol);
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedSymbol(item.symbol)}
                  className="group flex items-center justify-between px-3 py-2.5 cursor-pointer border-b transition-colors"
                  style={{ borderColor: c.border, background: isSelected ? c.hover : 'transparent' }}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold" style={{ color: c.text }}>{item.symbol}</span>
                      {pos && <span className="w-1.5 h-1.5 rounded-full bg-gold-300"></span>}
                    </div>
                    {tick && (
                      <div className="text-[10px] font-mono" style={{ color: tick.change >= 0 ? '#16C784' : '#EA3943' }}>
                        {formatPrice(item.symbol, tick.bid)} {tick.change >= 0 ? '+' : ''}{tick.change.toFixed(2)}%
                      </div>
                    )}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); removeSymbol(item.id); }}
                    className="opacity-0 group-hover:opacity-100 p-1 transition-opacity"
                    style={{ color: c.textDim }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            {categoryWatchlist.length === 0 && (
              <div className="px-3 py-8 text-center">
                <p className="text-xs" style={{ color: c.textDim }}>No {activeCategory} items in watchlist</p>
                <button onClick={() => setShowSearch(true)} className="mt-2 text-xs text-gold-300 hover:underline">Add instruments</button>
              </div>
            )}
          </div>
        </aside>

        {/* Center: Chart */}
        <main className="flex-1 flex flex-col overflow-hidden" style={{ background: c.panel }}>
          <div className="flex-1 min-h-[300px] lg:min-h-0">
            <CandlestickChart symbol={selectedSymbol} timeframe={timeframe} onTimeframeChange={setTimeframe} />
          </div>

          {/* Bottom: Positions table */}
          <div className="shrink-0 border-t" style={{ borderColor: c.border, maxHeight: '30vh' }}>
            <div className="px-3 py-2 border-b flex items-center justify-between" style={{ borderColor: c.border }}>
              <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Open Positions</h3>
              <span className="text-[10px]" style={{ color: c.textDim }}>{positions.length} open</span>
            </div>
            <div className="overflow-x-auto">
              {positions.length === 0 ? (
                <div className="px-3 py-6 text-center">
                  <p className="text-xs" style={{ color: c.textDim }}>No open positions. Place an order to start trading.</p>
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b" style={{ color: c.textDim, borderBottom: `1px solid ${c.border}` }}>
                      <th className="text-left px-3 py-1.5 font-medium">Symbol</th>
                      <th className="text-left px-2 py-1.5 font-medium">Side</th>
                      <th className="text-right px-2 py-1.5 font-medium">Size</th>
                      <th className="text-right px-2 py-1.5 font-medium hidden sm:table-cell">Entry</th>
                      <th className="text-right px-2 py-1.5 font-medium hidden sm:table-cell">Current</th>
                      <th className="text-right px-2 py-1.5 font-medium">P&L</th>
                      <th className="text-right px-3 py-1.5 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {positions.map((pos) => {
                      const valued = liveValuation?.positions.find((item) => item.id === pos.id);
                      const current = valued?.mark_price ?? pos.entry_price;
                      const pnl = valued?.unrealized_pnl ?? 0;
                      return (
                        <tr key={pos.id} className="border-b" style={{ borderBottom: `1px solid ${c.border}`, color: c.text }}>
                          <td className="px-3 py-2 font-bold">{pos.symbol}</td>
                          <td className="px-2 py-2">
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold"
                              style={{ background: pos.side === 'long' ? 'rgba(22,199,132,0.15)' : 'rgba(234,57,67,0.15)', color: pos.side === 'long' ? '#16C784' : '#EA3943' }}>
                              {pos.side === 'long' ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                              {pos.side}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right font-mono">{pos.size.toLocaleString()}</td>
                          <td className="px-2 py-2 text-right font-mono hidden sm:table-cell">{formatPrice(pos.symbol, pos.entry_price)}</td>
                          <td className="px-2 py-2 text-right font-mono hidden sm:table-cell">{formatPrice(pos.symbol, current)}</td>
                          <td className="px-2 py-2 text-right font-mono font-bold" style={{ color: pnl >= 0 ? '#16C784' : '#EA3943' }}>
                            {pnl >= 0 ? '+' : ''}{fmtMoney(pnl)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              onClick={() => closePosition(pos)}
                              disabled={closingPositionId === pos.id}
                              className="px-2 py-1 text-[10px] font-bold rounded border hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
                              style={{
                                borderColor: pos.side === 'long' ? '#EA3943' : '#16C784',
                                color: pos.side === 'long' ? '#EA3943' : '#16C784',
                              }}
                              title={pos.side === 'long' ? 'Sell this long position' : 'Buy to cover this short position'}
                            >
                              {closingPositionId === pos.id
                                ? 'Closing…'
                                : pos.side === 'long'
                                  ? 'Sell Long'
                                  : 'Buy Short to Cover'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </main>

        {/* Right: Order panel */}
        <aside className="w-full lg:w-72 xl:w-80 shrink-0 border-t lg:border-t-0 lg:border-l flex flex-col" style={{ borderColor: c.border, background: c.panel }}>
          {/* Symbol header */}
          <div className="px-4 py-3 border-b" style={{ borderColor: c.border }}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-bold" style={{ color: c.text }}>{selectedSymbol}</span>
              {selectedPrice && (
                <span className="text-sm font-mono font-bold" style={{ color: c.text }}>
                  {formatPrice(selectedSymbol, selectedPrice.bid)}
                </span>
              )}
            </div>
            {selectedPrice && (
              <div className="flex items-center gap-3 text-xs">
                <span style={{ color: c.textDim }}>Bid: <span className="font-mono" style={{ color: '#16C784' }}>{formatPrice(selectedSymbol, selectedPrice.bid)}</span></span>
                <span style={{ color: c.textDim }}>Ask: <span className="font-mono" style={{ color: '#EA3943' }}>{formatPrice(selectedSymbol, selectedPrice.ask)}</span></span>
              </div>
            )}
            {streamState !== 'connected' && (
              <p className="mt-2 text-[11px]" style={{ color: '#D4A843' }}>
                {streamState === 'connecting'
                  ? 'Connecting to live market prices…'
                  : 'Live market prices are unavailable. Market trading is paused until reconnection.'}
              </p>
            )}
          </div>

          {/* Order form */}
          <div className="p-4 space-y-4">
            <div>
              <label className="text-xs font-medium mb-1.5 block" style={{ color: c.textDim }}>Direction</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setOrderSide('long')}
                  className="py-2.5 rounded-lg text-sm font-bold transition-all"
                  style={{
                    background: orderSide === 'long' ? 'rgba(22,199,132,0.15)' : 'transparent',
                    border: `1px solid ${orderSide === 'long' ? '#16C784' : c.border}`,
                    color: orderSide === 'long' ? '#16C784' : c.textDim,
                  }}
                >
                  Buy / Long
                </button>
                <button
                  onClick={() => setOrderSide('short')}
                  className="py-2.5 rounded-lg text-sm font-bold transition-all"
                  style={{
                    background: orderSide === 'short' ? 'rgba(234,57,67,0.15)' : 'transparent',
                    border: `1px solid ${orderSide === 'short' ? '#EA3943' : c.border}`,
                    color: orderSide === 'short' ? '#EA3943' : c.textDim,
                  }}
                >
                  Sell / Short
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium mb-1.5 block" style={{ color: c.textDim }}>Order Type</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setOrderType('market')}
                  className="py-2 rounded-lg text-xs font-bold transition-all"
                  style={{
                    background: orderType === 'market' ? 'rgba(212,168,67,0.15)' : 'transparent',
                    border: `1px solid ${orderType === 'market' ? '#D4A843' : c.border}`,
                    color: orderType === 'market' ? '#D4A843' : c.textDim,
                  }}
                >
                  Market
                </button>
                <button
                  onClick={() => setOrderType('limit')}
                  className="py-2 rounded-lg text-xs font-bold transition-all"
                  style={{
                    background: orderType === 'limit' ? 'rgba(212,168,67,0.15)' : 'transparent',
                    border: `1px solid ${orderType === 'limit' ? '#D4A843' : c.border}`,
                    color: orderType === 'limit' ? '#D4A843' : c.textDim,
                  }}
                >
                  Limit
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium mb-1.5 block" style={{ color: c.textDim }}>Size (units)</label>
              <input
                type="number"
                value={orderSize}
                onChange={(e) => setOrderSize(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border outline-none font-mono"
                style={{ borderColor: c.border, background: c.bg, color: c.text }}
              />
              <div className="flex gap-1.5 mt-2">
                {['100', '250', '500', '1,000'].map((s) => (
                  <button
                    key={s}
                    onClick={() => setOrderSize(s.replace(/,/g, ''))}
                    className="flex-1 py-1 text-[10px] rounded border transition-colors"
                    style={{ borderColor: c.border, color: c.textDim }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {orderType === 'market' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-medium mb-1.5 block" style={{ color: c.textDim }}>Stop loss</label>
                  <input type="number" step="any" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} placeholder="Optional" className="w-full px-2.5 py-2 text-xs rounded-lg border outline-none font-mono" style={{ borderColor: c.border, background: c.bg, color: c.text }} />
                </div>
                <div>
                  <label className="text-[10px] font-medium mb-1.5 block" style={{ color: c.textDim }}>Take profit</label>
                  <input type="number" step="any" value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} placeholder="Optional" className="w-full px-2.5 py-2 text-xs rounded-lg border outline-none font-mono" style={{ borderColor: c.border, background: c.bg, color: c.text }} />
                </div>
              </div>
            )}

            {orderType === 'limit' && (
              <div>
                <label className="text-xs font-medium mb-1.5 block" style={{ color: c.textDim }}>Limit Price</label>
                <input
                  type="number"
                  step="any"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  placeholder={selectedPrice ? formatPrice(selectedSymbol, orderSide === 'long' ? selectedPrice.ask : selectedPrice.bid) : '0.00'}
                  className="w-full px-3 py-2 text-sm rounded-lg border outline-none font-mono"
                  style={{ borderColor: c.border, background: c.bg, color: c.text }}
                />
                <p className="text-[10px] mt-1" style={{ color: c.textDim }}>
                  {orderSide === 'long'
                    ? 'Executes when ask price drops to or below your limit.'
                    : 'Executes when bid price rises to or above your limit.'}
                </p>
              </div>
            )}

            {selectedPrice && (
              <div className="space-y-1.5 py-2 border-y" style={{ borderColor: c.border }}>
                <div className="flex justify-between text-xs">
                  <span style={{ color: c.textDim }}>{orderType === 'limit' ? 'Market Price' : 'Entry Price'}</span>
                  <span className="font-mono" style={{ color: c.text }}>
                    {formatPrice(selectedSymbol, orderSide === 'long' ? selectedPrice.ask : selectedPrice.bid)}
                  </span>
                </div>
                {orderType === 'limit' && limitPrice && (
                  <div className="flex justify-between text-xs">
                    <span style={{ color: c.textDim }}>Limit Price</span>
                    <span className="font-mono" style={{ color: '#D4A843' }}>
                      {formatPrice(selectedSymbol, parseFloat(limitPrice))}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-xs">
                  <span style={{ color: c.textDim }}>Estimated Cost</span>
                  <span className="font-mono" style={{ color: c.text }}>
                    {fmtMoney((orderType === 'limit' && limitPrice ? parseFloat(limitPrice) : (orderSide === 'long' ? selectedPrice.ask : selectedPrice.bid)) * parseFloat(orderSize || '0'))}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span style={{ color: c.textDim }}>Available Cash</span>
                  <span className="font-mono" style={{ color: c.text }}>{fmtMoney(portfolioStats.cash)}</span>
                </div>
              </div>
            )}

            <button
              onClick={placeOrder}
              disabled={!portfolio || (orderType === 'market' && !selectedQuoteFresh)}
              className="w-full py-3 rounded-xl text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                background: orderSide === 'long'
                  ? 'linear-gradient(135deg, #16C784, #0FA866)'
                  : 'linear-gradient(135deg, #EA3943, #C42A33)',
                color: '#FFFFFF',
              }}
            >
              {orderType === 'limit' ? 'Place Limit Order' : `${orderSide === 'long' ? 'Buy' : 'Sell'} ${selectedSymbol}`}
            </button>

            {/* Pending orders */}
            {pendingOrders.length > 0 && (
              <div className="space-y-2 pt-2 border-t" style={{ borderColor: c.border }}>
                <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: c.textDim }}>
                  Pending Orders ({pendingOrders.length})
                </h4>
                {pendingOrders.map((ord) => (
                  <div key={ord.id} className="flex items-center justify-between p-2.5 rounded-lg" style={{ background: c.bg, border: `1px solid ${c.border}` }}>
                    <div>
                      <div className="text-xs font-bold" style={{ color: c.text }}>
                        {ord.side === 'long' ? 'Buy' : 'Sell'} {ord.quantity.toLocaleString()} {ord.symbol}
                      </div>
                      <div className="text-[10px]" style={{ color: c.textDim }}>
                        @ {formatPrice(ord.symbol, ord.price)}
                      </div>
                    </div>
                    <button
                      onClick={() => cancelPendingOrder(ord.id)}
                      className="text-[10px] font-bold px-2 py-1 rounded border transition-colors"
                      style={{ borderColor: '#EA3943', color: '#EA3943' }}
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}

            {orderMsg && (
              <div
                className="text-xs px-3 py-2 rounded-lg"
                style={{
                  background: orderMsg.type === 'success' ? 'rgba(22,199,132,0.1)' : 'rgba(234,57,67,0.1)',
                  color: orderMsg.type === 'success' ? '#16C784' : '#EA3943',
                }}
              >
                {orderMsg.text}
              </div>
            )}
          </div>

          {/* Account summary */}
          <div className="mt-auto p-4 border-t space-y-2" style={{ borderColor: c.border }}>
            <h4 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: c.textDim }}>Account</h4>
            <div className="flex justify-between text-xs">
              <span style={{ color: c.textDim }}>Cash Balance</span>
              <span className="font-mono font-bold" style={{ color: c.text }}>{fmtMoney(portfolioStats.cash)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span style={{ color: c.textDim }}>Unrealized P&L</span>
              <span className="font-mono font-bold" style={{ color: portfolioStats.unrealizedPnL >= 0 ? '#16C784' : '#EA3943' }}>
                {portfolioStats.unrealizedPnL >= 0 ? '+' : ''}{fmtMoney(portfolioStats.unrealizedPnL)}
              </span>
            </div>
            <div className="flex justify-between text-xs pt-2 border-t" style={{ borderColor: c.border }}>
              <span style={{ color: c.textDim }}>Total Equity</span>
              <span className="font-mono font-bold text-sm" style={{ color: c.text }}>{fmtMoney(portfolioStats.totalValue)}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
