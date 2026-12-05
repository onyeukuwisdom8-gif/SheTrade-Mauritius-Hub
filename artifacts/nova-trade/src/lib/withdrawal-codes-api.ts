/**
 * CLIENT WITHDRAWAL CODES — typed client for /api/nova.
 * Same-origin fetch with Clerk-cookie auth (same pattern as the Nova client).
 *
 * The admin endpoints return the stored codes (admin only, MFA-gated
 * server-side). The verify endpoint never returns a stored code — only the
 * next step name and whether the submitted code was right.
 */

const API = "/api/nova";

export type CodeStep = "cot" | "imf" | "tax" | "apt" | "nrt" | "pin";

export const CODE_STEPS: CodeStep[] = ["cot", "imf", "tax", "apt", "nrt", "pin"];

export const CODE_STEP_LABELS: Record<CodeStep, string> = {
  cot: "COT Code",
  imf: "IMF Code",
  tax: "TAX Code",
  apt: "APT Code",
  nrt: "NRT Code",
  pin: "PIN Number",
};

/** Helper text shown under the code input on each verification step. */
export const CODE_STEP_HELP: Record<CodeStep, string> = {
  cot: "COT stands for Certificate of Transaction. Enter the code exactly as given to you by the company.",
  imf: "Enter the code exactly as given to you by the company. If a code has not been set for you yet, contact support.",
  tax: "Enter the code exactly as given to you by the company. If a code has not been set for you yet, contact support.",
  apt: "Enter the code exactly as given to you by the company. If a code has not been set for you yet, contact support.",
  nrt: "Enter the code exactly as given to you by the company. If a code has not been set for you yet, contact support.",
  pin: "Enter the code exactly as given to you by the company. If a code has not been set for you yet, contact support.",
};

export interface ClientCodes {
  cot_code: string | null;
  imf_code: string | null;
  tax_code: string | null;
  apt_code: string | null;
  nrt_code: string | null;
  pin_code: string | null;
}

export interface ClientCodesUser {
  user_id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
  codes_set: Record<CodeStep, boolean>;
  updated_at: string | null;
}

export interface ClientCodesDetail {
  user_id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
  codes: ClientCodes;
  updated_at: string | null;
}

export interface VerifyCodeResult {
  success: boolean;
  withdrawal_id: string;
  next_step: CodeStep | "complete";
  status: string;
  balance?: string;
}

export class WithdrawalCodesApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "WithdrawalCodesApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new WithdrawalCodesApiError(
      typeof body?.error === "string" ? body.error : `Request failed (${response.status})`,
      response.status,
      typeof body?.code === "string" ? body.code : undefined,
      body?.details ?? undefined,
    );
  }
  return body as T;
}

export const withdrawalCodesApi = {
  /** Admin: list users who have codes set. */
  listUsers: () => request<{ users: ClientCodesUser[] }>("/admin/client-codes"),

  /** Admin: get one user's 6 codes. */
  getUserCodes: (userId: string) =>
    request<ClientCodesDetail>(`/admin/client-codes/${encodeURIComponent(userId)}`),

  /** Admin: set/replace a user's codes. Empty string clears a code. */
  saveUserCodes: (userId: string, codes: Partial<ClientCodes>) =>
    request<{ user_id: string; codes: ClientCodes; updated_at: string | null }>(
      `/admin/client-codes/${encodeURIComponent(userId)}`,
      { method: "POST", body: JSON.stringify(codes) },
    ),

  /** User: get the verification state of their own pending withdrawal. */
  getVerification: (withdrawalId: string) =>
    request<{
      withdrawal_id: string;
      amount: number;
      method: string | null;
      status: string;
      current_step: CodeStep;
      locked: boolean;
    }>(`/withdrawals/${encodeURIComponent(withdrawalId)}/verification`),

  /** User: verify one code step for their own pending withdrawal. */
  verifyCode: (withdrawalId: string, step: CodeStep, code: string) =>
    request<VerifyCodeResult>(`/withdrawals/${encodeURIComponent(withdrawalId)}/verify-code`, {
      method: "POST",
      body: JSON.stringify({ step, code }),
    }),
};
