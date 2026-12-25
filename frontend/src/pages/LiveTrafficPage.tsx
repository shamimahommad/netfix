import { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Gauge,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  Waves,
  Wifi,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { useTheme } from '@/contexts/ThemeContext';
import { monitoringService } from '@/services/monitoring.service';
import { networkService } from '@/services/network.service';
import { NetworkDevice } from '@/types/network.types';

interface TrafficDataPoint {
  time: string;
  timestamp: number;
  tx: number; // bps (Upload - Rose)
  rx: number; // bps (Download - Sky)
  txFormatted: string;
  rxFormatted: string;
}

type ChartMode = 'area' | 'line' | 'bar';

function formatSpeed(bps: number): string {
  if (bps == null || isNaN(bps) || bps <= 0) return '0.00 kbps';
  if (bps >= 1_000_000_000) {
    return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
  }
  if (bps >= 1_000_000) {
    return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  }
  if (bps >= 1_000) {
    return `${(bps / 1_000).toFixed(2)} kbps`;
  }
  return `${bps.toFixed(0)} bps`;
}

function formatSpeedY(val: number): string {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}G`;
  if (val >= 1_000_000) {
    const num = val / 1_000_000;
    return `${Number.isInteger(num) ? num : num.toFixed(1)}M`;
  }
  if (val >= 1_000) return `${(val / 1_000).toFixed(0)}k`;
  return String(val);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    dataKey?: string;
    value?: number;
    payload?: TrafficDataPoint;
  }>;
  label?: string;
  isDark: boolean;
}

function TrafficTooltip({ active, payload, label, isDark }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const point = payload[0]?.payload;
  const rxVal = point?.rx ?? 0;
  const txVal = point?.tx ?? 0;
  const totalVal = rxVal + txVal;

  return (
    <div
      className={`min-w-[175px] sm:min-w-[205px] rounded-xl border px-3 sm:px-3.5 py-2 sm:py-2.5 shadow-xl backdrop-blur-md text-xs ${
        isDark
          ? 'bg-slate-950/90 border-slate-700/80 text-slate-100'
          : 'bg-white/95 border-slate-200 text-slate-900'
      }`}
    >
      <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-1.5 mb-2">
        <span className="font-semibold text-slate-500 dark:text-slate-400">Timestamp</span>
        <span className="font-mono font-bold tabular-nums">{label}</span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.65)]" />
            Download (Rx)
          </span>
          <span className="font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
            {formatSpeed(rxVal)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]" />
            Upload (Tx)
          </span>
          <span className="font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
            {formatSpeed(txVal)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-slate-200/70 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Total</span>
          <span className="font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
            {formatSpeed(totalVal)}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function LiveTrafficPage() {
  const [searchParams] = useSearchParams();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  // Query parameters passed from Customer View or Router
  const paramServerId = searchParams.get('serverId') || searchParams.get('router_id');
  const paramServerName = searchParams.get('serverName');
  const paramUsername = searchParams.get('username');
  const paramUserId = searchParams.get('user_id');

  // Target selection state
  const [selectedServerId, setSelectedServerId] = useState<string>(paramServerId || '');
  const [routerName, setRouterName] = useState<string>(paramServerName || '');
  const [username, setUsername] = useState<string>(paramUsername || '');

  // Chart & Telemetry state
  const [trafficData, setTrafficData] = useState<TrafficDataPoint[]>([]);
  const [currentTx, setCurrentTx] = useState<number>(0);
  const [currentRx, setCurrentRx] = useState<number>(0);
  const [peakTx, setPeakTx] = useState<number>(0);
  const [peakRx, setPeakRx] = useState<number>(0);

  const [sessionStatus, setSessionStatus] = useState<'online' | 'offline' | 'checking'>('checking');
  const [sessionIp, setSessionIp] = useState<string>('');
  const [sessionMac, setSessionMac] = useState<string>('');
  const [sessionUptime, setSessionUptime] = useState<string>('');

  // UI controls
  const [chartType, setChartType] = useState<ChartMode>('area');
  const [maxHistoryPoints, setMaxHistoryPoints] = useState<number>(60);
  const [showRx, setShowRx] = useState<boolean>(true);
  const [showTx, setShowTx] = useState<boolean>(true);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isPolling, setIsPolling] = useState<boolean>(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>('');
  const [connectionError, setConnectionError] = useState<string>('');

  const pollingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isFetchingRef = useRef<boolean>(false);

  // Palette adapted to dark & light modes
  const chartColors = useMemo(
    () => ({
      rxStroke: isDark ? '#38bdf8' : '#0284c7',
      txStroke: isDark ? '#fb7185' : '#e11d48',
      gridStroke: isDark ? 'rgba(148, 163, 184, 0.12)' : '#e2e8f0',
      axisStroke: isDark ? 'rgba(148, 163, 184, 0.2)' : '#cbd5e1',
      tickFill: isDark ? '#94a3b8' : '#64748b',
      cursorStroke: isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.35)',
      cursorFill: isDark ? 'rgba(56, 189, 248, 0.06)' : 'rgba(2, 132, 199, 0.05)',
      dotBorder: isDark ? '#0f172a' : '#ffffff',
    }),
    [isDark],
  );

  // 1. Resolve MikroTik router info for the selected customer
  useEffect(() => {
    const loadRouters = async () => {
      try {
        const res = await networkService.getNetworkDevices('mikrotik');
        if (res.success && res.data) {
          let targetRouter: NetworkDevice | undefined;
          if (paramServerId) {
            targetRouter = res.data.find(
              (d) => String(d.networkDeviceId) === String(paramServerId) || d.deviceCode === paramServerId,
            );
          }
          if (!targetRouter && paramServerName) {
            targetRouter = res.data.find(
              (d) =>
                d.deviceName?.toLowerCase() === paramServerName.toLowerCase() ||
                d.deviceCode?.toLowerCase() === paramServerName.toLowerCase(),
            );
          }

          if (targetRouter) {
            setSelectedServerId(String(targetRouter.networkDeviceId));
            setRouterName(targetRouter.deviceName || targetRouter.deviceCode);
          } else if (!routerName && res.data.length > 0) {
            setSelectedServerId(String(res.data[0].networkDeviceId));
            setRouterName(res.data[0].deviceName || res.data[0].deviceCode);
          }
        }
      } catch (err) {
        console.warn('Failed to load routers:', err);
      }
    };

    loadRouters();
  }, [paramServerId, paramServerName]);

  // Sync URL params
  useEffect(() => {
    setUsername(paramUsername || '');
    if (paramServerName) setRouterName(paramServerName);
    if (paramServerId) setSelectedServerId(paramServerId);
  }, [paramUsername, paramServerName, paramServerId]);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 2. Real-time Polling Loop
  useEffect(() => {
    if (pollingTimerRef.current) {
      clearInterval(pollingTimerRef.current);
      pollingTimerRef.current = null;
    }

    if (username && !isPaused) {
      executePoll();
      pollingTimerRef.current = setInterval(() => {
        executePoll();
      }, 2000);
    }

    return () => {
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
    };
  }, [selectedServerId, username, isPaused, maxHistoryPoints]);

  const executePoll = async () => {
    if (isFetchingRef.current || !username) return;

    try {
      isFetchingRef.current = true;
      setIsPolling(true);

      const res = await monitoringService.getLiveTraffic(
        selectedServerId || undefined,
        username || undefined,
        undefined,
        routerName || undefined,
      );

      if (!isMountedRef.current) return;

      if (res.success && res.data) {
        const d = res.data;
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        });

        const txBps = d.tx_bps ?? d.upload_bps ?? 0;
        const rxBps = d.rx_bps ?? d.download_bps ?? 0;

        setConnectionError('');
        setCurrentTx(txBps);
        setCurrentRx(rxBps);
        setPeakTx((prev) => Math.max(prev, txBps));
        setPeakRx((prev) => Math.max(prev, rxBps));
        setLastUpdatedAt(timeStr);

        if (d.router_name && d.router_name !== routerName) {
          setRouterName(d.router_name);
        }

        setSessionStatus(d.status === 'online' ? 'online' : 'offline');
        if (d.ip) setSessionIp(d.ip);
        if (d.mac) setSessionMac(d.mac);
        if (d.uptime) setSessionUptime(d.uptime);

        const newPoint: TrafficDataPoint = {
          time: timeStr,
          timestamp: now.getTime(),
          tx: txBps,
          rx: rxBps,
          txFormatted: formatSpeed(txBps),
          rxFormatted: formatSpeed(rxBps),
        };

        setTrafficData((prev) => {
          const updated = [...prev, newPoint];
          return updated.slice(-maxHistoryPoints);
        });
      }
    } catch (err: any) {
      console.warn('Traffic polling error:', err);
      setConnectionError(err?.response?.data?.message || err?.message || 'Unable to reach MikroTik router');
      setSessionStatus('offline');
    } finally {
      isFetchingRef.current = false;
      setTimeout(() => setIsPolling(false), 250);
    }
  };

  const handleResetHistory = () => {
    setTrafficData([]);
    setPeakTx(0);
    setPeakRx(0);
    setCurrentTx(0);
    setCurrentRx(0);
  };

  // Average stats over buffered window
  const { avgRx, avgTx } = useMemo(() => {
    if (trafficData.length === 0) return { avgRx: 0, avgTx: 0 };
    let sumRx = 0;
    let sumTx = 0;
    for (const pt of trafficData) {
      sumRx += pt.rx;
      sumTx += pt.tx;
    }
    return {
      avgRx: Math.round(sumRx / trafficData.length),
      avgTx: Math.round(sumTx / trafficData.length),
    };
  }, [trafficData]);

  // Dynamic Y-axis upper bound respecting visible series
  const maxRecordedSpeed = useMemo(() => {
    let maxVal = 250_000;
    for (const pt of trafficData) {
      if (showRx && pt.rx > maxVal) maxVal = pt.rx;
      if (showTx && pt.tx > maxVal) maxVal = pt.tx;
    }
    if (showRx) maxVal = Math.max(maxVal, currentRx);
    if (showTx) maxVal = Math.max(maxVal, currentTx);
    return Math.ceil(maxVal * 1.2);
  }, [trafficData, currentRx, currentTx, showRx, showTx]);

  return (
    <div className="w-full min-w-0 space-y-3 sm:space-y-5">
      <PageHeader
        backTo={paramUserId ? `/dashboard/customers/view/${paramUserId}` : '/dashboard/customers'}
        icon={<Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Live Traffic Monitor"
        subtitle={`Subscriber: ${username || '—'} • Router: ${routerName || 'MikroTik Router'}`}
        badge={
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                isPaused
                  ? 'bg-amber-500'
                  : sessionStatus === 'online'
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-slate-400'
              }`}
            />
            {isPaused ? 'Paused' : sessionStatus === 'online' ? 'Active Session' : 'Offline / Idle'}
          </span>
        }
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setIsPaused((prev) => !prev)}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-xl text-xs sm:text-sm font-semibold border transition-all whitespace-nowrap ${
                isPaused
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-sm'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60'
              }`}
            >
              {isPaused ? <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
              <span>{isPaused ? 'Resume' : 'Pause'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetHistory}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Reset</span>
            </button>
          </div>
        }
      />

      {/* Live Telemetry Summary Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Download (Rx) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-sm flex items-start justify-between gap-2 sm:gap-3 min-w-0">
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Download (Rx)</p>
            <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 truncate">
              {formatSpeed(currentRx)}
            </p>
            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
              Peak: {formatSpeed(peakRx)}
            </p>
          </div>
          <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200/70 dark:border-sky-500/20 flex items-center justify-center shrink-0">
            <ArrowDownToLine className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-sky-600 dark:text-sky-400" />
          </div>
        </div>

        {/* Upload (Tx) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-sm flex items-start justify-between gap-2 sm:gap-3 min-w-0">
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Upload (Tx)</p>
            <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 truncate">
              {formatSpeed(currentTx)}
            </p>
            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
              Peak: {formatSpeed(peakTx)}
            </p>
          </div>
          <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/20 flex items-center justify-center shrink-0">
            <ArrowUpFromLine className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-rose-600 dark:text-rose-400" />
          </div>
        </div>

        {/* Total / Average Throughput */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-sm flex items-start justify-between gap-2 sm:gap-3 min-w-0">
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Combined Rate</p>
            <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 truncate">
              {formatSpeed(currentRx + currentTx)}
            </p>
            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
              Avg: {formatSpeed(avgRx)} / {formatSpeed(avgTx)}
            </p>
          </div>
          <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200/70 dark:border-indigo-500/20 flex items-center justify-center shrink-0">
            <Gauge className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-indigo-600 dark:text-indigo-400" />
          </div>
        </div>

        {/* Session Details */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-sm flex items-start justify-between gap-2 sm:gap-3 min-w-0">
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Session Telemetry</p>
            <p className="text-xs sm:text-base font-bold font-mono text-slate-900 dark:text-slate-100 truncate">
              {sessionIp || 'No Active IP'}
            </p>
            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {sessionUptime ? `Up ${sessionUptime}` : sessionMac || 'Waiting for session'}
            </p>
          </div>
          <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 flex items-center justify-center shrink-0">
            <Wifi className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
        </div>
      </div>

      {/* Main Modern Chart Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-6 shadow-sm space-y-3 sm:space-y-5 min-w-0">
        {/* Card Section Header + Interactive Controls */}
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 sm:pb-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-4">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Real-Time Download & Upload Graph</span>
              {!isPaused && sessionStatus === 'online' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <span className={`w-1.5 h-1.5 rounded-full bg-emerald-500 ${isPolling ? 'animate-ping' : 'animate-pulse'}`} />
                  Live
                </span>
              )}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
              {username ? (
                <>
                  Interface <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">&lt;pppoe-{username}&gt;</span> on{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{routerName || 'MikroTik Router'}</span>
                  {sessionMac ? ` • MAC ${sessionMac}` : ''}
                </>
              ) : (
                'Select an active subscriber to stream live interface throughput'
              )}
            </p>
          </div>

          {/* Series Toggles, Window Size & Chart Mode */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
            {/* Clickable Legend Pills */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowRx((prev) => (!prev || showTx ? !prev : prev))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] sm:min-h-[36px] rounded-xl text-xs font-semibold border transition-all ${
                  showRx
                    ? 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30'
                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-400 border-slate-200 dark:border-slate-700 opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-sky-500" />
                <span>Rx</span>
              </button>

              <button
                type="button"
                onClick={() => setShowTx((prev) => (!prev || showRx ? !prev : prev))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] sm:min-h-[36px] rounded-xl text-xs font-semibold border transition-all ${
                  showTx
                    ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30'
                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-400 border-slate-200 dark:border-slate-700 opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <span>Tx</span>
              </button>
            </div>

            {/* History Window Selector */}
            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5">
              {[30, 60, 120].map((pts) => (
                <button
                  key={pts}
                  type="button"
                  onClick={() => setMaxHistoryPoints(pts)}
                  className={`px-2 sm:px-2.5 py-1 min-h-[30px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all ${
                    maxHistoryPoints === pts
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {pts}s
                </button>
              ))}
            </div>

            {/* Chart Style Segmented Control */}
            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5">
              <button
                type="button"
                onClick={() => setChartType('area')}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 min-h-[30px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all ${
                  chartType === 'area'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Waves className="w-3.5 h-3.5" />
                <span>Area</span>
              </button>
              <button
                type="button"
                onClick={() => setChartType('line')}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 min-h-[30px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all ${
                  chartType === 'line'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Line</span>
              </button>
              <button
                type="button"
                onClick={() => setChartType('bar')}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 min-h-[30px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all ${
                  chartType === 'bar'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Bar</span>
              </button>
            </div>
          </div>
        </div>

        {/* Chart Canvas */}
        <div className="w-full h-[215px] sm:h-[340px] lg:h-[390px] relative min-w-0 rounded-xl bg-slate-50/60 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80 p-1.5 sm:p-4">
          {trafficData.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
              {username ? (
                connectionError ? (
                  <span className="text-xs font-medium text-rose-600 dark:text-rose-400 text-center px-4">
                    {connectionError}
                  </span>
                ) : (
                  <>
                    <div className="w-8 h-8 rounded-full border-2 border-slate-200 dark:border-slate-700 border-t-blue-600 animate-spin" />
                    <span className="text-xs font-medium">
                      {isPaused ? 'Stream paused — press Resume to start polling' : 'Connecting to MikroTik & waiting for traffic stream...'}
                    </span>
                  </>
                )
              ) : (
                <span className="text-xs font-medium">
                  Select a customer to view their live traffic stream.
                </span>
              )}
            </div>
          ) : chartType === 'area' ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trafficData} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                <defs>
                  <linearGradient id="liveTrafficRxGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={chartColors.rxStroke} stopOpacity={isDark ? 0.42 : 0.35} />
                    <stop offset="75%" stopColor={chartColors.rxStroke} stopOpacity={0.08} />
                    <stop offset="100%" stopColor={chartColors.rxStroke} stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="liveTrafficTxGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={chartColors.txStroke} stopOpacity={isDark ? 0.38 : 0.3} />
                    <stop offset="75%" stopColor={chartColors.txStroke} stopOpacity={0.07} />
                    <stop offset="100%" stopColor={chartColors.txStroke} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartColors.gridStroke} />
                <XAxis
                  dataKey="time"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                  minTickGap={28}
                />
                <YAxis
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  domain={[0, maxRecordedSpeed]}
                  tickFormatter={formatSpeedY}
                />
                <Tooltip
                  cursor={{ stroke: chartColors.cursorStroke, strokeWidth: 1, strokeDasharray: '4 4' }}
                  content={<TrafficTooltip isDark={isDark} />}
                />
                {showRx && (
                  <Area
                    type="monotone"
                    dataKey="rx"
                    name="rx"
                    stroke={chartColors.rxStroke}
                    strokeWidth={2.5}
                    fill="url(#liveTrafficRxGrad)"
                    activeDot={{ r: 5, fill: chartColors.rxStroke, stroke: chartColors.dotBorder, strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                )}
                {showTx && (
                  <Area
                    type="monotone"
                    dataKey="tx"
                    name="tx"
                    stroke={chartColors.txStroke}
                    strokeWidth={2.5}
                    fill="url(#liveTrafficTxGrad)"
                    activeDot={{ r: 5, fill: chartColors.txStroke, stroke: chartColors.dotBorder, strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          ) : chartType === 'line' ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trafficData} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartColors.gridStroke} />
                <XAxis
                  dataKey="time"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                  minTickGap={28}
                />
                <YAxis
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  domain={[0, maxRecordedSpeed]}
                  tickFormatter={formatSpeedY}
                />
                <Tooltip
                  cursor={{ stroke: chartColors.cursorStroke, strokeWidth: 1, strokeDasharray: '4 4' }}
                  content={<TrafficTooltip isDark={isDark} />}
                />
                {showRx && (
                  <Line
                    type="monotone"
                    dataKey="rx"
                    name="rx"
                    stroke={chartColors.rxStroke}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5, fill: chartColors.rxStroke, stroke: chartColors.dotBorder, strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                )}
                {showTx && (
                  <Line
                    type="monotone"
                    dataKey="tx"
                    name="tx"
                    stroke={chartColors.txStroke}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5, fill: chartColors.txStroke, stroke: chartColors.dotBorder, strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={trafficData}
                margin={{ top: 12, right: 12, left: 0, bottom: 4 }}
                barCategoryGap="20%"
                barGap={2}
              >
                <defs>
                  <linearGradient id="liveTrafficRxBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={chartColors.rxStroke} stopOpacity={0.95} />
                    <stop offset="100%" stopColor={chartColors.rxStroke} stopOpacity={0.45} />
                  </linearGradient>
                  <linearGradient id="liveTrafficTxBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={chartColors.txStroke} stopOpacity={0.95} />
                    <stop offset="100%" stopColor={chartColors.txStroke} stopOpacity={0.45} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartColors.gridStroke} />
                <XAxis
                  dataKey="time"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                  minTickGap={28}
                />
                <YAxis
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  domain={[0, maxRecordedSpeed]}
                  tickFormatter={formatSpeedY}
                />
                <Tooltip
                  cursor={{ fill: chartColors.cursorFill }}
                  content={<TrafficTooltip isDark={isDark} />}
                />
                {showRx && (
                  <Bar
                    dataKey="rx"
                    name="rx"
                    fill="url(#liveTrafficRxBar)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={10}
                    isAnimationActive={false}
                  />
                )}
                {showTx && (
                  <Bar
                    dataKey="tx"
                    name="tx"
                    fill="url(#liveTrafficTxBar)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={10}
                    isAnimationActive={false}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Footer Status Strip */}
        <div className="pt-0.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="inline-flex items-center gap-1.5">
              <RefreshCw className={`w-3.5 h-3.5 ${isPolling && !isPaused ? 'animate-spin text-blue-500' : ''}`} />
              <span>{isPaused ? 'Polling paused' : '2s real-time interval'}</span>
            </span>
            {lastUpdatedAt && (
              <>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="font-mono tabular-nums">Updated {lastUpdatedAt}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-4 font-mono tabular-nums">
            <span>Samples: {trafficData.length} / {maxHistoryPoints}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
