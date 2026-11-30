import { createPortal } from 'react-dom';
import { Loader2, Trash2 } from 'lucide-react';

export interface BulkDeleteProgressState {
  isOpen: boolean;
  title: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentLabel?: string;
}

interface BulkDeleteProgressModalProps {
  state: BulkDeleteProgressState;
}

export default function BulkDeleteProgressModal({ state }: BulkDeleteProgressModalProps) {
  if (!state.isOpen) return null;

  const total = Math.max(1, state.total);
  const percent = Math.min(100, Math.round((state.processed / total) * 100));
  const remaining = Math.max(0, state.total - state.processed);

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {state.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Deleting selected records, please wait...
            </p>
          </div>
          <Loader2 className="w-5 h-5 text-rose-600 dark:text-rose-400 animate-spin shrink-0" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-600 dark:text-slate-300 font-mono">
              {state.processed} / {state.total} processed
            </span>
            <span className="text-rose-600 dark:text-rose-400 font-mono">{percent}%</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-rose-500 to-rose-600 transition-all duration-200"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/50">
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Deleted</p>
            <p className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
              {state.succeeded}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Remaining</p>
            <p className="text-base font-bold font-mono text-slate-800 dark:text-slate-200 mt-0.5">
              {remaining}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/50">
            <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400">Failed</p>
            <p className="text-base font-bold font-mono text-rose-700 dark:text-rose-300 mt-0.5">
              {state.failed}
            </p>
          </div>
        </div>

        {state.currentLabel && (
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 truncate">
            <span className="text-slate-400 dark:text-slate-500 mr-1.5">Current:</span>
            <span className="font-semibold text-slate-800 dark:text-slate-100">{state.currentLabel}</span>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
