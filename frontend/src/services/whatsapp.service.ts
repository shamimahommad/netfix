import api from '@/lib/api';

export interface SaasWhatsappConfig {
  isEnabled: boolean;
  gatewayDriver: 'standard' | 'extended';
  usingBuiltInGateway?: boolean;
  gatewayConfigured: boolean;
  gatewayUrl: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  masterSessionName: string;
  masterStatus: 'disconnected' | 'pending_qr' | 'connected';
  masterPhone: string | null;
  deviceAlertsEnabled: boolean;
  debounceFailures: number;
  alertCooldownMinutes: number;
  sendRecoveryAlert: boolean;
  antiBanMinDelaySec: number;
  antiBanMaxDelaySec: number;
  defaultDailyLimit: number;
}

export interface SaasTenantWhatsappGroupRow {
  tenantId: string;
  tenantName: string;
  companyCode: string;
  status: string;
  groupId: string;
  groupName: string;
  alertsEnabled: boolean;
  notifyRouterDown: boolean;
  notifyOltDown: boolean;
  notifyRecovery: boolean;
  tenantWaMode: 'disabled' | 'qr_own' | 'cloud_api';
  tenantQrStatus: 'disconnected' | 'pending_qr' | 'connected';
  tenantSentToday: number;
}

export interface WhatsappLogRow {
  id: number;
  tenantName?: string;
  recipient: string;
  recipientName?: string | null;
  messageType: string;
  messageBody: string;
  status: 'queued' | 'processing' | 'sent' | 'failed' | 'skipped';
  errorReason: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface TenantWhatsappConfig {
  deliveryMode: 'disabled' | 'qr_own' | 'cloud_api';
  qrServiceReady: boolean;
  qrStatus: 'disconnected' | 'pending_qr' | 'connected';
  qrPhone: string | null;
  cloudPhoneNumberId: string;
  cloudBusinessAccountId: string;
  hasCloudToken: boolean;
  cloudTokenHint: string;
  autoNotifyBillingReminder: boolean;
  autoNotifyPaymentReceipt: boolean;
  autoNotifyExpiryCutoff: boolean;
  dailyLimit: number;
  sentToday: number;
  tplBillingReminder: string;
  tplPaymentReceipt: string;
  tplExpiryCutoff: string;
}

export const whatsappService = {
  // ---------------- SaaS Admin Endpoints ----------------
  async getSaasOverview(): Promise<{
    config: SaasWhatsappConfig;
    tenants: SaasTenantWhatsappGroupRow[];
    logs: WhatsappLogRow[];
  }> {
    const res = await api.get('/saas/whatsapp');
    return res.data.data;
  },

  async saveSaasConfig(payload: {
    isEnabled: boolean;
    gatewayDriver: 'standard' | 'extended';
    gatewayUrl: string;
    gatewayApiKey?: string;
    clearApiKey?: boolean;
    deviceAlertsEnabled: boolean;
    debounceFailures: number;
    alertCooldownMinutes: number;
    sendRecoveryAlert: boolean;
    antiBanMinDelaySec: number;
    antiBanMaxDelaySec: number;
    defaultDailyLimit: number;
  }): Promise<void> {
    await api.put('/saas/whatsapp/config', payload);
  },

  async connectMaster(): Promise<{
    success: boolean;
    status: 'disconnected' | 'pending_qr' | 'connected';
    phone?: string | null;
    qrDataUri?: string | null;
    message?: string;
  }> {
    const res = await api.post('/saas/whatsapp/master/connect');
    return res.data;
  },

  async disconnectMaster(): Promise<void> {
    await api.post('/saas/whatsapp/master/disconnect');
  },

  async fetchMasterGroups(): Promise<Array<{ groupId: string; groupName: string }>> {
    const res = await api.get('/saas/whatsapp/master/groups');
    return res.data.data || [];
  },

  async saveTenantGroup(
    tenantId: string,
    payload: {
      groupId: string;
      groupName: string;
      alertsEnabled: boolean;
      notifyRouterDown: boolean;
      notifyOltDown: boolean;
      notifyRecovery: boolean;
    },
  ): Promise<void> {
    await api.put(`/saas/whatsapp/tenants/${tenantId}/group`, payload);
  },

  async testTenantGroup(tenantId: string): Promise<{ success: boolean; message: string }> {
    const res = await api.post(`/saas/whatsapp/tenants/${tenantId}/test`);
    return res.data;
  },

  // ---------------- ISP Admin Tenant Endpoints ----------------
  async getTenantOverview(): Promise<{
    config: TenantWhatsappConfig;
    logs: WhatsappLogRow[];
  }> {
    const res = await api.get('/tenant/whatsapp');
    return res.data.data;
  },

  async saveTenantConfig(payload: {
    deliveryMode: 'disabled' | 'qr_own' | 'cloud_api';
    cloudPhoneNumberId: string;
    cloudBusinessAccountId: string;
    cloudAccessToken?: string;
    clearCloudToken?: boolean;
    autoNotifyBillingReminder: boolean;
    autoNotifyPaymentReceipt: boolean;
    autoNotifyExpiryCutoff: boolean;
    tplBillingReminder: string;
    tplPaymentReceipt: string;
    tplExpiryCutoff: string;
  }): Promise<void> {
    await api.put('/tenant/whatsapp/config', payload);
  },

  async connectTenantQr(): Promise<{
    success: boolean;
    status: 'disconnected' | 'pending_qr' | 'connected';
    phone?: string | null;
    qrDataUri?: string | null;
    message?: string;
  }> {
    const res = await api.post('/tenant/whatsapp/qr/connect');
    return res.data;
  },

  async getTenantQrStatus(): Promise<{
    status: 'disconnected' | 'pending_qr' | 'connected';
    phone?: string | null;
  }> {
    const res = await api.get('/tenant/whatsapp/qr/status');
    return res.data;
  },

  async disconnectTenantQr(): Promise<void> {
    await api.post('/tenant/whatsapp/qr/disconnect');
  },

  async sendTenantMessage(payload: {
    customerId?: string;
    phone?: string;
    recipientName?: string;
    message: string;
    immediate?: boolean;
  }): Promise<{ success: boolean; message: string }> {
    const res = await api.post('/tenant/whatsapp/send', payload);
    return res.data;
  },
};
