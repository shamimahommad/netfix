import {
  MODAL_ICONS,
  fireBulkStyledModal,
} from './bulkModalTemplate';

export async function openLeftCustomerModal(): Promise<boolean> {
  const result = await fireBulkStyledModal<boolean>({
    title: 'Mark as Left Customer',
    subtitle: 'Deactivate service and archive subscriber account',
    iconSvg: MODAL_ICONS.userMinus,
    variant: 'danger',
    confirmText: 'Mark as Left',
    bodyHtml: `
      <div class="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
        Mark selected customer(s) as <strong>Left</strong>? Their service will be terminated and PPPoE account removed from MikroTik.
      </div>
    `,
  });
  return Boolean(result.isConfirmed);
}
