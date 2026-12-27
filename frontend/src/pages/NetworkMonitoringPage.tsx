import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  RefreshCw,
  Router,
  Cpu,
  Network,
  Wifi,
  Shield,
  Server,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  Search,
  Plus,
  Trash2,
  Clock,
  Pause,
  Play,
  ArrowUpRight,
  X,
  Users,
  UserX,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { networkService } from '@/services/network.service';
import { importService, MikrotikPreviewUser } from '@/services/import.service';
import { NetworkDevice } from '@/types/network.types';
import { useToastContext } from '@/contexts/ToastContext';

type DeviceCategoryFilter = 'all' | 'router' | 'olt' | 'switch' | 'other';
type StatusFilter = 'all' | 'online' | 'offline';

function getNormalizedCategory(device: NetworkDevice): 'router' | 'olt' | 'switch' | 'other' {
  const dt = (device.deviceType || '').toLowerCase();
  const vendor = (device.vendor || '').toLowerCase();
  if (dt === 'olt' || vendor === 'olt') return 'olt';
  if (dt === 'switch') return 'switch';
  if (dt === 'router' || vendor === 'mikrotik') return 'router';
  return 'other';
}

function getEffectivePingStatus(device: NetworkDevice): 'online' | 'offline' | 'auth_failed' {
  if (device.pingStatus === 'online') return 'online';
  if (device.pingStatus === 'auth_failed' || (device.status as string) === 'auth_failed') return 'auth_failed';
  if (device.pingStatus === 'offline') return 'offline';
  return device.status === 'active' ? 'online' : 'offline';
}

function getDeviceTypeLabel(device: NetworkDevice): string {
  const cat = getNormalizedCategory(device);
  if (cat === 'olt') {
    const v = (device.vendor || '').toUpperCase();
    return v && v !== 'OLT' ? `OLT • ${v}` : 'OLT';
  }
  if (cat === 'router') return 'MikroTik';
  if (cat === 'switch') {
    const v = (device.vendor || '').toUpperCase();
    return v && v !== 'OTHER' ? `Switch • ${v}` : 'Switch';
  }
  const dt = (device.deviceType || 'other').replace('_', ' ');
  return dt.charAt(0).toUpperCase() + dt.slice(1);
}

function DeviceCategoryIcon({ device, className }: { device: NetworkDevice; className?: string }) {
  const dt = (device.deviceType || '').toLowerCase();
  const cat = getNormalizedCategory(device);
  if (cat === 'olt') return <Cpu className={className} />;
  if (cat === 'router') return <Router className={className} />;
  if (cat === 'switch') return <Network className={className} />;
  if (dt === 'access_point') return <Wifi className={className} />;
  if (dt === 'firewall') return <Shield className={className} />;
  return <Server className={className} />;
}

function formatOfflineDuration(offlineSince?: string | null, nowMs: number = Date.now()): string | null {
  if (!offlineSince) return null;
  const startedMs = Date.parse(offlineSince);
  if (!Number.isFinite(startedMs)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  if (diffSec < 1) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const totalMin = Math.floor(diffSec / 60);
  if (totalMin < 60) return `${totalMin}m ago`;
  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) return remMin > 0 ? `${totalHours}h ${remMin}m ago` : `${totalHours}h ago`;
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h ago` : `${days}d ago`;
}

export default function NetworkMonitoringPage() {
  const navigate = useNavigate();
  const toast = useToastContext();

  const [devices, setDevices] = useState<NetworkDevice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isPolling, setIsPolling] = useState(false);
  const [pingingIds, setPingingIds] = useState<Record<string, boolean>>({});
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const [categoryFilter, setCategoryFilter] = useState<DeviceCategoryFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // MikroTik Router vs Software User Audit State
  const [auditCheckingIds, setAuditCheckingIds] = useState<Record<string, boolean>>({});
  const [auditSummaries, setAuditSummaries] = useState<
    Record<string, { routerTotal: number; inSoftware: number; missingCount: number }>
  >({});
  const [auditModal, setAuditModal] = useState<{
    deviceName: string;
    deviceId: string;
    routerIp: string;
    routerTotal: number;
    inSoftware: number;
    missingCount: number;
    missingUsers: MikrotikPreviewUser[];
    tamperedCount: number;
    tamperedUsers: Array<{
      customer_id: number;
      customer_code: string | null;
      full_name: string | null;
      phone: string | null;
      username: string;
      found_profile: string;
      expected_state: string;
      expires_at: string | null;
    }>;
  } | null>(null);
  const [auditTab, setAuditTab] = useState<'missing' | 'tampered'>('missing');
  const [isReLocking, setIsReLocking] = useState(false);
  const [isResolvingAllAlerts, setIsResolvingAllAlerts] = useState(false);
  const [isTamperModalOpen, setIsTamperModalOpen] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [tamperAlerts, setTamperAlerts] = useState<
    Array<{
      id: number;
      customer_id: number;
      customer_code: string | null;
      customer_name: string | null;
      phone: string | null;
      pppoe_username: string;
      router_name: string | null;
      expected_state: string;
      found_profile: string | null;
      action_taken: string;
      detected_count: number;
      first_detected_at: string;
      last_detected_at: string;
    }>
  >([]);

  // Quick Add Switch / Network Device Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newDevice, setNewDevice] = useState({
    deviceName: '',
    deviceType: 'switch' as NetworkDevice['deviceType'],
    vendor: 'cisco',
    managementIp: '',
    managementPort: '80',
  });

  const pollTimeoutRef = useRef<number | null>(null);

  const runLivePingPoll = useCallback(async (silent = true) => {
    if (!silent) setIsPolling(true);
    try {
      const res = await networkService.getPingStatuses();
      const list = res.data || [];
      const pingMap = new Map(list.map((item) => [String(item.deviceId), item]));

      setDevices((prev) =>
        prev.map((d) => {
          const id = String(d.networkDeviceId || (d as any).deviceId || (d as any).id);
          const ping = pingMap.get(id);
          if (!ping) return d;
          return {
            ...d,
            pingStatus: ping.pingStatus,
            latencyMs: ping.latencyMs,
            lastCheckedAt: ping.lastCheckedAt,
            offlineSince:
              ping.pingStatus === 'online'
                ? null
                : (ping.offlineSince ?? d.offlineSince ?? ping.lastCheckedAt ?? null),
          };
        }),
      );
      setLastUpdatedAt(new Date().toLocaleTimeString());
    } catch (err) {
      if (!silent) {
        toast.error('Failed to check live device status');
      }
    } finally {
      if (!silent) setIsPolling(false);
    }
  }, [toast]);

  const loadDevices = useCallback(async (withPing = true) => {
    try {
      const res = await networkService.getNetworkDevices();
      setDevices(res.data || []);
      if (withPing && (res.data || []).length > 0) {
        await runLivePingPoll(false);
      } else {
        setLastUpdatedAt(new Date().toLocaleTimeString());
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to load network devices');
    } finally {
      setIsLoading(false);
    }
  }, [runLivePingPoll, toast]);

  const loadTamperAlerts = useCallback(async () => {
    try {
      const res = await networkService.getTamperAlerts();
      if (res?.success && Array.isArray(res.data)) {
        setTamperAlerts(res.data);
      }
    } catch {
      // Ignore if endpoint unavailable
    }
  }, []);

  useEffect(() => {
    loadDevices(true);
    loadTamperAlerts();
  }, [loadDevices, loadTamperAlerts]);

  useEffect(() => {
    if (!autoRefresh) {
      if (pollTimeoutRef.current) window.clearInterval(pollTimeoutRef.current);
      return;
    }
    pollTimeoutRef.current = window.setInterval(() => {
      runLivePingPoll(true);
    }, 10000);

    return () => {
      if (pollTimeoutRef.current) window.clearInterval(pollTimeoutRef.current);
    };
  }, [autoRefresh, runLivePingPoll]);

  const hasOfflineDevice = useMemo(
    () => devices.some((d) => getEffectivePingStatus(d) !== 'online'),
    [devices],
  );

  useEffect(() => {
    if (!hasOfflineDevice) return;
    setNowTick(Date.now());
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 5000);
    return () => window.clearInterval(timer);
  }, [hasOfflineDevice]);

  const handlePingSingle = async (device: NetworkDevice) => {
    const id = String(device.networkDeviceId);
    setPingingIds((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await networkService.pingNow(id);
      const nextStatus = res.data?.status ?? 'offline';
      const nextLatency = res.data?.latencyMs ?? null;

      setDevices((prev) =>
        prev.map((d) =>
          String(d.networkDeviceId) === id
            ? {
                ...d,
                pingStatus: nextStatus,
                latencyMs: nextLatency,
                lastCheckedAt: new Date().toISOString(),
                status: nextStatus === 'online' ? 'active' : 'offline',
                offlineSince:
                  nextStatus === 'online'
                    ? null
                    : (res.data?.offlineSince ?? d.offlineSince ?? new Date().toISOString()),
              }
            : d,
        ),
      );

      if (nextStatus === 'online') {
        toast.success(`${device.deviceName} is Online (${nextLatency ?? 0} ms)`);
      } else {
        toast.error(`${device.deviceName} is Offline`);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || `Failed to ping ${device.deviceName}`);
    } finally {
      setPingingIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDevice.deviceName.trim() || !newDevice.managementIp.trim()) {
      toast.error('Device name and IP address are required');
      return;
    }
    setIsSubmitting(true);
    try {
      const codeRes = await networkService.getNextDeviceCode();
      await networkService.createNetworkDevice({
        deviceCode: codeRes.deviceCode,
        deviceName: newDevice.deviceName.trim(),
        deviceType: newDevice.deviceType,
        vendor: newDevice.vendor.trim() || 'other',
        managementIp: newDevice.managementIp.trim(),
        managementPort: parseInt(newDevice.managementPort, 10) || 80,
      });
      toast.success(`${newDevice.deviceName} added to monitoring`);
      setIsAddModalOpen(false);
      setNewDevice({
        deviceName: '',
        deviceType: 'switch',
        vendor: 'cisco',
        managementIp: '',
        managementPort: '80',
      });
      await loadDevices(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to add device');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAuditRouterUsers = async (device: NetworkDevice) => {
    const targetId = String(device.networkDeviceId || (device as any).deviceId || (device as any).id || '');
    if (!targetId) return;

    setAuditCheckingIds((prev) => ({ ...prev, [targetId]: true }));
    try {
      const res = await importService.getMikrotikPreview({
        deviceId: targetId,
        hideExisting: true,
      });
      const rawUsers = Array.isArray(res.data) ? res.data : [];
      const missingList = rawUsers.filter((u) => !u.exists_in_db);
      const tamperedList = Array.isArray(res.tampered_users) ? res.tampered_users : [];
      const inSoftware = Number(res.existing_count ?? 0);
      const missingCount = Number(res.new_count ?? missingList.length);
      const tamperedCount = Number(res.tampered_count ?? tamperedList.length);
      const routerTotal = inSoftware + missingCount;

      setAuditSummaries((prev) => ({
        ...prev,
        [targetId]: { routerTotal, inSoftware, missingCount },
      }));
      setAuditSearch('');
      setAuditTab(tamperedCount > 0 && missingCount === 0 ? 'tampered' : 'missing');
      setAuditModal({
        deviceName: device.deviceName,
        deviceId: targetId,
        routerIp: res.router?.ip || device.managementIp || '',
        routerTotal,
        inSoftware,
        missingCount,
        missingUsers: missingList,
        tamperedCount,
        tamperedUsers: tamperedList,
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || `Failed to audit users on ${device.deviceName}`);
    } finally {
      setAuditCheckingIds((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  const handleResolveTamperAlert = async (alertId: number) => {
    try {
      await networkService.resolveTamperAlert(alertId);
      setTamperAlerts((prev) => prev.filter((a) => a.id !== alertId));
      toast.success('Tamper alert marked as resolved');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to resolve alert');
    }
  };

  const handleResolveAllTamperAlerts = async () => {
    if (tamperAlerts.length === 0) return;
    setIsResolvingAllAlerts(true);
    try {
      await networkService.resolveAllTamperAlerts();
      setTamperAlerts([]);
      toast.success('All unauthorized reactivation alerts cleared');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to clear alerts');
    } finally {
      setIsResolvingAllAlerts(false);
    }
  };

  const handleReLockTampered = async (deviceId: string) => {
    setIsReLocking(true);
    try {
      const res = await importService.reLockTamperedUsers(deviceId);
      toast.success(res.message || 'Expired users re-locked on router');
      setAuditModal((prev) => (prev ? { ...prev, tamperedCount: 0, tamperedUsers: [] } : null));
      loadTamperAlerts();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to re-lock expired users');
    } finally {
      setIsReLocking(false);
    }
  };

  const handleDeleteDevice = async (device: NetworkDevice) => {
    try {
      await networkService.deleteNetworkDevice(device.networkDeviceId);
      toast.success(`${device.deviceName} removed`);
      setDevices((prev) => prev.filter((d) => d.networkDeviceId !== device.networkDeviceId));
      loadTamperAlerts();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to remove device');
    }
  };

  const stats = useMemo(() => {
    let online = 0;
    let offline = 0;
    devices.forEach((d) => {
      const st = getEffectivePingStatus(d);
      if (st === 'online') online += 1;
      else offline += 1;
    });
    return { total: devices.length, online, offline };
  }, [devices]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices
      .filter((d) => {
        if (categoryFilter !== 'all' && getNormalizedCategory(d) !== categoryFilter) {
          return false;
        }
        const st = getEffectivePingStatus(d);
        if (statusFilter === 'online' && st !== 'online') return false;
        if (statusFilter === 'offline' && st === 'online') return false;

        if (q) {
          const hay = `${d.deviceName} ${d.deviceCode} ${d.managementIp || ''} ${d.vendor || ''} ${d.deviceType || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Show offline devices first so outages stand out immediately
        const stA = getEffectivePingStatus(a) === 'online' ? 1 : 0;
        const stB = getEffectivePingStatus(b) === 'online' ? 1 : 0;
        if (stA !== stB) return stA - stB;
        return a.deviceName.localeCompare(b.deviceName);
      });
  }, [devices, categoryFilter, statusFilter, searchQuery]);

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Device Health Monitoring"
        subtitle="Real-time online and offline status of all MikroTik routers, OLTs, switches, and network nodes"
        badge={`${stats.total} Devices`}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                autoRefresh
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
              title={autoRefresh ? 'Auto-checking every 10s' : 'Auto-check paused'}
            >
              {autoRefresh ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{autoRefresh ? 'Live (10s)' : 'Paused'}</span>
            </button>

            <button
              type="button"
              onClick={() => runLivePingPoll(false)}
              disabled={isPolling || isLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isPolling ? 'animate-spin' : ''}`} />
              <span>Check All Now</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Add Switch / Device</span>
            </button>
          </div>
        }
      />

      {/* Summary Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left rounded-2xl p-4 sm:p-5 border transition-all shadow-sm ${
            statusFilter === 'all'
              ? 'bg-white dark:bg-slate-900 border-blue-500 ring-2 ring-blue-500/15'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Monitored Devices</span>
            <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{stats.total}</span>
            {lastUpdatedAt && (
              <span className="text-[11px] text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3" /> {lastUpdatedAt}
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('online')}
          className={`text-left rounded-2xl p-4 sm:p-5 border transition-all shadow-sm ${
            statusFilter === 'online'
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/15'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Online Devices</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.online}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">Reachable & healthy</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('offline')}
          className={`text-left rounded-2xl p-4 sm:p-5 border transition-all shadow-sm ${
            statusFilter === 'offline'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-500 ring-2 ring-red-500/20'
              : stats.offline > 0
                ? 'bg-red-50/70 dark:bg-red-950/25 border-red-300 dark:border-red-800/80 hover:border-red-400'
                : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-semibold ${stats.offline > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
              Offline / Unreachable
            </span>
            <WifiOff className={`w-4 h-4 ${stats.offline > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}`} />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`text-2xl font-bold ${stats.offline > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>
              {stats.offline}
            </span>
            <span className={`text-xs ${stats.offline > 0 ? 'text-red-600 dark:text-red-400 font-medium' : 'text-slate-500 dark:text-slate-400'}`}>
              {stats.offline > 0 ? 'Attention required' : 'All devices online'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setIsTamperModalOpen(true)}
          className={`text-left rounded-2xl p-4 sm:p-5 border transition-all shadow-sm ${
            tamperAlerts.length > 0
              ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800/80 hover:border-rose-500'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-semibold ${tamperAlerts.length > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
              Unauthorized Reactivation
            </span>
            <AlertTriangle className={`w-4 h-4 ${tamperAlerts.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`text-2xl font-bold tabular-nums ${tamperAlerts.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
              {tamperAlerts.length}
            </span>
            <span className={`text-xs ${tamperAlerts.length > 0 ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-slate-500 dark:text-slate-400'}`}>
              {tamperAlerts.length > 0 ? 'Click to view users' : 'No tamper detected'}
            </span>
          </div>
        </button>
      </div>

      {/* Filters & Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'all', label: 'All Types' },
              { key: 'router', label: 'MikroTik' },
              { key: 'olt', label: 'OLT' },
              { key: 'switch', label: 'Switch' },
              { key: 'other', label: 'Other' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCategoryFilter(tab.key)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                categoryFilter === tab.key
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, IP, vendor..."
            className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
          />
        </div>
      </div>

      {/* Devices Grid */}
      {isLoading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-16 flex flex-col items-center justify-center gap-3 shadow-sm">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Checking live status of all devices...</p>
        </div>
      ) : filteredDevices.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-14 text-center shadow-sm space-y-2">
          <Server className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">No Devices Found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Add MikroTik routers, OLTs, or network switches to monitor their real-time status here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredDevices.map((device) => {
            const effectiveStatus = getEffectivePingStatus(device);
            const isOnline = effectiveStatus === 'online';
            const isAuthFailed = effectiveStatus === 'auth_failed';
            const isOffline = !isOnline;
            const cat = getNormalizedCategory(device);
            const targetDeviceId = String(device.networkDeviceId || (device as any).deviceId || (device as any).id || '');
            const isSinglePinging = Boolean(pingingIds[targetDeviceId]);
            const offlineSinceIso = isOffline
              ? (device.offlineSince || (device.status === 'offline' ? device.lastSyncAt : null) || null)
              : null;
            const offlineAgoText = isOffline ? formatOfflineDuration(offlineSinceIso, nowTick) : null;

            return (
              <div
                key={device.networkDeviceId}
                className={`rounded-2xl p-5 transition-all flex flex-col justify-between gap-4 shadow-sm ${
                  isOffline
                    ? 'bg-red-50/90 dark:bg-red-950/35 border-2 border-red-400 dark:border-red-600/80 shadow-red-500/10'
                    : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Card Top: Icon + Name + Clear Status Pill */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
                          isOffline
                            ? 'bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/60'
                        }`}
                      >
                        <DeviceCategoryIcon device={device} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3
                          className={`text-sm font-bold truncate ${
                            isOffline ? 'text-red-950 dark:text-red-100' : 'text-slate-900 dark:text-slate-100'
                          }`}
                          title={device.deviceName}
                        >
                          {device.deviceName}
                        </h3>
                        <p
                          className={`text-xs font-medium truncate ${
                            isOffline ? 'text-red-700/80 dark:text-red-300/80' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {getDeviceTypeLabel(device)} • #{device.deviceCode}
                        </p>
                      </div>
                    </div>

                    {isOffline ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-600 text-white shrink-0 shadow-sm">
                        {isAuthFailed ? <AlertTriangle className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                        <span>{isAuthFailed ? 'AUTH FAIL' : 'OFFLINE'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>ONLINE</span>
                      </span>
                    )}
                  </div>

                  {/* Device Details Box */}
                  <div
                    className={`rounded-xl p-3 text-xs space-y-1.5 border ${
                      isOffline
                        ? 'bg-white/75 dark:bg-red-950/50 border-red-200/80 dark:border-red-900/60'
                        : 'bg-slate-50 dark:bg-slate-950/60 border-slate-100 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">IP Address</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {device.managementIp || 'Not set'}
                        {device.managementPort ? `:${device.managementPort}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Ping / Latency</span>
                      {isOnline ? (
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {device.latencyMs != null ? `${device.latencyMs} ms` : 'Reachable'}
                        </span>
                      ) : (
                        <span className="font-bold text-red-600 dark:text-red-400">
                          {isAuthFailed ? 'Auth failed' : 'Device Offline'}
                        </span>
                      )}
                    </div>
                    {isOffline && offlineAgoText && (
                      <div
                        className="flex items-center justify-between gap-2 pt-1 border-t border-red-200/70 dark:border-red-900/50"
                        title={offlineSinceIso ? `Offline since ${new Date(offlineSinceIso).toLocaleString()}` : undefined}
                      >
                        <span className="text-red-700/80 dark:text-red-300/80 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>Offline Duration</span>
                        </span>
                        <span className="font-bold text-red-700 dark:text-red-300">
                          Offline {offlineAgoText}
                        </span>
                      </div>
                    )}
                    {cat === 'router' && (auditSummaries[targetDeviceId] || device.userAudit) && (() => {
                      const summary = auditSummaries[targetDeviceId] || device.userAudit!;
                      return (
                        <div
                          onClick={() => handleAuditRouterUsers(device)}
                          className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 cursor-pointer hover:opacity-80"
                          title="Click to view missing users"
                        >
                          <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                            <Users className="w-3 h-3 shrink-0" />
                            <span>Router / Software</span>
                          </span>
                          <span className="font-semibold tabular-nums">
                            <span className="text-slate-800 dark:text-slate-200">{summary.routerTotal}</span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-blue-600 dark:text-blue-400">{summary.inSoftware}</span>
                            {summary.missingCount > 0 ? (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                {summary.missingCount} Missing
                              </span>
                            ) : (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                Synced
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div
                  className={`flex items-center justify-between gap-2 pt-2 border-t ${
                    isOffline ? 'border-red-200/80 dark:border-red-900/60' : 'border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handlePingSingle(device)}
                    disabled={isSinglePinging}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                      isOffline
                        ? 'border-red-300 dark:border-red-700 bg-white dark:bg-red-950 text-red-700 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/60'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSinglePinging ? 'animate-spin' : ''}`} />
                    <span>{isSinglePinging ? 'Checking...' : 'Ping Now'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {cat === 'olt' && targetDeviceId && (
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/network/olt/${targetDeviceId}`)}
                        title={`Open ${device.deviceName} ONUs & details`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                      >
                        <span>View OLT</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {cat === 'router' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAuditRouterUsers(device)}
                          disabled={Boolean(auditCheckingIds[targetDeviceId]) || isOffline}
                          title={isOffline ? 'Router must be online to check users' : 'Check router users missing in software'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors disabled:opacity-50"
                        >
                          {auditCheckingIds[targetDeviceId] ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UserX className="w-3.5 h-3.5" />
                          )}
                          <span>{auditCheckingIds[targetDeviceId] ? 'Checking...' : 'Missing Users'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/dashboard/network/mikrotik')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                        >
                          <span>Manage</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {(cat === 'switch' || cat === 'other') && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDevice(device)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                        title="Remove device"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Unauthorized Reactivation Modal */}
      {isTamperModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="border-b border-slate-100 dark:border-slate-800 p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Unauthorized Reactivation ({tamperAlerts.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Expired customers found active on a paid MikroTik profile or enabled secret
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTamperModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex-1 overflow-y-auto space-y-2.5">
              {tamperAlerts.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    No unauthorized reactivations detected
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All expired customers on your routers are properly locked.
                  </p>
                </div>
              ) : (
                tamperAlerts.map((a) => (
                  <div
                    key={a.id}
                    className="bg-slate-50/80 dark:bg-slate-950/60 border border-rose-200/80 dark:border-rose-900/60 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                        <span>{a.customer_name || a.pppoe_username}</span>
                        {a.customer_code && (
                          <span className="font-mono text-[10px] text-slate-500">#{a.customer_code}</span>
                        )}
                        <span className="font-mono text-rose-600 dark:text-rose-400">({a.pppoe_username})</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        Router: <span className="font-semibold">{a.router_name || 'Router'}</span> · Found:{' '}
                        <span className="font-mono text-rose-600 dark:text-rose-400 font-semibold">{a.found_profile || 'active'}</span> → Expected:{' '}
                        <span className="font-mono">{a.expected_state}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Detected {a.detected_count}x · Last: {a.last_detected_at} · Status:{' '}
                        {a.action_taken === 're_locked' ? 'Auto Re-Locked' : 'Detected'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsTamperModalOpen(false);
                          navigate(`/dashboard/customers/view/${a.customer_id}`);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveTamperAlert(a.id)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                      >
                        Resolve
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-2">
              {tamperAlerts.length > 0 ? (
                <button
                  type="button"
                  onClick={handleResolveAllTamperAlerts}
                  disabled={isResolvingAllAlerts}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors disabled:opacity-50"
                >
                  {isResolvingAllAlerts ? 'Clearing...' : `Resolve All (${tamperAlerts.length})`}
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setIsTamperModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsynced MikroTik Users Audit Modal */}
      {auditModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="border-b border-slate-100 dark:border-slate-800 p-5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 truncate">
                  <UserX className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="truncate">Router Users Not in Software — {auditModal.deviceName}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  {auditModal.routerIp}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3">
                <p className="text-[11px] font-semibold text-slate-500">Total on Router</p>
                <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {auditModal.routerTotal}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3">
                <p className="text-[11px] font-semibold text-slate-500">In Software</p>
                <p className="text-lg font-bold text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                  {auditModal.inSoftware}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Not in Software</p>
                <p className="text-lg font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                  {auditModal.missingCount}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/60 rounded-xl p-3">
                <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">Expired But Active</p>
                <p className="text-lg font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                  {auditModal.tamperedCount}
                </p>
              </div>
            </div>

            {/* Tabs */}
            <div className="px-4 pt-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAuditTab('missing')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors ${
                  auditTab === 'missing'
                    ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Missing in Software ({auditModal.missingCount})
              </button>
              <button
                type="button"
                onClick={() => setAuditTab('tampered')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                  auditTab === 'tampered'
                    ? 'border-rose-600 text-rose-600 dark:text-rose-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span>Expired But Active</span>
                {auditModal.tamperedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px]">
                    {auditModal.tamperedCount}
                  </span>
                )}
              </button>
            </div>

            {/* Tab Content */}
            <div className="p-4 flex-1 overflow-y-auto space-y-3">
              {auditTab === 'tampered' ? (
                auditModal.tamperedUsers.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      No expired customers running on active profiles!
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      All expired accounts on {auditModal.deviceName} are properly locked.
                    </p>
                  </div>
                ) : (
                  <div className="border border-rose-200 dark:border-rose-900/60 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-900/60 text-[11px] font-semibold uppercase text-rose-700 dark:text-rose-300">
                        <tr>
                          <th className="px-3.5 py-2.5">#</th>
                          <th className="px-3.5 py-2.5">Customer</th>
                          <th className="px-3.5 py-2.5">PPPoE Username</th>
                          <th className="px-3.5 py-2.5">Found Profile</th>
                          <th className="px-3.5 py-2.5">Expected</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {auditModal.tamperedUsers.map((t, idx) => (
                          <tr key={t.customer_id} className="hover:bg-rose-50/40 dark:hover:bg-rose-950/20">
                            <td className="px-3.5 py-2.5 text-slate-400">{idx + 1}</td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                              {t.full_name || '—'}{' '}
                              <span className="text-[10px] font-mono text-slate-400">#{t.customer_code}</span>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono font-bold text-rose-600 dark:text-rose-400">
                              {t.username}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono font-semibold text-rose-700 dark:text-rose-300">
                              {t.found_profile}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-slate-500">
                              {t.expected_state}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : auditModal.missingUsers.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    All router users are synced in software!
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No untracked PPPoE accounts found on {auditModal.deviceName}.
                  </p>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter missing username, profile, or comment..."
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-3.5 py-2.5">#</th>
                          <th className="px-3.5 py-2.5">PPPoE Username</th>
                          <th className="px-3.5 py-2.5">Profile</th>
                          <th className="px-3.5 py-2.5">Router Status</th>
                          <th className="px-3.5 py-2.5">Comment / Info</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {auditModal.missingUsers
                          .filter((u) => {
                            if (!auditSearch.trim()) return true;
                            const q = auditSearch.toLowerCase().trim();
                            return (
                              (u.username || '').toLowerCase().includes(q) ||
                              (u.profile || '').toLowerCase().includes(q) ||
                              (u.comment || '').toLowerCase().includes(q)
                            );
                          })
                          .map((u, idx) => (
                            <tr key={u.username} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="px-3.5 py-2.5 text-slate-400">{idx + 1}</td>
                              <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                                {u.username}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                                {u.profile || 'default'}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    u.disabled
                                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                                      : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {u.disabled ? 'Disabled' : 'Enabled'}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-500 dark:text-slate-400 truncate max-w-[220px]" title={u.comment || ''}>
                                {u.comment || '—'}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAuditModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
              >
                Close
              </button>
              {auditTab === 'tampered' && auditModal.tamperedUsers.length > 0 && (
                <button
                  type="button"
                  disabled={isReLocking}
                  onClick={() => handleReLockTampered(auditModal.deviceId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{isReLocking ? 'Re-Locking...' : 'Re-Lock All on Router'}</span>
                </button>
              )}
              {auditTab === 'missing' && auditModal.missingUsers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAuditModal(null);
                    navigate('/dashboard/settings/import');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
                >
                  <span>Import Missing Users</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Switch / Network Device Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl">
            <div className="border-b border-slate-100 dark:border-slate-800 p-5 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Network className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Add Network Device
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Add a managed Switch, Access Point, or Firewall to monitor live status
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddDevice} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Device Type
                </label>
                <select
                  value={newDevice.deviceType}
                  onChange={(e) => setNewDevice({ ...newDevice, deviceType: e.target.value as NetworkDevice['deviceType'] })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                >
                  <option value="switch">Managed Switch</option>
                  <option value="access_point">Access Point / Radio</option>
                  <option value="firewall">Firewall / Gateway</option>
                  <option value="other">Other Device</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Device Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Core Switch Floor-1"
                  value={newDevice.deviceName}
                  onChange={(e) => setNewDevice({ ...newDevice, deviceName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Management IP
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="192.168.10.2"
                    value={newDevice.managementIp}
                    onChange={(e) => setNewDevice({ ...newDevice, managementIp: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Port
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={newDevice.managementPort}
                    onChange={(e) => setNewDevice({ ...newDevice, managementPort: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Vendor / Brand
                </label>
                <input
                  type="text"
                  placeholder="cisco, mikrotik, tp-link, bdcom..."
                  value={newDevice.vendor}
                  onChange={(e) => setNewDevice({ ...newDevice, vendor: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isSubmitting ? 'Saving...' : 'Add Device'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
