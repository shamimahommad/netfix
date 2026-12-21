import api from '@/lib/api';
import {
  TenantProfileResponse,
  UpdateTenantFeaturesPayload,
  UpdateTenantFeaturesResponse,
  UpdatePaymentGatewaysPayload,
  UpdatePaymentGatewaysResponse,
  UpdateSmsGatewayPayload,
  UpdateSmsGatewayResponse,
  SmsProvidersResponse,
} from '@/types/tenant-profile.types';

export const tenantProfileService = {
  async getTenantProfile(tenantId: string): Promise<TenantProfileResponse> {
    const response = await api.get<TenantProfileResponse>(`/tenants/${tenantId}/profile`);
    return response.data;
  },

  async updateTenantFeatures(tenantId: string, payload: UpdateTenantFeaturesPayload): Promise<UpdateTenantFeaturesResponse> {
    const response = await api.put<UpdateTenantFeaturesResponse>(`/tenants/${tenantId}/features`, payload);
    return response.data;
  },

  async updatePaymentGateways(tenantId: string, payload: UpdatePaymentGatewaysPayload): Promise<UpdatePaymentGatewaysResponse> {
    const response = await api.put<UpdatePaymentGatewaysResponse>(`/tenants/${tenantId}/payment-gateways`, payload);
    return response.data;
  },

  async updateSmsGateway(tenantId: string, payload: UpdateSmsGatewayPayload): Promise<UpdateSmsGatewayResponse> {
    const response = await api.put<UpdateSmsGatewayResponse>(`/tenants/${tenantId}/sms-gateway`, payload);
    return response.data;
  },

  async getSmsProviders(): Promise<SmsProvidersResponse> {
    const response = await api.get<SmsProvidersResponse>('/tenants/sms-providers');
    return response.data;
  },

  async sendSmsTest(tenantId: string, mobileNumber: string): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>(`/tenants/${tenantId}/sms-test`, {
      mobileNumber: mobileNumber.replace(/\D/g, ''),
    });
    return response.data;
  },

  async testPaymentGateway(tenantId: string, gateway: string, amount: number, callbackURL: string): Promise<{ payment_url: string; redirectURL?: string; bkashURL?: string; paymentID?: string }> {
    const response = await api.post<{ payment_url: string; redirectURL?: string; bkashURL?: string; paymentID?: string }>(`/tenants/${tenantId}/payment-gateways/test`, {
      gateway,
      amount,
      callbackURL,
    });
    return response.data;
  },

  async createBkashPayment(tenantId: string, amount: number, callbackURL: string): Promise<{ bkashURL: string; paymentID: string }> {
    const res = await this.testPaymentGateway(tenantId, 'bkash', amount, callbackURL);
    return {
      bkashURL: res.payment_url || res.bkashURL || res.redirectURL || '',
      paymentID: res.paymentID || '',
    };
  },

  async updateTenantLimits(tenantId: string, payload: { maxCustomers?: number; maxRouters?: number; maxOlts?: number; maxUsers?: number }): Promise<{ success: boolean; message: string }> {
    const response = await api.patch<{ success: boolean; message: string }>(`/tenants/${tenantId}/limits`, payload);
    return response.data;
  },

  async updateTenantDetails(tenantId: string, payload: any): Promise<{ success: boolean; message: string }> {
    const response = await api.put<{ success: boolean; message: string }>(`/tenants/${tenantId}`, payload);
    return response.data;
  },

  async resetAdminPassword(tenantId: string, password: string, userId?: string): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>(`/tenants/${tenantId}/reset-admin-password`, {
      password,
      ...(userId ? { userId } : {}),
    });
    return response.data;
  },

  async updateLogPolicy(
    tenantId: string,
    payload: {
      logStorageMode: 'short_term_redis' | 'long_term_victoria' | 'disabled';
      logRetentionDays: number;
      maxLiveLogs: number;
      pppoeSyncMode?: 'polling_5m' | 'syslog_hybrid';
    },
  ): Promise<{ success: boolean; message: string; data: any }> {
    const response = await api.put<{ success: boolean; message: string; data: any }>(`/tenants/${tenantId}/log-policy`, payload);
    return response.data;
  },
};
