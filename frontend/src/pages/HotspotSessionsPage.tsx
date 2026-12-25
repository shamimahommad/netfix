import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Search,
  PowerOff,
  ArrowDown,
  ArrowUp,
  Activity,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import MetricCard from '@/components/common/MetricCard';
import { showConfirm } from '@/lib/swal';
import { useToastContext } from '@/contexts/ToastContext';
import {
  hotspotService,
  HotspotSessionItem,
  HotspotRouter,
} from '@/services/hotspot.service';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

interface HotspotSessionsPageProps {
  mode: 'online' | 'offline';
}

export default function HotspotSessionsPage({ mode }: HotspotSessionsPageProps) {
  const toast = useToastContext();
  const isOnlineMode = mode === 'online';

  const [items, setItems] = useState<HotspotSessionItem[]>([]);
  const [routers, setRouters] = useState<HotspotRouter[]>([]);
  const [unreachable, setUnreachable] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [deviceId, setDeviceId] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [busyKey, setBusyKey] = useState<string>('');

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await hotspotService.listSessions(mode, deviceId);
      setItems(res.items || []);
      setRouters(res.routers || []);
      setUnreachable(res.unreachableRouters || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || `Failed to load ${mode} Hotspot customers`);
    } finally {
      setLoading(false);
    }
  }, [mode, deviceId, toast]);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.username.toLowerCase().includes(q) ||
        i.customerName.toLowerCase().includes(q) ||
        i.macAddress.toLowerCase().includes(q) ||
        (i.ipAddress || '').toLowerCase().includes(q) ||
        i.packageName.toLowerCase().includes(q)
    );
  }, [items, search]);

  const totals = useMemo(() => {
    let dl = 0;
    let ul = 0;
    for (const r of filtered) {
      dl += Number(r.downloadBytes || 0);
      ul += Number(r.uploadBytes || 0);
    }
    return { dl, ul, total: dl + ul };
  }, [filtered]);

  const handleDisconnect = async (row: HotspotSessionItem) => {
    const confirm = await showConfirm(
      `Disconnect ${row.username}?`,
      `Terminate active Hotspot session on ${row.routerName}?`,
      'Disconnect',
      'Cancel',
      '#e11d48'
    );
    if (!confirm.isConfirmed) return;

    const k = `${row.deviceId}:${row.username}`;
    setBusyKey(k);
    try {
      const res = await hotspotService.disconnectSession(row.deviceId, row.username);
      toast.success(res.message || 'Session disconnected');
      await fetchSessions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to disconnect session');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={
          isOnlineMode ? (
            <Wifi className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <WifiOff className="w-5 h-5 text-slate-500 dark:text-slate-400" />
          )
        }
        title={isOnlineMode ? 'Hotspot Online Customers' : 'Hotspot Offline Customers'}
        subtitle={
          isOnlineMode
            ? 'View currently connected Wi-Fi Hotspot sessions and live bandwidth usage'
            : 'View offline or expired Wi-Fi Hotspot customers and vouchers'
        }
        badge={`${filtered.length} ${isOnlineMode ? 'Online' : 'Offline'}`}
        actions={
          <button
            type="button"
            onClick={() => void fetchSessions()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Live</span>
          </button>
        }
      />

      {/* 4 Unified KPI MetricCards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          title={isOnlineMode ? 'Online Customers' : 'Offline Customers'}
          value={filtered.length.toLocaleString('en-BD')}
          subtext={isOnlineMode ? 'Active Wi-Fi sessions' : 'Disconnected / expired vouchers'}
          icon={isOnlineMode ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
          variant={isOnlineMode ? 'emerald' : 'slate'}
        />
        <MetricCard
          title="Total Download"
          value={formatBytes(totals.dl)}
          subtext="Cumulative session download"
          icon={<ArrowDown className="w-4 h-4" />}
          variant="cyan"
        />
        <MetricCard
          title="Total Upload"
          value={formatBytes(totals.ul)}
          subtext="Cumulative session upload"
          icon={<ArrowUp className="w-4 h-4" />}
          variant="blue"
        />
        <MetricCard
          title="Combined Traffic"
          value={formatBytes(totals.total)}
          subtext="Total DL + UL across displayed rows"
          icon={<Activity className="w-4 h-4" />}
          variant="indigo"
        />
      </div>

      {unreachable.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          Unreachable routers skipped: <strong>{unreachable.join(', ')}</strong>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 sm:max-w-xs">
            <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, customer, IP, MAC..."
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
          </div>

          <select
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          >
            <option value="all">All Routers</option>
            {routers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No {mode} Hotspot customers found.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {filtered.map((r) => {
                const k = `${r.deviceId}:${r.username}`;
                return (
                  <div
                    key={k}
                    className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400">
                          {r.username}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 font-medium">{r.customerName}</p>
                      </div>
                      {isOnlineMode && (
                        <button
                          type="button"
                          onClick={() => void handleDisconnect(r)}
                          disabled={busyKey === k}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-semibold"
                        >
                          <PowerOff className="w-3.5 h-3.5" />
                          <span>Kick</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px]">
                      <div>Router: <strong>{r.routerName}</strong></div>
                      <div className="text-right">Pkg: <strong>{r.packageName}</strong></div>
                      <div className="font-mono">MAC: {r.macAddress}</div>
                      <div className="text-right font-mono">{r.ipAddress || r.status || 'Offline'}</div>
                      <div className="text-sky-600 font-mono">DL: {formatBytes(r.downloadBytes)}</div>
                      <div className="text-right text-emerald-600 font-mono">
                        UL: {formatBytes(r.uploadBytes)} · {r.uptime}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-3 px-3">User / Code</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Router &amp; Package</th>
                    <th className="py-3 px-3">{isOnlineMode ? 'IP & MAC' : 'MAC & Status'}</th>
                    <th className="py-3 px-3 text-right">Download</th>
                    <th className="py-3 px-3 text-right">Upload</th>
                    <th className="py-3 px-3 text-center">Uptime</th>
                    {isOnlineMode && <th className="py-3 px-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((r) => {
                    const k = `${r.deviceId}:${r.username}`;
                    return (
                      <tr key={k} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3 font-mono font-bold text-blue-600 dark:text-blue-400">
                          {r.username}
                        </td>
                        <td className="py-3 px-3">
                          {r.customerId ? (
                            <Link
                              to={`/dashboard/customers/view/${r.customerId}`}
                              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                            >
                              {r.customerName}
                            </Link>
                          ) : (
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {r.customerName}
                            </span>
                          )}
                          {r.batchCode && (
                            <div className="text-[11px] font-mono text-slate-400">{r.batchCode}</div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{r.routerName}</div>
                          <div className="text-xs text-slate-500">{r.packageName}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {isOnlineMode ? (
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600 shadow-sm">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                {r.ipAddress || 'ONLINE'}
                              </span>
                            </div>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-sm ${
                                (r.status || '').toUpperCase() === 'EXPIRED'
                                  ? 'bg-gradient-to-r from-amber-100 to-orange-100 text-amber-800 border-amber-400 dark:from-amber-900/40 dark:to-orange-900/40 dark:text-amber-300 dark:border-amber-600'
                                  : 'bg-gradient-to-r from-slate-100 to-slate-200 text-slate-700 border-slate-300 dark:from-slate-800 dark:to-slate-700 dark:text-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {r.status || 'OFFLINE'}
                            </span>
                          )}
                          <div className="text-[11px] text-slate-400 mt-1">{r.macAddress}</div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          <span className="inline-flex items-center justify-end gap-1">
                            <ArrowDown className="w-3.5 h-3.5 text-sky-500" />
                            {formatBytes(r.downloadBytes)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          <span className="inline-flex items-center justify-end gap-1">
                            <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                            {formatBytes(r.uploadBytes)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-xs">{r.uptime}</td>
                        {isOnlineMode && (
                          <td className="py-3 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDisconnect(r)}
                              disabled={busyKey === k}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100 disabled:opacity-40"
                            >
                              <PowerOff className="w-3.5 h-3.5" />
                              <span>Disconnect</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
