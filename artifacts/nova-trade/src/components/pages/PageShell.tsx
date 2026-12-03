import { ChevronLeft, Sun, Moon, User, LayoutDashboard, LogOut } from 'lucide-react';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';
import { useTheme } from '@/lib/theme-context';
import { useAuth } from '@/lib/auth-context';
import Ticker from '@/components/Ticker';
import Footer from '@/components/Footer';
import type { ToastType } from '@/components/Toast';

export type FeaturePage = 'markets' | 'platforms' | 'accounts' | 'resources' | 'about';

interface Props {
  page: FeaturePage;
  onBack: () => void;
  onNavigate: (page: FeaturePage) => void;
  onOpenLogin: () => void;
  onOpenSignUp: () => void;
  onLaunchDashboard: () => void;
  notify: (type: ToastType, message: string) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { label: string; id: FeaturePage }[] = [
  { label: 'Markets', id: 'markets' },
  { label: 'Platforms', id: 'platforms' },
  { label: 'Accounts', id: 'accounts' },
  { label: 'Resources', id: 'resources' },
  { label: 'About', id: 'about' },
];

export default function PageShell({
  page,
  onBack,
  onNavigate,
  onOpenLogin,
  onOpenSignUp,
  onLaunchDashboard,
  notify,
  children,
}: Props) {
  const { theme, toggleTheme } = useTheme();
  const { user, session, signOut, profile } = useAuth();
  const isSignedIn = Boolean(session);

  const displayName =
    profile?.username || profile?.first_name || (user?.email?.split('@')[0] ?? 'Trader');

  const handleSignOut = async () => {
    await signOut();
    onBack();
  };

  return (
    <div className="min-h-screen bg-surface">
      <Ticker />
      {/* Navbar */}
      <nav className="bg-surface border-b border-border sticky top-0 z-50">
        <div className="px-4 sm:px-6">
          <div className="flex items-center justify-between h-16 sm:h-20">
            {/* Left: Back + Logo */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={onBack}
                className="flex items-center gap-1 text-xs font-medium text-ink-soft/70 hover:text-gold-300 transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Home</span>
              </button>
              <button onClick={onBack} className="flex items-center min-w-0">
                <SheTradeLogoSVG height={42} variant="full" className="sm:hidden" />
                <SheTradeLogoSVG height={54} variant="full" className="hidden sm:block" />
              </button>
            </div>

            {/* Center: Desktop nav links */}
            <div className="hidden lg:flex items-center gap-1 absolute left-1/2 -translate-x-1/2">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  onClick={() => onNavigate(item.id)}
                  className={`px-4 py-2 text-sm font-medium transition-colors rounded-lg hover:bg-surface-3 ${
                    page === item.id ? 'text-gold-300' : 'text-ink-soft/70 hover:text-gold-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Right: Theme + Auth */}
            <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
              <button
                onClick={toggleTheme}
                className="p-2 rounded-lg border border-border text-ink-soft/70 hover:text-gold-300 hover:border-gold-500/40 transition-colors"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {isSignedIn ? (
                <div className="hidden sm:flex items-center gap-2">
                  <button
                    onClick={onLaunchDashboard}
                    className="inline-flex items-center gap-2 border border-gold-400/70 text-gold-300 font-semibold text-xs sm:text-sm px-3 sm:px-5 py-1.5 sm:py-2 rounded-lg hover:bg-gold-500/10 transition-colors max-w-[160px] truncate"
                  >
                    <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                    <span className="truncate">{displayName}</span>
                  </button>
                  <button
                    onClick={onLaunchDashboard}
                    className="hidden md:inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-4 py-2 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    Dashboard
                  </button>
                  <button
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 border border-border text-ink-soft/70 font-medium text-xs px-3 py-2 rounded-lg hover:text-bear hover:border-bear/30 transition-colors"
                    title="Sign out"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="hidden sm:flex items-center gap-2">
                  <button
                    onClick={onOpenLogin}
                    className="inline-flex items-center gap-2 border border-gold-400/70 text-gold-300 font-semibold text-xs sm:text-sm px-3 sm:px-5 py-1.5 sm:py-2 rounded-lg hover:bg-gold-500/10 transition-colors"
                  >
                    <User className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    Login
                  </button>
                  <button
                    onClick={onOpenSignUp}
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs sm:text-sm px-3 sm:px-5 py-1.5 sm:py-2 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all"
                  >
                    Sign Up
                  </button>
                </div>
              )}

              {/* Mobile: Login/Signup compact */}
              {!isSignedIn && (
                <div className="flex sm:hidden items-center gap-2">
                  <button
                    onClick={onOpenLogin}
                    className="inline-flex items-center gap-1.5 border border-gold-400/70 text-gold-300 font-semibold text-xs px-3 py-1.5 rounded-lg"
                  >
                    <User className="w-3.5 h-3.5" />
                    Login
                  </button>
                  <button
                    onClick={onOpenSignUp}
                    className="inline-flex items-center gap-1.5 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-3 py-1.5 rounded-lg"
                  >
                    Sign Up
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile nav links row */}
        <div className="lg:hidden border-t border-border bg-surface overflow-x-auto">
          <div className="flex items-center gap-1 px-4 py-2 min-w-max">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap rounded-lg transition-colors ${
                  page === item.id
                    ? 'text-gold-300 bg-gold-500/10'
                    : 'text-ink-soft/70 hover:text-gold-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* Page content */}
      <main>{children}</main>

      <Footer notify={notify} />
    </div>
  );
}
