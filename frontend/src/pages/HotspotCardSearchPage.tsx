import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  Printer,
  Copy,
  Power,
  Trash2,
  Download,
  Ticket,
  CheckCircle2,
  Clock,
  Ban,
  Plus,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import MetricCard from '@/components/common/MetricCard';
import { showDeleteConfirm } from '@/lib/swal';
import { useToastContext } from '@/contexts/ToastContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { exportAoaToCsv } from '@/lib/excel';
import {
  hotspotService,
  HotspotVoucher,
  HotspotRouter,
  HotspotPackage,
  HotspotBatch,
} from '@/services/hotspot.service';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatValidityText(days: number, hours: number): string {
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  return parts.join(' ') || '1d';
}

function getStatusBadge(status: HotspotVoucher['status']) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600 shadow-sm">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        ACTIVE
      </span>
    );
  }
  if (status === 'UNUSED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-gradient-to-r from-blue-100 to-indigo-100 text-blue-800 border-blue-400 dark:from-blue-900/40 dark:to-indigo-900/40 dark:text-blue-300 dark:border-blue-600 shadow-sm">
        UNUSED
      </span>
    );
  }
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-gradient-to-r from-amber-100 to-orange-100 text-amber-800 border-amber-400 dark:from-amber-900/40 dark:to-orange-900/40 dark:text-amber-300 dark:border-amber-600 shadow-sm">
        EXPIRED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-gradient-to-r from-rose-100 to-red-100 text-rose-800 border-rose-400 dark:from-rose-900/40 dark:to-red-900/40 dark:text-rose-300 dark:border-rose-600 shadow-sm">
      DISABLED
    </span>
  );
}

export default function HotspotCardSearchPage() {
  const toast = useToastContext();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [vouchers, setVouchers] = useState<HotspotVoucher[]>([]);
  const [summary, setSummary] = useState({ total: 0, unused: 0, active: 0, expired: 0, disabled: 0, soldRevenue: 0 });
  const [routers, setRouters] = useState<HotspotRouter[]>([]);
  const [packages, setPackages] = useState<HotspotPackage[]>([]);
  const [batches, setBatches] = useState<HotspotBatch[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [searchInput, setSearchInput] = useState<string>('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [deviceFilter, setDeviceFilter] = useState<string>('');
  const [packageFilter, setPackageFilter] = useState<string>('');
  const [batchFilter, setBatchFilter] = useState<string>(() => searchParams.get('batch') || '');

  const fetchCards = useCallback(
    async (withSync = false) => {
      if (withSync) setSyncing(true);
      else setLoading(true);
      try {
        const res = await hotspotService.listVouchers({
          search: debouncedSearch,
          status: statusFilter,
          deviceId: deviceFilter,
          packageId: packageFilter,
          batchCode: batchFilter,
          limit: 300,
          sync: withSync,
        });
        setVouchers(res.vouchers || []);
        setSummary(res.summary || { total: 0, unused: 0, active: 0, expired: 0, disabled: 0, soldRevenue: 0 });
        setRouters(res.routers || []);
        setPackages(res.packages || []);
        setBatches(res.batches || []);
        if (withSync) {
          toast.success('Synced live Hotspot usage & expiry from routers');
        }
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Failed to load Hotspot cards');
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [debouncedSearch, statusFilter, deviceFilter, packageFilter, batchFilter, toast]
  );

  useEffect(() => {
    void fetchCards(false);
  }, [fetchCards]);

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code).catch(() => {});
    toast.success(`Copied code: ${code}`);
  };

  const handleToggle = async (v: HotspotVoucher) => {
    try {
      const res = await hotspotService.toggleVoucher(v.id);
      toast.success(res.message || 'Status updated');
      await fetchCards(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to toggle card');
    }
  };

  const handleDelete = async (v: HotspotVoucher) => {
    const confirm = await showDeleteConfirm(
      v.voucherCode,
      'This removes the card from software and MikroTik router.'
    );
    if (!confirm.isConfirmed) return;

    try {
      await hotspotService.deleteVoucher(v.id);
      toast.success('Voucher deleted');
      await fetchCards(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete card');
    }
  };

  const handleExportCsv = () => {
    if (vouchers.length === 0) {
      toast.error('No vouchers to export');
      return;
    }
    const headers = ['Code', 'Batch', 'Router', 'Package', 'Price', 'Validity', 'Status', 'Phone', 'MAC', 'Data Used', 'Expires At'];
    const rows = vouchers.map((v) => [
      v.voucherCode,
      v.batchCode,
      v.routerName,
      v.packageName,
      v.price,
      formatValidityText(v.validityDays, v.validityHours),
      v.status,
      v.customerPhone || '—',
      v.macAddress || '—',
      formatBytes(v.downloadBytes + v.uploadBytes),
      v.expiresAt || 'First-login',
    ]);
    exportAoaToCsv(headers, rows, `hotspot-cards-${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success('Exported Hotspot cards CSV');
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Search className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Hotspot Card Search"
        subtitle="Search vouchers, inspect usage, and manage Hotspot card status"
        badge={`${summary.total.toLocaleString('en-BD')} Cards`}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => void fetchCards(true)}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Router'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard/hotspot/card-generator')}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Generate Cards</span>
            </button>
          </div>
        }
      />

      {/* 4 Unified KPI MetricCards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          title="Total Cards"
          value={summary.total.toLocaleString('en-BD')}
          subtext={`${summary.unused.toLocaleString('en-BD')} unused vouchers ready`}
          icon={<Ticket className="w-4 h-4" />}
          variant="blue"
        />
        <MetricCard
          title="Active In Use"
          value={summary.active.toLocaleString('en-BD')}
          subtext="Currently activated on devices"
          icon={<CheckCircle2 className="w-4 h-4" />}
          variant="emerald"
        />
        <MetricCard
          title="Expired / Disabled"
          value={`${summary.expired} / ${summary.disabled}`}
          subtext="Expired validity vs manually disabled"
          icon={<Clock className="w-4 h-4" />}
          variant="amber"
        />
        <MetricCard
          title="Activated Sales"
          value={`৳${summary.soldRevenue.toLocaleString('en-BD')}`}
          subtext="Cumulative activated voucher value"
          icon={<Ban className="w-4 h-4" />}
          variant="indigo"
        />
      </div>

      {/* Filters + Results Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search code, phone number, batch or MAC..."
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          >
            <option value="">All Status</option>
            <option value="UNUSED">Unused</option>
            <option value="ACTIVE">Active</option>
            <option value="EXPIRED">Expired</option>
            <option value="DISABLED">Disabled</option>
          </select>

          <select
            value={deviceFilter}
            onChange={(e) => setDeviceFilter(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          >
            <option value="">All Routers</option>
            {routers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          >
            <option value="">All Batches</option>
            {batches.map((b) => (
              <option key={b.batch_code} value={b.batch_code}>
                {b.batch_code} ({b.count})
              </option>
            ))}
          </select>
        </div>

        {packages.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-500">Package:</span>
            <button
              type="button"
              onClick={() => setPackageFilter('')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                packageFilter === ''
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              All
            </button>
            {packages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPackageFilter(p.id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                  packageFilter === p.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {p.name} (৳{p.price})
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="py-14 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          </div>
        ) : vouchers.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No Hotspot cards found matching your filters.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {vouchers.map((v) => (
                <div
                  key={`m-${v.id}`}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3.5 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => handleCopy(v.voucherCode)}
                        className="font-mono text-base font-extrabold text-blue-600 dark:text-blue-400 flex items-center gap-1.5"
                      >
                        <span>{v.voucherCode}</span>
                        <Copy className="w-3.5 h-3.5 opacity-70" />
                      </button>
                      <p className="text-[11px] text-slate-500">{v.batchCode} · {v.routerName}</p>
                    </div>
                    {getStatusBadge(v.status)}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    <div>
                      <span className="text-slate-400">Package:</span>{' '}
                      <strong className="text-slate-800 dark:text-slate-200">{v.packageName}</strong>
                    </div>
                    <div className="text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                      ৳{v.price} · {formatValidityText(v.validityDays, v.validityHours)}
                    </div>
                    <div>
                      <span className="text-slate-400">Used:</span>{' '}
                      <span className="font-mono">{formatBytes(v.downloadBytes + v.uploadBytes)}</span>
                    </div>
                    <div className="text-right text-slate-500">
                      {v.expiresAt ? new Date(v.expiresAt).toLocaleDateString() : 'Starts 1st Login'}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/dashboard/hotspot/card-print?batch=${encodeURIComponent(v.batchCode)}`)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggle(v)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                    >
                      {v.status === 'DISABLED' ? 'Enable' : 'Disable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(v)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-semibold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-3 px-3">Code / Phone</th>
                    <th className="py-3 px-3">Batch &amp; Router</th>
                    <th className="py-3 px-3">Package &amp; Price</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Data Used</th>
                    <th className="py-3 px-3">Expiry</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vouchers.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => handleCopy(v.voucherCode)}
                          className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1.5"
                        >
                          <span>{v.voucherCode}</span>
                          <Copy className="w-3 h-3 opacity-60" />
                        </button>
                        {v.macAddress && (
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">{v.macAddress}</div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {v.batchCode}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {v.routerName} · {v.creatorName}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{v.packageName}</div>
                        <div className="text-xs font-mono text-blue-600 dark:text-blue-400">
                          ৳{v.price} · {formatValidityText(v.validityDays, v.validityHours)}
                        </div>
                      </td>
                      <td className="py-3 px-3">{getStatusBadge(v.status)}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {formatBytes(v.downloadBytes + v.uploadBytes)}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400">
                        {v.expiresAt ? new Date(v.expiresAt).toLocaleString() : 'Starts on 1st login'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/dashboard/hotspot/card-print?batch=${encodeURIComponent(v.batchCode)}`)
                            }
                            title="Print Batch"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggle(v)}
                            title={v.status === 'DISABLED' ? 'Enable' : 'Disable'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(v)}
                            title="Delete"
                            className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
