import { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, Loader2, LogIn, TrendingUp } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { useAuth } from '@/lib/auth-context';
import type { ToastType } from '@/components/Toast';

interface Props {
  onBack: () => void;
  onSwitchToSignUp: () => void;
  onSwitchToForgot: () => void;
  onSuccess: () => void;
  onNeedsVerification: (email: string) => void;
  notify: (type: ToastType, message: string) => void;
}

export default function LoginPage({ onBack, onSwitchToSignUp, onSwitchToForgot, onSuccess, onNeedsVerification, notify }: Props) {
  const { signIn } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!identifier.trim()) {
      setError('Please enter your email or username.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);

    const { error: err, needsVerification, email: unverifiedEmail } = await signIn(identifier.trim(), password);

    setLoading(false);

    if (err) {
      const msg = err.toLowerCase();
      if (needsVerification) {
        // Redirect to verification page with the user's email
        if (unverifiedEmail) {
          notify('info', 'Please verify your email first. Redirecting...');
          onNeedsVerification(unverifiedEmail);
        } else {
          setError(err);
        }
      } else if (msg.includes('invalid')) {
        setError('Incorrect email/username or password. Please try again.');
      } else {
        setError(err);
      }
      return;
    }

    notify('success', 'Welcome back! You have successfully logged in.');
    onSuccess();
  };

  return (
    <AuthLayout onBack={onBack} title="Welcome Back" subtitle="Sign in to access your trading dashboard and portfolio.">
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Email / Username */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
            Email or Username
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="you@example.com"
              className="w-full pl-10 pr-3.5 py-3 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
          </div>
        </div>

        {/* Password */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
            Password
          </label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full pl-10 pr-11 py-3 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-soft/40 hover:text-gold-300 transition-colors"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Remember + Forgot */}
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 cursor-pointer group">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="w-4 h-4 rounded border-border accent-gold-500"
            />
            <span className="text-xs text-ink-soft/60 group-hover:text-ink-soft/80 transition-colors">Remember me</span>
          </label>
          <button
            type="button"
            onClick={onSwitchToForgot}
            className="text-xs font-medium text-gold-300 hover:text-gold-200 transition-colors"
          >
            Forgot password?
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="text-xs px-3.5 py-3 rounded-xl bg-bear/10 text-bear border border-bear/20 animate-[fade-up_0.2s_ease-out]">
            {error}
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Signing in...
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4" />
              Sign In
            </>
          )}
        </button>
      </form>

      {/* Footer */}
      <div className="mt-6 pt-5 border-t border-border">
        <p className="text-sm text-ink-soft/50 text-center">
          Don't have an account?{' '}
          <button
            onClick={onSwitchToSignUp}
            className="font-semibold text-gold-300 hover:text-gold-200 transition-colors inline-flex items-center gap-1"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Create one free
          </button>
        </p>
      </div>
    </AuthLayout>
  );
}
