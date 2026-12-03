import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth as useClerkAuth, useClerk, useUser } from '@clerk/react';

export interface Profile {
  id: string; first_name: string; last_name: string; username: string | null;
  phone: string | null; country: string | null; referral_code: string | null;
  is_admin: boolean; status?: 'ACTIVE' | 'UNDER_REVIEW' | 'PENDING' | 'SUSPENDED' | 'BANNED' | string;
  role?: 'USER' | 'SUPPORT' | 'ADMIN' | 'SUPER_ADMIN'; last_login_at?: string | null;
  updated_at?: string; account_locked?: boolean; account_lock_message?: string;
  withdrawal_locked?: boolean; withdrawal_lock_message?: string; currency?: string;
}
export interface LiveValuationPosition {
  id: string; symbol: string; side: 'long' | 'short'; size: number;
  entry_price: number; mark_price: number; bid: number; ask: number;
  market_value: number; reserved_funds: number; unrealized_pnl: number;
}
export interface LiveValuation {
  generated_at: string; cash_balance: number; available_balance: number;
  trading_balance: number; reserved_funds: number; market_value: number;
  unrealized_pnl: number; realized_pnl: number; total_pnl: number;
  equity: number; positions: LiveValuationPosition[];
}
export interface DashboardData {
  account: { id: string; user_id: string; account_number: string | null; currency: string; available_balance: number; cash_balance: number; total_balance: number; pending_balance: number; trading_balance: number; total_deposits: number; total_withdrawals: number; total_profit: number };
  portfolio: { cash_balance: number; starting_balance: number; trading_balance: number; admin_total_balance_override: number | null; admin_cash_balance: number | null; admin_starting_balance: number | null; admin_trading_balance: number | null; admin_equity_override: number | null; admin_pnl_override: number | null; admin_portfolio_value_override: number | null; admin_override_active: boolean } | null;
  valuation: LiveValuation; recentTransactions: Array<Record<string, unknown>>; investments: Array<Record<string, unknown>>;
}
export interface SignUpData { firstName: string; lastName: string; username: string; email: string; phone: string; country: string; currency?: string; phoneCountryCode?: string; password: string; referralCode?: string }
type UserResource = { id: string; email?: string; createdAt?: number | Date | null; created_at?: string; publicMetadata?: Record<string, any>; user_metadata?: Record<string, any> };
interface Session { user: UserResource; access_token: string }
export type VerificationKind = 'signup_email' | 'second_factor';
export type SecondFactorStrategy = 'totp' | 'email_code' | 'phone_code' | 'backup_code';
export interface AuthChallenge { email: string; kind: VerificationKind; strategy?: SecondFactorStrategy; safeIdentifier?: string }
interface AuthResult { error: string | null; errorCode?: string; needsVerification?: boolean; challenge?: AuthChallenge }
interface AuthContextValue {
  session: Session | null; user: UserResource; profile: Profile; loading: boolean; profileLoading: boolean; profileError: string | null; authChallenge: AuthChallenge | null;
  signUp: (data: SignUpData) => Promise<AuthResult>; verifyEmail: (code: string) => Promise<AuthResult>; resendVerificationCode: (email: string) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<AuthResult>; signOut: () => Promise<void>; resetPassword: (email: string) => Promise<{ error: string | null }>; updatePassword: (code: string, password: string) => Promise<{ error: string | null }>;
  loadDashboard: () => Promise<{ data: DashboardData | null; error: string | null }>; loadValuation: () => Promise<{ data: LiveValuation | null; error: string | null }>; refreshProfile: () => Promise<void>;
}

const api = '/api/nova';
const ANONYMOUS_USER: UserResource = { id: '', email: undefined, createdAt: null, created_at: '', publicMetadata: {}, user_metadata: {} };
const EMPTY_PROFILE: Profile = {
  id: '', first_name: '', last_name: '', username: null, phone: null, country: null,
  referral_code: null, is_admin: false, status: 'PENDING', role: 'USER',
  account_locked: false, account_lock_message: '', withdrawal_locked: false,
  withdrawal_lock_message: '', currency: 'USD',
};
const AuthContext = createContext<AuthContextValue | null>(null);
const friendly = (error: unknown) => error instanceof Error ? error.message : 'Unable to reach the Nova API.';

function parseProfile(value: Record<string, unknown> | null | undefined): Profile | null {
  if (!value?.id) return null;
  return {
    id: String(value.id),
    first_name: String(value.firstName ?? value.first_name ?? ''),
    last_name: String(value.lastName ?? value.last_name ?? ''),
    username: value.username == null ? null : String(value.username),
    phone: value.phone == null ? null : String(value.phone),
    country: value.country == null ? null : String(value.country),
    referral_code: value.referralCode == null && value.referral_code == null ? null : String(value.referralCode ?? value.referral_code),
    is_admin: Boolean(value.isAdmin ?? value.is_admin) || value.role === 'ADMIN' || value.role === 'SUPER_ADMIN',
    status: value.status == null ? undefined : String(value.status),
    role: value.role as Profile['role'],
    account_locked: Boolean(value.accountLocked ?? value.account_locked),
    account_lock_message: String(value.accountLockMessage ?? value.account_lock_message ?? ''),
    withdrawal_locked: Boolean(value.withdrawalLocked ?? value.withdrawal_locked),
    withdrawal_lock_message: String(value.withdrawalLockMessage ?? value.withdrawal_lock_message ?? ''),
    currency: String(value.currency ?? value.portfolioCurrency ?? 'USD'),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useClerkAuth();
  const { user: clerkUser } = useUser();
  const { signOut: clerkSignOut } = useClerk();
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const user: UserResource = clerkUser ? {
    id: clerkUser.id,
    email: clerkUser.primaryEmailAddress?.emailAddress,
    createdAt: clerkUser.createdAt,
    created_at: clerkUser.createdAt ? new Date(clerkUser.createdAt).toISOString() : '',
    publicMetadata: clerkUser.publicMetadata,
    user_metadata: clerkUser.publicMetadata,
  } : ANONYMOUS_USER;

  const refreshProfile = useCallback(async () => {
    if (!isLoaded || !isSignedIn) {
      setProfile(EMPTY_PROFILE);
      setProfileLoading(false);
      setProfileError(null);
      return;
    }
    setProfileLoading(true);
    setProfileError(null);
    try {
      const response = await fetch(`${api}/me`, { cache: 'no-store', credentials: 'same-origin' });
      const body = await response.json().catch(() => ({}));
      const nextProfile = parseProfile(body.user ?? body);
      if (response.ok && nextProfile) {
        setProfile(nextProfile);
      } else if (response.status === 401 || response.status === 403) {
        setProfile(EMPTY_PROFILE);
        setProfileError(typeof body.error === 'string' ? body.error : 'Your session is no longer authorized.');
      } else {
        setProfileError(typeof body.error === 'string' ? body.error : 'Unable to load your account profile.');
      }
    } catch {
      // Preserve a verified profile during a transient refresh failure. A
      // temporary network/database error must not make an active or Admin
      // session look like an unprivileged account.
      setProfileError('Unable to reach the account service.');
    } finally {
      setProfileLoading(false);
    }
  }, [isLoaded, isSignedIn]);

  useEffect(() => { void refreshProfile(); }, [refreshProfile, userId]);

  const loadDashboard = useCallback(async () => {
    if (!isSignedIn) return { data: null, error: 'Authentication required.' };
    try {
      const response = await fetch(`${api}/dashboard`, { cache: 'no-store', credentials: 'same-origin' });
      const body = await response.json();
      if (!response.ok || !body.account) return { data: null, error: body.error || 'Unable to load your account.' };
      return { data: body as DashboardData, error: null };
    } catch (error) { return { data: null, error: friendly(error) }; }
  }, [isSignedIn]);

  const loadValuation = useCallback(async () => {
    if (!isSignedIn) return { data: null, error: 'Authentication required.' };
    try {
      const response = await fetch(`${api}/valuation`, { cache: 'no-store', credentials: 'same-origin' });
      const body = await response.json();
      if (!response.ok || !body.valuation) return { data: null, error: body.error || 'Unable to load live valuation.' };
      return { data: body.valuation as LiveValuation, error: null };
    } catch (error) { return { data: null, error: friendly(error) }; }
  }, [isSignedIn]);

  const signIn = async () => ({ error: 'Use the Clerk sign-in page to manage this account.' });
  const signUp = async () => ({ error: 'Use the Clerk sign-up page to create this account.' });
  const verifyEmail = async () => ({ error: 'Continue verification in the Clerk sign-up page.' });
  const simpleSuccess = async () => ({ error: 'Use the Clerk sign-in page to manage this account.' });
  const session = isSignedIn ? { user, access_token: '' } : null;
  return (
    <AuthContext.Provider value={{
      session, user, profile, loading: !isLoaded, profileLoading, profileError, authChallenge: null,
      signUp, verifyEmail, resendVerificationCode: simpleSuccess, signIn,
      signOut: async () => { await clerkSignOut(); }, resetPassword: simpleSuccess,
      updatePassword: simpleSuccess, loadDashboard, loadValuation, refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}