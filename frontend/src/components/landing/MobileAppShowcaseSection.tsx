import { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BellRing,
  Check,
  CreditCard,
  Download,
  Inbox,
  Radio,
  Router,
  Shield,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
} from 'lucide-react';
import { getAppPortalUrl, getPayPortalUrl } from '@/lib/domainRouting';

type AppTab = 'customer' | 'admin' | 'merchant';

export default function MobileAppShowcaseSection() {
  const [activeApp, setActiveApp] = useState<AppTab>('customer');
  const payPortalUrl = getPayPortalUrl('/');
  const appLoginUrl = getAppPortalUrl('/login');

  const customerHighlights = [
    'Real-time download & upload speed monitor',
    'Optical fiber Rx power & ONU status',
    '1-tap Remote Router Support (6-digit code on Home Wi-Fi)',
    'Instant bKash, Nagad & card bill renewal',
  ];

  const adminHighlights = [
    'Manage clients, renewals & PPPoE lines anywhere',
    'Remote Client Router access via 6-digit Customer App code',
    'Live router status, OLT Rx power & MAC bind control',
    'Strict role permissions with built-in dark & light modes',
  ];

  const merchantHighlights = [
    'Auto-captures bKash, Nagad, Rocket & Upay SMS',
    'Instant customer matching by ID, ref, or phone',
    'Unmatched Queue for fast manual assignment',
    'Reseller wallet balance & in-app authenticated updates',
  ];

  return (
    <section id="mobile-app" className="relative z-10 py-14 sm:py-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-8">
        <div className="relative">
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[32px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
          />

          <div className="relative rounded-[26px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left Copy & Direct Download CTA */}
            <div className="lg:col-span-7 space-y-5">
              {/* App Switcher Tabs */}
              <div
                role="tablist"
                aria-label="Mobile applications"
                className="inline-flex flex-wrap gap-1 p-1 rounded-2xl bg-slate-200/75 dark:bg-[#161e2b] border border-slate-300/70 dark:border-white/[0.08] shadow-[inset_0_2px_4px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.5)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeApp === 'customer'}
                  onClick={() => setActiveApp('customer')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeApp === 'customer'
                      ? 'bg-white dark:bg-[#243044] text-slate-900 dark:text-white border border-slate-200/80 dark:border-white/[0.12] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Smartphone
                    className={`w-3.5 h-3.5 ${
                      activeApp === 'customer' ? 'text-emerald-600 dark:text-emerald-400' : ''
                    }`}
                  />
                  <span>Customer Self-Care App</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeApp === 'admin'}
                  onClick={() => setActiveApp('admin')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeApp === 'admin'
                      ? 'bg-white dark:bg-[#243044] text-slate-900 dark:text-white border border-slate-200/80 dark:border-white/[0.12] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Shield
                    className={`w-3.5 h-3.5 ${
                      activeApp === 'admin' ? 'text-emerald-600 dark:text-emerald-400' : ''
                    }`}
                  />
                  <span>ISP Admin App</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeApp === 'merchant'}
                  onClick={() => setActiveApp('merchant')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeApp === 'merchant'
                      ? 'bg-white dark:bg-[#243044] text-slate-900 dark:text-white border border-slate-200/80 dark:border-white/[0.12] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Wallet
                    className={`w-3.5 h-3.5 ${
                      activeApp === 'merchant' ? 'text-emerald-600 dark:text-emerald-400' : ''
                    }`}
                  />
                  <span>Merchant MFS App</span>
                </button>
              </div>

              {activeApp === 'customer' ? (
                <>
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.09] text-xs font-medium text-slate-700 dark:text-slate-200">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>Android Customer Self-Care App · v1.0</span>
                  </div>

                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
                    Native Android app for every ISP subscriber.
                  </h2>

                  <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    Give your customers a fast mobile self-care companion branded dynamically with your ISP name and logo. Monitor live bandwidth, inspect optical signal health, recover PPPoE details, and renew plans in seconds.
                  </p>

                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {customerHighlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                    <a
                      href="/downloads/mugdho-customer.apk"
                      download="Mugdho-Customer-App.apk"
                      className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] active:translate-y-[2px] transition-[transform,background-color,box-shadow] duration-150"
                    >
                      <Download className="w-4 h-4" strokeWidth={2.2} />
                      <span>Download Customer APK</span>
                    </a>

                    <a
                      href={payPortalUrl}
                      className="inline-flex items-center justify-center gap-2 h-12 px-5 rounded-2xl text-[13px] font-semibold bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      <span>Open Pay Portal</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </a>
                  </div>
                </>
              ) : activeApp === 'admin' ? (
                <>
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.09] text-xs font-medium text-slate-700 dark:text-slate-200">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>Android ISP Admin App · Field &amp; NOC Ready</span>
                  </div>

                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
                    Run your entire ISP from your pocket.
                  </h2>

                  <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    Empower admins, resellers, and field technicians with role-verified mobile access to add or renew clients, inspect live PPPoE &amp; OLT health, collect bills, and check daily balances on the move.
                  </p>

                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {adminHighlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                    <a
                      href={appLoginUrl}
                      className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] active:translate-y-[2px] transition-[transform,background-color,box-shadow] duration-150"
                    >
                      <Download className="w-4 h-4" strokeWidth={2.2} />
                      <span>Sign in to Download APK</span>
                    </a>

                    <a
                      href="#features"
                      className="inline-flex items-center justify-center gap-2 h-12 px-5 rounded-2xl text-[13px] font-semibold bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      <span>Explore Capabilities</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/90 dark:border-white/[0.09] text-xs font-medium text-slate-700 dark:text-slate-200">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>Android Merchant MFS Auto-Topup · v1.2</span>
                  </div>

                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
                    Turn your merchant SIM into an automated billing receiver.
                  </h2>

                  <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    Built for ISP admins and resellers: capture incoming bKash, Nagad, Rocket &amp; Upay confirmation SMS in real time, auto-renew matching customers safely without duplicate credits, and settle reseller wallets automatically.
                  </p>

                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                    {merchantHighlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                    <a
                      href={appLoginUrl}
                      className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] active:translate-y-[2px] transition-[transform,background-color,box-shadow] duration-150"
                    >
                      <Download className="w-4 h-4" strokeWidth={2.2} />
                      <span>Sign in to Download APK</span>
                    </a>

                    <a
                      href="#features"
                      className="inline-flex items-center justify-center gap-2 h-12 px-5 rounded-2xl text-[13px] font-semibold bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      <span>See Billing Automation</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </a>
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Android 7.0+ Supported</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span>
                    {activeApp === 'customer'
                      ? 'Secure HTTPS Session'
                      : 'Authorized Admin & Reseller Access'}
                  </span>
                </span>
              </div>
            </div>

            {/* Right Clean Mobile App Preview Mockup */}
            <div className="lg:col-span-5">
              {activeApp === 'customer' ? (
                <div className="mx-auto max-w-[300px] rounded-[28px] bg-[#eef2f7] dark:bg-[#0b0f17] p-3.5 border border-slate-300/80 dark:border-white/[0.1] shadow-[0_18px_40px_-14px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_50px_-14px_rgba(0,0,0,0.85)] space-y-3">
                  {/* Mini Top Bar */}
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/80 dark:border-white/[0.1]">
                        <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-lg" />
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white block leading-none">
                          Dynamic ISP Brand
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          Customer Self-Care
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Online
                    </span>
                  </div>

                  {/* Live Bandwidth Card */}
                  <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3.5 border border-slate-200/80 dark:border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Activity className="w-3.5 h-3.5 text-emerald-500" />
                        Live Bandwidth
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">3s sync</span>
                    </div>
                    <div className="flex items-center justify-between font-mono text-xs font-semibold">
                      <span className="text-sky-600 dark:text-sky-400">↓ 48.60 Mbps</span>
                      <span className="text-emerald-600 dark:text-emerald-400">↑ 22.15 Mbps</span>
                    </div>
                  </div>

                  {/* Optical Rx + PPPoE Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3 border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <Radio className="w-3 h-3 text-emerald-500" />
                        Optical Rx
                      </span>
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        -18.40 dBm
                      </p>
                      <span className="inline-block text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        Optimal
                      </span>
                    </div>

                    <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3 border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <Router className="w-3 h-3 text-emerald-500" />
                        PPPoE Setup
                      </span>
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                        usr_10042
                      </p>
                      <span className="inline-block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Copy ready
                      </span>
                    </div>
                  </div>

                  {/* Quick Pay CTA inside mockup */}
                  <div className="h-9 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1.5 shadow-[0_2px_0_#047857]">
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Pay Bill &amp; Renew Instantly</span>
                  </div>
                </div>
              ) : activeApp === 'admin' ? (
                <div className="mx-auto max-w-[300px] rounded-[28px] bg-[#eef2f7] dark:bg-[#0b0f17] p-3.5 border border-slate-300/80 dark:border-white/[0.1] shadow-[0_18px_40px_-14px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_50px_-14px_rgba(0,0,0,0.85)] space-y-3">
                  {/* Admin Console Bar */}
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/80 dark:border-white/[0.1]">
                        <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-lg" />
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white block leading-none">
                          Mugdho Admin
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          ISP Operations Mobile
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Synced
                    </span>
                  </div>

                  {/* Active Clients Card */}
                  <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3.5 border border-slate-200/80 dark:border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Users className="w-3.5 h-3.5 text-emerald-500" />
                        Live Clients
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">98.4% up</span>
                    </div>
                    <div className="flex items-center justify-between font-mono text-xs font-semibold">
                      <span className="text-emerald-600 dark:text-emerald-400">1,420 Online</span>
                      <span className="text-slate-500 dark:text-slate-400">1,443 Total</span>
                    </div>
                  </div>

                  {/* Renew + NOC Guard Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3 border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <CreditCard className="w-3 h-3 text-emerald-500" />
                        Collections
                      </span>
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        ৳38,500
                      </p>
                      <span className="inline-block text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        42 renewed today
                      </span>
                    </div>

                    <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3 border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <Router className="w-3 h-3 text-emerald-500" />
                        NOC Status
                      </span>
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        All Clear
                      </p>
                      <span className="inline-block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        0 tamper flags
                      </span>
                    </div>
                  </div>

                  {/* Role-Based Control Status */}
                  <div className="h-9 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1.5 shadow-[0_2px_0_#047857]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Role-Verified Client Control</span>
                  </div>
                </div>
              ) : (
                <div className="mx-auto max-w-[300px] rounded-[28px] bg-[#eef2f7] dark:bg-[#0b0f17] p-3.5 border border-slate-300/80 dark:border-white/[0.1] shadow-[0_18px_40px_-14px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_50px_-14px_rgba(0,0,0,0.85)] space-y-3">
                  {/* Merchant Console Bar */}
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/80 dark:border-white/[0.1]">
                        <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-lg" />
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white block leading-none">
                          Mugdho Merchant
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          MFS Listener Console
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Capturing
                    </span>
                  </div>

                  {/* Active Capture Card */}
                  <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3.5 border border-slate-200/80 dark:border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <BellRing className="w-3.5 h-3.5 text-emerald-500" />
                        SMS &amp; App Alerts
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">Live</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1a2230] text-slate-700 dark:text-slate-200">
                        bKash
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1a2230] text-slate-700 dark:text-slate-200">
                        Nagad
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1a2230] text-slate-700 dark:text-slate-200">
                        Rocket
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1a2230] text-slate-700 dark:text-slate-200">
                        Upay
                      </span>
                    </div>
                  </div>

                  {/* Matched + Unmatched Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3 border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <Wallet className="w-3 h-3 text-emerald-500" />
                        Auto-Matched
                      </span>
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        ৳14,800
                      </p>
                      <span className="inline-block text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        18 renewed today
                      </span>
                    </div>

                    <div className="rounded-2xl bg-white dark:bg-[#141a24] p-3 border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <Inbox className="w-3 h-3 text-amber-500" />
                        Unmatched
                      </span>
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        1 Pending
                      </p>
                      <span className="inline-block text-[10px] font-medium text-amber-600 dark:text-amber-400">
                        1-tap assign
                      </span>
                    </div>
                  </div>

                  {/* Safe Deduplication Status */}
                  <div className="h-9 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1.5 shadow-[0_2px_0_#047857]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Duplicate-Safe &amp; Offline Queued</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
