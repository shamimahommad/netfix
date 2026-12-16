import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  MapPin,
  Search,
  Save,
  Check,
  CheckCircle2,
  Globe,
  ShieldAlert,
} from 'lucide-react';
import { resellerService, Reseller } from '@/services/reseller.service';
import { useToastContext } from '@/contexts/ToastContext';

interface ZonePermissionItem {
  serviceAreaId: string;
  name: string;
  description?: string;
  subAreaCount: number;
  allowed: boolean;
}

interface ResellerZonePermissionModalProps {
  user: Reseller;
  onClose: () => void;
  onSuccess?: () => void;
}

export const ResellerZonePermissionModal: React.FC<ResellerZonePermissionModalProps> = ({
  user,
  onClose,
  onSuccess,
}) => {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [zones, setZones] = useState<ZonePermissionItem[]>([]);
  const [allowedIds, setAllowedIds] = useState<Set<string>>(new Set());
  const [unrestricted, setUnrestricted] = useState(true);
  const [callerRestricted, setCallerRestricted] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        setLoading(true);
        const res = await resellerService.getZonePermissions(user.userId);
        if (!mounted) return;
        const items = res.items || [];
        setZones(items);
        setUnrestricted(Boolean(res.unrestricted));
        setCallerRestricted(Boolean(res.callerRestricted));
        const nextAllowed = new Set<string>();
        items.forEach((z) => {
          if (res.unrestricted || z.allowed) {
            nextAllowed.add(String(z.serviceAreaId));
          }
        });
        setAllowedIds(nextAllowed);
      } catch (err: any) {
        if (!mounted) return;
        toast.error(err?.response?.data?.message || err?.message || 'Failed to load zone permissions');
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [user.userId]);

  const filteredZones = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return zones;
    return zones.filter(
      (z) =>
        z.name.toLowerCase().includes(q) ||
        (z.description || '').toLowerCase().includes(q)
    );
  }, [zones, searchQuery]);

  const handleToggleZone = (serviceAreaId: string) => {
    if (unrestricted) {
      setUnrestricted(false);
    }
    setAllowedIds((prev) => {
      const next = new Set(prev);
      if (next.has(serviceAreaId)) {
        next.delete(serviceAreaId);
      } else {
        next.add(serviceAreaId);
      }
      return next;
    });
  };

  const handleToggleVisible = (enable: boolean) => {
    if (unrestricted) {
      setUnrestricted(false);
    }
    setAllowedIds((prev) => {
      const next = new Set(prev);
      filteredZones.forEach((z) => {
        if (enable) next.add(String(z.serviceAreaId));
        else next.delete(String(z.serviceAreaId));
      });
      return next;
    });
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const ids = Array.from(allowedIds).map((id) => Number(id)).filter((n) => n > 0);
      await resellerService.updateZonePermissions(user.userId, {
        unrestricted: !callerRestricted && unrestricted,
        serviceAreaIds: ids,
      });
      toast.success('Zone permissions updated successfully');
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to update zone permissions');
    } finally {
      setSaving(false);
    }
  };

  const totalCount = zones.length;
  const activeCount = unrestricted ? totalCount : allowedIds.size;
  const pct = totalCount > 0 ? Math.round((activeCount / totalCount) * 100) : 0;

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
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold leading-tight">Zone Permission</h3>
              <p className="text-xs text-blue-100/90 mt-0.5 truncate">
                Restrict allowed service areas for <strong className="font-semibold text-white">{user.name}</strong> (@{user.username})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-white border border-white/20">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
              {unrestricted ? 'All Zones Allowed' : `${activeCount} / ${totalCount} Allowed`}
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

        {/* Access Mode & Search Bar */}
        <div className="shrink-0 px-5 sm:px-6 py-3.5 bg-slate-50/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 space-y-3">
          {!callerRestricted && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setUnrestricted(true);
                  setAllowedIds(new Set(zones.map((z) => String(z.serviceAreaId))));
                }}
                className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                  unrestricted
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-400 dark:border-emerald-600 shadow-sm'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <span
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    unrestricted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  <Globe className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">Allow All Zones</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Unrestricted access to existing &amp; future areas
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setUnrestricted(false)}
                className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                  !unrestricted
                    ? 'bg-blue-50/80 dark:bg-blue-950/35 border-blue-400 dark:border-blue-600 shadow-sm'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <span
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    !unrestricted
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">Restrict to Selected Zones</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Reseller &amp; downlines can only use checked areas
                  </div>
                </div>
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                placeholder="Search service areas..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleToggleVisible(true)}
                disabled={loading || saving || filteredZones.length === 0}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => handleToggleVisible(false)}
                disabled={loading || saving || filteredZones.length === 0}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>

        {/* Zones Grid */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 min-h-0">
          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center text-slate-400">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin mb-3" />
              <p className="text-sm font-medium">Loading service zones...</p>
            </div>
          ) : zones.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <MapPin className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No service areas configured</p>
              <p className="text-xs text-slate-400 mt-1">Create areas under Network &gt; Service Areas first.</p>
            </div>
          ) : filteredZones.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <MapPin className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm font-medium">No matching service areas found</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredZones.map((zone) => {
                const isChecked = unrestricted || allowedIds.has(String(zone.serviceAreaId));
                return (
                  <button
                    key={zone.serviceAreaId}
                    type="button"
                    onClick={() => handleToggleZone(String(zone.serviceAreaId))}
                    className={`group relative p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                      isChecked
                        ? 'bg-blue-50/70 dark:bg-blue-950/35 border-blue-400/80 dark:border-blue-500/70 shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all ${
                        isChecked
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-400 bg-white dark:bg-slate-950'
                      }`}
                    >
                      {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {zone.name}
                        </span>
                        <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          {zone.subAreaCount} sub
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                        {zone.description?.trim() ? zone.description : 'Service coverage area'}
                      </p>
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
                style={{ width: `${pct}%` }}
              />
            </div>
            <span>
              {unrestricted ? (
                <strong className="text-emerald-600 dark:text-emerald-400">All service areas permitted</strong>
              ) : (
                <>
                  <strong className="text-slate-700 dark:text-slate-200">{activeCount}</strong> of {totalCount} zones permitted
                </>
              )}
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
                  <span>Save Zone Permissions</span>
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
