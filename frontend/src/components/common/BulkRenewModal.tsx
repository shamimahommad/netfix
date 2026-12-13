import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, X, Users, Calendar, ShieldCheck, AlertCircle, Info } from 'lucide-react';
import { useToastContext } from '@/contexts/ToastContext';
import ModernCheckbox from './ModernCheckbox';
import { BulkRenewProgressBody } from './BulkRenewProgressModal';
import {
  runChunkedBulkRenew,
  type BulkRenewCustomerInfo,
  type BulkRenewProgressState,
} from '@/lib/bulkRenewRunner';

export interface BulkRenewDurationOption {
  value: string;
  label: string;
}

export type BulkRenewCustomerPreview = BulkRenewCustomerInfo;

interface BulkRenewModalProps {
  open: boolean;
  customerIds: string[];
  customers?: BulkRenewCustomerPreview[];
  options: BulkRenewDurationOption[];
  duration: string;
  onDurationChange: (value: string) => void;
  showResellerOption?: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const BulkRenewModal: React.FC<BulkRenewModalProps> = ({
  open,
  customerIds,
  customers = [],
  options,
  duration,
  onDurationChange,
  showResellerOption = false,
  onClose,
  onSuccess,
}) => {
  const toast = useToastContext();
  const [isCreditDue, setIsCreditDue] = useState(false);
  const [renewAsReseller, setRenewAsReseller] = useState(false);
  const [errorSummary, setErrorSummary] = useState<string | null>(null);
  const [progressState, setProgressState] = useState<BulkRenewProgressState | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setErrorSummary(null);
    setIsCreditDue(false);
    setRenewAsReseller(false);
    setProgressState(null);
    setStopping(false);
    stopRef.current = false;
  }, [open]);

  const customerLookup = useMemo(() => {
    const map = new Map<string, BulkRenewCustomerInfo>();
    for (const c of customers) {
      if (c.id) map.set(String(c.id), c);
    }
    return map;
  }, [customers]);

  const selectedLabel = useMemo(
    () => options.find((o) => o.value === duration)?.label || 'Full Month',
    [options, duration]
  );

  const estimatedTotal = useMemo(() => {
    if (!customers.length) return null;
    const isFullMonth = duration === 'full_month';
    const days = isFullMonth ? 30 : Math.max(1, parseInt(duration, 10) || 30);
    const total = customers.reduce((sum, c) => {
      const monthly = Number(c.billAmount || 0);
      if (!monthly || monthly <= 0) return sum;
      if (isFullMonth) return sum + monthly;
      const partial = Math.round((monthly / 30) * days);
      return sum + Math.max(1, partial);
    }, 0);
    return total > 0 ? total : null;
  }, [customers, duration]);

  if (!open) return null;

  const isRunning = progressState?.status === 'running';

  const handleClose = () => {
    if (isRunning) return;
    setProgressState(null);
    onClose();
  };

  const handleStop = () => {
    stopRef.current = true;
    setStopping(true);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customerIds.length === 0) {
      toast.error('Please select at least one customer to renew');
      return;
    }

    setErrorSummary(null);
    stopRef.current = false;
    setStopping(false);

    const isFullMonth = duration === 'full_month';
    const parsedDays = parseInt(duration, 10);
    const useDayBased = !isFullMonth && !Number.isNaN(parsedDays) && parsedDays > 0;

    const finalState = await runChunkedBulkRenew({
      customerIds,
      customerLookup,
      billingCycle: useDayBased ? 'Day-based' : 'Monthly',
      noOfMonth: useDayBased ? undefined : 1,
      selectedDays: useDayBased ? parsedDays : undefined,
      renewAsReseller,
      isCreditDue,
      shouldStop: () => stopRef.current,
      onProgress: (nextState) => setProgressState(nextState),
    });

    if (finalState.succeeded > 0) {
      onSuccess?.();
    }

    if (finalState.status === 'stopped') {
      toast.warning(`Bulk renewal stopped (${finalState.succeeded} renewed, ${finalState.failed} failed)`);
    } else if (finalState.succeeded > 0 && finalState.failed === 0) {
      toast.success(`Successfully renewed ${finalState.succeeded} customer(s)`);
    } else if (finalState.succeeded > 0) {
      toast.warning(`${finalState.succeeded} renewed, ${finalState.failed} failed`);
    } else {
      const firstErr = finalState.items.find((i) => !i.success)?.message || 'Bulk renewal failed';
      toast.error(firstErr);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
              <RefreshCw className={`w-5 h-5 ${isRunning ? 'animate-spin' : ''}`} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold leading-tight">
                {progressState
                  ? isRunning
                    ? 'Bulk Renewal in Progress'
                    : 'Bulk Renewal Complete'
                  : 'Bulk Renew'}
              </h3>
              <p className="text-xs text-blue-100/90 mt-0.5 truncate">
                {progressState
                  ? `Processing ${progressState.total} customer(s) · ${selectedLabel}`
                  : `Renew subscriptions for ${customerIds.length} selected customer(s)`}
              </p>
            </div>
          </div>
          {!isRunning && (
            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Live Progress Mode OR Form Mode */}
        {progressState ? (
          <BulkRenewProgressBody
            state={progressState}
            onStop={handleStop}
            onClose={handleClose}
            stopping={stopping}
          />
        ) : (
          <form onSubmit={handleConfirm}>
            <div className="p-5 sm:p-6 space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Selected Accounts
                    </div>
                    <div className="text-sm font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                      {customerIds.length} customer{customerIds.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-blue-100/80 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {estimatedTotal !== null ? 'Est. Total Bill' : 'Selected Duration'}
                    </div>
                    <div className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
                      {estimatedTotal !== null
                        ? `৳${estimatedTotal.toLocaleString('en-BD')}`
                        : selectedLabel}
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {customerIds.length >= 20 && (
                <div className="p-2.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/35 border border-blue-200/80 dark:border-blue-800/60 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
                  <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>
                    Large batch ({customerIds.length} accounts): Renewals will process in small chunks with live progress tracking.
                  </span>
                </div>
              )}

              {errorSummary && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorSummary}</span>
                </div>
              )}

              {/* Duration Select */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Renewal Selected Customer For <span className="text-rose-500">*</span>
                </label>
                <select
                  value={duration}
                  onChange={(e) => onDurationChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                >
                  {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Renewal Options */}
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 cursor-pointer select-none p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                  <ModernCheckbox
                    checked={isCreditDue}
                    onChange={() => setIsCreditDue((prev) => !prev)}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Credit Due Renewal
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Activate line now and record invoice as pending due
                    </div>
                  </div>
                </label>

                {showResellerOption && (
                  <label className="flex items-center gap-2.5 cursor-pointer select-none p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <ModernCheckbox
                      checked={renewAsReseller}
                      onChange={() => setRenewAsReseller((prev) => !prev)}
                    />
                    <div className="min-w-0 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Renew as Reseller
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Debit renewal cost from the assigned reseller&apos;s wallet
                        </div>
                      </div>
                    </div>
                  </label>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={customerIds.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Confirm ({customerIds.length})</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};

export default BulkRenewModal;
