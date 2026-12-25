import { useState, useEffect, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Activity, Clock, RefreshCw } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { customersService } from '@/services/customers.service';
import { OnuLaserHistoryData, OnuLaserDailyPoint, OnuLaserSamplePoint } from '@/types/customer.types';

interface OnuLaserHistorySectionProps {
  customerId: string;
  initialHistory?: OnuLaserHistoryData | null;
  hasOnu: boolean;
  onRefreshOnu?: () => void;
  isRefreshingOnu?: boolean;
}

type RangeDays = 7 | 15;
type ChartViewMode = 'daily' | 'timeline';

const BASELINE_DBM = -35;
const GOOD_COLOR = '#10b981'; // Emerald
const FAIR_COLOR = '#f59e0b'; // Amber
const CRITICAL_COLOR = '#ef4444'; // Rose
const EMPTY_BAR_COLOR = '#94a3b8';

function toBarHeight(rx: number | null | undefined): number | null {
  if (rx == null || !Number.isFinite(rx)) return null;
  // Higher bar = stronger optical laser signal (-14 dBm tall, -30 dBm short)
  return Math.max(1.5, Number((rx - BASELINE_DBM).toFixed(2)));
}

function getBarColor(rx: number | null | undefined): string {
  if (rx == null || !Number.isFinite(rx)) return EMPTY_BAR_COLOR;
  if (rx >= -24) return GOOD_COLOR;
  if (rx >= -27) return FAIR_COLOR;
  return CRITICAL_COLOR;
}

function getSignalColorClass(rx: number | null | undefined): string {
  if (rx == null || !Number.isFinite(rx)) return 'text-slate-600 dark:text-slate-300';
  if (rx >= -24) return 'text-emerald-600 dark:text-emerald-400';
  if (rx >= -27) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

function getSignalLabel(rx: number | null | undefined): { text: string; pillClass: string } {
  if (rx == null || !Number.isFinite(rx)) {
    return {
      text: 'No Signal',
      pillClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
    };
  }
  if (rx >= -24) {
    return {
      text: 'Good',
      pillClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    };
  }
  if (rx >= -27) {
    return {
      text: 'Fair',
      pillClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    };
  }
  return {
    text: 'High Loss',
    pillClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  };
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: any }>;
  viewMode: ChartViewMode;
  isDark: boolean;
}

function LaserHistoryTooltip({ active, payload, viewMode, isDark }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  if (viewMode === 'daily') {
    const d = point as OnuLaserDailyPoint;
    const badge = getSignalLabel(d.avgRx);
    return (
      <div
        className={`min-w-[195px] rounded-xl border px-3 py-2.5 shadow-xl backdrop-blur-md text-xs ${
          isDark
            ? 'bg-slate-950/95 border-slate-700/80 text-slate-100'
            : 'bg-white/95 border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-1.5 mb-2">
          <span className="font-semibold text-slate-600 dark:text-slate-300">{d.date}</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.pillClass}`}>
            {badge.text}
          </span>
        </div>
        {d.samples > 0 ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Avg Rx</span>
              <span className={`font-mono font-bold tabular-nums ${getSignalColorClass(d.avgRx)}`}>
                {d.avgRx != null ? `${d.avgRx.toFixed(2)} dBm` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Best / Worst</span>
              <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {d.maxRx != null && d.minRx != null
                  ? `${d.maxRx.toFixed(1)} / ${d.minRx.toFixed(1)}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Readings</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {d.onlineCount} on · {d.offlineCount} off
              </span>
            </div>
          </div>
        ) : (
          <p className="text-slate-400 text-[11px]">No OLT reading recorded</p>
        )}
      </div>
    );
  }

  const s = point as OnuLaserSamplePoint;
  const badge = getSignalLabel(s.rxPower);
  const isOnline = (s.status || '').toLowerCase() === 'online';
  return (
    <div
      className={`min-w-[195px] rounded-xl border px-3 py-2.5 shadow-xl backdrop-blur-md text-xs ${
        isDark
          ? 'bg-slate-950/95 border-slate-700/80 text-slate-100'
          : 'bg-white/95 border-slate-200 text-slate-900'
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-1.5 mb-2">
        <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">{s.label}</span>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
            isOnline
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
          }`}
        >
          {s.status}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Optical Rx</span>
          <span className={`font-mono font-bold tabular-nums ${getSignalColorClass(s.rxPower)}`}>
            {s.rxPower != null ? `${s.rxPower.toFixed(2)} dBm` : '—'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Health</span>
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${badge.pillClass}`}>
            {badge.text}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function OnuLaserHistorySection({
  customerId,
  initialHistory,
  hasOnu,
  onRefreshOnu,
  isRefreshingOnu,
}: OnuLaserHistorySectionProps) {
  const { isDark } = useTheme();
  const [rangeDays, setRangeDays] = useState<RangeDays>(15);
  const [viewMode, setViewMode] = useState<ChartViewMode>('daily');
  const [history, setHistory] = useState<OnuLaserHistoryData | null>(initialHistory ?? null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialHistory) {
      setHistory(initialHistory);
      setRangeDays(initialHistory.days === 7 ? 7 : 15);
    }
  }, [initialHistory]);

  const handleRangeChange = async (days: RangeDays) => {
    setRangeDays(days);
    if (!customerId) return;
    setLoading(true);
    try {
      const res = await customersService.getOnuLaserHistory(customerId, days);
      if (res?.success && res.data) {
        setHistory(res.data);
      }
    } catch {
      // Keep existing cached history on transient network issue
    } finally {
      setLoading(false);
    }
  };

  const dailyChartData = useMemo(() => {
    return (history?.daily ?? []).map((d) => ({
      ...d,
      barValue: toBarHeight(d.avgRx),
      barColor: getBarColor(d.avgRx),
    }));
  }, [history?.daily]);

  const sampleChartData = useMemo(() => {
    return (history?.samples ?? []).map((s) => ({
      ...s,
      barValue: toBarHeight(s.rxPower),
      barColor: getBarColor(s.rxPower),
    }));
  }, [history?.samples]);

  const summary = history?.summary;

  const hasChartPoints = useMemo(() => {
    if (viewMode === 'daily') {
      return dailyChartData.some((d) => d.barValue != null);
    }
    return sampleChartData.some((s) => s.barValue != null);
  }, [viewMode, dailyChartData, sampleChartData]);

  const activeData = viewMode === 'daily' ? dailyChartData : sampleChartData;

  if (!hasOnu) {
    return null;
  }

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const axisLineColor = isDark ? '#334155' : '#cbd5e1';

  return (
    <div className="pt-4 mt-1 border-t border-slate-200/80 dark:border-slate-800 space-y-3.5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Activity className="w-3.5 h-3.5" />
          </span>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
              Laser History
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Last {rangeDays} days · Optical signal strength &amp; link stability
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/70 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('daily')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                viewMode === 'daily'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                viewMode === 'timeline'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Timeline
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/70 p-0.5 text-[11px] font-semibold">
            {([7, 15] as RangeDays[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => void handleRangeChange(d)}
                disabled={loading}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  rangeDays === d
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Summary Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {rangeDays}D Avg Rx
          </span>
          <span className={`text-xs sm:text-sm font-bold font-mono tabular-nums ${getSignalColorClass(summary?.avgRx)}`}>
            {summary?.avgRx != null ? `${summary.avgRx.toFixed(2)} dBm` : '—'}
          </span>
        </div>

        <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Best / Worst Rx
          </span>
          <span className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summary?.maxRx != null && summary?.minRx != null
              ? `${summary.maxRx.toFixed(1)} / ${summary.minRx.toFixed(1)}`
              : '—'}
          </span>
        </div>

        <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            ONU Stability
          </span>
          <span className="text-xs sm:text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary?.uptimePercent != null ? `${summary.uptimePercent}%` : '—'}
          </span>
        </div>

        <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Recorded Samples
          </span>
          <span className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summary?.totalSamples ? `${summary.totalSamples} pts` : '0 pts'}
          </span>
        </div>
      </div>

      {/* Rounded Bar Chart */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3 sm:p-4">
        {loading ? (
          <div className="h-52 flex items-center justify-center">
            <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          </div>
        ) : hasChartPoints ? (
          <>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeData}
                  margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                  barCategoryGap={viewMode === 'daily' ? '22%' : '16%'}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: tickColor }}
                    tickLine={false}
                    axisLine={{ stroke: axisLineColor, strokeWidth: 1.5 }}
                    minTickGap={viewMode === 'daily' ? 14 : 26}
                  />
                  <YAxis
                    domain={[0, 25]}
                    ticks={[0, 8, 11, 17, 23]}
                    tickFormatter={(v) => `${v + BASELINE_DBM}`}
                    tick={{ fontSize: 11, fill: tickColor }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.04)' }}
                    content={<LaserHistoryTooltip viewMode={viewMode} isDark={isDark} />}
                  />
                  <ReferenceLine y={11} stroke={FAIR_COLOR} strokeDasharray="4 4" strokeOpacity={0.55} />
                  <ReferenceLine y={8} stroke={CRITICAL_COLOR} strokeDasharray="4 4" strokeOpacity={0.65} />
                  <Bar dataKey="barValue" radius={[6, 6, 0, 0]} maxBarSize={38}>
                    {activeData.map((entry, idx) => (
                      <Cell key={`laser-bar-${idx}`} fill={entry.barColor} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                  Good (&ge; -24 dBm)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                  Fair (-24 to -27 dBm)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                  High Loss (&lt; -27 dBm)
                </span>
              </div>
              {summary?.lastRecordedAt && (
                <span className="inline-flex items-center gap-1 font-mono">
                  <Clock className="w-3 h-3" />
                  Latest: {summary.lastRecordedAt}
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              No historical optical laser readings recorded yet for this ONU.
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Every OLT sync and Live Check automatically saves a snapshot to build the 15-day laser trend.
            </p>
            {onRefreshOnu && (
              <button
                type="button"
                onClick={onRefreshOnu}
                disabled={Boolean(isRefreshingOnu)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-all active:scale-95 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingOnu ? 'animate-spin' : ''}`} />
                <span>{isRefreshingOnu ? 'Checking...' : 'Record Live Reading Now'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
