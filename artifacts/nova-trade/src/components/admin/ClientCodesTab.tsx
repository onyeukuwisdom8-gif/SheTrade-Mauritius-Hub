import { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyRound,
  Search,
  RefreshCw,
  Loader2,
  CheckCircle2,
  Eye,
  EyeOff,
  Save,
  ShieldAlert,
} from "lucide-react";
import {
  withdrawalCodesApi,
  CODE_STEPS,
  CODE_STEP_LABELS,
  type CodeStep,
  type ClientCodes,
  type ClientCodesUser,
  type ClientCodesDetail,
  WithdrawalCodesApiError,
} from "@/lib/withdrawal-codes-api";
import type { ToastType } from "@/components/Toast";

/** Maps a verification step to its field on the ClientCodes object. */
const CODE_FIELD: Record<CodeStep, keyof ClientCodes> = {
  cot: "cot_code",
  imf: "imf_code",
  tax: "tax_code",
  apt: "apt_code",
  nrt: "nrt_code",
  pin: "pin_code",
};

interface Props {
  notify: (type: ToastType, message: string) => void;
  /** All customers, loaded by the company panel. Used as the pick list so the admin can set codes for any customer, including one with no codes yet. */
  users: Array<{ id: string; first_name: string; last_name: string; username: string; email: string }>;
}

const EMPTY_FORM: Record<CodeStep, string> = { cot: "", imf: "", tax: "", apt: "", nrt: "", pin: "" };

export default function ClientCodesTab({ notify, users }: Props) {
  const [codesUsers, setCodesUsers] = useState<ClientCodesUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<ClientCodesDetail | null>(null);
  const [codesLoading, setCodesLoading] = useState(false);
  const [form, setForm] = useState<Record<CodeStep, string>>(EMPTY_FORM);
  const [showValues, setShowValues] = useState<Record<CodeStep, boolean>>({
    cot: false, imf: false, tax: false, apt: false, nrt: false, pin: false,
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const loadCodesUsers = useCallback(async () => {
    setError(null);
    try {
      const result = await withdrawalCodesApi.listUsers();
      setCodesUsers(result.users);
    } catch (err) {
      setError(err instanceof WithdrawalCodesApiError ? err.message : "Could not load client codes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCodesUsers();
  }, [loadCodesUsers]);

  // Merge the admin endpoint's "which codes are set" info onto the full
  // customer list, so the admin can pick any customer — including one with
  // no codes set yet — and see at a glance who already has codes.
  const mergedUsers = useMemo(() => {
    const byId = new Map(codesUsers.map((u) => [u.user_id, u]));
    return users.map((u) => {
      const codes = byId.get(u.id);
      return {
        id: u.id,
        fullName: [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || u.email,
        email: u.email,
        username: u.username,
        codesSet: codes?.codes_set ?? { cot: false, imf: false, tax: false, apt: false, nrt: false, pin: false },
        codesSetCount: codes ? CODE_STEPS.filter((s) => codes.codes_set[s]).length : 0,
        updatedAt: codes?.updated_at ?? null,
      };
    });
  }, [users, codesUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mergedUsers;
    return mergedUsers.filter((u) =>
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.username ?? "").toLowerCase().includes(q),
    );
  }, [mergedUsers, search]);

  const selectUser = useCallback(async (userId: string) => {
    setSelectedUserId(userId);
    setSelectedUser(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setSavedAt(null);
    setCodesLoading(true);
    try {
      const detail = await withdrawalCodesApi.getUserCodes(userId);
      setSelectedUser(detail);
      setForm({
        cot: detail.codes.cot_code ?? "",
        imf: detail.codes.imf_code ?? "",
        tax: detail.codes.tax_code ?? "",
        apt: detail.codes.apt_code ?? "",
        nrt: detail.codes.nrt_code ?? "",
        pin: detail.codes.pin_code ?? "",
      });
    } catch (err) {
      setFormError(err instanceof WithdrawalCodesApiError ? err.message : "Could not load this customer's codes.");
    } finally {
      setCodesLoading(false);
    }
  }, []);

  const saveCodes = async () => {
    if (!selectedUserId) return;
    // Client-side validation mirrors the server: each code that is set must
    // be at least 5 characters. An empty field clears that code.
    for (const step of CODE_STEPS) {
      const value = form[step].trim();
      if (value && value.length < 5) {
        setFormError(`${CODE_STEP_LABELS[step]} must be at least 5 characters.`);
        return;
      }
    }
    setSaving(true);
    setFormError(null);
    try {
      const saved = await withdrawalCodesApi.saveUserCodes(selectedUserId, {
        cot_code: form.cot,
        imf_code: form.imf,
        tax_code: form.tax,
        apt_code: form.apt,
        nrt_code: form.nrt,
        pin_code: form.pin,
      });
      setSelectedUser((prev) => (prev ? { ...prev, codes: saved.codes, updated_at: saved.updated_at } : prev));
      setSavedAt(new Date().toLocaleString());
      notify("success", "Client codes saved.");
      void loadCodesUsers();
    } catch (err) {
      setFormError(err instanceof WithdrawalCodesApiError ? err.message : "Could not save the codes.");
    } finally {
      setSaving(false);
    }
  };

  const selectedCodes = selectedUser?.codes;
  const setCount = selectedCodes
    ? CODE_STEPS.filter((s) => selectedCodes[CODE_FIELD[s]]).length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-ink">Client Codes</h2>
          <p className="text-sm text-ink-soft/60 mt-1">
            Set the 6 withdrawal verification codes for each customer (COT, IMF, TAX, APT, NRT, PIN).
            A customer must enter them one at a time, in order, before a withdrawal completes.
            Each code must be at least 5 characters.
          </p>
        </div>
        <button
          onClick={() => void loadCodesUsers()}
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border text-sm text-ink-soft/70 hover:text-ink transition-colors"
        >
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-bear/25 bg-bear/5 p-4 flex items-start gap-2" role="alert">
          <ShieldAlert className="w-4 h-4 text-bear flex-shrink-0 mt-0.5" />
          <p className="text-sm text-bear">{error}</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        {/* Customer list */}
        <div className="rounded-xl border border-border bg-surface-2 overflow-hidden">
          <div className="p-4 border-b border-border">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft/40" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email or username..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50"
              />
            </div>
          </div>
          <div className="max-h-[480px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center gap-2 p-4 text-sm text-ink-soft/60">
                <Loader2 className="w-4 h-4 animate-spin text-gold-300" /> Loading customers...
              </div>
            ) : filteredUsers.length === 0 ? (
              <p className="p-4 text-sm text-ink-soft/50">No customers match that search.</p>
            ) : (
              filteredUsers.map((u) => (
                <button
                  key={u.id}
                  onClick={() => void selectUser(u.id)}
                  className={`w-full text-left px-4 py-3 border-b border-border transition-colors ${selectedUserId === u.id ? "bg-gold-500/10" : "hover:bg-surface-3"}`}
                >
                  <span className="block text-sm font-semibold text-ink truncate">{u.fullName}</span>
                  <span className="block text-xs text-ink-soft/50 truncate">{u.email}</span>
                  <span className="mt-1 flex items-center gap-1.5">
                    <KeyRound className="w-3 h-3 text-gold-300" />
                    <span className="text-[11px] font-bold text-ink-soft/60">
                      {u.codesSetCount === 0
                        ? "No codes set"
                        : `${u.codesSetCount} of 6 codes set`}
                    </span>
                    {CODE_STEPS.map((s) => (
                      <span
                        key={s}
                        title={CODE_STEP_LABELS[s]}
                        className={`inline-block w-2 h-2 rounded-full ${u.codesSet[s] ? "bg-bull" : "bg-border"}`}
                      />
                    ))}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Code editor */}
        <div className="rounded-xl border border-border bg-surface-2 p-5">
          {!selectedUserId || !selectedUser ? (
            <div className="py-10 text-center">
              <KeyRound className="w-10 h-10 text-ink-soft/20 mx-auto" />
              <p className="mt-3 text-sm text-ink-soft/60">
                {codesLoading ? "Loading codes..." : "Select a customer on the left to view or set their 6 codes."}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-ink">{selectedUser.full_name ?? selectedUser.email}</h3>
                  <p className="text-xs text-ink-soft/50 mt-0.5">{selectedUser.email}</p>
                </div>
                <span className="text-xs font-bold px-2 py-1 rounded-full bg-gold-500/10 text-gold-300 whitespace-nowrap">
                  {setCount} of 6 set
                </span>
              </div>

              <div className="mt-5 space-y-4">
                {CODE_STEPS.map((step, index) => {
                  const savedValue = selectedCodes?.[CODE_FIELD[step]];
                  return (
                    <div key={step}>
                      <label className="flex items-center justify-between text-xs font-semibold text-ink-soft/60 mb-1.5 uppercase tracking-wider">
                        <span>
                          {index + 1}. {CODE_STEP_LABELS[step]}
                        </span>
                        <span className={savedValue ? "text-bull normal-case tracking-normal" : "text-ink-soft/40 normal-case tracking-normal"}>
                          {savedValue ? "Set" : "Not set"}
                        </span>
                      </label>
                      <div className="relative">
                        <input
                          type={showValues[step] ? "text" : "password"}
                          value={form[step]}
                          onChange={(e) => { setForm({ ...form, [step]: e.target.value }); setFormError(null); setSavedAt(null); }}
                          placeholder={`Enter ${CODE_STEP_LABELS[step]} (min 5 characters)`}
                          autoComplete="off"
                          className="w-full pr-10 px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowValues({ ...showValues, [step]: !showValues[step] })}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft/40 hover:text-ink transition-colors"
                          aria-label={showValues[step] ? "Hide code" : "Show code"}
                        >
                          {showValues[step] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="mt-4 text-[11px] text-ink-soft/45">
                Leave a field empty to clear that code. A customer cannot pass a step whose code is not set —
                they will see “code not set by company” until you set it.
              </p>

              {formError && (
                <p className="mt-3 text-sm font-semibold text-bear" role="alert">{formError}</p>
              )}
              {savedAt && !formError && (
                <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-bull">
                  <CheckCircle2 className="w-4 h-4" /> Saved {savedAt}
                </p>
              )}

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => void saveCodes()}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gold-500 text-ink font-semibold text-sm hover:bg-gold-400 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Codes
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
