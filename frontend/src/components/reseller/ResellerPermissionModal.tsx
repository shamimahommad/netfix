import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Shield,
  CheckCircle2,
  Lock,
  Layers,
  Users,
  CreditCard,
  Eye,
  Sliders,
  Settings,
  Search,
  Save,
  Check,
} from 'lucide-react';
import {
  resellerService,
  Reseller,
  PermissionItem,
} from '@/services/reseller.service';
import { useToastContext } from '@/contexts/ToastContext';

interface ResellerPermissionModalProps {
  user: Reseller;
  onClose: () => void;
  onSuccess?: () => void;
}

const PARTIAL_DAY_CODE_RE = /^can_partial_renew_(1|3|5|7|10|15|20)d$/;

function getPartialDayNumber(code: string): number {
  const m = PARTIAL_DAY_CODE_RE.exec(code);
  return m ? parseInt(m[1], 10) : 999;
}

const CATEGORY_META: Record<
  string,
  { label: string; icon: React.ReactNode; color: string }
> = {
  pppoe: {
    label: 'PPPoE Access',
    icon: <Sliders className="w-4 h-4" />,
    color: 'from-blue-500/10 to-indigo-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800',
  },
  customers: {
    label: 'Customers',
    icon: <Users className="w-4 h-4" />,
    color: 'from-emerald-500/10 to-teal-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
  },
  billing: {
    label: 'Billing & Invoicing',
    icon: <CreditCard className="w-4 h-4" />,
    color: 'from-amber-500/10 to-orange-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800',
  },
  reseller: {
    label: 'Downline & Resellers',
    icon: <Layers className="w-4 h-4" />,
    color: 'from-blue-500/10 to-cyan-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800',
  },
  visibility: {
    label: 'Privacy & Hiding',
    icon: <Eye className="w-4 h-4" />,
    color: 'from-rose-500/10 to-red-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800',
  },
  system: {
    label: 'System & Tools',
    icon: <Settings className="w-4 h-4" />,
    color: 'from-slate-500/10 to-gray-500/10 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800',
  },
};

export const ResellerPermissionModal: React.FC<ResellerPermissionModalProps> = ({
  user,
  onClose,
  onSuccess,
}) => {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [grantedIds, setGrantedIds] = useState<Set<number>>(new Set());
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Load permissions for this user
  useEffect(() => {
    let isMounted = true;
    async function load() {
      try {
        setLoading(true);
        const res = await resellerService.getPermissions(user.userId);
        if (!isMounted) return;
        const list = res.permissions || [];
        setPermissions(list);
        const grantedSet = new Set<number>();
        list.forEach((p) => {
          if (p.granted) grantedSet.add(p.permission_id);
        });
        setGrantedIds(grantedSet);
      } catch (err: any) {
        if (!isMounted) return;
        toast.error(err?.message || 'Failed to load permissions');
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    load();
    return () => {
      isMounted = false;
    };
  }, [user.userId]);

  // Granular day-based recharge items nested inside the Partial Renewal card
  const partialDayItems = useMemo(() => {
    return permissions
      .filter((p) => PARTIAL_DAY_CODE_RE.test(p.permission_code))
      .sort((a, b) => getPartialDayNumber(a.permission_code) - getPartialDayNumber(b.permission_code));
  }, [permissions]);

  const basePermissions = useMemo(() => {
    return permissions.filter((p) => !PARTIAL_DAY_CODE_RE.test(p.permission_code));
  }, [permissions]);

  const mainPartialPerm = useMemo(
    () => basePermissions.find((p) => p.permission_code === 'can_partial_renew'),
    [basePermissions]
  );

  // Toggle single permission
  const handleToggle = (id: number, permissionCode?: string) => {
    setGrantedIds((prev) => {
      const next = new Set(prev);
      const turningOff = next.has(id);
      if (turningOff) {
        next.delete(id);
        if (permissionCode === 'can_partial_renew') {
          partialDayItems.forEach((d) => next.delete(d.permission_id));
        }
      } else {
        next.add(id);
        if (permissionCode === 'can_partial_renew' && partialDayItems.length > 0) {
          const anyDayAlreadyGranted = partialDayItems.some((d) => next.has(d.permission_id));
          if (!anyDayAlreadyGranted) {
            partialDayItems.forEach((d) => next.add(d.permission_id));
          }
        }
      }
      return next;
    });
  };

  const handleTogglePartialDay = (dayPermId: number) => {
    setGrantedIds((prev) => {
      const next = new Set(prev);
      if (next.has(dayPermId)) {
        next.delete(dayPermId);
      } else {
        next.add(dayPermId);
      }
      if (mainPartialPerm) {
        const anyDayActive = partialDayItems.some((d) => next.has(d.permission_id));
        if (anyDayActive) {
          next.add(mainPartialPerm.permission_id);
        } else {
          next.delete(mainPartialPerm.permission_id);
        }
      }
      return next;
    });
  };

  const handleSetAllPartialDays = (enable: boolean) => {
    setGrantedIds((prev) => {
      const next = new Set(prev);
      partialDayItems.forEach((d) => {
        if (enable) next.add(d.permission_id);
        else next.delete(d.permission_id);
      });
      if (mainPartialPerm) {
        if (enable && partialDayItems.length > 0) next.add(mainPartialPerm.permission_id);
        else next.delete(mainPartialPerm.permission_id);
      }
      return next;
    });
  };

  // Categories list
  const categories = useMemo(() => {
    const cats = Array.from(new Set(basePermissions.map((p) => p.category)));
    return cats;
  }, [basePermissions]);

  // Filtered permissions
  const filteredPermissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const anyPartialDayMatches =
      q !== '' &&
      partialDayItems.some(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.permission_code.toLowerCase().includes(q) ||
          `${getPartialDayNumber(d.permission_code)} day`.includes(q)
      );

    return basePermissions.filter((p) => {
      const matchesCat =
        selectedCategory === 'all' || p.category === selectedCategory;
      const matchesSearch =
        q === '' ||
        p.name.toLowerCase().includes(q) ||
        p.permission_code.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        (p.permission_code === 'can_partial_renew' && anyPartialDayMatches);
      return matchesCat && matchesSearch;
    });
  }, [basePermissions, partialDayItems, selectedCategory, searchQuery]);

  // Select / Deselect for visible items
  const handleToggleAllVisible = (enable: boolean) => {
    setGrantedIds((prev) => {
      const next = new Set(prev);
      filteredPermissions.forEach((p) => {
        if (enable) {
          next.add(p.permission_id);
          if (p.permission_code === 'can_partial_renew') {
            partialDayItems.forEach((d) => next.add(d.permission_id));
          }
        } else {
          next.delete(p.permission_id);
          if (p.permission_code === 'can_partial_renew') {
            partialDayItems.forEach((d) => next.delete(d.permission_id));
          }
        }
      });
      return next;
    });
  };

  // Save changes
  const handleSave = async () => {
    try {
      setSaving(true);
      await resellerService.updatePermissions(
        user.userId,
        Array.from(grantedIds)
      );
      toast.success('Permissions updated successfully');
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update permissions');
    } finally {
      setSaving(false);
    }
  };

  const totalGranted = basePermissions.filter((p) => grantedIds.has(p.permission_id)).length;
  const totalCount = basePermissions.length;
  const grantedPercent = totalCount > 0 ? Math.round((totalGranted / totalCount) * 100) : 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-5 bg-black/50 animate-in fade-in duration-150"
      onClick={() => !saving && onClose()}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — Unified Blue/Indigo SaaS Theme */}
        <div className="shrink-0 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold leading-tight">
                Permission Management
              </h3>
              <p className="text-xs text-blue-100/90 mt-0.5 truncate">
                Configure feature &amp; operational access for <strong className="font-semibold text-white">{user.name}</strong> (@{user.username})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-white border border-white/20">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
              {totalGranted} / {totalCount} ({grantedPercent}%)
            </span>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors disabled:opacity-50"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Category Tabs & Quick Toolbar */}
        <div className="shrink-0 px-5 sm:px-6 py-3 bg-slate-50/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                selectedCategory === 'all'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 border border-slate-200 dark:border-slate-700'
              }`}
            >
              All ({basePermissions.length})
            </button>
            {categories.map((cat) => {
              const catMeta = CATEGORY_META[cat] || {
                label: cat.toUpperCase(),
                icon: <Lock className="w-3.5 h-3.5" />,
              };
              const count = basePermissions.filter((p) => p.category === cat).length;
              const grantedInCat = basePermissions.filter(
                (p) => p.category === cat && grantedIds.has(p.permission_id)
              ).length;
              const isSelected = selectedCategory === cat;

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {catMeta.icon}
                  <span>{catMeta.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {grantedInCat}/{count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                placeholder="Search permissions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleToggleAllVisible(true)}
                disabled={loading || saving || filteredPermissions.length === 0}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50"
              >
                Enable Visible
              </button>
              <button
                type="button"
                onClick={() => handleToggleAllVisible(false)}
                disabled={loading || saving || filteredPermissions.length === 0}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
              >
                Disable Visible
              </button>
            </div>
          </div>
        </div>

        {/* Permissions Grid */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 min-h-0">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin mb-3" />
              <p className="text-sm font-medium">Loading permissions configuration...</p>
            </div>
          ) : filteredPermissions.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <Shield className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm font-medium">No matching permissions found</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredPermissions.map((p) => {
                const isGranted = grantedIds.has(p.permission_id);
                const catLabel = CATEGORY_META[p.category]?.label || p.category;
                const isPartialCard = p.permission_code === 'can_partial_renew' && partialDayItems.length > 0;

                if (isPartialCard) {
                  const grantedDaysCount = partialDayItems.filter((d) => grantedIds.has(d.permission_id)).length;
                  return (
                    <div
                      key={p.permission_id}
                      className={`sm:col-span-2 lg:col-span-3 p-3.5 rounded-xl border transition-all space-y-2.5 ${
                        isGranted
                          ? 'bg-blue-50/70 dark:bg-blue-950/35 border-blue-400/80 dark:border-blue-500/70 shadow-sm'
                          : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggle(p.permission_id, p.permission_code)}
                          className="group flex items-start gap-2.5 text-left flex-1 min-w-0"
                        >
                          <span
                            className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all ${
                              isGranted
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-400 bg-white dark:bg-slate-950'
                            }`}
                          >
                            {isGranted && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                {p.name}
                              </span>
                              {selectedCategory === 'all' && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                  {catLabel}
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-blue-100/80 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300">
                                {grantedDaysCount}/{partialDayItems.length} days
                              </span>
                            </div>
                            {p.description && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                                {p.description} — Monthly recharge remains enabled for everyone with Recharge access.
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSetAllPartialDays(true)}
                            className="px-2 py-1 rounded-lg text-[11px] font-semibold border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                          >
                            All Days
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetAllPartialDays(false)}
                            className="px-2 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/80">
                        <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-2">
                          Allowed Day-Based Recharge Options:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {partialDayItems.map((dayPerm) => {
                            const dayNum = getPartialDayNumber(dayPerm.permission_code);
                            const dayGranted = grantedIds.has(dayPerm.permission_id);
                            return (
                              <button
                                key={dayPerm.permission_id}
                                type="button"
                                onClick={() => handleTogglePartialDay(dayPerm.permission_id)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                                  dayGranted
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center transition-all ${
                                    dayGranted
                                      ? 'bg-emerald-600 text-white'
                                      : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                  }`}
                                >
                                  {dayGranted && <Check className="w-3 h-3 stroke-[3]" />}
                                </span>
                                <span>
                                  {dayNum} {dayNum === 1 ? 'Day' : 'Days'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={p.permission_id}
                    type="button"
                    onClick={() => handleToggle(p.permission_id, p.permission_code)}
                    className={`group relative p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                      isGranted
                        ? 'bg-blue-50/70 dark:bg-blue-950/35 border-blue-400/80 dark:border-blue-500/70 shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all ${
                        isGranted
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-400 bg-white dark:bg-slate-950'
                      }`}
                    >
                      {isGranted && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {p.name}
                        </span>
                        {selectedCategory === 'all' && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            {catLabel}
                          </span>
                        )}
                      </div>
                      {p.description && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                          {p.description}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 sm:px-6 py-3.5 bg-slate-50/80 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="w-24 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden hidden sm:block">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${grantedPercent}%` }}
              />
            </div>
            <span>
              <strong className="text-slate-700 dark:text-slate-200">{totalGranted}</strong> of {totalCount} permissions active
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <div className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save Permissions</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
