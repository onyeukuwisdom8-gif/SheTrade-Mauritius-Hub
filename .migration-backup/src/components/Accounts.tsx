import { Check, ArrowRight, Star } from 'lucide-react';
import { accountTiers } from '@/data';

const GOLD_IMG =
  'https://images.pexels.com/photos/346547/pexels-photo-346547.jpeg?auto=compress&cs=tinysrgb&w=1600';

export default function Accounts({ onOpenAccount }: { onOpenAccount?: () => void }) {
  return (
    <section id="accounts" className="py-20 sm:py-24 bg-surface-2">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Visual header band with gold imagery */}
        <div className="relative rounded-2xl overflow-hidden border border-border mb-14 h-[180px] sm:h-[220px]">
          <img
            src={GOLD_IMG}
            alt="Gold bars symbolizing premium trading accounts and wealth"
            className="absolute inset-0 w-full h-full object-cover"
            loading="lazy"
          />
          {/* Scrim that adapts: dark in dark-mode, lighter in light-mode but still dark enough for white text */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/60 to-black/30"></div>
          <div className="relative h-full flex flex-col justify-center max-w-2xl px-6 sm:px-10">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Account Types</div>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-white mb-2 drop-shadow">Choose your trading edge</h2>
            <p className="text-white/80 leading-relaxed text-sm sm:text-base max-w-lg drop-shadow">
              From your first trade to institutional volume, we have an account tailored to your strategy and experience level.
            </p>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          {accountTiers.map((tier) => (
            <div
              key={tier.name}
              className={`relative rounded-2xl border p-6 sm:p-8 ${
                tier.highlighted
                  ? 'border-gold-500/50 bg-gradient-to-b from-surface-3 to-surface-2 glow-gold lg:scale-105'
                  : 'border-border bg-surface-3 card-hover'
              }`}
            >
              {tier.highlighted && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 text-xs font-bold px-3 py-1 rounded-full">
                  <Star className="w-3 h-3 fill-navy-950" />
                  Most Popular
                </div>
              )}

              <h3 className="text-xl font-bold text-ink mb-1">{tier.name}</h3>
              <p className="text-sm text-ink-soft/50 mb-5">{tier.tagline}</p>

              <div className="flex items-baseline gap-2 mb-1">
                <span className="text-3xl font-bold text-ink">{tier.price}</span>
                <span className="text-sm text-ink-soft/40">min. deposit</span>
              </div>
              <p className="text-xs text-ink-soft/40 mb-6">{tier.minDeposit}</p>

              <div className="space-y-3 mb-8">
                {tier.features.map((f) => (
                  <div key={f} className="flex items-start gap-3">
                    <div className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center mt-0.5 ${tier.highlighted ? 'bg-gold-500/20' : 'bg-bull/15'}`}>
                      <Check className={`w-3 h-3 ${tier.highlighted ? 'text-gold-300' : 'text-bull'}`} strokeWidth={3} />
                    </div>
                    <span className="text-sm text-ink-soft/70">{f}</span>
                  </div>
                ))}
              </div>

              <button
                onClick={onOpenAccount}
                className={`flex items-center justify-center gap-2 w-full py-3 rounded-xl font-semibold text-sm transition-all ${
                  tier.highlighted
                    ? 'bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 hover:shadow-lg hover:shadow-gold-500/25'
                    : 'border border-border text-ink hover:border-gold-500/50 hover:text-gold-300'
                }`}
              >
                Open {tier.name} Account
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
