import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  ShieldCheck,
  Activity,
  ArrowRight,
  LogIn,
  Plus,
  RefreshCw,
  AlertCircle,
  Search,
  ExternalLink,
  Wallet,
  Sliders,
  Package,
  TrendingUp,
  Globe,
  MessageSquare,
  Receipt,
  CheckCircle2,
  Database,
  HardDrive,
  Cpu,
  Gauge,
  Server,
  Clock,
} from 'lucide-react';
import { dashboardService, SaaSDashboardResponse, SaaSTenantItem } from '@/services/dashboard.service';
import { saasFinanceService, SaasFinanceOverviewResponse } from '@/services/saas-finance.service';
import { useTenantStore } from '@/stores/tenantStore';
import { useToastContext } from '@/contexts/ToastContext';
import { PageHeader, SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';
import AddISPModal from '@/components/AddISPModal';

const formatBdt = (n: number) => `৳${Number(n || 0).toLocaleString('en-BD')}`;

export default function SaaSDashboard() {
  const navigate = useNavigate();
  const toast = useToastContext();
  const { setSelectedTenant } = useTenantStore();

  const [data, setData] = useState<SaaSDashboardResponse | null>(null);
  const [finance, setFinance] = useState<SaasFinanceOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadData = async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);

    try {
      const [dashRes, finRes] = await Promise.all([
        dashboardService.getSaaSStats(),
        saasFinanceService.getFinanceOverview().catch(() => null),
      ]);
      if (dashRes && dashRes.success) {
        setData(dashRes);
      } else {
        setError('Unable to load SaaS platform overview');
      }
      if (finRes) {
        setFinance(finRes);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Service temporarily unavailable. Please try again later.';
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const iso = data?.health?.serverTimeIso;
    const fallback = data?.health?.serverTime;
    const parsed = iso
      ? Date.parse(iso)
      : fallback
        ? Date.parse(fallback.replace(' ', 'T') + '+06:00')
        : NaN;
    if (!Number.isNaN(parsed)) {
      setServerOffsetMs(parsed - Date.now());
      setNowMs(Date.now());
    }
  }, [data?.health?.serverTimeIso, data?.health?.serverTime]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const serverDateObj = new Date(nowMs + serverOffsetMs);
  const formattedServerDate = serverDateObj.toLocaleDateString('en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedServerTime = serverDateObj.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const overview = data?.overview;
  const tenants = data?.tenants || [];
  const recentLogs = data?.recentLogs || [];
  const telemetry = data?.telemetry;
  const health = data?.health;

  const filteredTenants = useMemo(() => {
    return tenants.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        t.tenantName?.toLowerCase().includes(q) ||
        t.tenantCode?.toLowerCase().includes(q) ||
        t.businessEmail?.toLowerCase().includes(q) ||
        t.packageName?.toLowerCase().includes(q)
      );
    });
  }, [tenants, statusFilter, searchQuery]);

  const { sortConfig: tenantSort, handleSort: handleTenantSort, sortedRows: sortedTenants } = useTableSort(filteredTenants);

  const handleLoginToTenant = (tenant: SaaSTenantItem) => {
    setSelectedTenant({
      tenantId: tenant.tenantId,
      tenantCode: tenant.tenantCode,
      tenantName: tenant.tenantName,
      tenantSlug: tenant.tenantCode.toLowerCase(),
      businessEmail: tenant.businessEmail,
      businessPhone: tenant.businessPhone ?? null,
      countryCode: tenant.countryCode,
      status: tenant.status,
      createdAt: tenant.createdAt,
    } as any);
    toast.success(`Switched workspace to ${tenant.tenantName}`);
    navigate('/dashboard');
  };

  const getStatusChip = (status: string) => {
    switch (status) {
      case 'paid':
      case 'active':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
      case 'trial':
        return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
      case 'due':
      case 'suspended':
        return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
      default:
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
    }
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="SaaS Control Center"
        subtitle="Executive overview of ISP tenants, subscription revenue, Global Gateway settlements, SMS pool, and platform health"
        badge="Mugdho SaaS"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 text-xs shadow-xs"
              title={health?.serverTimezone || 'Asia/Dhaka (UTC+06:00)'}
            >
              <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="font-medium text-slate-500 dark:text-slate-400 hidden sm:inline">
                {formattedServerDate}
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formattedServerTime}
              </span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60">
                BDT
              </span>
            </div>
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={isRefreshing || isLoading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-xs font-semibold transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-all active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add ISP Tenant</span>
            </button>
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-center justify-between text-rose-700 dark:text-rose-300 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            className="px-3 py-1 bg-white dark:bg-slate-800 border border-rose-300 rounded-lg"
          >
            Retry
          </button>
        </div>
      )}

      {/* Executive 4-Card KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Subscribed ISPs</span>
            <span className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
            {isLoading ? '—' : overview?.totalTenants ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            <span className="text-emerald-600 font-semibold">{overview?.activeTenants ?? 0} Active</span> ·{' '}
            {overview?.trialTenants ?? 0} Trial · {overview?.suspendedTenants ?? 0} Suspended
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Monthly MRR</span>
            <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
            {isLoading ? '—' : formatBdt(overview?.mrr ?? 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Collected: <span className="font-semibold text-slate-700 dark:text-slate-300">{formatBdt(overview?.totalSaasCollected ?? 0)}</span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Subscription Dues</span>
            <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
            {isLoading ? '—' : formatBdt(overview?.totalSaasDue ?? 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {overview?.dueInvoicesCount ?? 0} unpaid SaaS invoices
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Global Gateway Payout Due</span>
            <span className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Globe className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
            {formatBdt(finance?.summary?.globalPendingPayout ?? 0)}
          </p>
          <button
            type="button"
            onClick={() => navigate('/saas/global-gateway')}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline mt-1 inline-flex items-center gap-1 font-semibold"
          >
            <span>Manage Settlements</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Command Modules */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Global Gateway', sub: 'Own PGW & ISP Payouts', path: '/saas/global-gateway', icon: Globe },
          { label: 'Global SMS Pool', sub: 'Master SMS & Wallets', path: '/saas/sms', icon: MessageSquare },
          { label: 'Subscriptions', sub: 'Invoices & Auto-Bill', path: '/saas/billing', icon: Wallet },
          { label: 'Profit & Cashflow', sub: 'Revenue vs Expenses', path: '/saas/finance', icon: TrendingUp },
          { label: 'SaaS Packages', sub: 'Plans & Quota Rules', path: '/saas/packages', icon: Package },
          { label: 'Platform Config', sub: 'SMTP, Cron & Syslog', path: '/saas/settings', icon: Sliders },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-blue-500/60 rounded-2xl p-4 text-left transition-all group shadow-sm"
            >
              <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-2.5 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <Icon className="w-4 h-4" />
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{item.label}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">{item.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Platform Health Overview — Positioned above ISP Organizations for immediate visibility */}
      {(() => {
        const dbCheck = telemetry?.checks?.database;
        const storageCheck = telemetry?.checks?.storage;
        const memCheck = telemetry?.checks?.memory;
        const cpuCheck = telemetry?.checks?.cpu;
        const redisCheck = telemetry?.checks?.redis;
        const vlogsCheck = telemetry?.checks?.victorialogs;

        const hasDegradedCheck = telemetry?.checks
          ? Object.values(telemetry.checks).some((c: any) => c?.status && !['healthy', 'connected', 'ok', 'skipped'].includes(String(c.status).toLowerCase()))
          : false;
        const isOverallHealthy = telemetry
          ? telemetry.overall === 'healthy' && !hasDegradedCheck
          : health?.dbStatus === 'connected';
        const storageUsedPct = Math.min(100, Math.max(0, Number(storageCheck?.used_percentage ?? 0)));
        const hasSystemRam = typeof memCheck?.system_total_mb === 'number' && memCheck.system_total_mb > 0;
        const ramUsedPct = Math.min(100, Math.max(0, Number(memCheck?.system_used_percentage ?? 0)));
        const hasCpuPct = typeof cpuCheck?.usage_percentage === 'number';
        const cpuUsedPct = Math.min(100, Math.max(0, Number(cpuCheck?.usage_percentage ?? 0)));

        const getTone = (status?: string) => {
          if (status === 'healthy' || status === 'connected' || status === 'ok') {
            return 'text-emerald-600 dark:text-emerald-400';
          }
          if (status === 'warning' || status === 'degraded') {
            return 'text-amber-600 dark:text-amber-400';
          }
          if (status === 'skipped') {
            return 'text-slate-500 dark:text-slate-400';
          }
          return 'text-rose-600 dark:text-rose-400';
        };

        return (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Platform Health
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Real-time server telemetry across data store, disk, RAM, CPU, live cache, and log archive
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                {telemetry?.total_latency_ms !== undefined && (
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                    {telemetry.total_latency_ms} ms
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    isOverallHealthy
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isOverallHealthy ? 'All Systems Operational' : 'Attention Needed'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 text-xs">
              {/* 1. Database */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] uppercase">Database</span>
                  <Database className="w-3.5 h-3.5 text-blue-500" />
                </div>
                <p className={`text-sm font-bold ${getTone(dbCheck?.status || (health?.dbStatus === 'connected' ? 'healthy' : 'unhealthy'))}`}>
                  {dbCheck?.status === 'unhealthy' ? 'Offline' : 'Connected'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {dbCheck?.latency_ms !== undefined
                    ? `Latency: ${dbCheck.latency_ms} ms`
                    : health?.dbStatus || 'Active'}
                </p>
              </div>

              {/* 2. Disk Storage */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] uppercase">Disk Storage</span>
                  <HardDrive className="w-3.5 h-3.5 text-indigo-500" />
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {storageCheck?.free_gb !== undefined ? `${storageCheck.free_gb} GB Free` : 'Healthy'}
                </p>
                {storageCheck?.total_gb !== undefined ? (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${storageUsedPct > 90 ? 'bg-rose-500' : storageUsedPct > 75 ? 'bg-amber-500' : 'bg-indigo-500'}`}
                        style={{ width: `${storageUsedPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {storageUsedPct}% used of {storageCheck.total_gb} GB
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Filesystem OK</p>
                )}
              </div>

              {/* 3. RAM % */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] uppercase">RAM Usage</span>
                  <Server className="w-3.5 h-3.5 text-emerald-500" />
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {hasSystemRam
                    ? `${ramUsedPct}% Used`
                    : memCheck?.current_usage_mb !== undefined
                      ? `${memCheck.current_usage_mb} MB`
                      : health?.memoryUsage || 'Healthy'}
                </p>
                {hasSystemRam ? (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${ramUsedPct > 90 ? 'bg-rose-500' : ramUsedPct > 75 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${ramUsedPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {(Number(memCheck?.system_used_mb || 0) / 1024).toFixed(1)} / {(Number(memCheck?.system_total_mb || 0) / 1024).toFixed(1)} GB
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {memCheck?.peak_usage_mb !== undefined
                      ? `Peak ${memCheck.peak_usage_mb} MB · Limit ${memCheck.memory_limit || '—'}`
                      : 'Memory normal'}
                  </p>
                )}
              </div>

              {/* 4. CPU % */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] uppercase">CPU Usage</span>
                  <Cpu className="w-3.5 h-3.5 text-amber-500" />
                </div>
                <p className={`text-sm font-bold ${hasCpuPct ? getTone(cpuCheck?.status) : 'text-slate-900 dark:text-white'}`}>
                  {hasCpuPct ? `${cpuUsedPct}%` : `${cpuCheck?.cores ?? 1} Cores`}
                </p>
                {hasCpuPct ? (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${cpuUsedPct > 90 ? 'bg-rose-500' : cpuUsedPct > 75 ? 'bg-amber-500' : 'bg-blue-500'}`}
                        style={{ width: `${cpuUsedPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {cpuCheck?.cores ?? 1} core(s){cpuCheck?.load_1m != null ? ` · Load ${cpuCheck.load_1m}` : ''}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {cpuCheck?.message || 'Ready'}
                  </p>
                )}
              </div>

              {/* 5. Redis */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] uppercase">Live Cache</span>
                  <Gauge className="w-3.5 h-3.5 text-rose-500" />
                </div>
                <p className={`text-sm font-bold capitalize ${getTone(redisCheck?.status)}`}>
                  {redisCheck?.status === 'healthy'
                    ? 'Connected'
                    : redisCheck?.status === 'skipped'
                      ? 'Standby'
                      : redisCheck?.status || 'Standby'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {redisCheck?.status === 'healthy' && redisCheck.latency_ms !== undefined
                    ? `Latency: ${redisCheck.latency_ms} ms`
                    : redisCheck?.message || 'Cache standby'}
                </p>
              </div>

              {/* 6. VictoriaLogs */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] uppercase">Log Archive</span>
                  <Activity className="w-3.5 h-3.5 text-purple-500" />
                </div>
                <p className={`text-sm font-bold capitalize ${getTone(vlogsCheck?.status)}`}>
                  {vlogsCheck?.status === 'healthy'
                    ? 'Active'
                    : vlogsCheck?.status === 'skipped'
                      ? 'Standby'
                      : vlogsCheck?.status || 'Standby'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {vlogsCheck?.status === 'healthy' && vlogsCheck.latency_ms !== undefined
                    ? `Latency: ${vlogsCheck.latency_ms} ms`
                    : vlogsCheck?.message || 'Not configured'}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Subscribed ISP Directory */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              ISP Organizations
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Quickly inspect plans, billing dues, or enter any ISP workspace</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ISP or plan..."
                className="pl-8 pr-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-medium w-full sm:w-56"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="trial">Trial</option>
              <option value="suspended">Suspended</option>
              <option value="expired">Expired</option>
            </select>
            <button
              type="button"
              onClick={() => navigate('/saas/tenants')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline px-2"
            >
              <span>All ({tenants.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Mobile App Card List */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {isLoading ? (
            <div className="p-10 flex justify-center">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
            </div>
          ) : sortedTenants.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No ISPs found</div>
          ) : (
            sortedTenants.map((t) => (
              <div key={t.tenantId} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0" onClick={() => navigate(`/saas/tenants/${t.tenantId}`)}>
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {t.tenantName}{' '}
                      <span className="text-blue-600 dark:text-blue-400 font-mono text-[11px]">#{t.tenantCode}</span>
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">{t.businessEmail}</p>
                  </div>
                  <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase shrink-0 ${getStatusChip(t.status)}`}>
                    {t.status}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[10px] text-slate-400">Package</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{t.packageName || 'Unassigned'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400">Collected</p>
                    <p className="font-semibold text-emerald-600 dark:text-emerald-400">{formatBdt(t.saasPaid ?? 0)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400">Due</p>
                    <p className={`font-bold ${(t.saasDue ?? 0) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}>
                      {formatBdt(t.saasDue ?? 0)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLoginToTenant(t)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold active:scale-95 transition-transform"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Open Workspace</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/saas/tenants/${t.tenantId}`)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Manage
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          {isLoading ? (
            <div className="p-12 flex justify-center">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
            </div>
          ) : (
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                <tr>
                  <SortableTableHeader label="ISP Company" sortKey="tenantName" currentSort={tenantSort} onSort={handleTenantSort} className="px-5 py-3" />
                  <SortableTableHeader label="Status" sortKey="status" currentSort={tenantSort} onSort={handleTenantSort} className="px-4 py-3" />
                  <SortableTableHeader label="Package" sortKey="packageName" currentSort={tenantSort} onSort={handleTenantSort} className="px-4 py-3" />
                  <SortableTableHeader label="Collected" sortKey="saasPaid" currentSort={tenantSort} onSort={handleTenantSort} align="right" className="px-4 py-3" />
                  <SortableTableHeader label="Due" sortKey="saasDue" currentSort={tenantSort} onSort={handleTenantSort} align="right" className="px-4 py-3" />
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedTenants.map((t) => (
                  <tr
                    key={t.tenantId}
                    onClick={() => navigate(`/saas/tenants/${t.tenantId}`)}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="px-5 py-3">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {t.tenantName} <span className="text-blue-600 font-mono text-[10px]">#{t.tenantCode}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">{t.businessEmail}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase ${getStatusChip(t.status)}`}>
                        {t.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {t.packageName ? (
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{t.packageName}</div>
                          <div className="text-[11px] text-slate-400">{formatBdt(t.packagePrice)} / {t.billingCycle}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-600 tabular-nums">
                      {formatBdt(t.saasPaid ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {(t.saasDue ?? 0) > 0 ? (
                        <span className="text-amber-600">{formatBdt(t.saasDue)}</span>
                      ) : (
                        <span className="text-slate-400">৳0</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleLoginToTenant(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white text-[11px] font-semibold transition-colors"
                        >
                          <LogIn className="w-3 h-3" />
                          <span>Workspace</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/saas/tenants/${t.tenantId}`)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Manage ISP"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Recent Admin Activity */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Admin Activity</h2>
          <span className="text-[11px] text-slate-400">Latest logins</span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {recentLogs.slice(0, 6).map((log) => {
            const label = log.displayName || log.username || 'Admin';
            const showTenantHint =
              log.tenantName && log.tenantName.trim().toLowerCase() !== label.trim().toLowerCase();
            return (
              <div key={log.logId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-slate-900 dark:text-white">{label}</span>
                  {(showTenantHint || log.tenantCode) && (
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                      {showTenantHint ? `${log.tenantName}${log.tenantCode ? ` · #${log.tenantCode}` : ''}` : `#${log.tenantCode}`}
                    </span>
                  )}
                  <span className="text-slate-400 ml-2 font-mono text-[11px]">{log.ip}</span>
                  {log.browser && (
                    <span className="text-slate-400 ml-2 hidden sm:inline">· {log.browser}{log.os ? ` (${log.os})` : ''}</span>
                  )}
                </div>
                <span className="text-slate-400 font-mono text-[11px] shrink-0">{log.createdAt}</span>
              </div>
            );
          })}
          {recentLogs.length === 0 && <p className="text-xs text-slate-400 py-4 text-center">No recent logins</p>}
        </div>
      </div>

      <AddISPModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={() => {
          loadData();
          setIsAddModalOpen(false);
        }}
      />
    </div>
  );
}
