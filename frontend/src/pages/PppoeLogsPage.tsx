import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Activity, 
  RefreshCw, 
  Search, 
  Server, 
  UserCheck, 
  UserX, 
  AlertCircle, 
  Copy, 
  Check, 
  ExternalLink,
  Filter,
  Terminal,
  Calendar,
  X,
  Database,
  Globe,
  Clock,
  Layers,
  Download,
  CheckCircle2,
  XCircle,
  Zap,
  CheckCheck,
  ChevronDown,
  Wifi,
  WifiOff,
  ShieldAlert,
} from 'lucide-react';
import { api } from '@/lib/api';
import { PageHeader, MetricCard, ModernCheckbox } from '@/components/common';
import { Link } from 'react-router-dom';
import { useToastContext } from '@/contexts/ToastContext';
import { useAuthStore } from '@/stores/authStore';

interface RouterOption {
  network_device_id: string;
  device_name: string;
  management_ip: string;
  syslog_token?: string;
  status?: string;
}

interface LogCustomer {
  customer_id: string;
  customer_code: string;
  full_name: string;
  phone?: string;
  owner_id?: string;
  owner_name?: string;
  owner_role?: string;
  status?: string;
  is_expired?: boolean;
  expires_at?: string | null;
  billing_status?: string | null;
  caller_id?: string | null;
}

interface PppoeLogItem {
  id: string;
  time: string;
  logged_at?: string;
  topics?: string;
  event_type: 'connected' | 'disconnected' | 'auth_failed' | 'info';
  action?: 'login' | 'logout' | 'failed' | 'connected' | 'authenticated' | 'info';
  remarks?: string;
  is_expired?: boolean;
  username: string | null;
  customer: LogCustomer | null;
  assigned_ip?: string | null;
  ip: string | null;
  caller_mac?: string | null;
  mac: string | null;
  registered_mac?: string | null;
  detected_mac?: string | null;
  interface_name?: string | null;
  session_time_seconds?: number | null;
  bytes_uploaded?: number | null;
  bytes_downloaded?: number | null;
  disconnect_reason?: string | null;
  message: string;
  raw_message?: string;
  router_id?: string;
  router_name?: string;
  correlated?: boolean;
  package_info?: string;
  pool_queue?: string | null;
  vlan_mik?: string;
  allowed_mik?: string;
  zone?: string;
}

interface PppoeLogsResponse {
  success: boolean;
  data?: PppoeLogItem[];
  logs?: PppoeLogItem[];
  total: number;
  pagination?: {
    total: number;
    page: number;
    per_page: number;
    total_pages: number;
  };
  routers: RouterOption[];
  current_router?: {
    network_device_id: string;
    device_name: string;
    management_ip: string;
    management_port: number;
  } | null;
  metrics?: {
    connected?: number;
    disconnected?: number;
    auth_failed?: number;
  };
  is_online?: boolean;
  user_role?: string;
  is_admin?: boolean;
  status_message?: string;
  tier?: {
    mode: 'short_term_redis' | 'long_term_victoria' | 'disabled';
    label: string;
    badge: string;
    retention: string;
    engine: string;
    max_live_logs?: number;
  };
}

interface SyslogSetupScriptResponse {
  success: boolean;
  router: {
    id: string;
    name: string;
    ip: string;
    syslog_token: string;
  };
  server_host: string;
  server_port: number;
  host_source?: string;
  prefix: string;
  script: string;
  message?: string;
}

function formatLogTimestamp(ts: string | undefined): { date: string; time: string } {
  if (!ts) return { date: '—', time: '—' };
  try {
    const cleanTs = ts.includes(' ') && !ts.includes('T') ? ts.replace(' ', 'T') : ts;
    const d = new Date(cleanTs);
    if (isNaN(d.getTime())) {
      return { date: ts, time: '' };
    }
    const day = d.getDate();
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    const yr = d.getFullYear();
    const h = String(d.getHours()).padStart(2, '0');
    const m = String(d.getMinutes()).padStart(2, '0');
    const s = String(d.getSeconds()).padStart(2, '0');
    return {
      date: `${day} ${mon} ${yr}`,
      time: `${h}:${m}:${s}`,
    };
  } catch {
    return { date: ts, time: '' };
  }
}

function formatIspLoginTime(ts: string | undefined): string {
  if (!ts) return '—';
  try {
    const cleanTs = ts.includes(' ') && !ts.includes('T') ? ts.replace(' ', 'T') : ts;
    const d = new Date(cleanTs);
    if (isNaN(d.getTime())) return ts;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    const secs = String(d.getSeconds()).padStart(2, '0');
    return `${day}/${month} ${hours}:${mins}:${secs}`;
  } catch {
    return ts;
  }
}

export default function PppoeLogsPage() {
  const toast = useToastContext();
  const { user } = useAuthStore();
  const isSaasAdmin = user?.user_type === 'saas' || (user?.role_code ?? '').toLowerCase() === 'saas_admin';
  const [logs, setLogs] = useState<PppoeLogItem[]>([]);
  const [routers, setRouters] = useState<RouterOption[]>([]);
  const [selectedRouterId, setSelectedRouterId] = useState<string>('all');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'isp_sample' | 'detailed'>('isp_sample');
  const [sortColumn, setSortColumn] = useState<string>('time');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [eventTypeFilter, setEventTypeFilter] = useState<'all' | 'connected' | 'disconnected' | 'auth_failed'>('all');
  const [dateRangePreset, setDateRangePreset] = useState<'all' | 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | '7d' | '30d' | 'custom'>('all');
  const [customDateFrom, setCustomDateFrom] = useState<string>('');
  const [customDateTo, setCustomDateTo] = useState<string>('');
  const [userFilter, setUserFilter] = useState<string | null>(null);

  // Selection state (ModernCheckbox)
  const [selectedLogIds, setSelectedLogIds] = useState<Set<string>>(new Set());

  // Pagination (Default 100 entries matching sample)
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number>(100);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);

  // Stats
  const [metrics, setMetrics] = useState<{ connected: number; disconnected: number; auth_failed: number }>({
    connected: 0,
    disconnected: 0,
    auth_failed: 0,
  });

  // UI state
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [refreshInterval, setRefreshInterval] = useState<number>(60); // Default: 1 min

  // Setup Modal State & 1-Click Trigger
  const [showSetupModal, setShowSetupModal] = useState<boolean>(false);
  const [setupModalRouterId, setSetupModalRouterId] = useState<string>('');
  const [setupScriptData, setSetupScriptData] = useState<SyslogSetupScriptResponse | null>(null);
  const [isLoadingScript, setIsLoadingScript] = useState<boolean>(false);
  const [customServerHost, setCustomServerHost] = useState<string>('');
  const [isConfiguringRouter, setIsConfiguringRouter] = useState<boolean>(false);
  const [autoSetupSuccess, setAutoSetupSuccess] = useState<string | null>(null);
  const [autoSetupError, setAutoSetupError] = useState<string | null>(null);

  // Fetch Logs from High-Throughput Engine (Reads 100% from Redis)
  const fetchLogs = useCallback(async (isSilent = false, isForce = false) => {
    if (!isSilent) setIsLoading(true);
    else setIsRefreshing(true);
    setError(null);

    try {
      const params: Record<string, any> = {
        page,
        per_page: perPage,
      };

      if (isForce) {
        params.force = 1;
      }

      if (selectedRouterId && selectedRouterId !== 'all') {
        params.router_id = selectedRouterId;
      }

      if (eventTypeFilter && eventTypeFilter !== 'all') {
        params.event_type = eventTypeFilter;
      }

      if (userFilter) {
        params.username = userFilter;
      } else if (searchQuery.trim()) {
        params.search = searchQuery.trim();
      }

      // Date Range Calculation
      const today = new Date();
      const formatDate = (d: Date) => d.toISOString().split('T')[0];

      if (dateRangePreset === 'today') {
        params.date_from = formatDate(today);
        params.date_to = formatDate(today);
      } else if (dateRangePreset === 'yesterday') {
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        params.date_from = formatDate(yesterday);
        params.date_to = formatDate(yesterday);
      } else if (dateRangePreset === 'this_week') {
        const dayOfWeek = today.getDay(); // 0 is Sunday, 1 is Monday
        const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const monday = new Date(today);
        monday.setDate(monday.getDate() + mondayOffset);
        params.date_from = formatDate(monday);
        params.date_to = formatDate(today);
      } else if (dateRangePreset === 'last_week') {
        const dayOfWeek = today.getDay();
        const lastMondayOffset = (dayOfWeek === 0 ? -6 : 1 - dayOfWeek) - 7;
        const lastMonday = new Date(today);
        lastMonday.setDate(lastMonday.getDate() + lastMondayOffset);
        const lastSunday = new Date(lastMonday);
        lastSunday.setDate(lastMonday.getDate() + 6);
        params.date_from = formatDate(lastMonday);
        params.date_to = formatDate(lastSunday);
      } else if (dateRangePreset === 'this_month') {
        const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
        params.date_from = formatDate(firstDay);
        params.date_to = formatDate(today);
      } else if (dateRangePreset === 'last_month') {
        const firstDayLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        const lastDayLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
        params.date_from = formatDate(firstDayLastMonth);
        params.date_to = formatDate(lastDayLastMonth);
      } else if (dateRangePreset === '7d') {
        const d7 = new Date(today);
        d7.setDate(d7.getDate() - 7);
        params.date_from = formatDate(d7);
        params.date_to = formatDate(today);
      } else if (dateRangePreset === '30d') {
        const d30 = new Date(today);
        d30.setDate(d30.getDate() - 30);
        params.date_from = formatDate(d30);
        params.date_to = formatDate(today);
      } else if (dateRangePreset === 'custom') {
        if (customDateFrom) params.date_from = customDateFrom;
        if (customDateTo) params.date_to = customDateTo;
      }

      const response = await api.get<PppoeLogsResponse>('/logs/pppoe', { params });

      if (response.data.success) {
        const rawLogs = (response.data.data || response.data.logs || []).filter(
          (l) => Boolean(l.customer && l.customer.customer_id)
        );
        setLogs(rawLogs);
        setRouters(response.data.routers || []);

        const pagination = response.data.pagination;
        if (pagination) {
          setTotalRecords(pagination.total);
          setTotalPages(pagination.total_pages || Math.ceil(pagination.total / perPage) || 1);
        } else {
          const tot = response.data.total ?? rawLogs.length;
          setTotalRecords(tot);
          setTotalPages(Math.ceil(tot / perPage) || 1);
        }

        if (response.data.metrics) {
          setMetrics({
            connected: response.data.metrics.connected || 0,
            disconnected: response.data.metrics.disconnected || 0,
            auth_failed: response.data.metrics.auth_failed || 0,
          });
        }
      } else {
        setError(response.data.status_message || 'Failed to fetch PPPoE connection logs');
      }
    } catch (err: any) {
      console.error('Error fetching PPPoE logs:', err);
      // Fallback
      try {
        const fallbackRes = await api.get<PppoeLogsResponse>('/network/pppoe-logs', { 
          params: { router_id: selectedRouterId, ...(isForce ? { force: 1 } : {}) } 
        });
        if (fallbackRes.data.success) {
          const fallbackLogs = (fallbackRes.data.logs || []).filter(
            (l) => Boolean(l.customer && l.customer.customer_id)
          );
          const tot = fallbackRes.data.total ?? fallbackLogs.length;
          setLogs(fallbackLogs);
          setRouters(fallbackRes.data.routers || []);
          setTotalRecords(tot);
          setTotalPages(Math.ceil(tot / perPage) || 1);
          if (fallbackRes.data.metrics) {
            setMetrics({
              connected: fallbackRes.data.metrics.connected || 0,
              disconnected: fallbackRes.data.metrics.disconnected || 0,
              auth_failed: fallbackRes.data.metrics.auth_failed || 0,
            });
          }
          return;
        }
      } catch {}
      const msg = err?.response?.data?.message || err?.message || 'Error communicating with logging service';
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [page, perPage, selectedRouterId, eventTypeFilter, userFilter, searchQuery, dateRangePreset, customDateFrom, customDateTo, toast]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Clear selections when page or filters change
  useEffect(() => {
    setSelectedLogIds(new Set());
  }, [page, perPage, selectedRouterId, eventTypeFilter, userFilter, searchQuery]);

  // Auto-refresh interval (based on selected interval, e.g. 1 min, 2 min, etc.)
  useEffect(() => {
    if (!refreshInterval || refreshInterval <= 0) return;
    const interval = setInterval(() => {
      fetchLogs(true);
    }, refreshInterval * 1000);
    return () => clearInterval(interval);
  }, [refreshInterval, fetchLogs]);

  const hostDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch Syslog Setup Script with Auto-Detected IP & Token (SaaS Admin only)
  const fetchSetupScript = useCallback(async (rId: string, overrideHost?: string, silent = false) => {
    if (!isSaasAdmin || !rId) return;
    if (!silent) setIsLoadingScript(true);
    setAutoSetupSuccess(null);
    setAutoSetupError(null);
    try {
      const params: Record<string, any> = { router_id: rId };
      if (overrideHost !== undefined && overrideHost.trim() !== '') {
        params.server_host = overrideHost.trim();
      }
      const res = await api.get<SyslogSetupScriptResponse>('/routers/syslog-script', { params });
      if (res.data.success) {
        setSetupScriptData(res.data);
        if (overrideHost === undefined) {
          setCustomServerHost(res.data.server_host);
        }
      }
    } catch (err) {
      console.error('Failed to load setup script:', err);
    } finally {
      if (!silent) setIsLoadingScript(false);
    }
  }, [isSaasAdmin]);

  useEffect(() => {
    return () => {
      if (hostDebounceRef.current) clearTimeout(hostDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (isSaasAdmin && showSetupModal && setupModalRouterId) {
      fetchSetupScript(setupModalRouterId);
    }
  }, [isSaasAdmin, showSetupModal, setupModalRouterId, fetchSetupScript]);

  const copyToClipboard = (text: string, label = 'Copied to clipboard') => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    toast.success(label);
    setTimeout(() => setCopiedText(null), 1500);
  };

  const handleOpenSetupGuide = () => {
    if (!isSaasAdmin) return;
    const targetId = (selectedRouterId && selectedRouterId !== 'all') 
      ? selectedRouterId 
      : (routers[0]?.network_device_id || '');
    setSetupModalRouterId(targetId);
    setAutoSetupSuccess(null);
    setAutoSetupError(null);
    setShowSetupModal(true);
  };

  // 1-Click Automatic Router Configuration (SaaS Admin only)
  const handle1ClickAutoSetup = async () => {
    if (!isSaasAdmin || !setupModalRouterId) return;
    setIsConfiguringRouter(true);
    setAutoSetupSuccess(null);
    setAutoSetupError(null);

    try {
      const payload = {
        router_id: setupModalRouterId,
        server_host: customServerHost || setupScriptData?.server_host,
        server_port: setupScriptData?.server_port || 514,
      };
      const res = await api.post<{ success: boolean; message: string; script?: string }>('/routers/syslog-auto-setup', payload);
      if (res.data.success) {
        setAutoSetupSuccess(res.data.message || 'Syslog server successfully configured in router!');
        toast.success('MikroTik Router configured automatically!');
        fetchLogs(true);
      } else {
        setAutoSetupError(res.data.message || 'Failed to auto-configure router');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Could not connect to router API. Please check router reachability.';
      setAutoSetupError(msg);
      toast.error('Router auto-configuration failed');
    } finally {
      setIsConfiguringRouter(false);
    }
  };

  const handleFilterByUser = (username: string) => {
    setUserFilter(username);
    setPage(1);
  };

  const clearUserFilter = () => {
    setUserFilter(null);
    setPage(1);
  };

  const handleSort = (column: string) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection('desc');
    }
  };

  const renderSortIndicator = (column: string) => {
    if (sortColumn !== column) {
      return (
        <span className="inline-flex items-center ml-1 text-gray-400 dark:text-gray-500 opacity-45 group-hover:opacity-100 transition-all duration-200">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
          </svg>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center ml-1 text-blue-600 dark:text-blue-400 opacity-100 transition-all duration-200">
        {sortDirection === 'asc' ? (
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
          </svg>
        ) : (
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        )}
      </span>
    );
  };

  // Sorted Logs Memo
  const sortedLogs = useMemo(() => {
    const list = [...logs];
    return list.sort((a, b) => {
      let cmp = 0;
      if (sortColumn === 'time') {
        const timeA = new Date((a.logged_at || a.time || '').replace(' ', 'T')).getTime() || 0;
        const timeB = new Date((b.logged_at || b.time || '').replace(' ', 'T')).getTime() || 0;
        cmp = timeA - timeB;
      } else if (sortColumn === 'username') {
        cmp = (a.username || '').localeCompare(b.username || '');
      } else if (sortColumn === 'remarks') {
        const isExpA = Boolean(a.is_expired || a.remarks === 'Expired' || a.customer?.is_expired);
        const isExpB = Boolean(b.is_expired || b.remarks === 'Expired' || b.customer?.is_expired);
        const remA = a.remarks || (isExpA ? 'Expired' : 'OK');
        const remB = b.remarks || (isExpB ? 'Expired' : 'OK');
        cmp = remA.localeCompare(remB);
      } else if (sortColumn === 'customer') {
        const nameA = a.customer?.full_name || a.username || '';
        const nameB = b.customer?.full_name || b.username || '';
        cmp = nameA.localeCompare(nameB);
      } else if (sortColumn === 'pool_queue') {
        cmp = (a.pool_queue || '').localeCompare(b.pool_queue || '');
      } else if (sortColumn === 'vlan_mik') {
        cmp = (a.vlan_mik || '').localeCompare(b.vlan_mik || '');
      } else if (sortColumn === 'allowed_mik') {
        cmp = (a.allowed_mik || a.router_name || '').localeCompare(b.allowed_mik || b.router_name || '');
      } else if (sortColumn === 'mac') {
        cmp = (a.caller_mac || a.mac || '').localeCompare(b.caller_mac || b.mac || '');
      } else if (sortColumn === 'zone') {
        cmp = (a.zone || '').localeCompare(b.zone || '');
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [logs, sortColumn, sortDirection]);

  // Modern Checkbox Selection Handlers
  const isAllSelected = useMemo(() => {
    if (logs.length === 0) return false;
    return logs.every((l) => selectedLogIds.has(l.id));
  }, [logs, selectedLogIds]);

  const isIndeterminate = useMemo(() => {
    if (logs.length === 0) return false;
    const someSelected = logs.some((l) => selectedLogIds.has(l.id));
    return someSelected && !isAllSelected;
  }, [logs, selectedLogIds, isAllSelected]);

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      const next = new Set(selectedLogIds);
      logs.forEach((l) => next.add(l.id));
      setSelectedLogIds(next);
    } else {
      const next = new Set(selectedLogIds);
      logs.forEach((l) => next.delete(l.id));
      setSelectedLogIds(next);
    }
  };

  const handleSelectLog = (id: string) => {
    const next = new Set(selectedLogIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedLogIds(next);
  };

  // Bulk Actions
  const selectedLogs = useMemo(() => {
    return logs.filter((l) => selectedLogIds.has(l.id));
  }, [logs, selectedLogIds]);

  const handleCopySelectedIps = () => {
    const ips = Array.from(new Set(selectedLogs.map((l) => l.assigned_ip || l.ip).filter(Boolean)));
    if (ips.length === 0) {
      toast.warning('No IP addresses found in selected items');
      return;
    }
    copyToClipboard(ips.join('\n'), `Copied ${ips.length} IP address(es)`);
  };

  const handleCopySelectedMacs = () => {
    const macs = Array.from(new Set(selectedLogs.map((l) => l.caller_mac || l.mac).filter(Boolean)));
    if (macs.length === 0) {
      toast.warning('No MAC addresses found in selected items');
      return;
    }
    copyToClipboard(macs.join('\n'), `Copied ${macs.length} MAC address(es)`);
  };

  const handleCopySelectedUsers = () => {
    const users = Array.from(new Set(selectedLogs.map((l) => l.username).filter(Boolean)));
    if (users.length === 0) {
      toast.warning('No usernames found in selected items');
      return;
    }
    copyToClipboard(users.join(', '), `Copied ${users.length} username(s)`);
  };

  const handleExportSelectedCSV = () => {
    if (selectedLogs.length === 0) return;
    const headers = [
      'Timestamp',
      'Router',
      'Event',
      'Username',
      'Customer Code',
      'Customer Name',
      'IP Address',
      'MAC Address',
      'Interface',
      'Disconnect Reason',
      'Message'
    ];
    const rows = selectedLogs.map((l) => [
      `"${l.logged_at || l.time || ''}"`,
      `"${l.router_name || l.allowed_mik || ''}"`,
      `"${l.event_type || l.action || ''}"`,
      `"${l.username || ''}"`,
      `"${l.customer?.customer_code || ''}"`,
      `"${(l.customer?.full_name || '').replace(/"/g, '""')}"`,
      `"${l.assigned_ip || l.ip || ''}"`,
      `"${l.caller_mac || l.mac || ''}"`,
      `"${l.interface_name || ''}"`,
      `"${l.disconnect_reason || ''}"`,
      `"${(l.message || l.raw_message || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `pppoe_logs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Exported ${selectedLogs.length} logs to CSV`);
  };

  // Pagination page items generator (matches BillingPage / CustomersPage)
  const getPaginationItems = (current: number, total: number): (number | string)[] => {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    if (current <= 4) {
      return [1, 2, 3, 4, 5, '...', total];
    }
    if (current >= total - 3) {
      return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
    }
    return [1, '...', current - 1, current, current + 1, '...', total];
  };

  const startEntryDisplay = totalRecords === 0 ? 0 : (page - 1) * perPage + 1;
  const endEntryDisplay = Math.min(page * perPage, totalRecords);

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={<Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="PPPoE Connection Logs"
        subtitle="Real-time MikroTik router authentication, active logins, and disconnection history"
        badge={`${totalRecords.toLocaleString()} Events`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {isSaasAdmin && (
              <button
                type="button"
                onClick={handleOpenSetupGuide}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                title="View MikroTik remote syslog configuration"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Syslog Setup</span>
              </button>
            )}

            <div className="relative inline-flex items-center">
              <select
                value={selectedRouterId}
                onChange={(e) => {
                  setSelectedRouterId(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by Router"
                className="appearance-none text-xs font-semibold px-3.5 py-2 pr-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition-colors"
              >
                <option value="all">
                  {routers.length > 0 ? `All Routers (${routers.length})` : 'All Routers'}
                </option>
                {routers.map((r) => (
                  <option key={r.network_device_id} value={r.network_device_id}>
                    {r.device_name} ({r.management_ip})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none w-3.5 h-3.5 text-slate-400 absolute right-2.5" />
            </div>

            <div className="relative inline-flex items-center">
              <select
                value={refreshInterval}
                onChange={(e) => setRefreshInterval(Number(e.target.value))}
                className="appearance-none text-xs font-semibold px-3.5 py-2 pr-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition-colors"
                title="Select Auto-Refresh Interval"
              >
                <option value={60}>Auto: 1 min</option>
                <option value={120}>Auto: 2 min</option>
                <option value={300}>Auto: 5 min</option>
                <option value={900}>Auto: 15 min</option>
                <option value={0}>Auto: Off</option>
              </select>
              <div className="pointer-events-none absolute right-2.5 flex items-center gap-1 text-slate-400">
                {refreshInterval > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                <ChevronDown className="w-3.5 h-3.5" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => fetchLogs(false, true)}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing || isLoading ? 'animate-spin text-blue-600' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Interactive Metric Filter Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => { setEventTypeFilter('all'); setPage(1); }}
          className={`text-left rounded-2xl transition-all ${
            eventTypeFilter === 'all' ? 'ring-2 ring-blue-500/30 rounded-2xl' : 'opacity-90 hover:opacity-100'
          }`}
        >
          <MetricCard
            title="Matching Logs"
            value={totalRecords.toLocaleString()}
            subtext="All filtered connection events"
            variant="blue"
            icon={<Database className="w-5 h-5" />}
          />
        </button>

        <button
          type="button"
          onClick={() => { setEventTypeFilter('connected'); setPage(1); }}
          className={`text-left rounded-2xl transition-all ${
            eventTypeFilter === 'connected' ? 'ring-2 ring-emerald-500/40 rounded-2xl' : 'opacity-90 hover:opacity-100'
          }`}
        >
          <MetricCard
            title="Connected"
            value={(metrics.connected || 0).toLocaleString()}
            subtext="Active logins (24h)"
            variant="emerald"
            icon={<UserCheck className="w-5 h-5" />}
          />
        </button>

        <button
          type="button"
          onClick={() => { setEventTypeFilter('disconnected'); setPage(1); }}
          className={`text-left rounded-2xl transition-all ${
            eventTypeFilter === 'disconnected' ? 'ring-2 ring-slate-500/40 rounded-2xl' : 'opacity-90 hover:opacity-100'
          }`}
        >
          <MetricCard
            title="Disconnected"
            value={(metrics.disconnected || 0).toLocaleString()}
            subtext="Closed sessions (24h)"
            variant="slate"
            icon={<UserX className="w-5 h-5" />}
          />
        </button>

        <button
          type="button"
          onClick={() => { setEventTypeFilter('auth_failed'); setPage(1); }}
          className={`text-left rounded-2xl transition-all ${
            eventTypeFilter === 'auth_failed' ? 'ring-2 ring-amber-500/40 rounded-2xl' : 'opacity-90 hover:opacity-100'
          }`}
        >
          <MetricCard
            title="Auth Failures"
            value={(metrics.auth_failed || 0).toLocaleString()}
            subtext="Credential / timeout failures"
            variant="amber"
            icon={<AlertCircle className="w-5 h-5" />}
          />
        </button>
      </div>

      {/* Main Unified Logs Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        {/* Filter & Toolbar Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-4">
          {userFilter && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs">
              <span className="text-blue-800 dark:text-blue-200 font-medium">
                Showing connection history for PPPoE username:{' '}
                <strong className="font-mono font-bold">{userFilter}</strong>
              </span>
              <button
                type="button"
                onClick={clearUserFilter}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          )}

          {/* Row 1: Event Filters + Date Range + Search */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60 self-start">
              {(
                [
                  { key: 'all', label: 'All Events' },
                  { key: 'connected', label: 'Connected' },
                  { key: 'disconnected', label: 'Disconnected' },
                  { key: 'auth_failed', label: 'Auth Failed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => { setEventTypeFilter(tab.key); setPage(1); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    eventTypeFilter === tab.key
                      ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 xl:justify-end">
              {/* Date Range */}
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={dateRangePreset}
                  onChange={(e) => {
                    setDateRangePreset(e.target.value as any);
                    setPage(1);
                  }}
                  aria-label="Date range"
                  className="w-full sm:w-auto pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer appearance-none"
                >
                  <option value="all">All Time</option>
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="this_week">This Week</option>
                  <option value="last_week">Last Week</option>
                  <option value="this_month">This Month</option>
                  <option value="last_month">Last Month</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="custom">Custom Range</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {/* Search Input */}
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search user, customer, IP, MAC..."
                  className="w-full pl-10 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setPage(1);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {dateRangePreset === 'custom' && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">From:</label>
                <input
                  type="date"
                  value={customDateFrom}
                  onChange={(e) => {
                    setCustomDateFrom(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">To:</label>
                <input
                  type="date"
                  value={customDateTo}
                  onChange={(e) => {
                    setCustomDateTo(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>
          )}

          {/* Row 2: Rows selector + View Mode Switcher + Bulk Selection Bar */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>Show</span>
              <select
                value={perPage}
                onChange={(e) => {
                  setPerPage(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={200}>200</option>
                <option value={500}>500</option>
                <option value={1000}>1000</option>
                <option value={100000}>Show All</option>
              </select>
              <span>entries</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {selectedLogIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800">
                  <span className="text-xs font-bold text-blue-700 dark:text-blue-300 px-1">
                    {selectedLogIds.size} selected
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySelectedIps}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                  >
                    Copy IPs
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySelectedMacs}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                  >
                    Copy MACs
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySelectedUsers}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                  >
                    Copy Users
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSelectedCSV}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    <Download className="w-3 h-3" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLogIds(new Set())}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    title="Clear selection"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* View Switcher */}
              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                <button
                  type="button"
                  onClick={() => setViewMode('isp_sample')}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                    viewMode === 'isp_sample'
                      ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Standard View
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('detailed')}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                    viewMode === 'detailed'
                      ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Detailed Telemetry
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Table Content */}
        {isLoading ? (
          <div className="p-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
            <p className="text-sm font-medium">Loading PPPoE connection logs...</p>
          </div>
        ) : error && logs.length === 0 ? (
          <div className="p-14 text-center space-y-3">
            <AlertCircle className="w-10 h-10 mx-auto text-red-500" />
            <p className="text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>
            <button
              type="button"
              onClick={() => fetchLogs(false)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs transition-colors"
            >
              Retry
            </button>
          </div>
        ) : logs.length === 0 ? (
          <div className="p-16 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
              <Filter className="w-5 h-5" />
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-slate-100">No PPPoE connection logs found</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isSaasAdmin
                ? 'Configure your MikroTik router to stream PPPoE login/logout events via Syslog Setup.'
                : 'No PPPoE connection logs match the selected filters.'}
            </p>
            {isSaasAdmin && (
              <button
                type="button"
                onClick={handleOpenSetupGuide}
                className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs transition-colors"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Open Syslog Setup</span>
              </button>
            )}
          </div>
        ) : viewMode === 'isp_sample' ? (
          /* Clean Redesigned Standard Table View */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-xs sticky top-0 z-10 select-none">
                <tr>
                  <th className="py-3 px-4 w-10">
                    <ModernCheckbox
                      checked={isAllSelected}
                      indeterminate={isIndeterminate}
                      onChange={handleSelectAll}
                      title="Select all logs on this page"
                    />
                  </th>
                  <th className="py-3 px-2.5 w-12">SL</th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('time')}
                  >
                    <div className="flex items-center gap-1">
                      <span>Time</span>
                      {renderSortIndicator('time')}
                    </div>
                  </th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('remarks')}
                  >
                    <div className="flex items-center gap-1">
                      <span>Status</span>
                      {renderSortIndicator('remarks')}
                    </div>
                  </th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('username')}
                  >
                    <div className="flex items-center gap-1">
                      <span>PPPoE User</span>
                      {renderSortIndicator('username')}
                    </div>
                  </th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('customer')}
                  >
                    <div className="flex items-center gap-1">
                      <span>Customer</span>
                      {renderSortIndicator('customer')}
                    </div>
                  </th>
                  <th className="py-3 px-3.5 whitespace-nowrap">IP Address</th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('mac')}
                  >
                    <div className="flex items-center gap-1">
                      <span>MAC / Package</span>
                      {renderSortIndicator('mac')}
                    </div>
                  </th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('allowed_mik')}
                  >
                    <div className="flex items-center gap-1">
                      <span>Router</span>
                      {renderSortIndicator('allowed_mik')}
                    </div>
                  </th>
                  <th
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    onClick={() => handleSort('zone')}
                  >
                    <div className="flex items-center gap-1">
                      <span>Zone / Pool</span>
                      {renderSortIndicator('zone')}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
                {sortedLogs.map((item, idx) => {
                  const isSelected = selectedLogIds.has(item.id);
                  const ev: string = item.event_type || item.action || 'info';
                  const isExpired = Boolean(
                    item.is_expired ||
                      item.remarks === 'Expired' ||
                      item.customer?.is_expired ||
                      item.customer?.status === 'Expired',
                  );
                  const isAuthFailed = ev === 'auth_failed' || ev === 'failed';
                  const isDisconnected = ev === 'disconnected' || ev === 'logout';

                  const ipVal = item.assigned_ip || item.ip || '';
                  const macVal = item.caller_mac || item.mac || '';
                  const pkgVal = item.package_info || (item.customer as any)?.package_info || '';
                  const routerLabel = item.allowed_mik || item.router_name || '—';
                  const zoneVal = item.zone || (item.customer as any)?.zone || '';
                  const loginTimeStr = formatIspLoginTime(item.logged_at || item.time);
                  const remarksVal = item.remarks || (isExpired ? 'Expired' : isDisconnected ? 'Disconnected' : isAuthFailed ? 'Auth Failed' : 'Connected');

                  return (
                    <tr
                      key={item.id}
                      onClick={() => handleSelectLog(item.id)}
                      className={`transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/60 dark:bg-blue-950/30'
                          : isAuthFailed || isExpired
                            ? 'bg-red-50/30 dark:bg-red-950/15 hover:bg-red-50/50 dark:hover:bg-red-950/25'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <ModernCheckbox
                          checked={isSelected}
                          onChange={() => handleSelectLog(item.id)}
                          title="Select log"
                        />
                      </td>
                      <td className="py-3 px-2.5 text-xs font-mono text-slate-400">
                        {(page - 1) * perPage + idx + 1}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap font-mono text-xs text-slate-700 dark:text-slate-300">
                        {loginTimeStr}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        {isAuthFailed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            <ShieldAlert className="w-3 h-3" />
                            <span>{remarksVal}</span>
                          </span>
                        ) : isExpired ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                            <XCircle className="w-3 h-3" />
                            <span>{remarksVal}</span>
                          </span>
                        ) : isDisconnected ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            <WifiOff className="w-3 h-3" />
                            <span>{remarksVal}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <Wifi className="w-3 h-3" />
                            <span>{remarksVal}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {item.username ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleFilterByUser(item.username!)}
                              className="p-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                              title={`Filter logs for ${item.username}`}
                            >
                              <Search className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFilterByUser(item.username!)}
                              className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline text-left"
                            >
                              {item.username}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {item.customer ? (
                          <div className="flex items-center gap-1.5">
                            {isExpired ? (
                              <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            )}
                            <Link
                              to={`/dashboard/customers/view/${item.customer.customer_id}`}
                              className="text-xs font-semibold text-slate-800 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 hover:underline truncate max-w-[180px]"
                              title={`View ${item.customer.full_name} (${item.customer.customer_code})`}
                            >
                              {item.customer.full_name}
                            </Link>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{item.username || '—'}</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {ipVal ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs text-slate-700 dark:text-slate-300">{ipVal}</span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(ipVal, `Copied IP: ${ipVal}`)}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              title="Copy IP"
                            >
                              {copiedText === ipVal ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                            {macVal || '—'}
                            {pkgVal ? <span className="text-slate-400"> • {pkgVal}</span> : null}
                          </span>
                          {macVal && (
                            <button
                              type="button"
                              onClick={() => copyToClipboard(macVal, `Copied MAC: ${macVal}`)}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              title="Copy MAC Address"
                            >
                              {copiedText === macVal ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs border border-slate-200/70 dark:border-slate-700">
                          {routerLabel}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                        {zoneVal || item.pool_queue || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Detailed Telemetry View */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-xs sticky top-0 z-10 select-none">
                <tr>
                  <th className="py-3 px-4 w-10">
                    <ModernCheckbox
                      checked={isAllSelected}
                      indeterminate={isIndeterminate}
                      onChange={handleSelectAll}
                      title="Select all logs on this page"
                    />
                  </th>
                  <th className="py-3 px-2.5 w-12">SL</th>
                  <th className="py-3 px-4 cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSort('time')}>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-blue-500" />
                      Timestamp {renderSortIndicator('time')}
                    </span>
                  </th>
                  <th className="py-3 px-4 cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSort('allowed_mik')}>
                    <span className="inline-flex items-center gap-1.5">
                      <Server className="w-3.5 h-3.5 text-slate-500" />
                      Router {renderSortIndicator('allowed_mik')}
                    </span>
                  </th>
                  <th className="py-3 px-4 cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSort('remarks')}>
                    <span className="inline-flex items-center gap-1.5">Event Status {renderSortIndicator('remarks')}</span>
                  </th>
                  <th className="py-3 px-4 cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSort('username')}>
                    <span className="inline-flex items-center gap-1.5">PPPoE User & Customer {renderSortIndicator('username')}</span>
                  </th>
                  <th className="py-3 px-4">
                    <span className="inline-flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-emerald-500" />
                      Assigned IP
                    </span>
                  </th>
                  <th className="py-3 px-4 cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSort('mac')}>
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-blue-500" />
                      Caller MAC {renderSortIndicator('mac')}
                    </span>
                  </th>
                  <th className="py-3 px-4">Interface</th>
                  <th className="py-3 px-4">Message / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
                {sortedLogs.map((item, idx) => {
                  const ev: string = item.event_type || item.action || 'info';
                  const isSelected = selectedLogIds.has(item.id);
                  const ipAddr = item.assigned_ip || item.ip;
                  const macAddr = item.caller_mac || item.mac;
                  const timeFormatted = formatLogTimestamp(item.logged_at || item.time);

                  let badge = (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {ev}
                    </span>
                  );
                  if (ev === 'connected' || ev === 'login' || ev === 'authenticated') {
                    badge = (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Connected
                      </span>
                    );
                  } else if (ev === 'disconnected' || ev === 'logout') {
                    badge = (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                        Disconnected
                      </span>
                    );
                  } else if (ev === 'auth_failed' || ev === 'failed') {
                    badge = (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        Auth Failed
                      </span>
                    );
                  }

                  return (
                    <tr
                      key={item.id}
                      onClick={() => handleSelectLog(item.id)}
                      className={`transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50/60 dark:bg-blue-950/30' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <ModernCheckbox checked={isSelected} onChange={() => handleSelectLog(item.id)} title="Select log" />
                      </td>
                      <td className="py-3 px-2.5 text-xs font-mono text-slate-400">{(page - 1) * perPage + idx + 1}</td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">{timeFormatted.time}</div>
                        <div className="text-[11px] text-slate-400">{timeFormatted.date}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                          {item.router_name || item.allowed_mik || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{badge}</td>
                      <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {item.username ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleFilterByUser(item.username!)}
                                className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {item.username}
                              </button>
                              {item.customer && (
                                <Link
                                  to={`/dashboard/customers/view/${item.customer.customer_id}`}
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 font-medium"
                                >
                                  <span>{item.customer.customer_code}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </Link>
                              )}
                              {item.customer && (item.customer.status === 'Expired' || item.customer.is_expired) && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800">
                                  Expired
                                </span>
                              )}
                            </div>
                            {item.customer && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <span className="font-medium text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                                  {item.customer.full_name}
                                </span>
                                {item.customer.owner_name && (
                                  <span className="text-slate-400">• {item.customer.owner_name}</span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {ipAddr ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">{ipAddr}</span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(ipAddr, `Copied IP: ${ipAddr}`)}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              title="Copy IP"
                            >
                              {copiedText === ipAddr ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {macAddr ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">{macAddr}</span>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(macAddr, `Copied MAC: ${macAddr}`)}
                                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                title="Copy MAC"
                              >
                                {copiedText === macAddr ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            {item.customer?.caller_id && item.customer.caller_id.toUpperCase() !== macAddr.toUpperCase() && (
                              <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                                Registered: {item.customer.caller_id}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">{item.customer?.caller_id || '—'}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400">
                        {item.interface_name || (item.username ? `pppoe-${item.username}` : '—')}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-md truncate font-mono" title={item.raw_message || item.message}>
                        {item.disconnect_reason && (
                          <span className="font-semibold text-red-600 dark:text-red-400 mr-1.5">{item.disconnect_reason}</span>
                        )}
                        <span>{item.message || item.raw_message || '—'}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Unified Pagination Footer */}
        {totalRecords > 0 && (
          <div className="bg-white dark:bg-slate-900 px-4 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Showing <span className="font-semibold text-slate-800 dark:text-slate-200">{startEntryDisplay}</span> to{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">{endEntryDisplay}</span> of{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">{totalRecords.toLocaleString()}</span> entries
            </div>

            <div className="flex items-center gap-1 select-none">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="w-8 h-8 rounded-full flex items-center justify-center text-sm transition-colors disabled:text-slate-300 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Previous page"
              >
                ‹
              </button>

              {getPaginationItems(page, totalPages).map((item, idx) => {
                if (item === '...') {
                  return (
                    <span key={`ellipsis-${idx}`} className="w-6 text-center text-slate-400 text-xs">
                      …
                    </span>
                  );
                }
                const pageNum = Number(item);
                const isActive = pageNum === page;
                return (
                  <button
                    key={`page-${pageNum}`}
                    type="button"
                    onClick={() => setPage(pageNum)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="w-8 h-8 rounded-full flex items-center justify-center text-sm transition-colors disabled:text-slate-300 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Next page"
              >
                ›
              </button>
            </div>
          </div>
        )}
      </div>

      {/* MikroTik Syslog Setup Modal (SaaS Admin only) */}
      {isSaasAdmin && showSetupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full border border-slate-200/80 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    MikroTik PPPoE Syslog Setup
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Configure automatic remote syslog streaming via API or terminal script
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Target MikroTik Router
                </label>
                <select
                  value={setupModalRouterId}
                  onChange={(e) => {
                    setSetupModalRouterId(e.target.value);
                    setAutoSetupSuccess(null);
                    setAutoSetupError(null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  {routers.map((r) => (
                    <option key={r.network_device_id} value={r.network_device_id}>
                      {r.device_name} ({r.management_ip})
                    </option>
                  ))}
                </select>
              </div>

              {isLoadingScript && !setupScriptData ? (
                <div className="p-10 flex flex-col items-center gap-3 text-slate-400">
                  <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                  <p className="text-xs font-medium">Generating MikroTik syslog configuration...</p>
                </div>
              ) : setupScriptData ? (
                <div className="space-y-4">
                  <div className="p-4 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        Syslog Destination
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <CheckCheck className="w-3 h-3" />
                        {setupScriptData.host_source || 'Auto-detected'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Server Public / LAN IP
                        </label>
                        <input
                          type="text"
                          value={customServerHost}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomServerHost(val);
                            if (hostDebounceRef.current) clearTimeout(hostDebounceRef.current);
                            hostDebounceRef.current = setTimeout(() => {
                              fetchSetupScript(setupModalRouterId, val, true);
                            }, 350);
                          }}
                          placeholder="e.g. 103.x.x.x or 10.10.11.253"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          UDP Port
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={`${setupScriptData.server_port} UDP`}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 font-mono text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-not-allowed"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          1-Click Auto Configuration
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          Apply syslog action and PPPoE logging rules directly via RouterOS API
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handle1ClickAutoSetup}
                        disabled={isConfiguringRouter}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-all active:scale-95 disabled:opacity-50 shrink-0"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isConfiguringRouter ? 'animate-spin' : ''}`} />
                        <span>{isConfiguringRouter ? 'Configuring...' : 'Run Auto Setup'}</span>
                      </button>
                    </div>

                    {autoSetupSuccess && (
                      <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Setup Completed</p>
                          <p className="mt-0.5">{autoSetupSuccess}</p>
                        </div>
                      </div>
                    )}

                    {autoSetupError && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Automatic Configuration Failed</p>
                          <p className="mt-0.5">{autoSetupError}</p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5 text-slate-500" />
                        Terminal Script (Manual Fallback)
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(setupScriptData.script, 'Copied script to clipboard')}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white transition-colors"
                      >
                        {copiedText === setupScriptData.script ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedText === setupScriptData.script ? 'Copied' : 'Copy Script'}</span>
                      </button>
                    </div>
                    <pre className="p-3.5 bg-slate-950 text-slate-100 rounded-xl font-mono text-xs overflow-x-auto leading-relaxed border border-slate-800 select-all">
                      {setupScriptData.script}
                    </pre>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex justify-end">
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
