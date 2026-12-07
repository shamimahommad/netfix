import Swal from 'sweetalert2';
import { serviceAreaService } from '@/services/service-area.service';
import type { ServiceArea, SubArea } from '@/types/service-area.types';
import {
  BULK_MODAL_INPUT_CLASS,
  BULK_MODAL_LABEL_CLASS,
  MODAL_ICONS,
  escapeModalHtml,
  fireBulkErrorModal,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export type ChangeAreaResult = { areaName: string; subAreaName: string };

export async function openChangeAreaModal(): Promise<ChangeAreaResult | null> {
  let areas: ServiceArea[] = [];
  try {
    const res = await serviceAreaService.listAreas();
    areas = res.data || [];
  } catch {
    await fireBulkErrorModal('Error', 'Failed to load service areas.');
    return null;
  }

  const areaOptions = areas
    .map((a) => `<option value="${a.serviceAreaId}">${escapeModalHtml(a.name)}</option>`)
    .join('');

  const bodyHtml = `
    <div class="space-y-4">
      <div>
        <label class="${BULK_MODAL_LABEL_CLASS}" for="change-area-select">
          Service Area <span class="text-rose-500">*</span>
        </label>
        <select id="change-area-select" class="${BULK_MODAL_INPUT_CLASS}">
          <option value="">Choose service area...</option>
          ${areaOptions}
        </select>
      </div>
      <div>
        <label class="${BULK_MODAL_LABEL_CLASS}" for="change-subarea-select">
          Sub Area (Optional)
        </label>
        <select id="change-subarea-select" class="${BULK_MODAL_INPUT_CLASS}">
          <option value="">Choose sub area...</option>
        </select>
      </div>
    </div>
  `;

  const result = await fireBulkStyledModal<ChangeAreaResult>({
    title: 'Change Area',
    subtitle: 'Assign new service zone & sub-area to selected subscriber(s)',
    iconSvg: MODAL_ICONS.mapPin,
    bodyHtml,
    confirmText: 'Update Area',
    onOpen: (popup) => {
      const areaSelect = popup.querySelector('#change-area-select') as HTMLSelectElement | null;
      const subAreaSelect = popup.querySelector('#change-subarea-select') as HTMLSelectElement | null;
      if (!areaSelect || !subAreaSelect) return;

      areaSelect.addEventListener('change', async () => {
        const areaId = areaSelect.value;
        subAreaSelect.innerHTML = '<option value="">Choose sub area...</option>';
        subAreaSelect.disabled = true;
        if (!areaId) {
          subAreaSelect.disabled = false;
          return;
        }
        try {
          const res = await serviceAreaService.listSubAreas(areaId);
          const subs: SubArea[] = res.data || [];
          subs.forEach((s) => {
            const opt = document.createElement('option');
            opt.value = s.name;
            opt.textContent = s.name;
            subAreaSelect.appendChild(opt);
          });
        } catch {
          // keep default option
        }
        subAreaSelect.disabled = false;
      });
    },
    preConfirm: (popup) => {
      const areaSelect = popup.querySelector('#change-area-select') as HTMLSelectElement | null;
      const subAreaSelect = popup.querySelector('#change-subarea-select') as HTMLSelectElement | null;
      const areaId = areaSelect?.value;
      const subAreaName = subAreaSelect?.value ?? '';
      if (!areaId) {
        Swal.showValidationMessage('Please select an area.');
        return undefined;
      }
      const area = areas.find((a) => a.serviceAreaId === areaId);
      return { areaName: area?.name ?? '', subAreaName };
    },
  });

  if (!result.isConfirmed || !result.value) return null;
  return result.value;
}
