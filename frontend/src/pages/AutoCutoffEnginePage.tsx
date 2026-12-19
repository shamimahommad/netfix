import React, { useState, useEffect } from 'react';
import { toSafeHref } from '@/lib/urlSafety';
import { 
  Play, 
  Settings, 
  RefreshCw, 
  ShieldAlert, 
  Users, 
  Clock, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle, 
  Network, 
  Cpu, 
  History, 
  Bell, 
  Send,
  Star,
  Gift,
  ExternalLink,
  Globe,
  Router
} from 'lucide-react';
import { 
  billingCronService, 
  BillingCronStatusResponse, 
  AutoCutoffSettings,
  RunCutoffResponse,
  ExpiryPortalProvisionResponse,
  RouterCutoffMode
} from '@/services/billingCron.service';
import AutoCutoffSettingsModal from '@/components/billing/AutoCutoffSettingsModal';
import { useToastContext } from '@/contexts/ToastContext';
import { SortableTableHeader, ModernCheckbox } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

export const AutoCutoffEnginePage: React.FC = () => {
  const toast = useToastContext();
  const [data, setData] = useState<BillingCronStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRunningCutoff, setIsRunningCutoff] = useState(false);
  const [isSendingReminders, setIsSendingReminders] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [lastManualResult, setLastManualResult] = useState<RunCutoffResponse['data'] | null>(null);
  const [portalPool, setPortalPool] = useState('');
  const [portalRedirect, setPortalRedirect] = useState(false);
  const [targetRouterId, setTargetRouterId] = useState<string>('all');
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionResult, setProvisionResult] = useState<ExpiryPortalProvisionResponse | null>(null);
  const [routerDrafts, setRouterDrafts] = useState<Record<string, { mode: RouterCutoffMode; pool: string }>>({});
  const [savingRouterId, setSavingRouterId] = useState<string | null>(null);

  const {
    sortConfig: affectedSort,
    handleSort: handleAffectedSort,
    sortedRows: sortedAffectedSubscribers,
  } = useTableSort(lastManualResult?.affectedSubscribers || []);
  const {
    sortConfig: historySort,
    handleSort: handleHistorySort,
    sortedRows: sortedHistory,
  } = useTableSort(data?.history || []);

  const syncPortalFields = (settings?: AutoCutoffSettings, routersList?: BillingCronStatusResponse['routers']) => {
    if (settings) {
      setPortalPool(settings.suspendedIpPool || '');
      setPortalRedirect(Boolean(settings.expiryPageEnabled));
    }
    if (routersList) {
      const nextDrafts: Record<string, { mode: RouterCutoffMode; pool: string }> = {};
      for (const r of routersList) {
        const rid = String(r.network_device_id);
        nextDrafts[rid] = {
          mode: r.policy?.rawMode || 'inherit',
          pool: r.policy?.suspendedIpPool || settings?.suspendedIpPool || '',
        };
      }
      setRouterDrafts(nextDrafts);
    }
  };

  const fetchStatus = async () => {
    try {
      setIsLoading(true);
      const res = await billingCronService.getStatus();
      setData(res);
      syncPortalFields(res?.settings, res?.routers);
    } catch (err: any) {
      toast.error('Failed to load expiry control status');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  const handleRunCutoff = async () => {
    if (isRunningCutoff) return;
    setIsRunningCutoff(true);
    setLastManualResult(null);
    try {
      const res = await billingCronService.runCutoff();
      if (res.success) {
        toast.success(res.message || 'Expiry control routine finished');
        setLastManualResult(res.data);
        fetchStatus();
      } else {
        toast.error(res.message || 'Expiry control routine completed with errors');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to trigger expiry control');
    } finally {
      setIsRunningCutoff(false);
    }
  };

  const handleSendReminders = async () => {
    if (isSendingReminders) return;
    setIsSendingReminders(true);
    try {
      const res = await billingCronService.runReminders();
      if (res.success) {
        toast.success(res.message || 'Pre-expiry reminders processed');
        fetchStatus();
      } else {
        toast.error(res.message || 'Failed to send reminders');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to send reminders');
    } finally {
      setIsSendingReminders(false);
    }
  };

  const handleSettingsSaved = (updated: AutoCutoffSettings, provision?: ExpiryPortalProvisionResponse | null) => {
    if (data) {
      setData({ ...data, settings: updated });
    }
    syncPortalFields(updated);
    if (provision) {
      setProvisionResult(provision);
    }
    fetchStatus();
  };

  const handleProvisionPortal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProvisioning) return;
    if (!portalPool.trim()) {
      toast.error('MikroTik Suspended IP Pool is required (e.g. 172.30.0.2-172.30.0.254)');
      return;
    }
    setIsProvisioning(true);
    try {
      const res = await billingCronService.provisionExpiryPortal({
        suspendedIpPool: portalPool.trim(),
        expiryPageEnabled: portalRedirect,
        targetRouterId: targetRouterId === 'all' ? null : Number(targetRouterId),
      });
      setProvisionResult(res.provision);
      if (data && res.data) {
        setData({ ...data, settings: res.data });
      }
      if (res.success) {
        toast.success(res.message || 'MikroTik suspended pool & expiry portal configured');
      } else {
        toast.error(res.message || 'Some routers failed to configure');
      }
      fetchStatus();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to setup router suspended pool');
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleSaveRouterPolicy = async (routerId: number) => {
    const ridKey = String(routerId);
    const draft = routerDrafts[ridKey] || { mode: 'inherit' as RouterCutoffMode, pool: portalPool };
    const effectiveMode =
      draft.mode === 'inherit'
        ? (data?.settings?.cutoffAction === 'suspended_profile'
            ? (data?.settings?.expiryPageEnabled ? 'expiry_page' : 'suspended_pool_1k')
            : 'disable_secret')
        : draft.mode;

    if ((effectiveMode === 'suspended_pool_1k' || effectiveMode === 'expiry_page') && !draft.pool.trim()) {
      toast.error('Please enter a Suspended IP Pool for this router (e.g. 172.30.0.2-172.30.0.254)');
      return;
    }

    setSavingRouterId(ridKey);
    try {
      const res = await billingCronService.saveRouterPolicy({
        routerId,
        mode: draft.mode,
        suspendedIpPool: draft.pool.trim(),
        applyToRouter: true,
      });
      if (res.data) {
        setData(res.data);
        syncPortalFields(res.data.settings, res.data.routers);
      }
      if (res.provision) {
        setProvisionResult(res.provision);
      }
      toast.success(res.message || 'Router policy saved and applied');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to update router policy');
    } finally {
      setSavingRouterId(null);
    }
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  };

  const formatCutoffTime = (timeStr?: string) => {
    if (!timeStr) return '10:00 AM';
    const parts = timeStr.split(':');
    let h = parseInt(parts[0], 10);
    const m = parts[1] || '00';
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    return `${h.toString().padStart(2, '0')}:${m} ${ampm}`;
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm transition-all">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/10">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Expiry Control
                </h1>
                {data?.settings?.autoCutoffEnabled ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    Active (Daily at {formatCutoffTime(data.settings.cutoffTime)})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60">
                    <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                    Expiry Control Disabled
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Automated customer expiry enforcement, MikroTik pool switching & grace period control
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={fetchStatus}
              disabled={isLoading}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-300 font-semibold text-xs sm:text-sm rounded-xl transition-all flex items-center gap-2"
              title="Refresh status"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm rounded-xl transition-all shadow-sm flex items-center gap-2"
            >
              <Settings className="w-4 h-4 text-slate-500" />
              Engine Policy Settings
            </button>

            <button
              type="button"
              onClick={handleSendReminders}
              disabled={isSendingReminders}
              className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-semibold text-xs sm:text-sm rounded-xl transition-all flex items-center gap-2 disabled:opacity-50"
            >
              <Send className={`w-4 h-4 ${isSendingReminders ? 'animate-pulse' : ''}`} />
              <span>{isSendingReminders ? 'Sending...' : 'Send Reminders Now'}</span>
            </button>

            <button
              type="button"
              onClick={handleRunCutoff}
              disabled={isRunningCutoff}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs sm:text-sm rounded-xl shadow-sm hover:shadow transition-all flex items-center gap-2 disabled:opacity-50"
            >
              {isRunningCutoff ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Running Expiry Check...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-white" />
                  Run Expiry Control Now
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Telemetry Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Active Subscribers */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm transition-all hover:border-blue-300 dark:hover:border-blue-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Active Customers
            </span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/40 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
              {data?.metrics?.totalActive ?? '—'}
            </div>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
              Healthy live subscriptions
            </p>
          </div>
        </div>

        {/* Expiring Soon (3 Days) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm transition-all hover:border-amber-300 dark:hover:border-amber-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Expiring in 3 Days
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-900/40 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              {data?.metrics?.expiringIn3Days ?? '—'}
            </div>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
              Renewal reminder candidates
            </p>
          </div>
        </div>

        {/* Expired / Ready for Cutoff */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm transition-all hover:border-rose-300 dark:hover:border-rose-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Ready for Expiry Action
            </span>
            <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/40 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-rose-600 dark:text-rose-400">
              {data?.metrics?.expiredReadyForCutoff ?? '—'}
            </div>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
              Past expiration + grace buffer
            </p>
          </div>
        </div>

        {/* Total Suspended */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm transition-all hover:border-slate-400">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Suspended Accounts
            </span>
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
              <Network className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-800 dark:text-slate-200">
              {data?.metrics?.totalSuspended ?? '—'}
            </div>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
              Lines currently disabled in MikroTik
            </p>
          </div>
        </div>
      </div>

      {/* Manual Execution Banner */}
      {lastManualResult && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 rounded-2xl p-5 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                  Manual Expiry Control Completed in {lastManualResult.durationMs}ms
                </h3>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  Processed {lastManualResult.expiredProcessed} expired customer(s) — {lastManualResult.mikrotikDisabled} MikroTik secrets disabled / dropped.
                </p>
              </div>
            </div>
            <button
              onClick={() => setLastManualResult(null)}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Dismiss
            </button>
          </div>

          {lastManualResult.affectedSubscribers && lastManualResult.affectedSubscribers.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200">
                    <th className="py-2 pr-3 font-semibold text-center w-10">SL</th>
                    <SortableTableHeader label="Customer" sortKey="name" currentSort={affectedSort} onSort={handleAffectedSort} className="py-2 pr-4 font-semibold" />
                    <SortableTableHeader label="PPPoE User" sortKey="pppoeUsername" currentSort={affectedSort} onSort={handleAffectedSort} className="py-2 px-4 font-semibold" />
                    <SortableTableHeader label="Expired At" sortKey="expiresAt" currentSort={affectedSort} onSort={handleAffectedSort} className="py-2 px-4 font-semibold" />
                    <SortableTableHeader label="Router Action" sortKey="routerStatus" currentSort={affectedSort} onSort={handleAffectedSort} className="py-2 pl-4 font-semibold" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100 dark:divide-emerald-900/50 text-emerald-950 dark:text-emerald-100">
                  {sortedAffectedSubscribers.map((sub, idx) => (
                    <tr key={sub.customerId}>
                      <td className="py-2 pr-3 text-center font-mono text-emerald-700/80 dark:text-emerald-300/80">{idx + 1}</td>
                      <td className="py-2 pr-4 font-medium">{sub.name} ({sub.customerCode})</td>
                      <td className="py-2 px-4 font-mono">{sub.pppoeUsername || '—'}</td>
                      <td className="py-2 px-4">{formatDate(sub.expiresAt)}</td>
                      <td className="py-2 pl-4">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-200/80 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-100">
                          {sub.routerStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Middle Grid: Engine Policy Summary + Last Run Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Policy Summary Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Current Engine Configuration
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              Edit Policy
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/50">
              <p className="text-blue-600 dark:text-blue-400 font-semibold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Daily Check Time
              </p>
              <p className="text-sm font-extrabold text-blue-950 dark:text-blue-100 mt-1">
                {formatCutoffTime(data?.settings?.cutoffTime)}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
              <p className="text-slate-400 dark:text-slate-500 font-medium">Control Mode</p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1 capitalize">
                {data?.settings?.autoCutoffEnabled ? 'Automated' : 'Disabled'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
              <p className="text-slate-400 dark:text-slate-500 font-medium">Grace Period</p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                {data?.settings?.gracePeriodDays ?? 0} {data?.settings?.gracePeriodDays === 1 ? 'Day' : 'Days'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
              <p className="text-slate-400 dark:text-slate-500 font-medium">Expiry Cycle Mode</p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                {data?.settings?.expiryMode === 'calendar_month' ? 'Calendar Monthly' : 'Fixed 30 Days'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
              <p className="text-slate-400 dark:text-slate-500 font-medium">MikroTik Action</p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                {data?.settings?.cutoffAction === 'suspended_profile' 
                  ? `Pool (${data?.settings?.suspendedIpPool || 'MUGDHO_EXPIRED'})` 
                  : 'Disable Secret + Drop Session'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
              <p className="text-slate-400 dark:text-slate-500 font-medium">Expiry SMS Alert</p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                {data?.settings?.sendCutoffSms ? 'Enabled' : 'Disabled'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/40">
              <p className="text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1">
                <Star className="w-3.5 h-3.5" />
                VIP Customer Rule
              </p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                {data?.settings?.vipExemptFromCutoff ?? true
                  ? `Never Auto-Cutoff (${data?.metrics?.vipCount ?? 0})`
                  : `+${data?.settings?.vipExtraGraceDays ?? 7}d Grace (${data?.metrics?.vipCount ?? 0})`}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/40">
              <p className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
                <Gift className="w-3.5 h-3.5" />
                Free Accounts
              </p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                Always Active ({data?.metrics?.freeCount ?? 0})
              </p>
            </div>

            <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/40 col-span-2 sm:col-span-1">
              <p className="text-blue-700 dark:text-blue-400 font-semibold flex items-center gap-1">
                <Bell className="w-3.5 h-3.5" />
                Bill Reminders
              </p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                {data?.settings?.autoReminderEnabled ?? true
                  ? `${data?.settings?.reminderDaysBefore || '3,1'}d (${data?.metrics?.remindersSentToday ?? 0} today)`
                  : 'Disabled'}
              </p>
            </div>
          </div>
        </div>

        {/* Last Execution Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Last Expiry Execution
              </h2>
            </div>
            {data?.lastRun && (
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                data.lastRun.status === 'completed'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
              }`}>
                {data.lastRun.status.toUpperCase()}
              </span>
            )}
          </div>

          {data?.lastRun ? (
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
                <p className="text-slate-400 dark:text-slate-500 font-medium">Trigger Type</p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1 capitalize">
                  {data.lastRun.triggerType}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
                <p className="text-slate-400 dark:text-slate-500 font-medium">Duration</p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                  {data.lastRun.durationMs} ms
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
                <p className="text-slate-400 dark:text-slate-500 font-medium">Expired Processed</p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                  {data.lastRun.expiredProcessed} accounts
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
                <p className="text-slate-400 dark:text-slate-500 font-medium">MikroTik Actions</p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                  {data.lastRun.mikrotikDisabled} enforced
                </p>
              </div>

              <div className="col-span-2 pt-1 text-slate-500 dark:text-slate-400 text-xs">
                Executed at: <span className="font-semibold text-slate-700 dark:text-slate-300">{formatDate(data.lastRun.startedAt)}</span>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-slate-400 dark:text-slate-500 text-xs">
              No previous runs recorded yet. Click "Run Expiry Control Now" to start the first run.
            </div>
          )}
        </div>
      </div>

      {/* MikroTik Suspended Pool & Expiry Page Auto-Setup Card */}
      <form
        onSubmit={handleProvisionPortal}
        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
      >
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              MikroTik Suspended Pool &amp; Expiry Page Auto-Setup
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Auto-creates IP Pool, managed expired profile, and optional payment portal redirect across RouterOS v6, v7 &amp; v7.18+.
            </p>
          </div>
          <span
            className={`self-start sm:self-auto px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              portalRedirect
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800'
            }`}
          >
            {portalRedirect ? 'Expiry Page Redirect ON • 1k/1k Lifted' : 'Safe Block Mode • Rate Limit 1k/1k'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              MikroTik Suspended IP Pool
            </label>
            <input
              type="text"
              value={portalPool}
              onChange={(e) => setPortalPool(e.target.value)}
              placeholder="172.30.0.2-172.30.0.254 or 172.30.0.0/24"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Target Router(s)
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Router className="w-4 h-4" />
              </span>
              <select
                value={targetRouterId}
                onChange={(e) => setTargetRouterId(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
              >
                <option value="all">
                  All Active MikroTik Routers ({data?.routers?.length ?? 0})
                </option>
                {(data?.routers || []).map((r) => (
                  <option key={r.network_device_id} value={String(r.network_device_id)}>
                    {r.device_name} ({r.management_ip})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <label className="inline-flex items-center gap-2.5 cursor-pointer">
              <ModernCheckbox
                checked={portalRedirect}
                onChange={(checked) => setPortalRedirect(checked)}
                ariaLabel="Auto-Open Expiry Payment Page on Expired Customer Device"
              />
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Auto-Open Expiry Payment Page on Expired Customer Device
              </span>
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 pl-7">
              {portalRedirect
                ? '1k/1k limit is lifted automatically. MikroTik allows only DNS + payment portal & gateways, drops all other traffic, and redirects HTTP/captive portal probes to pay portal.'
                : 'When unchecked, profile rate-limit is automatically set to 1k/1k so expired pool clients cannot browse the internet.'}
            </p>
          </div>

          <button
            type="submit"
            disabled={isProvisioning}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 shrink-0"
          >
            {isProvisioning ? (
              <div className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
            ) : (
              <Settings className="w-4 h-4" />
            )}
            <span>{isProvisioning ? 'Configuring Routers...' : 'Save & Auto-Setup Routers'}</span>
          </button>
        </div>

        {provisionResult && provisionResult.results && provisionResult.results.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Router</th>
                  <th className="py-2.5 px-3">ROS</th>
                  <th className="py-2.5 px-3">Pool / Profile</th>
                  <th className="py-2.5 px-3">Rate Limit</th>
                  <th className="py-2.5 px-3">Expiry Page</th>
                  <th className="py-2.5 px-3">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
                {provisionResult.results.map((r) => (
                  <tr key={r.routerId}>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">{r.routerName}</td>
                    <td className="py-2.5 px-3 font-mono">{r.rosVersion || '—'}</td>
                    <td className="py-2.5 px-3 font-mono">
                      {r.profileName} {r.poolRange ? `(${r.poolRange})` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{r.rateLimit}</td>
                    <td className="py-2.5 px-3">{r.expiryRedirect ? 'Enabled' : 'Disabled'}</td>
                    <td className="py-2.5 px-3">
                      <span className={r.success ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}>
                        {r.message}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>

      {/* Per-Router Expiry Mode Matrix */}
      {(data?.routers?.length ?? 0) > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Router className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Per-Router Expiry Mode
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Assign a different expiry rule per MikroTik router (e.g., Disable Secret on some routers, 1k/1k Pool on one, and Expired Page on another).
              </p>
            </div>
            <span className="self-start sm:self-auto px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {data?.routers?.length ?? 0} Active Routers
            </span>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {(data?.routers || []).map((r) => {
              const ridKey = String(r.network_device_id);
              const draft = routerDrafts[ridKey] || {
                mode: r.policy?.rawMode || 'inherit',
                pool: r.policy?.suspendedIpPool || data?.settings?.suspendedIpPool || '',
              };
              const isPoolMode =
                draft.mode === 'suspended_pool_1k' ||
                draft.mode === 'expiry_page' ||
                (draft.mode === 'inherit' && data?.settings?.cutoffAction === 'suspended_profile');

              return (
                <div
                  key={ridKey}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{r.device_name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{r.management_ip}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                        r.policy?.isOverride
                          ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                          : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {r.policy?.isOverride ? 'Custom' : 'Default'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Expiry Action
                    </label>
                    <select
                      value={draft.mode}
                      onChange={(e) =>
                        setRouterDrafts((prev) => ({
                          ...prev,
                          [ridKey]: { ...draft, mode: e.target.value as RouterCutoffMode },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-slate-100"
                    >
                      <option value="inherit">Use Global Default</option>
                      <option value="disable_secret">Disable PPPoE Secret</option>
                      <option value="suspended_pool_1k">Expired Pool (1k/1k Limit)</option>
                      <option value="expiry_page">PPPoE Expired Page</option>
                    </select>
                  </div>

                  {isPoolMode && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Suspended IP Pool
                      </label>
                      <input
                        type="text"
                        value={draft.pool}
                        onChange={(e) =>
                          setRouterDrafts((prev) => ({
                            ...prev,
                            [ridKey]: { ...draft, pool: e.target.value },
                          }))
                        }
                        placeholder="172.30.0.2-172.30.0.254"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={savingRouterId === ridKey}
                    onClick={() => handleSaveRouterPolicy(Number(r.network_device_id))}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {savingRouterId === ridKey ? 'Applying...' : 'Save & Sync Router'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                  <th className="py-3 pr-4">Router</th>
                  <th className="py-3 pr-4">Expiry Mode</th>
                  <th className="py-3 pr-4">Suspended IP Pool</th>
                  <th className="py-3 pr-4">Active Rule</th>
                  <th className="py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {(data?.routers || []).map((r) => {
                  const ridKey = String(r.network_device_id);
                  const draft = routerDrafts[ridKey] || {
                    mode: r.policy?.rawMode || 'inherit',
                    pool: r.policy?.suspendedIpPool || data?.settings?.suspendedIpPool || '',
                  };
                  const isPoolMode =
                    draft.mode === 'suspended_pool_1k' ||
                    draft.mode === 'expiry_page' ||
                    (draft.mode === 'inherit' && data?.settings?.cutoffAction === 'suspended_profile');

                  return (
                    <tr key={ridKey}>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{r.device_name}</p>
                        <p className="text-[11px] font-mono text-slate-500">{r.management_ip}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          value={draft.mode}
                          onChange={(e) =>
                            setRouterDrafts((prev) => ({
                              ...prev,
                              [ridKey]: { ...draft, mode: e.target.value as RouterCutoffMode },
                            }))
                          }
                          className="w-full min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        >
                          <option value="inherit">Use Global Default</option>
                          <option value="disable_secret">Disable PPPoE Secret</option>
                          <option value="suspended_pool_1k">Expired Pool (1k/1k Limit)</option>
                          <option value="expiry_page">PPPoE Expired Page</option>
                        </select>
                      </td>
                      <td className="py-3 pr-4">
                        {isPoolMode ? (
                          <input
                            type="text"
                            value={draft.pool}
                            onChange={(e) =>
                              setRouterDrafts((prev) => ({
                                ...prev,
                                [ridKey]: { ...draft, pool: e.target.value },
                              }))
                            }
                            placeholder="172.30.0.2-172.30.0.254"
                            className="w-full min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">Not needed (secret disabled)</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                            r.policy?.mode === 'expiry_page'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                              : r.policy?.mode === 'suspended_pool_1k'
                              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                              : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {r.policy?.mode === 'expiry_page'
                            ? 'PPPoE Expired Page'
                            : r.policy?.mode === 'suspended_pool_1k'
                            ? '1k/1k Expired Pool'
                            : 'Disable Secret'}
                          {r.policy?.isOverride ? ' · Custom' : ''}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={savingRouterId === ridKey}
                          onClick={() => handleSaveRouterPolicy(Number(r.network_device_id))}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all active:scale-95 disabled:opacity-50"
                        >
                          {savingRouterId === ridKey ? 'Applying...' : 'Save & Sync'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Execution History Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              Execution History & Audit Log
            </h2>
          </div>
          <span className="text-xs text-slate-400 dark:text-slate-500">
            Showing last {data?.history?.length ?? 0} runs
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4 text-center w-12">SL</th>
                <SortableTableHeader label="Run ID" sortKey="id" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="Started At" sortKey="started_at" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="Type" sortKey="trigger_type" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="Status" sortKey="status" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="Processed" sortKey="expired_processed" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="MikroTik Disabled" sortKey="mikrotik_disabled" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="Errors" sortKey="error_count" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
                <SortableTableHeader label="Duration" sortKey="duration_ms" currentSort={historySort} onSort={handleHistorySort} className="py-3 px-4" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {sortedHistory.length > 0 ? (
                sortedHistory.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 text-center font-mono text-slate-500 dark:text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-white">#{row.id}</td>
                    <td className="py-3 px-4">{formatDate(row.started_at)}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        row.trigger_type === 'scheduled'
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300'
                      }`}>
                        {row.trigger_type === 'scheduled' ? 'Automated' : 'Manual'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        row.status === 'completed'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : row.status === 'running'
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 animate-pulse'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                      }`}>
                        {row.status === 'completed' && <CheckCircle2 className="w-2.5 h-2.5" />}
                        {row.status === 'failed' && <XCircle className="w-2.5 h-2.5" />}
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-semibold">{row.expired_processed}</td>
                    <td className="py-3 px-4 font-semibold text-rose-600 dark:text-rose-400">{row.mikrotik_disabled}</td>
                    <td className="py-3 px-4">
                      {row.error_count > 0 ? (
                        <span className="font-bold text-rose-600">{row.error_count}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono">{row.duration_ms}ms</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    No run history available
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Pre-Expiry Reminders Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              Pre-Expiry Bill Reminders (SMS + Payment Link)
            </h2>
          </div>
          <span className="text-xs text-slate-400 dark:text-slate-500">
            Sent today: {data?.metrics?.remindersSentToday ?? 0}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Milestone</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Payment Link</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Sent At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {data?.recentReminders && data.recentReminders.length > 0 ? (
                data.recentReminders.map((rem) => (
                  <tr key={rem.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                      {rem.full_name || 'Customer'}{' '}
                      <span className="font-mono text-slate-400">({rem.customer_code || rem.customer_id})</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        {rem.milestone_days}d before ({rem.target_expiry_date})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono">{rem.recipient || '—'}</td>
                    <td className="py-3 px-4">
                      {toSafeHref(rem.payment_url) ? (
                        <a
                          href={toSafeHref(rem.payment_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-mono max-w-[220px] truncate"
                        >
                          <span className="truncate">{rem.payment_url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          rem.status === 'sent'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                        }`}
                      >
                        {rem.status}
                      </span>
                    </td>
                    <td className="py-3 px-4">{formatDate(rem.sent_at)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    No pre-expiry reminders dispatched yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Settings Modal */}
      {data && (
        <AutoCutoffSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          currentSettings={data.settings}
          onSaved={handleSettingsSaved}
        />
      )}
    </div>
  );
};

export default AutoCutoffEnginePage;
