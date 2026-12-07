import Swal from 'sweetalert2';
import { networkService } from '@/services/network.service';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  escapeModalHtml,
  fireBulkErrorModal,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export async function openChangeServerModal(): Promise<string | null> {
  let devices: Array<{ id: string; name: string }> = [];
  try {
    const res = await networkService.getDevicesDropdown();
    devices = res.data || [];
  } catch {
    await fireBulkErrorModal('Error', 'Failed to load servers.');
    return null;
  }

  const options = devices
    .map((d) => `<option value="${d.id}">${escapeModalHtml(d.name)}</option>`)
    .join('');

  const bodyHtml = `
    <div>
      <label class="${BULK_MODAL_LABEL_CLASS}" for="change-server-select">
        MikroTik Router / Server <span class="text-rose-500">*</span>
      </label>
      <select id="change-server-select" class="${BULK_MODAL_INPUT_CLASS}">
        <option value="">Choose server...</option>
        ${options}
      </select>
    </div>
  `;

  const result = await fireBulkStyledModal<string>({
    title: 'Change Server',
    subtitle: 'Move selected subscriber(s) to another MikroTik router node',
    iconSvg: MODAL_ICONS.server,
    bodyHtml,
    confirmText: 'Update Server',
    preConfirm: (popup) => {
      const select = popup.querySelector('#change-server-select') as HTMLSelectElement | null;
      const value = select?.value;
      if (!value) {
        Swal.showValidationMessage('Please select a server.');
        return undefined;
      }
      return value;
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}
