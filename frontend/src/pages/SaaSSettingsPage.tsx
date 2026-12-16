import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  Radio,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Copy,
  Check,
  Server,
  Sliders,
  ShieldCheck,
  Activity,
  Terminal,
  ArrowRight,
  Globe,
  Save,
  Cpu,
  Lock,
  Key,
  Mail,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import SaaSSmtpSettingsCard from './SaaSSmtpSettingsCard';
import SaaSWhitelistIpsCard from './SaaSWhitelistIpsCard';
import api from '@/lib/api';
import {
  oltCronService,
  OltCronStatusResponse,
  RunOltSyncResponse,
} from '@/services/oltCron.service';
import { useToastContext } from '@/contexts/ToastContext';
import PageHeader from '@/components/common/PageHeader';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

interface CronJobItem {
  id: string;
  name: string;
  category: 'cron' | 'daemon' | 'on_demand';
  schedule: string;
  scheduleLabel: string;
  command: string;
  description: string;
  status: 'active' | 'paused' | 'stopped' | 'unscheduled' | 'local_dev' | 'standby';
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastRunSummary: string | null;
}

interface CronJobsSummary {
  totalScheduled: number;
  activeScheduled: number;
  activeDaemons: number;
  totalJobs: number;
  isLinuxContainer: boolean;
  crondRunning: boolean;
  syslogCollectorRunning: boolean;
  serverTime: string;
}

type SettingsTab = 'configuration' | 'whitelist' | 'email' | 'crons' | 'history';
type CronCategoryFilter = 'all' | 'cron' | 'daemon' | 'on_demand';

const CRON_STATUS_META: Record<
  CronJobItem['status'],
  { label: string; badgeClass: string; dotClass: string }
> = {
  active: {
    label: 'Active',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    dotClass: 'bg-emerald-500',
  },
  paused: {
    label: 'Paused',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    dotClass: 'bg-amber-500',
  },
  stopped: {
    label: 'Stopped',
    badgeClass:
      'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
    dotClass: 'bg-red-500',
  },
  unscheduled: {
    label: 'Unscheduled',
    badgeClass:
      'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
    dotClass: 'bg-red-500',
  },
  local_dev: {
    label: 'Container Scheduled',
    badgeClass:
      'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
    dotClass: 'bg-blue-500',
  },
  standby: {
    label: 'Standby',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    dotClass: 'bg-slate-400',
  },
};

const CRON_CATEGORY_META: Record<
  CronJobItem['category'],
  { label: string; badgeClass: string }
> = {
  cron: {
    label: 'Scheduled Cron',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700',
  },
  daemon: {
    label: 'Always-On Daemon',
    badgeClass:
      'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  on_demand: {
    label: 'On-Demand',
    badgeClass:
      'bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700',
  },
};

function formatRunTimestamp(value: string | null): string {
  if (!value) return '—';
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Date(parsed).toLocaleString();
}

export const SaaSSettingsPage: React.FC = () => {
  const toast = useToastContext();
  const [activeTab, setActiveTab] = useState<SettingsTab>('configuration');
  const [cronFilter, setCronFilter] = useState<CronCategoryFilter>('all');

  const [data, setData] = useState<OltCronStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isRunningSync, setIsRunningSync] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<RunOltSyncResponse['data'] | null>(null);
  const {
    sortConfig: historySort,
    handleSort: handleHistorySort,
    sortedRows: sortedHistory,
  } = useTableSort(data?.history || []);

  // OLT Form State
  const [enabled, setEnabled] = useState(true);
  const [intervalMinutes, setIntervalMinutes] = useState(120);
  const [timeoutSeconds, setTimeoutSeconds] = useState(30);
  const [customInterval, setCustomInterval] = useState('');
  const [isCustom, setIsCustom] = useState(false);

  // Syslog Server IP Settings State
  const [syslogServerIp, setSyslogServerIp] = useState('');
  const [syslogServerPort, setSyslogServerPort] = useState('514');
  const [effectiveSyslogIp, setEffectiveSyslogIp] = useState('');
  const [isLoadingSyslog, setIsLoadingSyslog] = useState(true);
  const [isSavingSyslog, setIsSavingSyslog] = useState(false);

  // Main MikroTik VPN Hub State
  const [vpnHubEnabled, setVpnHubEnabled] = useState(false);
  const [hubHost, setHubHost] = useState('');
  const [hubPort, setHubPort] = useState('8728');
  const [hubApiType, setHubApiType] = useState<'api' | 'api-ssl' | 'rest'>('api');
  const [hubUsername, setHubUsername] = useState('admin');
  const [hubPassword, setHubPassword] = useState('');
  const [hubHasPassword, setHubHasPassword] = useState(false);
  const [vpnPublicDomain, setVpnPublicDomain] = useState('vpn.mugdho.net');
  const [vpnSstpPort, setVpnSstpPort] = useState('8443');
  const [vpnGatewayIp, setVpnGatewayIp] = useState('10.99.0.1');
  const [vpnSubnetCidr, setVpnSubnetCidr] = useState('10.99.0.0/16');
  const [serverLanIp, setServerLanIp] = useState('');
  const [hubSetupScript, setHubSetupScript] = useState('');
  const [showHubScript, setShowHubScript] = useState(false);
  const [isLoadingVpnHub, setIsLoadingVpnHub] = useState(true);
  const [isSavingVpnHub, setIsSavingVpnHub] = useState(false);
  const [isTestingVpnHub, setIsTestingVpnHub] = useState(false);
  const [isAutoSettingUpHub, setIsAutoSettingUpHub] = useState(false);
  const [hubSetupSteps, setHubSetupSteps] = useState<Array<{ key: string; label: string; ok: boolean; detail: string }>>([]);
  const [hubTestResult, setHubTestResult] = useState<{
    success: boolean;
    message: string;
    data?: {
      identity?: string;
      version?: string;
      sstpEnabled?: boolean;
      sstpPort?: number;
      cloudDnsName?: string;
      activeTunnels?: number;
      isFullyConfigured?: boolean;
      missingComponents?: string[];
    };
  } | null>(null);

  // Platform Cron Jobs List State
  const [cronJobs, setCronJobs] = useState<CronJobItem[]>([]);
  const [cronJobsSummary, setCronJobsSummary] = useState<CronJobsSummary | null>(null);
  const [isLoadingCronJobs, setIsLoadingCronJobs] = useState(true);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchCronJobs = async () => {
    try {
      setIsLoadingCronJobs(true);
      const res = await api.get<{
        success: boolean;
        data?: { summary: CronJobsSummary; jobs: CronJobItem[] };
      }>('/saas/cron-jobs');
      if (res.data?.success && res.data.data) {
        setCronJobsSummary(res.data.data.summary);
        setCronJobs(res.data.data.jobs || []);
      }
    } catch {
      // Non-fatal; allow rest of page to function
    } finally {
      setIsLoadingCronJobs(false);
    }
  };

  const fetchSyslogSettings = async () => {
    try {
      setIsLoadingSyslog(true);
      const res = await api.get<{
        success: boolean;
        data?: {
          syslogServerIp: string;
          syslogServerPort: number;
          effectiveServerIp: string;
        };
      }>('/saas/syslog-settings');
      if (res.data?.success && res.data.data) {
        setSyslogServerIp(res.data.data.syslogServerIp || '');
        setSyslogServerPort(String(res.data.data.syslogServerPort || 514));
        setEffectiveSyslogIp(res.data.data.effectiveServerIp || '');
      }
    } catch {
      // Non-fatal
    } finally {
      setIsLoadingSyslog(false);
    }
  };

  const fetchStatus = async () => {
    try {
      setIsLoading(true);
      const res = await oltCronService.getStatus();
      setData(res);
      setEnabled(res.settings.autoSyncEnabled);
      setIntervalMinutes(res.settings.syncIntervalMinutes);
      setTimeoutSeconds(res.settings.syncTimeoutSeconds);

      const standardIntervals = [5, 10, 15, 30, 60, 120, 240, 360, 720, 1440];
      if (!standardIntervals.includes(res.settings.syncIntervalMinutes)) {
        setIsCustom(true);
        setCustomInterval(String(res.settings.syncIntervalMinutes));
      } else {
        setIsCustom(false);
      }
    } catch {
      toast.error('Failed to load platform sync settings');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    fetchSyslogSettings();
    fetchVpnHubSettings();
    fetchCronJobs();
  }, []);

  const handleRefreshAll = () => {
    fetchStatus();
    fetchSyslogSettings();
    fetchVpnHubSettings();
    fetchCronJobs();
  };

  const fetchVpnHubSettings = async () => {
    try {
      setIsLoadingVpnHub(true);
      const res = await api.get<{
        success: boolean;
        data?: {
          enabled: boolean;
          hubHost: string;
          hubPort: number;
          hubApiType: 'api' | 'api-ssl' | 'rest';
          hubUsername: string;
          hasPassword: boolean;
          vpnPublicDomain: string;
          vpnSstpPort: number;
          vpnGatewayIp: string;
          vpnSubnetCidr: string;
          serverLanIp: string;
        };
        setupScript?: string;
      }>('/saas/vpn-hub');
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setVpnHubEnabled(Boolean(d.enabled));
        setHubHost(d.hubHost || '');
        setHubPort(String(d.hubPort || 8728));
        setHubApiType(d.hubApiType || 'api');
        setHubUsername(d.hubUsername || 'admin');
        setHubHasPassword(Boolean(d.hasPassword));
        setHubPassword('');
        setVpnPublicDomain(d.vpnPublicDomain || 'vpn.mugdho.net');
        setVpnSstpPort(String(d.vpnSstpPort || 8443));
        setVpnGatewayIp(d.vpnGatewayIp || '10.99.0.1');
        setVpnSubnetCidr(d.vpnSubnetCidr || '10.99.0.0/16');
        setServerLanIp(d.serverLanIp || '');
      }
      if (res.data?.setupScript) {
        setHubSetupScript(res.data.setupScript);
      }
      if (res.data?.data?.enabled && res.data.data.hubHost && res.data.data.hubUsername) {
        api.post<{ success: boolean; message: string; data?: any }>('/saas/vpn-hub/test', {})
          .then((testRes) => {
            if (testRes.data) {
              setHubTestResult(testRes.data);
            }
          })
          .catch(() => {});
      }
    } catch {
      // Non-fatal
    } finally {
      setIsLoadingVpnHub(false);
    }
  };

  const handleSaveVpnHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingVpnHub(true);
    try {
      const res = await api.post<{
        success: boolean;
        message?: string;
        data?: any;
        setupScript?: string;
      }>('/saas/vpn-hub', {
        enabled: vpnHubEnabled,
        hubHost: hubHost.trim(),
        hubPort: parseInt(hubPort, 10) || 8728,
        hubApiType,
        hubUsername: hubUsername.trim(),
        ...(hubPassword ? { hubPassword } : {}),
        vpnPublicDomain: vpnPublicDomain.trim() || 'vpn.mugdho.net',
        vpnSstpPort: parseInt(vpnSstpPort, 10) || 8443,
        vpnGatewayIp: vpnGatewayIp.trim() || '10.99.0.1',
        vpnSubnetCidr: vpnSubnetCidr.trim() || '10.99.0.0/16',
        serverLanIp: serverLanIp.trim(),
      });
      if (res.data?.success) {
        toast.success(res.data.message || 'VPN Hub settings saved');
        if (res.data.data) {
          setHubHasPassword(Boolean(res.data.data.hasPassword));
          setHubPassword('');
        }
        if (res.data.setupScript) {
          setHubSetupScript(res.data.setupScript);
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save VPN Hub settings');
    } finally {
      setIsSavingVpnHub(false);
    }
  };

  const handleTestVpnHub = async () => {
    setIsTestingVpnHub(true);
    setHubTestResult(null);
    try {
      const res = await api.post<{
        success: boolean;
        message: string;
        data?: any;
      }>('/saas/vpn-hub/test', {
        hubHost: hubHost.trim(),
        hubPort: parseInt(hubPort, 10) || 8728,
        hubApiType,
        hubUsername: hubUsername.trim(),
        ...(hubPassword ? { hubPassword } : {}),
      });
      setHubTestResult(res.data);
      if (res.data?.success) {
        toast.success(res.data.message);
      } else {
        toast.error(res.data?.message || 'Hub connection test failed');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Hub connection test failed';
      setHubTestResult({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsTestingVpnHub(false);
    }
  };

  const handleAutoSetupVpnHub = async () => {
    if (!hubHost.trim() || !hubUsername.trim()) {
      toast.error('Please enter Main Hub Host/IP and API Username first');
      return;
    }
    setIsAutoSettingUpHub(true);
    setHubSetupSteps([]);
    try {
      const res = await api.post<{
        success: boolean;
        message: string;
        steps?: Array<{ key: string; label: string; ok: boolean; detail: string }>;
        setupScript?: string;
        config?: any;
        data?: any;
      }>('/saas/vpn-hub/auto-setup', {
        enabled: true,
        hubHost: hubHost.trim(),
        hubPort: parseInt(hubPort, 10) || 8728,
        hubApiType,
        hubUsername: hubUsername.trim(),
        ...(hubPassword ? { hubPassword } : {}),
        vpnPublicDomain: vpnPublicDomain.trim() || 'vpn.mugdho.net',
        vpnSstpPort: parseInt(vpnSstpPort, 10) || 8443,
        vpnGatewayIp: vpnGatewayIp.trim() || '10.99.0.1',
        vpnSubnetCidr: vpnSubnetCidr.trim() || '10.99.0.0/16',
        serverLanIp: serverLanIp.trim(),
      });
      if (Array.isArray(res.data?.steps)) {
        setHubSetupSteps(res.data.steps);
      }
      if (res.data?.setupScript) {
        setHubSetupScript(res.data.setupScript);
      }
      if (res.data?.config) {
        setVpnHubEnabled(Boolean(res.data.config.enabled));
        setHubHasPassword(Boolean(res.data.config.hasPassword));
        setHubPassword('');
      }
      if (res.data?.data) {
        setHubTestResult({
          success: Boolean(res.data.success),
          message: res.data.message,
          data: res.data.data,
        });
      }
      if (res.data?.success) {
        setVpnHubEnabled(true);
        toast.success(res.data.message || 'Main MikroTik Hub auto-configured!');
      } else {
        toast.error(res.data?.message || 'Auto-setup encountered issues');
      }
    } catch (err: any) {
      const errData = err?.response?.data;
      if (Array.isArray(errData?.steps)) {
        setHubSetupSteps(errData.steps);
      }
      const msg = errData?.message || err?.message || 'Auto-setup failed';
      setHubTestResult({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsAutoSettingUpHub(false);
    }
  };

  const handleSaveSyslogSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPort = parseInt(syslogServerPort, 10) || 514;
    if (parsedPort < 1 || parsedPort > 65535) {
      toast.error('UDP port must be between 1 and 65535');
      return;
    }
    setIsSavingSyslog(true);
    try {
      const res = await api.post<{
        success: boolean;
        message?: string;
        data?: {
          syslogServerIp: string;
          syslogServerPort: number;
          effectiveServerIp: string;
        };
      }>('/saas/syslog-settings', {
        syslogServerIp: syslogServerIp.trim(),
        syslogServerPort: parsedPort,
      });
      if (res.data?.success) {
        toast.success(res.data.message || 'Syslog server IP saved');
        if (res.data.data) {
          setSyslogServerIp(res.data.data.syslogServerIp || '');
          setSyslogServerPort(String(res.data.data.syslogServerPort || 514));
          setEffectiveSyslogIp(res.data.data.effectiveServerIp || '');
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save syslog settings');
    } finally {
      setIsSavingSyslog(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalInterval = isCustom ? Math.max(5, parseInt(customInterval, 10) || 120) : intervalMinutes;
    setIsSaving(true);
    try {
      const res = await oltCronService.saveSettings({
        autoSyncEnabled: enabled,
        syncIntervalMinutes: finalInterval,
        syncTimeoutSeconds: timeoutSeconds,
      });
      if (res.success) {
        toast.success(res.message || 'OLT automation schedule saved');
        await Promise.all([fetchStatus(), fetchCronJobs()]);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save settings');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRunSyncNow = async () => {
    if (isRunningSync) return;
    setIsRunningSync(true);
    setLastSyncResult(null);
    try {
      toast.info('Running manual OLT hardware sync...');
      const res = await oltCronService.runSync(true);
      if (res.success) {
        toast.success(res.message || 'OLT hardware sync completed');
        setLastSyncResult(res.data);
        await Promise.all([fetchStatus(), fetchCronJobs()]);
      } else {
        toast.error(res.message || 'OLT sync completed with issues');
        if (res.data) setLastSyncResult(res.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to run OLT sync');
    } finally {
      setIsRunningSync(false);
    }
  };

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const filteredCronJobs = useMemo(() => {
    if (cronFilter === 'all') return cronJobs;
    return cronJobs.filter((j) => j.category === cronFilter);
  }, [cronJobs, cronFilter]);

  const schedulerRunningLabel = cronJobsSummary
    ? cronJobsSummary.isLinuxContainer
      ? cronJobsSummary.crondRunning
        ? 'Scheduler running'
        : 'Scheduler stopped'
      : 'Container scheduled'
    : 'Checking scheduler';

  const collectorRunningLabel = cronJobsSummary
    ? cronJobsSummary.isLinuxContainer
      ? cronJobsSummary.syslogCollectorRunning
        ? 'Collector online'
        : 'Collector offline'
      : 'Container UDP listener'
    : 'Checking collector';

  const isRefreshing = isLoading || isLoadingCronJobs || isLoadingSyslog;

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Sliders className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Platform System Settings"
        subtitle="Configure global syslog endpoint, OLT automation schedules, and monitor active background workers"
        badge="SaaS Control Plane"
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={isRefreshing}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 inline-flex items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleRunSyncNow}
              disabled={isRunningSync}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              <Play className={`w-4 h-4 ${isRunningSync ? 'animate-spin' : ''}`} />
              <span>{isRunningSync ? 'Syncing OLTs...' : 'Run OLT Sync'}</span>
            </button>
          </div>
        }
      />

      {/* Compact Control Plane Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Syslog collector target</p>
            <p className="mt-1.5 text-base sm:text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 truncate tabular-nums">
              {effectiveSyslogIp ? `${effectiveSyslogIp}:${syslogServerPort || '514'}` : 'Auto-detect'}
            </p>
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  cronJobsSummary?.isLinuxContainer
                    ? cronJobsSummary.syslogCollectorRunning
                      ? 'bg-emerald-500'
                      : 'bg-red-500'
                    : 'bg-blue-500'
                }`}
              />
              <span>{collectorRunningLabel}</span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Platform cron jobs</p>
            <p className="mt-1.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {cronJobsSummary
                ? cronJobsSummary.isLinuxContainer
                  ? `${cronJobsSummary.activeScheduled} / ${cronJobsSummary.totalScheduled} active`
                  : `${cronJobsSummary.totalScheduled} scheduled`
                : '—'}
            </p>
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  cronJobsSummary?.isLinuxContainer
                    ? cronJobsSummary.crondRunning
                      ? 'bg-emerald-500'
                      : 'bg-red-500'
                    : 'bg-blue-500'
                }`}
              />
              <span>{schedulerRunningLabel}</span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">OLT sync schedule</p>
            <p className="mt-1.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {data ? `${data.settings.syncIntervalMinutes} min cycle` : '—'}
            </p>
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  data?.engineStatus === 'active' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span>
                {data?.engineStatus === 'active' ? 'Auto-sync enabled' : 'Auto-sync paused'} ·{' '}
                {data?.metrics.syncedInWindow ?? 0}/{data?.metrics.totalOlts ?? 0} fresh
              </span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Managed ONUs</p>
            <p className="mt-1.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {data ? `${data.metrics.onlineOnus} / ${data.metrics.totalOnus}` : '—'}
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {data?.metrics.activeOlts ?? 0} active OLTs · {data?.metrics.needsSync ?? 0} due for sync
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Live Manual OLT Sync Feedback Banner */}
      {lastSyncResult && (
        <div
          className={`p-4 sm:p-5 rounded-2xl border ${
            lastSyncResult.status === 'completed'
              ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
          } space-y-2.5`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm">
              {lastSyncResult.status === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              <span>
                Manual OLT sync #{lastSyncResult.runId} ({lastSyncResult.status})
              </span>
            </div>
            <span className="text-xs font-mono opacity-80">{lastSyncResult.timestamp}</span>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs tabular-nums">
            <span>
              Total OLTs: <strong>{lastSyncResult.totalOlts}</strong>
            </span>
            <span>
              Synced: <strong>{lastSyncResult.syncedOlts}</strong>
            </span>
            <span>
              Skipped: <strong>{lastSyncResult.skippedOlts}</strong>
            </span>
            <span>
              Failed: <strong>{lastSyncResult.failedOlts}</strong>
            </span>
            <span>
              Duration: <strong>{(lastSyncResult.durationMs / 1000).toFixed(2)}s</strong>
            </span>
          </div>
          {lastSyncResult.errors?.length > 0 && (
            <div className="text-xs bg-red-500/10 p-3 rounded-xl border border-red-500/20 text-red-700 dark:text-red-300 font-mono">
              {lastSyncResult.errors.join(' | ')}
            </div>
          )}
        </div>
      )}

      {/* Segmented Section Tabs */}
      <div className="flex items-center justify-between gap-4 overflow-x-auto pb-1">
        <div
          role="tablist"
          aria-label="Platform settings sections"
          className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'configuration'}
            onClick={() => setActiveTab('configuration')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'configuration'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Configuration</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'whitelist'}
            onClick={() => setActiveTab('whitelist')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'whitelist'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Whitelist IPs</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'email'}
            onClick={() => setActiveTab('email')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'email'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>SMTP Email</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'crons'}
            onClick={() => setActiveTab('crons')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'crons'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Cron Jobs &amp; Workers</span>
            {cronJobs.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums">
                {cronJobs.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>OLT Sync History</span>
            {(data?.history?.length ?? 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums">
                {data?.history.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: CONFIGURATION */}
      {activeTab === 'configuration' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Global PPPoE Syslog Server IP Card (5 cols on xl) */}
            <form
              onSubmit={handleSaveSyslogSettings}
              className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
            >
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Global PPPoE Syslog IP</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Fixed server IP shared across all ISP MikroTik routers for UDP syslog streaming
                  </p>
                </div>
                {effectiveSyslogIp && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                    {effectiveSyslogIp}:{syslogServerPort || '514'}
                  </span>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Fixed Syslog Server IP
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Server className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={syslogServerIp}
                      onChange={(e) => setSyslogServerIp(e.target.value)}
                      disabled={isLoadingSyslog}
                      placeholder="e.g. 10.10.11.253"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Use the private LAN or VPN IP reachable by routers. Leave blank for auto-detection.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Syslog UDP Port
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={syslogServerPort}
                    onChange={(e) => setSyslogServerPort(e.target.value)}
                    disabled={isLoadingSyslog}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Standard UDP collector port is 514.
                  </p>
                </div>
              </div>

              <div className="pt-1 flex flex-col sm:flex-row sm:justify-end">
                <button
                  type="submit"
                  disabled={isSavingSyslog || isLoadingSyslog}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 w-full sm:w-auto"
                >
                  {isSavingSyslog ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>{isSavingSyslog ? 'Saving...' : 'Save Syslog IP'}</span>
                </button>
              </div>
            </form>

            {/* OLT Hardware Automated Sync Schedule (7 cols on xl) */}
            <form
              onSubmit={handleSaveSettings}
              className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
            >
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Radio className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>OLT Hardware Auto-Sync Schedule</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Platform-wide polling interval and socket timeout for optical telemetry and ONU status
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border w-fit ${
                    enabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  {enabled ? 'Schedule active' : 'Schedule paused'}
                </span>
              </div>

              <div className="space-y-4">
                {/* Auto-Sync Toggle Row */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Enable periodic OLT polling
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Allows the scheduled cron worker to refresh PON ports and ONU signal levels
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      aria-label="Enable periodic OLT polling"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600" />
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Sync Interval */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Sync Interval Frequency
                    </label>
                    {!isCustom ? (
                      <select
                        value={intervalMinutes}
                        onChange={(e) => {
                          if (e.target.value === 'custom') {
                            setIsCustom(true);
                            setCustomInterval(String(intervalMinutes));
                          } else {
                            setIntervalMinutes(parseInt(e.target.value, 10));
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      >
                        <option value={5}>Every 5 minutes</option>
                        <option value={10}>Every 10 minutes</option>
                        <option value={15}>Every 15 minutes</option>
                        <option value={30}>Every 30 minutes</option>
                        <option value={60}>Every 1 hour (60 mins)</option>
                        <option value={120}>Every 2 hours (Recommended)</option>
                        <option value={240}>Every 4 hours (240 mins)</option>
                        <option value={360}>Every 6 hours (360 mins)</option>
                        <option value={720}>Every 12 hours (720 mins)</option>
                        <option value={1440}>Every 24 hours (Daily)</option>
                        <option value="custom">Custom minutes...</option>
                      </select>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={5}
                          max={10080}
                          value={customInterval}
                          onChange={(e) => setCustomInterval(e.target.value)}
                          placeholder="Minutes (e.g. 90)"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustom(false);
                            setIntervalMinutes(120);
                          }}
                          className="px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors shrink-0"
                        >
                          Presets
                        </button>
                      </div>
                    )}
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      OLTs synced more recently than this window are skipped.
                    </p>
                  </div>

                  {/* Socket Timeout */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Network Socket Timeout
                    </label>
                    <select
                      value={timeoutSeconds}
                      onChange={(e) => setTimeoutSeconds(parseInt(e.target.value, 10))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    >
                      <option value={15}>15 seconds (Fast LAN)</option>
                      <option value={30}>30 seconds (Standard)</option>
                      <option value={60}>60 seconds (High-latency links)</option>
                    </select>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Maximum wait time before marking an OLT unreachable.
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-1 flex flex-col sm:flex-row sm:justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 w-full sm:w-auto"
                >
                  {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>{isSaving ? 'Saving...' : 'Save OLT Schedule'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Bottom Secondary Row: CLI Commands & Expiry Control Engine */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Server CLI Crontab Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Server Cron Commands</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Manual CLI triggers for external schedulers or direct SSH diagnostics
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex justify-between items-center text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    <span>Linux crontab entry</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          data?.cronCommands.linux || '*/15 * * * * php backend/cron/sync_olt.php',
                          'linux'
                        )
                      }
                      className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                    >
                      {copiedKey === 'linux' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'linux' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="p-3 bg-slate-950 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto border border-slate-800 select-all">
                    {data?.cronCommands.linux ||
                      '*/15 * * * * php backend/cron/sync_olt.php >> /var/log/mugdho_olt_sync.log 2>&1'}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    <span>Direct CLI command</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(data?.cronCommands.windows || 'php backend/cron/sync_olt.php', 'win')
                      }
                      className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                    >
                      {copiedKey === 'win' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'win' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="p-3 bg-slate-950 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto border border-slate-800 select-all">
                    {data?.cronCommands.windows || 'php backend/cron/sync_olt.php'}
                  </div>
                </div>
              </div>
            </div>

            {/* Multi-Tenant Expiry Worker Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Multi-Tenant Expiry Engine</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Platform worker enforcing each ISP&apos;s own cutoff schedule, grace period, and profile rules
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Execution Scope</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">All Active ISPs (Isolated)</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Cron Frequency</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Every 10 minutes</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Cutoff Policies</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Configured per ISP Admin</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('crons')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors w-full sm:w-auto"
                >
                  <Clock className="w-4 h-4" />
                  <span>View Worker Status</span>
                </button>
                <Link
                  to="/saas/tenants"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors w-full sm:w-auto"
                >
                  <span>Inspect ISP Tenants</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>

          {/* Main MikroTik SSTP VPN Hub Card (SaaS Super Admin Only) */}
          <form
            onSubmit={handleSaveVpnHub}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Main MikroTik VPN Hub (SSTP Concentrator)</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Connects your Main MikroTik gateway via LAN API to auto-provision static SSTP tunnels for NAT/no-Real-IP ISP routers
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    vpnHubEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${vpnHubEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  {vpnHubEnabled ? `Active · ${vpnPublicDomain}:${vpnSstpPort}` : 'VPN Hub Disabled'}
                </span>
              </div>
            </div>

            {/* Enable Toggle */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Enable SSTP VPN Tunnel Provisioning for ISP Routers
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Allows tenants without a Real IP to choose &quot;Behind NAT (SSTP VPN)&quot; and receive an isolated static tunnel IP
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  aria-label="Enable SSTP VPN Hub"
                  checked={vpnHubEnabled}
                  onChange={(e) => setVpnHubEnabled(e.target.checked)}
                  disabled={isLoadingVpnHub}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600" />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Main MikroTik Host / IP *
                </label>
                <input
                  type="text"
                  value={hubHost}
                  onChange={(e) => setHubHost(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. 192.168.88.1 or Real IP"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Mode &amp; Port
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={hubApiType}
                    onChange={(e) => {
                      const next = e.target.value as 'api' | 'api-ssl' | 'rest';
                      setHubApiType(next);
                      setHubPort(next === 'rest' ? '80' : next === 'api-ssl' ? '8729' : '8728');
                    }}
                    className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value="api">API</option>
                    <option value="api-ssl">API-SSL</option>
                    <option value="rest">REST (v7)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={hubPort}
                    onChange={(e) => setHubPort(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Username *
                </label>
                <input
                  type="text"
                  value={hubUsername}
                  onChange={(e) => setHubUsername(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. mugdho-api"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Password {hubHasPassword ? '(Saved — leave blank to keep)' : '*'}
                </label>
                <input
                  type="password"
                  value={hubPassword}
                  onChange={(e) => setHubPassword(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder={hubHasPassword ? '••••••••' : 'Enter Hub password'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Public VPN Domain (DDNS / CNAME)
                </label>
                <input
                  type="text"
                  value={vpnPublicDomain}
                  onChange={(e) => setVpnPublicDomain(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="vpn.mugdho.net"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Point Cloudflare CNAME (DNS Only) to MikroTik Cloud DDNS so Real IP changes auto-heal.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  SSTP Server Port (Non-443)
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={vpnSstpPort}
                  onChange={(e) => setVpnSstpPort(e.target.value)}
                  disabled={isLoadingVpnHub}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
                <p className="text-[11px] text-slate-400 mt-1">Default 8443 avoids web HTTPS (443) conflict.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  VPN Gateway IP &amp; Pool CIDR
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={vpnGatewayIp}
                    onChange={(e) => setVpnGatewayIp(e.target.value)}
                    placeholder="10.99.0.1"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={vpnSubnetCidr}
                    onChange={(e) => setVpnSubnetCidr(e.target.value)}
                    placeholder="10.99.0.0/16"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Mugdho Server LAN / Tunnel IP (Optional)
                </label>
                <input
                  type="text"
                  value={serverLanIp}
                  onChange={(e) => setServerLanIp(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. 192.168.88.10 or 10.99.0.254"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-[11px] text-slate-400 mt-1">Server LAN IP or Tunnel IP for NAT &amp; Syslog forwarding.</p>
              </div>
            </div>

            {hubTestResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  hubTestResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {hubTestResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span>{hubTestResult.message}</span>
                </div>
                {hubTestResult.success && hubTestResult.data && (
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                    <span>
                      SSTP: {hubTestResult.data.sstpEnabled ? `ON (:${hubTestResult.data.sstpPort})` : 'OFF'}
                    </span>
                    <span>Active Tunnels: {hubTestResult.data.activeTunnels ?? 0}</span>
                    {hubTestResult.data.cloudDnsName && (
                      <span>DDNS: {hubTestResult.data.cloudDnsName}</span>
                    )}
                  </div>
                )}
              </div>
            )}

            {hubSetupSteps.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Auto-Setup Execution Summary
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {hubSetupSteps.map((step) => (
                    <div
                      key={step.key}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border ${
                        step.ok
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {step.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold">{step.label}</div>
                        {step.detail && (
                          <div className="text-[11px] opacity-80 font-mono break-all">
                            {step.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTestVpnHub}
                  disabled={isTestingVpnHub || isAutoSettingUpHub || !hubHost || !hubUsername}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-50"
                >
                  {isTestingVpnHub ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                  <span>{isTestingVpnHub ? 'Testing Hub...' : 'Test Hub Connection'}</span>
                </button>

                {!(hubTestResult?.success && hubTestResult?.data?.isFullyConfigured) ? (
                  <button
                    type="button"
                    onClick={handleAutoSetupVpnHub}
                    disabled={isAutoSettingUpHub || isTestingVpnHub || !hubHost || !hubUsername}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors disabled:opacity-50"
                    title="Saves settings and pushes DDNS, SSTP Certificates, PPP Profile, SSTP Server, Firewall Isolation, NAT rules, and all ISP VPN Secrets to Main MikroTik via API"
                  >
                    {isAutoSettingUpHub ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    <span>{isAutoSettingUpHub ? 'Configuring Hub...' : 'Auto-Setup Main MikroTik'}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Hub Auto-Configured</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setShowHubScript((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  <Terminal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{showHubScript ? 'Hide Main MikroTik Script' : 'Main MikroTik Setup Script'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={isSavingVpnHub || isLoadingVpnHub}
                className="inline-flex items-center justify-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {isSavingVpnHub ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{isSavingVpnHub ? 'Saving...' : 'Save VPN Hub Config'}</span>
              </button>
            </div>

            {showHubScript && hubSetupScript && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Paste into your Main MikroTik Terminal (RouterOS v7 Stable — configures SSTP :{vpnSstpPort}, DDNS, Tenant Isolation &amp; Anti-Conflict NAT)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(hubSetupScript, 'hub_script')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                  >
                    {copiedKey === 'hub_script' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'hub_script' ? 'Copied' : 'Copy Script'}</span>
                  </button>
                </div>
                <pre className="p-4 bg-slate-950 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto border border-slate-800 select-all leading-relaxed max-h-80 overflow-y-auto">
                  {hubSetupScript}
                </pre>
              </div>
            )}
          </form>
        </div>
      )}

      {/* TAB: WHITELIST IPS */}
      {activeTab === 'whitelist' && <SaaSWhitelistIpsCard />}

      {/* TAB: SMTP EMAIL */}
      {activeTab === 'email' && <SaaSSmtpSettingsCard />}

      {/* TAB 2: CRON JOBS & WORKERS */}
      {activeTab === 'crons' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Platform Cron Jobs &amp; Background Workers</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live inventory of scheduled cron tasks, always-on UDP collector, and on-demand workers
              </p>
            </div>

            {/* Category Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${cronJobs.length})` },
                  {
                    id: 'cron',
                    label: `Scheduled (${cronJobs.filter((j) => j.category === 'cron').length})`,
                  },
                  {
                    id: 'daemon',
                    label: `Daemon (${cronJobs.filter((j) => j.category === 'daemon').length})`,
                  },
                  {
                    id: 'on_demand',
                    label: `On-Demand (${cronJobs.filter((j) => j.category === 'on_demand').length})`,
                  },
                ] as Array<{ id: CronCategoryFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setCronFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    cronFilter === pill.id
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* Desktop Table View (lg+) */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                <tr>
                  <th className="px-4 py-3.5 text-center w-12">#</th>
                  <th className="px-5 py-3.5">Job Name &amp; Purpose</th>
                  <th className="px-5 py-3.5">Type</th>
                  <th className="px-5 py-3.5">Schedule</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Last Run &amp; Summary</th>
                  <th className="px-5 py-3.5">CLI Command</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                {isLoadingCronJobs && filteredCronJobs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center">
                      <div className="inline-flex flex-col items-center gap-2 text-slate-400">
                        <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                        <span className="text-xs">Loading cron workers...</span>
                      </div>
                    </td>
                  </tr>
                ) : filteredCronJobs.length > 0 ? (
                  filteredCronJobs.map((job, idx) => {
                    const statusBadge = CRON_STATUS_META[job.status] || CRON_STATUS_META.standby;
                    const categoryMeta = CRON_CATEGORY_META[job.category];
                    return (
                      <tr key={job.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3.5 text-center font-mono text-xs text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{job.name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-md">
                            {job.description}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${categoryMeta.badgeClass}`}
                          >
                            {categoryMeta.label}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {job.schedule}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{job.scheduleLabel}</div>
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadge.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dotClass}`} />
                            {statusBadge.label}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          {job.lastRunAt ? (
                            <div>
                              <div className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                                {formatRunTimestamp(job.lastRunAt)}
                              </div>
                              {job.lastRunSummary && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {job.lastRunSummary}
                                </div>
                              )}
                            </div>
                          ) : job.lastRunSummary ? (
                            <span className="text-slate-600 dark:text-slate-300 font-medium">
                              {job.lastRunSummary}
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              {job.category === 'on_demand' ? 'Manual or UI trigger' : 'Awaiting next cycle'}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <code className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {job.command}
                            </code>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(job.command, `cron_${job.id}`)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors shrink-0"
                              title="Copy CLI command"
                            >
                              {copiedKey === `cron_${job.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="px-6 py-8 text-center text-slate-400 text-sm">
                      No matching cron jobs found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Card View (<lg) */}
          <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {isLoadingCronJobs && filteredCronJobs.length === 0 ? (
              <div className="p-8 flex flex-col items-center justify-center gap-2 text-slate-400">
                <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                <span className="text-xs">Loading cron workers...</span>
              </div>
            ) : filteredCronJobs.length > 0 ? (
              filteredCronJobs.map((job) => {
                const statusBadge = CRON_STATUS_META[job.status] || CRON_STATUS_META.standby;
                const categoryMeta = CRON_CATEGORY_META[job.category];
                return (
                  <div key={job.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{job.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{job.description}</p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0 ${statusBadge.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dotClass}`} />
                        {statusBadge.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${categoryMeta.badgeClass}`}
                      >
                        {categoryMeta.label}
                      </span>
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {job.schedule}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">({job.scheduleLabel})</span>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <span className="text-slate-400 mr-1.5">Last run:</span>
                      {job.lastRunAt ? (
                        <span className="font-mono tabular-nums">
                          {formatRunTimestamp(job.lastRunAt)}
                          {job.lastRunSummary ? ` — ${job.lastRunSummary}` : ''}
                        </span>
                      ) : job.lastRunSummary ? (
                        <span>{job.lastRunSummary}</span>
                      ) : (
                        <span className="text-slate-400">
                          {job.category === 'on_demand' ? 'Manual or UI trigger' : 'Awaiting next cycle'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
                      <code className="text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate">
                        {job.command}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(job.command, `cron_mob_${job.id}`)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 transition-colors shrink-0"
                        title="Copy CLI command"
                      >
                        {copiedKey === `cron_mob_${job.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center text-sm text-slate-400">No matching cron jobs found.</div>
            )}
          </div>


          {/* Main MikroTik SSTP VPN Hub Card (SaaS Super Admin Only) */}
          <form
            onSubmit={handleSaveVpnHub}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Main MikroTik VPN Hub (SSTP Concentrator)</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Connects your Main MikroTik gateway via LAN API to auto-provision static SSTP tunnels for NAT/no-Real-IP ISP routers
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    vpnHubEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${vpnHubEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  {vpnHubEnabled ? `Active · ${vpnPublicDomain}:${vpnSstpPort}` : 'VPN Hub Disabled'}
                </span>
              </div>
            </div>

            {/* Enable Toggle */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Enable SSTP VPN Tunnel Provisioning for ISP Routers
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Allows tenants without a Real IP to choose &quot;Behind NAT (SSTP VPN)&quot; and receive an isolated static tunnel IP
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  aria-label="Enable SSTP VPN Hub"
                  checked={vpnHubEnabled}
                  onChange={(e) => setVpnHubEnabled(e.target.checked)}
                  disabled={isLoadingVpnHub}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600" />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Main MikroTik Host / IP *
                </label>
                <input
                  type="text"
                  value={hubHost}
                  onChange={(e) => setHubHost(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. 192.168.88.1 or Real IP"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Mode &amp; Port
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={hubApiType}
                    onChange={(e) => {
                      const next = e.target.value as 'api' | 'api-ssl' | 'rest';
                      setHubApiType(next);
                      setHubPort(next === 'rest' ? '80' : next === 'api-ssl' ? '8729' : '8728');
                    }}
                    className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value="api">API</option>
                    <option value="api-ssl">API-SSL</option>
                    <option value="rest">REST (v7)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={hubPort}
                    onChange={(e) => setHubPort(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Username *
                </label>
                <input
                  type="text"
                  value={hubUsername}
                  onChange={(e) => setHubUsername(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. mugdho-api"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Password {hubHasPassword ? '(Saved — leave blank to keep)' : '*'}
                </label>
                <input
                  type="password"
                  value={hubPassword}
                  onChange={(e) => setHubPassword(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder={hubHasPassword ? '••••••••' : 'Enter Hub password'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Public VPN Domain (DDNS / CNAME)
                </label>
                <input
                  type="text"
                  value={vpnPublicDomain}
                  onChange={(e) => setVpnPublicDomain(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="vpn.mugdho.net"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Point Cloudflare CNAME (DNS Only) to MikroTik Cloud DDNS so Real IP changes auto-heal.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  SSTP Server Port (Non-443)
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={vpnSstpPort}
                  onChange={(e) => setVpnSstpPort(e.target.value)}
                  disabled={isLoadingVpnHub}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
                <p className="text-[11px] text-slate-400 mt-1">Default 8443 avoids web HTTPS (443) conflict.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  VPN Gateway IP &amp; Pool CIDR
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={vpnGatewayIp}
                    onChange={(e) => setVpnGatewayIp(e.target.value)}
                    placeholder="10.99.0.1"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={vpnSubnetCidr}
                    onChange={(e) => setVpnSubnetCidr(e.target.value)}
                    placeholder="10.99.0.0/16"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Mugdho Server LAN / Tunnel IP (Optional)
                </label>
                <input
                  type="text"
                  value={serverLanIp}
                  onChange={(e) => setServerLanIp(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. 192.168.88.10 or 10.99.0.254"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-[11px] text-slate-400 mt-1">Server LAN IP or Tunnel IP for NAT &amp; Syslog forwarding.</p>
              </div>
            </div>

            {hubTestResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  hubTestResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {hubTestResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span>{hubTestResult.message}</span>
                </div>
                {hubTestResult.success && hubTestResult.data && (
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                    <span>
                      SSTP: {hubTestResult.data.sstpEnabled ? `ON (:${hubTestResult.data.sstpPort})` : 'OFF'}
                    </span>
                    <span>Active Tunnels: {hubTestResult.data.activeTunnels ?? 0}</span>
                    {hubTestResult.data.cloudDnsName && (
                      <span>DDNS: {hubTestResult.data.cloudDnsName}</span>
                    )}
                  </div>
                )}
              </div>
            )}

            {hubSetupSteps.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Auto-Setup Execution Summary
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {hubSetupSteps.map((step) => (
                    <div
                      key={step.key}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border ${
                        step.ok
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {step.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold">{step.label}</div>
                        {step.detail && (
                          <div className="text-[11px] opacity-80 font-mono break-all">
                            {step.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTestVpnHub}
                  disabled={isTestingVpnHub || isAutoSettingUpHub || !hubHost || !hubUsername}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-50"
                >
                  {isTestingVpnHub ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                  <span>{isTestingVpnHub ? 'Testing Hub...' : 'Test Hub Connection'}</span>
                </button>

                {!(hubTestResult?.success && hubTestResult?.data?.isFullyConfigured) ? (
                  <button
                    type="button"
                    onClick={handleAutoSetupVpnHub}
                    disabled={isAutoSettingUpHub || isTestingVpnHub || !hubHost || !hubUsername}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors disabled:opacity-50"
                    title="Saves settings and pushes DDNS, SSTP Certificates, PPP Profile, SSTP Server, Firewall Isolation, NAT rules, and all ISP VPN Secrets to Main MikroTik via API"
                  >
                    {isAutoSettingUpHub ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    <span>{isAutoSettingUpHub ? 'Configuring Hub...' : 'Auto-Setup Main MikroTik'}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Hub Auto-Configured</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setShowHubScript((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  <Terminal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{showHubScript ? 'Hide Main MikroTik Script' : 'Main MikroTik Setup Script'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={isSavingVpnHub || isLoadingVpnHub}
                className="inline-flex items-center justify-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {isSavingVpnHub ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{isSavingVpnHub ? 'Saving...' : 'Save VPN Hub Config'}</span>
              </button>
            </div>

            {showHubScript && hubSetupScript && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Paste into your Main MikroTik Terminal (RouterOS v7 Stable — configures SSTP :{vpnSstpPort}, DDNS, Tenant Isolation &amp; Anti-Conflict NAT)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(hubSetupScript, 'hub_script')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                  >
                    {copiedKey === 'hub_script' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'hub_script' ? 'Copied' : 'Copy Script'}</span>
                  </button>
                </div>
                <pre className="p-4 bg-slate-950 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto border border-slate-800 select-all leading-relaxed max-h-80 overflow-y-auto">
                  {hubSetupScript}
                </pre>
              </div>
            )}
          </form>
        </div>
      )}

      {/* TAB 3: OLT SYNC HISTORY */}
      {activeTab === 'history' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Recent OLT Sync Execution History</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Audit log of scheduled cron cycles and manual synchronization triggers
              </p>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                <tr>
                  <th className="px-4 py-3.5 text-center w-12">#</th>
                  <SortableTableHeader
                    label="Run ID"
                    sortKey="id"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                  <SortableTableHeader
                    label="Trigger"
                    sortKey="trigger_type"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                  <SortableTableHeader
                    label="Status"
                    sortKey="status"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                  <SortableTableHeader
                    label="OLTs Synced"
                    sortKey="synced_olts"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                  <SortableTableHeader
                    label="ONUs Discovered"
                    sortKey="total_onus"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                  <SortableTableHeader
                    label="Duration"
                    sortKey="duration_ms"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                  <SortableTableHeader
                    label="Timestamp"
                    sortKey="started_at"
                    currentSort={historySort}
                    onSort={handleHistorySort}
                    className="px-5 py-3.5"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                {sortedHistory.length > 0 ? (
                  sortedHistory.map((run, idx) => (
                    <tr key={run.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3.5 text-center font-mono text-xs text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        #{run.id}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="capitalize px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {run.trigger_type}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            run.status === 'completed'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : run.status === 'running'
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                          }`}
                        >
                          {run.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {run.status === 'failed' && <XCircle className="w-3.5 h-3.5" />}
                          <span className="capitalize">{run.status}</span>
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs tabular-nums">
                        <div>
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {run.synced_olts}
                          </span>{' '}
                          / {run.total_olts} OLTs
                          {run.skipped_olts > 0 && (
                            <span className="text-slate-400 ml-1.5">({run.skipped_olts} skipped)</span>
                          )}
                          {run.failed_olts > 0 && (
                            <span className="text-red-500 font-semibold ml-1.5">({run.failed_olts} failed)</span>
                          )}
                        </div>
                        {run.error_summary && (
                          <p
                            className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 max-w-md truncate"
                            title={run.error_summary}
                          >
                            {run.error_summary}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs tabular-nums">
                        <strong>{run.total_onus}</strong>{' '}
                        <span className="text-slate-400">({run.online_onus} online)</span>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs tabular-nums">
                        {(run.duration_ms / 1000).toFixed(2)}s
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatRunTimestamp(run.started_at)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={8} className="px-6 py-10 text-center text-slate-400 text-sm">
                      No OLT sync runs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {sortedHistory.length > 0 ? (
              sortedHistory.map((run) => (
                <div key={run.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">#{run.id}</span>
                      <span className="capitalize px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {run.trigger_type}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                        run.status === 'completed'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                      }`}
                    >
                      <span className="capitalize">{run.status}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300 tabular-nums">
                    <span>
                      OLTs: <strong>{run.synced_olts}/{run.total_olts}</strong>
                    </span>
                    <span>
                      ONUs: <strong>{run.total_onus}</strong> ({run.online_onus} online)
                    </span>
                    <span>
                      Duration: <strong className="font-mono">{(run.duration_ms / 1000).toFixed(2)}s</strong>
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {formatRunTimestamp(run.started_at)}
                  </div>
                  {run.error_summary && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-snug">
                      {run.error_summary}
                    </p>
                  )}
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-sm text-slate-400">No OLT sync runs recorded yet.</div>
            )}
          </div>


          {/* Main MikroTik SSTP VPN Hub Card (SaaS Super Admin Only) */}
          <form
            onSubmit={handleSaveVpnHub}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Main MikroTik VPN Hub (SSTP Concentrator)</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Connects your Main MikroTik gateway via LAN API to auto-provision static SSTP tunnels for NAT/no-Real-IP ISP routers
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    vpnHubEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${vpnHubEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  {vpnHubEnabled ? `Active · ${vpnPublicDomain}:${vpnSstpPort}` : 'VPN Hub Disabled'}
                </span>
              </div>
            </div>

            {/* Enable Toggle */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Enable SSTP VPN Tunnel Provisioning for ISP Routers
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Allows tenants without a Real IP to choose &quot;Behind NAT (SSTP VPN)&quot; and receive an isolated static tunnel IP
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  aria-label="Enable SSTP VPN Hub"
                  checked={vpnHubEnabled}
                  onChange={(e) => setVpnHubEnabled(e.target.checked)}
                  disabled={isLoadingVpnHub}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600" />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Main MikroTik Host / IP *
                </label>
                <input
                  type="text"
                  value={hubHost}
                  onChange={(e) => setHubHost(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. 192.168.88.1 or Real IP"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Mode &amp; Port
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={hubApiType}
                    onChange={(e) => {
                      const next = e.target.value as 'api' | 'api-ssl' | 'rest';
                      setHubApiType(next);
                      setHubPort(next === 'rest' ? '80' : next === 'api-ssl' ? '8729' : '8728');
                    }}
                    className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value="api">API</option>
                    <option value="api-ssl">API-SSL</option>
                    <option value="rest">REST (v7)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={hubPort}
                    onChange={(e) => setHubPort(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Username *
                </label>
                <input
                  type="text"
                  value={hubUsername}
                  onChange={(e) => setHubUsername(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. mugdho-api"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hub API Password {hubHasPassword ? '(Saved — leave blank to keep)' : '*'}
                </label>
                <input
                  type="password"
                  value={hubPassword}
                  onChange={(e) => setHubPassword(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder={hubHasPassword ? '••••••••' : 'Enter Hub password'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Public VPN Domain (DDNS / CNAME)
                </label>
                <input
                  type="text"
                  value={vpnPublicDomain}
                  onChange={(e) => setVpnPublicDomain(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="vpn.mugdho.net"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Point Cloudflare CNAME (DNS Only) to MikroTik Cloud DDNS so Real IP changes auto-heal.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  SSTP Server Port (Non-443)
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={vpnSstpPort}
                  onChange={(e) => setVpnSstpPort(e.target.value)}
                  disabled={isLoadingVpnHub}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
                <p className="text-[11px] text-slate-400 mt-1">Default 8443 avoids web HTTPS (443) conflict.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  VPN Gateway IP &amp; Pool CIDR
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={vpnGatewayIp}
                    onChange={(e) => setVpnGatewayIp(e.target.value)}
                    placeholder="10.99.0.1"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={vpnSubnetCidr}
                    onChange={(e) => setVpnSubnetCidr(e.target.value)}
                    placeholder="10.99.0.0/16"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Mugdho Server LAN / Tunnel IP (Optional)
                </label>
                <input
                  type="text"
                  value={serverLanIp}
                  onChange={(e) => setServerLanIp(e.target.value)}
                  disabled={isLoadingVpnHub}
                  placeholder="e.g. 192.168.88.10 or 10.99.0.254"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                <p className="text-[11px] text-slate-400 mt-1">Server LAN IP or Tunnel IP for NAT &amp; Syslog forwarding.</p>
              </div>
            </div>

            {hubTestResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  hubTestResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {hubTestResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span>{hubTestResult.message}</span>
                </div>
                {hubTestResult.success && hubTestResult.data && (
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                    <span>
                      SSTP: {hubTestResult.data.sstpEnabled ? `ON (:${hubTestResult.data.sstpPort})` : 'OFF'}
                    </span>
                    <span>Active Tunnels: {hubTestResult.data.activeTunnels ?? 0}</span>
                    {hubTestResult.data.cloudDnsName && (
                      <span>DDNS: {hubTestResult.data.cloudDnsName}</span>
                    )}
                  </div>
                )}
              </div>
            )}

            {hubSetupSteps.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Auto-Setup Execution Summary
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {hubSetupSteps.map((step) => (
                    <div
                      key={step.key}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border ${
                        step.ok
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {step.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold">{step.label}</div>
                        {step.detail && (
                          <div className="text-[11px] opacity-80 font-mono break-all">
                            {step.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTestVpnHub}
                  disabled={isTestingVpnHub || isAutoSettingUpHub || !hubHost || !hubUsername}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-50"
                >
                  {isTestingVpnHub ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                  <span>{isTestingVpnHub ? 'Testing Hub...' : 'Test Hub Connection'}</span>
                </button>

                {!(hubTestResult?.success && hubTestResult?.data?.isFullyConfigured) ? (
                  <button
                    type="button"
                    onClick={handleAutoSetupVpnHub}
                    disabled={isAutoSettingUpHub || isTestingVpnHub || !hubHost || !hubUsername}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors disabled:opacity-50"
                    title="Saves settings and pushes DDNS, SSTP Certificates, PPP Profile, SSTP Server, Firewall Isolation, NAT rules, and all ISP VPN Secrets to Main MikroTik via API"
                  >
                    {isAutoSettingUpHub ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    <span>{isAutoSettingUpHub ? 'Configuring Hub...' : 'Auto-Setup Main MikroTik'}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Hub Auto-Configured</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setShowHubScript((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  <Terminal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{showHubScript ? 'Hide Main MikroTik Script' : 'Main MikroTik Setup Script'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={isSavingVpnHub || isLoadingVpnHub}
                className="inline-flex items-center justify-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {isSavingVpnHub ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{isSavingVpnHub ? 'Saving...' : 'Save VPN Hub Config'}</span>
              </button>
            </div>

            {showHubScript && hubSetupScript && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Paste into your Main MikroTik Terminal (RouterOS v7 Stable — configures SSTP :{vpnSstpPort}, DDNS, Tenant Isolation &amp; Anti-Conflict NAT)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(hubSetupScript, 'hub_script')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                  >
                    {copiedKey === 'hub_script' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'hub_script' ? 'Copied' : 'Copy Script'}</span>
                  </button>
                </div>
                <pre className="p-4 bg-slate-950 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto border border-slate-800 select-all leading-relaxed max-h-80 overflow-y-auto">
                  {hubSetupScript}
                </pre>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
};

export default SaaSSettingsPage;
