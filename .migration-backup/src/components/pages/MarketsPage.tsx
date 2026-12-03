import { TrendingUp, ArrowUp, ArrowDown, BarChart3, Globe, Clock, Zap } from 'lucide-react';
import { useState, useEffect } from 'react';
import { INSTRUMENTS, forexEngine, formatPrice, loadInstrumentsFromDB, onInstrumentsChanged, type PriceTick, type Instrument } from '@/lib/forex-engine';
import PageShell, { type FeaturePage } from '@/components/pages/PageShell';
import PageCTA from '@/components/pages/PageCTA';
import type { ToastType } from '@/components/Toast';

interface Props {
  onBack: () => void;
  onNavigate: (page: FeaturePage) => void;
  onOpenLogin: () => void;
  onOpenSignUp: () => void;
  onLaunchDashboard: () => void;
  notify: (type: ToastType, message: string) => void;
}

const HERO_IMG =
  'https://images.pexels.com/photos/35118208/pexels-photo-35118208.jpeg?auto=compress&cs=tinysrgb&w=2400';

const categories = ['All', 'Forex', 'Crypto', 'Stocks', 'Commodities', 'Indices'] as const;

export default function MarketsPage(props: Props) {
  const [prices, setPrices] = useState<Map<string, PriceTick>>(new Map());
  const [filter, setFilter] = useState<(typeof categories)[number]>('All');
  const [instruments, setInstruments] = useState<Instrument[]>(INSTRUMENTS);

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

  const filtered = instruments.filter((i) => filter === 'All' || i.category === filter);

  return (
    <PageShell page="markets" {...props}>
      {/* Hero */}
      <section className="relative overflow-hidden min-h-[360px]">
        <div className="absolute inset-0 z-0">
          <img src={HERO_IMG} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/55" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-surface" />
        </div>
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5 mb-5">
              <span className="h-px w-8 bg-gold-400"></span>
              <span className="text-xs font-bold tracking-[0.3em] text-gold-400 uppercase">Markets</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] tracking-tight text-white mb-6 drop-shadow-lg">
              Trade <span className="gradient-text-gold">every market</span>,
              <br /> from a single platform
            </h1>
            <p className="text-lg text-white/80 leading-relaxed max-w-lg drop-shadow">
              Access 1,000+ instruments across forex, cryptocurrencies, stocks, and indices with institutional-grade execution and ultra-tight spreads.
            </p>
          </div>
        </div>
      </section>

      {/* Live rates table */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-ink mb-2">Live Market Prices</h2>
              <p className="text-sm text-ink-soft/60">Real-time streaming prices across all asset classes.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setFilter(cat)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                    filter === cat
                      ? 'border-gold-500/50 bg-gold-500/10 text-gold-300'
                      : 'border-border text-ink-soft/60 hover:text-gold-300 hover:border-gold-500/30'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-surface-2 rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Instrument</th>
                    <th className="text-right px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden sm:table-cell">Category</th>
                    <th className="text-right px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Bid</th>
                    <th className="text-right px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Ask</th>
                    <th className="text-right px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Change</th>
                    <th className="text-right px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-ink-soft/50 hidden md:table-cell">Spread</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((inst) => {
                    const tick = prices.get(inst.symbol);
                    const change = tick?.change ?? 0;
                    const pos = change >= 0;
                    const spread = tick ? tick.ask - tick.bid : 0;
                    return (
                      <tr key={inst.symbol} className="border-b border-border/50 hover:bg-surface-3/50 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-ink">{inst.symbol}</div>
                          <div className="text-xs text-ink-soft/50">{inst.name}</div>
                        </td>
                        <td className="px-4 py-3.5 text-right hidden sm:table-cell">
                          <span className="text-xs font-medium px-2 py-1 rounded-md bg-surface-3 text-ink-soft/60">{inst.category}</span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-bold text-bull">
                          {tick ? formatPrice(inst.symbol, tick.bid) : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-bold text-bear">
                          {tick ? formatPrice(inst.symbol, tick.ask) : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <span className={`inline-flex items-center gap-1 font-mono font-semibold text-xs ${pos ? 'text-bull' : 'text-bear'}`}>
                            {pos ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                            {pos ? '+' : ''}{change.toFixed(2)}%
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs text-ink-soft/50 hidden md:table-cell">
                          {spread.toFixed(5)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Asset class highlights */}
      <section className="py-16 sm:py-20 bg-surface-2">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Asset Classes</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">Every market. One account.</h2>
            <p className="text-ink-soft/60 leading-relaxed">Diversify across asset classes without ever switching platforms.</p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              { icon: TrendingUp, title: 'Forex', pairs: '60+ pairs', desc: 'Major, minor, and exotic currency pairs with spreads from 0.0 pips.', color: 'text-bull' },
              { icon: Globe, title: 'Crypto', pairs: '40+ coins', desc: 'Bitcoin, Ethereum, and top altcoins with 24/7 markets and deep liquidity.', color: 'text-gold-300' },
              { icon: BarChart3, title: 'Stocks', pairs: '50+ equities', desc: 'Trade shares of Apple, Tesla, NVIDIA, and other blue-chip companies.', color: 'text-bull' },
              { icon: Zap, title: 'Indices', pairs: '15+ indices', desc: 'Trade the S&P 500, NASDAQ, DAX, and other global benchmark indices.', color: 'text-bull' },
            ].map((card) => (
              <div key={card.title} className="card-hover bg-surface-3 rounded-2xl border border-border p-6">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mb-5">
                  <card.icon className={`w-6 h-6 ${card.color}`} />
                </div>
                <h3 className="text-lg font-semibold text-ink mb-1">{card.title}</h3>
                <div className="text-xs font-bold text-gold-300 mb-3">{card.pairs}</div>
                <p className="text-sm text-ink-soft/60 leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trading hours */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="flex items-center justify-center gap-2.5 mb-2">
              <Clock className="w-5 h-5 text-gold-400" />
              <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">Trading Hours</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-ink">Markets never sleep</h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { market: 'Forex', hours: '24/5', detail: 'Sydney → Tokyo → London → New York' },
              { market: 'Crypto', hours: '24/7', detail: 'Around the clock, every day' },
              { market: 'Stocks', hours: '9:30–16:00 ET', detail: 'NYSE & NASDAQ regular trading session' },
              { market: 'Indices', hours: 'Market hours', detail: 'Aligned with global exchange sessions' },
            ].map((item) => (
              <div key={item.market} className="bg-surface-2 rounded-xl border border-border p-5 text-center">
                <div className="text-sm font-bold text-ink mb-1">{item.market}</div>
                <div className="text-2xl font-bold gradient-text-gold mb-1">{item.hours}</div>
                <div className="text-xs text-ink-soft/50">{item.detail}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PageCTA onSignUp={props.onOpenSignUp} title="Start Trading" />
    </PageShell>
  );
}
