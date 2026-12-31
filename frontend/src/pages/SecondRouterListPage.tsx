import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Share2,
  Server,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Search,
  Download,
  Trash2,
  PowerOff,
  Sliders,
  Users,
  Wifi,
  Clock,
  Settings,
  X,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { customersService } from '@/services/customers.service';
import { useToastContext } from '@/contexts/ToastContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/stores/authStore';
import { exportAoaToCsv } from '@/lib/excel';
import {
  SecondRouterDevice,
  SecondRouterScanData,
  SecondRouterUserItem,
} from '@/types/customer.types';

export default function SecondRouterListPage() {
  const toast = useToastContext();
  const tenantId = useAuthStore((s) => s.user?.tenant_id);
  const storageKey = `mugdho_second_router_selected_${tenantId || 'default'}`;
  const { isLevel0, pppoeManage, pppoeDisconnect } = usePermissions();
  const canManageRules = isLevel0 || pppoeManage;
  const canDisconnect = isLevel0 || pppoeDisconnect;

  const [routers, setRouters] = useState<SecondRouterDevice[]>([]);
  const [selectedRouterIds, setSelectedRouterIds] = useState<string[]>([]);
  const [listName, setListName] = useState('SECOND_ROUTER_LIST');
  const [timeoutValue, setTimeoutValue] = useState('00:10:00');
  const [blockEnabled, setBlockEnabled] = useState(false);

  const [isLoadingRouters, setIsLoadingRouters] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [isApplyingRules, setIsApplyingRules] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [routerSearch, setRouterSearch] = useState('');
  const [routerTab, setRouterTab] = useState<'all' | 'selected' | 'active'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;
  const [actionKey, setActionKey] = useState<string | null>(null);

  const [scanData, setScanData] = useState<SecondRouterScanData | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [routerFilter, setRouterFilter] = useState('all');

  const saveSelectedRouters = useCallback(
    (ids: string[]) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(ids));
      } catch {
        /* ignore storage errors */
      }
    },
    [storageKey]
  );

  const scanRouters = useCallback(
    async (idsToScan: string[], currentListName: string, showSuccessToast = false) => {
      if (idsToScan.length === 0) {
        toast.error('Please select at least one router');
        return;
      }
      setIsScanning(true);
      try {
        const data = await customersService.getSecondRouterUsers({
          routerIds: idsToScan,
          listName: currentListName,
        });
        setScanData(data);
        setRouterFilter((prev) =>
          prev !== 'all' && !data.routersStatus.some((r) => r.routerId === prev) ? 'all' : prev
        );
        if (showSuccessToast) {
          toast.success(`Scanned ${data.summary.reachableRouters} of ${data.summary.selectedRouters} router(s)`);
        }
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Failed to scan selected routers');
      } finally {
        setIsScanning(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      setIsLoadingRouters(true);
      try {
        const list = await customersService.getSecondRouterRouters();
        if (!active) return;
        setRouters(list);

        const eligible = list.filter((r) => r.hasCredentials && r.status !== 'inactive');
        const eligibleSet = new Set(eligible.map((r) => r.networkDeviceId));

        let initialIds: string[] = [];
        try {
          const rawSaved = localStorage.getItem(storageKey);
          if (rawSaved) {
            const parsed = JSON.parse(rawSaved);
            if (Array.isArray(parsed)) {
              initialIds = parsed.map(String).filter((id) => eligibleSet.has(id));
            }
          }
        } catch {
          initialIds = [];
        }

        if (initialIds.length === 0) {
          initialIds =
            eligible.length <= 5
              ? eligible.map((r) => r.networkDeviceId)
              : eligible.slice(0, 2).map((r) => r.networkDeviceId);
        }

        setSelectedRouterIds(initialIds);
        if (initialIds.length > 0) {
          const data = await customersService.getSecondRouterUsers({
            routerIds: initialIds,
            listName: 'SECOND_ROUTER_LIST',
          });
          if (active) {
            setScanData(data);
            const anyBlocking = data.routersStatus.some((s) => s.blockEnabled);
            setBlockEnabled(anyBlocking);
          }
        }
      } catch (err: any) {
        if (active) {
          toast.error(err?.response?.data?.message || 'Unable to load routers');
        }
      } finally {
        if (active) setIsLoadingRouters(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [storageKey, toast]);

  const toggleRouter = (id: string) => {
    setSelectedRouterIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllRouters = () => {
    const eligible = filteredModalRouters
      .filter((r) => r.hasCredentials && r.status !== 'inactive')
      .map((r) => r.networkDeviceId);
    setSelectedRouterIds((prev) => Array.from(new Set([...prev, ...eligible])));
  };

  const clearSelection = () => {
    if (routerSearch.trim() !== '') {
      const visibleIds = new Set(filteredModalRouters.map((r) => r.networkDeviceId));
      setSelectedRouterIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      setSelectedRouterIds([]);
    }
  };

  const handleApplyRules = async (detectEnabled: boolean) => {
    if (selectedRouterIds.length === 0) {
      toast.error('Please select at least one router');
      return;
    }
    setIsApplyingRules(true);
    try {
      const res = await customersService.setupSecondRouterRules({
        routerIds: selectedRouterIds,
        detectEnabled,
        blockEnabled: detectEnabled ? blockEnabled : false,
        listName,
        timeout: timeoutValue,
      });
      if (res.success || res.succeeded > 0) {
        toast.success(res.message || 'Router rules updated');
      } else {
        toast.error(res.message || 'Failed to update rules');
      }
      saveSelectedRouters(selectedRouterIds);
      await scanRouters(selectedRouterIds, listName, false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to apply router rules');
    } finally {
      setIsApplyingRules(false);
    }
  };

  const handleRowAction = async (
    item: SecondRouterUserItem,
    action: 'remove_from_list' | 'disconnect'
  ) => {
    const key = `${action}:${item.routerId}:${item.ipAddress}`;
    setActionKey(key);
    try {
      const res = await customersService.performSecondRouterAction({
        routerId: item.routerId,
        action,
        ipAddress: item.ipAddress,
        username: item.pppoeUsername,
        listName: scanData?.listName || listName,
      });
      if (res.success) {
        toast.success(res.message);
        await scanRouters(selectedRouterIds, scanData?.listName || listName, false);
      } else {
        toast.error(res.message || 'Action failed');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Action failed');
    } finally {
      setActionKey(null);
    }
  };

  const filteredModalRouters = useMemo(() => {
    const q = routerSearch.trim().toLowerCase();
    return routers.filter((r) => {
      if (routerTab === 'selected' && !selectedRouterIds.includes(r.networkDeviceId)) {
        return false;
      }
      if (routerTab === 'active' && (!r.hasCredentials || r.status === 'inactive')) {
        return false;
      }
      if (!q) return true;
      return (
        r.deviceName.toLowerCase().includes(q) ||
        r.deviceCode.toLowerCase().includes(q) ||
        (r.managementIp || '').toLowerCase().includes(q)
      );
    });
  }, [routers, routerSearch, routerTab, selectedRouterIds]);

  const filteredItems = useMemo(() => {
    const raw = scanData?.items ?? [];
    const q = searchTerm.trim().toLowerCase();
    return raw.filter((item) => {
      if (routerFilter !== 'all' && item.routerId !== routerFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (item.fullName || '').toLowerCase().includes(q) ||
        (item.customerCode || '').toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q) ||
        (item.pppoeUsername || '').toLowerCase().includes(q) ||
        item.ipAddress.toLowerCase().includes(q) ||
        item.routerName.toLowerCase().includes(q)
      );
    });
  }, [scanData?.items, searchTerm, routerFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, routerFilter, scanData?.items]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, currentPage]);

  const sortedRoutersStatus = useMemo(() => {
    const list = scanData?.routersStatus ?? [];
    return [...list].sort((a, b) => b.listCount - a.listCount || a.routerName.localeCompare(b.routerName));
  }, [scanData?.routersStatus]);

  const activeRouterStatus = useMemo(
    () => (routerFilter === 'all' ? null : sortedRoutersStatus.find((r) => r.routerId === routerFilter) || null),
    [routerFilter, sortedRoutersStatus]
  );

  const handleExportCsv = () => {
    if (filteredItems.length === 0) {
      toast.error('No rows to export');
      return;
    }
    const headers = [
      'Router',
      'Customer Name',
      'Customer Code',
      'Phone',
      'PPPoE Username',
      'IP Address',
      'MAC Address',
      'Area',
      'Package',
      'Timeout',
      'Detected At',
    ];
    const rows = filteredItems.map((item) => [
      item.routerName,
      item.fullName || 'Unmatched Session',
      item.customerCode || '',
      item.phone || '',
      item.pppoeUsername || '',
      item.ipAddress,
      item.macAddress || '',
      item.areaName || '',
      item.packageName || '',
      item.timeout || '',
      item.creationTime || '',
    ]);
    exportAoaToCsv(headers, rows, 'second-router-list.csv');
    toast.success('2nd Router list exported');
  };

  return (
    <div className="w-full min-w-0 space-y-4 sm:space-y-6">
      <PageHeader
        icon={<Share2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="2nd Router List"
        subtitle="Secondary router monitor"
        badge={scanData?.listName || listName}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSetupModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all active:scale-95"
            >
              <Settings className={`w-4 h-4 ${isApplyingRules || isScanning ? 'animate-spin' : ''}`} />
              <span>Setup</span>
            </button>
          </div>
        }
      />

      {/* Compact Router Filter & Status Bar */}
      {scanData && scanData.routersStatus.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:px-4 sm:py-3 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0 flex-1">
            <select
              value={routerFilter}
              onChange={(e) => setRouterFilter(e.target.value)}
              className="w-full sm:w-auto sm:max-w-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="all">
                All Routers ({scanData.routersStatus.length})
              </option>
              {sortedRoutersStatus.map((rs) => (
                <option key={rs.routerId} value={rs.routerId}>
                  {rs.routerName} ·{' '}
                  {!rs.reachable
                    ? 'Offline'
                    : rs.detectEnabled
                      ? rs.blockEnabled
                        ? 'Drop'
                        : 'Detect'
                      : 'No Rule'}{' '}
                  ({rs.listCount})
                </option>
              ))}
            </select>

            {activeRouterStatus ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`px-2.5 py-1 rounded-full font-bold ${
                    activeRouterStatus.reachable
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {activeRouterStatus.reachable ? 'Online' : 'Offline'}
                </span>
                {activeRouterStatus.reachable && (
                  <>
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold ${
                        activeRouterStatus.detectEnabled
                          ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {activeRouterStatus.detectEnabled ? 'Detect' : 'No Rule'}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold ${
                        activeRouterStatus.blockEnabled
                          ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {activeRouterStatus.blockEnabled ? 'Drop' : 'Monitor'}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">
                  Online {scanData.summary.reachableRouters}/{scanData.summary.selectedRouters}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/40 font-bold text-blue-700 dark:text-blue-300">
                  Detect {scanData.routersStatus.filter((r) => r.reachable && r.detectEnabled).length}
                </span>
                {scanData.routersStatus.some((r) => r.reachable && !r.detectEnabled) && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 font-bold text-amber-700 dark:text-amber-300">
                    No Rule {scanData.routersStatus.filter((r) => r.reachable && !r.detectEnabled).length}
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 font-bold text-rose-700 dark:text-rose-300">
                  Drop {scanData.summary.blockingRouters}
                </span>
                {scanData.routersStatus.some((r) => !r.reachable) && (
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 font-bold text-rose-600 dark:text-rose-400">
                    Offline {scanData.routersStatus.filter((r) => !r.reachable).length}
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isScanning || selectedRouterIds.length === 0}
            onClick={() => scanRouters(selectedRouterIds, listName, true)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? 'Syncing' : 'Refresh'}</span>
          </button>
        </div>
      )}

      {/* Summary KPI Cards (2x2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Routers</span>
            <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {scanData ? `${scanData.summary.reachableRouters}/${scanData.summary.selectedRouters}` : selectedRouterIds.length}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">2nd Router</span>
            <ShieldAlert className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {scanData ? scanData.summary.totalDetected : 0}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Matched</span>
            <Users className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {scanData ? scanData.summary.matchedCustomers : 0}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Blocking</span>
            <ShieldCheck className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {scanData ? scanData.summary.blockingRouters : 0}
          </p>
        </div>
      </div>

      {/* Detected Customers */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Wifi className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Detected Customers</span>
            {filteredItems.length > 0 && (
              <span className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
                ({filteredItems.length})
              </span>
            )}
          </h2>

          <div className="relative w-full sm:w-64">
            <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search..."
              className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
          </div>
        </div>

        {isScanning && !scanData ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="text-center py-10 text-sm text-slate-500 dark:text-slate-400">
            {selectedRouterIds.length === 0
              ? 'Tap Setup to select routers.'
              : 'No 2nd router entries found.'}
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden space-y-2.5">
              {paginatedItems.map((item) => {
                const rmKey = `remove_from_list:${item.routerId}:${item.ipAddress}`;
                const dcKey = `disconnect:${item.routerId}:${item.ipAddress}`;
                return (
                  <div
                    key={`m:${item.routerId}:${item.ipAddress}`}
                    className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {item.customerId ? (
                          <Link
                            to={`/dashboard/customers/view/${item.customerId}`}
                            className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 truncate block"
                          >
                            {item.fullName || 'Customer'}
                          </Link>
                        ) : (
                          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 block">
                            Unmatched
                          </span>
                        )}
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                          {item.pppoeUsername || '—'} {item.phone ? `· ${item.phone}` : ''}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                        {item.routerName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800/80">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {item.ipAddress}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full">
                          <Clock className="w-3 h-3" />
                          {item.timeout || 'Static'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {canManageRules && (
                          <button
                            type="button"
                            disabled={actionKey !== null}
                            onClick={() => handleRowAction(item, 'remove_from_list')}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-50"
                          >
                            {actionKey === rmKey ? '...' : 'Clear'}
                          </button>
                        )}
                        {canDisconnect && item.isOnline && (
                          <button
                            type="button"
                            disabled={actionKey !== null}
                            onClick={() => handleRowAction(item, 'disconnect')}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 disabled:opacity-50"
                          >
                            {actionKey === dcKey ? '...' : 'Kick'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 pr-4">Customer</th>
                    <th className="py-3 px-3">PPPoE</th>
                    <th className="py-3 px-3">Router</th>
                    <th className="py-3 px-3">IP</th>
                    <th className="py-3 px-3">Timeout</th>
                    <th className="py-3 px-3">Detected</th>
                    <th className="py-3 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                  {paginatedItems.map((item) => {
                  const rmKey = `remove_from_list:${item.routerId}:${item.ipAddress}`;
                  const dcKey = `disconnect:${item.routerId}:${item.ipAddress}`;
                  return (
                    <tr
                      key={`${item.routerId}:${item.ipAddress}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 pr-4">
                        {item.customerId ? (
                          <div>
                            <Link
                              to={`/dashboard/customers/view/${item.customerId}`}
                              className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                            >
                              {item.fullName || 'Customer'}
                            </Link>
                            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                              {item.customerCode && <span className="font-mono">{item.customerCode}</span>}
                              {item.phone && <span>· {item.phone}</span>}
                              {item.areaName && <span>· {item.areaName}</span>}
                            </div>
                          </div>
                        ) : (
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Unmatched
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {item.pppoeUsername || '—'}
                        </span>
                        {item.packageName && (
                          <span className="block text-xs text-slate-500 dark:text-slate-400">
                            {item.packageName}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {item.routerName}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {item.ipAddress}
                        </span>
                        {item.macAddress && (
                          <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {item.macAddress}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-full">
                          <Clock className="w-3 h-3" />
                          {item.timeout || 'Static'}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-xs font-mono text-slate-600 dark:text-slate-400">
                        {item.creationTime || '—'}
                      </td>

                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canManageRules && (
                            <button
                              type="button"
                              disabled={actionKey !== null}
                              onClick={() => handleRowAction(item, 'remove_from_list')}
                              title="Clear IP from list"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{actionKey === rmKey ? '...' : 'Clear'}</span>
                            </button>
                          )}
                          {canDisconnect && item.isOnline && (
                            <button
                              type="button"
                              disabled={actionKey !== null}
                              onClick={() => handleRowAction(item, 'disconnect')}
                              title="Disconnect active PPPoE session"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors disabled:opacity-50"
                            >
                              <PowerOff className="w-3.5 h-3.5" />
                              <span>{actionKey === dcKey ? '...' : 'Kick'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredItems.length)} of{' '}
                {filteredItems.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  Prev
                </button>
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
          </>
        )}
      </div>

      {/* Setup Modal */}
      {showSetupModal &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setShowSetupModal(false)}
          >
            <div
              className="w-full max-w-4xl max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                    <Settings className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Router Setup
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSetupModal(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Search className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={routerSearch}
                      onChange={(e) => setRouterSearch(e.target.value)}
                      placeholder="Search router..."
                      className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: 'all', label: `All (${routers.length})` },
                        { id: 'selected', label: `Selected (${selectedRouterIds.length})` },
                        {
                          id: 'active',
                          label: `Ready (${routers.filter((r) => r.hasCredentials && r.status !== 'inactive').length})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRouterTab(tab.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          routerTab === tab.id
                            ? 'bg-blue-600 text-white'
                            : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {selectedRouterIds.length}/{routers.length} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={selectAllRouters}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {isLoadingRouters ? (
                  <div className="flex items-center justify-center py-8">
                    <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                  </div>
                ) : filteredModalRouters.length === 0 ? (
                  <div className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
                    No routers found.
                  </div>
                ) : (
                  <div className="max-h-60 sm:max-h-72 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {filteredModalRouters.map((r) => {
                      const checked = selectedRouterIds.includes(r.networkDeviceId);
                      const disabled = !r.hasCredentials || r.status === 'inactive';
                      return (
                        <div
                          key={r.networkDeviceId}
                          onClick={() => !disabled && toggleRouter(r.networkDeviceId)}
                          className={`flex items-start gap-2.5 p-2.5 sm:p-3 rounded-xl border transition-all ${
                            disabled
                              ? 'opacity-60 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40'
                              : checked
                                ? 'cursor-pointer border-blue-500/60 bg-blue-50/40 dark:bg-blue-950/20'
                                : 'cursor-pointer border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/30 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                            <ModernCheckbox
                              checked={checked}
                              disabled={disabled}
                              onChange={() => !disabled && toggleRouter(r.networkDeviceId)}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {r.deviceName}
                              </p>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                                  r.status === 'active'
                                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                }`}
                              >
                                {r.status}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {r.managementIp || 'No IP'} · {r.onlineAccounts}/{r.totalAccounts}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Address List
                    </label>
                    <input
                      type="text"
                      value={listName}
                      onChange={(e) => setListName(e.target.value.replace(/[^A-Za-z0-9_-]/g, ''))}
                      placeholder="SECOND_ROUTER_LIST"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Timeout
                    </label>
                    <select
                      value={timeoutValue}
                      onChange={(e) => setTimeoutValue(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    >
                      <option value="00:05:00">5 min</option>
                      <option value="00:10:00">10 min</option>
                      <option value="00:30:00">30 min</option>
                      <option value="01:00:00">1 hour</option>
                    </select>
                  </div>

                  <div>
                    <label className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer select-none">
                      <div className="min-w-0">
                        <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                          Block (Drop)
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {blockEnabled ? 'Drop active' : 'Monitor only'}
                        </span>
                      </div>
                      <div className="relative inline-flex items-center shrink-0">
                        <input
                          type="checkbox"
                          checked={blockEnabled}
                          onChange={(e) => setBlockEnabled(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-10 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-rose-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                      </div>
                    </label>
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 sm:px-5 sm:py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
                  {canManageRules && (
                    <>
                      <button
                        type="button"
                        disabled={isApplyingRules || selectedRouterIds.length === 0}
                        onClick={() => handleApplyRules(true)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                      >
                        <Sliders className="w-4 h-4" />
                        <span>{isApplyingRules ? 'Applying...' : 'Apply Rules'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isApplyingRules || selectedRouterIds.length === 0}
                        onClick={() => handleApplyRules(false)}
                        className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                      >
                        Disable
                      </button>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSetupModal(false)}
                    className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={isScanning || selectedRouterIds.length === 0}
                    onClick={async () => {
                      saveSelectedRouters(selectedRouterIds);
                      await scanRouters(selectedRouterIds, listName, true);
                      setShowSetupModal(false);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
                    <span>{isScanning ? 'Scanning...' : 'Scan'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
