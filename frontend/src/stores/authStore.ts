import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { LoginResponse, authService, MeResponse } from '@/services/auth.service';
import { useTenantStore } from '@/stores/tenantStore';
import { clearAllClientCaches } from '@/lib/urlSafety';

export interface ImpersonationInfo {
  user_id: string;
  role_code: string;
  email?: string;
}

interface AuthState {
  user: LoginResponse['user'] | null;
  balance: number | null;
  isAuthenticated: boolean;
  /** True when current session is impersonating another user */
  impersonated: boolean;
  /** Original actor who started impersonation (when impersonated is true) */
  impersonatedBy: ImpersonationInfo | null;
  isSaas: () => boolean;
  isIsp: () => boolean;
  isCustomer: () => boolean;
  setUser: (user: LoginResponse['user'] | null) => void;
  setBalance: (balance: number | null) => void;
  setImpersonation: (impersonated: boolean, impersonatedBy: ImpersonationInfo | null) => void;
  updateBranding: (branding: {
    tenant_name?: string;
    tenant_logo?: string | null;
    tenant_logo_dark?: string | null;
    tenant_logo_invoice?: string | null;
    tenant_logo_hotspot?: string | null;
  }) => void;
  refreshMe: (force?: boolean) => Promise<void>;
  logout: () => void;
}

// Initialize cached user profile metadata (auth validity enforced via HttpOnly cookie)
const getInitialUser = (): LoginResponse['user'] | null => {
  try {
    if (typeof window === 'undefined') {
      return null;
    }
    const stored = localStorage.getItem('auth_user');
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.warn('Failed to load auth from localStorage:', error);
  }
  return null;
};

let refreshMePromise: Promise<void> | null = null;
let lastRefreshMeCompletedAt = 0;

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: getInitialUser(),
      balance: null,
      isAuthenticated: !!getInitialUser(),
      impersonated: false,
      impersonatedBy: null,
      isSaas: () => {
        const user = get().user ?? getInitialUser();
        return user?.user_type === 'saas';
      },
      isIsp: () => {
        const user = get().user ?? getInitialUser();
        return user?.user_type === 'isp';
      },
      isCustomer: () => {
        const user = get().user ?? getInitialUser();
        return user?.user_type === 'customer';
      },
      setUser: (user) => {
        set({ user, isAuthenticated: !!user });
        if (user) {
          localStorage.setItem('auth_user', JSON.stringify(user));
        } else {
          localStorage.removeItem('auth_user');
          localStorage.removeItem('access_token');
          localStorage.removeItem('auth-storage');
        }
      },
      setBalance: (balance) => set({ balance }),
      setImpersonation: (impersonated, impersonatedBy) => set({ impersonated, impersonatedBy }),
      updateBranding: (branding) => {
        set((state) => {
          if (!state.user) return state;
          const updatedUser: LoginResponse['user'] = {
            ...state.user,
            tenant_name: branding.tenant_name !== undefined ? branding.tenant_name : state.user.tenant_name,
            tenant_logo: branding.tenant_logo !== undefined ? branding.tenant_logo : state.user.tenant_logo,
            tenant_logo_dark:
              branding.tenant_logo_dark !== undefined ? branding.tenant_logo_dark : state.user.tenant_logo_dark,
            tenant_logo_invoice:
              branding.tenant_logo_invoice !== undefined ? branding.tenant_logo_invoice : state.user.tenant_logo_invoice,
            tenant_logo_hotspot:
              branding.tenant_logo_hotspot !== undefined ? branding.tenant_logo_hotspot : state.user.tenant_logo_hotspot,
          };
          try {
            localStorage.setItem('auth_user', JSON.stringify(updatedUser));
          } catch {
            /* ignore */
          }
          return { user: updatedUser };
        });
      },
      refreshMe: async (force = false) => {
        if (refreshMePromise) {
          return refreshMePromise;
        }
        if (!force && Date.now() - lastRefreshMeCompletedAt < 4000) {
          return;
        }
        refreshMePromise = (async () => {
        try {
          const me = await authService.getMe();
          const existing = getInitialUser();
          const userFromMe: LoginResponse['user'] = {
            user_id: me.user_id,
            email: me.email ?? existing?.email ?? '',
            first_name: me.first_name ?? existing?.first_name ?? '',
            last_name: me.last_name ?? existing?.last_name ?? '',
            tenant_id: me.tenant_id ?? existing?.tenant_id ?? null,
            tenant_name: me.tenant_name ?? existing?.tenant_name ?? null,
            tenant_logo: me.tenant_logo ?? existing?.tenant_logo ?? null,
            tenant_logo_dark: me.tenant_logo_dark ?? existing?.tenant_logo_dark ?? null,
            tenant_logo_invoice: me.tenant_logo_invoice ?? existing?.tenant_logo_invoice ?? null,
            tenant_logo_hotspot: me.tenant_logo_hotspot ?? existing?.tenant_logo_hotspot ?? null,
            user_type: me.user_type ?? existing?.user_type ?? 'isp',
            role_code: me.role_code,
            assigned_server_id: me.assigned_server_id ?? existing?.assigned_server_id ?? null,
            assigned_server_name: me.assigned_server_name ?? existing?.assigned_server_name ?? null,
            permissions: (me as any).permissions ?? (existing as any)?.permissions ?? {},
            hotspot_enabled: me.hotspot_enabled ?? existing?.hotspot_enabled ?? false,
            feature_flags: me.feature_flags ?? existing?.feature_flags ?? null,
            tenant_suspended: me.tenant_suspended ?? false,
            tenant_status: me.tenant_status ?? 'active',
            tenant_expires_at: me.tenant_expires_at ?? null,
          };
          set({
            balance: me.balance,
            user: userFromMe,
            isAuthenticated: true,
            impersonated: me.impersonated ?? false,
            impersonatedBy:
              me.impersonated && me.impersonated_by
                ? {
                    user_id: me.impersonated_by,
                    role_code: me.impersonated_by_role ?? '',
                    email: me.impersonated_by_email,
                  }
                : null,
          });
          lastRefreshMeCompletedAt = Date.now();
          if (me.user_id) {
            try {
              localStorage.setItem('auth_user', JSON.stringify(userFromMe));
            } catch {
              /* ignore */
            }
          }
        } catch {
          set({ user: null, balance: null, isAuthenticated: false, impersonated: false, impersonatedBy: null });
          clearAllClientCaches();
        } finally {
          refreshMePromise = null;
        }
        })();
        return refreshMePromise;
      },
      logout: () => {
        set({ user: null, balance: null, isAuthenticated: false, impersonated: false, impersonatedBy: null });
        useTenantStore.getState().clearSelectedTenant();
        clearAllClientCaches();
      },
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({ user: state.user, isAuthenticated: state.isAuthenticated }),
    },
  ),
);
