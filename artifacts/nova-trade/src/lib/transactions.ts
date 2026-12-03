import { supabase } from '@/lib/supabase';

export type TxType =
  | 'deposit'
  | 'withdraw'
  | 'trade_open'
  | 'trade_close'
  | 'fee'
  | 'commission'
  | 'transfer_in'
  | 'transfer_out';

export type TxDirection = 'credit' | 'debit';

export interface InsertTxParams {
  userId: string;
  type: TxType;
  amount: number;
  currency?: string;
  status?: 'pending' | 'completed' | 'failed';
  description?: string;
  direction: TxDirection;
  referenceId?: string;
  balanceAfter?: number;
}

export function generateTxId(): string {
  const date = new Date();
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `TX-${ymd}-${rand}`;
}

export async function insertTransaction(params: InsertTxParams): Promise<void> {
  const {
    userId,
    type,
    amount,
    currency = 'USD',
    status = 'completed',
    description,
    direction,
    referenceId,
    balanceAfter,
  } = params;

  await supabase.from('wallet_transactions').insert({
    user_id: userId,
    tx_id: generateTxId(),
    type,
    amount,
    currency,
    status,
    description: description ?? null,
    direction,
    reference_id: referenceId ?? null,
    balance_after: balanceAfter ?? null,
  });
}
