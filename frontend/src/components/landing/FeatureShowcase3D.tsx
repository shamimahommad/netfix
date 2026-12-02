import { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  CreditCard,
  GitBranch,
  Layers,
  Radio,
  Router,
  ShieldCheck,
  Terminal,
  Wallet,
} from 'lucide-react';

type ShowcaseTab = 'reseller' | 'network' | 'billing';

const TABS: Array<{ id: ShowcaseTab; label: string; icon: typeof Layers }> = [
  { id: 'reseller', label: 'Multi-Tier Reseller & Margins', icon: GitBranch },
  { id: 'network', label: 'MikroTik, Syslog & OLT Ops', icon: Router },
  { id: 'billing', label: 'Auto-SMS, Gateways & Ledger', icon: CreditCard },
];

export default function FeatureShowcase3D() {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('reseller');
  const shouldReduceMotion = useReducedMotion();

  return (
    <section id="features" className="py-16 sm:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            Interactive Product Architecture
          </p>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            Operational depth built into every workflow
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            Explore how Mugdho isolates reseller margins, streams MikroTik &amp; OLT telemetry, and collects customer bills automatically.
          </p>
        </div>

        {/* Interactive Tab Selector */}
        <div
          role="tablist"
          aria-label="Platform capabilities"
          className="inline-flex flex-wrap sm:flex-nowrap gap-1.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3D Depth Showcase Stage */}
      <div style={{ perspective: '1200px' }}>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 12, rotateX: 3 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, rotateX: -2 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-5 sm:p-8 shadow-sm"
          >
            {activeTab === 'reseller' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-semibold border border-blue-200 dark:border-blue-800">
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>Zero-Leak Wallet Hierarchy</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                    Multi-Tier Reseller &amp; Default MRP Pricing Engine
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Distribute packages from ISP Master Admin to Zone Resellers and Sub-Resellers with atomic wallet deductions, enforced minimum floor rates, and isolated subscriber visibility.
                  </p>
                  <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 pt-1">
                    {[
                      'Plan-level buy price, default MRP & reseller floor guardrails',
                      'Instant wallet topup & atomic invoice commission split',
                      'Zone & router permission locking per reseller tier',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Visual 3-Tier Flow Diagram */}
                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {[
                    {
                      step: 'Tier 0 · ISP Admin',
                      role: 'Master Wholesale Rate',
                      amount: '৳550',
                      meta: 'Default MRP: ৳1,000',
                      border: 'border-blue-200 dark:border-blue-800',
                      bg: 'bg-blue-50/50 dark:bg-blue-950/30',
                    },
                    {
                      step: 'Tier 1 · Zone Reseller',
                      role: 'Reseller Margin',
                      amount: '+৳200',
                      meta: 'Cost: ৳550 → Sub: ৳750',
                      border: 'border-emerald-200 dark:border-emerald-800',
                      bg: 'bg-emerald-50/50 dark:bg-emerald-950/30',
                    },
                    {
                      step: 'Tier 2 · Sub-Reseller',
                      role: 'Collector Commission',
                      amount: '+৳250',
                      meta: 'Pays ৳750 → Collects ৳1,000',
                      border: 'border-slate-200 dark:border-slate-700',
                      bg: 'bg-slate-50 dark:bg-slate-800/60',
                    },
                  ].map((tier) => (
                    <motion.div
                      key={tier.step}
                      whileHover={shouldReduceMotion ? undefined : { y: -4 }}
                      className={`p-4 rounded-2xl border ${tier.border} ${tier.bg} flex flex-col justify-between space-y-4`}
                    >
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {tier.step}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{tier.role}</h4>
                      </div>
                      <div>
                        <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                          {tier.amount}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                          {tier.meta}
                        </div>
                      </div>
                    </motion.div>
                  ))}

                  <div className="sm:col-span-3 p-4 rounded-2xl bg-slate-950 text-slate-200 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                    <span className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-emerald-400" />
                      <span>Atomic Settlement: Wallet Ledger + Financial Reconciliation Export</span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 font-semibold">
                      Zero Negative Leak
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'network' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold border border-emerald-200 dark:border-emerald-800">
                    <Radio className="w-3.5 h-3.5" />
                    <span>Zero-Latency NOC Diagnostics</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                    Real-Time MikroTik &amp; Multi-Vendor OLT Operations
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Monitor online/offline PPPoE sessions in real time via UDP Syslog + VictoriaLogs while tracking OLT PON optical power across 6 hardware brands without locking MySQL tables.
                  </p>
                  <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 pt-1">
                    {[
                      '1-Click RouterOS v6 & v7 syslog setup with private IP collector support',
                      'VSOL, BDCOM, Focuscom, BTPON, Atop & C-Data OLT/ONU polling',
                      'Instant auto-cutoff policy: Disable Secret or Suspended Pool + VIP protection',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Live Diagnostic Proof */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { label: 'PPPoE Connect', value: 'Real-Time', sub: 'UDP 514 Syslog + Redis', tone: 'text-emerald-600 dark:text-emerald-400' },
                      { label: 'Log Archive', value: '365 Days', sub: 'VictoriaLogs Compressed', tone: 'text-blue-600 dark:text-blue-400' },
                      { label: 'VIP Accounts', value: 'Protected', sub: 'Exempt / Extra Grace Rules', tone: 'text-amber-600 dark:text-amber-400' },
                    ].map((card) => (
                      <motion.div
                        key={card.label}
                        whileHover={shouldReduceMotion ? undefined : { y: -4 }}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70"
                      >
                        <div className="text-xs text-slate-500 dark:text-slate-400">{card.label}</div>
                        <div className={`text-lg font-bold mt-1 ${card.tone}`}>{card.value}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{card.sub}</div>
                      </motion.div>
                    ))}
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 font-mono text-xs text-slate-300 space-y-2">
                    <div className="flex items-center justify-between text-slate-500 border-b border-slate-800 pb-2">
                      <span className="flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Live OLT &amp; Syslog Diagnostics</span>
                      </span>
                      <span>0ms DB Lock</span>
                    </div>
                    <div>
                      <span className="text-emerald-400">OK</span> [RTR_1_4] pppoe,info user_2041 logged in (10.22.8.14) · Rx -17.9 dBm
                    </div>
                    <div>
                      <span className="text-amber-400">EXEMPT</span> VIP #1088 past due date — kept active by ISP VIP policy
                    </div>
                    <div>
                      <span className="text-sky-400">CRON</span> Reconciled 14 hybrid sessions · BTRC &amp; FTTH Map synced
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'billing' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-semibold border border-blue-200 dark:border-blue-800">
                    <Bell className="w-3.5 h-3.5" />
                    <span>70% Fewer Collection Calls</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                    Automated SMS Reminders, 1-Click Pay Portal &amp; Ledgers
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Every subscriber automatically receives SMS reminders 3 days and 1 day before expiry containing their personal payment link. Once paid via bKash or Nagad, PPPoE access restores instantly.
                  </p>
                  <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 pt-1">
                    {[
                      'Idempotent milestone alerts (never double-sends on cron retries)',
                      'Dedicated pay.mugdho.net subscriber payment portal & self-care',
                      'Complete invoice ledger, merchant payouts, and BTRC reports',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Automated Collection Sequence Cards */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        step: 'Step 1 · T-3 & T-1 Days',
                        title: 'Pre-Expiry SMS',
                        desc: 'Sends amount + due date + personal URL: pay.mugdho.net/?q=1042',
                      },
                      {
                        step: 'Step 2 · Instant Gateway',
                        title: 'bKash / Nagad Pay',
                        desc: 'Subscriber pays without password using verified webhook matching',
                      },
                      {
                        step: 'Step 3 · Auto-Reconcile',
                        title: 'Line Restored',
                        desc: 'Extends expiry +30d, re-enables MikroTik secret, updates ledger',
                      },
                    ].map((card, i) => (
                      <motion.div
                        key={card.title}
                        whileHover={shouldReduceMotion ? undefined : { y: -4 }}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                            {card.step}
                          </span>
                          {i < 2 && <ArrowRight className="hidden sm:block w-3.5 h-3.5 text-slate-400" />}
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{card.title}</h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{card.desc}</p>
                      </motion.div>
                    ))}
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-slate-300">
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      <span>Sample SMS: &quot;Expires 05 Dec. Pay online: https://pay.mugdho.net/?q=100142&quot;</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
