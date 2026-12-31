import { Tenant } from './tenant.types';

export interface TenantSettings {
  tenantSettingsId: string;
  tenantId: string;
  mapEnabled: boolean;
  monitoringEnabled: boolean;
  hotspotEnabled?: boolean;
  smsEnabled: boolean;
  customerPortalEnabled?: boolean;
  resellerEnabled?: boolean;
  secondRouterEnabled?: boolean;
  paymentBkashEnabled: boolean;
  paymentSurjopayEnabled: boolean;
  paymentSslEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentGatewaySettings {
  paymentGatewaySettingsId: string;
  tenantId: string;
  gateway: 'bkash' | 'surjopay' | 'ssl';
  isEnabled: boolean;
  credentials: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
}

export interface SmsGatewaySettings {
  smsGatewaySettingsId: string;
  tenantId: string;
  providerName: string;
  isEnabled: boolean;
  credentials: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
}

export interface TenantDeviceItem {
  networkDeviceId: string;
  deviceCode: string;
  deviceName: string;
  deviceType: 'router' | 'olt' | 'switch' | 'access_point' | 'firewall';
  vendor: string;
  connectionMode?: 'direct' | 'vpn_tunnel';
  managementIp: string | null;
  vpnIp?: string | null;
  vpnUsername?: string | null;
  dnsName?: string | null;
  managementPort: number;
  winboxPort?: number;
  webPort?: number;
  apiType?: string | null;
  apiUsername?: string | null;
  apiPassword?: string | null;
  snmpCommunity?: string | null;
  snmpPort?: number | null;
  ponType?: string;
  totalPonPorts?: number;
  totalOnus?: number;
  totalCustomers?: number;
  status: string;
  lastSyncAt: string | null;
  createdAt: string;
}

export interface TenantUserItem {
  userId: string;
  email: string;
  username: string | null;
  firstName: string;
  lastName: string;
  phone?: string | null;
  role: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface TenantStats {
  totalCustomers: number;
  totalRouters: number;
  totalOlts: number;
  totalOnus: number;
  totalResellers: number;
}

export interface TenantProfile {
  tenant: Tenant;
  settings: TenantSettings | null;
  paymentGateways: PaymentGatewaySettings[];
  smsGateways: SmsGatewaySettings[];
  routers?: TenantDeviceItem[];
  olts?: TenantDeviceItem[];
  users?: TenantUserItem[];
  stats?: TenantStats;
  limits?: {
    maxRouters: number;
    maxOlts: number;
    maxUsers: number;
    maxCustomers: number;
    mapEnabled: boolean;
    monitoringEnabled: boolean;
    hotspotEnabled?: boolean;
    smsEnabled?: boolean;
    customerPortalEnabled?: boolean;
    resellerEnabled?: boolean;
    secondRouterEnabled?: boolean;
  };
}

export interface TenantProfileResponse {
  success: boolean;
  data: TenantProfile;
}

export interface UpdateTenantFeaturesPayload {
  mapEnabled?: boolean;
  monitoringEnabled?: boolean;
  hotspotEnabled?: boolean;
  smsEnabled?: boolean;
  customerPortalEnabled?: boolean;
  resellerEnabled?: boolean;
  secondRouterEnabled?: boolean;
}

export interface UpdateTenantFeaturesResponse {
  success: boolean;
  data: TenantSettings;
}

/** Bkash PGW credentials stored in payment_gateway_settings.credentials */
export interface BkashCredentials {
  apiContextRoot?: string;
  username?: string;
  password?: string;
  appKey?: string;
  appSecret?: string;
  /** true = Sandbox, false = Live */
  sandbox?: boolean;
}

export interface PaymentGatewayConfig {
  gateway: 'bkash' | 'surjopay' | 'ssl';
  isEnabled: boolean;
  credentials?: Record<string, any>;
}

export interface UpdatePaymentGatewaysPayload {
  gateways: PaymentGatewayConfig[];
}

export interface UpdatePaymentGatewaysResponse {
  success: boolean;
  data: PaymentGatewaySettings[];
}

export interface UpdateSmsGatewayPayload {
  providerName: string;
  isEnabled: boolean;
  credentials?: Record<string, any>;
}

export interface UpdateSmsGatewayResponse {
  success: boolean;
  data: SmsGatewaySettings;
}

export interface SmsProvider {
  id: string;
  name: string;
  docUrl?: string;
}

export interface SmsProvidersResponse {
  success: boolean;
  data: SmsProvider[];
}
