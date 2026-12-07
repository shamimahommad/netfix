import { useEffect, useState } from 'react';
import { Mail, Save, Send } from 'lucide-react';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import { saasFinanceService, SmtpConfig } from '@/services/saas-finance.service';

export default function SaaSSmtpSettingsCard() {
  const toast = useToastContext();
  const [cfg, setCfg] = useState<SmtpConfig>({
    enabled: false,
    host: '',
    port: 587,
    encryption: 'tls',
    username: '',
    password: '',
    fromEmail: '',
    fromName: 'Mugdho ISP SaaS',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    saasFinanceService
      .getSmtpConfig()
      .then((d) => {
        if (d) setCfg(d);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saasFinanceService.saveSmtpConfig(cfg);
      toast.success('Platform SMTP configuration saved');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save SMTP configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!testEmail.trim()) {
      toast.error('Enter recipient email address');
      return;
    }
    setSendingTest(true);
    try {
      await saasFinanceService.sendTestEmail(testEmail.trim());
      toast.success('Test email sent successfully');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Test email failed');
    } finally {
      setSendingTest(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 flex justify-center">
        <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
      <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Platform SMTP Email Server
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Send automated SaaS invoice notices, payout receipts, and platform alerts via SMTP
          </p>
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <ModernCheckbox checked={cfg.enabled} onChange={(v) => setCfg({ ...cfg, enabled: v })} ariaLabel="SMTP Enabled" />
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">SMTP Enabled</span>
        </label>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">SMTP Host</label>
            <input
              type="text"
              placeholder="smtp.gmail.com"
              value={cfg.host}
              onChange={(e) => setCfg({ ...cfg, host: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Port</label>
            <input
              type="number"
              value={cfg.port}
              onChange={(e) => setCfg({ ...cfg, port: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Encryption</label>
            <select
              value={cfg.encryption}
              onChange={(e) => setCfg({ ...cfg, encryption: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            >
              <option value="tls">STARTTLS (587)</option>
              <option value="ssl">SSL/TLS (465)</option>
              <option value="none">None (25)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">SMTP Username</label>
            <input
              type="text"
              value={cfg.username}
              onChange={(e) => setCfg({ ...cfg, username: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">SMTP Password / App Password</label>
            <input
              type="password"
              value={cfg.password}
              onChange={(e) => setCfg({ ...cfg, password: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">From Email</label>
            <input
              type="email"
              value={cfg.fromEmail}
              onChange={(e) => setCfg({ ...cfg, fromEmail: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">From Name</label>
            <input
              type="text"
              value={cfg.fromName}
              onChange={(e) => setCfg({ ...cfg, fromName: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-medium"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <input
              type="email"
              placeholder="Send test email to..."
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="button"
              disabled={sendingTest}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold shrink-0"
            >
              <Send className="w-3.5 h-3.5 text-blue-600" />
              <span>Test Email</span>
            </button>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>Save SMTP Settings</span>
          </button>
        </div>
      </form>
    </div>
  );
}
