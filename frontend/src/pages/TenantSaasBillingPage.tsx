import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  CreditCard,
  Wallet,
  MessageSquare,
  Receipt,
  ArrowUpRight,
  Download,
  RefreshCw,
  CheckCircle2,
  Clock,
  Send,
  Copy,
  ShieldCheck,
  TrendingUp,
  Coins,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { toSafeHref } from '@/lib/urlSafety';
import { useToastContext } from '@/contexts/ToastContext';
import { useAuthStore } from '@/stores/authStore';
import { saasFinanceService, TenantSaasBillingSummary } from '@/services/saas-finance.service';

type TabKey = 'subscription' | 'global-gateway' | 'sms-wallet';

const formatBdt = (n: number) => `৳${Number(n || 0).toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function TenantSaasBillingPage() {
  const toast = useToastContext();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') === 'sms' ? 'sms-wallet' : 'subscription') as TabKey;

  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [data, setData] = useState<TenantSaasBillingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Pay SaaS invoice modal
  const [payingInvoice, setPayingInvoice] = useState<TenantSaasBillingSummary['invoices'][0] | null>(null);
  const [selectedGateway, setSelectedGateway] = useState('bkash');
  const [submittingPay, setSubmittingPay] = useState(false);

  // Request Payout modal
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<'bkash' | 'nagad' | 'bank'>('bkash');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  // SMS Topup state
  const [smsTopupAmount, setSmsTopupAmount] = useState('500');
  const [submittingSms, setSubmittingSms] = useState(false);

  const loadData = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await saasFinanceService.getTenantBillingSummary();
      setData(res);
      if (res.paymentMethods?.length > 0 && !res.paymentMethods.some((m) => m.gateway === selectedGateway)) {
        setSelectedGateway(res.paymentMethods[0].gateway);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Service temporarily unavailable. Please try again later.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    const status = searchParams.get('status');
    const trxId = searchParams.get('trx_id');
    if (status === 'success') {
      toast.success(`Payment verified successfully${trxId ? ` (TrxID: ${trxId})` : ''}`);
      useAuthStore.getState().refreshMe();
    } else if (status === 'failed') {
      toast.error('Payment was not completed. Please try again.');
    }
  }, []);

  const handleOnlineInvoicePay = async (targetInvoice?: TenantSaasBillingSummary['invoices'][0] | null) => {
    const inv = targetInvoice || payingInvoice;
    if (!inv) return;
    setSubmittingPay(true);
    try {
      const res = await saasFinanceService.paySaasInvoice(Number(inv.id), selectedGateway);
      if (res?.payment_url && (/^https?:\/\//i.test(res.payment_url) || (res.payment_url.startsWith('/') && !res.payment_url.startsWith('//')))) {
        window.location.href = res.payment_url;
        return;
      }
      toast.error('Unable to open payment checkout');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate payment');
    } finally {
      setSubmittingPay(false);
    }
  };

  const handlePayFromGlobalBalance = async (invoiceId: number) => {
    setSubmittingPay(true);
    try {
      const res = await saasFinanceService.paySaasInvoiceFromGlobal(invoiceId);
      toast.success(res?.message || 'Invoice settled from Global Gateway balance');
      setPayingInvoice(null);
      await useAuthStore.getState().refreshMe();
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to settle invoice from Global balance');
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payoutAmount);
    if (!amt || amt <= 0 || !payoutAccount.trim()) {
      toast.error('Please enter a valid amount and account number');
      return;
    }
    setSubmittingPayout(true);
    try {
      const res = await saasFinanceService.requestTenantPayout({
        amount: amt,
        payoutMethod,
        accountNumber: payoutAccount.trim(),
        notes: payoutNotes.trim(),
      });
      toast.success(res?.message || 'Payout request submitted');
      setPayoutOpen(false);
      setPayoutAmount('');
      setPayoutNotes('');
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to submit payout request');
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handleBuySmsOnline = async () => {
    const amt = Number(smsTopupAmount);
    if (!amt || amt < 50) {
      toast.error('Minimum SMS topup is ৳50');
      return;
    }
    setSubmittingSms(true);
    try {
      const res = await saasFinanceService.initiateSmsTopup(amt, selectedGateway);
      if (res?.payment_url && (/^https?:\/\//i.test(res.payment_url) || (res.payment_url.startsWith('/') && !res.payment_url.startsWith('//')))) {
        window.location.href = res.payment_url;
        return;
      }
      toast.error('Unable to start SMS credit checkout');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate SMS topup');
    } finally {
      setSubmittingSms(false);
    }
  };

  const handleBuySmsFromGlobal = async () => {
    const amt = Number(smsTopupAmount);
    if (!amt || amt < 50) {
      toast.error('Minimum conversion amount is ৳50');
      return;
    }
    setSubmittingSms(true);
    try {
      const res = await saasFinanceService.buySmsFromGlobal(amt);
      toast.success(res?.message || 'SMS credit added from Global Gateway balance');
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to convert Global balance');
    } finally {
      setSubmittingSms(false);
    }
  };

  const exportMonthlyCsv = () => {
    if (!data?.globalGateway?.ledger?.length) {
      toast.error('No transactions to export');
      return;
    }
    const headers = ['Date', 'Month', 'Customer', 'Gateway', 'TrxID', 'Gross', 'Fees', 'Net Payable', 'Status'];
    const rows = data.globalGateway.ledger.map((l) => [
      l.createdAt,
      l.billingMonth,
      `${l.customerName} (${l.customerCode})`,
      l.gateway,
      l.gatewayTrxId,
      l.grossAmount,
      l.totalFee ?? 0,
      l.netIspAmount,
      l.settlementStatus,
    ]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `global-gateway-statement-${data.subscription.tenantCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="w-full min-w-0 flex items-center justify-center py-24">
        <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
      </div>
    );
  }

  const sub = data?.subscription;
  const gg = data?.globalGateway;
  const sms = data?.smsWallet;
  const pendingBal = gg?.summary?.pendingBalance ?? 0;
  const isAccountSuspended = Boolean(sub?.isSuspended || sub?.status === 'suspended' || sub?.status === 'expired');
  const unpaidInvoices = (data?.invoices || []).filter((inv) => inv.status !== 'paid' && inv.balanceDue > 0);
  const totalDueAmount = unpaidInvoices.reduce((sum, inv) => sum + Number(inv.balanceDue || 0), 0);

  const renderPayInvoiceModal = () => {
    if (!payingInvoice) return null;
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Pay Subscription Bill</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">{payingInvoice.invoiceNo}</p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300 border border-rose-200/80 dark:border-rose-500/20">
              {payingInvoice.status}
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#090D16] border border-slate-200/80 dark:border-white/10 rounded-xl p-4 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Payable Amount</span>
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatBdt(payingInvoice.balanceDue)}
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Select Payment Method
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(data?.paymentMethods?.length ? data.paymentMethods : [{ gateway: 'bkash', label: 'bKash' }]).map((pm) => (
                <button
                  key={pm.gateway}
                  type="button"
                  onClick={() => setSelectedGateway(pm.gateway)}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all ${
                    selectedGateway === pm.gateway
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:border-blue-500/60 dark:text-blue-300'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>
          </div>

          {pendingBal >= payingInvoice.balanceDue && (
            <button
              type="button"
              disabled={submittingPay}
              onClick={() => handlePayFromGlobalBalance(Number(payingInvoice.id))}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span className="tabular-nums">Pay Instantly from Wallet Balance ({formatBdt(pendingBal)})</span>
            </button>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setPayingInvoice(null)}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingPay}
              onClick={() => handleOnlineInvoicePay()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              <CreditCard className="w-4 h-4" />
              <span>{submittingPay ? 'Redirecting...' : 'Proceed to Pay'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (isAccountSuspended && sub) {
    const expiredDateLabel = sub.expiresAt || sub.nextBillingDate || sub.trialEndsAt || '—';
    const activeInvoice = unpaidInvoices[0] || null;
    const methods = data?.paymentMethods?.length ? data.paymentMethods : [{ gateway: 'bkash', label: 'bKash' }];

    return (
      <div className="w-full max-w-[450px] mx-auto relative">
        {/* 3D Layered Depth Backing Plate */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
        />

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="relative w-full bg-white dark:bg-[#141a24] rounded-[26px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] p-6 sm:p-7 space-y-5"
        >
          {/* Top 3D Icon, ISP Name & Expired Title */}
          <div className="text-center space-y-2.5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-b from-rose-50 to-rose-100/80 dark:from-rose-500/20 dark:to-rose-500/10 border border-rose-200/90 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 shadow-[0_10px_20px_-6px_rgba(244,63,94,0.3),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_24px_-6px_rgba(244,63,94,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" />
            </div>

            {sub.tenantName && (
              <div className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-white/[0.06] text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] dark:shadow-none">
                {sub.tenantName}
              </div>
            )}

            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Account Expired
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Your subscription expired on{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">{expiredDateLabel}</span>.
              Pay your bill below to restore access.
            </p>
          </div>

          {/* 3D Inset Bill Summary Box */}
          <div className="rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.04)] dark:shadow-[inset_0_2px_6px_rgba(0,0,0,0.45)] p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">ISP Name</span>
              <span className="font-bold text-slate-900 dark:text-white text-right truncate">{sub.tenantName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Plan</span>
              <span className="font-semibold text-slate-900 dark:text-white">{sub.packageName}</span>
            </div>
            {activeInvoice && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Invoice</span>
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{activeInvoice.invoiceNo}</span>
              </div>
            )}
            <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/80 dark:border-white/[0.07]">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Amount Due</span>
              <span className="text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                {formatBdt(activeInvoice ? activeInvoice.balanceDue : totalDueAmount)}
              </span>
            </div>
          </div>

          {activeInvoice ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                  Pay With
                </label>
                <div className={`grid gap-2 ${methods.length === 1 ? 'grid-cols-1' : methods.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {methods.map((pm) => (
                    <button
                      key={pm.gateway}
                      type="button"
                      onClick={() => setSelectedGateway(pm.gateway)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all ${
                        selectedGateway === pm.gateway
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:border-blue-500 dark:text-blue-300 shadow-[0_6px_14px_-4px_rgba(37,99,235,0.28),inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[0_6px_16px_-4px_rgba(37,99,235,0.35),inset_0_1px_0_rgba(255,255,255,0.1)]'
                          : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#1a2230] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 shadow-[0_2px_6px_-2px_rgba(15,23,42,0.08)]'
                      }`}
                    >
                      {pm.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={submittingPay}
                onClick={() => handleOnlineInvoicePay(activeInvoice)}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 hover:from-blue-500 hover:to-blue-700 text-white font-semibold text-sm shadow-[0_12px_26px_-6px_rgba(37,99,235,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all active:scale-[0.99] disabled:opacity-50"
              >
                <CreditCard className="w-4 h-4" />
                <span className="tabular-nums">
                  {submittingPay ? 'Redirecting...' : `Pay Now (${formatBdt(activeInvoice.balanceDue)})`}
                </span>
              </button>

              {pendingBal >= activeInvoice.balanceDue && (
                <button
                  type="button"
                  disabled={submittingPay}
                  onClick={() => handlePayFromGlobalBalance(Number(activeInvoice.id))}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-600 hover:to-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-[0_10px_22px_-6px_rgba(16,185,129,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] transition-all disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span className="tabular-nums">Pay from Wallet Balance ({formatBdt(pendingBal)})</span>
                </button>
              )}
            </div>
          ) : (
            <p className="text-center text-xs text-slate-500 dark:text-slate-400 py-2">
              No pending invoice found. Please contact billing support or refresh status.
            </p>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-white/[0.08] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Extends validity to 10th of next month</span>
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<CreditCard className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Subscription, Payouts & SMS"
        subtitle="Manage your subscription bills, online collection settlements, and SMS credit wallet"
        badge={sub?.packageName || 'Active Plan'}
        actions={
          <div className="flex items-center gap-2.5">
            {sub?.publicPayLink && (
              <button
                type="button"
                onClick={() => {
                  const full = `${window.location.origin}${sub.publicPayLink}`;
                  navigator.clipboard.writeText(full);
                  toast.success('Customer pay link copied');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 text-blue-600" />
                <span>Copy Customer Pay Link</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-1.5 flex w-full sm:w-auto sm:inline-flex overflow-x-auto gap-1 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab('subscription')}
          className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'subscription'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Receipt className="w-4 h-4" />
          <span>Subscription &amp; Bills</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('global-gateway')}
          className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'global-gateway'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Gateway &amp; Settlements</span>
          {pendingBal > 0 && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${activeTab === 'global-gateway' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'}`}>
              {formatBdt(pendingBal)}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sms-wallet')}
          className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'sms-wallet'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>SMS Credit Wallet</span>
        </button>
      </div>

      {/* TAB 1: SAAS SUBSCRIPTION & INVOICES */}
      {activeTab === 'subscription' && sub && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Current Plan</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">{sub.packageName}</p>
              <p className="text-xs text-blue-600 dark:text-blue-400 mt-1 font-medium">
                {formatBdt(sub.packagePrice)} / {sub.billingCycle}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Account Status</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 capitalize">{sub.status}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Next cycle: {sub.nextBillingDate || sub.trialEndsAt || 'Configured by billing'}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Customer Quota</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                {sub.usage.customers.toLocaleString()} / {sub.usage.maxCustomers.toLocaleString()}
              </p>
              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full"
                  style={{ width: `${Math.min(100, Math.round((sub.usage.customers / Math.max(1, sub.usage.maxCustomers)) * 100))}%` }}
                />
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Payment Gateway Mode</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                {gg?.gatewayMode === 'global' ? 'Managed Gateway' : 'Own Merchant API'}
              </p>
              {toSafeHref(sub.publicPayLink) ? (
                <a
                  href={toSafeHref(sub.publicPayLink)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 mt-1 hover:underline"
                >
                  <span>Open Public Pay Page</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : null}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Subscription Invoices
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pay due subscription invoices online via bKash, SSLCommerz, ShurjoPay, or your settled wallet balance
                </p>
              </div>
            </div>

            <div className="md:hidden space-y-3">
              {data.invoices.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No subscription invoices generated yet.</p>
              ) : (
                data.invoices.map((inv) => (
                  <div key={inv.id} className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{inv.invoiceNo}</p>
                        <p className="text-[11px] text-slate-500">{inv.packageName} · Due {inv.dueDate || '—'}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        inv.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : inv.status === 'overdue' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'
                      }`}>{inv.status}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <div>
                        <span className="text-slate-400">Amount:</span> <strong className="text-slate-900 dark:text-white">{formatBdt(inv.amount)}</strong>
                        {inv.balanceDue > 0 && <span className="ml-2 text-rose-600 font-bold">Due {formatBdt(inv.balanceDue)}</span>}
                      </div>
                      {inv.status !== 'paid' && inv.balanceDue > 0 && (
                        <button
                          type="button"
                          onClick={() => setPayingInvoice(inv)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 text-white font-semibold"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Pay Now</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 pr-4">Invoice No</th>
                    <th className="py-3 pr-4">Plan</th>
                    <th className="py-3 pr-4 text-right">Amount</th>
                    <th className="py-3 pr-4 text-right">Due</th>
                    <th className="py-3 pr-4">Due Date</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.invoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                        No subscription invoices generated yet.
                      </td>
                    </tr>
                  ) : (
                    data.invoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-white">{inv.invoiceNo}</td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">{inv.packageName}</td>
                        <td className="py-3 pr-4 text-right font-semibold">{formatBdt(inv.amount)}</td>
                        <td className="py-3 pr-4 text-right font-semibold text-rose-600 dark:text-rose-400">
                          {formatBdt(inv.balanceDue)}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-500">{inv.dueDate || '—'}</td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              inv.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : inv.status === 'overdue'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            }`}
                          >
                            {inv.status === 'paid' ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                            {inv.status.toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          {inv.status !== 'paid' && inv.balanceDue > 0 ? (
                            <button
                              type="button"
                              onClick={() => setPayingInvoice(inv)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-all"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Pay Now</span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {inv.paymentMethod ? `${inv.paymentMethod} (${inv.transactionRef || 'OK'})` : 'Settled'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GLOBAL GATEWAY EARNINGS & SETTLEMENTS */}
      {activeTab === 'global-gateway' && gg && (
        <div className="space-y-6">
          {/* Transparent 5-Card Money Accounting */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Collected (Gross)</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">{formatBdt(gg.summary.grossCollected)}</p>
              <p className="text-[11px] text-slate-500 mt-1">Customer bills received via managed gateway</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Gateway &amp; Service Fees</p>
              <p className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">{formatBdt(gg.summary.totalFees)}</p>
              <p className="text-[11px] text-slate-500 mt-1">Transparent per-transaction deductions</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Net Payable</p>
              <p className="text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">{formatBdt(gg.summary.netPayable)}</p>
              <p className="text-[11px] text-slate-500 mt-1">Your net share after fees</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Already Settled / Paid</p>
              <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{formatBdt(gg.summary.settledAmount)}</p>
              <p className="text-[11px] text-slate-500 mt-1">Sent via payout or bill adjustment</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Available to Receive</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{formatBdt(gg.summary.pendingBalance)}</p>
              </div>
              <button
                type="button"
                disabled={gg.summary.pendingBalance < gg.minPayoutAmount}
                onClick={() => {
                  setPayoutAmount(String(gg.summary.pendingBalance));
                  setPayoutOpen(true);
                }}
                className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors disabled:opacity-50"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Request Payout</span>
              </button>
            </div>
          </div>

          {/* Monthly Statement Breakdown */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Monthly Settlement Summary
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Month-by-month breakdown of collections, charges, payouts, and remaining payable balance
                </p>
              </div>
              <button
                type="button"
                onClick={exportMonthlyCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV Statement</span>
              </button>
            </div>

            <div className="md:hidden space-y-3">
              {gg.monthly.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No managed gateway collections recorded yet.</p>
              ) : (
                gg.monthly.map((m) => (
                  <div key={m.billingMonth} className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">{m.billingMonth}</span>
                      <span className="text-slate-500">{m.txnCount} txns</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><span className="text-slate-400">Gross:</span> <strong>{formatBdt(m.grossCollected)}</strong></div>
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
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 pr-4">Month</th>
                    <th className="py-3 pr-4 text-right">Txns</th>
                    <th className="py-3 pr-4 text-right">Collected (Gross)</th>
                    <th className="py-3 pr-4 text-right">Fees</th>
                    <th className="py-3 pr-4 text-right">Net Payable</th>
                    <th className="py-3 pr-4 text-right">Settled</th>
                    <th className="py-3 text-right">Pending Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {gg.monthly.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-slate-400">
                        No managed gateway collections recorded yet.
                      </td>
                    </tr>
                  ) : (
                    gg.monthly.map((m) => (
                      <tr key={m.billingMonth}>
                        <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-white">{m.billingMonth}</td>
                        <td className="py-3 pr-4 text-right">{m.txnCount}</td>
                        <td className="py-3 pr-4 text-right">{formatBdt(m.grossCollected)}</td>
                        <td className="py-3 pr-4 text-right text-amber-600">{formatBdt(m.totalFees ?? 0)}</td>
                        <td className="py-3 pr-4 text-right font-semibold text-blue-600">{formatBdt(m.netPayable)}</td>
                        <td className="py-3 pr-4 text-right text-emerald-600">{formatBdt(m.settledAmount)}</td>
                        <td className="py-3 text-right font-bold text-slate-900 dark:text-white">{formatBdt(m.pendingBalance)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payout History + Transaction Ledger */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Payout &amp; Settlement History</h2>
                <p className="text-xs text-slate-500 mt-0.5">Transfers &amp; balance adjustments processed by platform</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-slate-500">
                      <th className="py-2.5 pr-3">Ref</th>
                      <th className="py-2.5 pr-3">Method</th>
                      <th className="py-2.5 pr-3 text-right">Amount</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {gg.payouts.length === 0 ? (
                      <tr><td colSpan={4} className="py-6 text-center text-slate-400">No payouts yet</td></tr>
                    ) : (
                      gg.payouts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3 font-semibold">{p.payoutRef}</td>
                          <td className="py-2.5 pr-3 uppercase">{p.payoutMethod.replace(/_/g, ' ')}</td>
                          <td className="py-2.5 pr-3 text-right font-semibold">{formatBdt(p.amount)}</td>
                          <td className="py-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              p.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : p.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'
                            }`}>{p.status}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Recent Collection Ledger</h2>
                <p className="text-xs text-slate-500 mt-0.5">Individual customer bills collected on your behalf</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-slate-500">
                      <th className="py-2.5 pr-3">Customer</th>
                      <th className="py-2.5 pr-3">Gateway</th>
                      <th className="py-2.5 pr-3 text-right">Gross</th>
                      <th className="py-2.5 pr-3 text-right">Net</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {gg.ledger.length === 0 ? (
                      <tr><td colSpan={5} className="py-6 text-center text-slate-400">No ledger entries yet</td></tr>
                    ) : (
                      gg.ledger.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-slate-900 dark:text-white">{l.customerName}</div>
                            <div className="text-[10px] text-slate-400">{l.gatewayTrxId}</div>
                          </td>
                          <td className="py-2.5 pr-3 uppercase">{l.gateway}</td>
                          <td className="py-2.5 pr-3 text-right">{formatBdt(l.grossAmount)}</td>
                          <td className="py-2.5 pr-3 text-right font-semibold text-blue-600">{formatBdt(l.netIspAmount)}</td>
                          <td className="py-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              l.settlementStatus === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
                            }`}>{l.settlementStatus}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: GLOBAL SMS WALLET */}
      {activeTab === 'sms-wallet' && sms && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">SMS Gateway Mode</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                {sms.smsMode === 'global' ? 'Managed SMS Pool' : 'Own SMS API'}
              </p>
              <p className="text-xs text-slate-500 mt-1">Per SMS Rate: {formatBdt(sms.ratePerSms)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Available SMS Wallet</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{formatBdt(sms.balance)}</p>
              <p className="text-xs text-slate-500 mt-1">
                Approx. {sms.ratePerSms > 0 ? Math.floor(sms.balance / sms.ratePerSms).toLocaleString() : 0} SMS parts remaining
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Top Up SMS Credit (BDT)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={50}
                  value={smsTopupAmount}
                  onChange={(e) => setSmsTopupAmount(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
                />
                <button
                  type="button"
                  disabled={submittingSms}
                  onClick={handleBuySmsOnline}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  Buy Online
                </button>
              </div>
              {pendingBal >= 50 && (
                <button
                  type="button"
                  disabled={submittingSms}
                  onClick={handleBuySmsFromGlobal}
                  className="w-full px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100"
                >
                  <Coins className="w-3.5 h-3.5 inline mr-1" />
                  Convert from Wallet Balance ({formatBdt(pendingBal)})
                </button>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">SMS Credit Transactions</h2>
              <p className="text-xs text-slate-500 mt-0.5">Credit topups, automatic SMS deductions, and refunds</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-4">Date</th>
                    <th className="py-2.5 pr-4">Type</th>
                    <th className="py-2.5 pr-4 text-right">Amount</th>
                    <th className="py-2.5 pr-4 text-right">SMS Count</th>
                    <th className="py-2.5 pr-4 text-right">Balance After</th>
                    <th className="py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sms.transactions.length === 0 ? (
                    <tr><td colSpan={6} className="py-6 text-center text-xs text-slate-400">No SMS credit activity yet.</td></tr>
                  ) : (
                    sms.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 pr-4 text-xs text-slate-500">{tx.createdAt}</td>
                        <td className="py-2.5 pr-4 text-xs font-semibold uppercase">{tx.txnType.replace('_', ' ')}</td>
                        <td className="py-2.5 pr-4 text-right font-semibold">{formatBdt(tx.amount)}</td>
                        <td className="py-2.5 pr-4 text-right">{tx.smsCount}</td>
                        <td className="py-2.5 pr-4 text-right font-semibold">{formatBdt(tx.balanceAfter)}</td>
                        <td className="py-2.5 text-xs text-slate-500">{tx.notes}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Pay Invoice Modal */}
      {renderPayInvoiceModal()}

      {/* Request Payout Modal */}
      {payoutOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleRequestPayout}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Request Settlement Payout</h3>
              <p className="text-xs text-slate-500 mt-0.5">Available balance: {formatBdt(pendingBal)}</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Amount (BDT)</label>
              <input
                type="number"
                step="0.01"
                required
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Payout Method</label>
              <select
                value={payoutMethod}
                onChange={(e) => setPayoutMethod(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
              >
                <option value="bkash">bKash Merchant / Personal</option>
                <option value="nagad">Nagad</option>
                <option value="bank">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Account / Wallet Number
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 017XXXXXXXX or Bank A/C details"
                value={payoutAccount}
                onChange={(e) => setPayoutAccount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Note (Optional)</label>
              <input
                type="text"
                value={payoutNotes}
                onChange={(e) => setPayoutNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
              />
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPayoutOpen(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPayout}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>Submit Request</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
