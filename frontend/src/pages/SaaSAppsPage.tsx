import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Smartphone,
  Store,
  Trash2,
  Users,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import {
  AppKey,
  AppLifecycleStatus,
  MobileAppConfigDto,
  MobileAppDeviceDto,
  MobileAppSettingsDto,
  saasAppsService,
} from '@/services/saasApps.service';

type AppsTab = 'settings' | AppKey;
type DeviceFilter = 'all' | 'online' | 'outdated';

const APP_META: Record<
  AppKey,
  {
    shortLabel: string;
    icon: typeof Smartphone;
    accentBg: string;
  }
> = {
  customer_app: {
    shortLabel: 'Customer App',
    icon: Smartphone,
    accentBg: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  isp_app: {
    shortLabel: "ISP's App",
    icon: Building2,
    accentBg: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  },
  merchant_app: {
    shortLabel: 'Merchant App',
    icon: Store,
    accentBg: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  },
  sms_app: {
    shortLabel: 'SMS App',
    icon: MessageSquare,
    accentBg: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
};

const LIFECYCLE_BADGE: Record<AppLifecycleStatus, { label: string; cls: string }> = {
  active: {
    label: 'Active',
    cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  future: {
    label: 'Future',
    cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
  beta: {
    label: 'Beta',
    cls: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  disabled: {
    label: 'Disabled',
    cls: 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  },
};

const EMPTY_SETTINGS: MobileAppSettingsDto = {
  telemetryEnabled: true,
  activeWindowMinutes: 15,
  staleDeviceDays: 90,
  checkIntervalMinutes: 30,
  defaultDownloadBaseUrl: 'https://app.mugdho.net/downloads',
  globalNotice: '',
};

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

export default function SaaSAppsPage() {
  const toast = useToastContext();
  const [activeTab, setActiveTab] = useState<AppsTab>('settings');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [settingsForm, setSettingsForm] = useState<MobileAppSettingsDto>(EMPTY_SETTINGS);
  const [apps, setApps] = useState<MobileAppConfigDto[]>([]);
  const [savingSettings, setSavingSettings] = useState(false);
  const [pruningStale, setPruningStale] = useState(false);

  // Selected app editor form state
  const [appForm, setAppForm] = useState<{
    lifecycleStatus: AppLifecycleStatus;
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    forceUpdate: boolean;
    downloadUrl: string;
    updateTitle: string;
    updateMessage: string;
    maintenanceMode: boolean;
    maintenanceMessage: string;
  } | null>(null);
  const [savingApp, setSavingApp] = useState(false);

  // Active devices list for the selected app tab
  const [devices, setDevices] = useState<MobileAppDeviceDto[]>([]);
  const [devicesTotal, setDevicesTotal] = useState(0);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [deviceSearch, setDeviceSearch] = useState('');
  const [deviceFilter, setDeviceFilter] = useState<DeviceFilter>('all');

  const loadOverview = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await saasAppsService.getOverview();
      setSettingsForm(data.settings);
      setApps(data.apps);
    } catch {
      toast.error('Failed to load mobile applications overview');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const selectedApp = useMemo(() => {
    if (activeTab === 'settings') return null;
    return apps.find((a) => a.appKey === activeTab) ?? null;
  }, [apps, activeTab]);

  useEffect(() => {
    if (!selectedApp) {
      setAppForm(null);
      return;
    }
    setAppForm({
      lifecycleStatus: selectedApp.lifecycleStatus,
      latestVersionName: selectedApp.latestVersionName,
      latestVersionCode: selectedApp.latestVersionCode,
      minSupportedVersionCode: selectedApp.minSupportedVersionCode,
      forceUpdate: selectedApp.forceUpdate,
      downloadUrl: selectedApp.downloadUrl,
      updateTitle: selectedApp.updateTitle,
      updateMessage: selectedApp.updateMessage,
      maintenanceMode: selectedApp.maintenanceMode,
      maintenanceMessage: selectedApp.maintenanceMessage,
    });
  }, [selectedApp]);

  const loadDevices = async (appKey: AppKey, search = deviceSearch, filter = deviceFilter) => {
    setDevicesLoading(true);
    try {
      const res = await saasAppsService.getDevices(appKey, {
        search: search.trim() || undefined,
        filter,
        limit: 50,
        page: 1,
      });
      setDevices(res.data);
      setDevicesTotal(res.meta.total);
    } catch {
      setDevices([]);
      setDevicesTotal(0);
    } finally {
      setDevicesLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'settings') {
      loadDevices(activeTab, deviceSearch, deviceFilter);
    }
  }, [activeTab, deviceFilter]);

  const fleetSummary = useMemo(() => {
    return apps.reduce(
      (acc, app) => {
        acc.totalDevices += app.stats.totalDevices;
        acc.activeUsers += app.stats.activeUsers;
        acc.onlineNow += app.stats.onlineNow;
        acc.outdatedDevices += app.stats.outdatedDevices;
        if (app.forceUpdate) acc.forcedApps += 1;
        return acc;
      },
      { totalDevices: 0, activeUsers: 0, onlineNow: 0, outdatedDevices: 0, forcedApps: 0 },
    );
  }, [apps]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await saasAppsService.updateSettings(settingsForm);
      setSettingsForm(updated);
      toast.success('App platform settings updated');
      loadOverview(true);
    } catch {
      toast.error('Failed to update app settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp || !appForm) return;
    setSavingApp(true);
    try {
      await saasAppsService.updateApp(selectedApp.appKey, appForm);
      toast.success(`${selectedApp.appName} release & force-update policy saved`);
      await loadOverview(true);
      await loadDevices(selectedApp.appKey, deviceSearch, deviceFilter);
    } catch {
      toast.error('Failed to update application policy');
    } finally {
      setSavingApp(false);
    }
  };

  const handlePruneStale = async () => {
    setPruningStale(true);
    try {
      const res = await saasAppsService.pruneStaleDevices();
      toast.success(`Cleaned up ${res.removed} inactive device record(s)`);
      loadOverview(true);
    } catch {
      toast.error('Unable to clean up inactive device records');
    } finally {
      setPruningStale(false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Smartphone className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Mobile Apps & Force Update"
        subtitle="Track active app installations, running build versions, and enforce mandatory updates across every platform app"
        badge="SaaS App Fleet"
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                loadOverview(true);
                if (activeTab !== 'settings') {
                  loadDevices(activeTab, deviceSearch, deviceFilter);
                }
              }}
              disabled={refreshing}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 inline-flex items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Top Fleet KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Active Devices</span>
            <span className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Smartphone className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2">
            {fleetSummary.totalDevices.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {fleetSummary.onlineNow.toLocaleString()} online right now
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Signed-In Users</span>
            <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2">
            {fleetSummary.activeUsers.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Unique accounts linked across apps</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Outdated Installs</span>
            <span className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <ArrowUpCircle className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2">
            {fleetSummary.outdatedDevices.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Devices below latest build code</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Force Update Policy</span>
            <span className="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2">
            {fleetSummary.forcedApps} / {apps.length || 4} Apps
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">All 4 apps support mandatory updates</p>
        </div>
      </div>

      {/* Unified App Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'settings'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Settings</span>
          </button>

          {(['customer_app', 'isp_app', 'merchant_app', 'sms_app'] as AppKey[]).map((key) => {
            const meta = APP_META[key];
            const Icon = meta.icon;
            const appItem = apps.find((a) => a.appKey === key);
            const isSelected = activeTab === key;
            const isFuture = appItem?.lifecycleStatus === 'future';
            const count = appItem?.stats.totalDevices ?? 0;

            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{meta.shortLabel}</span>
                {isFuture ? (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Future
                  </span>
                ) : (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 shadow-sm flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading mobile app analytics...</p>
        </div>
      ) : activeTab === 'settings' ? (
        <div className="space-y-6">
          {/* App Fleet Matrix */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Active Usage &amp; Running Versions Overview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live install count, active users, target version, and force update status across all platform apps
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 pr-4">Application</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Active Devices</th>
                    <th className="py-3 px-3">Active Users</th>
                    <th className="py-3 px-3">Running Versions</th>
                    <th className="py-3 px-3">Force Update</th>
                    <th className="py-3 pl-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {apps.map((app) => {
                    const meta = APP_META[app.appKey];
                    const Icon = meta.icon;
                    const badge = LIFECYCLE_BADGE[app.lifecycleStatus];
                    return (
                      <tr key={app.appKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 pr-4">
                          <div className="flex items-center gap-3">
                            <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.accentBg}`}>
                              <Icon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">{app.appName}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">{app.packageId}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {app.stats.totalDevices.toLocaleString()}
                          </p>
                          <p className="text-xs text-emerald-600 dark:text-emerald-400">
                            {app.stats.onlineNow} online
                          </p>
                        </td>
                        <td className="py-3.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                          {app.stats.activeUsers.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-3">
                          {app.versions.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {app.versions.slice(0, 3).map((v) => (
                                <span
                                  key={`${v.versionCode}-${v.versionName}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                                >
                                  v{v.versionName} (#{v.versionCode}) · {v.deviceCount}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              Target v{app.latestVersionName} (Build {app.latestVersionCode})
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          {app.forceUpdate ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              Forced (&lt; Build {app.latestVersionCode})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              Min Build {app.minSupportedVersionCode}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => setActiveTab(app.appKey)}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                          >
                            Manage
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Global App Telemetry & Update Settings */}
          <form
            onSubmit={handleSaveSettings}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Settings className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Global App Telemetry &amp; Update Settings
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure how mobile apps report usage telemetry, online windows, and version update checks
                </p>
              </div>
              <button
                type="button"
                onClick={handlePruneStale}
                disabled={pruningStale}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 inline-flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4 text-rose-500" />
                <span>{pruningStale ? 'Cleaning...' : 'Clean Inactive Devices'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              <div className="md:col-span-2 lg:col-span-3 flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Active App Usage &amp; Version Tracking
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Collect active user counts, app build versions, and device status for all connected mobile apps
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <ModernCheckbox
                    checked={settingsForm.telemetryEnabled}
                    onChange={(checked) => setSettingsForm((s) => ({ ...s, telemetryEnabled: checked }))}
                    ariaLabel="Enable active app usage and version tracking"
                  />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Enabled</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Online Window (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={settingsForm.activeWindowMinutes}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, activeWindowMinutes: Math.max(1, Number(e.target.value) || 15) }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Devices active within this window count as online now
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Update Check Interval (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={settingsForm.checkIntervalMinutes}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, checkIntervalMinutes: Math.max(1, Number(e.target.value) || 30) }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Recommended re-check cadence while apps are active
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Inactive Cleanup Threshold (Days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  value={settingsForm.staleDeviceDays}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, staleDeviceDays: Math.max(7, Number(e.target.value) || 90) }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Devices silent longer than this are eligible for cleanup
                </p>
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Default APK Hosting Base URL
                </label>
                <input
                  type="url"
                  value={settingsForm.defaultDownloadBaseUrl}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, defaultDownloadBaseUrl: e.target.value }))}
                  placeholder="https://app.mugdho.net/downloads"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Global Platform App Notice (Optional)
                </label>
                <input
                  type="text"
                  value={settingsForm.globalNotice}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, globalNotice: e.target.value }))}
                  placeholder="Optional notice broadcast to all mobile apps"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </div>
          </form>
        </div>
      ) : (
        selectedApp &&
        appForm && (
          <div className="space-y-6">
            {/* App Specific Stats */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Installs / Devices</span>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5">
                  {selectedApp.stats.totalDevices.toLocaleString()}
                </p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
                  {selectedApp.stats.onlineNow} active now · {selectedApp.stats.active24h} in 24h
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Active Signed-In Users</span>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5">
                  {selectedApp.stats.activeUsers.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {selectedApp.stats.active7d} active in 7 days · {selectedApp.stats.active30d} in 30 days
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Latest Release</span>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5">
                  v{selectedApp.latestVersionName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Build #{selectedApp.latestVersionCode} · Min Supported #{selectedApp.minSupportedVersionCode}
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Update Enforcement</span>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5">
                  {selectedApp.stats.forceBlockedDevices.toLocaleString()} Blocked
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {selectedApp.forceUpdate
                    ? 'Force Update active for older builds'
                    : `Force Update for builds < #${selectedApp.minSupportedVersionCode}`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Release & Force Update Policy Editor */}
              <form
                onSubmit={handleSaveApp}
                className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
              >
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      {selectedApp.appName} — Version &amp; Force Update Control
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{selectedApp.description}</p>
                  </div>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${LIFECYCLE_BADGE[selectedApp.lifecycleStatus].cls}`}
                  >
                    {LIFECYCLE_BADGE[selectedApp.lifecycleStatus].label}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Application Status
                    </label>
                    <select
                      value={appForm.lifecycleStatus}
                      onChange={(e) =>
                        setAppForm((f) =>
                          f ? { ...f, lifecycleStatus: e.target.value as AppLifecycleStatus } : f,
                        )
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    >
                      <option value="active">Active (Live)</option>
                      <option value="future">Future (Planned / Pre-Launch)</option>
                      <option value="beta">Beta Testing</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Package Identifier
                    </label>
                    <input
                      type="text"
                      readOnly
                      disabled
                      value={selectedApp.packageId}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-medium text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Latest Version Name
                    </label>
                    <input
                      type="text"
                      required
                      value={appForm.latestVersionName}
                      onChange={(e) => setAppForm((f) => (f ? { ...f, latestVersionName: e.target.value } : f))}
                      placeholder="1.0.0"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Latest Build Code
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={appForm.latestVersionCode}
                      onChange={(e) => {
                        const val = Math.max(1, Number(e.target.value) || 1);
                        setAppForm((f) =>
                          f
                            ? {
                                ...f,
                                latestVersionCode: val,
                                minSupportedVersionCode: Math.min(f.minSupportedVersionCode, val),
                              }
                            : f,
                        );
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Minimum Supported Build Code
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={appForm.latestVersionCode}
                      required
                      value={appForm.minSupportedVersionCode}
                      onChange={(e) => {
                        const val = Math.max(1, Number(e.target.value) || 1);
                        setAppForm((f) => (f ? { ...f, minSupportedVersionCode: val } : f));
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Any device below this build code is always blocked until updated
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Direct APK / Store Download URL
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Download className="w-4 h-4" />
                      </span>
                      <input
                        type="url"
                        value={appForm.downloadUrl}
                        onChange={(e) => setAppForm((f) => (f ? { ...f, downloadUrl: e.target.value } : f))}
                        placeholder="https://app.mugdho.net/downloads/..."
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      />
                    </div>
                  </div>
                </div>

                {/* Force Update & Maintenance Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-rose-200/70 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Force Update All Older Builds</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Block app usage until users update to Build #{appForm.latestVersionCode}
                      </p>
                    </div>
                    <ModernCheckbox
                      checked={appForm.forceUpdate}
                      onChange={(checked) => setAppForm((f) => (f ? { ...f, forceUpdate: checked } : f))}
                      ariaLabel="Force update all older builds"
                    />
                  </div>

                  <div className="p-4 rounded-xl border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Maintenance Mode</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Temporarily pause this app with a custom notice
                      </p>
                    </div>
                    <ModernCheckbox
                      checked={appForm.maintenanceMode}
                      onChange={(checked) => setAppForm((f) => (f ? { ...f, maintenanceMode: checked } : f))}
                      ariaLabel="Enable maintenance mode"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Update Dialog Title
                    </label>
                    <input
                      type="text"
                      value={appForm.updateTitle}
                      onChange={(e) => setAppForm((f) => (f ? { ...f, updateTitle: e.target.value } : f))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Update Message / Release Notes
                    </label>
                    <textarea
                      rows={3}
                      value={appForm.updateMessage}
                      onChange={(e) => setAppForm((f) => (f ? { ...f, updateMessage: e.target.value } : f))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  {appForm.maintenanceMode && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Maintenance Notice Message
                      </label>
                      <input
                        type="text"
                        value={appForm.maintenanceMessage}
                        onChange={(e) => setAppForm((f) => (f ? { ...f, maintenanceMessage: e.target.value } : f))}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingApp}
                    className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingApp ? 'Saving...' : `Save ${selectedApp.appName} Policy`}</span>
                  </button>
                </div>
              </form>

              {/* Running Versions Distribution */}
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ArrowUpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Version Distribution
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Active devices &amp; user breakdown by installed build version
                  </p>
                </div>

                {selectedApp.versions.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <Clock className="w-8 h-8 text-slate-400 mx-auto" />
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                      No telemetry recorded yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                      Once users open {selectedApp.appName}, their active build versions and device counts will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {selectedApp.versions.map((ver) => {
                      const barColor =
                        ver.status === 'blocked'
                          ? 'bg-rose-500'
                          : ver.status === 'outdated'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500';
                      const statusChip =
                        ver.status === 'blocked'
                          ? { label: 'Force Update Required', cls: 'text-rose-600 dark:text-rose-400 bg-rose-500/10' }
                          : ver.status === 'outdated'
                          ? { label: 'Update Available', cls: 'text-amber-600 dark:text-amber-400 bg-amber-500/10' }
                          : { label: 'Latest Build', cls: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' };

                      return (
                        <div
                          key={`${ver.versionCode}-${ver.versionName}`}
                          className="p-3.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                                v{ver.versionName}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                (Build #{ver.versionCode})
                              </span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusChip.cls}`}>
                              {statusChip.label}
                            </span>
                          </div>

                          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${Math.max(4, Math.min(100, ver.sharePercent))}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              {ver.deviceCount} device(s) · {ver.userCount} user(s)
                            </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              {ver.sharePercent}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Active Devices & Users Table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Connected Users &amp; Devices ({devicesTotal})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Real-time device sessions, linked ISP subscribers, OS versions, and update compliance
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'online', 'outdated'] as DeviceFilter[]).map((fKey) => (
                    <button
                      key={fKey}
                      type="button"
                      onClick={() => setDeviceFilter(fKey)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        deviceFilter === fKey
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {fKey === 'all' ? 'All Devices' : fKey === 'online' ? 'Online Now' : 'Needs Update'}
                    </button>
                  ))}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      loadDevices(selectedApp.appKey, deviceSearch, deviceFilter);
                    }}
                    className="relative"
                  >
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    <input
                      type="text"
                      value={deviceSearch}
                      onChange={(e) => setDeviceSearch(e.target.value)}
                      placeholder="Search user, ISP, device..."
                      className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </form>
                </div>
              </div>

              {devicesLoading ? (
                <div className="py-10 flex justify-center">
                  <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                </div>
              ) : devices.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No matching devices found for {selectedApp.appName}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-4">User / Account</th>
                        <th className="py-2.5 px-3">ISP Provider</th>
                        <th className="py-2.5 px-3">Device &amp; OS</th>
                        <th className="py-2.5 px-3">Installed Version</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 pl-3 text-right">Last Seen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {devices.map((dev) => (
                        <tr key={dev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{dev.userDisplay}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {dev.userType ? dev.userType.toUpperCase() : 'Device'} · #{dev.deviceKey}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                            {dev.tenantName || '—'}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-medium text-slate-800 dark:text-slate-200">{dev.deviceModel}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{dev.osVersion}</p>
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-mono text-xs font-semibold px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                              v{dev.versionName} (Build #{dev.versionCode})
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {dev.isOnline ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  Online
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  Idle
                                </span>
                              )}

                              {dev.updateStatus === 'force_required' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                                  <AlertTriangle className="w-3 h-3" />
                                  Force Update
                                </span>
                              ) : dev.updateStatus === 'outdated' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                  Outdated
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Latest
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 pl-3 text-right text-xs text-slate-500 dark:text-slate-400">
                            {formatDateTime(dev.lastSeenAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}
