import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Mail,
  Phone,
  PhoneCall,
  MapPin,
  Image as ImageIcon,
  Upload,
  Save,
  RotateCcw,
  Lock,
  X,
  AlertCircle,
  User,
  Key,
  ShieldCheck,
  CreditCard,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { useToastContext } from '@/contexts/ToastContext';
import { companyService } from '@/services/company.service';
import { CompanyProfile } from '@/types/company.types';
import { useAuthStore } from '@/stores/authStore';
import { authService, MeResponse } from '@/services/auth.service';

type LogoSlotKey = 'logo' | 'logo_dark' | 'logo_invoice' | 'logo_hotspot';

const LOGO_SLOTS: {
  key: LogoSlotKey;
  urlField: keyof CompanyProfile;
  title: string;
  hint: string;
  previewBg: string;
  sampleSrc: string;
  sampleBadge: string;
  isDarkPreview?: boolean;
}[] = [
  {
    key: 'logo',
    urlField: 'logo_url',
    title: 'Primary / Light Logo',
    hint: 'Light headers, sidebar & default fallback (e.g. 512×512 PNG)',
    previewBg: 'bg-slate-50 border-slate-200',
    sampleSrc: '/logo-icon.svg',
    sampleBadge: '1:1 Square',
  },
  {
    key: 'logo_dark',
    urlField: 'logo_dark_url',
    title: 'Dark Mode Logo',
    hint: 'Light/white logo for dark cards & portals (PNG)',
    previewBg: 'bg-[#0b0f17] border-slate-800',
    sampleSrc: '/logo-dark.svg',
    sampleBadge: 'White / Dark BG',
    isDarkPreview: true,
  },
  {
    key: 'logo_invoice',
    urlField: 'logo_invoice_url',
    title: 'Invoice & Print Logo',
    hint: 'Wide horizontal wordmark for invoices (e.g. 400×120 PNG)',
    previewBg: 'bg-white border-slate-200',
    sampleSrc: '/logo-light.svg',
    sampleBadge: 'Wide 3:1',
  },
  {
    key: 'logo_hotspot',
    urlField: 'logo_hotspot_url',
    title: 'Hotspot Captive Portal Logo',
    hint: 'Bright square emblem for Wi-Fi login & cards (e.g. 256×256)',
    previewBg: 'bg-gradient-to-br from-[#0f172a] via-[#13222e] to-[#0b0f17] border-slate-800',
    sampleSrc: '/logo-icon.svg',
    sampleBadge: 'Portal 1:1',
    isDarkPreview: true,
  },
];

const getUserTypeLabel = (userType: string | undefined): string => {
  if (!userType) return '—';
  const t = userType.toLowerCase();
  if (t === 'saas') return 'SaaS Administrator';
  if (t === 'isp') return 'ISP / Tenant';
  if (t === 'customer') return 'Customer';
  return userType;
};

export default function CompanyProfilePage() {
  const navigate = useNavigate();
  const toast = useToastContext();
  const { user, setUser, balance, refreshMe, updateBranding, impersonated, impersonatedBy } = useAuthStore();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);

  // Company Form Fields
  const [companyName, setCompanyName] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [address, setAddress] = useState('');
  const [canEditName, setCanEditName] = useState(false);

  // Administrator Personal Form Fields
  const [adminFirstName, setAdminFirstName] = useState('');
  const [adminLastName, setAdminLastName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');

  // Multi-variant Logo Upload State
  const [logoFiles, setLogoFiles] = useState<Partial<Record<LogoSlotKey, File>>>({});
  const [logoPreviews, setLogoPreviews] = useState<Partial<Record<LogoSlotKey, string>>>({});
  const [logoRemovals, setLogoRemovals] = useState<Partial<Record<LogoSlotKey, boolean>>>({});
  const [logoErrors, setLogoErrors] = useState<Partial<Record<LogoSlotKey, string>>>({});
  const fileInputRefs = useRef<Partial<Record<LogoSlotKey, HTMLInputElement | null>>>({});

  useEffect(() => {
    loadAllData();
  }, []);

  const clearPendingLogos = () => {
    setLogoFiles({});
    setLogoPreviews({});
    setLogoRemovals({});
    setLogoErrors({});
    LOGO_SLOTS.forEach(({ key }) => {
      const el = fileInputRefs.current[key];
      if (el) el.value = '';
    });
  };

  const loadAllData = async () => {
    setLoading(true);
    clearPendingLogos();

    try {
      // 1. Fetch Company Profile
      const compRes = await companyService.getProfile();
      if (compRes.success && compRes.data) {
        const d = compRes.data;
        setCompanyProfile(d);
        setCompanyName(d.company_name || '');
        setCompanyEmail(d.company_email || '');
        setOwnerPhone(d.owner_phone || '');
        setSupportPhone(d.support_phone || '');
        setAddress(d.address || '');
        setCanEditName(Boolean(d.can_edit_name));
      }

      // 2. Fetch Administrator Profile
      await refreshMe();
      const meData = await authService.getMe();
      if (meData) {
        setMe(meData);
        setAdminFirstName(meData.first_name || user?.first_name || '');
        setAdminLastName(meData.last_name || user?.last_name || '');
        setAdminEmail(meData.email || user?.email || '');
        setAdminPhone((meData as any).phone || (user as any)?.phone || '');
      }
    } catch (err: any) {
      console.error('Failed to load profile data:', err);
      const msg = err?.response?.data?.message || err?.message || 'Failed to load profile data.';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSlotFileChange = (slotKey: LogoSlotKey, e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoErrors((prev) => ({ ...prev, [slotKey]: undefined }));
    const file = e.target.files?.[0];
    if (!file) return;

    const maxBytes = 300 * 1024;
    if (file.size > maxBytes) {
      const currentKb = (file.size / 1024).toFixed(1);
      setLogoErrors((prev) => ({
        ...prev,
        [slotKey]: `Size (${currentKb} KB) exceeds 300 KB limit.`,
      }));
      if (fileInputRefs.current[slotKey]) fileInputRefs.current[slotKey]!.value = '';
      return;
    }

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!validTypes.includes(file.type)) {
      setLogoErrors((prev) => ({
        ...prev,
        [slotKey]: 'Allowed formats: PNG, JPG, WEBP, GIF.',
      }));
      if (fileInputRefs.current[slotKey]) fileInputRefs.current[slotKey]!.value = '';
      return;
    }

    setLogoFiles((prev) => ({ ...prev, [slotKey]: file }));
    setLogoRemovals((prev) => ({ ...prev, [slotKey]: false }));
    const reader = new FileReader();
    reader.onload = () => {
      setLogoPreviews((prev) => ({ ...prev, [slotKey]: reader.result as string }));
    };
    reader.readAsDataURL(file);
  };

  const handleClearSlot = (slotKey: LogoSlotKey) => {
    const hasPending = Boolean(logoFiles[slotKey]);
    if (hasPending) {
      setLogoFiles((prev) => ({ ...prev, [slotKey]: undefined }));
      setLogoPreviews((prev) => ({ ...prev, [slotKey]: undefined }));
      setLogoErrors((prev) => ({ ...prev, [slotKey]: undefined }));
      if (fileInputRefs.current[slotKey]) fileInputRefs.current[slotKey]!.value = '';
      return;
    }
    setLogoRemovals((prev) => ({ ...prev, [slotKey]: true }));
  };

  const hasAnyLogoError = LOGO_SLOTS.some(({ key }) => Boolean(logoErrors[key]));

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (hasAnyLogoError) return;

    setSaving(true);
    try {
      const compRes = await companyService.updateProfile({
        company_name: canEditName ? companyName : undefined,
        company_email: companyEmail,
        owner_phone: ownerPhone,
        support_phone: supportPhone,
        address: address,
        logo: logoFiles.logo ?? null,
        logo_dark: logoFiles.logo_dark ?? null,
        logo_invoice: logoFiles.logo_invoice ?? null,
        logo_hotspot: logoFiles.logo_hotspot ?? null,
        remove_logo: Boolean(logoRemovals.logo),
        remove_logo_dark: Boolean(logoRemovals.logo_dark),
        remove_logo_invoice: Boolean(logoRemovals.logo_invoice),
        remove_logo_hotspot: Boolean(logoRemovals.logo_hotspot),
      });

      if (compRes.success && compRes.data) {
        setCompanyProfile(compRes.data);
        clearPendingLogos();

        // Immediately update global auth store so sidebar/topbar/portals update live
        updateBranding({
          tenant_name: compRes.data.company_name,
          tenant_logo: compRes.data.logo_url,
          tenant_logo_dark: compRes.data.logo_dark_url ?? null,
          tenant_logo_invoice: compRes.data.logo_invoice_url ?? null,
          tenant_logo_hotspot: compRes.data.logo_hotspot_url ?? null,
        });
      }

      if (adminFirstName.trim()) {
        try {
          const authRes = await authService.updateProfile({
            first_name: adminFirstName.trim(),
            last_name: adminLastName.trim(),
            email: adminEmail.trim(),
            phone: adminPhone.trim(),
          });

          if (authRes.user && user) {
            setUser({
              ...user,
              ...authRes.user,
            });
          }
        } catch (authErr) {
          console.warn('Personal profile update note:', authErr);
        }
      }

      await refreshMe();
      toast.success('Company profile updated successfully');
    } catch (err: any) {
      console.error('Failed to update company profile:', err);
      const msg = err?.response?.data?.message || err?.message || 'Failed to update company profile';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const currentDisplayLogo = logoPreviews.logo || (logoRemovals.logo ? null : companyProfile?.logo_url);
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || companyName || 'Admin';
  const userTypeLabel = getUserTypeLabel(user?.user_type);

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={<Building2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="Company Profile"
        subtitle="Manage company information, contact details, support numbers, and administrator account"
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/dashboard/change-password')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-sm font-semibold shadow-xs transition-colors"
            >
              <Key className="w-4 h-4 text-slate-500" />
              <span>Change Password</span>
            </button>
            <button
              type="button"
              onClick={loadAllData}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-sm font-semibold shadow-xs transition-colors disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4 text-slate-500" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={() => handleSubmit()}
              disabled={saving || hasAnyLogoError}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm hover:shadow transition-all active:scale-95 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save</span>
                </>
              )}
            </button>
          </div>
        }
      />

      {impersonated && impersonatedBy && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-sm font-medium">
          You are currently viewing as this user. Exit impersonation via the user menu in the top bar.
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-16 flex flex-col items-center justify-center shadow-sm">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          <p className="mt-4 text-sm font-medium text-slate-500 dark:text-slate-400">Loading company details...</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Top Organization Overview Banner */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-16 h-16 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                {currentDisplayLogo ? (
                  <img
                    src={currentDisplayLogo}
                    alt={companyName}
                    className="max-h-12 max-w-full object-contain p-1"
                  />
                ) : (
                  <span className="text-xl font-bold text-blue-600 dark:text-blue-400">
                    {(companyName || 'S')[0].toUpperCase()}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 truncate">
                    {companyName}
                  </h2>
                </div>
                <div className="mt-1 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                  <span>Code: <strong className="text-slate-700 dark:text-slate-300 font-semibold">{companyProfile?.tenant_code || '1002'}</strong></span>
                  <span>•</span>
                  <span>Admin ID: <strong className="text-slate-700 dark:text-slate-300 font-semibold">#{user?.user_id}</strong></span>
                  <span>•</span>
                  <span>Type: <strong className="text-slate-700 dark:text-slate-300 font-semibold">{userTypeLabel}</strong></span>
                </div>
              </div>
            </div>

            {/* Quick Balance or Action */}
            {(user?.user_type === 'isp' || user?.user_type === 'tenant') && balance != null && (
              <div className="flex items-center gap-3 bg-blue-50/70 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800/40 px-4 py-2.5 rounded-xl shrink-0 self-start sm:self-auto">
                <CreditCard className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <div className="text-[11px] font-medium text-blue-600 dark:text-blue-300">Account Balance</div>
                  <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                    ৳{Number(balance).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Left 2 Columns: Company Setup + Administrator Profile */}
            <div className="lg:col-span-2 space-y-6">
              
              {/* Card 1: Company Setup */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Company Setup
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Primary ISP organization identity and administrative contacts
                  </p>
                </div>

                {/* Company Name */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Company Name
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={companyName}
                      disabled={!canEditName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g. Your ISP Name"
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all ${
                        !canEditName
                          ? 'bg-slate-100/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-not-allowed font-medium'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500'
                      }`}
                    />
                    {!canEditName && (
                      <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-0.5">
                    <AlertCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    Company name can only be changed by a super-admin.
                  </p>
                </div>

                {/* Company Email */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Company Email
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </span>
                    <input
                      type="email"
                      value={companyEmail}
                      onChange={(e) => setCompanyEmail(e.target.value)}
                      placeholder="info@yourisp.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      required
                    />
                  </div>
                </div>

                {/* Owner Phone No & Support No */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Owner Phone No */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Owner Phone No
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Phone className="w-4 h-4" />
                      </span>
                      <input
                        type="tel"
                        value={ownerPhone}
                        onChange={(e) => setOwnerPhone(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      />
                    </div>
                  </div>

                  {/* Support No */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Support No
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <PhoneCall className="w-4 h-4" />
                      </span>
                      <input
                        type="tel"
                        value={supportPhone}
                        onChange={(e) => setSupportPhone(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      />
                    </div>
                  </div>
                </div>

                {/* Address */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Address
                  </label>
                  <div className="relative">
                    <span className="absolute top-3 left-3.5 pointer-events-none text-slate-400">
                      <MapPin className="w-4 h-4" />
                    </span>
                    <textarea
                      rows={3}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Enter office address"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Card 2: Administrator Profile Details */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Administrator Account
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Personal profile and credentials of the logged-in administrator
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* First Name */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      First Name
                    </label>
                    <input
                      type="text"
                      value={adminFirstName}
                      onChange={(e) => setAdminFirstName(e.target.value)}
                      placeholder="First Name"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  {/* Last Name */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Last Name
                    </label>
                    <input
                      type="text"
                      value={adminLastName}
                      onChange={(e) => setAdminLastName(e.target.value)}
                      placeholder="Last Name"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Admin Email */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Admin Email
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-4 h-4" />
                      </span>
                      <input
                        type="email"
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@mugdho.net"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      />
                    </div>
                  </div>

                  {/* Admin Phone */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Admin Phone
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Phone className="w-4 h-4" />
                      </span>
                      <input
                        type="tel"
                        value={adminPhone}
                        onChange={(e) => setAdminPhone(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Account: <strong className="text-slate-900 dark:text-slate-100 font-bold">{fullName}</strong></span>
                  </div>
                  <div>
                    Username: <strong className="text-slate-900 dark:text-slate-100 font-semibold">{me?.username || user?.email || 'admin'}</strong>
                  </div>
                </div>
              </div>

            </div>

            {/* Right 1 Column: Company Logo & Security Actions */}
            <div className="space-y-6">
              
              {/* Card 3: Brand Logos & Context Variants */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Brand Logos
                    </h2>
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                      Max 300 KB
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Upload tailored logos for light UI, dark mode, invoices &amp; Wi-Fi portal
                  </p>
                </div>

                <div className="space-y-4">
                  {LOGO_SLOTS.map((slot) => {
                    const savedVal = (companyProfile?.[slot.urlField] as string | null | undefined) || null;
                    const displaySrc =
                      logoPreviews[slot.key] || (logoRemovals[slot.key] ? null : savedVal);
                    const pendingFile = logoFiles[slot.key];
                    const errMsg = logoErrors[slot.key];

                    return (
                      <div
                        key={slot.key}
                        className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5 bg-slate-50/40 dark:bg-slate-950/40"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {slot.title}
                              </p>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {slot.sampleBadge}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {slot.hint}
                            </p>
                          </div>
                          {(displaySrc || pendingFile) && (
                            <button
                              type="button"
                              onClick={() => handleClearSlot(slot.key)}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors shrink-0"
                              title={pendingFile ? 'Cancel selection' : 'Remove logo'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div
                          className={`relative w-full h-24 rounded-xl border border-dashed flex items-center justify-center p-2.5 overflow-hidden ${slot.previewBg}`}
                        >
                          {displaySrc ? (
                            <img
                              src={displaySrc}
                              alt={`${slot.title} preview`}
                              className="max-h-14 max-w-full object-contain"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-1.5 w-full">
                              <span
                                className={`absolute top-1.5 right-2 px-1.5 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase border ${
                                  slot.isDarkPreview
                                    ? 'bg-white/10 text-slate-200 border-white/15'
                                    : 'bg-slate-200/80 text-slate-600 border-slate-300/70'
                                }`}
                              >
                                Sample
                              </span>
                              <img
                                src={slot.sampleSrc}
                                alt={`${slot.title} sample`}
                                className="max-h-11 max-w-[170px] object-contain opacity-80"
                              />
                              <span
                                className={`text-[10px] font-medium ${
                                  slot.isDarkPreview ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                {slot.key === 'logo'
                                  ? 'Example style — upload your own'
                                  : 'Sample guide — uses Primary if empty'}
                              </span>
                            </div>
                          )}
                        </div>

                        <input
                          ref={(el) => {
                            fileInputRefs.current[slot.key] = el;
                          }}
                          type="file"
                          accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
                          onChange={(e) => handleSlotFileChange(slot.key, e)}
                          className="hidden"
                          id={`company-${slot.key}-file`}
                        />

                        <div className="flex items-center gap-2">
                          <label
                            htmlFor={`company-${slot.key}-file`}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors shrink-0"
                          >
                            <Upload className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                            <span>{displaySrc ? 'Replace' : 'Upload'}</span>
                          </label>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex-1">
                            {pendingFile ? pendingFile.name : logoRemovals[slot.key] ? 'Marked for removal' : 'PNG, JPG, WEBP'}
                          </span>
                        </div>

                        {errMsg && (
                          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                            {errMsg}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Card 4: Security & Password */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Security
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Manage administrative login credentials and password
                  </p>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Keep your account secure by using a strong, unique password.
                </p>

                <button
                  type="button"
                  onClick={() => navigate('/dashboard/change-password')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-xs transition-colors"
                >
                  <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Change Password</span>
                </button>
              </div>

            </div>

          </div>

          {/* Footer Save Row */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={loadAllData}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              Reset
            </button>
            <button
              type="submit"
              disabled={saving || hasAnyLogoError}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
