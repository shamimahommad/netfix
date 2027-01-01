import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  User,
  Phone,
  Mail,
  CreditCard,
  MapPin,
  Server,
  Eye,
  EyeOff,
  Save,
  Plus,
  X,
  ArrowLeft,
  BadgeInfo,
  Lock,
  Network,
  Calendar,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import { customersService } from '@/services/customers.service';
import { CustomerDetailResponse } from '@/types/customer.types';
import { serviceAreaService } from '@/services/service-area.service';
import { ServiceArea, SubArea } from '@/types/service-area.types';
import { networkPackagesService } from '@/services/network-packages.service';
import { NetworkPackage } from '@/types/network.types';
import { BD_DISTRICTS, getThanaNamesForDistrict } from '@/data/bd-districts-thanas';
import { useToastContext } from '@/contexts/ToastContext';
import { usePermissions } from '@/hooks/usePermissions';
import { navigateBack } from '@/lib/navigation';

type TabKey = 'identity' | 'network' | 'billing' | 'location';

const inputClass =
  'w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium';

const inputWithIconClass =
  'w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium';

const readOnlyInputClass =
  'w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-medium text-sm';

const labelClass = 'block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1';

export default function EditCustomerPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToastContext();
  const {
    canEditCustomer,
    canChangePackage,
    canChangeZone,
    pppoeStaticIp,
    pppoeBindMac,
    pppoeChangeUsername,
    hideCustomerPassword,
  } = usePermissions();

  const [customerData, setCustomerData] = useState<CustomerDetailResponse['data'] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('identity');

  const [areas, setAreas] = useState<ServiceArea[]>([]);
  const [subAreas, setSubAreas] = useState<SubArea[]>([]);
  const [packages, setPackages] = useState<NetworkPackage[]>([]);
  const [isAddAreaModalOpen, setIsAddAreaModalOpen] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [isCreatingArea, setIsCreatingArea] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    alternatePhone: '',
    email: '',
    nationalId: '',
    dob: '',
    installationAddress: '',
    billingAddress: '',
    internalNotes: '',

    district: '',
    thana: '',
    area: '',
    subArea: '',
    postalCode: '',

    protocol: 'pppoe',
    username: '',
    password: '',
    routerName: '',
    ipAddress: '',
    macAddress: '',
    deviceVendor: '',

    planId: '',
    packageName: '',
    planPrice: 0,
    billingCycle: 'monthly',
    clientCategory: 'prepaid',
    billingStatus: 'Paid',
    status: 'active',
    connectionDate: '',
  });

  useEffect(() => {
    if (id) {
      loadCustomerDetail();
      loadAreas();
      loadPackages();
    }
  }, [id]);

  const loadAreas = async () => {
    try {
      const response = await serviceAreaService.listAreas();
      setAreas(response.data || []);
    } catch (err) {
      console.error('Failed to load areas:', err);
    }
  };

  const loadPackages = async () => {
    try {
      const res = await networkPackagesService.list({ limit: 100 });
      setPackages(res.data || []);
    } catch (err) {
      console.error('Failed to load packages:', err);
    }
  };

  const loadCustomerDetail = async () => {
    if (!id) return;
    setIsLoading(true);
    setError(null);

    try {
      const response = await customersService.getCustomerDetail(id);
      const data = response.data;
      setCustomerData(data);

      const cust = data.customer;
      const net = data.network;
      const srv = data.service;
      const bil = data.billing;

      setFormData({
        fullName: cust.fullName || '',
        phone: cust.phone || (cust as any).mobileNumber || '',
        alternatePhone: cust.alternatePhone || '',
        email: cust.email || '',
        nationalId: cust.nationalId || '',
        dob: cust.dob ? cust.dob.split('T')[0] : '',
        installationAddress: cust.installationAddress || '',
        billingAddress: cust.billingAddress || cust.installationAddress || '',
        internalNotes: cust.internalNotes || '',

        district: cust.district || (cust as any).city || '',
        thana: cust.thana || (cust as any).stateProvince || '',
        area: cust.area || '',
        subArea: cust.subArea || '',
        postalCode: cust.postalCode || '',

        protocol: net.protocolType || 'pppoe',
        username: net.username || '',
        password: net.password || '',
        routerName: net.serverName || 'Core Router',
        ipAddress: net.ipAddress || '',
        macAddress: net.macAddress || net.activeMacAddress || '',
        deviceVendor: net.deviceVendor || '',

        planId: '',
        packageName: srv.packageName || '',
        planPrice: bil.planPrice || (srv as any).price || 0,
        billingCycle: srv.billingCycle || 'monthly',
        clientCategory: ((cust as any).clientCategory || (cust as any).customerCategory || 'prepaid').toLowerCase(),
        billingStatus: bil.billingStatus || (cust as any).billingStatus || 'Paid',
        status: ['active', 'suspended', 'cancelled', 'terminated', 'pending_activation'].includes((cust.status || '').toLowerCase())
          ? cust.status
          : 'active',
        connectionDate: cust.connectionDate ? cust.connectionDate.split('T')[0] : '',
      });
    } catch (err: any) {
      setError(err.message || 'Failed to load customer details.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const matchedArea = areas.find(
      (a) => a.name.toLowerCase() === formData.area.trim().toLowerCase()
    );
    if (!matchedArea) {
      setSubAreas([]);
      return;
    }
    serviceAreaService
      .listSubAreas(matchedArea.serviceAreaId)
      .then((res) => setSubAreas(res.data || []))
      .catch(() => setSubAreas([]));
  }, [formData.area, areas]);

  const handleAddArea = async () => {
    if (!newAreaName.trim()) return;
    setIsCreatingArea(true);
    try {
      await serviceAreaService.createArea({ name: newAreaName.trim() });
      toast.success(`Area "${newAreaName.trim()}" added successfully`);
      setFormData((prev) => ({ ...prev, area: newAreaName.trim() }));
      setNewAreaName('');
      setIsAddAreaModalOpen(false);
      await loadAreas();
    } catch (err: any) {
      toast.error(err.message || 'Failed to create area');
    } finally {
      setIsCreatingArea(false);
    }
  };

  const handlePackageSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    const pkg = packages.find((p) => String(p.id) === selectedId);
    if (pkg) {
      setFormData((prev) => ({
        ...prev,
        planId: String(pkg.id),
        packageName: pkg.name,
        planPrice: pkg.price,
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        planId: '',
      }));
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!id) return;

    if (!canEditCustomer && !canChangePackage && !canChangeZone && !pppoeStaticIp && !pppoeBindMac && !pppoeChangeUsername) {
      toast.error('Permission denied: You do not have permission to edit customer details');
      return;
    }

    const originalUsername = (customerData?.network?.username || '').trim();
    const trimmedUsername = formData.username.trim();
    const isUsernameChanged = pppoeChangeUsername && trimmedUsername !== originalUsername;

    if (isUsernameChanged && (!trimmedUsername || /\s/.test(trimmedUsername))) {
      toast.error('PPPoE Secret Username cannot be empty or contain spaces');
      setActiveTab('network');
      return;
    }

    if (canEditCustomer && !formData.fullName.trim()) {
      toast.error('Customer Full Name is required');
      setActiveTab('identity');
      return;
    }
    if (canEditCustomer && !formData.phone.trim()) {
      toast.error('Mobile Phone number is required');
      setActiveTab('identity');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const payload: any = {};

      if (canEditCustomer) {
        payload.fullName = formData.fullName.trim();
        payload.phone = formData.phone.trim();
        payload.alternatePhone = formData.alternatePhone.trim() || undefined;
        payload.email = formData.email.trim() || undefined;
        payload.nationalId = formData.nationalId.trim() || undefined;
        payload.dob = formData.dob || undefined;
        payload.installationAddress = formData.installationAddress.trim() || undefined;
        payload.billingAddress = formData.billingAddress.trim() || undefined;
        payload.internalNotes = formData.internalNotes.trim() || undefined;
        payload.postalCode = formData.postalCode.trim() || undefined;
        payload.password =
          !hideCustomerPassword && formData.password && formData.password.trim() !== '••••••••'
            ? formData.password.trim()
            : undefined;
        payload.status = formData.status;
        payload.clientCategory = formData.clientCategory;
        payload.connectionDate = formData.connectionDate || undefined;
      }

      if (canChangeZone) {
        payload.district = formData.district.trim() || undefined;
        payload.thana = formData.thana.trim() || undefined;
        payload.area = formData.area.trim() || undefined;
        payload.subArea = formData.subArea.trim() || undefined;
      }

      if (pppoeBindMac) {
        payload.macAddress = formData.macAddress.trim() || undefined;
      }

      if (pppoeStaticIp) {
        payload.ipAddress = formData.ipAddress.trim() || undefined;
      }

      if (canChangePackage && formData.planId) {
        payload.planId = formData.planId;
      }

      if (isUsernameChanged) {
        payload.username = trimmedUsername;
      }

      const res = await customersService.updateCustomer(id, payload);
      toast.success(
        res?.queuedForRouterSync
          ? (res.message || 'Customer updated. Router is offline, so PPPoE rename is queued for cron sync.')
          : 'Customer profile updated successfully'
      );
      navigate(`/dashboard/customers/view/${id}`);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Failed to update customer.';
      setError(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="w-full min-w-0 min-h-[65vh] flex flex-col items-center justify-center p-6 space-y-3">
        <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Loading customer profile...</p>
      </div>
    );
  }

  if (error && !customerData) {
    return (
      <div className="w-full min-w-0 space-y-6">
        <PageHeader
          icon={<User className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
          title="Edit Customer"
          subtitle="Modify customer profile, network credentials, and billing details"
          backTo="/dashboard/customers"
          actions={
            <button
              type="button"
              onClick={() => navigateBack(navigate, '/dashboard/customers')}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors inline-flex items-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          }
        />
        <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-2xl p-5 sm:p-6 shadow-sm text-rose-700 dark:text-rose-300">
          <p className="font-bold text-base mb-1">Failed to Load Customer</p>
          <p className="text-sm">{error}</p>
        </div>
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'identity', label: 'Identity & Contact', icon: <User className="w-4 h-4" /> },
    { key: 'network', label: 'Network & MikroTik', icon: <Server className="w-4 h-4" /> },
    { key: 'billing', label: 'Package & Billing', icon: <CreditCard className="w-4 h-4" /> },
    { key: 'location', label: 'Location & Area', icon: <MapPin className="w-4 h-4" /> },
  ];

  const getStatusBadgeClass = (status: string) => {
    switch (status.toLowerCase()) {
      case 'paid':
      case 'active':
        return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      case 'due':
        return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      case 'expired':
        return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
      case 'suspended':
        return 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800';
      default:
        return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  };

  const customerCodeLabel = customerData?.customer?.customerCode || (customerData?.customer?.customerId ? `#${customerData.customer.customerId}` : '');
  const cancelTarget = id ? `/dashboard/customers/view/${id}` : '/dashboard/customers';

  return (
    <div className="w-full min-w-0 space-y-4">
      {/* Page Header */}
      <PageHeader
        icon={<User className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title={`Edit Customer${formData.fullName ? ` — ${formData.fullName}` : ''}`}
        subtitle="Update subscriber profile, PPPoE credentials, service package, and coverage details"
        backTo={cancelTarget}
        badge={
          <div className="flex items-center gap-2">
            {customerCodeLabel && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                ID: {customerCodeLabel}
              </span>
            )}
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getStatusBadgeClass(formData.billingStatus)}`}>
              {formData.billingStatus}
            </span>
          </div>
        }
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate(cancelTarget)}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={isSaving || !formData.fullName.trim() || !formData.phone.trim()}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              {isSaving ? (
                <div className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        }
      />

      {/* Error Banner */}
      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-center justify-between">
          <span className="font-medium">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-1.5 shadow-sm flex flex-wrap items-center gap-1.5">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Form Container */}
      <form onSubmit={handleSave} className="space-y-4">
        {/* TAB 1: IDENTITY & CONTACT */}
        {activeTab === 'identity' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Personal Profile & Contact Information
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Primary subscriber name, phone numbers, identification, and billing or connection addresses
                </p>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                <span className="text-red-500 font-semibold">*</span> Required fields
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              <div>
                <label className={labelClass}>
                  Full Name <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    required
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    className={inputWithIconClass}
                    placeholder="e.g. John Doe"
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>
                  Primary Mobile Phone <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Phone className="w-4 h-4" />
                  </span>
                  <input
                    type="tel"
                    required
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className={`${inputWithIconClass} font-mono`}
                    placeholder="01XXXXXXXXX"
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Alternate Phone / WhatsApp</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Phone className="w-4 h-4" />
                  </span>
                  <input
                    type="tel"
                    value={formData.alternatePhone}
                    onChange={(e) => setFormData({ ...formData, alternatePhone: e.target.value })}
                    className={`${inputWithIconClass} font-mono`}
                    placeholder="Optional secondary number"
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Email Address</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4" />
                  </span>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className={inputWithIconClass}
                    placeholder="customer@domain.com"
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>National ID (NID) / Passport No</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <BadgeInfo className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    value={formData.nationalId}
                    onChange={(e) => setFormData({ ...formData, nationalId: e.target.value })}
                    className={`${inputWithIconClass} font-mono`}
                    placeholder="NID or Smart Card No"
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Date of Birth</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <input
                    type="date"
                    value={formData.dob}
                    onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                    className={inputWithIconClass}
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Installation / Connection Address</label>
                <textarea
                  rows={2}
                  value={formData.installationAddress}
                  onChange={(e) => setFormData({ ...formData, installationAddress: e.target.value })}
                  className={`${inputClass} resize-none overflow-hidden`}
                  placeholder="House, Road, Apartment, Area"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Billing Address
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, billingAddress: formData.installationAddress })}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Copy from Installation
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={formData.billingAddress}
                  onChange={(e) => setFormData({ ...formData, billingAddress: e.target.value })}
                  className={`${inputClass} resize-none overflow-hidden`}
                  placeholder="Billing address if different"
                />
              </div>

              <div>
                <label className={labelClass}>Internal Notes & Remarks</label>
                <textarea
                  rows={2}
                  value={formData.internalNotes}
                  onChange={(e) => setFormData({ ...formData, internalNotes: e.target.value })}
                  className={`${inputClass} resize-none overflow-hidden`}
                  placeholder="Special instructions, optical readings, or notes"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: NETWORK & MIKROTIK */}
        {activeTab === 'network' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Network Credentials & MikroTik Configuration
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                PPPoE secret credentials, hardware MAC binding, static IP assignments, and router routing
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              <div>
                <label className={labelClass}>Connection Protocol</label>
                <div className={`${readOnlyInputClass} font-mono flex items-center gap-2`}>
                  <Network className="w-4 h-4 text-slate-400" />
                  <span>{formData.protocol.toUpperCase()}</span>
                </div>
              </div>

              <div>
                <label className={labelClass}>Assigned MikroTik Router / NAS</label>
                <div className={`${readOnlyInputClass} flex items-center gap-2`}>
                  <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>{formData.routerName || 'Core MikroTik Router'}</span>
                </div>
              </div>

              <div>
                <label className={labelClass}>PPPoE Secret Username</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    {pppoeChangeUsername ? <User className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  </span>
                  <input
                    type="text"
                    readOnly={!pppoeChangeUsername}
                    tabIndex={pppoeChangeUsername ? 0 : -1}
                    value={formData.username}
                    onChange={(e) => {
                      if (!pppoeChangeUsername) return;
                      setFormData({ ...formData, username: e.target.value.replace(/\s+/g, '') });
                    }}
                    placeholder="Enter PPPoE secret username"
                    className={`${pppoeChangeUsername ? inputWithIconClass : `${readOnlyInputClass} pl-10`} font-mono`}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {pppoeChangeUsername
                    ? 'Renames secret on router & disconnects active session (queued for cron if router is offline)'
                    : 'Locked to preserve active session binding'}
                </p>
              </div>

              <div>
                <label className={labelClass}>PPPoE Password</label>
                <div className="relative">
                  <input
                    type={!hideCustomerPassword && showPassword ? 'text' : 'password'}
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    disabled={!canEditCustomer || hideCustomerPassword}
                    className={`${!canEditCustomer || hideCustomerPassword ? readOnlyInputClass : inputClass} pr-10 font-mono`}
                    placeholder={hideCustomerPassword ? 'Hidden by permission' : 'Enter new password'}
                  />
                  {!hideCustomerPassword && (
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Syncs secret password directly to router
                </p>
              </div>

              <div>
                <label className={labelClass}>Remote / Static IP Address</label>
                <input
                  type="text"
                  value={formData.ipAddress}
                  onChange={(e) => setFormData({ ...formData, ipAddress: e.target.value })}
                  disabled={!pppoeStaticIp}
                  placeholder="e.g. 192.168.10.50 (Optional)"
                  className={`${pppoeStaticIp ? inputClass : readOnlyInputClass} font-mono`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Customer Router MAC Address
                  </label>
                  {formData.deviceVendor && formData.deviceVendor !== 'Unknown' && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                      {formData.deviceVendor}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={formData.macAddress}
                  onChange={(e) => setFormData({ ...formData, macAddress: e.target.value })}
                  disabled={!pppoeBindMac}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className={`${pppoeBindMac ? inputClass : readOnlyInputClass} font-mono uppercase`}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Caller-ID binding & OLT ONU match
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PACKAGE & BILLING */}
        {activeTab === 'billing' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Package Plan & Billing Setup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Bandwidth profile assignment, billing cycle configuration, and account standing
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              <div>
                <label className={labelClass}>Package Plan</label>
                <select value={formData.planId} onChange={handlePackageSelect} disabled={!canChangePackage} className={canChangePackage ? inputClass : readOnlyInputClass}>
                  <option value="">Current: {formData.packageName || 'Select Package'}</option>
                  {packages.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.name}{pkg.serverName ? ` (${pkg.serverName})` : ''} — ৳{pkg.price}/month
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Monthly Subscription Fee (BDT)</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 font-bold text-sm">
                    ৳
                  </span>
                  <input
                    type="number"
                    value={formData.planPrice}
                    readOnly
                    tabIndex={-1}
                    className={`${readOnlyInputClass} pl-9 font-mono font-bold`}
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Billing Cycle</label>
                <select
                  value={formData.billingCycle}
                  onChange={(e) => setFormData({ ...formData, billingCycle: e.target.value })}
                  className={inputClass}
                >
                  <option value="monthly">Monthly Calendar Cycle</option>
                  <option value="custom">Day-based / Custom Period</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Connection Activation Date</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <input
                    type="date"
                    value={formData.connectionDate}
                    onChange={(e) => setFormData({ ...formData, connectionDate: e.target.value })}
                    className={inputWithIconClass}
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Billing Status</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    value={formData.billingStatus}
                    readOnly
                    disabled
                    tabIndex={-1}
                    className={`${readOnlyInputClass} pl-10 font-semibold`}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Updated automatically via Recharge / Renew or Invoice payments
                </p>
              </div>

              <div>
                <label className={labelClass}>Customer Category (Automation Rule)</label>
                <select
                  value={formData.clientCategory}
                  onChange={(e) => setFormData({ ...formData, clientCategory: e.target.value })}
                  className={inputClass}
                >
                  <option value="prepaid">Prepaid (Standard Expiry Cutoff)</option>
                  <option value="postpaid">Postpaid (Standard Billing Cycle)</option>
                  <option value="vip">VIP (Auto-Cutoff Protected / Extra Grace)</option>
                  <option value="free">Free (Active Forever — No Billing Expiry)</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Account Status</label>
                <select
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  className={inputClass}
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: LOCATION & AREA */}
        {activeTab === 'location' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Service Area & Geographical Hierarchy
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Zone assignment, district, thana, and distribution sub-areas
                </p>
              </div>
              {canChangeZone && (
              <button
                type="button"
                onClick={() => setIsAddAreaModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors self-start sm:self-auto"
              >
                <Plus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>New Area</span>
              </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              <div>
                <label className={labelClass}>District (City)</label>
                <select
                  value={formData.district}
                  onChange={(e) => setFormData({ ...formData, district: e.target.value, thana: '' })}
                  disabled={!canChangeZone}
                  className={canChangeZone ? inputClass : readOnlyInputClass}
                >
                  <option value="">Select District</option>
                  {formData.district &&
                    !BD_DISTRICTS.some((d) => d.districtEn.toLowerCase() === formData.district.toLowerCase()) && (
                      <option value={formData.district}>{formData.district}</option>
                    )}
                  {BD_DISTRICTS.map((d) => (
                    <option key={d.districtEn} value={d.districtEn}>
                      {d.districtEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Thana (Upazila)</label>
                <select
                  value={formData.thana}
                  onChange={(e) => setFormData({ ...formData, thana: e.target.value })}
                  disabled={!canChangeZone || (!formData.district && !formData.thana)}
                  className={canChangeZone ? inputClass : readOnlyInputClass}
                >
                  <option value="">{formData.district ? 'Select Thana' : 'Select District first'}</option>
                  {formData.thana &&
                    !getThanaNamesForDistrict(formData.district).some(
                      (t) => t.toLowerCase() === formData.thana.toLowerCase()
                    ) && <option value={formData.thana}>{formData.thana}</option>}
                  {formData.district &&
                    getThanaNamesForDistrict(formData.district).map((thanaName) => (
                      <option key={thanaName} value={thanaName}>
                        {thanaName}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Service Area</label>
                <select
                  value={formData.area}
                  onChange={(e) => setFormData({ ...formData, area: e.target.value, subArea: '' })}
                  disabled={!canChangeZone}
                  className={canChangeZone ? inputClass : readOnlyInputClass}
                >
                  <option value="">Select Service Area</option>
                  {formData.area &&
                    !areas.some((a) => a.name.toLowerCase() === formData.area.toLowerCase()) && (
                      <option value={formData.area}>{formData.area}</option>
                    )}
                  {areas.map((a) => (
                    <option key={a.serviceAreaId} value={a.name}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Sub Area</label>
                {subAreas.length > 0 ? (
                  <select
                    value={formData.subArea}
                    onChange={(e) => setFormData({ ...formData, subArea: e.target.value })}
                    disabled={!canChangeZone}
                    className={canChangeZone ? inputClass : readOnlyInputClass}
                  >
                    <option value="">Select Sub Area</option>
                    {formData.subArea &&
                      !subAreas.some((sa) => sa.name.toLowerCase() === formData.subArea.toLowerCase()) && (
                        <option value={formData.subArea}>{formData.subArea}</option>
                      )}
                    {subAreas.map((sa) => (
                      <option key={sa.subAreaId} value={sa.name}>
                        {sa.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={formData.subArea}
                    onChange={(e) => setFormData({ ...formData, subArea: e.target.value })}
                    disabled={!canChangeZone}
                    placeholder="e.g. Block C, Sector 4"
                    className={canChangeZone ? inputClass : readOnlyInputClass}
                  />
                )}
              </div>

              <div>
                <label className={labelClass}>Postal Code</label>
                <input
                  type="text"
                  value={formData.postalCode}
                  onChange={(e) => setFormData({ ...formData, postalCode: e.target.value })}
                  placeholder="e.g. 1205"
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
          </div>
        )}
      </form>

      {/* Add Service Area Modal */}
      {isAddAreaModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto border border-slate-200/80 dark:border-slate-800">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Add New Service Area</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Create a coverage zone for customer assignment</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddAreaModalOpen(false);
                  setNewAreaName('');
                }}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div>
                <label className={labelClass}>
                  Area Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newAreaName.trim()) {
                      e.preventDefault();
                      handleAddArea();
                    }
                  }}
                  placeholder="e.g. Dhanmondi 27, Banani DOHS"
                  className={inputClass}
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddAreaModalOpen(false);
                    setNewAreaName('');
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddArea}
                  disabled={isCreatingArea || !newAreaName.trim()}
                  className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  {isCreatingArea ? 'Creating...' : 'Create Area'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
