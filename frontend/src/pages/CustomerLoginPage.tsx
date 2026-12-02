import { useState, FormEvent, useEffect } from 'react';
import { useNavigate, Link, Navigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  Phone,
  Eye,
  EyeOff,
  ArrowRight,
  CreditCard,
  AlertCircle,
  X,
  HelpCircle,
  ShieldCheck,
  Check,
  Loader2,
  Sun,
  Moon,
} from 'lucide-react';
import { authService, AuthError } from '@/services/auth.service';
import { sanitizeErrorMessage } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { useTheme } from '@/contexts/ThemeContext';
import { getPortalSurface } from '@/lib/domainRouting';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function CustomerLoginPage() {
  const navigate = useNavigate();
  const { setUser, user, isAuthenticated } = useAuthStore();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const quickPayPath = getPortalSurface() === 'pay' ? '/' : '/topup';

  const [login, setLogin] = useState('');
  const [phone, setPhone] = useState('');
  const [showPhone, setShowPhone] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [company, setCompany] = useState<{ name: string; logoUrl: string | null } | null>(null);

  // Load remembered customer login and company branding on mount
  useEffect(() => {
    const savedLogin = localStorage.getItem('mugdho_customer_login');
    if (savedLogin) {
      setLogin(savedLogin);
      setRememberMe(true);
    }
    const savedCompany = localStorage.getItem('mugdho_customer_company');
    if (savedCompany) {
      try {
        setCompany(JSON.parse(savedCompany));
      } catch {}
    }
  }, []);

  if (isAuthenticated && user) {
    const target =
      user.role_code === 'customer' || user.user_type === 'customer'
        ? '/customer/dashboard'
        : '/dashboard';
    return <Navigate to={target} replace />;
  }

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      if (rememberMe) {
        localStorage.setItem('mugdho_customer_login', login.trim());
      } else {
        localStorage.removeItem('mugdho_customer_login');
      }

      const response = await authService.customerLogin(login.trim(), phone.trim());
      const userObj = response?.user || (response as any)?.data?.user;
      const compObj =
        (response as any)?.company ||
        (response as any)?.data?.company ||
        (userObj as any)?.company;

      if (!userObj) {
        setError((response as any)?.message || 'Customer authentication failed. Please try again.');
        return;
      }

      if (compObj) {
        localStorage.setItem('mugdho_customer_company', JSON.stringify(compObj));
      }

      setUser(userObj);
      if (userObj.role_code === 'customer' || userObj.user_type === 'customer') {
        navigate('/customer/dashboard', { replace: true });
      } else {
        setError('Invalid Customer ID or registered mobile number.');
      }
    } catch (err: any) {
      const authError = err as AuthError & { message?: string | string[] };
      const msg =
        authError?.message ||
        err?.response?.data?.message ||
        'Invalid Customer ID or registered mobile number.';
      const cleanMsg = Array.isArray(msg) ? msg[0] : (msg as string);
      setError(sanitizeErrorMessage(cleanMsg));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200">
      {/* Subtle Animated 3D Studio Background */}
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
      <header className="relative z-20 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 sm:py-5 flex items-center justify-between gap-3">
        <Link to="/customer/login" className="flex items-center gap-2.5 focus:outline-none min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center shrink-0">
            <img
              src={company?.logoUrl || '/logo-icon.svg'}
              alt={company?.name || 'Mugdho'}
              className="w-full h-full rounded-xl object-contain"
            />
          </div>
          <div className="leading-tight min-w-0">
            <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white block truncate">
              {company?.name || 'Mugdho'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Customer Self-Care
            </span>
          </div>
        </Link>

        {/* Right Controls: Quick Pay Link + 3D Dark/Light Switch + Help */}
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to={quickPayPath}
            className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white shadow-[0_3px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors"
          >
            <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.8} />
            <span>Quick Pay</span>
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

          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            aria-label="Customer access guide"
            className="w-9 h-9 rounded-full bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shadow-[0_3px_10px_-3px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Main Content: Native App Stack on Mobile, Centered 3D Stage on Desktop */}
      <main className="relative z-10 flex-1 flex flex-col justify-end sm:justify-center sm:items-center sm:px-6 sm:py-6">
        {/* Mobile Hero Badge Stage */}
        <div className="sm:hidden px-5 pt-2 pb-5 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-[20px] bg-white dark:bg-[#171f2e] p-2 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_16px_30px_-10px_rgba(15,23,42,0.22),0_4px_10px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_20px_36px_-10px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)] mb-3.5">
            <img
              src={company?.logoUrl || '/logo-icon.svg'}
              alt={company?.name || 'Mugdho'}
              className="w-full h-full rounded-xl object-contain"
            />
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-white">
            Customer Sign in
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            Use your Customer ID and registered mobile number
          </p>
        </div>

        {/* 3D Layered Container */}
        <div className="w-full sm:max-w-[430px] relative">
          {/* Desktop 3D Backplate Layer */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
          />

          {/* Main 3D Card / Mobile Bottom Sheet */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="relative w-full bg-white dark:bg-[#141a24] rounded-t-[30px] sm:rounded-[26px] border-t sm:border border-slate-200/90 dark:border-white/[0.09] shadow-[0_-12px_36px_-10px_rgba(15,23,42,0.12)] sm:shadow-[0_24px_54px_-14px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_-14px_40px_-10px_rgba(0,0,0,0.65)] sm:dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-7"
          >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center mb-4">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
            </div>

            {/* Desktop Card Title */}
            <div className="hidden sm:flex items-center gap-3.5 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-[#1a2230] p-1.5 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)] shrink-0">
                <img
                  src={company?.logoUrl || '/logo-icon.svg'}
                  alt={company?.name || 'Mugdho'}
                  className="w-full h-full rounded-xl object-contain"
                />
              </div>
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
                  Customer Sign in
                </h1>
                <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Customer ID &amp; registered mobile or password
                </p>
              </div>
            </div>

            {/* Error Notification */}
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

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Customer ID / Username */}
              <div>
                <label
                  htmlFor="customer-login"
                  className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Customer ID, username, or email
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 w-11 flex items-center justify-center pointer-events-none text-slate-400 dark:text-slate-500">
                    <User className="w-[18px] h-[18px]" strokeWidth={1.6} />
                  </div>
                  <input
                    id="customer-login"
                    type="text"
                    autoComplete="username"
                    required
                    value={login}
                    onChange={(e) => setLogin(e.target.value)}
                    placeholder="e.g. 100001 or username"
                    disabled={isLoading}
                    className="w-full h-12 pl-11 pr-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:bg-white dark:focus:bg-[#111722] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 transition-colors disabled:opacity-60"
                  />
                  {login && (
                    <button
                      type="button"
                      onClick={() => setLogin('')}
                      aria-label="Clear Customer ID"
                      className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      <X className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </div>

              {/* Mobile Number / Password */}
              <div>
                <label
                  htmlFor="customer-phone"
                  className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Registered mobile or password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 w-11 flex items-center justify-center pointer-events-none text-slate-400 dark:text-slate-500">
                    <Phone className="w-[18px] h-[18px]" strokeWidth={1.6} />
                  </div>
                  <input
                    id="customer-phone"
                    type={showPhone ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017xxxxxxxx"
                    disabled={isLoading}
                    className="w-full h-12 pl-11 pr-12 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm font-mono focus:outline-none focus:bg-white dark:focus:bg-[#111722] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 transition-colors disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPhone(!showPhone)}
                    className="absolute inset-y-0 right-0 w-12 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus:outline-none transition-colors"
                    tabIndex={-1}
                    aria-label={showPhone ? 'Hide input' : 'Show input'}
                  >
                    {showPhone ? (
                      <EyeOff className="w-[18px] h-[18px]" strokeWidth={1.6} />
                    ) : (
                      <Eye className="w-[18px] h-[18px]" strokeWidth={1.6} />
                    )}
                  </button>
                </div>
              </div>

              {/* Remember Me & Help */}
              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={rememberMe}
                  onClick={() => setRememberMe((prev) => !prev)}
                  className="inline-flex items-center gap-2.5 py-1 text-left focus:outline-none group"
                >
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                      rememberMe
                        ? 'bg-emerald-600 dark:bg-emerald-500 border-emerald-600 dark:border-emerald-500 text-white dark:text-slate-950 shadow-[0_2px_0_#047857]'
                        : 'bg-[#f4f7fb] dark:bg-[#0d121a] border-slate-300 dark:border-white/[0.15] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)]'
                    }`}
                  >
                    {rememberMe && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  </span>
                  <span className="text-[13px] font-medium text-slate-600 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-200 transition-colors">
                    Remember ID
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowHelpModal(true)}
                  className="text-[13px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline py-1"
                >
                  Need help?
                </button>
              </div>

              {/* Tactile 3D Push Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[15px] shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] dark:shadow-[0_4px_0_#059669,0_12px_24px_-6px_rgba(16,185,129,0.4),inset_0_1px_0_rgba(255,255,255,0.35)] active:translate-y-[2px] active:shadow-[0_2px_0_#047857,0_4px_10px_-4px_rgba(5,150,105,0.35)] dark:active:shadow-[0_2px_0_#059669,0_4px_12px_-4px_rgba(16,185,129,0.3)] transition-[transform,background-color,box-shadow,opacity] duration-150 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2 cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.2} />
                    <span>Signing in</span>
                  </>
                ) : (
                  <>
                    <span>Sign in</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
                  </>
                )}
              </button>
            </form>

            {/* Quick Pay Action Strip */}
            <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
              <Link
                to={quickPayPath}
                className="w-full h-11 px-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-[13px] font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.7} />
                  <span>Pay bill without logging in</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.8} />
              </Link>
            </div>

            {/* Quiet Security Footer Strip */}
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.75} />
                <span>Encrypted session</span>
              </span>
              <span>{company?.name || 'Mugdho Self-Care'}</span>
            </div>
          </motion.div>
        </div>
      </main>

      {/* Desktop Minimal Footer */}
      <footer className="hidden sm:flex relative z-10 w-full max-w-6xl mx-auto px-8 py-5 text-xs text-slate-400 dark:text-slate-500 items-center justify-between">
        <span>© {new Date().getFullYear()} {company?.name || 'Mugdho Technologies'}</span>
        <div className="flex items-center gap-4">
          <Link to={quickPayPath} className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
            Quick Pay
          </Link>
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
          >
            Access guide
          </button>
        </div>
      </footer>

      {/* Access Guide: Bottom Sheet on Mobile, 3D Dialog on Desktop */}
      <AnimatePresence>
        {showHelpModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            onClick={() => setShowHelpModal(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/55 dark:bg-black/70 backdrop-blur-[2px]"
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white dark:bg-[#141a24] border-t sm:border border-slate-200 dark:border-white/[0.09] rounded-t-[28px] sm:rounded-[24px] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.4)] px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6"
            >
              <div className="sm:hidden flex justify-center mb-3">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
              </div>

              <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/80 dark:border-white/[0.08]">
                <div className="flex items-center gap-2.5">
                  <HelpCircle className="w-[18px] h-[18px] text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
                  <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                    Customer access guide
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHelpModal(false)}
                  aria-label="Close access guide"
                  className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>

              <div className="py-5 space-y-4 text-[13px] text-slate-600 dark:text-slate-300">
                <div className="space-y-1">
                  <h4 className="font-semibold text-slate-900 dark:text-white">
                    Customer ID &amp; mobile number
                  </h4>
                  <p className="leading-relaxed text-slate-500 dark:text-slate-400">
                    Sign in using your ISP Customer ID (or PPPoE username) and the mobile number registered on your internet account.
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-600 dark:text-slate-300">
                  Prefer paying right away?{' '}
                  <Link
                    to={quickPayPath}
                    onClick={() => setShowHelpModal(false)}
                    className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Open Quick Pay
                  </Link>{' '}
                  without signing in.
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="w-full h-11 rounded-2xl bg-slate-900 dark:bg-white/[0.08] hover:bg-slate-800 dark:hover:bg-white/[0.12] text-white text-[13px] font-semibold transition-colors"
              >
                Done
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
