import { useState, useEffect } from 'react';
import Ticker from '@/components/Ticker';
import Navbar from '@/components/Navbar';
import Hero from '@/components/Hero';
import TrustBar from '@/components/TrustBar';
import ForexRates from '@/components/ForexRates';
import Statistics from '@/components/Statistics';
import VisualSections from '@/components/VisualSections';
import Features from '@/components/Features';
import Accounts from '@/components/Accounts';
import Testimonials from '@/components/Testimonials';
import CTA from '@/components/CTA';
import Footer from '@/components/Footer';
import LiveChat from '@/components/LiveChat';
import DashboardShell from '@/components/dashboard/DashboardShell';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { ThemeProvider } from '@/lib/theme-context';
import { ToastContainer, useToasts } from '@/components/Toast';
import LoginPage from '@/components/auth/LoginPage';
import SignUpPage from '@/components/auth/SignUpPage';
import ForgotPasswordPage from '@/components/auth/ForgotPasswordPage';
import ResetPasswordPage from '@/components/auth/ResetPasswordPage';
import VerifyEmailPage from '@/components/auth/VerifyEmailPage';
import MarketsPage from '@/components/pages/MarketsPage';
import PlatformsPage from '@/components/pages/PlatformsPage';
import AccountsPage from '@/components/pages/AccountsPage';
import ResourcesPage from '@/components/pages/ResourcesPage';
import AboutPage from '@/components/pages/AboutPage';
import type { NavFeaturePage } from '@/components/Navbar';
import type { FeaturePage } from '@/components/pages/PageShell';

type AuthView = 'login' | 'signup' | 'forgot' | 'reset' | 'verify';
type View = 'landing' | 'dashboard' | AuthView | FeaturePage;

function AppContent() {
  const { user, loading } = useAuth();
  const { toasts, addToast, closeToast } = useToasts();
  const [view, setView] = useState<View>('landing');
  const [pendingEmail, setPendingEmail] = useState<string>('');

  const launchDashboard = () => {
    if (user) {
      setView('dashboard');
    } else {
      setView('login');
    }
  };

  const navigateToPage = (page: NavFeaturePage) => {
    setView(page as FeaturePage);
  };

  // Redirect to login if trying to access dashboard without a session
  useEffect(() => {
    if (view === 'dashboard' && !user && !loading) {
      setView('login');
    }
  }, [view, user, loading]);

  // Detect password reset redirect from email link
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    if (
      searchParams.get('mode') === 'reset' ||
      hashParams.get('type') === 'recovery'
    ) {
      setView('reset');
    }
  }, []);

  // Redirect to dashboard automatically when user becomes available
  useEffect(() => {
    if (user && (view === 'login' || view === 'signup' || view === 'reset' || view === 'verify')) {
      setView('dashboard');
    }
  }, [user, view]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  // Full-screen loading while session is being restored
  if (loading && view !== 'landing') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-surface">
        <div className="animate-spin w-10 h-10 border-2 border-gold-300 border-t-transparent rounded-full"></div>
        <p className="text-sm text-ink-soft/50">Preparing your trading dashboard...</p>
      </div>
    );
  }

  // Protected dashboard — only logged-in users
  if (view === 'dashboard') {
    if (!user) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-surface">
          <div className="animate-spin w-10 h-10 border-2 border-gold-300 border-t-transparent rounded-full"></div>
        </div>
      );
    }
    return (
      <>
        <DashboardShell onExit={() => setView('landing')} notify={addToast} />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  // Auth pages
  if (view === 'login') {
    return (
      <>
        <LoginPage
          onBack={() => setView('landing')}
          onSwitchToSignUp={() => setView('signup')}
          onSwitchToForgot={() => setView('forgot')}
          onSuccess={() => setView('dashboard')}
          onNeedsVerification={(email: string) => {
            setPendingEmail(email);
            setView('verify');
          }}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  if (view === 'signup') {
    return (
      <>
        <SignUpPage
          onBack={() => setView('landing')}
          onSwitchToLogin={() => setView('login')}
          onSuccess={(email?: string) => {
            if (email) {
              setPendingEmail(email);
              setView('verify');
            } else {
              setView('dashboard');
            }
          }}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  if (view === 'verify') {
    return (
      <>
        <VerifyEmailPage
          email={pendingEmail}
          onBack={() => setView('landing')}
          onVerified={() => setView('dashboard')}
          onSwitchToLogin={() => setView('login')}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  if (view === 'forgot') {
    return (
      <>
        <ForgotPasswordPage
          onBack={() => setView('landing')}
          onSwitchToLogin={() => setView('login')}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  if (view === 'reset') {
    return (
      <>
        <ResetPasswordPage
          onBack={() => setView('landing')}
          onDone={() => setView('login')}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  // Feature pages
  if (view === 'markets') {
    return (
      <>
        <MarketsPage
          onBack={() => setView('landing')}
          onNavigate={(p) => setView(p)}
          onOpenLogin={() => setView('login')}
          onOpenSignUp={() => setView('signup')}
          onLaunchDashboard={launchDashboard}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
        <LiveChat />
      </>
    );
  }

  if (view === 'platforms') {
    return (
      <>
        <PlatformsPage
          onBack={() => setView('landing')}
          onNavigate={(p) => setView(p)}
          onOpenLogin={() => setView('login')}
          onOpenSignUp={() => setView('signup')}
          onLaunchDashboard={launchDashboard}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
        <LiveChat />
      </>
    );
  }

  if (view === 'accounts') {
    return (
      <>
        <AccountsPage
          onBack={() => setView('landing')}
          onNavigate={(p) => setView(p)}
          onOpenLogin={() => setView('login')}
          onOpenSignUp={() => setView('signup')}
          onLaunchDashboard={launchDashboard}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
        <LiveChat />
      </>
    );
  }

  if (view === 'resources') {
    return (
      <>
        <ResourcesPage
          onBack={() => setView('landing')}
          onNavigate={(p) => setView(p)}
          onOpenLogin={() => setView('login')}
          onOpenSignUp={() => setView('signup')}
          onLaunchDashboard={launchDashboard}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
        <LiveChat />
      </>
    );
  }

  if (view === 'about') {
    return (
      <>
        <AboutPage
          onBack={() => setView('landing')}
          onNavigate={(p) => setView(p)}
          onOpenLogin={() => setView('login')}
          onOpenSignUp={() => setView('signup')}
          onLaunchDashboard={launchDashboard}
          notify={addToast}
        />
        <ToastContainer toasts={toasts} onClose={closeToast} />
        <LiveChat />
      </>
    );
  }

  // Landing page
  return (
    <div className="min-h-screen bg-surface">
      <Ticker />
      <div className="pt-9">
        <Navbar
          onLaunchDashboard={launchDashboard}
          onOpenLogin={() => setView('login')}
          onOpenSignUp={() => setView('signup')}
          onNavigatePage={navigateToPage}
        />
      </div>
      <main>
        <Hero onStartTrading={() => setView('signup')} />
        <TrustBar />
        <ForexRates />
        <Statistics />
        <VisualSections />
        <Features />
        <Accounts onOpenAccount={() => setView('signup')} />
        <Testimonials />
        <CTA onCreateAccount={() => setView('signup')} />
      </main>
      <Footer notify={addToast} />
      <ToastContainer toasts={toasts} onClose={closeToast} />
      <LiveChat />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
