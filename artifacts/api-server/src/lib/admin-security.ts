export const ADMIN_MFA_MAX_AGE_MINUTES = 5;
export const DESIGNATED_ADMIN_EMAIL = "shetradepremiumhub@gmail.com";

export function hasRecentVerifiedSecondFactor(
  sessionClaims: unknown,
  maxAgeMinutes = ADMIN_MFA_MAX_AGE_MINUTES,
): boolean {
  if (!Number.isFinite(maxAgeMinutes) || maxAgeMinutes < 0) return false;
  if (!sessionClaims || typeof sessionClaims !== "object") return false;
  const fva = (sessionClaims as { fva?: unknown }).fva;
  if (!Array.isArray(fva) || fva.length < 2) return false;
  const firstFactorAge = fva[0];
  const secondFactorAge = fva[1];
  if (typeof firstFactorAge !== "number" || typeof secondFactorAge !== "number") return false;
  if (!Number.isFinite(firstFactorAge) || !Number.isFinite(secondFactorAge)) return false;
  if (firstFactorAge < 0 || secondFactorAge < 0) return false;
  return secondFactorAge <= maxAgeMinutes;
}

export function hasServerAuthorizedAdminAccess(
  isAdmin: boolean,
  profileEmail: unknown,
  sessionClaims: unknown,
): boolean {
  if (!isAdmin) return false;
  if (typeof profileEmail === "string" && profileEmail.trim().toLowerCase() === DESIGNATED_ADMIN_EMAIL) {
    return true;
  }
  return hasRecentVerifiedSecondFactor(sessionClaims);
}