/**
 * Backend uses 2099-12-31 or customer_category = 'free' for Free (Lifetime) customers.
 * Show "Lifetime / Free" when expiry is this far-future date or customer is Free.
 */
const LIFETIME_EXPIRY_YEAR = 2090;

export function isLifetimeExpiry(
  expiryDate: string | null | undefined,
  isFree?: boolean
): boolean {
  if (isFree) return true;
  if (!expiryDate) return false;
  const year = new Date(expiryDate).getFullYear();
  return year >= LIFETIME_EXPIRY_YEAR;
}

/**
 * Format expiry for display: "Lifetime / Free" for Free/far-future, else formatted date.
 */
export function formatExpiryDisplay(
  expiryDate: string | null | undefined,
  options?: Intl.DateTimeFormatOptions,
  isFree?: boolean
): string {
  if (isFree) return 'Lifetime / Free';
  if (!expiryDate) return '—';
  const d = new Date(expiryDate);
  if (d.getFullYear() >= LIFETIME_EXPIRY_YEAR) return 'Lifetime / Free';
  const opts = options ?? { year: 'numeric', month: 'short', day: 'numeric' };
  return d.toLocaleDateString('en-US', opts);
}
