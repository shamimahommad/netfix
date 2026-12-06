import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Loader2,
  MessageSquare,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Unplug,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import { customersService } from '@/services/customers.service';
import {
  TenantWhatsappConfig,
  WhatsappLogRow,
  whatsappService,
} from '@/services/whatsapp.service';

export default function TenantWhatsappPage() {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [config, setConfig] = useState<TenantWhatsappConfig | null>(null);
  const [logs, setLogs] = useState<WhatsappLogRow[]>([]);

  // Form fields
  const [deliveryMode, setDeliveryMode] = useState<'disabled' | 'qr_own' | 'cloud_api'>('disabled');
  const [cloudPhoneNumberId, setCloudPhoneNumberId] = useState('');
  const [cloudBusinessAccountId, setCloudBusinessAccountId] = useState('');
  const [cloudAccessToken, setCloudAccessToken] = useState('');
  const [autoNotifyBillingReminder, setAutoNotifyBillingReminder] = useState(true);
  const [autoNotifyPaymentReceipt, setAutoNotifyPaymentReceipt] = useState(true);
  const [autoNotifyExpiryCutoff, setAutoNotifyExpiryCutoff] = useState(true);
  const [tplBillingReminder, setTplBillingReminder] = useState('');
  const [tplPaymentReceipt, setTplPaymentReceipt] = useState('');
  const [tplExpiryCutoff, setTplExpiryCutoff] = useState('');

  // QR state
  const [qrDataUri, setQrDataUri] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<'disconnected' | 'pending_qr' | 'connected'>('disconnected');
  const [qrPhone, setQrPhone] = useState<string | null>(null);
  const [connectingQr, setConnectingQr] = useState(false);

  // Quick send
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerOptions, setCustomerOptions] = useState<Array<{ id: string; code: string; name: string; phone: string }>>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [quickMessage, setQuickMessage] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await whatsappService.getTenantOverview();
      setConfig(res.config);
      setLogs(res.logs);
      setQrStatus(res.config.qrStatus);
      setQrPhone(res.config.qrPhone);
      if (res.config.qrStatus === 'connected') {
        setQrDataUri(null);
      }
      if (!silent) {
        setDeliveryMode(res.config.deliveryMode);
        setCloudPhoneNumberId(res.config.cloudPhoneNumberId || '');
        setCloudBusinessAccountId(res.config.cloudBusinessAccountId || '');
        setAutoNotifyBillingReminder(res.config.autoNotifyBillingReminder);
        setAutoNotifyPaymentReceipt(res.config.autoNotifyPaymentReceipt);
        setAutoNotifyExpiryCutoff(res.config.autoNotifyExpiryCutoff);
        setTplBillingReminder(res.config.tplBillingReminder || '');
        setTplPaymentReceipt(res.config.tplPaymentReceipt || '');
        setTplExpiryCutoff(res.config.tplExpiryCutoff || '');
      }
    } catch {
      if (!silent) toast.error('Unable to load WhatsApp notification settings');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Poll QR link state cleanly until connected
  useEffect(() => {
    if (!qrDataUri && qrStatus !== 'pending_qr') return;
    const t = window.setInterval(async () => {
      try {
        const st = await whatsappService.getTenantQrStatus();
        setQrStatus(st.status);
        if (st.phone) setQrPhone(st.phone);
        if (st.status === 'connected') {
          setQrDataUri(null);
          toast.success('Your WhatsApp number is now connected');
          loadData(true);
        }
      } catch {
        // Ignore silent polling errors
      }
    }, 4000);
    return () => window.clearInterval(t);
  }, [qrDataUri, qrStatus]);

  useEffect(() => {
    const q = customerSearch.trim();
    if (!q) {
      setCustomerOptions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await customersService.getCustomers({ search: q, limit: 15, page: 1 });
        if (cancelled) return;
        const rows = (res?.data || [])
          .map((c: any) => ({
            id: String(c.customerId || c.customer_id || ''),
            code: String(c.customerCode || c.customer_code || ''),
            name: String(c.fullName || c.full_name || ''),
            phone: String(c.phone || ''),
          }))
          .filter((c: any) => c.id && c.phone);
        setCustomerOptions(rows);
      } catch {
        if (!cancelled) setCustomerOptions([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerSearch]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await whatsappService.saveTenantConfig({
        deliveryMode,
        cloudPhoneNumberId: cloudPhoneNumberId.trim(),
        cloudBusinessAccountId: cloudBusinessAccountId.trim(),
        cloudAccessToken: cloudAccessToken.trim() || undefined,
        autoNotifyBillingReminder,
        autoNotifyPaymentReceipt,
        autoNotifyExpiryCutoff,
        tplBillingReminder: tplBillingReminder.trim(),
        tplPaymentReceipt: tplPaymentReceipt.trim(),
        tplExpiryCutoff: tplExpiryCutoff.trim(),
      });
      setCloudAccessToken('');
      toast.success('WhatsApp notification settings saved');
      loadData(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectQr = async () => {
    setConnectingQr(true);
    try {
      const res = await whatsappService.connectTenantQr();
      setQrStatus(res.status);
      if (res.phone) setQrPhone(res.phone);
      if (res.qrDataUri) {
        setQrDataUri(res.qrDataUri);
        toast.info('Scan this QR code with your ISP WhatsApp phone');
      } else if (res.status === 'connected') {
        setQrDataUri(null);
        toast.success('Your WhatsApp number is connected');
      } else {
        toast.error(res.message || 'Unable to generate QR code right now');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to initiate WhatsApp pairing');
    } finally {
      setConnectingQr(false);
    }
  };

  const handleDisconnectQr = async () => {
    try {
      await whatsappService.disconnectTenantQr();
      setQrDataUri(null);
      setQrStatus('disconnected');
      setQrPhone(null);
      toast.success('WhatsApp session disconnected');
      loadData(true);
    } catch {
      toast.error('Unable to disconnect WhatsApp session');
    }
  };

  const handleQuickSend = async (immediate: boolean) => {
    if ((!selectedCustomerId && !manualPhone.trim()) || !quickMessage.trim()) {
      toast.error('Select a subscriber or enter a mobile number and message');
      return;
    }
    setSendingMsg(true);
    try {
      const res = await whatsappService.sendTenantMessage({
        customerId: selectedCustomerId || undefined,
        phone: selectedCustomerId ? undefined : manualPhone.trim(),
        message: quickMessage.trim(),
        immediate,
      });
      toast.success(res.message || 'Message processed');
      setQuickMessage('');
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to send WhatsApp message');
    } finally {
      setSendingMsg(false);
    }
  };

  const usagePct = config ? Math.min(100, Math.round((config.sentToday / Math.max(1, config.dailyLimit)) * 100)) : 0;

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<MessageSquare className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="WhatsApp Notifications"
        subtitle="Connect your ISP WhatsApp number or Official Cloud Messaging to automate subscriber billing & renewal alerts"
        badge="Customer Messaging"
        actions={
          <button
            type="button"
            onClick={() => loadData(false)}
            className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
        }
      />

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 shadow-sm flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading WhatsApp settings...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Connection Channel & Config Form */}
          <form onSubmit={handleSave} className="space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Subscriber WhatsApp Channel
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Your subscribers receive messages directly from your own ISP identity with automatic safe spacing
                  </p>
                </div>

                {config && (
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Daily Safety Quota: {config.sentToday} / {config.dailyLimit}
                    <div className="w-36 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 mt-1 overflow-hidden">
                      <div className="h-full rounded-full bg-blue-600" style={{ width: `${usagePct}%` }} />
                    </div>
                  </div>
                )}
              </div>

              {/* Channel Selector Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    id: 'disabled',
                    title: 'Disabled',
                    desc: 'Pause automated WhatsApp notifications to subscribers.',
                    icon: Unplug,
                  },
                  {
                    id: 'qr_own',
                    title: 'Own WhatsApp (QR Pairing)',
                    desc: 'Pair your dedicated ISP WhatsApp phone via QR code scan.',
                    icon: QrCode,
                  },
                  {
                    id: 'cloud_api',
                    title: 'Official Cloud Messaging',
                    desc: 'Use your verified Business Account & Phone Number ID.',
                    icon: Cloud,
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const selected = deliveryMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDeliveryMode(opt.id as any)}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        selected
                          ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <Icon className={`w-4 h-4 ${selected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{opt.title}</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* QR Pairing Box */}
              {deliveryMode === 'qr_own' && (
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Your Linked ISP WhatsApp</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {qrStatus === 'connected'
                          ? `Connected${qrPhone ? ` (+${qrPhone})` : ''}`
                          : qrStatus === 'pending_qr'
                          ? 'Waiting for QR scan on your phone...'
                          : 'Not connected yet'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {qrStatus === 'connected' ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={handleConnectQr}
                          disabled={connectingQr || !config?.qrServiceReady}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                        >
                          {connectingQr ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
                          <span>Connect & Show QR</span>
                        </button>
                      )}

                      {qrStatus === 'connected' && (
                        <button
                          type="button"
                          onClick={handleDisconnectQr}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300"
                        >
                          <Unplug className="w-3.5 h-3.5" />
                          <span>Disconnect</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {!config?.qrServiceReady && (
                    <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2.5 rounded-xl">
                      QR pairing service is not currently enabled on the platform. You may contact platform support or select Official Cloud Messaging.
                    </p>
                  )}

                  {qrDataUri && (
                    <div className="flex flex-col items-center justify-center p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                      <img src={qrDataUri} alt="ISP WhatsApp QR Code" className="w-52 h-52 rounded-lg" />
                      <p className="text-xs text-slate-600 dark:text-slate-300 text-center">
                        Open WhatsApp on your ISP phone → Linked Devices → Link a Device
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Official Cloud Messaging Box */}
              {deliveryMode === 'cloud_api' && (
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Business Account ID
                    </label>
                    <input
                      type="text"
                      value={cloudBusinessAccountId}
                      onChange={(e) => setCloudBusinessAccountId(e.target.value)}
                      placeholder="Business Account ID"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Phone Number ID
                    </label>
                    <input
                      type="text"
                      value={cloudPhoneNumberId}
                      onChange={(e) => setCloudPhoneNumberId(e.target.value)}
                      placeholder="Registered Phone Number ID"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 font-medium"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Access Key
                      </label>
                      {config?.hasCloudToken && (
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Saved ({config.cloudTokenHint})
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={cloudAccessToken}
                      onChange={(e) => setCloudAccessToken(e.target.value)}
                      placeholder={config?.hasCloudToken ? 'Leave blank to keep saved key' : 'Enter permanent access key'}
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 font-medium"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 2. Automated Triggers & Templates */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Automated Billing & Renewal Templates
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Supported tags: {'{{name}}'}, {'{{customer_id}}'}, {'{{package}}'}, {'{{amount}}'}, {'{{expiry_date}}'}, {'{{payment_link}}'}, {'{{isp_name}}'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-6">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <ModernCheckbox checked={autoNotifyBillingReminder} onChange={setAutoNotifyBillingReminder} />
                  <span>Auto Billing Reminder</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <ModernCheckbox checked={autoNotifyPaymentReceipt} onChange={setAutoNotifyPaymentReceipt} />
                  <span>Auto Payment Receipt</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <ModernCheckbox checked={autoNotifyExpiryCutoff} onChange={setAutoNotifyExpiryCutoff} />
                  <span>Auto Expiry Disconnection Alert</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Billing Reminder Template
                  </label>
                  <textarea
                    rows={4}
                    value={tplBillingReminder}
                    onChange={(e) => setTplBillingReminder(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Payment Receipt Template
                  </label>
                  <textarea
                    rows={4}
                    value={tplPaymentReceipt}
                    onChange={(e) => setTplPaymentReceipt(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Expiry Cutoff Template
                  </label>
                  <textarea
                    rows={4}
                    value={tplExpiryCutoff}
                    onChange={(e) => setTplExpiryCutoff(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Settings'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* 3. Quick Send & Delivery History */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Send className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Send Subscriber Message
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Find Subscriber (Optional)
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Search className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value);
                      if (!e.target.value.trim()) setSelectedCustomerId('');
                    }}
                    placeholder="Search by name, ID or mobile"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                {customerOptions.length > 0 && (
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="mt-2 w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- Use custom mobile number --</option>
                    {customerOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (#{c.code}) · {c.phone}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {!selectedCustomerId && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Message
                </label>
                <textarea
                  rows={4}
                  value={quickMessage}
                  onChange={(e) => setQuickMessage(e.target.value)}
                  placeholder="Write your WhatsApp message to send..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={sendingMsg || deliveryMode === 'disabled'}
                  onClick={() => handleQuickSend(true)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingMsg ? 'Sending...' : 'Send Now'}</span>
                </button>
                <button
                  type="button"
                  disabled={sendingMsg || deliveryMode === 'disabled'}
                  onClick={() => handleQuickSend(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  <span>Queue Safely</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Delivery Log (Your ISP Only)</h2>
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pr-3">Recipient</th>
                      <th className="py-2.5 pr-3">Type</th>
                      <th className="py-2.5 pr-3">Message</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {logs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-500">
                          No WhatsApp messages recorded yet.
                        </td>
                      </tr>
                    ) : (
                      logs.map((l) => (
                        <tr key={l.id}>
                          <td className="py-3 pr-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{l.recipientName || l.recipient}</div>
                            <div className="text-[11px] text-slate-400">{l.recipient}</div>
                          </td>
                          <td className="py-3 pr-3 capitalize">{l.messageType.replace('_', ' ')}</td>
                          <td className="py-3 pr-3 text-slate-600 dark:text-slate-300 max-w-xs truncate" title={l.messageBody}>
                            {l.messageBody}
                          </td>
                          <td className="py-3">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-full font-semibold ${
                                l.status === 'sent'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : l.status === 'failed' || l.status === 'skipped'
                                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {l.status === 'sent' ? 'Sent' : l.status === 'queued' || l.status === 'processing' ? 'Queued' : l.errorReason || 'Skipped'}
                            </span>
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
      )}
    </div>
  );
}
