import { useState, useEffect, useRef } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';

export interface MfsWalletMethod {
  gateway: string;
  provider?: string;
  type?: string;
  channel?: 'send_money' | 'merchant_payment';
  number?: string;
  label: string;
  description?: string;
}

interface MfsCheckResult {
  success: boolean;
  matched: boolean;
  trx_id?: string;
  amount?: number;
  gateway?: string;
  message?: string;
}

interface MfsAutoPayPanelProps {
  wallets: MfsWalletMethod[];
  amount: number;
  referenceCode: string;
  onCheckStatus: (trxId?: string) => Promise<MfsCheckResult>;
  onMatched: (data: { trx_id?: string; amount?: number; gateway?: string }) => void;
}

const PROVIDER_ACCENT: Record<string, string> = {
  bkash: 'text-pink-600 dark:text-pink-400 border-pink-500/60',
  nagad: 'text-orange-600 dark:text-orange-400 border-orange-500/60',
  rocket: 'text-purple-600 dark:text-purple-400 border-purple-500/60',
  upay: 'text-sky-600 dark:text-sky-400 border-sky-500/60',
};

export default function MfsAutoPayPanel({
  wallets,
  amount,
  referenceCode,
  onCheckStatus,
  onMatched,
}: MfsAutoPayPanelProps) {
  const [selectedGw, setSelectedGw] = useState<string>(wallets[0]?.gateway || '');
  const [copiedField, setCopiedField] = useState<'num' | 'ref' | null>(null);
  const [checking, setChecking] = useState(false);
  const [showTrxFallback, setShowTrxFallback] = useState(false);
  const [trxInput, setTrxInput] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const matchedRef = useRef(false);
  const onCheckRef = useRef(onCheckStatus);
  const onMatchedRef = useRef(onMatched);

  useEffect(() => {
    onCheckRef.current = onCheckStatus;
  }, [onCheckStatus]);

  useEffect(() => {
    onMatchedRef.current = onMatched;
  }, [onMatched]);

  useEffect(() => {
    if (!wallets.some((w) => w.gateway === selectedGw) && wallets[0]) {
      setSelectedGw(wallets[0].gateway);
    }
  }, [wallets, selectedGw]);

  useEffect(() => {
    if (wallets.length === 0 || amount < 10) return;
    matchedRef.current = false;

    const timer = window.setInterval(async () => {
      if (matchedRef.current) return;
      try {
        const res = await onCheckRef.current();
        if (res?.matched && !matchedRef.current) {
          matchedRef.current = true;
          onMatchedRef.current({
            trx_id: res.trx_id,
            amount: res.amount,
            gateway: res.gateway,
          });
        }
      } catch {
        /* silent background poll */
      }
    }, 4500);

    return () => window.clearInterval(timer);
  }, [wallets.length, amount, referenceCode]);

  const activeWallet = wallets.find((w) => w.gateway === selectedGw) || wallets[0];
  if (!activeWallet) return null;

  const providerKey = (activeWallet.provider || activeWallet.gateway.replace(/^mfs_/, '')).toLowerCase();
  const accentCls = PROVIDER_ACCENT[providerKey] || 'text-emerald-600 dark:text-emerald-400 border-emerald-500/60';
  const channelLabel = activeWallet.channel === 'merchant_payment' ? 'Merchant Payment' : 'Send Money';

  const handleCopy = (field: 'num' | 'ref', value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedField(field);
    window.setTimeout(() => setCopiedField(null), 1500);
  };

  const handleManualCheck = async (customTrx?: string) => {
    if (checking || matchedRef.current) return;
    setChecking(true);
    setStatusNote(null);
    try {
      const res = await onCheckRef.current(customTrx?.trim() || undefined);
      if (res?.matched) {
        matchedRef.current = true;
        onMatchedRef.current({
          trx_id: res.trx_id,
          amount: res.amount,
          gateway: res.gateway,
        });
      } else {
        setStatusNote(res?.message || 'Waiting for payment SMS. Please wait a few seconds and try again.');
      }
    } catch {
      setStatusNote('Unable to check status right now. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-[#f4f7fb] dark:bg-[#0d121a] p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
          <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Direct MFS Transfer</span>
        </span>
        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          Auto-Verify
        </span>
      </div>

      {/* Wallet Provider Tabs */}
      {wallets.length > 1 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {wallets.map((w) => {
            const pKey = (w.provider || w.gateway.replace(/^mfs_/, '')).toLowerCase();
            const isSelected = w.gateway === activeWallet.gateway;
            const tabAccent = PROVIDER_ACCENT[pKey] || 'text-emerald-600 dark:text-emerald-400 border-emerald-500/60';
            return (
              <button
                key={w.gateway}
                type="button"
                onClick={() => setSelectedGw(w.gateway)}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? `bg-white dark:bg-[#1a2230] border-2 ${tabAccent} shadow-xs`
                    : 'bg-white/70 dark:bg-[#141a24] border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="text-xs font-bold">{w.label}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {w.channel === 'merchant_payment' ? 'Payment' : 'Send Money'}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Number & Reference Boxes */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#141a24] border border-slate-200/80 dark:border-white/[0.08]">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              1. {activeWallet.label} ({channelLabel}) · <span className="font-mono font-semibold">৳{amount}</span>
            </div>
            <div className="text-base font-bold font-mono text-slate-900 dark:text-white tracking-wide mt-0.5 truncate">
              {activeWallet.number}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('num', activeWallet.number || '')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-700 dark:text-slate-200 hover:opacity-85 shrink-0 cursor-pointer"
          >
            {copiedField === 'num' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedField === 'num' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#141a24] border border-slate-200/80 dark:border-white/[0.08]">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              2. Reference (or send from your registered phone)
            </div>
            <div className={`text-base font-bold font-mono tracking-wide mt-0.5 truncate ${accentCls.split(' ')[0]}`}>
              {referenceCode}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('ref', referenceCode)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-700 dark:text-slate-200 hover:opacity-85 shrink-0 cursor-pointer"
          >
            {copiedField === 'ref' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedField === 'ref' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {/* Live Auto-Verification Status */}
      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap text-xs">
        <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block shrink-0" />
          <span>Auto-verifying after transfer (no TrxID required)</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTrxFallback((v) => !v)}
            className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
          >
            {showTrxFallback ? 'Hide TrxID' : 'Have TrxID?'}
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => handleManualCheck()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking...' : 'Check Now'}</span>
          </button>
        </div>
      </div>

      {showTrxFallback && (
        <div className="flex gap-2 pt-1">
          <input
            type="text"
            value={trxInput}
            onChange={(e) => setTrxInput(e.target.value.toUpperCase())}
            placeholder="Enter TrxID (optional)"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#141a24] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            disabled={checking || !trxInput.trim()}
            onClick={() => handleManualCheck(trxInput)}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Verify</span>
          </button>
        </div>
      )}

      {statusNote && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
          {statusNote}
        </p>
      )}
    </div>
  );
}
