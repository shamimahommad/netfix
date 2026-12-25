import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useTenantStore } from '@/stores/tenantStore';
import { useAuthStore } from '@/stores/authStore';

const getApiBaseUrl = (): string => {
  const envUrl = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL;
  if (import.meta.env.PROD) {
    if (!envUrl || envUrl.includes('localhost')) {
      return '/api/v1';
    }
    return envUrl;
  }
  // In local Vite dev, route localhost:4000 through the built-in Vite proxy (/api -> 127.0.0.1:4000)
  // to avoid Windows IPv6 (::1) localhost TCP stalls and cross-origin CORS preflights.
  if (!envUrl || /^https?:\/\/localhost:4000(\/api\/v1)?\/?$/i.test(envUrl.trim())) {
    return '/api/v1';
  }
  return envUrl;
};

const API_BASE_URL = getApiBaseUrl();

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // For httpOnly cookies
});

/**
 * Sanitizes any error message so internal database/SQL/system details NEVER leak to the frontend UI
 */
export const sanitizeErrorMessage = (msg: unknown): string => {
  if (!msg || typeof msg !== 'string') {
    return 'Service temporarily unavailable. Please try again later.';
  }
  const dbPattern = /\b(database|sql|sqlstate|pdo|pdoexception|mysql|mariadb|query|table|column|syntax error|connection refused|actively refused|access denied|foreign key|constraint)\b/i;
  if (dbPattern.test(msg)) {
    return 'Service temporarily unavailable. Please try again later.';
  }
  return msg;
};

// Request interceptor to add tenant context and auth token
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const authUser = useAuthStore.getState().user;
    const isSaas = authUser?.user_type === 'saas' || authUser?.role_code === 'saas_admin';
    const isPublicEndpoint = (config.url || '').includes('public/topup') || (config.url || '').includes('public/saas');

    // SaaS Super Admin: allow context switching via tenantStore or explicit params
    if (isSaas) {
      const explicitTenantId = config.params?.tenant_id;
      const tenantId = explicitTenantId !== undefined ? explicitTenantId : useTenantStore.getState().getTenantId();
      if (tenantId && !isPublicEndpoint) {
        config.params = { ...(config.params || {}), tenant_id: tenantId };
        if (config.headers) {
          config.headers['X-Tenant-Id'] = tenantId;
        }
      }
    } else if (authUser?.tenant_id) {
      // ISP / Tenant user: strictly attach their genuine tenant_id
      if (config.headers) {
        config.headers['X-Tenant-Id'] = authUser.tenant_id;
      }
      // Never allow an unintended query param override for tenant users
      if (config.params && config.params.tenant_id && !isPublicEndpoint) {
        delete config.params.tenant_id;
      }
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Only run logout+redirect once when multiple requests get 401 (e.g. page load)
let isHandling401 = false;
let refreshPromise: Promise<void> | null = null;

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    if (error.response) {
      const data = error.response.data as any;
      if (data && typeof data === 'object') {
        if (typeof data.message === 'string') {
          data.message = sanitizeErrorMessage(data.message);
        } else if (Array.isArray(data.message)) {
          data.message = data.message.map((m: any) => sanitizeErrorMessage(m));
        }
        if (typeof data.error === 'string') {
          data.error = sanitizeErrorMessage(data.error);
        }
      }

      // Handle 401 Unauthorized
      if (error.response.status === 401) {
        const originalConfig = error.config as (typeof error.config & { _retry?: boolean }) | undefined;
        const url = originalConfig?.url ?? '';
        const isLoginRequest = url.includes('/auth/login') || url.includes('/auth/customer-login');
        const isRefreshOrLogout = url.includes('/auth/refresh') || url.includes('/auth/logout');

        // For login requests: keep the sanitized server message
        if (isLoginRequest) {
          const rawMsg = Array.isArray(data?.message) ? data.message[0] : data?.message;
          const msg = sanitizeErrorMessage(rawMsg || 'Invalid credentials');
          return Promise.reject({ message: msg, statusCode: 401 });
        }

        // Attempt silent HttpOnly refresh token rotation once before forcing logout
        if (originalConfig && !originalConfig._retry && !isRefreshOrLogout) {
          originalConfig._retry = true;
          try {
            if (!refreshPromise) {
              refreshPromise = api
                .post('/auth/refresh')
                .then(() => undefined)
                .finally(() => {
                  refreshPromise = null;
                });
            }
            await refreshPromise;
            return api(originalConfig);
          } catch {
            // Refresh failed; fall through to logout/redirect
          }
        }

        // For other requests: session expired – only logout and redirect once
        if (!isHandling401) {
          isHandling401 = true;
          useAuthStore.getState().logout();
          const { clearAllClientCaches } = await import('@/lib/urlSafety');
          clearAllClientCaches();
          const path = window.location.pathname;
          const isPublicPath =
            path === '/' ||
            path === '/login' ||
            path.startsWith('/customer/login') ||
            path.startsWith('/topup') ||
            path.startsWith('/public') ||
            path.startsWith('/p/') ||
            path.startsWith('/expired') ||
            path.startsWith('/hotspot-portal') ||
            path.startsWith('/landing') ||
            path.startsWith('/promo-reel') ||
            path.startsWith('/pay') ||
            path.startsWith('/terms') ||
            path.startsWith('/privacy') ||
            path.startsWith('/refund-policy') ||
            path.startsWith('/payments/simulator') ||
            path.startsWith('/customer/payment-callback');
          if (!isPublicPath) {
            window.location.replace(path.startsWith('/customer') ? '/customer/login' : '/login');
          }
          // Reset so next login can handle 401 again
          setTimeout(() => { isHandling401 = false; }, 1000);
        }
        return Promise.reject({
          message: 'Your session has expired. Please log in again.',
          statusCode: 401,
        });
      }

      // Handle Tenant Subscription Expiry (403 TENANT_SUBSCRIPTION_EXPIRED)
      if (error.response.status === 403 && data?.code === 'TENANT_SUBSCRIPTION_EXPIRED') {
        const authState = useAuthStore.getState();
        const currentPath = window.location.pathname;
        if (
          (data?.redirect_url === '/dashboard/subscription' || data?.redirect_url === '/dashboard/saas-billing') &&
          authState.user?.user_type === 'isp'
        ) {
          authState.setUser({
            ...authState.user,
            tenant_suspended: true,
          });
          if (currentPath !== '/dashboard/subscription' && currentPath !== '/dashboard/saas-billing') {
            window.location.replace('/dashboard/subscription');
          }
        } else if (
          currentPath !== '/login' &&
          currentPath !== '/customer/login' &&
          !currentPath.startsWith('/public')
        ) {
          authState.logout();
          window.location.replace(currentPath.startsWith('/customer') ? '/customer/login' : '/login');
        }
        return Promise.reject(data);
      }

      // Server responded with error
      return Promise.reject(data);
    } else if (error.request) {
      // Request made but no response
      return Promise.reject({ message: 'Network error. Please check your connection.' });
    } else {
      // Something else happened
      return Promise.reject({ message: 'An unexpected error occurred.' });
    }
  }
);

export default api;
