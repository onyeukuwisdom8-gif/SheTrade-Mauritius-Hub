import { useState, useRef, useEffect } from 'react';
import { Mail, ShieldCheck, Loader2, ArrowLeft, RefreshCw } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { useAuth } from '@/lib/auth-context';
import type { ToastType } from '@/components/Toast';

interface Props {
  email: string;
  onBack: () => void;
  onVerified: () => void;
  onSwitchToLogin: () => void;
  notify: (type: ToastType, message: string) => void;
}

export default function VerifyEmailPage({ email, onBack, onVerified, onSwitchToLogin, notify }: Props) {
  const { verifyEmail, resendVerificationCode } = useAuth();
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    inputs.current[0]?.focus();
  }, []);

  const updateDigit = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const next = [...code];
    next[index] = digit;
    setCode(next);
    setError(null);
    if (digit && index < 5) {
      inputs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !code[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      inputs.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowRight' && index < 5) {
      inputs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted.length > 0) {
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < pasted.length; i++) {
        next[i] = pasted[i];
      }
      setCode(next);
      inputs.current[Math.min(pasted.length, 5)]?.focus();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullCode = code.join('');
    if (fullCode.length !== 6) {
      setError('Please enter the complete 6-digit code.');
      return;
    }

    setLoading(true);
    setError(null);

    const { error: err } = await verifyEmail(email, fullCode);

    if (err) {
      setLoading(false);
      setError(err);
      return;
    }

    notify('success', 'Email verified! Welcome to ForexCorePro.');
    setLoading(false);
    // If verification returned a session, the auth context already set it,
    // which triggers the dashboard redirect via App.tsx.
    onVerified();
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    const { error: err } = await resendVerificationCode(email);
    setResending(false);
    if (err) {
      setError(err);
    } else {
      notify('success', 'A new verification code has been sent to your email.');
      setCode(['', '', '', '', '', '']);
      inputs.current[0]?.focus();
    }
  };

  return (
    <AuthLayout onBack={onBack} title="Verify Your Email" subtitle={`We sent a 6-digit confirmation code to ${email}. Enter it below to activate your account.`}>
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Icon */}
        <div className="flex justify-center mb-2">
          <div className="w-16 h-16 rounded-full bg-gold-500/10 flex items-center justify-center">
            <ShieldCheck className="w-8 h-8 text-gold-400" />
          </div>
        </div>

        {/* Code inputs */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-2 block uppercase tracking-wider text-center">
            Confirmation Code
          </label>
          <div className="flex gap-2 justify-center" onPaste={handlePaste}>
            {code.map((digit, i) => (
              <input
                key={i}
                ref={(el) => { inputs.current[i] = el; }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                value={digit}
                onChange={(e) => updateDigit(i, e.target.value)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                className={`w-12 h-14 text-center text-xl font-bold rounded-xl border bg-surface text-ink outline-none focus:ring-2 focus:ring-gold-500/10 transition-all ${
                  error ? 'border-bear/50 focus:border-bear/50' : 'border-border focus:border-gold-500/50'
                }`}
              />
            ))}
          </div>
          {error && <p className="text-xs text-bear mt-2 text-center">{error}</p>}
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 rounded-xl font-bold text-sm text-navy-950 bg-gradient-to-r from-gold-300 to-gold-500 hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Verifying...
            </>
          ) : (
            <>
              <Mail className="w-4 h-4" />
              Verify Email
            </>
          )}
        </button>

        {/* Resend */}
        <div className="text-center">
          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
            className="text-xs font-medium text-gold-300 hover:text-gold-200 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {resending ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <RefreshCw className="w-3 h-3" />
                Resend code
              </>
            )}
          </button>
        </div>
      </form>

      {/* Footer */}
      <div className="mt-6 pt-5 border-t border-border">
        <p className="text-sm text-ink-soft/50 text-center">
          Already verified?{' '}
          <button
            onClick={onSwitchToLogin}
            className="font-semibold text-gold-300 hover:text-gold-200 transition-colors inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Sign in
          </button>
        </p>
      </div>
    </AuthLayout>
  );
}
