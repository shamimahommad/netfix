import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FileText,
  ChevronLeft,
  ChevronRight,
  Banknote,
  Receipt,
  Calendar,
  CreditCard,
  ArrowRight,
} from 'lucide-react';
import {
  customerPortalService,
  CustomerPaymentHistoryItem,
  CustomerInvoiceItem,
} from '@/services/customer-portal.service';
import { formatInvoiceIdDisplay, formatRealTrxId } from '@/lib/formatInvoiceId';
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

function formatAmount(n: number): string {
  return Number(n).toLocaleString();
}

function getStatusStyle(status: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'paid' || s === 'completed') {
    return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25';
  }
  if (s === 'failed' || s === 'overdue' || s === 'expired') {
    return 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-rose-500/25';
  }
  if (s === 'pending' || s === 'partial') {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25';
  }
  return 'bg-[#f4f7fb] text-slate-700 dark:bg-[#1a2230] dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]';
}

const STUDIO_CARD =
  'bg-white dark:bg-[#141a24] rounded-[24px] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_14px_34px_-14px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_18px_44px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]';

export default function CustomerPaymentHistoryPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'payments' | 'invoices'>(() =>
    location.pathname.endsWith('/invoices') ? 'invoices' : 'payments'
  );
  const [payments, setPayments] = useState<CustomerPaymentHistoryItem[]>([]);
  const [invoices, setInvoices] = useState<CustomerInvoiceItem[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [meta, setMeta] = useState<{ total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const { sortConfig, handleSort, sortedRows: sortedPayments } = useTableSort(payments);
  const { sortConfig: invSort, handleSort: handleInvSort, sortedRows: sortedInvoices } = useTableSort(invoices);

  useEffect(() => {
    setActiveTab(location.pathname.endsWith('/invoices') ? 'invoices' : 'payments');
  }, [location.pathname]);

  useEffect(() => {
    setLoading(true);
    customerPortalService
      .getPaymentHistory(page, 12)
      .then((res) => {
        setPayments(res.data || []);
        setTotalPages(res.meta?.totalPages ?? 1);
        setMeta(res.meta ?? null);
      })
      .catch(() => setPayments([]))
      .finally(() => setLoading(false));
  }, [page]);

  useEffect(() => {
    setInvoicesLoading(true);
    customerPortalService
      .getInvoices(1, 50)
      .then((res) => setInvoices(res.data || []))
      .catch(() => setInvoices([]))
      .finally(() => setInvoicesLoading(false));
  }, []);

  const totalPaid = payments.reduce((sum, p) => sum + (p.amount ?? 0), 0);
  const paidCount = payments.filter((p) => (p.status || '').toLowerCase() === 'paid').length;
  const dueInvoicesCount = invoices.filter((inv) => (inv.balanceDue ?? 0) > 0).length;
  const totalInvoiceDue = invoices.reduce((sum, inv) => sum + (inv.balanceDue ?? 0), 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-4xl mx-auto space-y-5 pb-24 lg:pb-8"
    >
      {/* Header */}
      <div className="relative">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-2 top-2 -bottom-2 rounded-[28px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
        />
        <div className={`relative ${STUDIO_CARD} p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              {activeTab === 'invoices' ? 'My Invoices' : 'Payment History & Receipts'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {activeTab === 'invoices'
                ? 'Monthly billing statements and pending dues'
                : 'Verified subscriber transactions and billing records'}
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            <div className="inline-flex rounded-xl p-1 bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => navigate('/customer/payment-history')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'payments'
                    ? 'bg-white dark:bg-[#141a24] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Payments
              </button>
              <button
                type="button"
                onClick={() => navigate('/customer/invoices')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  activeTab === 'invoices'
                    ? 'bg-white dark:bg-[#141a24] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span>Invoices</span>
                {dueInvoicesCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    {dueInvoicesCount}
                  </span>
                )}
              </button>
            </div>
            {(activeTab === 'invoices' ? invoices.length > 0 : Boolean(meta)) && (
              <div className="hidden sm:block px-3 py-1.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] text-xs font-mono text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] tabular-nums">
                Records:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {activeTab === 'invoices' ? invoices.length : meta?.total ?? 0}
                </strong>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
        <div className={`${STUDIO_CARD} p-4 sm:p-5 flex items-center gap-3.5`}>
          <div className="w-11 h-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Banknote className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {activeTab === 'invoices' ? 'Total Due' : 'Total Settled'}
            </p>
            <p
              className={`text-lg sm:text-xl font-mono font-semibold truncate tabular-nums ${
                activeTab === 'invoices' && totalInvoiceDue > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              ৳{formatAmount(activeTab === 'invoices' ? totalInvoiceDue : totalPaid)}
            </p>
          </div>
        </div>

        <div className={`${STUDIO_CARD} p-4 sm:p-5 flex items-center gap-3.5`}>
          <div className="w-11 h-11 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {activeTab === 'invoices' ? 'Invoices' : 'Transactions'}
            </p>
            <p className="text-lg sm:text-xl font-mono font-semibold text-slate-900 dark:text-white truncate tabular-nums">
              {activeTab === 'invoices' ? (
                <>
                  {invoices.length}{' '}
                  <span className="text-xs font-sans font-normal text-slate-400">({dueInvoicesCount} due)</span>
                </>
              ) : (
                <>
                  {meta?.total ?? payments.length}{' '}
                  <span className="text-xs font-sans font-normal text-slate-400">({paidCount} paid)</span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Invoices View */}
      {activeTab === 'invoices' ? (
        <section className={`${STUDIO_CARD} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Customer Invoices
            </h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {invoices.length} total
            </span>
          </div>

          {invoicesLoading ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] animate-pulse" />
              ))}
            </div>
          ) : invoices.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No invoices found for your account.
            </div>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                {invoices.map((inv) => {
                  const due = inv.balanceDue ?? 0;
                  return (
                    <div key={inv.invoiceId} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                          #{formatInvoiceIdDisplay(inv.invoiceNumber)}
                        </span>
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${getStatusStyle(inv.status)}`}>
                          {inv.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatDate(inv.invoiceDate)}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          ৳{formatAmount(inv.totalAmount ?? 0)}
                        </span>
                      </div>
                      {due > 0 && (
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-xs font-mono text-amber-600 dark:text-amber-400">
                            Due: ৳{formatAmount(due)}
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate(`/customer/pay-bill?mode=invoice&invoiceId=${encodeURIComponent(inv.invoiceId)}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <span>Pay Now</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden sm:block overflow-x-auto customer-portal-scrollbar">
                <table className="w-full text-left text-xs font-mono min-w-[540px] whitespace-nowrap">
                  <thead className="bg-[#f4f7fb] dark:bg-[#0d121a] text-slate-500 dark:text-slate-400 text-[11px] border-b border-slate-200/80 dark:border-white/[0.07]">
                    <tr>
                      <th className="px-4 py-3 text-center w-10">#</th>
                      <SortableTableHeader label="Invoice #" sortKey="invoiceNumber" currentSort={invSort} onSort={handleInvSort} className="px-4 py-3" />
                      <SortableTableHeader label="Date" sortKey="invoiceDate" currentSort={invSort} onSort={handleInvSort} className="px-4 py-3" />
                      <SortableTableHeader label="Amount" sortKey="totalAmount" currentSort={invSort} onSort={handleInvSort} className="px-4 py-3" />
                      <SortableTableHeader label="Due" sortKey="balanceDue" currentSort={invSort} onSort={handleInvSort} className="px-4 py-3" />
                      <SortableTableHeader label="Status" sortKey="status" currentSort={invSort} onSort={handleInvSort} className="px-4 py-3" />
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                    {sortedInvoices.map((inv, idx) => {
                      const due = inv.balanceDue ?? 0;
                      return (
                        <tr key={inv.invoiceId} className="hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors">
                          <td className="px-4 py-3 text-center text-slate-400">{idx + 1}</td>
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                            #{formatInvoiceIdDisplay(inv.invoiceNumber)}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300 font-sans">
                            {formatDate(inv.invoiceDate)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white tabular-nums">
                            ৳{formatAmount(inv.totalAmount ?? 0)}
                          </td>
                          <td className="px-4 py-3 font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                            ৳{formatAmount(due)}
                          </td>
                          <td className="px-4 py-3 font-sans">
                            <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium ${getStatusStyle(inv.status)}`}>
                              {inv.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-sans">
                            {due > 0 ? (
                              <button
                                type="button"
                                onClick={() => navigate(`/customer/pay-bill?mode=invoice&invoiceId=${encodeURIComponent(inv.invoiceId)}`)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                <span>Pay Now</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Settled</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : (
        <>
      {/* Ledger Card */}
      <section className={`${STUDIO_CARD} overflow-hidden`}>
        <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Billing Ledger
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] animate-pulse" />
            ))}
          </div>
        ) : payments.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No previous payment statements found.
          </div>
        ) : (
          <>
            {/* Mobile View */}
            <div className="sm:hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {payments.map((p) => (
                <div key={p.paymentId} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {formatRealTrxId(p.tranId)}
                    </span>
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${getStatusStyle(p.status)}`}>
                      {p.status || 'Paid'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {formatDate(p.paidAt)}
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 text-sm tabular-nums">
                      ৳{formatAmount(p.amount ?? 0)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                    <span className="font-mono uppercase">{p.gateway || 'CASH'}</span>
                    {(p.remarks || p.doneBy) && (
                      <span className="truncate max-w-[170px] text-slate-400">
                        {p.remarks || `By ${p.doneBy}`}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto customer-portal-scrollbar">
              <table className="w-full text-left text-xs font-mono min-w-[500px] whitespace-nowrap">
                <thead className="bg-[#f4f7fb] dark:bg-[#0d121a] text-slate-500 dark:text-slate-400 text-[11px] border-b border-slate-200/80 dark:border-white/[0.07]">
                  <tr>
                    <th className="px-4 py-3 text-center w-10">#</th>
                    <SortableTableHeader label="Date" sortKey="paidAt" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Transaction #" sortKey="tranId" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Gateway" sortKey="gateway" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Amount" sortKey="amount" currentSort={sortConfig} onSort={handleSort} className="px-4 py-3" />
                    <SortableTableHeader label="Status" sortKey="status" currentSort={sortConfig} onSort={handleSort} align="right" className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                  {sortedPayments.map((p, idx) => (
                    <tr key={p.paymentId} className="hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors">
                      <td className="px-4 py-3 text-center text-slate-400">{(page - 1) * 12 + idx + 1}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 font-sans">{formatDate(p.paidAt)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{formatRealTrxId(p.tranId)}</td>
                      <td className="px-4 py-3 uppercase font-medium text-slate-600 dark:text-slate-300">{p.gateway || 'CASH'}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-600 dark:text-emerald-400 text-sm tabular-nums">
                        ৳{formatAmount(p.amount ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-right font-sans">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium ${getStatusStyle(p.status)}`}>
                          {p.status || 'Paid'}
                        </span>
                      </td>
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
        </>
      )}
    </motion.div>
  );
}
