import { useEffect, useState } from 'react';
import {
  MessageSquare,
  Save,
  Send,
  RefreshCw,
  Plus,
  Coins,
  Building2,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import { saasFinanceService, PlatformSmsOverviewResponse } from '@/services/saas-finance.service';

const formatBdt = (n: number) =>
  `৳${Number(n || 0).toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function SaaSSmsPage() {
  const toast = useToastContext();
  const [data, setData] = useState<PlatformSmsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [provider, setProvider] = useState('mim_sms');
  const [isEnabled, setIsEnabled] = useState(false);
  const [apiUsername, setApiUsername] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [senderId, setSenderId] = useState('');
  const [defaultRate, setDefaultRate] = useState(0.35);

  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);

  // Credit Adjust modal
  const [adjustTarget, setAdjustTarget] = useState<PlatformSmsOverviewResponse['tenants'][0] | null>(null);
  const [adjustType, setAdjustType] = useState<'topup' | 'deduct'>('topup');
  const [adjustAmount, setAdjustAmount] = useState('500');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await saasFinanceService.getPlatformSmsOverview();
      setData(res);
      setProvider(res.config.provider || 'mim_sms');
      setIsEnabled(res.config.isEnabled);
      setApiUsername(res.config.apiUsername || '');
      setApiKey(res.config.apiKey || '');
      setSenderId(res.config.senderId || '');
      setDefaultRate(res.config.defaultRatePerSms || 0.35);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to load SaaS SMS configuration');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saasFinanceService.savePlatformSmsConfig({
        provider,
        isEnabled,
        apiUsername,
        apiKey,
        senderId,
        defaultRatePerSms: defaultRate,
      });
      toast.success('Platform Global SMS gateway saved');
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save SMS configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSms = async () => {
    if (!testPhone.trim()) {
      toast.error('Enter a recipient phone number');
      return;
    }
    setTesting(true);
    try {
      await saasFinanceService.testPlatformSms(testPhone.trim());
      toast.success('Test SMS dispatched via SaaS Master Gateway');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Test SMS failed');
    } finally {
      setTesting(false);
    }
  };

  const handleSwitchMode = async (tid: string, smsMode: 'own' | 'global') => {
    try {
      await saasFinanceService.updateTenantGatewaySmsMode(tid, { smsMode });
      toast.success(`Switched ISP SMS mode to ${smsMode.toUpperCase()}`);
      loadData();
    } catch {
      toast.error('Failed to update SMS mode');
    }
  };

  const handleCreditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjusting(true);
    try {
      await saasFinanceService.adjustTenantSmsCredit({
        tenantId: Number(adjustTarget.tenantId),
        amount: Number(adjustAmount),
        type: adjustType,
        notes: adjustNotes.trim() || undefined,
      });
      toast.success('ISP SMS wallet updated');
      setAdjustTarget(null);
      setAdjustNotes('');
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Adjustment failed');
    } finally {
      setAdjusting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="w-full min-w-0 flex items-center justify-center py-24">
        <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<MessageSquare className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="SaaS Master SMS & Global SMS Pool"
        subtitle="Configure platform SMS gateway for system alerts & SaaS billing reminders, and manage ISP SMS credit wallets"
        badge={`${data?.tenants.filter((t) => t.smsMode === 'global').length ?? 0} Global SMS ISPs`}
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Platform Master SMS Config */}
        <form
          onSubmit={handleSaveConfig}
          className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Platform Master SMS API</h2>
              <p className="text-xs text-slate-500 mt-0.5">Used for SaaS alerts and ISPs on Global SMS mode</p>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <ModernCheckbox checked={isEnabled} onChange={setIsEnabled} ariaLabel="Active" />
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Active</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="mim_sms">MiM SMS</option>
                <option value="greenweb">GreenWeb BD</option>
                <option value="bulksmsbd">BulkSMS BD</option>
                <option value="infobip">Infobip</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Default Rate / SMS (৳)</label>
              <input
                type="number"
                step="0.01"
                value={defaultRate}
                onChange={(e) => setDefaultRate(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">API Username / Email</label>
            <input
              type="text"
              value={apiUsername}
              onChange={(e) => setApiUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">API Key / Token</label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Sender ID / Masking</label>
              <input
                type="text"
                value={senderId}
                onChange={(e) => setSenderId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>Save Platform SMS Gateway</span>
          </button>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Send Test SMS</label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="017XXXXXXXX"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
              <button
                type="button"
                disabled={testing}
                onClick={handleTestSms}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold shrink-0"
              >
                <Send className="w-3.5 h-3.5 text-blue-600" />
                <span>Test</span>
              </button>
            </div>
          </div>
        </form>

        {/* ISP SMS Wallets & Mode Controls */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600" />
              ISP SMS Modes &amp; Credit Wallets
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Switch ISPs to Global SMS Pool and top up or adjust SMS balances
            </p>
          </div>
          {/* Mobile App Card List */}
          <div className="md:hidden space-y-3">
            {(data?.tenants || []).map((t) => (
              <div key={t.tenantId} className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{t.tenantName}</p>
                    <p className="text-[11px] text-slate-400">Code: {t.tenantCode} · {t.totalSent.toLocaleString()} sent</p>
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => handleSwitchMode(t.tenantId, 'own')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${t.smsMode === 'own' ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'text-slate-500'}`}
                    >
                      Own
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode(t.tenantId, 'global')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${t.smsMode === 'global' ? 'bg-blue-600 text-white' : 'text-slate-500'}`}
                    >
                      Global
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <p className="text-[10px] text-slate-400">Balance ({formatBdt(t.effectiveRate)}/SMS)</p>
                    <p className="text-base font-bold text-emerald-600 dark:text-emerald-400">{formatBdt(t.smsBalance)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdjustTarget(t)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                  >
                    <Coins className="w-3.5 h-3.5" />
                    <span>Adjust Credit</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">ISP Company</th>
                  <th className="py-2.5 pr-3">SMS Mode</th>
                  <th className="py-2.5 pr-3 text-right">Rate/SMS</th>
                  <th className="py-2.5 pr-3 text-right">Wallet Balance</th>
                  <th className="py-2.5 pr-3 text-right">Sent</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.tenants || []).map((t) => (
                  <tr key={t.tenantId}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{t.tenantName}</div>
                      <div className="text-[11px] text-slate-400">Code: {t.tenantCode}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => handleSwitchMode(t.tenantId, 'own')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            t.smsMode === 'own' ? 'bg-white dark:bg-slate-900 shadow-2xs' : 'text-slate-500'
                          }`}
                        >
                          Own
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchMode(t.tenantId, 'global')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            t.smsMode === 'global' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-500'
                          }`}
                        >
                          Global
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right text-xs">{formatBdt(t.effectiveRate)}</td>
                    <td className="py-2.5 pr-3 text-right font-bold text-emerald-600">{formatBdt(t.smsBalance)}</td>
                    <td className="py-2.5 pr-3 text-right text-xs text-slate-500">{t.totalSent.toLocaleString()}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setAdjustTarget(t)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold"
                      >
                        <Coins className="w-3.5 h-3.5" />
                        <span>Credit</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Credit Transactions Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Recent SMS Credit Transactions</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-left text-slate-500 font-semibold">
                <th className="py-2.5 pr-3">Date</th>
                <th className="py-2.5 pr-3">ISP</th>
                <th className="py-2.5 pr-3">Type</th>
                <th className="py-2.5 pr-3 text-right">Amount</th>
                <th className="py-2.5 pr-3 text-right">SMS Parts</th>
                <th className="py-2.5 pr-3 text-right">Balance After</th>
                <th className="py-2.5">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.transactions || []).length === 0 ? (
                <tr><td colSpan={7} className="py-6 text-center text-slate-400">No SMS credit activity yet.</td></tr>
              ) : (
                data?.transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-3 text-slate-500">{tx.createdAt}</td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{tx.tenantName}</td>
                    <td className="py-2.5 pr-3 uppercase font-bold">{tx.txnType.replace('_', ' ')}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold">{formatBdt(tx.amount)}</td>
                    <td className="py-2.5 pr-3 text-right">{tx.smsCount}</td>
                    <td className="py-2.5 pr-3 text-right font-bold">{formatBdt(tx.balanceAfter)}</td>
                    <td className="py-2.5 text-slate-500">{tx.notes}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Credit Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreditSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Adjust SMS Credit — {adjustTarget.tenantName}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Current Balance: {formatBdt(adjustTarget.smsBalance)}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Action</label>
                <select
                  value={adjustType}
                  onChange={(e) => setAdjustType(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="topup">Add Credit (+)</option>
                  <option value="deduct">Deduct (-)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Amount (BDT)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reference / Notes</label>
              <input
                type="text"
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                placeholder="e.g. Paid via bKash"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjusting}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>Apply</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
