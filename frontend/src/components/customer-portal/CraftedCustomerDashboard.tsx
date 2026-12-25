import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Router,
  Radio,
  HardDrive,
  Zap,
  Copy,
  Check,
  ArrowUpRight,
  BarChart3,
  FileText,
  Ticket,
  PhoneCall,
  Download,
  Upload,
  UserCog,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import {
  CustomerDashboardData,
  CustomerPaymentHistoryItem,
} from '@/services/customer-portal.service';
import { CustomerProfileModal } from './CustomerProfileModal';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

interface CraftedDashboardProps {
  data: CustomerDashboardData;
  payments: CustomerPaymentHistoryItem[];
  tickets: any[];
  copyText: (text: string, type: 'mac' | 'id') => void;
  copiedMac: boolean;
  copiedId: boolean;
  liveTraffic?: {
    download_bps: number;
    upload_bps: number;
    status?: 'online' | 'offline';
  } | null;
}

function formatLiveSpeed(bps: number): string {
  if (bps >= 1e6) return `${(bps / 1e6).toFixed(2)} Mbps`;
  if (bps >= 1e3) return `${(bps / 1e3).toFixed(1)} Kbps`;
  return `${Math.round(bps)} bps`;
}

function formatDate(s: string | null | undefined): string {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

const STUDIO_CARD =
  'bg-white dark:bg-[#141a24] rounded-[24px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_14px_34px_-14px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_18px_44px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]';

export function CraftedCustomerDashboard({
  data,
  payments,
  tickets,
  copyText,
  copiedMac,
  copiedId,
  liveTraffic,
}: CraftedDashboardProps) {
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const { sortConfig: paySort, handleSort: handlePaySort, sortedRows: sortedPayments } = useTableSort(payments);
  const { sortConfig: ticketSort, handleSort: handleTicketSort, sortedRows: sortedTickets } = useTableSort(tickets);
  const d = data;
  const isOnline = liveTraffic?.status ? liveTraffic.status === 'online' : Boolean(d.network?.onlineStatus);
  const companyName = d.company?.name || 'Broadband ISP';
  const onu = d.onu;
  const router = d.router;
  const usage = d.monthlyUsage;

  const downVal = usage ? usage.downloadGB : Number(d.network?.downloadBytes ?? 0) / 1e9;
  const upVal = usage ? usage.uploadGB : Number(d.network?.uploadBytes ?? 0) / 1e9;
  const totalVal = usage ? usage.totalGB : downVal + upVal;

  const usageChartData = [
    { name: 'Download', value: Math.max(0.01, downVal), fill: '#0ea5e9' },
    { name: 'Upload', value: Math.max(0.01, upVal), fill: '#10b981' },
  ];

  const rx = onu?.rxPower;
  const getLaserInfo = (status?: string, val?: number | null) => {
    if (val === null || val === undefined || status === 'offline' || val > -8) {
      return {
        label: 'Offline',
        badgeBg: 'bg-[#f4f7fb] text-slate-600 dark:bg-[#1a2230] dark:text-slate-400 border-slate-200 dark:border-white/[0.08]',
        barColor: 'bg-slate-400',
        barPercent: 0,
      };
    }
    const clamped = Math.max(-32, Math.min(-8, val));
    const percent = Math.round(((clamped - (-32)) / ((-8) - (-32))) * 100);

    if (val >= -24.0) {
      return {
        label: 'Optimal',
        badgeBg: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
        barColor: 'bg-emerald-500',
        barPercent: percent,
      };
    }
    if (val >= -27.0) {
      return {
        label: 'Warning',
        badgeBg: 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25',
        barColor: 'bg-amber-500',
        barPercent: percent,
      };
    }
    return {
      label: 'High Loss',
      badgeBg: 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25',
      barColor: 'bg-rose-500',
      barPercent: percent,
    };
  };

  const laserInfo = getLaserInfo(onu?.laserStatus, rx);

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* ────────────────── 1. SUBSCRIBER STUDIO HEADER ────────────────── */}
      <div className="relative">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-2 top-2 -bottom-2 rounded-[28px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
        />
        <section className={`relative ${STUDIO_CARD} p-5 sm:p-6`}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-0.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] font-medium">
                  {companyName}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                    isOnline
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                      : 'bg-[#f4f7fb] text-slate-500 dark:bg-[#1a2230] dark:text-slate-400 border-slate-200 dark:border-white/[0.08]'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  {isOnline ? 'PPPoE Online' : 'PPPoE Offline'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                  {d.customer.fullName}
                </h1>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#f4f7fb] hover:bg-slate-200/70 dark:bg-[#1a2230] dark:hover:bg-[#222c3d] text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200/80 dark:border-white/[0.08] transition-colors cursor-pointer"
                >
                  <UserCog className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Edit Profile</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
                <div className="flex items-center gap-1.5">
                  <span>ID:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{d.customer.customerCode}</span>
                  <button
                    type="button"
                    onClick={() => copyText(d.customer.customerCode, 'id')}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    title="Copy Subscriber ID"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <span>·</span>

                <div className="flex items-center gap-1.5">
                  <span>PPPoE:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {d.network?.username || d.customer.customerCode}
                  </span>
                </div>

                {d.company?.supportPhone && (
                  <>
                    <span>·</span>
                    <a
                      href={`tel:${d.company.supportPhone}`}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 font-sans transition-colors"
                    >
                      <PhoneCall className="w-3 h-3" />
                      {d.company.supportPhone}
                    </a>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between lg:justify-end gap-4 shrink-0 border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-200/70 dark:border-white/[0.06]">
              <div className="lg:text-right">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Account Balance</p>
                <p className="text-base font-mono font-semibold tabular-nums mt-0.5">
                  {d.balance > 0 ? (
                    <span className="text-rose-600 dark:text-rose-400">Due ৳{d.balance.toFixed(0)}</span>
                  ) : (
                    <span className="text-emerald-600 dark:text-emerald-400">৳0.00 Due</span>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Expires {formatDate(d.expiryDate)}
                </p>
              </div>

              <Link
                to="/customer/pay-bill"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-11 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[13px] shadow-[0_3px_0_#047857,0_8px_18px_-5px_rgba(5,150,105,0.4),inset_0_1px_0_rgba(255,255,255,0.28)] active:translate-y-[1px] transition-[transform,background-color,box-shadow] shrink-0 whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span>{d.balance > 0 ? 'Pay Due Bill' : 'Renew Plan'}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </Link>
            </div>
          </div>
        </section>
      </div>

      {/* ────────────────── 2. FOUR TELEMETRY CARDS ────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Router Card */}
        <div className={`${STUDIO_CARD} p-5 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Router className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Gateway Router
              </span>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                  isOnline
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                    : 'bg-[#f4f7fb] text-slate-500 dark:bg-[#1a2230] dark:text-slate-400 border-slate-200 dark:border-white/[0.08]'
                }`}
              >
                {isOnline ? 'Online' : 'Offline'}
              </span>
            </div>

            <p className="font-semibold text-slate-900 dark:text-white text-sm truncate" title={router?.routerName}>
              {router?.routerName || 'MikroTik Gateway'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {router?.deviceVendor || 'Standard Router'}
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.06] space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">MAC</span>
              <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                <span>{router?.macAddress || '—'}</span>
                {router?.macAddress && router.macAddress !== '—' && (
                  <button
                    type="button"
                    onClick={() => copyText(router.macAddress || '', 'mac')}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    title="Copy MAC"
                  >
                    {copiedMac ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  </button>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">IP</span>
              <span className="text-slate-700 dark:text-slate-300">{router?.currentIp || '—'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">Uptime</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {router?.uptimeFormatted || '0m'}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/60 dark:border-white/[0.05]">
              <span className="text-slate-400 text-[11px]">Live Speed</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                <span className="text-sky-600 dark:text-sky-400">↓ {formatLiveSpeed(liveTraffic?.download_bps ?? 0)}</span>
                <span className="text-slate-400 mx-1">·</span>
                <span className="text-emerald-600 dark:text-emerald-400">↑ {formatLiveSpeed(liveTraffic?.upload_bps ?? 0)}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Optical Rx Card */}
        <div className={`${STUDIO_CARD} p-5 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Optical Rx
              </span>
              <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${laserInfo.badgeBg}`}>
                {laserInfo.label}
              </span>
            </div>

            <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {rx != null ? `${rx.toFixed(2)} dBm` : (onu?.power || '—')}
            </div>

            <div className="mt-2.5 space-y-1">
              <div className="h-1.5 w-full bg-[#f4f7fb] dark:bg-[#0d121a] rounded-full overflow-hidden border border-slate-200/70 dark:border-white/[0.06]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${laserInfo.barColor}`}
                  style={{ width: `${laserInfo.barPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 font-mono">Optimal -12 to -24 dBm</p>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.06] space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">OLT</span>
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate max-w-[120px]">
                {onu?.oltName || 'OLT Gateway'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">PON</span>
              <span className="text-slate-700 dark:text-slate-300">{onu?.ponPort || 'PON 0/1'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">State</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {onu?.status || 'Active'}
              </span>
            </div>
          </div>
        </div>

        {/* Monthly Usage Card */}
        <div className={`${STUDIO_CARD} p-5 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <HardDrive className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Monthly Usage
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
                {usage?.monthName || new Date().toLocaleString('default', { month: 'short' })}
              </span>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {totalVal.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400">GB</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Total monthly data</p>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.06] space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px] flex items-center gap-1">
                <Download className="w-3 h-3 text-sky-500" /> Down
              </span>
              <span className="font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
                {downVal.toFixed(2)} GB
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px] flex items-center gap-1">
                <Upload className="w-3 h-3 text-emerald-500" /> Up
              </span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {upVal.toFixed(2)} GB
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">Disconnects</span>
              <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                {usage?.disconnectCount ?? 0}
              </span>
            </div>
          </div>
        </div>

        {/* Plan & Validity Card */}
        <div className={`${STUDIO_CARD} p-5 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Plan &amp; Validity
              </span>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                  d.billingStatus === 'Paid'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                    : d.billingStatus === 'Expired'
                    ? 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25'
                    : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                }`}
              >
                {d.billingStatus || 'Active'}
              </span>
            </div>

            <p className="font-semibold text-slate-900 dark:text-white text-sm truncate">
              {d.packageName || 'Broadband Standard'}
            </p>
            <p className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
              {d.planPrice != null ? `৳${d.planPrice.toFixed(0)} / month` : '—'}
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.06] space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">Expiry</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{formatDate(d.expiryDate)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400 text-[11px]">Total Due</span>
              <span className={`font-semibold tabular-nums ${d.balance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                ৳{d.balance.toFixed(0)}
              </span>
            </div>
            <Link
              to="/customer/pay-bill"
              className="w-full h-9 rounded-xl bg-[#f4f7fb] hover:bg-slate-200/70 dark:bg-[#1a2230] dark:hover:bg-[#222c3d] border border-slate-200/80 dark:border-white/[0.08] text-slate-800 dark:text-slate-200 font-semibold flex items-center justify-center transition-colors font-sans text-xs"
            >
              Renew Plan →
            </Link>
          </div>
        </div>
      </div>

      {/* ────────────────── 3. ANALYTICS & RECENT PAYMENTS ────────────────── */}
      <div className="grid lg:grid-cols-2 gap-4 sm:gap-5">
        <section className={`${STUDIO_CARD} p-5 flex flex-col justify-between`}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Monthly Traffic
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {usage?.monthName || 'Current cycle'} volume
              </p>
            </div>
            <Link
              to="/customer/report"
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
            >
              <span>Speed Report</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="h-44 -mx-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={usageChartData} layout="vertical" margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <XAxis
                  type="number"
                  domain={[0, (dataMax: number) => Math.max(0.1, Number(dataMax) * 1.15)]}
                  tick={{ fontSize: 11 }}
                  stroke="#94a3b8"
                  tickFormatter={(v) => (v === 0 ? '0' : v < 0.1 ? `${Number(v).toFixed(2)} GB` : `${Number(v).toFixed(1)} GB`)}
                />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} stroke="#94a3b8" width={75} />
                <Tooltip
                  contentStyle={{
                    background: '#141a24',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '12px',
                    color: '#f8fafc',
                    fontSize: '12px',
                    fontFamily: 'monospace',
                  }}
                  formatter={(value: any) => [`${Number(value).toFixed(2)} GB`, 'Data']}
                />
                <Bar dataKey="value" radius={[0, 6, 6, 0]} isAnimationActive animationDuration={400}>
                  {usageChartData.map((entry, index) => (
                    <Cell key={index} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between pt-4 border-t border-slate-200/70 dark:border-white/[0.06] gap-3 text-xs font-mono">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5 font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
                <span className="w-2 h-2 rounded-full bg-sky-500" />
                Down: {downVal.toFixed(2)} GB
              </span>
              <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Up: {upVal.toFixed(2)} GB
              </span>
            </div>
            <Link
              to="/customer/report"
              className="text-xs font-sans text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
            >
              Session Logs →
            </Link>
          </div>
        </section>

        <section className={`${STUDIO_CARD} p-5 flex flex-col justify-between`}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Recent Payments
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Latest verified receipts
              </p>
            </div>
            <Link
              to="/customer/payment-history"
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
            >
              <span>Full History</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex-1">
            {payments.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-center p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/70 dark:border-white/[0.06]">
                <FileText className="w-7 h-7 text-slate-300 dark:text-slate-600 mb-2" />
                <p className="text-slate-500 dark:text-slate-400 text-xs">No payment statements found.</p>
              </div>
            ) : (
              <div className="overflow-x-auto customer-portal-scrollbar rounded-2xl border border-slate-200/80 dark:border-white/[0.07]">
                <table className="w-full text-left text-xs font-mono min-w-[340px] whitespace-nowrap">
                  <thead className="bg-[#f4f7fb] dark:bg-[#0d121a] text-slate-500 dark:text-slate-400 text-[11px] border-b border-slate-200/80 dark:border-white/[0.07]">
                    <tr>
                      <th className="px-2.5 py-2.5 text-center w-8">#</th>
                      <SortableTableHeader label="Date" sortKey="paidAt" currentSort={paySort} onSort={handlePaySort} className="px-3 py-2.5" />
                      <SortableTableHeader label="Method" sortKey="gateway" currentSort={paySort} onSort={handlePaySort} className="px-3 py-2.5" />
                      <SortableTableHeader label="Amount" sortKey="amount" currentSort={paySort} onSort={handlePaySort} className="px-3 py-2.5" />
                      <SortableTableHeader label="Status" sortKey="status" currentSort={paySort} onSort={handlePaySort} align="right" className="px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                    {sortedPayments.slice(0, 4).map((p, idx) => (
                      <tr key={p.paymentId} className="hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors">
                        <td className="px-2.5 py-2.5 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300 font-sans">{formatDate(p.paidAt)}</td>
                        <td className="px-3 py-2.5 uppercase font-semibold text-slate-600 dark:text-slate-400">{p.gateway || 'CASH'}</td>
                        <td className="px-3 py-2.5 font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          ৳{Number(p.amount ?? 0).toFixed(0)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-sans">
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                            {p.status || 'Paid'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between text-xs mt-4">
            <span className="text-slate-400">Need to settle monthly dues?</span>
            <Link
              to="/customer/pay-bill"
              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Pay Online →
            </Link>
          </div>
        </section>
      </div>

      {/* ────────────────── 4. SUPPORT TICKETS ────────────────── */}
      <section className={`${STUDIO_CARD} p-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Ticket className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Support Desk
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Recent technical inquiries &amp; NOC escalations
            </p>
          </div>
          <Link
            to="/customer/ticket"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-9 px-4 bg-[#f4f7fb] hover:bg-slate-200/70 dark:bg-[#1a2230] dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
          >
            <span>+ Open Ticket</span>
          </Link>
        </div>

        {tickets.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/70 dark:border-white/[0.06] text-center text-slate-500 dark:text-slate-400 text-xs">
            No active technical tickets logged.
          </div>
        ) : (
          <div className="overflow-x-auto customer-portal-scrollbar rounded-2xl border border-slate-200/80 dark:border-white/[0.07]">
            <table className="w-full text-left text-xs font-mono min-w-[420px] whitespace-nowrap">
              <thead className="bg-[#f4f7fb] dark:bg-[#0d121a] text-slate-500 dark:text-slate-400 text-[11px] border-b border-slate-200/80 dark:border-white/[0.07]">
                <tr>
                  <th className="px-2.5 py-2.5 text-center w-8">#</th>
                  <SortableTableHeader label="Ticket #" sortKey="ticket_number" currentSort={ticketSort} onSort={handleTicketSort} className="px-3.5 py-2.5" />
                  <SortableTableHeader label="Subject" sortKey="title" currentSort={ticketSort} onSort={handleTicketSort} className="px-3.5 py-2.5" />
                  <SortableTableHeader label="Created" sortKey="created_at" currentSort={ticketSort} onSort={handleTicketSort} className="px-3.5 py-2.5" />
                  <SortableTableHeader label="Desk" sortKey="assigned_to" currentSort={ticketSort} onSort={handleTicketSort} className="px-3.5 py-2.5" />
                  <SortableTableHeader label="Status" sortKey="status" currentSort={ticketSort} onSort={handleTicketSort} align="right" className="px-3.5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                {sortedTickets.map((t, idx) => (
                  <tr key={t.ticket_id} className="hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors">
                    <td className="px-2.5 py-2.5 text-center text-slate-400">{idx + 1}</td>
                    <td className="px-3.5 py-2.5 font-semibold text-emerald-600 dark:text-emerald-400">{t.ticket_number}</td>
                    <td className="px-3.5 py-2.5 font-sans font-medium text-slate-800 dark:text-slate-200">{t.title}</td>
                    <td className="px-3.5 py-2.5 text-slate-500 font-sans">{formatDate(t.created_at)}</td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-400 font-sans">{t.assigned_to || 'NOC Team'}</td>
                    <td className="px-3.5 py-2.5 text-right font-sans">
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#f4f7fb] text-slate-700 dark:bg-[#1a2230] dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
                        {t.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CustomerProfileModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
      />
    </div>
  );
}
