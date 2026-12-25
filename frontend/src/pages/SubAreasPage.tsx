import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Layers,
  Plus,
  Edit,
  Trash2,
  AlertCircle,
  Search,
  Calendar,
  FileText,
  MapPin,
  ChevronRight,
} from 'lucide-react';
import { serviceAreaService } from '@/services/service-area.service';
import { ServiceArea, SubArea } from '@/types/service-area.types';
import { useToastContext } from '@/contexts/ToastContext';
import { PageHeader, SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';
import { usePermissions } from '@/hooks/usePermissions';

const stagger = { animate: { transition: { staggerChildren: 0.04 } } };
const itemUp = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

const CHART_COLORS = ['#3b82f6', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b'];

function formatDate(s: string): string {
  try {
    return new Date(s).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export default function SubAreasPage() {
  const toast = useToastContext();
  const { isLevel0 } = usePermissions();
  const [subAreas, setSubAreas] = useState<SubArea[]>([]);
  const [areas, setAreas] = useState<ServiceArea[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<SubArea | null>(null);
  const [form, setForm] = useState({ name: '', description: '', serviceAreaId: '' });
  const [search, setSearch] = useState('');

  const filteredSubAreas = useMemo(() => {
    if (!search.trim()) return subAreas;
    const q = search.trim().toLowerCase();
    const areaMap = new Map(areas.map((a) => [a.serviceAreaId, a]));
    return subAreas.filter((s) => {
      const parent = areaMap.get(s.serviceAreaId);
      const parentName = parent?.name?.toLowerCase() ?? '';
      return (
        s.name.toLowerCase().includes(q) ||
        (s.description && s.description.toLowerCase().includes(q)) ||
        parentName.includes(q)
      );
    });
  }, [subAreas, areas, search]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [areasRes, subsRes] = await Promise.all([
        serviceAreaService.listAreas(),
        serviceAreaService.listSubAreas(),
      ]);
      setAreas(areasRes.data || []);
      setSubAreas(subsRes.data || []);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message ||
        (err as { message?: string })?.message ||
        'Failed to load sub areas';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setEditing(null);
    setForm({ name: '', description: '', serviceAreaId: '' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (editing) {
        await serviceAreaService.updateSubArea(editing.subAreaId, {
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          serviceAreaId: form.serviceAreaId,
        });
        toast.success('Sub area updated');
      } else {
        await serviceAreaService.createSubArea({
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          serviceAreaId: form.serviceAreaId,
        });
        toast.success('Sub area created');
      }
      setIsModalOpen(false);
      resetForm();
      load();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message ||
        (err as { message?: string })?.message ||
        'Failed to save sub area';
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (sub: SubArea) => {
    if (!confirm(`Delete sub area "${sub.name}"?`)) return;
    try {
      await serviceAreaService.deleteSubArea(sub.subAreaId);
      toast.success('Sub area deleted');
      load();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message ||
        (err as { message?: string })?.message ||
        'Failed to delete sub area';
      toast.error(msg);
    }
  };

  const getParentName = (serviceAreaId: string) =>
    areas.find((a) => a.serviceAreaId === serviceAreaId)?.name ?? '—';

  const { sortConfig, handleSort, sortedRows: sortedSubAreas } = useTableSort(filteredSubAreas, {
    accessors: {
      parentArea: (sub) => areas.find((a) => a.serviceAreaId === sub.serviceAreaId)?.name ?? '',
    },
  });

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Header */}
      <PageHeader
        icon={<Layers className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Sub Areas"
        subtitle="Manage localized neighborhoods, sectors, and sub-divisions"
        badge={`${subAreas.length} Sub Areas`}
        actions={
          isLevel0 ? (
            <button
              onClick={() => {
                resetForm();
                setIsModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[36px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm shadow-sm transition-all active:scale-95 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Sub Area
            </button>
          ) : undefined
        }
      />

        {/* Error */}
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-center gap-3 p-4 rounded-2xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50"
            >
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
              <p className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Sub Areas list */}
        <motion.section
          variants={stagger}
          initial="initial"
          animate="animate"
          className="rounded-2xl bg-white/90 dark:bg-slate-800/90 backdrop-blur-xl border border-slate-200/60 dark:border-slate-700/60 shadow-xl overflow-hidden"
        >
          <div className="p-4 sm:p-5 border-b border-slate-200/60 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide flex items-center gap-2 shrink-0">
              <Layers className="w-4 h-4 text-blue-500" />
              <span>All Sub Areas</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-medium">
                {filteredSubAreas.length}
              </span>
            </h2>
            <div className="w-full sm:w-72 relative min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, description or area..."
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all text-xs sm:text-sm outline-none"
              />
            </div>
          </div>
          <div>
            {loading ? (
              <div className="p-12 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
                <div className="w-10 h-10 border-2 border-indigo-500/30 border-t-indigo-600 rounded-full animate-spin mb-4" />
                <p className="text-sm font-medium">Loading sub areas...</p>
              </div>
            ) : filteredSubAreas.length === 0 ? (
              <motion.div
                variants={itemUp}
                className="p-12 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400"
              >
                <Layers className="w-16 h-16 mb-4 opacity-30" />
                <p className="text-sm font-medium">
                  {subAreas.length === 0 ? 'No sub areas yet' : 'No matching sub areas'}
                </p>
                <p className="text-xs mt-1">
                  {subAreas.length === 0 ? 'Add your first sub area' : 'Try a different search'}
                </p>
                {subAreas.length === 0 && (
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      resetForm();
                      setIsModalOpen(true);
                    }}
                    className="mt-4 px-5 py-2.5 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-medium text-sm"
                  >
                    Add Sub Area
                  </motion.button>
                )}
              </motion.div>
            ) : (
              <>
                {/* Mobile Sub-Area Card List (< md) */}
                <div className="md:hidden divide-y divide-slate-200/70 dark:divide-slate-700/70">
                  {sortedSubAreas.map((sub, index) => (
                    <div key={`sub-mobile-${sub.subAreaId}`} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white font-bold text-xs shadow-sm"
                            style={{
                              background: `linear-gradient(135deg, ${CHART_COLORS[index % CHART_COLORS.length]}, ${CHART_COLORS[(index + 1) % CHART_COLORS.length]})`,
                            }}
                          >
                            {sub.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate">
                              {sub.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              <span className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400">
                                <MapPin className="w-3 h-3 shrink-0" />
                                {getParentName(sub.serviceAreaId)}
                              </span>
                              <span className="inline-flex items-center gap-1 text-slate-400">
                                <Calendar className="w-3 h-3 shrink-0" />
                                {formatDate(sub.createdAt)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {isLevel0 && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(sub);
                              setForm({
                                name: sub.name,
                                description: sub.description || '',
                                serviceAreaId: sub.serviceAreaId,
                              });
                              setIsModalOpen(true);
                            }}
                            className="min-w-[36px] min-h-[36px] p-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(sub)}
                            className="min-w-[36px] min-h-[36px] p-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-red-100 dark:hover:bg-red-900/40 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        )}
                      </div>

                      {sub.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-words flex items-start gap-1.5">
                          <FileText className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
                          <span>{sub.description}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Table View (>= md) */}
                <div className="hidden md:block overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full min-w-[720px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-3 px-4 w-12">SL</th>
                    <SortableTableHeader label="Sub Area" sortKey="name" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4" />
                    <SortableTableHeader label="Parent Area" sortKey="parentArea" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4" />
                    <SortableTableHeader label="Description" sortKey="description" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4" />
                    <SortableTableHeader label="Created" sortKey="createdAt" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4" />
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/80 text-sm">
                  {sortedSubAreas.map((sub, index) => (
                    <tr
                      key={sub.subAreaId}
                      className="group hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-3.5 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {index + 1}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div
                            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-white font-bold text-xs"
                            style={{
                              background: `linear-gradient(135deg, ${CHART_COLORS[index % CHART_COLORS.length]}, ${CHART_COLORS[(index + 1) % CHART_COLORS.length]})`,
                            }}
                          >
                            {sub.name.charAt(0).toUpperCase()}
                          </div>
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {sub.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {getParentName(sub.serviceAreaId)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 max-w-[260px] truncate">
                        {sub.description || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDate(sub.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isLevel0 && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditing(sub);
                              setForm({
                                name: sub.name,
                                description: sub.description || '',
                                serviceAreaId: sub.serviceAreaId,
                              });
                              setIsModalOpen(true);
                            }}
                            className="p-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 hover:text-blue-600 dark:hover:text-blue-400"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(sub)}
                            className="p-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-red-100 dark:hover:bg-red-900/40 hover:text-red-600 dark:hover:text-red-400"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </motion.section>

      {/* Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              setIsModalOpen(false);
              resetForm();
            }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-800 shadow-2xl border border-slate-200 dark:border-slate-700"
            >
              <div className="p-6 border-b border-slate-200 dark:border-slate-700">
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {editing ? 'Edit Sub Area' : 'Add Sub Area'}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  {editing ? 'Update sub area details' : 'Create a new sub area under a service area'}
                </p>
              </div>
              <form onSubmit={handleSubmit} className="p-6 space-y-5">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Sub Area Name
                  </label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all"
                    placeholder="e.g. Block A"
                    required
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Area
                  </label>
                  <select
                    value={form.serviceAreaId}
                    onChange={(e) => setForm((p) => ({ ...p, serviceAreaId: e.target.value }))}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all"
                    required
                  >
                    <option value="">Select area</option>
                    {areas.map((a) => (
                      <option key={a.serviceAreaId} value={a.serviceAreaId}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Description
                  </label>
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all resize-none"
                    rows={3}
                    placeholder="Optional description"
                  />
                </div>
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
                  <motion.button
                    type="button"
                    disabled={isSubmitting}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      setIsModalOpen(false);
                      resetForm();
                    }}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </motion.button>
                  <motion.button
                    type="submit"
                    disabled={isSubmitting}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm hover:shadow transition-all active:scale-95 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Saving...' : (editing ? 'Update' : 'Create')}
                  </motion.button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
