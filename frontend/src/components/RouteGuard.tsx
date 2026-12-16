import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import ErrorPage from '@/pages/ErrorPage';

interface RouteGuardProps {
  allow: Array<'saas' | 'isp' | 'customer'>;
  children: React.ReactElement;
}

export function RouteGuard({ allow, children }: RouteGuardProps) {
  const location = useLocation();
  const { user, isAuthenticated } = useAuthStore();
  const userType = user?.user_type;

  if (!isAuthenticated || !user || !userType) {
    const redirectPath = allow.includes('customer') ? '/customer/login' : '/login';
    return <Navigate to={redirectPath} replace state={{ from: location }} />;
  }

  const role = (user.role_code ?? (user as any).role ?? '').toLowerCase().trim();
  const perms = (user as any).permissions || {};
  const isSaasOwner = role === 'saas_admin' || role === 'super_admin';
  const canCrossPortalSaas =
    userType === 'saas' && (isSaasOwner || (role === 'saas_staff' && Boolean(perms.saas_impersonate_tenant)));

  // SaaS Super Admin / authorized impersonation support has cross-portal access
  if (canCrossPortalSaas) {
    return children;
  }

  if (!allow.includes(userType)) {
    return (
      <ErrorPage
        status={403}
        title="Access denied"
        message="You don't have permission to access this area. This page is restricted to another role."
      />
    );
  }

  return children;
}

