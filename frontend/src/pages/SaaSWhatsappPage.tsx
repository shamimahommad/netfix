import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  Link2,
  Loader2,
  MessageSquare,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Shield,
  Sliders,
  Unplug,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import {
  SaasTenantWhatsappGroupRow,
  SaasWhatsappConfig,
  WhatsappLogRow,
  whatsappService,
} from '@/services/whatsapp.service';

export default function SaaSWhatsappPage() {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'master' | 'groups' | 'logs'>('master');

  const [config, setConfig] = useState<SaasWhatsappConfig | null>(null);
  const [tenants, setTenants] = useState<SaasTenantWhatsappGroupRow[]>([]);
  const [logs, setLogs] = useState<WhatsappLogRow[]>([]);

  // Master QR & groups
  const [qrDataUri, setQrDataUri] = useState<string | null>(null);
  const [connectingMaster, setConnectingMaster] = useState(false);
  const [masterGroups, setMasterGroups] = useState<Array<{ groupId: string; groupName: string }>>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);

  // Editable config fields
  const [isEnabled, setIsEnabled] = useState(false);
  const [gatewayDriver, setGatewayDriver] = useState<'standard' | 'extended'>('standard');
  const [gatewayUrl, setGatewayUrl] = useState('');
  const [gatewayApiKey, setGatewayApiKey] = useState('');
  const [deviceAlertsEnabled, setDeviceAlertsEnabled] = useState(true);
  const [debounceFailures, setDebounceFailures] = useState(2);
  const [alertCooldownMinutes, setAlertCooldownMinutes] = useState(15);
  const [sendRecoveryAlert, setSendRecoveryAlert] = useState(true);
  const [antiBanMinDelaySec, setAntiBanMinDelaySec] = useState(5);
  const [antiBanMaxDelaySec, setAntiBanMaxDelaySec] = useState(12);
  const [defaultDailyLimit, setDefaultDailyLimit] = useState(250);

  const [savingTenantId, setSavingTenantId] = useState<string | null>(null);
  const [testingTenantId, setTestingTenantId] = useState<string | null>(null);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await whatsappService.getSaasOverview();
      setConfig(data.config);
      setTenants(data.tenants);
      setLogs(data.logs);
      if (!silent) {
        setIsEnabled(data.config.isEnabled);
        setGatewayDriver(data.config.gatewayDriver);
        setGatewayUrl(data.config.gatewayUrl || '');
        setDeviceAlertsEnabled(data.config.deviceAlertsEnabled);
        setDebounceFailures(data.config.debounceFailures);
        setAlertCooldownMinutes(data.config.alertCooldownMinutes);
        setSendRecoveryAlert(data.config.sendRecoveryAlert);
        setAntiBanMinDelaySec(data.config.antiBanMinDelaySec);
        setAntiBanMaxDelaySec(data.config.antiBanMaxDelaySec);
        setDefaultDailyLimit(data.config.defaultDailyLimit);
      }
      if (data.config.masterStatus === 'connected') {
        setQrDataUri(null);
      }
    } catch {
      if (!silent) toast.error('Unable to load WhatsApp NOC hub');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Poll while scanning QR
  useEffect(() => {
    if (!qrDataUri && config?.masterStatus !== 'pending_qr') return;
    const t = window.setInterval(() => {
      loadData(true);
    }, 4500);
    return () => window.clearInterval(t);
  }, [qrDataUri, config?.masterStatus]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await whatsappService.saveSaasConfig({
        isEnabled,
        gatewayDriver,
        gatewayUrl: gatewayUrl.trim(),
        gatewayApiKey: gatewayApiKey.trim() || undefined,
        deviceAlertsEnabled,
        debounceFailures: Number(debounceFailures),
        alertCooldownMinutes: Number(alertCooldownMinutes),
        sendRecoveryAlert,
        antiBanMinDelaySec: Number(antiBanMinDelaySec),
        antiBanMaxDelaySec: Number(antiBanMaxDelaySec),
        defaultDailyLimit: Number(defaultDailyLimit),
      });
      setGatewayApiKey('');
      toast.success('WhatsApp platform settings saved');
      loadData(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectMaster = async () => {
    setConnectingMaster(true);
    try {
      const res = await whatsappService.connectMaster();
      if (res.qrDataUri) {
        setQrDataUri(res.qrDataUri);
        toast.info('Scan the QR code with your Master WhatsApp phone');
      } else if (res.status === 'connected') {
        setQrDataUri(null);
        toast.success('Master WhatsApp is connected');
      } else {
        toast.error(res.message || 'Unable to start Master WhatsApp session');
      }
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to initiate QR session');
    } finally {
      setConnectingMaster(false);
    }
  };

  const handleDisconnectMaster = async () => {
    try {
      await whatsappService.disconnectMaster();
      setQrDataUri(null);
      toast.success('Master WhatsApp disconnected');
      loadData(true);
    } catch {
      toast.error('Unable to disconnect Master WhatsApp');
    }
  };

  const handleFetchMasterGroups = async () => {
    setLoadingGroups(true);
    try {
      const list = await whatsappService.fetchMasterGroups();
      setMasterGroups(list);
      toast.success(`Synced ${list.length} group${list.length === 1 ? '' : 's'} from Master WhatsApp`);
    } catch {
      toast.error('Unable to sync groups right now');
    } finally {
      setLoadingGroups(false);
    }
  };

  const updateTenantField = (tenantId: string, patch: Partial<SaasTenantWhatsappGroupRow>) => {
    setTenants((prev) => prev.map((t) => (t.tenantId === tenantId ? { ...t, ...patch } : t)));
  };

  const handleSaveTenantGroup = async (row: SaasTenantWhatsappGroupRow) => {
    setSavingTenantId(row.tenantId);
    try {
      await whatsappService.saveTenantGroup(row.tenantId, {
        groupId: row.groupId.trim(),
        groupName: row.groupName.trim(),
        alertsEnabled: row.alertsEnabled,
        notifyRouterDown: row.notifyRouterDown,
        notifyOltDown: row.notifyOltDown,
        notifyRecovery: row.notifyRecovery,
      });
      toast.success(`Saved NOC group for ${row.tenantName}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to save group mapping');
    } finally {
      setSavingTenantId(null);
    }
  };

  const handleTestGroupAlert = async (row: SaasTenantWhatsappGroupRow) => {
    setTestingTenantId(row.tenantId);
    try {
      await whatsappService.testTenantGroup(row.tenantId);
      toast.success(`Test alert sent to ${row.groupName || row.tenantName}`);
      loadData(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Test alert delivery failed');
    } finally {
      setTestingTenantId(null);
    }
  };

  const statusPill = (status?: string) => {
    if (status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <CheckCircle2 className="w-3.5 h-3.5" /> Connected
        </span>
      );
    }
    if (status === 'pending_qr') {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting for QR Scan
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
        Disconnected
      </span>
    );
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<MessageSquare className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="WhatsApp NOC & Messaging Hub"
        subtitle="Master NOC connection for device down group alerts and platform-wide WhatsApp anti-ban safeguards"
        badge="Hybrid NOC"
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => loadData(false)}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'master', label: 'Master & Protection', icon: Shield },
          { id: 'groups', label: `ISP NOC Groups (${tenants.length})`, icon: Link2 },
          { id: 'logs', label: `NOC Alert Logs (${logs.length})`, icon: Activity },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
                active
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 shadow-sm flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading WhatsApp hub...</p>
        </div>
      ) : activeTab === 'master' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Master WhatsApp Pairing Card */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Master NOC WhatsApp
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Dedicated system number for sending device down alerts to mapped ISP groups
                </p>
              </div>
              {statusPill(config?.masterStatus)}
            </div>

            {config?.masterPhone && (
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Linked Number: </span>
                <span className="font-bold text-slate-900 dark:text-slate-100">+{config.masterPhone}</span>
              </div>
            )}

            {qrDataUri && (
              <div className="flex flex-col items-center justify-center p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <img src={qrDataUri} alt="Master WhatsApp QR" className="w-56 h-56 rounded-xl bg-white p-2 border border-slate-200" />
                <p className="text-xs text-center text-slate-600 dark:text-slate-300">
                  Open WhatsApp on your Master NOC phone → Linked Devices → Link a Device
                </p>
              </div>
            )}

            {config?.usingBuiltInGateway ? (
              <div className="p-3.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 text-xs text-blue-800 dark:text-blue-300">
                Built-in lightweight WhatsApp QR engine is active. Click Connect / Show QR to link your Master NOC phone.
              </div>
            ) : !config?.gatewayConfigured ? (
              <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
                Save your Messaging Server Address on the right first, then click Connect Master WhatsApp.
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleConnectMaster}
                disabled={connectingMaster || !config?.gatewayConfigured}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {connectingMaster ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
                <span>{config?.masterStatus === 'connected' ? 'Verify Connection' : 'Connect / Show QR'}</span>
              </button>

              {config?.masterStatus === 'connected' && (
                <button
                  type="button"
                  onClick={handleDisconnectMaster}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors"
                >
                  <Unplug className="w-4 h-4" />
                  <span>Disconnect</span>
                </button>
              )}
            </div>
          </div>

          {/* Right: Gateway & Anti-Ban Form */}
          <form
            onSubmit={handleSaveConfig}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Messaging Service & Anti-Ban Policy
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Platform-level gateway connection, debounce protection, and subscriber spacing rules
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                <ModernCheckbox checked={isEnabled} onChange={setIsEnabled} />
                <span>Enable Platform WhatsApp Hub</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                <ModernCheckbox checked={deviceAlertsEnabled} onChange={setDeviceAlertsEnabled} />
                <span>Enable Automated Device Down Alerts</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                <ModernCheckbox checked={sendRecoveryAlert} onChange={setSendRecoveryAlert} />
                <span>Send Device Recovery Notice</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Session Engine Mode
                </label>
                <select
                  value={gatewayDriver}
                  onChange={(e) => setGatewayDriver(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                >
                  <option value="standard">Session Mode A (Standard)</option>
                  <option value="extended">Session Mode B (Multi-Instance)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  External Messaging Server (Optional)
                </label>
                <input
                  type="url"
                  value={gatewayUrl}
                  onChange={(e) => setGatewayUrl(e.target.value)}
                  placeholder="Leave blank to use built-in engine"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                />
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Service Access Key
                  </label>
                  {config?.hasApiKey && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Configured ({config.apiKeyHint})
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={gatewayApiKey}
                  onChange={(e) => setGatewayApiKey(e.target.value)}
                  placeholder={config?.hasApiKey ? 'Leave blank to keep existing access key' : 'Enter gateway access key'}
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Device Down Debounce (Consecutive Checks)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={debounceFailures}
                  onChange={(e) => setDebounceFailures(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Alert Cooldown Window (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={alertCooldownMinutes}
                  onChange={(e) => setAlertCooldownMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Anti-Ban Spacing Min (Seconds)
                </label>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={antiBanMinDelaySec}
                  onChange={(e) => setAntiBanMinDelaySec(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Default ISP Daily Limit
                </label>
                <input
                  type="number"
                  min={20}
                  max={5000}
                  value={defaultDailyLimit}
                  onChange={(e) => setDefaultDailyLimit(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
              </button>
            </div>
          </form>
        </div>
      ) : activeTab === 'groups' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                ISP NOC Group Mapping
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Assign which WhatsApp group receives router & OLT down/recovery alerts for each ISP
              </p>
            </div>

            <button
              type="button"
              onClick={handleFetchMasterGroups}
              disabled={loadingGroups || config?.masterStatus !== 'connected'}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 inline-flex items-center gap-2"
            >
              {loadingGroups ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Sync Groups from Master</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4">ISP Tenant</th>
                  <th className="py-3 pr-4">Target Group Selection</th>
                  <th className="py-3 pr-4">Group Display Name</th>
                  <th className="py-3 pr-4">Alert Triggers</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {tenants.map((row) => (
                  <tr key={row.tenantId} className="align-top">
                    <td className="py-4 pr-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{row.tenantName}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {row.companyCode} · Customer Channel:{' '}
                        <span className="font-medium">
                          {row.tenantWaMode === 'qr_own'
                            ? `Own QR (${row.tenantQrStatus})`
                            : row.tenantWaMode === 'cloud_api'
                            ? 'Cloud Messaging'
                            : 'Off'}
                        </span>
                      </div>
                    </td>

                    <td className="py-4 pr-4 min-w-[230px] space-y-2">
                      {masterGroups.length > 0 && (
                        <select
                          value={row.groupId}
                          onChange={(e) => {
                            const g = masterGroups.find((x) => x.groupId === e.target.value);
                            updateTenantField(row.tenantId, {
                              groupId: e.target.value,
                              groupName: g?.groupName || row.groupName,
                            });
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                        >
                          <option value="">-- Select Synced Group --</option>
                          {masterGroups.map((g) => (
                            <option key={g.groupId} value={g.groupId}>
                              {g.groupName}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={row.groupId}
                        onChange={(e) => updateTenantField(row.tenantId, { groupId: e.target.value })}
                        placeholder="Group chat identifier"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </td>

                    <td className="py-4 pr-4 min-w-[180px]">
                      <input
                        type="text"
                        value={row.groupName}
                        onChange={(e) => updateTenantField(row.tenantId, { groupName: e.target.value })}
                        placeholder="e.g. ISP NOC Support"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </td>

                    <td className="py-4 pr-4 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                        <ModernCheckbox
                          size="sm"
                          checked={row.alertsEnabled}
                          onChange={(v) => updateTenantField(row.tenantId, { alertsEnabled: v })}
                        />
                        <span>Active</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                        <ModernCheckbox
                          size="sm"
                          checked={row.notifyRouterDown}
                          onChange={(v) => updateTenantField(row.tenantId, { notifyRouterDown: v })}
                        />
                        <span>Router Down</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                        <ModernCheckbox
                          size="sm"
                          checked={row.notifyOltDown}
                          onChange={(v) => updateTenantField(row.tenantId, { notifyOltDown: v })}
                        />
                        <span>OLT Down</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                        <ModernCheckbox
                          size="sm"
                          checked={row.notifyRecovery}
                          onChange={(v) => updateTenantField(row.tenantId, { notifyRecovery: v })}
                        />
                        <span>Recovery</span>
                      </label>
                    </td>

                    <td className="py-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => handleSaveTenantGroup(row)}
                        disabled={savingTenantId === row.tenantId}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingTenantId === row.tenantId ? 'Saving...' : 'Save'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTestGroupAlert(row)}
                        disabled={testingTenantId === row.tenantId || !row.groupId.trim()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{testingTenantId === row.tenantId ? 'Sending...' : 'Test'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Recent NOC Alert Deliveries</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-4">Time</th>
                  <th className="py-2.5 pr-4">ISP</th>
                  <th className="py-2.5 pr-4">Event</th>
                  <th className="py-2.5 pr-4">Message</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No NOC group alerts recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 pr-4 text-slate-500 whitespace-nowrap">{l.createdAt}</td>
                      <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-slate-100">{l.tenantName}</td>
                      <td className="py-3 pr-4 capitalize">{l.messageType.replace('_', ' ')}</td>
                      <td className="py-3 pr-4 text-slate-600 dark:text-slate-300 max-w-md whitespace-pre-line">{l.messageBody}</td>
                      <td className="py-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full font-semibold ${
                            l.status === 'sent'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : l.status === 'failed'
                              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {l.status === 'sent' ? 'Delivered' : l.status === 'failed' ? l.errorReason || 'Failed' : 'Queued'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
