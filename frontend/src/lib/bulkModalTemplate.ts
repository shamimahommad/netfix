import Swal, { SweetAlertOptions, SweetAlertResult } from 'sweetalert2';

export type BulkModalVariant = 'primary' | 'danger';

export interface BulkModalConfig<T = any> {
  title: string;
  subtitle?: string;
  iconSvg: string;
  bodyHtml: string;
  variant?: BulkModalVariant;
  confirmText?: string;
  cancelText?: string;
  maxWidthClass?: string;
  onOpen?: (popup: HTMLElement) => void;
  preConfirm?: (popup: HTMLElement) => T | Promise<T> | undefined | false;
}

export const BULK_MODAL_INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium';

export const BULK_MODAL_LABEL_CLASS =
  'block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5';

export const MODAL_ICONS = {
  mapPin: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
  calendar: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>`,
  creditCard: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/></svg>`,
  users: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
  packageBox: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>`,
  server: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01"/></svg>`,
  trash: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>`,
  userMinus: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6"/></svg>`,
  alert: `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`,
};

export function escapeModalHtml(s: string): string {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

/**
 * Opens a SweetAlert2 modal styled identically to BulkSmsModal (gradient header, close X, crisp body, footer bar).
 */
export async function fireBulkStyledModal<T = any>(
  config: BulkModalConfig<T>
): Promise<SweetAlertResult<T>> {
  const isDanger = config.variant === 'danger';
  const headerGradient = isDanger
    ? 'bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 dark:from-rose-700 dark:via-red-700 dark:to-rose-800'
    : 'bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800';
  const subtitleColor = isDanger ? 'text-rose-100/90' : 'text-blue-100/90';
  const confirmBtnClass = isDanger
    ? 'inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95'
    : 'inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95';

  const html = `
    <div class="text-left">
      <div class="${headerGradient} px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
            ${config.iconSvg}
          </div>
          <div class="min-w-0">
            <h3 class="text-base sm:text-lg font-bold leading-tight truncate">${escapeModalHtml(config.title)}</h3>
            ${config.subtitle ? `<p class="text-xs ${subtitleColor} mt-0.5 truncate">${escapeModalHtml(config.subtitle)}</p>` : ''}
          </div>
        </div>
        <button
          type="button"
          data-bulk-modal-close="true"
          class="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
          aria-label="Close"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div class="p-5 sm:p-6 space-y-4">
        ${config.bodyHtml}
      </div>
    </div>
  `;

  const options: SweetAlertOptions = {
    html,
    showCancelButton: true,
    showCloseButton: false,
    reverseButtons: true,
    confirmButtonText: config.confirmText ?? 'Confirm',
    cancelButtonText: config.cancelText ?? 'Cancel',
    buttonsStyling: false,
    allowOutsideClick: true,
    allowEscapeKey: true,
    customClass: {
      container: '!p-3 sm:!p-4',
      popup: `!w-full ${config.maxWidthClass ?? '!max-w-lg'} !rounded-2xl !bg-white dark:!bg-slate-900 !border !border-slate-200 dark:!border-slate-800 !p-0 !overflow-hidden !shadow-2xl`,
      htmlContainer: '!m-0 !p-0 !overflow-visible !text-left',
      actions:
        '!w-full !m-0 !px-5 sm:!px-6 !py-3.5 !border-t !border-slate-100 dark:!border-slate-800 !bg-slate-50/80 dark:!bg-slate-900/80 !flex !items-center !justify-end !gap-2.5',
      confirmButton: confirmBtnClass,
      cancelButton:
        'px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors',
      validationMessage:
        '!mx-5 sm:!mx-6 !mb-3 !mt-0 !rounded-xl !bg-rose-50 dark:!bg-rose-950/40 !text-rose-600 dark:!text-rose-300 !text-xs !font-semibold !border !border-rose-200 dark:!border-rose-800',
    },
    didOpen: (popup) => {
      const closeBtn = popup.querySelector('[data-bulk-modal-close="true"]');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => Swal.close());
      }
      config.onOpen?.(popup);
    },
    preConfirm: config.preConfirm
      ? () => {
          const popup = Swal.getPopup();
          return popup ? config.preConfirm!(popup) : undefined;
        }
      : undefined,
  };

  return Swal.fire(options) as Promise<SweetAlertResult<T>>;
}

export async function fireBulkErrorModal(title: string, message: string): Promise<void> {
  await fireBulkStyledModal({
    title,
    subtitle: 'Unable to complete operation',
    iconSvg: MODAL_ICONS.alert,
    variant: 'danger',
    bodyHtml: `<p class="text-sm text-slate-600 dark:text-slate-300">${escapeModalHtml(message)}</p>`,
    confirmText: 'Close',
    onOpen: (popup) => {
      const cancelBtn = popup.querySelector('.swal2-cancel') as HTMLElement | null;
      if (cancelBtn) cancelBtn.style.display = 'none';
    },
  });
}
