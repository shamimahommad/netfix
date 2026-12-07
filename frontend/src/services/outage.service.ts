import api from '@/lib/api';

export interface OutageAreaOption {
  id: string;
  name: string;
}

export interface OutageSubAreaOption {
  id: string;
  areaId: string;
  name: string;
}

export interface OutageDeviceOption {
  id: string;
  name: string;
  deviceType: string;
  status: string;
}

export interface OutageChannelStatus {
  smsEnabled: boolean;
  smsBalance: number;
  smsMode: string;
  whatsappEnabled: boolean;
  whatsappMode: string;
  whatsappSentToday: number;
  whatsappDailyLimit: number;
}

export interface OutageBroadcastItem {
  id: number;
  title: string;
  message: string;
  severity: 'outage' | 'maintenance' | 'info' | string;
  targetScope: 'area' | 'sub_area' | 'router' | 'all' | string;
  targetLabel: string;
  showBanner: boolean;
  isActive: boolean;
  etaRestoreAt: string | null;
  resolvedAt: string | null;
  expiresAt: string | null;
  recipientsCount: number;
  smsSentCount: number;
  waQueuedCount: number;
  readCount: number;
  senderName: string;
  createdAt: string;
}

export interface OutageOverviewData {
  areas: OutageAreaOption[];
  subAreas: OutageSubAreaOption[];
  devices: OutageDeviceOption[];
  channels: OutageChannelStatus;
  broadcasts: OutageBroadcastItem[];
}

export interface CreateOutagePayload {
  title: string;
  message: string;
  severity: 'outage' | 'maintenance';
  targetScope: 'area' | 'sub_area' | 'router' | 'all';
  targetAreaId?: string;
  targetSubAreaId?: string;
  targetDeviceId?: string;
  etaRestoreAt?: string;
  durationHours?: number;
  sendPortalBanner: boolean;
  sendSms: boolean;
  sendWhatsapp: boolean;
}

export const outageService = {
  async getOverview(): Promise<OutageOverviewData> {
    const res = await api.get<{ success: boolean; data: OutageOverviewData }>('/outage-broadcasts');
    return res.data.data;
  },

  async previewCount(params: {
    scope: 'area' | 'sub_area' | 'router' | 'all';
    areaId?: string;
    subAreaId?: string;
    deviceId?: string;
  }): Promise<{ totalCustomers: number; validPhoneCount: number }> {
    const res = await api.get<{ success: boolean; data: { totalCustomers: number; validPhoneCount: number } }>(
      '/outage-broadcasts/preview-count',
      { params }
    );
    return res.data.data;
  },

  async createBroadcast(payload: CreateOutagePayload): Promise<{
    success: boolean;
    id: number;
    message: string;
    summary: {
      targetLabel: string;
      recipientsCount: number;
      portalBannerActive: boolean;
      smsSent: number;
      smsFailed: number;
      smsNote: string | null;
      waQueued: number;
      waSkipped: number;
      waNote: string | null;
    };
  }> {
    const res = await api.post('/outage-broadcasts', payload);
    return res.data;
  },

  async resolveBroadcast(
    id: number,
    payload: {
      sendRestoredNotice?: boolean;
      restoredMessage?: string;
      notifySms?: boolean;
      notifyWhatsapp?: boolean;
    } = {}
  ): Promise<{ success: boolean; message: string; smsSent?: number; waQueued?: number }> {
    const res = await api.post(`/outage-broadcasts/${id}/resolve`, payload);
    return res.data;
  },

  async deleteBroadcast(id: number): Promise<{ success: boolean; message: string }> {
    const res = await api.delete(`/outage-broadcasts/${id}`);
    return res.data;
  },
};
