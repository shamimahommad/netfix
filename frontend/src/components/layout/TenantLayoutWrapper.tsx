import { Navigate, Outlet, useLocation } from 'react-router-dom';
import RequireTenant from '../RequireTenant';
import { useAuthStore } from '@/stores/authStore';

/**
 * Wrapper component that adds tenant requirement check for dashboard routes.
 * This is used when SaaS admin accesses /dashboard routes.
 * Also restricts expired/suspended ISP Admins strictly to /dashboard/saas-billing.
 */
export default function TenantLayoutWrapper() {
  const userType = 'isp';
  const location = useLocation();
  const { user } = useAuthStore();

  if (
    user?.user_type === 'isp' &&
    user?.tenant_suspended &&
    location.pathname !== '/dashboard/subscription' &&
    location.pathname !== '/dashboard/saas-billing'
  ) {
    return <Navigate to="/dashboard/subscription" replace />;
  }

  return (
    <RequireTenant userType={userType}>
      <Outlet />
    </RequireTenant>
  );
}
