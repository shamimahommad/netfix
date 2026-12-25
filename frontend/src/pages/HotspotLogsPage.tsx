import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ScrollText,
  RefreshCw,
  Search,
  LogIn,
  LogOut,
  ShieldAlert,
  Activity,
  Download,
  WifiOff,
  Server,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { MetricCard } from '@/components/common';
import { useToastContext } from '@/contexts/ToastContext';
import { hotspotService, HotspotLogItem, HotspotRouter } from '@/services/hotspot.service';

export default function HotspotLogsPage() {
  const toast = useToastContext();

  const [items, setItems] = useState<HotspotLogItem[]>([]);
  const [routers, setRouters] = useState<HotspotRouter[]>([]);
  const [unreachableRouters, setUnreachableRouters] = useState<string[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('all');
  const [eventFilter, setEventFilter] = useState<'all' | 'login' | 'logout' | 'failed' | 'info'>('all');
  const [search, setSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await hotspotService.listLogs(selectedDeviceId);
      setItems(res.items || []);
      setRouters(res.routers || []);
      setUnreachableRouters(res.unreachableRouters || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Hotspot logs');
    } finally {
      setLoading(false);
    }
  }, [selectedDeviceId, toast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadLogs();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadLogs]);

  const counts = useMemo(() => {
    let login = 0;
    let logout = 0;
    let failed = 0;
    for (const item of items) {
      if (item.eventType === 'login') login++;
      else if (item.eventType === 'logout') logout++;
      else if (item.eventType === 'failed') failed++;
    }
    return {
      total: items.length,
      login,
      logout,
      failed,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (eventFilter !== 'all' && item.eventType !== eventFilter) return false;
      if (!q) return true;
      return (
        (item.username || '').toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.packageName || '').toLowerCase().includes(q) ||
        (item.ipAddress || '').toLowerCase().includes(q) ||
        (item.macAddress || '').toLowerCase().includes(q) ||
        item.routerName.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q)
      );
    });
  }, [items, eventFilter, search]);

  const handleExportCsv = () => {
    if (filteredItems.length === 0) {
      toast.error('No logs to export');
      return;
    }
    const headers = ['Time', 'Router', 'Event', 'Username', 'Customer', 'Package', 'IP Address', 'MAC Address', 'Message'];
    const esc = (v: string | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredItems.map((row) =>
      [
        esc(row.time),
        esc(row.routerName),
        esc(row.eventType.toUpperCase()),
        esc(row.username || ''),
        esc(row.customerName || ''),
        esc(row.packageName || ''),
        esc(row.ipAddress || ''),
        esc(row.macAddress || ''),
        esc(row.message),
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotspot-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderEventBadge = (type: HotspotLogItem['eventType']) => {
    if (type === 'login') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <LogIn className="w-3 h-3" />
          <span>Login</span>
        </span>
      );
    }
    if (type === 'logout') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <LogOut className="w-3 h-3" />
          <span>Logout</span>
        </span>
      );
    }
    if (type === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
          <ShieldAlert className="w-3 h-3" />
          <span>Failed</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
        <Activity className="w-3 h-3" />
        <span>Info</span>
      </span>
    );
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<ScrollText className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Hotspot Logs"
        subtitle="Live Wi-Fi login, logout, and authentication activity across Hotspot routers"
        badge={`${filteredItems.length} Events`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                autoRefresh
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Activity className={`w-3.5 h-3.5 ${autoRefresh ? 'animate-pulse' : ''}`} />
              <span>{autoRefresh ? 'Live (15s)' : 'Auto Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void loadLogs()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Metric Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total Events"
          value={counts.total}
          icon={<ScrollText className="w-5 h-5" />}
          variant="blue"
          subtext="Recent router entries"
        />
        <MetricCard
          title="Successful Logins"
          value={counts.login}
          icon={<LogIn className="w-5 h-5" />}
          variant="emerald"
          subtext="Authenticated Wi-Fi sessions"
        />
        <MetricCard
          title="Logouts / Timeouts"
          value={counts.logout}
          icon={<LogOut className="w-5 h-5" />}
          variant="slate"
          subtext="Session disconnections"
        />
        <MetricCard
          title="Failed / Blocked"
          value={counts.failed}
          icon={<ShieldAlert className="w-5 h-5" />}
          variant="rose"
          subtext="Invalid or denied attempts"
        />
      </div>

      {unreachableRouters.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2 font-medium">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Unreachable router(s): {unreachableRouters.join(', ')}</span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search voucher code, phone, IP, MAC, or log message..."
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="md:col-span-3 relative">
            <Server className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="all">All Routers</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'login', label: 'Login' },
                { key: 'logout', label: 'Logout' },
                { key: 'failed', label: 'Failed' },
                { key: 'info', label: 'Info' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setEventFilter(tab.key)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  eventFilter === tab.key
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table (Desktop) + Cards (Mobile) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
            <p className="text-xs font-medium text-slate-500">Loading Hotspot logs...</p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-16 text-center space-y-2 px-4">
            <ScrollText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">No Hotspot log events found</p>
            <p className="text-xs text-slate-400">Try clearing filters or refresh after customer Wi-Fi activity.</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Event</th>
                    <th className="py-3 px-4">Time &amp; Router</th>
                    <th className="py-3 px-4">Voucher / User</th>
                    <th className="py-3 px-4">IP &amp; MAC</th>
                    <th className="py-3 px-4">Log Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                  {filteredItems.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        {renderEventBadge(row.eventType)}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{row.time}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.routerName}</div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        {row.username ? (
                          <div>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">{row.username}</span>
                            {(row.customerName || row.packageName) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {[row.customerName, row.packageName].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top font-mono whitespace-nowrap">
                        <div className="text-slate-800 dark:text-slate-200">{row.ipAddress || '—'}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.macAddress || '—'}</div>
                      </td>
                      <td className="py-3 px-4 align-top text-slate-700 dark:text-slate-300 break-words max-w-md">
                        {row.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredItems.map((row) => (
                <div key={row.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    {renderEventBadge(row.eventType)}
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {row.time} · {row.routerName}
                    </span>
                  </div>
                  {row.username && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                        {row.username}
                      </span>
                      {row.packageName && (
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold">
                          {row.packageName}
                        </span>
                      )}
                    </div>
                  )}
                  {(row.ipAddress || row.macAddress) && (
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      IP: {row.ipAddress || '—'} · MAC: {row.macAddress || '—'}
                    </div>
                  )}
                  <p className="text-slate-700 dark:text-slate-300 break-words">{row.message}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
