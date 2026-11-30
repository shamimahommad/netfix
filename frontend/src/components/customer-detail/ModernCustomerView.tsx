import { useState } from 'react';
import { CustomerDetailResponse } from '@/types/customer.types';
import { isLifetimeExpiry } from '@/lib/formatExpiry';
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
} from 'lucide-react';
import { CustomerViewProps } from './ClassicCustomerView';

export default function ModernCustomerView(props: CustomerViewProps) {
  const {
    customerData,
    displayId,
    isSuspended,
    isLeft,
    isSuspending,
    isMarkingLeft,
    isActivating,
    isPingLoading,
    isSyncing,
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
    onMigrate,
    onSuspendRestore,
    onMarkLeftActivate,
    onInvoices,
    onLiveTraffic,
    onBindMac,
    onRouterLoginOpen,
    onPing,
    onSync,
    onDisconnectOpen,
    onCopy,
    formatCurrencyBDT,
    formatDate,
    formatDateTime,
    formatUptime,
    formatTraffic,
    getAccountStatusBadgeClass,
    getBillingStatusBadgeClass,
    hideCustomerPassword,
    canCollectPayment,
    canRecharge,
    canChangePackage,
    canDeleteCustomer,
    canViewInvoice,
    canSendSms,
  } = props;

  const { customer, billing, network, onu } = customerData;
  const [showPassword, setShowPassword] = useState(false);
  const [billCopied, setBillCopied] = useState(false);

  const handleCopyBillSummary = () => {
    const summary =
      `Customer Notice\n` +
      `--------------------------------\n` +
      `Customer: ${customer.fullName} (${displayId})\n` +
      `Phone: ${customer.phone || 'N/A'}\n` +
      `Package: ${servicePackageName(customerData)} (${formatCurrencyBDT(billing.planPrice) || '—'})\n` +
      `Balance: ${formatCurrencyBDT(billing.balance ?? 0) || '৳0'}\n` +
      `Billing Status: ${billing.billingStatus || 'Active'}\n` +
      `Expiry: ${billing.expiryDate ? (isLifetimeExpiry(billing.expiryDate) ? 'Lifetime' : formatDateTime(billing.expiryDate)) : 'N/A'}\n` +
      `Address: ${customer.installationAddress || customer.area || 'N/A'}`;
    navigator.clipboard.writeText(summary);
    setBillCopied(true);
    setTimeout(() => setBillCopied(false), 2000);
  };

  const rxPower = onu?.rxPower;
  const isOptimalPower = rxPower != null && rxPower >= -24;
  const isFairPower = rxPower != null && rxPower >= -27 && rxPower < -24;
  const isCriticalPower = rxPower != null && rxPower < -27;

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* 1. Unified PageHeader */}
      <PageHeader
        icon={<User className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title={customer.fullName || 'Customer Profile'}
        subtitle={
          <span className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">ID: {displayId}</span>
            <span>•</span>
            <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60 font-semibold">
              {network.protocolType ? network.protocolType.toUpperCase() : 'PPPOE'}
            </span>
            <span>•</span>
            <span className="font-medium text-slate-600 dark:text-slate-400">
              {servicePackageName(customerData)}
            </span>
          </span>
        }
        onBack={onBack}
        badge={
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
              network.onlineStatus
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${network.onlineStatus ? 'bg-emerald-500' : 'bg-red-500'}`} />
            {network.onlineStatus ? 'Online' : 'Offline'}
          </span>
        }
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Template Switcher */}
            <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => onTemplateChange('modern')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  currentTemplate === 'modern'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Modern Pro</span>
              </button>
              <button
                type="button"
                onClick={() => onTemplateChange('classic')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  currentTemplate === 'classic'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Classic</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyBillSummary}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
            >
              {billCopied ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4 text-slate-500" />}
              <span>{billCopied ? 'Copied Notice' : 'Copy Notice'}</span>
            </button>

            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95"
            >
              <FileText className="w-4 h-4" />
              <span>Edit Profile</span>
            </button>
          </div>
        }
      />

      {/* 2. Subscriber Overview & 4 Clean KPI Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Subscriber Identity & Direct Contact */}
          <div className="lg:col-span-5 flex items-start gap-4 min-w-0">
            <div className="relative shrink-0">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold text-2xl">
                {customer.fullName ? customer.fullName.charAt(0).toUpperCase() : 'C'}
              </div>
              <span
                className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-slate-900 ${
                  network.onlineStatus ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
            </div>

            <div className="space-y-2 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  {customer.fullName || 'Unnamed Customer'}
                </h2>
                <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${getBillingStatusBadgeClass(billing.billingStatus)}`}>
                  {billing.billingStatus || 'Active'}
                </span>
                <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${getAccountStatusBadgeClass(billing.accountStatus)}`}>
                  {billing.accountStatus ? billing.accountStatus.toUpperCase() : 'ACTIVE'}
                </span>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{customer.installationAddress || customer.area || 'No address assigned'}</span>
              </p>

              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                {customer.phone && (
                  <a
                    href={`tel:${customer.phone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>{customer.phone}</span>
                  </a>
                )}

                {canSendSms !== false && (
                  <button
                    type="button"
                    onClick={onSms}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send SMS</span>
                  </button>
                )}

                {customer.phone && (
                  <a
                    href={`https://wa.me/${customer.phone.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* 4 Structured Summary Cards */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <CreditCard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Balance</span>
              </div>
              <p className={`text-base sm:text-lg font-bold truncate ${(billing.balance ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                {formatCurrencyBDT(billing.balance ?? 0) || '৳0'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Plan: {formatCurrencyBDT(billing.planPrice) || '—'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Network className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Session IP</span>
              </div>
              <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate">
                {network.onlineStatus && network.ipAddress ? (
                  <a
                    href={`http://${network.ipAddress}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    {network.ipAddress}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <span className="text-slate-400 font-sans font-semibold">Offline</span>
                )}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Uptime: {network.onlineStatus ? formatUptime(network.uptime) : '—'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Radio className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Optical Signal</span>
              </div>
              <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate">
                {onu?.power || (onu?.rxPower != null ? `${onu.rxPower} dBm` : '—')}
              </p>
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${isOptimalPower ? 'bg-emerald-500' : isFairPower ? 'bg-amber-500' : isCriticalPower ? 'bg-red-500' : 'bg-slate-400'}`} />
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {isOptimalPower ? 'Optimal' : isFairPower ? 'Fair' : isCriticalPower ? 'Critical' : (onu?.status || 'No ONU')}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Expiry Date</span>
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {billing.expiryDate ? (isLifetimeExpiry(billing.expiryDate) ? 'Lifetime' : formatDate(billing.expiryDate)) : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Cycle: {serviceBillingCycle(customerData)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Segmented Operations & Network Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Account & Billing Actions */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Billing & Account Controls
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCash}
              disabled={billing.billingStatus === 'Left' || canCollectPayment === false}
              title={canCollectPayment === false ? 'No permission to collect payments' : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <DollarSign className="w-4 h-4" />
              <span>Collect Cash</span>
            </button>

            <button
              type="button"
              onClick={onRenew}
              disabled={billing.billingStatus === 'Left' || canRecharge === false}
              title={canRecharge === false ? 'No permission to recharge subscriptions' : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Renew Plan</span>
            </button>

            <button
              type="button"
              onClick={onMigrate}
              disabled={billing.billingStatus !== 'Expired' || canChangePackage === false}
              title={canChangePackage === false ? 'No permission to change packages' : (billing.billingStatus !== 'Expired' ? 'Only expired customers can migrate' : 'Change customer package plan')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Receipt className="w-3.5 h-3.5 text-slate-500" />
              <span>Migrate Plan</span>
            </button>

            <button
              type="button"
              onClick={onInvoices}
              disabled={canViewInvoice === false}
              title={canViewInvoice === false ? 'No permission to view invoices' : undefined}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              <span>Invoices</span>
            </button>

            <button
              type="button"
              onClick={onSuspendRestore}
              disabled={isSuspending || network.protocolType !== 'pppoe'}
              title={network.protocolType !== 'pppoe' ? 'PPPoE customers only' : (isSuspended ? 'Restore customer' : 'Suspend customer')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-50 ${
                isSuspended
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                  : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100'
              }`}
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${isSuspending ? 'animate-spin' : ''}`} />
              <span>{isSuspending ? 'Processing...' : isSuspended ? 'Restore' : 'Suspend'}</span>
            </button>

            <button
              type="button"
              onClick={onMarkLeftActivate}
              disabled={isMarkingLeft || isActivating || canDeleteCustomer === false || (isLeft ? network.protocolType !== 'pppoe' : false)}
              title={canDeleteCustomer === false ? 'No permission to cancel or mark customer left' : undefined}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-50 ${
                isLeft
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{isMarkingLeft || isActivating ? '...' : isLeft ? 'Activate' : 'Mark Left'}</span>
            </button>
          </div>
        </div>

        {/* Network Diagnostics & Router Tools */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Network & Session Diagnostics
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onLiveTraffic}
              disabled={!network.username || !network.serverName || !network.onlineStatus}
              title={!network.onlineStatus ? 'Available when online' : 'Monitor live customer bandwidth'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Live Traffic</span>
            </button>

            <button
              type="button"
              onClick={onPing}
              disabled={isPingLoading || network.protocolType !== 'pppoe' || !network.onlineStatus}
              title={!network.onlineStatus ? 'Available when online' : 'ICMP Ping customer IP from MikroTik'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Gauge className={`w-3.5 h-3.5 text-slate-500 ${isPingLoading ? 'animate-spin' : ''}`} />
              <span>{isPingLoading ? 'Pinging...' : 'Ping IP'}</span>
            </button>

            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing || network.protocolType !== 'pppoe'}
              title="Synchronize PPPoE secret profile with MikroTik"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Secret'}</span>
            </button>

            <button
              type="button"
              onClick={onRouterLoginOpen}
              disabled={!network.onlineStatus}
              title={!network.onlineStatus ? 'Available when online' : 'Customer CPE Router credentials'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Cpu className="w-3.5 h-3.5 text-slate-500" />
              <span>Router CPE</span>
            </button>

            <button
              type="button"
              onClick={onBindMac}
              disabled={network.protocolType !== 'pppoe' || !network.onlineStatus}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {macBindingStatus?.hasCallerId ? <Unlock className="w-3.5 h-3.5 text-red-500" /> : <Lock className="w-3.5 h-3.5 text-blue-600" />}
              <span>{macBindingStatus?.hasCallerId ? 'Unbind MAC' : 'Bind MAC'}</span>
            </button>

            <button
              type="button"
              onClick={onDisconnectOpen}
              disabled={isDisconnecting || network.protocolType !== 'pppoe' || !network.onlineStatus}
              title={!network.onlineStatus ? 'Customer already offline' : 'Terminate active PPPoE session'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4. Three Structured Information Cards + Optical Fiber Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Card 1: Customer Profile */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Customer Profile
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Personal details, address & contact records
                </p>
              </div>
              <button
                type="button"
                onClick={() => onLogs()}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
              >
                Activity Logs →
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Customer ID</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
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
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Full Name</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 text-right">{customer.fullName || '—'}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Mobile</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{customer.phone || '—'}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Email</span>
                <span className="text-slate-800 dark:text-slate-200 truncate max-w-[180px]">{customer.email || '—'}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">National ID</span>
                <span className="text-slate-800 dark:text-slate-200">
                  {customer.nationalId || '—'} {customer.dob ? `(${formatDate(customer.dob)})` : ''}
                </span>
              </div>

              <div className="flex justify-between py-2.5 items-start gap-3">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Address</span>
                <span className="text-slate-800 dark:text-slate-200 text-right max-w-[210px]">
                  {customer.installationAddress || '—'}
                </span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Area / Zone</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                  {customer.area || '—'} {customer.subArea ? `(${customer.subArea})` : ''}
                </span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">District / Thana</span>
                <span className="text-slate-700 dark:text-slate-300 text-right">
                  {customer.district || '—'} • {customer.thana || '—'}
                </span>
              </div>

              {customer.internalNotes && (
                <div className="flex justify-between py-2.5 items-start gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Notes</span>
                  <span className="text-slate-600 dark:text-slate-400 text-right max-w-[210px]">
                    {customer.internalNotes}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-400">
            <span>Joined: {formatDate(customer.connectionDate || customer.createdAt)}</span>
            <span>Updated: {formatDate(customer.updatedAt)}</span>
          </div>
        </div>

        {/* Card 2: Plan & Subscription */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Plan & Billing
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Subscription tier, rate & expiry schedule
                </p>
              </div>
              {canViewInvoice !== false && (
                <button
                  type="button"
                  onClick={onInvoices}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                >
                  Invoices →
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Package Plan</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">{servicePackageName(customerData)}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Plan Price</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{formatCurrencyBDT(billing.planPrice) || '—'}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Account Balance</span>
                <span className={`font-bold ${(billing.balance ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {formatCurrencyBDT(billing.balance ?? 0) || '৳0'}
                </span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Billing Cycle</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{serviceBillingCycle(customerData)}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Customer Type</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{serviceCustomerType(customerData)}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Expiry Timestamp</span>
                <span className={`font-semibold ${billing.billingStatus === 'Expired' ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                  {billing.expiryDate ? (isLifetimeExpiry(billing.expiryDate) ? 'Lifetime' : formatDateTime(billing.expiryDate)) : '—'}
                </span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Assigned Owner</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{billing.connectedBy || 'Admin'}</span>
              </div>

              {billing.location && (
                <div className="flex justify-between py-2.5 items-center gap-3">
                  <span className="text-slate-500 dark:text-slate-400">POP / Location</span>
                  <span className="text-slate-800 dark:text-slate-200">{billing.location}</span>
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs text-slate-400">
            <span>Status: {billing.billingStatus || 'Active'}</span>
            <span>Account: {billing.accountStatus || 'Active'}</span>
          </div>
        </div>

        {/* Card 3: MikroTik Connection */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  MikroTik Session
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  PPPoE credentials, MAC binding & usage
                </p>
              </div>
              <button
                type="button"
                onClick={onSync}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Router / NAS</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{network.serverName || '—'}</span>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">PPPoE Username</span>
                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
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
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">PPPoE Password</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {hideCustomerPassword || (network as any)?.isPasswordHidden ? '••••••••' : showPassword ? (network.password || '—') : '••••••••'}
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
                </div>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Bound MAC</span>
                <span className="font-mono text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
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
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Active MAC</span>
                <div className="flex items-center gap-1.5 font-mono text-xs">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{network.activeMacAddress || '—'}</span>
                  {network.deviceVendor && network.deviceVendor !== '—' && (
                    <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {network.deviceVendor}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Session Traffic</span>
                <div className="flex items-center gap-2.5 text-xs font-semibold">
                  <span className="text-blue-600 dark:text-blue-400 flex items-center gap-0.5">
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    {formatTraffic(network.downloadBytes)}
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    {formatTraffic(network.uploadBytes)}
                  </span>
                </div>
              </div>

              <div className="flex justify-between py-2.5 items-center gap-3">
                <span className="text-slate-500 dark:text-slate-400">Last Disconnect</span>
                <span className="text-slate-700 dark:text-slate-300 text-right">
                  {formatDateTime(network.lastLogoutTime) || '—'}
                  {network.lastDisconnectReason ? ` (${network.lastDisconnectReason})` : ''}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs text-slate-400">
            <span>Caller ID Lock: {macBindingStatus?.hasCallerId ? 'Enabled' : 'Disabled'}</span>
            <span>Protocol: {(network.protocolType || 'PPPoE').toUpperCase()}</span>
          </div>
        </div>

        {/* Card 4: Optical Fiber & ONU Infrastructure */}
        <div className="lg:col-span-12 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Wifi className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Optical Fiber & ONU Hardware
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                OLT PON port assignment, ONU MAC, VLAN, and optical power diagnostics
              </p>
            </div>
            {onu?.olt && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
                <Server className="w-3.5 h-3.5" />
                OLT: {onu.olt}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <div className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">OLT Device</span>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{onu?.olt || '—'}</p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">PON Port</span>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{onu?.ponId || '—'}</p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">VLAN ID</span>
              <p className="text-sm font-bold text-blue-600 dark:text-blue-400 truncate">
                {onu?.vlan && onu.vlan !== '—' ? `VLAN ${onu.vlan}` : '—'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">ONU MAC</span>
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
              {onu?.onuVendor && <p className="text-[11px] text-slate-400 truncate">{onu.onuVendor}</p>}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Router MAC</span>
              <div className="flex items-center gap-1 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                <span className="truncate">{onu?.routerMac || network.macAddress || network.activeMacAddress || '—'}</span>
                {(onu?.routerMac || network.macAddress) && (
                  <button
                    type="button"
                    onClick={() => onCopy((onu?.routerMac || network.macAddress)!)}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                  >
                    {copiedMac === (onu?.routerMac || network.macAddress) ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  </button>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Optical Rx Signal</span>
              <div className="flex items-center gap-2">
                <span
                  className={`text-sm font-bold font-mono ${
                    isOptimalPower
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isFairPower
                        ? 'text-amber-600 dark:text-amber-400'
                        : isCriticalPower
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {onu?.power || (onu?.rxPower != null ? `${onu.rxPower} dBm` : '—')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                    isOptimalPower
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : isFairPower
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                        : isCriticalPower
                          ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isOptimalPower ? 'Good' : isFairPower ? 'Fair' : isCriticalPower ? 'Low' : 'N/A'}
                </span>
              </div>
            </div>
          </div>
        </div>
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
