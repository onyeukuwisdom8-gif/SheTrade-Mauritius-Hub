import { useState, useEffect } from 'react';
import InstallAppPrompt from '@/components/InstallAppPrompt';
import { SignIn, SignUp, useAuth as useClerkAuth } from '@clerk/react';
import RegistrationDetailsPage from '@/components/auth/RegistrationDetailsPage';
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
import { AuthProvider } from '@/lib/auth-context';
import { useAuth } from '@/lib/auth-context';
import { ToastContainer, useToasts } from '@/components/Toast';
import MarketsPage from '@/components/pages/MarketsPage';
import PlatformsPage from '@/components/pages/PlatformsPage';
import AccountsPage from '@/components/pages/AccountsPage';
import ResourcesPage from '@/components/pages/ResourcesPage';
import AboutPage from '@/components/pages/AboutPage';
import type { NavFeaturePage } from '@/components/Navbar';
import type { FeaturePage } from '@/components/pages/PageShell';

type View = 'landing' | 'dashboard' | 'sign-in' | 'sign-up' | FeaturePage;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const featurePages: FeaturePage[] = ['markets', 'platforms', 'accounts', 'resources', 'about'];

function viewFromPath(pathname: string): View {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const relativePath = basePath && normalizedPath.startsWith(basePath)
    ? normalizedPath.slice(basePath.length) || '/'
    : normalizedPath;
  if (relativePath === '/dashboard' || relativePath.startsWith('/dashboard/')) return 'dashboard';
  if (relativePath === '/sign-in' || relativePath.startsWith('/sign-in/')) return 'sign-in';
  if (relativePath === '/sign-up' || relativePath.startsWith('/sign-up/')) return 'sign-up';
  const feature = relativePath.replace(/^\/+/, '') as FeaturePage;
  return featurePages.includes(feature) ? feature : 'landing';
}

function pathForView(next: View) {
  if (next === 'dashboard') return `${basePath}/dashboard`;
  if (next === 'sign-in') return `${basePath}/sign-in`;
  if (next === 'sign-up') return `${basePath}/sign-up`;
  if (featurePages.includes(next as FeaturePage)) return `${basePath}/${next}`;
  return basePath || '/';
}

function AppContent() {
  const { toasts, addToast, closeToast } = useToasts();
  const { isLoaded, isSignedIn } = useClerkAuth();
  const { user, profile, profileLoading, profileError, refreshProfile } = useAuth();
  const [view, setView] = useState<View>(() => viewFromPath(window.location.pathname));
  const [signedInPublicLanding, setSignedInPublicLanding] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setSignedInPublicLanding(false);
      setView(viewFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (next: View) => {
    setSignedInPublicLanding(next === 'landing');
    setView(next);
    window.history.pushState({}, '', pathForView(next));
  };
  const launchDashboard = () => navigate(isSignedIn ? 'dashboard' : 'sign-in');
  const navigateToPage = (page: NavFeaturePage) => navigate(page);

  useEffect(() => {
    if (!isLoaded) return;
    if (isSignedIn && !signedInPublicLanding && (view === 'landing' || view === 'sign-in' || view === 'sign-up')) {
      setView('dashboard');
      window.history.replaceState({}, '', pathForView('dashboard'));
    }
    if (!isSignedIn && view === 'dashboard') {
      setView('landing');
      window.history.replaceState({}, '', pathForView('landing'));
    }
  }, [isLoaded, isSignedIn, signedInPublicLanding, view]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  if (!isLoaded) {
    return <div className="flex min-h-screen items-center justify-center bg-surface text-muted-foreground">Loading secure session…</div>;
  }

  if (view === 'sign-in') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-4 py-10">
        <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
      </div>
    );
  }
  if (view === 'sign-up') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-4 py-10">
        <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
      </div>
    );
  }
  if (view === 'dashboard' && isSignedIn) {
    if (profileLoading) {
      return <div className="flex min-h-screen items-center justify-center bg-surface text-muted-foreground">Loading your secure profile…</div>;
    }
    if (profileError && !profile.id) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-surface px-4 py-10">
          <div className="max-w-md rounded-2xl border border-border bg-surface-2 p-7 text-center">
            <h1 className="text-xl font-bold text-ink">Your account is temporarily unavailable</h1>
            <p className="mt-2 text-sm text-ink-soft/60">{profileError}</p>
            <button type="button" onClick={() => void refreshProfile()} className="mt-5 rounded-lg bg-gold-300 px-4 py-2 text-sm font-bold text-navy-950">Try again</button>
          </div>
        </div>
      );
    }
    const needsRegistrationDetails = Boolean(profile.id && user.id && !profile.is_admin && !profile.country);
    if (needsRegistrationDetails) return <RegistrationDetailsPage />;
    return (
      <>
        <DashboardShell onExit={() => navigate('landing')} notify={addToast} />
        <ToastContainer toasts={toasts} onClose={closeToast} />
      </>
    );
  }

  const pageProps = {
    onBack: () => navigate('landing'),
    onNavigate: (p: FeaturePage) => navigate(p),
    onOpenLogin: () => navigate('sign-in'),
    onOpenSignUp: () => navigate('sign-up'),
    onLaunchDashboard: launchDashboard,
    notify: addToast,
  };

  if (view === 'markets') return <><MarketsPage {...pageProps} /><ToastContainer toasts={toasts} onClose={closeToast} /><LiveChat /></>;
  if (view === 'platforms') return <><PlatformsPage {...pageProps} /><ToastContainer toasts={toasts} onClose={closeToast} /><LiveChat /></>;
  if (view === 'accounts') return <><AccountsPage {...pageProps} /><ToastContainer toasts={toasts} onClose={closeToast} /><LiveChat /></>;
  if (view === 'resources') return <><ResourcesPage {...pageProps} /><ToastContainer toasts={toasts} onClose={closeToast} /><LiveChat /></>;
  if (view === 'about') return <><AboutPage {...pageProps} /><ToastContainer toasts={toasts} onClose={closeToast} /><LiveChat /></>;

  return (
    <div className="min-h-screen bg-surface">
      <Ticker />
      <div className="pt-9">
        <Navbar
          onLaunchDashboard={launchDashboard}
          onOpenLogin={() => navigate('sign-in')}
          onOpenSignUp={() => navigate('sign-up')}
          onNavigatePage={navigateToPage}
        />
      </div>
      <main>
        <Hero onStartTrading={launchDashboard} />
        <TrustBar />
        <ForexRates />
        <Statistics />
        <VisualSections />
        <Features />
        <Accounts onOpenAccount={launchDashboard} />
        <Testimonials />
        <CTA onCreateAccount={launchDashboard} />
      </main>
      <Footer notify={addToast} />
      <ToastContainer toasts={toasts} onClose={closeToast} />
      <LiveChat />
    </div>
  );
}

export default function App() {
  return <AuthProvider><AppContent />
      <InstallAppPrompt /></AuthProvider>;
}