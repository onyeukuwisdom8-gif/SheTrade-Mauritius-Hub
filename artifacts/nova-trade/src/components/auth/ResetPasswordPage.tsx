import { useState } from 'react';
import { Lock, Eye, EyeOff, Loader2, CheckCircle2, Mail } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { useAuth } from '@/lib/auth-context';
import type { ToastType } from '@/components/Toast';

interface Props {
  onBack: () => void;
  onDone: () => void;
  notify: (type: ToastType, message: string) => void;
}

function validatePw(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Z]/.test(pw)) return 'Password must contain at least one uppercase letter.';
  if (!/[a-z]/.test(pw)) return 'Password must contain at least one lowercase letter.';
  if (!/[0-9]/.test(pw)) return 'Password must contain at least one number.';
  return null;
}

export default function ResetPasswordPage({ onBack, onDone, notify }: Props) {
  const { updatePassword } = useAuth();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!code.trim()) {
      setError('Please enter the verification code from your email.');
      return;
    }
    const pwErr = validatePw(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (confirm !== password) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    const { error: err } = await updatePassword(code, password);
    setLoading(false);

    if (err) {
      setError(err);
      return;
    }

    setDone(true);
    notify('success', 'Password updated successfully! You can now log in with your new password.');
  };

  if (done) {
    return (
      <AuthLayout onBack={onBack} title="Password Updated" subtitle="Your new password is active.">
        <div className="text-center py-6">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-bull/10 border border-bull/30 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-bull" />
          </div>
          <p className="text-sm text-ink-soft/60 mb-6 leading-relaxed">
            Your password has been changed successfully. You can now sign in with your new credentials.
          </p>
          <button
            onClick={onDone}
            className="w-full py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all"
          >
            Continue to Sign In
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout onBack={onBack} title="Set New Password" subtitle="Choose a strong new password for your account.">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Verification Code</label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Enter the code from your email"
              className="w-full pl-10 pr-3.5 py-3 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">New Password</label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 chars, 1 uppercase, 1 number"
              className="w-full pl-10 pr-11 py-3 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-soft/40 hover:text-gold-300 transition-colors"
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Confirm New Password</label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type={show ? 'text' : 'password'}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Re-enter your new password"
              className="w-full pl-10 pr-3.5 py-3 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
          </div>
        </div>

        {error && (
          <div className="text-xs px-3.5 py-3 rounded-xl bg-bear/10 text-bear border border-bear/20">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Updating password...
            </>
          ) : (
            'Set New Password'
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
