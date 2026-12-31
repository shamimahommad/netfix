import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CreditCard,
  Minus,
  Plus,
  Wallet,
  Calendar,
  Package,
  Receipt,
  CheckCircle2,
  Loader2,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import {
  customerPortalService,
  CustomerDashboardData,
  CustomerInvoiceItem,
  PaymentMethodItem,
} from '@/services/customer-portal.service';
import { formatInvoiceIdDisplay } from '@/lib/formatInvoiceId';
import { PortalSkeleton } from '@/components/customer-portal';
import MfsAutoPayPanel from '@/components/payments/MfsAutoPayPanel';

function formatDate(s: string | null): string {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

function formatAmount(n: number): string {
  return Number(n).toLocaleString();
}

const STUDIO_CARD =
  'bg-white dark:bg-[#141a24] rounded-[24px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_14px_34px_-14px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_18px_44px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]';

export default function CustomerPayBillPage() {
  const [searchParams] = useSearchParams();
  const modeParam = searchParams.get('mode');
  const invoiceIdParam = searchParams.get('invoiceId');
  const initialMode =
    modeParam === 'wallet_topup'
      ? 'wallet_topup'
      : modeParam === 'invoice' || invoiceIdParam
      ? 'invoice'
      : modeParam === 'custom'
      ? 'custom'
      : 'renew';
  const [data, setData] = useState<CustomerDashboardData | null>(null);
  const [invoices, setInvoices] = useState<CustomerInvoiceItem[]>([]);
  const [months, setMonths] = useState(1);
  const [mode, setMode] = useState<'renew' | 'wallet_topup' | 'invoice' | 'custom'>(initialMode);
  const [customAmount, setCustomAmount] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<CustomerInvoiceItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [mfsSinceTs] = useState<number>(() => Math.floor(Date.now() / 1000) - 180);
  const [mfsMatchedInfo, setMfsMatchedInfo] = useState<{ trx_id?: string; amount?: number; gateway?: string } | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      customerPortalService.getDashboard(),
      customerPortalService.getInvoices(1, 50),
      customerPortalService.getPaymentMethods(),
    ])
      .then(([dashRes, invRes, methods]) => {
        setData(dashRes.data);
        const invList = invRes.data || [];
        setInvoices(invList);
        if (invoiceIdParam) {
          const matched = invList.find((inv) => String(inv.invoiceId) === String(invoiceIdParam));
          if (matched && (matched.balanceDue ?? 0) > 0) {
            setSelectedInvoice(matched);
            setMode('invoice');
          }
        }
        setPaymentMethods(Array.isArray(methods) ? methods : []);
      })
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  const planPrice = data?.planPrice ?? 0;
  const walletBalance = data?.walletBalance ?? 0;
  const balanceDue = data?.balance ?? 0;
  const dueBalanceAmount = balanceDue > 0 ? balanceDue : 0;
  const currentPackage = data?.packageName || '—';
  const expiryDate = data?.expiryDate ?? null;

  const outstandingInvoices = invoices.filter((inv) => (inv.balanceDue ?? 0) > 0);

  const getAmountForPayment = (): number => {
    if (mode === 'invoice' && selectedInvoice && (selectedInvoice.balanceDue ?? 0) > 0) {
      return selectedInvoice.balanceDue ?? 0;
    }
    if ((mode === 'custom' || mode === 'wallet_topup') && customAmount) {
      const n = parseFloat(customAmount.replace(/,/g, ''));
      return isNaN(n) || n < 1 ? 0 : Math.round(n);
    }
    if (mode === 'wallet_topup') {
      return planPrice > 0 ? Math.round(planPrice * 3) : 0;
    }
    const packageTotal = Math.round(planPrice * months);
    return packageTotal + dueBalanceAmount;
  };

  const totalAmount = getAmountForPayment();

  const handlePay = async (invoiceId?: string, gateway: string = 'bkash', payingKey?: string) => {
    if (totalAmount < 1) return;
    if (mode === 'renew' && months < 1) return;
    setPaying(payingKey ?? gateway);
    setError(null);
    try {
      const res =
        mode === 'renew'
          ? await customerPortalService.initiateRenewPayment(months, gateway)
          : await customerPortalService.initiatePayment(
              totalAmount,
              invoiceId,
              gateway,
              mode === 'wallet_topup' ? 'wallet_topup' : 'bill_payment'
            );
      if (res?.payment_url && (/^https?:\/\//i.test(res.payment_url) || (res.payment_url.startsWith('/') && !res.payment_url.startsWith('//')))) {
        window.location.href = res.payment_url;
        return;
      }
      setError('Could not initiate online payment gateway. Please try again.');
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Payment initiation failed.');
    } finally {
      setPaying(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6">
        <PortalSkeleton className="h-20 w-full rounded-[24px]" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          {[1, 2, 3].map((i) => (
            <PortalSkeleton key={i} className="h-24 rounded-[24px]" />
          ))}
        </div>
        <PortalSkeleton className="h-80 rounded-[24px]" />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-4xl mx-auto space-y-5 pb-24 lg:pb-8"
    >
      {/* Header */}
      <div className="relative">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-2 top-2 -bottom-2 rounded-[28px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
        />
        <div className={`relative ${STUDIO_CARD} p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <CreditCard className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Pay Bill &amp; Renew Plan
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Pay open invoices or extend your subscription instantaneously
            </p>
          </div>

          <div className="self-start sm:self-center px-3 py-1.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] text-xs font-mono text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>256-bit SSL Checkout</span>
            </span>
          </div>
        </div>
      </div>

      {/* 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4">
        <div className={`${STUDIO_CARD} p-4 sm:p-5 flex items-center gap-3.5`}>
          <div className="w-11 h-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Prepaid Wallet
            </p>
            <p className="text-lg sm:text-xl font-mono font-semibold tabular-nums truncate text-violet-600 dark:text-violet-400">
              ৳{formatAmount(walletBalance)}
            </p>
            {dueBalanceAmount > 0 && (
              <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                Due: ৳{formatAmount(dueBalanceAmount)}
              </p>
            )}
          </div>
        </div>

        <div className={`${STUDIO_CARD} p-4 sm:p-5 flex items-center gap-3.5`}>
          <div className="w-11 h-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Current Plan</p>
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{currentPackage}</p>
            <p className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {planPrice > 0 ? `৳${formatAmount(planPrice)} / mo` : '—'}
            </p>
          </div>
        </div>

        <div className={`${STUDIO_CARD} p-4 sm:p-5 flex items-center gap-3.5`}>
          <div className="w-11 h-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Expiry Date</p>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{formatDate(expiryDate)}</p>
            <p className="text-xs text-slate-400 mt-0.5 truncate">Auto-renews on payment</p>
          </div>
        </div>
      </div>

      {/* Payment Mode & Amount */}
      <section className={`${STUDIO_CARD} p-5 sm:p-6`}>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
          <Receipt className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          Select Recharge Option
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 mb-5">
          {[
            { id: 'renew' as const, title: 'Renew Plan', sub: 'By months' },
            { id: 'wallet_topup' as const, title: 'Add to Wallet', sub: 'Auto-renew prepay' },
            { id: 'invoice' as const, title: 'Invoices', sub: `${outstandingInvoices.length} due` },
            { id: 'custom' as const, title: 'Custom', sub: 'Any amount' },
          ].map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMode(opt.id);
                  if (opt.id !== 'invoice') setSelectedInvoice(null);
                  if (opt.id === 'wallet_topup' && planPrice > 0) {
                    setCustomAmount(String(Math.round(planPrice * 3)));
                  } else if (opt.id !== 'custom') {
                    setCustomAmount('');
                  }
                }}
                className={`p-3 sm:p-4 rounded-2xl border text-center sm:text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-500/60 dark:border-emerald-400/50 text-slate-900 dark:text-white shadow-sm'
                    : 'bg-[#f4f7fb] dark:bg-[#1a2230] border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/[0.15]'
                }`}
              >
                <div className="font-semibold text-xs sm:text-sm">{opt.title}</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{opt.sub}</p>
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          {mode === 'renew' && (
            <motion.div
              key="renew"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="bg-[#f4f7fb] dark:bg-[#0d121a] rounded-2xl p-4 border border-slate-200/80 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                  Months to Extend
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMonths((m) => Math.max(1, m - 1))}
                    className="w-9 h-9 rounded-xl bg-white dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.1] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#222c3d] transition-colors cursor-pointer"
                    title="Decrease month"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="text-base font-mono font-semibold text-slate-900 dark:text-white min-w-[2rem] text-center tabular-nums">
                    {months}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMonths((m) => m + 1)}
                    className="w-9 h-9 rounded-xl bg-white dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.1] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#222c3d] transition-colors cursor-pointer"
                    title="Increase month"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {months} month{months > 1 ? 's' : ''} × ৳{formatAmount(planPrice)}
                {dueBalanceAmount > 0 && (
                  <span className="text-rose-600 dark:text-rose-400"> + Due ৳{formatAmount(dueBalanceAmount)}</span>
                )}
              </div>
            </motion.div>
          )}

          {mode === 'invoice' && (
            <motion.div
              key="invoice"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-2.5"
            >
              {outstandingInvoices.length === 0 ? (
                <div className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/70 dark:border-white/[0.06] text-center text-xs text-slate-500">
                  No unpaid invoices found. All statements are settled.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {outstandingInvoices.map((inv) => (
                    <button
                      key={inv.invoiceId}
                      type="button"
                      onClick={() => setSelectedInvoice(selectedInvoice?.invoiceId === inv.invoiceId ? null : inv)}
                      className={`flex items-center justify-between p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selectedInvoice?.invoiceId === inv.invoiceId
                          ? 'border-emerald-500/60 bg-emerald-50/70 dark:bg-emerald-500/10'
                          : 'border-slate-200/80 dark:border-white/[0.08] bg-[#f4f7fb] dark:bg-[#1a2230]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {selectedInvoice?.invoiceId === inv.invoiceId && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        )}
                        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {formatInvoiceIdDisplay(inv.invoiceNumber)}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-sm text-amber-600 dark:text-amber-400 tabular-nums">
                        ৳{formatAmount(inv.balanceDue ?? 0)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {(mode === 'custom' || mode === 'wallet_topup') && (
            <motion.div
              key={mode}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-3"
            >
              {mode === 'wallet_topup' && (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Deposit 2–6 months of balance into your Prepaid Wallet. When your plan expires, the exact package fee is deducted automatically.
                  </p>
                  {planPrice > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {[2, 3, 4, 6].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setCustomAmount(String(Math.round(planPrice * m)))}
                          className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold border transition-all cursor-pointer ${
                            Number(customAmount) === Math.round(planPrice * m)
                              ? 'bg-violet-600 text-white border-violet-600'
                              : 'bg-white dark:bg-[#1a2230] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/[0.1] hover:border-violet-400'
                          }`}
                        >
                          {m} Mo (৳{formatAmount(Math.round(planPrice * m))})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                {mode === 'wallet_topup' ? 'Wallet Deposit Amount (BDT ৳)' : 'Enter Amount (BDT ৳)'}
              </label>
              <div className="relative max-w-sm">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono font-semibold">
                  ৳
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="e.g. 500"
                  className="w-full h-11 pl-9 pr-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)] text-slate-900 dark:text-white font-mono text-base focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-5 pt-4 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Total Payable</span>
            <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
              ৳{formatAmount(totalAmount)}
            </span>
          </div>
          <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
            {totalAmount > 0 ? 'Ready for gateway' : 'Select amount'}
          </span>
        </div>
      </section>

      {/* Payment Gateway Selector */}
      <section className={`${STUDIO_CARD} p-5 sm:p-6`}>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
          Select Payment Method
        </h2>

        {error && (
          <div className="mb-4 p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs border border-red-200 dark:border-red-500/30">
            {error}
          </div>
        )}

        {mfsMatchedInfo && (
          <div className="mb-4 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <p className="font-bold text-sm">Payment Verified &amp; Account Renewed</p>
              <p className="font-mono mt-0.5">
                {mfsMatchedInfo.gateway?.toUpperCase()} · ৳{mfsMatchedInfo.amount} · TrxID: {mfsMatchedInfo.trx_id}
              </p>
            </div>
          </div>
        )}

        {(() => {
          const gatewayMethods = paymentMethods.filter((m) => m.type !== 'mfs_manual');
          const mfsMethods = paymentMethods.filter((m) => m.type === 'mfs_manual');
          return (
            <div className="space-y-4">
              {gatewayMethods.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {gatewayMethods.map((method) => {
                    const gateway = method.gateway as 'bkash' | 'ssl' | 'surjopay';
                    const isBkash = gateway === 'bkash';
                    const isPaying = paying === gateway;

                    return (
                      <button
                        key={method.gateway}
                        type="button"
                        onClick={() => handlePay(selectedInvoice?.invoiceId, method.gateway, method.gateway)}
                        disabled={totalAmount < 1 || paying !== null}
                        className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-white dark:hover:bg-[#20293a] border border-slate-200/90 dark:border-white/[0.08] hover:border-emerald-500/50 transition-all text-left flex items-center justify-between gap-3 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 ${
                              isBkash ? 'bg-pink-600' : 'bg-emerald-600'
                            }`}
                          >
                            {isBkash ? <Wallet className="w-5 h-5" /> : <CreditCard className="w-5 h-5" />}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                              {method.label}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {method.description || 'Instant verification'}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold shadow-[0_2px_0_#047857]">
                          {isPaying ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <>
                              <span className="font-mono tabular-nums">৳{formatAmount(totalAmount)}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {mfsMethods.length > 0 && !mfsMatchedInfo && totalAmount >= 10 && data?.customer?.customerCode && (
                <MfsAutoPayPanel
                  wallets={mfsMethods}
                  amount={totalAmount}
                  referenceCode={data?.customer?.customerCode || ''}
                  onCheckStatus={(trxId) =>
                    customerPortalService.checkMfsStatus(mfsSinceTs, totalAmount, trxId)
                  }
                  onMatched={(matched) => {
                    setMfsMatchedInfo(matched);
                    Promise.all([
                      customerPortalService.getDashboard(),
                      customerPortalService.getInvoices(1, 50),
                    ])
                      .then(([dashRes, invRes]) => {
                        setData(dashRes.data);
                        setInvoices(invRes.data || []);
                      })
                      .catch(() => {});
                  }}
                />
              )}

              {gatewayMethods.length === 0 && mfsMethods.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 bg-[#f4f7fb] dark:bg-[#0d121a] rounded-2xl border border-slate-200/70 dark:border-white/[0.06]">
                  No online payment gateways configured. Please contact support.
                </div>
              )}
            </div>
          );
        })()}
      </section>
    </motion.div>
  );
}
