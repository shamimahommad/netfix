import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, CreditCard } from 'lucide-react';
import { getAppPortalUrl, getPayPortalUrl } from '@/lib/domainRouting';
import { PublicSaaSPackage, saasBillingService } from '@/services/saas-billing.service';

interface PricingTier {
  id?: number;
  name: string;
  capacity: string;
  price: string;
  cycleLabel?: string;
  popular?: boolean;
  highlights: string[];
}

const DEFAULT_PRICING_TIERS: PricingTier[] = [
  {
    name: 'Micro Starter',
    capacity: 'Up to 150 Users · 1 Router / OLT',
    price: '499',
    cycleLabel: 'month',
    highlights: [
      'MikroTik Auto-Cutoff & Reconnect',
      '3d / 1d SMS + Personal Pay Link',
      '৳0 Setup & Migration Fee',
    ],
  },
  {
    name: 'Starter ISP',
    capacity: 'Up to 350 Users · 2 Routers / OLTs',
    price: '899',
    cycleLabel: 'month',
    highlights: [
      'Real-Time PPPoE Session Logs',
      'bKash / Nagad Auto-Renew Gateway',
      'VIP & Free Cutoff Safeguards',
    ],
  },
  {
    name: 'Growth ISP',
    capacity: 'Up to 700 Users · 4 Routers / OLTs',
    price: '1,499',
    cycleLabel: 'month',
    popular: true,
    highlights: [
      'Multi-Tier Reseller Margin Engine',
      'FTTH Fiber Mapping & OLT Sync',
      '365-Day Cloud Log Archive',
    ],
  },
  {
    name: 'Business Pro',
    capacity: 'Up to 1,500 Users · Unlimited Infra',
    price: '2,499',
    cycleLabel: 'month',
    highlights: [
      'Unlimited MikroTik & 7-Brand OLTs',
      '15-Day Laser History & High Traffic',
      'Collector & Zone RBAC Controls',
    ],
  },
  {
    name: 'Scale ISP',
    capacity: 'Up to 3,000 Users · Unlimited Infra',
    price: '3,999',
    cycleLabel: 'month',
    highlights: [
      'High-Volume Speed & Log Engine',
      'Custom Payment & SMS Gateways',
      'Dedicated Migration Support',
    ],
  },
  {
    name: 'Enterprise Cloud',
    capacity: '3,001 – 6,000+ Users · Dedicated Pool',
    price: '6,499',
    cycleLabel: 'month',
    highlights: [
      'Dedicated Worker Pool Allocation',
      'BTRC Reports & Priority Engineering',
      'Direct Migration & Team Onboarding',
    ],
  },
];

function mapPackageToTier(pkg: PublicSaaSPackage): PricingTier {
  const numericPrice = Number(pkg.price || 0);
  const formattedPrice = Number.isInteger(numericPrice)
    ? numericPrice.toLocaleString('en-US')
    : numericPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return {
    id: pkg.id,
    name: pkg.name,
    capacity: pkg.capacity,
    price: formattedPrice,
    cycleLabel: pkg.billingCycle === 'yearly' ? 'year' : 'month',
    popular: pkg.isPopular,
    highlights: pkg.highlights || [],
  };
}

const FAQS = [
  {
    q: 'Is there any installation or onboarding fee?',
    a: 'No. Every plan starts with a 1-month (30-day) free trial, ৳0 setup fee, and guided Excel or MikroTik customer migration.',
  },
  {
    q: 'Can MikroTik routers and Private IP OLTs connect without a Public / Real IP?',
    a: 'Yes. Both MikroTik routers (v6 & v7) and Private LAN OLTs connect without a Public/Real IP—choose Via Router when adding an OLT and Mugdho automatically routes access through your connected router with zero manual port forwarding. If a router ever fails, you can sync all customers to a replacement unit in one click.',
  },
  {
    q: 'How does Router Tamper Protection & WhatsApp NOC Alerting work?',
    a: 'Mugdho automatically audits routers to flag unauthorized manual reactivations of expired accounts and missing software users. When a router or OLT goes offline, your NOC WhatsApp group receives automatic Down and Recovery alerts.',
  },
  {
    q: 'How does automated bill reminder payment work?',
    a: '3 days and 1 day before expiry, Mugdho sends an SMS with a direct Subscriber Pay Portal link. Once paid, PPPoE access restores immediately.',
  },
  {
    q: 'How does the Merchant MFS App auto-confirm bKash or Nagad payments?',
    a: 'Install the Mugdho Merchant App on the phone receiving bKash, Nagad, Rocket, or Upay SMS alerts. Incoming confirmations are matched by customer reference or phone number to renew access automatically, while unrecognized payments go cleanly to your Unmatched Queue for 1-tap assignment.',
  },
  {
    q: 'How are VIP or complimentary customers protected from cutoffs?',
    a: 'VIP customers can be exempted from cutoff or given extra grace days, while Free accounts stay active indefinitely without billing expiry.',
  },
  {
    q: 'Can we notify a specific area during a fiber cut or maintenance?',
    a: 'Yes. From Network → Outage Broadcast, pick any Area, Sub-Area, or POP/Router to show a live banner inside those subscribers’ Customer Portal while dispatching SMS and WhatsApp alerts in one click.',
  },
  {
    q: 'How do customers pay if they forget their Customer ID?',
    a: 'On the Expiry Captive Portal popup their bill loads automatically with zero typing. On pay.mugdho.net, they can look up and pay using their Customer ID, PPPoE username, or phone number—and even maintain an advance wallet balance for automatic monthly renewals.',
  },
  {
    q: 'What if our ISP does not have its own bKash or Nagad merchant gateway yet?',
    a: 'You can use Mugdho Global Payment Gateway or the Merchant MFS App to accept instant subscriber payments right away, with transparent settlement ledgers and scheduled payouts.',
  },
  {
    q: 'How do 15-Day OLT Laser History and High Traffic User Monitoring work?',
    a: 'Every customer profile automatically tracks a 15-day optical Rx power graph (Good, Fair, High Loss) and follows the ONU MAC seamlessly even if moved to another PON port. Meanwhile, High Traffic Users ranks monthly cumulative Download/Upload consumption against the prior month with 1-click Live Monitor, SMS, Disconnect, and Suspend actions.',
  },
];

export default function PricingAndConversionSection() {
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [pricingTiers, setPricingTiers] = useState<PricingTier[]>(DEFAULT_PRICING_TIERS);

  useEffect(() => {
    let active = true;

    const loadLivePackages = async () => {
      try {
        const livePackages = await saasBillingService.getPublicPackages();
        if (active && Array.isArray(livePackages)) {
          setPricingTiers(livePackages.map(mapPackageToTier));
        }
      } catch {
        // Keep fallback pricing tiers if API is temporarily unreachable
      }
    };

    loadLivePackages();

    const handleFocusRefresh = () => {
      if (document.visibilityState === 'visible') {
        loadLivePackages();
      }
    };

    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);

    return () => {
      active = false;
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
    };
  }, []);

  const appLoginUrl = getAppPortalUrl('/login');
  const payPortalUrl = getPayPortalUrl('/');

  return (
    <>
      {/* Clean Pricing */}
      <section id="pricing" className="relative z-10 py-14 sm:py-20 max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
        <div className="max-w-xl space-y-2">
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            Pricing
          </p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Predictable monthly plans with a 1-month free trial &amp; ৳0 setup
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            OLT telemetry, 1-year session log archive, and automated SMS reminders included across plans.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {pricingTiers.map((tier) => (
            <div
              key={tier.id ?? tier.name}
              className={`rounded-[24px] p-6 flex flex-col justify-between space-y-6 border transition-colors ${
                tier.popular
                  ? 'bg-white dark:bg-[#141a24] border-emerald-500/70 dark:border-emerald-400/50 shadow-[0_20px_46px_-14px_rgba(16,185,129,0.2),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_24px_54px_-14px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.1)]'
                  : 'bg-white dark:bg-[#141a24] border-slate-200/90 dark:border-white/[0.09] shadow-[0_14px_34px_-12px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_18px_40px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)]'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">{tier.name}</h3>
                  {tier.popular && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                      Popular
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
                      ৳{tier.price}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">/ {tier.cycleLabel || 'month'}</span>
                  </div>
                  <div className="mt-2 px-3 py-1.5 rounded-xl bg-[#f4f7fb] dark:bg-[#1a2230] border border-slate-200/70 dark:border-white/[0.06] text-xs font-medium text-slate-700 dark:text-slate-300 w-fit">
                    {tier.capacity}
                  </div>
                </div>

                <ul className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-white/[0.06] text-xs text-slate-600 dark:text-slate-300">
                  {tier.highlights.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" strokeWidth={2} />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <a
                href={appLoginUrl}
                className={`w-full h-11 rounded-2xl flex items-center justify-center text-[13px] font-semibold transition-[transform,background-color,box-shadow] duration-150 ${
                  tier.popular
                    ? 'bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 shadow-[0_3px_0_#047857,0_8px_18px_-5px_rgba(5,150,105,0.4),inset_0_1px_0_rgba(255,255,255,0.28)] active:translate-y-[1px]'
                    : 'bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-800 dark:text-slate-200'
                }`}
              >
                Start 1-Month Free Trial
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ Accordion */}
      <section id="faq" className="relative z-10 py-10 sm:py-16 max-w-3xl mx-auto px-4 sm:px-8 space-y-6">
        <div className="text-center space-y-1.5">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Frequently asked questions
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Clear answers on router tunnels, tamper protection, payment links, and onboarding
          </p>
        </div>

        <div className="space-y-2.5">
          {FAQS.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div
                key={item.q}
                className="rounded-2xl bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left font-semibold text-[13px] sm:text-sm text-slate-900 dark:text-white hover:bg-[#f4f7fb]/60 dark:hover:bg-[#1a2230]/50 transition-colors cursor-pointer"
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
                      <div className="px-5 pb-4 text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-200/70 dark:border-white/[0.06] pt-3">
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

      {/* Final Conversion Card in LoginPage 3D Style */}
      <section className="relative z-10 pt-6 pb-16 sm:pb-24 px-4 sm:px-8 max-w-6xl mx-auto">
        <div className="relative">
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04]"
          />

          <div className="relative rounded-[26px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-xl space-y-2">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
                Ready to automate your ISP operations?
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Sign in to your ISP Workspace or let subscribers pay bills instantaneously on the Pay Portal.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <a
                href={payPortalUrl}
                className="inline-flex items-center justify-center gap-2 h-12 px-5 rounded-2xl bg-[#f4f7fb] dark:bg-[#1a2230] hover:bg-slate-200/70 dark:hover:bg-[#222c3d] border border-slate-200/90 dark:border-white/[0.08] text-slate-800 dark:text-slate-200 font-semibold text-sm transition-colors"
              >
                <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.8} />
                <span>Subscriber Pay Portal</span>
              </a>

              <a
                href={appLoginUrl}
                className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-semibold text-sm shadow-[0_4px_0_#047857,0_10px_22px_-6px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.3)] active:translate-y-[2px] transition-[transform,background-color,box-shadow] duration-150"
              >
                <span>Open ISP Workspace</span>
                <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
