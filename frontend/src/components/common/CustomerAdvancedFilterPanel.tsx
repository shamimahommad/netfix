import { Filter } from 'lucide-react';
import { formatCustomerIdDisplay } from '@/lib/formatCustomerId';

export interface CustomerAdvancedFilters {
  area: string;
  subArea: string;
  packageName: string;
  serverName: string;
  owner: string;
  onlineStatus: '' | 'online' | 'offline';
  billingStatus: string;
  protocol: string;
  balance: '' | 'due' | 'advance' | 'clear';
  expiryFrom: string;
  expiryTo: string;
}

export const EMPTY_ADVANCED_FILTERS: CustomerAdvancedFilters = {
  area: '',
  subArea: '',
  packageName: '',
  serverName: '',
  owner: '',
  onlineStatus: '',
  billingStatus: '',
  protocol: '',
  balance: '',
  expiryFrom: '',
  expiryTo: '',
};

export interface DerivedCustomerFilterOptions {
  areas: string[];
  subAreas: string[];
  packages: string[];
  servers: string[];
  protocols: string[];
  hasDirect: boolean;
  owners: Array<{ value: string; label: string }>;
}

/**
 * Determine whether a customer record belongs directly to the signed-in operator
 * rather than a downline reseller or sub-reseller.
 */
export function isDirectCustomerOwner(customer: any, currentUserId?: string | number | null): boolean {
  const ownerId = customer?.owner_id ?? customer?.ownerId;
  return Boolean(
    customer?.is_direct ??
      customer?.isDirect ??
      (currentUserId && ownerId && String(ownerId) === String(currentUserId))
  );
}

/** Count how many advanced filters are currently active. */
export function countActiveAdvancedFilters(
  filters: CustomerAdvancedFilters,
  lockOnlineFilter: boolean = false
): number {
  let count = 0;
  if (filters.area) count++;
  if (filters.subArea) count++;
  if (filters.packageName) count++;
  if (filters.serverName) count++;
  if (filters.owner) count++;
  if (filters.onlineStatus && !lockOnlineFilter) count++;
  if (filters.billingStatus) count++;
  if (filters.protocol) count++;
  if (filters.balance) count++;
  if (filters.expiryFrom || filters.expiryTo) count++;
  return count;
}

/**
 * Derive sorted dropdown filter options strictly from the accessible in-memory dataset,
 * preserving multi-tenant and downward reseller hierarchy isolation.
 */
export function deriveCustomerFilterOptions(
  customers: any[],
  selectedArea: string,
  currentUserId?: string | number | null
): DerivedCustomerFilterOptions {
  const areaSet = new Set<string>();
  const subAreaSet = new Set<string>();
  const packageSet = new Set<string>();
  const serverSet = new Set<string>();
  const protocolSet = new Set<string>();
  const ownerMap = new Map<string, string>();
  let hasDirect = false;

  for (let i = 0; i < customers.length; i++) {
    const c = customers[i];
    const areaName = c.area_name || c.area || '';
    const subAreaName = c.sub_area_name || c.subArea || '';
    const pkgName = c.package_name || c.packageName || '';
    const srvName = c.server_name || c.serverName || '';
    const proto = c.protocol || '';

    if (areaName) areaSet.add(areaName);
    if (subAreaName && (!selectedArea || areaName === selectedArea)) {
      subAreaSet.add(subAreaName);
    }
    if (pkgName) packageSet.add(pkgName);
    if (srvName) serverSet.add(srvName);
    if (proto) protocolSet.add(String(proto).toLowerCase());

    if (isDirectCustomerOwner(c, currentUserId)) {
      hasDirect = true;
    } else {
      const ownerName = c.owner_name || c.ownerName;
      if (ownerName) {
        const ownerKey = String(c.owner_id ?? c.ownerId ?? ownerName);
        if (!ownerMap.has(ownerKey)) {
          ownerMap.set(ownerKey, ownerName);
        }
      }
    }
  }

  const sortAlpha = (arr: string[]) => arr.sort((a, b) => a.localeCompare(b));
  return {
    areas: sortAlpha(Array.from(areaSet)),
    subAreas: sortAlpha(Array.from(subAreaSet)),
    packages: sortAlpha(Array.from(packageSet)),
    servers: sortAlpha(Array.from(serverSet)),
    protocols: sortAlpha(Array.from(protocolSet)),
    hasDirect,
    owners: Array.from(ownerMap.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}

export interface FilterCustomerListParams {
  search?: string;
  statusFilter?: string;
  filters: CustomerAdvancedFilters;
  lockOnlineFilter?: boolean;
  currentUserId?: string | number | null;
}

/** Filter customer or billing account rows against search, status, and advanced criteria. */
export function filterCustomerList<T = any>(
  customers: T[],
  { search = '', statusFilter = '', filters, lockOnlineFilter = false, currentUserId }: FilterCustomerListParams
): T[] {
  const q = search.trim().toLowerCase();
  const hasAdvanced = countActiveAdvancedFilters(filters, lockOnlineFilter) > 0;
  if (!q && !statusFilter && !hasAdvanced) {
    return customers;
  }

  return customers.filter((raw: any) => {
    const c = raw as any;
    const areaName = c.area_name || c.area || '';
    const subAreaName = c.sub_area_name || c.subArea || '';
    const pkgName = c.package_name || c.packageName || '';
    const srvName = c.server_name || c.serverName || '';
    const billingStatusRaw = c.billing_status || c.billingStatus || '';

    if (statusFilter && (c.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
      return false;
    }
    if (filters.area && areaName !== filters.area) return false;
    if (filters.subArea && subAreaName !== filters.subArea) return false;
    if (filters.packageName && pkgName !== filters.packageName) return false;
    if (filters.serverName && srvName !== filters.serverName) return false;

    if (filters.owner) {
      if (filters.owner === '__direct__') {
        if (!isDirectCustomerOwner(c, currentUserId)) return false;
      } else {
        if (isDirectCustomerOwner(c, currentUserId)) return false;
        const ownerName = c.owner_name || c.ownerName || '';
        const ownerKey = String(c.owner_id ?? c.ownerId ?? ownerName);
        if (ownerKey !== filters.owner) return false;
      }
    }

    if (filters.onlineStatus && !lockOnlineFilter) {
      const isOnline = Boolean(c.online_status ?? c.onlineStatus);
      if (filters.onlineStatus === 'online' && !isOnline) return false;
      if (filters.onlineStatus === 'offline' && isOnline) return false;
    }

    if (filters.billingStatus && billingStatusRaw.toLowerCase() !== filters.billingStatus.toLowerCase()) {
      return false;
    }

    if (filters.protocol && (c.protocol || '').toLowerCase() !== filters.protocol.toLowerCase()) {
      return false;
    }

    if (filters.balance) {
      const bal = Number(c.balance ?? 0) || 0;
      if (filters.balance === 'due' && bal >= 0) return false;
      if (filters.balance === 'advance' && bal <= 0) return false;
      if (filters.balance === 'clear' && bal !== 0) return false;
    }

    if (filters.expiryFrom || filters.expiryTo) {
      const expRaw = String(c.expiry_date || c.expiryDate || '');
      const expDate = expRaw.length >= 10 && !expRaw.startsWith('0000') ? expRaw.slice(0, 10) : '';
      if (!expDate) return false;
      if (filters.expiryFrom && expDate < filters.expiryFrom) return false;
      if (filters.expiryTo && expDate > filters.expiryTo) return false;
    }

    if (!q) return true;

    const fullName = String(c.full_name || c.fullName || '').toLowerCase();
    const phone = String(c.phone || c.mobile || '').toLowerCase();
    const customerCode = String(c.customer_code || c.customerCode || '').toLowerCase();
    const formattedCode = formatCustomerIdDisplay(c.customer_code || c.customerCode || '').toLowerCase();
    const username = String(c.username || '').toLowerCase();
    const ip = String(c.ip_address || c.ipAddress || '').toLowerCase();
    const mac = String(c.mac_address || c.macAddress || '').toLowerCase();
    const email = String(c.email || '').toLowerCase();

    return (
      fullName.includes(q) ||
      phone.includes(q) ||
      customerCode.includes(q) ||
      formattedCode.includes(q) ||
      username.includes(q) ||
      ip.includes(q) ||
      mac.includes(q) ||
      areaName.toLowerCase().includes(q) ||
      subAreaName.toLowerCase().includes(q) ||
      srvName.toLowerCase().includes(q) ||
      pkgName.toLowerCase().includes(q) ||
      email.includes(q) ||
      billingStatusRaw.toLowerCase().includes(q)
    );
  });
}

interface CustomerActiveFilterChipsProps {
  search: string;
  onClearSearch: () => void;
  statusFilter?: string;
  onClearStatusFilter?: () => void;
  hideStatusChip?: boolean;
  filters: CustomerAdvancedFilters;
  onChangeFilters: (updater: (prev: CustomerAdvancedFilters) => CustomerAdvancedFilters) => void;
  owners: Array<{ value: string; label: string }>;
  matchedCount: number;
  lockOnlineFilter?: boolean;
  lockedOnlineValue?: 'online' | 'offline';
  onClearAll: () => void;
}

/** Dismissible chips bar summarizing active search, status, and advanced filters. */
export function CustomerActiveFilterChips({
  search,
  onClearSearch,
  statusFilter = '',
  onClearStatusFilter,
  hideStatusChip = false,
  filters,
  onChangeFilters,
  owners,
  matchedCount,
  lockOnlineFilter = false,
  onClearAll,
}: CustomerActiveFilterChipsProps) {
  const activeCount = countActiveAdvancedFilters(filters, lockOnlineFilter);
  const showStatusChip = Boolean(statusFilter) && !hideStatusChip;

  if (!activeCount && !showStatusChip && !search.trim()) {
    return null;
  }

  return (
    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
        Active ({matchedCount} matching):
      </span>
      {search.trim() && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
          Search: &ldquo;{search.trim()}&rdquo;
          <button type="button" onClick={onClearSearch} className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer" title="Remove">
            ×
          </button>
        </span>
      )}
      {showStatusChip && onClearStatusFilter && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
          Status: {statusFilter}
          <button type="button" onClick={onClearStatusFilter} className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer" title="Remove">
            ×
          </button>
        </span>
      )}
      {filters.area && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          Area: {filters.area}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, area: '', subArea: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.subArea && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          Sub-Area: {filters.subArea}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, subArea: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.packageName && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
          Package: {filters.packageName}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, packageName: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.serverName && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800">
          Router: {filters.serverName}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, serverName: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.owner && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
          Owner: {filters.owner === '__direct__' ? 'Direct / Own' : owners.find((o) => o.value === filters.owner)?.label || filters.owner}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, owner: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.onlineStatus && !lockOnlineFilter && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          Session: {filters.onlineStatus === 'online' ? 'Online' : 'Offline'}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, onlineStatus: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.billingStatus && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
          Billing: {filters.billingStatus}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, billingStatus: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.protocol && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
          Protocol: {filters.protocol.toUpperCase()}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, protocol: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {filters.balance && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
          Balance: {filters.balance === 'due' ? 'Due' : filters.balance === 'advance' ? 'Advance' : 'Clear'}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, balance: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      {(filters.expiryFrom || filters.expiryTo) && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
          Expiry: {filters.expiryFrom || '...'} → {filters.expiryTo || '...'}
          <button
            type="button"
            onClick={() => onChangeFilters((prev) => ({ ...prev, expiryFrom: '', expiryTo: '' }))}
            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
            title="Remove"
          >
            ×
          </button>
        </span>
      )}
      <button
        type="button"
        onClick={onClearAll}
        className="ml-auto text-[11px] font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300 underline cursor-pointer"
      >
        Clear All
      </button>
    </div>
  );
}

interface CustomerAdvancedFilterPanelProps {
  filters: CustomerAdvancedFilters;
  onChangeFilters: (updater: (prev: CustomerAdvancedFilters) => CustomerAdvancedFilters) => void;
  options: DerivedCustomerFilterOptions;
  matchedCount: number;
  totalCount: number;
  lockOnlineFilter?: boolean;
  lockedOnlineValue?: 'online' | 'offline';
  onReset: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

/** Responsive collapsible multi-attribute filter panel shared by Customers and Billing pages. */
export function CustomerAdvancedFilterPanel({
  filters,
  onChangeFilters,
  options,
  matchedCount,
  totalCount,
  lockOnlineFilter = false,
  lockedOnlineValue,
  onReset,
  onRefresh,
  onClose,
}: CustomerAdvancedFilterPanelProps) {
  const inputCls =
    'w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500';
  const labelCls = 'block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="mt-3 pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Advanced Filters</h3>
          <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold border border-blue-200/70 dark:border-blue-800/60">
            {matchedCount} / {totalCount} matched
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReset}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
          >
            Refresh List
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className={labelCls}>Area / Zone</label>
          <select
            value={filters.area}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, area: e.target.value, subArea: '' }))}
            className={inputCls}
          >
            <option value="">All Areas ({options.areas.length})</option>
            {options.areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>Sub-Area</label>
          <select
            value={filters.subArea}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, subArea: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Sub-Areas ({options.subAreas.length})</option>
            {options.subAreas.map((sa) => (
              <option key={sa} value={sa}>
                {sa}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>Package / Plan</label>
          <select
            value={filters.packageName}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, packageName: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Packages ({options.packages.length})</option>
            {options.packages.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>MikroTik Router / Server</label>
          <select
            value={filters.serverName}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, serverName: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Routers ({options.servers.length})</option>
            {options.servers.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>Reseller / Owner</label>
          <select
            value={filters.owner}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, owner: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Owners</option>
            {options.hasDirect && <option value="__direct__">Direct / Own Customers</option>}
            {options.owners.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>Connection (Online / Offline)</label>
          <select
            value={lockOnlineFilter && lockedOnlineValue ? lockedOnlineValue : filters.onlineStatus}
            disabled={lockOnlineFilter}
            onChange={(e) =>
              onChangeFilters((prev) => ({
                ...prev,
                onlineStatus: e.target.value as '' | 'online' | 'offline',
              }))
            }
            className={`${inputCls} disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <option value="">All Sessions</option>
            <option value="online">Online Only</option>
            <option value="offline">Offline Only</option>
          </select>
        </div>

        <div>
          <label className={labelCls}>Billing Status</label>
          <select
            value={filters.billingStatus}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, billingStatus: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Billing Status</option>
            <option value="Paid">Paid</option>
            <option value="Due">Due</option>
            <option value="Expired">Expired</option>
            <option value="Suspended">Suspended</option>
            <option value="Pending">Pending</option>
            <option value="Left">Left</option>
          </select>
        </div>

        <div>
          <label className={labelCls}>Protocol</label>
          <select
            value={filters.protocol}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, protocol: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Protocols</option>
            {options.protocols.map((proto) => (
              <option key={proto} value={proto}>
                {proto.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>Account Balance</label>
          <select
            value={filters.balance}
            onChange={(e) =>
              onChangeFilters((prev) => ({
                ...prev,
                balance: e.target.value as '' | 'due' | 'advance' | 'clear',
              }))
            }
            className={inputCls}
          >
            <option value="">All Balances</option>
            <option value="due">Due Balance (&lt; 0)</option>
            <option value="advance">Advance Balance (&gt; 0)</option>
            <option value="clear">Clear Balance (0)</option>
          </select>
        </div>

        <div>
          <label className={labelCls}>Expiry From Date</label>
          <input
            type="date"
            value={filters.expiryFrom}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, expiryFrom: e.target.value }))}
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>Expiry To Date</label>
          <input
            type="date"
            value={filters.expiryTo}
            onChange={(e) => onChangeFilters((prev) => ({ ...prev, expiryTo: e.target.value }))}
            className={inputCls}
          />
        </div>
      </div>
    </div>
  );
}
