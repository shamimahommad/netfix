import AppLayout, { SidebarItem } from './AppLayout';
import { MessageSquare, Package, Smartphone } from 'lucide-react';
import {
  DashboardIcon,
  UsersIcon,
  BillingIcon,
  SettingsIcon,
} from '../icons/Icons';

const sidebarItems: SidebarItem[] = [
  {
    label: 'Dashboard',
    icon: <DashboardIcon />,
    path: '/saas/dashboard',
  },
  {
    label: 'Tenants',
    icon: <UsersIcon />,
    path: '/saas/tenants',
  },
  {
    label: 'Packages',
    icon: <Package className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/packages',
  },
  {
    label: 'Billing',
    icon: <BillingIcon />,
    path: '/saas/billing',
  },
  {
    label: 'Apps',
    icon: <Smartphone className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/apps',
  },
  {
    label: 'WhatsApp NOC',
    icon: <MessageSquare className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/whatsapp',
  },
  {
    label: 'Settings',
    icon: <SettingsIcon />,
    path: '/saas/settings',
  },
];

export default function SaaSLayout() {
  return <AppLayout sidebarItems={sidebarItems} userType="saas" />;
}
