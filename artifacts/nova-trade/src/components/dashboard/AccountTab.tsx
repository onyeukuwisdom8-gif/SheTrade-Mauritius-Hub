import { useEffect, useState } from 'react';
import { UserCircle, Save, Mail, Phone, Globe, User, Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { COUNTRIES } from '@/data/countries';
import type { ToastType } from '@/components/Toast';

function normalizeCountryCode(value: string | null | undefined): string {
  const normalized = String(value ?? '').trim().toUpperCase();
  return COUNTRIES.find((country) => country.code === normalized || country.name.toUpperCase() === normalized)?.code ?? '';
}

interface Props {
  notify: (type: ToastType, message: string) => void;
}

export default function AccountTab({ notify }: Props) {
  const { user, profile, refreshProfile } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (loading === false) return;
    if (profile) {
      setFirstName(profile.first_name ?? '');
      setLastName(profile.last_name ?? '');
      setUsername(profile.username ?? '');
      setPhone(profile.phone ?? '');
      setCountry(normalizeCountryCode(profile.country));
    } else if (user) {
      // Profile row may not exist yet — populate from auth metadata instead of hanging.
      const meta = user.user_metadata ?? {};
      setFirstName(meta.first_name ?? '');
      setLastName(meta.last_name ?? '');
      setUsername(meta.username ?? '');
      setPhone(meta.phone ?? '');
      setCountry(meta.country ?? '');
    }
    setLoading(false);
  }, [profile, user, loading]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!country) {
      notify('error', 'Select your country so we can keep your account currency accurate.');
      return;
    }
    setSaving(true);
    let errorMessage: string | null = null;
    try {
      const response = await fetch('/api/nova/profile/preferences', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user.email,
          firstName,
          lastName,
          username: username || null,
          phone: phone || null,
          country,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) errorMessage = body.error || 'Could not save your profile.';
    } catch {
      errorMessage = 'Could not reach the account service. Please try again.';
    }
    setSaving(false);
    if (errorMessage) {
      notify('error', errorMessage);
    } else {
      await refreshProfile();
      notify('success', 'Profile updated successfully.');
    }
  };

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="animate-spin w-8 h-8 border-2 border-gold-300 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Account Settings</h1>
        <p className="text-sm text-ink-soft/50">Manage your profile information and preferences.</p>
      </div>

      {/* Profile card */}
      <div className="bg-surface-2 rounded-xl border border-border p-5">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-navy-950 font-bold text-xl">
            {(username || firstName || 'T').charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="text-lg font-bold text-ink">{firstName} {lastName}</div>
            <div className="text-sm text-ink-soft/50">{user?.email}</div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">First Name</label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Last Name</label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Username</label>
            <div className="relative">
              <UserCircle className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Choose a username"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Email (read-only)</label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <input
                type="email"
                value={user?.email ?? ''}
                disabled
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface-3 text-ink-soft/50 outline-none cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Phone</label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 234 567 890"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Country</label>
            <div className="relative">
              <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/30" />
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
              >
                <option value="">Select country</option>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-5 py-2.5 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Changes
          </button>
        </form>
      </div>
    </div>
  );
}
