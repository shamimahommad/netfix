import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Server,
  Users,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Search,
  RefreshCw,
  Eye,
  EyeOff,
  ArrowLeft,
  Calendar,
  Layers,
  Check,
  X,
  FileCheck,
  ShieldAlert,
  ChevronRight,
  Filter,
} from 'lucide-react';
import { readSpreadsheetFile } from '@/lib/excel';
import Swal from 'sweetalert2';
import { escapeHtml } from '@/lib/swal';
import { useToastContext } from '@/contexts/ToastContext';
import { useAuthStore } from '@/stores/authStore';
import { networkService } from '@/services/network.service';
import { networkPackagesService } from '@/services/network-packages.service';
import { serviceAreaService } from '@/services/service-area.service';
import { resellerService, Reseller } from '@/services/reseller.service';
import { usersService, ReceivedByOption } from '@/services/users.service';
import {
  importService,
  MikrotikPreviewUser,
  CsvClientRow,
} from '@/services/import.service';
import { NetworkDevice, NetworkPackage } from '@/types/network.types';
import { ServiceArea } from '@/types/service-area.types';
import { BD_DISTRICTS, getThanaNamesForDistrict } from '@/data/bd-districts-thanas';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

type ImportTab = 'mikrotik' | 'csv';

const IMPORT_PREVIEW_PAGE_SIZE = 25;

const getPaginationItems = (current: number, total: number): (number | string)[] => {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, '...', total];
  }
  if (current >= total - 3) {
    return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, '...', current - 1, current, current + 1, '...', total];
};

interface ImportPreviewFooterBarProps {
  currentPage: number;
  totalPages: number;
  totalFiltered: number;
  startIndex: number;
  endIndex: number;
  selectedCount: number;
  totalLoaded: number;
  unitLabel: string;
  clearLabel: string;
  submitLabel: string;
  isSubmitting: boolean;
  onPageChange: (page: number) => void;
  onClear: () => void;
  onSubmit: () => void;
}

function ImportPreviewFooterBar({
  currentPage,
  totalPages,
  totalFiltered,
  startIndex,
  endIndex,
  selectedCount,
  totalLoaded,
  unitLabel,
  clearLabel,
  submitLabel,
  isSubmitting,
  onPageChange,
  onClear,
  onSubmit,
}: ImportPreviewFooterBarProps) {
  const startDisplay = totalFiltered === 0 ? 0 : startIndex + 1;
  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
      <div className="text-xs text-slate-500 dark:text-slate-400">
        Showing <span className="font-semibold text-slate-800 dark:text-slate-200">{startDisplay}</span>–
        <span className="font-semibold text-slate-800 dark:text-slate-200">{endIndex}</span> of{' '}
        <span className="font-semibold text-slate-800 dark:text-slate-200">{totalFiltered}</span> •{' '}
        <span className="font-bold text-slate-900 dark:text-white">{selectedCount}</span> of {totalLoaded}{' '}
        {unitLabel}(s) selected
      </div>

      {totalPages > 1 && (
        <div className="flex items-center flex-wrap gap-1 select-none">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            className="px-2.5 h-8 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Prev
          </button>
          {getPaginationItems(currentPage, totalPages).map((item, idx) =>
            item === '...' ? (
              <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-slate-400">
                …
              </span>
            ) : (
              <button
                key={`page-${item}`}
                type="button"
                onClick={() => onPageChange(Number(item))}
                className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  Number(item) === currentPage
                    ? 'bg-cyan-600 text-white shadow-xs'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {item}
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage >= totalPages}
            className="px-2.5 h-8 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Next Page
          </button>
        </div>
      )}

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onClear}
          className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          {clearLabel}
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={isSubmitting || selectedCount === 0}
          className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold bg-cyan-600 hover:bg-cyan-700 active:bg-cyan-800 text-white shadow-sm transition-all disabled:opacity-50"
        >
          {isSubmitting ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Importing...
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              {submitLabel} ({selectedCount})
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export default function ImportPage() {
  const navigate = useNavigate();
  const toast = useToastContext();
  const { user } = useAuthStore();

  const [activeTab, setActiveTab] = useState<ImportTab>('mikrotik');

  // Common Metadata State
  const [routers, setRouters] = useState<NetworkDevice[]>([]);
  const [packages, setPackages] = useState<NetworkPackage[]>([]);
  const [areas, setAreas] = useState<ServiceArea[]>([]);
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [receivedByOptions, setReceivedByOptions] = useState<ReceivedByOption[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);

  const isSaasAdmin = useMemo(() => {
    const roleVal = String((user as any)?.role_code || (user as any)?.role || '').toLowerCase();
    const typeVal = String((user as any)?.user_type || '').toLowerCase();
    return roleVal === 'saas_admin' || typeVal === 'saas';
  }, [user]);

  const selectableTopupOptions = useMemo(() => {
    if (!isSaasAdmin) return receivedByOptions;
    const tenantOnly = receivedByOptions.filter((o) => o.roleCode !== 'saas_admin');
    return tenantOnly.length > 0 ? tenantOnly : receivedByOptions;
  }, [receivedByOptions, isSaasAdmin]);

  const loggedInDisplayName = useMemo(() => {
    const full = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
    return full || user?.email || 'Logged User';
  }, [user]);

  // -------------------------------------------------------------
  // TAB 1: MIKROTIK PPPOE USERS STATE
  // -------------------------------------------------------------
  const [mtRouterId, setMtRouterId] = useState<string>('');
  const [mtProfiles, setMtProfiles] = useState<string[]>([]);
  const [mtSelectedProfile, setMtSelectedProfile] = useState<string>('-- All Profiles --');
  const [mtImportAs, setMtImportAs] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [mtExpiryDate, setMtExpiryDate] = useState<string>('');
  const [mtInvoiceMonth, setMtInvoiceMonth] = useState<string>(
    new Date().toISOString().slice(0, 7) // YYYY-MM
  );

  // MikroTik Checkboxes (matching demo photos)
  const [mtDoNotOverwrite, setMtDoNotOverwrite] = useState(true);
  const [mtSavePasswords, setMtSavePasswords] = useState(true);
  const [mtHideExisting, setMtHideExisting] = useState(true);
  const [mtGenerateFirstInvoice, setMtGenerateFirstInvoice] = useState(true);
  const [mtResellerAutoMinus, setMtResellerAutoMinus] = useState(true);

  // Additional options
  const [mtTargetReseller, setMtTargetReseller] = useState<string>('admin');
  const [mtTopupByUserId, setMtTopupByUserId] = useState<string>(() => (!isSaasAdmin && user?.user_id ? String(user.user_id) : ''));
  const [mtDefaultArea, setMtDefaultArea] = useState<string>('');
  const [mtDefaultPackage, setMtDefaultPackage] = useState<string>('');
  const [mtDistrict, setMtDistrict] = useState<string>('');
  const [mtThana, setMtThana] = useState<string>('');

  // MikroTik Preview State
  const [mtLoadingPreview, setMtLoadingPreview] = useState(false);
  const [mtPreviewList, setMtPreviewList] = useState<MikrotikPreviewUser[]>([]);
  const [mtSelectedUsers, setMtSelectedUsers] = useState<Record<string, boolean>>({});
  const [mtSearchQuery, setMtSearchQuery] = useState('');
  const [mtStatusFilter, setMtStatusFilter] = useState<'all' | 'new' | 'existing'>('all');
  const [mtShowPasswords, setMtShowPasswords] = useState(false);
  const [mtIsImporting, setMtIsImporting] = useState(false);
  const [mtCurrentPage, setMtCurrentPage] = useState(1);

  // -------------------------------------------------------------
  // TAB 2: CSV / XLSX CLIENTS STATE
  // -------------------------------------------------------------
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [csvImportTarget, setCsvImportTarget] = useState<string>('admin');
  const [csvTopupByUserId, setCsvTopupByUserId] = useState<string>(() => (!isSaasAdmin && user?.user_id ? String(user.user_id) : ''));
  const [csvImportAs, setCsvImportAs] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [csvExpiryDate, setCsvExpiryDate] = useState<string>('');
  const [csvInvoiceMonth, setCsvInvoiceMonth] = useState<string>(
    new Date().toISOString().slice(0, 7) // YYYY-MM
  );
  const [csvCreateFirstInvoice, setCsvCreateFirstInvoice] = useState(true);

  // Additional smart fallbacks
  const [csvDefaultRouter, setCsvDefaultRouter] = useState<string>('');
  const [csvDefaultPackage, setCsvDefaultPackage] = useState<string>('');
  const [csvDefaultArea, setCsvDefaultArea] = useState<string>('');
  const [csvDistrict, setCsvDistrict] = useState<string>('');
  const [csvThana, setCsvThana] = useState<string>('');

  const isAdminRoleCode = (roleCode?: string) =>
    ['admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin', 'saas_admin'].includes(
      (roleCode || '').toLowerCase()
    );

  const mtSelectedTopupOpt = useMemo(
    () => receivedByOptions.find((o) => String(o.userId) === String(mtTopupByUserId)),
    [receivedByOptions, mtTopupByUserId]
  );
  const csvSelectedTopupOpt = useMemo(
    () => receivedByOptions.find((o) => String(o.userId) === String(csvTopupByUserId)),
    [receivedByOptions, csvTopupByUserId]
  );

  const companyTargetLabel = useMemo(() => {
    const adminOpt = selectableTopupOptions.find((o) => isAdminRoleCode(o.roleCode));
    if (adminOpt?.fullName) return `${adminOpt.fullName} (Company Clients)`;
    if (!isSaasAdmin && loggedInDisplayName) return `${loggedInDisplayName} (Company Clients)`;
    return 'Company Clients';
  }, [selectableTopupOptions, isSaasAdmin, loggedInDisplayName]);

  const mtUsesResellerWallet = Boolean(
    mtSelectedTopupOpt && !isAdminRoleCode(mtSelectedTopupOpt.roleCode)
  );
  const csvUsesResellerWallet = Boolean(
    csvSelectedTopupOpt && !isAdminRoleCode(csvSelectedTopupOpt.roleCode)
  );

  // CSV Preview & Rows
  const [csvLoadingPreview, setCsvLoadingPreview] = useState(false);
  const [csvRows, setCsvRows] = useState<CsvClientRow[]>([]);
  const [csvSearchQuery, setCsvSearchQuery] = useState('');
  const [csvStatusFilter, setCsvStatusFilter] = useState<'all' | 'valid' | 'existing' | 'error'>('all');
  const [csvShowPasswords, setCsvShowPasswords] = useState(false);
  const [csvIsImporting, setCsvIsImporting] = useState(false);
  const [csvCurrentPage, setCsvCurrentPage] = useState(1);

  // -------------------------------------------------------------
  // INITIAL METADATA LOADING
  // -------------------------------------------------------------
  useEffect(() => {
    let isMounted = true;
    setIsLoadingMeta(true);

    Promise.allSettled([
      networkService.getNetworkDevices('mikrotik'),
      networkPackagesService.list({ limit: 100 }),
      serviceAreaService.listAreas(),
      resellerService.list(),
      usersService.getReceivedByOptions(),
    ]).then(([devRes, pkgRes, areaRes, resRes, recRes]) => {
      if (!isMounted) return;

      if (devRes.status === 'fulfilled') {
        const deviceList = devRes.value.data || (devRes.value as any).devices || [];
        setRouters(deviceList);
        if (deviceList.length > 0) {
          const firstId = String(deviceList[0].deviceId || deviceList[0].networkDeviceId || (deviceList[0] as any).id);
          setMtRouterId(firstId);
          setCsvDefaultRouter(firstId);
        }
      }

      if (pkgRes.status === 'fulfilled') {
        const pkgList = (pkgRes.value as any)?.data || pkgRes.value?.packages || [];
        setPackages(pkgList);
        if (pkgList.length > 0) {
          const firstPkgId = String(pkgList[0].packageId || pkgList[0].id || '');
          setMtDefaultPackage(firstPkgId);
          setCsvDefaultPackage(firstPkgId);
        }
      }

      if (areaRes.status === 'fulfilled' && areaRes.value) {
        const areaData = areaRes.value.data || (Array.isArray(areaRes.value) ? areaRes.value : []);
        setAreas(Array.isArray(areaData) ? areaData : []);
      }

      if (resRes.status === 'fulfilled' && resRes.value.data) {
        setResellers(resRes.value.data.filter((r) => !isAdminRoleCode(r.role)));
      }

      if (recRes.status === 'fulfilled' && Array.isArray(recRes.value)) {
        setReceivedByOptions(recRes.value);
        const preferredOpt = isSaasAdmin
          ? recRes.value.find((o) => ['admin', 'isp_admin', 'tenant_admin'].includes(o.roleCode)) ||
            recRes.value.find((o) => o.roleCode !== 'saas_admin') ||
            recRes.value[0]
          : recRes.value.find((o) => String(o.userId) === String(user?.user_id)) || recRes.value[0];
        if (preferredOpt) {
          setMtTopupByUserId((prev) => (prev && (!isSaasAdmin || prev !== String(user?.user_id)) ? prev : String(preferredOpt.userId)));
          setCsvTopupByUserId((prev) => (prev && (!isSaasAdmin || prev !== String(user?.user_id)) ? prev : String(preferredOpt.userId)));
        }
      }

      setIsLoadingMeta(false);
    });

    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch MikroTik profiles when selected router changes
  useEffect(() => {
    if (!mtRouterId) {
      setMtProfiles([]);
      return;
    }

    networkService
      .getDeviceProfiles(mtRouterId, 'pppoe')
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          const names = res.data.map((p) => p.name).filter(Boolean);
          setMtProfiles(names);
        } else {
          setMtProfiles([]);
        }
      })
      .catch(() => {
        setMtProfiles([]);
      });
  }, [mtRouterId]);

  // -------------------------------------------------------------
  // MIKROTIK PREVIEW HANDLER
  // -------------------------------------------------------------
  const handleLoadMtPreview = async () => {
    if (!mtRouterId) {
      toast.warning('Please select a router first');
      return;
    }

    setMtLoadingPreview(true);
    try {
      const res = await importService.getMikrotikPreview({
        deviceId: mtRouterId,
        profile: mtSelectedProfile,
        hideExisting: mtHideExisting,
        importAs: mtImportAs,
      });

      if (res.success) {
        setMtPreviewList(res.data || []);
        setMtCurrentPage(1);
        // By default select all new (non-existing) users
        const selectedMap: Record<string, boolean> = {};
        (res.data || []).forEach((u) => {
          if (!u.exists_in_db) {
            selectedMap[u.username] = true;
          }
        });
        setMtSelectedUsers(selectedMap);

        if ((res.data || []).length === 0) {
          toast.info('No PPPoE secrets found on router matching criteria');
        } else {
          toast.success(`Loaded ${res.total} secrets from router (${res.new_count} ready to import)`);
        }
      } else {
        toast.error((res as any)?.message || 'Failed to load secrets preview');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Could not connect to router';
      toast.error(msg);
    } finally {
      setMtLoadingPreview(false);
    }
  };

  // Filtered MikroTik Preview List
  const filteredMtList = useMemo(() => {
    return mtPreviewList.filter((item) => {
      // Status filter
      if (mtStatusFilter === 'new' && item.exists_in_db) return false;
      if (mtStatusFilter === 'existing' && !item.exists_in_db) return false;

      // Search query
      if (mtSearchQuery.trim()) {
        const q = mtSearchQuery.toLowerCase();
        const u = item.username.toLowerCase();
        const n = (item.suggested_name || '').toLowerCase();
        const p = (item.suggested_phone || '').toLowerCase();
        const prof = (item.profile || '').toLowerCase();
        return u.includes(q) || n.includes(q) || p.includes(q) || prof.includes(q);
      }
      return true;
    });
  }, [mtPreviewList, mtStatusFilter, mtSearchQuery]);

  const { sortConfig: mtSort, handleSort: handleMtSort, sortedRows: sortedMtList } = useTableSort(filteredMtList);

  useEffect(() => {
    setMtCurrentPage(1);
  }, [mtStatusFilter, mtSearchQuery]);

  const mtTotalPages = Math.max(1, Math.ceil(sortedMtList.length / IMPORT_PREVIEW_PAGE_SIZE));
  const mtValidPage = Math.min(Math.max(1, mtCurrentPage), mtTotalPages);
  const mtStartIndex = (mtValidPage - 1) * IMPORT_PREVIEW_PAGE_SIZE;
  const mtEndIndex = Math.min(mtStartIndex + IMPORT_PREVIEW_PAGE_SIZE, sortedMtList.length);
  const paginatedMtList = useMemo(
    () => sortedMtList.slice(mtStartIndex, mtEndIndex),
    [sortedMtList, mtStartIndex, mtEndIndex]
  );

  const mtSelectedCount = useMemo(() => {
    return Object.values(mtSelectedUsers).filter(Boolean).length;
  }, [mtSelectedUsers]);

  const handleToggleSelectAllMt = () => {
    const allSelected = filteredMtList.every((u) => mtSelectedUsers[u.username]);
    const updated = { ...mtSelectedUsers };
    filteredMtList.forEach((u) => {
      if (allSelected) {
        delete updated[u.username];
      } else {
        updated[u.username] = true;
      }
    });
    setMtSelectedUsers(updated);
  };

  // Submit MikroTik Import
  const handleConfirmMtImport = async () => {
    const toImport = mtPreviewList.filter((u) => mtSelectedUsers[u.username]);
    if (toImport.length === 0) {
      toast.warning('No users selected for import');
      return;
    }

    const result = await Swal.fire({
      title: 'Confirm MikroTik Import',
      text: `Are you sure you want to import ${toImport.length} PPPoE client(s) into Mugdho?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: `Yes, Import ${toImport.length} Clients`,
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#0ea5e9',
    });

    if (!result.isConfirmed) return;

    setMtIsImporting(true);
    try {
      const res = await importService.confirmMikrotikImport({
        deviceId: mtRouterId,
        importAs: mtImportAs,
        expiryDate: mtImportAs === 'prepaid' ? mtExpiryDate : undefined,
        district: mtDistrict || undefined,
        thana: mtThana || undefined,
        invoiceMonth: mtImportAs === 'postpaid' ? mtInvoiceMonth : undefined,
        generateInvoice: mtGenerateFirstInvoice,
        deductResellerBalance: mtResellerAutoMinus,
        savePasswords: mtSavePasswords,
        doNotOverwriteExisting: mtDoNotOverwrite,
        resellerId: mtTargetReseller === 'admin' ? null : mtTargetReseller,
        topupByUserId: mtTopupByUserId || (!isSaasAdmin && user?.user_id ? String(user.user_id) : null),
        areaId: mtDefaultArea || null,
        defaultPackageId: mtDefaultPackage || null,
        users: toImport.map((u) => ({
          username: u.username,
          password: u.password,
          profile: u.profile,
          name: u.suggested_name,
          phone: u.suggested_phone,
          address: u.suggested_area || u.comment || undefined,
          suggested_code: u.suggested_code,
          suggested_area: u.suggested_area,
          suggested_expiry: u.suggested_expiry,
          packageId: u.matched_package_id || mtDefaultPackage || null,
          caller_id: u.caller_id,
          comment: u.comment,
          disabled: u.disabled,
        })),
      });

      if (res.success) {
        await Swal.fire({
          title: 'Import Completed!',
          html: `<div class="text-left text-sm space-y-1">
            <p class="text-emerald-600 font-semibold">✓ ${res.importedCount} client(s) successfully created.</p>
            ${(res.invoicedCount ?? 0) > 0 ? `<p class="text-cyan-600 font-medium">🧾 ${res.invoicedCount} ${mtUsesResellerWallet ? 'pro-rata activation invoice(s)' : 'zero-amount activation invoice(s) (৳0.00 — no collection/balance change)'} recorded under <strong>${escapeHtml(res.topupByName || loggedInDisplayName)}</strong>.</p>` : ''}
            ${res.skippedCount > 0 ? `<p class="text-amber-600">⚠ ${res.skippedCount} existing client(s) skipped.</p>` : ''}
          </div>`,
          icon: 'success',
          confirmButtonColor: '#0ea5e9',
        });
        // Refresh preview list
        handleLoadMtPreview();
      } else {
        toast.error(res.message || 'Import failed');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to complete import';
      toast.error(msg);
    } finally {
      setMtIsImporting(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 2: CSV / XLSX FILE PROCESSING
  // -------------------------------------------------------------
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'csv' && ext !== 'xlsx') {
      toast.error('Only .xlsx or UTF-8 .csv files are supported. Classic .xls is not supported.');
      return;
    }

    setCsvFile(file);
    setCsvFileName(file.name);
  };

  const handlePreviewCsv = async () => {
    if (!csvFile) {
      toast.warning('Please select a CSV or XLSX file first');
      return;
    }

    setCsvLoadingPreview(true);
    try {
      const rawJson = await readSpreadsheetFile(csvFile);

      if (rawJson.length === 0) {
        toast.warning('The uploaded file is empty');
        setCsvRows([]);
        return;
      }

      // Map column synonyms
      const mappedRows: CsvClientRow[] = rawJson.map((row) => {
        // Find value using synonym keys
        const getVal = (...keys: string[]) => {
          for (const k of keys) {
            for (const rowKey of Object.keys(row)) {
              if (rowKey.toLowerCase().trim() === k.toLowerCase()) {
                return String(row[rowKey] ?? '').trim();
              }
            }
          }
          return '';
        };

        const name = getVal('name', 'full_name', 'client_name', 'customer_name', 'customer name');
        const pppoe_id = getVal('pppoe_id', 'username', 'user_id', 'pppoe_user', 'pppoe', 'id', 'user');
        const pkg = getVal('package', 'plan', 'package_name', 'profile');
        const pppoe_pass = getVal('pppoe_pass', 'password', 'pass', 'pwd');
        const mobile = getVal('mobile', 'phone', 'mobile_no', 'phone_number', 'contact');
        const alternate_mobile = getVal('alternate_mobile', 'alt_phone', 'alt_mobile');
        const address = getVal('address', 'installation_address', 'location');
        const area = getVal('area', 'service_area');
        const zone = getVal('zone', 'zone_name');
        const status = getVal('status', 'state');
        const router = getVal('router', 'server', 'mikrotik');
        const join_date = getVal('join_date', 'connection_date', 'date');
        const expiry_date = getVal('expiry_date', 'expire_date', 'expire date', 'expiry');
        const monthly_bill = getVal('monthly_bill', 'bill', 'price', 'amount');
        const email = getVal('email', 'mail');
        const remarks = getVal('remarks', 'note', 'notes');
        const onu_mac = getVal('onu_mac', 'mac', 'mac_address');
        const ip_address = getVal('ip_address', 'ip');
        const client_code = getVal('client_code', 'code', 'customer_code');

        // Validation
        let isValid = true;
        let error = '';

        if (!name) {
          isValid = false;
          error = 'Missing Name';
        } else if (!pppoe_id) {
          isValid = false;
          error = 'Missing PPPoE ID';
        } else if (!pkg && !csvDefaultPackage) {
          isValid = false;
          error = 'Missing Package';
        }

        return {
          name,
          pppoe_id,
          package: pkg || 'Default Plan',
          pppoe_pass: pppoe_pass || 'pass123',
          mobile: mobile || '',
          alternate_mobile,
          address: address || 'Dhaka, Bangladesh',
          area,
          zone,
          status: status || 'active',
          router: router || '',
          join_date,
          expiry_date,
          monthly_bill,
          email,
          remarks,
          onu_mac,
          ip_address,
          client_code,
          _isValid: isValid,
          _error: error,
          _selected: isValid,
        };
      });

      // Check duplicates within the file itself
      const seenPppoe: Record<string, number> = {};
      mappedRows.forEach((r, idx) => {
        if (r.pppoe_id) {
          const key = r.pppoe_id.toLowerCase();
          if (seenPppoe[key] !== undefined) {
            r._isValid = false;
            r._error = `Duplicate username in file (row #${seenPppoe[key] + 1})`;
            r._selected = false;
          } else {
            seenPppoe[key] = idx;
          }
        }
      });

      setCsvRows(mappedRows);
      setCsvCurrentPage(1);
      toast.success(`Parsed ${mappedRows.length} rows from ${csvFile.name}`);
    } catch (err: any) {
      toast.error('Failed to parse file: ' + (err.message || 'Invalid format'));
    } finally {
      setCsvLoadingPreview(false);
    }
  };

  // Filtered CSV Rows
  const filteredCsvRows = useMemo(() => {
    return csvRows.filter((r) => {
      if (csvStatusFilter === 'valid' && !r._isValid) return false;
      if (csvStatusFilter === 'error' && r._isValid) return false;

      if (csvSearchQuery.trim()) {
        const q = csvSearchQuery.toLowerCase();
        return (
          r.name.toLowerCase().includes(q) ||
          r.pppoe_id.toLowerCase().includes(q) ||
          (r.mobile || '').includes(q) ||
          r.package.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [csvRows, csvStatusFilter, csvSearchQuery]);

  const { sortConfig: csvSort, handleSort: handleCsvSort, sortedRows: sortedCsvRows } = useTableSort(filteredCsvRows);

  useEffect(() => {
    setCsvCurrentPage(1);
  }, [csvStatusFilter, csvSearchQuery]);

  const csvTotalPages = Math.max(1, Math.ceil(sortedCsvRows.length / IMPORT_PREVIEW_PAGE_SIZE));
  const csvValidPage = Math.min(Math.max(1, csvCurrentPage), csvTotalPages);
  const csvStartIndex = (csvValidPage - 1) * IMPORT_PREVIEW_PAGE_SIZE;
  const csvEndIndex = Math.min(csvStartIndex + IMPORT_PREVIEW_PAGE_SIZE, sortedCsvRows.length);
  const paginatedCsvRows = useMemo(
    () => sortedCsvRows.slice(csvStartIndex, csvEndIndex),
    [sortedCsvRows, csvStartIndex, csvEndIndex]
  );

  const csvSelectedCount = useMemo(() => {
    return csvRows.filter((r) => r._selected && r._isValid).length;
  }, [csvRows]);

  const handleToggleCsvRow = (idx: number) => {
    setCsvRows((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], _selected: !next[idx]._selected };
      return next;
    });
  };

  const handleToggleAllCsv = () => {
    const allSelected = filteredCsvRows.every((r) => r._selected);
    const updatedUsernames = new Set(filteredCsvRows.map((r) => r.pppoe_id));

    setCsvRows((prev) =>
      prev.map((r) => {
        if (updatedUsernames.has(r.pppoe_id) && r._isValid) {
          return { ...r, _selected: !allSelected };
        }
        return r;
      })
    );
  };

  // Submit CSV Import
  const handleConfirmCsvImport = async () => {
    const toImport = csvRows.filter((r) => r._selected && r._isValid);
    if (toImport.length === 0) {
      toast.warning('No valid clients selected for import');
      return;
    }

    const result = await Swal.fire({
      title: 'Confirm Customer Import',
      text: `Ready to import ${toImport.length} customer(s) into Mugdho?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: `Yes, Import ${toImport.length} Customers`,
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#0ea5e9',
    });

    if (!result.isConfirmed) return;

    setCsvIsImporting(true);
    try {
      const res = await importService.importBatchClients({
        clients: toImport,
        importTarget: csvImportTarget,
        importAs: csvImportAs,
        expiryDate: csvImportAs === 'prepaid' ? csvExpiryDate : undefined,
        invoiceMonth: csvImportAs === 'postpaid' ? csvInvoiceMonth : undefined,
        createInvoice: csvCreateFirstInvoice,
        topupByUserId: csvTopupByUserId || (!isSaasAdmin && user?.user_id ? String(user.user_id) : null),
        defaultDeviceId: csvDefaultRouter || undefined,
        defaultPackageId: csvDefaultPackage || undefined,
        defaultAreaId: csvDefaultArea || undefined,
        district: csvDistrict || undefined,
        thana: csvThana || undefined,
      });

      if (res.success) {
        await Swal.fire({
          title: 'Batch Import Complete!',
          html: `<div class="text-left text-sm space-y-1">
            <p class="text-emerald-600 font-semibold">✓ ${res.importedCount} client(s) successfully created.</p>
            ${(res.invoicedCount ?? 0) > 0 ? `<p class="text-cyan-600 font-medium">🧾 ${res.invoicedCount} ${csvUsesResellerWallet ? 'pro-rata activation invoice(s)' : 'zero-amount activation invoice(s) (৳0.00 — no collection/balance change)'} recorded under <strong>${escapeHtml(res.topupByName || loggedInDisplayName)}</strong>.</p>` : ''}
            ${res.skippedCount > 0 ? `<p class="text-amber-600">⚠ ${res.skippedCount} client(s) skipped (duplicates/errors).</p>` : ''}
          </div>`,
          icon: 'success',
          confirmButtonColor: '#0ea5e9',
        });
        // Clear preview
        setCsvRows([]);
        setCsvFile(null);
        setCsvFileName('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        toast.error(res.message || 'Batch import failed');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to import clients';
      toast.error(msg);
    } finally {
      setCsvIsImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header with Tab Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-sm transition-all">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500/15 via-blue-500/10 to-indigo-500/5 text-cyan-600 dark:text-cyan-400 border border-cyan-100 dark:border-cyan-900/50 flex items-center justify-center shrink-0 shadow-sm">
              {activeTab === 'mikrotik' ? (
                <Download className="w-6 h-6" />
              ) : (
                <Upload className="w-6 h-6" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {activeTab === 'mikrotik' ? 'Import MikroTik PPPoE Users' : 'Import clients'}
                </h1>
                <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-cyan-100 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300">
                  Settings
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {activeTab === 'mikrotik'
                  ? 'Directly sync and onboard PPPoE secrets from connected MikroTik routers'
                  : 'Bulk upload customers and subscriptions via Excel (.xlsx) or CSV file'}
              </p>
            </div>
          </div>

          {/* Top Actions: Templates (for CSV) & Tab Switcher */}
          <div className="flex flex-wrap items-center gap-2.5">
            {activeTab === 'csv' && (
              <>
                <button
                  type="button"
                  onClick={() => importService.downloadCsvTemplate()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  CSV template
                </button>
                <button
                  type="button"
                  onClick={() => importService.downloadXlsxTemplate()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  XLSX template
                </button>
              </>
            )}

            {/* Tab Pill Buttons */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setActiveTab('mikrotik')}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  activeTab === 'mikrotik'
                    ? 'bg-white dark:bg-slate-900 text-cyan-600 dark:text-cyan-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Server className="w-3.5 h-3.5" />
                MikroTik PPPoE
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('csv')}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  activeTab === 'csv'
                    ? 'bg-white dark:bg-slate-900 text-cyan-600 dark:text-cyan-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                CSV / XLSX File
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: MIKROTIK PPPOE USERS (Matching Photo 1 & 2)       */}
      {/* ========================================================= */}
      {activeTab === 'mikrotik' && (
        <div className="space-y-6">
          {/* MikroTik Configuration Form Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-5 pb-3 border-b border-slate-100 dark:border-slate-800">
              <Download className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Import MikroTik PPPoE Users
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Router Dropdown */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Router <span className="text-rose-500">*</span>
                </label>
                <select
                  value={mtRouterId}
                  onChange={(e) => setMtRouterId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  {routers.length === 0 ? (
                    <option value="">No routers available</option>
                  ) : (
                    routers.map((r) => {
                      const rId = String(r.deviceId || r.networkDeviceId || (r as any).id);
                      return (
                        <option key={rId} value={rId}>
                          {r.deviceName} ({r.managementIp})
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              {/* Profile / Package (Optional) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Profile / Package (Optional)
                </label>
                <select
                  value={mtSelectedProfile}
                  onChange={(e) => setMtSelectedProfile(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  <option value="-- All Profiles --">-- All Profiles --</option>
                  {mtProfiles.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* Import as: Prepaid / Postpaid */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Import as
                </label>
                <select
                  value={mtImportAs}
                  onChange={(e) => setMtImportAs(e.target.value as 'prepaid' | 'postpaid')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  <option value="prepaid">Prepaid</option>
                  <option value="postpaid">Postpaid</option>
                </select>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                  Reseller imports are always prepaid.
                </p>
              </div>
            </div>

            {/* Dynamic Expiry Date / Invoice Month Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-4">
              {mtImportAs === 'prepaid' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Expiry Date (Optional)
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      value={mtExpiryDate}
                      onChange={(e) => setMtExpiryDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                    />
                  </div>
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 font-medium">
                    If left blank, all imported customers will be added with &quot;Expired&quot; status.
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Invoice Month
                  </label>
                  <input
                    type="month"
                    value={mtInvoiceMonth}
                    onChange={(e) => setMtInvoiceMonth(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  />
                </div>
              )}

              {/* Assign to Reseller (Optional) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Import target (reseller)
                </label>
                <select
                  value={mtTargetReseller}
                  onChange={(e) => setMtTargetReseller(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  <option value="admin">{companyTargetLabel}</option>
                  {resellers.map((r) => (
                    <option key={r.userId} value={r.userId}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Service Area (Optional) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Default Area (Optional)
                </label>
                <select
                  value={mtDefaultArea}
                  onChange={(e) => setMtDefaultArea(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  <option value="">-- No Default Area --</option>
                  {areas.map((a) => (
                    <option key={a.serviceAreaId} value={a.serviceAreaId}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* District, Thana/Upazila & Top-up By Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  District (Optional)
                </label>
                <select
                  value={mtDistrict}
                  onChange={(e) => {
                    setMtDistrict(e.target.value);
                    setMtThana('');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  <option value="">-- Select District (Optional) --</option>
                  {BD_DISTRICTS.map((d) => (
                    <option key={d.districtEn} value={d.districtEn}>
                      {d.districtEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Thana / Upazila (Optional)
                </label>
                <select
                  value={mtThana}
                  onChange={(e) => setMtThana(e.target.value)}
                  disabled={!mtDistrict}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="">{mtDistrict ? '-- Select Thana/Upazila --' : '-- Select District First --'}</option>
                  {mtDistrict &&
                    getThanaNamesForDistrict(mtDistrict).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Top-up / Activated By (Invoice &amp; Logs)
                </label>
                <select
                  value={mtTopupByUserId}
                  onChange={(e) => setMtTopupByUserId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                >
                  {selectableTopupOptions.length === 0 ? (
                    <option value={!isSaasAdmin && user?.user_id ? String(user.user_id) : ''}>
                      {isSaasAdmin ? 'ISP Admin (Auto Assigned)' : `${loggedInDisplayName} (Logged User)`}
                    </option>
                  ) : (
                    selectableTopupOptions.map((opt) => (
                      <option key={opt.userId} value={opt.userId}>
                        {opt.fullName}
                        {String(opt.userId) === String(user?.user_id) ? ' — Logged User' : ''}
                      </option>
                    ))
                  )}
                </select>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                  Invoices &amp; top-up logs will be recorded in this user&apos;s name (Logged: {loggedInDisplayName}).
                </p>
              </div>
            </div>

            {/* Checkboxes matching Photo 1 & Photo 2 */}
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700 dark:text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={mtDoNotOverwrite}
                  onChange={(e) => setMtDoNotOverwrite(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <span>Do not overwrite existing client name/mobile</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700 dark:text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={mtSavePasswords}
                  onChange={(e) => setMtSavePasswords(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <span>Save PPPoE passwords</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700 dark:text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={mtGenerateFirstInvoice}
                  onChange={(e) => setMtGenerateFirstInvoice(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <span>
                  {mtUsesResellerWallet
                    ? 'Generate pro-rata activation invoice (by expiry days, deducts from selected user balance)'
                    : 'Generate zero-amount activation invoice (৳0.00, expiry-date wise, no collection/balance)'}
                </span>
              </label>

              {mtImportAs === 'postpaid' && (
                <label className="flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700 dark:text-slate-300 select-none">
                  <input
                    type="checkbox"
                    checked={mtResellerAutoMinus}
                    onChange={(e) => setMtResellerAutoMinus(e.target.checked)}
                    className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <span>For reseller import, auto minus reseller balance with first invoice</span>
                </label>
              )}

              <label className="flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700 dark:text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={mtHideExisting}
                  onChange={(e) => setMtHideExisting(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <span>Hide clients that already exist in software</span>
              </label>
            </div>

            {/* Load Preview Button */}
            <div className="mt-6">
              <button
                type="button"
                onClick={handleLoadMtPreview}
                disabled={mtLoadingPreview || !mtRouterId}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm bg-cyan-600 hover:bg-cyan-700 active:bg-cyan-800 text-white shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {mtLoadingPreview ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Querying MikroTik Router...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Load Preview
                  </>
                )}
              </button>
            </div>
          </div>

          {/* MikroTik Preview Table Section */}
          {mtPreviewList.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              {/* Stats overview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Secrets Found</p>
                  <p className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                    {mtPreviewList.length}
                  </p>
                </div>
                <div className="bg-emerald-50 dark:bg-emerald-950/30 p-3.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50">
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">Ready to Import</p>
                  <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {mtPreviewList.filter((u) => !u.exists_in_db).length}
                  </p>
                </div>
                <div className="bg-amber-50 dark:bg-amber-950/30 p-3.5 rounded-xl border border-amber-100 dark:border-amber-900/50">
                  <p className="text-xs text-amber-600 dark:text-amber-400">Already in Software</p>
                  <p className="text-lg font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                    {mtPreviewList.filter((u) => u.exists_in_db).length}
                  </p>
                </div>
                <div className="bg-cyan-50 dark:bg-cyan-950/30 p-3.5 rounded-xl border border-cyan-100 dark:border-cyan-900/50">
                  <p className="text-xs text-cyan-600 dark:text-cyan-400">Selected to Import</p>
                  <p className="text-lg font-bold text-cyan-700 dark:text-cyan-300 mt-0.5">
                    {mtSelectedCount}
                  </p>
                </div>
              </div>

              {/* Search & Filter Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search by username, name, phone, profile..."
                    value={mtSearchQuery}
                    onChange={(e) => setMtSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMtShowPasswords(!mtShowPasswords)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    {mtShowPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {mtShowPasswords ? 'Hide Passwords' : 'Show Passwords'}
                  </button>

                  <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setMtStatusFilter('all')}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        mtStatusFilter === 'all'
                          ? 'bg-white dark:bg-slate-900 text-cyan-600 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      All ({mtPreviewList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMtStatusFilter('new')}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        mtStatusFilter === 'new'
                          ? 'bg-white dark:bg-slate-900 text-emerald-600 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      New ({mtPreviewList.filter((u) => !u.exists_in_db).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMtStatusFilter('existing')}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        mtStatusFilter === 'existing'
                          ? 'bg-white dark:bg-slate-900 text-amber-600 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Existing ({mtPreviewList.filter((u) => u.exists_in_db).length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleSelectAllMt}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    {filteredMtList.every((u) => mtSelectedUsers[u.username]) ? 'Deselect All' : 'Select All'}
                  </button>
                </div>
              </div>

              {/* Data Table */}
              <div className="overflow-x-auto border border-slate-200/80 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-semibold border-b border-slate-200/80 dark:border-slate-800">
                    <tr>
                      <th className="p-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={filteredMtList.length > 0 && filteredMtList.every((u) => mtSelectedUsers[u.username])}
                          onChange={handleToggleSelectAllMt}
                          className="rounded text-cyan-600 focus:ring-cyan-500"
                        />
                      </th>
                      <th className="p-3 w-12 text-center">SL</th>
                      <SortableTableHeader label="Status" sortKey="exists_in_db" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="PPPoE Username" sortKey="username" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="Password" sortKey="password" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="Customer Name" sortKey="suggested_name" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="Mobile" sortKey="suggested_phone" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="MikroTik Profile" sortKey="profile" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="Matched Package" sortKey="matched_package_name" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                      <SortableTableHeader label="Address (Comment)" sortKey="comment" currentSort={mtSort} onSort={handleMtSort} className="p-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {paginatedMtList.map((u, idx) => {
                      const isSelected = Boolean(mtSelectedUsers[u.username]);
                      return (
                        <tr
                          key={u.username}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                            isSelected ? 'bg-cyan-50/40 dark:bg-cyan-950/20' : ''
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() =>
                                setMtSelectedUsers((prev) => ({
                                  ...prev,
                                  [u.username]: !prev[u.username],
                                }))
                              }
                              className="rounded text-cyan-600 focus:ring-cyan-500"
                            />
                          </td>
                          <td className="p-3 text-center font-mono text-slate-400">
                            {mtStartIndex + idx + 1}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {u.exists_in_db ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="w-3 h-3" />
                                In Software ({u.existing_info?.customer_code})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                                <Check className="w-3 h-3" />
                                Ready to Import
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">
                            {u.username}
                          </td>
                          <td className="p-3 font-mono text-slate-500 dark:text-slate-400">
                            {mtShowPasswords ? u.password || '—' : '••••••••'}
                          </td>
                          <td className="p-3">
                            <div>
                              <div className="font-medium text-slate-800 dark:text-slate-200">{u.suggested_name || '—'}</div>
                              {u.suggested_code && (
                                <span className="text-[11px] text-cyan-600 dark:text-cyan-400 font-mono">ID: {u.suggested_code}</span>
                              )}
                            </div>
                          </td>
                          <td className="p-3">
                            <div>
                              <div>{u.suggested_phone || '—'}</div>
                              {u.suggested_area && (
                                <span className="text-[11px] text-slate-400">{u.suggested_area}</span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 font-medium text-slate-700 dark:text-slate-200">
                            {u.profile}
                          </td>
                          <td className="p-3">
                            {u.matched_package_name ? (
                              <span className="text-cyan-600 dark:text-cyan-400 font-semibold">
                                {u.matched_package_name} ({u.matched_package_price} ৳)
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Fallback Plan</span>
                            )}
                          </td>
                          <td className="p-3 text-slate-400 truncate max-w-xs" title={u.comment}>
                            {u.comment || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination & Submit Bar */}
              <ImportPreviewFooterBar
                currentPage={mtValidPage}
                totalPages={mtTotalPages}
                totalFiltered={sortedMtList.length}
                startIndex={mtStartIndex}
                endIndex={mtEndIndex}
                selectedCount={mtSelectedCount}
                totalLoaded={mtPreviewList.length}
                unitLabel="user"
                clearLabel="Clear Preview"
                submitLabel="Confirm & Import"
                isSubmitting={mtIsImporting}
                onPageChange={setMtCurrentPage}
                onClear={() => {
                  setMtPreviewList([]);
                  setMtCurrentPage(1);
                }}
                onSubmit={handleConfirmMtImport}
              />
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: CSV / XLSX CLIENTS IMPORT (Matching Photo 3 & 4)   */}
      {/* ========================================================= */}
      {activeTab === 'csv' && (
        <div className="space-y-6">
          {/* Main 2-Column Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Import Form Card (lg:col-span-8) */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <Upload className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Import clients
                </h2>
              </div>

              {/* CSV / XLSX File Input */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  CSV / XLSX file
                </label>
                <div className="flex items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={handleFileSelect}
                    className="block w-full text-xs text-slate-500 dark:text-slate-400 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-cyan-50 dark:file:bg-cyan-950/50 file:text-cyan-700 dark:file:text-cyan-300 hover:file:bg-cyan-100 dark:hover:file:bg-cyan-900/60 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-950 cursor-pointer"
                  />
                  {csvFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setCsvFile(null);
                        setCsvFileName('');
                        setCsvRows([]);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="p-2.5 rounded-xl border border-rose-200 dark:border-rose-900/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      title="Clear file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-2 leading-relaxed">
                  Required columns: <span className="font-mono text-slate-600 dark:text-slate-300">name, pppoe_id, package</span>. Use .xlsx or UTF-8 CSV. Classic Excel 97–2003 <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded text-rose-500">.xls</code> is not supported — Save As .xlsx. Synonyms: username, plan, phone, mobile, address.
                </p>
              </div>

              {/* Import target (reseller) & Top-up / Activated By */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Import target (reseller)
                  </label>
                  <select
                    value={csvImportTarget}
                    onChange={(e) => setCsvImportTarget(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  >
                    <option value="admin">{companyTargetLabel}</option>
                    {resellers.map((r) => (
                      <option key={r.userId} value={r.userId}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                    Assigns imported clients to the selected reseller. Reseller imports are always prepaid.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Top-up / Activated By (Invoice &amp; Logs)
                  </label>
                  <select
                    value={csvTopupByUserId}
                    onChange={(e) => setCsvTopupByUserId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  >
                    {selectableTopupOptions.length === 0 ? (
                      <option value={!isSaasAdmin && user?.user_id ? String(user.user_id) : ''}>
                        {isSaasAdmin ? 'ISP Admin (Auto Assigned)' : `${loggedInDisplayName} (Logged User)`}
                      </option>
                    ) : (
                      selectableTopupOptions.map((opt) => (
                        <option key={opt.userId} value={opt.userId}>
                          {opt.fullName}
                          {String(opt.userId) === String(user?.user_id) ? ' — Logged User' : ''}
                        </option>
                      ))
                    )}
                  </select>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                    Invoices &amp; logs will show in this user&apos;s name (Logged: {loggedInDisplayName}).
                  </p>
                </div>
              </div>

              {/* Import as: Prepaid / Postpaid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Import as
                  </label>
                  <select
                    value={csvImportAs}
                    onChange={(e) => setCsvImportAs(e.target.value as 'prepaid' | 'postpaid')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  >
                    <option value="prepaid">Prepaid</option>
                    <option value="postpaid">Postpaid</option>
                  </select>
                </div>

                {csvImportAs === 'prepaid' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Expiry date (optional)
                    </label>
                    <input
                      type="date"
                      value={csvExpiryDate}
                      onChange={(e) => setCsvExpiryDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                    />
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                      Applied to all rows when set. Per-row expiry_date in the file is used when this is empty.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Invoice month
                    </label>
                    <input
                      type="month"
                      value={csvInvoiceMonth}
                      onChange={(e) => setCsvInvoiceMonth(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                    />
                  </div>
                )}
              </div>

              {/* Top-up / First Invoice Checkbox */}
              <div className="pt-2">
                <label className="flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700 dark:text-slate-300 select-none">
                  <input
                    type="checkbox"
                    checked={csvCreateFirstInvoice}
                    onChange={(e) => setCsvCreateFirstInvoice(e.target.checked)}
                    className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <span>
                    {csvUsesResellerWallet
                      ? 'Create pro-rata activation invoice (by expiry days, deducts from selected user balance)'
                      : 'Create zero-amount activation invoice (৳0.00, expiry-date wise, no collection/balance)'}
                  </span>
                </label>
              </div>

              {/* District & Thana/Upazila (Optional) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    District (Optional)
                  </label>
                  <select
                    value={csvDistrict}
                    onChange={(e) => {
                      setCsvDistrict(e.target.value);
                      setCsvThana('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  >
                    <option value="">-- Select District (Optional) --</option>
                    {BD_DISTRICTS.map((d) => (
                      <option key={d.districtEn} value={d.districtEn}>
                        {d.districtEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Thana / Upazila (Optional)
                  </label>
                  <select
                    value={csvThana}
                    onChange={(e) => setCsvThana(e.target.value)}
                    disabled={!csvDistrict}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <option value="">{csvDistrict ? '-- Select Thana/Upazila --' : '-- Select District First --'}</option>
                    {csvDistrict &&
                      getThanaNamesForDistrict(csvDistrict).map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Fallback Defaults (Smart ISP feature) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Default Router (Fallback)
                  </label>
                  <select
                    value={csvDefaultRouter}
                    onChange={(e) => setCsvDefaultRouter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {routers.map((r) => {
                      const rId = String(r.deviceId || r.networkDeviceId || (r as any).id);
                      return (
                        <option key={rId} value={rId}>
                          {r.deviceName}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Default Package (Fallback)
                  </label>
                  <select
                    value={csvDefaultPackage}
                    onChange={(e) => setCsvDefaultPackage(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {packages.map((p) => {
                      const pId = String((p as any).packageId || p.id || '');
                      const pName = (p as any).packageName || p.name || p.profileName || 'Package';
                      return (
                        <option key={pId} value={pId}>
                          {pName} ({p.price} ৳)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Default Area (Fallback)
                  </label>
                  <select
                    value={csvDefaultArea}
                    onChange={(e) => setCsvDefaultArea(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- Optional --</option>
                    {areas.map((a) => (
                      <option key={a.serviceAreaId} value={a.serviceAreaId}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Preview import Button */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handlePreviewCsv}
                  disabled={csvLoadingPreview || !csvFile}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm bg-cyan-600 hover:bg-cyan-700 active:bg-cyan-800 text-white shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {csvLoadingPreview ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Parsing file...
                    </>
                  ) : (
                    <>
                      <FileCheck className="w-4 h-4" />
                      Preview import
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Right Column: Format Card (lg:col-span-4) (Matching Photo 3 & 4) */}
            <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Format</h3>
              <div className="space-y-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Required:</span>{' '}
                  <span className="font-mono text-cyan-600 dark:text-cyan-400">name, pppoe_id, package</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Optional:</span>{' '}
                  <span className="font-mono text-slate-500 dark:text-slate-400 text-[11px] leading-5">
                    client_code, pppoe_pass, mobile, alternate_mobile, address, area, zone, status, router, join_date, expiry_date, monthly_bill, email, remarks, onu_mac, ip_address
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Dates:</span>{' '}
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    YYYY-MM-DD, DD/MM/YYYY, or DD/MM/YY.
                  </span>
                </div>
                <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/40 rounded-xl text-amber-700 dark:text-amber-300 text-[11px] leading-5">
                  Duplicate client_code / pppoe_id (in file or DB) are rejected at preview.
                </div>
              </div>
            </div>
          </div>

          {/* CSV Preview Table Section */}
          {csvRows.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              {/* Metric stats */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Rows in File</p>
                  <p className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                    {csvRows.length}
                  </p>
                </div>
                <div className="bg-emerald-50 dark:bg-emerald-950/30 p-3.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50">
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">Valid to Import</p>
                  <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {csvRows.filter((r) => r._isValid).length}
                  </p>
                </div>
                <div className="bg-rose-50 dark:bg-rose-950/30 p-3.5 rounded-xl border border-rose-100 dark:border-rose-900/50">
                  <p className="text-xs text-rose-600 dark:text-rose-400">Invalid / Errors</p>
                  <p className="text-lg font-bold text-rose-700 dark:text-rose-300 mt-0.5">
                    {csvRows.filter((r) => !r._isValid).length}
                  </p>
                </div>
                <div className="bg-cyan-50 dark:bg-cyan-950/30 p-3.5 rounded-xl border border-cyan-100 dark:border-cyan-900/50">
                  <p className="text-xs text-cyan-600 dark:text-cyan-400">Selected for Import</p>
                  <p className="text-lg font-bold text-cyan-700 dark:text-cyan-300 mt-0.5">
                    {csvSelectedCount}
                  </p>
                </div>
              </div>

              {/* Search & Actions Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search preview rows..."
                    value={csvSearchQuery}
                    onChange={(e) => setCsvSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCsvShowPasswords(!csvShowPasswords)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    {csvShowPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {csvShowPasswords ? 'Hide Passwords' : 'Show Passwords'}
                  </button>

                  <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setCsvStatusFilter('all')}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        csvStatusFilter === 'all'
                          ? 'bg-white dark:bg-slate-900 text-cyan-600 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      All ({csvRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvStatusFilter('valid')}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        csvStatusFilter === 'valid'
                          ? 'bg-white dark:bg-slate-900 text-emerald-600 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Valid ({csvRows.filter((r) => r._isValid).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvStatusFilter('error')}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        csvStatusFilter === 'error'
                          ? 'bg-white dark:bg-slate-900 text-rose-600 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Errors ({csvRows.filter((r) => !r._isValid).length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleAllCsv}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    {filteredCsvRows.every((r) => r._selected) ? 'Deselect All' : 'Select All Valid'}
                  </button>
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto border border-slate-200/80 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-semibold border-b border-slate-200/80 dark:border-slate-800">
                    <tr>
                      <th className="p-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={filteredCsvRows.length > 0 && filteredCsvRows.every((r) => r._selected)}
                          onChange={handleToggleAllCsv}
                          className="rounded text-cyan-600 focus:ring-cyan-500"
                        />
                      </th>
                      <th className="p-3 w-12 text-center">SL</th>
                      <SortableTableHeader label="Status" sortKey="_isValid" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Customer Name" sortKey="name" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="PPPoE ID" sortKey="pppoe_id" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Password" sortKey="pppoe_pass" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Package / Plan" sortKey="package" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Mobile" sortKey="mobile" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Area / Zone" sortKey="area" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Address" sortKey="address" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                      <SortableTableHeader label="Expiry Date" sortKey="expiry_date" currentSort={csvSort} onSort={handleCsvSort} className="p-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {paginatedCsvRows.map((r, i) => {
                      const isSelected = Boolean(r._selected);
                      const origIdx = csvRows.indexOf(r);
                      return (
                        <tr
                          key={origIdx >= 0 ? origIdx : i}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                            !r._isValid
                              ? 'bg-rose-50/30 dark:bg-rose-950/20'
                              : isSelected
                              ? 'bg-cyan-50/40 dark:bg-cyan-950/20'
                              : ''
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={!r._isValid}
                              onChange={() => handleToggleCsvRow(origIdx >= 0 ? origIdx : i)}
                              className="rounded text-cyan-600 focus:ring-cyan-500 disabled:opacity-30"
                            />
                          </td>
                          <td className="p-3 text-center font-mono text-slate-400">
                            {csvStartIndex + i + 1}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {r._isValid ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                                <Check className="w-3 h-3" />
                                Valid
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300"
                                title={r._error}
                              >
                                <X className="w-3 h-3" />
                                {r._error || 'Error'}
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">
                            {r.name || '—'}
                          </td>
                          <td className="p-3 font-mono font-medium text-cyan-600 dark:text-cyan-400">
                            {r.pppoe_id || '—'}
                          </td>
                          <td className="p-3 font-mono text-slate-500 dark:text-slate-400">
                            {csvShowPasswords ? r.pppoe_pass || 'pass123' : '••••••••'}
                          </td>
                          <td className="p-3 font-medium text-slate-700 dark:text-slate-200">
                            {r.package}
                          </td>
                          <td className="p-3">{r.mobile || '—'}</td>
                          <td className="p-3">
                            {r.area ? (
                              <span>
                                {r.area} {r.zone ? `(${r.zone})` : ''}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-3 truncate max-w-xs text-slate-500">{r.address || '—'}</td>
                          <td className="p-3 whitespace-nowrap">{r.expiry_date || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination & Submit Bar */}
              <ImportPreviewFooterBar
                currentPage={csvValidPage}
                totalPages={csvTotalPages}
                totalFiltered={sortedCsvRows.length}
                startIndex={csvStartIndex}
                endIndex={csvEndIndex}
                selectedCount={csvSelectedCount}
                totalLoaded={csvRows.length}
                unitLabel="client"
                clearLabel="Clear File"
                submitLabel="Confirm & Import"
                isSubmitting={csvIsImporting}
                onPageChange={setCsvCurrentPage}
                onClear={() => {
                  setCsvRows([]);
                  setCsvFile(null);
                  setCsvFileName('');
                  setCsvCurrentPage(1);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                onSubmit={handleConfirmCsvImport}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

