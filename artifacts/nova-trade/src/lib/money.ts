/**
 * Format account-denominated amounts without assuming a dollar account.
 * Intl can reject a newly introduced/unsupported ISO code, so retain the
 * currency code in a readable fallback rather than throwing during render.
 */
export function formatMoney(value: number, currency = 'USD', locale = 'en-US'): string {
  const code = currency.trim().toUpperCase() || 'USD';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${code} ${new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value)}`;
  }
}