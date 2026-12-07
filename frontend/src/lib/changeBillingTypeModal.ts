import Swal from 'sweetalert2';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export type BillingTypeValue = 'monthly' | 'custom';

export async function openChangeBillingTypeModal(): Promise<BillingTypeValue | null> {
  const bodyHtml = `
    <div>
      <label class="${BULK_MODAL_LABEL_CLASS}" for="change-billing-type-select">
        Billing Cycle Type <span class="text-rose-500">*</span>
      </label>
      <select id="change-billing-type-select" class="${BULK_MODAL_INPUT_CLASS}">
        <option value="">Choose billing type...</option>
        <option value="monthly">Monthly</option>
        <option value="custom">Plan Validity</option>
      </select>
    </div>
  `;

  const result = await fireBulkStyledModal<BillingTypeValue>({
    title: 'Change Billing Type',
    subtitle: 'Switch billing cycle calculation for selected subscriber(s)',
    iconSvg: MODAL_ICONS.creditCard,
    bodyHtml,
    confirmText: 'Update Billing Type',
    preConfirm: (popup) => {
      const select = popup.querySelector('#change-billing-type-select') as HTMLSelectElement | null;
      const value = select?.value;
      if (!value) {
        Swal.showValidationMessage('Please select a billing type.');
        return undefined;
      }
      return value as BillingTypeValue;
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}
