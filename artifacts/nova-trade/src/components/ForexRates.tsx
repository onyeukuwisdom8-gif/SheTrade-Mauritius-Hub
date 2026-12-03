import { useEffect, useState, useRef } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { INSTRUMENTS, forexEngine, formatPrice, loadInstrumentsFromDB, onInstrumentsChanged, type PriceTick, type Instrument } from '@/lib/forex-engine';

interface Rate {
  pair: string;
  flag: 'eu' | 'gb' | 'jp' | 'au' | 'ch';
  price: string;
  change: number;
  sparkUp: boolean;
}

const FOREX_PAIRS = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CHF'];

const FLAG_MAP: Record<string, 'eu' | 'gb' | 'jp' | 'au' | 'ch'> = {
  'EUR/USD': 'eu',
  'GBP/USD': 'gb',
  'USD/JPY': 'jp',
  'AUD/USD': 'au',
  'USD/CHF': 'ch',
};

function FlagCircle({ country, size = 32 }: { country: string; size?: number }) {
  const flags: Record<string, React.ReactNode> = {
    eu: (
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <circle cx="16" cy="16" r="16" fill="#003399" />
        <g fill="#FFCC00">
          {Array.from({ length: 12 }).map((_, i) => {
            const angle = (i * 30 * Math.PI) / 180;
            return <circle key={i} cx={16 + 9 * Math.cos(angle)} cy={16 + 9 * Math.sin(angle)} r="1.2" />;
          })}
        </g>
      </svg>
    ),
    gb: (
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <circle cx="16" cy="16" r="16" fill="#012169" />
        <path d="M 0 0 L 32 32 M 32 0 L 0 32" stroke="#fff" strokeWidth="4" />
        <path d="M 0 0 L 32 32 M 32 0 L 0 32" stroke="#C8102E" strokeWidth="2" />
        <path d="M 16 0 V 32 M 0 16 H 32" stroke="#fff" strokeWidth="6" />
        <path d="M 16 0 V 32 M 0 16 H 32" stroke="#C8102E" strokeWidth="4" />
      </svg>
    ),
    jp: (
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <circle cx="16" cy="16" r="16" fill="#fff" />
        <circle cx="16" cy="16" r="9" fill="#BC002D" />
      </svg>
    ),
    au: (
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <circle cx="16" cy="16" r="16" fill="#012169" />
        <path d="M 16 0 V 32 M 0 16 H 32" stroke="#fff" strokeWidth="6" />
        <path d="M 16 0 V 32 M 0 16 H 32" stroke="#C8102E" strokeWidth="4" />
        <path d="M 0 0 L 32 32 M 32 0 L 0 32" stroke="#fff" strokeWidth="4" />
        <path d="M 0 0 L 32 32 M 32 0 L 0 32" stroke="#C8102E" strokeWidth="2" />
        <circle cx="16" cy="16" r="16" fill="#012169" opacity="0.35" />
        <text x="16" y="20" textAnchor="middle" fill="#FFD700" fontSize="8" fontWeight="bold">AU</text>
      </svg>
    ),
    ch: (
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <circle cx="16" cy="16" r="16" fill="#D52B1E" />
        <rect x="14" y="8" width="4" height="16" fill="#fff" />
        <rect x="8" y="14" width="16" height="4" fill="#fff" />
      </svg>
    ),
  };
  return <div className="flex-shrink-0 rounded-full overflow-hidden">{flags[country]}</div>;
}

function Sparkline({ up }: { up: boolean }) {
  const points = up
    ? '0,22 12,18 24,20 36,14 48,16 60,10 72,12 84,6 96,4'
    : '0,6 12,10 24,8 36,12 48,10 60,16 72,14 84,20 96,24';
  return (
    <svg viewBox="0 0 96 28" className="w-full h-full" preserveAspectRatio="none">
      <polyline points={points} fill="none" stroke={up ? '#16C784' : '#EA3943'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function ForexRates() {
  const [rates, setRates] = useState<Rate[]>([]);
  const [instruments, setInstruments] = useState<Instrument[]>(INSTRUMENTS);
  const pricesRef = useRef<Map<string, PriceTick>>(new Map());
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    loadInstrumentsFromDB();
    const unsub = onInstrumentsChanged((updated) => setInstruments(updated));
    return unsub;
  }, []);

  useEffect(() => {
    const forexInsts = instruments.filter((i) => FOREX_PAIRS.includes(i.symbol));
    const initial: Rate[] = forexInsts.map((inst) => ({
      pair: inst.symbol,
      flag: FLAG_MAP[inst.symbol] || 'eu',
      price: formatPrice(inst.symbol, inst.basePrice),
      change: 0,
      sparkUp: true,
    }));
    setRates(initial);
  }, [instruments]);

  useEffect(() => {
    const unsub = forexEngine.subscribeAll((tick) => {
      if (!FOREX_PAIRS.includes(tick.symbol)) return;
      pricesRef.current.set(tick.symbol, tick);
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setRates((prev) =>
          prev.map((r) => {
            const t = pricesRef.current.get(r.pair);
            if (!t) return r;
            return {
              ...r,
              price: formatPrice(r.pair, t.bid),
              change: t.change,
              sparkUp: t.change >= 0,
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

  return (
    <section id="markets" className="px-4 sm:px-6 lg:px-8 py-4">
      <div className="max-w-7xl mx-auto">
        <div className="bg-surface-2 rounded-2xl border border-border overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-border">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-bull opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-bull"></span>
              </span>
              <h2 className="text-sm font-bold tracking-[0.15em] text-gold-300 uppercase">Live Forex Rates</h2>
            </div>
            <a href="#accounts" className="text-xs font-medium text-ink-soft/40 hover:text-gold-300 transition-colors hidden sm:inline">
              View all pairs →
            </a>
          </div>

          {/* 5 instruments in one horizontal panel with separators */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-border divide-x divide-y sm:divide-y-0">
            {rates.length === 0 ? (
              <div className="col-span-2 sm:col-span-3 lg:col-span-5 flex justify-center py-8">
                <div className="animate-spin w-5 h-5 border-2 border-gold-300 border-t-transparent rounded-full"></div>
              </div>
            ) : rates.map((rate) => {
              const pos = rate.change >= 0;
              return (
                <div key={rate.pair} className="flex flex-col px-4 sm:px-5 py-4 card-hover">
                  <div className="flex items-center gap-2.5 mb-3">
                    <FlagCircle country={rate.flag} size={32} />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-ink leading-tight">{rate.pair}</div>
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-lg font-mono font-bold text-ink">{rate.price}</span>
                    <span className={`flex items-center gap-0.5 text-xs font-mono font-semibold ${pos ? 'text-bull' : 'text-bear'}`}>
                      {pos ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                      {pos ? '+' : ''}{rate.change.toFixed(2)}%
                    </span>
                  </div>
                  <div className="h-7">
                    <Sparkline up={rate.sparkUp} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
