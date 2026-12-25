import { useState, useEffect, useRef, FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wifi,
  Phone,
  Smartphone,
  ArrowRight,
  CheckCircle2,
  Gauge,
  Clock,
  HardDrive,
  CreditCard,
  ShieldCheck,
  X,
  RefreshCw,
  Sun,
  Moon,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import {
  hotspotService,
  HotspotPortalData,
  HotspotPortalPackage,
} from '@/services/hotspot.service';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

function formatValidity(days: number, hours: number): string {
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} Day${days > 1 ? 's' : ''}`);
  if (hours > 0) parts.push(`${hours} Hour${hours > 1 ? 's' : ''}`);
  return parts.length > 0 ? parts.join(' ') : '1 Day';
}

function formatDurationSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

function formatBytesHuman(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const gb = bytes / 1073741824;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export default function HotspotPortalPage() {
  const { tenantId = '1', deviceId = '1' } = useParams<{ tenantId: string; deviceId: string }>();
  const [searchParams] = useSearchParams();

  const ctxStorageKey = `mugdho_hs_ctx_${tenantId}_${deviceId}`;
  const storedCtx = (() => {
    try {
      const raw = window.sessionStorage.getItem(ctxStorageKey);
      return raw ? (JSON.parse(raw) as { mac?: string; linkLogin?: string; linkOrig?: string }) : {};
    } catch {
      return {};
    }
  })();

  const routerMac = searchParams.get('mac') || storedCtx.mac || '';
  const routerError = searchParams.get('error') || '';
  const linkLogin = searchParams.get('link_login') || storedCtx.linkLogin || '';
  const linkOrig = searchParams.get('link_orig') || storedCtx.linkOrig || 'https://www.google.com';
  const paymentStatus = searchParams.get('payment_status') || '';
  const autoCodeParam = searchParams.get('auto_code') || '';

  useEffect(() => {
    const qMac = searchParams.get('mac');
    const qLogin = searchParams.get('link_login');
    const qOrig = searchParams.get('link_orig');
    if (qMac || qLogin) {
      try {
        window.sessionStorage.setItem(
          ctxStorageKey,
          JSON.stringify({
            mac: qMac || routerMac,
            linkLogin: qLogin || linkLogin,
            linkOrig: qOrig || linkOrig,
          })
        );
      } catch {
        // Ignore restricted WebView storage errors
      }
    }
  }, [ctxStorageKey, searchParams, routerMac, linkLogin, linkOrig]);

  const [portalData, setPortalData] = useState<HotspotPortalData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  // Single-field passwordless login
  const [loginInput, setLoginInput] = useState<string>(autoCodeParam || '');
  const [loginSubmitting, setLoginSubmitting] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string>(routerError);
  const [usageChecking, setUsageChecking] = useState<boolean>(false);
  const [usageInfo, setUsageInfo] = useState<{
    username: string;
    packageName: string;
    status: string;
    isOnline: boolean;
    validityDays: number;
    validityHours: number;
    expiresAt: string | null;
    remainingSeconds: number | null;
    uptimeSeconds: number;
    downloadBytes: number;
    uploadBytes: number;
    totalBytes: number;
    dataLimitMb: number;
  } | null>(null);
  const [connectedCreds, setConnectedCreds] = useState<{
    username: string;
    password: string;
    expiresAt: string | null;
  } | null>(null);

  // Hidden MikroTik form ref
  const mtkFormRef = useRef<HTMLFormElement>(null);
  const mtkUserRef = useRef<HTMLInputElement>(null);
  const mtkPassRef = useRef<HTMLInputElement>(null);
  const lastAutoSubmitRef = useRef<string>('');

  // Package purchase modal state
  const [buyPkg, setBuyPkg] = useState<HotspotPortalPackage | null>(null);
  const [buyPhone, setBuyPhone] = useState<string>('');
  const [selectedGateway, setSelectedGateway] = useState<string>('');
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const [buyLoading, setBuyLoading] = useState<boolean>(false);
  const [buyError, setBuyError] = useState<string>('');
  const [mfsPendingOrder, setMfsPendingOrder] = useState<{
    orderRef: string;
    orderToken: string;
    amount: number;
    sendMoneyNumber: string;
    packageName: string;
    phone: string;
  } | null>(null);

  const triggerMikrotikAutoLogin = (username: string, password: string, expiresAt: string | null) => {
    setConnectedCreds({ username, password, expiresAt });
  };

  // Submit hidden MikroTik login form reliably after React mounts it with credentials (regardless of portal loading state)
  useEffect(() => {
    if (!connectedCreds || !linkLogin) return;
    const submitKey = `${linkLogin}|${connectedCreds.username}|${connectedCreds.password}`;
    if (lastAutoSubmitRef.current === submitKey) return;
    const timer = window.setTimeout(() => {
      if (mtkFormRef.current) {
        if (mtkUserRef.current) mtkUserRef.current.value = connectedCreds.username;
        if (mtkPassRef.current) mtkPassRef.current.value = connectedCreds.password;
        lastAutoSubmitRef.current = submitKey;
        mtkFormRef.current.submit();
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [connectedCreds, linkLogin]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const res = await hotspotService.getPublicPortal(tenantId, deviceId);
        if (!active) return;
        setPortalData(res);
        if (res.paymentMethods?.length > 0) {
          setSelectedGateway(res.paymentMethods[0].gateway);
        }
      } catch (err: any) {
        if (!active) return;
        setLoadError(
          err?.response?.data?.message ||
            'Hotspot service is temporarily unavailable. Please contact support.'
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [tenantId, deviceId]);

  // If redirected back after successful gateway payment, auto-verify and log in
  useEffect(() => {
    if (paymentStatus === 'success' && autoCodeParam) {
      setLoginInput(autoCodeParam);
      void (async () => {
        try {
          const v = await hotspotService.verifyPortalLogin({
            tenantId,
            deviceId,
            code: autoCodeParam,
            mac: routerMac,
          });
          if (v.success) {
            triggerMikrotikAutoLogin(v.username, v.password, v.expiresAt);
          }
        } catch {
          // User can click Connect manually
        }
      })();
    } else if (paymentStatus === 'failed') {
      setLoginError('Payment was cancelled or could not be verified. Please try again.');
    }
  }, [paymentStatus, autoCodeParam, tenantId, deviceId, routerMac]);

  // Poll MFS pending order every 3 seconds until auto-matched by SMS
  useEffect(() => {
    if (!mfsPendingOrder) return;
    const timer = window.setInterval(async () => {
      try {
        const st = await hotspotService.getPortalOrderStatus(tenantId, mfsPendingOrder.orderRef, mfsPendingOrder.orderToken);
        if (st.status === 'paid' && st.voucherCode) {
          window.clearInterval(timer);
          setMfsPendingOrder(null);
          setBuyPkg(null);
          setLoginInput(st.voucherCode);
          triggerMikrotikAutoLogin(st.voucherCode, st.password || st.voucherCode, st.expiresAt);
        }
      } catch {
        // Silent retry
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [mfsPendingOrder, tenantId]);

  const handlePasswordlessLogin = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = loginInput.trim();
    if (!cleaned) {
      setLoginError('Please enter your Mobile Number or Voucher Code');
      return;
    }
    setLoginSubmitting(true);
    setLoginError('');
    try {
      const res = await hotspotService.verifyPortalLogin({
        tenantId,
        deviceId,
        code: cleaned,
        mac: routerMac,
      });
      if (res.success) {
        triggerMikrotikAutoLogin(res.username, res.password, res.expiresAt);
      }
    } catch (err: any) {
      setLoginError(
        err?.response?.data?.message || 'Unable to verify number or voucher code. Try buying a package below.'
      );
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleCheckUsage = async () => {
    const cleaned = loginInput.trim();
    if (!cleaned) {
      setLoginError('Enter your Mobile Number or Voucher Code first to check usage.');
      return;
    }
    setUsageChecking(true);
    setLoginError('');
    try {
      const res = await hotspotService.checkPortalUsage(tenantId, deviceId, cleaned);
      setUsageInfo(res.usage);
    } catch (err: any) {
      setUsageInfo(null);
      setLoginError(err?.response?.data?.message || 'Could not find usage for this number or code.');
    } finally {
      setUsageChecking(false);
    }
  };

  const handleStartPurchase = async (e: FormEvent) => {
    e.preventDefault();
    if (!buyPkg) return;
    if (!buyPhone.trim()) {
      setBuyError('Please enter your 11-digit mobile number');
      return;
    }
    if (!selectedGateway) {
      setBuyError('No active online payment method available. Contact support.');
      return;
    }
    setBuyLoading(true);
    setBuyError('');
    try {
      const res = await hotspotService.initiatePortalPurchase({
        tenantId,
        deviceId,
        packageId: buyPkg.id,
        phone: buyPhone.trim(),
        gateway: selectedGateway,
        mac: routerMac,
        linkLogin,
        linkOrig,
      });
      if (res.mode === 'mfs_manual') {
        setMfsPendingOrder({
          orderRef: res.orderRef,
          orderToken: res.orderToken || '',
          amount: res.amount,
          sendMoneyNumber: res.sendMoneyNumber,
          packageName: res.packageName || buyPkg.name,
          phone: res.phone || buyPhone.trim(),
        });
      } else if (res.payment_url) {
        window.location.href = res.payment_url;
      } else {
        setBuyError('Could not launch payment checkout. Please try again.');
      }
    } catch (err: any) {
      setBuyError(err?.response?.data?.message || 'Failed to initiate payment');
    } finally {
      setBuyLoading(false);
    }
  };

  const hiddenMikrotikForm = linkLogin ? (
    <form ref={mtkFormRef} method="post" action={linkLogin} className="hidden">
      <input ref={mtkUserRef} name="username" type="hidden" defaultValue={connectedCreds?.username || ''} />
      <input ref={mtkPassRef} name="password" type="hidden" defaultValue={connectedCreds?.password || ''} />
      <input name="dst" type="hidden" value={linkOrig} />
      <input name="popup" type="hidden" value="true" />
    </form>
  ) : null;

  if (loading) {
    return (
      <>
        {hiddenMikrotikForm}
        <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-6 gap-3.5 relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none fixed inset-0">
            <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-emerald-400/20 dark:bg-emerald-500/12 blur-[100px]" />
            <div className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-sky-400/20 dark:bg-cyan-500/10 blur-[110px]" />
          </div>
          <div className="relative z-10 w-10 h-10 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-emerald-600 dark:border-t-emerald-400 animate-spin" />
          {connectedCreds && (
            <p className="relative z-10 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Activating Wi-Fi for {connectedCreds.username}...
            </p>
          )}
        </div>
      </>
    );
  }

  if (loadError || !portalData) {
    return (
      <>
        {hiddenMikrotikForm}
        <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none fixed inset-0">
            <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-emerald-400/15 dark:bg-emerald-500/10 blur-[100px]" />
            <div className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-sky-400/15 dark:bg-cyan-500/10 blur-[110px]" />
          </div>
          <div className="relative z-10 max-w-md w-full bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] rounded-[26px] p-7 text-center space-y-3 shadow-[0_24px_54px_-14px_rgba(15,23,42,0.18)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8)]">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 flex items-center justify-center mx-auto">
              <Wifi className="w-6 h-6 text-rose-500" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Hotspot Unavailable</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">{loadError}</p>
          </div>
        </div>
      </>
    );
  }

  const { branding, packages, paymentMethods } = portalData;
  const effectiveLogoUrl =
    (isDark
      ? branding.logoHotspotUrl || branding.logoDarkUrl || branding.logoUrl
      : branding.logoHotspotUrl || branding.logoUrl) || '/logo-icon.svg';

  return (
    <div className="min-h-[100dvh] w-full bg-[#e6ecf4] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200">
      {hiddenMikrotikForm}

      {/* Studio 3D Backdrop (Matching LoginPage & CustomerLoginPage) */}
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

      {/* Top App Bar */}
      <header className="relative z-20 w-full max-w-5xl mx-auto px-4 sm:px-8 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 sm:py-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center shrink-0">
            <img
              src={effectiveLogoUrl}
              alt={branding.tenantName}
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <div className="leading-tight min-w-0">
            <span className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-white block truncate">
              {branding.tenantName}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
              <Wifi className="w-3 h-3 text-emerald-500 shrink-0" />
              <span className="truncate">High-Speed Wi-Fi Hotspot</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {branding.supportPhone && (
            <a
              href={`tel:${branding.supportPhone}`}
              className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-full bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 shadow-[0_3px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.8} />
              <span className="hidden xs:inline sm:inline">{branding.supportPhone}</span>
              <span className="xs:hidden sm:hidden">Support</span>
            </a>
          )}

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

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full max-w-5xl mx-auto px-0 sm:px-6 pb-8 space-y-8">
        {/* Mobile Hero Badge Stage */}
        <div className="sm:hidden px-5 pt-2 pb-1 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-[20px] bg-white dark:bg-[#171f2e] p-2 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_16px_30px_-10px_rgba(15,23,42,0.22),0_4px_10px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_20px_36px_-10px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)] mb-3.5">
            <img
              src={effectiveLogoUrl}
              alt={branding.tenantName}
              className="w-full h-full rounded-xl object-contain"
            />
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-white">
            Connect to {branding.tenantName}
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            Enter your mobile number or voucher code — no password needed
          </p>
        </div>

        {/* 3D Layered Wi-Fi Sign-in Card */}
        <div className="w-full max-w-[460px] mx-auto relative">
          {/* Desktop 3D Backplate Layer */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
          />

          <motion.section
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="relative w-full bg-white dark:bg-[#141a24] rounded-t-[30px] sm:rounded-[26px] border-t sm:border border-slate-300/80 dark:border-white/[0.09] shadow-[0_-12px_36px_-10px_rgba(15,23,42,0.14)] sm:shadow-[0_24px_54px_-14px_rgba(15,23,42,0.2),0_4px_14px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_-14px_40px_-10px_rgba(0,0,0,0.65)] sm:dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] px-5 pt-4 pb-6 sm:p-7 space-y-4"
          >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center mb-1">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
            </div>

            {/* Desktop Card Title */}
            <div className="hidden sm:flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-[#1a2230] p-1.5 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)] shrink-0">
                <img
                  src={effectiveLogoUrl}
                  alt={branding.tenantName}
                  className="w-full h-full rounded-xl object-contain"
                />
              </div>
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
                  Connect to Wi-Fi
                </h1>
                <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Mobile number or voucher code — instant 1-step login
                </p>
              </div>
            </div>

            {connectedCreds && (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex flex-col gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-[13px] space-y-0.5">
                    <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                      Wi-Fi Activated for {connectedCreds.username}!
                    </p>
                    <p className="text-emerald-700 dark:text-emerald-300 text-xs">
                      {linkLogin
                        ? 'Connecting you to internet now...'
                        : `Your Wi-Fi access is ready. Code: ${connectedCreds.username}`}
                    </p>
                  </div>
                </div>
                {linkLogin && (
                  <button
                    type="button"
                    onClick={() => mtkFormRef.current?.submit()}
                    className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm"
                  >
                    Connect Internet Now
                  </button>
                )}
              </div>
            )}

            <AnimatePresence>
              {loginError && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-[13px] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" strokeWidth={1.75} />
                  <div className="flex-1 leading-snug font-medium">{loginError}</div>
                </motion.div>
              )}
            </AnimatePresence>

            <form onSubmit={(e) => void handlePasswordlessLogin(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="hotspot-login-input"
                  className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Mobile number or voucher code
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 w-11 flex items-center justify-center pointer-events-none text-slate-400 dark:text-slate-500">
                    <Smartphone className="w-[18px] h-[18px]" strokeWidth={1.6} />
                  </div>
                  <input
                    id="hotspot-login-input"
                    type="text"
                    value={loginInput}
                    onChange={(e) => setLoginInput(e.target.value)}
                    placeholder="017XXXXXXXX or HS123456"
                    className="w-full h-12 pl-11 pr-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm font-mono font-semibold focus:outline-none focus:bg-white dark:focus:bg-[#111722] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 transition-colors"
                    required
                  />
                </div>
              </div>

              {/* Tactile 3D Emerald Push Button */}
              <button
                type="submit"
                disabled={loginSubmitting}
                className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[15px] shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] dark:shadow-[0_4px_0_#059669,0_12px_24px_-6px_rgba(16,185,129,0.4),inset_0_1px_0_rgba(255,255,255,0.35)] active:translate-y-[2px] active:shadow-[0_2px_0_#047857,0_4px_10px_-4px_rgba(5,150,105,0.35)] transition-[transform,background-color,box-shadow,opacity] duration-150 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
              >
                {loginSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.2} />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <span>Connect Wi-Fi</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
                  </>
                )}
              </button>
            </form>

            {/* Quick Usage Lookup Strip */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => void handleCheckUsage()}
                disabled={usageChecking}
                className="w-full h-11 px-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-[13px] font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between transition-colors disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
                  <span>{usageChecking ? 'Checking remaining time & data...' : 'Check Remaining Time & Data Usage'}</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.8} />
              </button>
            </div>

            {usageInfo && (
              <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.09] bg-[#f4f7fb] dark:bg-[#0d121a] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/[0.08] pb-2.5">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Account</span>
                    <div className="text-sm font-mono font-bold text-slate-900 dark:text-white">
                      {usageInfo.username} · {usageInfo.packageName}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold border shadow-sm ${
                      usageInfo.isOnline
                        ? 'bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600'
                        : usageInfo.status === 'ACTIVE'
                        ? 'bg-gradient-to-r from-blue-100 to-indigo-100 text-blue-800 border-blue-400 dark:from-blue-900/40 dark:to-indigo-900/40 dark:text-blue-300 dark:border-blue-600'
                        : usageInfo.status === 'UNUSED'
                        ? 'bg-gradient-to-r from-amber-100 to-orange-100 text-amber-800 border-amber-400 dark:from-amber-900/40 dark:to-orange-900/40 dark:text-amber-300 dark:border-amber-600'
                        : 'bg-gradient-to-r from-rose-100 to-red-100 text-rose-800 border-rose-400 dark:from-rose-900/40 dark:to-red-900/40 dark:text-rose-300 dark:border-rose-600'
                    }`}
                  >
                    {usageInfo.isOnline ? 'Online Now' : usageInfo.status}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Time Used</span>
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {formatDurationSeconds(usageInfo.uptimeSeconds)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Time Left</span>
                    <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                      {usageInfo.remainingSeconds !== null
                        ? formatDurationSeconds(usageInfo.remainingSeconds)
                        : usageInfo.status === 'UNUSED'
                        ? formatValidity(usageInfo.validityDays, usageInfo.validityHours)
                        : 'Unlimited'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Data Used (DL + UL)</span>
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {formatBytesHuman(usageInfo.totalBytes)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Data Limit</span>
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {usageInfo.dataLimitMb > 0
                        ? `${(usageInfo.dataLimitMb / 1024).toFixed(1)} GB`
                        : 'Unlimited'}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            {/* Quiet Security Footer Strip */}
            <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.75} />
                <span>Encrypted Wi-Fi session</span>
              </span>
              <span>{branding.tenantName}</span>
            </div>
          </motion.section>
        </div>

        {/* Router Hotspot Packages List */}
        <section className="px-4 sm:px-0 space-y-4">
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
                Instant Wi-Fi Packages
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Choose a plan below and activate immediately with your mobile number
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 shadow-sm">
              {packages.length} Plans
            </span>
          </div>

          {packages.length === 0 ? (
            <div className="bg-white dark:bg-[#141a24] border border-slate-300/80 dark:border-white/[0.09] rounded-[24px] p-8 text-center text-sm text-slate-500 dark:text-slate-400 shadow-sm">
              No online Wi-Fi packages are currently available. Please contact support or enter a voucher code above.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="bg-white dark:bg-[#141a24] border border-slate-300/80 dark:border-white/[0.09] rounded-[24px] overflow-hidden shadow-[0_14px_34px_-12px_rgba(15,23,42,0.16),0_2px_6px_-1px_rgba(15,23,42,0.06)] dark:shadow-[0_16px_36px_-12px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col justify-between hover:border-emerald-500/70 dark:hover:border-emerald-500/50 transition-all"
                >
                  <div
                    className="h-1.5 w-full"
                    style={{ backgroundColor: pkg.color || '#059669' }}
                  />
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-3.5">
                      <div className="flex items-start justify-between gap-2.5">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                          {pkg.name}
                        </h3>
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/90 dark:border-emerald-500/30 text-sm sm:text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0 tabular-nums">
                          ৳{pkg.price.toLocaleString('en-BD')}
                        </span>
                      </div>

                      <div className="rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.06] p-3 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
                            <span className="w-5 h-5 rounded-md bg-sky-100 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                              <Gauge className="w-3 h-3" />
                            </span>
                            Speed
                          </span>
                          <strong className="font-mono text-slate-900 dark:text-white">{pkg.downloadMbps} Mbps</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
                            <span className="w-5 h-5 rounded-md bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              <Clock className="w-3 h-3" />
                            </span>
                            Validity
                          </span>
                          <strong className="text-slate-900 dark:text-white">{formatValidity(pkg.validityDays, pkg.validityHours)}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
                            <span className="w-5 h-5 rounded-md bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                              <HardDrive className="w-3 h-3" />
                            </span>
                            Data
                          </span>
                          <strong className="text-slate-900 dark:text-white">
                            {pkg.dataVolumeType === 'gb' && pkg.dataVolumeGb
                              ? `${pkg.dataVolumeGb} GB`
                              : 'Unlimited'}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setBuyPkg(pkg);
                        setBuyError('');
                        setMfsPendingOrder(null);
                      }}
                      className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 rounded-2xl bg-slate-900 hover:bg-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_3px_0_#0f172a,0_8px_18px_-6px_rgba(15,23,42,0.3)] dark:shadow-[0_3px_0_#059669,0_8px_18px_-6px_rgba(16,185,129,0.3)] active:translate-y-[1px] transition-all cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Buy &amp; Connect</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-8 py-4 text-xs text-slate-400 dark:text-slate-500 flex items-center justify-between">
        <span>© {new Date().getFullYear()} {branding.tenantName}</span>
        <span>Protected Wi-Fi Portal</span>
      </footer>

      {/* Online Purchase Modal / Mobile Bottom Sheet */}
      <AnimatePresence>
        {buyPkg && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            onClick={() => {
              setBuyPkg(null);
              setMfsPendingOrder(null);
            }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 dark:bg-black/75 backdrop-blur-[2px]"
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white dark:bg-[#141a24] border-t sm:border border-slate-200 dark:border-white/[0.09] rounded-t-[28px] sm:rounded-[24px] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.4)] px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 space-y-4"
            >
              <div className="sm:hidden flex justify-center mb-1">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
              </div>

              <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/[0.08] pb-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {buyPkg.name} — ৳{buyPkg.price}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatValidity(buyPkg.validityDays, buyPkg.validityHours)} ·{' '}
                    {buyPkg.dataVolumeType === 'gb' && buyPkg.dataVolumeGb
                      ? `${buyPkg.dataVolumeGb} GB`
                      : 'Unlimited Data'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBuyPkg(null);
                    setMfsPendingOrder(null);
                  }}
                  className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {mfsPendingOrder ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2 text-xs sm:text-sm">
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      Send Money Instructions (Auto-Verify)
                    </p>
                    <p className="text-amber-800 dark:text-amber-300">
                      1. Send Money exact{' '}
                      <strong className="font-mono text-base">৳{mfsPendingOrder.amount}</strong> to{' '}
                      <strong className="font-mono text-base">{mfsPendingOrder.sendMoneyNumber}</strong>
                    </p>
                    <p className="text-amber-800 dark:text-amber-300">
                      2. Put Reference:{' '}
                      <strong className="font-mono text-base bg-white dark:bg-[#0d121a] px-2 py-0.5 rounded border border-amber-300 dark:border-amber-700">
                        {mfsPendingOrder.orderRef}
                      </strong>
                    </p>
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 pt-1 flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Waiting for SMS confirmation... Wi-Fi will activate automatically!
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleStartPurchase(e)} className="space-y-4">
                  {buyError && (
                    <div className="rounded-2xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 font-medium">
                      {buyError}
                    </div>
                  )}

                  <div>
                    <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Your Mobile Number (Used as Wi-Fi Login ID)
                    </label>
                    <input
                      type="tel"
                      value={buyPhone}
                      onChange={(e) => setBuyPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full h-12 px-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)] text-sm font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#111722] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 transition-colors"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                      Select Payment Method
                    </label>
                    {paymentMethods.length === 0 ? (
                      <p className="text-xs text-rose-500">
                        No online payment gateway is active yet. Please contact support.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {paymentMethods.map((pm) => (
                          <label
                            key={pm.gateway}
                            className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                              selectedGateway === pm.gateway
                                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                                : 'border-slate-200 dark:border-white/[0.08] bg-[#f4f7fb] dark:bg-[#0d121a] hover:bg-slate-100 dark:hover:bg-[#1a2230]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="radio"
                                name="gateway"
                                value={pm.gateway}
                                checked={selectedGateway === pm.gateway}
                                onChange={() => setSelectedGateway(pm.gateway)}
                                className="accent-emerald-600"
                              />
                              <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">
                                {pm.label}
                              </span>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setBuyPkg(null)}
                      className="px-4 h-11 rounded-2xl text-sm font-semibold border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={buyLoading || paymentMethods.length === 0}
                      className="inline-flex items-center gap-2 px-5 h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_3px_0_#047857] active:translate-y-[1px] disabled:opacity-50"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>{buyLoading ? 'Processing...' : `Pay ৳${buyPkg.price}`}</span>
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
