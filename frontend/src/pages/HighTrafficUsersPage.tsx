import { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import {
  TrendingUp,
  Download,
  Flame,
  Users,
  Gauge,
  Database,
  Search,
  Activity,
  FileText,
  Phone,
  MessageSquare,
  PowerOff,
  PauseCircle,
  PlayCircle,
  MoreVertical,
  X,
  Send,
  User,
  AtSign,
  Package,
  ArrowDown,
  ArrowUp,
  History,
  Hash,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';
import { useToastContext } from '@/contexts/ToastContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePermissions } from '@/hooks/usePermissions';
import { useFeatureAvailability } from '@/hooks/useTenantSettings';
import { customersService } from '@/services/customers.service';
import { smsService } from '@/services/sms.service';
import { HighTrafficReportData, HighTrafficUserItem } from '@/types/customer.types';
import { formatCustomerIdDisplay } from '@/lib/formatCustomerId';
import { exportAoaToCsv } from '@/lib/excel';

function formatBytesGB(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 GB';
  const gb = bytes / 1073741824;
  if (gb >= 1024) return `${(gb / 1024).toFixed(2)} TB`;
  if (gb >= 10) return `${gb.toFixed(1)} GB`;
  if (gb >= 0.1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / 1048576;
  return `${mb.toFixed(1)} MB`;
}

function getSeverityBadge(severity: HighTrafficUserItem['severity']) {
  if (severity === 'extreme') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
        Extreme
      </span>
    );
  }
  if (severity === 'heavy') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
        Heavy
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
      Normal
    </span>
  );
}

export default function HighTrafficUsersPage() {
  const toast = useToastContext();
  const navigate = useNavigate();
  const { isLevel0, canEditCustomer, pppoeDisconnect, pppoeManage, canSendSms } = usePermissions();
  const { isSmsEnabled } = useFeatureAvailability();

  const [report, setReport] = useState<HighTrafficReportData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const [month, setMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [serverId, setServerId] = useState<string>('all');
  const [minGb, setMinGb] = useState<number>(0);
  const [sort, setSort] = useState<'total' | 'download' | 'upload'>('total');
  const [limit, setLimit] = useState<number>(50);
  const [searchInput, setSearchInput] = useState<string>('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);

  // Quick SMS Modal state
  const [smsTarget, setSmsTarget] = useState<HighTrafficUserItem | null>(null);
  const [smsMessage, setSmsMessage] = useState<string>('');
  const [sendingSms, setSendingSms] = useState<boolean>(false);

  // 3-dot Action Dropdown Portal state
  const [openMenu, setOpenMenu] = useState<{
    item: HighTrafficUserItem;
    top: number;
    left: number;
  } | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const handleToggleMenu = (e: React.MouseEvent<HTMLButtonElement>, item: HighTrafficUserItem) => {
    e.stopPropagation();
    if (openMenu?.item.customerId === item.customerId) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 176;
    const estimatedHeight = 220;
    const openUpwards = rect.bottom + estimatedHeight > window.innerHeight - 16;
    const top = openUpwards ? Math.max(12, rect.top - estimatedHeight - 6) : rect.bottom + 6;
    const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rect.right - menuWidth));
    setOpenMenu({ item, top, left });
  };

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await customersService.getHighTrafficUsers({
        month,
        serverId,
        minGb,
        sort,
        limit,
        search: debouncedSearch,
      });
      if (res?.success && res.data) {
        setReport(res.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to load monthly traffic ranking');
    } finally {
      setLoading(false);
    }
  }, [month, serverId, minGb, sort, limit, debouncedSearch, toast]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  const handleOpenSms = (item: HighTrafficUserItem) => {
    if (!item.phone) {
      toast.error('No phone number found for this customer');
      return;
    }
    setSmsTarget(item);
    setSmsMessage(
      `Dear ${item.fullName}, your internet data usage this month has reached ${formatBytesGB(item.totalBytes)}. Please contact support if you need a higher bandwidth package.`
    );
  };

  const handleSendSmsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsTarget?.phone || !smsMessage.trim() || sendingSms) return;
    setSendingSms(true);
    try {
      await smsService.send({
        toNumbers: [smsTarget.phone],
        message: smsMessage.trim(),
      });
      toast.success(`SMS sent to ${smsTarget.phone}`);
      setSmsTarget(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to send SMS');
    } finally {
      setSendingSms(false);
    }
  };

  const handleDisconnect = async (item: HighTrafficUserItem) => {
    const confirm = await Swal.fire({
      title: 'Disconnect Active Session?',
      text: `Disconnect ${item.fullName} (${item.username}) from the router now?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Disconnect',
      confirmButtonColor: '#dc2626',
    });
    if (!confirm.isConfirmed) return;

    setBusyActionId(`disc:${item.customerId}`);
    try {
      await customersService.disconnectSession(item.customerId);
      toast.success(`Disconnected ${item.username}`);
      await fetchReport();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to disconnect session');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleSuspend = async (item: HighTrafficUserItem) => {
    const actionLabel = item.isSuspended ? 'Restore' : 'Suspend';
    const confirm = await Swal.fire({
      title: `${actionLabel} Customer?`,
      text: `${actionLabel} internet access for ${item.fullName} (${item.username})?`,
      icon: item.isSuspended ? 'question' : 'warning',
      showCancelButton: true,
      confirmButtonText: actionLabel,
      confirmButtonColor: item.isSuspended ? '#059669' : '#d97706',
    });
    if (!confirm.isConfirmed) return;

    setBusyActionId(`susp:${item.customerId}`);
    try {
      const res = await customersService.toggleSuspendRestore(item.customerId);
      toast.success(res.message || `Customer ${actionLabel.toLowerCase()}d`);
      await fetchReport();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || `Failed to ${actionLabel.toLowerCase()} customer`);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleExportCsv = () => {
    const items = report?.items ?? [];
    if (items.length === 0) {
      toast.error('No traffic records available to export');
      return;
    }
    const headers = [
      'Rank',
      'Customer ID',
      'Customer Name',
      'Phone',
      'Reseller / Owner',
      'Username',
      'Package',
      'Package Price',
      'Area',
      'Status',
      'Download (GB)',
      'Upload (GB)',
      'Monthly Total (GB)',
      'Last Month (GB)',
      'Sessions',
      'Level',
    ];
    const rows = items.map((r) => [
      r.rank,
      formatCustomerIdDisplay(r.customerCode),
      r.fullName,
      r.phone || '—',
      r.ownerName || '—',
      r.username || '—',
      r.packageName,
      r.packagePrice,
      r.areaName,
      r.isSuspended ? 'Suspended' : r.isOnline ? 'Online' : 'Offline',
      r.downloadGb.toFixed(2),
      r.uploadGb.toFixed(2),
      r.totalGb.toFixed(2),
      r.prevMonthGb.toFixed(2),
      r.sessionCount,
      r.severity.toUpperCase(),
    ]);
    exportAoaToCsv(headers, rows, `high-traffic-users-${month}.csv`);
    toast.success('Monthly high-traffic report exported');
  };

  const topChartRows = useMemo(() => {
    const top = (report?.items ?? []).slice(0, 10);
    const maxBytes = Math.max(...top.map((r) => r.totalBytes), 1);
    return top.map((item) => ({
      ...item,
      dlPct: Math.max(0, Math.min(100, (item.downloadBytes / maxBytes) * 100)),
      ulPct: Math.max(0, Math.min(100, (item.uploadBytes / maxBytes) * 100)),
    }));
  }, [report?.items]);

  const summary = report?.summary;
  const items = report?.items ?? [];

  const { sortConfig, handleSort, sortedRows: sortedItems } = useTableSort(items, {
    initialKey: 'rank',
    initialDirection: 'asc',
    accessors: {
      rank: (r) => r.rank,
      customer: (r) => r.fullName,
      username: (r) => r.username,
      package: (r) => r.packagePrice || r.packageName,
      download: (r) => r.downloadBytes,
      upload: (r) => r.uploadBytes,
      total: (r) => r.totalBytes,
      lastMonth: (r) => r.prevMonthBytes,
      sessions: (r) => r.sessionCount,
    },
  });

  const allowLiveMonitor = isLevel0 || pppoeManage;
  const allowSendSms = Boolean(isSmsEnabled && canSendSms);

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="High Traffic Users"
        subtitle="Monthly cumulative data consumption (Download + Upload) ranking"
        badge={report?.monthLabel || month}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              id="ht-month-select"
              name="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {(report?.availableMonths?.length ? report.availableMonths : [month]).map((m) => (
                <option key={m} value={m}>
                  {m === new Date().toISOString().slice(0, 7) ? `${m} (This Month)` : m}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
          </div>
        }
      />

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Monthly Total Data</span>
            <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summary ? formatBytesGB(summary.totalBytes) : '—'}
          </p>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {summary
              ? `DL ${formatBytesGB(summary.totalDownloadBytes)} · UL ${formatBytesGB(summary.totalUploadBytes)}`
              : '—'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Top #1 Consumer</span>
            <Flame className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
            {summary?.topUser?.fullName || '—'}
          </p>
          <p className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums truncate">
            {summary?.topUser
              ? `${formatBytesGB(summary.topUser.totalBytes)} (${summary.topUser.username || '—'})`
              : 'No usage recorded yet'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Heavy Users (&ge; 250 GB)</span>
            <Gauge className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {summary ? summary.heavyCount : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Customers above 250 GB this month
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Avg Usage / Customer</span>
            <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary ? formatBytesGB(summary.avgBytes) : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {summary ? `${summary.totalUsers} active customers` : '—'}
          </p>
        </div>
      </div>

      {/* Top 10 Monthly Consumers Horizontal Bar Chart */}
      {topChartRows.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Top 10 Monthly Consumers
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Cumulative Download vs Upload (GB/TB) for {report?.monthLabel || month}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
                Download
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                Upload
              </span>
            </div>
          </div>

          <div className="space-y-3 sm:space-y-2.5">
            {topChartRows.map((row) => (
              <div
                key={`chart-${row.customerId}`}
                className="grid grid-cols-1 sm:grid-cols-12 sm:items-center gap-1.5 sm:gap-3 text-xs"
              >
                <div className="sm:col-span-4 lg:col-span-3 flex items-center justify-between sm:justify-start gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] font-semibold text-slate-400 dark:text-slate-500 w-6 shrink-0">
                      #{row.rank}
                    </span>
                    <Link
                      to={`/dashboard/customers/view/${row.customerId}`}
                      className="truncate font-semibold text-slate-800 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                      title={`${row.fullName}${row.username ? ` (${row.username})` : ''}`}
                    >
                      {row.fullName}
                    </Link>
                  </div>
                  <span className="sm:hidden font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                    {formatBytesGB(row.totalBytes)}
                  </span>
                </div>

                <div
                  className="sm:col-span-6 lg:col-span-7 h-4 sm:h-5 rounded-lg bg-slate-100 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 overflow-hidden flex"
                  title={`DL: ${formatBytesGB(row.downloadBytes)} · UL: ${formatBytesGB(row.uploadBytes)} · Total: ${formatBytesGB(row.totalBytes)}`}
                >
                  <div
                    style={{ width: `${row.dlPct.toFixed(1)}%` }}
                    className="h-full bg-blue-600 transition-all duration-300"
                  />
                  <div
                    style={{ width: `${row.ulPct.toFixed(1)}%` }}
                    className="h-full bg-emerald-500 transition-all duration-300"
                  />
                </div>

                <div className="hidden sm:block sm:col-span-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatBytesGB(row.totalBytes)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters & Ranking Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5 min-w-0 overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="relative w-full sm:w-64">
              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Search className="w-4 h-4" />
              </span>
              <input
                id="ht-search"
                name="search"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, ID, username, area..."
                className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
              {report?.canFilterRouter && report.routers.length > 0 && (
                <select
                  id="ht-router-filter"
                  name="serverId"
                  value={serverId}
                  onChange={(e) => setServerId(e.target.value)}
                  className="col-span-2 sm:col-span-1 w-full sm:w-auto px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="all">All Routers</option>
                  {report.routers.map((r) => (
                    <option key={String(r.id)} value={String(r.id)}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                id="ht-min-gb"
                name="minGb"
                value={minGb}
                onChange={(e) => setMinGb(Number(e.target.value))}
                className="w-full sm:w-auto px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value={0}>All Usage</option>
                <option value={50}>&gt; 50 GB</option>
                <option value={100}>&gt; 100 GB</option>
                <option value={250}>&gt; 250 GB (Heavy)</option>
                <option value={500}>&gt; 500 GB (Extreme)</option>
              </select>

              <select
                id="ht-limit"
                name="limit"
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="w-full sm:w-auto px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value={25}>Top 25</option>
                <option value={50}>Top 50</option>
                <option value={100}>Top 100</option>
                <option value={250}>Top 250</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Sort by:</span>
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 p-0.5 text-xs font-semibold">
              {(['total', 'download', 'upload'] as const).map((sKey) => (
                <button
                  key={sKey}
                  type="button"
                  onClick={() => setSort(sKey)}
                  className={`px-3 py-1.5 rounded-lg transition-colors capitalize ${
                    sort === sKey
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {sKey === 'total' ? 'Total GB' : sKey}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              No monthly traffic records found for the selected filters.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Monthly usage is accumulated automatically during PPPoE session polling and syslog tracking.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="md:hidden space-y-3">
              {sortedItems.map((r) => {
                const isDiscBusy = busyActionId === `disc:${r.customerId}`;
                const isSuspBusy = busyActionId === `susp:${r.customerId}`;
                return (
                  <div
                    key={`mobile-${r.customerId}`}
                    className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3.5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {r.rank <= 3 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full font-mono text-xs font-bold bg-blue-600 text-white shrink-0 mt-0.5">
                            {r.rank}
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200/70 dark:bg-slate-800 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0 mt-0.5">
                            #{r.rank}
                          </span>
                        )}
                        <div className="min-w-0">
                          <Link
                            to={`/dashboard/customers/view/${r.customerId}`}
                            className="font-semibold text-sm text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors block truncate"
                          >
                            {r.fullName}
                          </Link>
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">ID {formatCustomerIdDisplay(r.customerCode)}</span>
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                r.isSuspended
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : r.isOnline
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  r.isSuspended
                                    ? 'bg-amber-500'
                                    : r.isOnline
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-400'
                                }`}
                              />
                              {r.isSuspended ? 'Suspended' : r.isOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatBytesGB(r.totalBytes)}
                          </div>
                          <div className="mt-0.5">{getSeverityBadge(r.severity)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleToggleMenu(e, r)}
                          disabled={isDiscBusy || isSuspBusy}
                          aria-label={`Actions for ${r.fullName}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-40"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs border-t border-slate-200/70 dark:border-slate-800 pt-2.5">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <AtSign className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span>Username &amp; Owner</span>
                        </div>
                        <div className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
                          {r.username || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Owner: {r.ownerName}
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Package className="w-3 h-3 text-purple-500 shrink-0" />
                          <span>Package &amp; Area</span>
                        </div>
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
                          {r.packageName}
                          {r.packagePrice > 0 && (
                            <span className="ml-1.5 font-mono font-semibold text-blue-600 dark:text-blue-400">
                              ৳{Number(r.packagePrice).toLocaleString('en-BD')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {r.areaName}
                        </div>
                      </div>

                      {r.phone && (
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>Phone</span>
                          </div>
                          <div className="font-mono text-slate-700 dark:text-slate-300 truncate mt-0.5">
                            {r.phone}
                          </div>
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <History className="w-3 h-3 text-amber-500 shrink-0" />
                          <span>Last Month &amp; Sessions</span>
                        </div>
                        <div className="font-mono text-slate-700 dark:text-slate-300 truncate mt-0.5">
                          {r.prevMonthBytes > 0 ? formatBytesGB(r.prevMonthBytes) : '—'}
                          {r.growthPercent != null && (
                            <span
                              className={`ml-1.5 text-[11px] font-semibold ${
                                r.growthPercent > 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : r.growthPercent < 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {r.growthPercent > 0 ? `↑+${r.growthPercent}%` : `↓${r.growthPercent}%`}
                            </span>
                          )}
                          <span className="text-slate-400 mx-1">·</span>
                          <span>{r.sessionCount} sess</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-2.5 py-2 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <ArrowDown className="w-3.5 h-3.5 text-sky-500" />
                          Download
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {formatBytesGB(r.downloadBytes)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 border-l border-slate-200/70 dark:border-slate-800 pl-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                          Upload
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {formatBytesGB(r.uploadBytes)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Ranking Table */}
            <div className="hidden md:block overflow-x-auto max-w-full">
              <table className="w-full text-left border-collapse min-w-[1060px]">
              <thead className="bg-gradient-to-r from-slate-50 via-blue-50/70 to-sky-50/70 dark:from-slate-800/70 dark:via-slate-800/50 dark:to-slate-900/60 border-b-2 border-blue-200 dark:border-slate-700">
                <tr className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                  <SortableTableHeader label="Rank" sortKey="rank" currentSort={sortConfig} onSort={handleSort} className="py-3 px-3">
                    <Hash className="w-3.5 h-3.5 text-slate-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Customer" sortKey="customer" currentSort={sortConfig} onSort={handleSort} className="py-3 px-3">
                    <User className="w-3.5 h-3.5 text-blue-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Username" sortKey="username" currentSort={sortConfig} onSort={handleSort} className="py-3 px-3">
                    <AtSign className="w-3.5 h-3.5 text-indigo-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Package & Area" sortKey="package" currentSort={sortConfig} onSort={handleSort} className="py-3 px-3">
                    <Package className="w-3.5 h-3.5 text-purple-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Download" sortKey="download" currentSort={sortConfig} onSort={handleSort} align="right" className="py-3 px-3">
                    <ArrowDown className="w-3.5 h-3.5 text-sky-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Upload" sortKey="upload" currentSort={sortConfig} onSort={handleSort} align="right" className="py-3 px-3">
                    <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Monthly Total" sortKey="total" currentSort={sortConfig} onSort={handleSort} align="right" className="py-3 px-3">
                    <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Last Month" sortKey="lastMonth" currentSort={sortConfig} onSort={handleSort} align="right" className="py-3 px-3">
                    <History className="w-3.5 h-3.5 text-amber-500" />
                  </SortableTableHeader>
                  <SortableTableHeader label="Sessions" sortKey="sessions" currentSort={sortConfig} onSort={handleSort} align="center" className="py-3 px-3">
                    <Activity className="w-3.5 h-3.5 text-teal-500" />
                  </SortableTableHeader>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
                {sortedItems.map((r) => {
                  const isDiscBusy = busyActionId === `disc:${r.customerId}`;
                  const isSuspBusy = busyActionId === `susp:${r.customerId}`;
                  return (
                    <tr
                      key={r.customerId}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-3">
                        {r.rank <= 3 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full font-mono text-xs font-bold bg-blue-600 text-white">
                            {r.rank}
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center w-6 h-6 font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                            #{r.rank}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <Link
                          to={`/dashboard/customers/view/${r.customerId}`}
                          className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors block truncate max-w-[200px]"
                        >
                          {r.fullName}
                        </Link>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                          <span>ID {formatCustomerIdDisplay(r.customerCode)}</span>
                          {r.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-2.5 h-2.5" />
                              {r.phone}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 font-sans font-semibold ${
                              r.isSuspended
                                ? 'text-amber-600 dark:text-amber-400'
                                : r.isOnline
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                r.isSuspended
                                  ? 'bg-amber-500'
                                  : r.isOnline
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-400'
                              }`}
                            />
                            {r.isSuspended ? 'Suspended' : r.isOnline ? 'Online' : 'Offline'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {r.username || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px] mt-0.5">
                          Owner: <span className="font-medium text-slate-700 dark:text-slate-300">{r.ownerName}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {r.packageName}
                        </div>
                        {r.packagePrice > 0 && (
                          <div className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
                            ৳{Number(r.packagePrice).toLocaleString('en-BD')}
                          </div>
                        )}
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{r.areaName}</div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center justify-end gap-1">
                          <ArrowDown className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                          <span>{formatBytesGB(r.downloadBytes)}</span>
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center justify-end gap-1">
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{formatBytesGB(r.uploadBytes)}</span>
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right">
                        <div className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatBytesGB(r.totalBytes)}
                        </div>
                        <div className="mt-0.5">{getSeverityBadge(r.severity)}</div>
                      </td>

                      <td className="py-3 px-3 text-right">
                        <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {r.prevMonthBytes > 0 ? formatBytesGB(r.prevMonthBytes) : '—'}
                        </div>
                        {r.growthPercent != null && (
                          <div
                            className={`text-[11px] font-mono font-semibold ${
                              r.growthPercent > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : r.growthPercent < 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {r.growthPercent > 0 ? `↑ +${r.growthPercent}%` : `↓ ${r.growthPercent}%`}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {r.sessionCount}
                      </td>

                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => handleToggleMenu(e, r)}
                          disabled={isDiscBusy || isSuspBusy}
                          aria-label={`Actions for ${r.fullName}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-40"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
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

      {/* 3-Dot Actions Dropdown Portal */}
      {openMenu &&
        createPortal(
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ top: openMenu.top, left: openMenu.left }}
            className="fixed z-50 w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 text-xs font-semibold"
          >
            {allowLiveMonitor && openMenu.item.username && (
              <button
                type="button"
                onClick={() => {
                  const target = openMenu.item;
                  setOpenMenu(null);
                  navigate(
                    `/dashboard/network/monitoring/live-traffic?username=${encodeURIComponent(
                      target.username
                    )}&user_id=${target.customerId}`
                  );
                }}
                className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Live Monitor</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const target = openMenu.item;
                setOpenMenu(null);
                navigate(`/dashboard/customers/logs/${target.customerId}?tab=sessions`);
              }}
              className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Sessions</span>
            </button>

            {allowSendSms && openMenu.item.phone && (
              <button
                type="button"
                onClick={() => {
                  const target = openMenu.item;
                  setOpenMenu(null);
                  handleOpenSms(target);
                }}
                className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-sky-600 dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Send SMS</span>
              </button>
            )}

            {pppoeDisconnect && (
              <button
                type="button"
                disabled={!openMenu.item.isOnline}
                onClick={() => {
                  const target = openMenu.item;
                  setOpenMenu(null);
                  void handleDisconnect(target);
                }}
                className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <PowerOff className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            )}

            {canEditCustomer && (
              <button
                type="button"
                onClick={() => {
                  const target = openMenu.item;
                  setOpenMenu(null);
                  void handleToggleSuspend(target);
                }}
                className={`w-full px-3.5 py-2 text-left flex items-center gap-2.5 transition-colors ${
                  openMenu.item.isSuspended
                    ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                    : 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                }`}
              >
                {openMenu.item.isSuspended ? (
                  <PlayCircle className="w-3.5 h-3.5" />
                ) : (
                  <PauseCircle className="w-3.5 h-3.5" />
                )}
                <span>{openMenu.item.isSuspended ? 'Restore' : 'Suspend'}</span>
              </button>
            )}
          </div>,
          document.body
        )}

      {/* Quick SMS Modal */}
      {smsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Send SMS Notice
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  To: {smsTarget.fullName} ({smsTarget.phone})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSmsTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSendSmsSubmit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Message
                </label>
                <textarea
                  rows={4}
                  value={smsMessage}
                  onChange={(e) => setSmsMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSmsTarget(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingSms}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{sendingSms ? 'Sending...' : 'Send SMS'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
