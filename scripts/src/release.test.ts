import assert from "node:assert/strict";
import test from "node:test";
import { calculateLiveValuation } from "../../artifacts/api-server/src/lib/live-valuation.ts";
import { getCurrentMarketQuote } from "../../artifacts/api-server/src/market-stream.ts";
import {
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "../../artifacts/api-server/src/middlewares/clerkProxyMiddleware.ts";
import {
  hasRecentVerifiedSecondFactor,
  hasServerAuthorizedAdminAccess,
} from "../../artifacts/api-server/src/lib/admin-security.ts";
import { isDatabaseFailure } from "../../artifacts/api-server/src/lib/database-errors.ts";
import {
  getTableAccessPolicy,
  sanitizePublicPaymentMethodRow,
} from "../../artifacts/api-server/src/lib/table-access.ts";

const portfolio = {
  cashBalance: "1000",
  availableBalance: "1000",
  tradingBalance: "0",
  totalProfit: "0",
};

function rounded(value: number) {
  return Number(value.toFixed(8));
}

test("live valuation applies bid/ask P/L formulas for long and short positions", () => {
  const userId = "release-test-user";
  const quote = getCurrentMarketQuote("EURUSD", userId);
  const positions = [
    {
      id: "long-profit",
      symbol: "EUR/USD",
      side: "buy",
      size: "2.5",
      entryPrice: (quote.bid - 0.01).toFixed(5),
      status: "open",
      metadata: {},
    },
    {
      id: "long-loss",
      symbol: "EURUSD",
      side: "long",
      size: "2.5",
      entryPrice: (quote.bid + 0.01).toFixed(5),
      status: "open",
      metadata: {},
    },
    {
      id: "short-profit",
      symbol: "EURUSD",
      side: "sell",
      size: "2.5",
      entryPrice: (quote.ask + 0.01).toFixed(5),
      status: "open",
      metadata: {},
    },
    {
      id: "short-loss",
      symbol: "EURUSD",
      side: "short",
      size: "2.5",
      entryPrice: (quote.ask - 0.01).toFixed(5),
      status: "open",
      metadata: {},
    },
  ];

  const valuation = calculateLiveValuation(positions, portfolio, userId);
  const expected = [
    (quote.bid - Number(positions[0].entryPrice)) * 2.5,
    (quote.bid - Number(positions[1].entryPrice)) * 2.5,
    (Number(positions[2].entryPrice) - quote.ask) * 2.5,
    (Number(positions[3].entryPrice) - quote.ask) * 2.5,
  ].map(rounded);

  assert.deepEqual(
    valuation.positions.map((position) => position.unrealized_pnl),
    expected,
  );
  assert.equal(valuation.unrealized_pnl, rounded(expected.reduce((sum, value) => sum + value, 0)));
  assert.ok(expected[0] > 0 && expected[1] < 0);
  assert.ok(expected[2] > 0 && expected[3] < 0);
});

test("live valuation ignores closed or malformed positions without changing balances", () => {
  const valuation = calculateLiveValuation(
    [
      {
        id: "closed",
        symbol: "EURUSD",
        side: "buy",
        size: "10",
        entryPrice: "1",
        status: "closed",
      },
      {
        id: "invalid-side",
        symbol: "EURUSD",
        side: "unknown",
        size: "10",
        entryPrice: "1",
        status: "open",
      },
    ],
    portfolio,
    "release-test-user-ignored",
  );

  assert.equal(valuation.positions.length, 0);
  assert.equal(valuation.unrealized_pnl, 0);
  assert.equal(valuation.cash_balance, 1000);
  assert.equal(valuation.available_balance, 1000);
});

test("Clerk proxy host selection prefers the first forwarded host", () => {
  assert.equal(
    getClerkProxyHost({
      headers: {
        "x-forwarded-host": "edge.example.test, proxy.example.test",
        host: "origin.example.test",
      },
    }),
    "edge.example.test",
  );
  assert.equal(
    getClerkProxyHost({ headers: { host: "origin.example.test" } }),
    "origin.example.test",
  );
  assert.equal(getClerkProxyHost({ headers: {} }), undefined);
});

test("Clerk proxy stays pass-through when production secret configuration is absent", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecret = process.env.CLERK_SECRET_KEY;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.CLERK_SECRET_KEY;
    const middleware = clerkProxyMiddleware();
    let calledNext = false;
    middleware({} as never, {} as never, () => {
      calledNext = true;
    });
    assert.equal(calledNext, true);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = originalSecret;
  }
});

test("Admin access accepts only a recent verified second factor claim", () => {
  assert.equal(hasRecentVerifiedSecondFactor({ fva: [0, 4] }), true);
  assert.equal(hasRecentVerifiedSecondFactor({ fva: [0, 5] }), true);
  assert.equal(hasRecentVerifiedSecondFactor({ fva: [0, 5.01] }), false);
  assert.equal(hasRecentVerifiedSecondFactor({ fva: [0] }), false);
  assert.equal(hasRecentVerifiedSecondFactor({ fva: ["0", 1] }), false);
  assert.equal(hasRecentVerifiedSecondFactor({ fva: [0, 1] }, 0), false);
});

test("designated authenticated Admin access is server-authorized without the MFA claim", () => {
  assert.equal(hasServerAuthorizedAdminAccess(true, "shetradepremiumhub@gmail.com", {}), true);
  assert.equal(hasServerAuthorizedAdminAccess(true, " SHETRADEPREMIUMHUB@GMAIL.COM ", {}), true);
  assert.equal(hasServerAuthorizedAdminAccess(true, "shetradepremiumhub@gmail.com", { fva: [0, 99] }), true);
  assert.equal(hasServerAuthorizedAdminAccess(false, "shetradepremiumhub@gmail.com", {}), false);
  assert.equal(hasServerAuthorizedAdminAccess(true, "other-admin@example.com", { fva: [0, 5] }), true);
  assert.equal(hasServerAuthorizedAdminAccess(true, "other-admin@example.com", {}), false);
});

test("authenticated customers can read approved payment instructions without Admin access", () => {
  for (const table of ["deposit_accounts", "crypto_wallets"]) {
    assert.deepEqual(getTableAccessPolicy(table, "GET", false), {
      requiresAdminAccess: false,
      isAdmin: false,
      publicPaymentRead: true,
    });
  }
  assert.deepEqual(getTableAccessPolicy("deposit_accounts", "GET", true), {
    requiresAdminAccess: true,
    isAdmin: true,
    publicPaymentRead: false,
  });
  assert.deepEqual(getTableAccessPolicy("deposit_accounts", "POST", false), {
    requiresAdminAccess: true,
    isAdmin: false,
    publicPaymentRead: false,
  });
  assert.deepEqual(sanitizePublicPaymentMethodRow("deposit_accounts", {
    id: "bank-id",
    bank_name: "Example bank",
    account_number: "123456",
    metadata: { internal: "not for customers" },
    created_at: "2026-01-01T00:00:00.000Z",
  }), {
    id: "bank-id",
    bank_name: "Example bank",
    account_number: "123456",
  });
  assert.deepEqual(sanitizePublicPaymentMethodRow("crypto_wallets", {
    id: "wallet-id",
    coin: "BTC",
    network: "Bitcoin",
    address: "example-address",
    label: "BTC deposits",
    metadata: { internal: "not for customers" },
  }), {
    id: "wallet-id",
    coin: "BTC",
    network: "Bitcoin",
    address: "example-address",
    label: "BTC deposits",
  });
});

test("customers can read only their own withdrawal requests; Admin reads remain protected", () => {
  assert.deepEqual(getTableAccessPolicy("withdrawal_requests", "GET", false), {
    requiresAdminAccess: false,
    isAdmin: false,
    publicPaymentRead: false,
  });
  assert.deepEqual(getTableAccessPolicy("withdrawal_requests", "GET", true), {
    requiresAdminAccess: true,
    isAdmin: true,
    publicPaymentRead: false,
  });
  assert.deepEqual(getTableAccessPolicy("withdrawal_requests", "POST", false), {
    requiresAdminAccess: true,
    isAdmin: false,
    publicPaymentRead: false,
  });
});

test("disabled database endpoints fail closed as database-unavailable", () => {
  assert.equal(isDatabaseFailure(new Error("The endpoint has been disabled. Enable it using the API and retry.")), true);
  assert.equal(isDatabaseFailure({ code: "57P01" }), true);
  assert.equal(isDatabaseFailure({ code: "42P01" }), true);
  assert.equal(isDatabaseFailure(new Error("database connection pool unavailable")), false);
  assert.equal(isDatabaseFailure({ code: "23505" }), false);
  assert.equal(isDatabaseFailure(new Error("Invalid trade direction.")), false);
});