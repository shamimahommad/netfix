import { useMemo } from 'react';
import AppLayout, { SidebarItem } from './AppLayout';
import TenantLayoutWrapper from './TenantLayoutWrapper';
import { useFeatureAvailability } from '@/hooks/useTenantSettings';
import { useAuthStore } from '@/stores/authStore';
import { usePermissions } from '@/hooks/usePermissions';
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
  OnlineIcon,
  OfflineIcon,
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
  } = useFeatureAvailability();
  const { user } = useAuthStore();
  const {
    canCreateCustomer,
    canViewInvoice,
    canManageSubTier,
    canSendSms,
    canUseMerchantApp,
    pppoeManage,
  } = usePermissions();
  const resellerLabels = getResellerMenuLabels(user?.role_code);

  const sidebarItems: SidebarItem[] = useMemo(() => {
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
          { label: 'Expiring Soon', path: '/dashboard/customers/expiring-soon' },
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
      ...(isHotspotEnabled
        ? [
            {
              label: 'Hotspot',
              icon: <HotspotIcon />,
              submenu: [
                { label: 'Card Search', path: '/dashboard/hotspot/card-search', icon: <CardIcon /> },
                { label: 'Card Generator', path: '/dashboard/hotspot/card-generator', icon: <CardIcon /> },
                { label: 'Card Print', path: '/dashboard/hotspot/card-print', icon: <CardIcon /> },
                { label: 'Online Customers', path: '/dashboard/hotspot/online', icon: <OnlineIcon /> },
                { label: 'Offline Customers', path: '/dashboard/hotspot/offline', icon: <OfflineIcon /> },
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
        { label: 'Support Numbers', path: '/dashboard/support/numbers' },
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
          { label: 'SaaS Plan & Payouts', path: '/dashboard/saas-billing' },
          { label: 'Expiry Control', path: '/dashboard/settings/auto-cutoff' },
          { label: 'WhatsApp', path: '/dashboard/settings/whatsapp' },
          { label: 'Apps', path: '/dashboard/settings/apps' },
          { label: 'Import', path: '/dashboard/settings/import' },
        ],
      });
    }

    return items;
  }, [isMapEnabled, isHotspotEnabled, isSmsEnabled, isResellerEnabled, resellerLabels.menu, resellerLabels.list, user?.role_code, (user as any)?.role, user?.user_type, canUseMerchantApp]);

  const userType = user?.user_type || 'isp';

  return (
    <AppLayout sidebarItems={sidebarItems} userType={userType}>
      <TenantLayoutWrapper />
    </AppLayout>
  );
}
