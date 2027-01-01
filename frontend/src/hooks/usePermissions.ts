import { useMemo } from 'react';
import { useAuthStore } from '@/stores/authStore';

export const PARTIAL_RENEW_DAYS = [1, 3, 5, 7, 10, 15, 20] as const;

export interface PermissionsState {
  // Customers
  canCreateCustomer: boolean;
  canEditCustomer: boolean;
  canDeleteCustomer: boolean;
  canExtendDate: boolean;
  canChangePackage: boolean;
  canChangeZone: boolean;
  canImportCustomers: boolean;

  // Billing & Payments
  canViewInvoice: boolean;
  canEditInvoice: boolean;
  canRecharge: boolean;
  canPartialRenew: boolean;
  allowedPartialDays: number[];
  isPartialDayAllowed: (days: number) => boolean;
  canCollectPayment: boolean;
  canUseMerchantApp: boolean;

  // PPPoE
  pppoeManage: boolean;
  pppoeCreate: boolean;
  pppoeDisconnect: boolean;
  pppoeBindMac: boolean;
  pppoeStaticIp: boolean;
  pppoeChangeUsername: boolean;
  pppoeRemoteRouter: boolean;

  // Hotspot
  hotspotManage: boolean;
  hotspotGenerateCard: boolean;
  hotspotPrint: boolean;

  // Reseller Hierarchy
  canManageSubTier: boolean;
  canAssignPackage: boolean;
  canTransferBalance: boolean;
  canManagePermissions: boolean;

  // System
  canExportData: boolean;
  canSendSms: boolean;

  // Privacy & Visibility
  hideCustomerPassword: boolean;
  hideDashboardSales: boolean;
  hideDashboardBalance: boolean;
  hideDownlineInvoices: boolean;

  // Role info
  isLevel0: boolean;
  isSaasOwner: boolean;
  isSaasStaff: boolean;
  isReseller: boolean;
  isSubReseller: boolean;
  isDealer: boolean;
  isAgent: boolean;
  hierarchyLevel: number;
  hasPermission: (permissionCode: string) => boolean;
  hasAnyPermission: (permissionCodes: string[]) => boolean;
}

export function usePermissions(): PermissionsState {
  const { user } = useAuthStore();

  return useMemo(() => {
    const role = (user?.role_code ?? (user as any)?.role ?? '').toLowerCase();
    const isSaasOwner = role === 'saas_admin' || role === 'super_admin' || (user?.user_type === 'saas' && role !== 'saas_staff');
    const isSaasStaff = role === 'saas_staff';
    const userPerms = (user as any)?.permissions || {};
    const isLevel0 =
      isSaasOwner ||
      (isSaasStaff && Boolean(userPerms.saas_impersonate_tenant)) ||
      ['admin', 'isp_admin', 'manager', 'tenant_admin'].includes(role);

    const isReseller = role === 'reseller';
    const isSubReseller = role === 'sub_reseller';
    const isDealer = role === 'dealer';
    const isAgent = role === 'agent';

    let hierarchyLevel = 99;
    if (isLevel0) hierarchyLevel = 0;
    else if (isReseller) hierarchyLevel = 1;
    else if (isSubReseller) hierarchyLevel = 2;
    else if (isDealer) hierarchyLevel = 3;
    else if (isAgent) hierarchyLevel = 4;

    const hasPermission = (code: string): boolean => {
      if (code.startsWith('saas_')) {
        if (isSaasOwner) return true;
        if (isSaasStaff) return Boolean(userPerms[code]);
        return false;
      }

      // Level 0 users have full action access, and visibility restrictions do not apply to them
      if (isLevel0) {
        if (code.startsWith('hide_')) {
          return false; // Admins don't have things hidden from them
        }
        return true;
      }

      // Check explicit assignment stored in user permissions (fail-closed)
      if (typeof userPerms[code] === 'boolean') {
        return userPerms[code];
      }

      return false;
    };

    const hasMainPartial = hasPermission('can_partial_renew');
    const hasExplicitPartialDays = PARTIAL_RENEW_DAYS.some(
      (d) => typeof userPerms[`can_partial_renew_${d}d`] === 'boolean'
    );
    const allowedPartialDays: number[] = !hasMainPartial
      ? []
      : isLevel0 || !hasExplicitPartialDays
      ? [...PARTIAL_RENEW_DAYS]
      : PARTIAL_RENEW_DAYS.filter((d) => Boolean(userPerms[`can_partial_renew_${d}d`]));

    return {
      // Customers
      canCreateCustomer: hasPermission('can_create_customer'),
      canEditCustomer: hasPermission('can_edit_customer'),
      canDeleteCustomer: hasPermission('can_delete_customer'),
      canExtendDate: hasPermission('can_extend_date'),
      canChangePackage: hasPermission('can_change_package'),
      canChangeZone: hasPermission('can_change_zone'),
      canImportCustomers: hasPermission('can_import_customers'),

      // Billing & Payments
      canViewInvoice: hasPermission('can_view_invoice'),
      canEditInvoice: hasPermission('can_edit_invoice'),
      canRecharge: hasPermission('can_recharge'),
      canPartialRenew: allowedPartialDays.length > 0,
      allowedPartialDays,
      isPartialDayAllowed: (days: number) => allowedPartialDays.includes(days),
      canCollectPayment: hasPermission('can_collect_payment'),
      canUseMerchantApp: hasPermission('can_use_merchant_app'),

      // PPPoE
      pppoeManage: hasPermission('pppoe_manage'),
      pppoeCreate: hasPermission('pppoe_create'),
      pppoeDisconnect: hasPermission('pppoe_disconnect'),
      pppoeBindMac: hasPermission('pppoe_bind_mac'),
      pppoeStaticIp: hasPermission('pppoe_static_ip'),
      pppoeChangeUsername: hasPermission('pppoe_change_username'),
      pppoeRemoteRouter: hasPermission('pppoe_remote_router'),

      // Hotspot
      hotspotManage: hasPermission('hotspot_manage'),
      hotspotGenerateCard: hasPermission('hotspot_generate_card'),
      hotspotPrint: hasPermission('hotspot_print'),

      // Reseller Hierarchy
      canManageSubTier: hasPermission('can_manage_sub_tier'),
      canAssignPackage: hasPermission('can_assign_package'),
      canTransferBalance: hasPermission('can_transfer_balance'),
      canManagePermissions: hasPermission('can_manage_permissions'),

      // System
      canExportData: hasPermission('can_export_data'),
      canSendSms: hasPermission('can_send_sms'),

      // Privacy & Visibility
      hideCustomerPassword: hasPermission('hide_customer_password'),
      hideDashboardSales: hasPermission('hide_dashboard_sales'),
      hideDashboardBalance: hasPermission('hide_dashboard_balance'),
      hideDownlineInvoices: hasPermission('hide_downline_invoices'),

      // Role info
      isLevel0,
      isSaasOwner,
      isSaasStaff,
      isReseller,
      isSubReseller,
      isDealer,
      isAgent,
      hierarchyLevel,
      hasPermission,
      hasAnyPermission: (codes: string[]) => codes.some((c) => hasPermission(c)),
    };
  }, [user]);
}
