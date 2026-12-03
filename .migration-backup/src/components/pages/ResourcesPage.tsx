import { BookOpen, Video, GraduationCap, FileText, TrendingUp, Clock, ArrowRight, Calendar } from 'lucide-react';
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
  'https://images.pexels.com/photos/8762862/pexels-photo-8762862.jpeg?auto=compress&cs=tinysrgb&w=2400';

const resourceCategories = [
  { icon: GraduationCap, title: 'Trading Academy', desc: 'Structured courses from beginner to advanced. Learn price action, risk management, and strategy development.', items: '12 courses' },
  { icon: Video, title: 'Video Tutorials', desc: 'Watch step-by-step platform walkthroughs, strategy breakdowns, and market analysis from professional traders.', items: '80+ videos' },
  { icon: BookOpen, title: 'E-Books & Guides', desc: 'Download comprehensive trading guides covering technical analysis, fundamentals, and trading psychology.', items: '25 guides' },
  { icon: FileText, title: 'Market Analysis', desc: 'Daily market reports, weekly outlooks, and real-time trade ideas from our in-house research team.', items: 'Updated daily' },
  { icon: TrendingUp, title: 'Webinars', desc: 'Live and recorded sessions with professional traders covering strategy, risk, and market opportunities.', items: 'Weekly live' },
  { icon: Calendar, title: 'Economic Calendar', desc: 'Track high-impact economic events, central bank decisions, and data releases that move the markets.', items: 'Real-time' },
];

const courses = [
  { level: 'Beginner', title: 'Forex Fundamentals', duration: '4 hours', lessons: 24 },
  { level: 'Beginner', title: 'Understanding Candlesticks', duration: '2 hours', lessons: 12 },
  { level: 'Intermediate', title: 'Risk Management Mastery', duration: '3 hours', lessons: 18 },
  { level: 'Intermediate', title: 'Technical Analysis Deep Dive', duration: '6 hours', lessons: 32 },
  { level: 'Advanced', title: 'Algorithmic Trading 101', duration: '8 hours', lessons: 40 },
  { level: 'Advanced', title: 'Institutional Order Flow', duration: '5 hours', lessons: 28 },
];

const levelColors: Record<string, string> = {
  Beginner: 'text-bull bg-bull/10 border-bull/30',
  Intermediate: 'text-gold-300 bg-gold-500/10 border-gold-500/30',
  Advanced: 'text-bear bg-bear/10 border-bear/30',
};

export default function ResourcesPage(props: Props) {
  return (
    <PageShell page="resources" {...props}>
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
              <span className="text-xs font-bold tracking-[0.3em] text-gold-400 uppercase">Resources</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] tracking-tight text-white mb-6 drop-shadow-lg">
              Learn to trade
              <br />
              <span className="gradient-text-gold">like a professional</span>
            </h1>
            <p className="text-lg text-white/80 leading-relaxed max-w-lg drop-shadow">
              From your first candlestick to advanced algorithmic strategies — our educational library gives you everything you need to trade with confidence.
            </p>
          </div>
        </div>
      </section>

      {/* Resource categories */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Learning Hub</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">Everything you need to grow</h2>
            <p className="text-ink-soft/60 leading-relaxed">
              A comprehensive library of courses, videos, guides, and analysis — all free for SheTrade account holders.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {resourceCategories.map((cat) => (
              <div key={cat.title} className="card-hover bg-surface-3 rounded-2xl border border-border p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold-500/10 border border-gold-500/20">
                    <cat.icon className="w-6 h-6 text-gold-300" />
                  </div>
                  <span className="text-xs font-bold text-gold-300 bg-gold-500/10 px-2.5 py-1 rounded-full">{cat.items}</span>
                </div>
                <h3 className="text-lg font-semibold text-ink mb-2">{cat.title}</h3>
                <p className="text-sm text-ink-soft/60 leading-relaxed">{cat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Featured courses */}
      <section className="py-16 sm:py-20 bg-surface-2">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-2">Trading Academy</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-ink">Popular courses</h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {courses.map((course) => (
              <div key={course.title} className="bg-surface-3 rounded-2xl border border-border p-6 card-hover">
                <div className="flex items-center justify-between mb-4">
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${levelColors[course.level]}`}>
                    {course.level}
                  </span>
                  <div className="flex items-center gap-1 text-xs text-ink-soft/50">
                    <Clock className="w-3.5 h-3.5" />
                    {course.duration}
                  </div>
                </div>
                <h3 className="text-base font-semibold text-ink mb-2">{course.title}</h3>
                <div className="text-xs text-ink-soft/50 mb-4">{course.lessons} lessons</div>
                <button
                  onClick={props.onOpenSignUp}
                  className="flex items-center gap-1.5 text-sm font-semibold text-gold-300 hover:gap-2.5 transition-all"
                >
                  Start course
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Testimonials teaser */}
      <section className="py-16 sm:py-20 bg-surface">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="flex items-center justify-center gap-2.5 mb-3">
            <span className="h-px w-8 bg-gold-400"></span>
            <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">Success Story</span>
            <span className="h-px w-8 bg-gold-400"></span>
          </div>
          <blockquote className="text-xl sm:text-2xl text-ink leading-relaxed font-medium mb-6">
            "As someone who started with zero trading knowledge, the educational library was a game changer. The structured courses took me from basics to reading candlestick patterns in about six weeks."
          </blockquote>
          <div className="flex items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold">
              A
            </div>
            <div className="text-left">
              <div className="text-sm font-semibold text-ink">Amara Okonkwo</div>
              <div className="text-xs text-ink-soft/50">Nigeria</div>
            </div>
          </div>
        </div>
      </section>

      <PageCTA onSignUp={props.onOpenSignUp} title="Start Learning" subtitle="Create a free account to unlock our entire educational library — courses, videos, guides, and daily market analysis." />
    </PageShell>
  );
}
