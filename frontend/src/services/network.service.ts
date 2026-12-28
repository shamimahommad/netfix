import { api } from '@/lib/api';
import {
  NetworkDevice,
  CreateNetworkDevicePayload,
  CreateNetworkDeviceResponse,
  CreateOltDevicePayload,
  NetworkDevicesResponse,
  UpdateNetworkDevicePayload,
  UpdateNetworkDeviceResponse,
  UpdateDeviceStatusPayload,
  UpdateDeviceStatusResponse,
  DeviceActionPayload,
  DeviceActionResponse,
  NetworkProtocol,
  ClientSyncProgress,
} from '@/types/network.types';

export interface TestDeviceConnectionPayload {
  testType: 'ping' | 'login';
  deviceType: 'router' | 'olt';
  deviceId?: string | number;
  vendor?: string;
  connectionMode?: 'direct' | 'vpn_tunnel';
  parentRouterId?: string;
  targetLanIp?: string;
  targetLanPort?: number;
  tenantId?: string;
  managementIp: string;
  managementPort?: number;
  webPort?: number;
  winboxPort?: number;
  useSsl?: boolean;
  apiType?: 'api' | 'api-ssl' | 'rest';
  apiUsername?: string;
  apiPassword?: string;
}

export interface WinboxAccessResponse {
  success: boolean;
  mode?: 'vpn_tunnel' | 'direct';
  connectAddress?: string;
  fallbackAddress?: string;
  host?: string;
  hubIp?: string;
  publicPort?: number;
  routerWinboxPort?: number;
  username?: string;
  password?: string;
  isOpen?: boolean;
  cachedFromDb?: boolean;
  routerReachable?: boolean;
  message?: string;
}

export interface TestDeviceConnectionResponse {
  success: boolean;
  status: 'online' | 'offline' | 'authenticated' | 'auth_failed' | 'error';
  message: string;
  latencyMs?: number | null;
  port?: number | null;
  data?: any;
  error?: string;
}

export const networkService = {
  async testDeviceConnection(payload: TestDeviceConnectionPayload): Promise<TestDeviceConnectionResponse> {
    const response = await api.post<TestDeviceConnectionResponse>('/network/devices/test-connection', payload);
    return response.data;
  },

  async createNetworkDevice(payload: CreateNetworkDevicePayload): Promise<CreateNetworkDeviceResponse> {
    const response = await api.post<CreateNetworkDeviceResponse>('/network/devices', payload);
    return response.data;
  },

  async getNetworkDevices(type?: 'mikrotik' | 'olt', tenantId?: string): Promise<NetworkDevicesResponse> {
    const params: Record<string, string> = {};
    if (type) params.type = type;
    if (tenantId) params.tenant_id = tenantId;
    const response = await api.get<NetworkDevicesResponse>('/network/devices', { params });
    return response.data;
  },

  async getNetworkDeviceById(deviceId: string): Promise<{ success: boolean; data: NetworkDevice }> {
    const response = await api.get<{ success: boolean; data: NetworkDevice }>(`/network/devices/${deviceId}`);
    return response.data;
  },

  async createOltDevice(payload: CreateOltDevicePayload): Promise<CreateNetworkDeviceResponse> {
    const response = await api.post<CreateNetworkDeviceResponse>('/network/devices/olt', payload);
    return response.data;
  },

  async updateNetworkDevice(deviceId: string, payload: UpdateNetworkDevicePayload): Promise<UpdateNetworkDeviceResponse> {
    const response = await api.put<UpdateNetworkDeviceResponse>(`/network/devices/${deviceId}`, payload);
    return response.data;
  },

  async updateDeviceStatus(deviceId: string, payload: UpdateDeviceStatusPayload): Promise<UpdateDeviceStatusResponse> {
    const response = await api.patch<UpdateDeviceStatusResponse>(`/network/devices/${deviceId}/status`, payload);
    return response.data;
  },

  async deleteNetworkDevice(deviceId: string): Promise<{ success: boolean; message: string }> {
    const response = await api.delete<{ success: boolean; message: string }>(`/network/devices/${deviceId}`);
    return response.data;
  },

  async executeDeviceAction(deviceId: string, payload: DeviceActionPayload): Promise<DeviceActionResponse> {
    const response = await api.post<DeviceActionResponse>(`/network/devices/${deviceId}/action`, payload);
    return response.data;
  },

  async getPingStatuses(): Promise<{ success: boolean; data: Array<{ deviceId: string; pingStatus: 'online' | 'auth_failed' | 'offline' | null; latencyMs: number | null; offlineSince?: string | null; lastCheckedAt: string | null }> }> {
    const response = await api.get('/network/devices/ping-status');
    return response.data;
  },

  async pingNow(deviceId: string): Promise<{ success: boolean; action_status: 'success' | 'failed' | 'timeout'; execution_time: number; error_message: string | null; data?: { status: 'online' | 'auth_failed' | 'offline'; latencyMs: number | null; offlineSince?: string | null } }> {
    const response = await api.post(`/network/devices/${deviceId}/ping-now`);
    return response.data;
  },

  async updatePingInterval(deviceId: string, customPingInterval: number | null): Promise<{ success: boolean; message: string }> {
    const response = await api.patch(`/network/devices/${deviceId}/ping-interval`, { customPingInterval });
    return response.data;
  },

  async getDeviceProfiles(
    deviceId: string,
    protocol: NetworkProtocol,
  ): Promise<{ success: boolean; data: Array<{ id: string; name: string }> }> {
    const response = await api.get(`/network/devices/${deviceId}/profiles`, { params: { protocol } });
    return response.data;
  },

  async getDevicesDropdown(type: string = 'router'): Promise<{
    success: boolean;
    data: Array<{ id: string; name: string; type?: string; vendor?: string; status?: string }>;
  }> {
    const response = await api.get('/network/devices/dropdown', {
      params: type ? { type } : undefined,
    });
    return response.data;
  },

  async getNextDeviceCode(tenantId?: string): Promise<{ deviceCode: string }> {
    const params: Record<string, string> = {};
    if (tenantId) params.tenant_id = tenantId;
    const response = await api.get<{ deviceCode: string }>('/network/devices/next-code', { params });
    return response.data;
  },

  async getOltStatus(deviceId: string, refresh = false): Promise<{ success: boolean; data: any }> {
    const response = await api.get<{ success: boolean; data: any }>(`/network/devices/${deviceId}/olt-status`, {
      params: refresh ? { refresh: 'true' } : undefined,
    });
    return response.data;
  },

  async getRouterDetails(deviceId: string): Promise<{
    success: boolean;
    status: 'online' | 'offline' | 'error';
    message?: string;
    target?: string;
    data?: {
      identity: string;
      model: string;
      version: string;
      uptime: string;
      cpu_load: number;
      cpu_cores: number;
      cpu_arch?: string;
      total_ram: string;
      free_ram: string;
      ram_usage_percent: number;
      total_hdd: string;
      free_hdd: string;
      hdd_usage_percent: number;
      active_pppoe_users: number;
    };
  }> {
    const response = await api.get(`/network/devices/${deviceId}/details`);
    return response.data;
  },

  async getOltOnus(deviceId: string, pon?: number): Promise<{ success: boolean; data: { total: number; onus: any[] } }> {
    const response = await api.get<{ success: boolean; data: { total: number; onus: any[] } }>(`/network/devices/${deviceId}/onus`, {
      params: pon ? { pon } : undefined,
    });
    return response.data;
  },

  async syncOlt(deviceId: string, tenantId?: string | number): Promise<{ success: boolean; message: string; data: any; status?: string; isBackground?: boolean }> {
    const response = await api.post<{ success: boolean; message: string; data: any; status?: string; isBackground?: boolean }>(
      `/network/devices/${deviceId}/sync-olt`,
      {},
      { timeout: 30000, params: tenantId ? { tenant_id: tenantId } : undefined }
    );
    return response.data;
  },

  async getSyncStatus(deviceId: string, tenantId?: string | number): Promise<{ success: boolean; data: any }> {
    const response = await api.get<{ success: boolean; data: any }>(
      `/network/devices/${deviceId}/sync-status`,
      { params: tenantId ? { tenant_id: tenantId } : undefined }
    );
    return response.data;
  },

  async getClientSyncStatus(deviceId: string): Promise<{ success: boolean; data: ClientSyncProgress }> {
    const response = await api.get<{ success: boolean; data: ClientSyncProgress }>(
      `/network/devices/${deviceId}/client-sync-status`
    );
    return response.data;
  },

  async deleteOltOnu(deviceId: string, onuRecordIdOrMac: string): Promise<{ success: boolean; message: string }> {
    const response = await api.delete<{ success: boolean; message: string }>(
      `/network/devices/${deviceId}/onus/${onuRecordIdOrMac}`
    );
    return response.data;
  },

  async pruneDeletedOnus(deviceId: string): Promise<{ success: boolean; message: string; data: any }> {
    const response = await api.post<{ success: boolean; message: string; data: any }>(
      `/network/devices/${deviceId}/prune-onus`,
      {},
      { timeout: 120000 }
    );
    return response.data;
  },

  async getPublicVpnMeta(): Promise<{
    success: boolean;
    data: {
      enabled: boolean;
      vpnPublicDomain: string;
      vpnSstpPort: number;
      vpnGatewayIp: string;
    };
  }> {
    const response = await api.get('/network/vpn-hub-meta');
    return response.data;
  },

  async getVpnScript(deviceId: string): Promise<{
    success: boolean;
    data: {
      deviceId: string;
      deviceName: string;
      vpnIp: string;
      vpnUsername: string;
      apiPort?: number;
      apiUsername?: string;
      vpnPublicDomain: string;
      vpnSstpPort: number;
      vpnGatewayIp: string;
      hubEnabled: boolean;
      script: string;
      tunnel: {
        success: boolean;
        connected: boolean;
        message?: string;
        data?: {
          address?: string;
          callerId?: string;
          uptime?: string;
          encoding?: string;
          service?: string;
        };
      };
    };
  }> {
    const response = await api.get(`/network/devices/${deviceId}/vpn-script`);
    return response.data;
  },

  async winboxAccess(
    deviceId: string | number,
    action: 'open' | 'sync' | 'close' = 'open',
    tenantId?: string | number
  ): Promise<WinboxAccessResponse> {
    const response = await api.post<WinboxAccessResponse>(
      `/network/devices/${deviceId}/winbox-access`,
      { action },
      tenantId ? { params: { tenant_id: tenantId } } : undefined
    );
    return response.data;
  },

  async syncVpnTunnel(deviceId: string): Promise<{
    success: boolean;
    message: string;
    tunnel?: {
      success: boolean;
      connected: boolean;
      message?: string;
      data?: any;
    };
  }> {
    const response = await api.post(`/network/devices/${deviceId}/vpn-sync`);
    return response.data;
  },

  async getVpnTunnelStatus(deviceId: string): Promise<{
    success: boolean;
    connected: boolean;
    message?: string;
    data?: {
      address?: string;
      callerId?: string;
      uptime?: string;
      encoding?: string;
      service?: string;
    };
  }> {
    const response = await api.get(`/network/devices/${deviceId}/vpn-status`);
    return response.data;
  },

  async syncOltRouterNat(deviceId: string): Promise<{
    success: boolean;
    message: string;
    data?: {
      provisioned?: boolean;
      forwardedIp?: string;
      forwardedPort?: number;
      message?: string;
    };
  }> {
    const response = await api.post(`/network/devices/${deviceId}/olt-nat-sync`);
    return response.data;
  },

  async getTamperAlerts(): Promise<{
    success: boolean;
    total: number;
    data: Array<{
      id: number;
      customer_id: number;
      customer_code: string | null;
      customer_name: string | null;
      phone: string | null;
      pppoe_username: string;
      router_name: string | null;
      expected_state: string;
      found_profile: string | null;
      action_taken: string;
      detected_count: number;
      first_detected_at: string;
      last_detected_at: string;
    }>;
  }> {
    const response = await api.get('/network/tamper-alerts');
    return response.data;
  },

  async resolveTamperAlert(id: number): Promise<{ success: boolean; message: string }> {
    const response = await api.post(`/network/tamper-alerts/${id}/resolve`);
    return response.data;
  },

  async resolveAllTamperAlerts(): Promise<{ success: boolean; resolvedCount?: number; message: string }> {
    const response = await api.post('/network/tamper-alerts/resolve-all');
    return response.data;
  },
};
