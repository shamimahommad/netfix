import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { getPortalSurface } from '@/lib/domainRouting';

interface PublicRouteProps {
  children: React.ReactNode;
}

/**
 * PublicRoute component that redirects authenticated users away from public pages (like login)
 * This prevents users from accessing login page after authentication, even via browser back button
 */
export default function PublicRoute({ children }: PublicRouteProps) {
  const { isAuthenticated, user } = useAuthStore();
  const surface = getPortalSurface();

  // If user is authenticated, redirect to their dashboard (respecting surface routes)
  if (isAuthenticated && user) {
    if (surface === 'pay') {
      if (user.user_type === 'customer' || user.role_code === 'customer') {
        return <Navigate to="/customer/dashboard" replace />;
      }
      return <>{children}</>;
    }
    const target =
      user.user_type === 'saas'
        ? '/saas/dashboard'
        : user.user_type === 'isp'
        ? '/dashboard'
        : '/customer/dashboard';
    return <Navigate to={target} replace />;
  }

  // If not authenticated, show the public page (e.g., login)
  return <>{children}</>;
}
