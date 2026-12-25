import { useState, useEffect, useRef, useMemo, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastContext } from '@/contexts/ToastContext';
import { networkService } from '@/services/network.service';
import {
  NetworkDevice,
  CreateOltDevicePayload,
  UpdateNetworkDevicePayload,
} from '@/types/network.types';
import { showDeleteConfirm, showSuccess, showError, showConfirm, showLoading, closeAlert, Swal, escapeHtml } from '@/lib/swal';
import { ActionDropdown } from '@/components/ui/ActionDropdown';
import { usePingStatus } from '@/hooks/usePingStatus';
import { usePingStatusStore } from '@/stores/pingStatusStore';
import { PageHeader, SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';
import {
  Lock,
  Zap,
  Radio,
  Key,
  RefreshCw,
  X,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Terminal,
  Building2,
  Search,
  Cpu,
  Clock,
  Server,
  Pencil,
  MoreVertical,
  Activity,
  RotateCcw,
  Power,
  Trash2,
  Check,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useTenantStore } from '@/stores/tenantStore';
import { tenantsService } from '@/services/tenants.service';
import { oltCronService } from '@/services/oltCron.service';
import { Tenant } from '@/types/tenant.types';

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

export default function OltPage() {
  const navigate = useNavigate();
  const toast = useToastContext();
  const { user } = useAuthStore();
  const { selectedTenant, setSelectedTenant } = useTenantStore();
  const isSaas = user?.user_type === 'saas' || user?.role_code === 'saas_admin' || (user as any)?.role === 'saas_admin';
  const [tenantsList, setTenantsList] = useState<Tenant[]>([]);
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>(() => {
    return selectedTenant?.tenantId || 'all';
  });
  const [devices, setDevices] = useState<NetworkDevice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingDevice, setEditingDevice] = useState<NetworkDevice | null>(null);
  const [openPingMenuId, setOpenPingMenuId] = useState<string | null>(null);
  const pingMenuRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { setPingStatus } = usePingStatusStore();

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

  const [formData, setFormData] = useState<CreateOltDevicePayload & {
    vendor?: string;
    ponType?: string;
    totalPonPorts?: number;
    managementPort?: number;
    webPort?: number;
    snmpCommunity?: string;
    snmpPort?: number;
    apiPassword?: string;
  }>({
    deviceCode: '',
    deviceName: '',
    vendor: 'vsol',
    ponType: 'gpon',
    totalPonPorts: 8,
    managementIp: '',
    dnsName: '',
    managementPort: 23,
    webPort: 80,
    snmpCommunity: 'public',
    snmpPort: 161,
    apiUsername: 'admin',
    apiPassword: '',
    isProduction: true,
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [bdcomMode, setBdcomMode] = useState<'web' | 'telnet'>('web');

  // Pre-flight Connection & Login Testing States
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [isTestingLogin, setIsTestingLogin] = useState(false);
  const [testResult, setTestResult] = useState<{
    type: 'ping' | 'login';
    success: boolean;
    message: string;
    latencyMs?: number | null;
  } | null>(null);

  const handleTestPing = async (targetForm: typeof formData) => {
    if (!targetForm.managementIp) {
      toast.error('Please enter Management IP address first');
      return;
    }
    setIsTestingPing(true);
    setTestResult(null);
    try {
      const res = await networkService.testDeviceConnection({
        testType: 'ping',
        deviceType: 'olt',
        vendor: targetForm.vendor || 'vsol',
        managementIp: targetForm.managementIp,
        managementPort: targetForm.vendor === 'bdcom' && bdcomMode === 'web' ? 0 : (targetForm.managementPort ?? 23),
        webPort: targetForm.vendor === 'bdcom' && bdcomMode === 'telnet' ? 0 : (targetForm.webPort ?? getDefaultWebPort(targetForm.vendor, bdcomMode)),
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

  const handleTestLogin = async (targetForm: typeof formData) => {
    if (!targetForm.managementIp) {
      toast.error('Please enter Management IP address first');
      return;
    }
    if (!targetForm.apiUsername?.trim()) {
      toast.error('Please enter CLI/API Username first');
      return;
    }
    if (!editingDevice && !targetForm.apiPassword) {
      toast.error('Please enter CLI/API Password first');
      return;
    }
    setIsTestingLogin(true);
    setTestResult(null);
    try {
      const res = await networkService.testDeviceConnection({
        testType: 'login',
        deviceType: 'olt',
        deviceId: editingDevice?.networkDeviceId,
        vendor: targetForm.vendor || 'vsol',
        managementIp: targetForm.managementIp,
        managementPort: targetForm.vendor === 'bdcom' && bdcomMode === 'web' ? 0 : (targetForm.managementPort ?? 23),
        webPort: targetForm.vendor === 'bdcom' && bdcomMode === 'telnet' ? 0 : (targetForm.webPort ?? getDefaultWebPort(targetForm.vendor, bdcomMode)),
        apiUsername: targetForm.apiUsername,
        apiPassword: targetForm.apiPassword,
      });
      setTestResult({
        type: 'login',
        success: res.success,
        message: res.message,
      });
      if (res.success) {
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

  useEffect(() => {
    loadDevices(selectedTenantFilter);
  }, [selectedTenantFilter]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter((d) => {
      const haystack = [
        d.deviceName,
        d.deviceCode,
        d.managementIp,
        d.vendor,
        d.ponType,
        d.status,
        isSaas ? d.tenantName : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [devices, searchQuery, isSaas]);

  const { sortConfig, handleSort, sortedRows: sortedDevices } = useTableSort(filteredDevices, {
    accessors: {
      ping: (d) => d.pingLatencyMs ?? 999999,
      vendor: (d) => `${d.vendor || ''} ${d.ponType || ''}`,
    },
  });

  const deviceIds = useMemo(() => devices.map((d) => d.networkDeviceId), [devices]);
  const minInterval = useMemo(() => {
    const intervals = devices
      .map((d) => d.customPingInterval)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    return intervals.length > 0 ? Math.min(...intervals) : 10;
  }, [devices]);

  usePingStatus(deviceIds, devices.length > 0, minInterval);

  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncingDeviceIds, setSyncingDeviceIds] = useState<Record<string, boolean>>({});
  const [showSyncAllModal, setShowSyncAllModal] = useState(false);
  const [syncAllState, setSyncAllState] = useState<'syncing' | 'completed' | 'error'>('syncing');
  const [syncAllMessage, setSyncAllMessage] = useState('Dispatching synchronization to all active OLT devices...');
  const [syncAllSeconds, setSyncAllSeconds] = useState(0);

  useEffect(() => {
    if (!showSyncAllModal || syncAllState !== 'syncing') return;
    setSyncAllSeconds(0);
    const t = window.setInterval(() => setSyncAllSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [showSyncAllModal, syncAllState]);

  const oltPollTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const isOltMountedRef = useRef(true);

  useEffect(() => {
    isOltMountedRef.current = true;
    return () => {
      isOltMountedRef.current = false;
      oltPollTimersRef.current.forEach((t) => clearTimeout(t));
      oltPollTimersRef.current.clear();
    };
  }, []);

  const monitorOltSync = (deviceId: string, deviceName: string) => {
    setSyncingDeviceIds((prev) => ({ ...prev, [deviceId]: true }));
    let attempts = 0;
    const tenantSnapshot = selectedTenantFilter;
    const poll = async () => {
      if (!isOltMountedRef.current) return;
      attempts += 1;
      try {
        const statusRes = await networkService.getSyncStatus(deviceId);
        if (!isOltMountedRef.current) return;
        const st = statusRes?.data?.status;
        if (st && st !== 'running') {
          setSyncingDeviceIds((prev) => {
            const next = { ...prev };
            delete next[deviceId];
            return next;
          });
          if (st === 'completed') {
            toast.success(`${deviceName}: Initial OLT sync completed.`);
          } else if (st === 'failed') {
            toast.error(`${deviceName}: ${statusRes?.data?.step || 'Initial OLT sync failed.'}`);
          }
          loadDevices(tenantSnapshot);
          return;
        }
      } catch {
        // Ignore transient polling errors
      }
      if (!isOltMountedRef.current) return;
      if (attempts < 40) {
        const timerId = setTimeout(() => {
          oltPollTimersRef.current.delete(timerId);
          poll();
        }, 3000);
        oltPollTimersRef.current.add(timerId);
      } else {
        setSyncingDeviceIds((prev) => {
          const next = { ...prev };
          delete next[deviceId];
          return next;
        });
      }
    };
    const initTimer = setTimeout(() => {
      oltPollTimersRef.current.delete(initTimer);
      poll();
    }, 3000);
    oltPollTimersRef.current.add(initTimer);
  };

  const handleSyncAllOlts = async () => {
    if (!isSaas || isSyncingAll) return;
    setIsSyncingAll(true);
    setShowSyncAllModal(true);
    setSyncAllState('syncing');
    setSyncAllMessage('Connecting to active OLT hardware and polling PON optical telemetry...');
    try {
      const res = await oltCronService.runSync(true);
      if (res.success) {
        setSyncAllState('completed');
        setSyncAllMessage(res.message || 'All active OLTs synchronized successfully.');
        loadDevices(selectedTenantFilter);
      } else {
        setSyncAllState('error');
        setSyncAllMessage(res.message || 'Some OLT devices failed to synchronize.');
        loadDevices(selectedTenantFilter);
      }
    } catch (e: any) {
      setSyncAllState('error');
      setSyncAllMessage(e?.response?.data?.message || e?.message || 'Failed to trigger OLT synchronization.');
    } finally {
      setIsSyncingAll(false);
    }
  };

  const loadDevices = async (tenantFilter?: string) => {
    if (devices.length === 0) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }
    setError(null);
    try {
      const activeFilter = tenantFilter !== undefined ? tenantFilter : selectedTenantFilter;
      const response = await networkService.getNetworkDevices('olt', activeFilter);
      const list = response.data || [];
      setDevices(list);
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to load OLT devices';
      setError(errorMessage);
      if (devices.length === 0) toast.error(errorMessage);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  const parseOptionalPort = (raw: string): number | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const parsed = parseInt(trimmed, 10);
    return Number.isNaN(parsed) ? undefined : parsed;
  };

  const getDefaultWebPort = (vendor?: string, mode: 'web' | 'telnet' = 'web'): number => {
    switch (vendor) {
      case 'atop':
        return 2000;
      case 'btpon':
        return 16148;
      case 'focuscom':
        return 2322;
      case 'cdata':
        return 1014;
      case 'bdcom':
        return mode === 'web' ? 2321 : 0;
      default:
        return 80;
    }
  };

  const validateForm = (isEdit = false): boolean => {
    const errors: Record<string, string> = {};
    if (!formData.deviceName.trim()) errors.deviceName = 'Device name is required';
    if (!formData.managementIp.trim()) {
      errors.managementIp = 'Management IP is required';
    } else if (!/^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/.test(formData.managementIp)) {
      errors.managementIp = 'Invalid IP address format';
    }
    const isBdcomWeb = formData.vendor === 'bdcom' && bdcomMode === 'web';
    const isBdcomTelnet = formData.vendor === 'bdcom' && bdcomMode === 'telnet';
    if (!isBdcomWeb) {
      if (!isEdit && formData.managementPort == null) {
        errors.managementPort = 'Telnet / CLI port is required';
      } else if (formData.managementPort != null && (formData.managementPort < 1 || formData.managementPort > 65535)) {
        errors.managementPort = 'Port must be between 1 and 65535';
      }
    }
    if (!isBdcomTelnet) {
      if (!isEdit && formData.webPort == null) {
        errors.webPort = 'Web API port is required';
      } else if (formData.webPort != null && (formData.webPort < 1 || formData.webPort > 65535)) {
        errors.webPort = 'Port must be between 1 and 65535';
      }
    }
    if (!isEdit) {
      if (!formData.apiUsername?.trim()) errors.apiUsername = 'Username is required';
      if (!formData.apiPassword) errors.apiPassword = 'Password is required';
    }
    if (formData.snmpPort != null && (formData.snmpPort < 1 || formData.snmpPort > 65535)) {
      errors.snmpPort = 'Port must be between 1 and 65535';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm(false)) return;

    if (isSaas && !formData.tenantId) {
      toast.error('Please select an ISP for this OLT');
      return;
    }

    setIsSubmitting(true);
    try {
      const addedName = formData.deviceName.trim();
      const createRes: any = await networkService.createOltDevice({
        tenantId: formData.tenantId,
        deviceCode: formData.deviceCode.trim(),
        deviceName: addedName,
        vendor: formData.vendor || 'vsol',
        ponType: formData.ponType || 'gpon',
        totalPonPorts: formData.totalPonPorts || 8,
        managementIp: formData.managementIp.trim(),
        dnsName: formData.dnsName?.trim() || undefined,
        managementPort: formData.vendor === 'bdcom' && bdcomMode === 'web' ? 0 : (formData.managementPort ?? 23),
        webPort: formData.vendor === 'bdcom' && bdcomMode === 'telnet' ? 0 : (formData.webPort ?? getDefaultWebPort(formData.vendor, bdcomMode)),
        snmpCommunity: formData.snmpCommunity?.trim() || 'public',
        snmpPort: formData.snmpPort ?? 161,
        apiUsername: formData.apiUsername?.trim() || undefined,
        apiPassword: formData.apiPassword || undefined,
        isProduction: true,
      });
      const newDeviceId = createRes?.data?.deviceId ? String(createRes.data.deviceId) : '';
      if (newDeviceId) {
        if (!createRes?.syncStarted) {
          networkService.syncOlt(newDeviceId).catch(() => {});
        }
        monitorOltSync(newDeviceId, addedName);
      }
      await showSuccess('Success!', 'OLT device added and synchronization started automatically.', { timer: 1800 });
      setShowAddModal(false);
      resetForm();
      loadDevices();
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || err.message || 'Failed to add OLT';
      await showError('Error!', errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDevice || !validateForm(true)) return;
    setIsSubmitting(true);
    try {
      const payload: UpdateNetworkDevicePayload = {
        deviceName: formData.deviceName.trim(),
        vendor: formData.vendor || 'vsol',
        ponType: formData.ponType || 'gpon',
        totalPonPorts: formData.totalPonPorts || 8,
        managementIp: formData.managementIp.trim(),
        dnsName: formData.dnsName?.trim() || undefined,
        managementPort: formData.vendor === 'bdcom' && bdcomMode === 'web' ? 0 : (formData.managementPort ?? 23),
        webPort: formData.vendor === 'bdcom' && bdcomMode === 'telnet' ? 0 : (formData.webPort ?? getDefaultWebPort(formData.vendor, bdcomMode)),
        snmpCommunity: formData.snmpCommunity?.trim() || 'public',
        snmpPort: formData.snmpPort ?? 161,
        apiUsername: formData.apiUsername?.trim() || undefined,
        ...(formData.apiPassword ? { apiPassword: formData.apiPassword } : {}),
        isProduction: true,
      };
      await networkService.updateNetworkDevice(editingDevice.networkDeviceId, payload);
      await showSuccess('Success!', 'OLT device updated successfully.', { timer: 1500 });
      setShowEditModal(false);
      setEditingDevice(null);
      resetForm();
      loadDevices();
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || err.message || 'Failed to update OLT';
      await showError('Error!', errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (device: NetworkDevice) => {
    setEditingDevice(device);
    let mode: 'web' | 'telnet' = 'web';
    if (device.vendor === 'bdcom') {
      if (device.webPort && device.webPort > 0) {
        mode = 'web';
      } else if (device.managementPort && device.managementPort === 23) {
        mode = 'telnet';
      }
    }
    setBdcomMode(mode);
    setFormData({
      deviceCode: device.deviceCode,
      deviceName: device.deviceName,
      vendor: device.vendor || 'vsol',
      ponType: (device.ponType as any) || 'gpon',
      totalPonPorts: device.totalPonPorts || 8,
      managementIp: device.managementIp || '',
      dnsName: device.dnsName || '',
      managementPort: device.managementPort ?? 23,
      webPort: device.webPort ?? (device.vendor === 'bdcom' ? 2321 : (device.vendor === 'cdata' ? 1014 : 80)),
      snmpCommunity: device.snmpCommunity || 'public',
      snmpPort: device.snmpPort ?? 161,
      apiUsername: device.apiUsername || '',
      apiPassword: '',
      isProduction: true,
    });
    setShowEditModal(true);
  };

  const handleSyncSingleOlt = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    const deviceId = device.networkDeviceId;
    if (!deviceId || syncingDeviceIds[deviceId]) return;
    setSyncingDeviceIds((prev) => ({ ...prev, [deviceId]: true }));
    try {
      const res = await networkService.syncOlt(deviceId);
      if (res.isBackground || res.status === 'running') {
        toast.info(`${device.deviceName}: ONU synchronization started in background`);
        monitorOltSync(deviceId, device.deviceName);
      } else {
        setSyncingDeviceIds((prev) => {
          const next = { ...prev };
          delete next[deviceId];
          return next;
        });
        toast.success(res.message || `${device.deviceName}: OLT synchronized successfully`);
        loadDevices(selectedTenantFilter);
      }
    } catch (err: any) {
      setSyncingDeviceIds((prev) => {
        const next = { ...prev };
        delete next[deviceId];
        return next;
      });
      toast.error(err?.response?.data?.message || err?.message || `Failed to sync ${device.deviceName}`);
    }
  };

  const handlePingNow = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    showLoading('Checking device...', `Performing health check on ${device.deviceName}...`);
    try {
      const response = await networkService.pingNow(device.networkDeviceId);
      closeAlert();
      if (response.success && response.data) {
        setPingStatus(device.networkDeviceId, {
          deviceId: device.networkDeviceId,
          pingStatus: response.data.status,
          latencyMs: response.data.latencyMs,
          lastCheckedAt: new Date().toISOString(),
        });
        if (response.data.status === 'online') {
          const latency = response.data.latencyMs ? ` (${response.data.latencyMs}ms)` : '';
          const target = (response.data as any)?.target ? ` [${(response.data as any).target}]` : '';
          toast.success(`OLT Online${target}: ${device.deviceName}${latency} via TCP socket probe`);
        } else if (response.data.status === 'auth_failed') {
          toast.error(`Authentication Failed: ${device.deviceName}`);
        } else {
          toast.error(`OLT Offline: Device did not respond on management port (${device.managementIp}:${device.webPort || device.managementPort || 80})`);
        }
      } else {
        toast.error(response.error_message || 'Health check failed');
      }
    } catch (err: any) {
      closeAlert();
      toast.error(err.response?.data?.error_message || err.message || 'Ping failed');
    }
  };

  const handleSetPingInterval = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    const { value: interval } = await Swal.fire({
      title: 'Set Ping Interval',
      html: `<p class="text-left text-slate-600 dark:text-slate-400">Enter ping interval in seconds for <strong>${escapeHtml(device.deviceName)}</strong> (5-300).</p>`,
      input: 'number',
      inputValue: device.customPingInterval?.toString() || '10',
      inputAttributes: { min: '5', max: '300' },
      showCancelButton: true,
      confirmButtonText: 'Set',
      cancelButtonText: 'Cancel',
      inputValidator: (v) => {
        const n = parseInt(v, 10);
        if (!v || isNaN(n) || n < 5 || n > 300) return 'Enter 5-300';
        return null;
      },
    });
    if (interval) {
      showLoading('Updating...', '');
      try {
        await networkService.updatePingInterval(device.networkDeviceId, parseInt(interval, 10));
        closeAlert();
        await showSuccess('Ping Interval Updated', `Set to ${interval} seconds.`);
        loadDevices();
      } catch (err: any) {
        closeAlert();
        await showError('Update Failed', err.response?.data?.message || err.message);
      }
    }
  };

  const handleResetPingInterval = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    const result = await showConfirm('Reset Ping Interval', `Reset ping interval for "${device.deviceName}" to default (10s)?`, 'Yes', 'Cancel', '#3b82f6');
    if (result.isConfirmed) {
      showLoading('Resetting...', '');
      try {
        await networkService.updatePingInterval(device.networkDeviceId, null);
        closeAlert();
        await showSuccess('Reset', 'Ping interval reset to default.');
        loadDevices();
      } catch (err: any) {
        closeAlert();
        await showError('Failed', err.response?.data?.message || err.message);
      }
    }
  };

  const handleStatusChange = async (device: NetworkDevice, status: NetworkDevice['status']) => {
    setOpenPingMenuId(null);
    try {
      await networkService.updateDeviceStatus(device.networkDeviceId, { status });
      await showSuccess('Success!', `Status updated to ${getStatusLabel(status)}.`);
      loadDevices();
    } catch (err: any) {
      await showError('Error!', err.response?.data?.message || err.message || 'Failed to update status');
    }
  };

  const handleDisable = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    const result = await showConfirm('Disable OLT', `Disable "${device.deviceName}"?`, 'Disable', 'Cancel', '#f59e0b');
    if (result.isConfirmed) {
      try {
        await networkService.updateDeviceStatus(device.networkDeviceId, { status: 'inactive' });
        await showSuccess('Success!', 'OLT disabled.');
        loadDevices();
      } catch (err: any) {
        await showError('Error!', err.response?.data?.message || err.message);
      }
    }
  };

  const handleDeletePermanent = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    const deviceId = device.networkDeviceId || (device as any).deviceId || (device as any).device_id || (device as any).id;
    if (!deviceId) {
      toast.error('Device ID is missing');
      return;
    }
    const result = await showDeleteConfirm(device.deviceName, 'Permanently delete this OLT? This cannot be undone.');
    if (result.isConfirmed) {
      try {
        await networkService.deleteNetworkDevice(deviceId);
        await showSuccess('Success!', 'OLT deleted.');
        loadDevices();
      } catch (err: any) {
        await showError('Error!', err.response?.data?.message || err.message);
      }
    }
  };

  const resetForm = () => {
    const defaultTenantId = selectedTenantFilter !== 'all' 
      ? selectedTenantFilter 
      : (selectedTenant?.tenantId || (tenantsList[0]?.tenantId || ''));

    setFormData({
      deviceCode: '',
      deviceName: '',
      vendor: 'vsol',
      ponType: 'gpon',
      totalPonPorts: 8,
      managementIp: '',
      dnsName: '',
      managementPort: 23,
      webPort: 80,
      snmpCommunity: 'public',
      snmpPort: 161,
      apiUsername: 'admin',
      apiPassword: '',
      isProduction: true,
      tenantId: isSaas ? defaultTenantId : undefined,
    });
    setFormErrors({});
    setBdcomMode('web');
    setTestResult(null);
    setIsTestingPing(false);
    setIsTestingLogin(false);
    networkService.getNextDeviceCode(isSaas ? defaultTenantId : undefined).then((res) => {
      if (res?.deviceCode) {
        setFormData((prev) => ({ ...prev, deviceCode: res.deviceCode }));
      }
    }).catch(() => {});
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <PageHeader
        className="sm:sticky sm:top-0 z-20"
        icon={
          <svg className="w-5 h-5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
          </svg>
        }
        title="OLT Devices"
        subtitle="Manage Optical Line Terminals, PON ports, and optical network health"
        badge={
          <span className="inline-flex items-center gap-1.5">
            <span>
              {searchQuery.trim()
                ? `${filteredDevices.length} / ${devices.length} Devices`
                : `${devices.length} Devices`}
            </span>
            {isRefreshing && (
              <span className="inline-flex items-center gap-1 text-[11px] font-normal text-blue-500 animate-pulse">
                • Syncing...
              </span>
            )}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative w-full sm:w-56 min-w-0">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search OLT..."
                aria-label="Search OLT"
                className="w-full pl-8 pr-8 py-2 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title="Clear search"
                  className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {isSaas && (
              <button
                onClick={handleSyncAllOlts}
                disabled={isSyncingAll}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[38px] bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-sm rounded-lg transition-all border border-slate-300 dark:border-slate-700 shadow-sm active:scale-95 disabled:opacity-50 whitespace-nowrap"
                title="Trigger hardware sync for all active OLT devices"
              >
                <RefreshCw className={`w-4 h-4 text-blue-500 ${isSyncingAll ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncingAll ? 'Syncing...' : 'Sync All OLTs'}</span>
              </button>
            )}
            <button
              onClick={() => {
                resetForm();
                setShowAddModal(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[38px] flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm rounded-lg transition-all shadow-sm active:scale-95 whitespace-nowrap"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add OLT
            </button>
          </div>
        }
      />

      {/* SaaS Admin ISP Filter Bar */}
      {isSaas && (
        <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-md rounded-2xl border border-slate-200/60 dark:border-slate-700/60 p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">ISP Tenant Scope</h4>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                {selectedTenantFilter === 'all' 
                  ? 'Showing OLTs across All ISPs' 
                  : `Showing OLTs for: ${tenantsList.find(t => String(t.tenantId) === String(selectedTenantFilter))?.tenantName || selectedTenant?.name || 'Selected ISP'}`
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
              className="w-full sm:w-auto min-w-0 max-w-full min-h-[38px] px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all cursor-pointer shadow-sm"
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

        {/* Add OLT Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden">
              {/* Clean Header */}
              <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 bg-white dark:bg-slate-900 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0">
                    <Cpu className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      Add OLT Device
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2 sm:truncate">
                      Configure OLT hardware, vendor protocol, and ports — auto-sync starts on save
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); resetForm(); }}
                  className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Form Body */}
              <form onSubmit={handleAddSubmit} className="flex flex-col flex-1 min-h-0">
                <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1">
                  {/* Section 1: Hardware Identity */}
                  <div className="space-y-3.5">
                    <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Server className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Hardware Identity
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {isSaas && (
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                            ISP / Tenant Organization <span className="text-red-500">*</span>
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
                              <option value="" disabled>Select ISP / Tenant Organization</option>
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
                          Device Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.deviceName}
                          onChange={(e) => setFormData((p) => ({ ...p, deviceName: e.target.value }))}
                          className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${
                            formErrors.deviceName ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'
                          }`}
                          placeholder="e.g. Main OLT - Gulshan POP"
                        />
                        {formErrors.deviceName && <p className="mt-1 text-xs text-red-500">{formErrors.deviceName}</p>}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Device ID (Auto-assigned)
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
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          OLT Vendor <span className="text-red-500">*</span>
                        </label>
                        <select
                          value={formData.vendor || 'vsol'}
                          onChange={(e) => {
                            const v = e.target.value;
                            setFormData((p) => ({
                              ...p,
                              vendor: v,
                              webPort: getDefaultWebPort(v, bdcomMode),
                              managementPort: v === 'bdcom' ? (bdcomMode === 'telnet' ? 23 : 0) : p.managementPort,
                              totalPonPorts: (v === 'cdata' || v === 'focuscom') ? 4 : (v === 'bdcom' ? 4 : p.totalPonPorts),
                              apiUsername: (v === 'atop' || v === 'cdata') && !p.apiUsername ? (v === 'atop' ? 'root' : 'admin') : p.apiUsername,
                              apiPassword: (v === 'atop' || v === 'cdata') && !p.apiPassword ? 'admin' : p.apiPassword,
                            }));
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                        >
                          <option value="vsol">VSOL (V1600 EPON/GPON)</option>
                          <option value="cdata">C-Data / IT-Link / ITCOM</option>
                          <option value="atop">ATOP (PPSL Series)</option>
                          <option value="bdcom">BDCOM (P3310 / GP3600)</option>
                          <option value="btpon">BTPON / TBS (PTF)</option>
                          <option value="focuscom">Focuscom (EP5800)</option>
                          <option value="huawei">Huawei (MA5608T / MA5800)</option>
                          <option value="zte">ZTE (C300 / C320)</option>
                          <option value="syrotech">Syrotech</option>
                          <option value="other">Generic / Other OLT</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          PON Technology
                        </label>
                        <select
                          value={formData.ponType || 'epon'}
                          onChange={(e) => setFormData((p) => ({ ...p, ponType: e.target.value }))}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                        >
                          <option value="epon">EPON (1.25G)</option>
                          <option value="gpon">GPON (2.5G / 1.25G)</option>
                          <option value="xgs-pon">XGS-PON (10G)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          PON Ports
                        </label>
                        <select
                          value={formData.totalPonPorts || 8}
                          onChange={(e) => setFormData((p) => ({ ...p, totalPonPorts: parseInt(e.target.value) || 8 }))}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                        >
                          <option value={4}>4 PON Ports</option>
                          <option value={8}>8 PON Ports</option>
                          <option value={16}>16 PON Ports</option>
                          <option value={32}>32 PON Ports</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Network, Ports & Credentials */}
                  <div className="space-y-3.5">
                    <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Network, Ports & Access Credentials
                      </h3>
                    </div>

                    {formData.vendor === 'bdcom' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-1.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                        <button
                          type="button"
                          onClick={() => {
                            setBdcomMode('web');
                            setFormData((p) => ({ ...p, webPort: p.webPort || 2321, managementPort: 0 }));
                          }}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-all ${
                            bdcomMode === 'web'
                              ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200/70 dark:border-slate-700'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          <Globe className="w-4 h-4 shrink-0" />
                          <div>
                            <div className="text-xs font-bold">Web Management (HTTP)</div>
                            <div className="text-[11px] opacity-75">GoAhead GUI (2321 / 80)</div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setBdcomMode('telnet');
                            setFormData((p) => ({ ...p, managementPort: p.managementPort || 23, webPort: 0 }));
                          }}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-all ${
                            bdcomMode === 'telnet'
                              ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200/70 dark:border-slate-700'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          <Terminal className="w-4 h-4 shrink-0" />
                          <div>
                            <div className="text-xs font-bold">Telnet CLI Socket</div>
                            <div className="text-[11px] opacity-75">Console CLI (23 / 1081)</div>
                          </div>
                        </button>
                      </div>
                    )}

                    <div className={`grid grid-cols-1 ${formData.vendor === 'bdcom' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3.5`}>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Management IP <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.managementIp}
                          onChange={(e) => setFormData((p) => ({ ...p, managementIp: e.target.value }))}
                          className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${
                            formErrors.managementIp ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'
                          }`}
                          placeholder="192.168.1.10"
                        />
                        {formErrors.managementIp && <p className="mt-1 text-xs text-red-500">{formErrors.managementIp}</p>}
                      </div>

                      {formData.vendor === 'bdcom' ? (
                        bdcomMode === 'web' ? (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                              Web Management Port <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="number"
                              required
                              min={1}
                              max={65535}
                              value={formData.webPort ?? ''}
                              onChange={(e) => setFormData((p) => ({ ...p, webPort: parseOptionalPort(e.target.value), managementPort: 0 }))}
                              className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${formErrors.webPort ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'}`}
                              placeholder="2321"
                            />
                            {formErrors.webPort && <p className="mt-1 text-xs text-red-500">{formErrors.webPort}</p>}
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                              Telnet CLI Port <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="number"
                              required
                              min={1}
                              max={65535}
                              value={formData.managementPort ?? ''}
                              onChange={(e) => setFormData((p) => ({ ...p, managementPort: parseOptionalPort(e.target.value), webPort: 0 }))}
                              className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${formErrors.managementPort ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'}`}
                              placeholder="23"
                            />
                            {formErrors.managementPort && <p className="mt-1 text-xs text-red-500">{formErrors.managementPort}</p>}
                          </div>
                        )
                      ) : (
                        <>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                              Web API Port <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="number"
                              required
                              min={1}
                              max={65535}
                              value={formData.webPort ?? ''}
                              onChange={(e) => setFormData((p) => ({ ...p, webPort: parseOptionalPort(e.target.value) }))}
                              className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${formErrors.webPort ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'}`}
                              placeholder={String(getDefaultWebPort(formData.vendor))}
                            />
                            {formErrors.webPort && <p className="mt-1 text-xs text-red-500">{formErrors.webPort}</p>}
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                              Telnet / CLI Port <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="number"
                              required
                              min={1}
                              max={65535}
                              value={formData.managementPort ?? ''}
                              onChange={(e) => setFormData((p) => ({ ...p, managementPort: parseOptionalPort(e.target.value) }))}
                              className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${formErrors.managementPort ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'}`}
                              placeholder="23"
                            />
                            {formErrors.managementPort && <p className="mt-1 text-xs text-red-500">{formErrors.managementPort}</p>}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                      <div className="sm:col-span-1">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Username <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.apiUsername || ''}
                          onChange={(e) => setFormData((p) => ({ ...p, apiUsername: e.target.value }))}
                          className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${formErrors.apiUsername ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'}`}
                          placeholder="admin"
                        />
                        {formErrors.apiUsername && <p className="mt-1 text-xs text-red-500">{formErrors.apiUsername}</p>}
                      </div>

                      <div className="sm:col-span-1">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Password <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="password"
                          required
                          value={formData.apiPassword || ''}
                          onChange={(e) => setFormData((p) => ({ ...p, apiPassword: e.target.value }))}
                          className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium ${formErrors.apiPassword ? 'border-red-500' : 'border-slate-200 dark:border-slate-800'}`}
                          placeholder="Password"
                        />
                        {formErrors.apiPassword && <p className="mt-1 text-xs text-red-500">{formErrors.apiPassword}</p>}
                      </div>

                      <div className="sm:col-span-1">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          SNMP Community
                        </label>
                        <input
                          type="text"
                          value={formData.snmpCommunity ?? ''}
                          onChange={(e) => setFormData((p) => ({ ...p, snmpCommunity: e.target.value }))}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                          placeholder="public"
                        />
                      </div>

                      <div className="sm:col-span-1">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          SNMP Port
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={formData.snmpPort ?? ''}
                          onChange={(e) => setFormData((p) => ({ ...p, snmpPort: parseOptionalPort(e.target.value) }))}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                          placeholder="161"
                        />
                        {formErrors.snmpPort && <p className="mt-1 text-xs text-red-500">{formErrors.snmpPort}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Connection Verification */}
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Connection Pre-Flight Check
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Verify reachability and credentials before adding the OLT
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTestPing(formData)}
                          disabled={isTestingPing || isTestingLogin || !formData.managementIp}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] flex-1 sm:flex-none text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {isTestingPing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />}
                          <span>{isTestingPing ? 'Pinging...' : 'Ping Test'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTestLogin(formData)}
                          disabled={isTestingPing || isTestingLogin || !formData.managementIp || !formData.apiUsername}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] flex-1 sm:flex-none text-xs font-semibold rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {isTestingLogin ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                          <span>{isTestingLogin ? 'Verifying...' : 'Login Test'}</span>
                        </button>
                      </div>
                    </div>

                    {testResult && (
                      <div
                        className={`px-3.5 py-2.5 rounded-xl text-xs font-medium flex flex-wrap items-center justify-between gap-2 border ${
                          testResult.success
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                            : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {testResult.success ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                          )}
                          <span className="break-words">{testResult.message}</span>
                        </div>
                        {testResult.latencyMs !== undefined && testResult.latencyMs !== null && (
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 shrink-0">
                            {testResult.latencyMs} ms
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Sticky Footer */}
                <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-between gap-3 shrink-0">
                  <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline-flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Auto-sync begins right after saving
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto sm:ml-auto">
                    <button
                      type="button"
                      onClick={() => { setShowAddModal(false); resetForm(); }}
                      className="px-4 py-2 min-h-[38px] flex-1 sm:flex-none rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2 min-h-[38px] flex-1 sm:flex-none rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                      <span>{isSubmitting ? 'Adding OLT...' : 'Add OLT Device'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Sync All OLTs Modal */}
        {showSyncAllModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-2xl">
              <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    syncAllState === 'error'
                      ? 'w-full bg-red-600'
                      : syncAllState === 'completed'
                        ? 'w-full bg-emerald-500'
                        : 'w-2/3 bg-blue-600 animate-pulse'
                  }`}
                />
              </div>

              <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center border shrink-0 ${
                        syncAllState === 'error'
                          ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                          : syncAllState === 'completed'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
                            : 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {syncAllState === 'error' ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : syncAllState === 'completed' ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <RefreshCw className="w-5 h-5 animate-spin" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {syncAllState === 'syncing'
                          ? 'Synchronizing All OLTs'
                          : syncAllState === 'completed'
                            ? 'OLT Sync Complete'
                            : 'OLT Sync Completed With Issues'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {devices.length} OLT {devices.length === 1 ? 'device' : 'devices'} • {syncAllSeconds}s elapsed
                        </span>
                      </p>
                    </div>
                  </div>

                  {syncAllState !== 'syncing' && (
                    <button
                      type="button"
                      onClick={() => setShowSyncAllModal(false)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {syncAllMessage}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={syncAllState === 'syncing'}
                    onClick={() => setShowSyncAllModal(false)}
                    className="w-full sm:w-auto px-5 py-2 min-h-[38px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {syncAllState === 'syncing' ? 'Syncing in progress...' : 'Done'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit OLT Modal */}
        {showEditModal && editingDevice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 bg-slate-50/60 dark:bg-slate-900/60 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      Edit OLT Device
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Update OLT configuration and credentials</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowEditModal(false); setEditingDevice(null); resetForm(); }}
                  className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleEditSubmit} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto flex-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Device Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.deviceName}
                      onChange={(e) => setFormData((p) => ({ ...p, deviceName: e.target.value }))}
                      className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    />
                    {formErrors.deviceName && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.deviceName}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Management IP <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.managementIp}
                      onChange={(e) => setFormData((p) => ({ ...p, managementIp: e.target.value }))}
                      className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-sm outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    />
                    {formErrors.managementIp && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.managementIp}</p>}
                  </div>
                </div>

                {/* BDCOM Protocol Mode Checkmark / Radio Selector for Edit Modal */}
                {formData.vendor === 'bdcom' && (
                  <div className="p-2.5 bg-teal-500/10 dark:bg-teal-950/30 border border-teal-500/30 rounded-xl space-y-2 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-teal-800 dark:text-teal-200 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        Select BDCOM Connection Mode:
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 font-bold">
                        {bdcomMode === 'web' ? 'Web Mode (Port 2321 / 80)' : 'Telnet Mode (Port 23)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBdcomMode('web');
                          setFormData((p) => ({ ...p, webPort: p.webPort || 2321, managementPort: 0 }));
                        }}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border text-left cursor-pointer transition-all ${
                          bdcomMode === 'web'
                            ? 'bg-teal-600 text-white border-teal-600 shadow-sm ring-2 ring-teal-500/20'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          bdcomMode === 'web' ? 'border-white bg-white' : 'border-slate-400'
                        }`}>
                          {bdcomMode === 'web' && <div className="w-2 h-2 rounded-full bg-teal-600" />}
                        </div>
                        <Globe className={`w-4 h-4 shrink-0 ${bdcomMode === 'web' ? 'text-white' : 'text-teal-600 dark:text-teal-400'}`} />
                        <div>
                          <div className="text-xs font-bold leading-tight">Web Management (HTTP)</div>
                          <div className={`text-[10px] leading-tight ${bdcomMode === 'web' ? 'text-teal-100' : 'text-slate-400'}`}>
                            GoAhead Web GUI (Port 2321 / 80)
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setBdcomMode('telnet');
                          setFormData((p) => ({ ...p, managementPort: p.managementPort || 23, webPort: 0 }));
                        }}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border text-left cursor-pointer transition-all ${
                          bdcomMode === 'telnet'
                            ? 'bg-teal-600 text-white border-teal-600 shadow-sm ring-2 ring-teal-500/20'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          bdcomMode === 'telnet' ? 'border-white bg-white' : 'border-slate-400'
                        }`}>
                          {bdcomMode === 'telnet' && <div className="w-2 h-2 rounded-full bg-teal-600" />}
                        </div>
                        <Terminal className={`w-4 h-4 shrink-0 ${bdcomMode === 'telnet' ? 'text-white' : 'text-teal-600 dark:text-teal-400'}`} />
                        <div>
                          <div className="text-xs font-bold leading-tight">Telnet CLI Socket</div>
                          <div className={`text-[10px] leading-tight ${bdcomMode === 'telnet' ? 'text-teal-100' : 'text-slate-400'}`}>
                            CLI Console Socket (Port 23 / 1081)
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                <div className={`grid grid-cols-1 ${formData.vendor === 'bdcom' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-2.5`}>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      OLT Vendor
                    </label>
                    <select
                      value={formData.vendor || 'vsol'}
                      onChange={(e) => {
                        const v = e.target.value;
                        setFormData((p) => ({
                          ...p,
                          vendor: v,
                          webPort: getDefaultWebPort(v, bdcomMode),
                          managementPort: v === 'bdcom' ? (bdcomMode === 'telnet' ? 23 : 0) : p.managementPort,
                        }));
                      }}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    >
                      <option value="vsol">VSOL</option>
                      <option value="cdata">C-Data / IT-Link / ITCOM</option>
                      <option value="atop">ATOP</option>
                      <option value="bdcom">BDCOM (Web & Telnet)</option>
                      <option value="btpon">BTPON / TBS</option>
                      <option value="focuscom">Focuscom</option>
                      <option value="huawei">Huawei</option>
                      <option value="zte">ZTE</option>
                      <option value="syrotech">Syrotech</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  {formData.vendor === 'bdcom' ? (
                    bdcomMode === 'web' ? (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center justify-between">
                          <span>Web Management Port</span>
                          <span className="text-[10px] text-teal-600 dark:text-teal-400 font-bold">(HTTP GoAhead)</span>
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={formData.webPort ?? ''}
                          onChange={(e) => setFormData((p) => ({ ...p, webPort: parseOptionalPort(e.target.value), managementPort: 0 }))}
                          placeholder="2321"
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                        />
                        {formErrors.webPort && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.webPort}</p>}
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center justify-between">
                          <span>Telnet CLI Port</span>
                          <span className="text-[10px] text-teal-600 dark:text-teal-400 font-bold">(CLI Socket)</span>
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={formData.managementPort ?? ''}
                          onChange={(e) => setFormData((p) => ({ ...p, managementPort: parseOptionalPort(e.target.value), webPort: 0 }))}
                          placeholder="23"
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                        />
                        {formErrors.managementPort && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.managementPort}</p>}
                      </div>
                    )
                  ) : (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Web Port
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={formData.webPort ?? ''}
                          onChange={(e) => setFormData((p) => ({ ...p, webPort: parseOptionalPort(e.target.value) }))}
                          placeholder={String(getDefaultWebPort(formData.vendor))}
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                        />
                        {formErrors.webPort && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.webPort}</p>}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Telnet / CLI Port
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={formData.managementPort ?? ''}
                          onChange={(e) => setFormData((p) => ({ ...p, managementPort: parseOptionalPort(e.target.value) }))}
                          placeholder="23"
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                        />
                        {formErrors.managementPort && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.managementPort}</p>}
                      </div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      PON Technology
                    </label>
                    <select
                      value={formData.ponType || 'epon'}
                      onChange={(e) => setFormData((p) => ({ ...p, ponType: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    >
                      <option value="epon">EPON (1.25G)</option>
                      <option value="gpon">GPON (2.5G / 1.25G)</option>
                      <option value="xgs-pon">XGS-PON (10G)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      PON Ports
                    </label>
                    <select
                      value={formData.totalPonPorts || 8}
                      onChange={(e) => setFormData((p) => ({ ...p, totalPonPorts: parseInt(e.target.value, 10) || 8 }))}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    >
                      <option value={4}>4 PON Ports</option>
                      <option value={8}>8 PON Ports</option>
                      <option value={16}>16 PON Ports</option>
                      <option value={32}>32 PON Ports</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      SNMP Community
                    </label>
                    <input
                      type="text"
                      value={formData.snmpCommunity ?? ''}
                      onChange={(e) => setFormData((p) => ({ ...p, snmpCommunity: e.target.value }))}
                      placeholder="public"
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      SNMP Port
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={formData.snmpPort ?? ''}
                      onChange={(e) => setFormData((p) => ({ ...p, snmpPort: parseOptionalPort(e.target.value) }))}
                      placeholder="161"
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    />
                    {formErrors.snmpPort && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.snmpPort}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      CLI / API Username
                    </label>
                    <input
                      type="text"
                      value={formData.apiUsername || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, apiUsername: e.target.value }))}
                      className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Password (leave blank to keep current)
                    </label>
                    <input
                      type="password"
                      value={formData.apiPassword || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, apiPassword: e.target.value }))}
                      className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-slate-900 dark:text-slate-100"
                      placeholder="Leave blank to keep current"
                    />
                  </div>
                </div>

                {/* Pre-flight Testing & Verification Section */}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-teal-500 animate-pulse"></div>
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Connection Verification:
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
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] flex-1 sm:flex-none text-xs font-semibold rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-800 text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-900/30 transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {isTestingLogin ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                        <span>{isTestingLogin ? 'Checking...' : 'Login Test'}</span>
                      </button>
                    </div>
                  </div>

                  {testResult && (
                    <div className={`mt-2 px-3 py-1.5 rounded-lg text-xs font-medium flex flex-wrap items-center justify-between gap-2 border ${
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

                {/* Form Actions Footer */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => { setShowEditModal(false); setEditingDevice(null); resetForm(); }}
                    className="px-4 py-2 min-h-[38px] flex-1 sm:flex-none bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 min-h-[38px] flex-1 sm:flex-none bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl transition-all shadow-sm hover:shadow active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? 'Updating...' : 'Update OLT'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Loading */}
        {isLoading && (
          <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-lg rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-xl p-12">
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-gradient-to-r from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-800 rounded-xl animate-pulse" />
              ))}
            </div>
          </div>
        )}

        {/* Error */}
        {error && !isLoading && (
          <div className="bg-gradient-to-r from-red-50 to-rose-50 dark:from-red-900/20 dark:to-rose-900/20 border border-red-200 dark:border-red-800 rounded-2xl p-6 shadow-lg">
            <p className="text-sm font-semibold text-red-800 dark:text-red-300">{error}</p>
          </div>
        )}

        {/* Devices Mobile Cards + Desktop Table */}
        {!isLoading && !error && devices.length > 0 && (() => {
          const renderMoreDropdownContent = (device: NetworkDevice) => (
            <>
              {/* Contextual OLT Header */}
              <div className="px-3 py-2.5 bg-slate-50/90 dark:bg-slate-900/60 border-b border-slate-100 dark:border-slate-700/80">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {device.deviceName}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-blue-100/80 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 shrink-0">
                    {(device.vendor || 'OLT').toUpperCase()}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {device.managementIp || 'No IP configured'}
                </div>
              </div>

              {/* Primary OLT Operations */}
              <div className="p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setOpenPingMenuId(null);
                    navigate(`/dashboard/network/olt/${device.networkDeviceId}`);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/25 flex items-center gap-2.5 transition-colors"
                >
                  <Zap className="w-4 h-4 shrink-0" />
                  <span>View ONUs & Details</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSyncSingleOlt(device)}
                  disabled={Boolean(syncingDeviceIds[device.networkDeviceId])}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-900/25 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 ${syncingDeviceIds[device.networkDeviceId] ? 'animate-spin' : ''}`} />
                  <span>{syncingDeviceIds[device.networkDeviceId] ? 'Syncing ONUs...' : 'Sync ONUs Now'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPingMenuId(null);
                    handleEdit(device);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-teal-900/25 flex items-center gap-2.5 transition-colors"
                >
                  <Pencil className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Edit OLT Settings</span>
                </button>
              </div>

              {/* Health & Monitoring */}
              <div className="p-1.5 border-t border-slate-100 dark:border-slate-700/80 space-y-0.5">
                <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Health & Ping
                </div>
                <button
                  type="button"
                  onClick={() => handlePingNow(device)}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/25 flex items-center gap-2.5 transition-colors"
                >
                  <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Ping Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetPingInterval(device)}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/25 flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Ping Interval</span>
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                    {device.customPingInterval ? `${device.customPingInterval}s` : 'Default'}
                  </span>
                </button>
                {device.customPingInterval && (
                  <button
                    type="button"
                    onClick={() => handleResetPingInterval(device)}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/25 flex items-center gap-2.5 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Reset Ping Interval</span>
                  </button>
                )}
              </div>

              {/* Compact Status Switcher */}
              <div className="p-1.5 border-t border-slate-100 dark:border-slate-700/80">
                <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Device Status
                </div>
                <div className="grid grid-cols-2 gap-1 px-1 pb-1">
                  {([
                    { key: 'active', dot: 'bg-emerald-500' },
                    { key: 'inactive', dot: 'bg-slate-400' },
                    { key: 'maintenance', dot: 'bg-amber-500' },
                    { key: 'offline', dot: 'bg-red-500' },
                    { key: 'decommissioned', dot: 'bg-zinc-500' },
                  ] as const).map(({ key, dot }) => {
                    const isCurrent = device.status === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setOpenPingMenuId(null);
                          handleStatusChange(device, key);
                        }}
                        disabled={isCurrent}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center justify-between gap-1 transition-colors ${
                          isCurrent
                            ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 cursor-default'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/70 border border-transparent'
                        } ${key === 'decommissioned' ? 'col-span-2' : ''}`}
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
                          <span className="truncate">{getStatusLabel(key)}</span>
                        </span>
                        {isCurrent && <Check className="w-3 h-3 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Danger Zone */}
              <div className="p-1.5 border-t border-slate-100 dark:border-slate-700/80 space-y-0.5">
                <button
                  type="button"
                  onClick={() => handleDisable(device)}
                  disabled={device.status !== 'active'}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 flex items-center gap-2.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Power className="w-4 h-4 shrink-0" />
                  <span>Disable OLT</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePermanent(device)}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2.5 transition-colors"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Delete OLT</span>
                </button>
              </div>
            </>
          );

          return (
          <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-lg rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-xl overflow-hidden">
            {filteredDevices.length === 0 ? (
              <div className="p-8 sm:p-10 text-center space-y-3">
                <Search className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No OLT matches &quot;{searchQuery}&quot;
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-4 py-2 min-h-[36px] rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  Clear Search
                </button>
              </div>
            ) : (
            <>
            {/* Mobile Card Layout (< md) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-700">
              {sortedDevices.map((device, idx) => {
                const mKey = `m_${device.networkDeviceId}`;
                const vendorLabel = device.vendor === 'cdata' ? 'C-DATA / IT-LINK' : (device.vendor || 'olt').toUpperCase();
                const ponInfo = `${(device.ponType || 'gpon').toUpperCase()} (${device.totalPonPorts || 8}P)`;

                return (
                  <div key={mKey} className="p-3.5 sm:p-4 space-y-3 bg-white dark:bg-slate-800">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="text-xs font-mono text-slate-400 shrink-0">#{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() => navigate(`/dashboard/network/olt/${device.networkDeviceId}`)}
                            className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate max-w-full text-left"
                          >
                            {device.deviceName}
                          </button>
                          {device.deviceCode && (
                            <span className="text-[11px] font-mono text-slate-400 shrink-0">({device.deviceCode})</span>
                          )}
                        </div>
                        {(syncingDeviceIds[device.networkDeviceId] || (isSaas && device.tenantName)) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 min-w-0">
                            {syncingDeviceIds[device.networkDeviceId] && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" />
                                <span>Syncing ONUs...</span>
                              </span>
                            )}
                            {isSaas && device.tenantName && (
                              <span className="inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                                <Building2 className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{device.tenantName}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <span className={`shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadgeClass(device.status)}`}>
                        {getStatusLabel(device.status)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2.5 border border-slate-200/60 dark:border-slate-700/60">
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Brand & PON</span>
                        <div className="truncate font-semibold text-blue-600 dark:text-blue-400">
                          {vendorLabel} <span className="text-slate-500 dark:text-slate-400 font-mono font-normal">· {ponInfo}</span>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Health</span>
                        <PingStatusIndicator
                          deviceId={device.networkDeviceId}
                          fallbackStatus={device.pingStatus}
                          fallbackLatency={device.latencyMs}
                        />
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Management IP</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate block">
                          {device.managementIp || '—'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Ports (Web / CLI)</span>
                        <span className="font-mono text-slate-700 dark:text-slate-300 truncate block">
                          {device.webPort || 80} / {device.managementPort || 23}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <button
                          type="button"
                          onClick={() => navigate(`/dashboard/network/olt/${device.networkDeviceId}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800 rounded-xl text-xs font-semibold transition-all active:scale-95 whitespace-nowrap"
                        >
                          <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>ONUs</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSyncSingleOlt(device)}
                          disabled={Boolean(syncingDeviceIds[device.networkDeviceId])}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 rounded-xl text-xs font-semibold transition-all disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncingDeviceIds[device.networkDeviceId] ? 'animate-spin' : ''}`} />
                          <span>Sync</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEdit(device)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] bg-teal-50 hover:bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 rounded-xl text-xs font-semibold transition-all whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      </div>
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          ref={(el) => (pingMenuRefs.current[mKey] = el)}
                          onClick={() => setOpenPingMenuId(openPingMenuId === mKey ? null : mKey)}
                          className={`p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border transition-colors ${
                            openPingMenuId === mKey
                              ? 'bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-600'
                              : 'text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-700/60 hover:bg-slate-200 dark:hover:bg-slate-700 border-transparent'
                          }`}
                          title="More actions"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        <ActionDropdown
                          isOpen={openPingMenuId === mKey}
                          onClose={() => setOpenPingMenuId(null)}
                          triggerButton={pingMenuRefs.current[mKey]}
                        >
                          {renderMoreDropdownContent(device)}
                        </ActionDropdown>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table Layout (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead className="bg-gradient-to-r from-slate-50 to-slate-100 dark:from-slate-700/50 dark:to-slate-800/50 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-3 py-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider w-10">SL</th>
                    <SortableTableHeader label="Device ID" sortKey="deviceCode" currentSort={sortConfig} onSort={handleSort} className="hidden xl:table-cell px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Name" sortKey="deviceName" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Brand & PON" sortKey="vendor" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider whitespace-nowrap" />
                    <SortableTableHeader label="Status" sortKey="status" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Health" sortKey="ping" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider" />
                    <SortableTableHeader label="Management IP" sortKey="managementIp" currentSort={sortConfig} onSort={handleSort} className="px-3 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider whitespace-nowrap" />
                    <th className="hidden 2xl:table-cell px-3 py-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">SNMP</th>
                    <th className="sticky right-0 z-10 bg-slate-100 dark:bg-slate-800 px-3 py-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider whitespace-nowrap shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.08)]">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-slate-800 divide-y divide-slate-200 dark:divide-slate-700">
                  {sortedDevices.map((device, idx) => {
                    const vendorLabel = device.vendor === 'cdata' ? 'C-DATA / IT-LINK' : (device.vendor || 'olt').toUpperCase();
                    const ponInfo = `${(device.ponType || 'gpon').toUpperCase()} (${device.totalPonPorts || 8} Ports)`;

                    return (
                      <tr key={device.networkDeviceId} className="hover:bg-gradient-to-r hover:from-teal-50/50 hover:to-cyan-50/50 dark:hover:from-teal-900/10 dark:hover:to-cyan-900/10 transition-all duration-200">
                        <td className="px-3 py-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="hidden xl:table-cell px-3 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
                          {device.deviceCode || `#${device.networkDeviceId}`}
                        </td>
                        <td className="px-3 py-4 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          <button
                            onClick={() => navigate(`/dashboard/network/olt/${device.networkDeviceId}`)}
                            className="hover:text-blue-600 dark:hover:text-blue-400 font-bold transition-colors text-left truncate block max-w-full"
                            title="Click to view full OLT details & connected ONUs"
                          >
                            {device.deviceName}
                          </button>
                          {syncingDeviceIds[device.networkDeviceId] && (
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                <RefreshCw className="w-2.5 h-2.5 animate-spin flex-shrink-0" />
                                <span>Syncing ONUs...</span>
                              </span>
                            </div>
                          )}
                          {isSaas && device.tenantName && (
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-800" title={`ISP: ${device.tenantName} (${device.tenantCode || device.tenantId})`}>
                                <Building2 className="w-2.5 h-2.5 flex-shrink-0" />
                                <span className="truncate max-w-[130px]">{device.tenantName}</span>
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-4 text-xs">
                          <span className="font-semibold text-blue-600 dark:text-blue-400">{vendorLabel}</span>
                          <span className="text-slate-400 dark:text-slate-500 mx-1">•</span>
                          <span className="text-slate-600 dark:text-slate-400 font-mono">{ponInfo}</span>
                        </td>
                        <td className="px-3 py-4">
                          <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border ${getStatusBadgeClass(device.status)}`}>
                            {getStatusLabel(device.status)}
                          </span>
                        </td>
                        <td className="px-3 py-4">
                          <PingStatusIndicator 
                            deviceId={device.networkDeviceId} 
                            fallbackStatus={device.pingStatus} 
                            fallbackLatency={device.latencyMs} 
                          />
                        </td>
                        <td className="px-3 py-4 text-sm font-mono">
                          <span className="text-slate-900 dark:text-slate-100 font-semibold">{device.managementIp || '—'}</span>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Web: {device.webPort || 80} | CLI: {device.managementPort || 23}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-xs text-slate-600 dark:text-slate-400 font-mono truncate hidden 2xl:table-cell">
                          {device.snmpCommunity || 'public'}:{device.snmpPort || 161}
                        </td>
                        <td className="sticky right-0 z-10 bg-white dark:bg-slate-800 px-3 py-3.5 whitespace-nowrap shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.08)]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => navigate(`/dashboard/network/olt/${device.networkDeviceId}`)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800 rounded-xl text-xs font-semibold transition-all active:scale-95"
                              title="View connected ONUs & system telemetry"
                            >
                              <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              <span>ONUs</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEdit(device)}
                              className="p-1.5 text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-900/30 border border-transparent hover:border-teal-200/80 dark:hover:border-teal-800/60 rounded-xl transition-colors"
                              title="Edit OLT settings"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <div className="relative">
                              <button
                                type="button"
                                ref={(el) => (pingMenuRefs.current[device.networkDeviceId] = el)}
                                onClick={() => setOpenPingMenuId(openPingMenuId === device.networkDeviceId ? null : device.networkDeviceId)}
                                className={`p-1.5 rounded-xl border transition-colors ${
                                  openPingMenuId === device.networkDeviceId
                                    ? 'bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-600'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700/70 border-transparent'
                                }`}
                                title="More actions"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                              <ActionDropdown isOpen={openPingMenuId === device.networkDeviceId} onClose={() => setOpenPingMenuId(null)} triggerButton={pingMenuRefs.current[device.networkDeviceId]}>
                                {renderMoreDropdownContent(device)}
                              </ActionDropdown>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
            )}
          </div>
          );
        })()}

        {/* Empty State */}
        {!isLoading && !error && devices.length === 0 && (
          <div className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-lg rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-xl p-6 sm:p-12 text-center">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-teal-100 to-cyan-100 dark:from-teal-900/30 dark:to-cyan-900/30 mb-6">
              <svg className="w-10 h-10 text-teal-600 dark:text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0" />
              </svg>
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-2">No OLT devices found</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">Add your first OLT device to get started.</p>
            <button
              onClick={() => { resetForm(); setShowAddModal(true); }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-all shadow-sm hover:shadow active:scale-95"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" /></svg>
              <span>Add OLT</span>
            </button>
          </div>
        )}
      </div>
  );
}
