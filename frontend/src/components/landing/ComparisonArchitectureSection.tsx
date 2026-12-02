import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Database,
  Globe,
  Layers,
  Radio,
  Router,
  Server,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';

const COMPARISON_ROWS = [
  {
    feature: 'MikroTik Session & Auth Tracking',
    legacy: 'Slow 5–15 min polling; heavy database writes',
    mugdho: 'Real-time UDP Syslog + Redis + 5m/30m reconciliation',
  },
  {
    feature: 'Log Retention & Search Speed',
    legacy: 'Truncated after 7–30 days to stop DB crashes',
    mugdho: '365-day VictoriaLogs archive with millisecond search',
  },
  {
    feature: 'OLT & ONU Signal Monitoring',
    legacy: 'Paid add-on or limited to 1–2 OLT brands',
    mugdho: 'Included natively across 6 OLT vendors (VSOL, BDCOM, C-Data+)',
  },
  {
    feature: 'Bill Reminders & Payment Collection',
    legacy: 'Manual phone calls or plain text SMS reminders',
    mugdho: 'Auto 3d/1d SMS + 1-click personal pay.mugdho.net link',
  },
  {
    feature: 'VIP & Complimentary Accounts',
    legacy: 'Risk of accidental cutoff unless manually tracked',
    mugdho: 'Built-in VIP exemption/extra grace & Free never-expire rules',
  },
  {
    feature: 'Onboarding & Installation Cost',
    legacy: '৳2,000 – ৳10,000 setup fee + multi-month lock-in',
    mugdho: '৳0 setup fee with free Excel/MikroTik import',
  },
];

const ARCHITECTURE_FLOW = [
  { icon: Router, title: 'MikroTik & OLTs', meta: 'API + UDP 514' },
  { icon: Terminal, title: 'Syslog Collector', meta: 'Always-On Daemon' },
  { icon: Database, title: 'Redis Hot Cache', meta: '0ms Dashboard' },
  { icon: Server, title: 'VictoriaLogs', meta: '365d Compression' },
  { icon: ShieldCheck, title: 'Cron Workers', meta: 'Cutoff & 3d/1d SMS' },
];

export default function ComparisonArchitectureSection() {
  const shouldReduceMotion = useReducedMotion();

  return (
    <>
      {/* Why Better Than Legacy ISP Billing */}
      <section
        id="comparison"
        className="py-16 sm:py-20 bg-white dark:bg-slate-900/50 border-y border-slate-200/80 dark:border-slate-800"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              Architectural Differentiation
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Why growing ISPs switch from legacy billing panels
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Built cleanly from the ground up with time-series log streaming and strict multi-tenant separation instead of cluttered PHP monolith tables.
            </p>
          </div>

          <div className="rounded-3xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-4 px-6 w-[28%]">Capability</th>
                    <th className="py-4 px-6 w-[34%]">Conventional Legacy Billing</th>
                    <th className="py-4 px-6 w-[38%] text-blue-600 dark:text-blue-400">
                      Mugdho Automation Cloud
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.feature} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-4 px-6 font-semibold text-slate-900 dark:text-slate-100">
                        {row.feature}
                      </td>
                      <td className="py-4 px-6 text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-start gap-2">
                          <X className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                          <span>{row.legacy}</span>
                        </span>
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-900 dark:text-slate-100">
                        <span className="inline-flex items-start gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{row.mugdho}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {COMPARISON_ROWS.map((row) => (
                <div key={row.feature} className="p-4 space-y-2 text-xs">
                  <div className="font-bold text-sm text-slate-900 dark:text-white">{row.feature}</div>
                  <div className="flex items-start gap-2 text-slate-500 dark:text-slate-400">
                    <X className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <span>{row.legacy}</span>
                  </div>
                  <div className="flex items-start gap-2 font-medium text-slate-900 dark:text-slate-100">
                    <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{row.mugdho}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Scale, Uptime & Architecture Proof */}
      <section id="architecture" className="py-16 sm:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { value: '6 Vendors', label: 'OLT Hardware Compatibility', sub: 'VSOL, BDCOM, Focuscom, C-Data+' },
            { value: '365 Days', label: 'Compressed Syslog Archive', sub: 'Powered by VictoriaLogs + Redis' },
            { value: '5 Crons', label: 'Automated Background Workers', sub: 'Polling, Reconcile, Cutoff, OLT, Clean' },
            { value: '৳0', label: 'Setup & Migration Fee', sub: 'Fast onboarding from Excel/MikroTik' },
          ].map((stat) => (
            <motion.div
              key={stat.label}
              whileHover={shouldReduceMotion ? undefined : { y: -3 }}
              className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm"
            >
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {stat.value}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 mt-1">
                {stat.label}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{stat.sub}</div>
            </motion.div>
          ))}
        </div>

        {/* High-Throughput Architectural Pipeline Diagram */}
        <div className="bg-slate-950 text-slate-100 rounded-3xl border border-slate-800 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Radio className="w-5 h-5 text-emerald-400" />
                <span>Event-Driven Pipeline + Periodic Safety Reconciliation</span>
              </h3>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                High-concurrency syslog ingestion keeps the core billing database fast under heavy PPPoE churn
              </p>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 w-fit">
              3 Isolated Domain Surfaces
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {ARCHITECTURE_FLOW.map((stage, idx) => {
              const Icon = stage.icon;
              return (
                <div
                  key={stage.title}
                  className="relative p-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
                      <Icon className="w-4 h-4" />
                    </div>
                    {idx < ARCHITECTURE_FLOW.length - 1 && (
                      <ArrowRight className="hidden lg:block w-4 h-4 text-slate-600" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">{stage.title}</div>
                    <div className="text-xs font-mono text-slate-400 mt-0.5">{stage.meta}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-center gap-2.5">
              <Globe className="w-4 h-4 text-blue-400 shrink-0" />
              <span>
                <strong className="text-white">mugdho.net:</strong> Public landing &amp; pricing
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                <strong className="text-white">app.mugdho.net:</strong> ISP &amp; Reseller portal
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                <strong className="text-white">pay.mugdho.net:</strong> Instant Pay &amp; Self-Care
              </span>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
