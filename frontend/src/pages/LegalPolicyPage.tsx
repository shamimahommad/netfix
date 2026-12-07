import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, FileText, RotateCcw, Lock } from 'lucide-react';

export default function LegalPolicyPage() {
  const { pathname } = useLocation();
  const isPrivacy = pathname.includes('privacy');
  const isRefund = pathname.includes('refund');

  const title = isPrivacy
    ? 'Privacy Policy'
    : isRefund
    ? 'Refund & Settlement Policy'
    : 'Terms & Conditions';

  const Icon = isPrivacy ? Lock : isRefund ? RotateCcw : FileText;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-10 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/landing"
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
          <div className="flex items-center gap-4 text-xs font-medium text-slate-500">
            <Link to="/terms" className="hover:text-blue-600">Terms</Link>
            <Link to="/privacy" className="hover:text-blue-600">Privacy</Link>
            <Link to="/refund-policy" className="hover:text-blue-600">Refund Policy</Link>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h1>
              <p className="text-xs text-slate-500">Mugdho Technologies · Last updated {new Date().getFullYear()}</p>
            </div>
          </div>

          {isPrivacy ? (
            <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>Mugdho Technologies collects and processes subscriber, ISP company, and billing metadata strictly to operate ISP billing, bandwidth automation, and authorized payment settlements.</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">1. Data Security</h2>
              <p>All payment gateway and messaging credentials are encrypted at rest. Payment card or mobile wallet PINs are never stored on our servers; transactions are processed through authorized payment partners.</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">2. Tenant Isolation</h2>
              <p>Each ISP tenant’s subscriber directory, invoices, and network records remain isolated and accessible only to authorized administrators and designated resellers.</p>
            </div>
          ) : isRefund ? (
            <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>This policy governs online broadband bill payments, SaaS platform subscriptions, and Global Gateway settlements processed via Mugdho ISP SaaS.</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">1. Broadband Bill &amp; Topup Payments</h2>
              <p>Once a customer payment is verified and service validity is extended, transactions are considered final. Duplicate or failed-activation charges verified by gateway logs are eligible for reversal within 5–7 business days.</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">2. ISP Global Gateway Settlements</h2>
              <p>Collections made through the SaaS Global Gateway are credited to the ISP’s settlement ledger net of applicable gateway and platform service fees. Verified payout requests are settled according to the configured settlement schedule.</p>
            </div>
          ) : (
            <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>By using Mugdho ISP SaaS or completing an online payment through our hosted checkout pages, you agree to the following service terms.</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">1. Service Usage &amp; Billing</h2>
              <p>ISP organizations are responsible for maintaining active subscription billing and accurate subscriber records. Overdue SaaS accounts may be temporarily suspended following the configured grace period until settled.</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">2. Payment Processing</h2>
              <p>Online payments via bKash, SSLCommerz, or ShurjoPay are verified server-to-server prior to activating subscriptions, crediting SMS wallets, or extending subscriber validity.</p>
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Protected HTTPS Checkout &amp; Audited Financial Ledger</span>
          </div>
        </div>
      </div>
    </div>
  );
}
