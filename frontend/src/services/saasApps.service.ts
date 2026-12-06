import api from '@/lib/api';

export type AppKey = 'customer_app' | 'isp_app' | 'merchant_app' | 'sms_app';
export type AppLifecycleStatus = 'active' | 'future' | 'beta' | 'disabled';

export interface MobileAppSettingsDto {
  telemetryEnabled: boolean;
  activeWindowMinutes: number;
  staleDeviceDays: number;
  checkIntervalMinutes: number;
  defaultDownloadBaseUrl: string;
  globalNotice: string;
}

export interface MobileAppVersionStatDto {
  versionName: string;
  versionCode: number;
  deviceCount: number;
  userCount: number;
  lastSeenAt: string | null;
  sharePercent: number;
  status: 'latest' | 'outdated' | 'blocked';
}

export interface MobileAppStatsDto {
  totalDevices: number;
  activeUsers: number;
  onlineNow: number;
  active24h: number;
  active7d: number;
  active30d: number;
  outdatedDevices: number;
  forceBlockedDevices: number;
}

export interface MobileAppConfigDto {
  appKey: AppKey;
  appName: string;
  packageId: string;
  description: string;
  lifecycleStatus: AppLifecycleStatus;
  latestVersionName: string;
  latestVersionCode: number;
  minSupportedVersionCode: number;
  forceUpdate: boolean;
  downloadUrl: string;
  updateTitle: string;
  updateMessage: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  updatedAt: string;
  stats: MobileAppStatsDto;
  versions: MobileAppVersionStatDto[];
}

export interface MobileAppDeviceDto {
  id: number;
  deviceKey: string;
  tenantId: string | null;
  tenantName: string | null;
  userId: string | null;
  userType: string | null;
  userDisplay: string;
  versionName: string;
  versionCode: number;
  platform: string;
  deviceModel: string;
  osVersion: string;
  isOnline: boolean;
  updateStatus: 'up_to_date' | 'outdated' | 'force_required';
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface SaaSAppsOverviewResponse {
  success: boolean;
  data: {
    settings: MobileAppSettingsDto;
    apps: MobileAppConfigDto[];
  };
}

export const saasAppsService = {
  async getOverview(): Promise<SaaSAppsOverviewResponse['data']> {
    const res = await api.get<SaaSAppsOverviewResponse>('/saas/apps');
    return res.data.data;
  },

  async updateSettings(payload: MobileAppSettingsDto): Promise<MobileAppSettingsDto> {
    const res = await api.put<{ success: boolean; data: MobileAppSettingsDto }>('/saas/apps/settings', payload);
    return res.data.data;
  },

  async updateApp(
    appKey: AppKey,
    payload: {
      lifecycleStatus: AppLifecycleStatus;
      latestVersionName: string;
      latestVersionCode: number;
      minSupportedVersionCode: number;
      forceUpdate: boolean;
      downloadUrl: string;
      updateTitle: string;
      updateMessage: string;
      maintenanceMode: boolean;
      maintenanceMessage: string;
    },
  ): Promise<void> {
    await api.put(`/saas/apps/${appKey}`, payload);
  },

  async getDevices(
    appKey: AppKey,
    params?: { search?: string; filter?: 'all' | 'online' | 'outdated'; page?: number; limit?: number },
  ): Promise<{ data: MobileAppDeviceDto[]; meta: { total: number; page: number; limit: number } }> {
    const res = await api.get<{
      success: boolean;
      data: MobileAppDeviceDto[];
      meta: { total: number; page: number; limit: number };
    }>(`/saas/apps/${appKey}/devices`, { params });
    return { data: res.data.data ?? [], meta: res.data.meta ?? { total: 0, page: 1, limit: 50 } };
  },

  async pruneStaleDevices(): Promise<{ removed: number }> {
    const res = await api.post<{ success: boolean; removed: number }>('/saas/apps/prune-stale');
    return { removed: res.data.removed ?? 0 };
  },
};
