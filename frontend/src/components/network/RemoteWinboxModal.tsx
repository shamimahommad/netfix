import { useState } from 'react';
import { X, Copy, Check, ShieldCheck, Key, Eye, EyeOff, Lock, RefreshCw } from 'lucide-react';
import { WinboxAccessResponse } from '@/services/network.service';
import { useToastContext } from '@/contexts/ToastContext';

interface RemoteWinboxModalProps {
  isOpen: boolean;
  isLoading: boolean;
  isClosing: boolean;
  isSyncing?: boolean;
  deviceName?: string;
  data: WinboxAccessResponse | null;
  onClose: () => void;
  onCloseRemotePort?: () => void;
  onSyncRemotePort?: () => void;
}

export default function RemoteWinboxModal({
  isOpen,
  isLoading,
  isClosing,
  isSyncing = false,
  deviceName,
  data,
  onClose,
  onCloseRemotePort,
  onSyncRemotePort,
}: RemoteWinboxModalProps) {
  const toast = useToastContext();
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);

  if (!isOpen) return null;

  const copyValue = async (val: string, field: string, label: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(field);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Winbox Remote Access
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {deviceName || 'MikroTik Router'} ·{' '}
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {data?.mode === 'vpn_tunnel' ? 'SSTP VPN Tunnel Forward' : 'Direct Access'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {isLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Loading Winbox remote access...
              </p>
            </div>
          ) : !data?.success ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {data?.message || 'Unable to open Winbox access.'}
            </div>
          ) : (
            <>
              <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300 block">
                  Winbox Connect To (Paste in Winbox)
                </span>
                <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-950 border border-blue-200/80 dark:border-blue-800/60 rounded-xl px-3.5 py-2.5">
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 select-all">
                    {data.connectAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyValue(data.connectAddress || '', 'connect', 'Winbox Connect Address')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors shrink-0"
                  >
                    {copiedField === 'connect' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedField === 'connect' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                {data.mode !== 'vpn_tunnel' && data.fallbackAddress && data.fallbackAddress !== data.connectAddress && (
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                    <span>
                      Direct IP Fallback:{' '}
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 select-all">
                        {data.fallbackAddress}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyValue(data.fallbackAddress || '', 'fallback', 'Fallback IP:Port')}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                    >
                      {copiedField === 'fallback' ? 'Copied' : 'Copy IP'}
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                  <span className="text-slate-400 block mb-0.5">Public Hub Port</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {data.publicPort}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                  <span className="text-slate-400 block mb-0.5">Router Local Winbox Port</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {data.routerWinboxPort}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
                  <Key className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Router Login Credentials</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {data.username || '—'}
                    </span>
                    {data.username && (
                      <button
                        type="button"
                        onClick={() => copyValue(data.username || '', 'user', 'Username')}
                        className="p-1 text-slate-400 hover:text-blue-600"
                        title="Copy Username"
                      >
                        {copiedField === 'user' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {data.password ? (showPass ? data.password : '••••••••') : '—'}
                    </span>
                    {data.password && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowPass((v) => !v)}
                          className="p-1 text-slate-400 hover:text-blue-600"
                          title={showPass ? 'Hide' : 'Show'}
                        >
                          {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyValue(data.password || '', 'pass', 'Password')}
                          className="p-1 text-slate-400 hover:text-emerald-600"
                          title="Copy Password"
                        >
                          {copiedField === 'pass' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {data?.success && data.mode === 'vpn_tunnel' && onCloseRemotePort && (
              <button
                type="button"
                onClick={onCloseRemotePort}
                disabled={isClosing || isLoading || isSyncing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors disabled:opacity-50"
              >
                {isClosing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{isClosing ? 'Closing Port...' : 'Close Public Winbox Port'}</span>
              </button>
            )}
            {!isLoading && onSyncRemotePort && (
              <button
                type="button"
                onClick={onSyncRemotePort}
                disabled={isSyncing || isClosing || isLoading}
                title="Re-sync Winbox firewall rules and router port"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`} />
                <span>{isSyncing ? 'Syncing...' : 'Sync'}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
