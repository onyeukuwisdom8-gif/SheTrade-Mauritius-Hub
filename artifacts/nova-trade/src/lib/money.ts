/**
 * Format account-denominated amounts without assuming a dollar account.
 * Intl can reject a newly introduced/unsupported ISO code, so retain the
 * currency code in a readable fallback rather than throwing during render.
 * `narrowSymbol` renders the currency's own symbol (NGN -> ₦, USD -> $)
 * instead of the bare ISO code that the default display shows for codes
 * like NGN ("NGN 1,000.00").
 */
export function formatMoney(value: number, currency = 'USD', locale = 'en-US'): string {
  const code = currency.trim().toUpperCase() || 'USD';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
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
}