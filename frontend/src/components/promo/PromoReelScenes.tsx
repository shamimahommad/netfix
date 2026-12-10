import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  BellRing,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  Globe,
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
  Users,
  Wallet,
  Wifi,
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
      transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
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
 * SCENE 1: Kinetic Hook (Chaos -> Clarity) + 3D Perspective Studio Showcase
 * ========================================================================== */
export function SceneOnePlatform({ sceneElapsed }: SceneProps) {
  const showDashboard = sceneElapsed >= 5.5;
  const dashElapsed = Math.max(0, sceneElapsed - 5.5);

  const chaosTags = ['খাতার ম্যানুয়াল হিসাব', 'মিসড বিল কালেকশন', 'রিসেলার গরমিল', 'রাউটার হ্যাং ঝামেলা'];

  if (!showDashboard) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center px-6 relative">
        {/* Chaos tags being struck through & dismissed */}
        <motion.div
          animate={{ opacity: sceneElapsed > 2.8 ? 0.15 : 1, scale: sceneElapsed > 2.8 ? 0.9 : 1 }}
          transition={{ duration: 0.5 }}
          className="flex flex-wrap justify-center gap-3 max-w-3xl mb-6"
        >
          {chaosTags.map((tag, i) => (
            <motion.div
              key={tag}
              initial={{ opacity: 0, y: 18, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: i * 0.15, ...SPRING_SNAPPY }}
              className="relative px-4 py-2 rounded-2xl border border-rose-500/35 bg-rose-950/35 text-rose-200 text-xs sm:text-sm font-semibold"
            >
              <span className={sceneElapsed > 1.8 ? 'line-through decoration-rose-400 decoration-2 opacity-75' : ''}>
                {tag}
              </span>
            </motion.div>
          ))}
        </motion.div>

        {/* Kinetic Brand Slam */}
        <motion.div
          initial={{ opacity: 0, scale: 0.8, y: 24 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ delay: 1.9, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className="text-center space-y-3"
        >
          <div className="inline-flex items-center gap-2.5 px-5 py-2 rounded-full bg-blue-500/15 border border-blue-400/40 text-blue-200 text-xs sm:text-sm font-bold shadow-[0_0_40px_rgba(59,130,246,0.35)]">
            <Zap className="w-4 h-4 text-cyan-300" /> সমাধান একটাই
          </div>
          <h2 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-cyan-300 to-emerald-300">
              মুগ্ধ ISP ক্লাউড
            </span>
          </h2>
          <p className="text-sm sm:text-base text-slate-300">
            বিলিং • রাউটার • OLT • রিসেলার • মোবাইল অ্যাপ — সব একসাথে অটোমেটেড
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center px-6 relative" style={{ perspective: 1500 }}>
      <div className="w-full max-w-5xl relative flex items-center justify-center">
        {/* Main 3D Tilted SaaS MacBook Frame */}
        <motion.div
          initial={{ opacity: 0, rotateX: 16, rotateY: -10, scale: 0.88, y: 30 }}
          animate={{ opacity: 1, rotateX: 3, rotateY: -2, scale: 1, y: 0 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-4xl rounded-3xl border border-slate-700/70 bg-gradient-to-b from-slate-900/95 to-slate-950/95 backdrop-blur-2xl shadow-[0_40px_110px_-15px_rgba(37,99,235,0.45)] overflow-hidden"
        >
          {/* Window Bar */}
          <div className="px-5 py-3 border-b border-slate-800/80 flex items-center justify-between bg-slate-950/80">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
              <span className="ml-3 text-xs font-bold text-slate-200">Star Broadband — লাইভ অপারেশন</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              সিস্টেম সিঙ্কড
            </div>
          </div>

          {/* Dashboard Inner Hero + SVG Area Sparkline */}
          <div className="p-5 grid grid-cols-12 gap-4">
            <div className="col-span-12 sm:col-span-8 space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-blue-500/10 border border-blue-400/25 p-3">
                  <p className="text-[10px] text-slate-400">মাসিক কালেকশন</p>
                  <p className="text-lg sm:text-xl font-extrabold text-white mt-0.5">
                    <RollingNumber target={1245000} prefix="৳" elapsed={dashElapsed} />
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 p-3">
                  <p className="text-[10px] text-slate-400">সক্রিয় গ্রাহক</p>
                  <p className="text-lg sm:text-xl font-extrabold text-emerald-300 mt-0.5">
                    <RollingNumber target={2450} suffix="+" elapsed={dashElapsed} />
                  </p>
                </div>
                <div className="rounded-2xl bg-cyan-500/10 border border-cyan-400/25 p-3">
                  <p className="text-[10px] text-slate-400">অটো পেমেন্ট</p>
                  <p className="text-lg sm:text-xl font-extrabold text-cyan-300 mt-0.5">
                    <RollingNumber target={98.4} decimals={1} suffix="%" elapsed={dashElapsed} />
                  </p>
                </div>
              </div>

              {/* Animated Growth Curve Chart */}
              <div className="rounded-2xl bg-slate-950/75 border border-slate-800/80 p-3.5 h-36 relative overflow-hidden">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                  <span>রিয়েল-টাইম রেভিনিউ ও অ্যাক্টিভ সেশন গ্রোথ</span>
                  <span className="text-emerald-300 font-semibold">+৩৪% এই মাসে</span>
                </div>
                <svg viewBox="0 0 500 100" className="w-full h-24">
                  <defs>
                    <linearGradient id="promoChartFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <motion.path
                    d="M 0 85 Q 80 78 140 55 T 280 42 T 400 24 T 500 10"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 1.8, ease: 'easeOut' }}
                  />
                  <motion.path
                    d="M 0 85 Q 80 78 140 55 T 280 42 T 400 24 T 500 10 L 500 100 L 0 100 Z"
                    fill="url(#promoChartFill)"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.4, duration: 1 }}
                  />
                </svg>
              </div>
            </div>

            {/* Right: Synchronized 3 Companion Pills */}
            <div className="col-span-12 sm:col-span-4 flex flex-col justify-between gap-2.5">
              {[
                { label: '৪-টিয়ার রিসেলার প্যানেল', icon: Users, badge: 'অটো কমিশন' },
                { label: 'কাস্টমার সেলফ-কেয়ার', icon: Wifi, badge: '১-ক্লিক পে' },
                { label: 'Merchant মোবাইল অ্যাপ', icon: Smartphone, badge: 'MFS অটো সিঙ্ক' },
              ].map((item, idx) => {
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.label}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.35 + idx * 0.16, ...SPRING_SNAPPY }}
                    className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3 flex items-center gap-3"
                  >
                    <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-400/30 flex items-center justify-center text-blue-300 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{item.label}</p>
                      <p className="text-[10px] text-emerald-300 font-semibold">{item.badge}</p>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 2: SSTP VPN Beam + MikroTik ROS v6/v7 + 7 OLT Radar & Laser Gauge
 * ========================================================================== */
export function SceneTwoNetwork({ sceneElapsed }: SceneProps) {
  const oltEngines = ['VSOL', 'BDCOM', 'BDCOM Web', 'C-Data', 'BTPON', 'Focuscom', 'ATOP'];
  const activeVendorIdx = Math.floor(sceneElapsed * 1.4) % oltEngines.length;
  const isOnline = sceneElapsed < 5 || Math.floor(sceneElapsed / 3.5) % 2 === 0;

  return (
    <div className="w-full h-full flex items-center justify-center px-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left: Volumetric SSTP Tunnel + Live 1s Subscriber Pulse */}
        <motion.div
          initial={{ opacity: 0, x: -30, rotateY: 8 }}
          animate={{ opacity: 1, x: 0, rotateY: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-7 rounded-3xl border border-slate-700/70 bg-slate-900/85 backdrop-blur-xl p-5 space-y-4 shadow-[0_25px_80px_-20px_rgba(6,182,212,0.28)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-cyan-300 flex items-center gap-2">
              <Lock className="w-4 h-4" /> বিল্ট-ইন SSTP VPN • CGNAT বাইপাস
            </span>
            <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-bold">
              পাবলিক IP ছাড়াই কানেক্ট
            </span>
          </div>

          {/* Animated Optical / VPN Bridge */}
          <div className="rounded-2xl bg-slate-950/85 border border-slate-800 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-32 rounded-2xl bg-gradient-to-b from-blue-500/20 to-blue-950/40 border border-blue-400/40 p-3 text-center">
                <Globe className="w-6 h-6 text-blue-300 mx-auto" />
                <p className="text-xs font-bold text-white mt-1.5">মুগ্ধ ক্লাউড</p>
                <p className="text-[10px] text-cyan-300">VPN হাব</p>
              </div>

              <div className="flex-1 relative h-10 flex items-center px-1">
                <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden relative">
                  <motion.div
                    animate={{ x: ['-100%', '220%'] }}
                    transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
                    className="w-1/2 h-full bg-gradient-to-r from-transparent via-cyan-300 to-blue-400"
                  />
                </div>
                <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-900 border border-cyan-500/40 text-[10px] font-bold text-cyan-200 whitespace-nowrap">
                  এনক্রিপ্টেড টানেল
                </span>
              </div>

              <div className="w-36 rounded-2xl bg-gradient-to-b from-emerald-500/20 to-emerald-950/40 border border-emerald-400/40 p-3 text-center">
                <Router className="w-6 h-6 text-emerald-300 mx-auto" />
                <p className="text-xs font-bold text-white mt-1.5">MikroTik POP-০১</p>
                <p className="text-[10px] text-emerald-300 font-semibold">ROS v6 &amp; v7</p>
              </div>
            </div>

            {/* 1-Second Live Session Card */}
            <div className="mt-4 rounded-xl bg-slate-900/90 border border-slate-800 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative flex h-3.5 w-3.5">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      isOnline ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span className={`relative inline-flex rounded-full h-3.5 w-3.5 ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-white">
                    গ্রাহক: <span className="font-mono text-cyan-300">rahim_home</span>
                  </p>
                  <p className="text-[11px] text-slate-400">১ সেকেন্ডেই রিয়েল-টাইম অনলাইন-অফলাইন ও ট্রাফিক সিঙ্ক</p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-bold">
                ১ সে. লাইভ
              </span>
            </div>
          </div>

          {/* Highlighted 7 OLT Vendor Chips */}
          <div className="flex flex-wrap gap-2">
            {oltEngines.map((v, i) => {
              const active = i === activeVendorIdx;
              return (
                <motion.span
                  key={v}
                  animate={{ scale: active ? 1.07 : 1 }}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_18px_rgba(34,211,238,0.28)]'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300'
                  }`}
                >
                  {v}
                </motion.span>
              );
            })}
          </div>
        </motion.div>

        {/* Right: Circular Radial Optical Power Meter (-18.4 dBm) */}
        <motion.div
          initial={{ opacity: 0, x: 30, scale: 0.94 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          transition={{ delay: 0.2, duration: 0.7 }}
          className="lg:col-span-5 rounded-3xl border border-slate-700/70 bg-slate-900/90 backdrop-blur-xl p-6 flex flex-col items-center justify-center text-center space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
            <Radio className="w-4 h-4 animate-pulse" /> লাইভ ONU অপটিক্যাল লেজার পাওয়ার
          </div>

          {/* Radial SVG Arc Gauge */}
          <div className="relative w-44 h-44 flex items-center justify-center">
            <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
              <circle cx="70" cy="70" r="56" fill="none" stroke="#1e293b" strokeWidth="11" />
              <motion.circle
                cx="70"
                cy="70"
                r="56"
                fill="none"
                stroke="url(#opticalGrad)"
                strokeWidth="11"
                strokeLinecap="round"
                strokeDasharray={351.8}
                initial={{ strokeDashoffset: 351.8 }}
                animate={{ strokeDashoffset: 56 }}
                transition={{ duration: 1.5, ease: 'easeOut' }}
              />
              <defs>
                <linearGradient id="opticalGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#10b981" />
                  <stop offset="100%" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-extrabold font-mono text-white">
                -<RollingNumber target={18.4} decimals={1} elapsed={sceneElapsed} /> dBm
              </span>
              <span className="text-[11px] font-semibold text-emerald-300 mt-1">সিগন্যাল চমৎকার</span>
            </div>
          </div>

          <div className="w-full grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 py-2.5">
              <p className="text-[10px] text-slate-400">অনলাইন ONU</p>
              <p className="text-base font-extrabold text-emerald-300 mt-0.5">৫০৮ / ৫১২</p>
            </div>
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 py-2.5">
              <p className="text-[10px] text-slate-400">হেলথ আপটাইম</p>
              <p className="text-base font-extrabold text-cyan-300 mt-0.5">৯৯.৯%</p>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 3: Interactive FTTH GIS Fiber Map + Live Cutoff Stepper with Cursor
 * ========================================================================== */
export function SceneThreeFtthCutoff({ sceneElapsed }: SceneProps) {
  const stage = sceneElapsed < 4.5 ? 0 : sceneElapsed < 9 ? 1 : 2;
  const steps = [
    { label: '৩ দিন আগে অটো রিমাইন্ডার', desc: 'WhatsApp ও SMS-এ ১-ক্লিক পেমেন্ট লিংক', badge: 'নোটিশ প্রেরিত', color: 'border-amber-400/50 bg-amber-500/15 text-amber-200' },
    { label: 'মেয়াদ শেষেই অটো-কাটঅফ', desc: 'সাসপেন্ডেড প্রোফাইল / সিক্রেট অটো ডিজেবল', badge: 'ডিসকানেক্টেড', color: 'border-rose-400/50 bg-rose-500/15 text-rose-200' },
    { label: 'পেমেন্ট হলেই ১ সেকেন্ডে চালু', desc: 'বিল পরিশোধের সাথে সাথে রাউটার রিকানেক্ট', badge: 'অটো অ্যাক্টিভ', color: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200' },
  ];

  const activePorts = Math.min(8, Math.floor(sceneElapsed * 1.4) + 1);

  return (
    <div className="w-full h-full flex items-center justify-center px-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Zooming Dark GIS Fiber Map + 8-Port Splitter Visualizer */}
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          className="lg:col-span-6 rounded-3xl border border-slate-700/70 bg-slate-900/85 backdrop-blur-xl p-5 flex flex-col justify-between relative overflow-hidden shadow-2xl"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-blue-300 flex items-center gap-1.5">
              <MapPin className="w-4 h-4" /> FTTH GIS ফাইবার ম্যাপ ও স্প্লিটার
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 text-[11px] font-bold">
              TJ বক্স #A4 • ১:৮
            </span>
          </div>

          <div className="relative h-48 rounded-2xl border border-slate-800 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:18px_18px] bg-slate-950 overflow-hidden p-3">
            <svg viewBox="0 0 400 170" className="w-full h-full">
              <motion.path
                d="M 40 85 C 110 25, 160 120, 220 75 S 310 30, 360 55"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="3.5"
                strokeDasharray="10 6"
                animate={{ strokeDashoffset: [32, 0] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
              />
              <motion.path
                d="M 220 75 C 270 115, 315 135, 360 130"
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeDasharray="8 6"
                animate={{ strokeDashoffset: [28, 0] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
              />
              <circle cx="40" cy="85" r="14" fill="#1d4ed8" stroke="#93c5fd" strokeWidth="2.5" />
              <circle cx="220" cy="75" r="15" fill="#047857" stroke="#6ee7b7" strokeWidth="2.5" />
              <circle cx="360" cy="55" r="10" fill="#0f172a" stroke="#38bdf8" strokeWidth="2.5" />
              <circle cx="360" cy="130" r="10" fill="#0f172a" stroke="#34d399" strokeWidth="2.5" />
            </svg>

            <AnimatedCursor x={sceneElapsed < 3 ? 110 : 215} y={sceneElapsed < 3 ? 65 : 78} clicking={sceneElapsed > 3 && sceneElapsed < 3.8} />

            <div className="absolute bottom-2.5 right-3 px-2.5 py-1 rounded-lg bg-slate-900/95 border border-emerald-500/40 text-[10px] font-bold text-emerald-300">
              নিকটতম বক্স: ৯০ মিটার (ফিজিবল)
            </div>
          </div>

          {/* 8 Live Splitter Port LEDs */}
          <div className="mt-3 rounded-2xl bg-slate-950/80 border border-slate-800 px-4 py-2.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-300">স্প্লিটার পোর্ট স্ট্যাটাস:</span>
            <div className="flex items-center gap-1.5">
              {Array.from({ length: 8 }).map((_, i) => {
                const used = i < 6;
                const lit = i < activePorts;
                return (
                  <span
                    key={i}
                    className={`w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center border transition-all ${
                      !lit
                        ? 'border-slate-800 bg-slate-900 text-slate-600'
                        : used
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                        : 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                    }`}
                  >
                    {i + 1}
                  </span>
                );
              })}
            </div>
          </div>
        </motion.div>

        {/* Right: Auto-Cutoff Engine Live Switchboard */}
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.15 }}
          className="lg:col-span-6 rounded-3xl border border-slate-700/70 bg-slate-900/85 backdrop-blur-xl p-5 flex flex-col justify-between shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <Zap className="w-4 h-4" /> অটো-কাটঅফ ও রিমাইন্ডার ইঞ্জিন
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-[11px] text-slate-300 font-semibold">
              VIP / Free এক্সেম্পশন
            </span>
          </div>

          <div className="space-y-3 flex-1 flex flex-col justify-center">
            {steps.map((st, idx) => {
              const active = idx === stage;
              return (
                <motion.div
                  key={st.label}
                  animate={{ scale: active ? 1.03 : 0.98, opacity: active ? 1 : 0.45 }}
                  transition={{ duration: 0.35 }}
                  className={`rounded-2xl border p-4 ${active ? st.color : 'border-slate-800 bg-slate-950/70 text-slate-400'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-slate-950/80 border border-white/15 flex items-center justify-center text-xs">
                        {idx + 1}
                      </span>
                      {st.label}
                    </span>
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-950/70 border border-white/15">
                      {st.badge}
                    </span>
                  </div>
                  <p className="text-[11px] mt-1.5 pl-8 opacity-90">{st.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 4: 4-Tier Reseller Financial Waterfall (৳500 Live Split)
 * ========================================================================== */
export function SceneFourResellerCascade({ sceneElapsed }: SceneProps) {
  const step = Math.min(5, Math.floor(sceneElapsed / 1.8) + 1);
  const tiers = [
    { role: 'ISP অ্যাডমিন', note: 'Star Broadband নেট', credit: 300, accent: 'border-blue-400/50 bg-blue-500/15 text-blue-300' },
    { role: 'রিসেলার', note: 'টিয়ার-১ মার্জিন', credit: 50, accent: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-300' },
    { role: 'সাব-রিসেলার', note: 'টিয়ার-২ মার্জিন', credit: 50, accent: 'border-indigo-400/50 bg-indigo-500/15 text-indigo-300' },
    { role: 'ডিলার', note: 'টিয়ার-৩ মার্জিন', credit: 25, accent: 'border-violet-400/50 bg-violet-500/15 text-violet-300' },
    { role: 'এজেন্ট', note: 'টিয়ার-৪ কমিশন', credit: 75, accent: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300' },
  ];

  return (
    <div className="w-full h-full flex items-center justify-center px-6">
      <div className="w-full max-w-5xl rounded-3xl border border-slate-700/70 bg-slate-900/90 backdrop-blur-xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">৳৫০০ গ্রাহক রিচার্জে ইনস্ট্যান্ট ওয়ালেট ক্যাসকেড</h3>
              <p className="text-xs text-slate-400">রিসেলার • সাব-রিসেলার • ডিলার • এজেন্ট — অটো ডাবল-এন্ট্রি লেজার</p>
            </div>
          </div>

          <motion.div
            animate={{ scale: step >= 5 ? [1, 1.06, 1] : 1 }}
            className="px-4 py-2 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-extrabold text-emerald-300 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" /> মোট ডিসবার্সড: ৳৫০০.০০
          </motion.div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {tiers.map((t, i) => {
            const active = 5 - i <= step;
            return (
              <motion.div
                key={t.role}
                animate={{
                  y: active ? 0 : 14,
                  opacity: active ? 1 : 0.38,
                  scale: active ? 1 : 0.96,
                }}
                transition={SPRING_SNAPPY}
                className={`rounded-2xl border p-4 flex flex-col justify-between min-h-[155px] ${
                  active ? t.accent : 'border-slate-800 bg-slate-950/70 text-slate-400'
                }`}
              >
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider opacity-85">{t.note}</span>
                  <h4 className="text-sm font-extrabold text-white mt-1">{t.role}</h4>
                </div>

                <div className="pt-3 border-t border-white/15">
                  <p className="text-[10px] text-slate-300">ওয়ালেট ক্রেডিট</p>
                  <p className="text-xl font-extrabold font-mono text-white mt-0.5">
                    +{active ? <RollingNumber target={t.credit} prefix="৳" duration={0.7} elapsed={sceneElapsed} /> : '৳০'}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3.5 py-2.5 flex items-center gap-2 text-slate-200">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" /> কস্ট ফ্লোর লক ও এমআরপি ফলব্যাক
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3.5 py-2.5 flex items-center gap-2 text-slate-200">
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" /> ক্রেডিট লিমিট ও রিয়েল-টাইম লেজার
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3.5 py-2.5 flex items-center gap-2 text-slate-200">
            <Users className="w-4 h-4 text-emerald-400 shrink-0" /> এরিয়া ও প্যাকেজ পারমিশন কন্ট্রোল
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 5: 3D Smartphone MFS SMS Capture + Interactive 1-Click Payment Click
 * ========================================================================== */
export function SceneFivePayments({ sceneElapsed }: SceneProps) {
  const scanned = sceneElapsed > 3.2;
  const cursorClicked = sceneElapsed > 6.5;

  return (
    <div className="w-full h-full flex items-center justify-center px-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Realistic Smartphone Mockup */}
        <motion.div
          initial={{ opacity: 0, y: 26, rotateZ: -2 }}
          animate={{ opacity: 1, y: 0, rotateZ: 0 }}
          transition={SPRING_SNAPPY}
          className="lg:col-span-5 flex justify-center"
        >
          <div className="w-full max-w-[310px] rounded-[34px] border-4 border-slate-700 bg-slate-950 p-4 shadow-[0_30px_90px_-15px_rgba(236,72,153,0.3)] space-y-3 relative overflow-hidden">
            {/* Dynamic Island */}
            <div className="w-24 h-4 rounded-full bg-slate-900 border border-slate-800 mx-auto" />

            <div className="flex items-center justify-between text-[11px] font-bold text-pink-300 pt-1">
              <span className="flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" /> Merchant App
              </span>
              <span className="text-[10px] text-slate-400">bKash • Nagad • Rocket • Upay</span>
            </div>

            {/* Push SMS Card */}
            <motion.div
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.35 }}
              className="rounded-2xl bg-slate-900 border border-pink-500/40 p-3.5 space-y-1.5 relative overflow-hidden"
            >
              {!scanned && (
                <motion.div
                  animate={{ y: [0, 75, 0] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                  className="absolute inset-x-0 h-0.5 bg-cyan-400 shadow-[0_0_12px_#22d3ee]"
                />
              )}
              <p className="text-[10px] font-bold text-pink-300">নতুন MFS SMS ডিটেক্টেড</p>
              <p className="text-xs text-slate-100 leading-relaxed">
                ৳৫০০ রিসিভড • গ্রাহক: <span className="font-mono text-cyan-300">rahim_home</span>
                <br />
                <span className="font-mono text-pink-300 text-[11px]">bKash TrxID: BKH9X82M1</span>
              </p>
            </motion.div>

            {/* Auto-Matched Receipt Pill */}
            <motion.div
              animate={{ scale: scanned ? 1 : 0.94, opacity: scanned ? 1 : 0.35 }}
              className="rounded-2xl bg-emerald-500/15 border border-emerald-400/45 p-3.5 flex items-center gap-3"
            >
              <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
              <div>
                <p className="text-xs font-bold text-white">ইনভয়েস পেইড ও লাইন অ্যাক্টিভ</p>
                <p className="text-[10px] text-emerald-200 mt-0.5">অটো-ম্যাচড • জিরো ম্যানুয়াল কাজ</p>
              </div>
            </motion.div>
          </div>
        </motion.div>

        {/* Right: Customer Portal with Animated Cursor Clicking 1-Click Pay */}
        <motion.div
          initial={{ opacity: 0, x: 26 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.2 }}
          className="lg:col-span-7 rounded-3xl border border-slate-700/70 bg-slate-900/90 backdrop-blur-xl p-6 space-y-4 relative overflow-hidden shadow-2xl"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div>
              <p className="text-xs text-cyan-300 font-bold flex items-center gap-1.5">
                <CreditCard className="w-4 h-4" /> ১-ক্লিক পে ও কাস্টমার সেলফ-কেয়ার
              </p>
              <h4 className="text-base font-extrabold text-white mt-1">Star Broadband পোর্টাল • rahim_home</h4>
            </div>
            <span className="px-3 py-1 rounded-full bg-blue-500/15 border border-blue-400/30 text-blue-300 text-xs font-bold">
              ৩০ Mbps আনলিমিটেড
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3">
              <p className="text-[10px] text-slate-400">লেজার পাওয়ার</p>
              <p className="text-sm font-extrabold font-mono text-emerald-300 mt-1">-18.4 dBm</p>
            </div>
            <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3">
              <p className="text-[10px] text-slate-400">লাইভ স্পিড</p>
              <p className="text-sm font-extrabold font-mono text-cyan-300 mt-1">২৮.৬ Mbps</p>
            </div>
            <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3">
              <p className="text-[10px] text-slate-400">বিলের অবস্থা</p>
              <p className="text-sm font-extrabold text-white mt-1">{cursorClicked ? 'পরিশোধিত' : '৳৫০০ বকেয়া'}</p>
            </div>
          </div>

          <div className="relative pt-1">
            <motion.div
              animate={{ scale: cursorClicked ? [1, 0.96, 1] : 1 }}
              className={`w-full py-3 rounded-2xl text-center text-sm font-extrabold text-white shadow-lg transition-colors ${
                cursorClicked
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-500 shadow-emerald-600/30'
                  : 'bg-gradient-to-r from-blue-600 to-cyan-500 shadow-blue-600/30'
              }`}
            >
              {cursorClicked ? 'পেমেন্ট সফল • সংযোগ ১ সেকেন্ডেই চালু হয়েছে!' : '১-ক্লিকে এখনই বিল পরিশোধ করুন'}
            </motion.div>

            <AnimatedCursor
              x={sceneElapsed < 4.5 ? 60 : 210}
              y={sceneElapsed < 4.5 ? -30 : 18}
              clicking={sceneElapsed >= 6.3 && sceneElapsed <= 7.0}
            />
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * SCENE 6: WhatsApp NOC + BTRC Excel Sweep -> Apple Keynote CTA Finale
 * ========================================================================== */
export function SceneSixComplianceCta({ sceneElapsed }: SceneProps) {
  const finale = sceneElapsed >= 8.8;
  const [, setPulse] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setPulse((p) => p + 1), 1000);
    return () => clearInterval(id);
  }, []);

  if (finale) {
    return (
      <div className="w-full h-full flex items-center justify-center px-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-3xl text-center space-y-6 rounded-3xl border border-blue-500/35 bg-gradient-to-b from-slate-900/95 via-slate-900/95 to-blue-950/50 p-9 shadow-[0_40px_130px_-20px_rgba(37,99,235,0.5)]"
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-500/15 border border-blue-400/40 text-blue-200 text-xs font-bold">
            <Sparkles className="w-4 h-4 text-cyan-300" /> বাংলাদেশের স্মার্ট ISP ক্লাউড
          </div>

          <h2 className="text-3xl sm:text-5xl font-extrabold text-white leading-tight">
            আপনার ISP ব্যবসাকে নিয়ে যান{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-cyan-300 to-emerald-300">
              নেক্সট লেভেলে
            </span>
          </h2>

          <p className="text-sm sm:text-base text-slate-300 max-w-xl mx-auto leading-relaxed">
            MikroTik • ৭ OLT • FTTH GIS • ৪-টিয়ার রিসেলার • MFS অটো-টপআপ • BTRC রিপোর্ট — সবকিছু এক অটোমেটেড সলিউশনে।
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <motion.div
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ duration: 1.7, repeat: Infinity }}
              className="px-8 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-extrabold text-base shadow-[0_12px_35px_rgba(37,99,235,0.45)] flex items-center gap-2.5"
            >
              <Network className="w-5 h-5" /> আজই ফ্রি ডেমো দেখুন
            </motion.div>
            <div className="px-5 py-3.5 rounded-2xl border border-slate-700 bg-slate-950/80 text-slate-200 text-xs sm:text-sm font-bold">
              ৭ দিন ফ্রি ট্রায়াল • ২৪/৭ ডেডিকেটেড সাপোর্ট
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center px-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-center relative">
        {/* Left: WhatsApp NOC Dark Mode Alert */}
        <motion.div
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          className="lg:col-span-6 rounded-3xl border border-emerald-500/35 bg-slate-900/90 p-5 space-y-3 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
              <MessageSquare className="w-4 h-4" /> WhatsApp NOC অটো অ্যালার্ট
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
              অ্যান্টি-ফ্ল্যাপ সুরক্ষা
            </span>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 }}
            className="rounded-2xl rounded-tl-sm bg-emerald-950/60 border border-emerald-500/30 p-3.5 text-xs text-slate-100 leading-relaxed"
          >
            <p className="font-bold text-emerald-300 mb-1">Star Broadband NOC বট</p>
            [রিকভারি অ্যালার্ট] POP-০১ রাউটার পুনরায় অনলাইন হয়েছে। মোট ডাউনটাইম: ১২ সেকেন্ড।
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.5 }}
            className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <BellRing className="w-4 h-4 text-amber-300 shrink-0" />
              <div>
                <p className="text-xs font-bold text-white">১-ক্লিক এরিয়া আউটেজ ব্রডকাস্ট</p>
                <p className="text-[11px] text-slate-300">SMS + WhatsApp + কাস্টমার পোর্টাল ব্যানার</p>
              </div>
            </div>
            <span className="text-[10px] font-bold text-amber-300 shrink-0">সম্পন্ন</span>
          </motion.div>
        </motion.div>

        {/* Right: 15-Column BTRC Excel Sheet Preview */}
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.2 }}
          className="lg:col-span-6 rounded-3xl border border-blue-500/35 bg-slate-900/90 p-5 space-y-4 shadow-2xl relative"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-blue-300 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4" /> ১৫-কলাম BTRC মাসিক রিটার্ন
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-200 text-[10px] font-bold">
              ৫% ভ্যাট অটো-হিসাব
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-3.5 text-[11px] font-mono text-slate-300 space-y-2">
            <div className="grid grid-cols-4 gap-2 text-blue-300 font-bold border-b border-slate-800 pb-1.5">
              <span>ক্লায়েন্ট</span>
              <span>ব্যান্ডউইথ</span>
              <span>আইডি</span>
              <span className="text-right">ভ্যাট-ছাড়া</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <span>Home</span>
              <span>30 Mbps</span>
              <span>rahim_home</span>
              <span className="text-right text-emerald-300">৳৪৭৬.১৯</span>
            </div>
            <div className="grid grid-cols-4 gap-2 opacity-75">
              <span>SME</span>
              <span>50 Mbps</span>
              <span>karim_net</span>
              <span className="text-right text-emerald-300">৳৯৫২.৩৮</span>
            </div>
          </div>

          <div className="relative">
            <div className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold text-center">
              ১-ক্লিকে BTRC Excel রিপোর্ট ডাউনলোড
            </div>
            <AnimatedCursor x={220} y={14} clicking={sceneElapsed > 4.2 && sceneElapsed < 5.0} />
          </div>
        </motion.div>
      </div>
    </div>
  );
}
