import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Wallet,
  CreditCard,
  RefreshCw,
  Lock,
  ArrowRight,
  Copy,
  Check,
  History,
  Search,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useToastContext } from '@/contexts/ToastContext';
import api from '@/lib/api';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

type PaymentMethodItem = {
  gateway: string;
  label: string;
  description: string;
};

type LedgerItem = {
  ledger_id: number;
  tenant_id: number;
  user_id: number;
  debit: number | string;
  credit: number | string;
  reference_type: string;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
  created_by: number;
};

const PRESET_AMOUNTS = [500, 1000, 2000, 3000, 5000, 10000];

function formatAmount(n: number | string): string {
  const num = typeof n === 'number' ? n : parseFloat(String(n).replace(/,/g, ''));
  if (isNaN(num)) return '0.00';
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function TopupBalancePage() {
  const toast = useToastContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const resultParam = searchParams.get('result');
  const statusParam = searchParams.get('status');
  const paymentID = searchParams.get('paymentID') || searchParams.get('payment_id') || searchParams.get('order_id') || '';

  const { user, balance, refreshMe } = useAuthStore();

  const [amount, setAmount] = useState<string>('1000');
  const [selectedGateway, setSelectedGateway] = useState<string>('bkash');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [loadingMethods, setLoadingMethods] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Payment Confirmation State
  const [confirming, setConfirming] = useState(false);
  const [confirmedSuccess, setConfirmedSuccess] = useState<string | null>(null);
  const hasAttemptedConfirm = useRef(false);
  const retryCountRef = useRef(0);

  // Ledger / Transaction History State
  const [ledgerItems, setLedgerItems] = useState<LedgerItem[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  const isSuccessCallback = resultParam === 'success' || statusParam === 'success';

  // Load User & Balance
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshMe();
      toast.success('Wallet balance updated');
    } catch {
      toast.error('Failed to sync wallet balance');
    } finally {
      setRefreshing(false);
    }
  }, [refreshMe, toast]);

  // Load Payment Methods for Tenant
  useEffect(() => {
    const tenantId = user?.tenant_id ?? 2;
    setLoadingMethods(true);
    api
      .get<PaymentMethodItem[]>('/public/topup/payment-methods', { params: { tenant_id: tenantId } })
      .then(({ data }) => {
        const methods = Array.isArray(data) ? data : [];
        setPaymentMethods(methods);
        if (methods.length > 0) {
          setSelectedGateway(methods[0].gateway);
        } else {
          setSelectedGateway('');
        }
      })
      .catch(() => {
        setPaymentMethods([]);
        setSelectedGateway('');
      })
      .finally(() => setLoadingMethods(false));
  }, [user?.tenant_id]);

  // Load User's Recent Ledger
  const fetchLedgerHistory = useCallback(async () => {
    if (!user?.user_id) return;
    setLoadingLedger(true);
    try {
      const { data } = await api.get<{ items: LedgerItem[] }>(`/resellers/${user.user_id}/ledger`);
      setLedgerItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setLedgerItems([]);
    } finally {
      setLoadingLedger(false);
    }
  }, [user?.user_id]);

  useEffect(() => {
    fetchLedgerHistory();
  }, [fetchLedgerHistory]);

  // Confirm Online Topup Callback
  const confirmBalanceTopup = useCallback(async () => {
    if (!paymentID) return;
    setConfirming(true);
    setError(null);
    try {
      const { data } = await api.post<{ success: boolean; message: string; trxID?: string; balance?: number }>(
        '/payments/confirm-balance-topup',
        { paymentID }
      );
      setConfirmedSuccess(data?.trxID || paymentID);
      await refreshMe();
      fetchLedgerHistory();
      toast.success(data?.message || 'Payment confirmed and balance updated successfully!');
      setSearchParams({}, { replace: true });
    } catch (err: any) {
      const data = err?.response?.data ?? err;
      const msg = typeof data?.message === 'string' ? data.message : Array.isArray(data?.message) ? data.message[0] : data?.message;
      const displayMsg = msg || data?.error || 'Could not confirm payment. Please contact support.';
      const isSigV4 = /Credential|Signature|SignedHeaders|X-Amz-Date/i.test(displayMsg || '');
      if (isSigV4 && retryCountRef.current < 3) {
        retryCountRef.current += 1;
        setError('Payment verification is in progress. Please wait…');
        setTimeout(() => confirmBalanceTopup(), 4000);
      } else {
        setError(displayMsg || 'Payment confirmation failed');
        toast.error(displayMsg || 'Payment confirmation failed');
      }
    } finally {
      setConfirming(false);
    }
  }, [paymentID, refreshMe, fetchLedgerHistory, toast, setSearchParams]);

  useEffect(() => {
    if (!isSuccessCallback || !paymentID || hasAttemptedConfirm.current) return;
    hasAttemptedConfirm.current = true;
    confirmBalanceTopup();
  }, [isSuccessCallback, paymentID, confirmBalanceTopup]);

  // Handle Cancellation or Gateway Decline Callbacks
  const isCancel =
    statusParam === 'cancel' ||
    statusParam === 'cancelled' ||
    statusParam === 'canceled' ||
    resultParam === 'cancel' ||
    resultParam === 'cancelled';

  const isFailed =
    statusParam === 'failure' ||
    statusParam === 'failed' ||
    resultParam === 'failure' ||
    resultParam === 'failed';

  useEffect(() => {
    if (isCancel) {
      toast.warning('Payment was cancelled. Your account balance was not charged.');
      setSearchParams({}, { replace: true });
    } else if (isFailed) {
      setError('Payment was declined or failed at gateway. Please try again or choose another payment method.');
      toast.error('Payment failed or was declined by gateway.');
      setSearchParams({}, { replace: true });
    }
  }, [isCancel, isFailed, setSearchParams, toast]);

  // Calculate Numeric Values
  const totalAmount = useMemo(() => {
    const cleanStr = String(amount).replace(/[^0-9.]/g, '');
    const n = parseFloat(cleanStr);
    return isNaN(n) || n < 1 ? 0 : Math.round(n);
  }, [amount]);

  const currentBalance = balance ?? 0;

  // Initiate Payment Gateway
  const handlePay = async () => {
    if (totalAmount < 10) {
      setError('Minimum recharge amount is ৳10');
      toast.error('Minimum recharge amount is ৳10');
      return;
    }
    if (totalAmount > 100000) {
      setError('Maximum recharge amount per transaction is ৳100,000');
      toast.error('Maximum recharge amount per transaction is ৳100,000');
      return;
    }

    setError(null);
    setPaying(selectedGateway);

    try {
      const gw = selectedGateway === 'sslcommerz' ? 'ssl' : selectedGateway;
      const callbackUrl = `${window.location.origin}/dashboard/topup-balance`;
      const { data } = await api.post<{ payment_url?: string; redirectURL?: string }>('/payments/initiate-balance-topup', {
        amount: totalAmount,
        gateway: gw,
        callbackURL: callbackUrl,
      });

      const redirectTarget = data?.payment_url || data?.redirectURL;
      if (redirectTarget && (/^https?:\/\//i.test(redirectTarget) || (redirectTarget.startsWith('/') && !redirectTarget.startsWith('//')))) {
        window.location.href = redirectTarget;
        return;
      }
      setError('Unable to initialize payment gateway URL. Please try again.');
      toast.error('Unable to initialize payment gateway URL.');
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Payment initiation failed. Please try again.';
      setError(typeof msg === 'string' ? msg : 'Payment initiation failed');
      toast.error(typeof msg === 'string' ? msg : 'Payment initiation failed');
    } finally {
      setPaying(null);
    }
  };

  // Filter Ledger Items
  const filteredLedger = useMemo(() => {
    if (!ledgerSearch.trim()) return ledgerItems;
    const q = ledgerSearch.toLowerCase();
    return ledgerItems.filter((item) => {
      const ref = (item.reference_id || '').toLowerCase();
      const notes = (item.notes || '').toLowerCase();
      const type = (item.reference_type || '').toLowerCase();
      return ref.includes(q) || notes.includes(q) || type.includes(q);
    });
  }, [ledgerItems, ledgerSearch]);

  const { sortConfig, handleSort, sortedRows: sortedLedger } = useTableSort(filteredLedger);

  const copyRefToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedRef(text);
    toast.success('Transaction reference copied to clipboard');
    setTimeout(() => setCopiedRef(null), 2000);
  };

  const selectedGatewayItem = paymentMethods.find((m) => m.gateway === selectedGateway) || paymentMethods[0];

  return (
    <div className="w-full min-w-0 space-y-3 sm:space-y-5">
      {/* Compact Header Strip (keeps Pay button above the fold on mobile without scrolling) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3.5 py-2.5 sm:px-5 sm:py-3.5 shadow-sm flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
              Topup Balance
            </h1>
            <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
              Instant wallet deposit via automated payment gateways
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold font-mono bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70">
            ৳{formatAmount(currentBalance)}
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors flex items-center justify-center disabled:opacity-50 cursor-pointer"
            title="Refresh Balance"
            aria-label="Refresh Balance"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Confirmation In-Progress Alert */}
      {confirming && (
        <div className="flex items-center gap-3 p-3 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 shadow-sm animate-pulse">
          <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
          <p className="text-xs font-semibold text-blue-900 dark:text-blue-100">
            Verifying payment with gateway...
          </p>
        </div>
      )}

      {/* Confirmation Success Alert */}
      {confirmedSuccess && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 shadow-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-100 truncate">
              Topup successful! Ref: <span className="font-mono font-bold">{confirmedSuccess}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmedSuccess(null)}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium shadow-sm">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 break-words">{error}</div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Responsive Split: Compact Single-Screen Pay Card + Scrollable History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Topup Form Card (Fits completely above the fold on mobile) */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-3.5">
          {/* Amount Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                Recharge Amount
              </label>
              <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                ৳10 – ৳100,000
              </span>
            </div>

            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 font-bold text-lg">
                ৳
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="0"
                className="w-full pl-9 pr-16 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-mono"
              />
              {totalAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount('')}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {PRESET_AMOUNTS.map((preset) => {
                const isSelected = totalAmount === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(String(preset))}
                    className={`py-1.5 px-2 rounded-lg border text-xs font-bold transition-all text-center cursor-pointer ${
                      isSelected
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/80 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 ring-1 ring-blue-500/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    ৳{preset.toLocaleString()}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payment Gateway Section */}
          <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Payment Method
              </span>
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                0% Fee · Instant
              </span>
            </div>

            {loadingMethods ? (
              <div className="py-4 flex items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-medium">Loading gateways...</span>
              </div>
            ) : paymentMethods.length === 0 ? (
              <div className="py-4 text-center text-slate-500 dark:text-slate-400 text-xs">
                No active payment gateways configured.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {paymentMethods.map((method) => {
                  const gw = method.gateway.toLowerCase();
                  const isBkash = gw === 'bkash';
                  const isNagad = gw === 'nagad';
                  const isRocket = gw === 'rocket';
                  const isUpay = gw === 'upay';
                  const isSSL = gw === 'sslcommerz' || gw === 'ssl';
                  const isSurjo = gw === 'surjopay' || gw === 'shurjopay';
                  const isSelected = selectedGateway === method.gateway;

                  let badgeBg = 'bg-blue-600';
                  let badgeText = 'GW';
                  if (isBkash) {
                    badgeBg = 'bg-[#E2136E]';
                    badgeText = 'bK';
                  } else if (isNagad) {
                    badgeBg = 'bg-[#F7941D]';
                    badgeText = 'Ng';
                  } else if (isRocket) {
                    badgeBg = 'bg-[#8C3494]';
                    badgeText = 'Rk';
                  } else if (isUpay) {
                    badgeBg = 'bg-[#002D62]';
                    badgeText = 'Up';
                  } else if (isSSL) {
                    badgeBg = 'bg-[#1E40AF]';
                    badgeText = 'SSL';
                  } else if (isSurjo) {
                    badgeBg = 'bg-[#0D9488]';
                    badgeText = 'SJ';
                  }

                  return (
                    <button
                      key={method.gateway}
                      type="button"
                      onClick={() => setSelectedGateway(method.gateway)}
                      className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all flex items-center justify-between gap-2 min-h-[44px] ${
                        isSelected
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/35 ring-1 ring-blue-500/30'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-white text-[11px] shrink-0 ${badgeBg}`}>
                          {badgeText}
                        </div>
                        <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                          {method.label}
                        </span>
                      </div>
                      <div
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Primary Pay Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={handlePay}
              disabled={totalAmount < 10 || paying !== null || !selectedGateway}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm sm:text-base shadow-sm transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {paying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Connecting to {selectedGatewayItem?.label || 'Gateway'}...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>
                    Pay ৳{formatAmount(totalAmount)} via {selectedGatewayItem?.label || 'Gateway'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
            <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 mt-1.5 flex items-center justify-center gap-1 font-medium">
              <Lock className="w-3 h-3" /> Encrypted instant wallet verification
            </p>
          </div>
        </div>

        {/* History Section (Scroll down on mobile, side-by-side on desktop) */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <History className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Recent Wallet History
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Latest deposits, commissions, and balance transactions
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-52">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Search className="w-3.5 h-3.5" />
                </span>
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search references..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>
              <button
                type="button"
                onClick={fetchLedgerHistory}
                disabled={loadingLedger}
                className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                title="Refresh History"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingLedger ? 'animate-spin text-blue-600' : ''}`} />
              </button>
            </div>
          </div>

          {loadingLedger ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
              <span className="text-xs font-medium">Loading transactions...</span>
            </div>
          ) : filteredLedger.length === 0 ? (
            <div className="py-10 text-center text-slate-500 dark:text-slate-400 space-y-1.5">
              <History className="w-7 h-7 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                No recent transactions found
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Completed topups and wallet transactions will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Compact Ledger Cards (< sm) */}
              <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {sortedLedger.slice(0, 15).map((row) => {
                  const credit = parseFloat(String(row.credit || 0));
                  const debit = parseFloat(String(row.debit || 0));
                  const refId = row.reference_id || `TX-${row.ledger_id}`;
                  const isCopied = copiedRef === refId;
                  const isTopup = row.reference_type === 'ONLINE_TOPUP';

                  return (
                    <div key={row.ledger_id} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isTopup
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : credit > 0
                              ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {row.reference_type.replace(/_/g, ' ')}
                        </span>
                        <span
                          className={`font-mono font-bold text-sm ${
                            credit > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : debit > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {credit > 0 ? `+৳${formatAmount(credit)}` : debit > 0 ? `-৳${formatAmount(debit)}` : '—'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {refId}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyRefToClipboard(refId)}
                            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 shrink-0"
                            title="Copy Reference"
                          >
                            {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {formatDate(row.created_at)}
                        </span>
                      </div>

                      {row.notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                          {row.notes}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop/Tablet Ledger Table (>= sm) */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-2.5 text-center w-10">SL</th>
                      <SortableTableHeader label="Date & Time" sortKey="created_at" currentSort={sortConfig} onSort={handleSort} className="py-2.5 px-2.5" />
                      <SortableTableHeader label="Reference" sortKey="reference_id" currentSort={sortConfig} onSort={handleSort} className="py-2.5 px-2.5" />
                      <SortableTableHeader label="Type" sortKey="reference_type" currentSort={sortConfig} onSort={handleSort} className="py-2.5 px-2.5" />
                      <SortableTableHeader label="Credit (+)" sortKey="credit" currentSort={sortConfig} onSort={handleSort} align="right" className="py-2.5 px-2.5" />
                      <SortableTableHeader label="Debit (-)" sortKey="debit" currentSort={sortConfig} onSort={handleSort} align="right" className="py-2.5 px-2.5" />
                      <SortableTableHeader label="Description" sortKey="notes" currentSort={sortConfig} onSort={handleSort} className="py-2.5 px-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-medium">
                    {sortedLedger.slice(0, 15).map((row, idx) => {
                      const credit = parseFloat(String(row.credit || 0));
                      const debit = parseFloat(String(row.debit || 0));
                      const refId = row.reference_id || `TX-${row.ledger_id}`;
                      const isCopied = copiedRef === refId;
                      const isTopup = row.reference_type === 'ONLINE_TOPUP';

                      return (
                        <tr
                          key={row.ledger_id}
                          className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-2.5 text-center font-mono text-xs text-slate-500 dark:text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                            {formatDate(row.created_at)}
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {refId}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyRefToClipboard(refId)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                title="Copy Reference"
                              >
                                {isCopied ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isTopup
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : credit > 0
                                  ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {row.reference_type.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap text-right font-mono font-bold text-xs">
                            {credit > 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400">
                                +৳{formatAmount(credit)}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap text-right font-mono font-bold text-xs">
                            {debit > 0 ? (
                              <span className="text-rose-600 dark:text-rose-400">
                                -৳{formatAmount(debit)}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">
                            {row.notes || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
