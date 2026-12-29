import { useState, useEffect, useMemo, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Ticket,
  Plus,
  Router,
  Package,
  Printer,
  Download,
  Globe,
  RefreshCw,
  CheckCircle2,
  Wallet,
  X,
  ExternalLink,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { useToastContext } from '@/contexts/ToastContext';
import {
  hotspotService,
  HotspotBatch,
  HotspotPackage,
  HotspotRouter,
} from '@/services/hotspot.service';

export default function HotspotCardGeneratorPage() {
  const toast = useToastContext();
  const navigate = useNavigate();

  const [loading, setLoading] = useState<boolean>(true);
  const [routers, setRouters] = useState<HotspotRouter[]>([]);
  const [packages, setPackages] = useState<HotspotPackage[]>([]);
  const [batches, setBatches] = useState<HotspotBatch[]>([]);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [isReseller, setIsReseller] = useState<boolean>(false);
  const [portalBaseUrl, setPortalBaseUrl] = useState<string>('');

  // Form fields
  const [deviceId, setDeviceId] = useState<string>('');
  const [packageId, setPackageId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(20);
  const [prefix, setPrefix] = useState<string>('HS');
  const [codeLength, setCodeLength] = useState<number>(6);
  const [customPrice, setCustomPrice] = useState<string>('');
  const [customDays, setCustomDays] = useState<string>('');
  const [customHours, setCustomHours] = useState<string>('');
  const [customDataMb, setCustomDataMb] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [lastBatchCode, setLastBatchCode] = useState<string>('');

  // Captive portal & import modals
  const [portalModalOpen, setPortalModalOpen] = useState<boolean>(false);
  const [portalRouterId, setPortalRouterId] = useState<string>('');
  const [portalLoading, setPortalLoading] = useState<boolean>(false);
  const [portalResult, setPortalResult] = useState<{
    portalUrl: string;
    loginHtml: string;
    message: string;
    pushedLoginHtml?: boolean;
  } | null>(null);
  const [importingRouter, setImportingRouter] = useState<boolean>(false);

  const loadMetadata = async () => {
    setLoading(true);
    try {
      const res = await hotspotService.listVouchers({ limit: 20, configuredOnly: true });
      const loadedRouters = res.routers || [];
      setRouters(loadedRouters);
      setPackages(res.packages || []);
      setBatches(res.batches || []);
      setWalletBalance(res.walletBalance ?? null);
      setIsReseller(Boolean(res.isReseller));
      setPortalBaseUrl(res.branding?.portalBaseUrl || '');

      if (loadedRouters.length > 0) {
        const stillValid = loadedRouters.some((r) => r.id === deviceId);
        if (!deviceId || !stillValid) {
          setDeviceId(loadedRouters[0].id);
          setPortalRouterId(loadedRouters[0].id);
        }
      } else {
        setDeviceId('');
        setPortalRouterId('');
      }
      if (!packageId && res.packages?.length > 0) {
        setPackageId(res.packages[0].id);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Hotspot settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMetadata();
  }, []);

  const filteredPackages = useMemo(() => {
    if (!deviceId) return packages;
    return packages.filter((p) => !p.deviceId || p.deviceId === '0' || p.deviceId === deviceId);
  }, [packages, deviceId]);

  const selectedPkg = useMemo(
    () => filteredPackages.find((p) => p.id === packageId) || filteredPackages[0] || null,
    [filteredPackages, packageId]
  );

  useEffect(() => {
    if (selectedPkg && selectedPkg.id !== packageId) {
      setPackageId(selectedPkg.id);
    }
  }, [selectedPkg, packageId]);

  const effectiveUnitPrice = useMemo(() => {
    if (!isReseller && customPrice !== '' && !Number.isNaN(Number(customPrice))) {
      return Math.max(0, Number(customPrice));
    }
    return selectedPkg?.price ?? 0;
  }, [isReseller, customPrice, selectedPkg]);

  const totalCost = roundMoney(effectiveUnitPrice * Math.max(1, quantity));

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!deviceId || !packageId) {
      toast.error('Please select a MikroTik router and Hotspot package');
      return;
    }
    setGenerating(true);
    try {
      const payload: Parameters<typeof hotspotService.generateBatch>[0] = {
        deviceId,
        packageId,
        quantity,
        prefix,
        codeLength,
        notes: notes.trim() || undefined,
      };
      if (!isReseller) {
        if (customPrice !== '') payload.price = Number(customPrice);
        if (customDays !== '') payload.validityDays = Number(customDays);
        if (customHours !== '') payload.validityHours = Number(customHours);
        if (customDataMb !== '') payload.dataLimitMb = Number(customDataMb);
      }
      const res = await hotspotService.generateBatch(payload);
      toast.success(res.message || 'Hotspot voucher batch generated');
      setLastBatchCode(res.batchCode || '');
      if (typeof res.walletBalanceAfter === 'number') {
        setWalletBalance(res.walletBalanceAfter);
      }
      await loadMetadata();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to generate voucher batch');
    } finally {
      setGenerating(false);
    }
  };

  const handleSetupPortal = async () => {
    if (!portalRouterId) {
      toast.error('Please select a router');
      return;
    }
    setPortalLoading(true);
    setPortalResult(null);
    try {
      const res = await hotspotService.setupCaptivePortal(portalRouterId);
      setPortalResult({
        portalUrl: res.portalUrl,
        loginHtml: res.loginHtml,
        message: res.message,
        pushedLoginHtml: res.pushedLoginHtml,
      });
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Captive Portal setup failed');
    } finally {
      setPortalLoading(false);
    }
  };

  const handleDownloadLoginHtml = (htmlContent: string) => {
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'login.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportRouterUsers = async () => {
    if (!deviceId) {
      toast.error('Select a router first');
      return;
    }
    setImportingRouter(true);
    try {
      const res = await hotspotService.importFromRouter(deviceId);
      toast.success(res.message || 'Imported Hotspot users from router');
      if (res.batchCode) setLastBatchCode(res.batchCode);
      await loadMetadata();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to import from router');
    } finally {
      setImportingRouter(false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Ticket className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Hotspot Card Generator"
        subtitle="Generate and manage Wi-Fi Hotspot voucher batches"
        badge={
          isReseller && walletBalance !== null
            ? `Wallet: ৳${walletBalance.toLocaleString('en-BD')}`
            : 'Single-Code Vouchers'
        }
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            {!isReseller && (
              <>
                <button
                  type="button"
                  onClick={() => void handleImportRouterUsers()}
                  disabled={importingRouter || !deviceId}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${importingRouter ? 'animate-spin' : ''}`} />
                  <span>Import from Router</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPortalRouterId(deviceId || routers[0]?.id || '');
                    setPortalModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
                >
                  <Globe className="w-4 h-4" />
                  <span>Captive Portal Setup</span>
                </button>
              </>
            )}
          </div>
        }
      />

      {lastBatchCode && (
        <div className="bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                Batch {lastBatchCode} is ready!
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                Passwordless single-code cards can now be printed or searched.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate(`/dashboard/hotspot/card-print?batch=${encodeURIComponent(lastBatchCode)}`)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm"
            >
              <Printer className="w-4 h-4" />
              <span>Print This Batch</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(`/dashboard/hotspot/card-search?batch=${encodeURIComponent(lastBatchCode)}`)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold"
            >
              View Cards
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Form Card */}
          <form
            onSubmit={(e) => void handleGenerate(e)}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Create New Voucher Batch
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Single-code Wi-Fi vouchers with First-Login validity countdown
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  MikroTik Router
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Router className="w-4 h-4" />
                  </span>
                  <select
                    value={deviceId}
                    onChange={(e) => setDeviceId(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    required
                  >
                    <option value="">Select router...</option>
                    {routers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} {r.ip ? `(${r.ip})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                {routers.length === 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                    No Hotspot-configured router found.{' '}
                    <button
                      type="button"
                      onClick={() => navigate('/dashboard/hotspot/setup')}
                      className="underline font-semibold hover:text-amber-700 dark:hover:text-amber-300 cursor-pointer"
                    >
                      Configure Hotspot first
                    </button>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hotspot Package Plan
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Package className="w-4 h-4" />
                  </span>
                  <select
                    value={packageId}
                    onChange={(e) => setPackageId(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    required
                  >
                    <option value="">Select package...</option>
                    {filteredPackages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — ৳{p.price} ({p.downloadMbps}M)
                      </option>
                    ))}
                  </select>
                </div>
                {filteredPackages.length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">
                    No Hotspot packages found. Add one in Network → Package Plans (protocol: Hotspot).
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Number of Cards (1 – 200)
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.min(200, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Code Prefix
                  </label>
                  <input
                    type="text"
                    maxLength={5}
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                    placeholder="HS"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Code Length
                  </label>
                  <select
                    value={codeLength}
                    onChange={(e) => setCodeLength(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  >
                    <option value={5}>5 Chars</option>
                    <option value={6}>6 Chars</option>
                    <option value={8}>8 Chars</option>
                  </select>
                </div>
              </div>
            </div>

            {!isReseller && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Card Price (৳)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder={selectedPkg ? String(selectedPkg.price) : '20'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Validity Days
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                    placeholder={selectedPkg ? String(selectedPkg.validityDays) : '1'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Extra Hours
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={customHours}
                    onChange={(e) => setCustomHours(e.target.value)}
                    placeholder={selectedPkg ? String(selectedPkg.validityHours) : '0'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Data Cap (MB)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={customDataMb}
                    onChange={(e) => setCustomDataMb(e.target.value)}
                    placeholder={
                      selectedPkg?.dataVolumeType === 'gb' && selectedPkg.dataVolumeGb
                        ? String(selectedPkg.dataVolumeGb * 1024)
                        : '0 = Unlimited'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Batch Note (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Shop #4 Tea Stall Batch"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
              />
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="submit"
                disabled={generating || !deviceId || !packageId}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Ticket className="w-4 h-4" />
                <span>
                  {generating
                    ? 'Generating...'
                    : isReseller
                    ? `Generate (৳${totalCost.toLocaleString('en-BD')} Wallet)`
                    : `Generate ${quantity} Cards`}
                </span>
              </button>
            </div>
          </form>

          {/* Right Summary & Recent Batches */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Batch Cost &amp; Portal Preview
                </h2>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Sample Code</span>
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                    {prefix}7K92M4
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Login Mode</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Single Code (No Password)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Unit Value</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    ৳{effectiveUnitPrice.toLocaleString('en-BD')}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {isReseller ? 'Total Wallet Charge' : 'Total Retail Value'}
                  </span>
                  <span className="font-mono text-lg font-extrabold text-blue-600 dark:text-blue-400">
                    ৳{totalCost.toLocaleString('en-BD')}
                  </span>
                </div>
              </div>

              {portalBaseUrl && deviceId && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                    Live Customer Popup URL for Selected Router:
                  </span>
                  <a
                    href={`${portalBaseUrl}/${deviceId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline break-all"
                  >
                    <span>{`${portalBaseUrl}/${deviceId}`}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Recent Card Batches
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/dashboard/hotspot/card-search')}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  All Cards
                </button>
              </div>

              {batches.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                  No voucher batches created yet.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {batches.slice(0, 8).map((b) => (
                    <div
                      key={b.batch_code}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-slate-900 dark:text-slate-100 truncate">
                          {b.batch_code}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {b.package_name} · {b.count} cards
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/dashboard/hotspot/card-print?batch=${encodeURIComponent(b.batch_code)}`)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Captive Portal Setup Modal */}
      {portalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-600" />
                  1-Click Hotspot Captive Portal Setup
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configures Walled-Garden, PAP/CHAP passwordless login &amp; generates login.html
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPortalModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Target MikroTik Router
              </label>
              <select
                value={portalRouterId}
                onChange={(e) => setPortalRouterId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
              >
                {routers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} {r.ip ? `(${r.ip})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {portalResult && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 text-xs">
                <p className="font-semibold text-slate-800 dark:text-slate-200">{portalResult.message}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadLoginHtml(portalResult.loginHtml)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download login.html</span>
                  </button>
                  <a
                    href={portalResult.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Preview Portal</span>
                  </a>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPortalModalOpen(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void handleSetupPortal()}
                disabled={portalLoading || !portalRouterId}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm disabled:opacity-50"
              >
                <Globe className="w-4 h-4" />
                <span>{portalLoading ? 'Configuring...' : 'Push Walled-Garden & Generate'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}
