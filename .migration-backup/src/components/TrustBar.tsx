import { ShieldCheck, Landmark, FileCheck, Lock } from 'lucide-react';

const items = [
  {
    icon: ShieldCheck,
    title: 'Practice Trading',
    subtitle: 'Risk-free virtual funds to learn with',
  },
  {
    icon: Landmark,
    title: 'Global Access',
    subtitle: 'Trade forex, crypto & more from anywhere',
  },
  {
    icon: FileCheck,
    title: 'Transparent Pricing',
    subtitle: 'Clear spreads with no hidden fees',
  },
  {
    icon: Lock,
    title: 'Secure Platform',
    subtitle: 'Bank-grade encryption for your account',
  },
];

export default function TrustBar() {
  return (
    <section className="relative px-4 sm:px-6 lg:px-8 -mt-6 z-10">
      <div className="max-w-7xl mx-auto">
        <div className="bg-surface-2 rounded-2xl border border-border shadow-2xl shadow-black/40 overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item, i) => (
              <div
                key={item.title}
                className={`flex flex-col items-center text-center px-5 py-6 sm:py-8 ${
                  i < items.length - 1
                    ? 'lg:border-r border-border'
                    : ''
                } ${
                  i < 2
                    ? 'sm:border-b lg:border-b-0 border-border'
                    : ''
                }`}
              >
                <div className="flex items-center justify-center w-14 h-14 rounded-full border border-gold-500/30 bg-gold-500/5 mb-4">
                  <item.icon className="w-6 h-6 text-gold-300" strokeWidth={1.5} />
                </div>
                <div className="text-sm font-bold text-ink mb-1.5 tracking-wide">{item.title}</div>
                <div className="text-xs text-ink-soft/55 leading-relaxed max-w-[180px]">{item.subtitle}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
