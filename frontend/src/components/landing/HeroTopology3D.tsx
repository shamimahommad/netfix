import { useState, useRef, MouseEvent } from 'react';
import { motion, useMotionValue, useSpring, useTransform, useReducedMotion } from 'framer-motion';
import {
  Activity,
  CreditCard,
  Radio,
  Router,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';

type TopologyNodeId = 'router' | 'olt' | 'billing';

interface NodeTelemetry {
  id: TopologyNodeId;
  label: string;
  sublabel: string;
  metricLabel: string;
  metricValue: string;
  statusText: string;
  logLines: Array<{ tag: string; tagClass: string; text: string }>;
}

const NODE_TELEMETRY: Record<TopologyNodeId, NodeTelemetry> = {
  router: {
    id: 'router',
    label: 'Core Router (CCR)',
    sublabel: 'PPPoE & UDP Syslog',
    metricLabel: 'Active Sessions',
    metricValue: '2,418',
    statusText: 'Syslog UDP 514 streaming',
    logLines: [
      { tag: '[CONNECT]', tagClass: 'text-emerald-400', text: 'user_1042 · 10.20.4.18 · 180ms sync' },
      { tag: '[VIP RULE]', tagClass: 'text-amber-400', text: 'cust_089 exempt from cutoff policy' },
      { tag: '[ARCHIVE]', tagClass: 'text-sky-400', text: 'VictoriaLogs · 365d compressed' },
    ],
  },
  olt: {
    id: 'olt',
    label: 'OLT Telemetry',
    sublabel: '6 Hardware Vendors',
    metricLabel: 'Optical Rx Avg',
    metricValue: '-18.4 dBm',
    statusText: 'PON 1–8 health nominal',
    logLines: [
      { tag: '[ONU SYNC]', tagClass: 'text-emerald-400', text: 'VSOL EPON-04 · 61/64 ONUs online' },
      { tag: '[LASER RX]', tagClass: 'text-sky-400', text: 'PON3 ONU#12 · -19.2 dBm (Healthy)' },
      { tag: '[ALERT]', tagClass: 'text-amber-400', text: 'PON2 ONU#09 · -28.4 dBm fiber bend' },
    ],
  },
  billing: {
    id: 'billing',
    label: 'Billing & Resellers',
    sublabel: 'Auto Settlement',
    metricLabel: 'Auto-Renew Time',
    metricValue: '140 ms',
    statusText: 'bKash / Nagad webhook ready',
    logLines: [
      { tag: '[SMS 3D]', tagClass: 'text-sky-400', text: 'Sent link → pay.mugdho.net/?q=1042' },
      { tag: '[PAID]', tagClass: 'text-emerald-400', text: '+৳1,000 bKash → PPPoE unsuspended' },
      { tag: '[MARGIN]', tagClass: 'text-indigo-400', text: 'Reseller #14 credited +৳150 margin' },
    ],
  },
};

export default function HeroTopology3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [selectedNode, setSelectedNode] = useState<TopologyNodeId>('router');

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 120, damping: 18, mass: 0.6 });
  const springY = useSpring(rawY, { stiffness: 120, damping: 18, mass: 0.6 });

  const rotateY = useTransform(springX, [-0.5, 0.5], [-9, 9]);
  const rotateX = useTransform(springY, [-0.5, 0.5], [8, -8]);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (shouldReduceMotion || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    rawX.set(nx);
    rawY.set(ny);
  };

  const handleMouseLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  const activeTelemetry = NODE_TELEMETRY[selectedNode];

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full py-4 sm:py-6 select-none"
      style={{ perspective: '1200px' }}
    >
      {/* Subtle Ambient Backdrop Glow behind 3D stage */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-4 rounded-3xl bg-gradient-to-tr from-blue-500/15 via-emerald-500/10 to-sky-400/15 blur-2xl"
      />

      <motion.div
        style={
          shouldReduceMotion
            ? undefined
            : {
                rotateX,
                rotateY,
                transformStyle: 'preserve-3d',
              }
        }
        className="relative will-change-transform"
      >
        {/* Depth Layer 1: 3D Backplate Glass Card */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-2 top-3 -bottom-3 rounded-3xl bg-slate-200/70 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700/60"
          style={{ transform: 'translateZ(-24px)' }}
        />

        {/* Depth Layer 2: Primary Dark Telemetry Stage */}
        <div className="relative rounded-2xl bg-slate-950 text-slate-100 border border-slate-800/90 shadow-2xl overflow-hidden">
          {/* Top Console Bar */}
          <div className="px-4 py-3 border-b border-slate-800/90 bg-slate-900/80 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <span className="flex h-2 w-2 rounded-full bg-emerald-400" />
              <span>mugdho-control-plane</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>99.98% Sync Health</span>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Interactive SVG Optical Topology Diagram */}
            <div className="relative rounded-xl bg-slate-900/90 border border-slate-800 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-3">
                <span className="font-medium">Interactive Network &amp; Billing Mesh (Click a node)</span>
                <span className="font-mono text-emerald-400">Live Flow</span>
              </div>

              {/* Connected 3-Node Row */}
              <div className="relative grid grid-cols-3 gap-2.5 sm:gap-3 items-stretch">
                {(
                  [
                    { id: 'router' as const, icon: Router, title: 'MikroTik', accent: 'blue' },
                    { id: 'olt' as const, icon: Radio, title: 'OLT / ONU', accent: 'emerald' },
                    { id: 'billing' as const, icon: CreditCard, title: 'Pay & Ledger', accent: 'indigo' },
                  ] as const
                ).map((node) => {
                  const Icon = node.icon;
                  const isActive = selectedNode === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedNode(node.id)}
                      className={`relative z-10 p-2.5 sm:p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        isActive
                          ? 'bg-slate-800/95 border-blue-500/80 shadow-lg shadow-blue-500/10'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1.5">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                            isActive
                              ? 'bg-blue-500/20 text-blue-400'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isActive ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                      </div>
                      <div className="text-xs font-semibold text-white truncate">{node.title}</div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">
                        {NODE_TELEMETRY[node.id].metricValue}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Animated Pulse Connector Line */}
              <div className="mt-3 relative h-1.5 rounded-full bg-slate-800 overflow-hidden">
                {!shouldReduceMotion && (
                  <motion.div
                    animate={{ x: ['-30%', '130%'] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
                    className="absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-emerald-400 to-blue-500"
                  />
                )}
              </div>
            </div>

            {/* Selected Node Live Telemetry Card */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
              <div className="sm:col-span-5 p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] font-medium text-slate-400">
                    {activeTelemetry.metricLabel}
                  </div>
                  <div className="text-2xl font-bold font-mono text-white mt-1 tabular-nums">
                    {activeTelemetry.metricValue}
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-800 text-[11px] text-emerald-400 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeTelemetry.statusText}</span>
                </div>
              </div>

              <div className="sm:col-span-7 p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 font-mono text-[11px] space-y-1.5">
                <div className="flex items-center justify-between text-slate-400 pb-1.5 border-b border-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="w-3 h-3 text-blue-400" />
                    <span>{activeTelemetry.label}</span>
                  </span>
                  <span className="text-[10px] text-slate-500">{activeTelemetry.sublabel}</span>
                </div>
                {activeTelemetry.logLines.map((line) => (
                  <div key={line.text} className="truncate text-slate-300">
                    <span className={`${line.tagClass} mr-1.5`}>{line.tag}</span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Depth Layer 3: Floating Elevated 3D Pill (Desktop / Tablet) */}
        <motion.div
          animate={shouldReduceMotion ? undefined : { y: [-3, 3] }}
          transition={{ duration: 3.4, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
          style={shouldReduceMotion ? undefined : { transform: 'translateZ(36px)' }}
          className="hidden sm:flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-lg absolute -bottom-4 right-5 text-xs"
        >
          <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="font-semibold text-slate-900 dark:text-white leading-tight">
              Instant Auto-Reconnect
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              3d SMS → pay.mugdho.net → Active
            </div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
