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
    feature: 'MikroTik Session Tracking',
    legacy: 'Slow 5–15m polling; heavy server load',
    mugdho: 'Real-time event streaming & instant state sync',
  },
  {
    feature: 'Log Archive & Search',
    legacy: 'Purged every 7–30 days to prevent crashes',
    mugdho: '365-day high-compression cloud log retention',
  },
  {
    feature: 'Private IP OLT & 15-Day Laser History',
    legacy: 'Requires Public IP or manual router port forwarding + no history across PON moves',
    mugdho: 'Connect Private IP OLTs via your router (zero Real IP, zero manual setup) + 15-day laser history & Cross-PON sync',
  },
  {
    feature: 'High Traffic & 2nd Router Detection',
    legacy: 'No monthly GB/TB usage leaderboard; manual MikroTik Mangle rules per router to spot 2nd routers',
    mugdho: 'Monthly DL/UL leaderboard + 1-click multi-router 2nd Router TTL auto-setup, live list & optional Drop',
  },
  {
    feature: 'Expired Customer Self-Pay',
    legacy: 'Internet completely cut off; subscribers call support to ask bill & ID',
    mugdho: 'Auto captive-portal expiry notice + zero-ID bKash/Nagad/Card reconnect',
  },
  {
    feature: 'Bill Reminders & Pay',
    legacy: 'Manual calls or plain SMS text notices',
    mugdho: 'Auto 3d/1d SMS + 1-click pay.mugdho.net link',
  },
  {
    feature: 'MFS SMS Auto-Topup',
    legacy: 'Manual TrxID copy-paste and spreadsheet verification',
    mugdho: 'Merchant Android App auto-captures bKash, Nagad, Rocket & Upay SMS',
  },
  {
    feature: 'Router Access Without Real IP',
    legacy: 'Requires costly Public/Real IP or manual port forwarding',
    mugdho: '1-click Private Cloud Tunnel, Auto MAC Bind & replacement router sync',
  },
  {
    feature: 'Subscriber Wi-Fi Router Support',
    legacy: 'Field technician visits home just to change Wi-Fi password or check WAN status',
    mugdho: 'Remote Home Wi-Fi Tunnel via Customer App — access router from office with 6-digit code',
  },
  {
    feature: 'Router Tamper & User Audit',
    legacy: 'Manual unauthorized line reactivations inside router go unnoticed',
    mugdho: 'Real-time Tamper Guard & Missing-User detection alerts',
  },
  {
    feature: 'NOC Down & Outage Alerts',
    legacy: 'Admins find out about router or OLT failures only after support calls',
    mugdho: '24/7 WhatsApp NOC group Down/Recovery alerts + 1-click Area outage broadcast',
  },
  {
    feature: 'FTTH Map & BTRC Reporting',
    legacy: 'Separate Google Earth fiber files & manual monthly BTRC spreadsheets',
    mugdho: 'Interactive FTTH fiber map, feasibility checks & ready BTRC Monthly Return',
  },
  {
    feature: 'WhatsApp & Global Gateway',
    legacy: 'SMS-only notices; slow separate merchant approval setup',
    mugdho: 'Built-in WhatsApp QR queue + ready-to-use Global PGW settlements',
  },
  {
    feature: 'VIP & Free Policies',
    legacy: 'Risk of accidental cutoff during batch runs',
    mugdho: 'Built-in VIP exemption & Free never-expire rules',
  },
];

const ARCHITECTURE_FLOW = [
  { icon: Router, title: 'MikroTik & OLTs', meta: 'Router & PON Link' },
  { icon: Terminal, title: 'Event Collector', meta: 'Always-On' },
  { icon: Database, title: 'Fast State Cache', meta: 'Sub-ms Dashboard' },
  { icon: Server, title: 'Archive Engine', meta: '365d Retention' },
  { icon: ShieldCheck, title: 'Smart Automation', meta: 'Cutoff, OLT & MFS' },
];

export default function ComparisonArchitectureSection() {
  return (
    <>
      {/* Why Better Than Legacy Billing */}
      <section id="comparison" className="relative z-10 py-14 sm:py-20 max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
        <div className="max-w-xl space-y-2">
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            Why Switch
          </p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Cleaner architecture than legacy ISP panels
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Built with isolated event streaming and strict multi-tenant workspace separation.
          </p>
        </div>

        <div className="relative">
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
          />

          <div className="relative rounded-[26px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] overflow-hidden">
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#f8fafc] dark:bg-[#171f2e] border-b border-slate-200/80 dark:border-white/[0.07] text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-4 px-6 w-[28%]">Capability</th>
                    <th className="py-4 px-6 w-[34%]">Legacy Panels</th>
                    <th className="py-4 px-6 w-[38%] text-emerald-600 dark:text-emerald-400">
                      Mugdho Cloud
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.feature} className="hover:bg-[#f4f7fb]/70 dark:hover:bg-[#1a2230]/50 transition-colors">
                      <td className="py-4 px-6 font-semibold text-slate-900 dark:text-white">
                        {row.feature}
                      </td>
                      <td className="py-4 px-6 text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-start gap-2">
                          <X className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                          <span>{row.legacy}</span>
                        </span>
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-800 dark:text-slate-100">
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
            <div className="md:hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {COMPARISON_ROWS.map((row) => (
                <div key={row.feature} className="p-4 space-y-2 text-xs">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{row.feature}</div>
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

      {/* Architecture & Scale Proof */}
      <section id="architecture" className="relative z-10 py-10 sm:py-16 max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {[
            { value: '7 Vendors', label: 'Private IP OLT', sub: 'Zero Real IP · Via Router' },
            { value: '365 Days', label: 'Log Retention', sub: 'Compressed Cloud Archive' },
            { value: '24/7 Auto', label: 'Smart Automation', sub: 'Sync, Cutoff, SMS & OLT' },
            { value: '৳0', label: 'Setup Fee', sub: 'Free data migration' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_16px_36px_-12px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)] p-5"
            >
              <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
                {stat.value}
              </div>
              <div className="text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-slate-200 mt-1">
                {stat.label}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{stat.sub}</div>
            </div>
          ))}
        </div>

        {/* Clean Event Pipeline Card matching LoginPage Light/Dark surfaces */}
        <div className="relative">
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
          />

          <div className="relative rounded-[26px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/[0.07] pb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-500" />
                  <span>Event-Driven Telemetry &amp; Isolated Surfaces</span>
                </h3>
                <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                  High-throughput event processing isolates network churn from core billing workflows
                </p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-mono font-medium bg-[#f4f7fb] dark:bg-[#1a2230] text-emerald-600 dark:text-emerald-400 border border-slate-200/80 dark:border-white/[0.08] w-fit">
                3 Domain Surfaces
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {ARCHITECTURE_FLOW.map((stage, idx) => {
                const Icon = stage.icon;
                return (
                  <div
                    key={stage.title}
                    className="p-4 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/80 dark:border-white/[0.07] flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="w-8 h-8 rounded-xl bg-white dark:bg-[#141a24] border border-slate-200/80 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-sm">
                        <Icon className="w-4 h-4" strokeWidth={1.8} />
                      </div>
                      {idx < ARCHITECTURE_FLOW.length - 1 && (
                        <ArrowRight className="hidden lg:block w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                      )}
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900 dark:text-white">
                        {stage.title}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {stage.meta}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.06] flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
                <Globe className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  <strong className="text-slate-900 dark:text-white font-semibold">mugdho.net</strong> · Public Landing
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.06] flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
                <Layers className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  <strong className="text-slate-900 dark:text-white font-semibold">app.mugdho.net</strong> · ISP Portal
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/80 dark:border-white/[0.06] flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  <strong className="text-slate-900 dark:text-white font-semibold">pay.mugdho.net</strong> · Pay Portal
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
