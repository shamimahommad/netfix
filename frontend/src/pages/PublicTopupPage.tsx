import { useState, useEffect, useRef } from 'react';
import { useSearchParams, useParams, useLocation, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CreditCard,
  Wallet,
  Search,
  User,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  X,
  Sun,
  Moon,
  Loader2,
} from 'lucide-react';
import { api, sanitizeErrorMessage } from '@/lib/api';
import { useTheme } from '@/contexts/ThemeContext';
import { getPortalSurface } from '@/lib/domainRouting';
import MfsAutoPayPanel, { MfsWalletMethod } from '@/components/payments/MfsAutoPayPanel';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

type PaymentMethodItem = MfsWalletMethod;

type LookupResultCustomer = {
  type: 'customer';
  tenant_id: string;
  tenant_name?: string;
  customer_id: string;
  name: string;
  user_id: string;
  username: string | null;
  previous_balance: number;
  bill_amount: number;
  package_name: string;
  payable_amount: number;
  current_expire_date: string | null;
  new_expire_date: string | null;
  is_expired?: boolean;
  wallet_balance?: number;
  auto_renew?: boolean;
};

type LookupResultReseller = {
  type: 'reseller';
  tenant_id: string;
  tenant_name?: string;
  user_id: string;
  name: string;
  previous_balance: number;
};

type LookupResult = LookupResultCustomer | LookupResultReseller;

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function PublicTopupPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const topupBasePath = getPortalSurface() === 'pay' ? '/' : '/topup';

  const [searchParams, setSearchParams] = useSearchParams();
  const pathParams = useParams<{ tenantId?: string; q?: string }>();
  const location = useLocation();
  const resultParam = searchParams.get('result');
  const paymentIdParam =
    searchParams.get('paymentID') ||
    searchParams.get('payment_id') ||
    searchParams.get('order_id') ||
    searchParams.get('tran_id') ||
    '';
  const gatewayStatusParam = (searchParams.get('status') || '').toLowerCase();
  const valIdParam = searchParams.get('val_id') || '';
  const txnIdParam = searchParams.get('txn_id') || searchParams.get('transaction_ref') || '';
  const amountParam = searchParams.get('amount') || '';
  const gatewayParam = searchParams.get('gateway') || '';

  const qFromPath = pathParams.q ? decodeURIComponent(pathParams.q) : '';
  const qFromUrl = (searchParams.get('q') || qFromPath || '').trim();
  const tenantIdFromUrl = (searchParams.get('tenant_id') || searchParams.get('tenant') || pathParams.tenantId || '').trim();
  const isExpiredLanding =
    searchParams.get('expired') === '1' ||
    location.pathname.startsWith('/expired') ||
    location.pathname.startsWith('/p/');

  const [showExpiredIntro, setShowExpiredIntro] = useState<boolean>(
    () => isExpiredLanding && !resultParam && !paymentIdParam
  );
  const [confirmingGateway, setConfirmingGateway] = useState<boolean>(false);
  const [confirmGatewayError, setConfirmGatewayError] = useState<string | null>(null);
  const confirmAttemptedRef = useRef<string>('');
  const [query, setQuery] = useState(qFromUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [amount, setAmount] = useState('');
  const [customerPayMode, setCustomerPayMode] = useState<'renew' | 'wallet_topup'>('renew');
  const [payLoading, setPayLoading] = useState<string | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [mfsWatchToken, setMfsWatchToken] = useState<string>('');
  const [mfsReference, setMfsReference] = useState<string>('');
  const lastAutoSearchKey = useRef<string>('');

  const runLookup = async (q: string, tid?: string) => {
    if (!q.trim()) return;
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const lookupParams: Record<string, string> = { q: q.trim() };
      const effectiveTid = (tid ?? tenantIdFromUrl).trim();
      if (effectiveTid) {
        lookupParams.tenant_id = effectiveTid;
      }
      const { data } = await api.get<LookupResult>('/public/topup/lookup', {
        params: lookupParams,
      });
      setResult(data);
      setCustomerPayMode('renew');
      if (data.type === 'customer') {
        setAmount(String(data.payable_amount || ''));
      } else {
        setAmount('');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Customer account not found';
      setError(typeof msg === 'string' ? sanitizeErrorMessage(msg) : 'Account not found. Please verify the ID or phone number.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setShowExpiredIntro(isExpiredLanding && !resultParam && !paymentIdParam);
  }, [isExpiredLanding, resultParam, paymentIdParam]);

  useEffect(() => {
    if (resultParam || !paymentIdParam) return;
    const isGwSuccess = ['success', 'completed', 'valid', 'validated'].includes(gatewayStatusParam);
    if (!isGwSuccess) {
      if (['cancel', 'cancelled', 'failure', 'failed'].includes(gatewayStatusParam)) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set('result', 'cancel');
            return next;
          },
          { replace: true }
        );
      }
      return;
    }

    if (confirmAttemptedRef.current === paymentIdParam) return;
    confirmAttemptedRef.current = paymentIdParam;
    setConfirmingGateway(true);
    setConfirmGatewayError(null);

    api
      .post<{
        success: boolean;
        result?: string;
        txn_id?: string;
        amount?: number | string;
        gateway?: string;
        message?: string;
      }>('/public/topup/confirm', {
        paymentID: paymentIdParam,
        status: gatewayStatusParam,
        val_id: valIdParam || undefined,
      })
      .then(({ data }) => {
        setSearchParams(
          () => {
            const next = new URLSearchParams();
            next.set('result', 'success');
            if (data?.txn_id) next.set('txn_id', String(data.txn_id));
            if (data?.amount !== undefined && data?.amount !== null) next.set('amount', String(data.amount));
            if (data?.gateway) next.set('gateway', String(data.gateway));
            return next;
          },
          { replace: true }
        );
      })
      .catch((err: any) => {
        const msg = err?.response?.data?.message || err?.message || 'Could not confirm payment. Please contact support.';
        setConfirmGatewayError(typeof msg === 'string' ? sanitizeErrorMessage(msg) : 'Payment confirmation failed.');
      })
      .finally(() => {
        setConfirmingGateway(false);
      });
  }, [resultParam, paymentIdParam, gatewayStatusParam, valIdParam, setSearchParams]);

  useEffect(() => {
    const q = (qFromUrl || '').trim();
    if (!q) return;
    const autoKey = `${tenantIdFromUrl}|${q}`;
    if (lastAutoSearchKey.current === autoKey) return;
    lastAutoSearchKey.current = autoKey;
    setQuery(q);
    runLookup(q, tenantIdFromUrl);
  }, [qFromUrl, tenantIdFromUrl]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      setError('Please enter your Customer ID, Mobile Number, or Username');
      return;
    }

    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('q', q);
      return next;
    });

    lastAutoSearchKey.current = `${tenantIdFromUrl}|${q}`;
    await runLookup(q, tenantIdFromUrl);
  };

  useEffect(() => {
    if (!result?.tenant_id) {
      setPaymentMethods([]);
      setMfsWatchToken('');
      setMfsReference('');
      return;
    }
    api
      .get<PaymentMethodItem[]>('/public/topup/payment-methods', {
        params: { tenant_id: result.tenant_id },
      })
      .then(({ data }) => setPaymentMethods(Array.isArray(data) ? data : []))
      .catch(() => {
        setPaymentMethods([]);
      });
  }, [result?.tenant_id]);

  const gatewayMethods = paymentMethods.filter((m) => m.type !== 'mfs_manual');
  const mfsMethods = paymentMethods.filter((m) => m.type === 'mfs_manual');

  useEffect(() => {
    if (result?.type !== 'customer' || mfsMethods.length === 0) {
      setMfsWatchToken('');
      return;
    }
    const payAmt = result.payable_amount ?? result.bill_amount ?? 0;
    let active = true;
    api
      .post<{ success: boolean; token: string; reference: string }>('/public/topup/mfs-session', {
        tenant_id: result.tenant_id,
        customer_id: result.customer_id,
        amount: payAmt,
      })
      .then(({ data }) => {
        if (!active) return;
        if (data?.token) setMfsWatchToken(data.token);
        if (data?.reference) setMfsReference(data.reference);
      })
      .catch(() => {
        if (active) setMfsWatchToken('');
      });
    return () => {
      active = false;
    };
  }, [result?.type, result?.tenant_id, result?.type === 'customer' ? result.customer_id : '', mfsMethods.length]);

  const getPayAmount = (): number => {
    if (!result) return 0;
    if (result.type === 'customer' && customerPayMode === 'renew') {
      return Math.round(Number(result.payable_amount ?? result.bill_amount ?? 0));
    }
    return Math.round(Number(amount));
  };

  const handlePay = async (gateway: string) => {
    if (!result) return;
    const amt = getPayAmount();
    if (amt < 10) {
      setError('Please enter a valid payment amount (min 10 Tk)');
      return;
    }
    setError(null);
    setPayLoading(gateway);
    try {
      const gw = gateway === 'sslcommerz' ? 'ssl' : gateway;
      const body: Record<string, unknown> = {
        tenant_id: result.tenant_id,
        amount: amt,
        gateway: gw,
      };
      if (result.type === 'customer') {
        body.type = customerPayMode === 'wallet_topup' ? 'customer_wallet' : 'customer';
        body.mode = customerPayMode;
        body.customer_id = result.customer_id;
      } else {
        body.type = 'reseller';
        body.user_id = result.user_id;
      }
      const { data } = await api.post<{ payment_url: string }>('/public/topup/initiate', body);
      if (data?.payment_url && (/^https?:\/\//i.test(data.payment_url) || (data.payment_url.startsWith('/') && !data.payment_url.startsWith('//')))) {
        window.location.href = data.payment_url;
        return;
      }
      setError('Could not generate secure payment link. Please retry.');
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Payment initiation failed';
      setError(typeof msg === 'string' ? sanitizeErrorMessage(msg) : 'Unable to proceed to payment gateway. Try again later.');
    } finally {
      setPayLoading(null);
    }
  };

  const renderStudioBackdrop = () => (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(255,255,255,0.92),transparent)] dark:bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(30,41,59,0.5),transparent)]" />

      <motion.div
        animate={{ y: [-10, 10] }}
        transition={{ duration: 16, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
        className="absolute -inset-6 opacity-50 dark:opacity-35 bg-[radial-gradient(rgba(15,23,42,0.12)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.11)_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_45%,#000_25%,transparent_85%)] will-change-transform"
      />

      <motion.div
        animate={{ x: [-24, 28], y: [-18, 22], scale: [1, 1.06] }}
        transition={{ duration: 14, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
        className="absolute -top-28 -left-24 w-[28rem] sm:w-[38rem] h-[28rem] sm:h-[38rem] rounded-full bg-emerald-400/20 dark:bg-emerald-500/12 blur-[100px] will-change-transform"
      />

      <motion.div
        animate={{ x: [22, -26], y: [20, -20], scale: [1.05, 0.98] }}
        transition={{ duration: 18, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
        className="absolute -bottom-32 -right-24 w-[26rem] sm:w-[36rem] h-[26rem] sm:h-[36rem] rounded-full bg-sky-400/20 dark:bg-cyan-500/10 blur-[110px] will-change-transform"
      />
    </div>
  );

  const renderTopBar = () => (
    <header className="relative z-20 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 sm:py-5 flex items-center justify-between gap-3">
      <Link to={topupBasePath} className="flex items-center gap-2.5 focus:outline-none">
        <div className="w-10 h-10 rounded-2xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center">
          <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-xl" />
        </div>
        <div className="leading-tight">
          <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white block">
            Mugdho
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            Instant Bill Pay
          </span>
        </div>
      </Link>

      <div className="flex items-center gap-2">
        <Link
          to="/customer/login"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white shadow-[0_3px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors"
        >
          <User className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.8} />
          <span>Customer Portal</span>
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          role="switch"
          aria-checked={isDark}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="relative inline-flex items-center h-9 w-[66px] p-1 rounded-full bg-slate-200/80 dark:bg-[#161e2b] border border-slate-300/80 dark:border-white/[0.1] shadow-[inset_0_2px_4px_rgba(15,23,42,0.1)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.6)] transition-colors focus:outline-none cursor-pointer"
        >
          <span className="sr-only">Toggle theme</span>
          <span className="flex-1 flex items-center justify-center text-amber-500 z-10">
            <Sun className="w-3.5 h-3.5" strokeWidth={2} />
          </span>
          <span className="flex-1 flex items-center justify-center text-sky-400 z-10">
            <Moon className="w-3.5 h-3.5" strokeWidth={2} />
          </span>
          <motion.span
            initial={false}
            animate={{ x: isDark ? 28 : 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="absolute top-1 left-1 w-7 h-7 rounded-full bg-white dark:bg-[#243044] border border-slate-200/80 dark:border-white/[0.12] shadow-[0_2px_6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_3px_8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]"
          />
        </button>
      </div>
    </header>
  );

  // =========================================================================
  // VIEW: GATEWAY CALLBACK CONFIRMATION (Fallback when redirected to SPA)
  // =========================================================================
  if (!resultParam && (confirmingGateway || confirmGatewayError)) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200">
        {renderStudioBackdrop()}
        {renderTopBar()}
        <main className="relative z-10 flex-1 flex flex-col justify-center items-center px-4 py-6">
          <div className="w-full sm:max-w-[440px] bg-white dark:bg-[#141a24] rounded-[26px] border border-slate-200/90 dark:border-white/[0.09] shadow-xl p-7 text-center space-y-4">
            {confirmingGateway ? (
              <>
                <Loader2 className="w-10 h-10 animate-spin text-emerald-600 dark:text-emerald-400 mx-auto" />
                <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Confirming payment...
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Please wait while we verify your payment and reactivate your connection.
                </p>
              </>
            ) : (
              <>
                <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <XCircle className="w-7 h-7" strokeWidth={2} />
                </div>
                <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Payment Not Completed
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {confirmGatewayError}
                </p>
                <Link
                  to={topupBasePath}
                  className="inline-flex items-center justify-center gap-2 w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Try Again</span>
                </Link>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // VIEW: PAYMENT RESULT (Success / Failure Return)
  // =========================================================================
  if (resultParam) {
    const isSuccess = resultParam === 'success';

    return (
      <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200">
        {renderStudioBackdrop()}
        {renderTopBar()}

        <main className="relative z-10 flex-1 flex flex-col justify-end sm:justify-center sm:items-center sm:px-6 sm:py-6">
          <div className="w-full sm:max-w-[460px] relative">
            <div
              aria-hidden="true"
              className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
            />

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
              className="relative w-full bg-white dark:bg-[#141a24] rounded-t-[30px] sm:rounded-[26px] border-t sm:border border-slate-200/90 dark:border-white/[0.09] shadow-[0_-12px_36px_-10px_rgba(15,23,42,0.12)] sm:shadow-[0_24px_54px_-14px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_-14px_40px_-10px_rgba(0,0,0,0.65)] sm:dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-7 text-center"
            >
              <div className="sm:hidden flex justify-center mb-4">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
              </div>

              {isSuccess ? (
                <>
                  <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8" strokeWidth={2} />
                  </div>

                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Payment Successful
                  </h1>
                  <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1 mb-6">
                    Your broadband account has been renewed immediately.
                  </p>

                  <div className="rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] p-4 mb-6 text-left space-y-3 text-xs">
                    {txnIdParam && (
                      <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/80 dark:border-white/[0.06] gap-3">
                        <span className="text-slate-500 dark:text-slate-400">Transaction ID</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white truncate max-w-[200px]">
                          {txnIdParam}
                        </span>
                      </div>
                    )}

                    {amountParam && (
                      <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/80 dark:border-white/[0.06]">
                        <span className="text-slate-500 dark:text-slate-400">Amount Paid</span>
                        <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white tabular-nums">
                          ৳{amountParam}
                        </span>
                      </div>
                    )}

                    {gatewayParam && (
                      <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/80 dark:border-white/[0.06]">
                        <span className="text-slate-500 dark:text-slate-400">Method</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 uppercase">
                          {gatewayParam}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Status</span>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        Active / Renewed
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Link
                      to="/customer/login"
                      className="h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] active:translate-y-[2px] flex items-center justify-center gap-2 transition-[transform,background-color,box-shadow]"
                    >
                      <span>Customer Portal</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
                    </Link>

                    <Link
                      to={topupBasePath}
                      className="h-12 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-800 dark:text-slate-200 font-semibold text-sm flex items-center justify-center transition-colors"
                    >
                      Pay Another
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-rose-500/15 border border-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                    <XCircle className="w-8 h-8" strokeWidth={2} />
                  </div>

                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Payment Not Completed
                  </h1>
                  <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1 mb-6">
                    No charge was applied. Verify your account ID and try again anytime.
                  </p>

                  <div className="space-y-3">
                    <Link
                      to={topupBasePath}
                      className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] active:translate-y-[2px] flex items-center justify-center gap-2 transition-[transform,background-color,box-shadow]"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Try Again</span>
                    </Link>

                    <Link
                      to="/customer/login"
                      className="inline-flex items-center justify-center w-full h-10 text-[13px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      Sign in to Customer Portal
                    </Link>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        </main>

        <footer className="hidden sm:flex relative z-10 w-full max-w-6xl mx-auto px-8 py-5 text-xs text-slate-400 dark:text-slate-500 items-center justify-between">
          <span>© {new Date().getFullYear()} Mugdho Technologies</span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>SSL encrypted checkout</span>
          </span>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // VIEW: EXPIRED NOTICE SPLASH CARD (Shown first before payment options)
  // =========================================================================
  if (showExpiredIntro) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200 px-4 py-6">
        {renderStudioBackdrop()}

        <div className="relative z-20 w-full max-w-md mx-auto flex justify-end">
          <button
            type="button"
            onClick={toggleTheme}
            role="switch"
            aria-checked={isDark}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="relative inline-flex items-center h-9 w-[66px] p-1 rounded-full bg-slate-200/80 dark:bg-[#161e2b] border border-slate-300/80 dark:border-white/[0.1] shadow-[inset_0_2px_4px_rgba(15,23,42,0.1)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.6)] transition-colors focus:outline-none cursor-pointer"
          >
            <span className="sr-only">Toggle theme</span>
            <span className="flex-1 flex items-center justify-center text-amber-500 z-10">
              <Sun className="w-3.5 h-3.5" strokeWidth={2} />
            </span>
            <span className="flex-1 flex items-center justify-center text-sky-400 z-10">
              <Moon className="w-3.5 h-3.5" strokeWidth={2} />
            </span>
            <motion.span
              initial={false}
              animate={{ x: isDark ? 28 : 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="absolute top-1 left-1 w-7 h-7 rounded-full bg-white dark:bg-[#243044] border border-slate-200/80 dark:border-white/[0.12] shadow-[0_2px_6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_3px_8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]"
            />
          </button>
        </div>

        <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6">
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            className="w-full max-w-[390px] bg-white dark:bg-[#141a24] rounded-[24px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_22px_50px_-14px_rgba(15,23,42,0.16),0_6px_16px_-4px_rgba(15,23,42,0.06)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8)] px-6 py-8 sm:px-8 sm:py-9 text-center"
          >
            <div className="w-16 h-16 mx-auto mb-5 flex items-center justify-center">
              <svg viewBox="0 0 64 64" className="w-16 h-16 drop-shadow-[0_6px_14px_rgba(239,68,68,0.28)]" aria-hidden="true">
                <path
                  d="M28.5 8.8c1.6-2.7 5.4-2.7 7 0l22.2 38.4c1.6 2.7-.4 6.1-3.5 6.1H9.8c-3.1 0-5.1-3.4-3.5-6.1L28.5 8.8z"
                  fill="#ef4444"
                />
                <rect x="29.5" y="22" width="5" height="16" rx="2.5" fill="#ffffff" />
                <circle cx="32" cy="44" r="2.8" fill="#ffffff" />
              </svg>
            </div>

            <h1 className="text-[22px] sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              সংযোগের মেয়াদ শেষ!
            </h1>

            <div className="mt-3.5 flex items-start justify-center gap-2 text-left max-w-[300px] mx-auto">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" strokeWidth={2.2} />
              <p className="text-[13px] sm:text-sm text-red-600 dark:text-red-400 leading-relaxed font-medium">
                আপনার ইন্টারনেট সংযোগের মেয়াদ শেষ হয়ে গেছে। সংযোগ পুনরায় চালু করতে অনুগ্রহ করে বিল পরিশোধ করুন।
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowExpiredIntro(false)}
              className="mt-7 w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[15px] shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] dark:shadow-[0_4px_0_#059669,0_12px_24px_-6px_rgba(16,185,129,0.4),inset_0_1px_0_rgba(255,255,255,0.35)] active:translate-y-[2px] active:shadow-[0_2px_0_#047857,0_4px_10px_-4px_rgba(5,150,105,0.35)] transition-[transform,background-color,box-shadow] duration-150 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>বিল পরিশোধ করুন</span>
              <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
            </button>
          </motion.div>
        </main>

        <footer className="relative z-10 text-center text-xs text-slate-500 dark:text-slate-400 pb-2">
          Powered by: <span className="font-semibold text-slate-700 dark:text-slate-200">{result?.tenant_name || 'Mugdho'}</span>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // VIEW: MAIN SEARCH & INSTANT PAY PORTAL
  // =========================================================================
  return (
    <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200">
      {renderStudioBackdrop()}
      {renderTopBar()}

      <main className="relative z-10 flex-1 flex flex-col justify-end sm:justify-center sm:items-center sm:px-6 sm:py-6">
        {/* Mobile Hero Title Stage (for Step 1) */}
        {!result && (
          <div className="sm:hidden px-5 pt-2 pb-5 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-[20px] bg-white dark:bg-[#171f2e] p-2 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_16px_30px_-10px_rgba(15,23,42,0.22),0_4px_10px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_20px_36px_-10px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)] mb-3.5">
              <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-xl" />
            </div>
            <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-white">
              Pay Broadband Bill
            </h1>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
              Enter your Customer ID or mobile number
            </p>
          </div>
        )}

        {/* Step 1: Search Identifier Card */}
        {!result && (
          <div className="w-full sm:max-w-[440px] relative">
            <div
              aria-hidden="true"
              className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
            />

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
              className="relative w-full bg-white dark:bg-[#141a24] rounded-t-[30px] sm:rounded-[26px] border-t sm:border border-slate-200/90 dark:border-white/[0.09] shadow-[0_-12px_36px_-10px_rgba(15,23,42,0.12)] sm:shadow-[0_24px_54px_-14px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_-14px_40px_-10px_rgba(0,0,0,0.65)] sm:dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-7"
            >
              <div className="sm:hidden flex justify-center mb-4">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
              </div>

              {loading && qFromUrl && !error ? (
                <div className="py-10 text-center space-y-3">
                  <Loader2 className="w-7 h-7 animate-spin text-emerald-600 dark:text-emerald-400 mx-auto" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      আপনার অ্যাকাউন্ট তথ্য লোড হচ্ছে...
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                      {qFromUrl}
                    </p>
                  </div>
                </div>
              ) : (
                <>
              <div className="hidden sm:flex items-center gap-3.5 mb-6">
                <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-[#1a2230] p-1.5 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)] shrink-0">
                  <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-xl" />
                </div>
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
                    Pay Broadband Bill
                  </h1>
                  <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Instant renewal with bKash, Nagad, or Card
                  </p>
                </div>
              </div>

              <AnimatePresence>
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: EASE_OUT }}
                    className="mb-4 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-[13px] flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" strokeWidth={1.75} />
                    <div className="flex-1 leading-snug font-medium">{error}</div>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      aria-label="Dismiss error"
                      className="text-red-400 hover:text-red-600 dark:hover:text-red-200 shrink-0"
                    >
                      <X className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <form onSubmit={handleSearch} className="space-y-4">
                <div>
                  <label
                    htmlFor="pay-lookup"
                    className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Customer ID, mobile, or username
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 w-11 flex items-center justify-center pointer-events-none text-slate-400 dark:text-slate-500">
                      <User className="w-[18px] h-[18px]" strokeWidth={1.6} />
                    </div>
                    <input
                      id="pay-lookup"
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setError(null);
                      }}
                      placeholder="e.g. 100001 or 017xxxxxxxx"
                      className="w-full h-12 pl-11 pr-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:bg-white dark:focus:bg-[#111722] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 transition-colors"
                      autoFocus
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Clear input"
                        className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                      >
                        <X className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    No password needed — pay directly using your ISP subscriber ID.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[15px] shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] dark:shadow-[0_4px_0_#059669,0_12px_24px_-6px_rgba(16,185,129,0.4),inset_0_1px_0_rgba(255,255,255,0.35)] active:translate-y-[2px] active:shadow-[0_2px_0_#047857,0_4px_10px_-4px_rgba(5,150,105,0.35)] transition-[transform,background-color,box-shadow,opacity] duration-150 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.2} />
                      <span>Finding account</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" strokeWidth={2.2} />
                      <span>Find Account &amp; Pay</span>
                    </>
                  )}
                </button>
              </form>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.75} />
                  <span>Instant auto-reconnect</span>
                </span>
                <span>Zero extra fee</span>
              </div>
                </>
              )}
            </motion.div>
          </div>
        )}

        {/* Step 2: Account Found & Gateway Selection */}
        {result && (
          <div className="w-full sm:max-w-[480px] space-y-3 relative px-0 sm:px-0">
            <div className="px-4 sm:px-0">
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer py-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Search a different account</span>
              </button>
            </div>

            <div className="relative">
              <div
                aria-hidden="true"
                className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
              />

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: EASE_OUT }}
                className="relative w-full bg-white dark:bg-[#141a24] rounded-t-[30px] sm:rounded-[26px] border-t sm:border border-slate-200/90 dark:border-white/[0.09] shadow-[0_-12px_36px_-10px_rgba(15,23,42,0.12)] sm:shadow-[0_24px_54px_-14px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_-14px_40px_-10px_rgba(0,0,0,0.65)] sm:dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-7 space-y-5"
              >
                <div className="sm:hidden flex justify-center">
                  <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
                </div>

                {/* Account Identity Header */}
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-semibold text-base shrink-0">
                      {result.name ? result.name.charAt(0).toUpperCase() : 'U'}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="font-semibold text-base text-slate-900 dark:text-white truncate">
                          {result.name}
                        </h2>
                        {result.type === 'customer' && result.is_expired ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/12 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-[11px] font-medium shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            Expired
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Verified
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                        ID: {result.user_id}
                        {result.type === 'customer' && result.username && result.username !== result.user_id && (
                          <span> · {result.username}</span>
                        )}
                        {result.tenant_name && (
                          <span className="font-sans"> · {result.tenant_name}</span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Customer Details */}
                {result.type === 'customer' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.07]">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Plan</span>
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate block mt-0.5">
                        {result.package_name}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.07]">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Monthly Bill</span>
                      <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white tabular-nums block mt-0.5">
                        ৳{result.bill_amount}
                      </span>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${
                      result.is_expired
                        ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-500/25'
                        : 'bg-[#f4f7fb] dark:bg-[#1a2230] border-slate-200/80 dark:border-white/[0.07]'
                    }`}>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Current Status</span>
                      <span className={`font-semibold text-sm block mt-0.5 ${
                        result.is_expired
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}>
                        {result.is_expired ? 'Expired' : 'Active'}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-500/25">
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">New Expiry</span>
                      <span className="font-semibold text-sm text-emerald-700 dark:text-emerald-300 block mt-0.5">
                        {formatDate(result.new_expire_date)}
                      </span>
                    </div>
                  </div>
                )}

                {result.type === 'customer' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerPayMode('renew');
                          setAmount(String(result.payable_amount || result.bill_amount || ''));
                        }}
                        className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          customerPayMode === 'renew'
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                            : 'bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08]'
                        }`}
                      >
                        Renew / Pay Bill Now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerPayMode('wallet_topup');
                          setAmount(String(Math.round(Number(result.bill_amount || 500) * 3)));
                        }}
                        className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          customerPayMode === 'wallet_topup'
                            ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                            : 'bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08]'
                        }`}
                      >
                        Add Prepaid Wallet (৳{Number(result.wallet_balance ?? 0).toLocaleString()})
                      </button>
                    </div>

                    {customerPayMode === 'wallet_topup' && (
                      <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] space-y-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {[2, 3, 4, 6].map((m) => {
                            const presetAmt = Math.round(Number(result.bill_amount || 500) * m);
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setAmount(String(presetAmt))}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                                  Number(amount) === presetAmt
                                    ? 'bg-violet-600 text-white border-violet-600'
                                    : 'bg-white dark:bg-[#141a24] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/[0.1]'
                                }`}
                              >
                                {m} Mo (৳{presetAmt})
                              </button>
                            );
                          })}
                        </div>
                        <input
                          type="number"
                          min="10"
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          placeholder="Enter advance wallet amount"
                          className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.08] text-slate-900 dark:text-white font-mono text-sm font-semibold focus:outline-none focus:border-violet-500"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Reseller Topup */}
                {result.type === 'reseller' && (
                  <div className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] space-y-3">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Current Balance</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                        ৳{result.previous_balance}
                      </span>
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Top-up Amount (BDT)
                      </label>
                      <input
                        type="number"
                        min="10"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="Enter amount to recharge"
                        className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.08] text-slate-900 dark:text-white font-mono font-semibold tabular-nums focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15"
                      />
                    </div>
                  </div>
                )}

                {/* Total Payable Summary Well */}
                <div className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] flex items-center justify-between gap-4">
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      Total Payable
                    </span>
                    <span className="text-2xl sm:text-3xl font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                      ৳{getPayAmount()}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 block">
                      {result.type === 'customer' && customerPayMode === 'wallet_topup'
                        ? 'Advance Prepaid Wallet'
                        : result.type === 'reseller'
                        ? 'Instant Wallet Credit'
                        : '30 Days Renewal'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {result.type === 'customer' && customerPayMode === 'wallet_topup'
                        ? 'Auto-renews plan on expiry'
                        : 'Auto-activated after payment'}
                    </span>
                  </div>
                </div>

                {/* Payment Gateways */}
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Select Payment Method</span>
                  </div>

                  {gatewayMethods.length > 0 && (
                    <div className={`grid gap-2.5 ${
                      gatewayMethods.length === 1
                        ? 'grid-cols-1'
                        : gatewayMethods.length === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-1 sm:grid-cols-3'
                    }`}>
                      {gatewayMethods.map((method) => {
                        const gw = method.gateway;
                        const isBkash = gw === 'bkash';
                        const isSurjo = gw === 'surjopay';
                        const isNagad = gw === 'nagad';
                        const isSsl = gw === 'ssl' || gw === 'sslcommerz';
                        const isPaying = payLoading === gw;

                        let accentText = 'text-slate-900 dark:text-white';
                        let borderHover = 'hover:border-emerald-500/60 dark:hover:border-emerald-400/50';
                        let badgeLabel = 'Card / Bank';

                        if (isBkash) {
                          accentText = 'text-pink-600 dark:text-pink-400';
                          borderHover = 'hover:border-pink-500/60 dark:hover:border-pink-400/50';
                          badgeLabel = 'bKash';
                        } else if (isSurjo) {
                          accentText = 'text-amber-600 dark:text-amber-400';
                          borderHover = 'hover:border-amber-500/60 dark:hover:border-amber-400/50';
                          badgeLabel = 'SurjoPay';
                        } else if (isNagad) {
                          accentText = 'text-orange-600 dark:text-orange-400';
                          borderHover = 'hover:border-orange-500/60 dark:hover:border-orange-400/50';
                          badgeLabel = 'Nagad Pay';
                        } else if (isSsl) {
                          accentText = 'text-blue-600 dark:text-blue-400';
                          borderHover = 'hover:border-blue-500/60 dark:hover:border-blue-400/50';
                          badgeLabel = 'Debit / Credit Card';
                        }

                        const isSingle = gatewayMethods.length === 1;

                        return (
                          <button
                            key={gw}
                            type="button"
                            onClick={() => handlePay(gw)}
                            disabled={payLoading !== null}
                            className={`p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.08] ${borderHover} hover:bg-white dark:hover:bg-[#20293a] text-left transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm ${
                              isSingle ? 'flex items-center justify-between gap-3' : 'flex flex-col justify-between min-h-[100px]'
                            }`}
                          >
                            {isSingle ? (
                              <>
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#141a24] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                                    {isSsl ? (
                                      <CreditCard className={`w-4 h-4 ${accentText}`} />
                                    ) : (
                                      <Wallet className={`w-4 h-4 ${accentText}`} />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <span className={`font-semibold text-sm block ${accentText}`}>{badgeLabel}</span>
                                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate block">
                                      {isPaying ? 'Redirecting to gateway...' : method.description}
                                    </span>
                                  </div>
                                </div>
                                <span className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${accentText}`}>
                                  {isPaying ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <>
                                      <span>Pay Now</span>
                                      <ArrowRight className="w-4 h-4" />
                                    </>
                                  )}
                                </span>
                              </>
                            ) : (
                              <>
                                <div className="flex items-center justify-between w-full mb-2 gap-2">
                                  <span className={`font-semibold text-sm ${accentText}`}>{badgeLabel}</span>
                                  <div className="w-7 h-7 rounded-xl bg-white dark:bg-[#141a24] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                                    {isSsl ? (
                                      <CreditCard className={`w-3.5 h-3.5 ${accentText}`} />
                                    ) : (
                                      <Wallet className={`w-3.5 h-3.5 ${accentText}`} />
                                    )}
                                  </div>
                                </div>

                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                                  {isPaying ? (
                                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      <span>Redirecting...</span>
                                    </span>
                                  ) : (
                                    method.description
                                  )}
                                </p>
                              </>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {result?.type === 'customer' && mfsMethods.length > 0 && mfsWatchToken && getPayAmount() >= 10 && (
                    <MfsAutoPayPanel
                      wallets={mfsMethods}
                      amount={getPayAmount()}
                      referenceCode={mfsReference || result.user_id}
                      onCheckStatus={async (trxId) => {
                        const { data } = await api.get('/public/topup/mfs-status', {
                          params: {
                            token: mfsWatchToken,
                            ...(trxId ? { trx_id: trxId } : {}),
                          },
                        });
                        return data;
                      }}
                      onMatched={(matched) => {
                        setSearchParams(
                          () => {
                            const next = new URLSearchParams();
                            next.set('result', 'success');
                            if (matched.trx_id) next.set('txn_id', String(matched.trx_id));
                            if (matched.amount !== undefined) next.set('amount', String(matched.amount));
                            if (matched.gateway) next.set('gateway', String(matched.gateway));
                            return next;
                          },
                          { replace: true }
                        );
                      }}
                    />
                  )}

                  {gatewayMethods.length === 0 && (result?.type !== 'customer' || mfsMethods.length === 0) && (
                    <div className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.08] text-center text-xs text-slate-500 dark:text-slate-400">
                      No online payment methods configured for this provider. Please contact support.
                    </div>
                  )}
                </div>

                {error && (
                  <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs font-medium flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </motion.div>
            </div>
          </div>
        )}
      </main>

      {/* Desktop Minimal Footer */}
      <footer className="hidden sm:flex relative z-10 w-full max-w-6xl mx-auto px-8 py-5 text-xs text-slate-400 dark:text-slate-500 items-center justify-between">
        <span>© {new Date().getFullYear()} Mugdho Technologies</span>
        <div className="flex items-center gap-4">
          <Link to="/terms" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
            Terms
          </Link>
          <Link to="/privacy" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
            Privacy
          </Link>
          <Link to="/refund-policy" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
            Refund
          </Link>
          <Link to="/customer/login" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
            Customer Portal
          </Link>
          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>256-bit SSL</span>
          </span>
        </div>
      </footer>
    </div>
  );
}
