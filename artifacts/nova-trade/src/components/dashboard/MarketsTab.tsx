import { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  ArrowUp,
  ArrowDown,
  Search,
  DollarSign,
  Bitcoin,
  Coins,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import { supabase } from '@/lib/supabase';
import {
  INSTRUMENTS,
  forexEngine,
  formatPrice,
  generateCandles,
  loadInstrumentsFromDB,
  onInstrumentsChanged,
  type PriceTick,
  type Timeframe,
  type Candle,
  type Instrument,
} from '@/lib/forex-engine';
import CandlestickChart from '@/components/CandlestickChart';
import { formatMoney } from '@/lib/money';

type MarketTab = 'Forex' | 'Crypto' | 'Stocks';

const TABS: { id: MarketTab; label: string; icon: typeof DollarSign }[] = [
  { id: 'Forex', label: 'Forex', icon: DollarSign },
  { id: 'Crypto', label: 'Crypto', icon: Bitcoin },
  { id: 'Stocks', label: 'Stocks', icon: Coins },
];

interface Position {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  entry_price: number;
  status: string;
  created_at: string;
}

export default function MarketsTab() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [activeTab, setActiveTab] = useState<MarketTab>('Forex');
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [candles, setCandles] = useState<Map<string, Candle[]>>(new Map());
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<'symbol' | 'price' | 'change' | 'volume'>('volume');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [portfolio, setPortfolio] = useState<{ cash_balance: number; starting_balance: number } | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [orderSide, setOrderSide] = useState<'long' | 'short'>('long');
  const [orderSize, setOrderSize] = useState('10000');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [orderMsg, setOrderMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [instruments, setInstruments] = useState<Instrument[]>(INSTRUMENTS);

  const c = useMemo(
    () => ({
      bg: isDark ? '#070A12' : '#F8FAFC',
      panel: isDark ? '#0D1320' : '#FFFFFF',
      panel2: isDark ? '#10182A' : '#F1F5F9',
      border: isDark ? '#1A2235' : '#E2E8F0',
      text: isDark ? '#FFFFFF' : '#1F2937',
      textDim: isDark ? '#6B7280' : '#94A3B8',
      hover: isDark ? '#131A2A' : '#F1F5F9',
    }),
    [isDark],
  );

  // Load instruments from DB (admin-controlled) and subscribe to changes
  useEffect(() => {
    loadInstrumentsFromDB();
    const unsub = onInstrumentsChanged((updated) => setInstruments(updated));
    return unsub;
  }, []);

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

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [portRes, posRes] = await Promise.all([
        supabase.from('portfolios').select('cash_balance, starting_balance').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1).maybeSingle(),
        supabase.from('positions').select('id, symbol, side, size, entry_price, status, created_at').eq('user_id', user.id).eq('status', 'open').order('created_at', { ascending: false }),
      ]);
      if (portRes.data) {
        setPortfolio({ cash_balance: Number(portRes.data.cash_balance), starting_balance: Number(portRes.data.starting_balance) });
      } else if (!portRes.error) {
        const { data: np } = await supabase.from('portfolios').insert({ user_id: user.id, cash_balance: 0, starting_balance: 0 }).select('cash_balance, starting_balance').maybeSingle();
        if (np) setPortfolio({ cash_balance: Number(np.cash_balance), starting_balance: Number(np.starting_balance) });
      }
      if (posRes.data) setPositions(posRes.data as Position[]);
      setLoading(false);
    })();
  }, [user]);

  // Generate / update candles for all instruments in active tab
  useEffect(() => {
    const tabInstruments = instruments.filter((i) => i.category === activeTab);
    setCandles((prev) => {
      const next = new Map(prev);
      for (const inst of tabInstruments) {
        if (!next.has(inst.symbol)) {
          next.set(inst.symbol, generateCandles(inst.symbol, timeframe, 60));
        }
      }
      return next;
    });
  }, [activeTab, timeframe]);

  // Live-update candles from ticks
  useEffect(() => {
    const unsub = forexEngine.subscribeAll((tick) => {
      const inst = instruments.find((i) => i.symbol === tick.symbol);
      if (!inst || inst.category !== activeTab) return;
      setCandles((prev) => {
        const existing = prev.get(tick.symbol);
        if (!existing) return prev;
        const updated = updateLastCandle(existing, tick, timeframe);
        if (updated === existing) return prev;
        const next = new Map(prev);
        next.set(tick.symbol, updated);
        return next;
      });
    });
    return unsub;
  }, [activeTab, timeframe]);

  const tabInstruments = useMemo(
    () => instruments.filter((i) => i.category === activeTab),
    [instruments, activeTab],
  );

  const filteredInstruments = useMemo(() => {
    let list = tabInstruments;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((i) => i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q));
    }
    const sorted = [...list].sort((a, b) => {
      const ta = prices.get(a.symbol);
      const tb = prices.get(b.symbol);
      let av = 0;
      let bv = 0;
      if (sortKey === 'symbol') {
        return sortDir === 'asc' ? a.symbol.localeCompare(b.symbol) : b.symbol.localeCompare(a.symbol);
      }
      if (sortKey === 'price') {
        av = ta?.bid ?? a.basePrice;
        bv = tb?.bid ?? b.basePrice;
      } else if (sortKey === 'change') {
        av = ta?.change ?? 0;
        bv = tb?.change ?? 0;
      } else if (sortKey === 'volume') {
        const ca = candles.get(a.symbol);
        const cb = candles.get(b.symbol);
        av = ca && ca.length > 0 ? ca[ca.length - 1].volume : 0;
        bv = cb && cb.length > 0 ? cb[cb.length - 1].volume : 0;
      }
      return sortDir === 'asc' ? av - bv : bv - av;
    });
    return sorted;
  }, [tabInstruments, search, sortKey, sortDir, prices, candles]);

  const selectedInst = instruments.find((i) => i.symbol === selectedSymbol);
  const selectedPrice = selectedSymbol ? prices.get(selectedSymbol) : undefined;
  const selectedCandles = selectedSymbol ? candles.get(selectedSymbol) ?? [] : [];

  const volume24h = useMemo(() => {
    if (selectedCandles.length === 0) return 0;
    return selectedCandles.slice(-24).reduce((sum, c) => sum + c.volume, 0);
  }, [selectedCandles]);

  const high24h = useMemo(() => {
    if (selectedCandles.length === 0) return 0;
    return Math.max(...selectedCandles.slice(-24).map((c) => c.high));
  }, [selectedCandles]);

  const low24h = useMemo(() => {
    if (selectedCandles.length === 0) return 0;
    return Math.min(...selectedCandles.slice(-24).map((c) => c.low));
  }, [selectedCandles]);

  const toggleSort = (key: typeof sortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const placeOrder = async () => {
    if (!user || !portfolio || !selectedSymbol || !selectedPrice) return;
    const size = parseFloat(orderSize);
    if (!size || size <= 0) {
      setOrderMsg({ type: 'error', text: 'Enter a valid order size' });
      return;
    }
    const entryPrice = orderSide === 'long' ? selectedPrice.ask : selectedPrice.bid;
    const sl = stopLoss ? parseFloat(stopLoss) : null;
    const tp = takeProfit ? parseFloat(takeProfit) : null;

    if (orderSide === 'long') {
      if (sl !== null && sl >= entryPrice) {
        setOrderMsg({ type: 'error', text: 'Stop Loss must be below entry price for long positions.' });
        return;
      }
      if (tp !== null && tp <= entryPrice) {
        setOrderMsg({ type: 'error', text: 'Take Profit must be above entry price for long positions.' });
        return;
      }
    } else {
      if (sl !== null && sl <= entryPrice) {
        setOrderMsg({ type: 'error', text: 'Stop Loss must be above entry price for short positions.' });
        return;
      }
      if (tp !== null && tp >= entryPrice) {
        setOrderMsg({ type: 'error', text: 'Take Profit must be below entry price for short positions.' });
        return;
      }
    }

    const cost = entryPrice * size;
    if (cost > portfolio.cash_balance) {
      setOrderMsg({ type: 'error', text: 'Insufficient margin for this order.' });
      return;
    }
    const { data, error } = await supabase.rpc('open_position', {
      p_symbol: selectedSymbol,
      p_side: orderSide,
      p_size: size,
      p_entry_price: entryPrice,
      p_stop_loss: sl,
      p_take_profit: tp,
    });
    if (error || !data?.success) {
      setOrderMsg({ type: 'error', text: (error as { message?: string })?.message || 'Order failed' });
      return;
    }
    const newCash = Number(data.new_cash);
    setPortfolio({ ...portfolio, cash_balance: newCash });
    const newPos: Position = {
      id: data.position_id,
      symbol: selectedSymbol,
      side: orderSide,
      size,
      entry_price: entryPrice,
      // @ts-ignore Imported position shape includes the database exit price field.
      exit_price: null,
      status: 'open',
      created_at: new Date().toISOString(),
      closed_at: null,
      stop_loss: sl,
      take_profit: tp,
    };
    setPositions((prev) => [newPos, ...prev]);
    setOrderMsg({ type: 'success', text: `${orderSide === 'long' ? 'Bought' : 'Sold'} ${size.toLocaleString()} ${selectedSymbol} @ ${formatPrice(selectedSymbol, entryPrice)}` });
    setTimeout(() => setOrderMsg(null), 4000);
  };

  const cashBalance = portfolio?.cash_balance ?? 0;
  const estCost = selectedPrice ? (orderSide === 'long' ? selectedPrice.ask : selectedPrice.bid) * parseFloat(orderSize || '0') : 0;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6" style={{ background: c.bg, color: c.text }}>
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold mb-1">Markets</h1>
        <p className="text-sm" style={{ color: c.textDim }}>Live prices, charts, and one-click trading across forex, crypto, and stocks.</p>
      </div>

      {/* Category tabs + search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => { setActiveTab(t.id); setSelectedSymbol(null); setSearch(''); }}
              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg border transition-colors"
              style={{
                borderColor: activeTab === t.id ? 'rgba(212,168,67,0.5)' : c.border,
                background: activeTab === t.id ? 'rgba(212,168,67,0.1)' : 'transparent',
                color: activeTab === t.id ? '#D4A843' : c.textDim,
              }}
            >
              <t.icon className="w-4 h-4" />
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: c.textDim }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${activeTab}...`}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border outline-none"
            style={{ borderColor: c.border, background: c.panel, color: c.text }}
          />
        </div>
      </div>

      {/* Market table */}
      <div className="rounded-2xl border overflow-hidden" style={{ borderColor: c.border, background: c.panel }}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${c.border}` }}>
                <th className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider cursor-pointer select-none" style={{ color: c.textDim }} onClick={() => toggleSort('symbol')}>
                  Instrument {sortKey === 'symbol' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider cursor-pointer select-none" style={{ color: c.textDim }} onClick={() => toggleSort('price')}>
                  Price {sortKey === 'price' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider cursor-pointer select-none" style={{ color: c.textDim }} onClick={() => toggleSort('change')}>
                  24h Change {sortKey === 'change' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-right px-4 py-3 text-xs font-bold uppercase tracking-wider hidden sm:table-cell cursor-pointer select-none" style={{ color: c.textDim }} onClick={() => toggleSort('volume')}>
                  Volume {sortKey === 'volume' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider hidden md:table-cell" style={{ color: c.textDim }}>Bid / Ask</th>
                <th className="text-right px-5 py-3 text-xs font-bold uppercase tracking-wider">Trade</th>
              </tr>
            </thead>
            <tbody>
              {filteredInstruments.map((inst) => {
                const tick = prices.get(inst.symbol);
                const change = tick?.change ?? 0;
                const pos = change >= 0;
                const candleArr = candles.get(inst.symbol);
                const vol = candleArr && candleArr.length > 0 ? candleArr.slice(-24).reduce((s, c) => s + c.volume, 0) : 0;
                const isSelected = selectedSymbol === inst.symbol;
                return (
                  <tr
                    key={inst.symbol}
                    onClick={() => setSelectedSymbol(inst.symbol)}
                    className="cursor-pointer transition-colors"
                    style={{ borderBottom: `1px solid ${c.border}`, background: isSelected ? c.hover : 'transparent' }}
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-bold">{inst.symbol}</div>
                      <div className="text-xs" style={{ color: c.textDim }}>{inst.name}</div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-bold">
                      {tick ? formatPrice(inst.symbol, tick.bid) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-xs" style={{ color: pos ? '#16C784' : '#EA3943' }}>
                        {pos ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                        {pos ? '+' : ''}{change.toFixed(2)}%
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs hidden sm:table-cell" style={{ color: c.textDim }}>
                      {vol.toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-right hidden md:table-cell">
                      <span className="font-mono text-xs" style={{ color: '#16C784' }}>{tick ? formatPrice(inst.symbol, tick.bid) : '—'}</span>
                      <span style={{ color: c.textDim }}> / </span>
                      <span className="font-mono text-xs" style={{ color: '#EA3943' }}>{tick ? formatPrice(inst.symbol, tick.ask) : '—'}</span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={(e) => { e.stopPropagation(); setSelectedSymbol(inst.symbol); setOrderSide('long'); }}
                          className="px-3 py-1.5 text-xs font-bold rounded-lg transition-all"
                          style={{ background: 'rgba(22,199,132,0.15)', color: '#16C784', border: '1px solid rgba(22,199,132,0.3)' }}
                        >
                          Buy
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setSelectedSymbol(inst.symbol); setOrderSide('short'); }}
                          className="px-3 py-1.5 text-xs font-bold rounded-lg transition-all"
                          style={{ background: 'rgba(234,57,67,0.15)', color: '#EA3943', border: '1px solid rgba(234,57,67,0.3)' }}
                        >
                          Sell
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredInstruments.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-sm" style={{ color: c.textDim }}>
                    No instruments found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail panel: chart + order */}
      {selectedSymbol && selectedInst && (
        <div className="rounded-2xl border overflow-hidden" style={{ borderColor: c.border, background: c.panel }}>
          {/* Header bar */}
          <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderBottom: `1px solid ${c.border}` }}>
            <div className="flex items-center gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-bold">{selectedInst.symbol}</span>
                  <span className="text-xs px-2 py-0.5 rounded-md font-medium" style={{ background: c.panel2, color: c.textDim }}>{selectedInst.category}</span>
                </div>
                <div className="text-xs" style={{ color: c.textDim }}>{selectedInst.name}</div>
              </div>
              {selectedPrice && (
                <div className="flex items-center gap-4">
                  <div className="text-2xl font-mono font-bold">{formatPrice(selectedInst.symbol, selectedPrice.bid)}</div>
                  <div className="flex items-center gap-1 text-sm font-mono font-semibold" style={{ color: selectedPrice.change >= 0 ? '#16C784' : '#EA3943' }}>
                    {selectedPrice.change >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                    {selectedPrice.change >= 0 ? '+' : ''}{selectedPrice.change.toFixed(2)}%
                  </div>
                </div>
              )}
            </div>
            <button onClick={() => setSelectedSymbol(null)} className="p-2 rounded-lg hover:opacity-70" style={{ color: c.textDim }}>
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Stats row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px" style={{ background: c.border }}>
            <div className="px-5 py-3" style={{ background: c.panel }}>
              <div className="text-xs" style={{ color: c.textDim }}>24h High</div>
              <div className="text-sm font-mono font-bold mt-0.5">{high24h > 0 ? formatPrice(selectedInst.symbol, high24h) : '—'}</div>
            </div>
            <div className="px-5 py-3" style={{ background: c.panel }}>
              <div className="text-xs" style={{ color: c.textDim }}>24h Low</div>
              <div className="text-sm font-mono font-bold mt-0.5">{low24h > 0 ? formatPrice(selectedInst.symbol, low24h) : '—'}</div>
            </div>
            <div className="px-5 py-3" style={{ background: c.panel }}>
              <div className="text-xs" style={{ color: c.textDim }}>24h Volume</div>
              <div className="text-sm font-mono font-bold mt-0.5">{volume24h.toLocaleString()}</div>
            </div>
            <div className="px-5 py-3" style={{ background: c.panel }}>
              <div className="text-xs" style={{ color: c.textDim }}>Spread</div>
              <div className="text-sm font-mono font-bold mt-0.5">
                {selectedPrice ? (selectedPrice.ask - selectedPrice.bid).toFixed(5) : '—'}
              </div>
            </div>
          </div>

          {/* Chart + order panel */}
          <div className="flex flex-col lg:flex-row">
            {/* Chart */}
            <div className="flex-1 min-h-[360px] lg:min-h-[420px]">
              <CandlestickChart symbol={selectedInst.symbol} timeframe={timeframe} onTimeframeChange={setTimeframe} />
            </div>

            {/* Order panel */}
            <div className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l p-5 space-y-4" style={{ borderColor: c.border, background: c.panel }}>
              <h3 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.textDim }}>Place Order</h3>

              {/* Direction */}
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

              {/* Size */}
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
                  {['100', '500', '1,000', '5,000'].map((s) => (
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

              {/* Risk Management */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium mb-1.5 block" style={{ color: c.textDim }}>Stop Loss</label>
                  <input
                    type="number"
                    value={stopLoss}
                    onChange={(e) => setStopLoss(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm rounded-lg border outline-none font-mono"
                    style={{ borderColor: c.border, background: c.bg, color: c.text }}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium mb-1.5 block" style={{ color: c.textDim }}>Take Profit</label>
                  <input
                    type="number"
                    value={takeProfit}
                    onChange={(e) => setTakeProfit(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm rounded-lg border outline-none font-mono"
                    style={{ borderColor: c.border, background: c.bg, color: c.text }}
                  />
                </div>
              </div>

              {/* Summary */}
              {selectedPrice && (
                <div className="space-y-1.5 py-2 border-y text-xs" style={{ borderColor: c.border }}>
                  <div className="flex justify-between">
                    <span style={{ color: c.textDim }}>Entry Price</span>
                    <span className="font-mono" style={{ color: c.text }}>
                      {formatPrice(selectedInst.symbol, orderSide === 'long' ? selectedPrice.ask : selectedPrice.bid)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: c.textDim }}>Est. Cost</span>
                    <span className="font-mono" style={{ color: c.text }}>{money(estCost)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: c.textDim }}>Available Cash</span>
                    <span className="font-mono" style={{ color: c.text }}>{money(cashBalance)}</span>
                  </div>
                </div>
              )}

              {/* Submit */}
              <button
                onClick={placeOrder}
                className="w-full py-3 rounded-xl text-sm font-bold transition-all text-white"
                style={{
                  background: orderSide === 'long'
                    ? 'linear-gradient(135deg, #16C784, #0FA866)'
                    : 'linear-gradient(135deg, #EA3943, #C42A33)',
                }}
              >
                {orderSide === 'long' ? 'BUY / LONG' : 'SELL / SHORT'} {selectedInst.symbol}
              </button>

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

              {/* Open positions for this symbol */}
              {positions.some((p) => p.symbol === selectedInst.symbol) && (
                <div className="pt-2 border-t" style={{ borderColor: c.border }}>
                  <div className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: c.textDim }}>Your Positions</div>
                  <div className="space-y-1.5">
                    {positions.filter((p) => p.symbol === selectedInst.symbol).map((p) => {
                      const tick = prices.get(p.symbol);
                      const current = tick?.bid ?? p.entry_price;
                      const pnl = p.side === 'long' ? (current - p.entry_price) * p.size : (p.entry_price - current) * p.size;
                      return (
                        <div key={p.id} className="flex items-center justify-between text-xs">
                          <span className="font-bold" style={{ color: p.side === 'long' ? '#16C784' : '#EA3943' }}>
                            {p.side === 'long' ? 'LONG' : 'SHORT'} {p.size.toLocaleString()}
                          </span>
                          <span className="font-mono font-semibold" style={{ color: pnl >= 0 ? '#16C784' : '#EA3943' }}>
                            {pnl >= 0 ? '+' : ''}{money(pnl)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Update the last candle in an array based on a new tick
function updateLastCandle(candles: Candle[], tick: PriceTick, timeframe: Timeframe): Candle[] {
  if (candles.length === 0) return candles;
  const tfMs = TIMEFRAME_MS_MAP[timeframe];
  const candleStart = Math.floor(tick.timestamp / tfMs) * tfMs;
  const last = candles[candles.length - 1];
  if (candleStart === last.time) {
    return [
      ...candles.slice(0, -1),
      {
        ...last,
        high: Math.max(last.high, tick.bid),
        low: Math.min(last.low, tick.bid),
        close: tick.bid,
        volume: last.volume + Math.floor(Math.random() * 50),
      },
    ];
  }
  if (candleStart > last.time) {
    return [
      ...candles,
      {
        time: candleStart,
        open: last.close,
        high: Math.max(last.close, tick.bid),
        low: Math.min(last.close, tick.bid),
        close: tick.bid,
        volume: Math.floor(Math.random() * 500),
      },
    ];
  }
  return candles;
}

const TIMEFRAME_MS_MAP: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1H': 3_600_000,
  '4H': 14_400_000,
  '1D': 86_400_000,
};
