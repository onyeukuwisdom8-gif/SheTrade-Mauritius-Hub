import { useState } from 'react';
import { User, X, Sun, Moon, LayoutDashboard, LogOut } from 'lucide-react';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';
import { useTheme } from '@/lib/theme-context';
import { useAuth } from '@/lib/auth-context';

export type NavFeaturePage = 'markets' | 'platforms' | 'accounts' | 'resources' | 'about';

interface Props {
  onLaunchDashboard: () => void;
  onOpenLogin: () => void;
  onOpenSignUp: () => void;
  onNavigatePage: (page: NavFeaturePage) => void;
}

const NAV_ITEMS: { label: string; id: NavFeaturePage }[] = [
  { label: 'Markets', id: 'markets' },
  { label: 'Platforms', id: 'platforms' },
  { label: 'Accounts', id: 'accounts' },
  { label: 'Resources', id: 'resources' },
  { label: 'About', id: 'about' },
];

export default function Navbar({ onLaunchDashboard, onOpenLogin, onOpenSignUp, onNavigatePage }: Props) {
  const [open, setOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { user, signOut, profile } = useAuth();

  const handleSignOut = async () => {
    await signOut();
    setOpen(false);
  };

  const handleNavClick = (page: NavFeaturePage) => {
    onNavigatePage(page);
    setOpen(false);
  };

  const displayName = profile?.username || profile?.first_name || (user?.email?.split('@')[0] ?? 'Trader');

  return (
    <nav className="bg-surface border-b border-border sticky top-0 z-50">
      <div className="px-4 sm:px-6">
        <div className="flex items-center justify-between h-16 sm:h-20">
          {/* Left: Logo */}
          <a href="#" className="flex items-center min-w-0">
            <SheTradeLogoSVG height={42} variant="full" className="sm:hidden" />
            <SheTradeLogoSVG height={54} variant="full" className="hidden sm:block" />
          </a>

          {/* Center: Desktop nav links */}
          <div className="hidden lg:flex items-center gap-1 absolute left-1/2 -translate-x-1/2">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.label}
                onClick={() => handleNavClick(item.id)}
                className="px-4 py-2 text-sm font-medium text-ink-soft/70 hover:text-gold-300 transition-colors rounded-lg hover:bg-surface-3"
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Right: Theme toggle + Dashboard + Login/Signup + Hamburger */}
          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            {/* Theme toggle */}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-border text-ink-soft/70 hover:text-gold-300 hover:border-gold-500/40 transition-colors"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Desktop: Dashboard button */}
            <button
              onClick={onLaunchDashboard}
              className="hidden sm:inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-4 py-2 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Dashboard
            </button>

            {/* Desktop: Auth buttons */}
            {user ? (
              <div className="hidden sm:flex items-center gap-2">
                <button
                  onClick={onLaunchDashboard}
                  className="inline-flex items-center gap-2 border border-gold-400/70 text-gold-300 font-semibold text-xs sm:text-sm px-3 sm:px-5 py-1.5 sm:py-2 rounded-lg hover:bg-gold-500/10 transition-colors max-w-[160px] truncate"
                >
                  <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                  <span className="truncate">{displayName}</span>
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

            {/* Mobile hamburger */}
            <button
              onClick={() => setOpen(!open)}
              className="flex flex-col gap-1.5 p-2 group sm:hidden"
              aria-label="Menu"
            >
              {open ? (
                <X className="w-5 h-5 text-gold-300" />
              ) : (
                <>
                  <span className="block w-5 h-0.5 bg-gold-300 group-hover:bg-gold-200 transition-colors"></span>
                  <span className="block w-5 h-0.5 bg-gold-300 group-hover:bg-gold-200 transition-colors"></span>
                  <span className="block w-5 h-0.5 bg-gold-300 group-hover:bg-gold-200 transition-colors"></span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      {open && (
        <div className="border-t border-border bg-surface sm:hidden">
          <div className="px-4 py-4 space-y-2">
            {user ? (
              <>
                <button
                  onClick={() => { onLaunchDashboard(); setOpen(false); }}
                  className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-semibold text-gold-300 hover:bg-surface-3 rounded-lg transition-colors"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  Dashboard
                </button>
                <div className="flex items-center gap-2 px-3 py-2.5 text-sm text-ink-soft/70">
                  <User className="w-4 h-4 text-gold-300" />
                  <span className="truncate">{displayName}</span>
                </div>
                <button
                  onClick={handleSignOut}
                  className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-medium text-bear hover:bg-bear/10 rounded-lg transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => { onOpenLogin(); setOpen(false); }}
                  className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-semibold text-gold-300 border border-gold-400/40 rounded-lg hover:bg-gold-500/10 transition-colors"
                >
                  <User className="w-4 h-4" />
                  Login
                </button>
                <button
                  onClick={() => { onOpenSignUp(); setOpen(false); }}
                  className="flex items-center justify-center gap-2 w-full px-3 py-2.5 text-sm font-bold text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 rounded-lg transition-all"
                >
                  Sign Up Free
                </button>
              </>
            )}
            <div className="border-t border-border pt-2 mt-2">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.label}
                  onClick={() => handleNavClick(item.id)}
                  className="block w-full text-left px-3 py-2.5 text-sm font-medium text-ink-soft/80 hover:text-gold-300 hover:bg-surface-3 rounded-lg transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
