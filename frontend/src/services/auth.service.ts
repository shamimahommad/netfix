import api from '@/lib/api';

export interface LoginCredentials {
  email?: string;
  /** Email or mobile (for customer login) */
  login?: string;
  password: string;
}

export interface TenantFeatureFlags {
  mapEnabled: boolean;
  monitoringEnabled: boolean;
  hotspotEnabled: boolean;
  smsEnabled: boolean;
  customerPortalEnabled: boolean;
  resellerEnabled: boolean;
  secondRouterEnabled?: boolean;
}

export interface LoginResponse {
  access_token: string;
  redirect_url?: string;
  user: {
    user_id: string;
    email: string;
    first_name: string;
    last_name: string;
    tenant_id: string | null;
    tenant_name?: string | null;
    tenant_logo?: string | null;
    tenant_logo_dark?: string | null;
    tenant_logo_invoice?: string | null;
    tenant_logo_hotspot?: string | null;
    user_type: 'saas' | 'isp' | 'customer';
    role_code: string;
    assigned_server_id?: string | null;
    assigned_server_name?: string | null;
    permissions?: Record<string, boolean>;
    hotspot_enabled?: boolean;
    feature_flags?: TenantFeatureFlags | null;
    tenant_suspended?: boolean;
    tenant_status?: string;
    tenant_expires_at?: string | null;
  };
}

export interface MeResponse {
  user_id: string;
  tenant_id: string | null;
  tenant_name?: string | null;
  tenant_logo?: string | null;
  tenant_logo_dark?: string | null;
  tenant_logo_invoice?: string | null;
  tenant_logo_hotspot?: string | null;
  user_type: 'saas' | 'isp' | 'customer';
  role_code: string;
  assigned_server_id?: string | null;
  assigned_server_name?: string | null;
  hotspot_enabled?: boolean;
  feature_flags?: TenantFeatureFlags | null;
  tenant_suspended?: boolean;
  tenant_status?: string;
  tenant_expires_at?: string | null;
  balance: number;
  first_name?: string;
  last_name?: string;
  email?: string;
  username?: string;
  impersonated?: boolean;
  impersonated_by?: string;
  impersonated_by_role?: string;
  impersonated_by_email?: string;
}

export type SwitchedAuthUser = LoginResponse['user'] & {
  role?: string;
  username?: string;
  impersonated?: boolean;
  impersonated_by?: string | null;
  impersonated_by_role?: string | null;
  impersonated_by_email?: string | null;
};

export interface ImpersonateResponse {
  authenticated?: boolean;
  redirect_url: string;
  access_token?: string;
  user?: SwitchedAuthUser;
}

/**
 * Synchronize both `auth_user` and Zustand `auth-storage` when switching accounts
 * so route guards and bfcache checks never fall out of sync.
 */
export function syncSwitchedUserStorage(user?: SwitchedAuthUser | null): void {
  if (typeof window === 'undefined') return;
  if (user && user.user_id) {
    try {
      localStorage.setItem('auth_user', JSON.stringify(user));
      localStorage.setItem(
        'auth-storage',
        JSON.stringify({
          state: { user, isAuthenticated: true },
          version: 0,
        }),
      );
    } catch {
      /* ignore storage errors */
    }
    return;
  }
  localStorage.removeItem('auth_user');
  localStorage.removeItem('auth-storage');
}

export interface CanImpersonateResponse {
  allowed: boolean;
}

export interface AuthError {
  statusCode?: number;
  message: string;
  error?: string;
}

export const authService = {
  async login(credentials: LoginCredentials): Promise<LoginResponse> {
    const input = (credentials.login ?? credentials.email ?? '').trim();
    const body =
      input && !input.includes('@')
        ? { login: input, password: credentials.password }
        : credentials.login != null
          ? { login: credentials.login, password: credentials.password }
          : { email: credentials.email, password: credentials.password };
    const response = await api.post<LoginResponse & { redirect_url?: string }>('/auth/login', body);
    return response.data;
  },

  /** Customer portal: login = Email or Customer ID, phone = Phone/Mobile (used as password). */
  async customerLogin(login: string, phone: string): Promise<LoginResponse> {
    const response = await api.post<LoginResponse & { redirect_url?: string }>('/auth/customer-login', {
      login: login.trim(),
      phone: phone.trim(),
    });
    return response.data;
  },

  async getMe(): Promise<MeResponse> {
    const response = await api.get<MeResponse>('/auth/me');
    return response.data;
  },

  async canImpersonate(targetUserId: string): Promise<boolean> {
    const response = await api.get<CanImpersonateResponse>(`/auth/impersonate/can/${targetUserId}`);
    return response.data?.allowed ?? false;
  },

  async canImpersonateBatch(targetUserIds: string[]): Promise<Record<string, boolean>> {
    if (targetUserIds.length === 0) return {};
    const ids = targetUserIds.join(',');
    const response = await api.get<{ allowed: Record<string, boolean> }>('/auth/impersonate/can-batch', {
      params: { ids },
    });
    return response.data?.allowed ?? {};
  },

  /** Start impersonation using HttpOnly session cookie rotation and redirect to dashboard. */
  async impersonate(targetUserId: string): Promise<ImpersonateResponse> {
    const response = await api.post<ImpersonateResponse>(`/auth/impersonate/${targetUserId}`);
    syncSwitchedUserStorage(response.data?.user);
    return response.data;
  },

  /** Exit impersonation using HttpOnly session cookie rotation and redirect. */
  async exitImpersonation(): Promise<ImpersonateResponse> {
    const response = await api.post<ImpersonateResponse>('/auth/impersonate/exit');
    syncSwitchedUserStorage(response.data?.user);
    return response.data;
  },

  async refreshToken(): Promise<{ success: boolean; authenticated: boolean }> {
    const response = await api.post<{ success: boolean; authenticated: boolean }>('/auth/refresh');
    return response.data;
  },

  async logout(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } catch {
      // Proceed with local cleanup even if cookie is already invalid
    }
    const { clearAllClientCaches } = await import('@/lib/urlSafety');
    clearAllClientCaches();
  },

  /** Change password for current user (dashboard). Requires current_password and new_password. */
  async changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>('/auth/change-password', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    return response.data;
  },

  /** Update profile name, email, and phone for current user */
  async updateProfile(payload: { first_name?: string; last_name?: string; full_name?: string; email?: string; phone?: string }): Promise<{ success: boolean; message: string; user: LoginResponse['user'] }> {
    const response = await api.put<{ success: boolean; message: string; user: LoginResponse['user'] }>('/auth/profile', payload);
    return response.data;
  },
};
