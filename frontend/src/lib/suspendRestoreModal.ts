import Swal from 'sweetalert2';
import {
  MODAL_ICONS,
  fireBulkStyledModal,
} from './bulkModalTemplate';

const SUSPEND_RESTORE_TEXT =
  'If the user is currently suspended, the system will restore them; otherwise, the user will be suspended.';

export async function openSuspendRestoreModal(): Promise<boolean> {
  const result = await fireBulkStyledModal<boolean>({
    title: 'Suspend / Restore',
    subtitle: 'Toggle active or suspended access for selected subscriber(s)',
    iconSvg: MODAL_ICONS.alert,
    confirmText: 'Confirm',
    bodyHtml: `
      <div class="space-y-4">
        <div class="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
          ${SUSPEND_RESTORE_TEXT}
        </div>
        <label class="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer select-none">
          <input
            type="checkbox"
            id="suspend-restore-terms-checkbox"
            class="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span class="text-xs font-semibold text-slate-700 dark:text-slate-200">
            I accept Terms and Conditions.
          </span>
        </label>
      </div>
    `,
    preConfirm: (popup) => {
      const cb = popup.querySelector('#suspend-restore-terms-checkbox') as HTMLInputElement | null;
      if (!cb?.checked) {
        Swal.showValidationMessage('You must accept the Terms and Conditions to continue.');
        return false;
      }
      return true;
    },
  });
  return Boolean(result.isConfirmed && result.value);
}
