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
import PricingAndConversionSection from '@/components/landing/PricingAndConversionSection';

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const appLoginUrl = getAppPortalUrl('/login');
  const payPortalUrl = getPayPortalUrl('/');

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
        {/* Sticky Glass Navbar */}
        <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <a href="#top" className="flex items-center gap-2.5 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-center">
                <img src="/logo-icon.svg" alt="Mugdho" className="w-full h-full rounded-lg" />
              </div>
              <div className="leading-tight">
                <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white block">
                  Mugdho
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  ISP Automation Cloud
                </span>
              </div>
            </a>

            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
              <a href="#features" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                Features
              </a>
              <a href="#comparison" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                Why Mugdho
              </a>
              <a href="#architecture" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                Architecture
              </a>
              <a href="#pricing" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                Pricing
              </a>
              <a href="#faq" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                FAQ
              </a>
            </nav>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>

              <a
                href={payPortalUrl}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <CreditCard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Pay Bill</span>
              </a>

              <a
                href={appLoginUrl}
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all active:scale-95"
              >
                <span>ISP Workspace</span>
                <ArrowRight className="w-4 h-4" />
              </a>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle menu"
                className="md:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-4 space-y-3">
              <div className="flex flex-col space-y-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Features
                </a>
                <a href="#comparison" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Why Mugdho
                </a>
                <a href="#architecture" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Architecture
                </a>
                <a href="#pricing" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Pricing
                </a>
                <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  FAQ
                </a>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <a
                  href={payPortalUrl}
                  className="px-3.5 py-2.5 rounded-xl text-center text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  Pay Bill
                </a>
                <a
                  href={appLoginUrl}
                  className="px-3.5 py-2.5 rounded-xl text-center text-sm font-semibold bg-blue-600 text-white"
                >
                  ISP Workspace
                </a>
              </div>
            </div>
          )}
        </header>

        {/* Hero Section with Interactive 3D Network & Billing Topology */}
        <section
          id="top"
          className="relative overflow-hidden border-b border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-950"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-18 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-6 space-y-6"
            >
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Next-Gen Multi-Tenant ISP Platform</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[46px] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
                Automated PPPoE Billing, Multi-Tier Margins &amp; Real-Time NOC Telemetry
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                Unify MikroTik auto-cutoffs, 365-day syslog intelligence, 6-vendor OLT optical diagnostics, and automated 1-click bKash/Nagad SMS payment links in one fast workspace.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <a
                  href="#pricing"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95"
                >
                  <span>Start Free Trial</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a
                  href="#architecture"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <span>Explore Architecture</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" />
                  Zero setup fee
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" />
                  3d &amp; 1d Auto Bill SMS
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-500" />
                  VIP &amp; Free Policy Protection
                </span>
              </div>
            </motion.div>

            {/* Right Interactive 3D Topology & Telemetry Stage */}
            <div className="lg:col-span-6">
              <HeroTopology3D />
            </div>
          </div>
        </section>

        {/* Interactive 3D Feature Showcase */}
        <FeatureShowcase3D />

        {/* Legacy Comparison + Scale & Architecture Proof */}
        <ComparisonArchitectureSection />

        {/* Pricing + FAQ + Conversion CTA */}
        <PricingAndConversionSection />

        {/* Clean Minimal Footer */}
        <footer className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>© {new Date().getFullYear()} Mugdho Technologies · ISP Billing &amp; Network Cloud</span>
            </div>
            <div className="flex items-center gap-5">
              <a href={payPortalUrl} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                Pay Portal
              </a>
              <a href={appLoginUrl} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                ISP Workspace
              </a>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
