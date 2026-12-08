import Swal from 'sweetalert2';
import { resellerService, Reseller } from '@/services/reseller.service';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  escapeModalHtml,
  fireBulkErrorModal,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export interface TransferToResellerResult {
  userId: string;
  label: string;
}

export async function openTransferToResellerModal(
  selectedCount?: number
): Promise<TransferToResellerResult | null> {
  let resellers: Reseller[] = [];
  try {
    const res = await resellerService.list({ status: 'active' });
    resellers = res.data || [];
  } catch {
    await fireBulkErrorModal('Error', 'Failed to load resellers.');
    return null;
  }

  const options = resellers
    .map((r) => `<option value="${r.userId}">${escapeModalHtml(`${r.name || r.username} (${r.username})`)}</option>`)
    .join('');

  const countNote =
    selectedCount && selectedCount > 0
      ? `Assign ${selectedCount} selected subscriber(s) to a designated reseller`
      : 'Assign selected subscriber(s) to a designated reseller';

  const bodyHtml = `
    <div>
      <label class="${BULK_MODAL_LABEL_CLASS}" for="transfer-reseller-select">
        Target Reseller <span class="text-rose-500">*</span>
      </label>
      <select id="transfer-reseller-select" class="${BULK_MODAL_INPUT_CLASS}">
        <option value="">Choose reseller...</option>
        ${options}
      </select>
    </div>
  `;

  const result = await fireBulkStyledModal<TransferToResellerResult>({
    title: 'Transfer to Reseller',
    subtitle: countNote,
    iconSvg: MODAL_ICONS.users,
    bodyHtml,
    confirmText: selectedCount && selectedCount > 0 ? `Transfer ${selectedCount} Customer(s)` : 'Transfer Customers',
    preConfirm: (popup) => {
      const select = popup.querySelector('#transfer-reseller-select') as HTMLSelectElement | null;
      const value = select?.value;
      if (!value) {
        Swal.showValidationMessage('Please choose a reseller.');
        return undefined;
      }
      const selectedOpt = select?.options[select.selectedIndex];
      return {
        userId: value,
        label: selectedOpt?.text || 'Reseller',
      };
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}
