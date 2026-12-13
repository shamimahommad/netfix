import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, Send, X, AlertCircle, Users, RotateCw } from 'lucide-react';
import { smsService } from '@/services/sms.service';
import { useToastContext } from '@/contexts/ToastContext';

export interface BulkSmsRecipient {
  id: string;
  name: string;
  phone?: string | null;
  code?: string | null;
}

interface BulkSmsModalProps {
  open: boolean;
  recipients: BulkSmsRecipient[];
  onClose: () => void;
  onSuccess?: () => void;
}

const PRESET_TEMPLATES = [
  {
    key: 'due_reminder',
    label: 'Due Bill Reminder',
    body: 'Dear Subscriber, your monthly internet bill is pending. Please clear your payment promptly to enjoy uninterrupted service. Thank you.',
  },
  {
    key: 'expiry_alert',
    label: 'Expiry Alert',
    body: 'Dear Subscriber, your internet subscription is expiring soon. Please renew on time to avoid automatic disconnection. Thank you.',
  },
  {
    key: 'maintenance',
    label: 'Maintenance Notice',
    body: 'Dear Subscriber, scheduled network maintenance will take place shortly. Service may experience brief interruption. Thank you for your patience.',
  },
];

export const BulkSmsModal: React.FC<BulkSmsModalProps> = ({
  open,
  recipients,
  onClose,
  onSuccess,
}) => {
  const toast = useToastContext();
  const [message, setMessage] = useState(PRESET_TEMPLATES[0].body);
  const [sending, setSending] = useState(false);
  const [smsBalance, setSmsBalance] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    smsService
      .getBalance()
      .then((bal) => {
        if (mounted) setSmsBalance(bal);
      })
      .catch(() => {
        if (mounted) setSmsBalance(null);
      });
    return () => {
      mounted = false;
    };
  }, [open]);

  const { validNumbers, skippedCount } = useMemo(() => {
    const seen = new Set<string>();
    const nums: string[] = [];
    let skipped = 0;

    for (const r of recipients) {
      const cleaned = String(r.phone || '').trim();
      if (!cleaned) {
        skipped += 1;
        continue;
      }
      if (!seen.has(cleaned)) {
        seen.add(cleaned);
        nums.push(cleaned);
      }
    }
    return { validNumbers: nums, skippedCount: skipped };
  }, [recipients]);

  if (!open) return null;

  const charCount = message.length;
  const smsParts = charCount === 0 ? 0 : Math.ceil(charCount / 160);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validNumbers.length === 0) {
      toast.error('No valid mobile numbers found among selected customers');
      return;
    }
    if (!message.trim()) {
      toast.error('Please enter an SMS message');
      return;
    }

    setSending(true);
    try {
      const res = await smsService.send({
        toNumbers: validNumbers,
        message: message.trim(),
      });
      if (res.failed > 0 && res.sent > 0) {
        toast.info(`Sent ${res.sent} SMS (${res.failed} failed)`);
      } else if (res.sent > 0) {
        toast.success(`Bulk SMS sent to ${res.sent} recipient(s)`);
      } else {
        toast.error('Failed to send Bulk SMS');
      }
      if (res.sent > 0) {
        onSuccess?.();
        onClose();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to send Bulk SMS');
    } finally {
      setSending(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
      onClick={() => !sending && onClose()}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold leading-tight">Send Bulk SMS</h3>
              <p className="text-xs text-blue-100/90 mt-0.5 truncate">
                Broadcast message to {recipients.length} selected subscriber(s)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0 disabled:opacity-50"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSend}>
          <div className="p-5 sm:p-6 space-y-4">
            {/* Recipient & Balance Summary */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Valid Recipients</div>
                  <div className="text-sm font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                    {validNumbers.length} number{validNumbers.length === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="w-8 h-8 rounded-lg bg-blue-100/80 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">SMS Credit</div>
                  <div className="text-sm font-bold font-mono text-slate-800 dark:text-slate-100 mt-0.5">
                    {smsBalance != null ? smsBalance.toLocaleString('en-BD') : '—'}
                  </div>
                </div>
                <div className="w-8 h-8 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4" />
                </div>
              </div>
            </div>

            {skippedCount > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{skippedCount} selected customer(s) have no mobile number and will be skipped.</span>
              </div>
            )}

            {/* Quick Presets */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Quick Templates
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => setMessage(tpl.body)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      message === tpl.body
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Message Textarea */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  SMS Message <span className="text-rose-500">*</span>
                </label>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {charCount} chars · {smsParts} SMS part{smsParts === 1 ? '' : 's'}
                </span>
              </div>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Type your SMS message..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none font-medium"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending || validNumbers.length === 0 || !message.trim()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sending ? (
                <>
                  <RotateCw className="w-4 h-4 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Send to {validNumbers.length}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default BulkSmsModal;
