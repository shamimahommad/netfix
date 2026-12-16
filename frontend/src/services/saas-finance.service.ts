import { api } from '@/lib/api';

export interface PlatformGatewayItem {
  gateway: 'bkash' | 'ssl' | 'surjopay';
  isEnabled: boolean;
  credentials: Record<string, any>;
  updatedAt?: string | null;
}

export interface GlobalFeeConfig {
  bkashChargePct: number;
  sslChargePct: number;
  surjopayChargePct: number;
  platformFeePct: number;
  minPayoutAmount: number;
  payoutCycle: string;
}

export interface GlobalIspBreakdown {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  businessPhone: string;
  gatewayMode: 'own' | 'global';
  customPlatformFeePct: number | null;
  grossCollected: number;
  gatewayFees: number;
  platformFees: number;
  netPayable: number;
  settledAmount: number;
  pendingBalance: number;
  txnCount: number;
}

export interface GlobalMonthlySummary {
  billingMonth: string;
  txnCount: number;
  grossCollected: number;
  gatewayFees?: number;
  platformFees?: number;
  totalFees?: number;
  netPayable: number;
  settledAmount: number;
  pendingBalance: number;
}

export interface GlobalLedgerEntry {
  id: string;
  tenantId?: string;
  tenantName?: string;
  tenantCode?: string;
  customerName: string;
  customerCode: string;
  gateway: string;
  gatewayTrxId: string;
  grossAmount: number;
  gatewayFeePct?: number;
  gatewayFeeAmount?: number;
  platformFeePct?: number;
  platformFeeAmount?: number;
  totalFee?: number;
  netIspAmount: number;
  settlementStatus: 'pending' | 'settled' | 'adjusted' | 'refunded';
  payoutId?: string | null;
  billingMonth: string;
  createdAt: string;
}

export interface GlobalPayoutItem {
  id: string;
  payoutRef: string;
  tenantId?: string;
  tenantName?: string;
  tenantCode?: string;
  amount: number;
  payoutMethod: string;
  accountNumber: string;
  transactionRef: string;
  status: 'requested' | 'approved' | 'paid' | 'rejected';
  periodMonth?: string;
  notes?: string;
  requestedAt?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

export interface GlobalGatewayOverviewResponse {
  success: boolean;
  gateways: PlatformGatewayItem[];
  feeConfig: GlobalFeeConfig;
  totals: {
    grossCollected: number;
    gatewayFees: number;
    platformFees: number;
    netPayable: number;
    settledAmount: number;
    pendingBalance: number;
    globalTenantsCount: number;
    totalTxns: number;
  };
  ispBreakdown: GlobalIspBreakdown[];
  monthlySummary: GlobalMonthlySummary[];
  ledger: GlobalLedgerEntry[];
  payouts: GlobalPayoutItem[];
}

export interface PlatformSmsOverviewResponse {
  success: boolean;
  config: {
    provider: string;
    isEnabled: boolean;
    apiUsername: string;
    apiKey: string;
    senderId: string;
    defaultRatePerSms: number;
  };
  tenants: Array<{
    tenantId: string;
    tenantCode: string;
    tenantName: string;
    smsMode: 'own' | 'global';
    smsBalance: number;
    smsRatePerSms: number | null;
    effectiveRate: number;
    totalSent: number;
  }>;
  transactions: Array<{
    id: string;
    tenantId: string;
    tenantName: string;
    txnType: string;
    amount: number;
    smsCount: number;
    ratePerSms: number;
    balanceAfter: number;
    reference: string;
    notes: string;
    createdAt: string;
  }>;
}

export interface SmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  encryption: 'tls' | 'ssl' | 'none' | string;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
}

export interface SaasFinanceOverviewResponse {
  success: boolean;
  summary: {
    subscriptionRevenue: number;
    subscriptionDue: number;
    platformFeeIncome: number;
    smsCreditRevenue: number;
    totalPlatformIncome: number;
    totalExpenses: number;
    netProfit: number;
    globalGrossHeld: number;
    globalPendingPayout: number;
    globalSettledPayout: number;
  };
  cashflow: Array<{
    month: string;
    subscriptionIncome: number;
    expenses: number;
    netCashflow: number;
  }>;
  expenses: Array<{
    id: string;
    title: string;
    category: string;
    amount: number;
    expenseDate: string;
    reference: string;
    notes: string;
  }>;
}

export interface TenantSaasBillingSummary {
  success: boolean;
  subscription: {
    tenantName: string;
    tenantCode: string;
    tenantSlug: string;
    status: string;
    isSuspended?: boolean;
    expiresAt?: string | null;
    packageName: string;
    packagePrice: number;
    billingCycle: string;
    trialEndsAt: string | null;
    nextBillingDate: string | null;
    usage: {
      customers: number;
      maxCustomers: number;
      routers: number;
      maxRouters: number;
    };
    publicPayLink: string;
  };
  invoices: Array<{
    id: string;
    invoiceNo: string;
    packageName: string;
    amount: number;
    paidAmount: number;
    balanceDue: number;
    status: 'paid' | 'due' | 'overdue' | 'cancelled';
    dueDate: string | null;
    paidAt: string | null;
    paymentMethod: string;
    transactionRef: string;
  }>;
  globalGateway: {
    gatewayMode: 'own' | 'global';
    minPayoutAmount: number;
    summary: {
      grossCollected: number;
      totalFees: number;
      netPayable: number;
      settledAmount: number;
      pendingBalance: number;
    };
    monthly: GlobalMonthlySummary[];
    ledger: GlobalLedgerEntry[];
    payouts: GlobalPayoutItem[];
  };
  smsWallet: {
    smsMode: 'own' | 'global';
    balance: number;
    ratePerSms: number;
    transactions: Array<{
      id: string;
      txnType: string;
      amount: number;
      smsCount: number;
      balanceAfter: number;
      reference: string;
      notes: string;
      createdAt: string;
    }>;
  };
  paymentMethods: Array<{
    gateway: string;
    label: string;
  }>;
}

export const saasFinanceService = {
  async getGlobalGatewayOverview(month?: string): Promise<GlobalGatewayOverviewResponse> {
    const res = await api.get<GlobalGatewayOverviewResponse>('/saas/global-gateway/overview', {
      params: month ? { month } : undefined,
    });
    return res.data;
  },

  async savePlatformGateways(payload: { gateways: PlatformGatewayItem[]; feeConfig: GlobalFeeConfig }): Promise<any> {
    const res = await api.post('/saas/global-gateway/gateways', payload);
    return res.data;
  },

  async testPlatformGateway(gateway: string, amount = 10): Promise<any> {
    const res = await api.post('/saas/global-gateway/test', { gateway, amount });
    return res.data;
  },

  async updateTenantGatewaySmsMode(
    tenantId: string,
    payload: {
      gatewayMode?: 'own' | 'global';
      customPlatformFeePct?: number | null;
      smsMode?: 'own' | 'global';
      smsRatePerSms?: number | null;
    }
  ): Promise<any> {
    const res = await api.put(`/saas/tenants/${tenantId}/gateway-sms-mode`, payload);
    return res.data;
  },

  async createPayout(payload: {
    action?: 'create' | 'approve' | 'reject';
    payoutId?: number;
    tenantId?: number;
    amount?: number;
    payoutMethod?: string;
    accountNumber?: string;
    transactionRef?: string;
    notes?: string;
  }): Promise<any> {
    const res = await api.post('/saas/global-gateway/payouts', payload);
    return res.data;
  },

  async getPlatformSmsOverview(): Promise<PlatformSmsOverviewResponse> {
    const res = await api.get<PlatformSmsOverviewResponse>('/saas/sms/overview');
    return res.data;
  },

  async savePlatformSmsConfig(payload: {
    provider: string;
    isEnabled: boolean;
    apiUsername: string;
    apiKey: string;
    senderId: string;
    defaultRatePerSms: number;
  }): Promise<any> {
    const res = await api.post('/saas/sms/config', payload);
    return res.data;
  },

  async testPlatformSms(phone: string, message?: string): Promise<any> {
    const res = await api.post('/saas/sms/test', { phone, message });
    return res.data;
  },

  async adjustTenantSmsCredit(payload: {
    tenantId: number;
    amount: number;
    type: 'topup' | 'deduct';
    notes?: string;
  }): Promise<any> {
    const res = await api.post('/saas/sms/credit-adjust', payload);
    return res.data;
  },

  async getSmtpConfig(): Promise<SmtpConfig> {
    const res = await api.get<{ success: boolean; data: SmtpConfig }>('/saas/smtp-settings');
    return res.data.data;
  },

  async saveSmtpConfig(payload: SmtpConfig): Promise<any> {
    const res = await api.post('/saas/smtp-settings', payload);
    return res.data;
  },

  async sendTestEmail(toEmail: string): Promise<any> {
    const res = await api.post('/saas/smtp-settings/test', { toEmail });
    return res.data;
  },

  async getFinanceOverview(): Promise<SaasFinanceOverviewResponse> {
    const res = await api.get<SaasFinanceOverviewResponse>('/saas/finance/overview');
    return res.data;
  },

  async createExpense(payload: {
    title: string;
    category: string;
    amount: number;
    expenseDate: string;
    reference?: string;
    notes?: string;
  }): Promise<any> {
    const res = await api.post('/saas/finance/expenses', payload);
    return res.data;
  },

  async deleteExpense(id: string): Promise<any> {
    const res = await api.delete(`/saas/finance/expenses/${id}`);
    return res.data;
  },

  async runAutoBilling(): Promise<any> {
    const res = await api.post('/saas/billing/run-auto');
    return res.data;
  },

  // ISP Admin Portal Endpoints
  async getTenantBillingSummary(): Promise<TenantSaasBillingSummary> {
    const res = await api.get<TenantSaasBillingSummary>('/tenant/saas-billing/summary');
    return res.data;
  },

  async paySaasInvoice(invoiceId: number, gateway: string): Promise<any> {
    const res = await api.post('/tenant/saas-billing/pay-invoice', { invoiceId, gateway });
    return res.data;
  },

  async paySaasInvoiceFromGlobal(invoiceId: number): Promise<any> {
    const res = await api.post('/tenant/saas-billing/pay-invoice-from-global', { invoiceId });
    return res.data;
  },

  async initiateSmsTopup(amount: number, gateway: string): Promise<any> {
    const res = await api.post('/tenant/saas-billing/sms-topup', { amount, gateway });
    return res.data;
  },

  async buySmsFromGlobal(amount: number): Promise<any> {
    const res = await api.post('/tenant/saas-billing/sms-from-global', { amount });
    return res.data;
  },

  async requestTenantPayout(payload: {
    amount: number;
    payoutMethod: 'bkash' | 'nagad' | 'bank';
    accountNumber: string;
    notes?: string;
  }): Promise<any> {
    const res = await api.post('/tenant/saas-billing/request-payout', payload);
    return res.data;
  },
};
