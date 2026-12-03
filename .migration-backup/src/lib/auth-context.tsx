import { createContext, useCallback, useContext, useEffect, useState, useRef, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, getSupabaseUrl, getSupabaseAnonKey, initSupabase, onClientReady } from '@/lib/supabase';

export interface Profile {
  id: string;
  first_name: string;
  last_name: string;
  username: string | null;
  phone: string | null;
  country: string | null;
  referral_code: string | null;
  is_admin: boolean;
  status?: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  role?: 'USER' | 'SUPPORT' | 'ADMIN' | 'SUPER_ADMIN';
  last_login_at?: string | null;
  updated_at?: string;
  account_locked?: boolean;
  account_lock_message?: string;
  withdrawal_locked?: boolean;
  withdrawal_lock_message?: string;
}

export interface DashboardData {
  account: {
    id: string;
    user_id: string;
    account_number: string | null;
    currency: string;
    available_balance: number;
    total_balance: number;
    pending_balance: number;
    total_deposits: number;
    total_withdrawals: number;
    total_profit: number;
  };
  portfolio: {
    cash_balance: number;
    starting_balance: number;
    trading_balance: number;
    admin_cash_balance: number | null;
    admin_starting_balance: number | null;
    admin_trading_balance: number | null;
    admin_equity_override: number | null;
    admin_pnl_override: number | null;
    admin_portfolio_value_override: number | null;
    admin_override_active: boolean;
  } | null;
  recentTransactions: Array<Record<string, unknown>>;
  investments: Array<Record<string, unknown>>;
}

export interface SignUpData {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  phone: string;
  country: string;
  password: string;
  referralCode?: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  signUp: (data: SignUpData) => Promise<{ error: string | null; needsVerification?: boolean; email?: string }>;
  verifyEmail: (email: string, code: string) => Promise<{ error: string | null; session?: Session | null }>;
  resendVerificationCode: (email: string) => Promise<{ error: string | null }>;
  signIn: (emailOrUsername: string, password: string) => Promise<{ error: string | null; needsVerification?: boolean; email?: string }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  loadDashboard: () => Promise<{ data: DashboardData | null; error: string | null }>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function edgeFunctionUrl(): string {
  return `${getSupabaseUrl()}/functions/v1/auth-proxy`;
}

function anonKey(): string {
  return getSupabaseAnonKey();
}

function translateError(error: string): string {
  const msg = error.toLowerCase();

  if (msg.includes('username') && (msg.includes('taken') || msg.includes('in use') || msg.includes('exists'))) {
    return 'This username is already in use.';
  }
  if (msg.includes('already') || msg.includes('registered') || msg.includes('exists') || msg.includes('duplicate') || msg.includes('email_exists')) {
    return 'An account with this email already exists.';
  }
  if (msg.includes('username_exists')) {
    return 'This username is already in use.';
  }
  if (msg.includes('rate') || msg.includes('too many') || msg.includes('rate_limited')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (msg.includes('weak') || (msg.includes('password') && msg.includes('short'))) {
    return 'Your password does not meet the security requirements.';
  }
  if (msg.includes('invalid') && (msg.includes('credential') || msg.includes('email') || msg.includes('password'))) {
    return 'Invalid email or password.';
  }
  if (msg.includes('validation')) {
    if (msg.includes('email')) return 'Please enter a valid email address.';
    if (msg.includes('username')) return 'Username must be at least 3 characters and can only contain letters, numbers, underscores, and dots.';
    if (msg.includes('password')) return 'Your password does not meet the security requirements.';
    if (msg.includes('phone')) return 'Please enter a valid phone number.';
    return 'Please correct the highlighted fields.';
  }
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network error') || msg.includes('server_unavailable') || msg.includes('unavailable') || msg.includes('could not reach')) {
    return 'Unable to connect to the SheTrade-PremiumHub server. Please check your internet connection and try again.';
  }
  if (msg.includes('database')) {
    return 'Something went wrong while creating your account. Please try again.';
  }
  return error;
}

function parseStructuredError(data: Record<string, unknown>): string | null {
  const code = data.code as string | undefined;
  const error = data.error as string | undefined;
  if (!code && !error) return null;
  return translateError(error || code || 'Unknown error');
}

async function postToEdge(
  action: string,
  payload: Record<string, unknown>,
  retries = 1,
  accessToken?: string,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const url = edgeFunctionUrl();
  const key = anonKey();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (key) {
    headers['apikey'] = key;
    headers['Authorization'] = `Bearer ${accessToken || key}`;
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      const res = await fetch(url, {
        method: 'POST',
        headers,
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({ action, ...payload }),
      });

      clearTimeout(timeout);

      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }

  return {
    ok: false,
    status: 0,
    data: { code: 'NETWORK_ERROR', error: lastError?.message || 'Network error' },
  };
}

async function resolveUsernameToEmail(username: string): Promise<string | null> {
  try {
    const { ok, data } = await postToEdge('lookup-email', { username: username.trim().toLowerCase() });
    if (!ok) return null;
    return (data.email as string) ?? null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const listenerRef = useRef<{ subscription: { unsubscribe: () => void } } | null>(null);
  const userIdRef = useRef<string | null>(null);
  const pendingCredentials = useRef<{ email: string; password: string } | null>(null);

  const attachAuthListener = () => {
    if (listenerRef.current) {
      listenerRef.current.subscription.unsubscribe();
    }
    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === 'TOKEN_REFRESH_FAILED' || (event === 'SIGNED_OUT')) {
        setSession(null);
        setProfile(null);
        userIdRef.current = null;
        return;
      }
      setSession(newSession);
      if (!newSession) setProfile(null);
    });
    listenerRef.current = listener;
  };

  useEffect(() => {
    let mounted = true;

    const timeout = setTimeout(() => {
      if (mounted) setLoading(false);
    }, 5000);

    (async () => {
      try {
        await initSupabase();
      } catch {
        // continue with fallback env values
      }

      if (!mounted) return;

      attachAuthListener();

      try {
        const { data, error } = await supabase.auth.getSession();
        if (error && error.message?.includes('refresh_token_not_found')) {
          await supabase.auth.signOut();
          if (mounted) setSession(null);
        } else if (mounted) {
          setSession(data.session);
        }
      } catch {
        // ignore — no session
      }

      if (mounted) {
        setLoading(false);
        clearTimeout(timeout);
      }
    })();

    const removeReady = onClientReady(() => {
      if (!mounted) return;
      attachAuthListener();
    });

    return () => {
      mounted = false;
      clearTimeout(timeout);
      removeReady();
      if (listenerRef.current) {
        listenerRef.current.subscription.unsubscribe();
        listenerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const userId = session?.user?.id ?? null;
    if (userIdRef.current === userId) return;
    userIdRef.current = userId;

    if (!userId || !session?.access_token) {
      setProfile(null);
      return;
    }
    let mounted = true;

    const loadProfile = async () => {
      const { ok, data } = await postToEdge('me', {}, 1, session.access_token);
      const user = data.user as Record<string, unknown> | undefined;

      if (mounted && ok && user && typeof user.id === 'string') {
        setProfile({
          id: user.id,
          first_name: typeof user.firstName === 'string' ? user.firstName : '',
          last_name: typeof user.lastName === 'string' ? user.lastName : '',
          username: typeof user.username === 'string' ? user.username : null,
          phone: typeof user.phone === 'string' ? user.phone : null,
          country: typeof user.country === 'string' ? user.country : null,
          referral_code: null,
          is_admin: user.role === 'ADMIN' || user.role === 'SUPER_ADMIN',
          status: user.status as Profile['status'],
          role: user.role as Profile['role'],
          account_locked: Boolean(user.accountLocked),
          account_lock_message: typeof user.accountLockMessage === 'string' ? user.accountLockMessage : '',
          withdrawal_locked: Boolean(user.withdrawalLocked),
          withdrawal_lock_message: typeof user.withdrawalLockMessage === 'string' ? user.withdrawalLockMessage : '',
        });
        return;
      }

      const { data: fallbackProfile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (mounted && fallbackProfile) setProfile(fallbackProfile as Profile);
    };

    loadProfile();

    return () => { mounted = false; };
  }, [session?.user?.id, session?.access_token]);

  const loadDashboard = useCallback(async (): Promise<{ data: DashboardData | null; error: string | null }> => {
    if (!session?.access_token) return { data: null, error: 'Authentication required.' };
    const { ok, data } = await postToEdge('dashboard', {}, 1, session.access_token);
    if (!ok || !data.account || typeof data.account !== 'object') {
      return { data: null, error: 'Unable to load your account.' };
    }
    return { data: data as unknown as DashboardData, error: null };
  }, [session?.access_token]);

  const signUp = async (data: SignUpData) => {
    try {
      await initSupabase();

      // Try edge function first
      const { ok, status, data: result } = await postToEdge('signup', {
        email: data.email,
        password: data.password,
        firstName: data.firstName,
        lastName: data.lastName,
        username: data.username,
        phone: data.phone,
        country: data.country,
        referralCode: data.referralCode || null,
      });

      if (ok && !result.error) {
        const accessToken = result.accessToken as string | undefined;
        const refreshToken = result.refreshToken as string | undefined;
        if (accessToken && refreshToken) {
          const { data: sessionData } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionData.session) {
            setSession(sessionData.session);
            return { error: null, needsVerification: false, email: data.email.trim().toLowerCase() };
          }
        }
        pendingCredentials.current = {
          email: data.email.trim().toLowerCase(),
          password: data.password,
        };
        return { error: null, needsVerification: false, email: data.email.trim().toLowerCase() };
      }

      // If edge function returned a structured error, use it
      if (status > 0 && status !== 0) {
        const structuredMsg = parseStructuredError(result);
        if (structuredMsg) {
          return { error: structuredMsg };
        }
        const errorMsg = (result.error as string) || `Registration failed (${status})`;
        return { error: translateError(errorMsg) };
      }

      // Edge function unreachable (status 0 = network error) — fall back to direct Supabase signup
      // This handles the case where the anon key is expired and the gateway rejects the request
      const { data: directData, error: directError } = await supabase.auth.signUp({
        email: data.email.trim().toLowerCase(),
        password: data.password,
        options: {
          data: {
            first_name: data.firstName.trim(),
            last_name: data.lastName.trim(),
            username: data.username.trim().toLowerCase(),
            phone: data.phone,
            country: data.country,
            referral_code: data.referralCode || null,
          },
        },
      });

      if (directError) {
        return { error: translateError(directError.message) };
      }

      // Check if user already exists (Supabase returns a fake user object for duplicate emails)
      if (directData.user && !directData.session && directData.user.identities?.length === 0) {
        return { error: 'An account with this email already exists.' };
      }

      pendingCredentials.current = {
        email: data.email.trim().toLowerCase(),
        password: data.password,
      };

      // If we got a session directly, return without verification needed
      if (directData.session) {
        setSession(directData.session);
        return { error: null, needsVerification: false, email: data.email.trim().toLowerCase() };
      }

      // No session — need email verification
      return { error: null, needsVerification: true, email: data.email.trim().toLowerCase() };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      return { error: translateError(message) };
    }
  };

  const verifyEmail = async (email: string, code: string) => {
    try {
      await initSupabase();
      const { ok, status, data: result } = await postToEdge('verify-code', { email, code });

      if (ok && !result.error) {
        const accessToken = result.accessToken as string | undefined;
        const refreshToken = result.refreshToken as string | undefined;
        if (accessToken && refreshToken) {
          const { data: sessionData } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionData.session) {
            setSession(sessionData.session);
            pendingCredentials.current = null;
            return { error: null, session: sessionData.session };
          }
        }
      }

      // If edge function returned a structured error
      if (status > 0 && (result.error as string)) {
        return { error: parseStructuredError(result) || translateError(result.error as string) };
      }

      // Edge function unreachable — try direct Supabase OTP verification
      const { data: otpData, error: otpError } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.trim(),
        type: 'email',
      });

      if (otpError) {
        return { error: translateError(otpError.message) };
      }

      if (otpData.session) {
        setSession(otpData.session);
        pendingCredentials.current = null;
        return { error: null, session: otpData.session };
      }

      // Fall back to password sign-in if we have credentials
      const creds = pendingCredentials.current;
      if (creds && creds.email === email.trim().toLowerCase()) {
        const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
          email: creds.email,
          password: creds.password,
        });
        pendingCredentials.current = null;
        if (!signInErr && signInData.session) {
          setSession(signInData.session);
          return { error: null, session: signInData.session };
        }
      }

      const { data: currentSession } = await supabase.auth.getSession();
      if (currentSession.session) {
        setSession(currentSession.session);
        return { error: null, session: currentSession.session };
      }

      return { error: 'Email verified, but we could not start your session. Please sign in to continue.' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      return { error: translateError(message) };
    }
  };

  const resendVerificationCode = async (email: string) => {
    try {
      await initSupabase();
      const { ok, status, data: result } = await postToEdge('resend-code', { email });

      if (ok && !result.error) {
        return { error: null };
      }

      if (status > 0 && (result.error as string)) {
        return { error: parseStructuredError(result) || translateError(result.error as string) };
      }

      // Edge function unreachable — try direct Supabase OTP resend
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: { shouldCreateUser: false },
      });

      if (otpError) {
        return { error: translateError(otpError.message) };
      }

      return { error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      return { error: translateError(message) };
    }
  };

  const signIn = async (emailOrUsername: string, password: string) => {
    try {
      await initSupabase();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The authentication service is unavailable.';
      return { error: translateError(message) };
    }

    let email = emailOrUsername.trim();

    if (!email.includes('@')) {
      const resolved = await resolveUsernameToEmail(email);
      if (!resolved) {
        return { error: 'Invalid email or password.' };
      }
      email = resolved;
    }

    try {
      const { ok, status, data: result } = await postToEdge('signin', {
        email: email.trim().toLowerCase(),
        password,
      }, 1);

      if (!ok || !result.accessToken || !result.refreshToken) {
        if (status !== 0) {
          if (result.code === 'EMAIL_NOT_VERIFIED') {
            return {
              error: 'Please verify your email before signing in.',
              needsVerification: true,
              email: (result.email as string) || email.trim().toLowerCase(),
            };
          }
          const message = (result.error as string) || (status === 401 ? 'Invalid email or password.' : 'Unable to sign in.');
          return { error: translateError(message) };
        }

        const { data: directData, error: directError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (directError) {
          const msg = directError.message.toLowerCase();
          if (msg.includes('email not confirmed') || msg.includes('email_not_confirmed')) {
            return {
              error: 'Please verify your email before signing in.',
              needsVerification: true,
              email: email.trim().toLowerCase(),
            };
          }
          return { error: translateError(directError.message) };
        }
        if (!directData.session) {
          return { error: 'Unable to sign in.' };
        }
        setSession(directData.session);
        return { error: null };
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
        access_token: result.accessToken as string,
        refresh_token: result.refreshToken as string,
      });
      if (sessionError || !sessionData.session) {
        return { error: 'Unable to establish your session. Please try again.' };
      }

      setSession(sessionData.session);
      return { error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      return { error: translateError(message) };
    }
  };

  const signOut = async () => {
    try {
      if (session?.access_token) {
        await postToEdge('logout', {}, 0, session.access_token);
      }
      await supabase.auth.signOut();
    } catch {
      // session may already be invalid
    }
    setSession(null);
    setProfile(null);
    userIdRef.current = null;
  };

  const resetPassword = async (email: string) => {
    try {
      await initSupabase();
      const { ok, status, data: result } = await postToEdge('reset-password', { email });

      if (ok && !result.error) {
        return { error: null };
      }

      if (status > 0 && (result.error as string)) {
        return { error: parseStructuredError(result) || translateError(result.error as string) };
      }

      // Edge function unreachable — try direct Supabase reset
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        {
          redirectTo: `${window.location.origin}/?mode=reset`,
        },
      );

      if (resetError) {
        return { error: translateError(resetError.message) };
      }

      return { error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      return { error: translateError(message) };
    }
  };

  const updatePassword = async (newPassword: string) => {
    await initSupabase();
    const { data: sessionData } = await supabase.auth.getSession();

    let accessToken: string | undefined = sessionData.session?.access_token;

    if (!accessToken) {
      const hash = window.location.hash.substring(1);
      const params = new URLSearchParams(hash);
      accessToken = params.get('access_token') || undefined;
    }

    if (!accessToken) {
      const params = new URLSearchParams(window.location.search);
      accessToken = params.get('access_token') || undefined;
    }

    if (!accessToken) {
      return { error: 'Your session has expired. Please request a new reset link.' };
    }

    try {
      const { ok, status, data: result } = await postToEdge('update-password', { accessToken, newPassword });

      if (ok && !result.error) {
        return { error: null };
      }

      if (status > 0 && (result.error as string)) {
        return { error: parseStructuredError(result) || translateError(result.error as string) };
      }

      // Edge function unreachable — try direct Supabase password update
      const userClient = supabase;
      const { error: updateError } = await userClient.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        return { error: translateError(updateError.message) };
      }

      return { error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      return { error: translateError(message) };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        signUp,
        verifyEmail,
        resendVerificationCode,
        signIn,
        signOut,
        resetPassword,
        updatePassword,
        loadDashboard,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
