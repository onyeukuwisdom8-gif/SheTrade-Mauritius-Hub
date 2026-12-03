import { Check, ArrowRight, Star, TrendingUp, Shield, Zap, Crown } from 'lucide-react';
import { accountTiers } from '@/data';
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
  'https://images.pexels.com/photos/321456/pexels-photo-321456.jpeg?auto=compress&cs=tinysrgb&w=2400';

const tierIcons = [TrendingUp, Zap, Crown];

export default function AccountsPage(props: Props) {
  return (
    <PageShell page="accounts" {...props}>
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
              <span className="text-xs font-bold tracking-[0.3em] text-gold-400 uppercase">Account Types</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] tracking-tight text-white mb-6 drop-shadow-lg">
              Choose your
              <br />
              <span className="gradient-text-gold">trading edge</span>
            </h1>
            <p className="text-lg text-white/80 leading-relaxed max-w-lg drop-shadow">
              From your first trade to institutional volume, we have an account tailored to your strategy, experience, and capital.
            </p>
          </div>
        </div>
      </section>

      {/* Account tiers */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-3 gap-6">
            {accountTiers.map((tier, i) => {
              const Icon = tierIcons[i] ?? TrendingUp;
              return (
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

                  <div className="flex items-center gap-3 mb-1">
                    <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20">
                      <Icon className="w-5 h-5 text-gold-300" />
                    </div>
                    <h3 className="text-xl font-bold text-ink">{tier.name}</h3>
                  </div>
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
                    onClick={props.onOpenSignUp}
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
              );
            })}
          </div>
        </div>
      </section>

      {/* Comparison table */}
      <section className="py-16 sm:py-20 bg-surface-2">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Compare</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink">Full feature comparison</h2>
          </div>

          <div className="bg-surface-3 rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Feature</th>
                    <th className="text-center px-4 py-4 text-xs font-bold uppercase tracking-wider text-ink-soft/50">Standard</th>
                    <th className="text-center px-4 py-4 text-xs font-bold uppercase tracking-wider text-gold-300">Raw ECN</th>
                    <th className="text-center px-5 py-4 text-xs font-bold uppercase tracking-wider text-ink-soft/50">VIP</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { feature: 'Min. Spread', values: ['1.2 pips', '0.0 pips', '0.0 pips'] },
                    { feature: 'Commission', values: ['None', '$3.50/lot', 'None'] },
                    { feature: 'Max. Leverage', values: ['1:30', '1:500', '1:500'] },
                    { feature: 'Execution Priority', values: ['Standard', 'Priority', 'Highest'] },
                    { feature: 'VPS Hosting', values: ['—', 'Included', 'Included'] },
                    { feature: 'Account Manager', values: ['—', '—', 'Dedicated'] },
                    { feature: 'Market Research', values: ['Basic', 'Advanced', 'Premium'] },
                    { feature: 'Min. Deposit', values: ['None', '$200', '$50,000'] },
                  ].map((row) => (
                    <tr key={row.feature} className="border-b border-border/50">
                      <td className="px-5 py-3 font-medium text-ink">{row.feature}</td>
                      {row.values.map((val, j) => (
                        <td key={j} className={`px-4 py-3 text-center font-mono text-xs ${j === 1 ? 'text-gold-300 font-bold' : 'text-ink-soft/60'}`}>
                          {val}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Why choose us */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Why SheTrade</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">Every account includes</h2>
          </div>
          <div className="grid sm:grid-cols-3 gap-5">
            {[
              { icon: Shield, title: 'Fund Protection', desc: 'Segregated accounts at tier-1 banks with negative balance protection on every account type.' },
              { icon: Zap, title: 'Fast Execution', desc: 'Direct market access with no dealing desk. Average fill time under 12ms across all account tiers.' },
              { icon: TrendingUp, title: 'Full Charting Suite', desc: 'TradingView-powered charts with 100+ indicators, drawing tools, and multi-timeframe analysis.' },
            ].map((item) => (
              <div key={item.title} className="bg-surface-3 rounded-2xl border border-border p-6 card-hover">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mb-5">
                  <item.icon className="w-6 h-6 text-gold-300" />
                </div>
                <h3 className="text-lg font-semibold text-ink mb-2">{item.title}</h3>
                <p className="text-sm text-ink-soft/60 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PageCTA onSignUp={props.onOpenSignUp} title="Open Your Account" />
    </PageShell>
  );
}
