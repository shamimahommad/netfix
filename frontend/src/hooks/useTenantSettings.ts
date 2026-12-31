import { useState, useEffect } from 'react';
import { tenantSettingsService } from '@/services/tenant-settings.service';
import { TenantSettings, PaymentGatewaySettings, SmsGatewaySettings } from '@/types/tenant-profile.types';
import { useAuthStore } from '@/stores/authStore';
import { useTenantStore } from '@/stores/tenantStore';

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

interface CachedSettingsEntry {
  key: string;
  fetchedAt: number;
  settings: TenantSettings | null;
  paymentGateways: PaymentGatewaySettings[];
  smsGateways: SmsGatewaySettings[];
}

const SETTINGS_CACHE_TTL_MS = 30_000;
let sharedSettingsCache: CachedSettingsEntry | null = null;
let inFlightSettingsPromise: { key: string; promise: Promise<CachedSettingsEntry> } | null = null;

export function useTenantSettings(): TenantSettingsData {
  const userRole = useAuthStore((s) => s.user?.role_code);
  const userType = useAuthStore((s) => s.user?.user_type);
  const tenantId = useAuthStore((s) => s.user?.tenant_id);
  const selectedTenantId = useTenantStore((s) => s.selectedTenant?.tenantId);
  const effectiveTenantId = tenantId || (userType === 'saas' ? selectedTenantId : null);

  const canFetchTenantSettings = Boolean(
    userRole &&
      userType !== 'customer' &&
      SETTINGS_ALLOWED_ROLES.has(userRole.toLowerCase()) &&
      (userType !== 'saas' || Boolean(effectiveTenantId))
  );

  const cacheKey = `${effectiveTenantId ?? 'none'}:${userRole ?? ''}:${userType ?? ''}`;
  const hasFreshCache = Boolean(
    canFetchTenantSettings &&
      sharedSettingsCache &&
      sharedSettingsCache.key === cacheKey &&
      Date.now() - sharedSettingsCache.fetchedAt < SETTINGS_CACHE_TTL_MS
  );

  const [settings, setSettings] = useState<TenantSettings | null>(
    hasFreshCache ? sharedSettingsCache!.settings : null
  );
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewaySettings[]>(
    hasFreshCache ? sharedSettingsCache!.paymentGateways : []
  );
  const [smsGateways, setSmsGateways] = useState<SmsGatewaySettings[]>(
    hasFreshCache ? sharedSettingsCache!.smsGateways : []
  );
  const [isLoading, setIsLoading] = useState(canFetchTenantSettings && !hasFreshCache);
  const [error, setError] = useState<string | null>(null);

  const fetchSettings = async (forceRefresh = false) => {
    if (!canFetchTenantSettings) {
      setSettings(null);
      setPaymentGateways([]);
      setSmsGateways([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    if (
      !forceRefresh &&
      sharedSettingsCache &&
      sharedSettingsCache.key === cacheKey &&
      Date.now() - sharedSettingsCache.fetchedAt < SETTINGS_CACHE_TTL_MS
    ) {
      setSettings(sharedSettingsCache.settings);
      setPaymentGateways(sharedSettingsCache.paymentGateways);
      setSmsGateways(sharedSettingsCache.smsGateways);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      if (forceRefresh || !inFlightSettingsPromise || inFlightSettingsPromise.key !== cacheKey) {
        const promise = tenantSettingsService.getMyTenantSettings().then((response) => {
          const entry: CachedSettingsEntry = {
            key: cacheKey,
            fetchedAt: Date.now(),
            settings: response.data.settings,
            paymentGateways: response.data.paymentGateways || [],
            smsGateways: response.data.smsGateways || [],
          };
          sharedSettingsCache = entry;
          return entry;
        });
        inFlightSettingsPromise = { key: cacheKey, promise };
      }

      const entry = await inFlightSettingsPromise.promise;
      setSettings(entry.settings);
      setPaymentGateways(entry.paymentGateways);
      setSmsGateways(entry.smsGateways);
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
      if (inFlightSettingsPromise?.key === cacheKey) {
        inFlightSettingsPromise = null;
      }
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchSettings(false);
  }, [canFetchTenantSettings, cacheKey]);

  return {
    settings,
    paymentGateways,
    smsGateways,
    isLoading,
    error,
    refetch: () => fetchSettings(true),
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
    isSecondRouterEnabled: settings ? Boolean(settings.secondRouterEnabled) : Boolean(userFeatureFlags?.secondRouterEnabled),
    enabledPaymentGateways: paymentGateways.filter((pg) => pg.isEnabled).map((pg) => pg.gateway),
    getPaymentGateway: (gateway: 'bkash' | 'surjopay' | 'ssl') =>
      paymentGateways.find((pg) => pg.gateway === gateway),
  };
}
