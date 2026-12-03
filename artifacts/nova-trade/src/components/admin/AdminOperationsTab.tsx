import { useCallback, useEffect, useState } from 'react';
import { Activity, Check, CircleDollarSign, Loader2, Play, RotateCcw, XCircle } from 'lucide-react';
import type { ToastType } from '@/components/Toast';
import type { AdminRpc } from '@/lib/admin-rpc';

interface AdminOperationsTabProps {
  users: Array<{ id: string; email: string; first_name: string; last_name: string }>;
  notify: (type: ToastType, message: string) => void;
  rpc: AdminRpc;
}

interface Operation {
  id: string;
  user_id: string;
  kind: string;
  status: string;
  currency: string;
  allocation: number;
  expected_return: number;
  actual_return: number | null;
  description: string | null;
  created_at: string;
}

export default function AdminOperationsTab({ users, notify, rpc }: AdminOperationsTabProps) {
  const [operations, setOperations] = useState<Operation[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ userId: '', kind: 'capital_allocation', allocation: '', expectedReturn: '0', description: '' });

  const loadOperations = useCallback(async () => {
    setLoading(true);
    const { data, error } = await rpc('admin_get_operations', { p_limit: 200 });
    if (error) notify('error', error.message || 'Could not load simulated operations.');
    setOperations((data as Operation[]) ?? []);
    setLoading(false);
  }, [notify, rpc]);

  useEffect(() => { void loadOperations(); }, [loadOperations]);

  const createOperation = async () => {
    if (!form.userId || !form.allocation || !form.description.trim()) {
      notify('error', 'Choose a user, allocation amount, and description.');
      return;
    }
    setSaving(true);
    const { error } = await rpc('admin_create_operation', {
      p_user_id: form.userId,
      p_kind: form.kind,
      p_allocation: form.allocation,
      p_expected_return: form.expectedReturn || '0',
      p_description: form.description.trim(),
      p_currency: 'USD',
    });
    setSaving(false);
    if (error) {
      notify('error', error.message || 'Could not create simulated operation.');
      return;
    }
    setForm({ userId: '', kind: 'capital_allocation', allocation: '', expectedReturn: '0', description: '' });
    notify('success', 'Simulated operation created.');
    void loadOperations();
  };

  const action = async (operation: Operation, nextAction: 'activate' | 'complete' | 'cancel' | 'settle') => {
    const actualReturn = nextAction === 'complete'
      ? window.prompt('Actual return/loss for this simulated operation:', String(operation.expected_return ?? 0))
      : null;
    if (nextAction === 'complete' && actualReturn == null) return;
    if (nextAction === 'settle' && !window.confirm('Settle this simulated operation and update the account ledger?')) return;
    const { error } = await rpc('admin_operation_action', {
      p_operation_id: operation.id,
      p_action: nextAction,
      ...(actualReturn != null ? { p_actual_return: actualReturn } : {}),
    });
    if (error) {
      notify('error', error.message || `Could not ${nextAction} operation.`);
      return;
    }
    notify('success', `Simulated operation ${nextAction}d.`);
    void loadOperations();
  };

  const userName = (userId: string) => {
    const user = users.find((candidate) => candidate.id === userId);
    return user ? `${[user.first_name, user.last_name].filter(Boolean).join(' ') || user.email}` : userId;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-ink">Simulated Operations</h2>
        <p className="text-sm text-ink-soft/60 mt-1">Create and settle clearly labelled simulated capital operations through the accounting engine.</p>
      </div>

      <div className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink"><CircleDollarSign className="w-4 h-4 text-gold-300" /> New simulated operation</div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <select value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value })} className="bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink">
            <option value="">Choose user…</option>
            {users.map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
          </select>
          <input value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })} placeholder="Operation kind" className="bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
          <input value={form.allocation} onChange={(event) => setForm({ ...form, allocation: event.target.value })} type="number" min="0" step="any" placeholder="Allocation" className="bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
          <input value={form.expectedReturn} onChange={(event) => setForm({ ...form, expectedReturn: event.target.value })} type="number" step="any" placeholder="Expected return" className="bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink font-mono" />
        </div>
        <div className="flex gap-3">
          <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Description and accounting purpose" className="flex-1 bg-surface-3 border border-border rounded-lg px-3 py-2 text-sm text-ink" />
          <button onClick={() => void createOperation()} disabled={saving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 text-ink font-semibold text-sm disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />} Create
          </button>
        </div>
        <p className="text-xs text-ink-soft/50">Creation does not change a balance. Allocation occurs only when a completed operation is settled.</p>
      </div>

      <div className="overflow-x-auto bg-surface-2 rounded-xl border border-border">
        {loading ? <div className="p-8 flex items-center gap-2 text-sm text-ink-soft/60"><Loader2 className="w-4 h-4 animate-spin" /> Loading operations…</div> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-ink-soft/60">
              <th className="px-4 py-3">User</th><th className="px-4 py-3">Operation</th><th className="px-4 py-3">Allocation</th><th className="px-4 py-3">Result</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th>
            </tr></thead>
            <tbody>
              {operations.map((operation) => (
                <tr key={operation.id} className="border-b border-border/50">
                  <td className="px-4 py-3 text-ink">{userName(operation.user_id)}</td>
                  <td className="px-4 py-3"><div className="font-medium text-ink">{operation.kind}</div><div className="text-xs text-ink-soft/50">{operation.description || 'Simulated operation'}</div></td>
                  <td className="px-4 py-3 font-mono text-ink">{Number(operation.allocation).toLocaleString()} {operation.currency}</td>
                  <td className="px-4 py-3 font-mono text-ink">{operation.actual_return == null ? '—' : Number(operation.actual_return).toLocaleString()}</td>
                  <td className="px-4 py-3"><span className="px-2 py-1 rounded-full text-xs border border-gold-500/30 text-gold-300">{operation.status}</span></td>
                  <td className="px-4 py-3"><div className="flex justify-end gap-1">
                    {operation.status === 'pending' && <button title="Activate" onClick={() => void action(operation, 'activate')} className="p-1.5 rounded hover:bg-surface-3 text-bull"><Play className="w-4 h-4" /></button>}
                    {operation.status === 'active' && <button title="Complete" onClick={() => void action(operation, 'complete')} className="p-1.5 rounded hover:bg-surface-3 text-gold-300"><Check className="w-4 h-4" /></button>}
                    {operation.status === 'completed' && <button title="Settle" onClick={() => void action(operation, 'settle')} className="p-1.5 rounded hover:bg-surface-3 text-bull"><RotateCcw className="w-4 h-4" /></button>}
                    {['pending', 'active', 'completed'].includes(operation.status) && <button title="Cancel" onClick={() => void action(operation, 'cancel')} className="p-1.5 rounded hover:bg-surface-3 text-bear"><XCircle className="w-4 h-4" /></button>}
                  </div></td>
                </tr>
              ))}
              {!operations.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-ink-soft/50">No simulated operations yet.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}