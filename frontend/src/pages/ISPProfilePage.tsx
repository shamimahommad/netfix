import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { navigateBack } from '@/lib/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Building2,
  Mail,
  Phone,
  Calendar,
  Map,
  Activity,
  CreditCard,
  MessageSquare,
  ChevronDown,
  Save,
  AlertCircle,
  Loader2,
  Server,
  Radio,
  Users,
  Key,
  Edit,
  LogIn,
  CheckCircle2,
  RefreshCw,
  Sliders,
  Globe,
  Layers,
  Clock,
  Database,
  HardDrive,
  Zap,
  ShieldCheck,
  Copy,
  Hash,
  Share2,
  Sparkles,
  Eye,
  EyeOff,
  X,
  Wifi,
} from 'lucide-react';
import api from '@/lib/api';
import { networkService, WinboxAccessResponse } from '@/services/network.service';
import RemoteWinboxModal from '@/components/network/RemoteWinboxModal';
import { getCustomerViewTemplate, setCustomerViewTemplate, CustomerViewTemplate } from '@/lib/customerViewTemplate';
import { tenantProfileService } from '@/services/tenant-profile.service';
import { useToastContext } from '@/contexts/ToastContext';
import { useTenantStore } from '@/stores/tenantStore';
import {
  TenantProfile,
  PaymentGatewayConfig,
  BkashCredentials,
  SmsProvider,
  TenantDeviceItem,
  TenantUserItem,
} from '@/types/tenant-profile.types';
import { LogStorageMode, PppoeSyncMode } from '@/types/tenant.types';
import { SortableTableHeader } from '@/components/common';
import { useTableSort } from '@/hooks/useTableSort';

type ProfileTab = 'network' | 'limits' | 'features' | 'payment' | 'sms' | 'users' | 'logs';

const itemUp = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

export default function ISPProfilePage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const toast = useToastContext();
  const { setSelectedTenant } = useTenantStore();

  const [profile, setProfile] = useState<TenantProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active Tab
  const [activeTab, setActiveTab] = useState<ProfileTab>('network');

  // Feature toggles state
  const [features, setFeatures] = useState({
    mapEnabled: false,
    hotspotEnabled: false,
    smsEnabled: true,
    customerPortalEnabled: true,
    resellerEnabled: true,
  });
  const [customerViewLayout, setCustomerViewLayout] = useState<CustomerViewTemplate>(() => getCustomerViewTemplate(tenantId));
  const [isSavingFeatures, setIsSavingFeatures] = useState(false);

  // Limits state
  const [limitsForm, setLimitsForm] = useState({
    maxCustomers: 5000,
    maxRouters: 10,
    maxOlts: 5,
    maxUsers: 50,
  });
  const [isSavingLimits, setIsSavingLimits] = useState(false);

  // Payment gateways state
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewayConfig[]>([
    { gateway: 'bkash', isEnabled: false, credentials: {} },
    { gateway: 'surjopay', isEnabled: false, credentials: {} },
    { gateway: 'ssl', isEnabled: false, credentials: {} },
  ]);
  const [isSavingPaymentGateways, setIsSavingPaymentGateways] = useState(false);
  const [expandedGateway, setExpandedGateway] = useState<string | null>(null);
  const [showTestAmountModal, setShowTestAmountModal] = useState(false);
  const [testAmount, setTestAmount] = useState<string>('100');
  const [showGatewaySelectModal, setShowGatewaySelectModal] = useState(false);
  const [testProcessingGateway, setTestProcessingGateway] = useState<string | null>(null);

  // SMS gateway state
  const [smsProviders, setSmsProviders] = useState<SmsProvider[]>([]);
  const [smsGateway, setSmsGateway] = useState({
    providerName: '',
    isEnabled: false,
    credentials: {} as Record<string, any>,
  });
  const [isSavingSmsGateway, setIsSavingSmsGateway] = useState(false);
  const [showSmsTestModal, setShowSmsTestModal] = useState(false);
  const [testSmsNumber, setTestSmsNumber] = useState('');
  const [isSendingTestSms, setIsSendingTestSms] = useState(false);

  // Edit Tenant Info Modal
  const [showEditTenantModal, setShowEditTenantModal] = useState(false);
  const [isSavingTenantInfo, setIsSavingTenantInfo] = useState(false);
  const [tenantEditForm, setTenantEditForm] = useState({
    tenantName: '',
    businessEmail: '',
    businessPhone: '',
    businessAddress: '',
    countryCode: 'BD',
    status: 'active',
  });

  // Reset Admin Password Modal
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // Syslog & Sync Tiered Policy Form
  const [logPolicyForm, setLogPolicyForm] = useState<{
    logStorageMode: LogStorageMode;
    logRetentionDays: number;
    maxLiveLogs: number;
    pppoeSyncMode: PppoeSyncMode;
  }>({
    logStorageMode: 'short_term_redis',
    logRetentionDays: 365,
    maxLiveLogs: 1000,
    pppoeSyncMode: 'polling_5m',
  });
  const [isSavingLogPolicy, setIsSavingLogPolicy] = useState(false);

  // Network Device (Router / OLT) Credentials, View & Edit Modal State (SaaS Admin Only)
  const [revealedPasswords, setRevealedPasswords] = useState<Record<number, boolean>>({});
  const [viewingDevice, setViewingDevice] = useState<{ kind: 'router' | 'olt'; device: TenantDeviceItem } | null>(null);
  const [viewModalShowPassword, setViewModalShowPassword] = useState(false);
  const [editingDevice, setEditingDevice] = useState<{ kind: 'router' | 'olt'; device: TenantDeviceItem } | null>(null);
  const [editModalShowPassword, setEditModalShowPassword] = useState(false);
  const [showWinboxModal, setShowWinboxModal] = useState(false);
  const [winboxTargetRouter, setWinboxTargetRouter] = useState<TenantDeviceItem | null>(null);
  const [isOpeningWinbox, setIsOpeningWinbox] = useState(false);
  const [isClosingWinbox, setIsClosingWinbox] = useState(false);
  const [isSyncingWinbox, setIsSyncingWinbox] = useState(false);
  const [winboxModalData, setWinboxModalData] = useState<WinboxAccessResponse | null>(null);
  const [isSavingDevice, setIsSavingDevice] = useState(false);
  const [isTestingDevice, setIsTestingDevice] = useState(false);
  const [deviceTestResult, setDeviceTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [syncingOltIds, setSyncingOltIds] = useState<Record<number, boolean>>({});
  const [isSyncingAllOlts, setIsSyncingAllOlts] = useState(false);
  const [oltSyncProgress, setOltSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [editDeviceForm, setEditDeviceForm] = useState({
    deviceName: '',
    vendor: 'mikrotik',
    connectionMode: 'direct' as 'direct' | 'vpn_tunnel',
    managementIp: '',
    dnsName: '',
    managementPort: '8728',
    winboxPort: '8291',
    webPort: '80',
    apiType: 'api' as 'api' | 'api-ssl' | 'rest',
    apiUsername: '',
    apiPassword: '',
    snmpCommunity: 'public',
    snmpPort: '161',
    ponType: 'GPON',
    totalPonPorts: '8',
  });

  const {
    sortConfig: routerSort,
    handleSort: handleRouterSort,
    sortedRows: sortedRouters,
  } = useTableSort(profile?.routers || []);
  const {
    sortConfig: oltSort,
    handleSort: handleOltSort,
    sortedRows: sortedOlts,
  } = useTableSort(profile?.olts || []);
  const {
    sortConfig: userSort,
    handleSort: handleUserSort,
    sortedRows: sortedUsers,
  } = useTableSort(profile?.users || []);

  useEffect(() => {
    if (tenantId) {
      loadProfile();
    }
  }, [tenantId]);

  const loadProfile = async (isManualRefresh = false) => {
    if (!tenantId) return;

    if (isManualRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);

    try {
      const [response, providersRes] = await Promise.all([
        tenantProfileService.getTenantProfile(tenantId),
        tenantProfileService.getSmsProviders().catch(() => ({ success: true, data: [] as SmsProvider[] })),
      ]);

      if (providersRes?.data) setSmsProviders(providersRes.data);

      const pData = response.data;
      setProfile(pData);

      // Populate Edit Form
      if (pData.tenant) {
        setTenantEditForm({
          tenantName: pData.tenant.tenantName || '',
          businessEmail: pData.tenant.businessEmail || '',
          businessPhone: pData.tenant.businessPhone || '',
          businessAddress: pData.tenant.businessAddress || '',
          countryCode: pData.tenant.countryCode || 'BD',
          status: pData.tenant.status || 'active',
        });
      }

      // Populate Limits
      const l = pData.limits || pData.tenant?.limits;
      if (l) {
        setLimitsForm({
          maxCustomers: l.maxCustomers || 5000,
          maxRouters: l.maxRouters || 10,
          maxOlts: l.maxOlts || 5,
          maxUsers: l.maxUsers || 50,
        });
      }

      // Feature toggles
      if (pData.settings) {
        setFeatures({
          mapEnabled: Boolean(pData.settings.mapEnabled),
          hotspotEnabled: Boolean(pData.settings.hotspotEnabled),
          smsEnabled: pData.settings.smsEnabled ?? true,
          customerPortalEnabled: pData.settings.customerPortalEnabled ?? true,
          resellerEnabled: pData.settings.resellerEnabled ?? true,
        });
      }
      setCustomerViewLayout(getCustomerViewTemplate(tenantId));

      // Payment gateways
      const gateways: PaymentGatewayConfig[] = [
        { gateway: 'bkash', isEnabled: false, credentials: {} },
        { gateway: 'surjopay', isEnabled: false, credentials: {} },
        { gateway: 'ssl', isEnabled: false, credentials: {} },
      ];

      if (Array.isArray(pData.paymentGateways)) {
        pData.paymentGateways.forEach((pg) => {
          const index = gateways.findIndex((g) => g.gateway === pg.gateway);
          if (index !== -1) {
            gateways[index] = {
              gateway: pg.gateway,
              isEnabled: pg.isEnabled,
              credentials: pg.credentials || {},
            };
          }
        });
      }
      setPaymentGateways(gateways);

      // SMS gateway
      if (Array.isArray(pData.smsGateways) && pData.smsGateways.length > 0) {
        const sms = pData.smsGateways[0];
        setSmsGateway({
          providerName: sms.providerName,
          isEnabled: sms.isEnabled,
          credentials: sms.credentials || {},
        });
      }

      // Syslog & Sync Policy
      if (pData.tenant) {
        const tAny = pData.tenant as any;
        const rawDays = Number(tAny.logRetentionDays ?? tAny.log_retention_days ?? 365);
        setLogPolicyForm({
          logStorageMode: tAny.logStorageMode || tAny.log_storage_mode || 'short_term_redis',
          logRetentionDays: rawDays > 0 ? rawDays : 365,
          maxLiveLogs: Number(tAny.maxLiveLogs ?? tAny.max_live_logs ?? 1000),
          pppoeSyncMode: tAny.pppoeSyncMode || tAny.pppoe_sync_mode || 'polling_5m',
        });
      }
    } catch (err: any) {
      console.error('Error loading tenant profile:', err);
      const msg = err.response?.data?.message || err.message || 'Failed to load ISP profile';
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  const handleImpersonateLogin = () => {
    if (!profile?.tenant) return;
    setSelectedTenant(profile.tenant);
    navigate('/dashboard');
  };

  const handleSaveFeatures = async () => {
    if (!tenantId) return;
    setIsSavingFeatures(true);
    try {
      await tenantProfileService.updateTenantFeatures(tenantId, features);
      setCustomerViewTemplate(customerViewLayout, tenantId);
      toast.success('Feature toggles and UI layout updated successfully');
      loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update features');
    } finally {
      setIsSavingFeatures(false);
    }
  };

  const handleSaveLimits = async () => {
    if (!tenantId) return;
    setIsSavingLimits(true);
    try {
      await tenantProfileService.updateTenantLimits(tenantId, limitsForm);
      toast.success('Plan quotas and limits updated successfully');
      loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update limits');
    } finally {
      setIsSavingLimits(false);
    }
  };

  const handleSaveLogPolicy = async () => {
    if (!tenantId) return;
    setIsSavingLogPolicy(true);
    try {
      await tenantProfileService.updateLogPolicy(tenantId, logPolicyForm);
      toast.success('Log storage policy updated successfully');
      loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update log storage policy');
    } finally {
      setIsSavingLogPolicy(false);
    }
  };

  const handleSaveTenantInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId) return;
    setIsSavingTenantInfo(true);
    try {
      await tenantProfileService.updateTenantDetails(tenantId, tenantEditForm);
      toast.success('ISP details updated successfully');
      setShowEditTenantModal(false);
      loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update ISP details');
    } finally {
      setIsSavingTenantInfo(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId || !newAdminPassword.trim()) return;
    setIsResettingPassword(true);
    try {
      await tenantProfileService.resetAdminPassword(tenantId, newAdminPassword.trim());
      toast.success('Admin password reset successfully');
      setShowResetPasswordModal(false);
      setNewAdminPassword('');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to reset admin password');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const updateGatewayCredentials = (gateway: string, key: string, value: any) => {
    setPaymentGateways((prev) =>
      prev.map((g) => {
        if (g.gateway === gateway) {
          return {
            ...g,
            credentials: {
              ...g.credentials,
              [key]: value,
            },
          };
        }
        return g;
      }),
    );
  };

  const handleSavePaymentGateways = async () => {
    if (!tenantId) return;
    setIsSavingPaymentGateways(true);
    try {
      await tenantProfileService.updatePaymentGateways(tenantId, { gateways: paymentGateways });
      toast.success('Payment gateways updated successfully');
      loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to save payment gateways');
    } finally {
      setIsSavingPaymentGateways(false);
    }
  };

  const updateSmsCredentials = (key: string, value: any) => {
    setSmsGateway((prev) => ({
      ...prev,
      credentials: {
        ...prev.credentials,
        [key]: value,
      },
    }));
  };

  const handleSaveSmsGateway = async () => {
    if (!tenantId) return;
    setIsSavingSmsGateway(true);
    try {
      await tenantProfileService.updateSmsGateway(tenantId, {
        providerName: smsGateway.providerName,
        isEnabled: smsGateway.isEnabled,
        credentials: smsGateway.credentials,
      });
      toast.success('SMS gateway updated successfully');
      loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to save SMS gateway');
    } finally {
      setIsSavingSmsGateway(false);
    }
  };

  const handleSendTestSms = async () => {
    if (!tenantId || !testSmsNumber.trim()) {
      toast.error('Please enter a mobile number');
      return;
    }
    setIsSendingTestSms(true);
    try {
      const res = await tenantProfileService.sendSmsTest(tenantId, testSmsNumber.trim());
      toast.success(res.message || 'Test SMS sent successfully');
      setShowSmsTestModal(false);
      setTestSmsNumber('');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to send test SMS');
    } finally {
      setIsSendingTestSms(false);
    }
  };

  const enabledGateways = paymentGateways.filter((g) => g.isEnabled);

  const openTestFlow = () => {
    if (enabledGateways.length === 0) {
      toast.error('Enable and save at least one payment gateway first');
      return;
    }
    setShowTestAmountModal(true);
  };

  const handlePayNowFromAmountModal = () => {
    const amount = parseFloat(testAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    setShowTestAmountModal(false);
    setShowGatewaySelectModal(true);
  };

  const handleTestGateway = async (gateway: string) => {
    if (!tenantId) return;
    const amount = parseFloat(testAmount);
    setTestProcessingGateway(gateway);
    try {
      const callbackURL = `${window.location.origin}/saas/tenants/${tenantId}/payment-callback`;
      const res = await tenantProfileService.testPaymentGateway(tenantId, gateway, amount, callbackURL);
      const url = res.payment_url || res.redirectURL || res.bkashURL;
      if (url) {
        window.location.href = url;
      } else {
        toast.error(`Failed to get checkout URL for ${gateway.toUpperCase()}`);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || `Failed to initiate ${gateway} test`);
    } finally {
      setTestProcessingGateway(null);
    }
  };

  const toggleRevealPassword = (deviceId: number) => {
    setRevealedPasswords((prev) => ({ ...prev, [deviceId]: !prev[deviceId] }));
  };

  const handleCopyCredential = async (value: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  const handleOpenViewDevice = (kind: 'router' | 'olt', device: TenantDeviceItem) => {
    setViewingDevice({ kind, device });
    setViewModalShowPassword(false);
  };

  const handleOpenEditDevice = (kind: 'router' | 'olt', device: TenantDeviceItem) => {
    setEditingDevice({ kind, device });
    setEditModalShowPassword(false);
    setDeviceTestResult(null);
    setEditDeviceForm({
      deviceName: device.deviceName || '',
      vendor: device.vendor || (kind === 'router' ? 'mikrotik' : 'vsol'),
      connectionMode: device.connectionMode === 'vpn_tunnel' ? 'vpn_tunnel' : 'direct',
      managementIp: device.managementIp || '',
      dnsName: device.dnsName || '',
      managementPort: String(device.managementPort ?? (kind === 'router' ? 8728 : 80)),
      winboxPort: String(device.winboxPort ?? 8291),
      webPort: String(device.webPort ?? 80),
      apiType: (device.apiType as 'api' | 'api-ssl' | 'rest') || 'api',
      apiUsername: device.apiUsername || '',
      apiPassword: device.apiPassword || '',
      snmpCommunity: device.snmpCommunity || 'public',
      snmpPort: String(device.snmpPort ?? 161),
      ponType: device.ponType || 'GPON',
      totalPonPorts: String(device.totalPonPorts ?? 8),
    });
  };

  const handleTestDevicePing = async () => {
    if (!editingDevice || !profile) return;
    const host = editDeviceForm.managementIp.trim();
    if (!host) {
      toast.error('Management IP / Host is required to test');
      return;
    }
    setIsTestingDevice(true);
    setDeviceTestResult(null);
    try {
      const res = await api.post(
        '/network/devices/test-connection',
        {
          testType: 'ping',
          deviceType: editingDevice.kind,
          vendor: editDeviceForm.vendor,
          managementIp: host,
          managementPort: parseInt(editDeviceForm.managementPort, 10) || undefined,
          winboxPort: editingDevice.kind === 'router' ? parseInt(editDeviceForm.winboxPort, 10) || undefined : undefined,
          webPort: parseInt(editDeviceForm.webPort, 10) || undefined,
          apiType: editingDevice.kind === 'router' ? editDeviceForm.apiType : undefined,
          apiUsername: editDeviceForm.apiUsername,
          apiPassword: editDeviceForm.apiPassword,
        },
        { params: { tenant_id: profile.tenant.tenantId } }
      );
      const data = res.data || {};
      const ok = Boolean(data.success);
      const msg = data.message || (ok ? 'Device reachable' : 'Device unreachable');
      setDeviceTestResult({ success: ok, message: msg });
      if (ok) toast.success(msg);
      else toast.error(msg);
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Connection test failed';
      setDeviceTestResult({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsTestingDevice(false);
    }
  };

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDevice || !profile) return;
    if (!editDeviceForm.deviceName.trim()) {
      toast.error('Device name is required');
      return;
    }

    setIsSavingDevice(true);
    try {
      const isRouter = editingDevice.kind === 'router';
      const payload: Record<string, any> = {
        deviceName: editDeviceForm.deviceName.trim(),
        vendor: editDeviceForm.vendor.trim(),
        dnsName: editDeviceForm.dnsName.trim(),
        managementPort: parseInt(editDeviceForm.managementPort, 10) || (isRouter ? 8728 : 80),
        webPort: parseInt(editDeviceForm.webPort, 10) || 80,
        apiUsername: editDeviceForm.apiUsername.trim(),
        apiPassword: editDeviceForm.apiPassword,
      };

      if (isRouter) {
        payload.connectionMode = editDeviceForm.connectionMode;
        if (editDeviceForm.connectionMode === 'direct') {
          payload.managementIp = editDeviceForm.managementIp.trim();
        }
        const parsedWp = parseInt(editDeviceForm.winboxPort, 10);
        payload.winboxPort = Number.isFinite(parsedWp) && parsedWp >= 1 && parsedWp <= 65535 ? parsedWp : null;
        payload.apiType = editDeviceForm.apiType;
      } else {
        payload.managementIp = editDeviceForm.managementIp.trim();
        payload.snmpCommunity = editDeviceForm.snmpCommunity.trim() || 'public';
        payload.snmpPort = parseInt(editDeviceForm.snmpPort, 10) || 161;
        payload.ponType = editDeviceForm.ponType || 'GPON';
        payload.totalPonPorts = parseInt(editDeviceForm.totalPonPorts, 10) || 8;
      }

      await api.put(
        `/network/devices/${editingDevice.device.networkDeviceId}`,
        payload,
        { params: { tenant_id: profile.tenant.tenantId } }
      );
      toast.success(`${isRouter ? 'Router' : 'OLT'} updated successfully`);
      setEditingDevice(null);
      await loadProfile(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update device');
    } finally {
      setIsSavingDevice(false);
    }
  };

  const renderCredentialCell = (d: TenantDeviceItem) => {
    const isShown = !!revealedPasswords[d.networkDeviceId];
    const hasPassword = Boolean(d.apiPassword);
    return (
      <div className="flex flex-col gap-1 min-w-[160px]">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-slate-400">User:</span>
          <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[115px]" title={d.apiUsername || ''}>
            {d.apiUsername || '—'}
          </span>
        </div>
        <div className="flex items-center gap-1 text-xs">
          <span className="text-slate-400">Pass:</span>
          <span className="font-mono text-slate-800 dark:text-slate-100 select-all truncate max-w-[100px]" title={isShown ? (d.apiPassword || '') : 'Hidden'}>
            {hasPassword ? (isShown ? d.apiPassword : '••••••••') : '—'}
          </span>
          {hasPassword && (
            <>
              <button
                type="button"
                onClick={() => toggleRevealPassword(d.networkDeviceId)}
                className="p-1 rounded-md text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title={isShown ? 'Hide Password' : 'Show Password'}
              >
                {isShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => handleCopyCredential(d.apiPassword || '', `${d.deviceName} password`)}
                className="p-1 rounded-md text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="Copy Password"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const handleOpenWinboxDevice = async (device: TenantDeviceItem) => {
    if (!profile) return;
    setWinboxTargetRouter(device);
    setShowWinboxModal(true);
    setIsOpeningWinbox(true);
    setWinboxModalData(null);
    try {
      const res = await networkService.winboxAccess(device.networkDeviceId, 'open', profile.tenant.tenantId);
      setWinboxModalData(res);
      if (res.success && !res.cachedFromDb) {
        loadProfile(true).catch(() => {});
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Unable to open Winbox access';
      setWinboxModalData({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsOpeningWinbox(false);
    }
  };

  const handleSyncWinboxDevice = async () => {
    if (!winboxTargetRouter || !profile) return;
    setIsSyncingWinbox(true);
    try {
      const res = await networkService.winboxAccess(winboxTargetRouter.networkDeviceId, 'sync', profile.tenant.tenantId);
      setWinboxModalData(res);
      if (res.success) {
        toast.success(res.message || 'Winbox rules & port synced');
        loadProfile(true).catch(() => {});
      } else {
        toast.error(res.message || 'Failed to sync Winbox rules');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to sync Winbox rules';
      setWinboxModalData({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsSyncingWinbox(false);
    }
  };

  const handleCloseWinboxDevice = async () => {
    if (!winboxTargetRouter || !profile) return;
    setIsClosingWinbox(true);
    try {
      const res = await networkService.winboxAccess(winboxTargetRouter.networkDeviceId, 'close', profile.tenant.tenantId);
      if (res.success) {
        toast.success(res.message || 'Remote Winbox port closed');
        setShowWinboxModal(false);
        setWinboxModalData(null);
        loadProfile(true).catch(() => {});
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to close Winbox port');
    } finally {
      setIsClosingWinbox(false);
    }
  };

  const syncOltAndWait = async (
    deviceId: number,
    activeTenantId: string | number
  ): Promise<{ success: boolean; totalOnus?: number; error?: string }> => {
    const startRes = await networkService.syncOlt(String(deviceId), activeTenantId);
    if (!startRes.isBackground && startRes.status !== 'running') {
      return {
        success: Boolean(startRes.success),
        totalOnus: startRes.data?.totalOnus ?? 0,
        error: startRes.success ? undefined : (startRes.message || 'Sync failed'),
      };
    }

    const deadline = Date.now() + 245000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2500));
      try {
        const statusRes = await networkService.getSyncStatus(String(deviceId), activeTenantId);
        const st = statusRes?.data?.status;
        if (st === 'completed') {
          return { success: true, totalOnus: statusRes.data?.totalOnus ?? 0 };
        }
        if (st === 'failed') {
          return { success: false, error: statusRes.data?.error || statusRes.data?.step || 'Hardware sync failed' };
        }
      } catch {
        // Ignore transient poll errors
      }
    }
    return { success: false, error: 'Hardware sync timed out' };
  };

  const handleSyncSingleOlt = async (device: TenantDeviceItem) => {
    if (!profile) return;
    const id = device.networkDeviceId;
    if (syncingOltIds[id] || isSyncingAllOlts) return;

    setSyncingOltIds((prev) => ({ ...prev, [id]: true }));
    toast.info(`${device.deviceName}: OLT sync started in background...`);
    try {
      const result = await syncOltAndWait(id, profile.tenant.tenantId);
      if (result.success) {
        toast.success(`${device.deviceName}: Synced (${result.totalOnus ?? 0} ONUs)`);
      } else {
        toast.error(`${device.deviceName}: ${result.error || 'Sync failed'}`);
      }
      await loadProfile(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || `Failed to sync ${device.deviceName}`);
    } finally {
      setSyncingOltIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleSyncAllTenantOlts = async () => {
    if (!profile || isSyncingAllOlts || olts.length === 0) return;
    const targetOlts = olts.filter((o) => o.status !== 'disabled');
    if (targetOlts.length === 0) {
      toast.error('No active OLT devices found for this ISP');
      return;
    }

    setIsSyncingAllOlts(true);
    setOltSyncProgress({ done: 0, total: targetOlts.length });
    toast.info(`Starting sync for ${targetOlts.length} OLT(s) of ${profile.tenant.tenantName}...`);

    let syncedCount = 0;
    let failedCount = 0;
    let totalOnus = 0;
    let cursor = 0;
    const concurrency = Math.min(4, targetOlts.length);

    const runWorker = async () => {
      while (cursor < targetOlts.length) {
        const current = targetOlts[cursor++];
        const devId = current.networkDeviceId;
        setSyncingOltIds((prev) => ({ ...prev, [devId]: true }));
        try {
          const res = await syncOltAndWait(devId, profile.tenant.tenantId);
          if (res.success) {
            syncedCount++;
            totalOnus += res.totalOnus ?? 0;
          } else {
            failedCount++;
          }
        } catch {
          failedCount++;
        } finally {
          setSyncingOltIds((prev) => {
            const next = { ...prev };
            delete next[devId];
            return next;
          });
          setOltSyncProgress((prev) => prev ? { ...prev, done: prev.done + 1 } : null);
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
      await loadProfile(true);
      if (failedCount === 0) {
        toast.success(`All ${syncedCount} OLTs synced cleanly (${totalOnus} ONUs total).`);
      } else if (syncedCount > 0) {
        toast.error(`Synced ${syncedCount}/${targetOlts.length} OLTs (${totalOnus} ONUs). ${failedCount} failed — check OLT credentials/connectivity.`);
      } else {
        toast.error(`All ${failedCount} OLT syncs failed. Please check credentials and connectivity.`);
      }
    } finally {
      setIsSyncingAllOlts(false);
      setOltSyncProgress(null);
      setSyncingOltIds({});
    }
  };

  const renderDeviceActionsCell = (kind: 'router' | 'olt', d: TenantDeviceItem) => (
    <div className="flex items-center justify-end gap-1.5">
      {kind === 'router' && (
        <button
          type="button"
          onClick={() => handleOpenWinboxDevice(d)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors"
          title="Open Winbox Access"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Winbox</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => handleOpenViewDevice(kind, d)}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition-colors"
        title="View Device Details"
      >
        <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        <span>View</span>
      </button>
      {kind === 'olt' && (
        <button
          type="button"
          disabled={Boolean(syncingOltIds[d.networkDeviceId]) || isSyncingAllOlts}
          onClick={() => handleSyncSingleOlt(d)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50"
          title="Sync OLT & ONUs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncingOltIds[d.networkDeviceId] ? 'animate-spin' : ''}`} />
          <span>{syncingOltIds[d.networkDeviceId] ? 'Syncing...' : 'Sync'}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => handleOpenEditDevice(kind, d)}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
        title="Edit Device"
      >
        <Edit className="w-3.5 h-3.5" />
        <span>Edit</span>
      </button>
    </div>
  );

  if (isLoading) {
    return (
      <div className="w-full flex flex-col items-center justify-center py-24 text-slate-500 dark:text-slate-400">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin mb-4" />
        <p className="text-sm font-medium">Loading ISP Profile & Telemetry...</p>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="w-full max-w-lg mx-auto py-16">
        <div className="rounded-2xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50 p-6 flex flex-col items-center gap-4 text-center">
          <AlertCircle className="w-12 h-12 text-red-500" />
          <h3 className="text-lg font-bold text-red-900 dark:text-red-200">Unable to Load ISP Profile</h3>
          <p className="text-sm text-red-700 dark:text-red-300">{error || 'Tenant not found'}</p>
          <div className="flex items-center gap-3 mt-2">
            <button
              onClick={() => navigate('/saas/tenants')}
              className="px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold"
            >
              Back to Tenants
            </button>
            <button
              onClick={() => loadProfile()}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { tenant } = profile;
  const routers = profile.routers || [];
  const olts = profile.olts || [];
  const users = profile.users || [];
  const stats = profile.stats || {
    totalCustomers: tenant.totalCustomers || 0,
    totalRouters: tenant.totalRouters || 0,
    totalOlts: olts.length,
    totalOnus: olts.reduce((sum, o) => sum + (o.totalOnus || 0), 0),
    totalResellers: 0,
  };

  const maxCustomers = limitsForm.maxCustomers || 5000;
  const customerPercent = Math.min(Math.round((stats.totalCustomers / maxCustomers) * 100), 100);

  return (
    <div className="w-full space-y-6">
      {/* Top Header Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4">
            <button
              onClick={() => navigateBack(navigate, '/saas/tenants')}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors shrink-0"
              title="Go back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-xl shadow-md shrink-0">
              {(tenant.tenantName || 'I').charAt(0).toUpperCase()}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 truncate">
                  {tenant.tenantName}
                </h1>
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600">
                  ID #{tenant.tenantCode}
                </span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                    tenant.status === 'active'
                      ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                      : tenant.status === 'trial'
                      ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
                      : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {tenant.status}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1.5 truncate max-w-[200px]">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {tenant.businessEmail}
                </span>
                {tenant.businessPhone && (
                  <span className="flex items-center gap-1.5 shrink-0">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {tenant.businessPhone}
                  </span>
                )}
                <span className="flex items-center gap-1.5 shrink-0">
                  <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {tenant.countryCode || 'BD'} · {tenant.currencyCode || 'BDT'}
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Joined {new Date(tenant.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          </div>

          {/* Header Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => loadProfile(true)}
              disabled={isRefreshing}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors disabled:opacity-50"
              title="Refresh profile data"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>

            <button
              onClick={() => setShowResetPasswordModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
            >
              <Key className="w-3.5 h-3.5 text-amber-500" />
              Reset Admin Password
            </button>

            <button
              onClick={() => setShowEditTenantModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
            >
              <Edit className="w-3.5 h-3.5 text-blue-500" />
              Edit ISP Info
            </button>

            <button
              onClick={handleImpersonateLogin}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm hover:shadow transition-all active:scale-95"
            >
              <LogIn className="w-4 h-4" />
              Login to Tenant
            </button>
          </div>
        </div>
      </div>

      {/* 5 Top Telemetry Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {/* Customers */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Customers</p>
          <div className="flex items-baseline justify-between mt-1">
            <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {stats.totalCustomers.toLocaleString()}
            </h4>
            <span className="text-[11px] font-semibold text-slate-400">/ {maxCustomers}</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-700 h-1.5 rounded-full mt-2 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                customerPercent > 90 ? 'bg-red-500' : customerPercent > 70 ? 'bg-amber-500' : 'bg-blue-600'
              }`}
              style={{ width: `${customerPercent}%` }}
            />
          </div>
        </div>

        {/* MikroTik Routers */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">MikroTik Routers</p>
            <Server className="w-4 h-4 text-blue-500" />
          </div>
          <div className="flex items-baseline justify-between mt-1">
            <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {routers.length}
            </h4>
            <span className="text-[11px] font-semibold text-slate-400">/ {limitsForm.maxRouters} max</span>
          </div>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-2 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            {routers.filter((r) => r.status === 'active').length} online nodes
          </p>
        </div>

        {/* OLT Devices */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">OLT Devices</p>
            <Radio className="w-4 h-4 text-purple-500" />
          </div>
          <div className="flex items-baseline justify-between mt-1">
            <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {olts.length}
            </h4>
            <span className="text-[11px] font-semibold text-slate-400">/ {limitsForm.maxOlts} max</span>
          </div>
          <p className="text-[11px] text-purple-600 dark:text-purple-400 font-medium mt-2">
            Fiber PON Nodes
          </p>
        </div>

        {/* Active ONUs */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Synced ONUs</p>
            <Layers className="w-4 h-4 text-emerald-500" />
          </div>
          <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {stats.totalOnus.toLocaleString()}
          </h4>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1">
            <Clock className="w-3 h-3 text-emerald-500" />
            Background cached
          </p>
        </div>

        {/* Staff & Admins */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Staff & Users</p>
            <Users className="w-4 h-4 text-amber-500" />
          </div>
          <div className="flex items-baseline justify-between mt-1">
            <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {users.length}
            </h4>
            <span className="text-[11px] font-semibold text-slate-400">/ {limitsForm.maxUsers} limit</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            Admins & Resellers
          </p>
        </div>
      </div>

      {/* Tabs Navigation Header */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-px overflow-x-auto">
        {[
          { id: 'network', label: 'Network Devices (MikroTik & OLT)', icon: Server, count: routers.length + olts.length },
          { id: 'limits', label: 'Plan Quotas & Limits', icon: Sliders },
          { id: 'features', label: 'Feature Toggles', icon: Activity },
          { id: 'payment', label: 'Payment Gateways', icon: CreditCard, count: enabledGateways.length },
          { id: 'sms', label: 'SMS Gateway', icon: MessageSquare },
          { id: 'users', label: 'Tenant Staff & Admins', icon: Users, count: users.length },
          { id: 'logs', label: 'Sync & Syslog Policy', icon: Database, badgeText: logPolicyForm.pppoeSyncMode === 'syslog_hybrid' ? 'Syslog Hybrid' : '5m Polling' },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as ProfileTab)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition-all whitespace-nowrap border-b-2 ${
                isActive
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-800'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isActive
                      ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {tab.count}
                </span>
              )}
              {tab.badgeText && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                    isActive
                      ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                      : tab.badgeText === 'VictoriaLogs'
                      ? 'bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                      : tab.badgeText === 'Disabled'
                      ? 'bg-slate-100 dark:bg-slate-700 text-slate-500'
                      : 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                  }`}
                >
                  {tab.badgeText}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Network Devices (MikroTik & OLT) */}
      {activeTab === 'network' && (
        <motion.div {...itemUp} className="space-y-6">
          {/* Section: MikroTik Routers */}
          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Server className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">MikroTik Routers</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Core routing & bandwidth shaping nodes</p>
                </div>
              </div>
              <button
                onClick={handleImpersonateLogin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Manage in Tenant
              </button>
            </div>

            <div className="overflow-x-auto">
              {routers.length === 0 ? (
                <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                  No MikroTik routers configured for this tenant yet.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 text-xs uppercase font-semibold border-b border-slate-200 dark:border-slate-700/80">
                    <tr>
                      <th className="py-3 px-3 text-center w-12">SL</th>
                      <SortableTableHeader label="Router Name" sortKey="deviceName" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <SortableTableHeader label="Device Code" sortKey="deviceCode" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <SortableTableHeader label="Management Host / IP" sortKey="managementIp" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <SortableTableHeader label="API Port" sortKey="managementPort" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <SortableTableHeader label="Winbox Port" sortKey="winboxPort" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <SortableTableHeader label="Customers" sortKey="totalCustomers" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <th className="py-3 px-4">API Credentials</th>
                      <SortableTableHeader label="Status" sortKey="status" currentSort={routerSort} onSort={handleRouterSort} className="py-3 px-4" />
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/80">
                    {sortedRouters.map((r, idx) => (
                      <tr key={r.networkDeviceId} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                        <td className="py-3 px-3 text-center font-mono text-xs text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {r.deviceName}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {r.deviceCode}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                          {r.managementIp || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 font-mono">
                          {r.managementPort}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 font-mono">
                          {r.winboxPort || 8291}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {r.totalCustomers || 0}
                        </td>
                        <td className="py-3 px-4">
                          {renderCredentialCell(r)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                              r.status === 'active'
                                ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                                : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {renderDeviceActionsCell('router', r)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Section: OLT Devices */}
          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <Radio className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">OLT Devices</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Optical line terminals & GPON/EPON telemetry</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {olts.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSyncAllTenantOlts}
                    disabled={isSyncingAllOlts}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold shadow-sm transition-all active:scale-95 disabled:opacity-60"
                    title="Sync all OLT devices for this ISP"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAllOlts ? 'animate-spin' : ''}`} />
                    <span>
                      {isSyncingAllOlts && oltSyncProgress
                        ? `Syncing (${oltSyncProgress.done}/${oltSyncProgress.total})...`
                        : 'Sync All OLTs'}
                    </span>
                  </button>
                )}
                <button
                  onClick={handleImpersonateLogin}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  View in OLT Page
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              {olts.length === 0 ? (
                <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                  No OLT devices registered for this tenant yet.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 text-xs uppercase font-semibold border-b border-slate-200 dark:border-slate-700/80">
                    <tr>
                      <th className="py-3 px-3 text-center w-12">SL</th>
                      <SortableTableHeader label="OLT Name" sortKey="deviceName" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <SortableTableHeader label="Vendor" sortKey="vendor" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <SortableTableHeader label="Management IP" sortKey="managementIp" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <SortableTableHeader label="PON Standard" sortKey="ponType" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <SortableTableHeader label="PON Ports" sortKey="totalPonPorts" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <SortableTableHeader label="Cached ONUs" sortKey="totalOnus" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <th className="py-3 px-4">API Credentials</th>
                      <SortableTableHeader label="Status" sortKey="status" currentSort={oltSort} onSort={handleOltSort} className="py-3 px-4" />
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/80">
                    {sortedOlts.map((o, idx) => (
                      <tr key={o.networkDeviceId} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                        <td className="py-3 px-3 text-center font-mono text-xs text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {o.deviceName}
                        </td>
                        <td className="py-3 px-4 text-xs uppercase font-bold text-slate-600 dark:text-slate-300">
                          {o.vendor}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                          {o.managementIp}:{o.managementPort}
                        </td>
                        <td className="py-3 px-4 text-xs font-bold uppercase text-purple-600 dark:text-purple-400">
                          {o.ponType || 'GPON'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {o.totalPonPorts || 8} Ports
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          {o.totalOnus || 0} ONUs
                        </td>
                        <td className="py-3 px-4">
                          {renderCredentialCell(o)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                              o.status === 'active'
                                ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                                : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {renderDeviceActionsCell('olt', o)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </motion.div>
      )}

      {/* Tab 2: Plan Quotas & Limits */}
      {activeTab === 'limits' && (
        <motion.div {...itemUp} className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-blue-600" />
              Tenant Resource Limits & Quotas
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enforce maximum customers, network devices, and reseller user accounts allowed on this ISP plan
            </p>
          </div>

          <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Max Allowed Customers
              </label>
              <input
                type="number"
                min="10"
                step="50"
                value={limitsForm.maxCustomers}
                onChange={(e) => setLimitsForm({ ...limitsForm, maxCustomers: parseInt(e.target.value) || 0 })}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">Currently used: {stats.totalCustomers} customers</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Max Allowed MikroTik Routers
              </label>
              <input
                type="number"
                min="1"
                value={limitsForm.maxRouters}
                onChange={(e) => setLimitsForm({ ...limitsForm, maxRouters: parseInt(e.target.value) || 0 })}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">Currently used: {routers.length} routers</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Max Allowed OLT Devices
              </label>
              <input
                type="number"
                min="1"
                value={limitsForm.maxOlts}
                onChange={(e) => setLimitsForm({ ...limitsForm, maxOlts: parseInt(e.target.value) || 0 })}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">Currently used: {olts.length} OLTs</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Max Allowed Staff & Reseller Accounts
              </label>
              <input
                type="number"
                min="1"
                value={limitsForm.maxUsers}
                onChange={(e) => setLimitsForm({ ...limitsForm, maxUsers: parseInt(e.target.value) || 0 })}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">Currently used: {users.length} user accounts</p>
            </div>
          </div>

          <div className="p-5 border-t border-slate-200/80 dark:border-slate-700/80 flex justify-end">
            <button
              onClick={handleSaveLimits}
              disabled={isSavingLimits}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50"
            >
              {isSavingLimits ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSavingLimits ? 'Saving...' : 'Save Plan Quotas'}
            </button>
          </div>
        </motion.div>
      )}

      {/* Tab 3: Feature Toggles */}
      {activeTab === 'features' && (
        <motion.div {...itemUp} className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-5 h-5 text-indigo-600" />
              Tenant Feature Flags
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enable or disable optional software modules for this specific ISP
            </p>
          </div>

          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Map className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Interactive Map / GIS Service</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Allows customer location tagging and optic fiber cable mapping on Leaflet</p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={features.mapEnabled}
                  onChange={(e) => setFeatures({ ...features, mapEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600" />
              </label>
            </div>

            <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 flex items-center justify-center">
                  <Radio className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Hotspot Module (Card / Voucher)</h4>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      features.hotspotEnabled
                        ? 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {features.hotspotEnabled ? 'Enabled' : 'Off by default'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Controls Hotspot sidebar menu, voucher/card tools, Hotspot profiles, and MikroTik Hotspot actions for this ISP
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={features.hotspotEnabled}
                  onChange={(e) => setFeatures({ ...features, hotspotEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-600" />
              </label>
            </div>

            <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">SMS Module (Gateway & Notifications)</h4>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      features.smsEnabled
                        ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {features.smsEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Controls Send SMS, SMS Templates, SMS Logs, topbar SMS balance, and automated SMS dispatch
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={features.smsEnabled}
                  onChange={(e) => setFeatures({ ...features, smsEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600" />
              </label>
            </div>

            <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                  <Globe className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Customer Self-Care Portal</h4>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      features.customerPortalEnabled
                        ? 'bg-cyan-100 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {features.customerPortalEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Allows subscribers to log in to the customer portal, view bills, live traffic, and submit tickets
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={features.customerPortalEnabled}
                  onChange={(e) => setFeatures({ ...features, customerPortalEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-cyan-600" />
              </label>
            </div>

            <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Reseller & Multi-Tier Module</h4>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      features.resellerEnabled
                        ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {features.resellerEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Controls Reseller/Sub-Reseller/Agent management, balance transfers, plan permissions, and reseller reports
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={features.resellerEnabled}
                  onChange={(e) => setFeatures({ ...features, resellerEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600" />
              </label>
            </div>

            {/* Customer View Page Design Layout */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Customer View Page Design Layout</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Configure which customer profile layout template is assigned to this ISP tenant</p>
                  </div>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
                  SaaS Controlled
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                  customerViewLayout === 'modern'
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 ring-1 ring-blue-500'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50'
                }`}>
                  <input
                    type="radio"
                    name="customerViewLayout"
                    value="modern"
                    checked={customerViewLayout === 'modern'}
                    onChange={() => setCustomerViewLayout('modern')}
                    className="mt-1 text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">Modern Pro (Recommended)</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">NEW</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      High-tech Bento grid, unified command center, live telemetry cards, optical health gauge & instant copy notice tools.
                    </p>
                  </div>
                </label>

                <label className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                  customerViewLayout === 'classic'
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 ring-1 ring-blue-500'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50'
                }`}>
                  <input
                    type="radio"
                    name="customerViewLayout"
                    value="classic"
                    checked={customerViewLayout === 'classic'}
                    onChange={() => setCustomerViewLayout('classic')}
                    className="mt-1 text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">Classic Layout</span>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Traditional 3-column layout with compact embedded buttons inside cards.
                    </p>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div className="p-5 border-t border-slate-200/80 dark:border-slate-700/80 flex justify-end">
            <button
              onClick={handleSaveFeatures}
              disabled={isSavingFeatures}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50"
            >
              {isSavingFeatures ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSavingFeatures ? 'Saving...' : 'Save Feature Flags'}
            </button>
          </div>
        </motion.div>
      )}

      {/* Tab 4: Payment Gateways */}
      {activeTab === 'payment' && (
        <motion.div {...itemUp} className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-purple-600" />
                Payment Gateways & PGW Configuration
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure bKash Tokenized, SurjoPay, and SSLCommerz credentials for this tenant
              </p>
            </div>
            <button
              onClick={openTestFlow}
              className="px-3.5 py-1.5 rounded-xl border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30 text-xs font-semibold transition-colors"
            >
              Test Payment Flow
            </button>
          </div>

          {/* MFS Pay Bill & Webhook Integration Section */}
          <div className="p-5 bg-gradient-to-r from-blue-50 to-indigo-50/60 dark:from-slate-900 dark:to-slate-900 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                  <Zap className="w-4 h-4" />
                  MFS Pay Bill (bKash / Nagad / Rocket) & Gateway Webhook Setup
                </span>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Provide these turnkey URLs and Biller ID to bKash / Nagad / Payment Gateways for this tenant.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const fullText = `================================================
MUGDHO MFS PAY BILL & WEBHOOK INTEGRATION
================================================
ISP / Tenant:        ${tenant.tenantName}
Biller Code:         ${tenant.tenantCode}
Domain / Host:       ${window.location.origin}

[1] MFS PAY BILL (bKash / Nagad / Rocket / Upay)
------------------------------------------------
1. Bill Inquiry API (GET/POST):
   ${window.location.origin}/api/paybill/inquiry?isp=${tenant.tenantCode}
   
2. Bill Payment API (POST):
   ${window.location.origin}/api/paybill/payment?isp=${tenant.tenantCode}

[2] ONLINE GATEWAY WEBHOOK (IPN)
------------------------------------------------
1. Callback Webhook URL:
   ${window.location.origin}/api/payment/webhook?isp_id=${tenant.tenantCode}
================================================`;
                  navigator.clipboard.writeText(fullText);
                  toast.success(`All Paybill & Webhook details for ${tenant.tenantCode} copied!`);
                }}
                className="px-3 py-1.5 rounded-xl border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold text-xs transition-colors shrink-0 flex items-center gap-1.5 shadow-2xs"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Copy All Details</span>
              </button>
            </div>

            {/* Grid of 2 Paybill URLs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Bill Inquiry URL */}
              <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                    <Radio className="w-3.5 h-3.5 text-blue-600" />
                    1. Bill Inquiry URL (Inquiry API)
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-mono font-bold">GET / POST</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate select-all">
                    {`${window.location.origin}/api/paybill/inquiry?isp=${tenant.tenantCode}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`${window.location.origin}/api/paybill/inquiry?isp=${tenant.tenantCode}`);
                      toast.success(`Bill Inquiry URL copied!`);
                    }}
                    className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 shrink-0"
                    title="Copy Inquiry URL"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Bill Payment URL */}
              <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-indigo-600" />
                    2. Bill Payment URL (Payment API)
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-mono font-bold">POST</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate select-all">
                    {`${window.location.origin}/api/paybill/payment?isp=${tenant.tenantCode}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`${window.location.origin}/api/paybill/payment?isp=${tenant.tenantCode}`);
                      toast.success(`Bill Payment URL copied!`);
                    }}
                    className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 shrink-0"
                    title="Copy Payment URL"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Gateway Webhook URL */}
            <div className="p-3 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-purple-600" />
                  3. Gateway Webhook URL (bKash PGW, Nagad, SSLCommerz IPN)
                </span>
                <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 font-bold">
                  Biller ID: #{tenant.tenantCode}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex-1 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate select-all">
                  {`${window.location.origin}/api/payment/webhook?isp_id=${tenant.tenantCode}`}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/api/payment/webhook?isp_id=${tenant.tenantCode}`);
                    toast.success(`Webhook URL copied!`);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs shrink-0 flex items-center gap-1.5 shadow-2xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Webhook URL</span>
                </button>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {paymentGateways.map((gateway) => (
              <div
                key={gateway.gateway}
                className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50/50 dark:bg-slate-900/20"
              >
                <div className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-300 font-bold text-sm flex items-center justify-center uppercase">
                      {gateway.gateway.charAt(0)}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 capitalize">
                        {gateway.gateway === 'bkash' ? 'bKash Tokenized Checkout' : gateway.gateway === 'ssl' ? 'SSLCommerz Gateway' : 'SurjoPay PGW'}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {gateway.isEnabled ? 'Active on customer portal' : 'Disabled'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={gateway.isEnabled}
                        onChange={(e) =>
                          setPaymentGateways((prev) =>
                            prev.map((g) => (g.gateway === gateway.gateway ? { ...g, isEnabled: e.target.checked } : g)),
                          )
                        }
                        className="sr-only peer"
                      />
                      <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600" />
                    </label>

                    <button
                      onClick={() => setExpandedGateway(expandedGateway === gateway.gateway ? null : gateway.gateway)}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                    >
                      <ChevronDown className={`w-4 h-4 transition-transform ${expandedGateway === gateway.gateway ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </div>

                {expandedGateway === gateway.gateway && (
                  <div className="p-4 bg-white dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 space-y-3">
                    {gateway.gateway === 'bkash' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">API Context Root</label>
                          <input
                            type="text"
                            value={(gateway.credentials as BkashCredentials)?.apiContextRoot || ''}
                            onChange={(e) => updateGatewayCredentials('bkash', 'apiContextRoot', e.target.value)}
                            placeholder="https://tokenized.sandbox.bka.sh"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">PGW Username</label>
                          <input
                            type="text"
                            value={(gateway.credentials as BkashCredentials)?.username || ''}
                            onChange={(e) => updateGatewayCredentials('bkash', 'username', e.target.value)}
                            placeholder="Merchant username"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">PGW Password</label>
                          <input
                            type="password"
                            value={(gateway.credentials as BkashCredentials)?.password || ''}
                            onChange={(e) => updateGatewayCredentials('bkash', 'password', e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">App Key</label>
                          <input
                            type="text"
                            value={(gateway.credentials as BkashCredentials)?.appKey || ''}
                            onChange={(e) => updateGatewayCredentials('bkash', 'appKey', e.target.value)}
                            placeholder="bKash App Key"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">App Secret</label>
                          <input
                            type="password"
                            value={(gateway.credentials as BkashCredentials)?.appSecret || ''}
                            onChange={(e) => updateGatewayCredentials('bkash', 'appSecret', e.target.value)}
                            placeholder="bKash App Secret"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Gateway Mode</label>
                          <select
                            value={(gateway.credentials as BkashCredentials)?.sandbox === false ? 'live' : 'sandbox'}
                            onChange={(e) => updateGatewayCredentials('bkash', 'sandbox', e.target.value === 'sandbox')}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            <option value="sandbox">Sandbox (Test Mode)</option>
                            <option value="live">Live Production</option>
                          </select>
                        </div>
                      </div>
                    ) : gateway.gateway === 'ssl' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Store ID</label>
                          <input
                            type="text"
                            value={gateway.credentials?.store_id || gateway.credentials?.appKey || ''}
                            onChange={(e) => updateGatewayCredentials('ssl', 'store_id', e.target.value)}
                            placeholder="e.g. test_store123"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Store Password</label>
                          <input
                            type="password"
                            value={gateway.credentials?.store_passwd || gateway.credentials?.appSecret || ''}
                            onChange={(e) => updateGatewayCredentials('ssl', 'store_passwd', e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Gateway Mode</label>
                          <select
                            value={gateway.credentials?.sandbox === false ? 'live' : 'sandbox'}
                            onChange={(e) => updateGatewayCredentials('ssl', 'sandbox', e.target.value === 'sandbox')}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            <option value="sandbox">Sandbox (Test Mode)</option>
                            <option value="live">Live Production</option>
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">SP Username</label>
                          <input
                            type="text"
                            value={gateway.credentials?.username || gateway.credentials?.apiKey || ''}
                            onChange={(e) => updateGatewayCredentials('surjopay', 'username', e.target.value)}
                            placeholder="Merchant username"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">SP Password</label>
                          <input
                            type="password"
                            value={gateway.credentials?.password || gateway.credentials?.apiSecret || ''}
                            onChange={(e) => updateGatewayCredentials('surjopay', 'password', e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Order Prefix</label>
                          <input
                            type="text"
                            value={gateway.credentials?.prefix || 'NOK'}
                            onChange={(e) => updateGatewayCredentials('surjopay', 'prefix', e.target.value)}
                            placeholder="e.g. NOK / SP / MUGDHO"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Gateway Mode</label>
                          <select
                            value={gateway.credentials?.sandbox === false ? 'live' : 'sandbox'}
                            onChange={(e) => updateGatewayCredentials('surjopay', 'sandbox', e.target.value === 'sandbox')}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            <option value="sandbox">Sandbox (Test Mode)</option>
                            <option value="live">Live Production</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="p-5 border-t border-slate-200/80 dark:border-slate-700/80 flex justify-end">
            <button
              onClick={handleSavePaymentGateways}
              disabled={isSavingPaymentGateways}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50"
            >
              {isSavingPaymentGateways ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSavingPaymentGateways ? 'Saving...' : 'Save Payment Gateways'}
            </button>
          </div>
        </motion.div>
      )}

      {/* Tab 5: SMS Gateway */}
      {activeTab === 'sms' && (
        <motion.div {...itemUp} className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-amber-600" />
                Tenant SMS Gateway Configuration
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Automated SMS alerts for expiry notices, recharge confirmations, and OTPs
              </p>
            </div>
            <button
              onClick={() => setShowSmsTestModal(true)}
              className="px-3.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/30 text-xs font-semibold transition-colors"
            >
              Test SMS
            </button>
          </div>

          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  SMS Gateway Provider
                </label>
                <select
                  value={smsGateway.providerName}
                  onChange={(e) => setSmsGateway({ ...smsGateway, providerName: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="">Select a provider...</option>
                  {smsProviders.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Gateway Active Status
                </label>
                <div className="flex items-center gap-3 pt-2">
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsGateway.isEnabled}
                      onChange={(e) => setSmsGateway({ ...smsGateway, isEnabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-12 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600" />
                  </label>
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {smsGateway.isEnabled ? 'Enabled for customer alerts' : 'Disabled'}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {smsGateway.providerName === 'mim_sms' ? 'API Username (MiM SMS Login Email)' : 'API Username (Optional)'}
                </label>
                <input
                  type="text"
                  value={smsGateway.credentials?.userName || smsGateway.credentials?.username || ''}
                  onChange={(e) => updateSmsCredentials('userName', e.target.value)}
                  placeholder={smsGateway.providerName === 'mim_sms' ? 'your-email@domain.com' : 'Optional username'}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Sender ID / Masking Name
                </label>
                <input
                  type="text"
                  value={smsGateway.credentials?.senderId ?? smsGateway.credentials?.senderName ?? ''}
                  onChange={(e) => updateSmsCredentials('senderId', e.target.value)}
                  placeholder="e.g. 8809617632549 or MUGDHO"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  API Key / Token
                </label>
                <input
                  type="password"
                  value={smsGateway.credentials?.apiKey ?? smsGateway.credentials?.apikey ?? ''}
                  onChange={(e) => updateSmsCredentials('apiKey', e.target.value)}
                  placeholder="Enter API token from SMS provider"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                />
                {smsGateway.providerName === 'mim_sms' && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    MiM SMS v2 API requires your sms.mimsms.com login Email (API Username), active API Key, approved Sender ID, and your server/public IP whitelisted in Utility → Developer.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="p-5 border-t border-slate-200/80 dark:border-slate-700/80 flex justify-end">
            <button
              onClick={handleSaveSmsGateway}
              disabled={isSavingSmsGateway}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50"
            >
              {isSavingSmsGateway ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSavingSmsGateway ? 'Saving...' : 'Save SMS Gateway'}
            </button>
          </div>
        </motion.div>
      )}

      {/* Tab 6: Tenant Staff & Admins */}
      {activeTab === 'users' && (
        <motion.div {...itemUp} className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Users className="w-5 h-5 text-blue-600" />
                Tenant Staff & Administrator Accounts
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Authorized user logins registered under this ISP tenant
              </p>
            </div>
            <button
              onClick={() => setShowResetPasswordModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Key className="w-3.5 h-3.5 text-amber-500" />
              Reset Admin Password
            </button>
          </div>

          <div className="overflow-x-auto">
            {users.length === 0 ? (
              <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                No staff users found under this tenant.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 text-xs uppercase font-semibold border-b border-slate-200 dark:border-slate-700/80">
                  <tr>
                    <th className="py-3 px-3 text-center w-12">SL</th>
                    <SortableTableHeader label="User" sortKey="firstName" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                    <SortableTableHeader label="Username" sortKey="username" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                    <SortableTableHeader label="Email" sortKey="email" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                    <SortableTableHeader label="Phone" sortKey="phone" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                    <SortableTableHeader label="Role" sortKey="role" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                    <SortableTableHeader label="Status" sortKey="status" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                    <SortableTableHeader label="Last Login" sortKey="lastLoginAt" currentSort={userSort} onSort={handleUserSort} className="py-3 px-4" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/80">
                  {sortedUsers.map((u, idx) => (
                    <tr key={u.userId} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                      <td className="py-3 px-3 text-center font-mono text-xs text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {u.firstName} {u.lastName}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {u.username || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {u.email}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {u.phone || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 uppercase">
                          {u.role}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 capitalize">
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-400">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </motion.div>
      )}

      {/* Tab 7: Syslog Storage Policy (Redis & VictoriaLogs) */}
      {activeTab === 'logs' && (
        <motion.div {...itemUp} className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                PPPoE Session Sync &amp; Syslog Storage Policy
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure session synchronization, live syslog storage engine, buffer capacity, and per-ISP retention.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveLogPolicy}
              disabled={isSavingLogPolicy}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 shrink-0"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingLogPolicy ? 'Saving Policy...' : 'Save Sync & Storage Policy'}</span>
            </button>
          </div>

          {/* 2x2 Dropdown Configuration Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* 1. MikroTik PPPoE Sync Mode */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                MikroTik PPPoE Sync Mode
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Radio className="w-4 h-4" />
                </span>
                <select
                  value={logPolicyForm.pppoeSyncMode}
                  onChange={(e) => setLogPolicyForm({ ...logPolicyForm, pppoeSyncMode: e.target.value as PppoeSyncMode })}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                >
                  <option value="syslog_hybrid">Syslog Hybrid Push + 30m Reconcile (Zero CPU)</option>
                  <option value="polling_5m">Standard 5-Minute Polling (API / REST)</option>
                </select>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {logPolicyForm.pppoeSyncMode === 'syslog_hybrid'
                  ? 'Real-time connect/disconnect updates via UDP (514/5514) for ROS v6 & v7, with 30-minute delta reconciliation.'
                  : 'Polls routers every 5 minutes via API or REST without requiring outbound UDP syslog.'}
              </p>
            </div>

            {/* 2. Primary Storage Engine */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Primary Log Storage Engine
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <HardDrive className="w-4 h-4" />
                </span>
                <select
                  value={logPolicyForm.logStorageMode}
                  onChange={(e) => setLogPolicyForm({ ...logPolicyForm, logStorageMode: e.target.value as LogStorageMode })}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                >
                  <option value="short_term_redis">Short-Term Live Buffer (Redis In-Memory)</option>
                  <option value="long_term_victoria">Long-Term Archive (VictoriaLogs)</option>
                  <option value="disabled">Disabled (Drop Incoming Syslog)</option>
                </select>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {logPolicyForm.logStorageMode === 'short_term_redis'
                  ? 'Fast in-memory buffer with automatic 24-hour expiration and zero disk writes.'
                  : logPolicyForm.logStorageMode === 'long_term_victoria'
                    ? 'High-compression columnar archive (10x-20x compression) with LogsQL full-text search.'
                    : 'Incoming syslog packets are dropped immediately at the collector with zero storage overhead.'}
              </p>
            </div>

            {/* 3. Live Buffer Log Limit */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Live Buffer Log Limit (In-Memory)
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Zap className="w-4 h-4" />
                </span>
                <select
                  value={logPolicyForm.maxLiveLogs}
                  disabled={logPolicyForm.logStorageMode === 'disabled'}
                  onChange={(e) => setLogPolicyForm({ ...logPolicyForm, maxLiveLogs: parseInt(e.target.value) || 1000 })}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value={500}>Keep last 500 logs (~150 KB RAM)</option>
                  <option value={1000}>Keep last 1,000 logs (~300 KB RAM) — Recommended</option>
                  <option value={2500}>Keep last 2,500 logs (~750 KB RAM)</option>
                  <option value={5000}>Keep last 5,000 logs (~1.5 MB RAM)</option>
                  <option value={10000}>Keep last 10,000 logs (~3.0 MB RAM)</option>
                </select>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Maintains this rolling live buffer limit per tenant in Redis on each batch flush.
              </p>
            </div>

            {/* 4. Per-ISP Retention Period */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                PPPoE Session Log Retention Period (Per ISP)
              </label>
              <select
                value={logPolicyForm.logRetentionDays}
                onChange={(e) => setLogPolicyForm({ ...logPolicyForm, logRetentionDays: parseInt(e.target.value) || 365 })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
              >
                <option value={1}>1 Day (24 Hours Minimal)</option>
                <option value={7}>7 Days (1 Week Fast Retention)</option>
                <option value={15}>15 Days (2 Weeks Standard)</option>
                <option value={30}>30 Days (1 Month Standard)</option>
                <option value={60}>60 Days (2 Months)</option>
                <option value={90}>90 Days (3 Months BTRC Regulatory)</option>
                <option value={180}>180 Days (6 Months Enterprise Archive)</option>
                <option value={365}>365 Days (1 Full Year Recommended)</option>
                <option value={730}>730 Days (2 Years Extended Archive)</option>
              </select>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Session logs and usage history older than this period are automatically pruned daily by the nightly cleanup worker for this ISP.
              </p>
            </div>
          </div>

          {/* Operational Status Summary */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                High-Throughput Syslog Pipeline Active
              </p>
              <p>
                RouterOS syslog streams route directly to Redis or VictoriaLogs with zero blocking during peak logins, while per-ISP retention policies automatically enforce daily cleanup.
              </p>
            </div>
          </div>
        </motion.div>
      )}

      {/* Edit Tenant Modal */}
      <AnimatePresence>
        {showEditTenantModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-6 w-full max-w-lg"
            >
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-4">Edit ISP Tenant Details</h3>
              <form onSubmit={handleSaveTenantInfo} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Company / ISP Name</label>
                  <input
                    type="text"
                    required
                    value={tenantEditForm.tenantName}
                    onChange={(e) => setTenantEditForm({ ...tenantEditForm, tenantName: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Business Phone</label>
                    <input
                      type="text"
                      value={tenantEditForm.businessPhone}
                      onChange={(e) => setTenantEditForm({ ...tenantEditForm, businessPhone: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                    <select
                      value={tenantEditForm.status}
                      onChange={(e) => setTenantEditForm({ ...tenantEditForm, status: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="active">Active</option>
                      <option value="trial">Trial</option>
                      <option value="suspended">Suspended</option>
                      <option value="expired">Expired</option>
                      <option value="terminated">Terminated</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Office / Business Address</label>
                  <textarea
                    rows={2}
                    value={tenantEditForm.businessAddress}
                    onChange={(e) => setTenantEditForm({ ...tenantEditForm, businessAddress: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                  />
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setShowEditTenantModal(false)}
                    className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingTenantInfo}
                    className="px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl disabled:opacity-50"
                  >
                    {isSavingTenantInfo ? 'Saving...' : 'Update Details'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reset Admin Password Modal */}
      <AnimatePresence>
        {showResetPasswordModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-6 w-full max-w-sm"
            >
              <div className="flex items-center gap-3 mb-3 text-amber-600 dark:text-amber-400">
                <Key className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Reset ISP Admin Password</h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Set a new login password for <strong>{tenant.tenantName}</strong> primary admin account.
              </p>
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="Enter at least 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowResetPasswordModal(false);
                      setNewAdminPassword('');
                    }}
                    className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isResettingPassword}
                    className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl disabled:opacity-50"
                  >
                    {isResettingPassword ? 'Resetting...' : 'Save New Password'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Test Payment Amount Modal */}
      <AnimatePresence>
        {showTestAmountModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowTestAmountModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-6 w-full max-w-sm"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-2">Test Payment Gateway</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Enter an amount in ৳ to simulate a recharge via this tenant's PGW credentials.
              </p>
              <input
                type="number"
                min="1"
                step="any"
                value={testAmount}
                onChange={(e) => setTestAmount(e.target.value)}
                className="w-full px-4 py-2.5 mb-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm font-bold"
              />
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowTestAmountModal(false)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handlePayNowFromAmountModal}
                  className="px-4 py-2 text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white rounded-xl shadow-sm"
                >
                  Proceed to Pay
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Test Payment Gateway Select Modal */}
      <AnimatePresence>
        {showGatewaySelectModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => !testProcessingGateway && setShowGatewaySelectModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-6 w-full max-w-sm"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1">Select Gateway</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Choose an enabled gateway to initiate the payment test:
              </p>
              <div className="space-y-2">
                {enabledGateways.map((g) => (
                  <button
                    key={g.gateway}
                    type="button"
                    disabled={!!testProcessingGateway}
                    onClick={() => handleTestGateway(g.gateway)}
                    className="w-full px-4 py-3 rounded-xl font-semibold capitalize bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 hover:bg-purple-100 text-purple-900 dark:text-purple-200 text-xs flex items-center justify-center gap-2"
                  >
                    {testProcessingGateway === g.gateway ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
                        Connecting to {g.gateway}...
                      </>
                    ) : (
                      <>Pay ৳{testAmount} via {g.gateway}</>
                    )}
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Test SMS Modal */}
      <AnimatePresence>
        {showSmsTestModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => !isSendingTestSms && setShowSmsTestModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-6 w-full max-w-sm"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1">Send Test SMS</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Enter a mobile number to test the tenant's gateway credentials.
              </p>
              <input
                type="text"
                value={testSmsNumber}
                onChange={(e) => setTestSmsNumber(e.target.value)}
                placeholder="88018xxxxxxxx"
                className="w-full px-4 py-2.5 mb-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSmsTestModal(false)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSendTestSms}
                  disabled={isSendingTestSms}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl disabled:opacity-50"
                >
                  {isSendingTestSms ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {isSendingTestSms ? 'Sending...' : 'Send SMS'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* View Network Device Modal (Router / OLT) */}
      <AnimatePresence>
        {viewingDevice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-5"
            >
              <div className="flex items-start justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                    {viewingDevice.kind === 'router' ? <Server className="w-5 h-5" /> : <Radio className="w-5 h-5" />}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {viewingDevice.device.deviceName}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {viewingDevice.kind === 'router' ? 'MikroTik Router' : 'OLT Device'} · {viewingDevice.device.deviceCode}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingDevice(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                  <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Vendor &amp; Status</span>
                  <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100 uppercase">
                    <span>{viewingDevice.device.vendor}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] capitalize ${viewingDevice.device.status === 'active' ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400' : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'}`}>
                      {viewingDevice.device.status}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                  <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Management Host / IP</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {viewingDevice.device.managementIp || '—'}
                  </span>
                </div>

                {viewingDevice.kind === 'router' ? (
                  <>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Connection &amp; API Protocol</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {viewingDevice.device.connectionMode === 'vpn_tunnel' ? 'VPN Tunnel' : 'Direct'} · {(viewingDevice.device.apiType || 'api').toUpperCase()}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block mb-0.5">API / Winbox / Web Ports</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {viewingDevice.device.managementPort} / {viewingDevice.device.winboxPort || 8291} / {viewingDevice.device.webPort || 80}
                      </span>
                    </div>
                    {viewingDevice.device.vpnIp && (
                      <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-900/20 border border-blue-200/70 dark:border-blue-800/60">
                        <span className="text-blue-600 dark:text-blue-400 block mb-0.5">Static VPN IP</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {viewingDevice.device.vpnIp} ({viewingDevice.device.vpnUsername || '—'})
                        </span>
                      </div>
                    )}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Customers / DNS Name</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {viewingDevice.device.totalCustomers || 0} · {viewingDevice.device.dnsName || '—'}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block mb-0.5">PON Standard &amp; Ports</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {viewingDevice.device.ponType || 'GPON'} · {viewingDevice.device.totalPonPorts || 8} PON ({viewingDevice.device.totalOnus || 0} ONUs)
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Mgmt / Web / SNMP Port</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {viewingDevice.device.managementPort} / {viewingDevice.device.webPort || 80} / {viewingDevice.device.snmpPort || 161} ({viewingDevice.device.snmpCommunity || 'public'})
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* SaaS Admin Credentials Section */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide">
                  <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>SaaS Admin Device Credentials</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">API Username</span>
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {viewingDevice.device.apiUsername || '—'}
                      </span>
                      {viewingDevice.device.apiUsername && (
                        <button
                          type="button"
                          onClick={() => handleCopyCredential(viewingDevice.device.apiUsername || '', 'API username')}
                          className="p-1 rounded text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                          title="Copy Username"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">API Password</span>
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 select-all">
                        {viewingDevice.device.apiPassword
                          ? (viewModalShowPassword ? viewingDevice.device.apiPassword : '••••••••••••')
                          : '—'}
                      </span>
                      {viewingDevice.device.apiPassword && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewModalShowPassword((v) => !v)}
                            className="p-1 rounded text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                            title={viewModalShowPassword ? 'Hide Password' : 'Show Password'}
                          >
                            {viewModalShowPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyCredential(viewingDevice.device.apiPassword || '', 'API password')}
                            className="p-1 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400"
                            title="Copy Password"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <span>Last Synced: {viewingDevice.device.lastSyncAt || 'Never'}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewingDevice(null)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const current = viewingDevice;
                      setViewingDevice(null);
                      handleOpenEditDevice(current.kind, current.device);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all"
                  >
                    <Edit className="w-4 h-4" />
                    <span>Edit Device</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Network Device Modal (Router / OLT) */}
      <AnimatePresence>
        {editingDevice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Edit className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Edit {editingDevice.kind === 'router' ? 'MikroTik Router' : 'OLT Device'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    {editingDevice.device.deviceCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingDevice(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveDevice} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Device Name
                    </label>
                    <input
                      type="text"
                      required
                      value={editDeviceForm.deviceName}
                      onChange={(e) => setEditDeviceForm({ ...editDeviceForm, deviceName: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                    />
                  </div>

                  {editingDevice.kind === 'router' ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Connection Mode
                      </label>
                      <select
                        value={editDeviceForm.connectionMode}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, connectionMode: e.target.value as 'direct' | 'vpn_tunnel' })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      >
                        <option value="direct">Direct Public IP / Host</option>
                        <option value="vpn_tunnel">VPN Tunnel</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Vendor
                      </label>
                      <select
                        value={editDeviceForm.vendor}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, vendor: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium uppercase"
                      >
                        <option value="vsol">VSOL</option>
                        <option value="bdcom">BDCOM</option>
                        <option value="cdata">C-DATA</option>
                        <option value="huawei">Huawei</option>
                        <option value="zte">ZTE</option>
                        <option value="itlink">IT-LINK</option>
                        <option value="itcom">ITCOM</option>
                        <option value="syrotech">Syrotech</option>
                        <option value="focuscom">Focuscom</option>
                        <option value="btpon">BTPON</option>
                        <option value="atop">ATOP</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Management IP / Host
                    </label>
                    <input
                      type="text"
                      value={editDeviceForm.managementIp}
                      disabled={editingDevice.kind === 'router' && editDeviceForm.connectionMode === 'vpn_tunnel'}
                      onChange={(e) => setEditDeviceForm({ ...editDeviceForm, managementIp: e.target.value })}
                      className={
                        editingDevice.kind === 'router' && editDeviceForm.connectionMode === 'vpn_tunnel'
                          ? 'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-mono text-sm'
                          : 'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all'
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      DNS Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={editDeviceForm.dnsName}
                      onChange={(e) => setEditDeviceForm({ ...editDeviceForm, dnsName: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                  </div>
                </div>

                {editingDevice.kind === 'router' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        API Protocol
                      </label>
                      <select
                        value={editDeviceForm.apiType}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, apiType: e.target.value as 'api' | 'api-ssl' | 'rest' })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium uppercase"
                      >
                        <option value="api">API (8728)</option>
                        <option value="api-ssl">API-SSL (8729)</option>
                        <option value="rest">REST (80/443)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        API Port
                      </label>
                      <input
                        type="number"
                        value={editDeviceForm.managementPort}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, managementPort: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Winbox Port
                      </label>
                      <input
                        type="number"
                        value={editDeviceForm.winboxPort}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, winboxPort: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Mgmt Port
                      </label>
                      <input
                        type="number"
                        value={editDeviceForm.managementPort}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, managementPort: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Web Port
                      </label>
                      <input
                        type="number"
                        value={editDeviceForm.webPort}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, webPort: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        PON Standard
                      </label>
                      <select
                        value={editDeviceForm.ponType}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, ponType: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      >
                        <option value="GPON">GPON</option>
                        <option value="EPON">EPON</option>
                        <option value="XGPON">XGPON</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        PON Ports
                      </label>
                      <input
                        type="number"
                        value={editDeviceForm.totalPonPorts}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, totalPonPorts: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      API Username
                    </label>
                    <input
                      type="text"
                      value={editDeviceForm.apiUsername}
                      onChange={(e) => setEditDeviceForm({ ...editDeviceForm, apiUsername: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      API Password
                    </label>
                    <div className="relative">
                      <input
                        type={editModalShowPassword ? 'text' : 'password'}
                        value={editDeviceForm.apiPassword}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, apiPassword: e.target.value })}
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setEditModalShowPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                        title={editModalShowPassword ? 'Hide Password' : 'Show Password'}
                      >
                        {editModalShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {editingDevice.kind === 'olt' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        SNMP Community
                      </label>
                      <input
                        type="text"
                        value={editDeviceForm.snmpCommunity}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, snmpCommunity: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        SNMP Port
                      </label>
                      <input
                        type="number"
                        value={editDeviceForm.snmpPort}
                        onChange={(e) => setEditDeviceForm({ ...editDeviceForm, snmpPort: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>
                )}

                {deviceTestResult && (
                  <div
                    className={`p-3 rounded-xl text-xs font-medium border ${
                      deviceTestResult.success
                        ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {deviceTestResult.message}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleTestDevicePing}
                    disabled={isTestingDevice}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                  >
                    {isTestingDevice ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
                    <span>{isTestingDevice ? 'Testing...' : 'Test Ping'}</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditingDevice(null)}
                      disabled={isSavingDevice}
                      className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingDevice}
                      className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                    >
                      {isSavingDevice ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      <span>{isSavingDevice ? 'Saving...' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <RemoteWinboxModal
        isOpen={showWinboxModal}
        isLoading={isOpeningWinbox}
        isClosing={isClosingWinbox}
        isSyncing={isSyncingWinbox}
        deviceName={winboxTargetRouter?.deviceName}
        data={winboxModalData}
        onClose={() => setShowWinboxModal(false)}
        onCloseRemotePort={handleCloseWinboxDevice}
        onSyncRemotePort={handleSyncWinboxDevice}
      />
    </div>
  );
}
