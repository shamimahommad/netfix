import { useState, useEffect } from 'react';
import { tenantSettingsService } from '@/services/tenant-settings.service';
import { TenantSettings, PaymentGatewaySettings, SmsGatewaySettings } from '@/types/tenant-profile.types';
import { useAuthStore } from '@/stores/authStore';

export interface TenantSettingsData {
  settings: TenantSettings | null;
  paymentGateways: PaymentGatewaySettings[];
  smsGateways: SmsGatewaySettings[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

const SETTINGS_ALLOWED_ROLES = new Set([
  'saas_admin',
  'super_admin',
  'admin',
  'isp_admin',
  'tenant_admin',
  'manager',
]);

export function useTenantSettings(): TenantSettingsData {
  const userRole = useAuthStore((s) => s.user?.role_code);
  const userType = useAuthStore((s) => s.user?.user_type);
  const tenantId = useAuthStore((s) => s.user?.tenant_id);

  const canFetchTenantSettings = Boolean(
    userRole &&
      userType !== 'customer' &&
      SETTINGS_ALLOWED_ROLES.has(userRole.toLowerCase()) &&
      (userType !== 'saas' || Boolean(tenantId))
  );

  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewaySettings[]>([]);
  const [smsGateways, setSmsGateways] = useState<SmsGatewaySettings[]>([]);
  const [isLoading, setIsLoading] = useState(canFetchTenantSettings);
  const [error, setError] = useState<string | null>(null);

  const fetchSettings = async () => {
    if (!canFetchTenantSettings) {
      setSettings(null);
      setPaymentGateways([]);
      setSmsGateways([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const response = await tenantSettingsService.getMyTenantSettings();
      setSettings(response.data.settings);
      setPaymentGateways(response.data.paymentGateways || []);
      setSmsGateways(response.data.smsGateways || []);
    } catch (err: any) {
      // Don't set error for 403 (role restriction) or 404 (settings not configured yet)
      if (err.response?.status === 403 || err.response?.status === 404) {
        setSettings(null);
        setPaymentGateways([]);
        setSmsGateways([]);
      } else {
        console.error('Error fetching tenant settings:', err);
        setError(err.response?.data?.message || err.message || 'Failed to load tenant settings');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, [canFetchTenantSettings, tenantId]);

  return {
    settings,
    paymentGateways,
    smsGateways,
    isLoading,
    error,
    refetch: fetchSettings,
  };
}

// Helper functions to check feature availability
export function useFeatureAvailability() {
  const { settings, paymentGateways, isLoading } = useTenantSettings();
  const userHotspotEnabled = useAuthStore((s) => s.user?.hotspot_enabled);
  const userFeatureFlags = useAuthStore((s) => s.user?.feature_flags);

  return {
    isFeaturesLoading: isLoading,
    isMapEnabled: settings ? (settings.mapEnabled ?? true) : (userFeatureFlags?.mapEnabled ?? true),
    isMonitoringEnabled: true,
    isHotspotEnabled: settings ? Boolean(settings.hotspotEnabled) : Boolean(userHotspotEnabled || userFeatureFlags?.hotspotEnabled),
    isSmsEnabled: settings ? (settings.smsEnabled ?? true) : (userFeatureFlags?.smsEnabled ?? true),
    isCustomerPortalEnabled: settings ? (settings.customerPortalEnabled ?? true) : (userFeatureFlags?.customerPortalEnabled ?? true),
    isResellerEnabled: settings ? (settings.resellerEnabled ?? true) : (userFeatureFlags?.resellerEnabled ?? true),
    enabledPaymentGateways: paymentGateways.filter((pg) => pg.isEnabled).map((pg) => pg.gateway),
    getPaymentGateway: (gateway: 'bkash' | 'surjopay' | 'ssl') =>
      paymentGateways.find((pg) => pg.gateway === gateway),
  };
}
