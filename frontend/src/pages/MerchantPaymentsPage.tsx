import { useState, useEffect, useCallback } from 'react';
import { Wallet, Search, Download, Plus, RefreshCw, X, Hash, CreditCard, User, CheckCircle2, RotateCw, AlertTriangle, Link2, EyeOff, ArrowRightLeft, XCircle } from 'lucide-react';
import Swal from 'sweetalert2';
import { escapeHtml } from '@/lib/swal';
import { paymentsService, type OnlineTransactionItem, type OnlineTransactionsSummary, type PopInChargeItem } from '@/services/payments.service';
import { customersService } from '@/services/customers.service';
import { formatInvoiceIdDisplay } from '@/lib/formatInvoiceId';
import { PageHeader, MetricCard, StatusBadge, SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';
import { useToastContext } from '@/contexts/ToastContext';
import { usePermissions } from '@/hooks/usePermissions';

const METHOD_OPTIONS = ['All', 'bkash', 'nagad', 'aamarpay', 'ssl', 'bank', 'card'] as const;
const TYPE_OPTIONS = ['All', 'Payment'] as const;
const ROWS_OPTIONS = [10, 25, 50, 100, 500, 1000, 100000] as const;

function formatCurrency(n: number) {
  return `৳${Number(n).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  } catch {
    return '—';
  }
}

function statusLabel(s: string): string {
  if (s === 'PAID') return 'Success';
  if (s === 'FAILED' || s === 'EXPIRED') return 'Not Matched';
  return 'Pending';
}

const defaultSummary: OnlineTransactionsSummary = {
  today: 0,
  yesterday: 0,
  thisMonth: 0,
  lastMonth: 0,
  filteredTotal: 0,
};

export default function MerchantPaymentsPage() {
  const toast = useToastContext();
  const { canExportData, canCollectPayment, isLevel0 } = usePermissions();
  const [popInCharge, setPopInCharge] = useState('');
  const [popList, setPopList] = useState<PopInChargeItem[]>([]);
  const [type, setType] = useState<string>('All');
  const [method, setMethod] = useState<string>('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [data, setData] = useState<{ items: OnlineTransactionItem[]; total: number; summary: OnlineTransactionsSummary }>({
    items: [],
    total: 0,
    summary: defaultSummary,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'payments' | 'unmatched'>('payments');
  const [unmatchedList, setUnmatchedList] = useState<Array<{
    transaction_id: number;
    event_id?: number | null;
    transaction_ref: string;
    amount: number;
    method: string;
    payment_channel?: string;
    sender_phone?: string;
    raw_reference: string;
    reason?: string;
    receiver_name?: string;
    description: string;
    created_at: string;
  }>>([]);
  const [unmatchedLoading, setUnmatchedLoading] = useState(false);
  const [unmatchedSearch, setUnmatchedSearch] = useState('');

  // Assign Unmatched Modal State
  const [assignTarget, setAssignTarget] = useState<{
    transaction_id: number;
    event_id?: number | null;
    transaction_ref: string;
    amount: number;
    method: string;
    sender_phone?: string;
    raw_reference: string;
  } | null>(null);
  const [assignCustomerSearch, setAssignCustomerSearch] = useState('');
  const [assignCustomerOptions, setAssignCustomerOptions] = useState<Array<{ id: string; code: string; name: string; phone: string }>>([]);
  const [assignCustomerId, setAssignCustomerId] = useState('');
  const [assignMonths, setAssignMonths] = useState(1);
  const [assignSubmitting, setAssignSubmitting] = useState(false);

  // Transfer Paid Payment Modal State (ISP Admin)
  const [transferTarget, setTransferTarget] = useState<OnlineTransactionItem | null>(null);
  const [transferCustomerSearch, setTransferCustomerSearch] = useState('');
  const [transferCustomerOptions, setTransferCustomerOptions] = useState<Array<{ id: string; code: string; name: string; phone: string }>>([]);
  const [transferCustomerId, setTransferCustomerId] = useState('');
  const [transferSubmitting, setTransferSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Add Payment Modal State
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerOptions, setCustomerOptions] = useState<Array<{ id: string; code: string; name: string; phone: string }>>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [addForm, setAddForm] = useState({
    gateway: 'bkash',
    senderName: '',
    transactionRef: '',
    amount: '',
    notes: '',
  });

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await paymentsService.getOnlineTransactions({
        status: 'Success',
        gateway: method === 'All' ? undefined : method,
        popInCharge: popInCharge || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        search: search || undefined,
        page,
        limit: rowsPerPage,
      });
      setData({ items: result.items || [], total: result.total || 0, summary: result.summary || defaultSummary });
      if (Array.isArray(result.popList)) {
        setPopList(result.popList);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to load merchant payments');
      setData({ items: [], total: 0, summary: defaultSummary });
    } finally {
      setLoading(false);
    }
  }, [method, popInCharge, dateFrom, dateTo, search, page, rowsPerPage]);

  const fetchUnmatched = useCallback(async () => {
    setUnmatchedLoading(true);
    try {
      const rows = await paymentsService.getUnmatchedPayments();
      setUnmatchedList(Array.isArray(rows) ? rows : []);
    } catch {
      setUnmatchedList([]);
    } finally {
      setUnmatchedLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetchUnmatched();
  }, [fetchUnmatched]);

  useEffect(() => {
    if (!addModalOpen && !assignTarget && !transferTarget) return;
    const query = transferTarget
      ? transferCustomerSearch
      : assignTarget
        ? assignCustomerSearch
        : customerSearch;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await customersService.getCustomers({ search: query.trim() || undefined, limit: 20, page: 1 });
        if (cancelled) return;
        const rows = (res?.data || []).map((c: any) => ({
          id: String(c.customerId || c.customer_id || ''),
          code: String(c.customerCode || c.customer_code || ''),
          name: String(c.fullName || c.full_name || ''),
          phone: String(c.phone || ''),
        })).filter((c: any) => c.id);
        if (transferTarget) {
          setTransferCustomerOptions(rows);
        } else if (assignTarget) {
          setAssignCustomerOptions(rows);
        } else {
          setCustomerOptions(rows);
        }
      } catch {
        if (!cancelled) {
          if (transferTarget) setTransferCustomerOptions([]);
          else if (assignTarget) setAssignCustomerOptions([]);
          else setCustomerOptions([]);
        }
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addModalOpen, customerSearch, assignTarget, assignCustomerSearch, transferTarget, transferCustomerSearch]);

  const handleSearch = () => {
    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleExport = () => {
    if (!canExportData) {
      toast.error('Permission denied: You do not have permission to export data');
      return;
    }
    if (sortedItems.length === 0) {
      toast.error('No merchant payment records to export');
      return;
    }
    const headers = ['SL', 'ID', 'Sender', 'Ref.No', 'Amount', 'TxNID', 'Method', 'Type', 'Time', 'Status'];
    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = sortedItems.map((r, idx) => [
      (page - 1) * rowsPerPage + idx + 1,
      formatInvoiceIdDisplay(r.invoiceNumber || r.invoiceId || String(r.paymentIntentId)),
      r.payeeName || '—',
      formatInvoiceIdDisplay(r.merchantInvoiceNumber),
      Number(r.amount || 0),
      r.gatewayPaymentId || '—',
      r.gateway || '—',
      'Payment',
      formatDateTime(r.paidAt || r.createdAt),
      statusLabel(r.status),
    ]);
    const csvContent = '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `merchant-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${sortedItems.length} merchant payment record(s)`);
  };

  const handleAdd = () => {
    if (!canCollectPayment) {
      toast.error('Permission denied: You do not have permission to add payments');
      return;
    }
    setSelectedCustomerId('');
    setCustomerSearch('');
    setAddForm({
      gateway: 'bkash',
      senderName: '',
      transactionRef: '',
      amount: '',
      notes: '',
    });
    setAddModalOpen(true);
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(addForm.amount);
    if (!addForm.amount || isNaN(amountNum) || amountNum <= 0) {
      toast.error('Please enter a valid payment amount');
      return;
    }
    if (!addForm.transactionRef.trim()) {
      toast.error('Transaction ID / Reference is required');
      return;
    }
    if (!selectedCustomerId && !addForm.senderName.trim()) {
      toast.error('Please select a customer or enter sender name');
      return;
    }

    setSubmitting(true);
    try {
      const res = await paymentsService.createMerchantPayment({
        customerId: selectedCustomerId || undefined,
        senderName: addForm.senderName.trim() || undefined,
        gateway: addForm.gateway,
        transactionRef: addForm.transactionRef.trim(),
        amount: amountNum,
        notes: addForm.notes.trim() || undefined,
      });
      toast.success(res?.message || 'Merchant payment added successfully');
      setAddModalOpen(false);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to record merchant payment');
    } finally {
      setSubmitting(false);
    }
  };

  const items = data.items;
  const { sortConfig, handleSort, sortedRows: sortedItems } = useTableSort(items, {
    accessors: {
      id: (r) => r.merchantInvoiceNumber || r.paymentIntentId || '',
      time: (r) => r.paidAt || r.createdAt || '',
    },
  });
  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !assignCustomerId) {
      toast.error('Please select a target customer');
      return;
    }
    setAssignSubmitting(true);
    try {
      const res = await paymentsService.assignUnmatchedPayment({
        event_id: assignTarget.event_id ?? undefined,
        transaction_id: assignTarget.transaction_id,
        customer_id: assignCustomerId,
        months: assignMonths,
      });
      toast.success(res?.message || 'Payment assigned and service activated');
      setAssignTarget(null);
      setAssignCustomerId('');
      setAssignCustomerSearch('');
      await Promise.all([fetchUnmatched(), fetchData()]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Unable to assign payment');
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleIgnoreUnmatched = async (item: { transaction_id: number; event_id?: number | null }) => {
    try {
      await paymentsService.ignoreUnmatchedPayment({
        event_id: item.event_id ?? undefined,
        transaction_id: item.transaction_id,
      });
      toast.success('Marked payment as personal / ignored');
      fetchUnmatched();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to update payment');
    }
  };

  const openTransferModal = (item: OnlineTransactionItem) => {
    setTransferTarget(item);
    setTransferCustomerId('');
    setTransferCustomerSearch('');
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !transferCustomerId) {
      toast.error('Please select a target customer');
      return;
    }
    setTransferSubmitting(true);
    try {
      const res = await paymentsService.transferOnlinePayment(transferTarget.paymentIntentId, transferCustomerId);
      toast.success(res?.message || 'Payment transferred successfully');
      setTransferTarget(null);
      setTransferCustomerId('');
      setTransferCustomerSearch('');
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Unable to transfer payment');
    } finally {
      setTransferSubmitting(false);
    }
  };

  const handleCancelOnlinePayment = async (item: OnlineTransactionItem) => {
    const confirm = await Swal.fire({
      title: 'Reverse Payment?',
      html: `<div style="font-size:13px;color:#475569;text-align:left;line-height:1.6;">
        Reverse <b>${escapeHtml(item.gatewayPaymentId || item.merchantInvoiceNumber)}</b>
        (<b>${escapeHtml(formatCurrency(item.amount))}</b>) for <b>${escapeHtml(item.payeeName)}</b>?<br/>
        <span style="font-size:12px;color:#64748b;">This will cancel the duplicate/mistaken payment record and revert the added service validity days.</span>
      </div>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, reverse it',
    });
    if (!confirm.isConfirmed) return;

    setCancellingId(item.paymentIntentId);
    try {
      const res = await paymentsService.cancelOnlinePayment(item.paymentIntentId);
      toast.success(res?.message || 'Payment reversed successfully');
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Unable to reverse payment');
    } finally {
      setCancellingId(null);
    }
  };

  const totalCount = data.total;
  const successCount = data.total;
  const notMatchedCount = unmatchedList.length;
  const filteredUnmatched = unmatchedList.filter((u) => {
    if (!unmatchedSearch.trim()) return true;
    const q = unmatchedSearch.toLowerCase();
    return (
      u.transaction_ref.toLowerCase().includes(q) ||
      (u.raw_reference || '').toLowerCase().includes(q) ||
      (u.sender_phone || '').toLowerCase().includes(q) ||
      (u.method || '').toLowerCase().includes(q) ||
      (u.receiver_name || '').toLowerCase().includes(q)
    );
  });
  const nagadCount = items.filter((i) => i.gateway?.toLowerCase() === 'nagad').length;
  const bkashCount = items.filter((i) => i.gateway?.toLowerCase() === 'bkash').length;

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={<Wallet className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Merchant Payments"
        subtitle="View merchant payment records and gateway reconciliation"
        badge={`${totalCount} Records`}
        backTo="/dashboard"
        actions={
          <div className="flex items-center gap-2">
            {canExportData && (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-sm font-medium shadow-sm transition-colors"
            >
              <Download className="w-4 h-4" /> Export
            </button>
            )}
            {canCollectPayment && (
            <button
              type="button"
              onClick={handleAdd}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" /> Add Payment
            </button>
            )}
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm font-medium">
          {error}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <MetricCard
          title="Total"
          value={totalCount}
          subtext="All merchant entries"
          variant="blue"
        />
        <MetricCard
          title="Success"
          value={successCount}
          subtext="Settled successfully"
          variant="emerald"
        />
        <MetricCard
          title="Not Matched"
          value={notMatchedCount}
          subtext="Requires review"
          variant="rose"
        />
        <MetricCard
          title="Nagad"
          value={nagadCount}
          subtext="Transactions"
          variant="amber"
        />
        <MetricCard
          title="bKash"
          value={bkashCount}
          subtext="Transactions"
          variant="purple"
        />
      </div>

      {/* Mode Switcher Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-1.5 shadow-sm inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('payments')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
            activeTab === 'payments'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Merchant Payments
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('unmatched');
            fetchUnmatched();
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
            activeTab === 'unmatched'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>Unmatched Queue</span>
          {notMatchedCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                activeTab === 'unmatched'
                  ? 'bg-white/20 text-white'
                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
              }`}
            >
              {notMatchedCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'unmatched' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Unmatched &amp; Pending MFS Payments ({filteredUnmatched.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Payments received without a valid customer reference or waiting for balance. Assign directly to a subscriber to activate service.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Search className="w-3.5 h-3.5" />
                </span>
                <input
                  type="text"
                  value={unmatchedSearch}
                  onChange={(e) => setUnmatchedSearch(e.target.value)}
                  placeholder="Search TxnID, sender, ref..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500/20 outline-none"
                />
              </div>
              <button
                type="button"
                onClick={fetchUnmatched}
                disabled={unmatchedLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${unmatchedLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                  <th className="py-3 px-4">SL</th>
                  <th className="py-3 px-4">Provider / Channel</th>
                  <th className="py-3 px-4">TxNID</th>
                  <th className="py-3 px-4">Sender Mobile</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Receiver / POP</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {unmatchedLoading ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400">
                      Loading unmatched payments...
                    </td>
                  </tr>
                ) : filteredUnmatched.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400">
                      All received MFS payments are reconciled cleanly.
                    </td>
                  </tr>
                ) : (
                  filteredUnmatched.map((u, idx) => {
                    const reasonLabel =
                      u.reason === 'insufficient_reseller_balance'
                        ? 'Insufficient Reseller Balance'
                        : u.reason === 'customer_not_found'
                        ? 'Customer Not Found'
                        : 'Missing Reference';
                    return (
                      <tr key={u.transaction_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 text-xs font-semibold text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 uppercase text-xs">
                            {u.method}
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                            {u.payment_channel === 'send_money' ? 'Send Money' : 'Merchant Payment'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                          {u.transaction_ref}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {u.sender_phone || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                          {u.raw_reference || <span className="text-slate-400 italic">None</span>}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                          {formatCurrency(u.amount)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {u.receiver_name || 'ISP Admin'}
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            {reasonLabel}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(u.created_at)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setAssignTarget(u);
                                setAssignCustomerId('');
                                setAssignCustomerSearch(u.raw_reference || u.sender_phone || '');
                                setAssignMonths(1);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors"
                            >
                              <Link2 className="w-3.5 h-3.5" /> Assign
                            </button>
                            <button
                              type="button"
                              onClick={() => handleIgnoreUnmatched(u)}
                              title="Ignore personal payment"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 text-xs font-semibold"
                            >
                              <EyeOff className="w-3.5 h-3.5" /> Ignore
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
      <>
      {/* Filters Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          {isLevel0 && (
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">POP In Charge</label>
            <select
              value={popInCharge}
              onChange={(e) => {
                setPage(1);
                setPopInCharge(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            >
              <option value="">All POPs</option>
              {popList.map((p) => (
                <option key={p.user_id} value={String(p.user_id)}>
                  {`${p.first_name || ''} ${p.last_name || ''}`.trim() || p.username}
                </option>
              ))}
            </select>
          </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            >
              {TYPE_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">Method</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            >
              {METHOD_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">Date From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">Date To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSearch}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm transition-colors shadow-sm"
            >
              <Search className="w-4 h-4" /> Filter
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Show:</span>
            <select
              value={rowsPerPage}
              onChange={(e) => setRowsPerPage(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-500/20 outline-none"
            >
              {ROWS_OPTIONS.map((n) => (
                <option key={n} value={n}>{n === 100000 ? 'Show All' : `${n} rows`}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 flex-1 max-w-sm">
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Ref, sender, amount..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            />
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50">
                <th className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider w-12">SL</th>
                <SortableTableHeader label="ID" sortKey="invoiceNumber" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Sender" sortKey="payeeName" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Ref.No" sortKey="merchantInvoiceNumber" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Amount" sortKey="amount" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="TxNID" sortKey="gatewayPaymentId" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Method" sortKey="gateway" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Type" sortKey="payType" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Time" sortKey="time" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
                <SortableTableHeader label="Status" sortKey="status" currentSort={sortConfig} onSort={handleSort} className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    <div className="inline-flex items-center gap-2 text-sm">
                      <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
                      Loading merchant payments...
                    </div>
                  </td>
                </tr>
              ) : sortedItems.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400 text-sm">
                    No merchant payment records found matching criteria
                  </td>
                </tr>
              ) : (
                sortedItems.map((r, idx) => (
                  <tr
                    key={r.paymentIntentId}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {(page - 1) * rowsPerPage + idx + 1}
                    </td>
                    <td className="py-3 px-4 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {formatInvoiceIdDisplay(r.invoiceNumber || r.invoiceId || String(r.paymentIntentId))}
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-800 dark:text-slate-200">{r.payeeName}</td>
                    <td className="py-3 px-4 text-sm text-slate-600 dark:text-slate-400 font-mono text-xs">
                      {formatInvoiceIdDisplay(r.merchantInvoiceNumber)}
                    </td>
                    <td className="py-3 px-4 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {formatCurrency(r.amount)}
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-600 dark:text-slate-400 font-mono text-xs">
                      {r.gatewayPaymentId || '—'}
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-700 dark:text-slate-300 font-medium">
                      {r.gateway}
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-600 dark:text-slate-400">Payment</td>
                    <td className="py-3 px-4 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(r.paidAt || r.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <StatusBadge
                          status={
                            r.status === 'PAID'
                              ? 'paid'
                              : r.status === 'FAILED' || r.status === 'EXPIRED'
                                ? 'failed'
                                : 'pending'
                          }
                        />
                        {isLevel0 && r.status === 'PAID' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openTransferModal(r)}
                              disabled={cancellingId === r.paymentIntentId}
                              title="Transfer payment to another customer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-semibold transition-colors disabled:opacity-50"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Transfer</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelOnlinePayment(r)}
                              disabled={cancellingId === r.paymentIntentId}
                              title="Reverse / cancel duplicate or mistaken payment"
                              className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-3">
          <span>
            Showing {loading || data.total === 0 ? 0 : (page - 1) * rowsPerPage + 1} to {loading ? 0 : Math.min(page * rowsPerPage, data.total)} of {data.total} entries
          </span>
          {data.total > rowsPerPage && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-semibold text-slate-700 dark:text-slate-300">Page {page}</span>
              <button
                type="button"
                disabled={page * rowsPerPage >= data.total || loading}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>
      </>
      )}

      {/* Assign Unmatched Payment Modal */}
      {assignTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
          onClick={() => !assignSubmitting && setAssignTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold">Assign Unmatched Payment</h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  {assignTarget.method.toUpperCase()} · ৳{assignTarget.amount} · Txn {assignTarget.transaction_ref}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !assignSubmitting && setAssignTarget(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit}>
              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Search Subscriber (Name, Customer ID, PPPoE, or Phone) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative mb-2">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    <input
                      type="text"
                      value={assignCustomerSearch}
                      onChange={(e) => setAssignCustomerSearch(e.target.value)}
                      placeholder="Type customer name, code, PPPoE or mobile..."
                      className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <select
                    required
                    value={assignCustomerId}
                    onChange={(e) => setAssignCustomerId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                  >
                    <option value="">— Select customer —</option>
                    {assignCustomerOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.code} — {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Renewal Validity (Months)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={assignMonths}
                    onChange={(e) => setAssignMonths(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                  />
                </div>
              </div>

              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setAssignTarget(null)}
                  disabled={assignSubmitting}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assignSubmitting || !assignCustomerId}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{assignSubmitting ? 'Assigning...' : 'Assign & Activate'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Payment Modal (ISP Admin) */}
      {transferTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
          onClick={() => !transferSubmitting && setTransferTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-700 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>Transfer Payment</span>
                </h2>
                <p className="text-xs text-indigo-100 mt-0.5">
                  {transferTarget.gateway.toUpperCase()} • {formatCurrency(transferTarget.amount)} • Txn: {transferTarget.gatewayPaymentId || transferTarget.merchantInvoiceNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                disabled={transferSubmitting}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTransferSubmit}>
              <div className="p-5 sm:p-6 space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <p>
                    <span className="font-semibold">Current Customer:</span> {transferTarget.payeeName || '—'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Reverts added days on the current customer and credits this payment &amp; validity to the selected target customer.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Select Target Customer (Name, Code, PPPoE, or Phone) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative mb-2">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    <input
                      type="text"
                      value={transferCustomerSearch}
                      onChange={(e) => setTransferCustomerSearch(e.target.value)}
                      placeholder="Type customer name, ID, PPPoE or mobile..."
                      className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <select
                    required
                    value={transferCustomerId}
                    onChange={(e) => setTransferCustomerId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                  >
                    <option value="">— Select target customer —</option>
                    {transferCustomerOptions
                      .filter((c) => !transferTarget.customerId || String(c.id) !== String(transferTarget.customerId))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.code} — {c.name} ({c.phone})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  disabled={transferSubmitting}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transferSubmitting || !transferCustomerId}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm disabled:opacity-50"
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>{transferSubmitting ? 'Transferring...' : 'Transfer Payment'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Merchant Payment Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
          onClick={() => !submitting && setAddModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold leading-tight">Add Merchant Payment</h3>
                  <p className="text-xs text-blue-100/90 mt-0.5">
                    Record a bKash, Nagad, SSL or bank merchant payment
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setAddModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePayment}>
              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Link Customer <span className="text-slate-400 font-normal">(Optional — auto-activates &amp; splits commission)</span>
                  </label>
                  <div className="space-y-2">
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Search className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="text"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="Search customer by name, phone or ID..."
                        className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setSelectedCustomerId(cid);
                        const match = customerOptions.find((c) => c.id === cid);
                        if (match) {
                          setAddForm((prev) => ({ ...prev, senderName: match.name }));
                        }
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                    >
                      <option value="">— No customer linked (General merchant entry) —</option>
                      {customerOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.code} — {c.name} ({c.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!selectedCustomerId && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Sender Name <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <User className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        value={addForm.senderName}
                        onChange={(e) => setAddForm((f) => ({ ...f, senderName: e.target.value }))}
                        placeholder="Sender name or account title"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Gateway / Method <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <CreditCard className="w-4 h-4" />
                      </span>
                      <select
                        value={addForm.gateway}
                        onChange={(e) => setAddForm((f) => ({ ...f, gateway: e.target.value }))}
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                      >
                        <option value="bkash">bKash</option>
                        <option value="nagad">Nagad</option>
                        <option value="aamarpay">aamarPay</option>
                        <option value="ssl">SSLCommerz</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="card">Card</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Amount (BDT) <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 font-bold text-sm">
                        ৳
                      </span>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={addForm.amount}
                        onChange={(e) => setAddForm((f) => ({ ...f, amount: e.target.value }))}
                        placeholder="0.00"
                        className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono font-bold"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Transaction ID / Reference <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Hash className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={addForm.transactionRef}
                      onChange={(e) => setAddForm((f) => ({ ...f, transactionRef: e.target.value }))}
                      placeholder="e.g. BKS89A7F2C1"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Notes <span className="text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={addForm.notes}
                    onChange={(e) => setAddForm((f) => ({ ...f, notes: e.target.value }))}
                    placeholder="Optional reconciliation remarks"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-none font-medium"
                  />
                </div>
              </div>

              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <RotateCw className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Save Payment</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
