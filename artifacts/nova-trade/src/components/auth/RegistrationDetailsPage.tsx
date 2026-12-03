import { useState } from 'react';
import { Globe, Loader2, LogOut, Phone, User, UserCircle } from 'lucide-react';
import { COUNTRIES } from '@/data/countries';
import { useAuth } from '@/lib/auth-context';

function normalizeCountryCode(value: string | null | undefined): string {
  const normalized = String(value ?? '').trim().toUpperCase();
  return COUNTRIES.find((country) => country.code === normalized || country.name.toUpperCase() === normalized)?.code ?? '';
}

export default function RegistrationDetailsPage() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const [firstName, setFirstName] = useState(profile.first_name ?? '');
  const [lastName, setLastName] = useState(profile.last_name ?? '');
  const [username, setUsername] = useState(profile.username ?? '');
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [country, setCountry] = useState(normalizeCountryCode(profile.country));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    if (!firstName.trim() || !lastName.trim() || !username.trim() || !phone.trim() || !country) {
      setError('Complete all fields so we can finish setting up your account.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/nova/profile/preferences', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user.email,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: username.trim().toLowerCase(),
          phone: phone.trim(),
          country,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error || 'We could not save your details. Please try again.');
        return;
      }
      await refreshProfile();
    } catch {
      setError('We could not reach the account service. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-surface px-4 py-10 text-ink">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-gold-300">SheTrade</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Finish setting up your account</h1>
            <p className="mt-2 text-sm text-ink-soft/60">Your email is verified. Add your details before your account enters administrator review.</p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink-soft/70 hover:text-ink"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>

        <form onSubmit={submit} className="space-y-5 rounded-2xl border border-border bg-surface-2 p-5 shadow-xl sm:p-7">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-ink-soft/60">
              First name
              <span className="relative mt-1.5 block">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/35" />
                <input required value={firstName} onChange={(event) => setFirstName(event.target.value)} className="w-full rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm text-ink outline-none focus:border-gold-500/50" />
              </span>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wider text-ink-soft/60">
              Last name
              <span className="relative mt-1.5 block">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/35" />
                <input required value={lastName} onChange={(event) => setLastName(event.target.value)} className="w-full rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm text-ink outline-none focus:border-gold-500/50" />
              </span>
            </label>
          </div>

          <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft/60">
            Username
            <span className="relative mt-1.5 block">
              <UserCircle className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/35" />
              <input required value={username} onChange={(event) => setUsername(event.target.value)} className="w-full rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm text-ink outline-none focus:border-gold-500/50" />
            </span>
          </label>

          <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft/60">
            Phone number
            <span className="relative mt-1.5 block">
              <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/35" />
              <input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+234 800 000 0000" className="w-full rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm text-ink outline-none focus:border-gold-500/50" />
            </span>
          </label>

          <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft/60">
            Country
            <span className="relative mt-1.5 block">
              <Globe className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/35" />
              <select required value={country} onChange={(event) => setCountry(event.target.value)} className="w-full appearance-none rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm text-ink outline-none focus:border-gold-500/50">
                <option value="">Select country</option>
                {COUNTRIES.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
            </span>
          </label>

          {error && <p role="alert" className="rounded-lg border border-bear/25 bg-bear/10 px-3 py-2 text-sm text-bear">{error}</p>}

          <button type="submit" disabled={saving} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gold-300 px-4 py-3 text-sm font-bold text-navy-950 transition-colors hover:bg-gold-200 disabled:cursor-not-allowed disabled:opacity-60">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? 'Saving details…' : 'Continue to dashboard'}
          </button>
        </form>
      </div>
    </main>
  );
}