const baseUrl = (process.env.BASE_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
const configuredTimeout = Number(process.env.SMOKE_TIMEOUT_MS ?? 10_000);
const timeoutMs = Number.isInteger(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 10_000;

const checks = [];

async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}${path}`, { ...options, signal: controller.signal });
    const body = await response.text();
    return { response, body, error: null };
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return { response: null, body: "", error: message };
  } finally {
    clearTimeout(timeout);
  }
}

function expect(name, actual, expected, details = "") {
  const passed = actual === expected;
  checks.push({ name, passed, details: details || `${actual} === ${expected}` });
}

const health = await request("/api/health");
expect("health endpoint", health.response?.status ?? "request failed", 200, health.error ?? health.body);
expect("health payload", health.body, '{"status":"ok"}', health.error ?? health.body);

const readiness = await request("/api/healthz");
expect("readiness endpoint", readiness.response?.status ?? "request failed", 200, readiness.error ?? readiness.body);
expect("readiness payload", readiness.body, '{"status":"ok"}', readiness.error ?? readiness.body);

for (const path of ["/api/nova/dashboard", "/api/nova/valuation", "/api/nova/admin-preflight", "/api/nova/payment-methods"]) {
  const result = await request(path);
  expect(`protected ${path}`, result.response?.status ?? "request failed", 401, result.error ?? result.body);
}
const marketTicket = await request("/api/nova/market-stream-ticket");
expect("public global market stream ticket", marketTicket.response?.status ?? "request failed", 200, marketTicket.error ?? marketTicket.body);
const publicInstruments = await request("/api/nova/rpc/get_visible_instruments", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{}",
});
expect("public visible market instruments", publicInstruments.response?.status ?? "request failed", 200, publicInstruments.error ?? publicInstruments.body);

for (const table of [
  "portfolios",
  "wallets",
  "wallet_transactions",
  "positions",
  "orders",
  "deposit_requests",
  "withdrawal_requests",
]) {
  const result = await request(`/api/nova/table/${table}`);
  expect(`protected financial table ${table}`, result.response?.status ?? "request failed", 401, result.error ?? result.body);
}

for (const rpc of ["admin_get_customers", "admin_get_operations"]) {
  const result = await request(`/api/nova/rpc/${rpc}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(`protected Admin RPC ${rpc}`, result.response?.status ?? "request failed", 401, result.error ?? result.body);
}

for (const rpc of [
  "open_position",
  "close_position",
  "process_transfer",
  "request_deposit",
  "request_withdrawal",
]) {
  const result = await request(`/api/nova/rpc/${rpc}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(`protected RPC ${rpc}`, result.response?.status ?? "request failed", 401, result.error ?? result.body);
}

const failed = checks.filter((check) => !check.passed);
for (const check of checks) {
  console.log(`${check.passed ? "PASS" : "FAIL"} ${check.name}${check.passed ? "" : ` — ${check.details}`}`);
}

if (failed.length) {
  process.exitCode = 1;
} else {
  console.log(`Release smoke suite passed (${checks.length} checks).`);
}