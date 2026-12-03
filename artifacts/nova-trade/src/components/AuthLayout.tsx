import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';

interface Props {
  children: ReactNode;
  onBack: () => void;
  title: string;
  subtitle: string;
}

export default function AuthLayout({ children, onBack, title, subtitle }: Props) {
  return (
    <div className="min-h-screen bg-surface flex flex-col">
      {/* Decorative background */}
      <div className="fixed inset-0 grid-bg opacity-40 pointer-events-none" />
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-gold-500/5 rounded-full blur-[120px] pointer-events-none" />

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between px-4 sm:px-8 py-4 border-b border-border">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-sm font-medium text-ink-soft/60 hover:text-gold-300 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Back to home</span>
        </button>
        <SheTradeLogoSVG height={36} variant="full" />
        <div className="w-[120px]" />
      </header>

      {/* Main content */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="relative bg-surface-2 rounded-2xl border border-border shadow-2xl overflow-hidden">
            {/* Glow accent */}
            <div className="absolute top-0 right-0 w-48 h-48 bg-gold-500/8 rounded-full blur-[80px] pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-32 h-32 bg-gold-500/5 rounded-full blur-[60px] pointer-events-none" />

            <div className="relative p-6 sm:p-8">
              <h1 className="text-2xl font-bold text-ink mb-1">{title}</h1>
              <p className="text-sm text-ink-soft/50 mb-6">{subtitle}</p>
              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
