export type TenantStatus = 'active' | 'suspended' | 'trial' | 'expired' | 'terminated';

export type LogStorageMode = 'short_term_redis' | 'long_term_victoria' | 'disabled';
export type PppoeSyncMode = 'polling_5m' | 'syslog_hybrid';

export interface LogStoragePolicy {
  logStorageMode: LogStorageMode;
  logRetentionDays: number;
  maxLiveLogs: number;
  pppoeSyncMode?: PppoeSyncMode;
}

export interface Tenant {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  tenantSlug: string;
  businessEmail: string;
  businessPhone: string | null;
  businessAddress: string | null;
  countryCode: string;
  timezone: string;
  currencyCode: string;
  status: TenantStatus;
  trialEndsAt: string | null;
  nextBillingDate?: string | null;
  expiresAt?: string | null;
  expirySource?: 'trial' | 'billing' | 'invoice' | null;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  limits?: TenantLimits | null;
  totalCustomers?: number;
  activeCustomers?: number;
  totalRouters?: number;
  totalOlts?: number;
  totalUsers?: number;
  logStorageMode?: LogStorageMode;
  logRetentionDays?: number;
  maxLiveLogs?: number;
  pppoeSyncMode?: PppoeSyncMode;
  saasPackageId?: number | null;
  saasPackageName?: string | null;
}

export interface TenantsResponse {
  success: boolean;
  data: Tenant[];
}

export interface TenantLimits {
  maxRouters: number;
  maxOlts: number;
  maxUsers: number;
  maxCustomers: number;
  mapEnabled: boolean;
  monitoringEnabled: boolean;
  smsEnabled?: boolean;
  customerPortalEnabled?: boolean;
  resellerEnabled?: boolean;
}

export interface CreateTenantPayload {
  tenantCode?: string; // Optional - will be auto-generated if not provided
  tenantName: string;
  tenantSlug: string;
  businessEmail: string;
  businessPhone?: string;
  businessAddress?: string;
  countryCode: string;
  timezone?: string;
  currencyCode?: string;
  status?: TenantStatus;
  saasPackageId?: number | null;
  limits: TenantLimits;
  adminPassword?: string; // Optional - admin user password
}

export interface UpdateTenantPayload {
  tenantName?: string;
  businessEmail?: string;
  businessPhone?: string;
  businessAddress?: string;
  countryCode?: string;
  timezone?: string;
  currencyCode?: string;
  status?: TenantStatus;
  expiresAt?: string;
  adminPassword?: string; // Optional - update admin user password
}

export interface UpdateTenantLimitsPayload {
  maxRouters?: number;
  maxOlts?: number;
  maxUsers?: number;
  maxCustomers?: number;
  mapEnabled?: boolean;
  monitoringEnabled?: boolean;
}

export interface CreateTenantResponse {
  success: boolean;
  data: Tenant;
}
