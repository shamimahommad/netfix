import { useEffect, useState } from 'react';
import {
  Globe,
  Wallet,
  CreditCard,
  ArrowUpRight,
  Download,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Save,
  Sliders,
  Play,
  Building2,
  Receipt,
  Calendar,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { toSafeHref } from '@/lib/urlSafety';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import {
  saasFinanceService,
  GlobalGatewayOverviewResponse,
  GlobalFeeConfig,
  PlatformGatewayItem,
  GlobalIspBreakdown,
  GlobalPayoutItem,
} from '@/services/saas-finance.service';

type TabKey = 'isps' | 'monthly' | 'ledger' | 'gateways';

const formatBdt = (n: number) =>
  `৳${Number(n || 0).toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function SaaSGlobalGatewayPage() {
  const toast = useToastContext();
  const [activeTab, setActiveTab] = useState<TabKey>('isps');
  const [data, setData] = useState<GlobalGatewayOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [monthFilter, setMonthFilter] = useState('');
  const [search, setSearch] = useState('');

  // Editable gateways & fee config
  const [gateways, setGateways] = useState<PlatformGatewayItem[]>([]);
  const [feeConfig, setFeeConfig] = useState<GlobalFeeConfig>({
    bkashChargePct: 1.5,
    sslChargePct: 2.5,
    surjopayChargePct: 2.0,
    platformFeePct: 0.5,
    minPayoutAmount: 500,
    payoutCycle: 'monthly',
  });
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingGw, setTestingGw] = useState<string | null>(null);

  // Payout modal
  const [payoutTarget, setPayoutTarget] = useState<GlobalIspBreakdown | null>(null);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<'bkash' | 'nagad' | 'bank'>('bkash');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [payoutTrxRef, setPayoutTrxRef] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  const loadOverview = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await saasFinanceService.getGlobalGatewayOverview(monthFilter || undefined);
      setData(res);
      setGateways(res.gateways || []);
      if (res.feeConfig) setFeeConfig(res.feeConfig);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Service temporarily unavailable. Please try again later.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [monthFilter]);

  const handleToggleIspGatewayMode = async (isp: GlobalIspBreakdown, mode: 'own' | 'global') => {
    try {
      await saasFinanceService.updateTenantGatewaySmsMode(isp.tenantId, { gatewayMode: mode });
      toast.success(`${isp.tenantName} switched to ${mode === 'global' ? 'SaaS Global Gateway' : 'Own Gateway'}`);
      loadOverview(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update ISP gateway mode');
    }
  };

  const handleSaveFeeOverride = async (isp: GlobalIspBreakdown, val: string) => {
    const parsed = val.trim() === '' ? null : Number(val);
    try {
      await saasFinanceService.updateTenantGatewaySmsMode(isp.tenantId, { customPlatformFeePct: parsed });
      toast.success('ISP platform fee updated');
      loadOverview(true);
    } catch {
      toast.error('Failed to update fee override');
    }
  };

  const handleSavePlatformConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await saasFinanceService.savePlatformGateways({ gateways, feeConfig });
      toast.success('Platform payment gateways and fee rules saved');
      loadOverview(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save platform gateways');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestGateway = async (gw: string) => {
    setTestingGw(gw);
    try {
      const res = await saasFinanceService.testPlatformGateway(gw, 10);
      const safeUrl = toSafeHref(res?.payment_url, false);
      if (safeUrl) {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
        toast.success('Test checkout opened in a new tab');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Gateway test failed');
    } finally {
      setTestingGw(null);
    }
  };

  const handleCreatePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTarget) return;
    const amt = Number(payoutAmount);
    if (!amt || amt <= 0) {
      toast.error('Enter a valid payout amount');
      return;
    }
    setSubmittingPayout(true);
    try {
      await saasFinanceService.createPayout({
        action: 'create',
        tenantId: Number(payoutTarget.tenantId),
        amount: amt,
        payoutMethod,
        accountNumber: payoutAccount.trim(),
        transactionRef: payoutTrxRef.trim(),
        notes: payoutNotes.trim(),
      });
      toast.success('Payout settled and ledger updated');
      setPayoutTarget(null);
      setPayoutAmount('');
      setPayoutAccount('');
      setPayoutTrxRef('');
      setPayoutNotes('');
      loadOverview(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Payout failed');
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handlePayoutRequestAction = async (p: GlobalPayoutItem, action: 'approve' | 'reject') => {
    let trxRef = '';
    if (action === 'approve') {
      const entered = window.prompt('Enter Bank / bKash / Nagad TrxID (optional):', '');
      if (entered === null) return;
      trxRef = entered;
    }
    try {
      await saasFinanceService.createPayout({
        action,
        payoutId: Number(p.id),
        transactionRef: trxRef,
      });
      toast.success(action === 'approve' ? 'Payout approved and settled' : 'Payout request rejected');
      loadOverview(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Action failed');
    }
  };

  const exportCsv = () => {
    if (!data?.ledger?.length) {
      toast.error('No ledger entries to export');
      return;
    }
    const headers = ['Date', 'Month', 'ISP', 'Customer', 'Gateway', 'TrxID', 'Gross', 'GW Fee', 'Platform Fee', 'Net ISP', 'Status'];
    const rows = data.ledger.map((l) => [
      l.createdAt,
      l.billingMonth,
      l.tenantName || '',
      l.customerName,
      l.gateway,
      l.gatewayTrxId,
      l.grossAmount,
      l.gatewayFeeAmount ?? 0,
      l.platformFeeAmount ?? 0,
      l.netIspAmount,
      l.settlementStatus,
    ]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saas-global-gateway-ledger-${monthFilter || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateGatewayField = (code: string, patch: Partial<PlatformGatewayItem> | { credKey: string; credVal: any }) => {
    setGateways((prev) =>
      prev.map((g) => {
        if (g.gateway !== code) return g;
        if ('credKey' in patch) {
          return { ...g, credentials: { ...g.credentials, [patch.credKey]: patch.credVal } };
        }
        return { ...g, ...patch };
      })
    );
  };

  if (loading && !data) {
    return (
      <div className="w-full min-w-0 flex items-center justify-center py-24">
        <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
      </div>
    );
  }

  const totals = data?.totals || {
    grossCollected: 0,
    gatewayFees: 0,
    platformFees: 0,
    netPayable: 0,
    settledAmount: 0,
    pendingBalance: 0,
    globalTenantsCount: 0,
    totalTxns: 0,
  };

  const filteredIsps = (data?.ispBreakdown || []).filter((i) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return i.tenantName.toLowerCase().includes(q) || i.tenantCode.toLowerCase().includes(q);
  });

  const pendingRequests = (data?.payouts || []).filter((p) => p.status === 'requested');

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Globe className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Global Payment Gateway & ISP Settlements"
        subtitle="Manage SaaS platform gateways, assign Global Gateway mode to ISPs, and track collections, fees, payouts & monthly statements"
        badge={`${totals.globalTenantsCount} Global ISPs`}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
              title="Filter by billing month"
            />
            {monthFilter && (
              <button
                type="button"
                onClick={() => setMonthFilter('')}
                className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                All Months
              </button>
            )}
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => loadOverview(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Executive Money Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Collected in SaaS Gateway</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{formatBdt(totals.grossCollected)}</p>
          <p className="text-[11px] text-slate-500 mt-1">{totals.totalTxns} verified transactions</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Gateway + Platform Fees</p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {formatBdt(totals.gatewayFees + totals.platformFees)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            GW: {formatBdt(totals.gatewayFees)} · SaaS: {formatBdt(totals.platformFees)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Total ISP Net Payable</p>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">{formatBdt(totals.netPayable)}</p>
          <p className="text-[11px] text-slate-500 mt-1">Total owed across cycle</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Already Settled / Paid</p>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">{formatBdt(totals.settledAmount)}</p>
          <p className="text-[11px] text-slate-500 mt-1">Disbursed to ISPs</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Pending Payout Liability</p>
          <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">{formatBdt(totals.pendingBalance)}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Balance ISPs will receive from us</p>
        </div>
      </div>

      {/* Pending Payout Requests Alert Queue */}
      {pendingRequests.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <Clock className="w-4 h-4" />
              Pending ISP Payout Requests ({pendingRequests.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingRequests.map((p) => (
              <div
                key={p.id}
                className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/60 rounded-xl p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {p.tenantName} · {formatBdt(p.amount)}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {p.payoutMethod.toUpperCase()} — {p.accountNumber} · Ref: {p.payoutRef}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePayoutRequestAction(p, 'approve')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Settle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePayoutRequestAction(p, 'reject')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-1.5 flex w-full sm:w-auto sm:inline-flex overflow-x-auto gap-1 shadow-sm">
        {[
          { key: 'isps', label: 'ISP Accounts & Payouts', icon: Building2 },
          { key: 'monthly', label: 'Monthly Statements', icon: Calendar },
          { key: 'ledger', label: 'Transaction Ledger', icon: Receipt },
          { key: 'gateways', label: 'SaaS Own Gateways & Fee Rules', icon: Sliders },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key as TabKey)}
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                activeTab === t.key
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ISP ACCOUNTS & PAYOUTS */}
      {activeTab === 'isps' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ISP Gateway Mode &amp; Settlement Balances
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign Global Gateway to ISPs without their own merchant account, inspect net payables, and process payouts
              </p>
            </div>
            <input
              type="text"
              placeholder="Search ISP name or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-64 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-medium"
            />
          </div>

          {/* Mobile App Card List */}
          <div className="md:hidden space-y-3">
            {filteredIsps.map((isp) => (
              <div
                key={isp.tenantId}
                className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{isp.tenantName}</p>
                    <p className="text-[11px] text-slate-400">Code: {isp.tenantCode} · {isp.txnCount} txns</p>
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleIspGatewayMode(isp, 'own')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                        isp.gatewayMode === 'own' ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'text-slate-500'
                      }`}
                    >
                      Own
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleIspGatewayMode(isp, 'global')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                        isp.gatewayMode === 'global' ? 'bg-blue-600 text-white' : 'text-slate-500'
                      }`}
                    >
                      Global
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-white dark:bg-slate-900 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] text-slate-400">Collected / Fees</p>
                    <p className="font-semibold text-slate-900 dark:text-white">{formatBdt(isp.grossCollected)}</p>
                    <p className="text-[10px] text-amber-600">Fees: {formatBdt(isp.gatewayFees + isp.platformFees)}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] text-slate-400">Net / Settled</p>
                    <p className="font-semibold text-blue-600 dark:text-blue-400">{formatBdt(isp.netPayable)}</p>
                    <p className="text-[10px] text-emerald-600">Paid: {formatBdt(isp.settledAmount)}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div>
                    <p className="text-[10px] text-slate-400">Pending Payable</p>
                    <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{formatBdt(isp.pendingBalance)}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isp.pendingBalance <= 0}
                    onClick={() => {
                      setPayoutTarget(isp);
                      setPayoutAmount(String(isp.pendingBalance));
                      setPayoutAccount(isp.businessPhone || '');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Settle / Pay</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 pr-4">ISP Company</th>
                  <th className="py-3 pr-4">Gateway Mode</th>
                  <th className="py-3 pr-4 text-right">Fee Override %</th>
                  <th className="py-3 pr-4 text-right">Collected</th>
                  <th className="py-3 pr-4 text-right">Fees</th>
                  <th className="py-3 pr-4 text-right">Net Payable</th>
                  <th className="py-3 pr-4 text-right">Settled</th>
                  <th className="py-3 pr-4 text-right">Pending Due</th>
                  <th className="py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredIsps.map((isp) => (
                  <tr key={isp.tenantId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{isp.tenantName}</div>
                      <div className="text-[11px] text-slate-400">Code: {isp.tenantCode} · {isp.txnCount} txns</div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => handleToggleIspGatewayMode(isp, 'own')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                            isp.gatewayMode === 'own'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          Own
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleIspGatewayMode(isp, 'global')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                            isp.gatewayMode === 'global'
                              ? 'bg-blue-600 text-white shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          Global
                        </button>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-right">
                      <input
                        type="number"
                        step="0.1"
                        placeholder={String(feeConfig.platformFeePct)}
                        defaultValue={isp.customPlatformFeePct ?? ''}
                        onBlur={(e) => {
                          const cur = isp.customPlatformFeePct === null ? '' : String(isp.customPlatformFeePct);
                          if (e.target.value !== cur) {
                            handleSaveFeeOverride(isp, e.target.value);
                          }
                        }}
                        className="w-20 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-right"
                        title="Custom platform fee % (leave empty for global default)"
                      />
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatBdt(isp.grossCollected)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums text-amber-600">{formatBdt(isp.gatewayFees + isp.platformFees)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums font-semibold text-blue-600">{formatBdt(isp.netPayable)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums text-emerald-600">{formatBdt(isp.settledAmount)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                      {formatBdt(isp.pendingBalance)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        disabled={isp.pendingBalance <= 0}
                        onClick={() => {
                          setPayoutTarget(isp);
                          setPayoutAmount(String(isp.pendingBalance));
                          setPayoutAccount(isp.businessPhone || '');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Settle / Pay</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: MONTHLY STATEMENTS */}
      {activeTab === 'monthly' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Monthly Settlement Breakdown</h2>
            <p className="text-xs text-slate-500 mt-0.5">Total funds collected, charges, payouts, and unpaid balances per month</p>
          </div>

          {/* Mobile Monthly Cards */}
          <div className="md:hidden space-y-3">
            {(data?.monthlySummary || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No monthly data recorded yet.</p>
            ) : (
              data?.monthlySummary.map((m) => (
                <div key={m.billingMonth} className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white">{m.billingMonth}</span>
                    <span className="text-xs text-slate-500">{m.txnCount} txns</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><span className="text-slate-400">Gross:</span> <strong className="text-slate-900 dark:text-white">{formatBdt(m.grossCollected)}</strong></div>
                    <div><span className="text-slate-400">Net:</span> <strong className="text-blue-600">{formatBdt(m.netPayable)}</strong></div>
                    <div><span className="text-slate-400">Settled:</span> <strong className="text-emerald-600">{formatBdt(m.settledAmount)}</strong></div>
                    <div><span className="text-slate-400">Pending:</span> <strong className="text-rose-600">{formatBdt(m.pendingBalance)}</strong></div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 pr-4">Billing Month</th>
                  <th className="py-3 pr-4 text-right">Transactions</th>
                  <th className="py-3 pr-4 text-right">Gross Collected</th>
                  <th className="py-3 pr-4 text-right">Gateway Fees</th>
                  <th className="py-3 pr-4 text-right">Platform Fees</th>
                  <th className="py-3 pr-4 text-right">ISP Net Payable</th>
                  <th className="py-3 pr-4 text-right">Settled</th>
                  <th className="py-3 text-right">Pending Liability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.monthlySummary || []).length === 0 ? (
                  <tr><td colSpan={8} className="py-8 text-center text-xs text-slate-400">No monthly data recorded yet.</td></tr>
                ) : (
                  data?.monthlySummary.map((m) => (
                    <tr key={m.billingMonth}>
                      <td className="py-3 pr-4 font-bold text-slate-900 dark:text-white">{m.billingMonth}</td>
                      <td className="py-3 pr-4 text-right">{m.txnCount}</td>
                      <td className="py-3 pr-4 text-right">{formatBdt(m.grossCollected)}</td>
                      <td className="py-3 pr-4 text-right text-amber-600">{formatBdt(m.gatewayFees ?? 0)}</td>
                      <td className="py-3 pr-4 text-right text-indigo-600">{formatBdt(m.platformFees ?? 0)}</td>
                      <td className="py-3 pr-4 text-right font-semibold text-blue-600">{formatBdt(m.netPayable)}</td>
                      <td className="py-3 pr-4 text-right text-emerald-600">{formatBdt(m.settledAmount)}</td>
                      <td className="py-3 text-right font-bold">{formatBdt(m.pendingBalance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: TRANSACTION LEDGER */}
      {activeTab === 'ledger' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Global Gateway Collection Audit Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">Every verified payment routed through SaaS Global Gateway</p>
          </div>

          {/* Mobile Ledger Cards */}
          <div className="md:hidden space-y-3">
            {(data?.ledger || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No Global Gateway transactions yet.</p>
            ) : (
              data?.ledger.map((l) => (
                <div key={l.id} className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{l.tenantName}</p>
                      <p className="text-[11px] text-slate-500">{l.customerName} · {l.gatewayTrxId}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      l.settlementStatus === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
                    }`}>{l.settlementStatus}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    <span className="text-slate-500 uppercase font-semibold">{l.gateway} · Gross {formatBdt(l.grossAmount)}</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400">Net {formatBdt(l.netIspAmount)}</span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-slate-500 font-semibold">
                  <th className="py-3 pr-3">Date</th>
                  <th className="py-3 pr-3">ISP Company</th>
                  <th className="py-3 pr-3">Customer</th>
                  <th className="py-3 pr-3">Gateway / TrxID</th>
                  <th className="py-3 pr-3 text-right">Gross</th>
                  <th className="py-3 pr-3 text-right">Fees</th>
                  <th className="py-3 pr-3 text-right">Net ISP</th>
                  <th className="py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.ledger || []).length === 0 ? (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-400">No Global Gateway transactions yet.</td></tr>
                ) : (
                  data?.ledger.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 pr-3 text-slate-500">{l.createdAt}</td>
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">{l.tenantName}</td>
                      <td className="py-3 pr-3">{l.customerName}</td>
                      <td className="py-3 pr-3">
                        <span className="uppercase font-bold">{l.gateway}</span> · {l.gatewayTrxId}
                      </td>
                      <td className="py-3 pr-3 text-right">{formatBdt(l.grossAmount)}</td>
                      <td className="py-3 pr-3 text-right text-amber-600">
                        {formatBdt((l.gatewayFeeAmount ?? 0) + (l.platformFeeAmount ?? 0))}
                      </td>
                      <td className="py-3 pr-3 text-right font-bold text-blue-600">{formatBdt(l.netIspAmount)}</td>
                      <td className="py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            l.settlementStatus === 'pending'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {l.settlementStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PLATFORM OWN GATEWAYS & FEE RULES */}
      {activeTab === 'gateways' && (
        <form onSubmit={handleSavePlatformConfig} className="space-y-6">
          {/* Fee & Payout Rules */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Global Gateway Charges &amp; Settlement Rules
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure gateway deduction percentages and SaaS service fee applied when ISPs collect via your Global Gateway
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">bKash Charge (%)</label>
                <input
                  type="number"
                  step="0.01"
                  value={feeConfig.bkashChargePct}
                  onChange={(e) => setFeeConfig({ ...feeConfig, bkashChargePct: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">SSLCommerz Charge (%)</label>
                <input
                  type="number"
                  step="0.01"
                  value={feeConfig.sslChargePct}
                  onChange={(e) => setFeeConfig({ ...feeConfig, sslChargePct: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">ShurjoPay Charge (%)</label>
                <input
                  type="number"
                  step="0.01"
                  value={feeConfig.surjopayChargePct}
                  onChange={(e) => setFeeConfig({ ...feeConfig, surjopayChargePct: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Platform Service Fee (%)</label>
                <input
                  type="number"
                  step="0.01"
                  value={feeConfig.platformFeePct}
                  onChange={(e) => setFeeConfig({ ...feeConfig, platformFeePct: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Min Payout (BDT)</label>
                <input
                  type="number"
                  step="1"
                  value={feeConfig.minPayoutAmount}
                  onChange={(e) => setFeeConfig({ ...feeConfig, minPayoutAmount: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Settlement Cycle</label>
                <select
                  value={feeConfig.payoutCycle}
                  onChange={(e) => setFeeConfig({ ...feeConfig, payoutCycle: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                >
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Bi-Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
            </div>
          </div>

          {/* SaaS Platform Gateways */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {gateways.map((gw) => {
              const title =
                gw.gateway === 'bkash' ? 'bKash Tokenized Checkout' : gw.gateway === 'ssl' ? 'SSLCommerz PGW' : 'ShurjoPay PGW';
              return (
                <div
                  key={gw.gateway}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4"
                >
                  <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-blue-600" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
                    </div>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <ModernCheckbox
                        checked={gw.isEnabled}
                        onChange={(checked) => updateGatewayField(gw.gateway, { isEnabled: checked })}
                        ariaLabel="Active"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Active</span>
                    </label>
                  </div>

                  {gw.gateway === 'bkash' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">App Key</label>
                        <input
                          type="text"
                          value={gw.credentials.appKey || ''}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'appKey', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">App Secret</label>
                        <input
                          type="password"
                          value={gw.credentials.appSecret || ''}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'appSecret', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Username</label>
                          <input
                            type="text"
                            value={gw.credentials.username || ''}
                            onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'username', credVal: e.target.value })}
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Password</label>
                          <input
                            type="password"
                            value={gw.credentials.password || ''}
                            onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'password', credVal: e.target.value })}
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {gw.gateway === 'ssl' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Store ID</label>
                        <input
                          type="text"
                          value={gw.credentials.store_id || ''}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'store_id', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Store Password</label>
                        <input
                          type="password"
                          value={gw.credentials.store_passwd || ''}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'store_passwd', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  {gw.gateway === 'surjopay' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Order Prefix</label>
                        <input
                          type="text"
                          value={gw.credentials.prefix || 'NOK'}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'prefix', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Merchant Username</label>
                        <input
                          type="text"
                          value={gw.credentials.username || ''}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'username', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Merchant Password</label>
                        <input
                          type="password"
                          value={gw.credentials.password || ''}
                          onChange={(e) => updateGatewayField(gw.gateway, { credKey: 'password', credVal: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <ModernCheckbox
                        checked={Boolean(gw.credentials.sandbox)}
                        onChange={(checked) => updateGatewayField(gw.gateway, { credKey: 'sandbox', credVal: checked })}
                        ariaLabel="Sandbox Mode"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Sandbox Mode</span>
                    </label>
                    <button
                      type="button"
                      disabled={testingGw === gw.gateway}
                      onClick={() => handleTestGateway(gw.gateway)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50"
                    >
                      <Play className="w-3 h-3 text-blue-600" />
                      <span>Test ৳10</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>Save Platform Gateways &amp; Fee Rules</span>
            </button>
          </div>
        </form>
      )}

      {/* Settle / Payout Modal */}
      {payoutTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreatePayout}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Settle Payout — {payoutTarget.tenantName}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pending Balance: {formatBdt(payoutTarget.pendingBalance)}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Payout Amount (BDT)</label>
              <input
                type="number"
                step="0.01"
                required
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Method</label>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="bank">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Account Number</label>
                <input
                  type="text"
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Bank / MFS TrxID</label>
              <input
                type="text"
                required
                placeholder="e.g. BKASH992381"
                value={payoutTrxRef}
                onChange={(e) => setPayoutTrxRef(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Notes</label>
              <input
                type="text"
                value={payoutNotes}
                onChange={(e) => setPayoutNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPayoutTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPayout}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm disabled:opacity-50"
              >
                <Wallet className="w-4 h-4" />
                <span>Confirm Settlement</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
