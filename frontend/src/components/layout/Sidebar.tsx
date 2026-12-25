import { Link, NavLink, useLocation } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { SidebarItem } from './AppLayout';
import { XIcon } from '../icons/Icons';
import { useAuthStore } from '@/stores/authStore';
import { useTheme } from '@/contexts/ThemeContext';

function resolveLogoUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  if (url.startsWith('/')) {
    return url;
  }
  return `/api/v1/${url}`;
}

interface SidebarProps {
  items: SidebarItem[];
  isOpen: boolean;
  onClose: () => void;
}

interface SidebarMenuItemProps {
  item: SidebarItem;
  isOpen?: boolean;
  onToggle?: () => void;
  onClose?: () => void;
}

function SidebarMenuItem({ item, isOpen = false, onToggle, onClose }: SidebarMenuItemProps) {
  const location = useLocation();

  const accentMap: Record<string, string> = {
    Dashboard: 'from-blue-500/15 via-blue-400/10 to-blue-500/5 text-blue-600',
    Customers: 'from-emerald-500/15 via-emerald-400/10 to-emerald-500/5 text-emerald-600',
    Billing: 'from-amber-500/20 via-amber-400/10 to-amber-500/5 text-amber-600',
    SMS: 'from-sky-500/20 via-sky-400/10 to-sky-500/5 text-sky-600',
    'Service Area': 'from-rose-500/20 via-rose-400/10 to-rose-500/5 text-rose-600',
    Hotspot: 'from-orange-500/20 via-red-400/10 to-orange-500/5 text-orange-600',
    Reseller: 'from-indigo-500/20 via-blue-500/10 to-indigo-500/5 text-indigo-600',
    'Topup Balance': 'from-cyan-500/20 via-cyan-400/10 to-cyan-500/5 text-cyan-600',
    Report: 'from-indigo-500/20 via-indigo-400/10 to-indigo-500/5 text-indigo-600',
    Map: 'from-teal-500/20 via-teal-400/10 to-teal-500/5 text-teal-600',
    Support: 'from-teal-500/20 via-emerald-400/10 to-teal-500/5 text-teal-600',
    Network: 'from-sky-500/20 via-blue-500/10 to-sky-500/5 text-sky-600',
    Settings: 'from-slate-500/20 via-slate-400/10 to-slate-500/5 text-slate-700',
    'My Packages': 'from-blue-500/20 via-sky-400/10 to-blue-500/5 text-blue-600',
  };

  const accentClass =
    accentMap[item.label] ?? 'from-slate-500/15 via-slate-400/10 to-slate-500/5 text-slate-600';

  const hasActiveSubmenu = item.submenu?.some(subItem => 
    subItem.path === '/dashboard' 
      ? location.pathname === '/dashboard' 
      : (location.pathname === subItem.path || (subItem.path !== '/' && location.pathname.startsWith(subItem.path)))
  );
  const isParentActive = item.path && location.pathname === item.path;

  if (item.submenu && item.submenu.length > 0) {
    const isActiveTab = Boolean(hasActiveSubmenu || isParentActive);
    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={onToggle}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 2xl:px-3 2xl:py-2 text-[13px] 2xl:text-sm font-semibold rounded-xl transition-all relative ${
            isActiveTab
              ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 shadow-sm'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/50 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          {isActiveTab && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-blue-600 dark:bg-blue-400 rounded-r-full" />
          )}
          <div className="flex items-center flex-1 min-w-0">
            <span
              className={`mr-2.5 2xl:mr-3 flex-shrink-0 w-7 h-7 2xl:w-8 2xl:h-8 rounded-xl bg-gradient-to-br ${accentClass} flex items-center justify-center shadow-sm`}
            >
              <span className="w-3.5 h-3.5 2xl:w-4 2xl:h-4">{item.icon}</span>
            </span>
            <span className="flex-1 text-left font-semibold tracking-[0.01em] truncate">
              {item.label}
            </span>
          </div>
          {item.badge && (
            <span className="ml-2 px-2 py-0.5 text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full">
              {item.badge}
            </span>
          )}
          <svg
            className={`w-4 h-4 ml-2 transition-transform text-blue-600 dark:text-blue-400 ${isOpen ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        {isOpen && (
          <div className="ml-4 space-y-0.5 border-l-2 border-slate-200 dark:border-slate-700 pl-3.5 py-0.5">
            {item.submenu.map((subItem) => {
              const isActive = location.pathname === subItem.path;
              return (
                <NavLink
                  key={subItem.path}
                  to={subItem.path}
                  onClick={onClose}
                  className={`flex items-center justify-between px-2.5 py-1.5 text-[13px] 2xl:text-sm rounded-lg transition-all ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400 font-semibold bg-blue-50 dark:bg-blue-900/25 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/30 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {subItem.icon && <span className="flex-shrink-0 w-4 h-4">{subItem.icon}</span>}
                    <span>{subItem.label}</span>
                  </span>
                  {subItem.badge && (
                    <span className="ml-2 px-2 py-0.5 text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full">
                      {subItem.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const isExactRoute = Boolean(item.path && (!item.submenu || item.submenu.length === 0));

  return (
    <NavLink
      to={item.path || '#'}
      end={isExactRoute}
      onClick={onClose}
      className={({ isActive }) =>
        `flex items-center px-2.5 py-1.5 2xl:px-3 2xl:py-2 text-[13px] 2xl:text-sm font-semibold rounded-xl transition-all relative ${
          isActive
            ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 font-semibold shadow-sm'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/50 hover:text-slate-900 dark:hover:text-slate-100'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-blue-600 dark:bg-blue-400 rounded-r-full" />
          )}
          <span
            className={`mr-2.5 2xl:mr-3 flex-shrink-0 w-7 h-7 2xl:w-8 2xl:h-8 rounded-xl bg-gradient-to-br ${accentClass} flex items-center justify-center shadow-sm`}
          >
            <span className="w-3.5 h-3.5 2xl:w-4 2xl:h-4">{item.icon}</span>
          </span>
          <span className="flex-1 font-semibold tracking-[0.01em] truncate">{item.label}</span>
          {item.badge && (
            <span className="ml-2 px-2 py-0.5 text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full">
              {item.badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

export default function Sidebar({ items, isOpen, onClose }: SidebarProps) {
  const location = useLocation();

  // Find which parent tab contains the current active route
  const findActiveMenuLabel = useCallback((): string | null => {
    for (const item of items) {
      if (item.submenu && item.submenu.length > 0) {
        const hasMatch = item.submenu.some(sub => 
          sub.path === '/dashboard' 
            ? location.pathname === '/dashboard' 
            : (location.pathname === sub.path || (sub.path !== '/' && location.pathname.startsWith(sub.path)))
        );
        if (hasMatch) return item.label;
      }
    }
    return null;
  }, [items, location.pathname]);

  // Only one menu open at a time (accordion style)
  // IMPORTANT: exactly ONE label at a time — never an array
  const [openMenuLabel, setOpenMenuLabel] = useState<string | null>(() => findActiveMenuLabel());

  // Automatically keep ONLY the active tab expanded whenever the route changes
  useEffect(() => {
    setOpenMenuLabel(findActiveMenuLabel());
  }, [findActiveMenuLabel]);

  const handleToggle = (label: string) => {
    setOpenMenuLabel(prev => (prev === label ? null : label));
  };

  const user = useAuthStore((s) => s.user);
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const companyName = user?.tenant_name || 'ISP SaaS';
  const logoUrl = resolveLogoUrl(isDark ? (user?.tenant_logo_dark || user?.tenant_logo) : user?.tenant_logo);
  const [logoFailed, setLogoFailed] = useState(false);
  const dashboardPath =
    user?.user_type === 'customer'
      ? '/customer/dashboard'
      : user?.user_type === 'saas' && !location.pathname.startsWith('/dashboard')
        ? '/saas/dashboard'
        : '/dashboard';

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  const renderLogo = () => {
    const logoContent =
      logoUrl && !logoFailed ? (
        <div className="flex items-center h-full max-h-12 w-auto overflow-hidden">
          <img
            src={logoUrl}
            alt={companyName}
            className="h-9 max-h-11 w-auto max-w-[170px] object-contain transition-all"
            onError={() => setLogoFailed(true)}
          />
        </div>
      ) : (
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/logo-icon.svg" alt="Mugdho" className="w-8 h-8 rounded-xl object-contain shadow-sm shrink-0" />
          <h1 className="text-lg font-bold text-text-primary tracking-tight truncate" title={companyName}>
            {companyName || 'Mugdho'}
          </h1>
        </div>
      );

    return (
      <Link
        to={dashboardPath}
        onClick={(e) => {
          onClose();
          if (location.pathname === dashboardPath) {
            e.preventDefault();
            window.location.reload();
          }
        }}
        className="flex items-center min-w-0 cursor-pointer hover:opacity-85 transition-opacity focus:outline-none"
        title="Go to Dashboard (click again to reload)"
      >
        {logoContent}
      </Link>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:z-50 lg:w-56 xl:w-60 2xl:w-64 lg:bg-card lg:border-r lg:border-border">
        {/* Logo */}
        <div className="flex items-center h-14 2xl:h-16 px-4 2xl:px-5 border-b border-border shrink-0">
          {renderLogo()}
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-3 2xl:px-4 2xl:py-5 space-y-0.5 2xl:space-y-1 overflow-y-auto">
          {items.map((item, idx) => (
            <SidebarMenuItem 
              key={item.path || item.label || idx} 
              item={item} 
              isOpen={openMenuLabel === item.label}
              onToggle={() => handleToggle(item.label)}
            />
          ))}
        </nav>
      </aside>

      {/* Mobile Sidebar - drawer above overlay, slides in from left */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col w-64 max-w-[85vw] bg-card border-r border-border shadow-2xl transform transition-transform duration-300 ease-out lg:hidden ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-modal="true"
        aria-label="Main navigation"
      >
        {/* Mobile Header */}
        <div className="flex items-center justify-between h-14 px-4 border-b border-border shrink-0">
          {renderLogo()}
          <button
            onClick={onClose}
            className="p-2 rounded-button text-text-secondary hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-text-primary transition-colors"
          >
            <XIcon />
          </button>
        </div>

        {/* Mobile Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {items.map((item, idx) => (
            <SidebarMenuItem 
              key={item.path || item.label || idx} 
              item={item} 
              isOpen={openMenuLabel === item.label}
              onToggle={() => handleToggle(item.label)}
              onClose={onClose} 
            />
          ))}
        </nav>
      </aside>
    </>
  );
}
