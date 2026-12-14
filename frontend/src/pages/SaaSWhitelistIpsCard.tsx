import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Plus,
  Trash2,
  RotateCcw,
  Search,
  Globe,
} from 'lucide-react';
import api from '@/lib/api';
import { useToastContext } from '@/contexts/ToastContext';
import { ModernCheckbox } from '@/components/common';

export interface WhitelistIpItem {
  id: string;
  address: string;
  label: string;
  category: string;
  enabled: boolean;
}

const CATEGORIES = ['Portal', 'bKash', 'Nagad', 'SSLCommerz', 'Other', 'Custom'] as const;

function detectAddressType(addr: string): 'CIDR' | 'IP' | 'Domain' {
  if (/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(addr)) return 'CIDR';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) return 'IP';
  return 'Domain';
}

export const SaaSWhitelistIpsCard: React.FC = () => {
  const toast = useToastContext();
  const [items, setItems] = useState<WhitelistIpItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<string>('Custom');
  const [resolveDomain, setResolveDomain] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchList = async () => {
    try {
      setLoading(true);
      const res = await api.get<{
        success: boolean;
        data: { items: WhitelistIpItem[] };
      }>('/saas/whitelist-ips');
      if (res.data?.success) {
        setItems(res.data.data?.items || []);
      }
    } catch {
      toast.error('Failed to load whitelist entries');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchList();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.post<{
        success: boolean;
        message: string;
        data: { items: WhitelistIpItem[] };
      }>('/saas/whitelist-ips', {
        address: address.trim(),
        label: label.trim(),
        category,
        resolveDomain,
      });
      if (res.data?.success) {
        setItems(res.data.data?.items || []);
        setAddress('');
        setLabel('');
        toast.success(res.data.message || 'Added to whitelist');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to add whitelist entry');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (item: WhitelistIpItem) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const res = await api.post<{
        success: boolean;
        message: string;
        data: { items: WhitelistIpItem[] };
      }>('/saas/whitelist-ips/toggle', {
        id: item.id,
        enabled: !item.enabled,
      });
      if (res.data?.success) {
        setItems(res.data.data?.items || []);
        toast.success(res.data.message || 'Updated');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update entry');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: WhitelistIpItem) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const res = await api.post<{
        success: boolean;
        message: string;
        data: { items: WhitelistIpItem[] };
      }>('/saas/whitelist-ips/delete', { id: item.id });
      if (res.data?.success) {
        setItems(res.data.data?.items || []);
        toast.success(res.data.message || 'Entry removed');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete entry');
    } finally {
      setBusyId(null);
    }
  };

  const handleReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const res = await api.post<{
        success: boolean;
        message: string;
        data: { items: WhitelistIpItem[] };
      }>('/saas/whitelist-ips/reset');
      if (res.data?.success) {
        setItems(res.data.data?.items || []);
        toast.success(res.data.message || 'Defaults restored');
      }
    } catch {
      toast.error('Failed to restore defaults');
    } finally {
      setResetting(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.address.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, search, categoryFilter]);

  const activeCount = useMemo(() => items.filter((i) => i.enabled).length, [items]);

  return (
    <div className="space-y-6">
      {/* Add Whitelist Entry Card */}
      <form
        onSubmit={handleAdd}
        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
      >
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Payment &amp; Portal Whitelist IPs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Global IPs, subnets, and domains allowed on MikroTik routers when expired customers open the payment portal.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800">
              {activeCount} / {items.length} Active
            </span>
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
              <span>Restore Defaults</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              IP Address, CIDR, or Domain
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Globe className="w-4 h-4" />
              </span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="159.60.154.110, 18.66.57.0/24, or pay.bka.sh"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Label / Note
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. bKash Checkout Gateway"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2.5 cursor-pointer">
            <ModernCheckbox
              checked={resolveDomain}
              onChange={(checked) => setResolveDomain(checked)}
              ariaLabel="Automatically resolve domain names to IPv4 addresses"
            />
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              When adding a domain, automatically resolve &amp; save its IPv4 addresses too
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting || !address.trim()}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{submitting ? 'Adding...' : 'Add to Whitelist'}</span>
          </button>
        </div>
      </form>

      {/* Whitelist Table Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {['All', ...CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  categoryFilter === cat
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search IP, CIDR, or domain..."
              className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4 w-12 text-center">SL</th>
                <th className="py-3 px-4">Address</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Label</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center">
                    <div className="inline-block w-7 h-7 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    No matching whitelist entries found.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item, idx) => {
                  const kind = detectAddressType(item.address);
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors ${
                        !item.enabled ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-3 px-4 text-center font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white break-all">
                        {item.address}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            kind === 'IP'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                              : kind === 'CIDR'
                              ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400'
                              : 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-400'
                          }`}
                        >
                          {kind}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium">{item.category}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{item.label || '—'}</td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleToggle(item)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                            item.enabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                              : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                          }`}
                        >
                          {item.enabled ? 'Active' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleDelete(item)}
                          aria-label={`Delete ${item.address}`}
                          className="inline-flex items-center justify-center p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default SaaSWhitelistIpsCard;
