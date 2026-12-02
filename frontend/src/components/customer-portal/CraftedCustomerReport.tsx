import {
  Activity,
  Download,
  Upload,
  Router,
  Clock,
  ChevronLeft,
  ChevronRight,
  BarChart3,
} from 'lucide-react';
import {
  CustomerDashboardData,
  CustomerSessionLogItem,
  CustomerSessionSummary,
} from '@/services/customer-portal.service';
import { TableRowSkeleton, SessionDateRangeFilter } from '@/components/customer-portal';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

interface CraftedCustomerReportProps {
  dashboard: CustomerDashboardData | null;
  sessions: CustomerSessionLogItem[];
  summary: CustomerSessionSummary | null;
  page: number;
  totalPages: number;
  sessionLoading: boolean;
  onPageChange: (newPage: number) => void;
  liveTraffic: {
    download_bps: number;
    upload_bps: number;
    status?: 'online' | 'offline';
    timestamp?: string;
    router_name?: string;
  } | null;
  preset: string;
  onSelectPreset: (preset: string) => void;
  startDate: string;
  endDate: string;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
  onApplyCustom: () => void;
}

function formatSpeed(bps: number): string {
  if (bps >= 1e6) return `${(bps / 1e6).toFixed(2)} Mbps`;
  if (bps >= 1e3) return `${(bps / 1e3).toFixed(1)} Kbps`;
  return `${Math.round(bps)} bps`;
}

function formatTraffic(bytes: number | null | undefined): string {
  if (bytes == null || bytes === 0) return '0 B';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(2)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatSessionTime(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '0m';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);

  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || parts.length === 0) parts.push(`${m}m`);
  return parts.join(' ');
}

function formatDate(s: string | null | undefined): string {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

const STUDIO_CARD =
  'bg-white dark:bg-[#141a24] rounded-[24px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_14px_34px_-14px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_18px_44px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]';

export function CraftedCustomerReport({
  dashboard,
  sessions,
  summary,
  page,
  totalPages,
  sessionLoading,
  onPageChange,
  liveTraffic,
  preset,
  onSelectPreset,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onApplyCustom,
}: CraftedCustomerReportProps) {
  const username = dashboard?.network?.username ?? '—';
  const { sortConfig, handleSort, sortedRows: sortedSessions } = useTableSort(sessions);
  const monthlyUsage = dashboard?.monthlyUsage;
  const download = monthlyUsage ? monthlyUsage.downloadBytes : (dashboard?.network?.downloadBytes ?? 0);
  const upload = monthlyUsage ? monthlyUsage.uploadBytes : (dashboard?.network?.uploadBytes ?? 0);
  const totalMonthBytes = monthlyUsage ? monthlyUsage.totalBytes : (Number(download) + Number(upload));
  const isOnline = liveTraffic?.status === 'online';

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="relative">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-2 top-2 -bottom-2 rounded-[28px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
        />
        <div className={`relative ${STUDIO_CARD} p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <Activity className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Bandwidth &amp; Session Report
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
              PPPoE Account: <span className="text-slate-800 dark:text-slate-200 font-semibold">{username}</span>
            </p>
          </div>

          <div className="inline-flex items-center gap-2 self-start sm:self-center px-3 py-1.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] text-xs font-mono text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Live 2.5s telemetry</span>
          </div>
        </div>
      </div>

      {/* Telemetry Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className={`${STUDIO_CARD} p-4 sm:p-5`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5 text-sky-500" />
              Live Download
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
          </div>
          <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatSpeed(liveTraffic?.download_bps ?? 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Realtime downstream</p>
        </div>

        <div className={`${STUDIO_CARD} p-4 sm:p-5`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-emerald-500" />
              Live Upload
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          </div>
          <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatSpeed(liveTraffic?.upload_bps ?? 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Realtime upstream</p>
        </div>

        <div className={`${STUDIO_CARD} p-4 sm:p-5`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Router className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Session
            </span>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                isOnline
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                  : 'bg-[#f4f7fb] text-slate-500 dark:bg-[#1a2230] dark:text-slate-400 border-slate-200 dark:border-white/[0.08]'
              }`}
            >
              {isOnline ? 'Active' : 'Offline'}
            </span>
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            {liveTraffic?.router_name || 'MikroTik Gateway'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Core router link</p>
        </div>

        <div className={`${STUDIO_CARD} p-4 sm:p-5`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Month Total
            </span>
          </div>
          <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatTraffic(totalMonthBytes)}
          </p>
          <p className="text-[11px] text-slate-400 font-mono mt-1 truncate tabular-nums">
            ↓ {formatTraffic(download)} · ↑ {formatTraffic(upload)}
          </p>
        </div>
      </div>

      {/* Date Range Filter */}
      <SessionDateRangeFilter
        preset={preset}
        onSelectPreset={onSelectPreset}
        startDate={startDate}
        endDate={endDate}
        onStartDateChange={onStartDateChange}
        onEndDateChange={onEndDateChange}
        onApplyCustom={onApplyCustom}
        summary={summary}
        loading={sessionLoading}
      />

      {/* Session Disconnection & Uptime Log */}
      <section className={`${STUDIO_CARD} p-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Connection &amp; Disconnect Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Active sessions, durations, and disconnect reasons
            </p>
          </div>

          {summary && (
            <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Sessions: <strong className="text-slate-800 dark:text-slate-200">{summary.totalSessions ?? sessions.length}</strong></span>
              {summary.totalDisconnects != null && (
                <>
                  <span>·</span>
                  <span>Disconnects: <strong className="text-rose-600 dark:text-rose-400">{summary.totalDisconnects}</strong></span>
                </>
              )}
            </div>
          )}
        </div>

        {sessionLoading ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/[0.07]">
            <table className="w-full text-left text-xs">
              <tbody>
                {[1, 2, 3, 4, 5].map((i) => (
                  <TableRowSkeleton key={i} cols={6} />
                ))}
              </tbody>
            </table>
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/70 dark:border-white/[0.06] text-center text-slate-500 dark:text-slate-400 text-xs">
            No session logs found for this customer account.
          </div>
        ) : (
          <>
            {/* Mobile View */}
            <div className="sm:hidden divide-y divide-slate-200/70 dark:divide-white/[0.06] rounded-2xl border border-slate-200/80 dark:border-white/[0.07] overflow-hidden">
              {sessions.map((s, idx) => {
                const connDate = s.connection_date || s.connectedAt;
                const discDate = s.disconnection_date || s.disconnectedAt;
                const isActive = s.status === 'active' || (!discDate && s.status !== 'disconnected');
                const duration = s.session_time_formatted || formatSessionTime(s.session_time ?? s.durationSeconds);
                const downBytes = s.download ?? s.downloadBytes ?? 0;
                const upBytes = s.upload ?? s.uploadBytes ?? 0;
                const ip = s.assigned_ip || s.framedIp || '—';
                const reason = s.disconnect_reason || s.terminateCause || (isActive ? 'Online Now' : 'Session Ended');

                return (
                  <div key={s.session_id || s.id || idx} className="p-3.5 space-y-2 bg-[#f4f7fb]/40 dark:bg-[#0d121a]/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active Session
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">Ended Session</span>
                        )}
                      </span>
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono bg-white dark:bg-[#1a2230] text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] truncate max-w-[160px]">
                        {reason}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">Duration</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">{duration}</span>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-400 font-sans">Data</span>
                      <span>
                        <span className="text-sky-600 dark:text-sky-400">↓ {formatTraffic(downBytes)}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className="text-emerald-600 dark:text-emerald-400">↑ {formatTraffic(upBytes)}</span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-200/60 dark:border-white/[0.05] font-mono">
                      <span>IP: {ip}</span>
                      <span className="font-sans">{formatDate(connDate)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto customer-portal-scrollbar rounded-2xl border border-slate-200/80 dark:border-white/[0.07]">
              <table className="w-full text-left text-xs font-mono min-w-[560px] whitespace-nowrap">
                <thead className="bg-[#f4f7fb] dark:bg-[#0d121a] text-slate-500 dark:text-slate-400 text-[11px] border-b border-slate-200/80 dark:border-white/[0.07]">
                  <tr>
                    <th className="px-2.5 py-2.5 text-center w-8">#</th>
                    <SortableTableHeader label="Connected At" sortKey="connection_date" currentSort={sortConfig} onSort={handleSort} className="px-3.5 py-2.5" />
                    <SortableTableHeader label="Disconnected At" sortKey="disconnection_date" currentSort={sortConfig} onSort={handleSort} className="px-3.5 py-2.5" />
                    <SortableTableHeader label="Duration" sortKey="session_time" currentSort={sortConfig} onSort={handleSort} className="px-3.5 py-2.5" />
                    <SortableTableHeader label="Data (Down/Up)" sortKey="download" currentSort={sortConfig} onSort={handleSort} className="px-3.5 py-2.5" />
                    <SortableTableHeader label="IP" sortKey="assigned_ip" currentSort={sortConfig} onSort={handleSort} className="px-3.5 py-2.5" />
                    <SortableTableHeader label="Cause" sortKey="disconnect_reason" currentSort={sortConfig} onSort={handleSort} align="right" className="px-3.5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                  {sortedSessions.map((s, idx) => {
                    const connDate = s.connection_date || s.connectedAt;
                    const discDate = s.disconnection_date || s.disconnectedAt;
                    const isActive = s.status === 'active' || (!discDate && s.status !== 'disconnected');
                    const duration = s.session_time_formatted || formatSessionTime(s.session_time ?? s.durationSeconds);
                    const downBytes = s.download ?? s.downloadBytes ?? 0;
                    const upBytes = s.upload ?? s.uploadBytes ?? 0;
                    const ip = s.assigned_ip || s.framedIp || '—';
                    const reason = s.disconnect_reason || s.terminateCause || (isActive ? 'Online Now' : 'Session Ended');

                    return (
                      <tr key={s.session_id || s.id || idx} className="hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors">
                        <td className="px-2.5 py-2.5 text-center text-slate-400">{(page - 1) * 15 + idx + 1}</td>
                        <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 font-sans">{formatDate(connDate)}</td>
                        <td className="px-3.5 py-2.5 text-slate-500 font-sans">
                          {discDate ? formatDate(discDate) : (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                              Active
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-800 dark:text-slate-200 tabular-nums">{duration}</td>
                        <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-400 tabular-nums">
                          {formatTraffic(downBytes)} / {formatTraffic(upBytes)}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300">{ip}</td>
                        <td className="px-3.5 py-2.5 text-right font-sans">
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#f4f7fb] text-slate-700 dark:bg-[#1a2230] dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
                            {reason}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-4 mt-3 border-t border-slate-200/70 dark:border-white/[0.06] text-xs">
            <span className="text-slate-400 font-mono tabular-nums">Page {page} of {totalPages}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="p-2 rounded-xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] disabled:opacity-40 hover:bg-slate-200/70 dark:hover:bg-[#222c3d] transition-colors cursor-pointer"
                title="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => onPageChange(page + 1)}
                className="p-2 rounded-xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] disabled:opacity-40 hover:bg-slate-200/70 dark:hover:bg-[#222c3d] transition-colors cursor-pointer"
                title="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
