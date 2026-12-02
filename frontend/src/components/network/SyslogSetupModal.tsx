import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Zap,
  X,
  Globe,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Terminal,
  Copy,
  Check,
  Server,
  ShieldCheck,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useToastContext } from '@/contexts/ToastContext';

export interface SyslogRouterOption {
  network_device_id: string;
  device_name: string;
  management_ip: string;
}

interface RouterSyslogStatus {
  checked: boolean;
  reachable: boolean;
  is_configured: boolean;
  action_exists: boolean;
  configured_remote: string | null;
  configured_port: number | null;
  active_topics: string[];
  missing_topics: string[];
  prefix_matched: boolean;
}

interface SyslogSetupScriptResponse {
  success: boolean;
  router: {
    id: string;
    name: string;
    ip: string;
    syslog_token: string;
  };
  server_host: string;
  server_port: number;
  host_source?: string;
  prefix: string;
  router_status?: RouterSyslogStatus;
  script: string;
  message?: string;
}

interface SyslogSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  routers: SyslogRouterOption[];
  initialRouterId?: string;
  onConfigured?: () => void;
}

export default function SyslogSetupModal({
  isOpen,
  onClose,
  routers,
  initialRouterId,
  onConfigured,
}: SyslogSetupModalProps) {
  const toast = useToastContext();
  const [selectedRouterId, setSelectedRouterId] = useState<string>('');
  const [setupScriptData, setSetupScriptData] = useState<SyslogSetupScriptResponse | null>(null);
  const [isLoadingScript, setIsLoadingScript] = useState<boolean>(false);
  const [scriptLoadError, setScriptLoadError] = useState<string | null>(null);
  const [customServerHost, setCustomServerHost] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'auto' | 'manual'>('auto');
  const [isConfiguringRouter, setIsConfiguringRouter] = useState<boolean>(false);
  const [autoSetupSuccess, setAutoSetupSuccess] = useState<string | null>(null);
  const [autoSetupError, setAutoSetupError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const hostDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  // Initialize state ONLY when modal transitions closed -> open (prevents parent ping re-renders from wiping modal state)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const targetId = initialRouterId || routers[0]?.network_device_id || '';
      setSelectedRouterId(targetId);
      setSetupScriptData(null);
      setScriptLoadError(null);
      setAutoSetupSuccess(null);
      setAutoSetupError(null);
      setActiveTab('auto');
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialRouterId, routers]);

  const fetchSetupScript = useCallback(async (rId: string, overrideHost?: string, silent = false) => {
    if (!rId) return;
    if (!silent) setIsLoadingScript(true);
    setScriptLoadError(null);
    if (!silent) {
      setAutoSetupSuccess(null);
      setAutoSetupError(null);
    }
    try {
      const params: Record<string, string> = { router_id: rId };
      if (overrideHost !== undefined && overrideHost.trim() !== '') {
        params.server_host = overrideHost.trim();
        params.skip_check = '1';
      }
      const res = await api.get<SyslogSetupScriptResponse>('/routers/syslog-script', { params });
      if (res.data.success) {
        setSetupScriptData((prev) => ({
          ...res.data,
          router_status: res.data.router_status ?? prev?.router_status,
        }));
        if (overrideHost === undefined) {
          setCustomServerHost(res.data.server_host);
        }
      } else {
        setScriptLoadError(res.data.message || 'Failed to load syslog configuration.');
      }
    } catch (err: any) {
      console.error('Failed to load syslog setup script:', err);
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to load syslog configuration.';
      if (!silent) {
        setScriptLoadError(errMsg);
      }
    } finally {
      if (!silent) setIsLoadingScript(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && selectedRouterId) {
      fetchSetupScript(selectedRouterId);
    }
  }, [isOpen, selectedRouterId, fetchSetupScript]);

  useEffect(() => {
    return () => {
      if (hostDebounceRef.current) clearTimeout(hostDebounceRef.current);
    };
  }, []);

  const handleCopy = (text: string, key: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(label);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handle1ClickAutoSetup = async () => {
    if (!selectedRouterId) return;
    setIsConfiguringRouter(true);
    setAutoSetupSuccess(null);
    setAutoSetupError(null);

    try {
      const payload = {
        router_id: selectedRouterId,
        server_host: customServerHost || setupScriptData?.server_host,
        server_port: setupScriptData?.server_port || 514,
      };
      const res = await api.post<{ success: boolean; message: string; script?: string }>('/routers/syslog-auto-setup', payload);
      if (res.data.success) {
        setAutoSetupSuccess(res.data.message || 'Syslog server successfully configured in router.');
        toast.success('MikroTik router configured for syslog streaming');
        fetchSetupScript(selectedRouterId, undefined, true);
        onConfigured?.();
      } else {
        setAutoSetupError(res.data.message || 'Failed to configure router automatically');
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Could not connect to router API. Check reachability or use the Manual Terminal Script tab.';
      setAutoSetupError(msg);
      toast.error('Router auto-configuration failed');
    } finally {
      setIsConfiguringRouter(false);
    }
  };

  if (!isOpen) return null;

  const targetHostDisplay = customServerHost.trim() || setupScriptData?.server_host || '—';
  const targetPortDisplay = setupScriptData?.server_port || 514;
  const tokenPrefix = setupScriptData?.prefix || '—';
  const rStatus = setupScriptData?.router_status;
  const isAlreadyConfigured = Boolean(rStatus?.is_configured);
  const configuredIpMatchesTarget = Boolean(
    isAlreadyConfigured &&
      rStatus?.configured_remote &&
      setupScriptData?.server_host &&
      rStatus.configured_remote === setupScriptData.server_host
  );
  const isRemoteIpMismatch = Boolean(
    isAlreadyConfigured &&
      rStatus?.configured_remote &&
      setupScriptData?.server_host &&
      rStatus.configured_remote !== setupScriptData.server_host
  );
  const isPartialConfig = Boolean(rStatus?.reachable && !rStatus?.is_configured && (rStatus?.action_exists || (rStatus?.active_topics?.length ?? 0) > 0));
  const hostSourceLabel =
    setupScriptData?.host_source === 'saas_setting'
      ? 'SaaS Fixed IP'
      : setupScriptData?.host_source === 'env'
      ? 'Fixed (Env)'
      : setupScriptData?.host_source === 'router_configured'
      ? 'On Router'
      : setupScriptData?.host_source;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full border border-slate-200/80 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  MikroTik PPPoE Syslog Setup
                </h3>
                {isAlreadyConfigured && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <CheckCircle2 className="w-3 h-3" />
                    Configured
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Stream real-time connect, disconnect, and auth events over UDP syslog
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
          {/* Live Router Status Banner */}
          {configuredIpMatchesTarget && rStatus && (
            <div className="p-3.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold">Already Configured on Router</p>
                <p className="mt-0.5 leading-relaxed">
                  Action <code className="font-mono font-semibold">mugdhosyslog</code> is active targeting{' '}
                  <span className="font-mono font-semibold">{rStatus.configured_remote}:{rStatus.configured_port || 514}</span> with all PPPoE logging rules enabled.
                </p>
              </div>
            </div>
          )}

          {isRemoteIpMismatch && rStatus && (
            <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold">Router Configured with Different Server IP</p>
                <p className="mt-0.5 leading-relaxed">
                  Router currently sends syslog to <span className="font-mono font-semibold">{rStatus.configured_remote}:{rStatus.configured_port || 514}</span>, whereas platform target is{' '}
                  <span className="font-mono font-semibold">{setupScriptData?.server_host}</span>. Click Re-Apply Setup below to update it.
                </p>
              </div>
            </div>
          )}

          {isPartialConfig && rStatus && (
            <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold">Incomplete Router Syslog Setup</p>
                <p className="mt-0.5 leading-relaxed">
                  {!rStatus.action_exists
                    ? 'Missing remote logging action.'
                    : rStatus.missing_topics.length > 0
                    ? `Missing logging rules: ${rStatus.missing_topics.join(', ')}.`
                    : 'Rule token prefix mismatch detected.'}{' '}
                  Click Run Auto Setup below to fix automatically.
                </p>
              </div>
            </div>
          )}

          {/* Step 1: Target & Destination Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Target Router
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Server className="w-4 h-4" />
                </span>
                <select
                  value={selectedRouterId}
                  onChange={(e) => {
                    setSelectedRouterId(e.target.value);
                    setSetupScriptData(null);
                    setAutoSetupSuccess(null);
                    setAutoSetupError(null);
                  }}
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                >
                  {routers.map((r) => (
                    <option key={r.network_device_id} value={r.network_device_id}>
                      {r.device_name} ({r.management_ip})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sm:col-span-5">
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Syslog Server IP
                </label>
                {hostSourceLabel && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800">
                    {hostSourceLabel}
                  </span>
                )}
              </div>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Globe className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  value={customServerHost}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomServerHost(val);
                    if (hostDebounceRef.current) clearTimeout(hostDebounceRef.current);
                    hostDebounceRef.current = setTimeout(() => {
                      fetchSetupScript(selectedRouterId, val, true);
                    }, 350);
                  }}
                  placeholder="e.g. 10.10.11.253"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                UDP Port
              </label>
              <input
                type="text"
                readOnly
                value={String(targetPortDisplay)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-mono font-semibold text-sm text-center"
              />
            </div>
          </div>

          {isLoadingScript && !setupScriptData ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-400">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
              <p className="text-xs font-medium">Checking router &amp; loading syslog profile...</p>
            </div>
          ) : scriptLoadError && !setupScriptData ? (
            <div className="p-4 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl flex items-center justify-between gap-3 text-xs text-red-800 dark:text-red-300">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Could not load Syslog Configuration</p>
                  <p className="mt-0.5">{scriptLoadError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchSetupScript(selectedRouterId)}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          ) : setupScriptData ? (
            <div className="space-y-4">
              {/* Mode Tabs */}
              <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('auto')}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'auto'
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>1-Click Auto Setup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('manual')}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'manual'
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Manual Terminal Script</span>
                </button>
              </div>

              {activeTab === 'auto' ? (
                <div className="space-y-4">
                  {/* Provisioning Summary Card */}
                  <div className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        RouterOS Provisioning Plan
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        ROS v6 &amp; v7
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <div className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800">
                        <span className="font-medium text-slate-500 dark:text-slate-400">Remote Action</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          mugdhosyslog → {targetHostDisplay}:{targetPortDisplay}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800">
                        <span className="font-medium text-slate-500 dark:text-slate-400">Topics</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          pppoe,account · pppoe,info · pppoe,error
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800">
                        <span className="font-medium text-slate-500 dark:text-slate-400">Router Prefix</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(tokenPrefix, 'token', 'Router token copied')}
                          className="inline-flex items-center gap-1.5 font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <span>{tokenPrefix}</span>
                          {copiedKey === 'token' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {autoSetupSuccess && (
                    <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Syslog Streaming Active</p>
                        <p className="mt-0.5 leading-relaxed">{autoSetupSuccess}</p>
                      </div>
                    </div>
                  )}

                  {autoSetupError && (
                    <div className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between gap-3 text-xs text-red-800 dark:text-red-300">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Automatic Configuration Failed</p>
                          <p className="mt-0.5 leading-relaxed">{autoSetupError}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('manual')}
                        className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-200 underline shrink-0"
                      >
                        <span>Manual</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Paste directly into Winbox / WebFig Terminal
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(setupScriptData.script, 'script', 'Terminal script copied')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white transition-colors"
                    >
                      {copiedKey === 'script' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'script' ? 'Copied' : 'Copy Script'}</span>
                    </button>
                  </div>
                  <pre className="p-3.5 bg-slate-950 text-slate-100 rounded-xl font-mono text-xs overflow-x-auto leading-relaxed border border-slate-800 select-all whitespace-pre-wrap break-all">
                    {setupScriptData.script}
                  </pre>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Sticky Footer */}
        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-between gap-3">
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {setupScriptData ? `Prefix: ${tokenPrefix}` : 'Loading profile...'}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
            >
              Close
            </button>
            {activeTab === 'auto' && setupScriptData && (
              <button
                type="button"
                onClick={handle1ClickAutoSetup}
                disabled={isConfiguringRouter}
                className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isConfiguringRouter ? 'animate-spin' : ''}`} />
                <span>
                  {isConfiguringRouter
                    ? 'Configuring...'
                    : isAlreadyConfigured
                    ? 'Re-Apply Setup'
                    : 'Run Auto Setup'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
