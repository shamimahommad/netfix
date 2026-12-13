import { useEffect, useState } from 'react';
import { TrendingUp, Plus, Trash2, RefreshCw, DollarSign, Wallet } from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { useToastContext } from '@/contexts/ToastContext';
import { saasFinanceService, SaasFinanceOverviewResponse } from '@/services/saas-finance.service';

const formatBdt = (n: number) =>
  `৳${Number(n || 0).toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function SaaSFinancePage() {
  const toast = useToastContext();
  const [data, setData] = useState<SaasFinanceOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('server');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await saasFinanceService.getFinanceOverview();
      setData(res);
    } catch {
      toast.error('Unable to load SaaS profit & cashflow overview');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || Number(amount) <= 0) {
      toast.error('Title and positive amount are required');
      return;
    }
    setSaving(true);
    try {
      await saasFinanceService.createExpense({
        title: title.trim(),
        category,
        amount: Number(amount),
        expenseDate,
        reference: reference.trim(),
      });
      toast.success('Expense recorded');
      setTitle('');
      setAmount('');
      setReference('');
      loadData();
    } catch {
      toast.error('Failed to record expense');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await saasFinanceService.deleteExpense(id);
      toast.success('Expense deleted');
      loadData();
    } catch {
      toast.error('Failed to delete expense');
    }
  };

  if (loading && !data) {
    return (
      <div className="w-full min-w-0 flex items-center justify-center py-24">
        <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
      </div>
    );
  }

  const s = data?.summary;

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="SaaS Profit, Cashflow & Expenses"
        subtitle="Track SaaS subscription income, Global Gateway fee revenue, SMS wallet sales, and platform operating expenses"
        actions={
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      {s && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">Total SaaS Revenue</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{formatBdt(s.totalPlatformIncome)}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Subs: {formatBdt(s.subscriptionRevenue)} · Fees: {formatBdt(s.platformFeeIncome)} · SMS: {formatBdt(s.smsCreditRevenue)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">Operating Expenses</p>
            <p className="text-2xl font-bold text-rose-600 mt-1 tabular-nums">{formatBdt(s.totalExpenses)}</p>
            <p className="text-[11px] text-slate-500 mt-1">Servers, SMS vendor, ops</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">Net SaaS Profit</p>
            <p className={`text-2xl font-bold mt-1 tabular-nums ${s.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {formatBdt(s.netProfit)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Pending Sub Dues: {formatBdt(s.subscriptionDue)}</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Global Gateway Escrow</p>
            <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">{formatBdt(s.globalPendingPayout)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Held payable to ISPs (Settled: {formatBdt(s.globalSettledPayout)})
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleAddExpense}
          className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-blue-600" />
              Record SaaS Expense
            </h2>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Expense Title</label>
            <input
              type="text"
              required
              placeholder="e.g. Hetzner Cloud VPS / MiM SMS Bulk"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="server">Server / Cloud</option>
                <option value="sms_vendor">SMS Vendor</option>
                <option value="gateway_fee">Gateway Fee</option>
                <option value="marketing">Marketing</option>
                <option value="salary">Team / Ops</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Amount (BDT)</label>
              <input
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Date</label>
              <input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reference</label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Add Expense</span>
          </button>
        </form>

        <div className="xl:col-span-8 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Wallet className="w-4 h-4 text-blue-600" />
                Monthly Cashflow
              </h2>
            </div>
            <div className="md:hidden space-y-2.5">
              {(data?.cashflow || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No cashflow entries yet.</p>
              ) : (
                data?.cashflow.map((c) => (
                  <div key={c.month} className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{c.month}</p>
                      <p className="text-[11px] text-slate-500">In: {formatBdt(c.subscriptionIncome)} · Out: {formatBdt(c.expenses)}</p>
                    </div>
                    <span className="font-bold text-sm text-emerald-600 dark:text-emerald-400">{formatBdt(c.netCashflow)}</span>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-4">Month</th>
                    <th className="py-2.5 pr-4 text-right">Subscription Income</th>
                    <th className="py-2.5 pr-4 text-right">Expenses</th>
                    <th className="py-2.5 text-right">Net Cashflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(data?.cashflow || []).length === 0 ? (
                    <tr><td colSpan={4} className="py-6 text-center text-xs text-slate-400">No cashflow entries yet.</td></tr>
                  ) : (
                    data?.cashflow.map((c) => (
                      <tr key={c.month}>
                        <td className="py-2.5 pr-4 font-semibold">{c.month}</td>
                        <td className="py-2.5 pr-4 text-right text-emerald-600">{formatBdt(c.subscriptionIncome)}</td>
                        <td className="py-2.5 pr-4 text-right text-rose-600">{formatBdt(c.expenses)}</td>
                        <td className="py-2.5 text-right font-bold">{formatBdt(c.netCashflow)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Expense Ledger</h2>
            </div>
            <div className="md:hidden space-y-2.5">
              {(data?.expenses || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No expenses recorded yet.</p>
              ) : (
                data?.expenses.map((ex) => (
                  <div key={ex.id} className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{ex.title}</p>
                      <p className="text-[11px] text-slate-500 uppercase">{ex.category.replace('_', ' ')} · {ex.expenseDate}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-rose-600">{formatBdt(ex.amount)}</span>
                      <button type="button" onClick={() => handleDelete(ex.id)} className="text-rose-500 p-1">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-slate-500 font-semibold">
                    <th className="py-2.5 pr-3">Date</th>
                    <th className="py-2.5 pr-3">Title</th>
                    <th className="py-2.5 pr-3">Category</th>
                    <th className="py-2.5 pr-3 text-right">Amount</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(data?.expenses || []).length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-slate-400">No expenses recorded yet.</td></tr>
                  ) : (
                    data?.expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="py-2.5 pr-3 text-slate-500">{ex.expenseDate}</td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{ex.title}</td>
                        <td className="py-2.5 pr-3 uppercase">{ex.category.replace('_', ' ')}</td>
                        <td className="py-2.5 pr-3 text-right font-bold text-rose-600">{formatBdt(ex.amount)}</td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDelete(ex.id)}
                            className="text-rose-500 hover:text-rose-700 p-1"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
