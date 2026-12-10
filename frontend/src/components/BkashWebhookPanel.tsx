import { useState, useEffect, useCallback } from 'react';
import {
  Copy,
  Check,
  Globe,
  RefreshCw,
  Save,
  ShieldCheck,
  ClipboardCheck,
} from 'lucide-react';
import { useToastContext } from '@/contexts/ToastContext';
import api from '@/lib/api';

export interface WebhookLogItem {
  id: number;
  tenant_id: number;
  message_type: string;
  message_id: string | null;
  topic_arn: string | null;
  trx_id: string | null;
  amount: number | null;
  debit_msisdn: string | null;
  credit_short_code: string | null;
  reference: string | null;
  signature_verified: number;
  processing_status: string;
  subscribe_confirmed: number;
  notes: string | null;
  created_at: string;
}

interface BkashWebhookPanelProps {
  tenantId: string | number;
  tenantCode: string;
  tenantName?: string;
  compact?: boolean;
  onStatusLoaded?: (merchantNumber: string) => void;
}

export default function BkashWebhookPanel({
  tenantId,
  tenantCode,
  tenantName,
  onStatusLoaded,
}: BkashWebhookPanelProps) {
  const toast = useToastContext();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [merchantNumber, setMerchantNumber] = useState('');
  const [trustedTopicArn, setTrustedTopicArn] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogItem[]>([]);

  const origin = window.location.origin;
  const code = tenantCode || String(tenantId);
  const webhookUrl = `${origin}/api/v1/payments/webhook/${code}`;
  const commonWebhookUrl = `${origin}/api/v1/payments/webhook`;

  const loadWebhookStatus = useCallback(async () => {
    if (!tenantId) return;
    setLoadingLogs(true);
    try {
      const res = await api.get(`/tenants/${tenantId}/bkash-webhook-status`);
      const d = res.data?.data;
      if (d) {
        const mNum = d.bkashMerchantNumber || '';
        setMerchantNumber(mNum);
        setTrustedTopicArn(d.trustedTopicArn || '');
        setWebhookLogs(Array.isArray(d.logs) ? d.logs : []);
        onStatusLoaded?.(mNum);
      }
    } catch {
      // Non-fatal if status fetch fails
    } finally {
      setLoadingLogs(false);
    }
  }, [tenantId, onStatusLoaded]);

  useEffect(() => {
    loadWebhookStatus();
  }, [loadWebhookStatus]);

  const copyText = (text: string, key: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${label} copied!`);
    setTimeout(() => setCopiedKey(null), 2200);
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const res = await api.post(`/tenants/${tenantId}/bkash-webhook-config`, {
        bkashMerchantNumber: merchantNumber,
        trustedTopicArn,
      });
      const savedNum = res.data?.data?.bkashMerchantNumber ?? merchantNumber;
      setMerchantNumber(savedNum);
      setTrustedTopicArn(res.data?.data?.trustedTopicArn ?? trustedTopicArn);
      onStatusLoaded?.(savedNum);
      toast.success('bKash webhook security & merchant config saved!');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save webhook config.');
    } finally {
      setSaving(false);
    }
  };

  const handleTrustTopicArn = async (arnToTrust: string) => {
    setSaving(true);
    try {
      const current = trustedTopicArn
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter(Boolean);
      const updated = Array.from(new Set([...current, arnToTrust])).join(', ');
      const res = await api.post(`/tenants/${tenantId}/bkash-webhook-config`, {
        trustedTopicArn: updated,
      });
      setTrustedTopicArn(res.data?.data?.trustedTopicArn ?? updated);
      toast.success('bKash notification channel locked & trusted for auto-settlement!');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to lock notification topic.');
    } finally {
      setSaving(false);
    }
  };

  const copyEventProof = (log: WebhookLogItem) => {
    const lines = [
      `bKash Webhook Receipt (${tenantName || `#${code}`})`,
      `Type: ${log.message_type}`,
      `Status: ${log.processing_status}`,
      log.message_id ? `MessageId: ${log.message_id}` : null,
      log.topic_arn ? `TopicArn: ${log.topic_arn}` : null,
      log.trx_id ? `TrxID: ${log.trx_id}` : null,
      log.amount && Number(log.amount) > 0 ? `Amount: ${log.amount} BDT` : null,
      log.debit_msisdn ? `Sender: ${log.debit_msisdn}` : null,
      log.credit_short_code ? `Merchant: ${log.credit_short_code}` : null,
      log.reference ? `Reference: ${log.reference}` : null,
      `Received At: ${log.created_at}`,
    ]
      .filter(Boolean)
      .join('\n');
    copyText(lines, `proof_${log.id}`, 'Webhook event proof');
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/60 text-xs text-purple-900 dark:text-purple-200 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">bKash Merchant Webhook (IPN) Ready:</span> Automatically confirms subscription, verifies cryptographic RSA signature, locks trusted bKash channel, and renews customers + MikroTik over HTTPS POST.
        </div>
      </div>

      {/* Per-ISP & Common URLs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-200">
              Per-ISP Webhook URL (Recommended)
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-mono font-bold">
              HTTPS POST
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              readOnly
              value={webhookUrl}
              className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:text-slate-200 select-all"
            />
            <button
              type="button"
              onClick={() => copyText(webhookUrl, 'per_isp_url', 'Per-ISP Webhook URL')}
              className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
            >
              {copiedKey === 'per_isp_url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'per_isp_url' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-200">
              Shared Common Webhook URL (Optional)
            </span>
            <span className="text-[10px] text-slate-500 font-medium">By Wallet #</span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              readOnly
              value={commonWebhookUrl}
              className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:text-slate-200 select-all"
            />
            <button
              type="button"
              onClick={() => copyText(commonWebhookUrl, 'common_url', 'Common Webhook URL')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 shrink-0"
            >
              {copiedKey === 'common_url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'common_url' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Merchant Wallet Numbers & Trusted Channel ARN */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
            bKash Merchant Wallet Number(s) / Short Code
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={merchantNumber}
              onChange={(e) => setMerchantNumber(e.target.value)}
              placeholder="e.g. 01700000000, 01800000000"
              className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save</span>
            </button>
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Trusted Notification Channel ARN
            </label>
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-bold shrink-0 ${
                trustedTopicArn.trim()
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {trustedTopicArn.trim() ? 'Locked to bKash Channel' : 'Hold Until Trusted'}
            </span>
          </div>
          <input
            type="text"
            value={trustedTopicArn}
            onChange={(e) => setTrustedTopicArn(e.target.value)}
            placeholder="Auto-filled via 'Trust Channel' after bKash onboarding ping"
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Live Delivery Logs */}
      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-blue-600" />
            Recent bKash Webhook Events (Onboarding S-3 & Live S-6 Logs)
          </span>
          <button
            type="button"
            onClick={loadWebhookStatus}
            disabled={loadingLogs}
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {webhookLogs.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            No incoming bKash webhook notifications logged yet. Once bKash triggers subscription confirmation or dummy test, events will appear here with MessageId &amp; TrxID so you can share proof with bKash.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {webhookLogs.map((log) => {
              const alreadyTrusted =
                !!log.topic_arn &&
                trustedTopicArn
                  .split(/[\s,;]+/)
                  .map((v) => v.trim())
                  .includes(log.topic_arn);

              return (
                <div
                  key={log.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {log.message_type}
                      {log.trx_id ? ` • TrxID: ${log.trx_id}` : ''}
                      {log.amount && Number(log.amount) > 0 ? ` • ৳${Number(log.amount).toLocaleString('en-BD')}` : ''}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {log.message_id ? `MsgID: ${log.message_id} • ` : ''}
                      {log.created_at}
                      {log.notes ? ` — ${log.notes}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyEventProof(log)}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 font-semibold text-[10px] flex items-center gap-1"
                      title="Copy event details to share with bKash"
                    >
                      <ClipboardCheck className="w-3 h-3" />
                      <span>{copiedKey === `proof_${log.id}` ? 'Copied' : 'Copy Proof'}</span>
                    </button>
                    {log.topic_arn && log.signature_verified === 1 && !alreadyTrusted && (
                      <button
                        type="button"
                        onClick={() => handleTrustTopicArn(log.topic_arn!)}
                        className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[10px] transition-colors"
                      >
                        Trust Channel
                      </button>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                        log.processing_status === 'subscription_confirmed' ||
                        log.processing_status === 'matched' ||
                        log.processing_status === 'matched_intent'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : log.processing_status === 'signature_rejected' ||
                              log.processing_status === 'topic_rejected' ||
                              log.processing_status === 'merchant_mismatch'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {log.processing_status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
