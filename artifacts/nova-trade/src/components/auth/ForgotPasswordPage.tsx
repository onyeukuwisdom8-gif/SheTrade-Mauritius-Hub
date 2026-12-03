import { useState } from 'react';
import { Mail, Loader2, ArrowLeft, MailCheck } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { useAuth } from '@/lib/auth-context';
import type { ToastType } from '@/components/Toast';

interface Props {
  onBack: () => void;
  onSwitchToLogin: () => void;
  onContinueToReset: () => void;
  notify: (type: ToastType, message: string) => void;
}

export default function ForgotPasswordPage({ onBack, onSwitchToLogin, onContinueToReset, notify }: Props) {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    const { error: err } = await resetPassword(email.trim().toLowerCase());
    setLoading(false);

    if (err) {
      setError(err);
      return;
    }

    setSent(true);
    notify('success', 'Password reset code sent! Check your email inbox.');
  };

  if (sent) {
    return (
      <AuthLayout onBack={onBack} title="Check Your Email" subtitle="We've sent a password reset code to your inbox.">
        <div className="text-center py-6">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gold-500/10 border border-gold-500/30 flex items-center justify-center">
            <MailCheck className="w-8 h-8 text-gold-300" />
          </div>
          <p className="text-sm text-ink-soft/60 mb-6 leading-relaxed">
            We sent a reset code to <span className="text-gold-300 font-medium">{email}</span>.
            Enter the code on the next screen to set a new password.
          </p>
          <button
            onClick={onContinueToReset}
            className="w-full mb-3 py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all"
          >
            Enter Reset Code
          </button>
          <button
            onClick={onSwitchToLogin}
            className="w-full py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all flex items-center justify-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Sign In
          </button>
          <p className="text-xs text-ink-soft/40 mt-4">
            Didn't receive an email?{' '}
            <button
              onClick={() => { setSent(false); setEmail(''); }}
              className="text-gold-300 hover:underline"
            >
              Try again
            </button>
          </p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout onBack={onBack} title="Forgot Password" subtitle="Enter your email and we'll send you a code to reset your password.">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
            Email Address
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full pl-10 pr-3.5 py-3 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
          </div>
          {error && <p className="text-xs text-bear mt-1.5">{error}</p>}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Sending reset link...
            </>
          ) : (
            'Send Reset Link'
          )}
        </button>
      </form>

      <div className="mt-6 pt-5 border-t border-border">
        <button
          onClick={onSwitchToLogin}
          className="text-sm text-ink-soft/50 hover:text-gold-300 transition-colors flex items-center gap-1.5 mx-auto"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Sign In
        </button>
      </div>
    </AuthLayout>
  );
}
