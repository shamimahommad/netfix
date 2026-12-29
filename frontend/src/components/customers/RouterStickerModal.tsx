import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X, QrCode, PhoneCall, Layers, Globe, FileDown } from 'lucide-react';
import QrCodeSvg from '@/components/common/QrCodeSvg';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useAuthStore } from '@/stores/authStore';
import { useToastContext } from '@/contexts/ToastContext';
import { companyService } from '@/services/company.service';
import { getPayPortalUrl } from '@/lib/domainRouting';
import { formatCustomerIdDisplay } from '@/lib/formatCustomerId';
import type { CompanyProfile } from '@/types/company.types';

export interface RouterStickerCustomer {
  customerId: string;
  customerCode?: string | null;
  fullName: string;
  username?: string | null;
  password?: string | null;
  packageName?: string | null;
  planPrice?: number | null;
  phone?: string | null;
  tenantId?: string | null;
}

/**
 * Normalizes a flat customer list row into a RouterStickerCustomer payload.
 */
export function toRouterStickerCustomer(c: any, tenantId?: string | null): RouterStickerCustomer {
  return {
    customerId: String(c?.customer_id ?? c?.customerId ?? ''),
    customerCode: c?.customer_code || c?.customerCode || null,
    fullName: c?.full_name || c?.fullName || c?.name || 'Customer',
    username: c?.username || null,
    password: c?.password || c?.network?.password || null,
    packageName: c?.package_name || c?.packageName || c?.package?.name || null,
    planPrice: Number(c?.bill_amount ?? c?.billAmount ?? c?.package_price ?? c?.packagePrice ?? 0) || null,
    phone: c?.phone || c?.mobile || c?.mobileNumber || null,
    tenantId: tenantId || null,
  };
}

interface RouterStickerModalProps {
  open: boolean;
  onClose: () => void;
  customers: RouterStickerCustomer[];
  hidePassword?: boolean;
}

type StickerFormat = 'thermal80' | 'thermal58' | 'a4';
type StickerLang = 'bn' | 'en';

function resolveLogoUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  if (url.startsWith('/')) {
    return url;
  }
  return `/api/v1/${url}`;
}

export default function RouterStickerModal({
  open,
  onClose,
  customers,
  hidePassword = false,
}: RouterStickerModalProps) {
  const { user } = useAuthStore();
  const toast = useToastContext();
  const [format, setFormat] = useState<StickerFormat>(() =>
    customers.length > 1 ? 'a4' : 'thermal80'
  );
  const [lang, setLang] = useState<StickerLang>('bn');
  const [showUsername, setShowUsername] = useState(true);
  const [showPassword, setShowPassword] = useState(!hidePassword);
  const [showPayInstructions, setShowPayInstructions] = useState(true);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);
  const [customHelpline, setCustomHelpline] = useState('');
  const [logoBroken, setLogoBroken] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const loadedTenantRef = useRef<string | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormat(customers.length > 1 ? 'a4' : 'thermal80');
  }, [open, customers.length]);

  useEffect(() => {
    if (!open) return;
    const tid = user?.tenant_id ? String(user.tenant_id) : null;
    if (!tid || loadedTenantRef.current === tid) return;
    let active = true;
    companyService
      .getProfile()
      .then((res) => {
        if (!active || !res?.data) return;
        loadedTenantRef.current = tid;
        setCompanyProfile(res.data);
        setLogoBroken(false);
        const phone = (res.data.support_phone || res.data.owner_phone || '').trim();
        if (phone) {
          setCustomHelpline((prev) => prev || phone);
        }
      })
      .catch(() => {
        // Fallback gracefully to authStore branding
      });
    return () => {
      active = false;
    };
  }, [open, user?.tenant_id]);

  const companyName = useMemo(() => {
    return (
      companyProfile?.company_name?.trim() ||
      user?.tenant_name?.trim() ||
      'ISP Network'
    );
  }, [companyProfile?.company_name, user?.tenant_name]);

  const brandLogo = useMemo(() => {
    if (logoBroken) return '/logo-icon.svg';
    return (
      resolveLogoUrl(
        companyProfile?.logo_invoice_url ||
          companyProfile?.logo_url ||
          user?.tenant_logo_invoice ||
          user?.tenant_logo ||
          null
      ) || '/logo-icon.svg'
    );
  }, [
    logoBroken,
    companyProfile?.logo_invoice_url,
    companyProfile?.logo_url,
    user?.tenant_logo_invoice,
    user?.tenant_logo,
  ]);

  const isDefaultMugdhoLogo = brandLogo === '/logo-icon.svg';

  const helpline = useMemo(() => {
    const manual = customHelpline.trim();
    if (manual) return manual;
    return (
      companyProfile?.support_phone?.trim() ||
      companyProfile?.owner_phone?.trim() ||
      ''
    );
  }, [customHelpline, companyProfile?.support_phone, companyProfile?.owner_phone]);

  const payHostLabel = useMemo(() => {
    try {
      const u = new URL(getPayPortalUrl('/'));
      return u.host;
    } catch {
      return 'pay.mugdho.net';
    }
  }, []);

  if (!open || customers.length === 0) return null;

  const copy =
    lang === 'bn'
      ? {
          idLabel: 'গ্রাহক আইডি',
          planLabel: 'প্যাকেজ',
          userLabel: 'ইউজারনেম',
          passLabel: 'পাসওয়ার্ড',
          scanTitle: 'বিল দিতে স্ক্যান করুন',
          payGuide: `বিকাশ / নগদ / কার্ডে বিল দিতে QR স্ক্যান করুন বা ভিজিট করুন: ${payHostLabel}`,
          helplineLabel: 'জরুরি সাপোর্ট ও হেল্পলাইন',
          badge: 'Quick Pay',
        }
      : {
          idLabel: 'Customer ID',
          planLabel: 'Package',
          userLabel: 'Username',
          passLabel: 'Password',
          scanTitle: 'Scan to Pay Bill',
          payGuide: `Scan QR for instant bKash / Nagad / Card payment or visit ${payHostLabel}`,
          helplineLabel: '24/7 Support Helpline',
          badge: 'Quick Pay',
        };

  const buildCustomerPayUrl = (c: RouterStickerCustomer): string => {
    const lookup = (c.customerCode || c.username || c.customerId || '').trim();
    const tid = c.tenantId || (user?.tenant_id ? String(user.tenant_id) : '');
    const tidPart = tid ? `&tenant_id=${encodeURIComponent(tid)}` : '';
    return getPayPortalUrl(`/?q=${encodeURIComponent(lookup)}${tidPart}`);
  };

  const renderStickerCard = (c: RouterStickerCustomer, keyPrefix: string) => {
    const displayCode = formatCustomerIdDisplay(c.customerCode || c.customerId);
    const priceText =
      c.planPrice != null && Number(c.planPrice) > 0
        ? `৳${Number(c.planPrice).toLocaleString('en-US')}`
        : '';
    const planDisplay = [c.packageName, priceText].filter(Boolean).join(' • ') || '—';
    const qrSize = format === 'thermal58' ? 62 : format === 'a4' ? 66 : 78;
    const payUrl = buildCustomerPayUrl(c);

    const widthClass =
      format === 'thermal58'
        ? 'w-[228px]'
        : format === 'a4'
          ? 'w-full'
          : 'w-[328px] max-w-full';

    return (
      <div
        key={`${keyPrefix}-${c.customerId}`}
        className={`sticker-card ${widthClass} bg-white text-slate-900 rounded-xl border-2 border-dashed border-slate-400 shadow-sm overflow-hidden`}
        style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
      >
        {/* Top Company Header */}
        <div
          className="bg-slate-900 text-white px-3 py-2.5 flex items-center justify-between gap-2"
          style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={brandLogo}
              alt={companyName}
              onError={() => {
                if (!isDefaultMugdhoLogo) setLogoBroken(true);
              }}
              className={`w-6 h-6 rounded object-contain p-0.5 shrink-0 ${
                isDefaultMugdhoLogo ? 'bg-slate-800/90' : 'bg-white'
              }`}
            />
            <span className="font-bold text-xs tracking-wide leading-normal break-words">
              {companyName}
            </span>
          </div>
          <span className="inline-block text-[11px] font-mono leading-[1.35] bg-white/15 px-2 py-0.5 rounded font-semibold shrink-0 whitespace-nowrap">
            {displayCode}
          </span>
        </div>

        {/* Sticker Body */}
        <div className="p-2.5 sm:p-3 space-y-2">
          <div className="flex items-center justify-between gap-2.5">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div>
                <div className="text-[10px] text-slate-500 font-semibold leading-snug">
                  {copy.idLabel}
                </div>
                <div className="text-xs sm:text-sm font-extrabold font-mono leading-normal text-slate-900 break-all">
                  {displayCode}
                </div>
              </div>

              <div>
                <div className="text-[10px] text-slate-500 font-semibold leading-snug">
                  {copy.planLabel}
                </div>
                <div className="text-xs font-bold leading-normal text-emerald-700 break-words">
                  {planDisplay}
                </div>
              </div>

              {showUsername && c.username && (
                <div>
                  <div className="text-[10px] text-slate-500 font-semibold leading-snug">
                    {copy.userLabel}
                  </div>
                  <div className="text-[11px] font-mono font-semibold leading-normal text-slate-800 break-all">
                    {c.username}
                  </div>
                </div>
              )}

              {!hidePassword && showPassword && c.password && (
                <div>
                  <div className="text-[10px] text-slate-500 font-semibold leading-snug">
                    {copy.passLabel}
                  </div>
                  <div className="text-[11px] font-mono font-semibold leading-normal text-slate-800 break-all">
                    {c.password}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col items-center gap-1 shrink-0">
              <QrCodeSvg value={payUrl} size={qrSize} />
              <span className="text-[10px] font-bold leading-snug text-slate-700 text-center">
                {copy.scanTitle}
              </span>
            </div>
          </div>

          {showPayInstructions && (
            <div
              className="rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1.5 text-[10px] text-slate-700 leading-relaxed font-medium"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
            >
              {copy.payGuide}
            </div>
          )}

          {/* Support Helpline Footer */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] text-slate-500 font-semibold leading-snug">
                {copy.helplineLabel}
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-blue-700 font-mono leading-normal break-all">
                {helpline || '—'}
              </div>
            </div>
            <span
              className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold leading-[1.35] shrink-0 whitespace-nowrap"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
            >
              {copy.badge}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (!previewRef.current || isGeneratingPdf) return;
    const cardEls = Array.from(
      previewRef.current.querySelectorAll<HTMLElement>('.sticker-card')
    );
    if (cardEls.length === 0) return;

    setIsGeneratingPdf(true);
    try {
      const [{ jsPDF }, html2canvasMod] = await Promise.all([
        import('jspdf'),
        import('html2canvas'),
      ]);
      const html2canvas = html2canvasMod.default;
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const captured: Array<{ dataUrl: string; w: number; h: number }> = [];
      for (const el of cardEls) {
        const canvas = await html2canvas(el, {
          scale: 3,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
        });
        captured.push({
          dataUrl: canvas.toDataURL('image/png'),
          w: canvas.width,
          h: canvas.height,
        });
      }

      if (format === 'a4') {
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const marginX = 10;
        const marginY = 10;
        const gapX = 6;
        const gapY = 6;
        const cardWidthMm = (pageW - marginX * 2 - gapX) / 2;
        let cursorY = marginY;

        for (let i = 0; i < captured.length; i += 2) {
          const left = captured[i];
          const right = captured[i + 1];
          const leftH = (left.h * cardWidthMm) / left.w;
          const rightH = right ? (right.h * cardWidthMm) / right.w : 0;
          const rowH = Math.max(leftH, rightH);

          if (cursorY + rowH > pageH - marginY && cursorY > marginY) {
            doc.addPage('a4', 'portrait');
            cursorY = marginY;
          }

          doc.addImage(left.dataUrl, 'PNG', marginX, cursorY, cardWidthMm, leftH);
          if (right) {
            doc.addImage(
              right.dataUrl,
              'PNG',
              marginX + cardWidthMm + gapX,
              cursorY,
              cardWidthMm,
              rightH
            );
          }
          cursorY += rowH + gapY;
        }

        const tag =
          customers.length === 1
            ? formatCustomerIdDisplay(customers[0].customerCode || customers[0].customerId)
            : `${customers.length}-customers`;
        doc.save(`router-sticker-${tag}-a4.pdf`);
      } else {
        const rollWidth = format === 'thermal58' ? 58 : 80;
        const padX = 2;
        const padY = 2;
        const printWidth = rollWidth - padX * 2;
        const firstHeight = Math.max(36, (captured[0].h * printWidth) / captured[0].w + padY * 2);
        const firstOrient = rollWidth > firstHeight ? 'landscape' : 'portrait';

        const doc = new jsPDF({
          orientation: firstOrient,
          unit: 'mm',
          format: [rollWidth, firstHeight],
        });

        captured.forEach((item, idx) => {
          const cardH = (item.h * printWidth) / item.w;
          const pageH = Math.max(36, cardH + padY * 2);
          const orient = rollWidth > pageH ? 'landscape' : 'portrait';
          if (idx > 0) {
            doc.addPage([rollWidth, pageH], orient);
          }
          doc.addImage(item.dataUrl, 'PNG', padX, padY, printWidth, cardH);
        });

        const tag =
          customers.length === 1
            ? formatCustomerIdDisplay(customers[0].customerCode || customers[0].customerId)
            : `${customers.length}-customers`;
        doc.save(`router-sticker-${tag}-${format}.pdf`);
      }

      toast.success('Router sticker PDF downloaded');
    } catch {
      toast.error('Failed to generate PDF. Please try Print instead.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const pageCss =
    format === 'thermal58'
      ? '@page { size: 58mm auto; margin: 2mm; }'
      : format === 'thermal80'
        ? '@page { size: 80mm auto; margin: 3mm; }'
        : '@page { size: A4 portrait; margin: 8mm; }';

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[94dvh] sm:max-h-[90dvh] overflow-hidden min-w-0"
          >
            {/* Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-lg shrink-0">
                  <QrCode className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    Router Sticker Print
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {customers.length === 1
                      ? `${customers[0].fullName} • Ready for router sticker`
                      : `${customers.length} customers selected for sticker print`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close sticker print modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Controls Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Print Size</span>
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'thermal80', label: '80mm' },
                        { id: 'thermal58', label: '58mm' },
                        { id: 'a4', label: 'A4 Grid' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFormat(opt.id)}
                        className={`px-2 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          format === opt.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Sticker Language</span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'bn', label: 'বাংলা' },
                        { id: 'en', label: 'English' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLang(opt.id)}
                        className={`px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          lang === opt.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <PhoneCall className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Support Helpline</span>
                  </label>
                  <input
                    type="text"
                    value={customHelpline}
                    onChange={(e) => setCustomHelpline(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-medium"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <div
                  onClick={() => setShowUsername((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                >
                  <ModernCheckbox
                    checked={showUsername}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(checked) => setShowUsername(checked)}
                    ariaLabel="Show Username on sticker"
                  />
                  <span>Show Username</span>
                </div>

                {!hidePassword && (
                  <div
                    onClick={() => setShowPassword((v) => !v)}
                    className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                  >
                    <ModernCheckbox
                      checked={showPassword}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(checked) => setShowPassword(checked)}
                      ariaLabel="Show Password on sticker"
                    />
                    <span>Show Password</span>
                  </div>
                )}

                <div
                  onClick={() => setShowPayInstructions((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                >
                  <ModernCheckbox
                    checked={showPayInstructions}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(checked) => setShowPayInstructions(checked)}
                    ariaLabel="Show Payment Instructions"
                  />
                  <span>Show Payment Instructions</span>
                </div>
              </div>

              {/* Live Sticker Preview Box */}
              <div
                ref={previewRef}
                className="rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 flex justify-center"
              >
                {format === 'a4' ? (
                  <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {customers.map((c) => renderStickerCard(c, 'preview'))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    {customers.map((c) => renderStickerCard(c, 'preview'))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isGeneratingPdf}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={isGeneratingPdf}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <FileDown className={`w-4 h-4 ${isGeneratingPdf ? 'animate-bounce' : ''}`} />
                <span>{isGeneratingPdf ? 'Creating PDF...' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={isGeneratingPdf}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>
                  {customers.length > 1
                    ? `Print ${customers.length} Stickers`
                    : 'Print Sticker'}
                </span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Dedicated Print-Only Portal attached directly to body */}
      {createPortal(
        <div className="router-sticker-print-portal">
          <style>{`
            .router-sticker-print-portal { display: none; }
            @media print {
              ${pageCss}
              body > *:not(.router-sticker-print-portal) {
                display: none !important;
              }
              .router-sticker-print-portal {
                display: block !important;
                background: #ffffff !important;
                color: #0f172a !important;
                width: 100% !important;
              }
              .router-sticker-print-grid {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 8mm;
              }
              .router-sticker-print-stack {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 4mm;
              }
            }
          `}</style>
          <div
            className={
              format === 'a4'
                ? 'router-sticker-print-grid'
                : 'router-sticker-print-stack'
            }
          >
            {customers.map((c) => renderStickerCard(c, 'print'))}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
