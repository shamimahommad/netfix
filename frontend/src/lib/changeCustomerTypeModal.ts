import Swal from 'sweetalert2';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export type CustomerTypeValue = 'prepaid' | 'postpaid' | 'vip' | 'free';

export async function openChangeCustomerTypeModal(): Promise<CustomerTypeValue | null> {
  const bodyHtml = `
    <div>
      <label class="${BULK_MODAL_LABEL_CLASS}" for="change-customer-type-select">
        Customer Type <span class="text-rose-500">*</span>
      </label>
      <select id="change-customer-type-select" class="${BULK_MODAL_INPUT_CLASS}">
        <option value="">Choose customer type...</option>
        <option value="prepaid">Prepaid</option>
        <option value="postpaid">Postpaid</option>
        <option value="vip">VIP</option>
        <option value="free">Free</option>
      </select>
    </div>
  `;

  const result = await fireBulkStyledModal<CustomerTypeValue>({
    title: 'Change Customer Type',
    subtitle: 'Update billing category and cutoff protection for selected subscriber(s)',
    iconSvg: MODAL_ICONS.users,
    bodyHtml,
    confirmText: 'Update Type',
    preConfirm: (popup) => {
      const select = popup.querySelector('#change-customer-type-select') as HTMLSelectElement | null;
      const value = select?.value;
      if (!value) {
        Swal.showValidationMessage('Please select a customer type.');
        return undefined;
      }
      return value as CustomerTypeValue;
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}
