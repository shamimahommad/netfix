import api from '@/lib/api';

export interface HotspotVoucher {
  id: string;
  batchCode: string;
  voucherCode: string;
  pin: string;
  deviceId: string | null;
  routerName: string;
  packageId: string | null;
  packageName: string;
  mikrotikProfile: string;
  downloadMbps: number | null;
  uploadMbps: number | null;
  price: number;
  validityDays: number;
  validityHours: number;
  dataLimitMb: number;
  status: 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'DISABLED';
  firstLoginAt: string | null;
  expiresAt: string | null;
  customerPhone: string | null;
  macAddress: string | null;
  currentIp: string | null;
  downloadBytes: number;
  uploadBytes: number;
  uptimeSeconds: number;
  creatorName: string;
  paymentMethod: string | null;
  createdAt: string;
}

export interface HotspotBatch {
  batch_code: string;
  count: number;
  created_at: string;
  package_name: string;
  router_name: string;
}

export interface HotspotRouter {
  id: string;
  name: string;
  ip?: string;
  status: string;
}

export interface HotspotPackage {
  id: string;
  name: string;
  deviceId: string | null;
  price: number;
  downloadMbps: number;
  uploadMbps: number;
  validityDays: number;
  validityHours: number;
  dataVolumeType: 'unlimited' | 'gb';
  dataVolumeGb: number | null;
}

export interface HotspotListResponse {
  success: boolean;
  vouchers: HotspotVoucher[];
  summary: {
    total: number;
    unused: number;
    active: number;
    expired: number;
    disabled: number;
    soldRevenue: number;
  };
  batches: HotspotBatch[];
  routers: HotspotRouter[];
  packages: HotspotPackage[];
  walletBalance: number | null;
  isReseller: boolean;
  branding: {
    tenantName: string;
    supportPhone: string;
    logoUrl: string;
    logoDarkUrl?: string | null;
    logoInvoiceUrl?: string | null;
    logoHotspotUrl?: string | null;
    portalBaseUrl: string;
  };
}

export interface HotspotLogItem {
  id: string;
  time: string;
  topics: string;
  eventType: 'login' | 'logout' | 'failed' | 'info';
  deviceId: string;
  routerName: string;
  username: string | null;
  customerName: string | null;
  packageName: string | null;
  batchCode: string | null;
  ipAddress: string | null;
  macAddress: string | null;
  message: string;
}

export interface HotspotLogsResponse {
  success: boolean;
  items: HotspotLogItem[];
  routers: HotspotRouter[];
  unreachableRouters: string[];
}

export interface HotspotSessionItem {
  deviceId: string;
  routerName: string;
  username: string;
  customerId: string | null;
  voucherId?: string | null;
  customerName: string;
  packageName: string;
  batchCode: string | null;
  status?: string;
  ipAddress?: string;
  macAddress: string;
  uptime: string;
  downloadBytes: number;
  uploadBytes: number;
  expiresAt: string | null;
  isOnline: boolean;
}

export interface HotspotPortalPackage {
  id: string;
  name: string;
  price: number;
  downloadMbps: number;
  uploadMbps: number;
  validityDays: number;
  validityHours: number;
  dataVolumeType: 'unlimited' | 'gb';
  dataVolumeGb: number | null;
  color: string;
}

export interface HotspotPortalPaymentMethod {
  gateway: string;
  type: 'gateway' | 'send_money';
  label: string;
  number?: string;
}

export interface HotspotPortalData {
  success: boolean;
  branding: {
    tenantId: string;
    tenantName: string;
    supportPhone: string;
    logoUrl: string;
    logoDarkUrl?: string | null;
    logoHotspotUrl?: string | null;
    logoInvoiceUrl?: string | null;
    routerName: string;
  };
  packages: HotspotPortalPackage[];
  paymentMethods: HotspotPortalPaymentMethod[];
}

export interface HotspotSetupPackageItem {
  id: string;
  name: string;
  mikrotikProfileName: string;
  deviceId: string;
  price: number;
  downloadMbps: number;
  uploadMbps: number;
  validityDays: number;
  validityHours: number;
  dataVolumeType: 'unlimited' | 'gb';
  dataVolumeGb: number | null;
  sharedUsers: number;
  color: string;
  status: string;
  syncedOnRouter: boolean;
}

export interface HotspotRouterSetupResponse {
  success: boolean;
  router: {
    id: string;
    name: string;
    ip: string;
    status: string;
  };
  state: {
    routerConnected: boolean;
    rosVersion: string | null;
    isRos7: boolean;
    boardName: string | null;
    interfaces: Array<{ name: string; type: string; running: boolean; disabled: boolean; mac: string }>;
    addresses: Array<{ address: string; network: string; interface: string; disabled: boolean }>;
    pools: Array<{ name: string; ranges: string }>;
    dhcpServers: Array<{ name: string; interface: string; addressPool: string; disabled: boolean }>;
    hotspotServers: Array<{
      id: string;
      name: string;
      interface: string;
      addressPool: string;
      profile: string;
      addressesPerMac: string;
      idleTimeout: string;
      disabled: boolean;
    }>;
    hotspotProfiles: Array<{
      name: string;
      hotspotAddress: string;
      dnsName: string;
      htmlDirectory: string;
      loginBy: string;
    }>;
    routerUserProfiles: string[];
    occupiedSubnets: Array<{
      source: 'address' | 'pool' | 'dhcp';
      label: string;
      rangeText: string;
      interfaceName: string | null;
      poolName: string | null;
      start: number;
      end: number;
    }>;
    suggestedSubnet: {
      gatewayCidr: string;
      networkCidr: string;
      poolRange: string;
      poolName: string;
    };
    portalUrl: string;
    loginHtml: string;
    loginHtmlPresent?: boolean;
    loginHtmlConnected?: boolean;
    loginHtmlPath?: string | null;
    blockRouterSharing?: boolean;
    message: string;
  };
  packages: HotspotSetupPackageItem[];
}

export const hotspotService = {
  listVouchers: async (params?: {
    search?: string;
    status?: string;
    batchCode?: string;
    deviceId?: string;
    packageId?: string;
    limit?: number;
    sync?: boolean;
    configuredOnly?: boolean;
  }) => {
    const q: Record<string, string | number> = {};
    if (params?.search) q.search = params.search;
    if (params?.status) q.status = params.status;
    if (params?.batchCode) q.batchCode = params.batchCode;
    if (params?.deviceId) q.deviceId = params.deviceId;
    if (params?.packageId) q.packageId = params.packageId;
    if (params?.limit) q.limit = params.limit;
    if (params?.sync) q.sync = '1';
    if (params?.configuredOnly) q.configuredOnly = '1';
    const res = await api.get<HotspotListResponse>('/hotspot/vouchers', { params: q });
    return res.data;
  },

  generateBatch: async (payload: {
    deviceId: string;
    packageId: string;
    quantity: number;
    prefix?: string;
    codeLength?: number;
    price?: number;
    validityDays?: number;
    validityHours?: number;
    dataLimitMb?: number;
    notes?: string;
    pushToRouter?: boolean;
  }) => {
    const res = await api.post('/hotspot/vouchers/generate', payload);
    return res.data;
  },

  toggleVoucher: async (id: string) => {
    const res = await api.post(`/hotspot/vouchers/${id}/toggle`);
    return res.data;
  },

  deleteVoucher: async (id: string) => {
    const res = await api.delete(`/hotspot/vouchers/${id}`);
    return res.data;
  },

  listSessions: async (mode: 'online' | 'offline', deviceId?: string) => {
    const res = await api.get<{
      success: boolean;
      mode: 'online' | 'offline';
      items: HotspotSessionItem[];
      routers: HotspotRouter[];
      unreachableRouters: string[];
    }>('/hotspot/sessions', {
      params: { mode, ...(deviceId && deviceId !== 'all' ? { deviceId } : {}) },
    });
    return res.data;
  },

  listLogs: async (deviceId?: string) => {
    const res = await api.get<HotspotLogsResponse>('/hotspot/logs', {
      params: deviceId && deviceId !== 'all' ? { deviceId } : {},
    });
    return res.data;
  },

  disconnectSession: async (deviceId: string, username: string) => {
    const res = await api.post('/hotspot/sessions/disconnect', { deviceId, username });
    return res.data;
  },

  importFromRouter: async (deviceId: string) => {
    const res = await api.post('/hotspot/import-router', { deviceId });
    return res.data;
  },

  setupCaptivePortal: async (deviceId: string) => {
    const res = await api.post<{
      success: boolean;
      routerConnected: boolean;
      portalUrl: string;
      loginHtml: string;
      pushedLoginHtml?: boolean;
      addedWalledGarden?: string[];
      message: string;
    }>(`/hotspot/portal-setup/${deviceId}`);
    return res.data;
  },

  getRouterSetup: async (deviceId: string) => {
    const res = await api.get<HotspotRouterSetupResponse>(`/hotspot/router-setup/${deviceId}`);
    return res.data;
  },

  applyRouterSetup: async (
    deviceId: string,
    payload: {
      interfaceName: string;
      gatewayCidr: string;
      poolName: string;
      poolRange?: string;
      serverName: string;
      profileName?: string;
      dnsName?: string;
      dnsServers?: string;
      addressesPerMac?: number;
      idleTimeout?: string;
      keepaliveTimeout?: string;
      cookieLifetime?: string;
      createDhcp?: boolean;
      enableMasquerade?: boolean;
      setupPortal?: boolean;
      blockRouterSharing?: boolean;
    }
  ) => {
    const res = await api.post<{
      success: boolean;
      routerConnected: boolean;
      portalUrl: string;
      pushedLoginHtml?: boolean;
      loginHtml: string;
      steps: string[];
      message: string;
    }>(`/hotspot/router-setup/${deviceId}`, payload);
    return res.data;
  },

  saveHotspotPackage: async (payload: {
    id?: string;
    deviceId: string;
    name: string;
    mikrotikProfileName?: string;
    price: number;
    downloadMbps: number;
    uploadMbps: number;
    validityDays: number;
    validityHours: number;
    dataVolumeType: 'unlimited' | 'gb';
    dataVolumeGb?: number | null;
    sharedUsers: number;
    color?: string;
    syncToRouter?: boolean;
  }) => {
    const res = await api.post<{
      success: boolean;
      packageId: string;
      routerSynced: boolean;
      syncError?: string | null;
      message: string;
    }>('/hotspot/packages', payload);
    return res.data;
  },

  saveHotspotPackagesBatch: async (
    deviceId: string,
    packages: Array<{
      id?: string;
      name: string;
      mikrotikProfileName?: string;
      price: number;
      downloadMbps: number;
      uploadMbps: number;
      validityDays: number;
      validityHours: number;
      dataVolumeType: 'unlimited' | 'gb';
      dataVolumeGb?: number | null;
      sharedUsers: number;
      color?: string;
    }>
  ) => {
    const res = await api.post<{
      success: boolean;
      totalCount: number;
      syncedCount: number;
      routerSynced: boolean;
      syncError?: string | null;
      message: string;
    }>('/hotspot/packages', {
      deviceId,
      syncToRouter: true,
      packages,
    });
    return res.data;
  },

  syncHotspotPackage: async (packageId: string, deviceId: string) => {
    const res = await api.post<{ success: boolean; profileName: string; message: string }>(
      `/hotspot/packages/${packageId}/sync-router`,
      { deviceId }
    );
    return res.data;
  },

  // Public Captive Portal APIs
  getPublicPortal: async (tenantId: string, deviceId: string) => {
    const res = await api.get<HotspotPortalData>(`/public/hotspot/portal/${tenantId}/${deviceId}`);
    return res.data;
  },

  verifyPortalLogin: async (payload: {
    tenantId: string;
    deviceId: string;
    code: string;
    mac?: string;
  }) => {
    const res = await api.post<{
      success: boolean;
      username: string;
      password: string;
      expiresAt: string | null;
    }>('/public/hotspot/verify-login', payload);
    return res.data;
  },

  initiatePortalPurchase: async (payload: {
    tenantId: string;
    deviceId: string;
    packageId: string;
    phone: string;
    gateway: string;
    mac?: string;
    linkLogin?: string;
    linkOrig?: string;
  }) => {
    const res = await api.post('/public/hotspot/initiate-purchase', payload);
    return res.data;
  },

  getPortalOrderStatus: async (tenantId: string, orderRef: string, orderToken: string) => {
    const res = await api.get<{
      success: boolean;
      status: 'pending' | 'paid' | 'failed' | 'expired';
      voucherCode: string | null;
      password: string | null;
      expiresAt: string | null;
      amount: number;
    }>('/public/hotspot/order-status', {
      params: { tenantId, orderRef, orderToken },
    });
    return res.data;
  },

  checkPortalUsage: async (tenantId: string, deviceId: string, code: string) => {
    const res = await api.get<{
      success: boolean;
      usage: {
        username: string;
        packageName: string;
        status: string;
        isOnline: boolean;
        validityDays: number;
        validityHours: number;
        expiresAt: string | null;
        remainingSeconds: number | null;
        uptimeSeconds: number;
        downloadBytes: number;
        uploadBytes: number;
        totalBytes: number;
        dataLimitMb: number;
      };
    }>('/public/hotspot/usage', {
      params: { tenantId, deviceId, code },
    });
    return res.data;
  },
};
