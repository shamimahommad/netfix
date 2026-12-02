import { useState, useRef, MouseEvent } from 'react';
import { motion, useMotionValue, useSpring, useTransform, useReducedMotion } from 'framer-motion';
import {
  Activity,
  CreditCard,
  Radio,
  Router,
  ShieldCheck,
  Zap,
} from 'lucide-react';

type TopologyNodeId = 'router' | 'olt' | 'billing';

interface NodeTelemetry {
  id: TopologyNodeId;
  title: string;
  metricLabel: string;
  metricValue: string;
  statusText: string;
  rows: Array<{ label: string; value: string; tone: 'emerald' | 'sky' | 'amber' }>;
}

const NODE_TELEMETRY: Record<TopologyNodeId, NodeTelemetry> = {
  router: {
    id: 'router',
    title: 'Core Router (CCR)',
    metricLabel: 'Live PPPoE Sessions',
    metricValue: '2,418',
    statusText: 'Live telemetry active',
    rows: [
      { label: 'pppoe-demo-01 online', value: '180 ms', tone: 'emerald' },
      { label: 'VIP customer policy', value: 'Protected', tone: 'amber' },
      { label: 'Session history archive', value: '365 days', tone: 'sky' },
    ],
  },
  olt: {
    id: 'olt',
    title: 'OLT Telemetry',
    metricLabel: 'Average Optical Rx',
    metricValue: '-18.4 dBm',
    statusText: '6 OLT vendors supported',
    rows: [
      { label: 'VSOL EPON PON-04', value: '61 / 64 ONUs', tone: 'emerald' },
      { label: 'PON3 ONU #12 signal', value: '-19.2 dBm', tone: 'sky' },
      { label: 'PON2 ONU #09 warning', value: '-28.4 dBm', tone: 'amber' },
    ],
  },
  billing: {
    id: 'billing',
    title: 'Billing & Resellers',
    metricLabel: 'Auto-Reconnect Time',
    metricValue: '140 ms',
    statusText: 'bKash & Nagad webhooks ready',
    rows: [
      { label: '3d & 1d reminder SMS', value: 'pay.mugdho.net', tone: 'sky' },
      { label: 'Invoice #8492 settled', value: '+৳1,000', tone: 'emerald' },
      { label: 'Reseller #14 margin', value: '+৳150', tone: 'amber' },
    ],
  },
};

const TONE_DOT: Record<'emerald' | 'sky' | 'amber', string> = {
  emerald: 'bg-emerald-500',
  sky: 'bg-sky-500',
  amber: 'bg-amber-500',
};

export default function HeroTopology3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [selectedNode, setSelectedNode] = useState<TopologyNodeId>('router');

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 120, damping: 18, mass: 0.6 });
  const springY = useSpring(rawY, { stiffness: 120, damping: 18, mass: 0.6 });

  const rotateY = useTransform(springX, [-0.5, 0.5], [-7, 7]);
  const rotateX = useTransform(springY, [-0.5, 0.5], [6, -6]);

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

  const active = NODE_TELEMETRY[selectedNode];

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full py-2 sm:py-4 select-none"
      style={{ perspective: '1200px' }}
    >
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
        {/* Exact LoginPage 3D Backplate Layer */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -inset-x-3 top-3 -bottom-3 rounded-[30px] bg-slate-200/70 dark:bg-[#0f1520] border border-slate-300/60 dark:border-white/[0.04] shadow-[0_24px_48px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_28px_60px_-14px_rgba(0,0,0,0.75)]"
          style={shouldReduceMotion ? undefined : { transform: 'translateZ(-18px)' }}
        />

        {/* Primary Physical Card adapting cleanly to Light & Dark Studio */}
        <div className="relative rounded-[26px] bg-white dark:bg-[#141a24] border border-slate-200/90 dark:border-white/[0.09] shadow-[0_24px_54px_-14px_rgba(15,23,42,0.16),0_4px_14px_-2px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_28px_64px_-16px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.09)] overflow-hidden">
          {/* Card Header */}
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.07] bg-[#f8fafc] dark:bg-[#171f2e] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Control Plane</span>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              <span>99.98% uptime</span>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {/* Clean 3-Node Switcher */}
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'router' as const, icon: Router, label: 'MikroTik' },
                  { id: 'olt' as const, icon: Radio, label: 'OLT / ONU' },
                  { id: 'billing' as const, icon: CreditCard, label: 'Billing' },
                ] as const
              ).map((node) => {
                const Icon = node.icon;
                const isActive = selectedNode === node.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelectedNode(node.id)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      isActive
                        ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-500/50 dark:border-emerald-400/40 shadow-sm'
                        : 'bg-[#f4f7fb] dark:bg-[#1a2230] border-slate-200/80 dark:border-white/[0.06] hover:border-slate-300 dark:hover:border-white/[0.12]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Icon
                        className={`w-4 h-4 ${
                          isActive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                        strokeWidth={1.8}
                      />
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isActive ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      />
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {node.label}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                      {NODE_TELEMETRY[node.id].metricValue}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Node Metric + Calm Status Rows */}
            <div className="rounded-2xl bg-[#f4f7fb] dark:bg-[#0d121a] border border-slate-200/90 dark:border-white/[0.07] p-4 space-y-4">
              <div className="flex items-end justify-between gap-4 pb-3 border-b border-slate-200/80 dark:border-white/[0.06]">
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {active.metricLabel}
                  </div>
                  <div className="text-2xl sm:text-3xl font-semibold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {active.metricValue}
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#161e2b] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Zap className="w-3 h-3 shrink-0" />
                  <span>{active.statusText}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                {active.rows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between text-xs gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 truncate">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${TONE_DOT[row.tone]}`} />
                      <span className="truncate">{row.label}</span>
                    </span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Floating Elevated 3D Status Pill */}
        <motion.div
          animate={shouldReduceMotion ? undefined : { y: [-2, 3] }}
          transition={{ duration: 3.4, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
          style={shouldReduceMotion ? undefined : { transform: 'translateZ(26px)' }}
          className="hidden sm:flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#171f2e] border border-slate-200/90 dark:border-white/[0.1] shadow-[0_12px_28px_-8px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,1)] dark:shadow-[0_14px_30px_-8px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.1)] absolute -bottom-4 right-5 text-xs"
        >
          <div className="w-7 h-7 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" strokeWidth={1.8} />
          </div>
          <div>
            <div className="font-semibold text-slate-900 dark:text-white leading-tight">
              Instant Auto-Reconnect
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              SMS link → bKash Pay → Active
            </div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
