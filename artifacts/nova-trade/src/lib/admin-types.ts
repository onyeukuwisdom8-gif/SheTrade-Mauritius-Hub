export type ApprovalStatus = 'draft' | 'pending' | 'approved' | 'disabled';
export type WithdrawalStatus = 'pending' | 'approved' | 'denied' | 'completed';

export interface BalanceAdjustment {
  id: string;
  user_id: string;
  admin_id: string | null;
  amount: number;
  reason: string;
  previous_balance: number;
  new_balance: number;
  created_at: string;
}

export interface AccountLock {
  id: string;
  user_id: string;
  locked: boolean;
  lock_message: string;
  locked_by: string | null;
  locked_at: string | null;
}

export interface WithdrawalLock {
  id: string;
  user_id: string;
  locked: boolean;
  lock_message: string;
  locked_by: string | null;
  locked_at: string | null;
}

export interface DepositAccount {
  id: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  routing_number: string;
  swift_code: string;
  country: string;
  currency: string;
  status: ApprovalStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CryptoWallet {
  id: string;
  coin: string;
  network: string;
  address: string;
  label: string;
  status: ApprovalStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DepositRequest {
  id: string;
  user_id: string;
  amount: number;
  currency: string;
  method: 'bank' | 'crypto';
  method_details: Record<string, unknown>;
  status: 'pending' | 'approved' | 'denied' | 'completed';
  approved_by: string | null;
  approved_at: string | null;
  denied_reason: string;
  created_at: string;
  updated_at: string;
  user_name: string;
  user_email: string;
}

export interface WithdrawalRequest {
  id: string;
  user_id: string;
  amount: number;
  currency: string;
  method: 'bank' | 'crypto';
  destination_details: Record<string, string>;
  status: WithdrawalStatus;
  verification_code: string;
  verified: boolean;
  approved_by: string | null;
  approved_at: string | null;
  denied_reason: string;
  created_at: string;
  updated_at: string;
}

export interface AdminNotification {
  id: string;
  title: string;
  body: string;
  image_url: string;
  published: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminSetting {
  id: string;
  key: string;
  value: string;
  updated_by: string | null;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  admin_id: string | null;
  action: string;
  target_user_id: string | null;
  details: Record<string, unknown>;
  ip_address: string;
  created_at: string;
}

export interface AdminUserWithLocks {
  id: string;
  portfolio_id?: string | null;
  wallet_id?: string | null;
  account_id?: string | null;
  clerk_user_id?: string | null;
  verification_status?: 'pending' | 'verified' | 'unlinked' | string;
  first_name: string;
  last_name: string;
  username: string;
  email: string;
  phone: string;
  country: string;
  currency: string;
  is_admin: boolean;
  status: 'UNDER_REVIEW' | 'ACTIVE' | 'SUSPENDED' | string;
  created_at: string;
  cash_balance: number;
  starting_balance: number;
  open_positions: number;
  total_profit: number;
  admin_pnl_override: number | null;
  account_locked: boolean;
  account_lock_message: string;
  withdrawal_locked: boolean;
  withdrawal_lock_message: string;
}

export interface AdminCustomerDetail {
  customer: AdminUserWithLocks;
  identity: {
    profile_id: string;
    clerk_user_id: string | null;
    email: string | null;
    username: string | null;
    first_name: string;
    last_name: string;
    phone: string | null;
    country: string | null;
    verification_status: string;
    account_status: string;
    created_at: string;
    last_activity_at: string | null;
  };
  financial: {
    currency: string;
    cash_balance: number;
    available_balance: number;
    trading_balance: number;
    reserved_funds: number;
    equity: number;
    buying_power: number;
    realized_pnl: number;
    unrealized_pnl: number;
    total_pnl: number;
    total_balance: number;
    pending_balance: number;
    total_deposits: number;
    total_withdrawals: number;
  };
  provisioning: {
    portfolio_id: string | null;
    wallet_id: string | null;
    account_id: string | null;
    portfolio_provisioned: boolean;
    wallet_provisioned: boolean;
    currency: string;
  };
  valuation: Record<string, unknown>;
  positions: Array<Record<string, any>>;
  trades: Array<Record<string, any>>;
  orders: Array<Record<string, any>>;
  transactions: Array<Record<string, any>>;
  accounting_events: Array<Record<string, any>>;
  operations: Array<Record<string, any>>;
  notifications: Array<Record<string, any>>;
  balance_adjustments: BalanceAdjustment[];
  audit_events: Array<Record<string, any>>;
  deposit_requests: Array<Record<string, any>>;
  withdrawal_requests: Array<Record<string, any>>;
}
