import { useAuthStore } from '@/stores/authStore';
import ErrorPage from '@/pages/ErrorPage';

const ADMIN_ROLES = ['admin', 'manager', 'isp_admin', 'tenant_admin', 'saas_admin', 'super_admin'];

function isAdminRole(roleCode: string | undefined): boolean {
  const r = (roleCode ?? '').toLowerCase().trim();
  if (!r) return false;
  if (['reseller', 'sub_reseller', 'dealer', 'agent', 'customer'].includes(r)) {
    return false;
  }
  return ADMIN_ROLES.includes(r);
}

interface AdminOnlyGuardProps {
  children: React.ReactElement;
}

/**
 * Renders children only for admin-level roles (admin, manager, tenant_admin, isp_admin, saas_admin).
 * Reseller, sub_reseller, agent get 403 error page when they try to access admin-only URLs directly.
 */
export function AdminOnlyGuard({ children }: AdminOnlyGuardProps) {
  const { user, isAuthenticated } = useAuthStore();
  const roleCode = user?.role_code || (user as any)?.role;

  if (!isAuthenticated || !user) {
    return children; // Let RouteGuard handle unauthenticated
  }

  const roleLower = (roleCode ?? '').toLowerCase().trim();
  const perms = (user as any).permissions || {};
  const isAuthorizedSaas =
    user.user_type === 'saas' &&
    (roleLower === 'saas_admin' || roleLower === 'super_admin' || (roleLower === 'saas_staff' && Boolean(perms.saas_impersonate_tenant)));

  if (isAuthorizedSaas || isAdminRole(roleCode)) {
    return children;
  }

  return (
    <ErrorPage
      status={403}
      title="Access denied"
      message="This page is only for administrators. You don't have permission to view it."
    />
  );
}
