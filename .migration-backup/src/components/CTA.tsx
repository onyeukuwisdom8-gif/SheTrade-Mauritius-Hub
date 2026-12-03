import { ArrowRight } from 'lucide-react';

const CTA_IMG =
  'https://images.pexels.com/photos/38412414/pexels-photo-38412414.jpeg?auto=compress&cs=tinysrgb&w=1600';

export default function CTA({ onCreateAccount }: { onCreateAccount?: () => void }) {
  const scrollToAccounts = () => {
    document.getElementById('accounts')?.scrollIntoView({ behavior: 'smooth' });
  };
  return (
    <section className="relative py-20 sm:py-28 bg-surface overflow-hidden">
      <div className="absolute inset-0 grid-bg opacity-40"></div>

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative rounded-3xl overflow-hidden border border-gold-500/30">
          {/* Background image */}
          <img
            src={CTA_IMG}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover"
            loading="lazy"
          />
          {/* Scrim for readability — dark in both themes */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/70 to-black/50"></div>

          <div className="relative px-6 sm:px-12 lg:px-16 py-16 sm:py-20 text-center max-w-2xl mx-auto">
            <div className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase mb-3">Start Today</div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white leading-tight mb-5 drop-shadow-lg">
              Open your account in
              <br />
              <span className="gradient-text-gold">under 5 minutes</span>
            </h2>
            <p className="text-white/80 leading-relaxed mb-8 max-w-lg mx-auto drop-shadow">
              Join 150,000+ traders worldwide. Open your free account today and start trading the markets.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-center">
              <button onClick={onCreateAccount || scrollToAccounts} className="group inline-flex items-center justify-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold px-8 py-4 rounded-xl hover:shadow-xl hover:shadow-gold-500/30 transition-all uppercase tracking-wide text-sm w-full sm:w-auto">
                Create Free Account
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </button>
              <button onClick={onCreateAccount || scrollToAccounts} className="inline-flex items-center justify-center gap-2 border-2 border-gold-500/50 bg-white/5 backdrop-blur-sm hover:bg-gold-500/10 text-gold-300 font-semibold px-8 py-4 rounded-xl transition-all">
                Learn More
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
