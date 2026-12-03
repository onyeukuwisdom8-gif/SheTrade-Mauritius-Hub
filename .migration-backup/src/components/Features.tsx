import { Zap, Shield, TrendingUp, Lock, BarChart3, Globe, type LucideIcon } from 'lucide-react';
import { features } from '@/data';

const iconMap: Record<string, LucideIcon> = {
  Zap, Shield, TrendingUp, Lock, BarChart3, Globe,
};

const PLAT_IMG =
  'https://images.pexels.com/photos/31650949/pexels-photo-31650949.jpeg?auto=compress&cs=tinysrgb&w=1400';

export default function Features() {
  return (
    <section id="platforms" className="py-20 sm:py-24 bg-surface relative overflow-hidden">
      <div className="absolute top-1/2 left-0 w-[500px] h-[500px] bg-gold-500/3 rounded-full blur-[120px] -translate-y-1/2"></div>

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Why SheTrade</div>
          <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">Built for serious traders</h2>
          <p className="text-ink-soft/60 leading-relaxed">
            Every detail of our infrastructure is engineered for speed, transparency, and reliability — the same standards institutional traders demand.
          </p>
        </div>

        {/* Feature cards grid */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-16">
          {features.map((feature) => {
            const Icon = iconMap[feature.icon];
            return (
              <div key={feature.title} className="card-hover bg-surface-3 rounded-2xl border border-border p-6">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mb-5">
                  <Icon className="w-6 h-6 text-gold-300" />
                </div>
                <h3 className="text-lg font-semibold text-ink mb-2">{feature.title}</h3>
                <p className="text-sm text-ink-soft/60 leading-relaxed">{feature.description}</p>
              </div>
            );
          })}
        </div>

        {/* Platform showcase with image */}
        <div className="grid lg:grid-cols-5 gap-8 lg:gap-12 items-center">
          {/* Image */}
          <div className="lg:col-span-3 relative">
            <div className="absolute -inset-3 bg-gold-500/5 rounded-3xl blur-2xl"></div>
            <div className="relative rounded-2xl overflow-hidden border border-border group">
              <img
                src={PLAT_IMG}
                alt="Professional trading platform with financial charts and graphs on multiple screens"
                className="w-full h-[300px] sm:h-[420px] object-cover transition-transform duration-700 group-hover:scale-105"
                loading="lazy"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-black/70 via-black/20 to-transparent"></div>
              {/* Floating execution speed badge */}
              <div className="absolute bottom-5 left-5 bg-surface-3/90 backdrop-blur rounded-xl border border-gold-500/30 px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gold-500/15 border border-gold-500/30">
                    <Zap className="w-5 h-5 text-gold-300" />
                  </div>
                  <div>
                    <div className="text-lg font-bold text-ink font-mono">12ms</div>
                    <div className="text-[10px] text-ink-soft/50 uppercase tracking-wider">Avg. Execution</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Text highlights */}
          <div className="lg:col-span-2 space-y-6">
            <div>
              <div className="flex items-center gap-2.5 mb-3">
                <span className="h-px w-8 bg-gold-400"></span>
                <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">The Platform</span>
              </div>
              <h3 className="text-2xl sm:text-3xl font-bold text-ink leading-tight mb-3">
                One platform. <span className="gradient-text-gold">Every market.</span>
              </h3>
              <p className="text-sm text-ink-soft/60 leading-relaxed">
                Trade forex, crypto, commodities, indices, and stocks from a single unified interface. Powered by TradingView charts, direct market access, and sub-second execution.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { label: 'Markets Available', value: '1,000+' },
                { label: 'Chart Indicators', value: '100+' },
                { label: 'Order Execution', value: '12ms avg' },
                { label: 'Platform Uptime', value: '99.99%' },
              ].map((stat) => (
                <div key={stat.label} className="flex items-center justify-between py-2.5 border-b border-border">
                  <span className="text-sm text-ink-soft/60">{stat.label}</span>
                  <span className="text-sm font-bold text-gold-300 font-mono">{stat.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
