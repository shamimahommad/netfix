import AppLayout, { SidebarItem } from './AppLayout';
import { Globe, MessageSquare, MessageCircle, Package, Smartphone, TrendingUp } from 'lucide-react';
import {
  DashboardIcon,
  UsersIcon,
  BillingIcon,
  SettingsIcon,
} from '../icons/Icons';

const sidebarItems: SidebarItem[] = [
  {
    label: 'Overview',
    icon: <DashboardIcon />,
    path: '/saas/dashboard',
  },
  {
    label: 'ISP Tenants',
    icon: <UsersIcon />,
    path: '/saas/tenants',
  },
  {
    label: 'Packages',
    icon: <Package className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/packages',
  },
  {
    label: 'Subscriptions',
    icon: <BillingIcon />,
    path: '/saas/billing',
  },
  {
    label: 'Global Gateway',
    icon: <Globe className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/global-gateway',
  },
  {
    label: 'Global SMS',
    icon: <MessageSquare className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/sms',
  },
  {
    label: 'Profit & Cashflow',
    icon: <TrendingUp className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/finance',
  },
  {
    label: 'Mobile Apps',
    icon: <Smartphone className="w-5 h-5 stroke-[1.8]" />,
    path: '/saas/apps',
  },
  {
    label: 'WhatsApp NOC',
    icon: <MessageCircle className="w-5 h-5 stroke-[1.8]" />,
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
