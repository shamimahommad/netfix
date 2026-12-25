import api from '@/lib/api';

export interface DashboardStats {
  totalCustomers: number;
  totalActive: number;
  todayJoin: number;
  homeCustomers: number;
  lastMonthJoin: number;
  thisMonthJoin: number;
  expiredCustomers: number;
  suspendedCustomers: number;
  leftCustomers: number;
  todayCollection: number;
  thisMonthCollection: number;
  lastMonthCollection: number;
  hotspotTotal: number;
  hotspotUnused?: number;
  hotspotActive: number;
  hotspotExpired: number;
  hotspotTodaySales?: number;
  hotspotMonthSales?: number;
  onlinePaymentToday: number;
  onlinePaymentThisMonth: number;
  onlinePaymentLastMonth: number;
}

export interface RecentActivityItem {
  logId: string;
  customerId: string;
  actionType: string;
  actionTitle: string;
  actionDetails: string | null;
  performedByName: string;
  performedByRole: string | null;
  createdAt: string;
}

export interface DashboardTrendPoint {
  month?: string;
  date: string;
  Active: number;
  Online: number;
}

export interface DashboardCharts {
  activeUsers: number;
  onlineUsers: number;
  trend?: DashboardTrendPoint[];
  smsSentToday: number;
  smsSentThisMonth: number;
  smsAveragePerDay: number;
  smsAlert: number;
  smsRecharge: number;
  smsNewCustomer: number;
  smsOther: number;
  ticketPending: number;
  ticketSolved: number;
}

export interface SaaSDashboardOverview {
  totalTenants: number;
  activeTenants: number;
  trialTenants: number;
  suspendedTenants: number;
  expiredTenants: number;
  newTenantsThisMonth: number;
  totalPackages: number;
  subscribedTenants: number;
  paidTenantsCount: number;
  dueTenantsCount: number;
  mrr: number;
  saasRevenueThisMonth: number;
  totalSaasCollected: number;
  paidInvoicesCount: number;
  totalSaasDue: number;
  dueInvoicesCount: number;
}

export interface SaaSTenantItem {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  status: 'active' | 'suspended' | 'trial' | 'expired' | 'terminated';
  billingStatus: 'paid' | 'trial' | 'due' | 'suspended' | 'expired';
  countryCode: string;
  businessEmail: string;
  businessPhone: string | null;
  createdAt: string;
  trialEndsAt: string | null;
  packageName: string | null;
  packageCode: string | null;
  packagePrice: number;
  billingCycle: 'monthly' | 'yearly' | null;
  saasPaid: number;
  saasDue: number;
  nextDueDate: string | null;
}

export interface SaaSPlatformHealth {
  phpVersion: string;
  memoryUsage: string;
  serverTime: string;
  serverTimeIso?: string;
  serverTimezone?: string;
  apiPort: number;
  dbStatus: string;
  telemetryStatus: string;
}

export interface SaaSPlatformTelemetry {
  status: string;
  overall: string;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  total_latency_ms: number;
  checks: {
    database?: {
      status: string;
      driver?: string;
      latency_ms?: number;
      registered_users?: number;
      message?: string;
      error?: string;
    };
    redis?: {
      status: string;
      host?: string;
      port?: number;
      latency_ms?: number;
      message?: string;
    };
    victorialogs?: {
      status: string;
      url?: string;
      http_status?: number;
      latency_ms?: number;
      message?: string;
    };
    storage?: {
      status: string;
      free_gb?: number;
      total_gb?: number;
      used_percentage?: number;
      message?: string;
    };
    memory?: {
      status: string;
      current_usage_mb?: number;
      peak_usage_mb?: number;
      memory_limit?: string;
      system_total_mb?: number;
      system_used_mb?: number;
      system_used_percentage?: number;
    };
    cpu?: {
      status: string;
      usage_percentage?: number | null;
      cores?: number;
      load_1m?: number | null;
      load_5m?: number | null;
      message?: string;
    };
    php?: {
      status: string;
      version?: string;
      sapi?: string;
      missing_extensions?: string[];
    };
  };
}

export interface SaaSDashboardResponse {
  success: boolean;
  overview: SaaSDashboardOverview;
  tenants: SaaSTenantItem[];
  recentLogs: Array<{
    logId: number;
    displayName?: string;
    username: string;
    tenantName?: string | null;
    tenantCode?: string | null;
    email: string;
    ip: string;
    browser: string;
    os: string;
    createdAt: string;
  }>;
  health: SaaSPlatformHealth;
  telemetry?: SaaSPlatformTelemetry;
}

export const dashboardService = {
  async getStats(): Promise<DashboardStats> {
    const response = await api.get<DashboardStats>('/dashboard/stats');
    return response.data;
  },

  async getSaaSStats(): Promise<SaaSDashboardResponse> {
    const response = await api.get<SaaSDashboardResponse>('/dashboard/saas');
    return response.data;
  },

  async getRecentActivity(limit = 15): Promise<RecentActivityItem[]> {
    const response = await api.get<{ data: RecentActivityItem[] }>('/dashboard/recent-activity', {
      params: { limit },
    });
    return response.data?.data ?? [];
  },

  async getCharts(): Promise<DashboardCharts> {
    const response = await api.get<DashboardCharts>('/dashboard/charts');
    return response.data;
  },
};
