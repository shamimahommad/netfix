import { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, CreditCard } from 'lucide-react';
import { getAppPortalUrl, getPayPortalUrl } from '@/lib/domainRouting';

interface PricingTier {
  name: string;
  users: string;
  routers: string;
  price: string;
  popular?: boolean;
  description: string;
  highlights: string[];
}

const PRICING_TIERS: PricingTier[] = [
  {
    name: 'Micro Starter',
    users: 'Up to 150 Users',
    routers: '1 MikroTik · 1 OLT',
    price: '499',
    description: 'For new local ISPs automating PPPoE expiry cutoffs and billing.',
    highlights: [
      'MikroTik Auto-Cutoff & Reconnect',
      'Pre-Expiry SMS + 1-Click Pay Link',
      'Customer Self-Care Portal',
      '৳0 Setup & Migration Fee',
    ],
  },
  {
    name: 'Starter ISP',
    users: 'Up to 350 Users',
    routers: '2 MikroTik · 2 OLTs',
    price: '899',
    description: 'Real-time syslog logs & automated gateways for growing networks.',
    highlights: [
      'Real-Time PPPoE Syslog Logs',
      'bKash / Nagad Auto-Renew Gateway',
      'VIP & Free Customer Protection',
      'OLT ONU Signal Sync',
    ],
  },
  {
    name: 'Growth ISP',
    users: 'Up to 700 Users',
    routers: '4 MikroTik · 4 OLTs',
    price: '1,499',
    popular: true,
    description: 'Full reseller hierarchy, FTTH mapping & 1-year log archive.',
    highlights: [
      'Multi-Tier Reseller & Margin Engine',
      'FTTH Fiber Splitter & Box Mapping',
      '365-Day VictoriaLogs Archive',
      'BTRC Regulatory Export',
    ],
  },
  {
    name: 'Business Pro',
    users: 'Up to 1,500 Users',
    routers: 'Unlimited Routers & OLTs',
    price: '2,499',
    description: 'High-throughput multi-POP automation with full financial ledgers.',
    highlights: [
      'Unlimited MikroTik & 6-Brand OLTs',
      'Financial Ledger & Reconciliation',
      'Bulk Import & Collector RBAC Roles',
      'Priority NOC Onboarding Support',
    ],
  },
  {
    name: 'Scale ISP',
    users: 'Up to 3,000 Users',
    routers: 'Unlimited Infrastructure',
    price: '3,999',
    description: 'Built for regional operators managing multi-zone teams & resellers.',
    highlights: [
      'All Modules & Reseller Hierarchy',
      'High-Volume Redis + VictoriaLogs',
      'Custom Payment & SMS Gateways',
      'Dedicated Migration Engineer',
    ],
  },
  {
    name: 'Enterprise Cloud',
    users: '3,001 – 6,000+ Users',
    routers: 'Dedicated Scaling',
    price: '6,499',
    description: 'Dedicated high-capacity worker throughput for large broadband ISPs.',
    highlights: [
      'Dedicated Worker Pool Allocation',
      'All Infrastructure & API Endpoints',
      'Direct Engineering Support',
      'Custom Volume Rate Above 6,000 Users',
    ],
  },
];

const FAQS = [
  {
    q: 'Is there any installation or onboarding fee?',
    a: 'No. We charge ৳0 setup fee across all plans and assist with importing your customer list from Excel or directly from MikroTik.',
  },
  {
    q: 'Can MikroTik routers connect using private LAN or VPN IPs?',
    a: 'Yes. Platform settings support fixing a private collector IP so routers send syslog and receive API commands cleanly over private routed networks.',
  },
  {
    q: 'How does automated bill reminder payment work?',
    a: '3 days and 1 day before expiry, Mugdho dispatches an SMS containing your customer ID payment link (pay.mugdho.net/?q=...). Once paid, MikroTik unsuspend runs automatically.',
  },
  {
    q: 'How are VIP or complimentary customers protected from cutoffs?',
    a: 'Subscribers marked VIP can be fully exempted from auto-cutoff or assigned extra grace days, while Free accounts remain active indefinitely without billing expiry.',
  },
];

export default function PricingAndConversionSection() {
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const shouldReduceMotion = useReducedMotion();

  const appLoginUrl = getAppPortalUrl('/login');
  const payPortalUrl = getPayPortalUrl('/');

  return (
    <>
      {/* Transparent Startup Pricing */}
      <section
        id="pricing"
        className="py-16 sm:py-20 bg-white dark:bg-slate-900/40 border-t border-slate-200/80 dark:border-slate-800"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              Transparent Startup Pricing
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Predictable monthly plans — zero hidden setup fees
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
              20–35% lower monthly pricing than legacy platforms, with OLT telemetry, syslog storage, and automated reminders included.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {PRICING_TIERS.map((tier) => (
              <motion.div
                key={tier.name}
                whileHover={shouldReduceMotion ? undefined : { y: -4 }}
                className={`rounded-2xl p-6 flex flex-col justify-between space-y-6 border shadow-sm transition-shadow ${
                  tier.popular
                    ? 'bg-white dark:bg-slate-900 border-blue-500 ring-1 ring-blue-500/20 shadow-md'
                    : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{tier.name}</h3>
                    {tier.popular && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        Recommended
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                        ৳{tier.price}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">/ month</span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-semibold">
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {tier.users}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {tier.routers}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{tier.description}</p>

                  <ul className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                    {tier.highlights.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <a
                  href={appLoginUrl}
                  className={`w-full py-2.5 px-4 rounded-xl text-center text-sm font-semibold transition-all ${
                    tier.popular
                      ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm'
                      : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                  }`}
                >
                  Start Free Trial
                </a>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ Accordion */}
      <section id="faq" className="py-16 sm:py-20 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Frequently Asked Questions
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Clear technical answers on MikroTik sync, payment links, and onboarding
          </p>
        </div>

        <div className="space-y-3">
          {FAQS.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div
                key={item.q}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left font-semibold text-sm text-slate-900 dark:text-white hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-100 dark:border-slate-800 pt-3">
                        {item.a}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </section>

      {/* Final Conversion CTA */}
      <section className="pb-16 sm:pb-24 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="rounded-3xl bg-slate-950 text-white border border-slate-800 p-8 sm:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="max-w-xl space-y-3">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Launch automated ISP billing &amp; NOC monitoring today
            </h2>
            <p className="text-sm sm:text-base text-slate-400">
              Start your free trial on our isolated workspace or let subscribers pay bills instantaneously through the dedicated Pay Portal.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <a
              href={payPortalUrl}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-semibold text-sm transition-colors"
            >
              <CreditCard className="w-4 h-4 text-blue-400" />
              <span>Subscriber Pay Portal</span>
            </a>
            <a
              href={appLoginUrl}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95"
            >
              <span>Open ISP Workspace</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
