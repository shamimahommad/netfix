import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  MapPin,
  MessageCircle,
  MessageSquare,
  Radio,
  RefreshCw,
  Router,
  Send,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/common';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import {
  outageService,
  type OutageBroadcastItem,
  type OutageOverviewData,
} from '@/services/outage.service';

const QUICK_TEMPLATES = [
  {
    key: 'fiber_cut',
    label: 'Fiber Cut Emergency',
    severity: 'outage' as const,
    title: 'Urgent Notice: Backbone Fiber Cut',
    message:
      'Due to a fiber cable disruption in your area, internet connectivity is currently interrupted. Our splicing team is on-site working to restore your connection as soon as possible.',
  },
  {
    key: 'scheduled_maint',
    label: 'Scheduled Maintenance',
    severity: 'maintenance' as const,
    title: 'Scheduled Network Maintenance',
    message:
      'We are performing scheduled fiber & core equipment maintenance to improve network stability. Brief service interruption may occur during the maintenance window.',
  },
  {
    key: 'pop_power',
    label: 'POP / OLT Power Work',
    severity: 'outage' as const,
    title: 'POP Power Backup Maintenance',
    message:
      'Internet service from your local distribution hub is temporarily offline due to electrical maintenance. Service will resume automatically once power stabilizes.',
  },
  {
    key: 'upstream',
    label: 'Upstream Slowdown',
    severity: 'maintenance' as const,
    title: 'Upstream Bandwidth Optimization',
    message:
      'Some subscribers may experience temporary high latency or slow speeds due to upstream routing work. Normal speeds will return shortly.',
  },
];

function formatDateTime(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function OutageBroadcastPage() {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<OutageOverviewData | null>(null);

  // Form state
  const [severity, setSeverity] = useState<'outage' | 'maintenance'>('outage');
  const [targetScope, setTargetScope] = useState<'area' | 'sub_area' | 'router' | 'all'>('area');
  const [targetAreaId, setTargetAreaId] = useState('');
  const [targetSubAreaId, setTargetSubAreaId] = useState('');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [title, setTitle] = useState(QUICK_TEMPLATES[0].title);
  const [message, setMessage] = useState(QUICK_TEMPLATES[0].message);
  const [etaRestoreAt, setEtaRestoreAt] = useState('');
  const [durationHours, setDurationHours] = useState('24');

  // Channels
  const [sendPortalBanner, setSendPortalBanner] = useState(true);
  const [sendSms, setSendSms] = useState(true);
  const [sendWhatsapp, setSendWhatsapp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Audience preview
  const [preview, setPreview] = useState<{ totalCustomers: number; validPhoneCount: number } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Resolve Modal state
  const [resolveTarget, setResolveTarget] = useState<OutageBroadcastItem | null>(null);
  const [sendRestoredNotice, setSendRestoredNotice] = useState(true);
  const [notifySmsOnResolve, setNotifySmsOnResolve] = useState(false);
  const [notifyWaOnResolve, setNotifyWaOnResolve] = useState(false);
  const [restoredMessage, setRestoredMessage] = useState('');
  const [resolving, setResolving] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await outageService.getOverview();
        setData(res);
        setTargetAreaId((prev) => prev || res.areas[0]?.id || '');
        setTargetSubAreaId((prev) => prev || res.subAreas[0]?.id || '');
        setTargetDeviceId((prev) => prev || res.devices[0]?.id || '');
        if (!res.channels.smsEnabled) setSendSms(false);
        if (res.channels.whatsappEnabled) setSendWhatsapp((prev) => prev);
      } catch {
        toast.error('Unable to load outage broadcast configuration');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live audience preview count
  useEffect(() => {
    const canQuery =
      targetScope === 'all' ||
      (targetScope === 'area' && Boolean(targetAreaId)) ||
      (targetScope === 'sub_area' && Boolean(targetSubAreaId)) ||
      (targetScope === 'router' && Boolean(targetDeviceId));

    if (!canQuery) {
      setPreview({ totalCustomers: 0, validPhoneCount: 0 });
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await outageService.previewCount({
          scope: targetScope,
          areaId: targetScope === 'area' ? targetAreaId : undefined,
          subAreaId: targetScope === 'sub_area' ? targetSubAreaId : undefined,
          deviceId: targetScope === 'router' ? targetDeviceId : undefined,
        });
        if (!cancelled) setPreview(res);
      } catch {
        if (!cancelled) setPreview(null);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [targetScope, targetAreaId, targetSubAreaId, targetDeviceId]);

  const areas = data?.areas || [];
  const subAreas = data?.subAreas || [];
  const devices = data?.devices || [];
  const channels = data?.channels;
  const broadcasts = data?.broadcasts || [];

  const areaNameById = useMemo(
    () => new Map(areas.map((a) => [a.id, a.name])),
    [areas]
  );

  const activeBannersCount = useMemo(
    () => broadcasts.filter((b) => b.showBanner && b.isActive).length,
    [broadcasts]
  );

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error('Alert title and message are required');
      return;
    }
    if (!sendPortalBanner && !sendSms && !sendWhatsapp) {
      toast.error('Please enable at least one notification channel');
      return;
    }
    if (targetScope === 'area' && !targetAreaId) {
      toast.error('Please select a target Area');
      return;
    }
    if (targetScope === 'sub_area' && !targetSubAreaId) {
      toast.error('Please select a target Sub-Area');
      return;
    }
    if (targetScope === 'router' && !targetDeviceId) {
      toast.error('Please select a target POP / Router / OLT');
      return;
    }

    setSubmitting(true);
    try {
      const res = await outageService.createBroadcast({
        title: title.trim(),
        message: message.trim(),
        severity,
        targetScope,
        targetAreaId: targetScope === 'area' ? targetAreaId : undefined,
        targetSubAreaId: targetScope === 'sub_area' ? targetSubAreaId : undefined,
        targetDeviceId: targetScope === 'router' ? targetDeviceId : undefined,
        etaRestoreAt: etaRestoreAt || undefined,
        durationHours: Number(durationHours) || 24,
        sendPortalBanner,
        sendSms,
        sendWhatsapp,
      });

      const s = res.summary;
      const parts: string[] = [];
      if (s.portalBannerActive) parts.push('Customer Portal banner active');
      if (sendSms) parts.push(`SMS: ${s.smsSent} sent`);
      if (sendWhatsapp) parts.push(`WhatsApp: ${s.waQueued} queued`);

      toast.success(
        `Broadcast sent to ${s.recipientsCount} subscriber(s)` +
          (parts.length ? ` (${parts.join(' · ')})` : '')
      );
      if (s.smsNote && sendSms && s.smsSent === 0) {
        toast.warning(s.smsNote);
      }
      if (s.waNote && sendWhatsapp && s.waQueued === 0) {
        toast.warning(s.waNote);
      }
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to publish outage broadcast');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setResolving(true);
    try {
      const res = await outageService.resolveBroadcast(resolveTarget.id, {
        sendRestoredNotice,
        restoredMessage: restoredMessage.trim() || undefined,
        notifySms: sendRestoredNotice && notifySmsOnResolve,
        notifyWhatsapp: sendRestoredNotice && notifyWaOnResolve,
      });
      toast.success(res.message || 'Outage alert resolved');
      setResolveTarget(null);
      setRestoredMessage('');
      setNotifySmsOnResolve(false);
      setNotifyWaOnResolve(false);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to resolve broadcast');
    } finally {
      setResolving(false);
    }
  };

  const handleDeleteBroadcast = async (id: number) => {
    try {
      await outageService.deleteBroadcast(id);
      toast.success('Broadcast removed');
      await loadData(true);
    } catch {
      toast.error('Failed to remove broadcast');
    }
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Radio className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Outage & Maintenance Broadcast"
        subtitle="Send one-click fiber cut or maintenance alerts to subscribers by Area, Sub-Area, or POP via SMS, WhatsApp & Customer Portal Banner."
        badge={activeBannersCount > 0 ? `${activeBannersCount} Active Banner` : undefined}
        actions={
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            <span>Refresh</span>
          </button>
        }
      />

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 flex justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top: Broadcast Composer Card */}
          <form
            onSubmit={handleBroadcastSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Compose Broadcast Alert
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Target affected subscribers and dispatch instantly
                </p>
              </div>
              <div className="px-2.5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/60 text-[11px] font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5 shrink-0">
                <Users className="w-3.5 h-3.5" />
                {previewLoading
                  ? 'Counting...'
                  : `${preview?.totalCustomers ?? 0} matched`}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <div className="space-y-5">
                {/* Alert Type */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Alert Type
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSeverity('outage')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                    severity === 'outage'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Fiber Cut / Outage</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSeverity('maintenance')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                    severity === 'maintenance'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Wrench className="w-4 h-4" />
                  <span>Scheduled Maintenance</span>
                </button>
              </div>
            </div>

            {/* Target Scope */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Target Location / POP
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { key: 'area', label: 'Area', icon: MapPin },
                    { key: 'sub_area', label: 'Sub-Area', icon: MapPin },
                    { key: 'router', label: 'POP / Router', icon: Router },
                    { key: 'all', label: 'All Users', icon: Globe },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = targetScope === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setTargetScope(item.key as any)}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {targetScope === 'area' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Select Area <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={targetAreaId}
                    onChange={(e) => setTargetAreaId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  >
                    {areas.length === 0 && <option value="">No service areas configured</option>}
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetScope === 'sub_area' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Select Sub-Area <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={targetSubAreaId}
                    onChange={(e) => setTargetSubAreaId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  >
                    {subAreas.length === 0 && <option value="">No sub-areas configured</option>}
                    {subAreas.map((s) => (
                      <option key={s.id} value={s.id}>
                        {areaNameById.get(s.areaId) ? `${areaNameById.get(s.areaId)} → ` : ''}
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetScope === 'router' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Select POP / Router / OLT <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={targetDeviceId}
                    onChange={(e) => setTargetDeviceId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  >
                    {devices.length === 0 && <option value="">No network devices configured</option>}
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.deviceType.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {preview && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Target reach: <strong className="text-slate-800 dark:text-slate-200">{preview.totalCustomers}</strong> subscriber(s),{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{preview.validPhoneCount}</strong> valid mobile number(s).
                </p>
              )}
            </div>

            {/* Quick Templates */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Quick Presets
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => {
                      setSeverity(tpl.severity);
                      setTitle(tpl.title);
                      setMessage(tpl.message);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      title === tpl.title
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
              </div>

              <div className="space-y-4">
                {/* Title & Message */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Alert Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Urgent Notice: Fiber Cut in Block A"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Notice Message <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write clear outage or maintenance details for customers..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none font-medium"
                />
              </div>
            </div>

            {/* ETA & Banner Expiry */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Est. Restore Time (Optional)
                </label>
                <input
                  type="datetime-local"
                  value={etaRestoreAt}
                  onChange={(e) => setEtaRestoreAt(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Banner Auto-Expire
                </label>
                <select
                  value={durationHours}
                  onChange={(e) => setDurationHours(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                >
                  <option value="4">4 Hours</option>
                  <option value="8">8 Hours</option>
                  <option value="12">12 Hours</option>
                  <option value="24">24 Hours</option>
                  <option value="48">48 Hours</option>
                  <option value="72">72 Hours</option>
                </select>
              </div>
            </div>

            {/* Delivery Channels */}
            <div className="space-y-2 pt-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Delivery Channels
              </label>

              <label className="flex items-center gap-3 cursor-pointer p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                <ModernCheckbox
                  checked={sendPortalBanner}
                  onChange={() => setSendPortalBanner((v) => !v)}
                />
                <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Customer Portal Banner & Notification
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Shows top alert banner when matched customers open self-care portal
                  </div>
                </div>
              </label>

              <label
                className={`flex items-center gap-3 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 transition-colors ${
                  channels?.smsEnabled ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50' : 'opacity-60 cursor-not-allowed'
                }`}
              >
                <ModernCheckbox
                  checked={sendSms}
                  disabled={!channels?.smsEnabled}
                  onChange={() => channels?.smsEnabled && setSendSms((v) => !v)}
                />
                <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">SMS Alert</span>
                    {channels?.smsEnabled ? (
                      <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                        {channels.smsMode === 'global'
                          ? `৳${channels.smsBalance.toLocaleString('en-BD')} balance`
                          : 'Gateway ready'}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Disabled</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sends bulk SMS to {preview?.validPhoneCount ?? 0} valid mobile number(s)
                  </div>
                </div>
              </label>

              <label
                className={`flex items-center gap-3 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 transition-colors ${
                  channels?.whatsappEnabled ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50' : 'opacity-60 cursor-not-allowed'
                }`}
              >
                <ModernCheckbox
                  checked={sendWhatsapp}
                  disabled={!channels?.whatsappEnabled}
                  onChange={() => channels?.whatsappEnabled && setSendWhatsapp((v) => !v)}
                />
                <MessageCircle className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">WhatsApp Alert</span>
                    {channels?.whatsappEnabled ? (
                      <span className="text-[11px] font-mono text-green-600 dark:text-green-400">
                        {channels.whatsappSentToday}/{channels.whatsappDailyLimit} today
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Not connected</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Queues WhatsApp messages for matched subscribers
                  </div>
                </div>
              </label>
            </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Sending Broadcast...' : 'Send Outage Broadcast'}</span>
              </button>
            </div>
          </form>

          {/* Bottom: Active & Recent Broadcasts History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Radio className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Active Banners & Broadcast History
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Resolve active incidents to remove the banner from subscribers&apos; Customer Portal
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {broadcasts.length} record(s)
              </span>
            </div>

            {broadcasts.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                <Radio className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  No outage or maintenance broadcasts sent yet
                </p>
                <p className="text-xs text-slate-400">
                  Use the composer on the left to notify customers in a specific area or POP in one click.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {broadcasts.map((item) => {
                  const isOutage = item.severity === 'outage';
                  return (
                    <div
                      key={item.id}
                      className={`p-4 rounded-2xl border transition-all space-y-3 ${
                        item.showBanner
                          ? isOutage
                            ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60'
                            : 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60'
                          : 'bg-slate-50/60 dark:bg-slate-950/40 border-slate-200/80 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                isOutage
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {isOutage ? 'Outage' : 'Maintenance'}
                            </span>
                            {item.showBanner ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                Active Portal Banner
                              </span>
                            ) : item.resolvedAt ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                                Resolved {formatDateTime(item.resolvedAt)}
                              </span>
                            ) : null}
                            <span className="px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold">
                              {item.targetLabel}
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                            {item.message}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                setResolveTarget(item);
                                setSendRestoredNotice(true);
                                setRestoredMessage(
                                  `Service has been restored for "${item.title}". Thank you for your patience.`
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-all"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mark Resolved</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteBroadcast(item.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                            title="Delete record"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/60 dark:border-slate-800/80">
                        <span>
                          Target: <strong className="text-slate-700 dark:text-slate-300">{item.recipientsCount}</strong>
                        </span>
                        <span>
                          SMS Sent: <strong className="text-slate-700 dark:text-slate-300">{item.smsSentCount}</strong>
                        </span>
                        <span>
                          WhatsApp Queued: <strong className="text-slate-700 dark:text-slate-300">{item.waQueuedCount}</strong>
                        </span>
                        <span>
                          Portal Reads: <strong className="text-slate-700 dark:text-slate-300">{item.readCount}</strong>
                        </span>
                        {item.etaRestoreAt && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            ETA: {formatDateTime(item.etaRestoreAt)}
                          </span>
                        )}
                        <span className="ml-auto">
                          By {item.senderName} · {formatDateTime(item.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Resolve & Optional Restored Notice Modal */}
      {resolveTarget &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
            onClick={() => !resolving && setResolveTarget(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto border border-slate-200 dark:border-slate-800"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold leading-tight">Resolve Incident</h3>
                    <p className="text-xs text-blue-100/90 mt-0.5 truncate">{resolveTarget.title}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => setResolveTarget(null)}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmResolve}>
                <div className="p-5 sm:p-6 space-y-4">
                  <label className="flex items-center gap-2.5 cursor-pointer p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                    <ModernCheckbox
                      checked={sendRestoredNotice}
                      onChange={() => setSendRestoredNotice((v) => !v)}
                      disabled={resolving}
                    />
                    <div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Send Service Restored Notification
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Let affected subscribers know connectivity is back online
                      </div>
                    </div>
                  </label>

                  {sendRestoredNotice && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Restored Message
                        </label>
                        <textarea
                          rows={3}
                          value={restoredMessage}
                          onChange={(e) => setRestoredMessage(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none font-medium"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <label
                          className={`flex items-center gap-2 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs font-semibold ${
                            channels?.smsEnabled ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <ModernCheckbox
                            checked={notifySmsOnResolve}
                            disabled={!channels?.smsEnabled || resolving}
                            onChange={() => setNotifySmsOnResolve((v) => !v)}
                          />
                          <span>Also send SMS</span>
                        </label>
                        <label
                          className={`flex items-center gap-2 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs font-semibold ${
                            channels?.whatsappEnabled ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <ModernCheckbox
                            checked={notifyWaOnResolve}
                            disabled={!channels?.whatsappEnabled || resolving}
                            onChange={() => setNotifyWaOnResolve((v) => !v)}
                          />
                          <span>Also send WhatsApp</span>
                        </label>
                      </div>
                    </>
                  )}
                </div>

                <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => setResolveTarget(null)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resolving}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{resolving ? 'Resolving...' : 'Confirm Resolve'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
