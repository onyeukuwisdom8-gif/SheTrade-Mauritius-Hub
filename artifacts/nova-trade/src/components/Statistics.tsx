import { Users, Globe, BarChart3, Clock, Headphones } from 'lucide-react';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';

const stats = [
  { icon: Users, value: '150K+', label: 'Active Traders' },
  { icon: Globe, value: '100+', label: 'Countries Served' },
  { icon: BarChart3, value: '1000+', label: 'Trading Instruments' },
  { icon: Clock, value: '99.9%', label: 'Platform Uptime' },
  { icon: Headphones, value: '24/5', label: 'Expert Support' },
];

function StatCell({ icon: Icon, value, label }: { icon: typeof Users; value: string; label: string }) {
  return (
    <div className="flex flex-col items-center text-center px-4 py-8 sm:py-10">
      <div className="flex items-center justify-center w-14 h-14 rounded-full border border-gold-500/30 bg-gold-500/5 mb-4">
        <Icon className="w-6 h-6 text-gold-300" strokeWidth={1.5} />
      </div>
      <div className="text-3xl sm:text-4xl font-bold gradient-text-gold leading-none mb-2">{value}</div>
      <div className="text-xs font-medium text-ink-soft/55 tracking-wide">{label}</div>
    </div>
  );
}

export default function Statistics() {
  return (
    <section className="px-4 sm:px-6 lg:px-8 py-4">
      <div className="max-w-7xl mx-auto">
        <div className="bg-surface-2 rounded-2xl border border-border overflow-hidden">
          {/* Header */}
          <div className="px-6 pt-6 pb-2 text-center">
            <div className="flex items-center justify-center gap-2.5 mb-1">
              <span className="h-px w-6 bg-gold-500/40"></span>
              <h2 className="text-sm font-bold tracking-[0.2em] text-gold-300 uppercase">Platform Statistics</h2>
              <span className="h-px w-6 bg-gold-500/40"></span>
            </div>
          </div>

          {/* Grid: 5 stats + logo cell = 6 cells (3x2) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-border divide-x divide-y">
            {stats.map((s) => (
              <StatCell key={s.label} {...s} />
            ))}

            {/* Logo cell */}
            <div className="flex flex-col items-center justify-center text-center px-4 py-8 sm:py-10">
              <div className="flex items-center justify-center mb-4">
                <SheTradeLogoSVG height={56} variant="full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
