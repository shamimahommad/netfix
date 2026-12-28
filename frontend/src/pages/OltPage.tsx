import { useState, useEffect, useRef, useMemo, memo } from 'react';
import { createPortal } from 'react-dom';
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
  Zap,
  Radio,
  Key,
  RefreshCw,
  X,
  CheckCircle2,
  AlertTriangle,
  Globe,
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
    connectionMode: 'direct',
    parentRouterId: '',
    targetLanIp: '',
    targetLanPort: 80,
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
  const [accessMode, setAccessMode] = useState<'web' | 'telnet'>('web');
  const [routersList, setRoutersList] = useState<NetworkDevice[]>([]);
  const [isLoadingRouters, setIsLoadingRouters] = useState(false);

  const loadRoutersForTenant = async (tenantFilterValue?: string) => {
    setIsLoadingRouters(true);
    try {
      const effectiveTid = isSaas
        ? (tenantFilterValue && tenantFilterValue !== 'all' ? tenantFilterValue : undefined)
        : undefined;
      if (isSaas && !effectiveTid) {
        setRoutersList([]);
        return;
      }
      const res = await networkService.getNetworkDevices('mikrotik', effectiveTid);
      setRoutersList(res?.data || []);
    } catch {
      setRoutersList([]);
    } finally {
      setIsLoadingRouters(false);
    }
  };

  useEffect(() => {
    if (!showAddModal && !showEditModal) return;
    const tidForRouters = isSaas
      ? (formData.tenantId || editingDevice?.tenantId || (selectedTenantFilter !== 'all' ? selectedTenantFilter : ''))
      : undefined;
    loadRoutersForTenant(tidForRouters);
  }, [showAddModal, showEditModal, formData.tenantId, editingDevice?.tenantId, selectedTenantFilter, isSaas]);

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
    const isViaRouter = targetForm.connectionMode === 'vpn_tunnel';
    if (isViaRouter) {
      if (!targetForm.parentRouterId) {
        toast.error('Please select the ISP MikroTik router first');
        return;
      }
      if (!targetForm.targetLanIp?.trim()) {
        toast.error('Please enter OLT Private LAN IP first');
        return;
      }
    } else if (!targetForm.managementIp) {
      toast.error('Please enter Management IP address first');
      return;
    }
    setIsTestingPing(true);
    setTestResult(null);
    try {
      const res = await networkService.testDeviceConnection({
        testType: 'ping',
        deviceType: 'olt',
        deviceId: editingDevice?.networkDeviceId,
        vendor: targetForm.vendor || 'vsol',
        connectionMode: targetForm.connectionMode || 'direct',
        parentRouterId: isViaRouter ? targetForm.parentRouterId : undefined,
        targetLanIp: isViaRouter ? targetForm.targetLanIp?.trim() : undefined,
        targetLanPort: isViaRouter ? targetForm.targetLanPort : undefined,
        tenantId: targetForm.tenantId || editingDevice?.tenantId || undefined,
        managementIp: isViaRouter ? (targetForm.targetLanIp?.trim() || '') : targetForm.managementIp,
        managementPort: accessMode === 'web' ? 0 : (targetForm.managementPort ?? 23),
        webPort: accessMode === 'telnet' ? 0 : (targetForm.webPort ?? getDefaultWebPort(targetForm.vendor, accessMode)),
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
    const isViaRouter = targetForm.connectionMode === 'vpn_tunnel';
    if (isViaRouter) {
      if (!targetForm.parentRouterId) {
        toast.error('Please select the ISP MikroTik router first');
        return;
      }
      if (!targetForm.targetLanIp?.trim()) {
        toast.error('Please enter OLT Private LAN IP first');
        return;
      }
    } else if (!targetForm.managementIp) {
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
        connectionMode: targetForm.connectionMode || 'direct',
        parentRouterId: isViaRouter ? targetForm.parentRouterId : undefined,
        targetLanIp: isViaRouter ? targetForm.targetLanIp?.trim() : undefined,
        targetLanPort: isViaRouter ? targetForm.targetLanPort : undefined,
        tenantId: targetForm.tenantId || editingDevice?.tenantId || undefined,
        managementIp: isViaRouter ? (targetForm.targetLanIp?.trim() || '') : targetForm.managementIp,
        managementPort: accessMode === 'web' ? 0 : (targetForm.managementPort ?? 23),
        webPort: accessMode === 'telnet' ? 0 : (targetForm.webPort ?? getDefaultWebPort(targetForm.vendor, accessMode)),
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
    const ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
    const isViaRouter = formData.connectionMode === 'vpn_tunnel';
    if (!formData.deviceName.trim()) errors.deviceName = 'Device name is required';
    if (isViaRouter) {
      if (!formData.parentRouterId) {
        errors.parentRouterId = 'Please select the router';
      }
      if (!formData.targetLanIp?.trim()) {
        errors.targetLanIp = 'OLT private IP is required';
      } else if (!ipv4Regex.test(formData.targetLanIp.trim())) {
        errors.targetLanIp = 'Invalid IPv4 address format';
      }
      if (!formData.targetLanPort || formData.targetLanPort < 1 || formData.targetLanPort > 65535) {
        errors.targetLanPort = 'OLT port must be between 1 and 65535';
      }
    } else {
      if (!formData.managementIp.trim()) {
        errors.managementIp = 'Management IP is required';
      } else if (!ipv4Regex.test(formData.managementIp)) {
        errors.managementIp = 'Invalid IP address format';
      }
      if (accessMode === 'telnet') {
        if (!isEdit && formData.managementPort == null) {
          errors.managementPort = 'Telnet port is required';
        } else if (formData.managementPort != null && (formData.managementPort < 1 || formData.managementPort > 65535)) {
          errors.managementPort = 'Port must be between 1 and 65535';
        }
      } else {
        if (!isEdit && formData.webPort == null) {
          errors.webPort = 'Web port is required';
        } else if (formData.webPort != null && (formData.webPort < 1 || formData.webPort > 65535)) {
          errors.webPort = 'Port must be between 1 and 65535';
        }
      }
    }
    if (!isEdit) {
      if (!formData.apiUsername?.trim()) errors.apiUsername = 'Username is required';
      if (!formData.apiPassword) errors.apiPassword = 'Password is required';
    }
    if (isEdit && formData.snmpPort != null && (formData.snmpPort < 1 || formData.snmpPort > 65535)) {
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
      const isViaRouter = formData.connectionMode === 'vpn_tunnel';
      const isTelnet = accessMode === 'telnet';
      const lanPort = formData.targetLanPort ?? (isTelnet ? 23 : getDefaultWebPort(formData.vendor, 'web'));
      const createRes: any = await networkService.createOltDevice({
        tenantId: formData.tenantId,
        deviceCode: formData.deviceCode.trim(),
        deviceName: addedName,
        connectionMode: isViaRouter ? 'vpn_tunnel' : 'direct',
        parentRouterId: isViaRouter ? formData.parentRouterId : undefined,
        targetLanIp: isViaRouter ? formData.targetLanIp?.trim() : undefined,
        targetLanPort: isViaRouter ? lanPort : undefined,
        vendor: formData.vendor || 'vsol',
        ponType: formData.ponType || 'gpon',
        totalPonPorts: formData.totalPonPorts || 8,
        managementIp: isViaRouter ? (formData.targetLanIp?.trim() || '') : formData.managementIp.trim(),
        dnsName: formData.dnsName?.trim() || undefined,
        managementPort: isViaRouter
          ? (isTelnet ? lanPort : 0)
          : (isTelnet ? (formData.managementPort ?? 23) : 0),
        webPort: isViaRouter
          ? (isTelnet ? 0 : lanPort)
          : (isTelnet ? 0 : (formData.webPort ?? getDefaultWebPort(formData.vendor, 'web'))),
        snmpCommunity: 'public',
        snmpPort: 161,
        apiUsername: formData.apiUsername?.trim() || undefined,
        apiPassword: formData.apiPassword || undefined,
        isProduction: true,
      });
      const newDeviceId = createRes?.data?.deviceId ? String(createRes.data.deviceId) : '';
      if (newDeviceId) {
        if (!createRes?.syncStarted && (!isViaRouter || createRes?.data?.routerNatProvisioned)) {
          networkService.syncOlt(newDeviceId).catch(() => {});
        }
        if (createRes?.syncStarted) {
          monitorOltSync(newDeviceId, addedName);
        }
      }
      if (isViaRouter && createRes?.data?.routerNatProvisioned === false) {
        await showSuccess(
          'OLT Saved (Router Offline)',
          createRes?.data?.routerNatMessage || 'OLT saved, but the ISP router could not be reached right now. Click "Sync Router NAT" once the router is online.',
        );
      } else {
        await showSuccess(
          'Success!',
          createRes?.data?.routerNatMessage || 'OLT device added and synchronization started automatically.',
          { timer: 2000 },
        );
      }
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
      const isViaRouter = formData.connectionMode === 'vpn_tunnel';
      const isTelnet = accessMode === 'telnet';
      const lanPort = formData.targetLanPort ?? (isTelnet ? 23 : getDefaultWebPort(formData.vendor, 'web'));
      const payload: UpdateNetworkDevicePayload = {
        deviceName: formData.deviceName.trim(),
        vendor: formData.vendor || 'vsol',
        connectionMode: isViaRouter ? 'vpn_tunnel' : 'direct',
        parentRouterId: isViaRouter ? (formData.parentRouterId || null) : null,
        targetLanIp: isViaRouter ? (formData.targetLanIp?.trim() || null) : null,
        targetLanPort: isViaRouter ? lanPort : null,
        ponType: formData.ponType || 'gpon',
        totalPonPorts: formData.totalPonPorts || 8,
        managementIp: isViaRouter ? (formData.targetLanIp?.trim() || '') : formData.managementIp.trim(),
        dnsName: formData.dnsName?.trim() || undefined,
        managementPort: isViaRouter
          ? (isTelnet ? lanPort : 0)
          : (isTelnet ? (formData.managementPort ?? 23) : 0),
        webPort: isViaRouter
          ? (isTelnet ? 0 : lanPort)
          : (isTelnet ? 0 : (formData.webPort ?? getDefaultWebPort(formData.vendor, 'web'))),
        snmpCommunity: formData.snmpCommunity?.trim() || 'public',
        snmpPort: formData.snmpPort ?? 161,
        apiUsername: formData.apiUsername?.trim() || undefined,
        ...(formData.apiPassword ? { apiPassword: formData.apiPassword } : {}),
        isProduction: true,
      };
      const updateRes: any = await networkService.updateNetworkDevice(editingDevice.networkDeviceId, payload);
      if (isViaRouter && updateRes?.data?.routerNatProvisioned === false) {
        await showSuccess(
          'OLT Updated (Router Offline)',
          updateRes?.data?.routerNatMessage || 'OLT updated, but router NAT rules could not be pushed right now.',
        );
      } else {
        await showSuccess('Success!', updateRes?.data?.routerNatMessage || 'OLT device updated successfully.', { timer: 1600 });
      }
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
    const mode: 'web' | 'telnet' = (device.webPort && device.webPort > 0)
      ? 'web'
      : (device.managementPort && device.managementPort > 0 ? 'telnet' : 'web');
    setAccessMode(mode);
    setTestResult(null);
    setFormData({
      deviceCode: device.deviceCode,
      deviceName: device.deviceName,
      connectionMode: device.connectionMode || 'direct',
      parentRouterId: device.parentRouterId || '',
      targetLanIp: device.targetLanIp || '',
      targetLanPort: device.targetLanPort ?? (mode === 'telnet' ? (device.managementPort || 23) : (device.webPort || getDefaultWebPort(device.vendor, 'web'))),
      vendor: device.vendor || 'vsol',
      ponType: (device.ponType as any) || 'gpon',
      totalPonPorts: device.totalPonPorts || 8,
      managementIp: device.managementIp || '',
      dnsName: device.dnsName || '',
      managementPort: device.managementPort ?? (mode === 'telnet' ? 23 : 0),
      webPort: device.webPort ?? (mode === 'web' ? getDefaultWebPort(device.vendor, 'web') : 0),
      snmpCommunity: device.snmpCommunity || 'public',
      snmpPort: device.snmpPort ?? 161,
      apiUsername: device.apiUsername || '',
      apiPassword: '',
      isProduction: true,
    });
    setShowEditModal(true);
  };

  const handleSyncRouterNat = async (device: NetworkDevice) => {
    setOpenPingMenuId(null);
    showLoading('Configuring Router NAT...', `Pushing port-forward rules for ${device.deviceName} to ISP router...`);
    try {
      const res = await networkService.syncOltRouterNat(device.networkDeviceId);
      closeAlert();
      if (res.success) {
        toast.success(res.message || 'Router NAT rules synchronized!');
        loadDevices(selectedTenantFilter);
      } else {
        toast.error(res.message || 'Failed to configure router NAT');
      }
    } catch (err: any) {
      closeAlert();
      toast.error(err?.response?.data?.message || err?.message || 'Failed to sync router NAT');
    }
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
      connectionMode: 'direct',
      parentRouterId: '',
      targetLanIp: '',
      targetLanPort: 80,
      vendor: 'vsol',
      ponType: 'gpon',
      totalPonPorts: 8,
      managementIp: '',
      dnsName: '',
      managementPort: 0,
      webPort: 80,
      snmpCommunity: 'public',
      snmpPort: 161,
      apiUsername: 'admin',
      apiPassword: '',
      isProduction: true,
      tenantId: isSaas ? defaultTenantId : undefined,
    });
    setFormErrors({});
    setAccessMode('web');
    setTestResult(null);
    setIsTestingPing(false);
    setIsTestingLogin(false);
    networkService.getNextDeviceCode(isSaas ? defaultTenantId : undefined).then((res) => {
      if (res?.deviceCode) {
        setFormData((prev) => ({ ...prev, deviceCode: res.deviceCode }));
      }
    }).catch(() => {});
  };

  const canRunPreFlightTest =
    formData.connectionMode === 'vpn_tunnel'
      ? Boolean(formData.parentRouterId && formData.targetLanIp?.trim())
      : Boolean(formData.managementIp?.trim());

  const handleAccessModeChange = (nextMode: 'web' | 'telnet') => {
    setAccessMode(nextMode);
    setTestResult(null);
    if (nextMode === 'telnet') {
      setFormData((p) => ({
        ...p,
        managementPort: p.managementPort && p.managementPort > 0 ? p.managementPort : 23,
        webPort: 0,
        targetLanPort: 23,
      }));
    } else {
      const defWeb = getDefaultWebPort(formData.vendor, 'web');
      setFormData((p) => ({
        ...p,
        webPort: p.webPort && p.webPort > 0 ? p.webPort : defWeb,
        managementPort: 0,
        targetLanPort: defWeb,
      }));
    }
  };

  const renderOltFormFields = (isEdit: boolean) => {
    const isViaRouter = formData.connectionMode === 'vpn_tunnel';
    const isTelnet = accessMode === 'telnet';
    const portLabel = isTelnet ? 'Telnet Port' : 'Web Port';
    const portPlaceholder = String(isTelnet ? 23 : getDefaultWebPort(formData.vendor, 'web'));
    const inputClass =
      'w-full min-w-0 min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium';
    const noAutofillProps = {
      autoComplete: 'off',
      'data-lpignore': 'true',
      'data-1p-ignore': 'true',
      'data-form-type': 'other',
      readOnly: true,
      onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
        e.currentTarget.readOnly = false;
      },
    };
    const parseDigitsOnly = (raw: string): number | undefined => parseOptionalPort(raw.replace(/\D/g, ''));

    return (
      <>
        {!isEdit && isSaas && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              ISP / Tenant <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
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
                className={`${inputClass} pl-9 cursor-pointer`}
              >
                <option value="" disabled>Select ISP / Tenant</option>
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
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Device Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            name="olt_device_title"
            required
            value={formData.deviceName}
            onChange={(e) => setFormData((p) => ({ ...p, deviceName: e.target.value }))}
            className={`${inputClass} ${formErrors.deviceName ? 'border-red-500' : ''}`}
            placeholder="e.g. Main OLT - Gulshan POP"
            {...noAutofillProps}
          />
          {formErrors.deviceName && <p className="mt-1 text-xs text-red-500">{formErrors.deviceName}</p>}
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="min-w-0">
            <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Vendor <span className="text-red-500">*</span>
            </label>
            <select
              value={formData.vendor || 'vsol'}
              onChange={(e) => {
                const v = e.target.value;
                const nextWeb = getDefaultWebPort(v, 'web');
                setFormData((p) => ({
                  ...p,
                  vendor: v,
                  webPort: accessMode === 'web' ? nextWeb : 0,
                  managementPort: accessMode === 'telnet' ? (p.managementPort || 23) : 0,
                  targetLanPort: accessMode === 'telnet' ? 23 : nextWeb,
                  totalPonPorts: (v === 'cdata' || v === 'focuscom' || v === 'bdcom') ? 4 : p.totalPonPorts,
                  apiUsername: (v === 'atop' || v === 'cdata') && !p.apiUsername ? (v === 'atop' ? 'root' : 'admin') : p.apiUsername,
                  apiPassword: (v === 'atop' || v === 'cdata') && !p.apiPassword ? 'admin' : p.apiPassword,
                }));
              }}
              className={inputClass}
            >
              <option value="vsol">VSOL</option>
              <option value="cdata">C-Data / IT-Link / ITCOM</option>
              <option value="atop">ATOP</option>
              <option value="bdcom">BDCOM</option>
              <option value="btpon">BTPON / TBS</option>
              <option value="focuscom">Focuscom</option>
              <option value="huawei">Huawei</option>
              <option value="zte">ZTE</option>
              <option value="syrotech">Syrotech</option>
              <option value="other">Other OLT</option>
            </select>
          </div>

          <div className="min-w-0">
            <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              PON Type
            </label>
            <select
              value={formData.ponType || 'epon'}
              onChange={(e) => setFormData((p) => ({ ...p, ponType: e.target.value }))}
              className={inputClass}
            >
              <option value="epon">EPON</option>
              <option value="gpon">GPON</option>
              <option value="xgs-pon">XGS-PON</option>
            </select>
          </div>

          <div className="min-w-0">
            <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              PON Ports
            </label>
            <select
              value={formData.totalPonPorts || 8}
              onChange={(e) => setFormData((p) => ({ ...p, totalPonPorts: parseInt(e.target.value, 10) || 8 }))}
              className={inputClass}
            >
              <option value={4}>4P</option>
              <option value={8}>8P</option>
              <option value={16}>16P</option>
              <option value={32}>32P</option>
            </select>
          </div>
        </div>

        {/* Connection Mode */}
        <div className="grid grid-cols-2 gap-1.5 sm:gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80">
          <button
            type="button"
            onClick={() => {
              setTestResult(null);
              setFormData((p) => ({ ...p, connectionMode: 'direct' }));
            }}
            className={`min-w-0 min-h-[38px] flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
              !isViaRouter
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Direct IP</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTestResult(null);
              const defPort = isTelnet ? 23 : getDefaultWebPort(formData.vendor, 'web');
              setFormData((p) => ({
                ...p,
                connectionMode: 'vpn_tunnel',
                targetLanPort: p.targetLanPort || defPort,
              }));
            }}
            className={`min-w-0 min-h-[38px] flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
              isViaRouter
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Server className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden truncate">Via Router</span>
            <span className="hidden sm:inline truncate">Via ISP Router (Private IP)</span>
          </button>
        </div>

        {/* Network & Access Port */}
        {isViaRouter ? (
          <div className="space-y-3 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Router <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={formData.parentRouterId || ''}
                  onChange={(e) => setFormData((p) => ({ ...p, parentRouterId: e.target.value }))}
                  className={`${inputClass} ${formErrors.parentRouterId ? 'border-red-500' : ''}`}
                >
                  <option value="">
                    {isLoadingRouters ? 'Loading routers...' : 'Select Router'}
                  </option>
                  {routersList.map((r) => (
                    <option key={r.networkDeviceId} value={r.networkDeviceId}>
                      {r.deviceName} ({r.connectionMode === 'vpn_tunnel' ? `VPN: ${r.vpnIp || r.managementIp}` : r.managementIp})
                    </option>
                  ))}
                </select>
                {formErrors.parentRouterId && <p className="mt-1 text-xs text-red-500">{formErrors.parentRouterId}</p>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Access Type
                </label>
                <select
                  value={accessMode}
                  onChange={(e) => handleAccessModeChange(e.target.value as 'web' | 'telnet')}
                  className={inputClass}
                >
                  <option value="web">Web API</option>
                  <option value="telnet">Telnet CLI</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  OLT Private IP <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  name="olt_private_ip_addr"
                  required
                  value={formData.targetLanIp || ''}
                  onChange={(e) => setFormData((p) => ({ ...p, targetLanIp: e.target.value }))}
                  placeholder="192.168.10.2"
                  className={`${inputClass} font-mono ${formErrors.targetLanIp ? 'border-red-500' : ''}`}
                  {...noAutofillProps}
                />
                {formErrors.targetLanIp && <p className="mt-1 text-xs text-red-500">{formErrors.targetLanIp}</p>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {portLabel} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  name="olt_lan_port_num"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  required
                  value={formData.targetLanPort ?? ''}
                  onChange={(e) => setFormData((p) => ({ ...p, targetLanPort: parseDigitsOnly(e.target.value) }))}
                  placeholder={portPlaceholder}
                  className={`${inputClass} font-mono ${formErrors.targetLanPort ? 'border-red-500' : ''}`}
                  {...noAutofillProps}
                />
                {formErrors.targetLanPort && <p className="mt-1 text-xs text-red-500">{formErrors.targetLanPort}</p>}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="col-span-2 sm:col-span-1 sm:order-2 min-w-0">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Management IP <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                name="olt_direct_mgmt_ip"
                required
                value={formData.managementIp}
                onChange={(e) => setFormData((p) => ({ ...p, managementIp: e.target.value }))}
                className={`${inputClass} font-mono ${formErrors.managementIp ? 'border-red-500' : ''}`}
                placeholder="192.168.1.10"
                {...noAutofillProps}
              />
              {formErrors.managementIp && <p className="mt-1 text-xs text-red-500">{formErrors.managementIp}</p>}
            </div>

            <div className="sm:order-1 min-w-0">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Access Type
              </label>
              <select
                value={accessMode}
                onChange={(e) => handleAccessModeChange(e.target.value as 'web' | 'telnet')}
                className={inputClass}
              >
                <option value="web">Web API</option>
                <option value="telnet">Telnet CLI</option>
              </select>
            </div>

            <div className="sm:order-3 min-w-0">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {portLabel} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                name="olt_direct_port_num"
                inputMode="numeric"
                pattern="[0-9]*"
                required
                value={isTelnet ? (formData.managementPort ?? '') : (formData.webPort ?? '')}
                onChange={(e) => {
                  const val = parseDigitsOnly(e.target.value);
                  setFormData((p) =>
                    isTelnet
                      ? { ...p, managementPort: val, webPort: 0 }
                      : { ...p, webPort: val, managementPort: 0 },
                  );
                }}
                placeholder={portPlaceholder}
                className={`${inputClass} font-mono ${(isTelnet ? formErrors.managementPort : formErrors.webPort) ? 'border-red-500' : ''}`}
                {...noAutofillProps}
              />
              {isTelnet
                ? formErrors.managementPort && <p className="mt-1 text-xs text-red-500">{formErrors.managementPort}</p>
                : formErrors.webPort && <p className="mt-1 text-xs text-red-500">{formErrors.webPort}</p>}
            </div>
          </div>
        )}

        {/* Credentials */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Username {!isEdit && <span className="text-red-500">*</span>}
            </label>
            <input
              type="text"
              name="olt_api_account_name"
              required={!isEdit}
              value={formData.apiUsername || ''}
              onChange={(e) => setFormData((p) => ({ ...p, apiUsername: e.target.value }))}
              className={`${inputClass} ${formErrors.apiUsername ? 'border-red-500' : ''}`}
              placeholder="admin"
              {...noAutofillProps}
            />
            {formErrors.apiUsername && <p className="mt-1 text-xs text-red-500">{formErrors.apiUsername}</p>}
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 truncate">
              {isEdit ? 'Password (optional)' : <>Password <span className="text-red-500">*</span></>}
            </label>
            <input
              type="password"
              name="olt_api_secret_key"
              required={!isEdit}
              value={formData.apiPassword || ''}
              onChange={(e) => setFormData((p) => ({ ...p, apiPassword: e.target.value }))}
              className={`${inputClass} ${formErrors.apiPassword ? 'border-red-500' : ''}`}
              placeholder={isEdit ? 'Keep current' : 'Password'}
              {...noAutofillProps}
              autoComplete="new-password"
            />
            {formErrors.apiPassword && <p className="mt-1 text-xs text-red-500">{formErrors.apiPassword}</p>}
          </div>
        </div>

        {/* SNMP (Edit modal only) */}
        {isEdit && (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                SNMP Community
              </label>
              <input
                type="text"
                name="olt_snmp_comm_str"
                value={formData.snmpCommunity ?? ''}
                onChange={(e) => setFormData((p) => ({ ...p, snmpCommunity: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="public"
                {...noAutofillProps}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                SNMP Port
              </label>
              <input
                type="text"
                name="olt_snmp_port_num"
                inputMode="numeric"
                pattern="[0-9]*"
                value={formData.snmpPort ?? ''}
                onChange={(e) => setFormData((p) => ({ ...p, snmpPort: parseDigitsOnly(e.target.value) }))}
                className={`${inputClass} font-mono ${formErrors.snmpPort ? 'border-red-500' : ''}`}
                placeholder="161"
                {...noAutofillProps}
              />
              {formErrors.snmpPort && <p className="mt-1 text-xs text-red-500">{formErrors.snmpPort}</p>}
            </div>
          </div>
        )}

        {/* Connection Pre-Flight Check */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleTestPing(formData)}
              disabled={isTestingPing || isTestingLogin || !canRunPreFlightTest}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isTestingPing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />}
              <span>{isTestingPing ? 'Pinging...' : 'Ping Test'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTestLogin(formData)}
              disabled={isTestingPing || isTestingLogin || !canRunPreFlightTest || !formData.apiUsername}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isTestingLogin ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
              <span>{isTestingLogin ? 'Verifying...' : 'Login Test'}</span>
            </button>
          </div>

          {testResult && (
            <div
              className={`px-3 py-2 rounded-lg text-xs font-medium flex flex-wrap items-center justify-between gap-2 border ${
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
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 shrink-0">
                  {testResult.latencyMs} ms
                </span>
              )}
            </div>
          )}
        </div>
      </>
    );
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
        {showAddModal && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-2 sm:p-4 bg-slate-950/50 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xl w-full max-w-xl max-h-[94dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden min-w-0">
              <div className="px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 bg-white dark:bg-slate-900 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0">
                    <Cpu className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Add OLT Device
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); resetForm(); }}
                  className="p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAddSubmit} autoComplete="off" className="flex flex-col flex-1 min-h-0 min-w-0">
                <div className="p-3 sm:p-5 space-y-2 sm:space-y-3 overflow-y-auto flex-1 min-w-0">
                  {renderOltFormFields(false)}
                </div>

                <div className="px-3 py-2.5 sm:px-5 sm:py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => { setShowAddModal(false); resetForm(); }}
                    className="flex-1 sm:flex-none px-4 py-2 min-h-[38px] sm:min-h-[36px] rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2 min-h-[38px] sm:min-h-[36px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                    <span>{isSubmitting ? 'Adding...' : 'Add OLT'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

        {/* Sync All OLTs Modal */}
        {showSyncAllModal && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/50 animate-in fade-in duration-200">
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
          </div>,
          document.body,
        )}

        {/* Edit OLT Modal */}
        {showEditModal && editingDevice && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-2 sm:p-4 bg-slate-950/50 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xl w-full max-w-xl max-h-[94dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden min-w-0">
              <div className="px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 bg-white dark:bg-slate-900 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 border border-teal-100 dark:border-teal-900/50 flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Edit OLT Device
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowEditModal(false); setEditingDevice(null); resetForm(); }}
                  className="p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleEditSubmit} autoComplete="off" className="flex flex-col flex-1 min-h-0 min-w-0">
                <div className="p-3 sm:p-5 space-y-2 sm:space-y-3 overflow-y-auto flex-1 min-w-0">
                  {renderOltFormFields(true)}
                </div>

                <div className="px-3 py-2.5 sm:px-5 sm:py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => { setShowEditModal(false); setEditingDevice(null); resetForm(); }}
                    className="flex-1 sm:flex-none px-4 py-2 min-h-[38px] sm:min-h-[36px] rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2 min-h-[38px] sm:min-h-[36px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : null}
                    <span>{isSubmitting ? 'Updating...' : 'Update OLT'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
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
                {device.connectionMode === 'vpn_tunnel' && device.parentRouterId && (
                  <button
                    type="button"
                    onClick={() => handleSyncRouterNat(device)}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/25 flex items-center gap-2.5 transition-colors"
                  >
                    <Server className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Sync Router NAT</span>
                  </button>
                )}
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
                          {device.connectionMode === 'vpn_tunnel' && device.targetLanIp
                            ? `${device.targetLanIp}:${device.targetLanPort || ''}`
                            : (device.managementIp || '—')}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">
                          {device.connectionMode === 'vpn_tunnel' ? 'Router Forward' : 'Ports (Web / CLI)'}
                        </span>
                        <span className="font-mono text-slate-700 dark:text-slate-300 truncate block">
                          {device.connectionMode === 'vpn_tunnel'
                            ? `${device.managementIp}:${device.webPort || device.managementPort}`
                            : `${device.webPort || 80} / ${device.managementPort || 23}`}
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
                          {device.connectionMode === 'vpn_tunnel' && device.targetLanIp ? (
                            <>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-slate-900 dark:text-slate-100 font-semibold">
                                  {device.targetLanIp}:{device.targetLanPort || ''}
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                  Via Router
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {device.parentRouterName ? `${device.parentRouterName} · ` : ''}
                                {device.managementIp}:{device.webPort || device.managementPort}
                              </div>
                            </>
                          ) : (
                            <>
                              <span className="text-slate-900 dark:text-slate-100 font-semibold">{device.managementIp || '—'}</span>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                Web: {device.webPort || 80} | CLI: {device.managementPort || 23}
                              </div>
                            </>
                          )}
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
