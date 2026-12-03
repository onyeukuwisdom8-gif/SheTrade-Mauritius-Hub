import { supabase } from '@/lib/supabase';

/**
 * Syncs the wallets table to match the portfolio's cash_balance.
 * Called after any operation that changes portfolios.cash_balance so the
 * dashboard (which reads from wallets via ensure_wallet) stays in sync.
 */
export async function syncWalletBalance(
  userId: string,
  newCashBalance: number,
  delta: number,
): Promise<void> {
  const { data: wallet } = await supabase
    .from('wallets')
    .select('available_balance, total_balance, total_deposits, total_withdrawals')
    .eq('user_id', userId)
    .maybeSingle();

  if (!wallet) {
    // ensure_wallet RPC will create it; call it then update
    await supabase.rpc('ensure_wallet');
    const { data: w } = await supabase
      .from('wallets')
      .select('available_balance, total_balance, total_deposits, total_withdrawals')
      .eq('user_id', userId)
      .maybeSingle();
    if (!w) return;
    await supabase
      .from('wallets')
      .update({
        available_balance: newCashBalance,
        total_balance: newCashBalance,
        total_deposits: delta > 0 ? (w.total_deposits ?? 0) + delta : w.total_deposits,
        total_withdrawals: delta < 0 ? (w.total_withdrawals ?? 0) + (-delta) : w.total_withdrawals,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);
    return;
  }

  await supabase
    .from('wallets')
    .update({
      available_balance: newCashBalance,
      total_balance: newCashBalance,
      total_deposits: delta > 0 ? (wallet.total_deposits ?? 0) + delta : wallet.total_deposits,
      total_withdrawals: delta < 0 ? (wallet.total_withdrawals ?? 0) + (-delta) : wallet.total_withdrawals,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId);
}
