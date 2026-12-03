import { Zap, Shield, BarChart3, Smartphone, Monitor, Code, Cloud, Lock, Check } from 'lucide-react';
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
  'https://images.pexels.com/photos/38412413/pexels-photo-38412413.jpeg?auto=compress&cs=tinysrgb&w=2400';

const platformFeatures = [
  { icon: Monitor, title: 'Web Trader', desc: 'Full-featured trading directly in your browser. No download required. Works on any operating system with full charting and order management.' },
  { icon: Smartphone, title: 'Mobile App', desc: 'Native iOS and Android apps with the complete desktop feature set — live charts, one-tap orders, price alerts, and biometric security.' },
  { icon: BarChart3, title: 'Advanced Charting', desc: 'TradingView-powered charts with 100+ indicators, multi-timeframe analysis, drawing tools, and customizable layouts you can save and share.' },
  { icon: Zap, title: 'Lightning Execution', desc: 'Average order fill in under 12ms with direct market access. No dealing desk, no re-quotes, no last-look manipulation.' },
  { icon: Code, title: 'API Access', desc: 'REST and WebSocket APIs for algorithmic trading. Build custom bots, integrate with your existing systems, and automate your strategies.' },
  { icon: Cloud, title: 'VPS Hosting', desc: 'Free VPS hosting for Raw ECN and VIP account holders. Run your expert advisors 24/7 with ultra-low latency to our trade servers.' },
];

const securityFeatures = [
  '256-bit SSL encryption on all connections',
  'Two-factor authentication (2FA)',
  'Negative balance protection on every account',
  'Segregated client funds at tier-1 banks',
  'Regulated under global financial standards',
  '24/5 monitoring and fraud detection',
];

export default function PlatformsPage(props: Props) {
  return (
    <PageShell page="platforms" {...props}>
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
              <span className="text-xs font-bold tracking-[0.3em] text-gold-400 uppercase">Platforms</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] tracking-tight text-white mb-6 drop-shadow-lg">
              One platform.
              <br />
              <span className="gradient-text-gold">Every device.</span>
            </h1>
            <p className="text-lg text-white/80 leading-relaxed max-w-lg drop-shadow">
              Trade from your desktop, browser, or phone with the same powerful tools, real-time data, and execution speed across every device.
            </p>
          </div>
        </div>
      </section>

      {/* Platform features grid */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Platform Features</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">Built for serious traders</h2>
            <p className="text-ink-soft/60 leading-relaxed">
              Every feature is engineered for speed, reliability, and precision — the same standards institutional traders demand.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {platformFeatures.map((f) => (
              <div key={f.title} className="card-hover bg-surface-3 rounded-2xl border border-border p-6">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mb-5">
                  <f.icon className="w-6 h-6 text-gold-300" />
                </div>
                <h3 className="text-lg font-semibold text-ink mb-2">{f.title}</h3>
                <p className="text-sm text-ink-soft/60 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform stats */}
      <section className="py-16 bg-surface-2">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { value: '12ms', label: 'Avg. Execution' },
              { value: '99.99%', label: 'Platform Uptime' },
              { value: '100+', label: 'Chart Indicators' },
              { value: '1,000+', label: 'Markets Available' },
            ].map((stat) => (
              <div key={stat.label} className="text-center">
                <div className="text-3xl sm:text-4xl font-bold gradient-text-gold mb-1">{stat.value}</div>
                <div className="text-xs font-medium text-ink-soft/55">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Security section */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <div>
              <div className="flex items-center gap-2.5 mb-4">
                <span className="h-px w-8 bg-gold-400"></span>
                <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">Security</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold text-ink leading-tight mb-5">
                Bank-grade security,
                <br />
                <span className="gradient-text-gold">built in</span>
              </h2>
              <p className="text-ink-soft/70 leading-relaxed mb-8">
                Your capital and data are protected by multiple layers of security, from encryption to segregated fund custody. We hold ourselves to the same standards as the world's top financial institutions.
              </p>
              <div className="space-y-3">
                {securityFeatures.map((item) => (
                  <div key={item} className="flex items-start gap-3">
                    <div className="flex-shrink-0 w-5 h-5 rounded-full bg-bull/15 flex items-center justify-center mt-0.5">
                      <Check className="w-3 h-3 text-bull" strokeWidth={3} />
                    </div>
                    <span className="text-sm text-ink-soft/70">{item}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="relative">
              <div className="absolute -inset-4 bg-gold-500/5 rounded-3xl blur-2xl"></div>
              <div className="relative bg-surface-3 rounded-2xl border border-gold-500/25 p-8 glow-gold">
                <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-gold-300 to-gold-500 mb-6 mx-auto">
                  <Shield className="w-8 h-8 text-navy-950" />
                </div>
                <div className="text-center">
                  <div className="text-sm font-bold text-ink mb-2">Protected Account</div>
                  <div className="text-xs text-ink-soft/50 mb-6">Your funds are insured and segregated</div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-surface-2 rounded-lg border border-border p-3 text-center">
                      <Lock className="w-5 h-5 text-gold-300 mx-auto mb-1.5" />
                      <div className="text-xs font-semibold text-ink">256-bit SSL</div>
                    </div>
                    <div className="bg-surface-2 rounded-lg border border-border p-3 text-center">
                      <Shield className="w-5 h-5 text-gold-300 mx-auto mb-1.5" />
                      <div className="text-xs font-semibold text-ink">Segregated</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <PageCTA onSignUp={props.onOpenSignUp} title="Start Trading" />
    </PageShell>
  );
}
