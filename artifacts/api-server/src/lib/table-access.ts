const adminManagedTables = new Set([
  "platform_settings",
  "deposit_accounts",
  "crypto_wallets",
  "admin_notifications",
  "admin_settings",
  "market_instruments",
  "withdrawal_requests",
]);

const authenticatedPublicReadTables = new Set(["deposit_accounts", "crypto_wallets"]);
const authenticatedUserReadTables = new Set(["withdrawal_requests"]);
const publicPaymentMethodFields: Record<string, readonly string[]> = {
  deposit_accounts: ["id", "bank_name", "account_name", "account_number", "routing_number", "swift_code", "country", "currency"],
  crypto_wallets: ["id", "coin", "network", "address", "label"],
};

export function getTableAccessPolicy(tableName: string, method: string, actorIsAdmin: boolean) {
  const isRead = method === "GET" || method === "HEAD";
  const publicPaymentRead = isRead && !actorIsAdmin && authenticatedPublicReadTables.has(tableName);
  const ownWithdrawalRead = isRead && authenticatedUserReadTables.has(tableName) && !actorIsAdmin;
  const requiresAdminAccess = adminManagedTables.has(tableName) && !publicPaymentRead && !ownWithdrawalRead;

  return {
    requiresAdminAccess,
    isAdmin: actorIsAdmin && adminManagedTables.has(tableName),
    publicPaymentRead,
  };
}

export function sanitizePublicPaymentMethodRow(tableName: string, row: Record<string, unknown>) {
  const allowedFields = publicPaymentMethodFields[tableName];
  if (!allowedFields) return row;
  return Object.fromEntries(allowedFields.filter((field) => field in row).map((field) => [field, row[field]]));
}
