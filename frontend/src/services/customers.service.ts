import api from '@/lib/api';
import {
  CustomersResponse,
  CustomersFilters,
  CustomerDetailResponse,
  CustomerServicesResponse,
  CustomerNetworkAccountsResponse,
  CustomerBillingSummaryResponse,
  CustomerStatusHistoryResponse,
  CreateCustomerPayload,
  CreateCustomerResponse,
} from '@/types/customer.types';
import { CreateClientPayload, CreateClientResponse } from '@/types/client-onboarding.types';

export interface ResellerWiseReportRow {
  resellerId: string | null;
  resellerName: string;
  total: number;
  active: number;
  expired: number;
  left: number;
  pending: number;
  pppoe: number;
  hotspot: number;
  free: number;
  vip: number;
}

export interface AreaWiseReportRow {
  areaName: string;
  total: number;
  active: number;
  expired: number;
  left: number;
  pending: number;
  pppoe: number;
  hotspot: number;
  free: number;
  vip: number;
}

export interface ServerWiseResellerRow {
  resellerId: string | number | null;
  resellerName: string;
  total: number;
  active: number;
  online: number;
  offline: number;
  expired: number;
  left?: number;
}

export interface ServerWiseReportRow {
  serverId: string | null;
  serverName: string;
  serverIp?: string | null;
  deviceStatus?: string;
  total: number;
  active: number;
  online?: number;
  offline?: number;
  expired: number;
  left: number;
  pending: number;
  pppoe: number;
  hotspot: number;
  free: number;
  vip: number;
  resellers?: ServerWiseResellerRow[];
}

export const customersService = {
  async getCustomers(
    filters: CustomersFilters & { type?: string } = {},
    signal?: AbortSignal,
  ): Promise<CustomersResponse> {
    const params = new URLSearchParams();
    
    if (filters.status) {
      params.append('status', filters.status);
    }
    if (filters.search) {
      params.append('search', filters.search);
    }
    if (filters.ownerId) {
      params.append('ownerId', filters.ownerId);
    }
    if (filters.area) {
      params.append('area', filters.area);
    }
    if (filters.serverId) {
      params.append('serverId', filters.serverId);
    }
    if (filters.page) {
      params.append('page', filters.page.toString());
    }
    if (filters.limit) {
      params.append('limit', filters.limit.toString());
    }
    if (filters.type) {
      params.append('type', filters.type);
    }

    const queryString = params.toString();
    const url = `/customers${queryString ? `?${queryString}` : ''}`;
    
    const response = await api.get<CustomersResponse>(url, { signal });
    return response.data;
  },

  async syncOnlineSessions(routerId?: string): Promise<{ success: boolean; message: string; data?: any }> {
    const response = await api.post('/customers/sync-online', {}, { params: routerId ? { router_id: routerId } : {} });
    return response.data;
  },

  async getCustomerDetail(customerId: string, options?: { skipLiveCheck?: boolean }): Promise<CustomerDetailResponse> {
    const response = await api.get<CustomerDetailResponse>(`/customers/${customerId}`, {
      params: options?.skipLiveCheck ? { skip_live_check: 1 } : undefined,
    });
    return response.data;
  },

  async getCustomerServices(customerId: string): Promise<CustomerServicesResponse> {
    const response = await api.get<CustomerServicesResponse>(`/customers/${customerId}/services`);
    return response.data;
  },

  async getCustomerNetworkAccounts(customerId: string): Promise<CustomerNetworkAccountsResponse> {
    const response = await api.get<CustomerNetworkAccountsResponse>(`/customers/${customerId}/network-accounts`);
    return response.data;
  },

  async getCustomerBillingSummary(customerId: string): Promise<CustomerBillingSummaryResponse> {
    const response = await api.get<CustomerBillingSummaryResponse>(`/customers/${customerId}/billing-summary`);
    return response.data;
  },

  async getCustomerStatusHistory(customerId: string): Promise<CustomerStatusHistoryResponse> {
    const response = await api.get<CustomerStatusHistoryResponse>(`/customers/${customerId}/status-history`);
    return response.data;
  },

  async createCustomer(payload: CreateCustomerPayload): Promise<CreateCustomerResponse> {
    const response = await api.post<CreateCustomerResponse>('/customers', payload);
    return response.data;
  },

  async onboardClient(payload: CreateClientPayload): Promise<CreateClientResponse> {
    const response = await api.post<CreateClientResponse>('/customers/onboard', payload);
    return response.data;
  },

  async getNextCustomerCode(): Promise<{ customerCode: string }> {
    const response = await api.get<{ customerCode: string }>('/customers/next-code');
    return response.data;
  },

  async reserveCustomerCode(sessionToken?: string): Promise<{
    success: boolean;
    customer_code: string;
    lease_token: string;
    expires_in: number;
    reused?: boolean;
  }> {
    const response = await api.post<{
      success: boolean;
      customer_code: string;
      lease_token: string;
      expires_in: number;
      reused?: boolean;
    }>('/customers/reserve-id', {
      session_token: sessionToken,
    });
    return response.data;
  },

  async releaseCustomerCode(customerCode: string, leaseToken: string): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>('/customers/release-id', {
      customer_code: customerCode,
      lease_token: leaseToken,
    });
    return response.data;
  },

  /** Customers with latitude/longitude for map display (includes username, expDate, status for marker color) */
  async getCustomersForMap(): Promise<
    {
      customerId: string;
      fullName: string;
      phone: string | null;
      username: string | null;
      expDate: string | null;
      status: 'online' | 'offline' | 'expired' | 'suspended';
      latitude: number;
      longitude: number;
    }[]
  > {
    const response = await api.get<
      {
        customerId: string;
        fullName: string;
        phone: string | null;
        username: string | null;
        expDate: string | null;
        status: 'online' | 'offline' | 'expired' | 'suspended';
        latitude: number;
        longitude: number;
      }[]
    >('/customers/map');
    return Array.isArray(response.data) ? response.data : [];
  },

  async getResellerWiseReport(): Promise<ResellerWiseReportRow[]> {
    const response = await api.get<any[]>('/customers/reports/reseller-wise');
    const raw = Array.isArray(response.data) ? response.data : [];
    return raw.map((r) => ({
      resellerId: r.resellerId != null ? String(r.resellerId) : null,
      resellerName: String(r.resellerName || 'Direct / Admin'),
      total: Number(r.total) || 0,
      active: Number(r.active) || 0,
      expired: Number(r.expired) || 0,
      left: Number(r.left) || 0,
      pending: Number(r.pending) || 0,
      pppoe: Number(r.pppoe) || 0,
      hotspot: Number(r.hotspot) || 0,
      free: Number(r.free) || 0,
      vip: Number(r.vip) || 0,
    }));
  },

  async getAreaWiseReport(): Promise<AreaWiseReportRow[]> {
    const response = await api.get<any[]>('/customers/reports/area-wise');
    const raw = Array.isArray(response.data) ? response.data : [];
    return raw.map((r) => ({
      areaName: String(r.areaName || 'Unassigned Area'),
      total: Number(r.total) || 0,
      active: Number(r.active) || 0,
      expired: Number(r.expired) || 0,
      left: Number(r.left) || 0,
      pending: Number(r.pending) || 0,
      pppoe: Number(r.pppoe) || 0,
      hotspot: Number(r.hotspot) || 0,
      free: Number(r.free) || 0,
      vip: Number(r.vip) || 0,
    }));
  },

  async getServerWiseReport(): Promise<ServerWiseReportRow[]> {
    const response = await api.get<ServerWiseReportRow[]>('/customers/reports/server-wise');
    return Array.isArray(response.data) ? response.data : [];
  },

  async updateCustomer(customerId: string, payload: Partial<{
    fullName?: string;
    email?: string;
    phone?: string;
    alternatePhone?: string;
    nationalId?: string;
    billingAddress?: string;
    installationAddress?: string;
    city?: string;
    stateProvince?: string;
    postalCode?: string;
    countryCode?: string;
    internalNotes?: string;
    status?: 'pending_activation' | 'active' | 'suspended' | 'terminated' | 'cancelled';
    customerType?: 'individual' | 'business';
    billingCycle?: 'monthly' | 'custom';
    serverId?: string;
    planId?: string;
    username?: string;
    password?: string;
    macAddress?: string;
    ipAddress?: string;
    expiryDate?: string;
    serviceStatus?: 'active' | 'expired';
    metadata?: Record<string, any>;
    ownerId?: string;
  }>): Promise<CustomerDetailResponse & { message?: string; queuedForRouterSync?: boolean }> {
    const response = await api.patch<CustomerDetailResponse & { message?: string; queuedForRouterSync?: boolean }>(`/customers/${customerId}`, payload);
    return response.data;
  },

  async getCustomerRouter(customerId: string): Promise<{ success: boolean; data: any }> {
    const response = await api.get<{ success: boolean; data: any }>(`/customers/${customerId}/router`);
    return response.data;
  },

  async saveCustomerRouter(customerId: string, payload: {
    routerIp: string;
    routerModel?: string;
    routerPort?: string;
    routerUsername?: string;
    routerPassword?: string;
  }): Promise<{ success: boolean; data: any }> {
    const response = await api.post<{ success: boolean; data: any }>(`/customers/${customerId}/router`, payload);
    return response.data;
  },

  async getRemoteRouterStatus(customerId: string): Promise<{
    success: boolean;
    active: boolean;
    session: {
      sessionUid: string;
      status: 'requested' | 'approved' | 'connected' | 'verified' | 'closed' | 'expired';
      tunnelConnected: boolean;
      requestedByName?: string;
      requestedByRole?: string;
      routerIp?: string | null;
      routerPort?: number;
      routerScheme?: string;
      wifiSsid?: string | null;
      failedAttempts?: number;
      maxAttempts?: number;
      bytesIn?: number;
      bytesOut?: number;
      requestsCount?: number;
      remainingSeconds: number;
      relayUrl?: string | null;
    } | null;
  }> {
    const response = await api.get(`/customers/${customerId}/remote-router/status`);
    return response.data;
  },

  async requestRemoteRouter(customerId: string): Promise<any> {
    const response = await api.post(`/customers/${customerId}/remote-router/request`);
    return response.data;
  },

  async verifyRemoteRouter(customerId: string, code: string): Promise<any> {
    const response = await api.post(`/customers/${customerId}/remote-router/verify`, { code });
    return response.data;
  },

  async closeRemoteRouter(customerId: string): Promise<any> {
    const response = await api.post(`/customers/${customerId}/remote-router/close`);
    return response.data;
  },

  async bindMac(customerId: string): Promise<{ success: boolean; data: any }> {
    const response = await api.post<{ success: boolean; data: any }>(`/customers/${customerId}/bind-mac`);
    return response.data;
  },

  async getMacStatus(customerId: string): Promise<{ success: boolean; data: { hasCallerId: boolean; callerId: string | null } }> {
    const response = await api.get<any>(`/customers/${customerId}/mac-status`);
    const res = response.data;
    const inner = (res && res.data) ? res.data : res;
    return {
      success: res?.success ?? true,
      data: {
        hasCallerId: Boolean(inner?.hasCallerId),
        callerId: inner?.callerId || null
      }
    };
  },

  async syncSession(customerId: string): Promise<{ success: boolean; data: any; message?: string }> {
    const response = await api.post<{ success: boolean; data: any; message?: string }>(`/customers/${customerId}/sync`);
    return response.data;
  },

  async refreshOnu(customerId: string): Promise<{ success: boolean; onu: any; ponPort?: number; elapsedMs?: number; message?: string }> {
    const response = await api.post<{ success: boolean; onu: any; ponPort?: number; elapsedMs?: number; message?: string }>(`/customers/${customerId}/refresh-onu`);
    return response.data;
  },

  async getOnuLaserHistory(customerId: string, days = 15): Promise<{ success: boolean; data: any }> {
    const response = await api.get<{ success: boolean; data: any }>(`/customers/${customerId}/onu-history`, {
      params: { days },
    });
    return response.data;
  },

  async getHighTrafficUsers(params: {
    month?: string;
    serverId?: string;
    minGb?: number;
    sort?: 'total' | 'download' | 'upload';
    limit?: number;
    search?: string;
  } = {}): Promise<import('@/types/customer.types').HighTrafficReportResponse> {
    const response = await api.get<import('@/types/customer.types').HighTrafficReportResponse>(
      '/customers/high-traffic',
      { params }
    );
    return response.data;
  },

  async getSecondRouterRouters(): Promise<import('@/types/customer.types').SecondRouterDevice[]> {
    const response = await api.get<{ success: boolean; data: import('@/types/customer.types').SecondRouterDevice[] }>(
      '/customers/second-router-routers'
    );
    return Array.isArray(response.data?.data) ? response.data.data : [];
  },

  async getSecondRouterUsers(params: {
    routerIds: string[];
    listName?: string;
  }): Promise<import('@/types/customer.types').SecondRouterScanData> {
    const response = await api.get<{ success: boolean; data: import('@/types/customer.types').SecondRouterScanData }>(
      '/customers/second-router-users',
      {
        params: {
          router_ids: params.routerIds.join(','),
          list_name: params.listName || 'SECOND_ROUTER_LIST',
        },
      }
    );
    return response.data.data;
  },

  async setupSecondRouterRules(payload: {
    routerIds: string[];
    detectEnabled: boolean;
    blockEnabled: boolean;
    listName?: string;
    timeout?: string;
  }): Promise<{
    success: boolean;
    succeeded: number;
    failed: number;
    results: import('@/types/customer.types').SecondRouterSetupResult[];
    message: string;
  }> {
    const response = await api.post('/customers/second-router-setup', payload);
    return response.data;
  },

  async performSecondRouterAction(payload: {
    routerId: string;
    action: 'remove_from_list' | 'disconnect';
    ipAddress?: string;
    username?: string;
    listName?: string;
  }): Promise<{ success: boolean; message: string }> {
    const response = await api.post('/customers/second-router-action', payload);
    return response.data;
  },

  async provisionToMikrotik(customerId: string): Promise<{ success: boolean; data: any; message?: string }> {
    const response = await api.post<{ success: boolean; data: any; message?: string }>(`/customers/${customerId}/provision`);
    return response.data;
  },

  async disconnectSession(customerId: string): Promise<{ success: boolean; data: any }> {
    const response = await api.post<{ success: boolean; data: any }>(`/customers/${customerId}/disconnect`);
    return response.data;
  },

  async toggleSuspendRestore(customerId: string): Promise<{ success: boolean; message: string; action: 'suspended' | 'restored' }> {
    const response = await api.post<{ success: boolean; message: string; action: 'suspended' | 'restored' }>(`/customers/${customerId}/suspend-restore`);
    return response.data;
  },

  async markLeft(customerId: string): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>(`/customers/${customerId}/mark-left`);
    return response.data;
  },

  async deleteCustomer(customerId: string): Promise<{ success: boolean; message: string }> {
    const response = await api.delete<{ success: boolean; message: string }>(`/customers/${customerId}`);
    return response.data;
  },

  async deleteAllCustomers(payload: {
    deleteAll?: boolean;
    customerIds?: string[];
    tenantId?: string | number;
  }): Promise<{ success: boolean; deletedCount: number; message: string }> {
    const response = await api.post<{ success: boolean; deletedCount: number; message: string }>(
      '/customers/delete-all',
      payload
    );
    return response.data;
  },

  async activateFromLeft(customerId: string): Promise<{ success: boolean; message: string; profileApplied?: string }> {
    const response = await api.post<{ success: boolean; message: string; profileApplied?: string }>(`/customers/${customerId}/activate`);
    return response.data;
  },

  async pingCustomer(customerId: string): Promise<{
    success: boolean;
    address?: string;
    uptime?: string;
    lines: string[];
    bandwidthLines: string[];
    error?: string;
  }> {
    const response = await api.post<any>(`/customers/${customerId}/ping`);
    const res = response.data;
    const inner = (res && res.data && Array.isArray(res.data.lines)) ? res.data : res;
    return {
      success: Boolean(res?.success ?? inner?.success),
      address: inner?.address || '',
      uptime: inner?.uptime || '',
      lines: Array.isArray(inner?.lines) ? inner.lines : [],
      bandwidthLines: Array.isArray(inner?.bandwidthLines) ? inner.bandwidthLines : [],
      error: inner?.error || res?.error || '',
    };
  },

  async getUsageStatistics(customerId: string, startDate?: string, endDate?: string): Promise<{ success: boolean; data: any }> {
    const params = new URLSearchParams();
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    const queryString = params.toString();
    const response = await api.get<{ success: boolean; data: any }>(`/customers/${customerId}/usage${queryString ? `?${queryString}` : ''}`);
    return response.data;
  },

  async walletTopup(
    customerId: string,
    amount: number,
    notes?: string
  ): Promise<{ success: boolean; message: string; data?: any }> {
    const response = await api.post<{ success: boolean; message: string; data?: any }>(
      `/customers/${customerId}/wallet-topup`,
      { amount, notes }
    );
    return response.data;
  },

  async toggleAutoRenew(
    customerId: string,
    autoRenew: boolean
  ): Promise<{ success: boolean; autoRenew: boolean; walletBalance: number; message: string }> {
    const response = await api.post<{ success: boolean; autoRenew: boolean; walletBalance: number; message: string }>(
      `/customers/${customerId}/auto-renew`,
      { autoRenew }
    );
    return response.data;
  },

  async getWalletLedger(customerId: string, limit = 30): Promise<{
    success: boolean;
    walletBalance: number;
    autoRenew: boolean;
    data: Array<{
      id: number;
      type: 'credit' | 'debit';
      amount: number;
      opening_balance: number;
      closing_balance: number;
      purpose: string;
      reference_id?: string | null;
      description?: string | null;
      created_at: string;
      created_by_username?: string | null;
    }>;
  }> {
    const response = await api.get(`/customers/${customerId}/wallet-ledger`, { params: { limit } });
    return response.data;
  },
};
