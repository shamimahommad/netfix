import React, { useState, useEffect } from 'react';
import { X, Sliders, ShieldAlert, Clock, Bell, FileText, Network, CheckCircle2, Star, MessageSquare, Globe } from 'lucide-react';
import { AutoCutoffSettings, billingCronService, ExpiryPortalProvisionResponse } from '@/services/billingCron.service';
import { useToastContext } from '@/contexts/ToastContext';
import ModernCheckbox from '@/components/common/ModernCheckbox';

const formatTimeDisplay = (timeStr: string) => {
  if (!timeStr) return '10:00 AM';
  const parts = timeStr.split(':');
  let h = parseInt(parts[0], 10);
  const m = parts[1] || '00';
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h.toString().padStart(2, '0')}:${m} ${ampm}`;
};

interface AutoCutoffSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSettings: AutoCutoffSettings;
  onSaved: (updated: AutoCutoffSettings, provision?: ExpiryPortalProvisionResponse | null) => void;
}

export const AutoCutoffSettingsModal: React.FC<AutoCutoffSettingsModalProps> = ({
  isOpen,
  onClose,
  currentSettings,
  onSaved,
}) => {
  const toast = useToastContext();
  const [formData, setFormData] = useState<AutoCutoffSettings>(currentSettings);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFormData(currentSettings);
    }
  }, [isOpen, currentSettings]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const shouldProvision =
        formData.cutoffAction === 'suspended_profile' &&
        Boolean(formData.suspendedIpPool?.trim());
      const res = await billingCronService.saveSettings({
        ...formData,
        suspendedProfileName:
          formData.cutoffAction === 'suspended_profile'
            ? 'MUGDHO_EXPIRED'
            : formData.suspendedProfileName,
        provisionRouters: shouldProvision,
      });
      if (res.success) {
        toast.success(res.message || 'Expiry control settings saved successfully');
        onSaved(res.data, res.provision);
        onClose();
      } else {
        toast.error(res.message || 'Failed to save settings');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save settings');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Expiry Control Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configure customer expiry check schedule, MikroTik policy, and grace buffer
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Main Switch: Auto Cutoff */}
          <div className="flex items-center justify-between p-4 rounded-xl border border-blue-100 dark:border-blue-900/40 bg-blue-50/40 dark:bg-blue-950/20">
            <div className="space-y-0.5 pr-4">
              <label className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Enable Expiry Control System
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automatically enforce expiry rules on expired customers on their expiry date at the scheduled time
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={formData.autoCutoffEnabled}
                onChange={(e) => setFormData({ ...formData, autoCutoffEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
            </label>
          </div>

          {/* Expiry & Billing Cycle Mode */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Expiry &amp; Billing Cycle Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  val: '30_days' as const,
                  title: 'Fixed 30 Days',
                  desc: '1 Month = +30 days. Daily rate = Price ÷ 30.',
                },
                {
                  val: 'calendar_month' as const,
                  title: 'Calendar Monthly (Date-to-Date)',
                  desc: 'Same date next month (e.g. 10th to 10th). Daily rate = Price ÷ month days (28/29/30/31).',
                },
              ].map((opt) => {
                const selected = (formData.expiryMode || '30_days') === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setFormData({ ...formData, expiryMode: opt.val })}
                    className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">{opt.title}</span>
                      {selected && <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daily Cutoff Time */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Daily Expiry Check Time
              </label>
              <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/40 px-2.5 py-0.5 rounded-lg border border-blue-200 dark:border-blue-800">
                {formatTimeDisplay(formData.cutoffTime || '10:00')}
              </span>
            </div>
            <input
              type="time"
              value={formData.cutoffTime || '10:00'}
              onChange={(e) => setFormData({ ...formData, cutoffTime: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
            />
            {/* Quick Presets */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              {[
                { label: '09:00 AM', val: '09:00' },
                { label: '10:00 AM', val: '10:00' },
                { label: '12:00 PM (Noon)', val: '12:00' },
                { label: '06:00 PM', val: '18:00' },
                { label: '11:59 PM (Midnight)', val: '23:59' },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => setFormData({ ...formData, cutoffTime: p.val })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    (formData.cutoffTime || '10:00') === p.val
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customer lines will be disconnected at this scheduled time on their expiry date (e.g., setting 10:00 AM disconnects accounts expiring on the 21st at 10:00 AM on the 21st).
            </p>
          </div>

          {/* Grace Period */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              Grace Period (Days Before Disconnection)
            </label>
            <select
              value={formData.gracePeriodDays}
              onChange={(e) => setFormData({ ...formData, gracePeriodDays: parseInt(e.target.value, 10) })}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
            >
              <option value={0}>0 Days (Cutoff immediately on expiry day at scheduled time)</option>
              <option value={1}>1 Day (Allow 24h grace buffer)</option>
              <option value={2}>2 Days</option>
              <option value={3}>3 Days</option>
              <option value={5}>5 Days</option>
              <option value={7}>7 Days</option>
            </select>
            <p className="text-xs text-slate-400 dark:text-slate-500">
              Customers will remain connected until their expiration date + grace period at the scheduled cutoff time.
            </p>
          </div>

          {/* MikroTik Cutoff Action */}
          <div className="space-y-3">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5 text-slate-500" />
              MikroTik Router Action Policy
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`relative flex flex-col p-3.5 rounded-xl border cursor-pointer transition-all ${
                  formData.cutoffAction === 'disable_secret'
                    ? 'border-blue-600 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">Disable PPPoE Secret</span>
                  <input
                    type="radio"
                    name="cutoffAction"
                    value="disable_secret"
                    checked={formData.cutoffAction === 'disable_secret'}
                    onChange={() => setFormData({ ...formData, cutoffAction: 'disable_secret' })}
                    className="text-blue-600"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sets secret to disabled (<code className="text-[11px] bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">disabled=yes</code>) and terminates active PPPoE session instantly.
                </p>
              </label>

              <label
                className={`relative flex flex-col p-3.5 rounded-xl border cursor-pointer transition-all ${
                  formData.cutoffAction === 'suspended_profile'
                    ? 'border-blue-600 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">Switch to Suspended Pool</span>
                  <input
                    type="radio"
                    name="cutoffAction"
                    value="suspended_profile"
                    checked={formData.cutoffAction === 'suspended_profile'}
                    onChange={() => setFormData({ ...formData, cutoffAction: 'suspended_profile' })}
                    className="text-blue-600"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Switches user to an isolated suspended profile/IP pool (for walled garden captive portal redirect).
                </p>
              </label>
            </div>

            {formData.cutoffAction === 'suspended_profile' && (
              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3.5 animate-in fade-in duration-150">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    MikroTik Suspended IP Pool
                  </label>
                  <input
                    type="text"
                    value={formData.suspendedIpPool || ''}
                    onChange={(e) => setFormData({ ...formData, suspendedIpPool: e.target.value })}
                    placeholder="e.g. 172.30.0.2-172.30.0.254 or 172.30.0.0/24"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs sm:text-sm font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>

                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer">
                      <ModernCheckbox
                        checked={Boolean(formData.expiryPageEnabled)}
                        onChange={(checked) => setFormData({ ...formData, expiryPageEnabled: checked })}
                        ariaLabel="Auto-Open Expiry Payment Page on Client Device"
                      />
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        Auto-Open Expiry Payment Page on Client Device
                      </span>
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      {formData.expiryPageEnabled ? (
                        <span>
                          <strong className="text-emerald-600 dark:text-emerald-400">1k/1k limit lifted automatically</strong> — Firewall drops normal internet and redirects HTTP/captive portal to pay portal (ROS v6/v7/v7.18+).
                        </span>
                      ) : (
                        <span>
                          <strong className="text-amber-600 dark:text-amber-400">1k/1k rate-limit active</strong> — Profile speed is restricted to 1k/1k so expired clients cannot browse internet without redirect rules.
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* VIP & Free Customer Rules */}
          <div className="p-4 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <label className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Star className="w-4 h-4 text-amber-500" />
                  VIP Auto-Cutoff Exemption
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Keep VIP customers online even past due date. Turn off to apply extra VIP grace days instead. Free accounts never expire.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={formData.vipExemptFromCutoff ?? true}
                  onChange={(e) => setFormData({ ...formData, vipExemptFromCutoff: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
              </label>
            </div>

            {!(formData.vipExemptFromCutoff ?? true) && (
              <div className="pt-2.5 border-t border-amber-200/60 dark:border-amber-900/40 flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  VIP Extra Grace Days (on top of standard grace):
                </span>
                <select
                  value={formData.vipExtraGraceDays ?? 7}
                  onChange={(e) => setFormData({ ...formData, vipExtraGraceDays: parseInt(e.target.value, 10) || 0 })}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                >
                  <option value={3}>+3 Days</option>
                  <option value={5}>+5 Days</option>
                  <option value={7}>+7 Days</option>
                  <option value={15}>+15 Days</option>
                  <option value={30}>+30 Days</option>
                </select>
              </div>
            )}
          </div>

          {/* Pre-Expiry Auto Bill Reminder (SMS + Public Paybill Link) */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <label className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Pre-Expiry Bill Reminder SMS + Payment Link
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Automatically sends an SMS before expiry containing a 1-click Public Topup payment URL
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={formData.autoReminderEnabled ?? true}
                  onChange={(e) => setFormData({ ...formData, autoReminderEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
              </label>
            </div>

            {(formData.autoReminderEnabled ?? true) && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Send Reminder Days Before Expiry (comma separated)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={formData.reminderDaysBefore || '3,1'}
                      onChange={(e) => setFormData({ ...formData, reminderDaysBefore: e.target.value })}
                      placeholder="3,1"
                      className="w-36 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                    />
                    {[
                      { label: '3 & 1 Days (Recommended)', val: '3,1' },
                      { label: '5, 3 & 1 Days', val: '5,3,1' },
                      { label: '1 Day Only', val: '1' },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setFormData({ ...formData, reminderDaysBefore: preset.val })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          (formData.reminderDaysBefore || '3,1') === preset.val
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Reminder Message Template
                    </label>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Includes direct /topup?q=&#123;customer_id&#125; link
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={formData.reminderTemplate || ''}
                    onChange={(e) => setFormData({ ...formData, reminderTemplate: e.target.value })}
                    placeholder="Dear {{name}}, your {{package}} bill of BDT {{amount}} expires on {{expiry_date}}. Pay now: {{payment_link}}"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500 font-medium"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {['{{name}}', '{{customer_id}}', '{{package}}', '{{amount}}', '{{expiry_date}}', '{{days_left}}', '{{payment_link}}'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            reminderTemplate: ((formData.reminderTemplate || '') + ' ' + tag).trim(),
                          })
                        }
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-600"
                      >
                        +{tag}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SMS Notification */}
          <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
            <div className="space-y-0.5 pr-4">
              <label className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-500" />
                Send Expiry SMS Alert
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sends an automated SMS to the customer when their line is disconnected due to expiry
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={formData.sendCutoffSms}
                onChange={(e) => setFormData({ ...formData, sendCutoffSms: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
            </label>
          </div>

          {/* Invoicing Section */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <label className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-500" />
                  Auto-Generate Monthly Invoices
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Automatically generate subscription invoices at the beginning of billing cycle
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.autoInvoiceEnabled}
                  onChange={(e) => setFormData({ ...formData, autoInvoiceEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-blue-600"></div>
              </label>
            </div>

            {formData.autoInvoiceEnabled && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-600 dark:text-slate-400">Invoice Due Days:</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={formData.invoiceDueDays}
                  onChange={(e) => setFormData({ ...formData, invoiceDueDays: parseInt(e.target.value, 10) || 5 })}
                  className="w-20 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-right text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
              </div>
            )}
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50/50 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-sm font-semibold rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSaving}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl shadow-sm hover:shadow transition-all flex items-center gap-2 disabled:opacity-50"
          >
            {isSaving ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            Save Configuration
          </button>
        </div>
      </div>
    </div>
  );
};

export default AutoCutoffSettingsModal;
