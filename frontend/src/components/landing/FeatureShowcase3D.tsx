import { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  CreditCard,
  GitBranch,
  Layers,
  Radio,
  Router,
  ShieldCheck,
  Wallet,
  Zap,
} from 'lucide-react';

type ShowcaseTab = 'expiry' | 'reseller' | 'network' | 'billing';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const TABS: Array<{ id: ShowcaseTab; label: string; icon: typeof Layers }> = [
  { id: 'expiry', label: 'Expiry Captive Portal', icon: Zap },
  { id: 'reseller', label: 'Resellers & Margins', icon: GitBranch },
  { id: 'network', label: 'MikroTik & OLT', icon: Router },
  { id: 'billing', label: 'Pay, WhatsApp & SMS', icon: CreditCard },
];

export default function FeatureShowcase3D() {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('expiry');
  const shouldReduceMotion = useReducedMotion();

  return (
    <section id="features" className="relative z-10 py-14 sm:py-20 max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="max-w-md space-y-2">
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            Platform Capabilities
          </p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Built for daily ISP operations
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Switch tabs below to inspect reseller settlement, network diagnostics, and automated billing.
          </p>
        </div>

        {/* Clean Tactile Segmented Pill */}
        <div
          role="tablist"
          aria-label="Platform capabilities"
          className="inline-flex flex-wrap sm:flex-nowrap gap-1 p-1.5 rounded-2xl bg-slate-200/75 dark:bg-[#161e2b] border border-slate-300/70 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.5)]"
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
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#243044] text-slate-900 dark:text-white border border-slate-200/80 dark:border-white/[0.12] shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    active ? 'text-emerald-600 dark:text-emerald-400' : ''
                  }`}
                  strokeWidth={1.9}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Login-Style Layered 3D Showcase Container */}
      <div className="relative" style={{ perspective: '1200px' }}>
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
        />

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="relative rounded-[26px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] p-6 sm:p-8"
          >
            {activeTab === 'expiry' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    1-click Expiry Captive Portal &amp; zero-ID self-pay
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    When a subscriber expires, MikroTik moves them to a walled-garden expiry pool—automatically popping up an Account Expired notice on their phone with their due bill ready to pay.
                  </p>
                  <ul className="space-y-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {[
                      'Zero-ID auto-detection or instant lookup by Customer ID, PPPoE username, or phone',
                      'Advance customer wallet auto-renew + flexible multi-month online checkout',
                      '1-click router setup across RouterOS v6 & v7 with instant active-pool restore after payment',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" strokeWidth={1.9} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        step: 'Step 1 · Captive Popup',
                        title: 'Expiry Notice Card',
                        desc: 'Phone opens "সংযোগের মেয়াদ শেষ!" alert automatically.',
                      },
                      {
                        step: 'Step 2 · Zero-ID Lookup',
                        title: 'Due Pre-Loaded',
                        desc: 'Shows package, Expired status & bKash/Nagad/Card buttons.',
                      },
                      {
                        step: 'Step 3 · Auto-Restore',
                        title: 'Instant Reconnect',
                        desc: 'Moves back to active package pool right after payment.',
                      },
                    ].map((card) => (
                      <div
                        key={card.title}
                        className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] space-y-1.5"
                      >
                        <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          {card.step}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {card.title}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {card.desc}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>Walled-Garden Payment Gateway Whitelist (bKash, Nagad, Cards)</span>
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      Zero Support Calls
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'reseller' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Multi-tier reseller wallet &amp; MRP floor control
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Set wholesale buy rates and minimum MRP per package. Every renewal splits margins cleanly across zones.
                  </p>
                  <ul className="space-y-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {[
                      'Plan-level wholesale rate and floor price guardrails',
                      'Atomic wallet deduction with zero negative leaks',
                      'Zone & router access isolation per reseller tier',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" strokeWidth={1.9} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    {
                      step: 'ISP Master',
                      role: 'Wholesale Rate',
                      amount: '৳550',
                      meta: 'Default MRP ৳1,000',
                    },
                    {
                      step: 'Zone Reseller',
                      role: 'Tier 1 Margin',
                      amount: '+৳200',
                      meta: 'Buys ৳550 → ৳750',
                    },
                    {
                      step: 'Sub-Reseller',
                      role: 'Field Margin',
                      amount: '+৳250',
                      meta: 'Pays ৳750 → ৳1,000',
                    },
                  ].map((tier) => (
                    <div
                      key={tier.step}
                      className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] flex flex-col justify-between space-y-4"
                    >
                      <div>
                        <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          {tier.step}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                          {tier.role}
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                          {tier.amount}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                          {tier.meta}
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="sm:col-span-3 p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <Wallet className="w-4 h-4 text-emerald-500" />
                      <span>Atomic Ledger &amp; Commission Reconciliation</span>
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      Balanced
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'network' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Real-time MikroTik telemetry, 15-day OLT laser history &amp; traffic ranking
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Track RouterOS session events in real time, inspect 15-day ONU laser trends from customer profiles, and spot top monthly bandwidth users cleanly.
                  </p>
                  <ul className="space-y-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {[
                      'No Real/Public IP needed: Connect MikroTik (v6/v7) & Private IP OLTs via Router with zero manual port forwarding',
                      'Remote Customer Router Access: Fix subscriber Wi-Fi routers from office via 6-digit Customer App code',
                      '7-brand OLT 15-Day Optical Laser History (Good/Fair/High Loss) + Cross-PON Auto-Discovery',
                      '2nd Router List (Auto-push TTL rules & optional Drop) + Monthly High Traffic Ranking & FTTH Map',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" strokeWidth={1.9} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { label: 'PPPoE Sync', value: 'Real-Time', sub: 'Outage Auto-Reconcile' },
                      { label: 'Single-PON Check', value: 'Under 1s', sub: 'Parallel Optical Poll' },
                      { label: 'VIP Accounts', value: 'Protected', sub: 'Grace or Exempt' },
                    ].map((card) => (
                      <div
                        key={card.label}
                        className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08]"
                      >
                        <div className="text-xs text-slate-500 dark:text-slate-400">{card.label}</div>
                        <div className="text-lg font-semibold text-slate-900 dark:text-white mt-1">
                          {card.value}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {card.sub}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.07] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200/80 dark:border-white/[0.06]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                        <Radio className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Live Diagnostics</span>
                      </span>
                      <span className="font-mono">Zero-lag stream</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>Private IP OLT (Via Router · Zero Manual Port Forward)</span>
                      <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">Auto-Synced</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>ONU 15-Day Laser History · PON3 · Cross-PON synced</span>
                      <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">Good (-17.9 dBm)</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>High Traffic #1 · Monthly DL+UL ranking (+18% MoM)</span>
                      <span className="font-mono font-medium text-blue-600 dark:text-blue-400">1.42 TB</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>2nd Router List · Multi-router TTL detect &amp; 1-click drop</span>
                      <span className="font-mono font-medium text-amber-600 dark:text-amber-400">Auto-Synced</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>Remote Customer Router · Home Wi-Fi Tunnel (PIN: 542 844)</span>
                      <span className="font-mono font-medium text-teal-600 dark:text-teal-400">Encrypted Live</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>Area Alert: Fiber cut banner &amp; SMS sent to Block A</span>
                      <span className="font-mono font-medium text-rose-600 dark:text-rose-400">Live Banner</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'billing' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-4">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Automated reminders, Pay Portal &amp; Merchant SMS capture
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Dispatch 3d/1d renewal SMS links—or capture incoming bKash, Nagad, Rocket &amp; Upay SMS automatically via the Merchant App.
                  </p>
                  <ul className="space-y-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {[
                      '24/7 NOC WhatsApp group Down/Recovery alerts + automated customer billing receipts',
                      'Dedicated subscriber Pay Portal with Global Gateway & Merchant MFS SMS capture',
                      'BTRC Monthly Return reports, Financial Ledger, bulk renew & instant MikroTik reconnect',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" strokeWidth={1.9} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        step: 'Step 1 · T-3d / T-1d',
                        title: 'Auto Reminder SMS',
                        desc: 'Sends due amount & direct personal link.',
                      },
                      {
                        step: 'Step 2 · Gateway or MFS',
                        title: 'Merchant SMS & Pay',
                        desc: 'bKash/Nagad checkout or Merchant SMS match.',
                      },
                      {
                        step: 'Step 3 · Auto-Renew',
                        title: 'Line Restored',
                        desc: 'Expiry extended, commission & MikroTik synced.',
                      },
                    ].map((card) => (
                      <div
                        key={card.title}
                        className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.08] space-y-1.5"
                      >
                        <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          {card.step}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {card.title}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {card.desc}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.07] flex items-center gap-2.5 text-xs font-mono text-slate-600 dark:text-slate-300">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="truncate">
                      Merchant App: bKash TrxID → Reference matched → PPPoE re-enabled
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
