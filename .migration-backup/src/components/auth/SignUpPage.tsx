import { useState, useMemo } from 'react';
import {
  User as UserIcon,
  Mail,
  Lock,
  Phone,
  Globe,
  Eye,
  EyeOff,
  Loader2,
  UserPlus,
  Gift,
  ChevronDown,
} from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { useAuth } from '@/lib/auth-context';
import { COUNTRIES } from '@/data/countries';
import type { ToastType } from '@/components/Toast';

interface Props {
  onBack: () => void;
  onSwitchToLogin: () => void;
  onSuccess: (email?: string) => void;
  notify: (type: ToastType, message: string) => void;
}

interface FormState {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  countryCode: string;
  phone: string;
  country: string;
  password: string;
  confirmPassword: string;
  referralCode: string;
  agreeTerms: boolean;
  agreePrivacy: boolean;
}

const EMPTY: FormState = {
  firstName: '',
  lastName: '',
  username: '',
  email: '',
  countryCode: '+230',
  phone: '',
  country: 'Mauritius',
  password: '',
  confirmPassword: '',
  referralCode: '',
  agreeTerms: false,
  agreePrivacy: false,
};

function validatePassword(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Z]/.test(pw)) return 'Password must contain at least one uppercase letter.';
  if (!/[a-z]/.test(pw)) return 'Password must contain at least one lowercase letter.';
  if (!/[0-9]/.test(pw)) return 'Password must contain at least one number.';
  return null;
}

export default function SignUpPage({ onBack, onSwitchToLogin, onSuccess, notify }: Props) {
  const { signUp } = useAuth();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [countryOpen, setCountryOpen] = useState(false);

  const selectedCountry = useMemo(
    () => COUNTRIES.find((c) => c.dialCode === form.countryCode) ?? COUNTRIES[0],
    [form.countryCode],
  );

  const update = (key: keyof FormState, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = (): boolean => {
    const e: Partial<Record<keyof FormState, string>> = {};

    if (!form.firstName.trim()) e.firstName = 'First name is required.';
    if (!form.lastName.trim()) e.lastName = 'Last name is required.';

    if (!form.username.trim()) {
      e.username = 'Username is required.';
    } else if (form.username.length < 3) {
      e.username = 'Username must be at least 3 characters.';
    } else if (!/^[a-zA-Z0-9_.]+$/.test(form.username)) {
      e.username = 'Username can only contain letters, numbers, underscores, and dots.';
    }

    if (!form.email.trim()) {
      e.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      e.email = 'Please enter a valid email address.';
    }

    if (!form.phone.trim()) {
      e.phone = 'Phone number is required.';
    } else if (!/^\d{6,15}$/.test(form.phone.replace(/[\s-]/g, ''))) {
      e.phone = 'Please enter a valid phone number.';
    }

    if (!form.country) e.country = 'Please select your country.';

    const pwErr = validatePassword(form.password);
    if (pwErr) e.password = pwErr;

    if (form.confirmPassword !== form.password) {
      e.confirmPassword = 'Passwords do not match.';
    }

    if (!form.agreeTerms) e.agreeTerms = 'You must accept the Terms & Conditions.';
    if (!form.agreePrivacy) e.agreePrivacy = 'You must agree to the Privacy Policy.';

    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;

    setLoading(true);

    const { error, needsVerification } = await signUp({
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      username: form.username.trim().toLowerCase(),
      email: form.email.trim().toLowerCase(),
      phone: `${form.countryCode}${form.phone.trim()}`,
      country: form.country,
      password: form.password,
      referralCode: form.referralCode.trim() || undefined,
    });

    setLoading(false);

    if (error) {
      const msg = error.toLowerCase();
      if (msg.includes('username') && (msg.includes('taken') || msg.includes('in use'))) {
        notify('error', 'This username is already in use.');
      } else if (msg.includes('already') || msg.includes('registered') || msg.includes('exists') || msg.includes('email_exists')) {
        notify('error', 'An account with this email already exists. Please sign in instead.');
      } else if (msg.includes('rate') || msg.includes('too many')) {
        notify('error', 'Too many registration attempts. Please wait a moment before trying again.');
      } else if (msg.includes('password') && (msg.includes('weak') || msg.includes('short') || msg.includes('security'))) {
        notify('error', 'Your password does not meet the security requirements.');
      } else if (msg.includes('unable to connect') || msg.includes('could not reach') || msg.includes('network')) {
        notify('error', 'Unable to connect to the SheTrade-PremiumHub server. Please check your internet connection and try again.');
      } else {
        notify('error', error);
      }
      return;
    }

    if (needsVerification) {
      notify('success', 'Account created! Please check your email for a verification code.');
      onSuccess(form.email.trim().toLowerCase());
    } else {
      notify('success', 'Account created successfully! Redirecting to your dashboard...');
      onSuccess();
    }
  };

  const inputClass = (key: keyof FormState) =>
    `w-full pl-10 pr-3.5 py-3 text-sm rounded-xl border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:ring-2 focus:ring-gold-500/10 transition-all ${
      errors[key] ? 'border-bear/50 focus:border-bear/50' : 'border-border focus:border-gold-500/50'
    }`;

  return (
    <AuthLayout onBack={onBack} title="Create Your Account" subtitle="Open your free trading account today — no deposit required to get started.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Name row */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">First Name</label>
            <div className="relative">
              <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <input
                type="text"
                value={form.firstName}
                onChange={(e) => update('firstName', e.target.value)}
                placeholder="John"
                className={inputClass('firstName')}
              />
            </div>
            {errors.firstName && <p className="text-xs text-bear mt-1">{errors.firstName}</p>}
          </div>
          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Last Name</label>
            <div className="relative">
              <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <input
                type="text"
                value={form.lastName}
                onChange={(e) => update('lastName', e.target.value)}
                placeholder="Doe"
                className={inputClass('lastName')}
              />
            </div>
            {errors.lastName && <p className="text-xs text-bear mt-1">{errors.lastName}</p>}
          </div>
        </div>

        {/* Username */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Username</label>
          <div className="relative">
            <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type="text"
              value={form.username}
              onChange={(e) => update('username', e.target.value)}
              placeholder="johndoe_trader"
              className={inputClass('username')}
            />
          </div>
          {errors.username && <p className="text-xs text-bear mt-1">{errors.username}</p>}
        </div>

        {/* Email */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Email Address</label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => update('email', e.target.value)}
              placeholder="you@example.com"
              className={inputClass('email')}
            />
          </div>
          {errors.email && <p className="text-xs text-bear mt-1">{errors.email}</p>}
        </div>

        {/* Phone with country code */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Phone Number</label>
          <div className="flex gap-2">
            <div className="relative flex-shrink-0">
              <button
                type="button"
                onClick={() => setCountryOpen(!countryOpen)}
                className="flex items-center gap-1 pl-3.5 pr-2 py-3 text-sm rounded-xl border border-border bg-surface text-ink hover:border-gold-500/40 transition-colors h-full"
              >
                <span className="text-xs font-medium">{selectedCountry.code}</span>
                <span className="text-xs text-ink-soft/50">{form.countryCode}</span>
                <ChevronDown className="w-3.5 h-3.5 text-ink-soft/40" />
              </button>
              {countryOpen && (
                <div className="absolute z-20 mt-1 w-56 max-h-56 overflow-y-auto rounded-xl border border-border bg-surface-2 shadow-2xl no-scrollbar">
                  {COUNTRIES.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => {
                        update('countryCode', c.dialCode);
                        setCountryOpen(false);
                      }}
                      className="flex items-center justify-between w-full px-3 py-2 text-xs text-ink hover:bg-surface-3 transition-colors"
                    >
                      <span className="text-left truncate">{c.name}</span>
                      <span className="text-ink-soft/50 ml-2 flex-shrink-0">{c.dialCode}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="relative flex-1">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => update('phone', e.target.value)}
                placeholder="1234567890"
                className={inputClass('phone')}
              />
            </div>
          </div>
          {errors.phone && <p className="text-xs text-bear mt-1">{errors.phone}</p>}
        </div>

        {/* Country */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Country</label>
          <div className="relative">
            <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30 pointer-events-none" />
            <select
              value={form.country}
              onChange={(e) => update('country', e.target.value)}
              className={`w-full pl-10 pr-9 py-3 text-sm rounded-xl border bg-surface text-ink outline-none focus:ring-2 focus:ring-gold-500/10 transition-all appearance-none cursor-pointer ${
                errors.country ? 'border-bear/50' : 'border-border focus:border-gold-500/50'
              } ${!form.country ? 'text-ink-soft/30' : ''}`}
            >
              <option value="">Select your country</option>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.name} className="text-ink bg-surface-2">
                  {c.name}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30 pointer-events-none" />
          </div>
          {errors.country && <p className="text-xs text-bear mt-1">{errors.country}</p>}
        </div>

        {/* Password */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Password</label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => update('password', e.target.value)}
              placeholder="Min. 8 chars, 1 uppercase, 1 number"
              className={`${inputClass('password')} pr-11`}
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
          {errors.password && <p className="text-xs text-bear mt-1">{errors.password}</p>}
        </div>

        {/* Confirm Password */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Confirm Password</label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type={showConfirm ? 'text' : 'password'}
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(e) => update('confirmPassword', e.target.value)}
              placeholder="Re-enter your password"
              className={`${inputClass('confirmPassword')} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowConfirm(!showConfirm)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-soft/40 hover:text-gold-300 transition-colors"
              aria-label={showConfirm ? 'Hide password' : 'Show password'}
            >
              {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {errors.confirmPassword && <p className="text-xs text-bear mt-1">{errors.confirmPassword}</p>}
        </div>

        {/* Referral Code */}
        <div>
          <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">
            Referral Code <span className="text-ink-soft/30 normal-case">(optional)</span>
          </label>
          <div className="relative">
            <Gift className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
            <input
              type="text"
              value={form.referralCode}
              onChange={(e) => update('referralCode', e.target.value)}
              placeholder="Enter referral code if you have one"
              className={inputClass('referralCode')}
            />
          </div>
        </div>

        {/* Agreements */}
        <div className="space-y-3 pt-2">
          <label className="flex items-start gap-2.5 cursor-pointer group">
            <input
              type="checkbox"
              checked={form.agreeTerms}
              onChange={(e) => update('agreeTerms', e.target.checked)}
              className="w-4 h-4 rounded border-border accent-gold-500 mt-0.5 flex-shrink-0"
            />
            <span className="text-xs text-ink-soft/60 group-hover:text-ink-soft/80 transition-colors leading-relaxed">
              I agree to the <a href="#" className="text-gold-300 hover:underline">Terms & Conditions</a> and acknowledge the risks of margin trading.
            </span>
          </label>
          {errors.agreeTerms && <p className="text-xs text-bear -mt-1">{errors.agreeTerms}</p>}

          <label className="flex items-start gap-2.5 cursor-pointer group">
            <input
              type="checkbox"
              checked={form.agreePrivacy}
              onChange={(e) => update('agreePrivacy', e.target.checked)}
              className="w-4 h-4 rounded border-border accent-gold-500 mt-0.5 flex-shrink-0"
            />
            <span className="text-xs text-ink-soft/60 group-hover:text-ink-soft/80 transition-colors leading-relaxed">
              I agree to the <a href="#" className="text-gold-300 hover:underline">Privacy Policy</a> and consent to my data being processed as described.
            </span>
          </label>
          {errors.agreePrivacy && <p className="text-xs text-bear -mt-1">{errors.agreePrivacy}</p>}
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
              Creating account...
            </>
          ) : (
            <>
              <UserPlus className="w-4 h-4" />
              Create Account
            </>
          )}
        </button>
      </form>

      {/* Footer */}
      <div className="mt-6 pt-5 border-t border-border">
        <p className="text-sm text-ink-soft/50 text-center">
          Already have an account?{' '}
          <button
            onClick={onSwitchToLogin}
            className="font-semibold text-gold-300 hover:text-gold-200 transition-colors"
          >
            Sign in
          </button>
        </p>
      </div>
    </AuthLayout>
  );
}
