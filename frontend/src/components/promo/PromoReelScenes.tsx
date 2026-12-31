import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  Globe,
  Layers,
  Lock,
  MapPin,
  MessageSquare,
  MousePointer2,
  Network,
  Radio,
  Router,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  TicketCheck,
  Users,
  Wallet,
  Wifi,
  XCircle,
  Zap,
} from 'lucide-react';

interface SceneProps {
  sceneElapsed: number;
}

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 260, damping: 22 };

/** Smooth digital counter from 0 -> target over durationSec */
function RollingNumber({
  target,
  duration = 1.4,
  prefix = '',
  suffix = '',
  elapsed,
  decimals = 0,
}: {
  target: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  elapsed: number;
  decimals?: number;
}) {
  const pct = Math.min(1, Math.max(0, elapsed / duration));
  const eased = 1 - Math.pow(1 - pct, 3);
  const val = target * eased;
  const formatted = val.toLocaleString('bn-BD', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return (
    <span className="tabular-nums">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/** Simulated smooth cursor with click ripple */
function AnimatedCursor({
  x,
  y,
  clicking = false,
}: {
  x: number;
  y: number;
  clicking?: boolean;
}) {
  return (
    <motion.div
      animate={{ x, y, scale: clicking ? 0.84 : 1 }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      className="pointer-events-none absolute top-0 left-0 z-40"
    >
      <div className="relative">
        {clicking && (
          <motion.span
            initial={{ scale: 0.3, opacity: 0.9 }}
            animate={{ scale: 2.3, opacity: 0 }}
            transition={{ duration: 0.55 }}
            className="absolute -top-2 -left-2 w-7 h-7 rounded-full border-2 border-cyan-300 bg-cyan-400/20"
          />
        )}
        <MousePointer2 className="w-6 h-6 text-white fill-slate-950 drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]" />
      </div>
    </motion.div>
  );
}

/* ============================================================================
 * SCENE 1: Chaos -> Clarity + Multi-Surface 3D All-in-One Ecosystem
 * ========================================================================== */
export function SceneOnePlatform({ sceneElapsed }: SceneProps) {
  const showDashboard = sceneElapsed >= 4.4;
  const dashElapsed = Math.max(0, sceneElapsed - 4.4);

  const chaosTags = [
    'খাতার ম্যানুয়াল হিসাব',
    'পাবলিক IP খরচ ও রাউটার হ্যাং',
    'রিসেলার কমিশন গরমিল',
    'bKash TrxID হাতে চেক করার কষ্ট',
  ];

  if (!showDashboard) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-start sm:justify-center px-3 sm:px-6 pt-2 sm:pt-0 relative" style={{ perspective: 1400 }}>
        <motion.div
          animate={{ opacity: sceneElapsed > 2.4 ? 0.16 : 1, scale: sceneElapsed > 2.4 ? 0.9 : 1, rotateX: sceneElapsed > 2.4 ? 12 : 0 }}
          transition={{ duration: 0.55 }}
          className="flex flex-wrap justify-center gap-2 sm:gap-3 max-w-3xl mb-4 sm:mb-6"
        >
          {chaosTags.map((tag, i) => (
            <motion.div
              key={tag}
              initial={{ opacity: 0, y: 18, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: i * 0.14, ...SPRING_SNAPPY }}
              className="px-4 py-2 rounded-2xl border border-rose-500/40 bg-rose-950/45 text-rose-200 text-xs sm:text-sm font-semibold shadow-lg"
            >
              <span className={sceneElapsed > 1.5 ? 'line-through decoration-rose-400 decoration-2 opacity-75' : ''}>
                {tag}
              </span>
            </motion.div>
          ))}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.82, y: 24 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ delay: 1.55, duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          className="text-center space-y-3"
        >
          <div className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-500/20 border border-blue-400/40 text-blue-200 text-xs sm:text-sm font-bold shadow-[0_0_45px_rgba(59,130,246,0.35)]">
            <Zap className="w-4 h-4 text-cyan-300" /> সব সমস্যার আধুনিক ক্লাউড সমাধান
          </div>
          <h2 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-cyan-300 to-emerald-300">
              মুগ্ধ ISP ক্লাউড
            </span>
          </h2>
          <p className="text-sm sm:text-base text-slate-300">
            অ্যাডমিন প্যানেল • ৪-টিয়ার রিসেলার • স্টাফ রোল • কাস্টমার অ্যাপ • MFS মার্চেন্ট অ্যাপ
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center px-2 sm:px-6 relative" style={{ perspective: 1600 }}>
      <div className="w-full max-w-5xl relative flex items-center justify-center">
        {/* Main 3D Perspective Studio Command Frame */}
        <motion.div
          initial={{ opacity: 0, rotateX: 18, rotateY: -12, scale: 0.86, y: 34 }}
          animate={{ opacity: 1, rotateX: 4, rotateY: -3, scale: 1, y: 0 }}
          transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformStyle: 'preserve-3d' }}
          className="w-full max-w-4xl rounded-2xl sm:rounded-3xl border border-slate-700/80 bg-gradient-to-b from-slate-900/92 to-slate-950/92 backdrop-blur-2xl shadow-[0_40px_110px_-15px_rgba(37,99,235,0.45)] overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-slate-800 bg-slate-900/85">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80 shrink-0" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80 shrink-0" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80 shrink-0" />
              <span className="ml-1 sm:ml-2 text-xs font-semibold text-slate-300 truncate">Star Broadband — কমান্ড ড্যাশবোর্ড</span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] sm:text-[11px] font-semibold shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" /> লাইভ রিয়েল-টাইম সিঙ্ক
            </span>
          </div>

          <div className="p-3.5 sm:p-6 space-y-3 sm:space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-3 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-400">মাসিক বিল আদায়</p>
                <p className="text-lg sm:text-2xl lg:text-3xl font-extrabold text-white mt-1 truncate">
                  <RollingNumber target={1842500} prefix="৳ " elapsed={dashElapsed} />
                </p>
                <span className="inline-block mt-1 text-[11px] text-emerald-400 font-semibold">১০০% অটো ম্যাচিং</span>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-3 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-400">সক্রিয় গ্রাহক ও লাইভ</p>
                <p className="text-lg sm:text-2xl lg:text-3xl font-extrabold text-cyan-300 mt-1 truncate">
                  <RollingNumber target={4850} elapsed={dashElapsed} />
                </p>
                <span className="inline-block mt-1 text-[11px] text-cyan-300/90 font-semibold">অনলাইন + OLT সিঙ্কড</span>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-3 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-400">সার্ভার ও পোর্টাল আপটাইম</p>
                <p className="text-lg sm:text-2xl lg:text-3xl font-extrabold text-emerald-300 mt-1 truncate">
                  <RollingNumber target={99.98} decimals={2} suffix="%" elapsed={dashElapsed} />
                </p>
                <span className="inline-block mt-1 text-[11px] text-slate-400">মাল্টি-সার্ভার সাপোর্ট</span>
              </div>
            </div>

            {/* 5 Connected User Role Portals */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: 'ISP অ্যাডমিন', sub: 'ফুল কন্ট্রোল ও লেজার', color: 'border-blue-500/35 bg-blue-500/10 text-blue-200' },
                { label: '৪-টিয়ার রিসেলার', sub: 'কাস্টম রেট ও কমিশন', color: 'border-amber-500/35 bg-amber-500/10 text-amber-200' },
                { label: 'স্টাফ পারমিশন', sub: 'সেকশনভিত্তিক এক্সেস', color: 'border-purple-500/35 bg-purple-500/10 text-purple-200' },
                { label: 'কাস্টমার অ্যাপ', sub: 'বিল, টিকিট ও পাওয়ার', color: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200' },
                { label: 'মার্চেন্ট অ্যাপ', sub: 'অটো SMS বিল ম্যাচিং', color: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200' },
              ].map((p, idx) => (
                <motion.div
                  key={p.label}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.25 + idx * 0.1, ...SPRING_SNAPPY }}
                  className={`rounded-xl border px-3 py-2.5 ${p.color}`}
                >
                  <p className="text-xs font-bold">{p.label}</p>
                  <p className="text-[10px] opacity-80 mt-0.5">{p.sub}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.div>

        {/* Floating 3D Companion App Card */}
        <motion.div
          initial={{ opacity: 0, x: 55, y: 30, rotateY: 14 }}
          animate={{ opacity: 1, x: 0, y: [0, -7, 0], rotateY: 8 }}
          transition={{
            opacity: { delay: 0.45, duration: 0.6 },
            x: { delay: 0.45, ...SPRING_SNAPPY },
            y: { delay: 1, duration: 4, repeat: Infinity, ease: 'easeInOut' },
          }}
          className="hidden md:flex flex-col w-52 rounded-3xl border border-cyan-400/45 bg-slate-900/95 p-3.5 shadow-[0_25px_70px_rgba(34,211,238,0.28)] -ml-14 mt-20 z-20"
        >
          <div className="flex items-center justify-between text-[10px] text-cyan-300 font-semibold">
            <span>Customer App APK</span>
            <Smartphone className="w-3.5 h-3.5" />
          </div>
          <div className="mt-2.5 rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-600 p-3 text-white">
            <p className="text-[10px] opacity-90">সুপার স্পিড ৫০ Mbps</p>
            <p className="text-sm font-extrabold mt-0.5">স্ট্যাটাস: অনলাইন</p>
            <p className="text-[10px] mt-1 font-mono opacity-90">লেজার: -১৮.২ dBm</p>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] font-bold text-slate-200">
            <span>৳ ৮০০ মাসিক</span>
            <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300">১-ক্লিক পে</span>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 2: MikroTik (No Public IP), Private IP 7 OLTs, Remote Winbox & Hotspot
 * ========================================================================== */
export function SceneTwoNetwork({ sceneElapsed }: SceneProps) {
  const pulseTick = Math.floor(sceneElapsed * 1.4) % 2 === 0;
  const oltBrands = ['VSOL', 'BDCOM', 'C-Data', 'BTPON', 'Focuscom', 'ATOP', 'Huawei'];

  return (
    <div className="w-full h-full flex items-center justify-center px-6" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Left: 3D Network Topology Stack */}
        <motion.div
          initial={{ opacity: 0, x: -30, rotateY: 10 }}
          animate={{ opacity: 1, x: 0, rotateY: 3 }}
          transition={{ duration: 0.7 }}
          className="lg:col-span-7 rounded-3xl border border-slate-700/80 bg-slate-900/90 backdrop-blur-xl p-5 shadow-2xl space-y-4"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
              <Network className="w-4 h-4 text-cyan-400" /> CGNAT / প্রাইভেট নেটওয়ার্ক অটোমেশন
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold">
              পাবলিক IP বাধ্যতামূলক নয়
            </span>
          </div>

          {/* Interactive Flow */}
          <div className="grid grid-cols-3 gap-3 items-center py-2">
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.1, ...SPRING_SNAPPY }}
              className="rounded-2xl border border-cyan-500/40 bg-cyan-950/35 p-3.5 text-center space-y-1.5"
            >
              <Router className="w-6 h-6 text-cyan-300 mx-auto" />
              <p className="text-xs font-bold text-white">MikroTik v6 & v7</p>
              <p className="text-[10px] text-cyan-200/85">বিল্ট-ইন ক্লাউড VPN টানেল</p>
            </motion.div>

            <div className="flex flex-col items-center gap-1.5">
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <motion.div
                  animate={{ x: ['-100%', '140%'] }}
                  transition={{ duration: 1.15, repeat: Infinity, ease: 'linear' }}
                  className="w-1/2 h-full bg-gradient-to-r from-transparent via-cyan-400 to-emerald-400"
                />
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/40 text-blue-200 text-[10px] font-bold">
                Via Router • অটো সেটআপ
              </span>
            </div>

            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.25, ...SPRING_SNAPPY }}
              className="rounded-2xl border border-emerald-500/40 bg-emerald-950/35 p-3.5 text-center space-y-1.5"
            >
              <Radio className="w-6 h-6 text-emerald-300 mx-auto" />
              <p className="text-xs font-bold text-white">প্রাইভেট IP OLT</p>
              <p className="text-[10px] text-emerald-200/85">পোর্ট ফরওয়ার্ডিং ছাড়াই অটো সিঙ্ক</p>
            </motion.div>
          </div>

          {/* 5 Unique Tools Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { icon: Terminal, title: 'Remote Winbox', desc: 'ব্রাউজার থেকেই ম্যানেজ' },
              { icon: Smartphone, title: 'Client Router', desc: '৬-ডিজিট কোডে Wi-Fi এক্সেস' },
              { icon: Wifi, title: 'Hotspot ভাউচার', desc: 'টাইম/ডাটা কার্ড বিলিং' },
              { icon: Activity, title: 'Live গ্রাফ', desc: 'রিয়েল-টাইম আপ/ডাউন' },
              { icon: ShieldCheck, title: 'MAC ও 2nd Router', desc: 'অটো বাইন্ডিং ও ডিটেক্ট' },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5">
                <item.icon className="w-4 h-4 text-cyan-300 mb-1" />
                <p className="text-[11px] font-bold text-white">{item.title}</p>
                <p className="text-[10px] text-slate-400">{item.desc}</p>
              </div>
            ))}
          </div>

          {/* 7 Supported OLT Brands */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {oltBrands.map((brand, idx) => (
              <motion.span
                key={brand}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35 + idx * 0.06 }}
                className="px-2.5 py-1 rounded-lg bg-slate-800/90 border border-slate-700 text-[11px] font-bold text-slate-200"
              >
                {brand}
              </motion.span>
            ))}
          </div>
        </motion.div>

        {/* Right: Live ONU Optical Power & Instant Session Log */}
        <motion.div
          initial={{ opacity: 0, x: 30, rotateY: -10 }}
          animate={{ opacity: 1, x: 0, rotateY: -3 }}
          transition={{ duration: 0.7 }}
          className="lg:col-span-5 rounded-3xl border border-cyan-500/40 bg-slate-900/95 p-5 shadow-[0_24px_75px_rgba(6,182,212,0.22)] space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider">লাইভ ONU ও সেশন ইভেন্ট</span>
            <Activity className={`w-4 h-4 ${pulseTick ? 'text-emerald-400 scale-110' : 'text-cyan-400'} transition-transform`} />
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white font-mono">rahim_home</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                অনলাইন • ১.০ সেকেন্ডে
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-xl bg-slate-900 p-2">
                <p className="text-slate-400 text-[10px]">ONU লেজার Rx পাওয়ার</p>
                <p className="text-sm font-extrabold text-emerald-300 font-mono">-১৮.৪ dBm</p>
              </div>
              <div className="rounded-xl bg-slate-900 p-2">
                <p className="text-slate-400 text-[10px]">Cross-PON অটো-সিঙ্ক</p>
                <p className="text-sm font-extrabold text-cyan-300 font-mono">PON-2 · অটো-ম্যাচড</p>
              </div>
            </div>

            {/* 15-Day Optical Laser History Mini Bars */}
            <div className="pt-1 border-t border-slate-800/90 space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-300">১৫-দিনের লেজার হিস্ট্রি</span>
                <span className="text-emerald-400 font-semibold">Good • Fair • High Loss</span>
              </div>
              <div className="grid grid-cols-10 gap-1 items-end h-7">
                {[
                  { h: '65%', cls: 'bg-emerald-500' },
                  { h: '70%', cls: 'bg-emerald-500' },
                  { h: '68%', cls: 'bg-emerald-500' },
                  { h: '80%', cls: 'bg-amber-400' },
                  { h: '85%', cls: 'bg-amber-400' },
                  { h: '95%', cls: 'bg-rose-500' },
                  { h: '64%', cls: 'bg-emerald-500' },
                  { h: '62%', cls: 'bg-emerald-500' },
                  { h: '60%', cls: 'bg-emerald-500' },
                  { h: '58%', cls: 'bg-emerald-500' },
                ].map((b, i) => (
                  <div key={i} className="w-full h-full flex items-end">
                    <div style={{ height: b.h }} className={`w-full rounded-t ${b.cls}`} />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-amber-500/35 bg-amber-950/25 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between font-bold text-amber-200">
              <span>করিম ফাইবার জোন • ডাইং গ্যাস্প</span>
              <span className="font-mono text-amber-300">-২৮.৯ dBm</span>
            </div>
            <p className="text-[11px] text-amber-200/80">
              গ্রাহকের বিদ্যুৎ বা ফাইবার লস হলেই তাৎক্ষণিক অ্যালার্ট
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 3: FTTH GIS Fiber Map, Bulk Renew & Auto-Cutoff Engine
 * ========================================================================== */
export function SceneThreeFtthCutoff({ sceneElapsed }: SceneProps) {
  const cutoffTriggered = sceneElapsed >= 6.8;

  return (
    <div className="w-full h-full flex items-center justify-center px-6" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Left: Interactive 3D FTTH GIS Map */}
        <motion.div
          initial={{ opacity: 0, rotateX: 12, y: 18 }}
          animate={{ opacity: 1, rotateX: 3, y: 0 }}
          transition={{ duration: 0.7 }}
          className="lg:col-span-7 rounded-3xl border border-slate-700/80 bg-slate-900/90 p-5 shadow-2xl relative overflow-hidden"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-white flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-400" /> FTTH GIS ফাইবার ম্যাপ ও নেটওয়ার্ক রুট
            </span>
            <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
              TJ বক্স • স্প্লিটার • ১:৮ পোর্ট
            </span>
          </div>

          <div className="relative h-56 rounded-2xl border border-slate-800 bg-[#050A14] overflow-hidden p-4">
            <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(30,41,59,0.45)_1px,transparent_1px),linear-gradient(to_bottom,rgba(30,41,59,0.45)_1px,transparent_1px)] bg-[size:30px_30px]" />

            <svg viewBox="0 0 400 180" className="w-full h-full relative z-10">
              <motion.path
                d="M 42 90 L 145 55 L 265 110 L 352 48"
                fill="none"
                stroke="#22d3ee"
                strokeWidth="3"
                strokeDasharray="6 6"
                animate={{ strokeDashoffset: [0, -24] }}
                transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
              />
              <motion.path
                d="M 145 55 L 245 36 L 352 135"
                fill="none"
                stroke="#34d399"
                strokeWidth="2.5"
                strokeDasharray="5 5"
                animate={{ strokeDashoffset: [0, -20] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }}
              />
              <circle cx="42" cy="90" r="11" fill="#2563eb" stroke="#93c5fd" strokeWidth="2.5" />
              <circle cx="145" cy="55" r="9" fill="#0d9488" stroke="#5eead4" strokeWidth="2" />
              <circle cx="265" cy="110" r="8" fill="#0891b2" stroke="#67e8f9" strokeWidth="2" />
              <circle cx="352" cy="48" r="7" fill="#10b981" stroke="#a7f3d0" strokeWidth="2" />
              <circle cx="352" cy="135" r="7" fill={cutoffTriggered ? '#f43f5e' : '#f59e0b'} stroke="#fef08a" strokeWidth="2" />
            </svg>

            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-blue-500/40 text-[10px] font-bold text-blue-200">
              OLT-01 হাব
            </div>
            <div className="absolute bottom-3 left-28 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-teal-500/40 text-[10px] font-bold text-teal-200">
              TJ-২৪ • খালি পোর্ট: ৩টি
            </div>
            <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-emerald-500/40 text-[10px] font-bold text-emerald-200">
              ফাইবার লেন্থ: ৩৪০ মি.
            </div>
          </div>
        </motion.div>

        {/* Right: Auto-Cutoff + Bulk Renew + Credit Ledger */}
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.7 }}
          className="lg:col-span-5 rounded-3xl border border-slate-700/80 bg-slate-900/95 p-5 shadow-2xl space-y-3 relative"
        >
          <AnimatedCursor x={cutoffTriggered ? 215 : 130} y={cutoffTriggered ? 132 : 48} clicking={sceneElapsed > 6.5 && sceneElapsed < 7.5} />

          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-400" /> অটো-কাটঅফ ও বাল্ক বিলিং
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/35">
              ০% মিসিং বিল
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-100">১. প্রি-এক্সপায়ারি অ্যালার্ট</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-[11px] text-slate-400">মেয়াদ শেষের ৩ দিন ও ১ দিন আগে অটো SMS + WhatsApp</p>
          </div>

          <div
            className={`rounded-2xl border p-3 transition-colors duration-300 text-xs ${
              cutoffTriggered ? 'border-rose-500/50 bg-rose-950/35' : 'border-emerald-500/40 bg-emerald-950/25'
            }`}
          >
            <div className="flex items-center justify-between font-bold">
              <span className="text-white">২. মেয়াদ শেষে অটো ডিসকানেক্ট</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] ${
                  cutoffTriggered ? 'bg-rose-500/25 text-rose-200' : 'bg-emerald-500/25 text-emerald-200'
                }`}
              >
                {cutoffTriggered ? 'অটো কাটঅফ সম্পন্ন' : 'এক্টিভ'}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">
              পেমেন্ট হলেই ১ সেকেন্ডে অটো চালু + ১-ক্লিক বাল্ক রিনিউ ও বকেয়া লেজার
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
              <p className="font-bold text-cyan-300">১-ক্লিক বাল্ক রিনিউ</p>
              <p className="text-slate-400 text-[10px]">একসাথে শত শত গ্রাহক রিনিউ</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
              <p className="font-bold text-amber-300">বকেয়া ও ক্রেডিট লেজার</p>
              <p className="text-slate-400 text-[10px]">প্রতি টাকার নিখুঁত হিসাব</p>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 4: 4-Tier Reseller Cascade + Granular SaaS/Staff RBAC Permissions
 * ========================================================================== */
export function SceneFourResellerTeam({ sceneElapsed }: SceneProps) {
  const tiers = [
    { role: 'ISP অ্যাডমিন / ওনার', price: 'মূল রেট: ৳ ৫০০', profit: '+৳ ১৫০ নেট লাভ', color: 'border-blue-500/45 bg-blue-950/35 text-blue-200' },
    { role: 'মাস্টার রিসেলার (Tier 1)', price: 'বাই রেট: ৳ ৬৫০', profit: '+৳ ১২০ কমিশন', color: 'border-cyan-500/45 bg-cyan-950/35 text-cyan-200' },
    { role: 'সাব-রিসেলার (Tier 2)', price: 'বাই রেট: ৳ ৭৭০', profit: '+৳ ১৩০ কমিশন', color: 'border-emerald-500/45 bg-emerald-950/35 text-emerald-200' },
    { role: 'ডিলার / এরিয়া এজেন্ট (Tier 3–4)', price: 'বাই রেট: ৳ ৯০০', profit: '+৳ ১০০ মার্জিন', color: 'border-amber-500/45 bg-amber-950/35 text-amber-200' },
  ];

  const activeIndex = Math.min(3, Math.floor(sceneElapsed / 2.2));

  return (
    <div className="w-full h-full flex items-center justify-center px-6" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left: 4-Tier Commission Waterfall */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-amber-400" /> ৪-টিয়ার অটো কমিশন ক্যাসকেড (৳১,০০০ রিচার্জে)
            </span>
          </div>
          {tiers.map((tier, idx) => {
            const isHighlighted = idx <= activeIndex;
            return (
              <motion.div
                key={tier.role}
                initial={{ opacity: 0, x: -24 }}
                animate={{ opacity: 1, x: idx * 14, scale: idx === activeIndex ? 1.02 : 1 }}
                transition={{ delay: idx * 0.14, ...SPRING_SNAPPY }}
                className={`rounded-2xl border p-3.5 backdrop-blur-md transition-all ${tier.color} ${
                  isHighlighted ? 'ring-1 ring-white/25 shadow-lg' : 'opacity-70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-xl bg-white/10 flex items-center justify-center font-bold text-xs">
                      {idx + 1}
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-white">{tier.role}</p>
                      <p className="text-[11px] opacity-85">{tier.price}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/75 border border-white/15 text-xs font-extrabold text-emerald-300">
                    <Wallet className="w-3.5 h-3.5" />
                    {tier.profit}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Right: Hierarchy Privacy & Granular Team Permission Manager */}
        <motion.div
          initial={{ opacity: 0, x: 24, rotateY: -8 }}
          animate={{ opacity: 1, x: 0, rotateY: 0 }}
          transition={{ duration: 0.7 }}
          className="lg:col-span-5 rounded-3xl border border-slate-700/80 bg-slate-900/95 p-5 shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-cyan-400" /> প্রাইভেসি ও টিম পারমিশন
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
              ১০০% আইসোলেটেড
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2 text-xs">
            <p className="font-bold text-cyan-300">হায়ারার্কি ডাটা প্রাইভেসি</p>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              উপরের রিসেলার তার নিচের ডিলারের হিসাব দেখবেন, কিন্তু এক রিসেলার কখনোই অন্য রিসেলারের গ্রাহক, এরিয়া বা লাভের হিসাব দেখতে পারবেন না।
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-white">
              <span className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5 text-amber-300" /> সেকশন-ভিত্তিক স্টাফ রোল</span>
              <span className="text-[10px] text-slate-400">১-ক্লিকে টগল</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              {['NOC ও রাউটার', 'বিলিং ও লেজার', 'সাপোর্ট টিম', 'রিড-অনলি অডিটর'].map((perm) => (
                <div key={perm} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{perm}</span>
                </div>
              ))}
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 5: bKash Official IPN Webhook, Merchant App SMS & Walled-Garden Pay
 * ========================================================================== */
export function SceneFivePayments({ sceneElapsed }: SceneProps) {
  const matched = sceneElapsed >= 3.2;
  const walledActive = sceneElapsed >= 6.8;

  return (
    <div className="w-full h-full flex items-center justify-center px-6" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Left: Merchant MFS App Phone */}
        <motion.div
          initial={{ opacity: 0, y: 24, rotateY: 12 }}
          animate={{ opacity: 1, y: 0, rotateY: 4 }}
          transition={{ duration: 0.7 }}
          className="md:col-span-5 flex justify-center"
        >
          <div className="w-72 rounded-[2.2rem] border-4 border-slate-700 bg-slate-950 p-4 shadow-[0_30px_90px_rgba(236,72,153,0.28)] space-y-3">
            <div className="w-16 h-1.5 rounded-full bg-slate-800 mx-auto" />
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-bold text-pink-300">Mugdho Merchant App</span>
              <span className="text-emerald-400 font-semibold">Auto Sync</span>
            </div>

            <div className="rounded-2xl border border-pink-500/40 bg-pink-950/35 p-3 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-pink-300">bKash / Nagad / Rocket SMS</span>
                <BellRing className="w-3.5 h-3.5 text-pink-300 animate-bounce" />
              </div>
              <p className="text-xs text-white font-semibold">৳ ১,০০০ পেমেন্ট এসেছে</p>
              <p className="text-[11px] font-mono text-pink-200/90">TrxID: BKH9X82M1 · Ref: rahim_home</p>
            </div>

            <div
              className={`rounded-2xl border p-3 transition-all duration-300 ${
                matched ? 'border-emerald-500/50 bg-emerald-950/40' : 'border-slate-800 bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <CheckCircle2 className={`w-4 h-4 ${matched ? 'text-emerald-400' : 'text-slate-500'}`} />
                {matched ? 'অটো রিকানেক্ট ও ইনভয়েস পেইড!' : 'TrxID ম্যাচিং চলছে...'}
              </div>
              <p className="text-[11px] text-slate-300 mt-1">
                গ্রাহকের মেয়াদ +৩০ দিন ও রাউটার ১ সেকেন্ডে চালু
              </p>
            </div>
          </div>
        </motion.div>

        {/* Right: Official Webhook + Walled-Garden Self-Pay */}
        <div className="md:col-span-7 space-y-3">
          <div className="rounded-3xl border border-slate-700/80 bg-slate-900/90 p-4 sm:p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-cyan-400" /> ডুয়াল পেমেন্ট ইঞ্জিন: PGW ও ফ্রি SMS App
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 text-[10px] font-bold">
                কোনো ম্যানুয়াল ঝামেলা নেই
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs font-bold">
              <div className="rounded-xl bg-pink-500/15 border border-pink-500/35 text-pink-200 py-2">bKash IPN & Paybill</div>
              <div className="rounded-xl bg-orange-500/15 border border-orange-500/35 text-orange-200 py-2">Nagad</div>
              <div className="rounded-xl bg-purple-500/15 border border-purple-500/35 text-purple-200 py-2">Rocket / Upay</div>
              <div className="rounded-xl bg-blue-500/15 border border-blue-500/35 text-blue-200 py-2">SSLCommerz / SurjoPay</div>
            </div>
          </div>

          {/* Walled Garden Highlight */}
          <motion.div
            animate={{ scale: walledActive ? 1.02 : 1, borderColor: walledActive ? 'rgba(34,211,238,0.55)' : 'rgba(51,65,85,0.8)' }}
            className="rounded-3xl border bg-gradient-to-br from-slate-900/95 to-cyan-950/35 p-4 sm:p-5 shadow-2xl space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs sm:text-sm font-bold text-cyan-200 flex items-center gap-2">
                <Globe className="w-4 h-4 text-cyan-300" /> Walled-Garden এক্সপায়ার্ড সেলফ-পে পোর্টাল
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                ১-ক্লিক পে
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              লাইনের মেয়াদ শেষ হয়ে ইন্টারনেট বন্ধ থাকলেও গ্রাহক ব্রাউজার খুললেই অটো বিল-পে পেজে চলে যাবেন — নিজের বিকাশ/নগদ দিয়ে বিল দিলেই **১ সেকেন্ডে সংযোগ অটো চালু**! সাপোর্টে ফোন করার দরকারই হবে না।
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 6: WhatsApp NOC, 1-Click Outage Broadcast, Support & BTRC Report
 * ========================================================================== */
export function SceneSixNocCompliance({ sceneElapsed }: SceneProps) {
  const showOutage = sceneElapsed >= 3.5;

  return (
    <div className="w-full h-full flex items-center justify-center px-6" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Left: WhatsApp NOC + Outage Broadcast */}
        <motion.div
          initial={{ opacity: 0, x: -24, rotateY: 6 }}
          animate={{ opacity: 1, x: 0, rotateY: 0 }}
          className="lg:col-span-6 rounded-3xl border border-emerald-500/35 bg-slate-900/95 p-5 shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
              <MessageSquare className="w-4 h-4" /> অটো WhatsApp NOC ও এরিয়া আউটেজ অ্যালার্ট
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 font-bold">
              নিজের নম্বর থেকেই
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-rose-300">● NOC অ্যালার্ট: Core-Router-02</span>
              <span className="text-[10px] text-slate-400">তাৎক্ষণিক</span>
            </div>
            <p className="text-slate-300 text-[11px]">
              রাউটার বা OLT ডাউন হওয়া মাত্র ও রিকভার হলেই অ্যাডমিন WhatsApp গ্রুপে অটো মেসেজ!
            </p>
          </div>

          <motion.div
            animate={{ opacity: showOutage ? 1 : 0.45, y: showOutage ? 0 : 8 }}
            className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs space-y-1"
          >
            <div className="flex items-center justify-between font-bold text-amber-200">
              <span>১-ক্লিক এরিয়া আউটেজ ব্রডকাস্ট</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-[10px]">৩৪০ গ্রাহককে পাঠানো হয়েছে</span>
            </div>
            <p className="text-[11px] text-amber-100/80">
              ফাইবার কাটা বা মেইনটেন্যান্সের সময় পুরো সাব-এরিয়ার সব গ্রাহককে একসাথে SMS/WhatsApp নোটিশ।
            </p>
          </motion.div>
        </motion.div>

        {/* Right: BTRC 15-Column Excel, Ticket & Import */}
        <motion.div
          initial={{ opacity: 0, x: 24, rotateY: -6 }}
          animate={{ opacity: 1, x: 0, rotateY: 0 }}
          className="lg:col-span-6 rounded-3xl border border-blue-500/35 bg-slate-900/95 p-5 shadow-2xl space-y-3"
        >
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/25 p-4 flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <FileSpreadsheet className="w-4 h-4" /> ১-ক্লিক BTRC Monthly Return
              </span>
              <p className="text-sm font-extrabold text-white">১৫-কলাম BTRC Excel অটো জেনারেট</p>
              <p className="text-[11px] text-slate-300">এক ক্লিকেই ফরম্যাট করা Excel ডাউনলোড — ঘণ্টার পর ঘণ্টা টাইপ নয়</p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-emerald-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-blue-300 flex items-center gap-1.5">
                <Activity className="w-4 h-4" /> হাই-ট্রাফিক ইউজার র‍্যাংকিং (মাসিক)
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-200 font-bold">
                DL + UL · Last Month %
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-xl bg-slate-900/90 px-2.5 py-2 border border-slate-800">
                <p className="text-[10px] text-slate-400">#১ shahin_net</p>
                <p className="font-mono font-bold text-white">১.৪২ TB</p>
              </div>
              <div className="rounded-xl bg-slate-900/90 px-2.5 py-2 border border-slate-800">
                <p className="text-[10px] text-slate-400">#২ karim_bd</p>
                <p className="font-mono font-bold text-cyan-300">৯৮০ GB</p>
              </div>
              <div className="rounded-xl bg-slate-900/90 px-2.5 py-2 border border-slate-800">
                <p className="text-[10px] text-slate-400">১-ক্লিক অ্যাকশন</p>
                <p className="font-bold text-emerald-300">Live · SMS</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3.5 space-y-1">
              <TicketCheck className="w-4 h-4 text-cyan-300" />
              <p className="font-bold text-white">সাপোর্ট টিকিট সিস্টেম</p>
              <p className="text-[11px] text-slate-400">গ্রাহক অ্যাপ থেকে টিকিট ও টেকনিশিয়ান ট্র্যাকিং</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3.5 space-y-1">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <p className="font-bold text-white">Excel বাল্ক ইমপোর্ট</p>
              <p className="text-[11px] text-slate-400">৫ মিনিটেই সব গ্রাহক ডেটা মাইগ্রেশন</p>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 7: WHY LEAVE OTHERS & CHOOSE MUGDHO (Direct Competitive Breakdown)
 * ========================================================================== */
export function SceneSevenWhySwitch({ sceneElapsed }: SceneProps) {
  const rows = [
    {
      bad: 'প্রতি রাউটার ও OLT-তে পাবলিক IP খরচ + ম্যানুয়াল পোর্ট ফরওয়ার্ডিং',
      good: 'পাবলিক IP ও পোর্ট ফরওয়ার্ডিং ছাড়াই প্রাইভেট IP OLT (Via Router) + ১৫-দিন লেজার হিস্ট্রি',
    },
    {
      bad: 'গ্রাহকের Wi-Fi রাউটার চেক করতে বাসায় টেকনিশিয়ান পাঠাতে হয়',
      good: 'অফিস থেকেই কাস্টমার অ্যাপের ৬-ডিজিট কোডে রিমোট রাউটার এক্সেস',
    },
    {
      bad: '৫–১৫ মিনিট পরপর ধীরগতির পোলিং, হাই-ট্রাফিক ইউজার ধরা যায় না',
      good: '১ সেকেন্ডে লাইভ স্ট্যাটাস ও মাসিক হাই-ট্রাফিক র‍্যাংকিং (SMS/Cutoff)',
    },
    {
      bad: 'হাতে bKash TrxID চেক অথবা ব্যয়বহুল আলাদা থার্ড-পার্টি গেটওয়ে',
      good: 'Official bKash Webhook + ফ্রি MFS SMS App (bKash/Nagad/Rocket)',
    },
    {
      bad: 'লাইন বন্ধ হলে গ্রাহক ফোন করে বিরক্ত করে',
      good: 'Walled-Garden Self-Pay — নেট ছাড়াই বিল দিয়ে ১ সেকেন্ডে চালু',
    },
    {
      bad: 'রিসেলারের হাতে হিসাব ও ডেটা মিক্সিং ঝামেলা',
      good: '৪-টিয়ার অটো কমিশন ক্যাসকেড + ১০০% হায়ারার্কি প্রাইভেসি',
    },
    {
      bad: 'GIS ম্যাপ, WhatsApp NOC ও BTRC রিপোর্টের জন্য আলাদা খরচ',
      good: 'FTTH GIS + WhatsApp NOC + BTRC Excel + ৩টি অ্যান্ড্রয়েড অ্যাপ সব একসাথে',
    },
  ];

  const highlightCount = Math.min(rows.length, Math.floor(sceneElapsed / 1.45) + 1);

  return (
    <div className="w-full h-full flex items-center justify-center px-4 sm:px-6" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl space-y-3">
        <div className="grid grid-cols-12 gap-3 px-2 text-xs sm:text-sm font-extrabold">
          <div className="col-span-5 flex items-center gap-2 text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" /> সাধারণ / পুরোনো সফটওয়্যার
          </div>
          <div className="col-span-2 text-center text-slate-500">VS</div>
          <div className="col-span-5 flex items-center gap-2 text-cyan-300">
            <Zap className="w-4 h-4 shrink-0" /> মুগ্ধ ISP ক্লাউড
          </div>
        </div>

        <div className="space-y-2">
          {rows.map((r, idx) => {
            const visible = idx < highlightCount;
            return (
              <motion.div
                key={r.good}
                initial={{ opacity: 0, y: 12, rotateX: 8 }}
                animate={{ opacity: visible ? 1 : 0.25, y: 0, rotateX: 0 }}
                transition={{ delay: idx * 0.08, duration: 0.35 }}
                className="grid grid-cols-12 gap-2.5 items-stretch text-[11px] sm:text-xs"
              >
                <div className="col-span-5 rounded-xl border border-rose-500/30 bg-rose-950/35 px-3 py-2 flex items-center gap-2 text-rose-100/90">
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="leading-snug">{r.bad}</span>
                </div>

                <div className="col-span-1 hidden sm:flex items-center justify-center text-cyan-400">
                  <ArrowRight className="w-4 h-4" />
                </div>

                <div
                  className={`col-span-7 sm:col-span-6 rounded-xl border px-3 py-2 flex items-center gap-2 font-semibold transition-all ${
                    visible
                      ? 'border-emerald-400/50 bg-gradient-to-r from-cyan-950/60 to-emerald-950/50 text-white shadow-[0_0_25px_rgba(16,185,129,0.16)]'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="leading-snug">{r.good}</span>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 8: Complete Feature Matrix Summary & Final CTA Launch Card
 * ========================================================================== */
export function SceneEightLaunchCta({ sceneElapsed }: SceneProps) {
  const pulse = sceneElapsed > 1.5;

  const pillars = [
    'MikroTik v6/v7, VPN ও 2nd Router',
    '৬-ডিজিট রিমোট কাস্টমার রাউটার',
    '৭টি প্রাইভেট IP OLT (Via Router) + ১৫-দিন লেজার',
    'FTTH GIS ফাইবার ম্যাপ',
    '৪-টিয়ার রিসেলার ক্যাসকেড',
    'bKash IPN + MFS SMS App',
    'Walled-Garden এক্সপায়ার্ড পে',
    'WhatsApp NOC ও BTRC রিপোর্ট',
  ];

  return (
    <div className="w-full h-full flex items-center justify-center px-6" style={{ perspective: 1600 }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.9, rotateX: 10 }}
        animate={{ opacity: 1, scale: 1, rotateX: 0 }}
        transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-4xl rounded-3xl border border-cyan-400/45 bg-gradient-to-br from-slate-900/95 via-slate-900/92 to-blue-950/75 p-6 sm:p-8 text-center shadow-[0_40px_120px_rgba(37,99,235,0.45)] space-y-5 relative overflow-hidden"
      >
        <div className="flex flex-col items-center gap-3">
          <img
            src="/logos/mugdho-logo-transparent-white.svg"
            alt="Mugdho ISP Automation Cloud"
            className="h-10 sm:h-12 object-contain"
          />
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 text-xs font-bold">
            <Sparkles className="w-4 h-4" /> পুরোনো সফটওয়্যার থেকে ৫ মিনিটেই Excel দিয়ে ডেটা মাইগ্রেশন
          </div>
        </div>

        <h2 className="text-2xl sm:text-4xl font-extrabold text-white leading-tight">
          একটি সফটওয়্যারেই আপনার{' '}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-blue-300 to-emerald-300">
            সম্পূর্ণ ISP ব্যবসা অটোমেটেড
          </span>
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-left">
          {pillars.map((item, i) => (
            <motion.div
              key={item}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + i * 0.06 }}
              className="rounded-xl border border-slate-700/80 bg-slate-950/75 px-3 py-2 flex items-center gap-2 text-[11px] font-semibold text-slate-100"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>{item}</span>
            </motion.div>
          ))}
        </div>

        <motion.div
          animate={{ scale: pulse ? [1, 1.03, 1] : 1 }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3"
        >
          <a
            href="/login"
            className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 via-cyan-500 to-emerald-500 text-white font-extrabold text-sm sm:text-base shadow-[0_18px_45px_rgba(34,211,238,0.38)] hover:brightness-110 transition-all"
          >
            <Zap className="w-5 h-5" />
            আজই ১ মাসের ফ্রি ট্রায়াল ও ডেমো শুরু করুন
          </a>
          <span className="text-xs font-semibold text-slate-300">
            ডেডিকেটেড অনবোর্ডিং ও ২৪/৭ মাইগ্রেশন সাপোর্ট
          </span>
        </motion.div>
      </motion.div>
    </div>
  );
}
