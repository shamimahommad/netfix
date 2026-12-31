import { useEffect, useMemo } from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import { motion } from 'framer-motion';
import AppLayout, { SidebarItem } from './AppLayout';
import TenantLayoutWrapper from './TenantLayoutWrapper';
import { useFeatureAvailability } from '@/hooks/useTenantSettings';
import { useAuthStore } from '@/stores/authStore';
import { useTheme } from '@/contexts/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import { authService } from '@/services/auth.service';
import {
  DashboardIcon,
  CustomersIcon,
  BillingIcon,
  NetworkIcon,
  SettingsIcon,
  SMSIcon,
  ResellerIcon,
  ReportIcon,
  SupportIcon,
  MapIcon,
  CardIcon,
  HotspotIcon,
} from '../icons/Icons';

/** Reseller menu label by role: Tenant Admin → Reseller, Reseller → Sub Reseller, Sub Reseller → Agent */
function getResellerMenuLabels(roleCode: string | undefined): { menu: string; list: string } {
  const r = (roleCode ?? '').toLowerCase();
  if (r === 'reseller') return { menu: 'Sub Reseller', list: 'Sub Reseller List' };
  if (r === 'sub_reseller') return { menu: 'Agent', list: 'Agent List' };
  return { menu: 'Reseller', list: 'Reseller List' };
}

/** Report → first submenu label by role: Admin = Reseller Customers, Reseller = Sub Reseller Customers, etc. */
function getResellerWiseReportLabel(roleCode: string | undefined): string {
  const r = (roleCode ?? '').toLowerCase();
  if (r === 'reseller') return 'Sub Reseller Customers';
  if (r === 'sub_reseller') return 'Agent Customers';
  if (r === 'agent') return 'My Customers';
  return 'Reseller Customers'; // admin, manager, tenant_admin, isp_admin
}

/**
 * Strict check for ISP Admin / Company-level roles.
 * Returns true ONLY for: 'admin', 'manager', 'isp_admin', 'tenant_admin', 'saas_admin', 'super_admin' (or userType === 'saas').
 * Returns FALSE for: 'reseller', 'sub_reseller', 'dealer', 'agent', 'customer', or any lower tier / undefined role.
 */
function isIspAdminRole(roleCode: string | undefined, userType?: string): boolean {
  if (userType === 'saas') return true;
  const r = (roleCode ?? '').toLowerCase().trim();
  if (!r) return false;
  // Explicitly deny reseller and subordinate hierarchy roles
  if (['reseller', 'sub_reseller', 'dealer', 'agent', 'customer'].includes(r)) {
    return false;
  }
  return ['admin', 'manager', 'isp_admin', 'tenant_admin', 'saas_admin', 'super_admin'].includes(r);
}

export default function TenantLayout() {
  const {
    isMapEnabled,
    isHotspotEnabled,
    isSmsEnabled,
    isResellerEnabled,
    isSecondRouterEnabled,
  } = useFeatureAvailability();
  const { user, isAuthenticated, refreshMe, logout } = useAuthStore();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const handleExpiredLogout = async () => {
    try {
      await authService.logout();
    } catch {
      /* ignore */
    }
    logout();
    localStorage.removeItem('access_token');
    localStorage.removeItem('auth_user');
    localStorage.removeItem('auth-storage');
    sessionStorage.clear();
    window.location.replace('/login');
  };

  useEffect(() => {
    if (isAuthenticated && user?.user_type === 'isp') {
      refreshMe();
    }
  }, [isAuthenticated, user?.user_type]);

  const {
    canCreateCustomer,
    canViewInvoice,
    canManageSubTier,
    canSendSms,
    canUseMerchantApp,
    pppoeManage,
    isLevel0,
    hotspotManage,
    hotspotGenerateCard,
    hotspotPrint,
  } = usePermissions();
  const resellerLabels = getResellerMenuLabels(user?.role_code);

  const isTenantSuspended = user?.user_type === 'isp' && Boolean(user?.tenant_suspended);

  const sidebarItems: SidebarItem[] = useMemo(() => {
    if (isTenantSuspended) {
      return [
        {
          label: 'Subscription & Billing',
          icon: <BillingIcon />,
          path: '/dashboard/subscription',
        },
      ];
    }

    const items: SidebarItem[] = [];
    const canSeeAdminTabs = isIspAdminRole(user?.role_code || (user as any)?.role, user?.user_type);

    if (user?.user_type === 'saas') {
      items.push({
        label: '← Exit to SaaS Admin',
        icon: <DashboardIcon />,
        path: '/saas/dashboard',
      });
    }

    items.push(
      {
        label: 'Dashboard',
        icon: <DashboardIcon />,
        submenu: [
          { label: 'Overview', path: '/dashboard' },
          ...(pppoeManage ? [{ label: 'PPPoE Logs', path: '/dashboard/pppoe-logs' }] : []),
        ],
      },
      {
        label: 'Customers',
        icon: <CustomersIcon />,
        submenu: [
          { label: 'All Customers', path: '/dashboard/customers/all' },
          ...(canCreateCustomer ? [{ label: 'Add Customer', path: '/dashboard/customers/add' }] : []),
          { label: 'Online Customers', path: '/dashboard/customers/online' },
          { label: 'Offline Customers', path: '/dashboard/customers/offline' },
          { label: 'Expired Customers', path: '/dashboard/customers/expired' },
          { label: 'Suspended Customers', path: '/dashboard/customers/suspended' },
          { label: 'High Traffic Users', path: '/dashboard/customers/high-traffic' },
          ...(isSecondRouterEnabled ? [{ label: '2nd Router List', path: '/dashboard/customers/second-router-list' }] : []),
        ],
      },
      {
        label: 'Billing',
        icon: <BillingIcon />,
        submenu: [
          { label: 'All Accounts', path: '/dashboard/billing/all' },
          { label: 'Active Accounts', path: '/dashboard/billing/active' },
          { label: 'New Customers', path: '/dashboard/billing/new-customers' },
          { label: 'Expire In 3 Days', path: '/dashboard/billing/expire-3-days' },
          { label: 'Expire In 7 Days', path: '/dashboard/billing/expire-7-days' },
          { label: 'Expired Accounts', path: '/dashboard/billing/expired' },
          { label: 'Suspend Accounts', path: '/dashboard/billing/suspended' },
          { label: 'Left Customers', path: '/dashboard/billing/left' },
        ],
      },
      {
        label: 'Report',
        icon: <ReportIcon />,
        submenu: [
          ...(isResellerEnabled
            ? [{ label: getResellerWiseReportLabel(user?.role_code), path: '/dashboard/report/reseller-wise-customers' }]
            : []),
          { label: 'Area Wise Customers', path: '/dashboard/report/area-wise-customers' },
          ...(canSeeAdminTabs
            ? [
                { label: 'Server Wise Customers', path: '/dashboard/report/server-wise-customers' },
                { label: 'BTRC Monthly Return', path: '/dashboard/report/btrc' },
                { label: 'Financial Ledger', path: '/dashboard/report/ledger' },
                { label: 'Reconciliation Audit', path: '/dashboard/report/reconciliation' },
                { label: 'Online Transactions', path: '/dashboard/report/online-transactions' },
              ]
            : []),
          ...(canSeeAdminTabs || canUseMerchantApp
            ? [{ label: 'Merchant Payments', path: '/dashboard/report/merchant-payments' }]
            : []),
          { label: 'Customer Payments', path: '/dashboard/report/customer-payments' },
          { label: 'Recharge History', path: '/dashboard/report/recharge-history' },
          ...(canViewInvoice ? [{ label: 'Invoices', path: '/dashboard/report/invoices' }] : []),
          { label: 'Activity Logs', path: '/dashboard/activity-logs' },
        ],
      },
      {
        label: 'My Packages',
        icon: <CardIcon />,
        path: '/dashboard/my-packages',
      },
      ...(isHotspotEnabled && (isLevel0 || hotspotManage || hotspotGenerateCard || hotspotPrint)
        ? [
            {
              label: 'Hotspot',
              icon: <HotspotIcon />,
              submenu: [
                ...(isLevel0 || hotspotManage || hotspotGenerateCard || hotspotPrint
                  ? [{ label: 'Card Search', path: '/dashboard/hotspot/card-search' }]
                  : []),
                ...(isLevel0 || hotspotGenerateCard
                  ? [{ label: 'Card Generator', path: '/dashboard/hotspot/card-generator' }]
                  : []),
                ...(isLevel0 || hotspotPrint || hotspotGenerateCard
                  ? [{ label: 'Card Print', path: '/dashboard/hotspot/card-print' }]
                  : []),
                ...(isLevel0 || hotspotManage
                  ? [
                      { label: 'Online Customers', path: '/dashboard/hotspot/online' },
                      { label: 'Offline Customers', path: '/dashboard/hotspot/offline' },
                      { label: 'Hotspot Logs', path: '/dashboard/hotspot/logs' },
                    ]
                  : []),
                ...(isLevel0 ? [{ label: 'Hotspot Setup', path: '/dashboard/hotspot/setup' }] : []),
              ],
            },
          ]
        : []),
    );

    const isAgent = (user?.role_code ?? '').toLowerCase() === 'agent';

    // Reseller menu: not shown for agent, disabled when reseller module is off, and only if has permission can_manage_sub_tier
    if (!isAgent && isResellerEnabled && canManageSubTier) {
      items.push({
        label: resellerLabels.menu,
        icon: <ResellerIcon />,
        submenu: [
          { label: resellerLabels.list, path: '/dashboard/reseller' },
        ],
      });
    }

    items.push(
      {
        label: 'Topup Balance',
        icon: <CardIcon />,
        path: '/dashboard/topup-balance',
      },
    );

    // Map menu: includes Customer Map (if enabled) along with Area & Sub Area
    items.push({
      label: 'Map',
      icon: <MapIcon />,
      submenu: [
        ...(isMapEnabled
          ? [
              { label: 'Customer Map', path: '/dashboard/map' },
              { label: 'FTTH / Box Map', path: '/dashboard/map/ftth' },
            ]
          : []),
        { label: 'Area', path: '/dashboard/service-area/areas' },
        { label: 'Sub Area', path: '/dashboard/service-area/sub-areas' },
      ],
    });

    // SMS Module: Directly above Support (if enabled and caller has can_send_sms permission)
    if (!isAgent && isSmsEnabled !== false && canSendSms) {
      items.push({
        label: 'SMS',
        icon: <SMSIcon />,
        submenu: [
          { label: 'Send SMS', path: '/dashboard/sms/send' },
          { label: 'SMS Template', path: '/dashboard/sms/template' },
          { label: 'SMS Log', path: '/dashboard/sms/log' },
        ],
      });
    }

    items.push({
      label: 'Support',
      icon: <SupportIcon />,
      submenu: [
        { label: 'Open Support Ticket', path: '/dashboard/support/ticket' },
        { label: 'Assigned to You', path: '/dashboard/support/assigned' },
        ...(canSeeAdminTabs ? [{ label: 'Support Numbers', path: '/dashboard/support/numbers' }] : []),
      ],
    });

    // Network menu: ONLY for ISP Admin / company roles (hidden for reseller and lower tiers)
    if (canSeeAdminTabs) {
      const networkSubmenu: SidebarItem['submenu'] = [
        { label: 'Mikrotik', path: '/dashboard/network/mikrotik' },
        { label: 'OLT', path: '/dashboard/network/olt' },
        { label: 'Packages', path: '/dashboard/network/packages' },
        { label: 'Monitoring', path: '/dashboard/network/monitoring' },
        { label: 'Live Traffic', path: '/dashboard/network/monitoring/live-traffic' },
        { label: 'Outage Broadcast', path: '/dashboard/network/outage-broadcast' },
      ];
      items.push({
        label: 'Network',
        icon: <NetworkIcon />,
        submenu: networkSubmenu,
      });
    }

    // Settings menu: ONLY for ISP Admin / company roles (hidden for reseller and lower tiers)
    if (canSeeAdminTabs) {
      items.push({
        label: 'Settings',
        icon: <SettingsIcon />,
        submenu: [
          { label: 'Company Profile', path: '/dashboard/settings/company-profile' },
          { label: 'Plan & Payouts', path: '/dashboard/subscription' },
          { label: 'Expiry Control', path: '/dashboard/settings/auto-cutoff' },
          { label: 'WhatsApp', path: '/dashboard/settings/whatsapp' },
          { label: 'Apps', path: '/dashboard/settings/apps' },
          { label: 'Import', path: '/dashboard/settings/import' },
        ],
      });
    }

    return items;
  }, [isTenantSuspended, isMapEnabled, isHotspotEnabled, isSmsEnabled, isResellerEnabled, isSecondRouterEnabled, resellerLabels.menu, resellerLabels.list, user?.role_code, (user as any)?.role, user?.user_type, canUseMerchantApp, isLevel0, hotspotManage, hotspotGenerateCard, hotspotPrint]);

  const userType = user?.user_type || 'isp';

  if (isTenantSuspended) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col relative overflow-x-hidden transition-colors duration-200">
        {/* Animated 3D Studio Backdrop */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(255,255,255,0.92),transparent)] dark:bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(30,41,59,0.5),transparent)]" />
          <motion.div
            animate={{ y: [-10, 10] }}
            transition={{ duration: 16, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
            className="absolute -inset-6 opacity-50 dark:opacity-35 bg-[radial-gradient(rgba(15,23,42,0.12)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.11)_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_45%,#000_25%,transparent_85%)] will-change-transform"
          />
          <motion.div
            animate={{ x: [-24, 28], y: [-18, 22], scale: [1, 1.06] }}
            transition={{ duration: 14, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
            className="absolute -top-28 -left-24 w-[28rem] sm:w-[38rem] h-[28rem] sm:h-[38rem] rounded-full bg-rose-400/20 dark:bg-rose-500/12 blur-[100px] will-change-transform"
          />
          <motion.div
            animate={{ x: [22, -26], y: [20, -20], scale: [1.05, 0.98] }}
            transition={{ duration: 18, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
            className="absolute -bottom-32 -right-24 w-[26rem] sm:w-[36rem] h-[26rem] sm:h-[36rem] rounded-full bg-blue-400/20 dark:bg-blue-500/10 blur-[110px] will-change-transform"
          />
        </div>

        <header className="relative z-20 w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 sm:py-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center shrink-0">
              {(isDark ? (user?.tenant_logo_dark || user?.tenant_logo) : user?.tenant_logo) ? (
                <img src={(isDark ? (user?.tenant_logo_dark || user?.tenant_logo) : user?.tenant_logo) || ''} alt={user?.tenant_name || 'ISP'} className="w-full h-full rounded-xl object-contain" />
              ) : (
                <img src="/logo-icon.svg" alt="ISP" className="w-full h-full rounded-xl" />
              )}
            </div>
            <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              {user?.tenant_name || 'Account Billing'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-full border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#161e2b] text-slate-600 dark:text-slate-300 shadow-[0_3px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] hover:opacity-90 transition-opacity"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>
            <button
              type="button"
              onClick={handleExpiredLogout}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#161e2b] text-slate-700 dark:text-slate-200 shadow-[0_3px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>
        <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
          <TenantLayoutWrapper />
        </main>
      </div>
    );
  }

  return (
    <AppLayout sidebarItems={sidebarItems} userType={userType}>
      <TenantLayoutWrapper />
    </AppLayout>
  );
}
