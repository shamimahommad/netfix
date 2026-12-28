import { useState } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  CreditCard,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { getAppPortalUrl, getPayPortalUrl } from '@/lib/domainRouting';
import HeroTopology3D from '@/components/landing/HeroTopology3D';
import FeatureShowcase3D from '@/components/landing/FeatureShowcase3D';
import ComparisonArchitectureSection from '@/components/landing/ComparisonArchitectureSection';
import MobileAppShowcaseSection from '@/components/landing/MobileAppShowcaseSection';
import PricingAndConversionSection from '@/components/landing/PricingAndConversionSection';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const appLoginUrl = getAppPortalUrl('/login');
  const payPortalUrl = getPayPortalUrl('/');

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen w-full font-['Inter',system-ui,sans-serif] bg-[#eef2f7] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 relative overflow-x-clip transition-colors duration-200">
        {/* Clean Architectural Backdrop */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(255,255,255,0.92),transparent)] dark:bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(30,41,59,0.45),transparent)]" />

          <div
            className="absolute inset-0 opacity-45 dark:opacity-30 bg-[radial-gradient(rgba(15,23,42,0.12)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.1)_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_35%,#000_20%,transparent_80%)]"
          />
        </div>

        {/* Sticky Top App Bar matching LoginPage */}
        <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-white/[0.07] bg-[#eef2f7]/85 dark:bg-[#0b0f17]/85 backdrop-blur-md transition-colors duration-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
            <a href="#top" className="flex items-center gap-2.5 shrink-0 focus:outline-none">
              <div className="w-10 h-10 rounded-2xl bg-white dark:bg-[#171f2e] p-1 border border-slate-200/90 dark:border-white/[0.1] shadow-[0_8px_18px_-6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_22px_-6px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center">
                <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-xl" />
              </div>
              <div className="leading-tight">
                <span className="text-[17px] font-semibold tracking-tight text-slate-900 dark:text-white block">
                  Mugdho
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  ISP Automation Cloud
                </span>
              </div>
            </a>

            <nav className="hidden md:flex items-center gap-5 lg:gap-7 text-[13px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
              <a href="#features" className="hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                Capabilities
              </a>
              <a href="#comparison" className="hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                Why Mugdho
              </a>
              <a href="#architecture" className="hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                Architecture
              </a>
              <a href="#mobile-app" className="hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                Mobile Apps
              </a>
              <a href="#pricing" className="hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                Pricing
              </a>
              <a href="#faq" className="hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                FAQ
              </a>
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              {/* Signature LoginPage 3D Sun / Moon Pill Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                role="switch"
                aria-checked={isDark}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="relative inline-flex items-center h-9 w-[66px] p-1 rounded-full bg-slate-200/80 dark:bg-[#161e2b] border border-slate-300/80 dark:border-white/[0.1] shadow-[inset_0_2px_4px_rgba(15,23,42,0.1)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.6)] transition-colors focus:outline-none cursor-pointer"
              >
                <span className="sr-only">Toggle theme</span>
                <span className="flex-1 flex items-center justify-center text-amber-500 z-10">
                  <Sun className="w-3.5 h-3.5" strokeWidth={2} />
                </span>
                <span className="flex-1 flex items-center justify-center text-sky-400 z-10">
                  <Moon className="w-3.5 h-3.5" strokeWidth={2} />
                </span>
                <motion.span
                  initial={false}
                  animate={{ x: isDark ? 28 : 0 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="absolute top-1 left-1 w-7 h-7 rounded-full bg-white dark:bg-[#243044] border border-slate-200/80 dark:border-white/[0.12] shadow-[0_2px_6px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_3px_8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]"
                />
              </button>

              <a
                href={payPortalUrl}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white shadow-[0_3px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors whitespace-nowrap shrink-0"
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.8} />
                <span>Pay Bill</span>
              </a>

              <a
                href={appLoginUrl}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[13px] shadow-[0_3px_0_#047857,0_8px_16px_-5px_rgba(5,150,105,0.4),inset_0_1px_0_rgba(255,255,255,0.28)] dark:shadow-[0_3px_0_#059669,0_8px_18px_-5px_rgba(16,185,129,0.35),inset_0_1px_0_rgba(255,255,255,0.32)] active:translate-y-[1px] transition-[transform,background-color,box-shadow] duration-150 whitespace-nowrap shrink-0"
              >
                <span>Sign in</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              </a>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle menu"
                className="md:hidden w-9 h-9 rounded-xl bg-white dark:bg-[#161e2b] border border-slate-200/90 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-sm"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <div className="md:hidden border-t border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#141a24]/95 backdrop-blur-md px-4 py-4 space-y-3">
              <div className="flex flex-col space-y-1.5 text-[13px] font-medium text-slate-700 dark:text-slate-200">
                <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Capabilities
                </a>
                <a href="#comparison" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Why Mugdho
                </a>
                <a href="#architecture" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Architecture
                </a>
                <a href="#mobile-app" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Mobile Apps
                </a>
                <a href="#pricing" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Pricing
                </a>
                <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  FAQ
                </a>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
                <a
                  href={payPortalUrl}
                  className="h-10 rounded-xl flex items-center justify-center text-[13px] font-semibold border border-slate-200 dark:border-white/[0.1] bg-[#f4f7fb] dark:bg-[#1a2230] text-slate-700 dark:text-slate-200"
                >
                  Pay Bill
                </a>
                <a
                  href={appLoginUrl}
                  className="h-10 rounded-xl flex items-center justify-center text-[13px] font-semibold bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950"
                >
                  Sign in
                </a>
              </div>
            </div>
          )}
        </header>

        {/* Hero Section */}
        <section id="top" className="relative z-10">
          <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-10 pb-14 sm:pt-16 sm:pb-20 lg:pt-20 lg:pb-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
              className="lg:col-span-6 space-y-6"
            >
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/90 dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_2px_8px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_4px_12px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Multi-Tenant ISP Billing &amp; NOC Cloud</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-semibold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
                ISP billing &amp; network control, cleanly unified.
              </h1>

              <p className="text-[15px] sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg">
                Automate PPPoE cutoffs with auto-opening Expiry Captive Portal notices, zero-ID bKash/Nagad/Card self-pay, 7-brand Private IP OLT sync via your router (zero Real IP) with 15-day laser history, remote customer Wi-Fi router access via 6-digit Customer App code, reseller margins, and 1-click area outage alerts from one workspace.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <a
                  href={appLoginUrl}
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-[15px] shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] dark:shadow-[0_4px_0_#059669,0_12px_24px_-6px_rgba(16,185,129,0.4),inset_0_1px_0_rgba(255,255,255,0.35)] active:translate-y-[2px] active:shadow-[0_2px_0_#047857,0_4px_10px_-4px_rgba(5,150,105,0.35)] transition-[transform,background-color,box-shadow] duration-150"
                >
                  <span>Start 1-Month Free Trial</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
                </a>

                <a
                  href="#pricing"
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl text-[14px] font-semibold bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white shadow-[0_4px_14px_-4px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors"
                >
                  <span>View Pricing</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-[13px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" strokeWidth={2} />
                  <span>1-month free trial · ৳0 setup fee</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" strokeWidth={2} />
                  <span>Expiry Captive Auto-Pay</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" strokeWidth={2} />
                  <span>Private IP OLT via Router (No Real IP)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" strokeWidth={2} />
                  <span>Remote Router Access (6-Digit Code)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" strokeWidth={2} />
                  <span>Customer, Admin &amp; Merchant Apps</span>
                </span>
              </div>
            </motion.div>

            {/* Right Interactive 3D Stage matching LoginPage Card Depth */}
            <div className="lg:col-span-6">
              <HeroTopology3D />
            </div>
          </div>
        </section>

        {/* Interactive Capabilities */}
        <FeatureShowcase3D />

        {/* Comparison & Architecture */}
        <ComparisonArchitectureSection />

        {/* Native Android Customer App Showcase & Download */}
        <MobileAppShowcaseSection />

        {/* Pricing, FAQ & Conversion CTA */}
        <PricingAndConversionSection />

        {/* Minimal Studio Footer matching LoginPage */}
        <footer className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 py-6 border-t border-slate-200/70 dark:border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" strokeWidth={1.8} />
            <span>© {new Date().getFullYear()} Mugdho Technologies · ISP Billing &amp; Network Cloud</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#mobile-app" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Android App
            </a>
            <a href={payPortalUrl} className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Pay Portal
            </a>
            <a href={appLoginUrl} className="hover:text-slate-900 dark:hover:text-white transition-colors">
              ISP Workspace
            </a>
            <a href="/terms" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Terms
            </a>
            <a href="/privacy" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Privacy
            </a>
            <a href="/refund-policy" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Refund Policy
            </a>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
