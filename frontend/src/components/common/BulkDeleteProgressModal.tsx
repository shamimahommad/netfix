import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, LogOut, Trash2, Users, XCircle } from 'lucide-react';

export interface BulkProgressLogItem {
  id: string;
  label: string;
  status: 'success' | 'failed';
  error?: string;
}

export interface BulkDeleteProgressState {
  isOpen: boolean;
  mode?: 'delete' | 'left' | 'transfer';
  title: string;
  subtitle?: string;
  actionLabel?: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentLabel?: string;
  recentItems?: BulkProgressLogItem[];
}

interface BulkDeleteProgressModalProps {
  state: BulkDeleteProgressState;
}

export default function BulkDeleteProgressModal({ state }: BulkDeleteProgressModalProps) {
  if (!state.isOpen) return null;

  const mode = state.mode ?? 'delete';
  const isLeftMode = mode === 'left';
  const isTransferMode = mode === 'transfer';
  const total = Math.max(1, state.total);
  const percent = Math.min(100, Math.round((state.processed / total) * 100));
  const remaining = Math.max(0, state.total - state.processed);
  const subtitle =
    state.subtitle ||
    (isTransferMode
      ? 'Transferring customers to reseller one by one, please wait...'
      : isLeftMode
      ? 'Marking customers as Left one by one, please wait...'
      : 'Deleting customers one by one, please wait...');
  const actionLabel =
    state.actionLabel ||
    (isTransferMode ? 'Transferred' : isLeftMode ? 'Marked Left' : 'Deleted');
  const recentItems = state.recentItems || [];

  const iconBoxClass = isTransferMode
    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200/80 dark:border-blue-900/60 text-blue-600 dark:text-blue-400'
    : isLeftMode
    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/60 text-amber-600 dark:text-amber-400'
    : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-900/60 text-rose-600 dark:text-rose-400';

  const accentTextClass = isTransferMode
    ? 'text-blue-600 dark:text-blue-400'
    : isLeftMode
    ? 'text-amber-600 dark:text-amber-400'
    : 'text-rose-600 dark:text-rose-400';

  const barGradientClass = isTransferMode
    ? 'bg-gradient-to-r from-blue-500 to-blue-600'
    : isLeftMode
    ? 'bg-gradient-to-r from-amber-500 to-amber-600'
    : 'bg-gradient-to-r from-rose-500 to-rose-600';

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${iconBoxClass}`}
          >
            {isTransferMode ? (
              <Users className="w-5 h-5" />
            ) : isLeftMode ? (
              <LogOut className="w-5 h-5" />
            ) : (
              <Trash2 className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {state.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {subtitle}
            </p>
          </div>
          <Loader2
            className={`w-5 h-5 animate-spin shrink-0 ${accentTextClass}`}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-600 dark:text-slate-300 font-mono">
              {state.processed} / {state.total} processed
            </span>
            <span className={`font-mono ${accentTextClass}`}>
              {percent}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${barGradientClass}`}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/50">
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">{actionLabel}</p>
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
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500 shrink-0" />
            <span className="text-slate-400 dark:text-slate-500 shrink-0">
              #{Math.min(state.processed + 1, state.total)}:
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
              {state.currentLabel}
            </span>
          </div>
        )}

        {recentItems.length > 0 && (
          <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200/70 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40">
            {recentItems.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
              >
                <span className="flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-slate-200">
                  {item.status === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className={`text-[11px] font-medium shrink-0 ${
                    item.status === 'success'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {item.status === 'success' ? actionLabel : 'Failed'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
