import { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  Copy,
  Download,
  Lock,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Store,
  Trash2,
  Users,
  Wallet,
  Save,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { useToastContext } from '@/contexts/ToastContext';
import { customersService } from '@/services/customers.service';
import {
  MfsChannelType,
  MfsPortalConfig,
  MfsProviderKey,
  ServiceAreaOption,
  TenantAppItem,
  TenantNotificationItem,
  tenantAppsService,
} from '@/services/tenantApps.service';

const NOTICE_STYLE: Record<TenantNotificationItem['noticeType'], { label: string; cls: string }> = {
  info: {
    label: 'Notice',
    cls: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  billing: {
    label: 'Billing',
    cls: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  maintenance: {
    label: 'Maintenance',
    cls: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
  offer: {
    label: 'Offer',
    cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
};

function formatDate(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function TenantAppsPage() {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [apps, setApps] = useState<TenantAppItem[]>([]);
  const [notifications, setNotifications] = useState<TenantNotificationItem[]>([]);
  const [areas, setAreas] = useState<ServiceAreaOption[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mfsConfig, setMfsConfig] = useState<MfsPortalConfig>({
    enabled: false,
    allowPhoneMatch: true,
    wallets: {
      bkash: { number: '', channel: 'send_money' },
      nagad: { number: '', channel: 'send_money' },
      rocket: { number: '', channel: 'send_money' },
      upay: { number: '', channel: 'send_money' },
    },
  });
  const [savingMfs, setSavingMfs] = useState(false);

  // Notification composer form state
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [noticeType, setNoticeType] = useState<'info' | 'billing' | 'maintenance' | 'offer'>('info');
  const [targetScope, setTargetScope] = useState<'all' | 'active' | 'expired' | 'area' | 'customer'>('all');
  const [targetAreaId, setTargetAreaId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerOptions, setCustomerOptions] = useState<Array<{ id: string; code: string; name: string; phone: string }>>([]);
  const [targetCustomerId, setTargetCustomerId] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [sending, setSending] = useState(false);

  const loadData = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await tenantAppsService.getOverview();
      setApps(data.apps);
      setNotifications(data.notifications);
      setAreas(data.areas);
      if (data.mfsPortalConfig) {
        setMfsConfig(data.mfsPortalConfig);
      }
    } catch {
      toast.error('Unable to load mobile applications overview');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (targetScope !== 'customer') return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await customersService.getCustomers({ search: customerSearch.trim() || undefined, limit: 20, page: 1 });
        if (cancelled) return;
        const rows = (res?.data || [])
          .map((c: any) => ({
            id: String(c.customerId || c.customer_id || ''),
            code: String(c.customerCode || c.customer_code || ''),
            name: String(c.fullName || c.full_name || ''),
            phone: String(c.phone || ''),
          }))
          .filter((c: any) => c.id);
        setCustomerOptions(rows);
      } catch {
        if (!cancelled) setCustomerOptions([]);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [targetScope, customerSearch]);

  const handleCopyShareLink = async (app: TenantAppItem) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}${app.downloadPath}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedKey(app.appKey);
      toast.success('Download link copied to clipboard');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast.error('Could not copy link');
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error('Please enter both a title and message');
      return;
    }
    if (targetScope === 'area' && !targetAreaId) {
      toast.error('Please select a target area');
      return;
    }
    if (targetScope === 'customer' && !targetCustomerId) {
      toast.error('Please select a target subscriber');
      return;
    }

    setSending(true);
    try {
      await tenantAppsService.sendNotification({
        title: title.trim(),
        message: message.trim(),
        noticeType,
        targetScope,
        targetAreaId: targetScope === 'area' ? targetAreaId : null,
        targetCustomerId: targetScope === 'customer' ? targetCustomerId : null,
        expiresInDays: expiresInDays.trim() ? Number(expiresInDays) : null,
      });
      toast.success('Notification sent to your Customer App subscribers');
      setTitle('');
      setMessage('');
      setTargetCustomerId('');
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to send notification');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteNotification = async (id: number) => {
    try {
      await tenantAppsService.deleteNotification(id);
      toast.success('Notification removed');
      loadData(true);
    } catch {
      toast.error('Unable to remove notification');
    }
  };

  const handleSaveMfsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMfs(true);
    try {
      const saved = await tenantAppsService.saveMfsSettings(mfsConfig);
      setMfsConfig(saved);
      toast.success('Merchant App portal payment numbers saved');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to save MFS payment settings');
    } finally {
      setSavingMfs(false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Smartphone className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Mobile Apps & Customer Alerts"
        subtitle="Download official ISP & Merchant apps privately and send direct announcements to your subscribers"
        badge="Apps Hub"
        actions={
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        }
      />

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 shadow-sm flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading applications...</p>
        </div>
      ) : (
        <>
          {/* 1. Apps Download Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {apps.map((app) => {
              const Icon =
                app.appKey === 'customer_app'
                  ? Smartphone
                  : app.appKey === 'merchant_app'
                  ? Store
                  : Building2;
              const isFuture = app.lifecycleStatus === 'future' || !app.apkAvailable;

              return (
                <div
                  key={app.appKey}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </span>
                        <div>
                          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{app.appName}</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            v{app.latestVersionName} (Build #{app.latestVersionCode})
                          </p>
                        </div>
                      </div>

                      {app.isPublic ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Public
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <Lock className="w-3 h-3" />
                          Private
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{app.description}</p>

                    <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-1">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-blue-500" />
                        <span>{app.stats.totalDevices} installed</span>
                      </span>
                      <span>·</span>
                      <span>{app.stats.active24h} active today</span>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    {isFuture ? (
                      <span className="w-full text-center py-2.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                        {app.lifecycleStatus === 'future' ? 'Coming Soon' : 'Package Pending'}
                      </span>
                    ) : (
                      <>
                        <a
                          href={app.downloadPath}
                          download
                          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-all active:scale-95"
                        >
                          <Download className="w-4 h-4" />
                          <span>Download APK</span>
                        </a>
                        {app.isPublic && (
                          <button
                            type="button"
                            onClick={() => handleCopyShareLink(app)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                          >
                            {copiedKey === app.appKey ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Share Link</span>
                              </>
                            )}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 2. Merchant App Portal MFS Numbers */}
          <form
            onSubmit={handleSaveMfsConfig}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Merchant App Portal Payment Numbers</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Display your bKash, Nagad, Rocket or Upay numbers on the Payment Portal with zero-TrxID auto-verification
                </p>
              </div>

              <div className="flex items-center gap-4 flex-wrap">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Auto-match Registered Phone
                  </span>
                  <div className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      checked={mfsConfig.allowPhoneMatch}
                      onChange={(e) => setMfsConfig({ ...mfsConfig, allowPhoneMatch: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-10 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                  </div>
                </label>

                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Enable on Payment Portal
                  </span>
                  <div className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      checked={mfsConfig.enabled}
                      onChange={(e) => setMfsConfig({ ...mfsConfig, enabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-10 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                  </div>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {(
                [
                  { key: 'bkash', label: 'bKash Number' },
                  { key: 'nagad', label: 'Nagad Number' },
                  { key: 'rocket', label: 'Rocket Number' },
                  { key: 'upay', label: 'Upay Number' },
                ] as Array<{ key: MfsProviderKey; label: string }>
              ).map((item) => {
                const wallet = mfsConfig.wallets[item.key] || { number: '', channel: 'send_money' };
                return (
                  <div
                    key={item.key}
                    className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2.5"
                  >
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                      {item.label}
                    </label>
                    <input
                      type="text"
                      value={wallet.number}
                      onChange={(e) =>
                        setMfsConfig((prev) => ({
                          ...prev,
                          wallets: {
                            ...prev.wallets,
                            [item.key]: { ...wallet, number: e.target.value },
                          },
                        }))
                      }
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                    />
                    <select
                      value={wallet.channel}
                      onChange={(e) =>
                        setMfsConfig((prev) => ({
                          ...prev,
                          wallets: {
                            ...prev.wallets,
                            [item.key]: { ...wallet, channel: e.target.value as MfsChannelType },
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    >
                      <option value="send_money">Personal (Send Money)</option>
                      <option value="merchant_payment">Merchant (Payment)</option>
                    </select>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingMfs}
                className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingMfs ? 'Saving...' : 'Save MFS Settings'}</span>
              </button>
            </div>
          </form>

          {/* 3. Send Notification to Customer App */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSendNotification}
              className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
            >
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Send Customer App Notification
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Delivered exclusively to your ISP subscribers in their Customer App &amp; Portal
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Notification Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Monthly Bill Reminder or Fiber Maintenance"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Category
                    </label>
                    <select
                      value={noticeType}
                      onChange={(e) => setNoticeType(e.target.value as any)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    >
                      <option value="info">General Notice</option>
                      <option value="billing">Billing Reminder</option>
                      <option value="maintenance">Maintenance Alert</option>
                      <option value="offer">Special Offer</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Expires After (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Target Subscribers
                  </label>
                  <select
                    value={targetScope}
                    onChange={(e) => setTargetScope(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                  >
                    <option value="all">All My Subscribers</option>
                    <option value="active">Active Paid Subscribers Only</option>
                    <option value="expired">Expired / Due Subscribers Only</option>
                    <option value="area">Specific Service Area</option>
                    <option value="customer">Specific Single Subscriber</option>
                  </select>
                </div>

                {targetScope === 'area' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Select Service Area
                    </label>
                    <select
                      required
                      value={targetAreaId}
                      onChange={(e) => setTargetAreaId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    >
                      <option value="">— Select area —</option>
                      {areas.map((a) => (
                        <option key={a.id} value={String(a.id)}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {targetScope === 'customer' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Select Subscriber
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Search className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="text"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="Search by name, code, or mobile..."
                        className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                    <select
                      required
                      value={targetCustomerId}
                      onChange={(e) => setTargetCustomerId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    >
                      <option value="">— Select customer —</option>
                      {customerOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.code} — {c.name} ({c.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Message <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write your announcement clearly for subscribers..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'Sending...' : 'Send Notification'}</span>
                </button>
              </div>
            </form>

            {/* Sent Notifications History */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Sent Notifications ({notifications.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Active announcements currently visible to your Customer App users
                </p>
              </div>

              {notifications.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No active notifications sent yet. Use the form on the left to notify your subscribers.
                </div>
              ) : (
                <div className="space-y-3">
                  {notifications.map((n) => {
                    const style = NOTICE_STYLE[n.noticeType] || NOTICE_STYLE.info;
                    const audienceLabel =
                      n.targetScope === 'area'
                        ? `Area: ${n.targetAreaName || 'Selected'}`
                        : n.targetScope === 'customer'
                        ? `User: ${n.targetCustomerName || 'Selected'}`
                        : n.targetScope === 'active'
                        ? 'Active Subscribers'
                        : n.targetScope === 'expired'
                        ? 'Expired / Due'
                        : 'All Subscribers';

                    return (
                      <div
                        key={n.id}
                        className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${style.cls}`}
                              >
                                {style.label}
                              </span>
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                {audienceLabel}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">{n.title}</h4>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteNotification(n.id)}
                            title="Remove notification"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{n.message}</p>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                          <span>Read by {n.readCount} subscriber(s)</span>
                          <span>Sent {formatDate(n.createdAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
