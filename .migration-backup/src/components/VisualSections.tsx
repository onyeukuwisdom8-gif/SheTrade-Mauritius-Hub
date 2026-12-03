import { TrendingUp, Bitcoin, Smartphone, ArrowRight, LineChart, Wallet, ShieldCheck } from 'lucide-react';

const FOREX_IMG =
  'https://images.pexels.com/photos/38412414/pexels-photo-38412414.jpeg?auto=compress&cs=tinysrgb&w=1600';
const CRYPTO_IMG =
  'https://images.pexels.com/photos/7267598/pexels-photo-7267598.jpeg?auto=compress&cs=tinysrgb&w=1600';
const MOBILE_IMG =
  'https://images.pexels.com/photos/6802046/pexels-photo-6802046.jpeg?auto=compress&cs=tinysrgb&w=1200';
const DESK_IMG =
  'https://images.pexels.com/photos/5831264/pexels-photo-5831264.jpeg?auto=compress&cs=tinysrgb&w=1600';

const forexPoints = [
  { icon: TrendingUp, title: '50+ Currency Pairs', desc: 'Major, minor, and exotic pairs with spreads from 0.0 pips.' },
  { icon: LineChart, title: 'Advanced Charting', desc: 'Professional-grade tools with 80+ indicators and timeframes.' },
  { icon: ShieldCheck, title: 'Deep Liquidity', desc: 'Aggregated pricing from top-tier liquidity providers.' },
];

const cryptoPoints = [
  { icon: Bitcoin, title: '24/7 Crypto Markets', desc: 'Trade Bitcoin, Ethereum, and 40+ altcoins around the clock.' },
  { icon: Wallet, title: 'Secure Custody', desc: 'Cold-storage backed wallets with institutional-grade security.' },
  { icon: TrendingUp, title: 'High Leverage', desc: 'Up to 1:20 leverage on major cryptocurrencies.' },
];

export default function VisualSections() {
  return (
    <div className="space-y-0">
      {/* ── Section 1: Forex Markets (image left, text right) ── */}
      <section className="relative py-20 sm:py-28 bg-surface overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            {/* Image */}
            <div className="relative order-1 lg:order-1">
              <div className="absolute -inset-4 bg-gold-500/5 rounded-3xl blur-2xl"></div>
              <div className="relative rounded-2xl overflow-hidden border border-border group">
                <img
                  src={FOREX_IMG}
                  alt="Professional forex trading charts with candlestick patterns"
                  className="w-full h-[320px] sm:h-[440px] object-cover transition-transform duration-700 group-hover:scale-105"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent"></div>
                {/* Floating stat badge */}
                <div className="absolute bottom-5 left-5 bg-surface-3/90 backdrop-blur rounded-xl border border-gold-500/30 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-bull/15 border border-bull/30">
                      <TrendingUp className="w-5 h-5 text-bull" />
                    </div>
                    <div>
                      <div className="text-lg font-bold text-ink font-mono">$7.5T</div>
                      <div className="text-[10px] text-ink-soft/50 uppercase tracking-wider">Daily Forex Volume</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Text */}
            <div className="order-2 lg:order-2">
              <div className="flex items-center gap-2.5 mb-4">
                <span className="h-px w-8 bg-gold-400"></span>
                <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">Forex Markets</span>
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-ink leading-[1.1] mb-5">
                The world's largest market,
                <br />
                <span className="gradient-text-gold">at your fingertips</span>
              </h2>
              <p className="text-ink-soft/70 leading-relaxed mb-8 max-w-lg">
                Access the $7.5 trillion-a-day foreign exchange market with institutional-grade execution, ultra-tight spreads, and deep liquidity from top-tier providers. Trade major, minor, and exotic pairs 24 hours a day, five days a week.
              </p>

              <div className="space-y-4 mb-8">
                {forexPoints.map((point) => (
                  <div key={point.title} className="flex items-start gap-4">
                    <div className="flex-shrink-0 flex items-center justify-center w-11 h-11 rounded-xl bg-gold-500/10 border border-gold-500/20">
                      <point.icon className="w-5 h-5 text-gold-300" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-ink mb-1">{point.title}</div>
                      <div className="text-sm text-ink-soft/60 leading-relaxed">{point.desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              <a href="#accounts" className="group inline-flex items-center gap-2 text-gold-300 font-semibold text-sm hover:gap-3 transition-all">
                Explore Forex Trading
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ── Full-width banner: Trading desk ── */}
      <section className="relative h-[280px] sm:h-[380px] overflow-hidden">
        <img
          src={DESK_IMG}
          alt="Professional trading desk with multiple monitors showing financial charts"
          className="absolute inset-0 w-full h-full object-cover"
          loading="lazy"
        />
        {/* Dark scrim for readability in both themes */}
        <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/50 to-black/20"></div>
        <div className="relative h-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center">
          <div className="max-w-xl">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-3">Institutional Infrastructure</div>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-white leading-tight mb-4 drop-shadow-lg">
              The same tools the pros use — now built for you
            </h2>
            <p className="text-white/80 leading-relaxed text-sm sm:text-base drop-shadow">
              Our infrastructure delivers the execution speed, liquidity depth, and reliability that institutional traders demand, packaged in an intuitive experience for everyone.
            </p>
          </div>
        </div>
      </section>

      {/* ── Section 2: Crypto (text left, image right) ── */}
      <section className="relative py-20 sm:py-28 bg-surface-2 overflow-hidden">
        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-amber-500/4 rounded-full blur-[140px]"></div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            {/* Text */}
            <div className="order-2 lg:order-1">
              <div className="flex items-center gap-2.5 mb-4">
                <span className="h-px w-8 bg-gold-400"></span>
                <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">Cryptocurrency</span>
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-ink leading-[1.1] mb-5">
                Trade crypto with
                <br />
                <span className="gradient-text-gold">total confidence</span>
              </h2>
              <p className="text-ink-soft/70 leading-relaxed mb-8 max-w-lg">
                Buy and sell Bitcoin, Ethereum, and 40+ altcoins with competitive fees and deep order books. Our cold-storage backed custody solution keeps your assets secure while you trade around the clock.
              </p>

              <div className="space-y-4 mb-8">
                {cryptoPoints.map((point) => (
                  <div key={point.title} className="flex items-start gap-4">
                    <div className="flex-shrink-0 flex items-center justify-center w-11 h-11 rounded-xl bg-gold-500/10 border border-gold-500/20">
                      <point.icon className="w-5 h-5 text-gold-300" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-ink mb-1">{point.title}</div>
                      <div className="text-sm text-ink-soft/60 leading-relaxed">{point.desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              <a href="#accounts" className="group inline-flex items-center gap-2 text-gold-300 font-semibold text-sm hover:gap-3 transition-all">
                Start Trading Crypto
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </a>
            </div>

            {/* Image */}
            <div className="relative order-1 lg:order-2">
              <div className="absolute -inset-4 bg-amber-500/5 rounded-3xl blur-2xl"></div>
              <div className="relative rounded-2xl overflow-hidden border border-border group">
                <img
                  src={CRYPTO_IMG}
                  alt="Bitcoin and Ethereum cryptocurrency trading with market charts"
                  className="w-full h-[320px] sm:h-[440px] object-cover transition-transform duration-700 group-hover:scale-105"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent"></div>
                {/* Floating BTC price badge */}
                <div className="absolute bottom-5 right-5 bg-surface-3/90 backdrop-blur rounded-xl border border-amber-500/30 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-full bg-[#f7931a]">
                      <Bitcoin className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <div className="text-lg font-bold text-ink font-mono">$97,420</div>
                      <div className="text-[10px] text-bull uppercase tracking-wider flex items-center gap-1">
                        <TrendingUp className="w-3 h-3" /> +3.28%
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Section 3: Mobile platform (image right, text left) ── */}
      <section className="relative py-20 sm:py-28 bg-surface overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            {/* Text */}
            <div>
              <div className="flex items-center gap-2.5 mb-4">
                <span className="h-px w-8 bg-gold-400"></span>
                <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">Mobile Trading</span>
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-ink leading-[1.1] mb-5">
                The full platform,
                <br />
                <span className="gradient-text-gold">in your pocket</span>
              </h2>
              <p className="text-ink-soft/70 leading-relaxed mb-8 max-w-lg">
                Never miss a trade. Our native iOS and Android apps deliver the full power of the desktop platform — real-time charts, one-tap order execution, price alerts, and biometric security — optimized for touch.
              </p>

              <div className="grid sm:grid-cols-2 gap-4 mb-8">
                <div className="bg-surface-3 rounded-xl border border-border p-5 card-hover">
                  <Smartphone className="w-6 h-6 text-gold-300 mb-3" />
                  <div className="text-sm font-semibold text-ink mb-1">iOS & Android</div>
                  <div className="text-xs text-ink-soft/60 leading-relaxed">Native apps with full feature parity to desktop.</div>
                </div>
                <div className="bg-surface-3 rounded-xl border border-border p-5 card-hover">
                  <ShieldCheck className="w-6 h-6 text-gold-300 mb-3" />
                  <div className="text-sm font-semibold text-ink mb-1">Biometric Login</div>
                  <div className="text-xs text-ink-soft/60 leading-relaxed">Face ID and fingerprint authentication built in.</div>
                </div>
                <div className="bg-surface-3 rounded-xl border border-border p-5 card-hover">
                  <LineChart className="w-6 h-6 text-gold-300 mb-3" />
                  <div className="text-sm font-semibold text-ink mb-1">Live Charts</div>
                  <div className="text-xs text-ink-soft/60 leading-relaxed">80+ indicators with multi-touch zoom and pan.</div>
                </div>
                <div className="bg-surface-3 rounded-xl border border-border p-5 card-hover">
                  <TrendingUp className="w-6 h-6 text-gold-300 mb-3" />
                  <div className="text-sm font-semibold text-ink mb-1">Price Alerts</div>
                  <div className="text-xs text-ink-soft/60 leading-relaxed">Custom push notifications on your price targets.</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <a href="https://www.apple.com/app-store/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold px-6 py-3 rounded-xl text-sm hover:shadow-lg hover:shadow-gold-500/25 transition-all">
                  Download for iOS
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a href="https://play.google.com/store" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 border border-gold-500/50 text-gold-300 font-semibold px-6 py-3 rounded-xl text-sm hover:bg-gold-500/10 transition-all">
                  Get on Android
                </a>
              </div>
            </div>

            {/* Image */}
            <div className="relative">
              <div className="absolute -inset-4 bg-gold-500/5 rounded-3xl blur-2xl"></div>
              <div className="relative rounded-2xl overflow-hidden border border-border group max-w-md mx-auto">
                <img
                  src={MOBILE_IMG}
                  alt="Smartphone displaying forex trading app with market charts"
                  className="w-full h-[420px] sm:h-[540px] object-cover transition-transform duration-700 group-hover:scale-105"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent"></div>
                {/* Floating notification badge */}
                <div className="absolute top-5 right-5 bg-surface-3/90 backdrop-blur rounded-xl border border-bull/30 px-3 py-2 flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-bull opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-bull"></span>
                  </span>
                  <span className="text-xs font-semibold text-ink">EUR/USD target hit</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
