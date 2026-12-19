import api from '@/lib/api';

export interface AutoCutoffSettings {
  autoCutoffEnabled: boolean;
  gracePeriodDays: number;
  cutoffTime: string; // e.g. '10:00'
  cutoffAction: 'disable_secret' | 'suspended_profile';
  suspendedProfileName?: string;
  suspendedIpPool?: string;
  expiryPageEnabled?: boolean;
  sendCutoffSms: boolean;
  autoInvoiceEnabled: boolean;
  invoiceDueDays: number;
  vipExemptFromCutoff: boolean;
  vipExtraGraceDays: number;
  autoReminderEnabled: boolean;
  reminderDaysBefore: string; // comma-separated e.g. '3,1'
  reminderTemplate: string;
  expiryMode?: '30_days' | 'calendar_month';
}

export type RouterCutoffMode = 'inherit' | 'disable_secret' | 'suspended_pool_1k' | 'expiry_page';

export interface RouterEffectivePolicy {
  mode: Exclude<RouterCutoffMode, 'inherit'>;
  rawMode: RouterCutoffMode;
  isOverride: boolean;
  cutoffAction: 'disable_secret' | 'suspended_profile';
  suspendedProfileName: string;
  suspendedIpPool: string;
  expiryPageEnabled: boolean;
}

export interface BillingCutoffRouterOption {
  network_device_id: number | string;
  device_name: string;
  management_ip: string;
  connection_mode?: string;
  status?: string;
  policy?: RouterEffectivePolicy;
}

export interface RouterProvisionResult {
  routerId: number;
  routerName: string;
  success: boolean;
  rosVersion: string | null;
  poolName: string | null;
  poolRange?: string;
  profileName: string;
  rateLimit: string;
  expiryRedirect: boolean;
  message: string;
}

export interface ExpiryPortalProvisionResponse {
  success: boolean;
  totalRouters: number;
  succeeded: number;
  failed: number;
  results: RouterProvisionResult[];
  message: string;
}

export interface BillingCronMetrics {
  totalActive: number;
  expiringIn3Days: number;
  expiredReadyForCutoff: number;
  totalSuspended: number;
  vipCount?: number;
  freeCount?: number;
  remindersSentToday?: number;
}

export interface BillingReminderLogItem {
  id: number | string;
  customer_id: number | string;
  customer_code: string | null;
  full_name: string | null;
  milestone_days: number;
  target_expiry_date: string;
  channel: string;
  recipient: string | null;
  payment_url: string | null;
  status: string;
  sent_at: string;
}

export interface BillingCronLastRun {
  id: number;
  triggerType: 'scheduled' | 'manual' | 'api';
  status: 'running' | 'completed' | 'failed';
  expiredProcessed: number;
  mikrotikDisabled: number;
  errorCount: number;
  durationMs: number;
  startedAt: string;
  completedAt: string | null;
}

export interface BillingCronHistoryItem {
  id: string;
  tenant_id: string | null;
  trigger_type: string;
  status: string;
  expired_processed: number;
  mikrotik_disabled: number;
  error_count: number;
  duration_ms: number;
  started_at: string;
  completed_at: string | null;
}

export interface BillingCronStatusResponse {
  engineStatus: string;
  serverTime: string;
  settings: AutoCutoffSettings;
  routers?: BillingCutoffRouterOption[];
  metrics: BillingCronMetrics;
  lastRun: BillingCronLastRun | null;
  history: BillingCronHistoryItem[];
  recentReminders?: BillingReminderLogItem[];
}

export interface RunRemindersResponse {
  success: boolean;
  message: string;
  data: {
    sentCount: number;
    failedCount: number;
    skippedCount: number;
    durationMs: number;
    timestamp: string;
  };
}

export interface RunCutoffResponse {
  success: boolean;
  message: string;
  data: {
    runId: number;
    triggerType: string;
    status: string;
    expiredProcessed: number;
    mikrotikDisabled: number;
    errorCount: number;
    durationMs: number;
    affectedSubscribers: Array<{
      customerId: number;
      customerCode: string;
      name: string;
      pppoeUsername: string;
      expiresAt: string;
      routerStatus: string;
    }>;
    timestamp: string;
  };
}

export const billingCronService = {
  async getStatus(): Promise<BillingCronStatusResponse> {
    const res = await api.get<{ success: boolean; data: BillingCronStatusResponse }>('/billing/cutoff/status');
    return res.data.data;
  },

  async runCutoff(): Promise<RunCutoffResponse> {
    const res = await api.post<RunCutoffResponse>('/billing/cutoff/run');
    return res.data;
  },

  async runReminders(): Promise<RunRemindersResponse> {
    const res = await api.post<RunRemindersResponse>('/billing/reminders/run');
    return res.data;
  },

  async saveSettings(
    settings: Partial<AutoCutoffSettings> & { provisionRouters?: boolean; targetRouterId?: number | null }
  ): Promise<{ success: boolean; message: string; data: AutoCutoffSettings; provision?: ExpiryPortalProvisionResponse | null }> {
    const res = await api.post<{
      success: boolean;
      message: string;
      data: AutoCutoffSettings;
      provision?: ExpiryPortalProvisionResponse | null;
    }>('/billing/cutoff/settings', settings);
    return res.data;
  },

  async provisionExpiryPortal(payload: {
    suspendedProfileName?: string;
    suspendedIpPool: string;
    expiryPageEnabled: boolean;
    targetRouterId?: number | null;
  }): Promise<{
    success: boolean;
    message: string;
    data: AutoCutoffSettings;
    statusData?: BillingCronStatusResponse;
    provision: ExpiryPortalProvisionResponse;
  }> {
    const res = await api.post<{
      success: boolean;
      message: string;
      data: AutoCutoffSettings;
      statusData?: BillingCronStatusResponse;
      provision: ExpiryPortalProvisionResponse;
    }>('/billing/cutoff/provision-expiry-portal', payload);
    return res.data;
  },

  async saveRouterPolicy(payload: {
    routerId: number;
    mode: RouterCutoffMode;
    suspendedIpPool?: string;
    applyToRouter?: boolean;
  }): Promise<{
    success: boolean;
    message: string;
    data: BillingCronStatusResponse;
    provision?: ExpiryPortalProvisionResponse | null;
  }> {
    const res = await api.post<{
      success: boolean;
      message: string;
      data: BillingCronStatusResponse;
      provision?: ExpiryPortalProvisionResponse | null;
    }>('/billing/cutoff/router-policy', payload);
    return res.data;
  },
};

export default billingCronService;
