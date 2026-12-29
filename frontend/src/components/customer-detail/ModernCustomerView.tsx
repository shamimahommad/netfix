import { useState, useRef, useEffect, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CustomerDetailResponse } from '@/types/customer.types';
import { isLifetimeExpiry } from '@/lib/formatExpiry';
import { formatOnuUptimeText } from '@/lib/formatOnuUptime';
import { formatOfflineAgo } from '@/lib/formatOfflineAgo';
import PageHeader from '@/components/common/PageHeader';
import {
  User,
  Phone,
  MapPin,
  CreditCard,
  Server,
  Wifi,
  Clock,
  Activity,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  Power,
  Lock,
  Unlock,
  FileText,
  Send,
  DollarSign,
  Radio,
  Eye,
  EyeOff,
  Share2,
  Receipt,
  Sparkles,
  LayoutGrid,
  ArrowUpRight,
  ArrowDownRight,
  Gauge,
  Network,
  Cpu,
  ChevronDown,
  MessageSquare,
  PhoneCall,
  ClipboardList,
  Wallet,
  Printer,
  Link2,
} from 'lucide-react';
import { CustomerViewProps } from './ClassicCustomerView';
import OnuLaserHistorySection from './OnuLaserHistorySection';

const CARD_CLASS =
  'bg-white dark:bg-slate-900 border border-slate-200/95 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-[0_12px_30px_-12px_rgba(15,23,42,0.14),0_2px_8px_-2px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_16px_36px_-14px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.05)] transition-colors';

const TILE_CLASS =
  'p-3 sm:p-3.5 rounded-xl border border-slate-200/95 dark:border-slate-800 bg-[#f1f5f9]/90 dark:bg-slate-950/60 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] dark:shadow-none space-y-1 min-w-0 transition-colors';

const HEADER_ICON_BOX =
  'w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0';

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between py-2.5 items-start gap-3 text-xs sm:text-sm">
      <span className="text-slate-500 dark:text-slate-400 shrink-0">{label}</span>
      <div className="font-medium text-slate-900 dark:text-slate-100 text-right min-w-0 max-w-[65%] break-words">
        {value || '—'}
      </div>
    </div>
  );
}

function cleanBillingPillClass(status: string | null | undefined): string {
  const s = (status || '').toLowerCase();
  if (s === 'paid' || s === 'active') {
    return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  }
  if (s === 'expired' || s === 'suspended') {
    return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  if (s === 'due' || s === 'left') {
    return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  }
  return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
}

function cleanAccountPillClass(status: string | null | undefined): string {
  const s = (status || '').toLowerCase();
  if (s === 'active') {
    return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  }
  if (s === 'free') {
    return 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
  }
  if (s === 'suspended') {
    return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  }
  if (s === 'expired') {
    return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';
}

export default function ModernCustomerView(props: CustomerViewProps) {
  const {
    id,
    customerData,
    displayId,
    isSuspended,
    isLeft,
    isSuspending,
    isMarkingLeft,
    isActivating,
    isPingLoading,
    isSyncing,
    isRefreshingOnu,
    isDisconnecting,
    copiedMac,
    macBindingStatus,
    currentTemplate,
    onTemplateChange,
    onBack,
    onEdit,
    onSms,
    onLogs,
    onCash,
    onRenew,
    onWalletTopup,
    onToggleAutoRenew,
    isTogglingAutoRenew,
    onMigrate,
    onSuspendRestore,
    onMarkLeftActivate,
    onInvoices,
    onPrintSticker,
    onCopyPaymentLink,
    onLiveTraffic,
    onBindMac,
    onRouterLoginOpen,
    onPing,
    onSync,
    onRefreshOnu,
    onDisconnectOpen,
    onCopy,
    formatCurrencyBDT,
    formatDate,
    formatDateTime,
    formatUptime,
    formatTraffic,
    hideCustomerPassword,
    canCollectPayment,
    canRecharge,
    canChangePackage,
    canDeleteCustomer,
    canViewInvoice,
    canSendSms,
    pppoeDisconnect,
    pppoeBindMac,
    pppoeRemoteRouter,
  } = props;

  const { customer, billing, network, onu } = customerData;
  const isFreeCustomer = Boolean(
    customer.isFree ||
      (customer as any).clientCategory === 'free' ||
      (customer as any).customerCategory === 'free' ||
      (customerData as any).service?.billingType === 'Free'
  );
  const [showPassword, setShowPassword] = useState(false);
  const [billCopied, setBillCopied] = useState(false);
  const [logsMenuOpen, setLogsMenuOpen] = useState(false);
  const logsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (logsMenuRef.current && !logsMenuRef.current.contains(e.target as Node)) {
        setLogsMenuOpen(false);
      }
    };
    if (logsMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [logsMenuOpen]);

  const formatNoticeExpiry = (rawDate: string | null | undefined): string => {
    if (!rawDate) return 'N/A';
    const d = new Date(String(rawDate).trim().replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return formatDateTime(rawDate);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dd = String(d.getDate()).padStart(2, '0');
    const mmm = months[d.getMonth()] || '';
    const yy = String(d.getFullYear()).slice(-2);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mmm}/${yy} ${hh}:${mm}`;
  };

  const handleCopyBillSummary = () => {
    const isPwdHidden = Boolean(hideCustomerPassword || (network as any)?.isPasswordHidden);
    const passwordText = isPwdHidden ? '••••••••' : (network.password || 'N/A');
    const expiryText = isLifetimeExpiry(billing.expiryDate, isFreeCustomer)
      ? 'Lifetime / Free'
      : formatNoticeExpiry(billing.expiryDate);
    const addressText =
      customer.installationAddress && customer.area && !customer.installationAddress.includes(customer.area)
        ? `${customer.installationAddress}, ${customer.area}`
        : (customer.installationAddress || customer.area || 'N/A');

    const summary =
      `Customer ID: ${displayId}\n` +
      `Username: ${network.username || 'N/A'}\n` +
      `Password: ${passwordText}\n` +
      `Name: ${customer.fullName || 'N/A'}\n` +
      `Package: ${servicePackageName(customerData)}\n` +
      `Package Price: ${billing.planPrice != null ? formatCurrencyBDT(billing.planPrice) : 'N/A'}\n` +
      `Expiry Date: ${expiryText}\n` +
      `Mobile: ${customer.phone || (customer as any).mobileNumber || 'N/A'}\n` +
      `Address: ${addressText}`;
    navigator.clipboard.writeText(summary);
    setBillCopied(true);
    setTimeout(() => setBillCopied(false), 2000);
  };

  const rxPower = onu?.rxPower;
  const hasValidRxPower = rxPower != null && Math.abs(rxPower) >= 0.001 && (!onu?.status || onu.status.toLowerCase() === 'online');
  const isOptimalPower = hasValidRxPower && rxPower >= -24;
  const isFairPower = hasValidRxPower && rxPower >= -27 && rxPower < -24;
  const isCriticalPower = hasValidRxPower && rxPower < -27;
  const effectiveRouterMac = onu?.routerMac || network.macAddress || network.activeMacAddress;
  const onuUptimeText = formatOnuUptimeText(onu?.uptime, onu?.status);
  const offlineAgo = formatOfflineAgo(network.lastLogoutTime);

  return (
    <div className="w-full min-w-0 space-y-4 sm:space-y-6">
      {/* 1. Unified PageHeader (no double nested badge, clean mobile 2-col controls) */}
      <PageHeader
        icon={<User className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title={customer.fullName || 'Customer Profile'}
        subtitle={`ID: ${displayId} · ${(network.protocolType || 'PPPoE').toUpperCase()} · ${servicePackageName(customerData)}`}
        onBack={onBack}
        badge={network.onlineStatus ? 'Online' : 'Offline'}
        actions={
          <div className="w-full md:w-auto grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            {/* Template Switcher (Full row on mobile) */}
            <div className="col-span-2 sm:w-auto grid grid-cols-2 sm:inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => onTemplateChange('modern')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  currentTemplate === 'modern'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                <span>Modern Pro</span>
              </button>
              <button
                type="button"
                onClick={() => onTemplateChange('classic')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  currentTemplate === 'classic'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                <span>Classic</span>
              </button>
            </div>

            {/* Split Logs Menu */}
            <div className="relative w-full sm:w-auto" ref={logsMenuRef}>
              <div className="flex w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden h-10 sm:h-9">
                <button
                  type="button"
                  onClick={() => onLogs()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
                >
                  <ClipboardList className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span>Logs</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLogsMenuOpen((v) => !v)}
                  aria-label="Log categories"
                  className="px-2.5 border-l border-slate-200 dark:border-slate-700 text-indigo-500 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-700/60 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${logsMenuOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {logsMenuOpen && (
                <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-40">
                  {[
                    { key: 'mac', label: 'MAC Logs', icon: Server, color: 'text-indigo-500' },
                    { key: 'sms', label: 'SMS Logs', icon: MessageSquare, color: 'text-sky-500' },
                    { key: 'calls', label: 'Call Logs', icon: PhoneCall, color: 'text-emerald-500' },
                    { key: 'tasks', label: 'Task Logs', icon: ClipboardList, color: 'text-amber-500' },
                    { key: 'sessions', label: 'Sessions', icon: Activity, color: 'text-teal-500' },
                    { key: 'recharge', label: 'Recharge History', icon: CreditCard, color: 'text-rose-500' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setLogsMenuOpen(false);
                          onLogs(item.key);
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Icon className={`w-4 h-4 ${item.color}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleCopyBillSummary}
              className="w-full sm:w-auto h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
            >
              {billCopied ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4 text-sky-500 dark:text-sky-400" />}
              <span>{billCopied ? 'Copied' : 'Copy Notice'}</span>
            </button>

            {onPrintSticker && (
              <button
                type="button"
                onClick={onPrintSticker}
                className="w-full sm:w-auto h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>Router Sticker</span>
              </button>
            )}

            {onCopyPaymentLink && (
              <button
                type="button"
                onClick={onCopyPaymentLink}
                title="Copy Subscriber Payment Link"
                className="w-full sm:w-auto h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
              >
                <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Pay Link</span>
              </button>
            )}

            <button
              type="button"
              onClick={onEdit}
              className="col-span-2 sm:w-auto h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>Edit Profile</span>
            </button>
          </div>
        }
      />

      {/* 2. Subscriber Overview & 4 KPI Tiles */}
      <div className={CARD_CLASS}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-5 space-y-3.5 min-w-0">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="relative shrink-0">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-blue-50 to-slate-100 dark:from-slate-800 dark:to-slate-800 border border-blue-200/80 dark:border-slate-700 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold text-xl sm:text-2xl shadow-[0_6px_16px_-6px_rgba(37,99,235,0.22),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-sm">
                  {customer.fullName ? customer.fullName.charAt(0).toUpperCase() : 'C'}
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 ${
                    network.onlineStatus ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
              </div>

              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                    {customer.fullName || 'Unnamed Customer'}
                  </h2>
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${cleanBillingPillClass(billing.billingStatus)}`}>
                    {billing.billingStatus === 'Paid' ? 'Active' : billing.billingStatus || 'Active'}
                  </span>
                  {billing.accountStatus &&
                    billing.accountStatus.toLowerCase() !== (billing.billingStatus || '').toLowerCase() &&
                    !(billing.billingStatus === 'Paid' && billing.accountStatus.toLowerCase() === 'active') && (
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${cleanAccountPillClass(billing.accountStatus)}`}>
                        {billing.accountStatus.toUpperCase()}
                      </span>
                    )}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span className="line-clamp-2">{customer.installationAddress || customer.area || 'No address assigned'}</span>
                </p>
              </div>
            </div>

            {/* Clean Communication Buttons (3 equal cols on mobile) */}
            <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
              {customer.phone && (
                <a
                  href={`tel:${customer.phone}`}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">Call</span>
                </a>
              )}

              {canSendSms !== false && (
                <button
                  type="button"
                  onClick={onSms}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">SMS</span>
                </button>
              )}

              {customer.phone && (
                <a
                  href={`https://wa.me/${customer.phone.replace(/[^0-9]/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">WhatsApp</span>
                </a>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className={TILE_CLASS}>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
                <CreditCard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">Balance</span>
              </div>
              <p className={`text-sm sm:text-lg font-bold font-mono tabular-nums truncate ${(billing.balance ?? 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                {formatCurrencyBDT(billing.balance ?? 0) || '৳0'}
              </p>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                Plan: {formatCurrencyBDT(billing.planPrice) || '—'}
              </p>
            </div>

            <div className={TILE_CLASS}>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Network className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">Session IP</span>
              </div>
              <p className="text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate tabular-nums">
                {network.onlineStatus && network.ipAddress ? (
                  <a
                    href={`http://${network.ipAddress}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <span className="truncate">{network.ipAddress}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <span className="text-red-600 dark:text-red-400 font-sans font-semibold">Offline</span>
                )}
              </p>
              <p
                className={`text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate ${network.onlineStatus ? 'font-mono tabular-nums' : ''}`}
                title={!network.onlineStatus && offlineAgo ? `${offlineAgo}${network.lastLogoutTime ? ` (${formatDateTime(network.lastLogoutTime)})` : ''}` : undefined}
              >
                {network.onlineStatus ? `Up: ${formatUptime(network.uptime)}` : (offlineAgo || 'Not connected')}
              </p>
            </div>

            <div className={TILE_CLASS}>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Radio className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">Optical Rx</span>
              </div>
              <p className="text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate tabular-nums">
                {onu?.power || (onu?.rxPower != null ? `${onu.rxPower} dBm` : '—')}
              </p>
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full shrink-0 ${isOptimalPower ? 'bg-emerald-500' : isFairPower ? 'bg-amber-500' : isCriticalPower ? 'bg-rose-500' : 'bg-slate-400'}`} />
                <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                  {isOptimalPower ? 'Good' : isFairPower ? 'Fair' : isCriticalPower ? 'High Loss' : (onu?.status || 'No ONU')}
                </span>
              </div>
            </div>

            <div className={TILE_CLASS}>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">Expiry Date</span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate font-mono tabular-nums">
                {isLifetimeExpiry(billing.expiryDate, isFreeCustomer)
                  ? 'Lifetime / Free'
                  : (billing.expiryDate ? formatDate(billing.expiryDate) : '—')}
              </p>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Cycle: {serviceBillingCycle(customerData)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Billing & Network Control Panels (Clean 2-col grid on mobile) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className={`${CARD_CLASS} space-y-3.5`}>
          <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
              <span className={HEADER_ICON_BOX}>
                <CreditCard className="w-4 h-4" />
              </span>
              <span>Billing &amp; Account Controls</span>
            </h3>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCash}
              disabled={billing.billingStatus === 'Left' || canCollectPayment === false}
              title={canCollectPayment === false ? 'No permission to collect payments' : undefined}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Collect Cash</span>
            </button>

            <button
              type="button"
              onClick={onRenew}
              disabled={billing.billingStatus === 'Left' || canRecharge === false}
              title={canRecharge === false ? 'No permission to recharge subscriptions' : undefined}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">Renew Plan</span>
            </button>

            {onWalletTopup && (
              <button
                type="button"
                onClick={onWalletTopup}
                disabled={billing.billingStatus === 'Left' || (canCollectPayment === false && canRecharge === false)}
                title={canCollectPayment === false && canRecharge === false ? 'No permission to top up customer wallet' : 'Add advance prepaid wallet balance for auto-renew'}
                className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Wallet className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                <span className="truncate">Wallet Top-Up</span>
              </button>
            )}

            <button
              type="button"
              onClick={onMigrate}
              disabled={billing.billingStatus === 'Left' || canChangePackage === false}
              title={canChangePackage === false ? 'No permission to change packages' : (billing.billingStatus === 'Left' ? 'Left customers cannot migrate' : 'Change or upgrade customer package plan')}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
              <span className="truncate">Migrate Plan</span>
            </button>

            <button
              type="button"
              onClick={onInvoices}
              disabled={canViewInvoice === false}
              title={canViewInvoice === false ? 'No permission to view invoices' : undefined}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
              <span className="truncate">Invoices</span>
            </button>

            {onPrintSticker && (
              <button
                type="button"
                onClick={onPrintSticker}
                title="Print QR sticker for customer router"
                className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span className="truncate">Router Sticker</span>
              </button>
            )}

            {onCopyPaymentLink && (
              <button
                type="button"
                onClick={onCopyPaymentLink}
                title="Copy Subscriber Payment Link"
                className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="truncate">Pay Link</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSuspendRestore}
              disabled={isSuspending || isLeft || network.protocolType !== 'pppoe'}
              title={isLeft ? 'Left customers cannot be suspended' : (network.protocolType !== 'pppoe' ? 'PPPoE customers only' : (isSuspended ? 'Restore customer' : 'Suspend customer'))}
              className={`min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-50 cursor-pointer ${
                isSuspended
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                  : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
              }`}
            >
              <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${isSuspending ? 'animate-spin' : ''}`} />
              <span className="truncate">{isSuspending ? 'Processing...' : isSuspended ? 'Restore' : 'Suspend'}</span>
            </button>

            <button
              type="button"
              onClick={onMarkLeftActivate}
              disabled={isMarkingLeft || isActivating || canDeleteCustomer === false || (isLeft ? network.protocolType !== 'pppoe' : false)}
              title={canDeleteCustomer === false ? 'No permission to cancel or mark customer left' : undefined}
              className={`min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-50 cursor-pointer ${
                isLeft
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
              }`}
            >
              <Power className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isMarkingLeft || isActivating ? '...' : isLeft ? 'Activate' : 'Mark Left'}</span>
            </button>
          </div>
        </div>

        <div className={`${CARD_CLASS} space-y-3.5`}>
          <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
              <span className={HEADER_ICON_BOX}>
                <Server className="w-4 h-4" />
              </span>
              <span>Network &amp; Session Diagnostics</span>
            </h3>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onLiveTraffic}
              disabled={!network.username || !network.serverName || !network.onlineStatus}
              title={!network.onlineStatus ? 'Available when online' : 'Monitor live customer bandwidth'}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Live Traffic</span>
            </button>

            <button
              type="button"
              onClick={onPing}
              disabled={isPingLoading || network.protocolType !== 'pppoe' || !network.onlineStatus}
              title={!network.onlineStatus ? 'Available when online' : 'ICMP Ping customer IP from MikroTik'}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Gauge className={`w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0 ${isPingLoading ? 'animate-spin' : ''}`} />
              <span className="truncate">{isPingLoading ? 'Pinging...' : 'Ping IP'}</span>
            </button>

            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing || network.protocolType !== 'pppoe'}
              title="Synchronize PPPoE secret profile with MikroTik"
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="truncate">{isSyncing ? 'Syncing...' : 'Sync Secret'}</span>
            </button>

            <button
              type="button"
              onClick={onRouterLoginOpen}
              disabled={!network.onlineStatus && !pppoeRemoteRouter}
              title={!network.onlineStatus && !pppoeRemoteRouter ? 'Available when online' : 'Remote Customer App Tunnel & CPE Router'}
              className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400 shrink-0" />
              <span className="truncate">Router CPE</span>
            </button>

            {pppoeBindMac !== false && (() => {
              const isMacBound = macBindingStatus ? Boolean(macBindingStatus.hasCallerId) : Boolean(network.macAddress);
              const isBindDisabled = network.protocolType !== 'pppoe' || (!isMacBound && !network.onlineStatus);
              return (
                <button
                  type="button"
                  onClick={onBindMac}
                  disabled={isBindDisabled}
                  title={
                    network.protocolType !== 'pppoe'
                      ? 'MAC binding is only available for PPPoE accounts'
                      : !isMacBound && !network.onlineStatus
                        ? 'Customer must be online to bind MAC address'
                        : isMacBound
                          ? 'Unbind MAC (caller-id) from PPPoE secret'
                          : 'Bind active MAC address to PPPoE secret'
                  }
                  className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isMacBound ? <Unlock className="w-3.5 h-3.5 text-rose-500 shrink-0" /> : <Lock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />}
                  <span className="truncate">{isMacBound ? 'Unbind MAC' : 'Bind MAC'}</span>
                </button>
              );
            })()}

            {pppoeDisconnect !== false && (
              <button
                type="button"
                onClick={onDisconnectOpen}
                disabled={isDisconnecting || network.protocolType !== 'pppoe' || !network.onlineStatus}
                title={!network.onlineStatus ? 'Customer already offline' : 'Terminate active PPPoE session'}
                className="min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Disconnect</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. Three Structured Information Cards + Optical Fiber Hardware */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Card 1: Customer Profile */}
        <div className={`lg:col-span-4 ${CARD_CLASS} flex flex-col justify-between space-y-3`}>
          <div className="space-y-3">
            <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={HEADER_ICON_BOX}>
                  <User className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Customer Profile
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Identity &amp; contact details
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onLogs()}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
              >
                Logs →
              </button>
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
              <InfoRow
                label="Customer ID"
                value={
                  <span className="font-mono font-semibold inline-flex items-center gap-1.5">
                    {displayId}
                    <button
                      type="button"
                      onClick={() => onCopy(displayId)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      title="Copy ID"
                    >
                      {copiedMac === displayId ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </span>
                }
              />
              <InfoRow label="Full Name" value={customer.fullName} />
              <InfoRow label="Mobile" value={<span className="font-mono tabular-nums">{customer.phone || '—'}</span>} />
              <InfoRow label="Email" value={customer.email} />
              <InfoRow
                label="National ID"
                value={`${customer.nationalId || '—'}${customer.dob ? ` (${formatDate(customer.dob)})` : ''}`}
              />
              <InfoRow label="Address" value={customer.installationAddress} />
              <InfoRow
                label="Area / Zone"
                value={`${customer.area || '—'}${customer.subArea ? ` (${customer.subArea})` : ''}`}
              />
              <InfoRow
                label="District / Thana"
                value={`${customer.district || '—'} · ${customer.thana || '—'}`}
              />
              {customer.internalNotes && <InfoRow label="Notes" value={customer.internalNotes} />}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-400 font-mono tabular-nums">
            <span>Joined: {formatDate(customer.connectionDate || customer.createdAt) || '—'}</span>
            <span>Updated: {formatDate(customer.updatedAt) || '—'}</span>
          </div>
        </div>

        {/* Card 2: Plan & Subscription */}
        <div className={`lg:col-span-4 ${CARD_CLASS} flex flex-col justify-between space-y-3`}>
          <div className="space-y-3">
            <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={HEADER_ICON_BOX}>
                  <CreditCard className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Plan &amp; Billing
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Subscription tier &amp; owner
                  </p>
                </div>
              </div>
              {canViewInvoice !== false && (
                <button
                  type="button"
                  onClick={onInvoices}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                >
                  Invoices →
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
              <InfoRow
                label="Package Plan"
                value={<span className="font-semibold text-blue-600 dark:text-blue-400">{servicePackageName(customerData)}</span>}
              />
              <InfoRow
                label="Plan Price"
                value={<span className="font-mono font-semibold tabular-nums">{formatCurrencyBDT(billing.planPrice) || '—'}</span>}
              />
              <InfoRow
                label="Account Balance"
                value={
                  <span className={`font-mono font-bold tabular-nums ${(billing.balance ?? 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {formatCurrencyBDT(billing.balance ?? 0) || '৳0'}
                  </span>
                }
              />
              <InfoRow
                label="Prepaid Wallet"
                value={
                  <div className="inline-flex items-center gap-2 flex-wrap justify-end">
                    <span className="font-mono font-bold tabular-nums text-violet-600 dark:text-violet-400">
                      {formatCurrencyBDT(billing.walletBalance ?? 0) || '৳0'}
                    </span>
                    {onToggleAutoRenew && (
                      <button
                        type="button"
                        onClick={onToggleAutoRenew}
                        disabled={isTogglingAutoRenew}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border transition-colors cursor-pointer disabled:opacity-50 ${
                          billing.autoRenew !== false
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
                        }`}
                        title="Toggle automatic renewal from prepaid wallet at expiry"
                      >
                        {isTogglingAutoRenew ? '...' : billing.autoRenew !== false ? 'Auto-Renew ON' : 'Auto-Renew OFF'}
                      </button>
                    )}
                  </div>
                }
              />
              <InfoRow label="Billing Cycle" value={serviceBillingCycle(customerData)} />
              <InfoRow label="Customer Type" value={serviceCustomerType(customerData)} />
              <InfoRow
                label="Expiry Date"
                value={
                  <span className={`font-mono tabular-nums ${billing.billingStatus === 'Expired' ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}`}>
                    {isLifetimeExpiry(billing.expiryDate, isFreeCustomer)
                      ? 'Lifetime / Free'
                      : (billing.expiryDate ? formatDateTime(billing.expiryDate) : '—')}
                  </span>
                }
              />
              {(billing.lastRechargedBy || billing.lastPaymentDate) && (
                <InfoRow
                  label="Recharged By"
                  value={
                    <span className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                      <span>{billing.lastRechargedBy || 'System'}</span>
                      {billing.lastRechargedByRole && !['admin', 'isp_admin', 'saas_admin'].includes(billing.lastRechargedByRole.toLowerCase()) && (
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          {billing.lastRechargedByRole.replace('_', ' ')}
                        </span>
                      )}
                      {(billing.lastRechargedAt || billing.lastPaymentDate) && (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                          ({formatDate(billing.lastRechargedAt || billing.lastPaymentDate)})
                        </span>
                      )}
                    </span>
                  }
                />
              )}
              <InfoRow
                label="Assigned Owner"
                value={
                  <span className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                    <span>{billing.connectedBy || 'Admin'}</span>
                    {billing.connectedByRole && !['admin', 'isp_admin', 'saas_admin'].includes(billing.connectedByRole.toLowerCase()) && (
                      <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        {billing.connectedByRole.replace('_', ' ')}
                      </span>
                    )}
                  </span>
                }
              />
              {billing.location && <InfoRow label="POP / Location" value={billing.location} />}
            </div>

            {Array.isArray(customerData.walletLedger) && customerData.walletLedger.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Recent Wallet Activity
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {customerData.walletLedger.slice(0, 4).map((wl) => (
                    <div
                      key={wl.id}
                      className="flex items-center justify-between text-[11px] px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950/60"
                    >
                      <span className="text-slate-600 dark:text-slate-400 truncate max-w-[60%]" title={wl.description || wl.purpose}>
                        {wl.purpose.replace(/_/g, ' ')}
                      </span>
                      <span className={`font-mono font-semibold tabular-nums ${wl.type === 'credit' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {wl.type === 'credit' ? '+' : '-'}৳{Number(wl.amount).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs text-slate-400">
            <span>Billing: {billing.billingStatus || 'Active'}</span>
            <span>Account: {billing.accountStatus || 'Active'}</span>
          </div>
        </div>

        {/* Card 3: MikroTik Session */}
        <div className={`lg:col-span-4 ${CARD_CLASS} flex flex-col justify-between space-y-3`}>
          <div className="space-y-3">
            <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={HEADER_ICON_BOX}>
                  <Server className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    MikroTik Session
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    PPPoE credentials &amp; usage
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSync}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
              <InfoRow label="Router / NAS" value={network.serverName} />
              <InfoRow
                label="PPPoE User"
                value={
                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1.5">
                    {network.username || '—'}
                    {network.username && (
                      <button
                        type="button"
                        onClick={() => onCopy(network.username!)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {copiedMac === network.username ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </span>
                }
              />
              <InfoRow
                label="Password"
                value={
                  <span className="inline-flex items-center gap-2 font-mono">
                    <span>
                      {hideCustomerPassword || (network as any)?.isPasswordHidden
                        ? '••••••••'
                        : showPassword
                          ? (network.password || '—')
                          : '••••••••'}
                    </span>
                    {!(hideCustomerPassword || (network as any)?.isPasswordHidden) && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        {network.password && (
                          <button
                            type="button"
                            onClick={() => onCopy(network.password!)}
                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          >
                            {copiedMac === network.password ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </>
                    )}
                  </span>
                }
              />
              <InfoRow
                label="Bound MAC"
                value={
                  <span className="font-mono inline-flex items-center gap-1.5">
                    {network.macAddress || 'Unbound'}
                    {network.macAddress && (
                      <button
                        type="button"
                        onClick={() => onCopy(network.macAddress!)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {copiedMac === network.macAddress ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </span>
                }
              />
              <InfoRow
                label="Active MAC"
                value={
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs flex-wrap justify-end">
                    <span>{network.activeMacAddress || '—'}</span>
                    {network.deviceVendor && network.deviceVendor !== '—' && (
                      <span className="px-1.5 py-0.5 rounded text-[11px] font-sans font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {network.deviceVendor}
                      </span>
                    )}
                  </span>
                }
              />
              <InfoRow
                label="Traffic"
                value={
                  <span className="inline-flex items-center gap-2 text-xs font-mono font-semibold tabular-nums">
                    <span className="text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5">
                      <ArrowDownRight className="w-3.5 h-3.5" />
                      {formatTraffic(network.downloadBytes)}
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      {formatTraffic(network.uploadBytes)}
                    </span>
                  </span>
                }
              />
              <InfoRow
                label="Last Logout"
                value={
                  <span>
                    {formatDateTime(network.lastLogoutTime) || '—'}
                    {offlineAgo ? (
                      <span className={`ml-1.5 text-xs font-semibold ${!network.onlineStatus ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
                        ({offlineAgo})
                      </span>
                    ) : null}
                    {network.lastDisconnectReason ? ` (${network.lastDisconnectReason})` : ''}
                  </span>
                }
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs text-slate-400">
            <span>Caller ID Lock: {macBindingStatus?.hasCallerId ? 'Enabled' : 'Disabled'}</span>
            <span>Protocol: {(network.protocolType || 'PPPoE').toUpperCase()}</span>
          </div>
        </div>

        {/* Card 4: Optical Fiber & ONU Hardware (Hidden when ISP has no OLT device added) */}
        {Boolean(onu?.hasOltDevice ?? (onu?.olt || onu?.onuMac)) && (
        <div className={`lg:col-span-12 ${CARD_CLASS} space-y-4`}>
          <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <span className={HEADER_ICON_BOX}>
                <Wifi className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  Optical Fiber &amp; ONU Hardware
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  OLT PON port, ONU MAC, VLAN &amp; optical power
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {onuUptimeText && (
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 font-mono"
                  title={onu?.uptime ? `ONU Uptime: ${onu.uptime}` : undefined}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Uptime: {onuUptimeText}</span>
                </span>
              )}
              {onu?.olt && (
                onu.oltId ? (
                  <Link
                    to={`/dashboard/network/olt/${onu.oltId}`}
                    title={`Open ${onu.olt} OLT page`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-700 dark:hover:text-blue-300 hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
                  >
                    <Server className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    OLT: {onu.olt}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    <Server className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    OLT: {onu.olt}
                  </span>
                )
              )}
              {onu?.olt && onRefreshOnu && (
                <button
                  type="button"
                  onClick={onRefreshOnu}
                  disabled={Boolean(isRefreshingOnu)}
                  title="Query OLT now for live ONU optical status"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-all active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingOnu ? 'animate-spin' : ''}`} />
                  <span>{isRefreshingOnu ? 'Checking...' : 'Live Check'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">OLT Device</span>
              {onu?.olt && onu?.oltId ? (
                <Link
                  to={`/dashboard/network/olt/${onu.oltId}`}
                  title={`Open ${onu.olt} OLT page`}
                  className="block text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400 hover:underline truncate"
                >
                  {onu.olt}
                </Link>
              ) : (
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{onu?.olt || '—'}</p>
              )}
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">PON Port</span>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate font-mono">{onu?.ponId || '—'}</p>
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">VLAN ID</span>
              <p className="text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400 truncate font-mono">
                {onu?.vlan && onu.vlan !== '—' ? `VLAN ${onu.vlan}` : '—'}
              </p>
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">Optical Rx</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`text-xs sm:text-sm font-bold font-mono tabular-nums ${
                    isOptimalPower
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isFairPower
                        ? 'text-amber-600 dark:text-amber-400'
                        : isCriticalPower
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {onu?.power || (onu?.rxPower != null ? `${onu.rxPower} dBm` : '—')}
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {isOptimalPower ? 'Good' : isFairPower ? 'Fair' : isCriticalPower ? 'High Loss' : ''}
                </span>
              </div>
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">ONU MAC</span>
              <div className="flex items-center gap-1 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                <span className="truncate">{onu?.onuMac || '—'}</span>
                {onu?.onuMac && (
                  <button
                    type="button"
                    onClick={() => onCopy(onu.onuMac!)}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                  >
                    {copiedMac === onu.onuMac ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  </button>
                )}
              </div>
              {onu?.onuVendor && onu.onuVendor !== 'Unknown' && (
                <p className="text-[11px] text-slate-400 truncate">{onu.onuVendor}</p>
              )}
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">Router MAC</span>
              <div className="flex items-center gap-1 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                <span className="truncate">{effectiveRouterMac || '—'}</span>
                {effectiveRouterMac && (
                  <button
                    type="button"
                    onClick={() => onCopy(effectiveRouterMac)}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                  >
                    {copiedMac === effectiveRouterMac ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  </button>
                )}
              </div>
              {network.deviceVendor && network.deviceVendor !== '—' && network.deviceVendor !== 'Unknown' && (
                <p className="text-[11px] text-slate-400 truncate">{network.deviceVendor}</p>
              )}
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">Link Status</span>
              <p className="text-xs sm:text-sm font-bold truncate">
                {onu?.status ? (
                  <span className={onu.status.toLowerCase() === 'online' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {onu.status.toUpperCase()}
                  </span>
                ) : '—'}
              </p>
              {onuUptimeText ? (
                <p
                  className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 font-mono truncate flex items-center gap-1"
                  title={onu?.uptime ? `Alive Time: ${onu.uptime}` : undefined}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>Uptime: {onuUptimeText}</span>
                </p>
              ) : (onu?.distance && onu.distance.toLowerCase() !== (onu?.status || '').toLowerCase() ? (
                <p className="text-[11px] text-slate-400 font-mono truncate">{onu.distance}</p>
              ) : null)}
            </div>

            <div className={TILE_CLASS}>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">Last Synced</span>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 font-mono truncate">
                {onu?.lastUpdate ? formatDateTime(onu.lastUpdate) : '—'}
              </p>
            </div>
          </div>

          <OnuLaserHistorySection
            customerId={id}
            initialHistory={onu?.laserHistory ?? null}
            hasOnu={Boolean(onu?.olt || onu?.onuMac)}
            onRefreshOnu={onRefreshOnu}
            isRefreshingOnu={isRefreshingOnu}
          />
        </div>
        )}
      </div>
    </div>
  );
}

function servicePackageName(customerData: CustomerDetailResponse['data']) {
  return (customerData as any).service?.packageName || (customerData.network as any)?.package || '—';
}

function serviceBillingCycle(customerData: CustomerDetailResponse['data']) {
  const cycle = (customerData as any).service?.billingCycle || 'Monthly';
  return cycle ? cycle.charAt(0).toUpperCase() + cycle.slice(1) : '—';
}

function serviceCustomerType(customerData: CustomerDetailResponse['data']) {
  const s = (customerData as any).service;
  if (!s) return 'Retail';
  return s.customerType ? String(s.customerType).charAt(0).toUpperCase() + String(s.customerType).slice(1) : s.billingType || 'Retail';
}
