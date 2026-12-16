/**
 * Shared URL, Redirect, CSV, and Session-Cache Safety Utilities
 */

export function toSafeHref(url: string | null | undefined, allowRelative = true): string | undefined {
  const raw = String(url ?? '').trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  if (allowRelative && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return undefined;
}

export function toSafeRedirectPath(url: string | null | undefined, fallback = '/dashboard'): string {
  const raw = String(url ?? '').trim();
  if (!raw) return fallback;
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.origin === window.location.origin) {
        return parsed.pathname + parsed.search + parsed.hash;
      }
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function sanitizeCsvCell(val: unknown): string {
  const raw = val == null ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function sanitizeCsvQuotedCell(val: unknown): string {
  const raw = val == null ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function clearAllClientCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('access_token');
    localStorage.removeItem('auth_user');
    localStorage.removeItem('auth-storage');
    localStorage.removeItem('mugdho_olt_devices_cache');
    localStorage.removeItem('mugdho_customer_company');
    localStorage.removeItem('mugdho_selected_tenant');
    sessionStorage.clear();
  } catch {
    /* ignore storage errors */
  }
}
