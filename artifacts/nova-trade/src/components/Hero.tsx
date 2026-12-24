import { ArrowRight, TrendingUp, TrendingDown } from 'lucide-react';
import { InstallAppButton } from '@/components/InstallAppPrompt';

const HERO_BG_IMAGE =
  'https://images.pexels.com/photos/6172578/pexels-photo-6172578.jpeg?auto=compress&cs=tinysrgb&w=2400';

interface CardData {
  pair: string;
  flag: 'eu' | 'gb' | 'jp' | 'au' | 'ch';
  price: string;
  change: number;
  sparkUp: boolean;
  buy: string;
  sell: string;
}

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
        <circle cx="16" cy="16" r="16" fill="#012169" opacity="0.3" />
        <text x="16" y="20" textAnchor="middle" fill="#fff" fontSize="8" fontWeight="bold">AU</text>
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
    ? '0,28 15,22 30,25 45,18 60,20 75,12 90,15 105,8 120,5'
    : '0,8 15,12 30,10 45,16 60,14 75,20 90,18 105,24 120,28';
  return (
    <svg viewBox="0 0 120 32" className="w-full h-full" preserveAspectRatio="none">
      <polyline points={points} fill="none" stroke={up ? '#16C784' : '#EA3943'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const bigCard: CardData = { pair: 'EUR/USD', flag: 'eu', price: '1.15096', change: 0.38, sparkUp: true, buy: '1.15102', sell: '1.15090' };
const smallCards: CardData[] = [
  { pair: 'GBP/USD', flag: 'gb', price: '1.27315', change: 0.26, sparkUp: true, buy: '1.27320', sell: '1.27310' },
  { pair: 'USD/JPY', flag: 'jp', price: '156.723', change: -0.15, sparkUp: false, buy: '156.730', sell: '156.716' },
  { pair: 'AUD/USD', flag: 'au', price: '0.66421', change: 0.28, sparkUp: true, buy: '0.66425', sell: '0.66417' },
  { pair: 'USD/CHF', flag: 'ch', price: '0.88214', change: -0.22, sparkUp: false, buy: '0.88220', sell: '0.88208' },
];

function SmallCard({ card }: { card: CardData }) {
  const pos = card.change >= 0;
  return (
    <div className="bg-surface-3/90 backdrop-blur rounded-xl border border-border p-3 card-hover">
      <div className="flex items-center gap-2 mb-2">
        <FlagCircle country={card.flag} size={26} />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-ink">{card.pair}</div>
        </div>
        <div className={`flex items-center gap-0.5 text-[10px] font-mono font-semibold ${pos ? 'text-bull' : 'text-bear'}`}>
          {pos ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
          {pos ? '+' : ''}{card.change.toFixed(2)}%
        </div>
      </div>
      <div className="flex items-baseline justify-between">
        <span className="text-base font-mono font-bold text-ink">{card.price}</span>
        <div className="h-6 w-20"><Sparkline up={card.sparkUp} /></div>
      </div>
    </div>
  );
}

export default function Hero({ onStartTrading }: { onStartTrading?: () => void }) {
  const scrollToFeatures = () => {
    document.getElementById('platforms')?.scrollIntoView({ behavior: 'smooth' });
  };
  const pos = bigCard.change >= 0;

  return (
    <section className="relative overflow-hidden min-h-[600px]">
      {/* Full-width background photograph */}
      <div className="absolute inset-0 z-0">
        <img
          src={HERO_BG_IMAGE}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center sm:object-[75%_center]"
          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
        />
        {/* Subtle dark overlay (45%) for text readability — keeps image vibrant */}
        <div className="absolute inset-0 bg-black/45" />
        {/* Scrim gradient — stronger on the text side for legibility */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/30 sm:bg-gradient-to-r sm:from-black/55 sm:via-black/25 sm:to-transparent pointer-events-none" />
      </div>

      {/* Main content */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-24">
        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
          {/* Left: Text */}
          <div className="max-w-xl">
            <div className="flex items-center gap-2.5 mb-5">
              <span className="h-px w-8 bg-gold-400"></span>
              <span className="text-xs font-bold tracking-[0.3em] text-gold-400 uppercase">Trade • Invest • Grow</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl xl:text-[4.5rem] font-bold leading-[1.08] tracking-tight text-white mb-6 drop-shadow-lg">
              Your Premium
              <br />
              Gateway to
              <br />
              Global Financial
              <br />
              <span className="gradient-text-gold">Markets</span>
            </h1>

            <p className="text-sm sm:text-lg text-white/80 leading-relaxed mb-8 max-w-lg drop-shadow">
              Access forex, cryptocurrencies, commodities, and indices with institutional-grade execution, ultra-tight spreads, and a premium trading experience trusted by traders worldwide.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
              <button
                onClick={onStartTrading}
                className="group inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold px-6 sm:px-8 py-3.5 rounded-xl hover:shadow-xl hover:shadow-gold-500/25 transition-all uppercase tracking-wide text-sm w-full sm:w-auto"
              >
                Start Trading
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </button>
              <button onClick={scrollToFeatures} className="group inline-flex items-center justify-center gap-2 border-2 border-gold-500/50 bg-white/5 backdrop-blur-sm hover:bg-gold-500/10 text-gold-300 font-semibold px-6 sm:px-8 py-3.5 rounded-xl transition-all">
                Learn More
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </button>
              <InstallAppButton />
            </div>
          </div>

          {/* Right: Price cards */}
          <div className="space-y-3 w-full max-w-md mx-auto lg:max-w-none">
            {/* Big EUR/USD card */}
            <div className="bg-surface-3/90 backdrop-blur rounded-2xl border border-gold-500/25 p-5 glow-gold card-hover">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <FlagCircle country="eu" size={40} />
                  <div>
                    <div className="text-base font-bold text-ink">EUR/USD</div>
                    <div className="text-[10px] text-ink-soft/50">Euro / US Dollar</div>
                  </div>
                </div>
                <div className={`flex items-center gap-1 text-xs font-mono font-semibold px-2 py-1 rounded-md ${pos ? 'text-bull bg-bull/10' : 'text-bear bg-bear/10'}`}>
                  {pos ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                  {pos ? '+' : ''}{bigCard.change.toFixed(2)}%
                </div>
              </div>
              <div className="text-2xl font-mono font-bold text-ink mb-3">{bigCard.price}</div>
              <div className="h-10 mb-3"><Sparkline up={bigCard.sparkUp} /></div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={onStartTrading} className="bg-bull/15 border border-bull/30 text-bull font-semibold py-2 rounded-lg text-xs hover:bg-bull/25 transition-colors">Buy {bigCard.buy}</button>
                <button onClick={onStartTrading} className="bg-bear/15 border border-bear/30 text-bear font-semibold py-2 rounded-lg text-xs hover:bg-bear/25 transition-colors">Sell {bigCard.sell}</button>
              </div>
            </div>

            {/* 2x2 grid of smaller cards */}
            <div className="grid grid-cols-2 gap-3">
              {smallCards.map((card) => (
                <SmallCard key={card.pair} card={card} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
