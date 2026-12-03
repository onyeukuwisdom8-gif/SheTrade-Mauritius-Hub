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
  first_name: string;
  last_name: string;
  username: string;
  email: string;
  phone: string;
  country: string;
  is_admin: boolean;
  created_at: string;
  cash_balance: number;
  starting_balance: number;
  open_positions: number;
  account_locked: boolean;
  account_lock_message: string;
  withdrawal_locked: boolean;
  withdrawal_lock_message: string;
}
