import { Shield, Award, Globe, Users, Mail, Phone, MapPin } from 'lucide-react';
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
  'https://images.pexels.com/photos/1181738/pexels-photo-1181738.jpeg?auto=compress&cs=tinysrgb&w=2400';

const values = [
  { icon: Shield, title: 'Trust & Security', desc: 'We hold client funds in segregated tier-1 bank accounts and maintain the highest security standards across our entire infrastructure.' },
  { icon: Award, title: 'Excellence', desc: 'From execution speed to customer support, we obsess over every detail to deliver a premium experience worthy of professional traders.' },
  { icon: Globe, title: 'Global Access', desc: 'We serve traders in 100+ countries with multilingual support and localized payment methods, making world-class trading accessible everywhere.' },
  { icon: Users, title: 'Community First', desc: 'Our traders are our partners. We build features based on your feedback and provide the educational resources you need to succeed.' },
];

const milestones = [
  { year: '2019', event: 'Founded with a mission to democratize institutional-grade trading' },
  { year: '2021', event: 'Reached 50,000 active traders across 60 countries' },
  { year: '2023', event: 'Launched mobile apps with full desktop feature parity' },
  { year: '2025', event: 'Surpassed 150,000 traders and $8.4B monthly volume' },
];

export default function AboutPage(props: Props) {
  return (
    <PageShell page="about" {...props}>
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
              <span className="text-xs font-bold tracking-[0.3em] text-gold-400 uppercase">About Us</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] tracking-tight text-white mb-6 drop-shadow-lg">
              We make premium
              <br />
              trading <span className="gradient-text-gold">accessible</span>
            </h1>
            <p className="text-lg text-white/80 leading-relaxed max-w-lg drop-shadow">
              SheTrade was founded on a simple belief: every trader deserves the same speed, tools, and execution quality as the world's largest institutions.
            </p>
          </div>
        </div>
      </section>

      {/* Mission statement */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-4">Our Mission</div>
          <p className="text-2xl sm:text-3xl text-ink leading-relaxed font-medium">
            To provide a premium, transparent, and accessible trading experience that empowers traders of all levels to participate in global financial markets with confidence.
          </p>
        </div>
      </section>

      {/* Stats */}
      <section className="py-12 bg-surface-2">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { value: '150K+', label: 'Active Traders' },
              { value: '100+', label: 'Countries Served' },
              { value: '$8.4B+', label: 'Monthly Volume' },
              { value: '15+', label: 'Industry Awards' },
            ].map((stat) => (
              <div key={stat.label} className="text-center">
                <div className="text-3xl sm:text-4xl font-bold gradient-text-gold mb-1">{stat.value}</div>
                <div className="text-xs font-medium text-ink-soft/55">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Values */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Our Values</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">What we stand for</h2>
          </div>

          <div className="grid sm:grid-cols-2 gap-6">
            {values.map((v) => (
              <div key={v.title} className="bg-surface-3 rounded-2xl border border-border p-6 card-hover">
                <div className="flex items-center gap-4 mb-4">
                  <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20">
                    <v.icon className="w-6 h-6 text-gold-300" />
                  </div>
                  <h3 className="text-lg font-semibold text-ink">{v.title}</h3>
                </div>
                <p className="text-sm text-ink-soft/60 leading-relaxed">{v.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Timeline */}
      <section className="py-16 sm:py-20 bg-surface-2">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Our Journey</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink">Milestones</h2>
          </div>

          <div className="relative">
            {/* Vertical line */}
            <div className="absolute left-4 sm:left-1/2 top-0 bottom-0 w-px bg-gold-500/20 -translate-x-1/2"></div>

            <div className="space-y-8">
              {milestones.map((m, i) => (
                <div key={m.year} className={`relative flex items-center ${i % 2 === 0 ? 'sm:justify-start' : 'sm:justify-end'}`}>
                  {/* Dot */}
                  <div className="absolute left-4 sm:left-1/2 w-3 h-3 rounded-full bg-gold-400 -translate-x-1/2 ring-4 ring-surface-2 z-10"></div>
                  {/* Card */}
                  <div className={`pl-12 sm:pl-0 ${i % 2 === 0 ? 'sm:pr-[55%]' : 'sm:pl-[55%]'}`}>
                    <div className="bg-surface-3 rounded-xl border border-border p-5 card-hover">
                      <div className="text-lg font-bold gradient-text-gold mb-1">{m.year}</div>
                      <p className="text-sm text-ink-soft/70 leading-relaxed">{m.event}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Contact */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Get in Touch</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink">Contact us</h2>
          </div>

          <div className="grid sm:grid-cols-3 gap-5">
            <div className="bg-surface-3 rounded-2xl border border-border p-6 text-center card-hover">
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mx-auto mb-4">
                <Mail className="w-6 h-6 text-gold-300" />
              </div>
              <h3 className="text-sm font-semibold text-ink mb-1">Email</h3>
              <p className="text-sm text-ink-soft/60">support@shetrade.com</p>
              <p className="text-xs text-ink-soft/40 mt-1">24/5 response</p>
            </div>
            <div className="bg-surface-3 rounded-2xl border border-border p-6 text-center card-hover">
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mx-auto mb-4">
                <Phone className="w-6 h-6 text-gold-300" />
              </div>
              <h3 className="text-sm font-semibold text-ink mb-1">Phone</h3>
              <p className="text-sm text-ink-soft/60">+230 203 4000</p>
              <p className="text-xs text-ink-soft/40 mt-1">24/5 support line</p>
            </div>
            <div className="bg-surface-3 rounded-2xl border border-border p-6 text-center card-hover">
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20 mx-auto mb-4">
                <MapPin className="w-6 h-6 text-gold-300" />
              </div>
              <h3 className="text-sm font-semibold text-ink mb-1">Headquarters</h3>
              <p className="text-sm text-ink-soft/60">Port Louis, Mauritius</p>
              <p className="text-xs text-ink-soft/40 mt-1">Licensed by FSC Mauritius</p>
            </div>
          </div>
        </div>
      </section>

      <PageCTA onSignUp={props.onOpenSignUp} title="Join SheTrade" />
    </PageShell>
  );
}
