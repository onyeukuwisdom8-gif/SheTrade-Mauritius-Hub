export function isDatabaseFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";

  if (/^(08|57P01|57P02|57P03|53300|3D000|42P01|42703|ECONN|ETIMEDOUT)/i.test(code)) {
    return true;
  }

  return /failed query|connection refused|connection reset|endpoint has been (?:disabled|frozen)|database (?:is )?(?:unavailable|disabled|frozen)|postgres(?:ql)? server/i.test(message);
}