import Swal from 'sweetalert2';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  escapeModalHtml,
  fireBulkErrorModal,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export type ChangeExpiryDateResult = { expiryDate: string; status: '' | 'active' | 'expired' };

function formatLocalDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function openChangeExpiryDateModal(): Promise<ChangeExpiryDateResult | null> {
  const defaultDate = formatLocalDateTime(new Date());

  const bodyHtml = `
    <div class="space-y-4">
      <div>
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <label class="text-xs font-semibold text-slate-700 dark:text-slate-300" for="change-expiry-date-input">
            Expiry Date &amp; Time <span class="text-rose-500">*</span>
          </label>
          <div class="flex items-center gap-1.5">
            <button type="button" data-days="7" class="expiry-preset-btn px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 transition-colors">+7d</button>
            <button type="button" data-days="15" class="expiry-preset-btn px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 transition-colors">+15d</button>
            <button type="button" data-days="30" class="expiry-preset-btn px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 transition-colors">+30d</button>
          </div>
        </div>
        <input
          type="datetime-local"
          id="change-expiry-date-input"
          class="${BULK_MODAL_INPUT_CLASS}"
          value="${escapeModalHtml(defaultDate)}"
        />
      </div>

      <div>
        <label class="${BULK_MODAL_LABEL_CLASS}">
          Account Status (Optional)
        </label>
        <input type="hidden" id="change-expiry-status-value" value="" />
        <div class="grid grid-cols-3 gap-2">
          <button
            type="button"
            data-status=""
            class="expiry-status-btn py-2 px-3 rounded-xl border text-xs font-semibold transition-all border-blue-600 bg-blue-600 text-white"
          >
            Keep Current
          </button>
          <button
            type="button"
            data-status="active"
            class="expiry-status-btn py-2 px-3 rounded-xl border text-xs font-semibold transition-all border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60"
          >
            Active
          </button>
          <button
            type="button"
            data-status="expired"
            class="expiry-status-btn py-2 px-3 rounded-xl border text-xs font-semibold transition-all border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60"
          >
            Expired
          </button>
        </div>
      </div>
    </div>
  `;

  const result = await fireBulkStyledModal<ChangeExpiryDateResult>({
    title: 'Change Expiry Date',
    subtitle: 'Update expiration date & optional status for selected customer(s)',
    iconSvg: MODAL_ICONS.calendar,
    bodyHtml,
    confirmText: 'Update Expiry',
    onOpen: (popup) => {
      const dateInput = popup.querySelector('#change-expiry-date-input') as HTMLInputElement | null;
      const statusInput = popup.querySelector('#change-expiry-status-value') as HTMLInputElement | null;

      popup.querySelectorAll('.expiry-preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const days = Number((btn as HTMLElement).dataset.days || 0);
          if (!dateInput || !days) return;
          const base = dateInput.value ? new Date(dateInput.value) : new Date();
          const target = Number.isNaN(base.getTime()) ? new Date() : base;
          target.setDate(target.getDate() + days);
          dateInput.value = formatLocalDateTime(target);
        });
      });

      const statusBtns = popup.querySelectorAll('.expiry-status-btn');
      statusBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = (btn as HTMLElement).dataset.status || '';
          if (statusInput) statusInput.value = val;
          statusBtns.forEach((b) => {
            const bVal = (b as HTMLElement).dataset.status || '';
            const active = bVal === val;
            b.className = active
              ? 'expiry-status-btn py-2 px-3 rounded-xl border text-xs font-semibold transition-all border-blue-600 bg-blue-600 text-white'
              : 'expiry-status-btn py-2 px-3 rounded-xl border text-xs font-semibold transition-all border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60';
          });
        });
      });
    },
    preConfirm: (popup) => {
      const dateInput = popup.querySelector('#change-expiry-date-input') as HTMLInputElement | null;
      const statusInput = popup.querySelector('#change-expiry-status-value') as HTMLInputElement | null;
      const dateValue = dateInput?.value || '';
      const statusValue = (statusInput?.value || '') as '' | 'active' | 'expired';
      if (!dateValue.trim()) {
        Swal.showValidationMessage('Please set expiry date.');
        return undefined;
      }
      const date = new Date(dateValue);
      if (Number.isNaN(date.getTime())) {
        Swal.showValidationMessage('Invalid date.');
        return undefined;
      }
      return { expiryDate: date.toISOString(), status: statusValue };
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}

export { fireBulkErrorModal };
