import { useState, useEffect, useCallback } from 'react';
import { Star, Quote, ChevronLeft, ChevronRight } from 'lucide-react';

type Testimonial = {
  name: string;
  country: string;
  flag: string;
  rating: number;
  review: string;
  avatar: string;
};

const testimonials: Testimonial[] = [
  {
    name: 'James Whitfield',
    country: 'United Kingdom',
    flag: 'GB',
    rating: 5,
    review:
      'I have used three different brokers over the past decade, and SheTrade is the first one where the charting actually feels native. TradingView integration is seamless, and I can place orders directly from the chart without switching windows. The whole experience just flows.',
    avatar:
      'https://images.pexels.com/photos/5308640/pexels-photo-5308640.jpeg?auto=compress&cs=tinysrgb&h=350&w=350&fit=crop&crop=faces',
  },
  {
    name: 'Amara Okonkwo',
    country: 'Nigeria',
    flag: 'NG',
    rating: 5,
    review:
      'As someone who started with zero trading knowledge, the educational library was a game changer. The structured courses took me from basics to reading candlestick patterns in about six weeks. Now I trade confidently on my own and the platform makes it easy to track everything in one place.',
    avatar:
      'https://images.pexels.com/photos/25651531/pexels-photo-25651531.jpeg?auto=compress&cs=tinysrgb&h=350&w=350&fit=crop&crop=faces',
  },
  {
    name: 'Sofia Marchetti',
    country: 'Italy',
    flag: 'IT',
    rating: 5,
    review:
      'I had an issue with a withdrawal on a Friday evening and expected to wait until Monday. Support responded within ten minutes and the funds were in my account by Saturday morning. That level of responsiveness is rare, and it is the reason I moved my entire portfolio here.',
    avatar:
      'https://images.pexels.com/photos/38707525/pexels-photo-38707525.jpeg?auto=compress&cs=tinysrgb&h=350&w=350&fit=crop&crop=faces',
  },
  {
    name: 'Daniel Bergmann',
    country: 'Germany',
    flag: 'DE',
    rating: 5,
    review:
      'Execution speed matters a lot for the scalping strategy I run. I have monitored slippage across sessions for three months now, and the average fill time is consistently under 15 milliseconds. Spreads stay tight even during news events, which is where other brokers usually widen.',
    avatar:
      'https://images.pexels.com/photos/33799456/pexels-photo-33799456.jpeg?auto=compress&cs=tinysrgb&h=350&w=350&fit=crop&crop=faces',
  },
  {
    name: 'Priya Sharma',
    country: 'India',
    flag: 'IN',
    rating: 5,
    review:
      'What impressed me most is how clean the interface is. I was used to cluttered terminals where half the screen is taken up by panels I never use. Here I can customize my workspace, save multiple layouts, and everything loads instantly. It feels like it was designed by people who actually trade.',
    avatar:
      'https://images.pexels.com/photos/33680700/pexels-photo-33680700.jpeg?auto=compress&cs=tinysrgb&h=350&w=350&fit=crop&crop=faces',
  },
  {
    name: 'Elena Vasquez',
    country: 'Spain',
    flag: 'ES',
    rating: 5,
    review:
      'I manage accounts for myself and two family members, and the multi-account dashboard lets me switch between them without logging out. Risk management tools like stop-loss and take-profit are one tap away on every order. After eight months I have not had a single technical outage.',
    avatar:
      'https://images.pexels.com/photos/804009/pexels-photo-804009.jpeg?auto=compress&cs=tinysrgb&h=350&w=350&fit=crop&crop=faces',
  },
];

function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={`w-4 h-4 ${
            i < rating ? 'text-gold-300 fill-gold-300' : 'text-border'
          }`}
        />
      ))}
    </div>
  );
}

function TestimonialCard({ t }: { t: Testimonial }) {
  return (
    <div className="card-hover bg-surface-3 rounded-2xl border border-border p-6 sm:p-7 h-full flex flex-col">
      <div className="flex items-start justify-between mb-5">
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <div className="absolute -inset-0.5 bg-gradient-to-br from-gold-300/40 to-gold-500/20 rounded-full blur-sm"></div>
            <img
              src={t.avatar}
              alt={`${t.name} — ${t.country}`}
              loading="lazy"
              className="relative w-14 h-14 rounded-full object-cover border-2 border-gold-500/30"
            />
          </div>
          <div>
            <div className="font-semibold text-ink text-sm leading-tight">{t.name}</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gold-500/10 border border-gold-500/20 text-gold-300 tracking-wider">
                {t.flag}
              </span>
              <span className="text-xs text-ink-soft/50">{t.country}</span>
            </div>
          </div>
        </div>
        <Quote className="w-8 h-8 text-gold-500/15 shrink-0" />
      </div>

      <StarRow rating={t.rating} />

      <p className="text-sm text-ink-soft/70 leading-relaxed mt-4 flex-1">
        {t.review}
      </p>
    </div>
  );
}

export default function Testimonials() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = testimonials.length;

  const next = useCallback(() => setActive((p) => (p + 1) % count), [count]);
  const prev = useCallback(() => setActive((p) => (p - 1 + count) % count), [count]);

  useEffect(() => {
    if (paused) return;
    const id = setInterval(next, 5000);
    return () => clearInterval(id);
  }, [next, paused]);

  return (
    <section id="resources" className="py-20 sm:py-24 bg-surface relative overflow-hidden">
      {/* Ambient gold glow */}
      <div className="absolute top-1/3 right-0 w-[450px] h-[450px] bg-gold-500/3 rounded-full blur-[120px]"></div>
      <div className="absolute bottom-0 left-1/4 w-[300px] h-[300px] bg-gold-500/2 rounded-full blur-[100px]"></div>

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Heading */}
        <div className="text-center max-w-2xl mx-auto mb-14">
          <div className="flex items-center justify-center gap-2.5 mb-2">
            <span className="h-px w-8 bg-gold-400"></span>
            <span className="text-xs font-bold tracking-[0.2em] text-gold-400 uppercase">
              Client Stories
            </span>
            <span className="h-px w-8 bg-gold-400"></span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold text-ink mb-4">
            Trusted by traders <span className="gradient-text-gold">worldwide</span>
          </h2>
          <p className="text-ink-soft/60 leading-relaxed">
            Real experiences from traders who chose SheTrade Premium Hub — from
            first-time investors to seasoned professionals managing multiple
            accounts.
          </p>
        </div>

        {/* Desktop / tablet grid — hidden on mobile */}
        <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {testimonials.map((t) => (
            <TestimonialCard key={t.name} t={t} />
          ))}
        </div>

        {/* Mobile carousel — single card at a time */}
        <div
          className="md:hidden"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={() => setPaused(true)}
          onTouchEnd={() => setPaused(false)}
        >
          <div className="overflow-hidden">
            <div
              className="flex transition-transform duration-500 ease-out"
              style={{ transform: `translateX(-${active * 100}%)` }}
            >
              {testimonials.map((t) => (
                <div key={t.name} className="w-full shrink-0 px-1">
                  <TestimonialCard t={t} />
                </div>
              ))}
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-center gap-4 mt-6">
            <button
              onClick={prev}
              aria-label="Previous testimonial"
              className="w-10 h-10 rounded-full border border-border bg-surface-3 flex items-center justify-center text-ink-soft/60 hover:border-gold-500/40 hover:text-gold-300 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2">
              {testimonials.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setActive(i)}
                  aria-label={`Go to testimonial ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === active
                      ? 'w-6 bg-gold-300'
                      : 'w-1.5 bg-border hover:bg-gold-500/40'
                  }`}
                />
              ))}
            </div>

            <button
              onClick={next}
              aria-label="Next testimonial"
              className="w-10 h-10 rounded-full border border-border bg-surface-3 flex items-center justify-center text-ink-soft/60 hover:border-gold-500/40 hover:text-gold-300 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
