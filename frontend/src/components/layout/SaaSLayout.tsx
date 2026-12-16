import { useMemo, useEffect } from 'react';
import AppLayout, { SidebarItem } from './AppLayout';
import { Globe, MessageSquare, MessageCircle, Package, Smartphone, TrendingUp, Network, Shield } from 'lucide-react';
import {
  DashboardIcon,
  UsersIcon,
  BillingIcon,
  SettingsIcon,
} from '../icons/Icons';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/stores/authStore';

interface GuardedSaasItem extends SidebarItem {
  permissions?: string[];
}

const allSidebarItems: GuardedSaasItem[] = [
  {
    label: 'Overview',
    icon: <DashboardIcon />,
    path: '/saas/dashboard',
    permissions: ['saas_view_overview'],
  },
  {
    label: 'ISP Tenants',
    icon: <UsersIcon />,
    path: '/saas/tenants',
    permissions: ['saas_view_tenants', 'saas_manage_tenants'],
  },
  {
    label: 'Global Network',
    icon: <Network className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/network',
    permissions: ['saas_view_network', 'saas_manage_network'],
  },
  {
    label: 'Packages',
    icon: <Package className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/packages',
    permissions: ['saas_view_billing', 'saas_manage_billing'],
  },
  {
    label: 'Subscriptions',
    icon: <BillingIcon />,
    path: '/saas/billing',
    permissions: ['saas_view_billing', 'saas_manage_billing'],
  },
  {
    label: 'Global Gateway',
    icon: <Globe className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/global-gateway',
    permissions: ['saas_view_finance', 'saas_manage_finance'],
  },
  {
    label: 'Global SMS',
    icon: <MessageSquare className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/sms',
    permissions: ['saas_view_sms', 'saas_manage_sms'],
  },
  {
    label: 'Profit & Cashflow',
    icon: <TrendingUp className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/finance',
    permissions: ['saas_view_finance', 'saas_manage_finance'],
  },
  {
    label: 'Mobile Apps',
    icon: <Smartphone className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/apps',
    permissions: ['saas_manage_apps'],
  },
  {
    label: 'WhatsApp NOC',
    icon: <MessageCircle className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/whatsapp',
    permissions: ['saas_manage_whatsapp'],
  },
  {
    label: 'Team & Roles',
    icon: <Shield className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/team',
    permissions: ['saas_manage_team'],
  },
  {
    label: 'Settings',
    icon: <SettingsIcon />,
    path: '/saas/settings',
    permissions: ['saas_manage_settings', 'saas_manage_vpn_hub'],
  },
];

export default function SaaSLayout() {
  const { hasAnyPermission } = usePermissions();
  const { isAuthenticated, user, refreshMe } = useAuthStore();

  useEffect(() => {
    if (isAuthenticated && user?.user_type === 'saas') {
      refreshMe();
    }
  }, [isAuthenticated, user?.user_type]);

  const visibleItems = useMemo(
    () =>
      allSidebarItems.filter(
        (item) => !item.permissions || hasAnyPermission(item.permissions),
      ),
    [hasAnyPermission],
  );

  return <AppLayout sidebarItems={visibleItems} userType="saas" />;
}
