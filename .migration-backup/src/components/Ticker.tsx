import { useEffect, useState, useRef } from 'react';
import { INSTRUMENTS, forexEngine, formatPrice, loadInstrumentsFromDB, onInstrumentsChanged, type PriceTick, type Instrument } from '@/lib/forex-engine';

export interface TickerItem {
  symbol: string;
  category: string;
  price: string;
  change: number;
}

function TickerEntry({ item }: { item: TickerItem }) {
  const pos = item.change >= 0;
  return (
    <div className="flex items-center gap-2 px-4 py-1.5 whitespace-nowrap select-none">
      <span className="text-[10px] font-bold uppercase tracking-wider text-gold-400/70">{item.category}</span>
      <span className="text-xs font-semibold text-ink/90">{item.symbol}</span>
      <span className="text-xs font-mono text-ink-soft/55">{item.price}</span>
      <span className={`text-xs font-mono font-semibold ${pos ? 'text-bull' : 'text-bear'}`}>
        {pos ? '▲' : '▼'} {pos ? '+' : ''}{item.change.toFixed(2)}%
      </span>
      <span className="text-gold-500/25 ml-3">|</span>
    </div>
  );
}

export default function Ticker() {
  const [items, setItems] = useState<TickerItem[]>([]);
  const [instruments, setInstruments] = useState<Instrument[]>(INSTRUMENTS);
  const pricesRef = useRef<Map<string, PriceTick>>(new Map());
  const rafRef = useRef<number | null>(null);

  // Load instruments from DB and subscribe to changes
  useEffect(() => {
    loadInstrumentsFromDB();
    const unsub = onInstrumentsChanged((updated) => setInstruments(updated));
    return unsub;
  }, []);

  // Build initial items from instrument definitions
  useEffect(() => {
    const initial: TickerItem[] = instruments.map((inst) => ({
      symbol: inst.symbol,
      category: inst.category,
      price: formatPrice(inst.symbol, inst.basePrice),
      change: 0,
    }));
    setItems(initial);
  }, [instruments]);

  // Subscribe to live price updates — batch with rAF for smoothness
  useEffect(() => {
    const unsub = forexEngine.subscribeAll((tick) => {
      pricesRef.current.set(tick.symbol, tick);
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setItems((prev) =>
          prev.map((item) => {
            const t = pricesRef.current.get(item.symbol);
            if (!t) return item;
            return {
              ...item,
              price: formatPrice(item.symbol, t.bid),
              change: t.change,
            };
          }),
        );
      });
    });
    return () => {
      unsub();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Duplicate for seamless marquee loop
  const doubled = [...items, ...items];

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[55] bg-surface border-b border-border overflow-hidden"
      style={{ height: '36px' }}
    >
      {/* LIVE badge */}
      <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center gap-2 px-3 sm:px-4 bg-surface border-r border-border">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-bull opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-bull"></span>
        </span>
        <span className="text-[10px] font-bold tracking-[0.15em] text-bull uppercase">Live</span>
      </div>

      {/* Marquee track — GPU-accelerated, never pauses */}
      <div className="flex items-center pl-16 sm:pl-20 h-full">
        {items.length > 0 && (
          <div
            className="ticker-track"
            style={{ willChange: 'transform', backfaceVisibility: 'hidden' }}
          >
            {doubled.map((item, i) => (
              <TickerEntry key={i} item={item} />
            ))}
          </div>
        )}
      </div>

      {/* Fade edges */}
      <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-12 sm:w-16 bg-gradient-to-l from-surface to-transparent" />
    </div>
  );
}
