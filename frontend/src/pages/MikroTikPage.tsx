import { useState, useEffect, useRef, useMemo, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastContext } from '@/contexts/ToastContext';
import { networkService, WinboxAccessResponse } from '@/services/network.service';
import RemoteWinboxModal from '@/components/network/RemoteWinboxModal';
import { NetworkDevice, CreateNetworkDevicePayload, UpdateNetworkDevicePayload, MikroTikAction, ClientSyncProgress } from '@/types/network.types';
import { showDeleteConfirm, showSuccess, showError, showConfirm, showLoading, showProgressBar, closeAlert, escapeHtml, Swal } from '@/lib/swal';
import { ActionDropdown } from '@/components/ui/ActionDropdown';
import { usePingStatus } from '@/hooks/usePingStatus';
import { usePingStatusStore } from '@/stores/pingStatusStore';
import { PageHeader, SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';
import { Lock, Activity, Server, Cpu, RefreshCw, X, Users, Clock, AlertTriangle, CheckCircle2, Radio, Key, Building2, Eye, EyeOff, Zap, Shield, ShieldCheck, Terminal, Copy, Check, Search } from 'lucide-react';
import SyslogSetupModal from '@/components/network/SyslogSetupModal';
import { useAuthStore } from '@/stores/authStore';
import { useTenantStore } from '@/stores/tenantStore';
import { tenantsService } from '@/services/tenants.service';
import { Tenant } from '@/types/tenant.types';
import { useFeatureAvailability } from '@/hooks/useTenantSettings';

const getStatusBadgeClass = (status: NetworkDevice['status']): string => {
  const classes: Record<NetworkDevice['status'], string> = {
    active: 'bg-gradient-to-r from-emerald-400 to-green-500 text-white border-emerald-300 dark:from-emerald-500 dark:to-green-600 dark:border-emerald-400 shadow-sm',
    inactive: 'bg-gradient-to-r from-gray-400 to-slate-500 text-white border-gray-300 dark:from-gray-500 dark:to-slate-600 dark:border-gray-400 shadow-sm',
    maintenance: 'bg-gradient-to-r from-amber-400 to-yellow-500 text-white border-amber-300 dark:from-amber-500 dark:to-yellow-600 dark:border-amber-400 shadow-sm',
    offline: 'bg-gradient-to-r from-red-400 to-rose-500 text-white border-red-300 dark:from-red-500 dark:to-rose-600 dark:border-red-400 shadow-sm',
    decommissioned: 'bg-gradient-to-r from-slate-400 to-gray-500 text-white border-slate-300 dark:from-slate-500 dark:to-gray-600 dark:border-slate-400 shadow-sm',
  };
  return classes[status] || classes.inactive;
};

const getStatusLabel = (status: NetworkDevice['status']): string => {
  const labels: Record<NetworkDevice['status'], string> = {
    active: 'Active',
    inactive: 'Inactive',
    maintenance: 'Maintenance',
    offline: 'Offline',
    decommissioned: 'Decommissioned',
  };
  return labels[status] || status;
};

/**
 * Format RouterOS uptime strings (e.g. "14w5d14h52m10s") into compact D/H/M format (e.g. "103D 14H 52M").
 */
const formatRouterUptime = (raw?: string | null): string => {
  if (!raw || raw === '—') return '—';
  const str = String(raw).trim();
  const tokenRegex = /(\d+)\s*([ywdhms])/gi;
  let years = 0;
  let weeks = 0;
  let days = 0;
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  let matched = false;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(str)) !== null) {
    matched = true;
    const val = parseInt(match[1], 10) || 0;
    const unit = match[2].toLowerCase();
    if (unit === 'y') years += val;
    else if (unit === 'w') weeks += val;
    else if (unit === 'd') days += val;
    else if (unit === 'h') hours += val;
    else if (unit === 'm') minutes += val;
    else if (unit === 's') seconds += val;
  }

  if (!matched) return str;

  const totalDays = years * 365 + weeks * 7 + days;
  const parts: string[] = [];
  if (totalDays > 0) parts.push(`${totalDays}D`);
  if (hours > 0 || totalDays > 0) parts.push(`${hours}H`);
  if (minutes > 0 || hours > 0 || totalDays > 0) parts.push(`${minutes}M`);
  if (parts.length === 0) parts.push(`${seconds}S`);
  return parts.join(' ');
};

// Memoized Ping Status Component
const PingStatusIndicator = memo(({
  deviceId,
  fallbackStatus,
  fallbackLatency,
}: {
  deviceId: string;
  fallbackStatus?: string;
  fallbackLatency?: number | null;
}) => {
  const liveStatus = usePingStatusStore((state) => state.getPingStatus(deviceId));
  const effectiveStatus = liveStatus?.pingStatus || fallbackStatus || null;
  const effectiveLatency = liveStatus?.latencyMs !== undefined ? liveStatus.latencyMs : (fallbackLatency ?? null);

  if (effectiveStatus === 'online') {
    return (
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></div>
        <span className="text-sm text-slate-700 dark:text-slate-300 font-medium">
          {effectiveLatency !== null ? `${effectiveLatency}ms` : 'Online'}
        </span>
      </div>
    );
  }

  if (effectiveStatus === 'auth_failed') {
    return (
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-yellow-500"></div>
        <span className="text-sm text-yellow-600 dark:text-yellow-400 font-medium">Auth Failed</span>
      </div>
    );
  }

  if (effectiveStatus === 'offline') {
    return (
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-red-500"></div>
        <span className="text-sm text-red-600 dark:text-red-400 font-medium">Offline</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div className="w-2 h-2 rounded-full bg-gray-400"></div>
      <span className="text-sm text-slate-500 dark:text-slate-500">Checking…</span>
    </div>
  );
});

PingStatusIndicator.displayName = 'PingStatusIndicator';

const DeviceStatusBadge = memo(({
  deviceId,
  fallbackStatus,
}: {
  deviceId: string;
  fallbackStatus: NetworkDevice['status'];
}) => {
  const liveStatus = usePingStatusStore((state) => state.pingStatuses.get(String(deviceId)));
  const isManualState = fallbackStatus === 'maintenance' || fallbackStatus === 'decommissioned' || fallbackStatus === 'inactive';
  const resolvedStatus: NetworkDevice['status'] = !isManualState && liveStatus?.pingStatus
    ? (liveStatus.pingStatus === 'online' ? 'active' : 'offline')
    : fallbackStatus;

  return (
    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border ${getStatusBadgeClass(resolvedStatus)}`}>
      {getStatusLabel(resolvedStatus)}
    </span>
  );
});

DeviceStatusBadge.displayName = 'DeviceStatusBadge';

export default function MikroTikPage() {
  const navigate = useNavigate();
  const toast = useToastContext();
  const { user } = useAuthStore();
  const { selectedTenant, setSelectedTenant } = useTenantStore();
  const { isHotspotEnabled } = useFeatureAvailability();
  const isSaas = user?.user_type === 'saas' || user?.role_code === 'saas_admin' || (user as any)?.role === 'saas_admin';
  const [tenantsList, setTenantsList] = useState<Tenant[]>([]);
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>(() => {
    return selectedTenant?.tenantId || 'all';
  });
  const [devices, setDevices] = useState<NetworkDevice[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | NetworkDevice['status']>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showSyslogModal, setShowSyslogModal] = useState(false);
  const [syslogRouterId, setSyslogRouterId] = useState<string>('');
  const [editingDevice, setEditingDevice] = useState<NetworkDevice | null>(null);
  const [openPingMenuId, setOpenPingMenuId] = useState<string | null>(null);
  const pingMenuRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { setPingStatus } = usePingStatusStore();

  // SSTP VPN Tunnel Mode States
  const [vpnMeta, setVpnMeta] = useState<{ enabled: boolean; vpnPublicDomain: string; vpnSstpPort: number; vpnGatewayIp: string } | null>(null);
  const [networkTopology, setNetworkTopology] = useState<'direct' | 'vpn_tunnel'>('direct');
  const [showVpnScriptModal, setShowVpnScriptModal] = useState(false);
  const [isLoadingVpnModal, setIsLoadingVpnModal] = useState(false);
  const [isSyncingVpn, setIsSyncingVpn] = useState(false);
  const [copiedVpnScript, setCopiedVpnScript] = useState(false);
  const [vpnScriptData, setVpnScriptData] = useState<{
    deviceId: string;
    deviceName: string;
    vpnIp: string;
    vpnUsername: string;
    apiPort?: number;
    apiUsername?: string;
    vpnPublicDomain: string;
    vpnSstpPort: number;
    vpnGatewayIp: string;
    hubEnabled: boolean;
    script: string;
    tunnel?: { success: boolean; connected: boolean; message?: string; data?: any };
  } | null>(null);

  // Remote Winbox Access Modal States
  const [showWinboxModal, setShowWinboxModal] = useState(false);
  const [winboxTargetDevice, setWinboxTargetDevice] = useState<NetworkDevice | null>(null);
  const [isOpeningWinbox, setIsOpeningWinbox] = useState(false);
  const [isClosingWinbox, setIsClosingWinbox] = useState(false);
  const [isSyncingWinbox, setIsSyncingWinbox] = useState(false);
  const [winboxModalData, setWinboxModalData] = useState<WinboxAccessResponse | null>(null);

  // Live Client Sync Progress States
  const [activeClientSyncs, setActiveClientSyncs] = useState<Record<string, ClientSyncProgress>>({});
  const [syncProgressModalDeviceId, setSyncProgressModalDeviceId] = useState<string | null>(null);
  const clientSyncTimersRef = useRef<Record<string, ReturnType<typeof setInterval>>>({});
  const syncModalIdRef = useRef<string | null>(null);

  useEffect(() => {
    syncModalIdRef.current = syncProgressModalDeviceId;
  }, [syncProgressModalDeviceId]);

  useEffect(() => {
    return () => {
      Object.values(clientSyncTimersRef.current).forEach((t) => clearInterval(t));
      clientSyncTimersRef.current = {};
    };
  }, []);

  const stopClientSyncPolling = (deviceId: string) => {
    const existing = clientSyncTimersRef.current[deviceId];
    if (existing) {
      clearInterval(existing);
      delete clientSyncTimersRef.current[deviceId];
    }
  };

  const startClientSyncPolling = (deviceId: string, deviceName: string) => {
    stopClientSyncPolling(deviceId);

    const pollOnce = async () => {
      try {
        const res = await networkService.getClientSyncStatus(deviceId);
        const prog = res?.data;
        if (!prog || !prog.status || prog.status === 'idle') {
          stopClientSyncPolling(deviceId);
          return;
        }

        setActiveClientSyncs((prev) => ({
          ...prev,
          [deviceId]: prog,
        }));

        if (prog.status === 'completed') {
          stopClientSyncPolling(deviceId);
          loadDevices();
          if (syncModalIdRef.current !== deviceId) {
            toast.success(prog.message || `${deviceName}: Customer sync completed.`);
          }
        } else if (prog.status === 'failed') {
          stopClientSyncPolling(deviceId);
          if (syncModalIdRef.current !== deviceId) {
            toast.error(prog.error || `${deviceName}: Customer sync failed.`);
          }
        }
      } catch {
        // Keep polling across transient network blips until status settles or worker times out
      }
    };

    pollOnce();
    clientSyncTimersRef.current[deviceId] = setInterval(pollOnce, 1000);
  };

  useEffect(() => {
    networkService.getPublicVpnMeta().then((res) => {
      if (res?.success && res.data) {
        setVpnMeta(res.data);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (isSaas) {
      tenantsService.getTenants().then((res) => {
        if (res?.success && res.data) {
          setTenantsList(res.data);
        }
      }).catch(() => {});
    }
  }, [isSaas]);

  useEffect(() => {
    if (isSaas && selectedTenant?.tenantId && selectedTenant.tenantId !== selectedTenantFilter) {
      setSelectedTenantFilter(selectedTenant.tenantId);
    }
  }, [isSaas, selectedTenant?.tenantId]);
  const [formData, setFormData] = useState<CreateNetworkDevicePayload>({
    deviceCode: '',
    deviceName: '',
    managementIp: '',
    dnsName: '',
    managementPort: 8728,
    winboxPort: 8291,
    webPort: 80,
    apiUsername: '',
    apiPassword: '',
    vendor: 'mikrotik',
    deviceType: 'router',
    isProduction: true,
    autoMacBind: false,
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const syslogRouters = useMemo(
    () =>
      devices.map((d) => ({
        network_device_id: String(d.networkDeviceId),
        device_name: d.deviceName,
        management_ip: d.managementIp || '',
      })),
    [devices]
  );

  // Pre-flight Connection & Login Testing States
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [isTestingLogin, setIsTestingLogin] = useState(false);
  const [testResult, setTestResult] = useState<{
    type: 'ping' | 'login';
    success: boolean;
    message: string;
    latencyMs?: number | null;
  } | null>(null);
  const [connMode, setConnMode] = useState<'api' | 'ssl' | 'rest'>('api');
  const [showApiPassword, setShowApiPassword] = useState<boolean>(false);

  const handleTestPing = async (targetForm: CreateNetworkDevicePayload) => {
    if (!targetForm.managementIp) {
      toast.error('Please enter Management IP address first');
      return;
    }
    setIsTestingPing(true);
    setTestResult(null);
    try {
      const resolvedPort = connMode === 'rest'
        ? (targetForm.webPort || 80)
        : (targetForm.managementPort || (connMode === 'ssl' ? 8729 : 8728));
      const res = await networkService.testDeviceConnection({
        testType: 'ping',
        deviceType: 'router',
        vendor: 'mikrotik',
        managementIp: targetForm.managementIp,
        managementPort: resolvedPort,
        winboxPort: targetForm.winboxPort,
        webPort: targetForm.webPort || 80,
        useSsl: connMode === 'ssl',
        apiType: connMode === 'rest' ? 'rest' : (connMode === 'ssl' ? 'api-ssl' : 'api'),
      });
      setTestResult({
        type: 'ping',
        success: res.success,
        message: res.message,
        latencyMs: res.latencyMs,
      });
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message || 'Ping failed');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Ping test failed';
      setTestResult({ type: 'ping', success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleTestLogin = async (targetForm: CreateNetworkDevicePayload) => {
    if (!targetForm.managementIp) {
      toast.error('Please enter Management IP address first');
      return;
    }
    if (!targetForm.apiUsername) {
      toast.error('Please enter API Username first');
      return;
    }
    setIsTestingLogin(true);
    setTestResult(null);
    try {
      const resolvedPort = connMode === 'rest'
        ? (targetForm.webPort || 80)
        : (targetForm.managementPort || (connMode === 'ssl' ? 8729 : 8728));
      const res = await networkService.testDeviceConnection({
        testType: 'login',
        deviceType: 'router',
        deviceId: editingDevice?.networkDeviceId,
        vendor: 'mikrotik',
        managementIp: targetForm.managementIp,
        managementPort: resolvedPort,
        webPort: targetForm.webPort || 80,
        useSsl: connMode === 'ssl',
        apiType: connMode === 'rest' ? 'rest' : (connMode === 'ssl' ? 'api-ssl' : 'api'),
        apiUsername: targetForm.apiUsername,
        apiPassword: targetForm.apiPassword,
      });
      setTestResult({
        type: 'login',
        success: res.success,
        message: res.message,
      });
      if (res.success) {
        const detectedWinbox = Number(res.data?.winboxPort);
        if (detectedWinbox >= 1 && detectedWinbox <= 65535) {
          setFormData((prev) => ({ ...prev, winboxPort: detectedWinbox }));
        }
        toast.success(res.message);
      } else {
        toast.error(res.message || 'Login test failed');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Login test failed';
      setTestResult({ type: 'login', success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsTestingLogin(false);
    }
  };

  // Diagnostics Modal State with Persistent Live Stream & 5-minute Auto-Pause
  const [selectedRouterForDiag, setSelectedRouterForDiag] = useState<NetworkDevice | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagData, setDiagData] = useState<any | null>(null);
  const [diagStatus, setDiagStatus] = useState<'online' | 'offline' | 'error' | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagSecondsLeft, setDiagSecondsLeft] = useState<number>(300); // 5 minutes max
  const [diagIsPaused, setDiagIsPaused] = useState<boolean>(false);

  const pollingIntervalRef = useRef<any>(null);
  const countdownIntervalRef = useRef<any>(null);

  const stopLiveStream = () => {
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopLiveStream();
  }, []);

  const formatCountdown = (totalSeconds: number): string => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const startLiveStream = (deviceId: string) => {
    stopLiveStream();
    setDiagSecondsLeft(300); // Reset to 5 minutes
    setDiagIsPaused(false);

    // 1-second countdown timer
    countdownIntervalRef.current = setInterval(() => {
      setDiagSecondsLeft((prev) => {
        if (prev <= 1) {
          stopLiveStream();
          setDiagIsPaused(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // 2.5-second silent live telemetry polling (reusing persistent MikroTik API socket)
    pollingIntervalRef.current = setInterval(async () => {
      try {
        const res = await networkService.getRouterDetails(deviceId);
        if (res.success && res.data) {
          setDiagData(res.data);
          setDiagStatus('online');
        }
      } catch (err) {
        // Silently preserve current frame on momentary network glitch
      }
    }, 2500);
  };

  const handleOpenDiagnostics = async (device: NetworkDevice) => {
    setSelectedRouterForDiag(device);
    setDiagLoading(true);
    setDiagData(null);
    setDiagError(null);
    setDiagStatus(null);
    stopLiveStream();

    try {
      const res = await networkService.getRouterDetails(device.networkDeviceId);
      if (res.success && res.data) {
        setDiagData(res.data);
        setDiagStatus('online');
        // Start 5-minute continuous live stream
        startLiveStream(device.networkDeviceId);
      } else {
        setDiagStatus('offline');
        setDiagError(res.message || 'Router unreachable or API disabled');
        stopLiveStream();
      }
    } catch (err: any) {
      setDiagStatus('offline');
      setDiagError(err?.response?.data?.message || err?.message || 'Failed to connect to router');
      stopLiveStream();
    } finally {
      setDiagLoading(false);
    }
  };

  const handleRefreshDiagnostics = async () => {
    if (!selectedRouterForDiag) return;
    setDiagLoading(true);
    setDiagError(null);

    try {
      const res = await networkService.getRouterDetails(selectedRouterForDiag.networkDeviceId);
      if (res.success && res.data) {
        setDiagData(res.data);
        setDiagStatus('online');
        // Restart 5-minute continuous live stream
        startLiveStream(selectedRouterForDiag.networkDeviceId);
      } else {
        setDiagStatus('offline');
        setDiagError(res.message || 'Router unreachable or API disabled');
        stopLiveStream();
      }
    } catch (err: any) {
      setDiagStatus('offline');
      setDiagError(err?.response?.data?.message || err?.message || 'Failed to connect to router');
      stopLiveStream();
    } finally {
      setDiagLoading(false);
    }
  };

  const handleCloseDiagnostics = () => {
    stopLiveStream();
    setSelectedRouterForDiag(null);
    setDiagData(null);
    setDiagError(null);
    setDiagIsPaused(false);
  };

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      stopLiveStream();
    };
  }, []);

  useEffect(() => {
    loadDevices(selectedTenantFilter);
  }, [selectedTenantFilter]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const fields = [
        d.deviceName,
        d.deviceCode,
        d.managementIp,
        d.vpnIp,
        d.dnsName,
        d.apiUsername,
        d.tenantName,
        d.tenantCode,
        d.managementPort ? String(d.managementPort) : '',
        d.winboxPort ? String(d.winboxPort) : '',
      ];
      return fields.some((f) => f && f.toLowerCase().includes(q));
    });
  }, [devices, searchQuery, statusFilter]);

  const { sortConfig, handleSort, sortedRows: sortedDevices } = useTableSort(filteredDevices, {
    accessors: {
      ping: (d) => d.pingLatencyMs ?? 999999,
    },
  });

  // Use ping status hook for real-time updates (doesn't reload device list)
  const deviceIds = useMemo(() => devices.map((d) => d.networkDeviceId), [devices]);
  const minInterval = useMemo(() => {
    const intervals = devices
      .map((d) => d.customPingInterval)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    return intervals.length > 0 ? Math.min(...intervals) : 10;
  }, [devices]);

  usePingStatus(deviceIds, devices.length > 0, minInterval);

  const loadDevices = async (tenantFilter?: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const activeFilter = tenantFilter !== undefined ? tenantFilter : selectedTenantFilter;
      const response = await networkService.getNetworkDevices('mikrotik', activeFilter);
      setDevices(response.data || []);
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to load MikroTik devices';
      setError(errorMessage);
      // Only show error on initial load, not on background refreshes
      if (devices.length === 0) {
        toast.error(errorMessage);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const validateForm = (isEdit = false): boolean => {
    const errors: Record<string, string> = {};

    if (!formData.deviceName.trim()) {
      errors.deviceName = 'Device name is required';
    }

    if (networkTopology === 'direct') {
      if (!formData.managementIp.trim()) {
        errors.managementIp = 'Management IP is required';
      } else if (!/^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/.test(formData.managementIp)) {
        errors.managementIp = 'Invalid IP address format';
      }
    }

    const isAutoVpnAdd = !isEdit && networkTopology === 'vpn_tunnel';

    if (!isAutoVpnAdd) {
      if (formData.managementPort && (formData.managementPort < 1 || formData.managementPort > 65535)) {
        errors.managementPort = 'Port must be between 1 and 65535';
      }

      if (formData.winboxPort && (formData.winboxPort < 1 || formData.winboxPort > 65535)) {
        errors.winboxPort = 'Winbox port must be between 1 and 65535';
      }

      if (formData.webPort && (formData.webPort < 1 || formData.webPort > 65535)) {
        errors.webPort = 'Web port must be between 1 and 65535';
      }

      if (!(formData.apiUsername || '').trim()) {
        errors.apiUsername = 'API username is required';
      }

      if (!isEdit && !(formData.apiPassword || '').trim()) {
        errors.apiPassword = 'API password is required';
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleOpenVpnScriptModal = async (deviceId: string) => {
    setShowVpnScriptModal(true);
    setIsLoadingVpnModal(true);
    setCopiedVpnScript(false);
    try {
      const res = await networkService.getVpnScript(deviceId);
      if (res?.success && res.data) {
        setVpnScriptData(res.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load VPN setup script');
      setShowVpnScriptModal(false);
    } finally {
      setIsLoadingVpnModal(false);
    }
  };

  const handleSyncVpnTunnel = async () => {
    if (!vpnScriptData) return;
    setIsSyncingVpn(true);
    try {
      const res = await networkService.syncVpnTunnel(vpnScriptData.deviceId);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message || 'Hub sync failed');
      }
      if (res.tunnel) {
        setVpnScriptData((prev) => (prev ? { ...prev, tunnel: res.tunnel } : prev));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to sync VPN secret to Main Hub');
    } finally {
      setIsSyncingVpn(false);
    }
  };

  const handleRefreshVpnStatus = async () => {
    if (!vpnScriptData) return;
    setIsSyncingVpn(true);
    try {
      const res = await networkService.getVpnTunnelStatus(vpnScriptData.deviceId);
      setVpnScriptData((prev) => (prev ? { ...prev, tunnel: res } : prev));
      if (res.connected) {
        toast.success('SSTP VPN tunnel is CONNECTED');
      } else {
        toast.info(res.message || 'Tunnel is currently offline');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to check tunnel status');
    } finally {
      setIsSyncingVpn(false);
    }
  };

  const handleOpenWinboxModal = async (device: NetworkDevice) => {
    setWinboxTargetDevice(device);
    setShowWinboxModal(true);
    setIsOpeningWinbox(true);
    setWinboxModalData(null);
    try {
      const res = await networkService.winboxAccess(device.networkDeviceId, 'open');
      setWinboxModalData(res);
      if (res.success && !res.cachedFromDb) {
        loadDevices(selectedTenantFilter).catch(() => {});
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Unable to open Winbox access';
      setWinboxModalData({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsOpeningWinbox(false);
    }
  };

  const handleSyncRemoteWinbox = async () => {
    if (!winboxTargetDevice) return;
    setIsSyncingWinbox(true);
    try {
      const res = await networkService.winboxAccess(winboxTargetDevice.networkDeviceId, 'sync');
      setWinboxModalData(res);
      if (res.success) {
        toast.success(res.message || 'Winbox rules & port synced');
        loadDevices(selectedTenantFilter).catch(() => {});
      } else {
        toast.error(res.message || 'Failed to sync Winbox rules');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to sync Winbox rules';
      setWinboxModalData({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsSyncingWinbox(false);
    }
  };

  const handleCloseRemoteWinbox = async () => {
    if (!winboxTargetDevice) return;
    setIsClosingWinbox(true);
    try {
      const res = await networkService.winboxAccess(winboxTargetDevice.networkDeviceId, 'close');
      if (res.success) {
        toast.success(res.message || 'Remote Winbox port closed');
        setShowWinboxModal(false);
        setWinboxModalData(null);
        loadDevices(selectedTenantFilter).catch(() => {});
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to close Winbox port');
    } finally {
      setIsClosingWinbox(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm(false)) {
      return;
    }

    if (isSaas && !formData.tenantId) {
      toast.error('Please select an ISP for this router');
      return;
    }

    setIsSubmitting(true);
    try {
      const resolvedWebPort = networkTopology === 'vpn_tunnel' ? 80 : (formData.webPort || 80);
      const resolvedManagementPort = networkTopology === 'vpn_tunnel'
        ? undefined
        : connMode === 'rest'
          ? resolvedWebPort
          : (formData.managementPort || (connMode === 'ssl' ? 8729 : 8728));

      const payload: CreateNetworkDevicePayload = {
        ...formData,
        connectionMode: networkTopology,
        managementIp: networkTopology === 'vpn_tunnel' ? '' : formData.managementIp,
        managementPort: resolvedManagementPort,
        winboxPort: networkTopology === 'vpn_tunnel' ? undefined : (formData.winboxPort || undefined),
        webPort: resolvedWebPort,
        deviceType: 'router',
        vendor: 'mikrotik',
        apiType: networkTopology === 'vpn_tunnel' ? 'api' : (connMode === 'rest' ? 'rest' : (connMode === 'ssl' ? 'api-ssl' : 'api')),
        useSsl: networkTopology === 'vpn_tunnel' ? false : connMode === 'ssl',
      };
      if (networkTopology === 'vpn_tunnel') {
        delete payload.apiUsername;
        delete payload.apiPassword;
      }
      const createdRes = await networkService.createNetworkDevice(payload);
      const createdId = createdRes?.data?.deviceId || createdRes?.data?.networkDeviceId;
      setShowAddModal(false);
      const wasVpn = networkTopology === 'vpn_tunnel';
      resetForm();
      await loadDevices();
      if (wasVpn && createdId) {
        await handleOpenVpnScriptModal(String(createdId));
        if (createdRes?.data?.vpnProvisioned === false && createdRes?.data?.vpnMessage) {
          toast.info(createdRes.data.vpnMessage);
        } else {
          toast.success(`Static VPN IP (${createdRes?.data?.vpnIp || ''}) assigned. Paste the SSTP script into the router.`);
        }
      } else {
        await showSuccess('Success!', 'MikroTik server added successfully.', { timer: 1500 });
      }
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || err.message || 'Failed to add server';
      await showError('Error!', errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!editingDevice || !validateForm(true)) {
      return;
    }

    const switchedToVpn = networkTopology === 'vpn_tunnel' && (editingDevice.connectionMode || 'direct') !== 'vpn_tunnel';

    setIsSubmitting(true);
    try {
      const resolvedWebPort = formData.webPort || 80;
      const resolvedManagementPort = connMode === 'rest'
        ? resolvedWebPort
        : (formData.managementPort || (connMode === 'ssl' ? 8729 : 8728));

      const payload: UpdateNetworkDevicePayload = {
        deviceName: formData.deviceName,
        connectionMode: networkTopology,
        ...(networkTopology === 'direct' ? { managementIp: formData.managementIp } : {}),
        dnsName: formData.dnsName,
        managementPort: resolvedManagementPort,
        winboxPort: formData.winboxPort || undefined,
        webPort: resolvedWebPort,
        apiType: connMode === 'rest' ? 'rest' : (connMode === 'ssl' ? 'api-ssl' : 'api'),
        useSsl: connMode === 'ssl',
        apiUsername: formData.apiUsername,
        ...(formData.apiPassword && { apiPassword: formData.apiPassword }),
        isProduction: true,
        autoMacBind: Boolean(formData.autoMacBind),
      };
      const editedId = editingDevice.networkDeviceId;
      await networkService.updateNetworkDevice(editedId, payload);
      setShowEditModal(false);
      setEditingDevice(null);
      resetForm();
      await loadDevices();
      if (switchedToVpn) {
        await handleOpenVpnScriptModal(String(editedId));
        toast.success('Switched to Static SSTP VPN mode. Apply this script to the router.');
      } else {
        await showSuccess('Success!', 'MikroTik server updated successfully.', { timer: 1500 });
      }
      networkService.getPingStatuses().then((res) => {
        if (res.success && res.data) {
          usePingStatusStore.getState().setPingStatuses(res.data);
        }
      }).catch(() => {});
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || err.message || 'Failed to update server';
      await showError('Error!', errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (device: NetworkDevice) => {
    setEditingDevice(device);
    const explicitMode = String(device.apiType || '').toLowerCase();
    const isRest = explicitMode
      ? explicitMode === 'rest'
      : (device.managementPort === 80 || device.managementPort === 443 || device.managementPort === 50000 || Boolean(device.webPort && device.webPort > 0 && device.managementPort === device.webPort));
    const isSsl = explicitMode ? explicitMode === 'api-ssl' : (!isRest && device.managementPort === 8729);
    setConnMode(isRest ? 'rest' : (isSsl ? 'ssl' : 'api'));
    setNetworkTopology(device.connectionMode === 'vpn_tunnel' ? 'vpn_tunnel' : 'direct');
    setShowApiPassword(false);
    setFormErrors({});
    setTestResult(null);
    setFormData({
      deviceCode: device.deviceCode,
      deviceName: device.deviceName,
      managementIp: device.managementIp || '',
      dnsName: device.dnsName || '',
      managementPort: device.managementPort,
      winboxPort: device.winboxPort || 8291,
      webPort: device.webPort || 80,
      apiUsername: device.apiUsername || '',
      apiPassword: '', // Don't pre-fill password
      vendor: 'mikrotik',
      deviceType: 'router',
      isProduction: true,
      autoMacBind: Boolean(device.autoMacBind),
    });
    setShowEditModal(true);
  };

  const [loadingActions, setLoadingActions] = useState<Set<string>>(new Set());

  const handleAction = async (device: NetworkDevice, action: MikroTikAction) => {
    const actionKey = `${device.networkDeviceId}-${action}`;
    
    // Set loading state
    setLoadingActions((prev) => new Set(prev).add(actionKey));

    // Action labels for display
    const actionLabels: Record<MikroTikAction, string> = {
      [MikroTikAction.RESTART]: 'Restart',
      [MikroTikAction.DNS_FLUSH]: 'DNS Flush',
      [MikroTikAction.CREATE_BACKUP]: 'Create Backup',
      [MikroTikAction.SYNC_CLIENTS]: 'Sync Customers',
      [MikroTikAction.PPP_SERVER_TROUBLESHOOT]: 'PPP Server Troubleshoot',
      [MikroTikAction.PPP_MAC_BIND_ALL]: 'PPP MAC Bind All',
      [MikroTikAction.PPP_MAC_UNBIND_ALL]: 'PPP MAC Unbind All',
      [MikroTikAction.HOTSPOT_TROUBLESHOOT]: 'Hotspot Troubleshoot',
      [MikroTikAction.HS_DISABLE_DNS_REDIRECT]: 'HS Disable DNS Redirect',
      [MikroTikAction.HOTSPOT_ADDRESS_LIST]: 'Hotspot Address List',
      [MikroTikAction.HOTSPOT_UPDATE_CONFIG_JS]: 'Hotspot Update config.js',
      [MikroTikAction.BIND_API_IP]: 'Bind API IP',
      [MikroTikAction.COPY_PACKAGES]: 'Copy Packages',
    };

    const actionLabel = actionLabels[action] || action;

    // Destructive actions require confirmation
    const destructiveActions = [
      MikroTikAction.RESTART,
      MikroTikAction.PPP_MAC_BIND_ALL,
      MikroTikAction.PPP_MAC_UNBIND_ALL,
      MikroTikAction.HS_DISABLE_DNS_REDIRECT,
    ];

    if (destructiveActions.includes(action)) {
      const scopeHint = (action === MikroTikAction.PPP_MAC_BIND_ALL || action === MikroTikAction.PPP_MAC_UNBIND_ALL)
        ? ' (only customers registered in this software will be affected)'
        : '';
      const result = await showConfirm(
        `Confirm ${actionLabel}`,
        `Are you sure you want to ${actionLabel.toLowerCase()} on "${device.deviceName}"${scopeHint}?`,
        'Yes, proceed',
        'Cancel',
        '#ef4444'
      );

      if (!result.isConfirmed) {
        setLoadingActions((prev) => {
          const next = new Set(prev);
          next.delete(actionKey);
          return next;
        });
        return;
      }
    }

    const isPppMacAction = action === MikroTikAction.PPP_MAC_BIND_ALL || action === MikroTikAction.PPP_MAC_UNBIND_ALL;
    if (isPppMacAction) {
      showProgressBar(
        action === MikroTikAction.PPP_MAC_BIND_ALL ? 'PPP MAC Bind All' : 'PPP MAC Unbind All',
        `Processing secrets on ${device.deviceName}...`
      );
    }

    try {
      const response = await networkService.executeDeviceAction(device.networkDeviceId, { action });

      if (isPppMacAction) closeAlert();

      if (response.success && response.action_status === 'success') {
        if (action === MikroTikAction.SYNC_CLIENTS && (response.isBackground || response.data?.status === 'running')) {
          const devId = String(device.networkDeviceId);
          const initialProg: ClientSyncProgress = {
            deviceId: devId,
            deviceName: device.deviceName,
            status: 'running',
            step: response.data?.step || 'Starting background customer sync...',
            totalClients: response.data?.totalClients ?? 0,
            processed: response.data?.processed ?? 0,
            createdCount: response.data?.createdCount ?? 0,
            updatedCount: response.data?.updatedCount ?? 0,
            unchangedCount: response.data?.unchangedCount ?? 0,
            syncedCount: response.data?.syncedCount ?? 0,
            onlineCount: response.data?.onlineCount ?? 0,
            percentage: response.data?.percentage ?? 0,
            currentUsername: response.data?.currentUsername ?? null,
            startedAt: response.data?.startedAt,
            updatedAt: response.data?.updatedAt,
            durationSeconds: response.data?.durationSeconds ?? 0,
          };
          setActiveClientSyncs((prev) => ({ ...prev, [devId]: initialProg }));
          setSyncProgressModalDeviceId(devId);
          startClientSyncPolling(devId, device.deviceName);
        } else if (action === MikroTikAction.SYNC_CLIENTS && response.data?.syncedCount !== undefined) {
          const count = response.data.syncedCount;
          const msg = count === 0
            ? (response.data?.message || 'All customers already present on router')
            : `${count} Customer${count !== 1 ? 's' : ''} Successfully Synced`;
          await showSuccess('Sync Customers', msg, { timer: 1500 });
        } else if (isPppMacAction && response.data) {
          const d = response.data;
          const bound = d.bound ?? d.unbound ?? 0;
          const total = d.total ?? 0;
          const label = action === MikroTikAction.PPP_MAC_BIND_ALL ? 'bound' : 'unbound';
          await showSuccess(
            action === MikroTikAction.PPP_MAC_BIND_ALL ? 'PPP MAC Bind All' : 'PPP MAC Unbind All',
            `${bound} secret${bound !== 1 ? 's' : ''} ${label} successfully${total ? ` (${total} total)` : ''}.`,
            { timer: 2500 }
          );
        } else {
          const executionTime = response.execution_time ? ` (${response.execution_time}ms)` : '';
          toast.success(`${actionLabel} completed: Action executed on ${device.deviceName}${executionTime}`);
        }
      } else {
        const errorMsg = response.error_message || 'Action failed';
        if (isPppMacAction) {
          await showError(actionLabel + ' failed', errorMsg);
        } else {
          toast.error(`${actionLabel} failed: ${errorMsg}`);
        }
      }
    } catch (err: any) {
      if (isPppMacAction) closeAlert();
      const errorMessage = err.response?.data?.error_message || err.response?.data?.message || err.message || `Failed to execute ${actionLabel}`;
      if (isPppMacAction) {
        await showError(actionLabel + ' failed', errorMessage);
      } else {
        toast.error(`${actionLabel} failed: ${errorMessage}`);
      }
    } finally {
      // Clear loading state
      setLoadingActions((prev) => {
        const next = new Set(prev);
        next.delete(actionKey);
        return next;
      });
    }
  };

  const handlePingNow = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    
    // Show loading modal
    showLoading('Checking device...', `Performing health check on ${device.deviceName}...`);
    
    try {
      const response = await networkService.pingNow(device.networkDeviceId);
      
      // Close loading
      closeAlert();
      
      if (response.success && response.data) {
        // Update ping status store
        setPingStatus(device.networkDeviceId, {
          deviceId: device.networkDeviceId,
          pingStatus: response.data.status,
          latencyMs: response.data.latencyMs,
          lastCheckedAt: new Date().toISOString(),
        });
        
        if (response.data.status === 'online') {
          const latency = response.data.latencyMs ? ` (${response.data.latencyMs}ms)` : '';
          const target = (response.data as any)?.target ? ` [${(response.data as any).target}]` : '';
          toast.success(`Device Online${target}: Successfully connected to ${device.deviceName}${latency} via TCP socket probe`);
        } else if (response.data.status === 'auth_failed') {
          toast.error(`Authentication Failed: TCP port responded, but credentials invalid for ${device.deviceName}. Please check username/password.`);
        } else {
          toast.error(`Device Offline: Could not reach ${device.deviceName} on management port (${device.managementIp}:${device.managementPort || 8728}).`);
        }
      } else {
        const errorMsg = response.error_message || 'Health check failed';
        toast.error(`Health Check Failed: ${errorMsg}`);
      }
    } catch (err: any) {
      closeAlert();
      const errorMessage = err.response?.data?.error_message || err.response?.data?.message || err.message || 'Failed to ping device';
      toast.error(`Ping Failed: ${errorMessage}`);
    }
  };

  const handleSetPingInterval = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    
    const { value: interval } = await Swal.fire({
      title: 'Set Ping Interval',
      html: `
        <div class="text-left">
          <p class="mb-4 text-slate-600 dark:text-slate-400">Enter custom ping interval in seconds for <strong>${escapeHtml(device.deviceName)}</strong></p>
          <p class="text-xs text-slate-500 dark:text-slate-500 mb-2">Range: 5-300 seconds (Default: 10 seconds)</p>
        </div>
      `,
      input: 'number',
      inputValue: device.customPingInterval?.toString() || '10',
      inputPlaceholder: 'Enter interval in seconds',
      inputAttributes: {
        min: '5',
        max: '300',
        step: '1',
      },
      showCancelButton: true,
      confirmButtonText: 'Set Interval',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#3b82f6',
      cancelButtonColor: '#6b7280',
      inputValidator: (value) => {
        if (!value) {
          return 'Please enter an interval';
        }
        const num = parseInt(value, 10);
        if (isNaN(num)) {
          return 'Please enter a valid number';
        }
        if (num < 5 || num > 300) {
          return 'Interval must be between 5 and 300 seconds';
        }
        return null;
      },
    });

    if (interval) {
      const intervalNum = parseInt(interval, 10);
      
      showLoading('Updating ping interval...', 'Please wait...');
      
      try {
        await networkService.updatePingInterval(device.networkDeviceId, intervalNum);
        closeAlert();
        await showSuccess(
          'Ping Interval Updated',
          `Ping interval for ${device.deviceName} has been set to ${intervalNum} seconds.`
        );
        loadDevices();
      } catch (err: any) {
        closeAlert();
        const errorMessage = err.response?.data?.message || err.message || 'Failed to update ping interval';
        await showError('Update Failed', errorMessage);
      }
    }
  };

  const handleResetPingInterval = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    
    const result = await showConfirm(
      'Reset Ping Interval',
      `Are you sure you want to reset the ping interval for "${device.deviceName}" to the default (10 seconds)?`,
      'Yes, Reset',
      'Cancel',
      '#3b82f6'
    );

    if (result.isConfirmed) {
      showLoading('Resetting ping interval...', 'Please wait...');
      
      try {
        await networkService.updatePingInterval(device.networkDeviceId, null);
        closeAlert();
        await showSuccess(
          'Ping Interval Reset',
          `Ping interval for ${device.deviceName} has been reset to the default (10 seconds).`
        );
        loadDevices();
      } catch (err: any) {
        closeAlert();
        const errorMessage = err.response?.data?.message || err.message || 'Failed to reset ping interval';
        await showError('Reset Failed', errorMessage);
      }
    }
  };

  const handleDisable = async (device: NetworkDevice) => {
    const result = await showConfirm(
      'Disable server',
      `Disable "${device.deviceName}"? You can re-enable it later from the status dropdown.`,
      'Disable',
      'Cancel',
      '#f59e0b'
    );

    if (!result.isConfirmed) {
      return;
    }

    try {
      await networkService.updateDeviceStatus(device.networkDeviceId, { status: 'inactive' });
      await showSuccess('Success!', 'Server disabled successfully.');
      loadDevices();
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || err.message || 'Failed to disable server';
      await showError('Error!', errorMessage);
    }
  };

  const handleDeletePermanent = async (device: NetworkDevice) => {
    const deviceId = device.networkDeviceId || (device as any).deviceId || (device as any).device_id || (device as any).id;
    if (!deviceId) {
      toast.error('Device ID is missing');
      return;
    }

    const result = await showDeleteConfirm(
      device.deviceName,
      'Permanently delete this server? This cannot be undone. Delete only if no packages or customers use this device.'
    );

    if (!result.isConfirmed) {
      return;
    }

    try {
      await networkService.deleteNetworkDevice(deviceId);
      await showSuccess('Success!', 'Server deleted permanently.');
      loadDevices();
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || err.message || 'Failed to delete server';
      await showError('Error!', errorMessage);
    }
  };

  const resetForm = () => {
    const defaultTenantId = selectedTenantFilter !== 'all' 
      ? selectedTenantFilter 
      : (selectedTenant?.tenantId || (tenantsList[0]?.tenantId || ''));

    setFormData({
      deviceCode: '',
      deviceName: '',
      managementIp: '',
      dnsName: '',
      managementPort: 8728,
      winboxPort: 8291,
      webPort: 80,
      apiUsername: '',
      apiPassword: '',
      vendor: 'mikrotik',
      deviceType: 'router',
      isProduction: true,
      tenantId: isSaas ? defaultTenantId : undefined,
    });
    setConnMode('api');
    setNetworkTopology('direct');
    setShowApiPassword(false);
    setFormErrors({});
    setTestResult(null);
    setIsTestingPing(false);
    setIsTestingLogin(false);
    networkService.getNextDeviceCode(isSaas ? defaultTenantId : undefined).then((res) => {
      if (res?.deviceCode) {
        setFormData((prev) => ({ ...prev, deviceCode: res.deviceCode }));
      }
    }).catch(() => {});
  };

  const handleConnModeChange = (nextMode: 'api' | 'ssl' | 'rest') => {
    setConnMode(nextMode);
    setTestResult(null);
    setFormData((prev) => {
      if (nextMode === 'api') {
        const useDefault = !prev.managementPort || prev.managementPort === 8729 || prev.managementPort === 80 || prev.managementPort === 443;
        return { ...prev, managementPort: useDefault ? 8728 : prev.managementPort };
      }
      if (nextMode === 'ssl') {
        const useDefault = !prev.managementPort || prev.managementPort === 8728 || prev.managementPort === 80 || prev.managementPort === 443;
        return { ...prev, managementPort: useDefault ? 8729 : prev.managementPort };
      }
      const fallbackRestPort = prev.webPort || (prev.managementPort && prev.managementPort !== 8728 && prev.managementPort !== 8729 ? prev.managementPort : 80);
      return { ...prev, webPort: fallbackRestPort };
    });
  };

  const renderRouterModal = (mode: 'add' | 'edit') => {
    const isEdit = mode === 'edit';
    const closeModal = () => {
      if (isEdit) {
        setShowEditModal(false);
        setEditingDevice(null);
      } else {
        setShowAddModal(false);
      }
      resetForm();
    };

    const activeProtocolPort = connMode === 'rest' ? (formData.webPort || '') : (formData.managementPort || '');
    const defaultPortHint = connMode === 'rest' ? '80' : (connMode === 'ssl' ? '8729' : '8728');
    const protocolPortLabel = connMode === 'rest' ? 'REST / WWW Port' : (connMode === 'ssl' ? 'API-SSL Port' : 'API Port');
    const protocolBadgeLabel = connMode === 'rest'
      ? `REST · ${formData.webPort || 80}`
      : (connMode === 'ssl' ? `SSL · ${formData.managementPort || 8729}` : `API · ${formData.managementPort || 8728}`);

    const inputClass = (hasError?: string) =>
      `w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${
        hasError ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'
      }`;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[92dvh] overflow-hidden flex flex-col">
          {/* Modal Header */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-start sm:items-center justify-between gap-2.5 bg-slate-50/70 dark:bg-slate-900/80 shrink-0">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Server className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-2">
                  {isEdit ? 'Edit MikroTik Server' : 'Add MikroTik Server'}
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    RouterOS
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEdit
                    ? 'Update router connection method, service ports, and API credentials'
                    : 'Select a connection method, assign service ports, and verify router access'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeModal}
              className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Modal Form */}
          <form onSubmit={isEdit ? handleEditSubmit : handleAddSubmit} className="flex flex-col min-h-0 flex-1">
            <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5 flex-1">
              {/* Access Topology Selector: Direct Real IP vs Behind NAT (SSTP VPN) */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Router Reachability Mode
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setNetworkTopology('direct');
                      setTestResult(null);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      networkTopology === 'direct'
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-2 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">Direct Public IP</span>
                      {networkTopology === 'direct' && <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Router has its own reachable Real IP or static gateway
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNetworkTopology('vpn_tunnel');
                      setTestResult(null);
                      setFormErrors((prev) => ({ ...prev, managementIp: '' }));
                    }}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      networkTopology === 'vpn_tunnel'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-2 ring-emerald-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        Behind NAT (SSTP VPN)
                      </span>
                      {networkTopology === 'vpn_tunnel' && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      No Real IP — auto-assigns static tunnel IP ({vpnMeta?.vpnPublicDomain || 'vpn.mugdho.net'}:{vpnMeta?.vpnSstpPort || 8443})
                    </p>
                  </button>
                </div>
              </div>

              {/* Router Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {!isEdit && isSaas && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Assigned ISP / Tenant Organization <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Building2 className="w-4 h-4" />
                      </span>
                      <select
                        required
                        value={formData.tenantId || ''}
                        onChange={(e) => {
                          const tid = e.target.value;
                          setFormData((prev) => ({ ...prev, tenantId: tid }));
                          networkService.getNextDeviceCode(tid).then((res) => {
                            if (res?.deviceCode) {
                              setFormData((prev) => ({ ...prev, deviceCode: res.deviceCode }));
                            }
                          }).catch(() => {});
                        }}
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium cursor-pointer"
                      >
                        <option value="" disabled>-- Select ISP / Tenant Organization --</option>
                        {tenantsList.map((t) => (
                          <option key={t.tenantId} value={t.tenantId}>
                            {t.tenantName} ({t.tenantCode || `ID: ${t.tenantId}`})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Device ID
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={formData.deviceCode || ''}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-mono font-semibold text-sm select-none"
                      placeholder="Auto-generating..."
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Server Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.deviceName}
                    onChange={(e) => setFormData((prev) => ({ ...prev, deviceName: e.target.value }))}
                    className={inputClass(formErrors.deviceName)}
                    placeholder="e.g., Core Router-01"
                  />
                  {formErrors.deviceName && <p className="text-xs text-red-500 mt-1">{formErrors.deviceName}</p>}
                </div>

                {networkTopology === 'vpn_tunnel' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Static SSTP VPN IP (Auto-Assigned)
                    </label>
                    <input
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={isEdit && editingDevice?.vpnIp ? editingDevice.vpnIp : 'Auto-allocated on Save (Static 10.99.x.y)'}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 cursor-not-allowed font-mono font-semibold text-xs sm:text-sm"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Permanent static IP locked to this router; never changes on reconnect.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Management IP / Host <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.managementIp}
                      onChange={(e) => setFormData((prev) => ({ ...prev, managementIp: e.target.value }))}
                      className={`${inputClass(formErrors.managementIp)} font-mono`}
                      placeholder="e.g., 103.100.20.1"
                    />
                    {formErrors.managementIp && <p className="text-xs text-red-500 mt-1">{formErrors.managementIp}</p>}
                  </div>
                )}

                {(isEdit || networkTopology !== 'vpn_tunnel') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      DNS Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={formData.dnsName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, dnsName: e.target.value }))}
                      className={inputClass()}
                      placeholder="e.g., core.isp.net"
                    />
                  </div>
                )}
              </div>

              {!isEdit && networkTopology === 'vpn_tunnel' ? (
                <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Zero-Config SSTP VPN Auto-Setup (ROS v6 &amp; v7)</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    Dedicated API credentials, RouterOS API service settings, firewall access, SSTP uplink, and syslog rules will be generated inside a single universal setup script.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No manual port or password entry needed—copy and paste the generated script into your MikroTik Terminal (works on both RouterOS v6 and v7), and service ports including Winbox will sync automatically on first login.
                  </p>
                </div>
              ) : (
                <>
                  {/* Connection Method & Ports */}
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3.5">
                    <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-2.5">
                      <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
                        <Radio className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Connection Method & Ports
                      </h3>
                      <span className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                        connMode === 'ssl'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : connMode === 'rest'
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                            : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                      }`}>
                        {protocolBadgeLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                      <div className="sm:col-span-7">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Connection Method <span className="text-red-500">*</span>
                        </label>
                        <select
                          value={connMode}
                          onChange={(e) => handleConnModeChange(e.target.value as 'api' | 'ssl' | 'rest')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium cursor-pointer"
                        >
                          <option value="api">API — RouterOS Native API (Default 8728)</option>
                          <option value="ssl">SSL — RouterOS API-SSL Encrypted (Default 8729)</option>
                          <option value="rest">REST — RouterOS v7 REST / WWW (Default 80)</option>
                        </select>
                      </div>

                      <div className="sm:col-span-5">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {protocolPortLabel} <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="65535"
                          value={activeProtocolPort}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const val = raw === '' ? 0 : (parseInt(raw, 10) || 0);
                            if (connMode === 'rest') {
                              setFormData((prev) => ({ ...prev, webPort: val }));
                            } else {
                              setFormData((prev) => ({ ...prev, managementPort: val }));
                            }
                          }}
                          className={`${inputClass(formErrors.managementPort)} font-mono`}
                          placeholder={defaultPortHint}
                        />
                        {formErrors.managementPort && <p className="text-xs text-red-500 mt-1">{formErrors.managementPort}</p>}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Winbox Port
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="65535"
                          value={formData.winboxPort || ''}
                          onChange={(e) => {
                            const val = e.target.value === '' ? 0 : (parseInt(e.target.value, 10) || 0);
                            setFormData((prev) => ({ ...prev, winboxPort: val }));
                          }}
                          className={`${inputClass(formErrors.winboxPort)} font-mono`}
                          placeholder="8291"
                        />
                      </div>

                      {connMode !== 'rest' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                            Web / WWW Port
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="65535"
                            value={formData.webPort || ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? 0 : (parseInt(e.target.value, 10) || 0);
                              setFormData((prev) => ({ ...prev, webPort: val }));
                            }}
                            className={`${inputClass(formErrors.webPort)} font-mono`}
                            placeholder="80"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* API Credentials */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        API Username <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="router_api_user"
                        autoComplete="off"
                        required
                        value={formData.apiUsername}
                        onChange={(e) => setFormData((prev) => ({ ...prev, apiUsername: e.target.value }))}
                        className={inputClass(formErrors.apiUsername)}
                        placeholder="e.g., admin"
                      />
                      {formErrors.apiUsername && <p className="text-xs text-red-500 mt-1">{formErrors.apiUsername}</p>}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        API Password {isEdit ? '(Leave blank to keep current)' : <span className="text-red-500">*</span>}
                      </label>
                      <div className="relative">
                        <input
                          type={showApiPassword ? 'text' : 'password'}
                          name="router_api_pass"
                          autoComplete="new-password"
                          required={!isEdit}
                          value={formData.apiPassword}
                          onChange={(e) => setFormData((prev) => ({ ...prev, apiPassword: e.target.value }))}
                          className={`${inputClass(formErrors.apiPassword)} pr-10`}
                          placeholder={isEdit ? 'Enter new password or leave blank' : 'Enter API password'}
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiPassword((prev) => !prev)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                          tabIndex={-1}
                          aria-label={showApiPassword ? 'Hide password' : 'Show password'}
                        >
                          {showApiPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {formErrors.apiPassword && <p className="text-xs text-red-500 mt-1">{formErrors.apiPassword}</p>}
                    </div>
                  </div>

                  {/* Pre-flight Connection Verification */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Pre-flight Verification
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleTestPing(formData)}
                          disabled={isTestingPing || isTestingLogin || !formData.managementIp}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] flex-1 sm:flex-none text-xs font-semibold rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {isTestingPing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}
                          <span>{isTestingPing ? 'Pinging...' : 'PING Test'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTestLogin(formData)}
                          disabled={isTestingPing || isTestingLogin || !formData.managementIp || !formData.apiUsername}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] flex-1 sm:flex-none text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {isTestingLogin ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                          <span>{isTestingLogin ? 'Checking...' : 'Login Test'}</span>
                        </button>
                      </div>
                    </div>

                    {testResult && (
                      <div className={`mt-2.5 px-3 py-2 rounded-lg text-xs font-medium flex flex-wrap items-center justify-between gap-2 border ${
                        testResult.success
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      }`}>
                        <div className="flex items-center gap-2 min-w-0">
                          {testResult.success ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                          )}
                          <span className="break-words">{testResult.message}</span>
                        </div>
                        {testResult.latencyMs !== undefined && testResult.latencyMs !== null && (
                          <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-white/70 dark:bg-slate-900/70 shrink-0">
                            {testResult.latencyMs} ms
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Per-Router Auto MAC Bind Toggle */}
              <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Auto MAC Bind
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Automatically bind the first connected MAC address to PPPoE Caller-ID when unbound.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={Boolean(formData.autoMacBind)}
                    onChange={(e) => setFormData((prev) => ({ ...prev, autoMacBind: e.target.checked }))}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600" />
                </label>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 min-h-[38px] flex-1 sm:flex-none rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2 min-h-[38px] flex-1 sm:flex-none rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>
                  {isSubmitting
                    ? (isEdit ? 'Updating...' : 'Adding...')
                    : (isEdit ? 'Update Server' : (networkTopology === 'vpn_tunnel' ? 'Add Server & Get Script' : 'Add Server'))}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={
          <svg className="w-5 h-5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />
          </svg>
        }
        title="MikroTik Servers"
        subtitle="Manage routers, API sockets, credentials, and live interface traffic"
        badge={`${devices.length} Servers`}
        actions={
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
            {devices.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSyslogRouterId(String(devices[0]?.networkDeviceId || ''));
                  setShowSyslogModal(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap"
                title="Configure MikroTik remote syslog streaming"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Syslog Setup</span>
              </button>
            )}
            <button
              onClick={() => {
                resetForm();
                setShowAddModal(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[36px] bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm rounded-lg transition-all shadow-sm active:scale-95 whitespace-nowrap"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Server
            </button>
          </div>
        }
      />

      {/* SaaS Admin ISP Filter Bar */}
      {isSaas && (
        <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-md rounded-2xl border border-slate-200/60 dark:border-slate-700/60 p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">ISP Tenant Scope</h4>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                {selectedTenantFilter === 'all' 
                  ? 'Showing routers across All ISPs' 
                  : `Showing routers for: ${tenantsList.find(t => String(t.tenantId) === String(selectedTenantFilter))?.tenantName || selectedTenant?.name || 'Selected ISP'}`
                }
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto min-w-0">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">Filter ISP:</span>
            <select
              value={selectedTenantFilter}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedTenantFilter(val);
                if (val !== 'all') {
                  const matched = tenantsList.find(t => String(t.tenantId) === val);
                  if (matched) {
                    setSelectedTenant({
                      tenantId: String(matched.tenantId),
                      name: matched.tenantName,
                      code: matched.tenantCode || '',
                      domain: matched.tenantSlug || '',
                    });
                  }
                }
              }}
              className="w-full sm:w-auto min-w-0 max-w-full min-h-[38px] px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all cursor-pointer shadow-sm"
            >
              <option value="all">All ISPs (Global List)</option>
              {tenantsList.map((t) => (
                <option key={t.tenantId} value={String(t.tenantId)}>
                  {t.tenantName} ({t.tenantCode || `ID: ${t.tenantId}`})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

        {/* Add & Edit MikroTik Server Modals */}
        {showAddModal && renderRouterModal('add')}
        {showEditModal && editingDevice && renderRouterModal('edit')}

        {/* Router Diagnostics Modal */}
        {selectedRouterForDiag && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl max-h-[92dvh] overflow-hidden flex flex-col">
              {/* Header */}
              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="p-2 sm:p-2.5 bg-emerald-500/20 border border-emerald-500/30 rounded-xl text-emerald-400 shrink-0">
                    <Activity className="w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base sm:text-xl font-bold tracking-tight break-words">
                        {diagData?.identity || selectedRouterForDiag.deviceName}
                      </h2>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-700/80 text-slate-300 font-mono">
                        {diagData?.model || selectedRouterForDiag.vendor.toUpperCase()}
                      </span>
                      {diagStatus === 'online' && !diagIsPaused && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                          Live Stream ({formatCountdown(diagSecondsLeft)})
                        </span>
                      )}
                      {diagIsPaused && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          <span className="w-2 h-2 rounded-full bg-amber-400" />
                          Auto-Paused (5m reached)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 font-mono mt-0.5 break-all">
                      {selectedRouterForDiag.managementIp}:{selectedRouterForDiag.managementPort}
                      {selectedRouterForDiag.winboxPort ? ` • Winbox: ${selectedRouterForDiag.winboxPort}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    onClick={handleRefreshDiagnostics}
                    disabled={diagLoading}
                    className="p-2 px-3 min-h-[36px] bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition-all disabled:opacity-50 flex items-center gap-1.5 text-xs font-semibold shadow-md active:scale-95 whitespace-nowrap"
                    title={diagIsPaused ? "Click to restart 5-minute live stream" : "Refresh live stats"}
                  >
                    <RefreshCw className={`w-4 h-4 ${diagLoading ? 'animate-spin' : ''}`} />
                    <span>{diagIsPaused ? 'Resume Live' : 'Refresh'}</span>
                  </button>
                  <button
                    onClick={handleCloseDiagnostics}
                    className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-6 flex-1 min-h-0">
                {/* 5-Minute Auto-Pause Notice Banner */}
                {diagIsPaused && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-500 flex-shrink-0" />
                      <span>
                        <strong>Auto-refresh paused:</strong> 5-minute live monitoring limit reached to preserve router CPU. Click <strong>Resume Live</strong> to start another 5 minutes.
                      </span>
                    </div>
                    <button
                      onClick={handleRefreshDiagnostics}
                      className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold rounded-lg text-xs transition-all shadow-sm active:scale-95 flex-shrink-0"
                    >
                      Resume Live
                    </button>
                  </div>
                )}

                {/* Status Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      Connection State:
                    </span>
                    {diagLoading && !diagData ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                        Connecting to RouterOS API...
                      </span>
                    ) : diagStatus === 'online' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        ONLINE (1 Persistent API Session)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 border border-red-300 dark:border-red-700">
                        <span className="w-2 h-2 rounded-full bg-red-500" />
                        OFFLINE
                      </span>
                    )}
                  </div>

                  {diagData && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                      <span>ROS {diagData.version}</span>
                      <span className="text-slate-300 dark:text-slate-600">•</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-sans font-semibold">1 Active Session</span>
                    </div>
                  )}
                </div>

                {/* Offline Warning Banner */}
                {diagStatus === 'offline' && !diagLoading && (
                  <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-semibold text-red-800 dark:text-red-300">
                        {diagError || 'Router unreachable or API disabled'}
                      </p>
                      <p className="mt-1 text-xs text-red-700 dark:text-red-400/90 leading-relaxed">
                        Unable to establish connection to <strong>{selectedRouterForDiag.managementIp}:{selectedRouterForDiag.managementPort}</strong>.
                        Please ensure the <code>api</code> service is enabled in MikroTik (<em>IP → Services</em>) and API port matches the configured management port.
                      </p>
                    </div>
                  </div>
                )}

                {/* Loading State Spinner */}
                {diagLoading && !diagData && (
                  <div className="py-16 text-center space-y-3">
                    <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      Reading system resource counters & active sessions...
                    </p>
                  </div>
                )}

                {/* Live Diagnostic Data */}
                {diagData && (
                  <>
                    {/* Top 4 Stat Cards */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5">
                      {/* Active PPPoE Users */}
                      <div className="p-3 sm:p-4 min-w-0 rounded-xl bg-gradient-to-br from-indigo-50 to-blue-50 dark:from-indigo-950/30 dark:to-blue-950/30 border border-indigo-100 dark:border-indigo-900/40 shadow-sm">
                        <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400 mb-2">
                          <Users className="w-5 h-5" />
                          <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-indigo-200/60 dark:bg-indigo-900/60">Live</span>
                        </div>
                        <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                          {diagData.active_pppoe_users}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                          Active PPPoE Users
                        </div>
                      </div>

                      {/* System Uptime */}
                      <div className="p-3 sm:p-4 min-w-0 rounded-xl bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/30 border border-emerald-100 dark:border-emerald-900/40 shadow-sm">
                        <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 mb-2">
                          <Clock className="w-5 h-5" />
                          <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-emerald-200/60 dark:bg-emerald-900/60">Uptime</span>
                        </div>
                        <div className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate" title={diagData.uptime}>
                          {formatRouterUptime(diagData.uptime)}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                          Continuous Running
                        </div>
                      </div>

                      {/* RouterOS Version */}
                      <div className="p-3 sm:p-4 min-w-0 rounded-xl bg-gradient-to-br from-sky-50 to-cyan-50 dark:from-sky-950/30 dark:to-cyan-950/30 border border-sky-100 dark:border-sky-900/40 shadow-sm">
                        <div className="flex items-center justify-between text-sky-600 dark:text-sky-400 mb-2">
                          <Server className="w-5 h-5" />
                          <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-sky-200/60 dark:bg-sky-900/60">OS</span>
                        </div>
                        <div className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate" title={diagData.version}>
                          {diagData.version}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                          RouterOS Version
                        </div>
                      </div>

                      {/* CPU Architecture */}
                      <div className="p-3 sm:p-4 min-w-0 rounded-xl bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border border-amber-100 dark:border-amber-900/40 shadow-sm">
                        <div className="flex items-center justify-between text-amber-600 dark:text-amber-400 mb-2">
                          <Cpu className="w-5 h-5" />
                          <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">CPU</span>
                        </div>
                        <div className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                          {diagData.cpu_cores} Cores
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5 truncate">
                          {diagData.cpu_arch || 'Hardware Cores'}
                        </div>
                      </div>
                    </div>

                    {/* Hardware Utilization Bars */}
                    <div className="space-y-4 p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
                      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <Activity className="w-4 h-4 text-blue-500" />
                        Hardware Resource Utilization
                      </h3>

                      {/* CPU Load Progress */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-semibold">
                          <span className="text-slate-700 dark:text-slate-300">CPU Load</span>
                          <span className={diagData.cpu_load > 80 ? 'text-red-500' : diagData.cpu_load > 50 ? 'text-amber-500' : 'text-emerald-500'}>
                            {diagData.cpu_load}%
                          </span>
                        </div>
                        <div className="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-500 rounded-full ${
                              diagData.cpu_load > 80 ? 'bg-red-500' : diagData.cpu_load > 50 ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, diagData.cpu_load))}%` }}
                          />
                        </div>
                      </div>

                      {/* RAM Usage Progress */}
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap justify-between gap-1 text-xs font-semibold">
                          <span className="text-slate-700 dark:text-slate-300">Memory (RAM)</span>
                          <span className="text-slate-500 dark:text-slate-400 font-normal">
                            {diagData.free_ram} free / {diagData.total_ram} ({diagData.ram_usage_percent}% used)
                          </span>
                        </div>
                        <div className="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-500 rounded-full ${
                              diagData.ram_usage_percent > 85 ? 'bg-red-500' : diagData.ram_usage_percent > 65 ? 'bg-amber-500' : 'bg-blue-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, diagData.ram_usage_percent))}%` }}
                          />
                        </div>
                      </div>

                      {/* HDD Usage Progress */}
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap justify-between gap-1 text-xs font-semibold">
                          <span className="text-slate-700 dark:text-slate-300">Storage (HDD)</span>
                          <span className="text-slate-500 dark:text-slate-400 font-normal">
                            {diagData.free_hdd} free / {diagData.total_hdd} ({diagData.hdd_usage_percent}% used)
                          </span>
                        </div>
                        <div className="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-500 rounded-full ${
                              diagData.hdd_usage_percent > 90 ? 'bg-red-500' : diagData.hdd_usage_percent > 75 ? 'bg-amber-500' : 'bg-purple-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, diagData.hdd_usage_percent))}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Router Identity & Specs Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                      <div className="p-3 min-w-0 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-400 font-medium">Board Model</span>
                        <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 break-words">{diagData.model}</p>
                      </div>
                      <div className="p-3 min-w-0 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-400 font-medium">Identity Name</span>
                        <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 break-words">{diagData.identity}</p>
                      </div>
                      <div className="p-3 min-w-0 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-400 font-medium">API Port</span>
                        <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 font-mono">{selectedRouterForDiag.managementPort}</p>
                      </div>
                      <div className="p-3 min-w-0 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-400 font-medium">Winbox Port</span>
                        <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 font-mono">{selectedRouterForDiag.winboxPort || '8291'}</p>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRouterForDiag(null);
                    setDiagData(null);
                    setDiagError(null);
                  }}
                  className="px-5 py-2 min-h-[38px] bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 font-semibold rounded-xl text-sm transition-all"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading && (
          <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-lg rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-xl p-12">
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-gradient-to-r from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-800 rounded-xl animate-pulse" />
              ))}
            </div>
          </div>
        )}

        {/* Error State */}
        {error && !isLoading && (
          <div className="bg-gradient-to-r from-red-50 to-rose-50 dark:from-red-900/20 dark:to-rose-900/20 border border-red-200 dark:border-red-800 rounded-2xl p-6 shadow-lg">
            <p className="text-sm font-semibold text-red-800 dark:text-red-300">{error}</p>
          </div>
        )}

        {/* Devices Search & Filter Toolbar + Table / Mobile Cards */}
        {!isLoading && !error && devices.length > 0 && (() => {
          const hasActiveFilter = searchQuery.trim() !== '' || statusFilter !== 'all';
          const renderMoreMenuItems = (device: NetworkDevice) => (
            <>
              {/* Live Diagnostics Action */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleOpenDiagnostics(device);
                }}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors flex items-center gap-2 font-medium border-b border-slate-100 dark:border-slate-700"
              >
                <Activity className="w-4 h-4 text-emerald-500" />
                <span>View Live Stats</span>
              </button>

              {/* Ping Controls Section */}
              <div className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Ping Controls
              </div>

              <button
                onClick={() => handlePingNow(device)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors flex items-center gap-2"
              >
                <svg className="w-5 h-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                <span>Ping Now</span>
              </button>

              <button
                onClick={() => handleSetPingInterval(device)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors flex items-center gap-2"
              >
                <svg className="w-5 h-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>Set Ping Interval</span>
                {device.customPingInterval && (
                  <span className="ml-auto text-xs text-slate-500">({device.customPingInterval}s)</span>
                )}
              </button>

              {device.customPingInterval && (
                <button
                  onClick={() => handleResetPingInterval(device)}
                  className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors flex items-center gap-2"
                >
                  <svg className="w-5 h-5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span>Reset to Default (10s)</span>
                </button>
              )}

              <div className="border-t border-slate-200 dark:border-slate-700 my-0.5"></div>

              {/* Device Actions Section */}
              <div className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Device Actions
              </div>
              {/* Restart */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.RESTART);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.RESTART}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.RESTART}`) ? (
                  <>
                    <svg className="animate-spin w-5 h-5 text-slate-500" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    <span>Restart</span>
                  </>
                )}
              </button>

              {/* DNS Flush */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.DNS_FLUSH);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.DNS_FLUSH}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.DNS_FLUSH}`) ? (
                  <>
                    <svg className="animate-spin w-5 h-5 text-slate-500" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                    </svg>
                    <span>DNS Flush</span>
                  </>
                )}
              </button>

              {/* Create Backup */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.CREATE_BACKUP);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.CREATE_BACKUP}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
                </svg>
                <span>Create Backup</span>
              </button>

              {/* Sync Customers */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.SYNC_CLIENTS);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.SYNC_CLIENTS}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                <span>Sync Customers</span>
              </button>

              {device.connectionMode === 'vpn_tunnel' && (
                <button
                  onClick={() => {
                    setOpenPingMenuId(null);
                    handleOpenVpnScriptModal(String(device.networkDeviceId));
                  }}
                  className="w-full px-3 py-1.5 text-left text-sm text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors flex items-center gap-2 font-medium"
                >
                  <Shield className="w-4 h-4 text-emerald-500" />
                  <span>VPN Setup Script</span>
                </button>
              )}

              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  setSyslogRouterId(String(device.networkDeviceId));
                  setShowSyslogModal(true);
                }}
                className="w-full px-3 py-1.5 text-left text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors flex items-center gap-2"
              >
                <Zap className="w-4 h-4 text-blue-500" />
                <span>Syslog Setup</span>
              </button>

              <div className="border-t border-slate-200 dark:border-slate-700 my-1"></div>

              {/* PPP Server Troubleshoot */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.PPP_SERVER_TROUBLESHOOT);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.PPP_SERVER_TROUBLESHOOT}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                <span>PPP Server Troubleshoot</span>
              </button>

              {/* PPP MAC Bind All */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.PPP_MAC_BIND_ALL);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.PPP_MAC_BIND_ALL}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-purple-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
                <span>PPP MAC Bind All</span>
              </button>

              {/* PPP MAC Unbind All */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.PPP_MAC_UNBIND_ALL);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.PPP_MAC_UNBIND_ALL}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-purple-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                </svg>
                <span>PPP MAC Unbind All</span>
              </button>

              {isHotspotEnabled && (
                <>
                  <div className="border-t border-slate-200 dark:border-slate-700 my-1"></div>
                  <button
                    onClick={() => {
                      setOpenPingMenuId(null);
                      handleAction(device, MikroTikAction.HOTSPOT_TROUBLESHOOT);
                    }}
                    disabled={device.status !== 'active'}
                    className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="w-5 h-5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                    </svg>
                    <span>Hotspot Troubleshoot</span>
                  </button>
                  <button
                    onClick={() => {
                      setOpenPingMenuId(null);
                      handleAction(device, MikroTikAction.HS_DISABLE_DNS_REDIRECT);
                    }}
                    disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.HS_DISABLE_DNS_REDIRECT}`)}
                    className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="w-5 h-5 text-orange-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                    </svg>
                    <span>HS Disable DNS Redirect</span>
                  </button>
                  <button
                    onClick={() => {
                      setOpenPingMenuId(null);
                      handleAction(device, MikroTikAction.HOTSPOT_ADDRESS_LIST);
                    }}
                    disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.HOTSPOT_ADDRESS_LIST}`)}
                    className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="w-5 h-5 text-cyan-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                    <span>Hotspot Address List</span>
                  </button>
                  <button
                    onClick={() => {
                      setOpenPingMenuId(null);
                      handleAction(device, MikroTikAction.HOTSPOT_UPDATE_CONFIG_JS);
                    }}
                    disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.HOTSPOT_UPDATE_CONFIG_JS}`)}
                    className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="w-5 h-5 text-cyan-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    <span>Hotspot Update config.js</span>
                  </button>
                </>
              )}

              <div className="border-t border-slate-200 dark:border-slate-700 my-1"></div>

              {/* Bind API IP */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleAction(device, MikroTikAction.BIND_API_IP);
                }}
                disabled={device.status !== 'active' || loadingActions.has(`${device.networkDeviceId}-${MikroTikAction.BIND_API_IP}`)}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-teal-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
                <span>Bind API IP</span>
              </button>

              {/* Copy Packages */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  navigate('/dashboard/network/package-copy', { state: { sourceDevice: device } });
                }}
                disabled={device.status !== 'active'}
                className="w-full px-3 py-1.5 text-left text-sm text-slate-700 dark:text-slate-300 hover:bg-pink-50 dark:hover:bg-pink-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-pink-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                <span>Copy Packages</span>
              </button>

              {/* Disable */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleDisable(device);
                }}
                disabled={device.status !== 'active'}
                className="w-full px-3 py-1.5 text-left text-sm text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                </svg>
                <span>Disable</span>
              </button>
              {/* Delete permanently */}
              <button
                onClick={() => {
                  setOpenPingMenuId(null);
                  handleDeletePermanent(device);
                }}
                className="w-full px-3 py-1.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors flex items-center gap-2"
              >
                <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                <span>Delete</span>
              </button>
            </>
          );

          return (
          <div className="space-y-3 sm:space-y-4">
            {/* Search & Status Filter Bar */}
            <div className="bg-white/90 dark:bg-slate-800/80 backdrop-blur-md rounded-2xl border border-slate-200/70 dark:border-slate-700/70 p-3 sm:p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="relative flex-1 min-w-0">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search router name, code, IP, VPN IP, DNS, or username..."
                  aria-label="Search MikroTik routers"
                  className="w-full pl-10 pr-9 py-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | NetworkDevice['status'])}
                  aria-label="Filter routers by status"
                  className="flex-1 sm:flex-none min-w-[130px] min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all cursor-pointer"
                >
                  <option value="all">All Status ({devices.length})</option>
                  <option value="active">Active</option>
                  <option value="offline">Offline</option>
                  <option value="inactive">Inactive</option>
                  <option value="maintenance">Maintenance</option>
                </select>

                <span className="text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70 whitespace-nowrap">
                  {hasActiveFilter ? `${sortedDevices.length} of ${devices.length}` : `${devices.length} Routers`}
                </span>

                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                    }}
                    className="px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

          <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-lg rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-xl overflow-hidden">
            {sortedDevices.length === 0 ? (
              <div className="p-8 sm:p-10 text-center space-y-3">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-700/60 text-slate-400">
                  <Search className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    No matching routers found
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                    No MikroTik servers matched your search or status filter.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[36px] rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
            <>
            {/* Mobile Card Layout (< md) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-700">
              {sortedDevices.map((device, idx) => {
                const mKey = `m_${device.networkDeviceId}`;
                return (
                  <div key={mKey} className="p-3.5 sm:p-4 space-y-3 bg-white dark:bg-slate-800">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="text-xs font-mono text-slate-400 shrink-0">#{idx + 1}</span>
                          <button
                            onClick={() => handleOpenDiagnostics(device)}
                            className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate max-w-full text-left"
                          >
                            {device.deviceName}
                          </button>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">({device.deviceCode})</span>
                        </div>
                        {isSaas && device.tenantName && (
                          <div className="mt-1 min-w-0">
                            <span className="inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                              <Building2 className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{device.tenantName}</span>
                            </span>
                          </div>
                        )}
                        {activeClientSyncs[String(device.networkDeviceId)]?.status === 'running' && (
                          <button
                            type="button"
                            onClick={() => setSyncProgressModalDeviceId(String(device.networkDeviceId))}
                            className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors"
                          >
                            <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                            <span>
                              Syncing {activeClientSyncs[String(device.networkDeviceId)].processed ?? 0}/{activeClientSyncs[String(device.networkDeviceId)].totalClients ?? 0} ({activeClientSyncs[String(device.networkDeviceId)].percentage ?? 0}%)
                            </span>
                          </button>
                        )}
                      </div>
                      <div className="shrink-0">
                        <DeviceStatusBadge deviceId={device.networkDeviceId} fallbackStatus={device.status} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2.5 border border-slate-200/60 dark:border-slate-700/60">
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">IP / Tunnel</span>
                        <div className="flex items-center gap-1 font-mono text-slate-700 dark:text-slate-200 min-w-0">
                          <span className="truncate">{device.managementIp || '—'}</span>
                          {device.connectionMode === 'vpn_tunnel' && (
                            <span className="px-1 py-0.5 rounded text-[9px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 shrink-0">VPN</span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Ping</span>
                        <PingStatusIndicator deviceId={device.networkDeviceId} fallbackStatus={device.pingStatus} fallbackLatency={device.latencyMs} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Ports (API / Win / Web)</span>
                        <span className="font-mono text-slate-700 dark:text-slate-300 truncate block">
                          {device.managementPort} / {device.winboxPort || '—'} / {device.webPort || '—'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Username</span>
                        <span className="font-mono text-slate-700 dark:text-slate-300 truncate block">{device.apiUsername || '—'}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <button
                          onClick={() => handleOpenWinboxModal(device)}
                          className="px-2.5 py-1.5 min-h-[36px] bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/60 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Winbox</span>
                        </button>
                        <button
                          onClick={() => handleOpenDiagnostics(device)}
                          className="px-2.5 py-1.5 min-h-[36px] bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                        >
                          <Activity className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Details</span>
                        </button>
                        <button
                          onClick={() => handleEdit(device)}
                          className="px-2.5 py-1.5 min-h-[36px] bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/60 rounded-lg text-xs font-semibold whitespace-nowrap"
                        >
                          Edit
                        </button>
                      </div>
                      <button
                        ref={(el) => (pingMenuRefs.current[mKey] = el)}
                        onClick={() => setOpenPingMenuId(openPingMenuId === mKey ? null : mKey)}
                        className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-lg transition-colors"
                        title="More options"
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
                        </svg>
                      </button>
                      <ActionDropdown
                        isOpen={openPingMenuId === mKey}
                        onClose={() => setOpenPingMenuId(null)}
                        triggerButton={pingMenuRefs.current[mKey]}
                      >
                        {renderMoreMenuItems(device)}
                      </ActionDropdown>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Responsive Desktop / Laptop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[740px]">
                <thead className="bg-gradient-to-r from-slate-50 to-slate-100 dark:from-slate-700/50 dark:to-slate-800/50 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-3 py-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider w-10">SL</th>
                    <SortableTableHeader label="ID" sortKey="deviceCode" currentSort={sortConfig} onSort={handleSort} className="hidden xl:table-cell px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Name" sortKey="deviceName" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Status" sortKey="status" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Ping" sortKey="ping" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="IP" sortKey="managementIp" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="DNS Name" sortKey="dnsName" currentSort={sortConfig} onSort={handleSort} className="hidden 2xl:table-cell px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="API Port" sortKey="managementPort" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider whitespace-nowrap" />
                    <SortableTableHeader label="WinPort" sortKey="winboxPort" currentSort={sortConfig} onSort={handleSort} className="hidden 2xl:table-cell px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="WebPort" sortKey="webPort" currentSort={sortConfig} onSort={handleSort} className="hidden 2xl:table-cell px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Username" sortKey="apiUsername" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <th className="hidden 2xl:table-cell px-3 py-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">Password</th>
                    <th className="sticky right-0 z-10 bg-slate-100 dark:bg-slate-800 px-3 py-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider whitespace-nowrap shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.08)]">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-slate-800 divide-y divide-slate-200 dark:divide-slate-700">
                  {sortedDevices.map((device, idx) => (
                    <tr key={device.networkDeviceId} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition-colors">
                      <td className="px-3 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="hidden xl:table-cell px-3 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap" title={device.deviceCode}>
                        {device.deviceCode}
                      </td>
                      <td className="px-3 py-3.5 text-sm font-medium text-slate-900 dark:text-slate-100 max-w-[180px]" title={device.deviceName}>
                        <button
                          onClick={() => handleOpenDiagnostics(device)}
                          className="hover:text-blue-600 dark:hover:text-blue-400 font-semibold text-left transition-colors flex items-center gap-1.5 group truncate max-w-full"
                          title="Click to view real-time diagnostics"
                        >
                          <span className="truncate">{device.deviceName}</span>
                          <span className="hidden 2xl:inline-block opacity-0 group-hover:opacity-100 text-xs px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-normal transition-opacity">Stats</span>
                        </button>
                        {isSaas && device.tenantName && (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800" title={`ISP: ${device.tenantName} (${device.tenantCode || device.tenantId})`}>
                              <Building2 className="w-2.5 h-2.5 flex-shrink-0" />
                              <span className="truncate max-w-[130px]">{device.tenantName}</span>
                            </span>
                          </div>
                        )}
                        {activeClientSyncs[String(device.networkDeviceId)]?.status === 'running' && (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={() => setSyncProgressModalDeviceId(String(device.networkDeviceId))}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors"
                              title="Click to open live sync progress"
                            >
                              <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                              <span>
                                Syncing {activeClientSyncs[String(device.networkDeviceId)].processed ?? 0}/{activeClientSyncs[String(device.networkDeviceId)].totalClients ?? 0} ({activeClientSyncs[String(device.networkDeviceId)].percentage ?? 0}%)
                              </span>
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <DeviceStatusBadge
                          deviceId={device.networkDeviceId}
                          fallbackStatus={device.status}
                        />
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <PingStatusIndicator 
                          deviceId={device.networkDeviceId} 
                          fallbackStatus={device.pingStatus} 
                          fallbackLatency={device.latencyMs} 
                        />
                      </td>
                      <td className="px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap" title={device.managementIp || undefined}>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono">{device.managementIp || '—'}</span>
                          {device.connectionMode === 'vpn_tunnel' && (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0"
                              title="Connected via Static SSTP VPN Tunnel"
                            >
                              VPN
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="hidden 2xl:table-cell px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 max-w-[160px] truncate" title={device.dnsName || undefined}>
                        {device.dnsName || '—'}
                      </td>
                      <td className="px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 font-mono whitespace-nowrap">
                        {device.managementPort}
                      </td>
                      <td className="hidden 2xl:table-cell px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 font-mono whitespace-nowrap">
                        {device.winboxPort || '—'}
                      </td>
                      <td className="hidden 2xl:table-cell px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 font-mono whitespace-nowrap">
                        {device.webPort || '—'}
                      </td>
                      <td className="px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 max-w-[140px] truncate" title={device.apiUsername || undefined}>
                        {device.apiUsername || '—'}
                      </td>
                      <td className="hidden 2xl:table-cell px-3 py-3.5 text-sm text-slate-600 dark:text-slate-400 font-mono max-w-[110px] truncate">
                        {device.apiPassword || '******'}
                      </td>
                      <td className="sticky right-0 z-10 bg-white dark:bg-slate-800 px-3 py-3.5 text-sm whitespace-nowrap shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.08)]">
                        <div className="flex items-center gap-1.5">
                          {/* Remote Winbox Access Button */}
                          <button
                            onClick={() => handleOpenWinboxModal(device)}
                            className="p-1.5 px-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/60 rounded-lg transition-all flex items-center gap-1 text-xs font-semibold shadow-sm"
                            title="Open Winbox Access (Auto Port-Forward & Sync)"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span className="hidden xl:inline">Winbox</span>
                          </button>

                          {/* Live Diagnostics Button */}
                          <button
                            onClick={() => handleOpenDiagnostics(device)}
                            className="p-1.5 px-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 rounded-lg transition-all flex items-center gap-1 text-xs font-semibold shadow-sm"
                            title="View Real-Time Hardware & Session Status"
                          >
                            <Activity className="w-3.5 h-3.5 text-emerald-500" />
                            <span className="hidden xl:inline">Details</span>
                          </button>

                          {/* Edit Button */}
                          <button
                            onClick={() => handleEdit(device)}
                            className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                            title="Edit Server"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>

                          {/* Three-dot Menu */}
                          <div className="relative">
                            <button
                              ref={(el) => (pingMenuRefs.current[device.networkDeviceId] = el)}
                              onClick={() => setOpenPingMenuId(openPingMenuId === device.networkDeviceId ? null : device.networkDeviceId)}
                              className="p-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                              title="More options"
                            >
                              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                                <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
                              </svg>
                            </button>

                            <ActionDropdown
                              isOpen={openPingMenuId === device.networkDeviceId}
                              onClose={() => setOpenPingMenuId(null)}
                              triggerButton={pingMenuRefs.current[device.networkDeviceId]}
                            >
                              {renderMoreMenuItems(device)}
                            </ActionDropdown>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
            )}
          </div>
          </div>
          );
        })()}

        {/* Empty State */}
        {!isLoading && !error && devices.length === 0 && (
          <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-lg rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-xl p-12 text-center">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900/30 dark:to-indigo-900/30 mb-6">
              <svg className="w-10 h-10 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
              </svg>
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-2">No MikroTik servers found</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">Get started by adding your first MikroTik server.</p>
            <button
              onClick={() => {
                resetForm();
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-all shadow-sm hover:shadow active:scale-95"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
              </svg>
              <span>Add Server</span>
            </button>
          </div>
        )}

        <SyslogSetupModal
          isOpen={showSyslogModal}
          onClose={() => setShowSyslogModal(false)}
          routers={syslogRouters}
          initialRouterId={syslogRouterId}
          onConfigured={() => loadDevices(selectedTenantFilter)}
        />

        {/* Remote MikroTik SSTP VPN Setup Script Modal */}
        {showVpnScriptModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[92dvh] overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-start sm:items-center justify-between gap-2.5 bg-slate-50/70 dark:bg-slate-900/80 shrink-0">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                      Remote MikroTik SSTP VPN Setup
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                      {vpnScriptData?.deviceName || 'Router'} · Static VPN IP:{' '}
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {vpnScriptData?.vpnIp || '—'}
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVpnScriptModal(false)}
                  className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-4 flex-1">
                {isLoadingVpnModal || !vpnScriptData ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-3">
                    <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">Generating static VPN script...</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5 text-xs">
                      <div className="p-3 min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-400 block">VPN Hostname</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 truncate block mt-0.5">
                          {vpnScriptData.vpnPublicDomain}:{vpnScriptData.vpnSstpPort}
                        </span>
                      </div>
                      <div className="p-3 min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-400 block">Static Tunnel IP</span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 truncate block mt-0.5">
                          {vpnScriptData.vpnIp}
                        </span>
                      </div>
                      <div className="p-3 min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-400 block">API Port (Auto)</span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400 block mt-0.5">
                          {vpnScriptData.apiPort || 'Auto'}
                        </span>
                      </div>
                      <div className="p-3 min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-400 block">Tunnel User</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 truncate block mt-0.5">
                          {vpnScriptData.vpnUsername}
                        </span>
                      </div>
                      <div className="col-span-2 sm:col-span-1 p-3 min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-400 block">Tunnel State</span>
                        <span
                          className={`font-bold inline-flex items-center gap-1.5 mt-0.5 ${
                            vpnScriptData.tunnel?.connected
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              vpnScriptData.tunnel?.connected ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          {vpnScriptData.tunnel?.connected ? 'Connected' : 'Waiting'}
                        </span>
                      </div>
                    </div>

                    {vpnScriptData.tunnel?.connected && vpnScriptData.tunnel.data && (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">Active SSTP Session Confirmed</span>
                        <span className="font-mono">
                          Remote WAN: {vpnScriptData.tunnel.data.callerId || '—'} · Uptime: {vpnScriptData.tunnel.data.uptime || '—'}
                        </span>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <Terminal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          Paste into the Remote ISP MikroTik Terminal (ROS v6 &amp; v7)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const cleanScript = (vpnScriptData.script || '').replace(/\r\n/g, '\n').trimEnd() + '\n';
                            navigator.clipboard.writeText(cleanScript);
                            setCopiedVpnScript(true);
                            toast.success('VPN setup script copied');
                            setTimeout(() => setCopiedVpnScript(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                        >
                          {copiedVpnScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedVpnScript ? 'Copied' : 'Copy Script'}</span>
                        </button>
                      </div>
                      <pre className="p-4 bg-slate-950 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto border border-slate-800 select-all leading-relaxed max-h-72 overflow-y-auto">
                        {vpnScriptData.script}
                      </pre>
                    </div>
                  </>
                )}
              </div>

              <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleRefreshVpnStatus}
                    disabled={isSyncingVpn || isLoadingVpnModal}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] flex-1 sm:flex-none rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingVpn ? 'animate-spin' : ''}`} />
                    <span>Check Tunnel Status</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncVpnTunnel}
                    disabled={isSyncingVpn || isLoadingVpnModal}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] flex-1 sm:flex-none rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Sync Secret to Hub</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowVpnScriptModal(false)}
                  className="px-5 py-2 min-h-[38px] w-full sm:w-auto rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Customer Sync Progress Modal */}
        {syncProgressModalDeviceId && (() => {
          const syncProg = activeClientSyncs[syncProgressModalDeviceId];
          if (!syncProg) return null;
          const total = syncProg.totalClients ?? 0;
          const processed = syncProg.processed ?? 0;
          const pct = Math.min(100, Math.max(0, syncProg.percentage ?? (total > 0 ? Math.round((processed / total) * 100) : 0)));
          const isRunning = syncProg.status === 'running';
          const isCompleted = syncProg.status === 'completed';
          const isFailed = syncProg.status === 'failed';

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
              <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
                {/* Modal Header */}
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isCompleted
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                        : isFailed
                        ? 'bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                        : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                    }`}>
                      {isCompleted ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : isFailed ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : (
                        <RefreshCw className="w-5 h-5 animate-spin" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {isCompleted ? 'Customer Sync Completed' : isFailed ? 'Customer Sync Failed' : 'Syncing Customers'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {syncProg.deviceName || `Router #${syncProgressModalDeviceId}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSyncProgressModalDeviceId(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    title={isRunning ? 'Run in background' : 'Close'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-5 space-y-4">
                  {/* Live Progress Counter & Bar */}
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {processed.toLocaleString()} <span className="text-sm font-medium text-slate-400">/ {total.toLocaleString()} Customers</span>
                      </span>
                      <span className={`text-sm font-bold tabular-nums ${
                        isCompleted
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isFailed
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-indigo-600 dark:text-indigo-400'
                      }`}>
                        {pct}%
                      </span>
                    </div>

                    <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden border border-slate-200/70 dark:border-slate-700/70">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isCompleted
                            ? 'bg-emerald-500'
                            : isFailed
                            ? 'bg-red-500'
                            : 'bg-gradient-to-r from-indigo-500 via-blue-500 to-cyan-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Step & Active Username */}
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 break-words">
                      {isFailed ? (syncProg.error || syncProg.step || 'Synchronization failed.') : (syncProg.step || 'Processing...')}
                    </p>
                    {isRunning && syncProg.currentUsername && (
                      <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 truncate">
                        Current PPPoE: {syncProg.currentUsername}
                      </p>
                    )}
                    {typeof syncProg.durationSeconds === 'number' && (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        Elapsed: {syncProg.durationSeconds}s
                      </p>
                    )}
                  </div>

                  {/* Live Breakdown Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 text-center">
                      <div className="text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {syncProg.createdCount ?? 0}
                      </div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600/80 dark:text-emerald-400/80">
                        New
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-800/50 text-center">
                      <div className="text-sm font-bold tabular-nums text-blue-700 dark:text-blue-300">
                        {syncProg.updatedCount ?? 0}
                      </div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-blue-600/80 dark:text-blue-400/80">
                        Updated
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 text-center">
                      <div className="text-sm font-bold tabular-nums text-slate-700 dark:text-slate-200">
                        {syncProg.unchangedCount ?? 0}
                      </div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Unchanged
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-800/50 text-center">
                      <div className="text-sm font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                        {syncProg.onlineCount ?? 0}
                      </div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600/80 dark:text-indigo-400/80">
                        Online
                      </div>
                    </div>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-end gap-2">
                  {isRunning ? (
                    <button
                      type="button"
                      onClick={() => setSyncProgressModalDeviceId(null)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                    >
                      Run in Background
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSyncProgressModalDeviceId(null)}
                      className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors"
                    >
                      Done
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        <RemoteWinboxModal
          isOpen={showWinboxModal}
          isLoading={isOpeningWinbox}
          isClosing={isClosingWinbox}
          isSyncing={isSyncingWinbox}
          deviceName={winboxTargetDevice?.deviceName}
          data={winboxModalData}
          onClose={() => setShowWinboxModal(false)}
          onCloseRemotePort={handleCloseRemoteWinbox}
          onSyncRemotePort={handleSyncRemoteWinbox}
        />
      </div>
  );
}
