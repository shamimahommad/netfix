import React from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Square,
  X,
} from 'lucide-react';
import type { BulkRenewProgressState } from '@/lib/bulkRenewRunner';

interface BulkRenewProgressBodyProps {
  state: BulkRenewProgressState;
  onStop?: () => void;
  onClose?: () => void;
  stopping?: boolean;
}

export const BulkRenewProgressBody: React.FC<BulkRenewProgressBodyProps> = ({
  state,
  onStop,
  onClose,
  stopping = false,
}) => {
  const total = Math.max(1, state.total);
  const percent = Math.min(100, Math.round((state.processed / total) * 100));
  const remaining = Math.max(0, state.total - state.processed);
  const isRunning = state.status === 'running';

  return (
    <div>
      {/* Body */}
      <div className="p-5 sm:p-6 space-y-4">
        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-600 dark:text-slate-300 font-mono">
              {state.processed} / {state.total} processed
              {state.totalBatches > 1 && (
                <span className="text-slate-400 dark:text-slate-500 ml-1.5">
                  (Batch {state.currentBatchIndex}/{state.totalBatches})
                </span>
              )}
            </span>
            <span className="font-mono text-blue-600 dark:text-blue-400">
              {percent}%
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                state.status === 'completed' && state.failed === 0
                  ? 'bg-gradient-to-r from-emerald-500 to-emerald-600'
                  : state.status === 'stopped' || state.failed > 0
                    ? 'bg-gradient-to-r from-blue-500 via-indigo-500 to-amber-500'
                    : 'bg-gradient-to-r from-blue-600 via-indigo-500 to-blue-500'
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/50">
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              Renewed
            </p>
            <p className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
              {state.succeeded}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Remaining
            </p>
            <p className="text-base font-bold font-mono text-slate-800 dark:text-slate-200 mt-0.5">
              {remaining}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/50">
            <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
              Failed
            </p>
            <p className="text-base font-bold font-mono text-rose-700 dark:text-rose-300 mt-0.5">
              {state.failed}
            </p>
          </div>
        </div>

        {/* Current Processing Indicator */}
        {isRunning && state.currentLabel && (
          <div className="px-3.5 py-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/60 text-xs text-slate-700 dark:text-slate-200 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400 shrink-0">
              Processing:
            </span>
            <span className="font-semibold truncate">{state.currentLabel}</span>
          </div>
        )}

        {/* Completion / Stop Banner */}
        {!isRunning && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
              state.failed === 0 && state.status === 'completed'
                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-200'
            }`}
          >
            {state.failed === 0 && state.status === 'completed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="font-medium">
              {state.status === 'stopped'
                ? `Stopped after processing ${state.processed} of ${state.total} customer(s).`
                : state.failed === 0
                  ? `All ${state.succeeded} selected customer(s) renewed successfully.`
                  : `Completed: ${state.succeeded} renewed, ${state.failed} failed.`}
            </span>
          </div>
        )}

        {/* Live Log List */}
        {state.items.length > 0 && (
          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40">
            {state.items.map((item, idx) => (
              <div
                key={`${item.customerId}-${idx}`}
                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.success ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {item.label}
                    </div>
                    {!item.success && item.message && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 truncate">
                        {item.message}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={`text-[11px] font-semibold shrink-0 ${
                    item.success
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {item.success ? 'Renewed' : 'Failed'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
        {isRunning ? (
          <>
            {onStop && (
              <button
                type="button"
                onClick={onStop}
                disabled={stopping}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors disabled:opacity-50"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{stopping ? 'Stopping...' : 'Stop Remaining'}</span>
              </button>
            )}
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 text-white font-semibold text-sm opacity-75 cursor-not-allowed"
            >
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Renewing...</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95"
          >
            <span>Done</span>
          </button>
        )}
      </div>
    </div>
  );
};

interface BulkRenewProgressModalProps {
  state: BulkRenewProgressState | null;
  onStop?: () => void;
  onClose: () => void;
  stopping?: boolean;
}

export default function BulkRenewProgressModal({
  state,
  onStop,
  onClose,
  stopping = false,
}: BulkRenewProgressModalProps) {
  if (!state || !state.isOpen) return null;

  const isRunning = state.status === 'running';

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
      onClick={() => !isRunning && onClose()}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
              <RefreshCw className={`w-5 h-5 ${isRunning ? 'animate-spin' : ''}`} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold leading-tight">
                {isRunning ? 'Bulk Renewal in Progress' : 'Bulk Renewal Summary'}
              </h3>
              <p className="text-xs text-blue-100/90 mt-0.5 truncate">
                Processing {state.total} selected customer(s) in safe batches
              </p>
            </div>
          </div>
          {!isRunning && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <BulkRenewProgressBody
          state={state}
          onStop={onStop}
          onClose={onClose}
          stopping={stopping}
        />
      </div>
    </div>,
    document.body
  );
}
