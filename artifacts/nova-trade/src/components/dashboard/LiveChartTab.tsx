import React, { useState, useMemo, useEffect, useRef } from 'react';
import LiveChartWindow from './LiveChartWindow';
import { Activity, TrendingUp, TrendingDown } from 'lucide-react';
import { INSTRUMENTS, loadInstrumentsFromDB, onInstrumentsChanged, forexEngine, formatPrice, type Instrument, type PriceTick } from '@/lib/forex-engine';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { formatMoney } from '@/lib/money';

type Category = 'Forex' | 'Crypto' | 'Stocks';
const CATEGORIES: Category[] = ['Forex', 'Crypto', 'Stocks'];

export default function LiveChartTab() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'USD';
  const money = (v: number) => formatMoney(v, currency);
  const [instruments, setInstruments] = useState<Instrument[]>(INSTRUMENTS);
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [portfolio, setPortfolio] = useState<{ cash_balance: number } | null>(null);

  const [orderSide, setOrderSide] = useState<'long' | 'short'>('long');
  const [orderSize, setOrderSize] = useState('10000');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [orderMsg, setOrderMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const orderSubmitLock = useRef(false);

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
      const portRes = await supabase.from('portfolios').select('cash_balance').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1).maybeSingle();
      if (portRes.data) {
        setPortfolio({ cash_balance: Number(portRes.data.cash_balance) });
      }
    })();
  }, [user]);

  const symbolCategories = useMemo(() => {
    const cats: Record<Category, string[]> = { Forex: [], Crypto: [], Stocks: [] };
    instruments.forEach(inst => {
      if (cats[inst.category as Category]) {
        cats[inst.category as Category].push(inst.symbol.replace(/\//g, ''));
      }
    });
    return cats;
  }, [instruments]);

  const [activeCategory, setActiveCategory] = useState<Category>('Forex');
  const [activeSymbol, setActiveSymbol] = useState<string>('EURUSD');

  // Update active symbol if category changes or instruments load
  useEffect(() => {
    if (!symbolCategories[activeCategory].includes(activeSymbol) && symbolCategories[activeCategory].length > 0) {
      setActiveSymbol(symbolCategories[activeCategory][0]);
    }
  }, [activeCategory, symbolCategories, activeSymbol]);

  const handleCategoryChange = (cat: Category) => {
    setActiveCategory(cat);
    if (symbolCategories[cat].length > 0) {
      setActiveSymbol(symbolCategories[cat][0]);
    }
  };

  const activeInstrument = useMemo(() => {
    return instruments.find(i => i.symbol.replace(/\//g, '') === activeSymbol);
  }, [instruments, activeSymbol]);

  const realSymbol = activeInstrument?.symbol;
  const activePrice = realSymbol ? prices.get(realSymbol) : undefined;

  const cashBalance = portfolio?.cash_balance ?? 0;
  const estCost = activePrice ? (orderSide === 'long' ? activePrice.ask : activePrice.bid) * parseFloat(orderSize || '0') : 0;

  const placeOrder = async () => {
    if (orderSubmitLock.current || !user || !portfolio || !realSymbol || !activePrice) return;

    const size = parseFloat(orderSize);
    if (!size || size <= 0) {
      setOrderMsg({ type: 'error', text: 'Enter a valid order size' });
      return;
    }
    const entryPrice = orderSide === 'long' ? activePrice.ask : activePrice.bid;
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
    orderSubmitLock.current = true;
    setOrderSubmitting(true);
    const submissionStartedAt = Date.now();
    const { data, error } = await supabase.rpc('open_position', {
      p_symbol: realSymbol,
      p_side: orderSide,
      p_size: size,
      p_stop_loss: sl,
      p_take_profit: tp,
    });
    const minimumSubmissionWindow = 1200;
    const remainingSubmissionTime = minimumSubmissionWindow - (Date.now() - submissionStartedAt);
    if (remainingSubmissionTime > 0) {
      await new Promise(resolve => setTimeout(resolve, remainingSubmissionTime));
    }
    if (error || !data?.success) {
      orderSubmitLock.current = false;
      setOrderSubmitting(false);
      setOrderMsg({ type: 'error', text: (error as { message?: string })?.message || 'Order failed' });
      return;
    }

    const newCash = Number(data.new_cash);
    setPortfolio({ cash_balance: newCash });
    setStopLoss('');
    setTakeProfit('');
    // Show the server-confirmed entry price (the stream quote the trade
    // actually executed at), not the display quote that was on screen.
    const confirmedEntry = Number((data as { entry_price?: unknown } | null)?.entry_price);
    const shownEntry = Number.isFinite(confirmedEntry) && confirmedEntry > 0 ? confirmedEntry : entryPrice;
    setOrderMsg({ type: 'success', text: `${orderSide === 'long' ? 'Bought' : 'Sold'} ${size.toLocaleString()} ${realSymbol} @ ${formatPrice(realSymbol, shownEntry)}` });
    orderSubmitLock.current = false;
    setOrderSubmitting(false);

    window.dispatchEvent(new CustomEvent('nova:account-updated'));

    setTimeout(() => setOrderMsg(null), 4000);
  };

  return (
    <div className="h-full flex flex-col p-4 md:p-6 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Activity className="w-6 h-6 text-gold-500" />
            Market Stream
          </h1>
          <p className="text-sm text-ink-soft mt-1">Live market synthetic simulation</p>
        </div>

        <div className="flex items-center gap-2 bg-gold-500/10 border border-gold-500/20 text-gold-500 px-3 py-1.5 rounded-full text-xs font-medium">
          <span className="uppercase tracking-widest font-bold">Synthetic</span>
          <span className="w-1 h-1 bg-gold-500 rounded-full mx-1 opacity-50" />
          <span className="opacity-80">Generated demonstration data</span>
        </div>
      </div>

      <div className="flex flex-col gap-4 flex-1 min-h-0">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="w-full md:w-64 flex flex-col gap-3 shrink-0">
          <div className="flex bg-surface-2 p-1 rounded-lg border border-border">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => handleCategoryChange(cat)}
                className={`flex-1 text-sm font-medium py-2 rounded-md transition-colors ${
                  activeCategory === cat
                    ? 'bg-surface text-gold-500 shadow-sm border border-border/50'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-1 overflow-y-auto bg-surface-2 p-2 rounded-lg border border-border flex-1 md:flex-none">
            {symbolCategories[activeCategory].map((sym) => {
              const instrument = instruments.find(item => item.symbol.replace(/\//g, '') === sym);
              const quote = instrument ? prices.get(instrument.symbol) : undefined;
              return (
              <button
                key={sym}
                onClick={() => setActiveSymbol(sym)}
                className={`flex items-center justify-between p-3 rounded-lg transition-all border ${
                  activeSymbol === sym
                    ? 'bg-surface border-gold-500/30 shadow-sm'
                    : 'bg-transparent border-transparent hover:bg-surface-3'
                }`}
              >
                <span className={`font-bold ${activeSymbol === sym ? 'text-gold-500' : 'text-ink'}`}>{sym}</span>
                <span className="text-right">
                  <span className={`block text-xs font-mono ${activeSymbol === sym ? 'text-gold-500' : 'text-ink'}`}>
                    {quote ? formatPrice(instrument!.symbol, quote.bid) : '—'}
                  </span>
                  <span className={`block text-[10px] ${quote && quote.change >= 0 ? 'text-bull' : 'text-bear'}`}>
                    {quote ? `${quote.change >= 0 ? '+' : ''}${quote.change.toFixed(2)}%` : 'Live'}
                  </span>
                </span>
              </button>
              );
            })}
          </div>
        </div>

          <div className="flex-1 bg-surface-2 border border-border rounded-xl overflow-hidden shadow-sm min-h-[400px]">
            <div className="relative min-h-[400px] h-full">
            <LiveChartWindow symbol={activeSymbol} />
            </div>
          </div>
        </div>

        <div className="w-full rounded-xl border border-border p-5 space-y-4 bg-surface-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-ink-soft">Place Order</h3>
              {activePrice && (
                <div className="flex items-center gap-1.5 text-xs font-mono font-semibold" style={{ color: activePrice.change >= 0 ? '#10B981' : '#EF4444' }}>
                  {activePrice.change >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                  {activePrice.change >= 0 ? '+' : ''}{activePrice.change.toFixed(2)}%
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-medium mb-1.5 block text-ink-soft">Direction</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setOrderSide('long')}
                  className="py-2.5 rounded-lg text-sm font-bold transition-all border"
                  style={{
                    background: orderSide === 'long' ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
                    borderColor: orderSide === 'long' ? '#10B981' : 'var(--border)',
                    color: orderSide === 'long' ? '#10B981' : 'var(--ink-soft)',
                  }}
                >
                  Buy / Long
                </button>
                <button
                  onClick={() => setOrderSide('short')}
                  className="py-2.5 rounded-lg text-sm font-bold transition-all border"
                  style={{
                    background: orderSide === 'short' ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                    borderColor: orderSide === 'short' ? '#EF4444' : 'var(--border)',
                    color: orderSide === 'short' ? '#EF4444' : 'var(--ink-soft)',
                  }}
                >
                  Sell / Short
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium mb-1.5 block text-ink-soft">Size (units)</label>
              <input
                type="number"
                value={orderSize}
                onChange={(e) => setOrderSize(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500 font-mono transition-colors"
              />
              <div className="flex gap-1.5 mt-2">
                {['100', '500', '1,000', '5,000'].map((s) => (
                  <button
                    key={s}
                    onClick={() => setOrderSize(s.replace(/,/g, ''))}
                    className="flex-1 py-1 text-[10px] rounded border border-border text-ink-soft hover:text-ink hover:border-gold-500 transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium mb-1.5 block text-ink-soft">Stop Loss</label>
                <input
                  type="number"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500 font-mono transition-colors"
                />
              </div>
              <div>
                <label className="text-xs font-medium mb-1.5 block text-ink-soft">Take Profit</label>
                <input
                  type="number"
                  value={takeProfit}
                  onChange={(e) => setTakeProfit(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500 font-mono transition-colors"
                />
              </div>
            </div>

            <div className="mt-auto pt-4">
              {activePrice && realSymbol ? (
                <div className="space-y-1.5 py-3 border-y border-border text-xs mb-4">
                  <div className="flex justify-between">
                    <span className="text-ink-soft">Entry Price</span>
                    <span className="font-mono text-ink">
                      {formatPrice(realSymbol, orderSide === 'long' ? activePrice.ask : activePrice.bid)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-soft">Est. Cost</span>
                    <span className="font-mono text-ink">{money(estCost)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-soft">Available Cash</span>
                    <span className="font-mono text-ink">{money(cashBalance)}</span>
                  </div>
                </div>
              ) : (
                <div className="py-3 border-y border-border text-xs mb-4 text-center text-ink-soft">
                  Waiting for quotes...
                </div>
              )}

              <button
                onClick={placeOrder}
                disabled={!activePrice || orderSubmitting}
                aria-busy={orderSubmitting}
                className="w-full py-3 rounded-xl text-sm font-bold transition-all text-white disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: orderSide === 'long'
                    ? 'linear-gradient(135deg, #10B981, #059669)'
                    : 'linear-gradient(135deg, #EF4444, #DC2626)',
                }}
              >
                {orderSubmitting
                  ? 'PLACING ORDER...'
                  : `${orderSide === 'long' ? 'BUY / LONG' : 'SELL / SHORT'} ${realSymbol || activeSymbol}`}
              </button>

              {orderMsg && (
                <div
                  className="mt-3 text-xs px-3 py-2 rounded-lg"
                  style={{
                    background: orderMsg.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                    color: orderMsg.type === 'success' ? '#10B981' : '#EF4444',
                  }}
                >
                  {orderMsg.text}
                </div>
              )}
            </div>
        </div>
      </div>
    </div>
  );
}
