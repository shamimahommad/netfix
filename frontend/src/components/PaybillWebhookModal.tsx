import { useState, useEffect, useCallback } from 'react';
import {
  X,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Building2,
  Share2,
  Globe,
  Radio,
  FileCode2,
  RefreshCw,
  Zap,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { Tenant } from '@/types/tenant.types';
import { useToastContext } from '@/contexts/ToastContext';
import api from '@/lib/api';

interface WebhookLogItem {
  id: number;
  tenant_id: number;
  message_type: string;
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

interface PaybillWebhookModalProps {
  isOpen: boolean;
  tenant: Tenant | null;
  onClose: () => void;
}

export default function PaybillWebhookModal({ isOpen, tenant, onClose }: PaybillWebhookModalProps) {
  const toast = useToastContext();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'paybill' | 'webhook'>('paybill');

  // Test Simulator state
  const [testCustomerId, setTestCustomerId] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<any | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  // bKash SNS Merchant Webhook config & live event log
  const [merchantNumber, setMerchantNumber] = useState('');
  const [trustedTopicArn, setTrustedTopicArn] = useState('');
  const [savingMerchant, setSavingMerchant] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogItem[]>([]);

  const loadWebhookStatus = useCallback(async () => {
    if (!tenant?.tenantId) return;
    setLoadingLogs(true);
    try {
      const res = await api.get(`/tenants/${tenant.tenantId}/bkash-webhook-status`);
      const d = res.data?.data;
      if (d) {
        setMerchantNumber(d.bkashMerchantNumber || '');
        setTrustedTopicArn(d.trustedTopicArn || '');
        setWebhookLogs(Array.isArray(d.logs) ? d.logs : []);
      }
    } catch {
      // Non-fatal if status fetch unavailable
    } finally {
      setLoadingLogs(false);
    }
  }, [tenant?.tenantId]);

  useEffect(() => {
    if (isOpen && tenant?.tenantId && activeTab === 'webhook') {
      loadWebhookStatus();
    }
  }, [isOpen, tenant?.tenantId, activeTab, loadWebhookStatus]);

  if (!isOpen || !tenant) return null;

  const origin = window.location.origin;
  const tenantCode = tenant.tenantCode || String(tenant.tenantId);

  // Paybill URLs
  const inquiryUrl = `${origin}/api/paybill/inquiry?isp=${tenantCode}`;
  const paymentUrl = `${origin}/api/paybill/payment?isp=${tenantCode}`;

  // Clean bKash Merchant Webhook (IPN) URLs
  const webhookUrl = `${origin}/api/v1/payments/webhook/${tenantCode}`;
  const commonWebhookUrl = `${origin}/api/v1/payments/webhook`;

  const copyToClipboard = (text: string, key: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${label} copied to clipboard!`);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const copyAllDetails = () => {
    const fullText = `================================================
MUGDHO MFS PAY BILL & WEBHOOK INTEGRATION
================================================
ISP / Tenant Name:   ${tenant.tenantName}
Biller Code / ID:    ${tenantCode}
Domain / Origin:     ${origin}

[1] MFS PAY BILL (bKash, Nagad, Rocket, Upay)
------------------------------------------------
1. Bill Inquiry API URL (GET/POST):
   ${inquiryUrl}
   Parameter: bill_account_number or customer_id
   
2. Bill Payment API URL (POST):
   ${paymentUrl}
   Parameters: bill_account_number, amount, trx_id

[2] bKash MERCHANT WEBHOOK (IPN - HTTPS POST / TLS 1.2+)
------------------------------------------------
Merchant Name:             ${tenant.tenantName}
Merchant Wallet Number(s): ${merchantNumber || '<<Enter bKash Merchant SIM>>'}
Per-ISP Webhook URL:       ${webhookUrl}
Shared Common URL:         ${commonWebhookUrl}
Method:                    POST
================================================`;
    navigator.clipboard.writeText(fullText);
    toast.success('All integration details copied! Ready to share with bKash/Nagad.');
  };

  const handleSaveMerchantNumber = async () => {
    setSavingMerchant(true);
    try {
      const res = await api.post(`/tenants/${tenant.tenantId}/bkash-webhook-config`, {
        bkashMerchantNumber: merchantNumber,
        trustedTopicArn,
      });
      setMerchantNumber(res.data?.data?.bkashMerchantNumber ?? merchantNumber);
      setTrustedTopicArn(res.data?.data?.trustedTopicArn ?? trustedTopicArn);
      toast.success('bKash webhook security & merchant config saved!');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save webhook config.');
    } finally {
      setSavingMerchant(false);
    }
  };

  const handleTrustTopicArn = async (arnToTrust: string) => {
    setSavingMerchant(true);
    try {
      const current = trustedTopicArn
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter(Boolean);
      const updated = Array.from(new Set([...current, arnToTrust])).join(', ');
      const res = await api.post(`/tenants/${tenant.tenantId}/bkash-webhook-config`, {
        trustedTopicArn: updated,
      });
      setTrustedTopicArn(res.data?.data?.trustedTopicArn ?? updated);
      toast.success('bKash notification channel locked & trusted for auto-settlement!');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to lock notification topic.');
    } finally {
      setSavingMerchant(false);
    }
  };

  const handleTestInquiry = async () => {
    if (!testCustomerId.trim()) {
      toast.error('Please enter a Customer ID or Username to test');
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const res = await api.get(`/paybill/inquiry?isp=${tenantCode}&q=${encodeURIComponent(testCustomerId.trim())}`);
      setTestResult(res.data);
      toast.success('Inquiry test successful!');
    } catch (err: any) {
      const errData = err.response?.data;
      setTestError(errData?.message || err.message || 'Failed to fetch customer bill details');
      if (errData) {
        setTestResult(errData);
      }
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200/80 dark:border-slate-700/80 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between bg-slate-50/60 dark:bg-slate-900/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Pay Bill & Webhook Setup
                </h3>
                <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold border border-blue-200 dark:border-blue-800">
                  #{tenantCode}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" />
                {tenant.tenantName}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-slate-200/80 dark:border-slate-700/80 px-5 pt-3 bg-white dark:bg-slate-800 gap-2">
          <button
            onClick={() => setActiveTab('paybill')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'paybill'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Radio className="w-4 h-4" />
            MFS Pay Bill (bKash / Nagad / Rocket)
          </button>
          <button
            onClick={() => setActiveTab('webhook')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'webhook'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Globe className="w-4 h-4" />
            Gateway Webhook (IPN)
          </button>
        </div>

        {/* Body Content */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {activeTab === 'paybill' ? (
            <>
              {/* Info banner */}
              <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/60 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Turnkey MFS Biller Engine:</span> Provide these 2 URLs to bKash or Nagad Biller Solution team for this ISP. When subscribers enter their ID, details will appear instantly in the MFS App.
                </div>
              </div>

              {/* 1. Biller Code */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Biller Code / Institution ID
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 font-bold">
                    {tenantCode}
                  </div>
                  <button
                    onClick={() => copyToClipboard(tenantCode, 'biller_id', 'Biller Code')}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
                  >
                    {copiedKey === 'biller_id' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'biller_id' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* 2. Bill Inquiry URL */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <span>1. Bill Inquiry URL (Inquiry API)</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-mono font-bold">GET / POST</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inquiryUrl}
                    className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 select-all"
                  />
                  <button
                    onClick={() => copyToClipboard(inquiryUrl, 'inquiry_url', 'Bill Inquiry URL')}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 shadow-xs"
                  >
                    {copiedKey === 'inquiry_url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'inquiry_url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  bKash/Nagad calls this endpoint with <code className="text-blue-600 dark:text-blue-400">bill_account_number</code> to fetch customer name, package, and due amount.
                </p>
              </div>

              {/* 3. Bill Payment URL */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <span>2. Bill Payment URL (Payment API)</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-mono font-bold">POST</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={paymentUrl}
                    className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 select-all"
                  />
                  <button
                    onClick={() => copyToClipboard(paymentUrl, 'payment_url', 'Bill Payment URL')}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 shadow-xs"
                  >
                    {copiedKey === 'payment_url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'payment_url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  bKash/Nagad calls this endpoint upon customer PIN confirmation to instantly credit, renew, and reconnect.
                </p>
              </div>

              {/* Live Test Simulator */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <FileCode2 className="w-4 h-4 text-purple-600" />
                    Live Bill Inquiry Simulator
                  </span>
                  <span className="text-[10px] text-slate-400">Test with any Customer ID or Phone</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={testCustomerId}
                    onChange={(e) => setTestCustomerId(e.target.value)}
                    placeholder="Enter Customer Code (e.g. 100001) or Phone..."
                    className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-500"
                    onKeyDown={(e) => e.key === 'Enter' && handleTestInquiry()}
                  />
                  <button
                    type="button"
                    onClick={handleTestInquiry}
                    disabled={isTesting}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
                  >
                    {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                    <span>Test Inquiry</span>
                  </button>
                </div>

                {/* Test Output */}
                {testResult && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">Live JSON Response:</span>
                      <span className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                        testResult.status === '0000'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}>
                        Status: {testResult.status} ({testResult.status === '0000' ? 'Success' : 'Error'})
                      </span>
                    </div>
                    <pre className="p-3 bg-slate-900 text-emerald-400 rounded-xl font-mono text-[11px] overflow-x-auto max-h-48">
                      {JSON.stringify(testResult, null, 2)}
                    </pre>
                  </div>
                )}
                {testError && !testResult && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{testError}</span>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Gateway Webhook Tab */
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/60 text-xs text-purple-900 dark:text-purple-200 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">bKash Merchant Webhook (IPN) Ready:</span> Automatically handles Subscription Confirmation, cryptographic notification verification, instant customer renewal, and MikroTik reactivation over HTTPS (POST).
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Per-ISP Webhook Endpoint (Recommended)
                  </label>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-mono font-bold">
                    HTTPS POST
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 select-all"
                  />
                  <button
                    onClick={() => copyToClipboard(webhookUrl, 'webhook_url', 'Per-ISP Webhook URL')}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 shadow-xs"
                  >
                    {copiedKey === 'webhook_url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'webhook_url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Submit this unique URL to bKash when each ISP has its own Merchant SIM / Wallet.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Shared Common Webhook URL (Optional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={commonWebhookUrl}
                    className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 select-all"
                  />
                  <button
                    onClick={() => copyToClipboard(commonWebhookUrl, 'common_webhook_url', 'Common Webhook URL')}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
                  >
                    {copiedKey === 'common_webhook_url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'common_webhook_url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  If using a single shared URL for multiple ISPs, set each ISP&apos;s bKash Merchant Wallet Number below.
                </p>
              </div>

              {/* Merchant Wallet Numbers & Channel Trust */}
              <div className="space-y-2.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    bKash Merchant Wallet Number(s) / Short Code
                  </label>
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      type="text"
                      value={merchantNumber}
                      onChange={(e) => setMerchantNumber(e.target.value)}
                      placeholder="e.g. 01700000000, 01800000000"
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={handleSaveMerchantNumber}
                      disabled={savingMerchant}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-50"
                    >
                      {savingMerchant ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>Save</span>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                      Trusted Notification Channel ARN (Spoof Protection)
                    </label>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold ${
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
                    placeholder="Pinned automatically via 'Trust' below after bKash onboarding"
                    className="w-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 font-mono text-[11px] text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Live Delivery Logs */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-600" />
                    Recent bKash Webhook Events (Onboarding & Live)
                  </span>
                  <button
                    type="button"
                    onClick={loadWebhookStatus}
                    disabled={loadingLogs}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {webhookLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No incoming bKash webhook notifications logged yet. Once bKash triggers confirmation or dummy test, events will appear here.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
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
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {log.message_type}
                              {log.trx_id ? ` • TrxID: ${log.trx_id}` : ''}
                              {log.amount && Number(log.amount) > 0 ? ` • ৳${Number(log.amount).toLocaleString('en-BD')}` : ''}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {log.notes || log.created_at}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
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
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 flex items-center justify-between">
          <button
            onClick={copyAllDetails}
            className="px-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Copy All Integration Details</span>
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
