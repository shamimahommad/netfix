export type PortalSurface = 'landing' | 'app' | 'pay' | 'local';

const LOCAL_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^::1$/,
  /^10\.\d+\.\d+\.\d+$/,
  /^192\.168\.\d+\.\d+$/,
  /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/,
  /\.local$/i,
  /\.test$/i,
];

/**
 * Determine which product surface should render based on the active hostname.
 * - mugdho.net / www.mugdho.net -> 'landing'
 * - app.mugdho.net              -> 'app' (ISP Admin, Staff, Reseller, SaaS Admin)
 * - pay.mugdho.net              -> 'pay' (Public Topup + Customer Self-Portal)
 * - localhost / LAN IP          -> 'local' (all routes active; optional ?surface= preview)
 */
export function getPortalSurface(): PortalSurface {
  if (typeof window === 'undefined') return 'local';

  const host = window.location.hostname.toLowerCase().trim();
  if (!host || LOCAL_HOST_PATTERNS.some((re) => re.test(host))) {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('surface');
    if (preview === 'landing' || preview === 'app' || preview === 'pay') {
      return preview;
    }
    return 'local';
  }

  if (host.startsWith('app.')) {
    return 'app';
  }

  if (host.startsWith('pay.') || host.startsWith('portal.')) {
    return 'pay';
  }

  return 'landing';
}

/**
 * Derive root domain (e.g. mugdho.net from www.mugdho.net or app.mugdho.net)
 */
export function getRootDomain(): string {
  if (typeof window === 'undefined') return 'mugdho.net';
  const host = window.location.hostname.toLowerCase().trim();
  if (!host || !/^[a-z0-9.-]+$/i.test(host) || LOCAL_HOST_PATTERNS.some((re) => re.test(host))) {
    return '';
  }
  return host.replace(/^(www|app|pay|portal)\./i, '');
}

function getSafeProtocol(): string {
  if (typeof window === 'undefined') return 'https:';
  return window.location.protocol === 'http:' ? 'http:' : 'https:';
}

export function getAppPortalUrl(path = '/login'): string {
  const root = getRootDomain();
  if (!root) return path;
  return `${getSafeProtocol()}//app.${root}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getPayPortalUrl(path = '/'): string {
  const root = getRootDomain();
  if (!root) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    if (path === '/') return `${origin}/topup`;
    if (path.startsWith('/?')) return `${origin}/topup${path.slice(1)}`;
    return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
  }
  return `${getSafeProtocol()}//pay.${root}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getLandingUrl(path = '/'): string {
  const root = getRootDomain();
  if (!root) return '/landing';
  return `${getSafeProtocol()}//${root}${path.startsWith('/') ? path : `/${path}`}`;
}
