import { useState, useEffect, useCallback, useMemo, FormEvent } from 'react';
import {
  Sliders,
  Router,
  Network,
  Package,
  Globe,
  RefreshCw,
  CheckCircle2,
  Plus,
  Edit3,
  Trash2,
  Download,
  ExternalLink,
  Server,
  Upload,
  AlertTriangle,
  ChevronDown,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import MetricCard from '@/components/common/MetricCard';
import { ModernCheckbox } from '@/components/common/ModernCheckbox';
import { showDeleteConfirm } from '@/lib/swal';
import { useToastContext } from '@/contexts/ToastContext';
import { networkPackagesService } from '@/services/network-packages.service';
import {
  hotspotService,
  HotspotRouter,
  HotspotRouterSetupResponse,
  HotspotSetupPackageItem,
} from '@/services/hotspot.service';

function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    val = (val * 256) + n;
  }
  return val;
}

function intToIpv4(num: number): string {
  const n = num >>> 0;
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function parseSubnetPreview(cidrInput: string, customRange?: string) {
  const raw = cidrInput.trim();
  if (!raw) return null;
  const normalized = raw.includes('/') ? raw : `${raw}/24`;
  const [ipPart, pfxStr] = normalized.split('/');
  const ipNum = ipv4ToInt(ipPart);
  const pfx = Number(pfxStr);
  if (ipNum === null || !Number.isInteger(pfx) || pfx < 16 || pfx > 29) return null;

  const mask = (0xffffffff << (32 - pfx)) >>> 0;
  const netNum = (ipNum & mask) >>> 0;
  const bcastNum = (netNum | (~mask >>> 0)) >>> 0;
  const gwNum = ipNum === netNum || ipNum === bcastNum ? netNum + 1 : ipNum;
  const rangeStart = gwNum === netNum + 1 ? netNum + 2 : netNum + 1;
  const rangeEnd = bcastNum - 1;
  const networkCidr = `${intToIpv4(netNum)}/${pfx}`;
  const defaultRange = `${intToIpv4(rangeStart)}-${intToIpv4(rangeEnd)}`;
  const activeRange = customRange && customRange.trim() ? customRange.trim() : defaultRange;

  const bounds: Array<[number, number]> = [[netNum, bcastNum]];
  for (const seg of activeRange.split(',')) {
    const s = seg.trim();
    if (!s) continue;
    if (s.includes('-')) {
      const [a, b] = s.split('-', 2);
      const aN = ipv4ToInt(a);
      const bN = ipv4ToInt(b);
      if (aN !== null && bN !== null) bounds.push([Math.min(aN, bN), Math.max(aN, bN)]);
    } else {
      const single = ipv4ToInt(s);
      if (single !== null) bounds.push([single, single]);
    }
  }

  return {
    gatewayIp: intToIpv4(gwNum),
    networkCidr,
    poolRange: activeRange,
    bounds,
  };
}

interface PrebuiltHotspotPackage {
  key: string;
  name: string;
  price: number;
  downloadMbps: number;
  uploadMbps: number;
  validityDays: number;
  validityHours: number;
  dataVolumeType: 'unlimited';
  sharedUsers: number;
  color: string;
}

const PREBUILT_HOTSPOT_PACKAGES: PrebuiltHotspotPackage[] = [
  {
    key: '4h-express',
    name: '4 Hours Express',
    price: 10,
    downloadMbps: 5,
    uploadMbps: 5,
    validityDays: 0,
    validityHours: 4,
    dataVolumeType: 'unlimited',
    sharedUsers: 1,
    color: '#2563EB',
  },
  {
    key: '1d-daily',
    name: '1 Day Daily',
    price: 20,
    downloadMbps: 8,
    uploadMbps: 8,
    validityDays: 1,
    validityHours: 0,
    dataVolumeType: 'unlimited',
    sharedUsers: 1,
    color: '#059669',
  },
  {
    key: '7d-weekly',
    name: '7 Days Weekly',
    price: 50,
    downloadMbps: 10,
    uploadMbps: 10,
    validityDays: 7,
    validityHours: 0,
    dataVolumeType: 'unlimited',
    sharedUsers: 1,
    color: '#7C3AED',
  },
  {
    key: '15d-standard',
    name: '15 Days Standard',
    price: 100,
    downloadMbps: 12,
    uploadMbps: 12,
    validityDays: 15,
    validityHours: 0,
    dataVolumeType: 'unlimited',
    sharedUsers: 1,
    color: '#0891B2',
  },
  {
    key: '30d-monthly',
    name: '30 Days Monthly',
    price: 150,
    downloadMbps: 15,
    uploadMbps: 15,
    validityDays: 30,
    validityHours: 0,
    dataVolumeType: 'unlimited',
    sharedUsers: 1,
    color: '#EA580C',
  },
];

export default function HotspotSetupPage() {
  const toast = useToastContext();

  const [routers, setRouters] = useState<HotspotRouter[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [setupData, setSetupData] = useState<HotspotRouterSetupResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'network' | 'packages'>('network');

  // Network & Server Setup form state
  const [interfaceName, setInterfaceName] = useState<string>('');
  const [gatewayCidr, setGatewayCidr] = useState<string>('10.55.0.1/22');
  const [poolName, setPoolName] = useState<string>('mugdho-hs-pool');
  const [poolRange, setPoolRange] = useState<string>('');
  const [serverName, setServerName] = useState<string>('mugdho-hotspot');
  const [profileName, setProfileName] = useState<string>('mugdho-hs-prof');
  const [dnsName, setDnsName] = useState<string>('wifi.mugdho.net');
  const [dnsServers, setDnsServers] = useState<string>('8.8.8.8,1.1.1.1');
  const [addressesPerMac, setAddressesPerMac] = useState<number>(1);
  const [idleTimeout, setIdleTimeout] = useState<string>('5m');
  const keepaliveTimeout = '2m';
  const [cookieLifetime, setCookieLifetime] = useState<string>('3d');
  const [showAdvancedNet, setShowAdvancedNet] = useState<boolean>(false);
  const [createDhcp, setCreateDhcp] = useState<boolean>(true);
  const [enableMasquerade, setEnableMasquerade] = useState<boolean>(true);
  const [setupPortal, setSetupPortal] = useState<boolean>(true);
  const [blockRouterSharing, setBlockRouterSharing] = useState<boolean>(true);
  const [applyingSetup, setApplyingSetup] = useState<boolean>(false);
  const [applySteps, setApplySteps] = useState<string[]>([]);
  const [latestPortal, setLatestPortal] = useState<{
    portalUrl: string;
    loginHtml: string;
    pushedLoginHtml?: boolean;
  } | null>(null);

  // Package create/edit state
  const [editingPkgId, setEditingPkgId] = useState<string>('');
  const [pkgName, setPkgName] = useState<string>('');
  const [pkgPrice, setPkgPrice] = useState<string>('20');
  const [pkgDlMbps, setPkgDlMbps] = useState<string>('10');
  const [pkgUlMbps, setPkgUlMbps] = useState<string>('10');
  const [pkgDays, setPkgDays] = useState<string>('1');
  const [pkgHours, setPkgHours] = useState<string>('0');
  const [pkgDataType, setPkgDataType] = useState<'unlimited' | 'gb'>('unlimited');
  const [pkgDataGb, setPkgDataGb] = useState<string>('2');
  const [pkgSharedUsers, setPkgSharedUsers] = useState<string>('1');
  const [pkgColor, setPkgColor] = useState<string>('#2563EB');
  const [savingPkg, setSavingPkg] = useState<boolean>(false);
  const [savingPrebuilt, setSavingPrebuilt] = useState<boolean>(false);
  const [pkgMode, setPkgMode] = useState<'prebuilt' | 'custom'>('prebuilt');
  const [prebuiltItems, setPrebuiltItems] = useState<PrebuiltHotspotPackage[]>(() =>
    PREBUILT_HOTSPOT_PACKAGES.map((p) => ({ ...p }))
  );
  const [selectedPrebuiltKeys, setSelectedPrebuiltKeys] = useState<string[]>(() =>
    PREBUILT_HOTSPOT_PACKAGES.map((p) => p.key)
  );
  const [syncingPkgId, setSyncingPkgId] = useState<string>('');
  const [syncingAllPkgs, setSyncingAllPkgs] = useState<boolean>(false);
  const [syncingPortal, setSyncingPortal] = useState<boolean>(false);

  const loadRouters = useCallback(async () => {
    try {
      const res = await hotspotService.listVouchers({ limit: 1 });
      const list = res.routers || [];
      setRouters(list);
      if (list.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(list[0].id);
      } else if (list.length === 0) {
        setLoading(false);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load routers');
      setLoading(false);
    }
  }, [selectedDeviceId, toast]);

  const loadSetupState = useCallback(
    async (devId: string, preserveSteps = false) => {
      if (!devId) return;
      if (!preserveSteps) {
        setApplySteps([]);
      }
      setLoading(true);
      try {
        const res = await hotspotService.getRouterSetup(devId);
        setSetupData(res);
        setLatestPortal({
          portalUrl: res.state.portalUrl,
          loginHtml: res.state.loginHtml,
        });
        const byName = new Map(
          (res.packages || []).map((p) => [p.name.trim().toLowerCase(), p])
        );
        setPrebuiltItems(
          PREBUILT_HOTSPOT_PACKAGES.map((tpl) => {
            const match = byName.get(tpl.name.trim().toLowerCase());
            if (!match) return { ...tpl };
            return {
              ...tpl,
              price: Number(match.price) || tpl.price,
              downloadMbps: Number(match.downloadMbps) || tpl.downloadMbps,
              uploadMbps: Number(match.uploadMbps) || tpl.uploadMbps,
              validityDays: Number(match.validityDays) || 0,
              validityHours: Number(match.validityHours) || 0,
            };
          })
        );
        const missingOrUnsyncedKeys = PREBUILT_HOTSPOT_PACKAGES
          .filter((p) => {
            const match = byName.get(p.name.trim().toLowerCase());
            return !match || !match.syncedOnRouter;
          })
          .map((p) => p.key);
        setSelectedPrebuiltKeys(missingOrUnsyncedKeys);

        // Pre-fill existing Hotspot server values if present on router, else apply non-conflicting defaults
        const existingHs = res.state.hotspotServers?.[0];
        if (existingHs) {
          setInterfaceName(existingHs.interface || '');
          setServerName(existingHs.name || 'mugdho-hotspot');
          setPoolName(existingHs.addressPool || 'mugdho-hs-pool');
          setProfileName(existingHs.profile || 'mugdho-hs-prof');
          setAddressesPerMac(Number(existingHs.addressesPerMac) || 1);
          setIdleTimeout(existingHs.idleTimeout || '5m');

          const matchedPool = res.state.pools?.find((p) => p.name === existingHs.addressPool);
          setPoolRange(matchedPool?.ranges || '');

          const matchedAddr = res.state.addresses?.find((a) => a.interface === existingHs.interface);
          if (matchedAddr?.address) {
            setGatewayCidr(matchedAddr.address);
          } else if (res.state.suggestedSubnet) {
            setGatewayCidr(res.state.suggestedSubnet.gatewayCidr);
          }

          const matchedProf = res.state.hotspotProfiles?.find((p) => p.name === existingHs.profile);
          setDnsName(matchedProf?.dnsName || '');
          setBlockRouterSharing(Boolean(res.state.blockRouterSharing));
        } else {
          setServerName('mugdho-hotspot');
          setProfileName('mugdho-hs-prof');
          setDnsName('wifi.mugdho.net');
          setAddressesPerMac(1);
          setIdleTimeout('5m');
          setPoolRange('');
          setBlockRouterSharing(true);
          if (res.state.suggestedSubnet) {
            setGatewayCidr(res.state.suggestedSubnet.gatewayCidr);
            setPoolName(res.state.suggestedSubnet.poolName);
          }
          if (res.state.interfaces?.length > 0) {
            const preferred =
              res.state.interfaces.find((i) => i.name.toLowerCase().includes('hotspot') || i.name.toLowerCase().includes('bridge')) ||
              res.state.interfaces.find((i) => i.running && !i.disabled) ||
              res.state.interfaces[0];
            setInterfaceName(preferred ? preferred.name : '');
          } else {
            setInterfaceName('');
          }
        }
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Failed to inspect router state');
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadRouters();
  }, [loadRouters]);

  useEffect(() => {
    if (selectedDeviceId) {
      void loadSetupState(selectedDeviceId, false);
    }
  }, [selectedDeviceId, loadSetupState]);

  const handleApplySetup = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId || !interfaceName) {
      toast.error('Please select a router and target interface');
      return;
    }
    setApplyingSetup(true);
    setApplySteps([]);
    try {
      const res = await hotspotService.applyRouterSetup(selectedDeviceId, {
        interfaceName,
        gatewayCidr,
        poolName,
        poolRange: poolRange.trim() || undefined,
        serverName,
        profileName,
        dnsName,
        dnsServers,
        addressesPerMac,
        idleTimeout,
        keepaliveTimeout,
        cookieLifetime,
        createDhcp,
        enableMasquerade,
        setupPortal,
        blockRouterSharing,
      });
      setApplySteps(res.steps || []);
      setLatestPortal({
        portalUrl: res.portalUrl,
        loginHtml: res.loginHtml,
        pushedLoginHtml: res.pushedLoginHtml,
      });
      if (res.success) {
        toast.success(res.message);
        await loadSetupState(selectedDeviceId, true);
      } else {
        toast.error(res.message);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to configure Hotspot');
    } finally {
      setApplyingSetup(false);
    }
  };

  const existingPkgByLowerName = useMemo(() => {
    const map = new Map<string, HotspotSetupPackageItem>();
    for (const p of setupData?.packages || []) {
      map.set(p.name.trim().toLowerCase(), p);
    }
    return map;
  }, [setupData?.packages]);

  const togglePrebuiltKey = (key: string) => {
    setSelectedPrebuiltKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleAllPrebuilt = () => {
    if (selectedPrebuiltKeys.length === PREBUILT_HOTSPOT_PACKAGES.length) {
      setSelectedPrebuiltKeys([]);
    } else {
      setSelectedPrebuiltKeys(PREBUILT_HOTSPOT_PACKAGES.map((p) => p.key));
    }
  };

  const updatePrebuiltField = (
    key: string,
    field: 'price' | 'downloadMbps' | 'uploadMbps' | 'validityDays' | 'validityHours',
    rawVal: string
  ) => {
    const parsed = Math.max(0, Number(rawVal) || 0);
    setPrebuiltItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        if (field === 'validityHours') {
          return { ...item, validityHours: Math.min(23, Math.floor(parsed)) };
        }
        if (field === 'validityDays') {
          return { ...item, validityDays: Math.floor(parsed) };
        }
        return { ...item, [field]: parsed };
      })
    );
  };

  const handleSavePrebuiltPackages = async () => {
    if (!selectedDeviceId) {
      toast.error('Please select a router first');
      return;
    }
    const chosen = prebuiltItems.filter((p) =>
      selectedPrebuiltKeys.includes(p.key)
    );
    if (chosen.length === 0) {
      toast.error('Select at least one Pre-Built Package to save');
      return;
    }

    setSavingPrebuilt(true);
    try {
      const payload = chosen.map((tpl) => {
        const existing = existingPkgByLowerName.get(tpl.name.trim().toLowerCase());
        const dl = Math.max(0.5, Number(tpl.downloadMbps) || 5);
        const ul = Math.max(0.5, Number(tpl.uploadMbps) || dl);
        return {
          id: existing?.id || undefined,
          name: tpl.name,
          mikrotikProfileName: tpl.name,
          price: Math.max(0, Number(tpl.price) || 0),
          downloadMbps: dl,
          uploadMbps: ul,
          validityDays: Math.max(0, Math.floor(Number(tpl.validityDays) || 0)),
          validityHours: Math.max(0, Math.min(23, Math.floor(Number(tpl.validityHours) || 0))),
          dataVolumeType: tpl.dataVolumeType,
          dataVolumeGb: null,
          sharedUsers: tpl.sharedUsers,
          color: tpl.color,
        };
      });
      const res = await hotspotService.saveHotspotPackagesBatch(selectedDeviceId, payload);
      if (res.routerSynced) {
        toast.success(res.message);
      } else {
        toast.error(res.syncError || res.message);
      }
      await loadSetupState(selectedDeviceId, true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save Pre-Built packages');
    } finally {
      setSavingPrebuilt(false);
    }
  };

  const resetPkgForm = () => {
    setEditingPkgId('');
    setPkgName('');
    setPkgPrice('20');
    setPkgDlMbps('10');
    setPkgUlMbps('10');
    setPkgDays('1');
    setPkgHours('0');
    setPkgDataType('unlimited');
    setPkgDataGb('2');
    setPkgSharedUsers('1');
    setPkgColor('#2563EB');
  };

  const startEditPkg = (p: HotspotSetupPackageItem) => {
    setEditingPkgId(p.id);
    setPkgName(p.name);
    setPkgPrice(String(p.price));
    setPkgDlMbps(String(p.downloadMbps));
    setPkgUlMbps(String(p.uploadMbps));
    setPkgDays(String(p.validityDays));
    setPkgHours(String(p.validityHours));
    setPkgDataType(p.dataVolumeType);
    setPkgDataGb(p.dataVolumeGb ? String(p.dataVolumeGb) : '2');
    setPkgSharedUsers(String(p.sharedUsers || 1));
    setPkgColor(p.color || '#2563EB');
    setPkgMode('custom');
    setActiveTab('packages');
  };

  const handleSavePackage = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId || !pkgName.trim()) {
      toast.error('Router and package name are required');
      return;
    }
    setSavingPkg(true);
    try {
      const res = await hotspotService.saveHotspotPackage({
        id: editingPkgId || undefined,
        deviceId: selectedDeviceId,
        name: pkgName.trim(),
        mikrotikProfileName: pkgName.trim(),
        price: Number(pkgPrice) || 0,
        downloadMbps: Number(pkgDlMbps) || 5,
        uploadMbps: Number(pkgUlMbps) || 5,
        validityDays: Math.max(0, Number(pkgDays) || 0),
        validityHours: Math.max(0, Number(pkgHours) || 0),
        dataVolumeType: pkgDataType,
        dataVolumeGb: pkgDataType === 'gb' ? Number(pkgDataGb) || 1 : null,
        sharedUsers: Math.max(1, Number(pkgSharedUsers) || 1),
        color: pkgColor,
        syncToRouter: true,
      });
      if (res.routerSynced) {
        toast.success(res.message);
      } else {
        toast.error(res.syncError || res.message);
      }
      resetPkgForm();
      await loadSetupState(selectedDeviceId, true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save Hotspot package');
    } finally {
      setSavingPkg(false);
    }
  };

  const handleSyncAllPkgs = async () => {
    const pkgs = setupData?.packages || [];
    if (!selectedDeviceId || pkgs.length === 0) return;
    setSyncingAllPkgs(true);
    try {
      const payload = pkgs.map((p) => ({
        id: p.id,
        name: p.name,
        mikrotikProfileName: p.mikrotikProfileName || p.name,
        price: p.price,
        downloadMbps: p.downloadMbps,
        uploadMbps: p.uploadMbps,
        validityDays: p.validityDays,
        validityHours: p.validityHours,
        dataVolumeType: p.dataVolumeType,
        dataVolumeGb: p.dataVolumeGb ?? null,
        sharedUsers: p.sharedUsers || 1,
        color: p.color,
      }));
      const res = await hotspotService.saveHotspotPackagesBatch(selectedDeviceId, payload);
      if (res.routerSynced) {
        toast.success(res.message);
      } else {
        toast.error(res.syncError || res.message);
      }
      await loadSetupState(selectedDeviceId, true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync packages to router');
    } finally {
      setSyncingAllPkgs(false);
    }
  };

  const handleSyncSinglePkg = async (p: HotspotSetupPackageItem) => {
    if (!selectedDeviceId) return;
    setSyncingPkgId(p.id);
    try {
      const res = await hotspotService.syncHotspotPackage(p.id, selectedDeviceId);
      toast.success(res.message);
      await loadSetupState(selectedDeviceId);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to push profile to router');
    } finally {
      setSyncingPkgId('');
    }
  };

  const handleDeletePkg = async (p: HotspotSetupPackageItem) => {
    const confirm = await showDeleteConfirm(
      p.name,
      'Existing vouchers keep working until expiry, but this package will no longer appear for new purchases.'
    );
    if (!confirm.isConfirmed) return;

    try {
      await networkPackagesService.delete(p.id);
      toast.success('Package deleted');
      await loadSetupState(selectedDeviceId);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete package');
    }
  };

  const handleSyncPortal = async () => {
    if (!selectedDeviceId) return;
    setSyncingPortal(true);
    try {
      const res = await hotspotService.setupCaptivePortal(selectedDeviceId);
      setLatestPortal({
        portalUrl: res.portalUrl,
        loginHtml: res.loginHtml,
        pushedLoginHtml: res.pushedLoginHtml,
      });
      if (res.pushedLoginHtml) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
      await loadSetupState(selectedDeviceId, true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync login page to router');
    } finally {
      setSyncingPortal(false);
    }
  };

  const handleDownloadLoginHtml = () => {
    if (!latestPortal?.loginHtml) return;
    const blob = new Blob([latestPortal.loginHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'login.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  const state = setupData?.state;

  const subnetPreview = useMemo(
    () => parseSubnetPreview(gatewayCidr, poolRange),
    [gatewayCidr, poolRange]
  );

  const ipConflict = useMemo(() => {
    if (!subnetPreview || !state?.occupiedSubnets?.length) return null;
    for (const [ts, te] of subnetPreview.bounds) {
      for (const occ of state.occupiedSubnets) {
        if (occ.source === 'address' && occ.interfaceName?.toLowerCase() === interfaceName.toLowerCase()) continue;
        if (occ.source === 'pool' && occ.poolName?.toLowerCase() === poolName.toLowerCase()) continue;
        if (occ.source === 'dhcp' && occ.rangeText.toLowerCase() === subnetPreview.networkCidr.toLowerCase()) continue;
        if (ts <= occ.end && occ.start <= te) {
          return occ;
        }
      }
    }
    return null;
  }, [subnetPreview, state?.occupiedSubnets, interfaceName, poolName]);

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Sliders className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Hotspot Setup"
        subtitle="Configure Router Interface, IP Pool, DHCP, Captive Portal & Hotspot Packages from one place"
        badge={state?.rosVersion ? `RouterOS v${state.rosVersion}` : undefined}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
            >
              {routers.length === 0 ? (
                <option value="">No routers found</option>
              ) : (
                routers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} {r.ip ? `(${r.ip})` : ''}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => selectedDeviceId && void loadSetupState(selectedDeviceId)}
              disabled={loading || !selectedDeviceId}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Router</span>
            </button>
          </div>
        }
      />

      {/* Router Telemetry Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          title="Router Link"
          value={loading ? 'Checking...' : state?.routerConnected ? 'Connected' : 'Unreachable'}
          subtext={state?.boardName || setupData?.router?.ip || '—'}
          icon={<Router className="w-4 h-4" />}
          variant={state?.routerConnected ? 'emerald' : 'rose'}
        />
        <MetricCard
          title="Hotspot Servers"
          value={state?.hotspotServers?.length ?? 0}
          subtext={
            state?.hotspotServers?.[0]?.interface
              ? `Active on ${state.hotspotServers[0].interface}`
              : 'Not configured'
          }
          icon={<Server className="w-4 h-4" />}
          variant="indigo"
        />
        <MetricCard
          title="Hotspot IP Pools"
          value={state?.pools?.length ?? 0}
          subtext={state?.pools?.[0]?.name || 'No Hotspot pools yet'}
          icon={<Network className="w-4 h-4" />}
          variant="amber"
        />
        <MetricCard
          title="Hotspot Packages"
          value={setupData?.packages?.length ?? 0}
          subtext="Synced to router profiles"
          icon={<Package className="w-4 h-4" />}
          variant="blue"
        />
      </div>

      {/* Mode Switch Tabs */}
      <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab('network')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2 ${
            activeTab === 'network'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
          }`}
        >
          <Network className="w-4 h-4" />
          <span>Interface, IP Pool &amp; Captive Portal</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2 ${
            activeTab === 'packages'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Hotspot Packages &amp; Validity ({setupData?.packages?.length ?? 0})</span>
        </button>
      </div>

      {activeTab === 'network' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleApplySetup(e)}
            className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Hotspot Network &amp; Server Configuration (ROS v6 &amp; v7)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Assign Gateway IP, IP Pool, DHCP Server, NAT &amp; Captive Portal onto any router interface
                </p>
              </div>
              {!loading && state?.routerConnected && (
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shrink-0 shadow-sm ${
                    (state.hotspotServers?.length ?? 0) > 0
                      ? 'bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600'
                      : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  {(state.hotspotServers?.length ?? 0) > 0 ? 'Already Configured' : 'Not Configured Yet'}
                </span>
              )}
            </div>

            {!loading && state?.routerConnected && (state.hotspotServers?.length ?? 0) > 0 && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 flex items-start gap-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-emerald-900 dark:text-emerald-200">
                  <p className="font-bold">
                    Hotspot is already active on {setupData?.router?.name}: Server &lsquo;{state.hotspotServers[0].name}&rsquo; on {state.hotspotServers[0].interface}
                  </p>
                  <p className="font-mono text-[11px] opacity-90">
                    Pool: {state.hotspotServers[0].addressPool}
                    {state.pools?.find((p) => p.name === state.hotspotServers[0].addressPool)?.ranges
                      ? ` (${state.pools.find((p) => p.name === state.hotspotServers[0].addressPool)?.ranges})`
                      : ''}
                    {state.addresses?.find((a) => a.interface === state.hotspotServers[0].interface)?.address
                      ? ` · Gateway: ${state.addresses.find((a) => a.interface === state.hotspotServers[0].interface)?.address}`
                      : ''}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Target Router Interface
                </label>
                {state?.interfaces && state.interfaces.length > 0 ? (
                  <select
                    value={interfaceName}
                    onChange={(e) => setInterfaceName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100"
                    required
                  >
                    <option value="">Select interface...</option>
                    {state.interfaces.map((iface) => (
                      <option key={iface.name} value={iface.name}>
                        {iface.name} ({iface.type}) {iface.running ? '· Running' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={interfaceName}
                    onChange={(e) => setInterfaceName(e.target.value)}
                    placeholder="e.g. ether3 or bridge-hotspot"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                    required
                  />
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Gateway IP &amp; Subnet (CIDR)
                  </label>
                  {state?.suggestedSubnet && (
                    <button
                      type="button"
                      onClick={() => {
                        setGatewayCidr(state.suggestedSubnet.gatewayCidr);
                        setPoolName(state.suggestedSubnet.poolName);
                        setPoolRange('');
                      }}
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Use Free IP ({state.suggestedSubnet.gatewayCidr})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={gatewayCidr}
                  onChange={(e) => setGatewayCidr(e.target.value)}
                  placeholder="10.55.0.1/22"
                  className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 ${
                    ipConflict ? 'border-rose-400 focus:ring-rose-500/20' : 'border-slate-200 dark:border-slate-800'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  IP Pool Name
                </label>
                <input
                  type="text"
                  value={poolName}
                  onChange={(e) => setPoolName(e.target.value)}
                  placeholder="mugdho-hs-pool"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Custom IP Pool Range (Optional)
                </label>
                <input
                  type="text"
                  value={poolRange}
                  onChange={(e) => setPoolRange(e.target.value)}
                  placeholder="Auto from CIDR if empty"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Hotspot Server Name
                </label>
                <input
                  type="text"
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  placeholder="mugdho-hotspot"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Captive Portal DNS Name
                </label>
                <input
                  type="text"
                  value={dnsName}
                  onChange={(e) => setDnsName(e.target.value)}
                  placeholder="wifi.mugdho.net"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  DNS Servers
                </label>
                <input
                  type="text"
                  value={dnsServers}
                  onChange={(e) => setDnsServers(e.target.value)}
                  placeholder="8.8.8.8,1.1.1.1"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Addr/MAC
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={addressesPerMac}
                    onChange={(e) => setAddressesPerMac(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Idle Timeout
                  </label>
                  <input
                    type="text"
                    value={idleTimeout}
                    onChange={(e) => setIdleTimeout(e.target.value)}
                    placeholder="5m"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Cookie Life
                  </label>
                  <input
                    type="text"
                    value={cookieLifetime}
                    onChange={(e) => setCookieLifetime(e.target.value)}
                    placeholder="3d"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Live IP Pool Preview & Conflict Guard */}
            {subnetPreview && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                  ipConflict
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
                    : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {ipConflict ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  )}
                  <div>
                    {ipConflict ? (
                      <>
                        <p className="font-bold">IP Conflict Detected with {ipConflict.label}</p>
                        <p className="text-[11px] opacity-90">
                          Click &ldquo;Use Free IP&rdquo; or choose another subnet to prevent network conflict.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-bold">Conflict-Free Subnet Ready</p>
                        <p className="font-mono text-[11px] opacity-90">
                          Gateway: {subnetPreview.gatewayIp} · Pool Range: {subnetPreview.poolRange}
                        </p>
                      </>
                    )}
                  </div>
                </div>
                {ipConflict && state?.suggestedSubnet && (
                  <button
                    type="button"
                    onClick={() => {
                      setGatewayCidr(state.suggestedSubnet.gatewayCidr);
                      setPoolName(state.suggestedSubnet.poolName);
                      setPoolRange('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs shrink-0"
                  >
                    Switch to {state.suggestedSubnet.gatewayCidr}
                  </button>
                )}
              </div>
            )}

            {/* Collapsible Advanced Router Options (All Enabled by Default) */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvancedNet((v) => !v)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/40"
              >
                <span>Advanced Router Options (DHCP, NAT &amp; Captive Portal Auto-Enabled)</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showAdvancedNet ? 'rotate-180' : ''}`} />
              </button>
              {showAdvancedNet && (
                <div className="px-4 pb-3.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 space-y-3 text-xs">
                  <div
                    onClick={() => setCreateDhcp((v) => !v)}
                    className="flex items-start gap-2.5 cursor-pointer text-slate-700 dark:text-slate-300"
                  >
                    <div className="pt-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <ModernCheckbox
                        checked={createDhcp}
                        onChange={(checked) => setCreateDhcp(checked)}
                        ariaLabel="Setup DHCP Server & Network"
                      />
                    </div>
                    <div>
                      <span className="font-semibold">Setup DHCP Server &amp; Network</span>
                      <p className="text-[11px] text-slate-500">Uncheck only if this interface already has an active DHCP server.</p>
                    </div>
                  </div>

                  <div
                    onClick={() => setEnableMasquerade((v) => !v)}
                    className="flex items-start gap-2.5 cursor-pointer text-slate-700 dark:text-slate-300"
                  >
                    <div className="pt-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <ModernCheckbox
                        checked={enableMasquerade}
                        onChange={(checked) => setEnableMasquerade(checked)}
                        ariaLabel="Add NAT Masquerade Rule"
                      />
                    </div>
                    <div>
                      <span className="font-semibold">Add NAT Masquerade Rule</span>
                      <p className="text-[11px] text-slate-500">Uncheck only if your router already has a global WAN NAT masquerade rule.</p>
                    </div>
                  </div>

                  <div
                    onClick={() => setSetupPortal((v) => !v)}
                    className="flex items-start gap-2.5 cursor-pointer text-slate-700 dark:text-slate-300"
                  >
                    <div className="pt-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <ModernCheckbox
                        checked={setupPortal}
                        onChange={(checked) => setSetupPortal(checked)}
                        ariaLabel="Configure Walled-Garden & Portal Redirect"
                      />
                    </div>
                    <div>
                      <span className="font-semibold">Configure Walled-Garden &amp; Portal Redirect</span>
                      <p className="text-[11px] text-slate-500">Allows payment gateways and redirects new Wi-Fi connections to your Hotspot portal.</p>
                    </div>
                  </div>

                  <div
                    onClick={() => setBlockRouterSharing((v) => !v)}
                    className="flex items-start gap-2.5 cursor-pointer text-slate-700 dark:text-slate-300"
                  >
                    <div className="pt-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <ModernCheckbox
                        checked={blockRouterSharing}
                        onChange={(checked) => setBlockRouterSharing(checked)}
                        ariaLabel="Block Secondary Router Sharing"
                      />
                    </div>
                    <div>
                      <span className="font-semibold">Block Secondary Router Sharing (Anti-NAT TTL=1)</span>
                      <p className="text-[11px] text-slate-500">Prevents customers from plugging a secondary WAN router to share one voucher across multiple devices.</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {applySteps.length > 0 && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-1.5 text-xs">
                {applySteps.map((st, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{st}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="submit"
                disabled={applyingSetup || !selectedDeviceId || Boolean(ipConflict)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Sliders className="w-4 h-4" />
                <span>
                  {applyingSetup
                    ? 'Configuring Router...'
                    : (state?.hotspotServers?.length ?? 0) > 0
                    ? 'Update Hotspot Configuration'
                    : 'Apply Full Hotspot Setup'}
                </span>
              </button>
            </div>
          </form>

          {/* Right: Active Servers + Portal Links */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-600" />
                  Captive Portal Access
                </h3>
                {state?.routerConnected && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      state.loginHtmlConnected
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : state.loginHtmlPresent
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    {state.loginHtmlConnected
                      ? 'Synced'
                      : state.loginHtmlPresent
                      ? 'Not Connected'
                      : 'Missing'}
                  </span>
                )}
              </div>

              {state?.routerConnected && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {state.loginHtmlConnected
                    ? `Active on router (${state.loginHtmlPath || 'hotspot/login.html'}) and linked to portal.`
                    : state.loginHtmlPresent
                    ? `Found ${state.loginHtmlPath || 'login.html'} on router, but it is not linked to this portal yet.`
                    : 'login.html not found on router yet. Click Sync below to push it.'}
                </p>
              )}

              {latestPortal?.portalUrl && (
                <a
                  href={latestPortal.portalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline break-all"
                >
                  <span>{latestPortal.portalUrl}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
              <button
                type="button"
                onClick={() => void handleSyncPortal()}
                disabled={syncingPortal || !selectedDeviceId}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Upload className={`w-4 h-4 ${syncingPortal ? 'animate-pulse' : ''}`} />
                <span>{syncingPortal ? 'Syncing to Router...' : 'Sync Login Page to Router'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadLoginHtml}
                disabled={!latestPortal?.loginHtml}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40"
              >
                <Download className="w-4 h-4" />
                <span>Download login.html</span>
              </button>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2.5">
                Active Hotspot Servers &amp; Pools
              </h3>
              {!state?.hotspotServers?.length ? (
                <p className="text-xs text-slate-500 py-2">No Hotspot server active yet on this router.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {state.hotspotServers.map((hs) => (
                    <div
                      key={hs.id || hs.name}
                      className="p-3 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900 dark:text-white">
                        <span>{hs.name}</span>
                        <span className={hs.disabled ? 'text-rose-500' : 'text-emerald-600'}>
                          {hs.disabled ? 'Disabled' : 'Active'}
                        </span>
                      </div>
                      <p className="text-slate-500 font-mono">
                        {hs.interface} · Pool: {hs.addressPool}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {state?.pools && state.pools.length > 0 && (
                <div className="pt-2 space-y-1.5 text-xs">
                  <span className="font-semibold text-slate-500 block">Hotspot IP Pools:</span>
                  {state.pools.map((pl) => (
                    <div key={pl.name} className="flex items-center justify-between font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">{pl.name}</span>
                      <span className="truncate ml-2">{pl.ranges}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Pre-Built Packages OR Add / Edit Custom Package */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
            {/* Mode Switcher: Pre-Built Packages vs Add Custom Package */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => {
                    resetPkgForm();
                    setPkgMode('prebuilt');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    pkgMode === 'prebuilt' && !editingPkgId
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Pre-Built Packages</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetPkgForm();
                    setPkgMode('custom');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    pkgMode === 'custom'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingPkgId ? 'Edit Package' : 'Add Custom Package'}</span>
                </button>
              </div>
              {editingPkgId && (
                <button
                  type="button"
                  onClick={() => {
                    resetPkgForm();
                    setPkgMode('prebuilt');
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            {pkgMode === 'prebuilt' && !editingPkgId ? (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Quick Pre-Built Packages
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Check packages to add, then edit price or speed anytime from Package List.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleAllPrebuilt}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                  >
                    {selectedPrebuiltKeys.length === PREBUILT_HOTSPOT_PACKAGES.length
                      ? 'Clear All'
                      : 'Select All'}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {prebuiltItems.map((tpl) => {
                    const checked = selectedPrebuiltKeys.includes(tpl.key);
                    const alreadyAdded = existingPkgByLowerName.has(tpl.name.trim().toLowerCase());

                    return (
                      <div
                        key={tpl.key}
                        onClick={() => togglePrebuiltKey(tpl.key)}
                        className={`cursor-pointer rounded-xl border p-3.5 transition-all space-y-2.5 ${
                          checked
                            ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 dark:border-blue-700'
                            : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                              <ModernCheckbox
                                checked={checked}
                                onChange={() => togglePrebuiltKey(tpl.key)}
                                ariaLabel={`Select ${tpl.name}`}
                              />
                            </div>
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: tpl.color }}
                            />
                            <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                              {tpl.name}
                            </span>
                            {alreadyAdded && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                                Added
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-semibold font-mono text-blue-600 dark:text-blue-400 shrink-0">
                            ৳{tpl.price} · {tpl.downloadMbps}M
                          </span>
                        </div>

                        {/* Inline Editable Price, Download/Upload Mbps & Validity */}
                        <div
                          className="grid grid-cols-5 gap-2 pl-7"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              Price (৳)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={tpl.price}
                              onChange={(e) => updatePrebuiltField(tpl.key, 'price', e.target.value)}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              DL (Mbps)
                            </label>
                            <input
                              type="number"
                              min={0.5}
                              step="0.5"
                              value={tpl.downloadMbps}
                              onChange={(e) => updatePrebuiltField(tpl.key, 'downloadMbps', e.target.value)}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              UL (Mbps)
                            </label>
                            <input
                              type="number"
                              min={0.5}
                              step="0.5"
                              value={tpl.uploadMbps}
                              onChange={(e) => updatePrebuiltField(tpl.key, 'uploadMbps', e.target.value)}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              Days
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={tpl.validityDays}
                              onChange={(e) => updatePrebuiltField(tpl.key, 'validityDays', e.target.value)}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              Hours
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={23}
                              step="1"
                              value={tpl.validityHours}
                              onChange={(e) => updatePrebuiltField(tpl.key, 'validityHours', e.target.value)}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {selectedPrebuiltKeys.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSavePrebuiltPackages()}
                    disabled={savingPrebuilt || !selectedDeviceId || selectedPrebuiltKeys.length === 0}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {savingPrebuilt
                        ? 'Saving & Syncing...'
                        : `Save Selected (${selectedPrebuiltKeys.length})`}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSavePackage(e)} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Package Name
                    </label>
                    <input
                      type="text"
                      value={pkgName}
                      onChange={(e) => setPkgName(e.target.value)}
                      placeholder="e.g. 4 Hours Express"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Price (৳)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={pkgPrice}
                      onChange={(e) => setPkgPrice(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Shared Users / Devices
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={pkgSharedUsers}
                      onChange={(e) => setPkgSharedUsers(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Download (Mbps)
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step="0.5"
                      value={pkgDlMbps}
                      onChange={(e) => setPkgDlMbps(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Upload (Mbps)
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step="0.5"
                      value={pkgUlMbps}
                      onChange={(e) => setPkgUlMbps(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Validity Days (0 for hourly)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={pkgDays}
                      onChange={(e) => setPkgDays(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Validity Hours
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={pkgHours}
                      onChange={(e) => setPkgHours(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Data Volume
                    </label>
                    <select
                      value={pkgDataType}
                      onChange={(e) => setPkgDataType(e.target.value as 'unlimited' | 'gb')}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="unlimited">Unlimited</option>
                      <option value="gb">Fixed GB Limit</option>
                    </select>
                  </div>

                  {pkgDataType === 'gb' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Data Limit (GB)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={pkgDataGb}
                        onChange={(e) => setPkgDataGb(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingPkg || !selectedDeviceId}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm disabled:opacity-50"
                  >
                    <Package className="w-4 h-4" />
                    <span>{savingPkg ? 'Saving & Syncing...' : editingPkgId ? 'Update & Sync' : 'Create & Sync'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Right Package List */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Hotspot Packages for Selected Router
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Plans listed here appear on the Customer Captive Portal and Card Generator
                </p>
              </div>
              {(setupData?.packages?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSyncAllPkgs()}
                  disabled={syncingAllPkgs || !selectedDeviceId}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
                >
                  <Upload className={`w-3.5 h-3.5 ${syncingAllPkgs ? 'animate-pulse' : ''}`} />
                  <span>{syncingAllPkgs ? 'Syncing All...' : 'Sync All to Router'}</span>
                </button>
              )}
            </div>

            {!setupData?.packages?.length ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No Hotspot packages yet. Create your first package on the left.
              </div>
            ) : (
              <div className="space-y-2.5">
                {setupData.packages.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{p.name}</span>
                        <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                          ৳{p.price}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-sm ${
                            p.syncedOnRouter
                              ? 'bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600'
                              : 'bg-gradient-to-r from-amber-100 to-orange-100 text-amber-800 border-amber-400 dark:from-amber-900/40 dark:to-orange-900/40 dark:text-amber-300 dark:border-amber-600'
                          }`}
                        >
                          {p.syncedOnRouter ? 'Synced' : 'Not on Router'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {p.downloadMbps}M / {p.uploadMbps}M · {p.validityDays}d {p.validityHours}h ·{' '}
                        {p.dataVolumeType === 'gb' && p.dataVolumeGb ? `${p.dataVolumeGb} GB` : 'Unlimited'} ·{' '}
                        Shared: {p.sharedUsers}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleSyncSinglePkg(p)}
                        disabled={syncingPkgId === p.id}
                        title="Sync Profile to Router"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold hover:bg-blue-50"
                      >
                        <Upload className={`w-3.5 h-3.5 ${syncingPkgId === p.id ? 'animate-pulse' : ''}`} />
                        <span>Push</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditPkg(p)}
                        title="Edit Package"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePkg(p)}
                        title="Delete Package"
                        className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
