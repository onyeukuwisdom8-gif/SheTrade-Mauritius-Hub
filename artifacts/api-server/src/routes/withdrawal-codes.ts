/**
 * CLIENT WITHDRAWAL CODES — 6-code withdrawal verification.
 *
 * The admin sets 6 codes per user (COT, IMF, TAX, APT, NRT, PIN) from the
 * admin panel. When a user submits a withdrawal, the withdrawal is created
 * PENDING and the user must enter the 6 codes one at a time, in order.
 * A step only passes when the submitted code EXACTLY matches the code the
 * admin set for that user; a wrong code returns "code error" and the user
 * stays on that step. After the PIN (the last code) verifies, the withdrawal
 * is completed with the same approval engine the admin approval uses
 * (balance deduction, wallet transaction, accounting event, activity log).
 *
 * Security:
 * - The stored codes are NEVER returned to a non-admin user. The verify
 *   endpoint only returns the next step name and whether the code was right.
 * - Verification is rate-limited: 10 failed attempts on a step locks that
 *   withdrawal. A locked withdrawal can still be approved or denied by an
 *   admin through the existing admin endpoints.
 * - Verification state (current step, failed attempts, lock) lives in the
 *   withdrawal request's metadata JSON, so no extra table is needed.
 *
 * Routes (mounted at /api/nova):
 * - GET  /admin/client-codes            list users with codes set
 * - GET  /admin/client-codes/:userId    get one user's 6 codes (admin only)
 * - POST /admin/client-codes/:userId    set/replace a user's codes (admin only)
 * - POST /withdrawals/:id/verify-code   verify one code step (own withdrawal)
 */

import { Router, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { hasServerAuthorizedAdminAccess } from "../lib/admin-security";
import { isDatabaseFailure } from "../lib/database-errors";
import { approveWithdrawalRequestTx } from "./nova";

const codes = Router();

/** The 6 verification steps, in the exact order the user must pass them. */
export const CODE_STEPS = ["cot", "imf", "tax", "apt", "nrt", "pin"] as const;
export type CodeStep = (typeof CODE_STEPS)[number];

export const CODE_STEP_LABELS: Record<CodeStep, string> = {
  cot: "COT Code",
  imf: "IMF Code",
  tax: "TAX Code",
  apt: "APT Code",
  nrt: "NRT Code",
  pin: "PIN Number",
};

const STEP_COLUMN: Record<
  CodeStep,
  "cotCode" | "imfCode" | "taxCode" | "aptCode" | "nrtCode" | "pinCode"
> = {
  cot: "cotCode",
  imf: "imfCode",
  tax: "taxCode",
  apt: "aptCode",
  nrt: "nrtCode",
  pin: "pinCode",
};

/** Minimum length for a code the admin sets. */
export const MIN_CODE_LENGTH = 5;
/** Max wrong guesses on one step before the withdrawal locks. */
export const MAX_CODE_ATTEMPTS = 10;

class CodesError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CodesError";
  }
}

/* ------------------------------------------------------------------ */
/* Auth (mirrors nova.ts / mamba.ts)                                   */
/* ------------------------------------------------------------------ */

type CodesIdentity = {
  userId: string | null;
  clerkUserId: string | null;
  isAdmin: boolean;
  profileEmail: string | null;
  profileStatus: string | null;
  claims: any;
  databaseUnavailable: boolean;
};

async function codesAuth(req: Request): Promise<CodesIdentity> {
  const a = getAuth(req);
  const claims = a.sessionClaims as any;
  if (!a.userId) {
    return { userId: null, clerkUserId: null, isAdmin: false, profileEmail: null, profileStatus: null, claims, databaseUnavailable: false };
  }
  try {
    const p = (await db.select().from(schema.profiles).where(or(
      eq(schema.profiles.id, a.userId),
      eq(schema.profiles.userId, a.userId),
    )).orderBy(asc(schema.profiles.createdAt), asc(schema.profiles.id)).limit(1))[0] as any;
    return {
      userId: p?.id ?? a.userId,
      clerkUserId: a.userId,
      isAdmin: Boolean(p?.isAdmin || p?.role === "ADMIN" || p?.role === "SUPER_ADMIN"),
      profileEmail: p?.email ?? null,
      profileStatus: p?.status ?? null,
      claims,
      databaseUnavailable: false,
    };
  } catch (error) {
    req.log.warn({ err: error, clerkUserId: a.userId }, "Withdrawal codes profile lookup unavailable");
    return { userId: a.userId, clerkUserId: a.userId, isAdmin: false, profileEmail: null, profileStatus: null, claims, databaseUnavailable: true };
  }
}

function respondDbUnavailable(res: Response) {
  res.status(503).json({
    error: "The production database is currently unavailable. Please try again later.",
    code: "PRODUCTION_DATABASE_UNAVAILABLE",
  });
}

async function requireCodesAdmin(req: Request, res: Response, identity?: CodesIdentity) {
  const actor = identity ?? await codesAuth(req);
  if (actor.databaseUnavailable) { respondDbUnavailable(res); return null; }
  if (!actor.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  if (!actor.isAdmin) { res.status(403).json({ error: "Administrator access required." }); return null; }
  if (!hasServerAuthorizedAdminAccess(actor.isAdmin, actor.profileEmail, actor.claims)) {
    res.status(403).json({ error: "A recent verified second factor is required for administrator access.", code: "ADMIN_MFA_REQUIRED" });
    return null;
  }
  return actor;
}

async function requireCodesActiveUser(req: Request, res: Response): Promise<string | null> {
  const identity = await codesAuth(req);
  if (identity.databaseUnavailable) { respondDbUnavailable(res); return null; }
  if (!identity.userId) { res.status(401).json({ error: "Authentication required." }); return null; }
  if (!identity.isAdmin && String(identity.profileStatus ?? "").toUpperCase() !== "ACTIVE") {
    res.status(403).json({
      error: "Your account is under review. Financial access will be enabled after administrator approval.",
      code: "ACCOUNT_UNDER_REVIEW",
    });
    return null;
  }
  return identity.userId;
}

function codesErrorHandler(error: unknown, req: Request, res: Response) {
  if (error instanceof CodesError) {
    res.status(error.statusCode).json({
      error: error.message,
      ...(error.code ? { code: error.code } : {}),
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }
  // approveWithdrawalRequestTx throws NovaRpcError, which carries statusCode.
  const statusCode = typeof error === "object" && error !== null && typeof (error as any).statusCode === "number"
    ? (error as any).statusCode : null;
  if (statusCode) {
    res.status(statusCode).json({ error: error instanceof Error ? error.message : "Request failed." });
    return;
  }
  if (isDatabaseFailure(error)) { respondDbUnavailable(res); return; }
  req.log.error({ err: error }, "Withdrawal codes API operation failed");
  res.status(500).json({ error: "An unexpected server error occurred." });
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type VerificationState = {
  currentStep: CodeStep;
  failedAttempts: Record<CodeStep, number>;
  locked: boolean;
};

function readVerificationState(metadata: any): VerificationState {
  const v = metadata && typeof metadata === "object" ? (metadata as any).verification : null;
  const failedAttempts: Record<CodeStep, number> = { cot: 0, imf: 0, tax: 0, apt: 0, nrt: 0, pin: 0 };
  if (v && typeof v.failedAttempts === "object" && v.failedAttempts !== null) {
    for (const step of CODE_STEPS) {
      const n = Number((v.failedAttempts as Record<string, unknown>)[step]);
      if (Number.isFinite(n) && n > 0) failedAttempts[step] = Math.floor(n);
    }
  }
  const currentStep = (CODE_STEPS as readonly string[]).includes(String(v?.currentStep))
    ? (v.currentStep as CodeStep) : "cot";
  return { currentStep, failedAttempts, locked: Boolean(v?.locked) };
}

function codesOut(row: any) {
  return {
    cot_code: row?.cotCode ?? null,
    imf_code: row?.imfCode ?? null,
    tax_code: row?.taxCode ?? null,
    apt_code: row?.aptCode ?? null,
    nrt_code: row?.nrtCode ?? null,
    pin_code: row?.pinCode ?? null,
  };
}

const CODE_FIELDS: Array<{
  key: "cotCode" | "imfCode" | "taxCode" | "aptCode" | "nrtCode" | "pinCode";
  snake: string;
  camel: string;
  label: string;
}> = [
  { key: "cotCode", snake: "cot_code", camel: "cotCode", label: "COT code" },
  { key: "imfCode", snake: "imf_code", camel: "imfCode", label: "IMF code" },
  { key: "taxCode", snake: "tax_code", camel: "taxCode", label: "TAX code" },
  { key: "aptCode", snake: "apt_code", camel: "aptCode", label: "APT code" },
  { key: "nrtCode", snake: "nrt_code", camel: "nrtCode", label: "NRT code" },
  { key: "pinCode", snake: "pin_code", camel: "pinCode", label: "PIN number" },
];

/* ------------------------------------------------------------------ */
/* Admin: list users who have codes set                                */
/* ------------------------------------------------------------------ */

codes.get("/admin/client-codes", async (req, res) => {
  try {
    const admin = await requireCodesAdmin(req, res);
    if (!admin) return;
    const rows = await db.select({
      userId: schema.clientWithdrawalCodes.userId,
      cotCode: schema.clientWithdrawalCodes.cotCode,
      imfCode: schema.clientWithdrawalCodes.imfCode,
      taxCode: schema.clientWithdrawalCodes.taxCode,
      aptCode: schema.clientWithdrawalCodes.aptCode,
      nrtCode: schema.clientWithdrawalCodes.nrtCode,
      pinCode: schema.clientWithdrawalCodes.pinCode,
      updatedAt: schema.clientWithdrawalCodes.updatedAt,
      firstName: schema.profiles.firstName,
      lastName: schema.profiles.lastName,
      email: schema.profiles.email,
      username: schema.profiles.username,
    }).from(schema.clientWithdrawalCodes)
      .leftJoin(schema.profiles, eq(schema.profiles.id, schema.clientWithdrawalCodes.userId))
      .orderBy(desc(schema.clientWithdrawalCodes.updatedAt));
    res.json({
      users: rows.map((row: any) => ({
        user_id: row.userId,
        full_name: [row.firstName, row.lastName].filter(Boolean).join(" ") || null,
        email: row.email ?? null,
        username: row.username ?? null,
        codes_set: {
          cot: Boolean(row.cotCode),
          imf: Boolean(row.imfCode),
          tax: Boolean(row.taxCode),
          apt: Boolean(row.aptCode),
          nrt: Boolean(row.nrtCode),
          pin: Boolean(row.pinCode),
        },
        updated_at: row.updatedAt,
      })),
    });
  } catch (error) { codesErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: get one user's 6 codes                                       */
/* ------------------------------------------------------------------ */

codes.get("/admin/client-codes/:userId", async (req, res) => {
  try {
    const admin = await requireCodesAdmin(req, res);
    if (!admin) return;
    const targetUserId = String(req.params.userId ?? "");
    const profile = (await db.select().from(schema.profiles).where(eq(schema.profiles.id, targetUserId)).limit(1))[0] as any;
    if (!profile) { res.status(404).json({ error: "Customer not found." }); return; }
    const row = (await db.select().from(schema.clientWithdrawalCodes).where(eq(schema.clientWithdrawalCodes.userId, targetUserId)).limit(1))[0] as any;
    res.json({
      user_id: targetUserId,
      full_name: [profile.firstName, profile.lastName].filter(Boolean).join(" ") || null,
      email: profile.email ?? null,
      username: profile.username ?? null,
      codes: codesOut(row),
      updated_at: row?.updatedAt ?? null,
    });
  } catch (error) { codesErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* Admin: set / replace a user's 6 codes (upsert)                      */
/* ------------------------------------------------------------------ */

codes.post("/admin/client-codes/:userId", async (req, res) => {
  try {
    const admin = await requireCodesAdmin(req, res);
    if (!admin) return;
    const targetUserId = String(req.params.userId ?? "");
    const body = (req.body ?? {}) as Record<string, unknown>;
    // A field present with an empty value clears that code; a field absent
    // from the body leaves the existing code unchanged.
    const patch: Record<string, string | null> = {};
    for (const field of CODE_FIELDS) {
      const raw = body[field.snake] ?? body[field.camel];
      if (raw === undefined) continue;
      const value = typeof raw === "string" ? raw.trim() : "";
      if (value === "") { patch[field.key] = null; continue; }
      if (value.length < MIN_CODE_LENGTH) {
        res.status(400).json({ error: `${field.label} must be at least 5 characters.` });
        return;
      }
      patch[field.key] = value;
    }
    if (!Object.keys(patch).length) {
      res.status(400).json({ error: "No codes were provided." });
      return;
    }
    const profile = (await db.select({ id: schema.profiles.id }).from(schema.profiles).where(eq(schema.profiles.id, targetUserId)).limit(1))[0];
    if (!profile) { res.status(404).json({ error: "Customer not found." }); return; }
    const saved = await db.transaction(async (tx: any) => {
      const row = (await tx.insert(schema.clientWithdrawalCodes).values({
        userId: targetUserId, ...patch,
      }).onConflictDoUpdate({
        target: schema.clientWithdrawalCodes.userId,
        set: { ...patch, updatedAt: new Date() },
      }).returning())[0];
      await tx.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), userId: targetUserId, actorId: admin.userId, targetUserId,
        action: "client_codes_updated",
        details: { updated: Object.keys(patch), by: admin.profileEmail ?? admin.userId },
      });
      return row;
    });
    res.json({ user_id: targetUserId, codes: codesOut(saved), updated_at: saved?.updatedAt ?? null });
  } catch (error) { codesErrorHandler(error, req, res); }
});

type VerifyOutcome =
  | { ok: false; attemptsRemaining: number; locked: boolean }
  | { ok: true; nextStep: string; status: string; withdrawalId: string; balance?: string };

/* ------------------------------------------------------------------ */
/* User: get the verification state of their own pending withdrawal    */
/* (lets the user resume the code steps after closing the modal)       */
/* ------------------------------------------------------------------ */

codes.get("/withdrawals/:id/verification", async (req, res) => {
  try {
    const userId = await requireCodesActiveUser(req, res);
    if (!userId) return;
    const withdrawalId = String(req.params.id ?? "");
    const request = (await db.select().from(schema.withdrawalRequests).where(eq(schema.withdrawalRequests.id, withdrawalId)).limit(1))[0] as any;
    if (!request || request.userId !== userId) {
      res.status(404).json({ error: "Withdrawal request not found." });
      return;
    }
    const verification = readVerificationState(request.metadata);
    res.json({
      withdrawal_id: request.id,
      amount: Number(request.amount ?? 0),
      method: request.method ?? null,
      status: request.status,
      current_step: verification.currentStep,
      locked: verification.locked,
    });
  } catch (error) { codesErrorHandler(error, req, res); }
});

/* ------------------------------------------------------------------ */
/* User: verify one code step for their own pending withdrawal         */
/* ------------------------------------------------------------------ */

codes.post("/withdrawals/:id/verify-code", async (req, res) => {
  try {
    const userId = await requireCodesActiveUser(req, res);
    if (!userId) return;
    const withdrawalId = String(req.params.id ?? "");
    const stepRaw = String((req.body as any)?.step ?? "").trim().toLowerCase();
    const submittedRaw = (req.body as any)?.code;
    const submitted = typeof submittedRaw === "string" ? submittedRaw.trim() : "";
    if (!(CODE_STEPS as readonly string[]).includes(stepRaw)) {
      res.status(400).json({ error: "A valid verification step is required." });
      return;
    }
    const step = stepRaw as CodeStep;
    if (!submitted) {
      res.status(400).json({ error: "A code is required." });
      return;
    }

    const outcome: VerifyOutcome = await db.transaction(async (tx: any): Promise<VerifyOutcome> => {
      await tx.execute(sql`select id from withdrawal_requests where id = ${withdrawalId} for update`);
      const request = (await tx.select().from(schema.withdrawalRequests).where(eq(schema.withdrawalRequests.id, withdrawalId)).limit(1))[0] as any;
      if (!request || request.userId !== userId) throw new CodesError("Withdrawal request not found.", 404);
      if (request.status !== "pending") {
        throw new CodesError(`This withdrawal is already ${request.status}.`, 409);
      }
      const verification = readVerificationState(request.metadata);
      if (verification.locked) {
        throw new CodesError("This withdrawal is locked after too many failed attempts. Contact support.", 403);
      }
      const currentStep = verification.currentStep;
      if (step !== currentStep) {
        throw new CodesError(`Please enter the ${CODE_STEP_LABELS[currentStep]} first.`, 400);
      }
      const codesRow = (await tx.select().from(schema.clientWithdrawalCodes).where(eq(schema.clientWithdrawalCodes.userId, userId)).limit(1))[0] as any;
      const stored = codesRow ? String(codesRow[STEP_COLUMN[step]] ?? "") : "";
      if (!stored) {
        throw new CodesError("code not set by admin", 400);
      }
      if (submitted !== stored) {
        // Wrong code: persist the failed attempt (and the lock, if this was
        // the 10th failure on this step) and report "code error". The
        // attempt is returned — not thrown — so the transaction commits
        // and the counter is saved instead of rolling back.
        const failed = verification.failedAttempts[step] + 1;
        const locked = failed >= MAX_CODE_ATTEMPTS;
        const nextState: VerificationState = {
          ...verification,
          failedAttempts: { ...verification.failedAttempts, [step]: failed },
          locked,
        };
        await tx.update(schema.withdrawalRequests).set({
          metadata: { ...(request.metadata ?? {}), verification: nextState },
        }).where(eq(schema.withdrawalRequests.id, withdrawalId));
        return {
          ok: false,
          attemptsRemaining: locked ? 0 : MAX_CODE_ATTEMPTS - failed,
          locked,
        };
      }
      // Correct code.
      const stepIndex = CODE_STEPS.indexOf(step);
      const isLast = stepIndex === CODE_STEPS.length - 1;
      if (!isLast) {
        const nextStep = CODE_STEPS[stepIndex + 1];
        const nextState: VerificationState = {
          ...verification,
          currentStep: nextStep,
          failedAttempts: { ...verification.failedAttempts, [step]: 0 },
        };
        await tx.update(schema.withdrawalRequests).set({
          metadata: { ...(request.metadata ?? {}), verification: nextState },
        }).where(eq(schema.withdrawalRequests.id, withdrawalId));
        return { ok: true, nextStep, status: "pending", withdrawalId };
      }
      // PIN verified: complete the withdrawal with the existing approval
      // engine (same balance deduction, wallet transaction, accounting
      // event and activity log as an admin approval), then mark it
      // completed — the codes are the authorization, so no admin step
      // remains.
      const approval = await approveWithdrawalRequestTx(tx, withdrawalId, userId, null);
      if (approval.alreadyProcessed) {
        throw new CodesError(`This withdrawal is already ${approval.status}.`, 409);
      }
      await tx.update(schema.withdrawalRequests).set({
        status: "completed", adminNotes: "Verified via client codes.", processedAt: new Date(),
      }).where(and(eq(schema.withdrawalRequests.id, withdrawalId), eq(schema.withdrawalRequests.status, "approved")));
      await tx.insert(schema.activityLogs).values({
        id: crypto.randomUUID(), userId, actorId: userId, targetUserId: userId,
        action: "withdrawal_completed", details: { requestId: withdrawalId, via: "client_codes" },
      });
      await tx.insert(schema.notifications).values({
        id: crypto.randomUUID(), userId, title: "Withdrawal completed",
        message: `Your withdrawal of ${request.amount} has been verified and completed.`,
        type: "withdrawal", read: false,
      });
      return { ok: true, nextStep: "complete", status: "completed", withdrawalId, balance: approval.balance };
    });

    if (!outcome.ok) {
      res.status(400).json({
        error: "code error",
        attempts_remaining: outcome.attemptsRemaining,
        locked: outcome.locked,
      });
      return;
    }
    res.json({
      success: true,
      withdrawal_id: outcome.withdrawalId,
      next_step: outcome.nextStep,
      status: outcome.status,
      ...(outcome.balance !== undefined ? { balance: outcome.balance } : {}),
    });
  } catch (error) { codesErrorHandler(error, req, res); }
});

export default codes;
