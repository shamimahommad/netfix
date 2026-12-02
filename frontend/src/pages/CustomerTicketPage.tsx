import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Ticket,
  Plus,
  ChevronLeft,
  ChevronRight,
  X,
  MessageSquare,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { customerPortalService } from '@/services/customer-portal.service';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

function formatDate(s: string | null): string {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function statusBadge(status: string) {
  const s = (status || '').toLowerCase();
  const classes =
    s === 'resolved' || s === 'closed'
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
      : s === 'in_progress'
        ? 'bg-sky-500/12 text-sky-700 dark:text-sky-400 border border-sky-500/25'
        : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25';
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${classes}`}>
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          s === 'resolved' || s === 'closed'
            ? 'bg-emerald-500'
            : s === 'in_progress'
              ? 'bg-sky-500'
              : 'bg-amber-500'
        }`}
      />
      {status.replace('_', ' ')}
    </span>
  );
}

const STUDIO_CARD =
  'bg-white dark:bg-[#141a24] rounded-[24px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_14px_34px_-14px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_18px_44px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]';

export default function CustomerTicketPage() {
  const [tickets, setTickets] = useState<
    Array<{
      ticket_id: string;
      ticket_number: string;
      title: string;
      description: string | null;
      status: string;
      assigned_to: string | null;
      created_at: string;
    }>
  >([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const { sortConfig, handleSort, sortedRows: sortedTickets } = useTableSort(tickets);

  const loadTickets = () => {
    setLoading(true);
    customerPortalService
      .getTickets(page, 10)
      .then((res) => {
        setTickets(res.data || []);
        setTotalPages(res.meta?.totalPages ?? 1);
      })
      .catch(() => setTickets([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadTickets();
  }, [page]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = createTitle.trim();
    if (title.length < 3) {
      setCreateError('Subject / Title must be at least 3 characters.');
      return;
    }
    setSubmitting(true);
    setCreateError(null);
    try {
      await customerPortalService.createTicket(title, createDesc.trim() || undefined);
      setShowCreate(false);
      setCreateTitle('');
      setCreateDesc('');
      loadTickets();
    } catch (err: any) {
      setCreateError(err?.response?.data?.message || err?.message || 'Failed to create support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-4xl mx-auto space-y-5"
    >
      {/* Header */}
      <div className="relative">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-2 top-2 -bottom-2 rounded-[28px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
        />
        <div className={`relative ${STUDIO_CARD} p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <Ticket className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Support Tickets &amp; Inquiries
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Submit connection or billing requests directly to your ISP support desk
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowCreate(true);
              setCreateError(null);
              setCreateTitle('');
              setCreateDesc('');
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-11 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-[13px] font-semibold shadow-[0_3px_0_#047857,0_8px_18px_-5px_rgba(5,150,105,0.4),inset_0_1px_0_rgba(255,255,255,0.28)] active:translate-y-[1px] transition-[transform,background-color,box-shadow] shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Open New Ticket</span>
          </button>
        </div>
      </div>

      {/* Tickets List */}
      <section className={`${STUDIO_CARD} overflow-hidden`}>
        <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Ticket History
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] animate-pulse" />
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No support tickets logged. Fiber link is performing normally.
          </div>
        ) : (
          <>
            {/* Mobile View */}
            <div className="sm:hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {tickets.map((t) => (
                <div key={t.ticket_id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {t.ticket_number}
                    </span>
                    {statusBadge(t.status)}
                  </div>

                  <h3 className="font-semibold text-sm text-slate-900 dark:text-white">{t.title}</h3>

                  {t.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{t.description}</p>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatDate(t.created_at)}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      NOC: {t.assigned_to || 'Assigned'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto customer-portal-scrollbar">
              <table className="w-full text-left text-xs font-mono min-w-[540px] whitespace-nowrap">
                <thead className="bg-[#f4f7fb] dark:bg-[#0d121a] text-slate-500 dark:text-slate-400 text-[11px] border-b border-slate-200/80 dark:border-white/[0.07]">
                  <tr>
                    <th className="px-4 py-3 text-center w-10">#</th>
                    <SortableTableHeader label="Ticket #" sortKey="ticket_number" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Subject / Issue" sortKey="title" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Date" sortKey="created_at" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Desk" sortKey="assigned_to" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Status" sortKey="status" currentSort={sortConfig} onSort={handleSort} align="right" className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                  {sortedTickets.map((t, idx) => (
                    <tr key={t.ticket_id} className="hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors">
                      <td className="px-4 py-3 text-center text-slate-400">{(page - 1) * 10 + idx + 1}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-600 dark:text-emerald-400">{t.ticket_number}</td>
                      <td className="px-4 py-3 font-sans font-medium text-slate-800 dark:text-slate-200">
                        <div className="truncate max-w-[280px]" title={t.title}>{t.title}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-500 font-sans">{formatDate(t.created_at)}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400 font-sans">{t.assigned_to || 'NOC Team'}</td>
                      <td className="px-4 py-3 text-right font-sans">{statusBadge(t.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-white/[0.06] flex justify-between items-center text-xs font-mono">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-200/70 dark:hover:bg-[#222c3d] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="text-slate-500 tabular-nums">Page {page} of {totalPages}</span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-200/70 dark:hover:bg-[#222c3d] transition-colors cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Create Ticket Modal / Bottom Sheet */}
      <AnimatePresence>
        {showCreate && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCreate(false)}
              className="fixed inset-0 bg-slate-950/55 dark:bg-black/70 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-white dark:bg-[#141a24] border-t sm:border border-slate-200 dark:border-white/[0.09] rounded-t-[28px] sm:rounded-[26px] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.4)] overflow-hidden text-slate-900 dark:text-white"
            >
              <div className="sm:hidden flex justify-center pt-3">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/[0.16]" />
              </div>

              <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/[0.08]">
                <div className="flex items-center gap-2.5">
                  <Ticket className="w-[18px] h-[18px] text-emerald-600 dark:text-emerald-400" />
                  <h2 className="text-[15px] font-semibold">Open Support Ticket</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreate} className="flex-1 overflow-y-auto customer-portal-scrollbar p-5 space-y-4">
                {createError && (
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{createError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Problem Type
                  </label>
                  <select
                    onChange={(e) => {
                      if (e.target.value) setCreateTitle(e.target.value);
                    }}
                    className="w-full h-11 px-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] text-slate-900 dark:text-white text-sm focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15"
                  >
                    <option value="">-- Choose issue preset --</option>
                    <option value="Optical Red LOS Light / Fiber Cut">Optical Red LOS Light / Fiber Cut</option>
                    <option value="Slow Speed & High Latency">Slow Speed &amp; High Latency</option>
                    <option value="Router WiFi & Configuration">Router WiFi &amp; Configuration</option>
                    <option value="Billing & Payment Verification">Billing &amp; Payment Verification</option>
                    <option value="Frequent Connection Drops">Frequent Connection Drops</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Subject / Issue Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder="e.g. Fiber link red LED / High ping latency"
                    className="w-full h-11 px-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] text-slate-900 dark:text-white text-sm focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Detailed Description
                  </label>
                  <textarea
                    rows={4}
                    value={createDesc}
                    onChange={(e) => setCreateDesc(e.target.value)}
                    placeholder="Describe the issue, ONU light status, or billing question..."
                    className="w-full p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.08] text-slate-900 dark:text-white text-sm focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 resize-none"
                  />
                </div>

                <div className="pt-3 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    disabled={submitting}
                    className="flex-1 sm:flex-initial h-11 px-5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#222c3d] text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 h-11 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-semibold shadow-[0_3px_0_#047857,0_8px_18px_-5px_rgba(5,150,105,0.4)] active:translate-y-[1px] transition-all disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Submit Ticket</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
