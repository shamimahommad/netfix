import Swal from 'sweetalert2';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  escapeModalHtml,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export async function openDeleteCustomerModal(count?: number): Promise<boolean> {
  const targetText =
    count && count > 1
      ? `${count} selected Left customers`
      : count === 1
        ? '1 selected Left customer'
        : 'selected Left customers';

  const result = await fireBulkStyledModal<boolean>({
    title: count && count > 1 ? `Delete ${count} Customers` : 'Delete Customer',
    subtitle: 'Permanent removal from billing and network records',
    iconSvg: MODAL_ICONS.trash,
    variant: 'danger',
    confirmText: 'Delete Permanently',
    bodyHtml: `
      <div class="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
        Permanently delete <strong>${escapeModalHtml(targetText)}</strong>? This action removes invoices, service history, and cannot be undone.
      </div>
    `,
  });
  return Boolean(result.isConfirmed);
}

export async function openDeleteAllCustomersSaasModal(targetLabel: string): Promise<boolean> {
  const result = await fireBulkStyledModal<boolean>({
    title: 'Delete All Customers (SaaS Admin)',
    subtitle: 'High-impact bulk data removal',
    iconSvg: MODAL_ICONS.trash,
    variant: 'danger',
    confirmText: 'Delete All Now',
    bodyHtml: `
      <div class="space-y-4">
        <div class="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
          You are about to permanently delete <strong>${escapeModalHtml(targetLabel)}</strong> including services, invoices, transactions, and PPPoE secrets.
        </div>
        <div>
          <label class="${BULK_MODAL_LABEL_CLASS}" for="delete-all-confirm-input">
            Type <span class="font-mono font-bold text-rose-600">DELETE</span> to confirm
          </label>
          <input
            type="text"
            id="delete-all-confirm-input"
            placeholder="Type DELETE"
            class="${BULK_MODAL_INPUT_CLASS}"
          />
        </div>
      </div>
    `,
    preConfirm: (popup) => {
      const input = popup.querySelector('#delete-all-confirm-input') as HTMLInputElement | null;
      if (String(input?.value || '').trim().toUpperCase() !== 'DELETE') {
        Swal.showValidationMessage('Please type DELETE to confirm');
        return false;
      }
      return true;
    },
  });
  return Boolean(result.isConfirmed);
}
