import { useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, Building2, Globe, Receipt, Menu } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';

interface SaaSBottomNavProps {
  onOpenDrawer: () => void;
  drawerOpen: boolean;
}

const NAV_ITEMS = [
  { path: '/saas/dashboard', label: 'Home', icon: LayoutDashboard, permissions: ['saas_view_overview'] },
  { path: '/saas/tenants', label: 'ISPs', icon: Building2, permissions: ['saas_view_tenants', 'saas_manage_tenants'] },
  { path: '/saas/global-gateway', label: 'Gateway', icon: Globe, permissions: ['saas_view_finance', 'saas_manage_finance'] },
  { path: '/saas/billing', label: 'Billing', icon: Receipt, permissions: ['saas_view_billing', 'saas_manage_billing'] },
];

export default function SaaSBottomNav({ onOpenDrawer, drawerOpen }: SaaSBottomNavProps) {
  const location = useLocation();
  const { hasAnyPermission } = usePermissions();

  const visibleItems = useMemo(
    () => NAV_ITEMS.filter((item) => hasAnyPermission(item.permissions)),
    [hasAnyPermission],
  );

  return (
    <nav
      aria-label="SaaS mobile navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-slate-200/80 dark:border-slate-800 shadow-[0_-8px_30px_-12px_rgba(15,23,42,0.12)] pb-[env(safe-area-inset-bottom)]"
    >
      <div
        className="grid h-16 max-w-lg mx-auto px-1"
        style={{ gridTemplateColumns: `repeat(${visibleItems.length + 1}, minmax(0, 1fr))` }}
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            location.pathname === item.path ||
            (item.path !== '/saas/dashboard' && location.pathname.startsWith(item.path));

          return (
            <NavLink
              key={item.path}
              to={item.path}
              className="flex flex-col items-center justify-center gap-1 relative select-none active:scale-95 transition-transform"
            >
              <span
                className={`flex items-center justify-center w-10 h-7 rounded-full transition-colors ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={isActive ? 2.2 : 1.8} />
              </span>
              <span
                className={`text-[10px] leading-none font-semibold tracking-tight ${
                  isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.label}
              </span>
            </NavLink>
          );
        })}

        <button
          type="button"
          onClick={onOpenDrawer}
          className="flex flex-col items-center justify-center gap-1 relative select-none active:scale-95 transition-transform"
        >
          <span
            className={`flex items-center justify-center w-10 h-7 rounded-full transition-colors ${
              drawerOpen
                ? 'bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={drawerOpen ? 2.2 : 1.8} />
          </span>
          <span
            className={`text-[10px] leading-none font-semibold tracking-tight ${
              drawerOpen ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Menu
          </span>
        </button>
      </div>
    </nav>
  );
}
