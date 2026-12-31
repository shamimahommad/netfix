import api from '@/lib/api';

export interface TenantAppItem {
  appKey: 'customer_app' | 'merchant_app' | 'isp_app';
  appName: string;
  description: string;
  lifecycleStatus: 'active' | 'future' | 'beta' | 'disabled';
  latestVersionName: string;
  latestVersionCode: number;
  isPublic: boolean;
  apkAvailable: boolean;
  downloadPath: string;
  stats: {
    totalDevices: number;
    activeUsers: number;
    active24h: number;
  };
}

export interface TenantNotificationItem {
  id: number;
  title: string;
  message: string;
  noticeType: 'info' | 'billing' | 'maintenance' | 'offer';
  targetScope: 'all' | 'active' | 'expired' | 'area' | 'customer';
  targetAreaName: string | null;
  targetCustomerName: string | null;
  readCount: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface ServiceAreaOption {
  id: number | string;
  name: string;
}

export type MfsProviderKey = 'bkash' | 'nagad' | 'rocket' | 'upay';
export type MfsChannelType = 'send_money' | 'merchant_payment';

export interface MfsPortalWalletConfig {
  number: string;
  channel: MfsChannelType;
}

export interface MfsPortalConfig {
  enabled: boolean;
  allowPhoneMatch: boolean;
  wallets: Record<MfsProviderKey, MfsPortalWalletConfig>;
}

export const tenantAppsService = {
  async getOverview(): Promise<{
    apps: TenantAppItem[];
    notifications: TenantNotificationItem[];
    areas: ServiceAreaOption[];
    mfsPortalConfig?: MfsPortalConfig;
  }> {
    const res = await api.get<{
      success: boolean;
      data: {
        apps: TenantAppItem[];
        notifications: TenantNotificationItem[];
        areas: ServiceAreaOption[];
        mfsPortalConfig?: MfsPortalConfig;
      };
    }>('/tenant/apps');
    return res.data.data;
  },

  async saveMfsSettings(payload: MfsPortalConfig): Promise<MfsPortalConfig> {
    const res = await api.post<{ success: boolean; data: MfsPortalConfig }>('/tenant/apps/mfs-settings', payload);
    return res.data.data;
  },

  async sendNotification(payload: {
    title: string;
    message: string;
    noticeType: 'info' | 'billing' | 'maintenance' | 'offer';
    targetScope: 'all' | 'active' | 'expired' | 'area' | 'customer';
    targetAreaId?: string | number | null;
    targetCustomerId?: string | number | null;
    expiresInDays?: number | null;
  }): Promise<void> {
    await api.post('/tenant/apps/notifications', payload);
  },

  async deleteNotification(id: number): Promise<void> {
    await api.delete(`/tenant/apps/notifications/${id}`);
  },
};
