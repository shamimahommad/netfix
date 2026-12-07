import Swal from 'sweetalert2';
import { accessProfilesService } from '@/services/access-profiles.service';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  escapeModalHtml,
  fireBulkErrorModal,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export async function openChangePlanModal(): Promise<string | null> {
  let packages: Array<{ id: string; name: string; price?: number }> = [];
  try {
    const res = await accessProfilesService.getDropdown();
    packages = res.data || [];
  } catch {
    await fireBulkErrorModal('Error', 'Failed to load packages.');
    return null;
  }

  const formatPrice = (price: number | undefined) => {
    if (price == null || Number.isNaN(price)) return '';
    return `৳${Math.round(Number(price)).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const options = packages
    .map((p) => {
      const label = p.price != null ? `${p.name} - ${formatPrice(p.price)}` : p.name;
      return `<option value="${p.id}">${escapeModalHtml(label)}</option>`;
    })
    .join('');

  const bodyHtml = `
    <div>
      <label class="${BULK_MODAL_LABEL_CLASS}" for="change-plan-select">
        Package with Price <span class="text-rose-500">*</span>
      </label>
      <select id="change-plan-select" class="${BULK_MODAL_INPUT_CLASS}">
        <option value="">Choose package...</option>
        ${options}
      </select>
    </div>
  `;

  const result = await fireBulkStyledModal<string>({
    title: 'Change Package',
    subtitle: 'Assign a new bandwidth profile & monthly price to selected subscriber(s)',
    iconSvg: MODAL_ICONS.packageBox,
    bodyHtml,
    confirmText: 'Update Package',
    preConfirm: (popup) => {
      const select = popup.querySelector('#change-plan-select') as HTMLSelectElement | null;
      const value = select?.value;
      if (!value) {
        Swal.showValidationMessage('Please select a package.');
        return undefined;
      }
      return value;
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}
