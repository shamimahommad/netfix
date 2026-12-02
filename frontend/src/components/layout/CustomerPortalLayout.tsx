import { Outlet, NavLink } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  CreditCard,
  FileText,
  Ticket,
  BarChart3,
  LogOut,
  User,
  Copy,
  Check,
  Moon,
  Sun,
  ChevronDown,
  Wifi,
  WifiOff,
  UserCog,
} from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuthStore } from '@/stores/authStore';
import { useCustomerPortalProfile } from '@/contexts/CustomerPortalContext';
import { authService } from '@/services/auth.service';
import { customerPortalService } from '@/services/customer-portal.service';
import { DesignModeSwitcher, CustomerProfileModal } from '@/components/customer-portal';
import { useState, useEffect, useRef } from 'react';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const navItems = [
  { path: '/customer/dashboard', label: 'Home', icon: LayoutDashboard },
  { path: '/customer/pay-bill', label: 'Pay Bill', icon: CreditCard },
  { path: '/customer/payment-history', label: 'History', icon: FileText },
  { path: '/customer/ticket', label: 'Ticket', icon: Ticket },
  { path: '/customer/report', label: 'Report', icon: BarChart3 },
];

function ProfileDropdown({
  profile,
  user,
  onLogout,
  onCopy,
  copied,
  onOpenEditProfile,
}: {
  profile: any;
  user: any;
  onLogout: () => void;
  onCopy: (t: string) => void;
  copied: boolean;
  onOpenEditProfile: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 pl-1.5 pr-2.5 h-9 rounded-full bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] shadow-[0_3px_10px_-3px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-slate-300 dark:hover:border-white/[0.18] transition-colors cursor-pointer"
      >
        <div className="relative w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <User className="w-3.5 h-3.5" strokeWidth={2} />
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-white dark:border-[#161e2b] ${
              profile?.onlineStatus ? 'bg-emerald-500' : 'bg-slate-400'
            }`}
          />
        </div>
        <span className="hidden sm:block text-xs font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[110px]">
          {profile?.fullName || user?.first_name || 'Customer'}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div
              className="sm:hidden fixed inset-0 bg-slate-950/50 dark:bg-black/65 z-[90] backdrop-blur-[2px]"
              onClick={() => setOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="fixed inset-x-3 top-16 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-80 rounded-[24px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.09)] z-[100] overflow-hidden text-slate-800 dark:text-slate-200"
            >
              <div className="p-4 sm:p-5 border-b border-slate-200/70 dark:border-white/[0.07]">
                <div className="flex items-center gap-3">
                  <div className="relative w-11 h-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-slate-200/90 dark:border-white/[0.08] shrink-0">
                    <User className="w-5 h-5" />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-[#141a24] ${
                        profile?.onlineStatus ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900 dark:text-white truncate text-sm">
                      {profile?.fullName || user?.first_name || 'Customer'}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        profile?.onlineStatus
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {profile?.onlineStatus ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                      {profile?.onlineStatus ? 'Online' : 'Offline'}
                    </span>
                  </div>
                </div>

                <div className="mt-3.5 space-y-2 text-xs">
                  {(user?.email || profile?.email) && (
                    <p className="text-slate-500 dark:text-slate-400 truncate font-mono">
                      {user.email || profile.email}
                    </p>
                  )}
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                    <span className="text-slate-400">ID</span>
                    <span className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono truncate">
                        {profile?.customerCode || '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCopy(profile?.customerCode || '')}
                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                        title="Copy ID"
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </span>
                    <span className="text-slate-400">Mobile</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono truncate">
                      {profile?.phone || '—'}
                    </span>
                    <span className="text-slate-400">Address</span>
                    <span
                      className="font-medium text-slate-700 dark:text-slate-300 truncate"
                      title={profile?.address || 'Not specified'}
                    >
                      {profile?.address || 'Not specified'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenEditProfile();
                    }}
                    className="flex items-center justify-center gap-2 w-full h-10 px-3 rounded-xl bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] text-slate-800 dark:text-slate-200 font-semibold text-xs border border-slate-200/80 dark:border-white/[0.08] transition-colors cursor-pointer"
                  >
                    <UserCog className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Edit Profile</span>
                  </button>
                </div>
              </div>

              <div className="px-4 py-2.5 border-b border-slate-200/70 dark:border-white/[0.06] bg-[#f4f7fb]/60 dark:bg-[#0d121a]/60 flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">View Mode</span>
                <DesignModeSwitcher variant="segmented" />
              </div>

              <div className="p-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onLogout();
                  }}
                  className="flex items-center gap-2.5 w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function CustomerPortalLayout() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const { user, logout } = useAuthStore();
  const { profile, setProfile } = useCustomerPortalProfile();
  const [copied, setCopied] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);

  useEffect(() => {
    customerPortalService
      .getDashboard()
      .then((res) => {
        const c = res.data?.customer;
        const comp = res.data?.company;
        const onlineStatus = res.data?.network?.onlineStatus ?? false;
        if (c)
          setProfile({
            fullName: c.fullName,
            customerCode: c.customerCode,
            phone: c.phone ?? null,
            email: c.email ?? null,
            address: c.address ?? null,
            onlineStatus,
            company: comp ?? null,
          });
      })
      .catch(() => {});
  }, [setProfile]);

  const handleLogout = async () => {
    await authService.logout();
    logout();
    window.location.replace('/customer/login');
  };

  const copyId = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="min-h-0 flex-1 flex flex-col bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 relative transition-colors duration-200 customer-portal-app">
      {/* Subtle 3D Studio Backdrop matching LoginPage */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(255,255,255,0.92),transparent)] dark:bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(30,41,59,0.5),transparent)]" />
        <div className="absolute -inset-6 opacity-50 dark:opacity-35 bg-[radial-gradient(rgba(15,23,42,0.12)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.11)_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_40%,#000_25%,transparent_85%)]" />
        <div className="absolute -top-28 -left-24 w-[28rem] sm:w-[36rem] h-[28rem] sm:h-[36rem] rounded-full bg-emerald-400/18 dark:bg-emerald-500/10 blur-[100px]" />
        <div className="absolute -bottom-32 -right-24 w-[26rem] sm:w-[34rem] h-[26rem] sm:h-[34rem] rounded-full bg-sky-400/18 dark:bg-cyan-500/10 blur-[110px]" />
      </div>

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 w-full bg-[#eef2f7]/85 dark:bg-[#0b0f17]/85 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.07] transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16 gap-3">
            {/* Brand Tile */}
            <div className="flex items-center gap-2.5 shrink-0 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_6px_14px_-5px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_8px_18px_-5px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center shrink-0">
                <img
                  src={profile?.company?.logoUrl || '/logo-icon.svg'}
                  alt={profile?.company?.name || 'Mugdho'}
                  className="w-full h-full rounded-xl object-contain"
                />
              </div>
              <div className="leading-tight min-w-0">
                <span className="text-sm sm:text-base font-semibold tracking-tight text-slate-900 dark:text-white block truncate max-w-[140px] sm:max-w-[200px]">
                  {profile?.company?.name || 'Mugdho'}
                </span>
                <span className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400">
                  Customer Self-Care
                </span>
              </div>
            </div>

            {/* Center Segmented Nav Tabs */}
            <nav className="hidden lg:flex items-center gap-1 p-1 rounded-2xl bg-slate-200/75 dark:bg-[#161e2b] border border-slate-300/70 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.5)]">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    className={({ isActive }) =>
                      `flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-all duration-150 ${
                        isActive
                          ? 'bg-white dark:bg-[#243044] text-slate-900 dark:text-white border border-slate-200/80 dark:border-white/[0.12] shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-emerald-600 dark:text-emerald-400' : ''
                          }`}
                          strokeWidth={1.9}
                        />
                        <span>{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <div className="lg:hidden flex-1 min-w-[8px]" />

            {/* Right Controls */}
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`hidden md:inline-flex items-center gap-1.5 px-3 h-9 rounded-full text-xs font-medium border ${
                  profile?.onlineStatus
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                    : 'bg-white dark:bg-[#161e2b] text-slate-500 dark:text-slate-400 border-slate-200/90 dark:border-white/[0.1]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    profile?.onlineStatus ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                <span>{profile?.onlineStatus ? 'Online' : 'Offline'}</span>
              </span>

              {/* Signature LoginPage 3D Sun / Moon Pill Toggle */}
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

              <ProfileDropdown
                profile={profile}
                user={user}
                onLogout={handleLogout}
                onCopy={copyId}
                copied={copied}
                onOpenEditProfile={() => setIsProfileModalOpen(true)}
              />
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 min-w-0 overflow-auto customer-portal-scrollbar flex flex-col">
        <div className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-28 lg:pb-8">
          <Outlet />
        </div>

        {/* Desktop Minimal Footer */}
        <footer className="hidden lg:block w-full px-6 py-3 mt-auto shrink-0 border-t border-slate-200/70 dark:border-white/[0.06] text-xs text-slate-500 dark:text-slate-400">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {profile?.company?.name || 'Mugdho Self-Care'}
              </span>
              <span>© {new Date().getFullYear()}</span>
              {profile?.company?.supportPhone && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span>
                    Support:{' '}
                    <a
                      href={`tel:${profile.company.supportPhone}`}
                      className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                    >
                      {profile.company.supportPhone}
                    </a>
                  </span>
                </>
              )}
            </div>
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                profile?.onlineStatus ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  profile?.onlineStatus ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              {profile?.onlineStatus ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </footer>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30">
        <div className="bg-white/95 dark:bg-[#141a24]/95 border-t border-slate-200/90 dark:border-white/[0.09] backdrop-blur-md shadow-[0_-10px_28px_-8px_rgba(15,23,42,0.12)] dark:shadow-[0_-12px_32px_-8px_rgba(0,0,0,0.65)]">
          <div className="flex items-center justify-around px-1 sm:px-2 py-1.5 safe-area-pb">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-2xl transition-colors shrink-0 ${
                      isActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className="relative">
                        <Icon className="w-5 h-5" strokeWidth={isActive ? 2.1 : 1.7} />
                        {isActive && (
                          <motion.span
                            layoutId="bottomnav-dot"
                            className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-emerald-500"
                            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                          />
                        )}
                      </span>
                      <span className={`text-[10px] leading-none whitespace-nowrap ${isActive ? 'font-semibold' : 'font-medium'}`}>
                        {item.label}
                      </span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      </nav>

      <CustomerProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
      />
    </div>
  );
}
