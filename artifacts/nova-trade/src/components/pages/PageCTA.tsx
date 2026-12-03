import { ArrowRight } from 'lucide-react';

interface Props {
  onSignUp: () => void;
  title?: string;
  subtitle?: string;
}

export default function PageCTA({ onSignUp, title, subtitle }: Props) {
  return (
    <section className="py-20 sm:py-24 bg-surface relative overflow-hidden">
      <div className="absolute inset-0 grid-bg opacity-40"></div>
      <div className="relative max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-3">
          {title || 'Ready to Start?'}
        </div>
        <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-ink leading-tight mb-5">
          Open your account in
          <br />
          <span className="gradient-text-gold">under 5 minutes</span>
        </h2>
        <p className="text-ink-soft/60 leading-relaxed mb-8 max-w-lg mx-auto">
          {subtitle ||
            'Join 150,000+ traders worldwide. Open your free account today and start trading the markets.'}
        </p>
        <button
          onClick={onSignUp}
          className="group inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold px-8 py-4 rounded-xl hover:shadow-xl hover:shadow-gold-500/30 transition-all uppercase tracking-wide text-sm"
        >
          Create Free Account
          <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
        </button>
      </div>
    </section>
  );
}
