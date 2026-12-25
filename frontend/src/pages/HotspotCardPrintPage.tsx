import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer, Receipt, Grid3x3, Wifi } from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import QrCodeSvg from '@/components/common/QrCodeSvg';
import { useToastContext } from '@/contexts/ToastContext';
import {
  hotspotService,
  HotspotVoucher,
  HotspotBatch,
  HotspotRouter,
} from '@/services/hotspot.service';

function formatValidity(days: number, hours: number): string {
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} Day${days > 1 ? 's' : ''}`);
  if (hours > 0) parts.push(`${hours} Hour${hours > 1 ? 's' : ''}`);
  return parts.join(' ') || '1 Day';
}

export default function HotspotCardPrintPage() {
  const toast = useToastContext();
  const [searchParams] = useSearchParams();

  const [vouchers, setVouchers] = useState<HotspotVoucher[]>([]);
  const [batches, setBatches] = useState<HotspotBatch[]>([]);
  const [routers, setRouters] = useState<HotspotRouter[]>([]);
  const [branding, setBranding] = useState({
    tenantName: 'Wi-Fi Hotspot',
    supportPhone: '',
    logoUrl: '/logo-icon.svg',
    portalBaseUrl: '',
  });
  const [loading, setLoading] = useState<boolean>(true);

  const [batchCode, setBatchCode] = useState<string>(() => searchParams.get('batch') || '');
  const [deviceId, setDeviceId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('UNUSED');
  const [printMode, setPrintMode] = useState<'a4' | 'thermal'>('a4');
  const [wifiSsid, setWifiSsid] = useState<string>('');

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await hotspotService.listVouchers({
        batchCode,
        deviceId,
        status: statusFilter,
        limit: 200,
      });
      setVouchers(res.vouchers || []);
      setBatches(res.batches || []);
      setRouters(res.routers || []);
      if (res.branding) {
        setBranding(res.branding);
      }
      if (!batchCode && res.batches?.length > 0) {
        setBatchCode(res.batches[0].batch_code);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load printable cards');
    } finally {
      setLoading(false);
    }
  }, [batchCode, deviceId, statusFilter, toast]);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  const buildCardQrValue = (v: HotspotVoucher): string => {
    const base = branding.portalBaseUrl || `${window.location.origin}/hotspot-portal/1`;
    const did = v.deviceId || '1';
    return `${base}/${did}?auto_code=${encodeURIComponent(v.voucherCode)}`;
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <div className="print:hidden space-y-6">
        <PageHeader
          icon={<Printer className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
          title="Hotspot Card Print"
          subtitle="Print QR-enabled A4 voucher sheets or 58mm/80mm Thermal POS receipts"
          badge={`${vouchers.length} Cards`}
          actions={
            <button
              type="button"
              onClick={() => window.print()}
              disabled={vouchers.length === 0}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>Print {vouchers.length} Cards</span>
            </button>
          }
        />

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Batch
            </label>
            <select
              value={batchCode}
              onChange={(e) => setBatchCode(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            >
              <option value="">All Batches</option>
              {batches.map((b) => (
                <option key={b.batch_code} value={b.batch_code}>
                  {b.batch_code} ({b.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Router
            </label>
            <select
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            >
              <option value="">All Routers</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Card Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            >
              <option value="UNUSED">Unused Only</option>
              <option value="">All Status</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Wi-Fi SSID Label
            </label>
            <input
              type="text"
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
              placeholder={branding.tenantName}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Print Layout
            </label>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setPrintMode('a4')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold ${
                  printMode === 'a4'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                A4 Grid
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('thermal')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold ${
                  printMode === 'thermal'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                POS Roll
              </button>
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
        </div>
      ) : vouchers.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center text-sm text-slate-500">
          No printable vouchers found for this batch/status.
        </div>
      ) : printMode === 'a4' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 print:grid-cols-3 print:gap-2 bg-white p-4 rounded-2xl border border-slate-200 print:border-none print:p-0">
          {vouchers.map((v) => (
            <div
              key={v.id}
              className="border-2 border-dashed border-slate-300 rounded-xl p-3 bg-white text-slate-900 flex items-center justify-between gap-2.5 break-inside-avoid"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="text-[11px] font-bold truncate">
                    {wifiSsid || branding.tenantName}
                  </span>
                </div>
                <div className="bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-slate-500 font-semibold">
                    Voucher Code (No Password)
                  </div>
                  <div className="font-mono text-base font-extrabold tracking-widest text-blue-700">
                    {v.voucherCode}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] font-semibold text-slate-700 pt-0.5">
                  <span>{v.packageName}</span>
                  <span className="font-mono text-emerald-700">৳{v.price}</span>
                </div>
                <div className="text-[9px] text-slate-500 flex items-center justify-between">
                  <span>{formatValidity(v.validityDays, v.validityHours)}</span>
                  <span>{branding.supportPhone || v.batchCode}</span>
                </div>
              </div>
              <QrCodeSvg value={buildCardQrValue(v)} size={66} className="shrink-0" />
            </div>
          ))}
        </div>
      ) : (
        <div className="max-w-[320px] mx-auto space-y-4 print:max-w-full bg-white p-3 rounded-2xl border border-slate-200 print:border-none print:p-0">
          {vouchers.map((v) => (
            <div
              key={v.id}
              className="border-b-2 border-dashed border-slate-400 pb-3 text-center text-slate-900 space-y-1.5 break-inside-avoid"
            >
              <p className="text-xs font-extrabold uppercase">{wifiSsid || branding.tenantName}</p>
              <p className="text-[10px] text-slate-600">
                {v.packageName} · {formatValidity(v.validityDays, v.validityHours)} · ৳{v.price}
              </p>
              <div className="border border-slate-900 rounded py-1.5 px-2 font-mono text-lg font-black tracking-widest">
                {v.voucherCode}
              </div>
              <div className="flex justify-center py-1">
                <QrCodeSvg value={buildCardQrValue(v)} size={88} />
              </div>
              <p className="text-[10px] text-slate-600">Scan QR or enter code · No password</p>
              {branding.supportPhone && (
                <p className="text-[10px] font-semibold">Support: {branding.supportPhone}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
