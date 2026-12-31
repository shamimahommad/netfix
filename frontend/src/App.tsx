import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { LoadingProvider } from './contexts/LoadingContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import PublicRoute from './components/PublicRoute';
import LoginPage from './pages/LoginPage';
import SaaSLayout from './components/layout/SaaSLayout';
import TenantLayout from './components/layout/TenantLayout';
import ErrorPage from './pages/ErrorPage';
import FeatureGuard from './components/FeatureGuard';
import { RouteGuard } from './components/RouteGuard';
import { AdminOnlyGuard } from './components/AdminOnlyGuard';
import AgentRestrictedGuard from './components/AgentRestrictedGuard';
import CustomerPortalLayout from './components/layout/CustomerPortalLayout';
import { CustomerPortalProvider } from './contexts/CustomerPortalContext';
import { getPortalSurface } from './lib/domainRouting';
import { useAuthStore } from './stores/authStore';
import { usePermissions } from './hooks/usePermissions';

// Lazy-loaded Route Chunks for fast initial login & dashboard shell paint
const SaaSDashboard = lazy(() => import('./pages/SaaSDashboard'));
const SaaSPackagesPage = lazy(() => import('./pages/SaaSPackagesPage'));
const SaaSPlatformBillingPage = lazy(() => import('./pages/SaaSPlatformBillingPage'));
const SaaSSettingsPage = lazy(() => import('./pages/SaaSSettingsPage'));
const SaaSAppsPage = lazy(() => import('./pages/SaaSAppsPage'));
const SaaSWhatsappPage = lazy(() => import('./pages/SaaSWhatsappPage'));
const SaaSTeamPage = lazy(() => import('./pages/SaaSTeamPage'));
const SaaSGlobalGatewayPage = lazy(() => import('./pages/SaaSGlobalGatewayPage'));
const SaaSSmsPage = lazy(() => import('./pages/SaaSSmsPage'));
const SaaSFinancePage = lazy(() => import('./pages/SaaSFinancePage'));
const TenantSaasBillingPage = lazy(() => import('./pages/TenantSaasBillingPage'));
const LegalPolicyPage = lazy(() => import('./pages/LegalPolicyPage'));
const PromoReelPage = lazy(() => import('./pages/PromoReelPage'));
const GlobalCustomersPage = lazy(() => import('./pages/GlobalCustomersPage'));
const GlobalNetworkPage = lazy(() => import('./pages/GlobalNetworkPage'));
const TenantDashboard = lazy(() => import('./pages/TenantDashboard'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const HighTrafficUsersPage = lazy(() => import('./pages/HighTrafficUsersPage'));
const SecondRouterListPage = lazy(() => import('./pages/SecondRouterListPage'));
const CustomerDetailPage = lazy(() => import('./pages/CustomerDetailPage'));
const EditCustomerPage = lazy(() => import('./pages/EditCustomerPage'));
const ISPsListPage = lazy(() => import('./pages/ISPsListPage'));
const ISPProfilePage = lazy(() => import('./pages/ISPProfilePage'));
const BillingPage = lazy(() => import('./pages/BillingPage'));
const AutoCutoffEnginePage = lazy(() => import('./pages/AutoCutoffEnginePage'));
const SMSPage = lazy(() => import('./pages/SMSPage'));
const SupportPage = lazy(() => import('./pages/SupportPage'));
const NetworkPage = lazy(() => import('./pages/NetworkPage'));
const MikroTikPage = lazy(() => import('./pages/MikroTikPage'));
const OltPage = lazy(() => import('./pages/OltPage'));
const OltDetailPage = lazy(() => import('./pages/OltDetailPage'));
const PackageCopyPage = lazy(() => import('./pages/PackageCopyPage'));
const PppoeLogsPage = lazy(() => import('./pages/PppoeLogsPage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));
const SaaSProfilePage = lazy(() => import('./pages/SaaSProfilePage'));
const MerchantPaymentsPage = lazy(() => import('./pages/MerchantPaymentsPage'));
const PackagePlansPage = lazy(() => import('./pages/PackagePlansPage'));
const ServiceAreasPage = lazy(() => import('./pages/ServiceAreasPage'));
const SubAreasPage = lazy(() => import('./pages/SubAreasPage'));
const LiveTrafficPage = lazy(() => import('./pages/LiveTrafficPage'));
const NetworkMonitoringPage = lazy(() => import('./pages/NetworkMonitoringPage'));
const ResellerPage = lazy(() => import('./pages/ResellerPage'));
const PlanPermissionPage = lazy(() => import('./pages/PlanPermissionPage'));
const LoginLogPage = lazy(() => import('./pages/LoginLogPage'));
const CustomerLogsPage = lazy(() => import('./pages/CustomerLogsPage'));
const CustomerInvoicesPage = lazy(() => import('./pages/CustomerInvoicesPage'));
const BulkCustomerRenewPage = lazy(() => import('./pages/BulkCustomerRenewPage'));
const RechargeHistoryPage = lazy(() => import('./pages/RechargeHistoryPage'));
const CustomerPaymentsPage = lazy(() => import('./pages/CustomerPaymentsPage'));
const TopupBalancePage = lazy(() => import('./pages/TopupBalancePage'));
const ResellerWiseCustomersPage = lazy(() => import('./pages/ResellerWiseCustomersPage'));
const MyPackagesPage = lazy(() => import('./pages/MyPackagesPage'));
const AreaWiseCustomersPage = lazy(() => import('./pages/AreaWiseCustomersPage'));
const ImportPage = lazy(() => import('./pages/ImportPage'));
const CompanyProfilePage = lazy(() => import('./pages/CompanyProfilePage'));
const TenantAppsPage = lazy(() => import('./pages/TenantAppsPage'));
const TenantWhatsappPage = lazy(() => import('./pages/TenantWhatsappPage'));
const OutageBroadcastPage = lazy(() => import('./pages/OutageBroadcastPage'));
const ServerWiseCustomersPage = lazy(() => import('./pages/ServerWiseCustomersPage'));
const InvoicesReportPage = lazy(() => import('./pages/InvoicesReportPage'));
const FinancialLedgerPage = lazy(() => import('./pages/FinancialLedgerPage'));
const ReconciliationReportPage = lazy(() => import('./pages/ReconciliationReportPage'));
const OnlineTransactionsPage = lazy(() => import('./pages/OnlineTransactionsPage'));
const BtrcReportPage = lazy(() => import('./pages/BtrcReportPage'));
const MapPage = lazy(() => import('./pages/MapPage'));
const FtthMapPage = lazy(() => import('./pages/FtthMapPage'));
const ActivityLogsPage = lazy(() => import('./pages/ActivityLogsPage'));
const PaymentCallbackPage = lazy(() => import('./pages/PaymentCallbackPage'));
const CustomerLoginPage = lazy(() => import('./pages/CustomerLoginPage'));
const CustomerDashboardPage = lazy(() => import('./pages/CustomerDashboardPage'));
const CustomerPayBillPage = lazy(() => import('./pages/CustomerPayBillPage'));
const CustomerPaymentHistoryPage = lazy(() => import('./pages/CustomerPaymentHistoryPage'));
const CustomerTicketPage = lazy(() => import('./pages/CustomerTicketPage'));
const CustomerReportPage = lazy(() => import('./pages/CustomerReportPage'));
const CustomerPaymentCallbackPage = lazy(() => import('./pages/CustomerPaymentCallbackPage'));
const PublicTopupPage = lazy(() => import('./pages/PublicTopupPage'));
const HotspotPortalPage = lazy(() => import('./pages/HotspotPortalPage'));
const HotspotCardGeneratorPage = lazy(() => import('./pages/HotspotCardGeneratorPage'));
const HotspotCardSearchPage = lazy(() => import('./pages/HotspotCardSearchPage'));
const HotspotCardPrintPage = lazy(() => import('./pages/HotspotCardPrintPage'));
const HotspotSessionsPage = lazy(() => import('./pages/HotspotSessionsPage'));
const HotspotLogsPage = lazy(() => import('./pages/HotspotLogsPage'));
const HotspotSetupPage = lazy(() => import('./pages/HotspotSetupPage'));
const MockGatewayCheckoutPage = lazy(() => import('./pages/MockGatewayCheckoutPage'));
const LandingPage = lazy(() => import('./pages/LandingPage'));

function HotspotPermissionGuard({
  perm,
  children,
}: {
  perm: 'search' | 'generate' | 'print' | 'manage';
  children: React.ReactElement;
}) {
  const { isLevel0, hotspotManage, hotspotGenerateCard, hotspotPrint } = usePermissions();
  const allowed =
    isLevel0 ||
    (perm === 'manage' && hotspotManage) ||
    (perm === 'generate' && hotspotGenerateCard) ||
    (perm === 'print' && (hotspotPrint || hotspotGenerateCard)) ||
    (perm === 'search' && (hotspotManage || hotspotGenerateCard || hotspotPrint));
  if (!allowed) {
    return (
      <ErrorPage
        status={403}
        title="Access denied"
        message="You don't have permission to access this Hotspot module."
      />
    );
  }
  return children;
}

function RouteLoadingFallback() {
  return (
    <div className="flex items-center justify-center min-h-[45vh] w-full">
      <div className="w-8 h-8 rounded-full border-2 border-slate-200 dark:border-slate-700 border-t-blue-600 animate-spin" />
    </div>
  );
}

function MerchantAccessGuard({ children }: { children: React.ReactElement }) {
  const { isLevel0, canUseMerchantApp } = usePermissions();
  if (isLevel0 || canUseMerchantApp) {
    return children;
  }
  return (
    <ErrorPage
      status={403}
      title="Access denied"
      message="Merchant payments access is not enabled for your account."
    />
  );
}

const SAAS_LANDING_CANDIDATES: Array<{ path: string; anyOf: string[] }> = [
  { path: '/saas/dashboard', anyOf: ['saas_view_overview'] },
  { path: '/saas/tenants', anyOf: ['saas_view_tenants', 'saas_manage_tenants'] },
  { path: '/saas/network', anyOf: ['saas_view_network', 'saas_manage_network'] },
  { path: '/saas/packages', anyOf: ['saas_view_billing', 'saas_manage_billing'] },
  { path: '/saas/billing', anyOf: ['saas_view_billing', 'saas_manage_billing'] },
  { path: '/saas/global-gateway', anyOf: ['saas_view_finance', 'saas_manage_finance'] },
  { path: '/saas/sms', anyOf: ['saas_view_sms', 'saas_manage_sms'] },
  { path: '/saas/finance', anyOf: ['saas_view_finance', 'saas_manage_finance'] },
  { path: '/saas/apps', anyOf: ['saas_manage_apps'] },
  { path: '/saas/whatsapp', anyOf: ['saas_manage_whatsapp'] },
  { path: '/saas/team', anyOf: ['saas_manage_team'] },
  { path: '/saas/settings', anyOf: ['saas_manage_settings', 'saas_manage_vpn_hub'] },
];

function SaasPermissionGuard({
  anyOf,
  fallbackRedirect = false,
  children,
}: {
  anyOf: string[];
  fallbackRedirect?: boolean;
  children: React.ReactElement;
}) {
  const { isSaasOwner, hasAnyPermission } = usePermissions();
  if (isSaasOwner || hasAnyPermission(anyOf)) {
    return children;
  }
  if (fallbackRedirect) {
    const firstAllowed = SAAS_LANDING_CANDIDATES.find((c) => hasAnyPermission(c.anyOf));
    if (firstAllowed) {
      return <Navigate to={firstAllowed.path} replace />;
    }
  }
  return (
    <ErrorPage
      status={403}
      title="Access denied"
      message="You do not have permission to access this SaaS module."
    />
  );
}

/** Error page that reads status/message from location state (e.g. navigate('/error', { state: { status: 403 } })). */
function ErrorPageFromLocation() {
  const location = useLocation();
  const state = (location.state as { status?: number; title?: string; message?: string }) ?? {};
  return (
    <ErrorPage
      status={state.status ?? 404}
      title={state.title}
      message={state.message}
    />
  );
}

function AppContent() {
  const surface = getPortalSurface();

  // Global protection: Prevent restoring protected views from bfcache or browser Back button after logout
  useEffect(() => {
    const checkAuthOnNavigation = () => {
      if (surface === 'landing') return;
      const { isAuthenticated, user } = useAuthStore.getState();
      const hasSession =
        typeof window !== 'undefined'
          ? Boolean((isAuthenticated && user) || localStorage.getItem('auth_user'))
          : false;
      const path = window.location.pathname;
      if (surface === 'pay' && (path.startsWith('/dashboard') || path.startsWith('/saas'))) {
        window.location.replace('/');
        return;
      }
      const isProtected =
        path.startsWith('/dashboard') ||
        path.startsWith('/saas') ||
        (path.startsWith('/customer') &&
          !path.startsWith('/customer/login') &&
          !path.startsWith('/customer/payment-callback'));

      if (isProtected && !hasSession) {
        window.location.replace(path.startsWith('/customer') ? '/customer/login' : '/login');
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      // Only enforce redirect when restored from browser bfcache after logout
      if (event.persisted) {
        checkAuthOnNavigation();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('popstate', checkAuthOnNavigation);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('popstate', checkAuthOnNavigation);
    };
  }, [surface]);

  function RedirectCustomerInvoices() {
    const { id } = useParams<{ id: string }>();
    return <Navigate to={`/dashboard/customers/view/${id}/invoices`} replace />;
  }

  function RedirectCustomerView() {
    const { id } = useParams<{ id: string }>();
    return <Navigate to={`/dashboard/customers/view/${id}`} replace />;
  }

  function RedirectCustomerEdit() {
    const { id } = useParams<{ id: string }>();
    return <Navigate to={`/dashboard/customers/edit/${id}`} replace />;
  }

  const customerRoutes = (
    <>
      <Route
        path="/customer/login"
        element={
          <PublicRoute>
            <CustomerLoginPage />
          </PublicRoute>
        }
      />
      <Route path="/customer/payment-callback" element={<CustomerPaymentCallbackPage />} />
      <Route path="/payments/simulator" element={<MockGatewayCheckoutPage />} />
      <Route path="/topup" element={<PublicTopupPage />} />
      <Route path="/public/topup" element={<PublicTopupPage />} />
      <Route path="/p/:tenantId/:q" element={<PublicTopupPage />} />
      <Route path="/expired" element={<PublicTopupPage />} />
      <Route path="/expired/:tenantId" element={<PublicTopupPage />} />
      <Route path="/hotspot-portal/:tenantId/:deviceId" element={<HotspotPortalPage />} />

      {/* Customer portal: layout with sidebar + nested pages */}
      <Route
        path="/customer"
        element={
          <RouteGuard allow={['customer']}>
            <CustomerPortalProvider>
              <CustomerPortalLayout />
            </CustomerPortalProvider>
          </RouteGuard>
        }
      >
        <Route index element={<Navigate to="/customer/dashboard" replace />} />
        <Route path="dashboard" element={<CustomerDashboardPage />} />
        <Route path="pay-bill" element={<CustomerPayBillPage />} />
        <Route path="invoices" element={<CustomerPaymentHistoryPage />} />
        <Route path="payment-history" element={<CustomerPaymentHistoryPage />} />
        <Route path="ticket" element={<CustomerTicketPage />} />
        <Route path="report" element={<CustomerReportPage />} />
      </Route>
    </>
  );

  return (
    <BrowserRouter>
      <div className="h-screen flex flex-col overflow-hidden">
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden">
          <Suspense fallback={<RouteLoadingFallback />}>
          {surface === 'landing' ? (
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/promo-reel" element={<Suspense fallback={<div className="min-h-screen bg-[#040711] flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-slate-700 border-t-blue-500 animate-spin" /></div>}><PromoReelPage /></Suspense>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          ) : surface === 'pay' ? (
            <Routes>
              <Route path="/" element={<PublicTopupPage />} />
              <Route path="/public/topup" element={<PublicTopupPage />} />
              <Route path="/topup" element={<PublicTopupPage />} />
              <Route path="/p/:tenantId/:q" element={<PublicTopupPage />} />
              <Route path="/expired" element={<PublicTopupPage />} />
              <Route path="/expired/:tenantId" element={<PublicTopupPage />} />
              <Route path="/hotspot-portal/:tenantId/:deviceId" element={<HotspotPortalPage />} />
              {customerRoutes}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          ) : (
            <Routes>
              {/* App / Local Public & Auth routes */}
              <Route path="/landing" element={<LandingPage />} />
              <Route path="/promo-reel" element={<Suspense fallback={<div className="min-h-screen bg-[#040711] flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-slate-700 border-t-blue-500 animate-spin" /></div>}><PromoReelPage /></Suspense>} />
              <Route path="/terms" element={<LegalPolicyPage />} />
              <Route path="/privacy" element={<LegalPolicyPage />} />
              <Route path="/refund-policy" element={<LegalPolicyPage />} />
              <Route
                path="/login"
                element={
                  <PublicRoute>
                    <LoginPage />
                  </PublicRoute>
                }
              />
              {surface === 'local' ? (
                customerRoutes
              ) : (
                <>
                  <Route path="/topup" element={<PublicTopupPage />} />
                  <Route path="/public/topup" element={<PublicTopupPage />} />
                  <Route path="/p/:tenantId/:q" element={<PublicTopupPage />} />
                  <Route path="/expired" element={<PublicTopupPage />} />
                  <Route path="/expired/:tenantId" element={<PublicTopupPage />} />
                  <Route path="/hotspot-portal/:tenantId/:deviceId" element={<HotspotPortalPage />} />
                  <Route path="/customer/payment-callback" element={<CustomerPaymentCallbackPage />} />
                  <Route path="/payments/simulator" element={<MockGatewayCheckoutPage />} />
                </>
              )}
              <Route path="/customers/view/:id/invoices" element={<RedirectCustomerInvoices />} />
              <Route path="/customers/view/:id" element={<RedirectCustomerView />} />
              <Route path="/customers/edit/:id" element={<RedirectCustomerEdit />} />
              <Route path="/customers" element={<Navigate to="/dashboard/customers/all" replace />} />
              <Route path="/" element={<Navigate to="/login" replace />} />

              {/* SaaS Admin routes */}
            <Route
              path="/saas"
              element={
                <RouteGuard allow={['saas']}>
                  <SaaSLayout />
                </RouteGuard>
              }
            >
              <Route path="dashboard" element={<SaasPermissionGuard anyOf={['saas_view_overview']} fallbackRedirect><SaaSDashboard /></SaasPermissionGuard>} />
              <Route path="tenants" element={<SaasPermissionGuard anyOf={['saas_view_tenants', 'saas_manage_tenants']}><ISPsListPage /></SaasPermissionGuard>} />
              <Route path="tenants/:tenantId/payment-callback" element={<PaymentCallbackPage />} />
              <Route path="tenants/:tenantId" element={<SaasPermissionGuard anyOf={['saas_view_tenants', 'saas_manage_tenants', 'saas_view_network', 'saas_manage_network']}><ISPProfilePage /></SaasPermissionGuard>} />
              <Route path="packages" element={<SaasPermissionGuard anyOf={['saas_view_billing', 'saas_manage_billing']}><SaaSPackagesPage /></SaasPermissionGuard>} />
              <Route path="billing" element={<SaasPermissionGuard anyOf={['saas_view_billing', 'saas_manage_billing']}><SaaSPlatformBillingPage /></SaasPermissionGuard>} />
              <Route path="global-gateway" element={<SaasPermissionGuard anyOf={['saas_view_finance', 'saas_manage_finance']}><SaaSGlobalGatewayPage /></SaasPermissionGuard>} />
              <Route path="sms" element={<SaasPermissionGuard anyOf={['saas_view_sms', 'saas_manage_sms']}><SaaSSmsPage /></SaasPermissionGuard>} />
              <Route path="finance" element={<SaasPermissionGuard anyOf={['saas_view_finance', 'saas_manage_finance']}><SaaSFinancePage /></SaasPermissionGuard>} />
              <Route path="apps" element={<SaasPermissionGuard anyOf={['saas_manage_apps']}><SaaSAppsPage /></SaasPermissionGuard>} />
              <Route path="whatsapp" element={<SaasPermissionGuard anyOf={['saas_manage_whatsapp']}><SaaSWhatsappPage /></SaasPermissionGuard>} />
              <Route path="customers" element={<SaasPermissionGuard anyOf={['saas_view_tenants', 'saas_manage_tenants']}><GlobalCustomersPage /></SaasPermissionGuard>} />
              <Route path="network" element={<SaasPermissionGuard anyOf={['saas_view_network', 'saas_manage_network']}><GlobalNetworkPage /></SaasPermissionGuard>} />
              <Route path="team" element={<SaasPermissionGuard anyOf={['saas_manage_team']}><SaaSTeamPage /></SaasPermissionGuard>} />
              <Route path="settings" element={<SaasPermissionGuard anyOf={['saas_manage_settings', 'saas_manage_vpn_hub']}><SaaSSettingsPage /></SaasPermissionGuard>} />
              <Route path="profile" element={<SaaSProfilePage />} />
              <Route path="change-password" element={<ChangePasswordPage />} />
              <Route index element={<Navigate to="/saas/dashboard" replace />} />
            </Route>

            {/* Tenant routes */}
            <Route
              path="/dashboard"
              element={
                <RouteGuard allow={['isp']}>
                  <TenantLayout />
                </RouteGuard>
              }
            >
              <Route index element={<TenantDashboard />} />
              <Route path="pppoe-logs" element={<PppoeLogsPage />} />
              <Route path="customers" element={<Navigate to="/dashboard/customers/all" replace />} />
              <Route path="customers/pppoe-logs" element={<Navigate to="/dashboard/pppoe-logs" replace />} />
              <Route path="customers/expiring-soon" element={<Navigate to="/dashboard/billing/expire-7-days" replace />} />
              <Route path="customers/high-traffic" element={<HighTrafficUsersPage />} />
              <Route
                path="customers/second-router-list"
                element={
                  <FeatureGuard feature="secondRouter">
                    <SecondRouterListPage />
                  </FeatureGuard>
                }
              />
              <Route path="customers/task-logs/:customerId" element={<CustomerLogsPage />} />
              <Route path="customers/logs/:customerId" element={<CustomerLogsPage />} />
              <Route path="customers/:type" element={<CustomersPage />} />
              <Route path="customers/view/:id" element={<CustomerDetailPage />} />
              <Route path="customers/view/:id/invoices" element={<CustomerInvoicesPage />} />
              <Route path="customers/edit/:id" element={<EditCustomerPage />} />
              <Route path="billing/auto-cutoff" element={<Navigate to="/dashboard/settings/auto-cutoff" replace />} />
              <Route path="billing/bulk-renew" element={<BulkCustomerRenewPage />} />
              <Route path="billing/:type" element={<BillingPage />} />
              <Route path="billing" element={<Navigate to="/dashboard/billing/all" replace />} />
              <Route path="sms/:type" element={<FeatureGuard feature="sms"><AgentRestrictedGuard><SMSPage /></AgentRestrictedGuard></FeatureGuard>} />
              <Route path="sms" element={<FeatureGuard feature="sms"><AgentRestrictedGuard><Navigate to="/dashboard/sms/send" replace /></AgentRestrictedGuard></FeatureGuard>} />
              <Route path="hotspot/card-search" element={<FeatureGuard feature="hotspot"><HotspotPermissionGuard perm="search"><HotspotCardSearchPage /></HotspotPermissionGuard></FeatureGuard>} />
              <Route path="hotspot/card-generator" element={<FeatureGuard feature="hotspot"><HotspotPermissionGuard perm="generate"><HotspotCardGeneratorPage /></HotspotPermissionGuard></FeatureGuard>} />
              <Route path="hotspot/card-print" element={<FeatureGuard feature="hotspot"><HotspotPermissionGuard perm="print"><HotspotCardPrintPage /></HotspotPermissionGuard></FeatureGuard>} />
              <Route path="hotspot/online" element={<FeatureGuard feature="hotspot"><HotspotPermissionGuard perm="manage"><HotspotSessionsPage mode="online" /></HotspotPermissionGuard></FeatureGuard>} />
              <Route path="hotspot/offline" element={<FeatureGuard feature="hotspot"><HotspotPermissionGuard perm="manage"><HotspotSessionsPage mode="offline" /></HotspotPermissionGuard></FeatureGuard>} />
              <Route path="hotspot/logs" element={<FeatureGuard feature="hotspot"><HotspotPermissionGuard perm="manage"><HotspotLogsPage /></HotspotPermissionGuard></FeatureGuard>} />
              <Route path="hotspot/setup" element={<FeatureGuard feature="hotspot"><AdminOnlyGuard><HotspotSetupPage /></AdminOnlyGuard></FeatureGuard>} />
              <Route path="my-packages" element={<MyPackagesPage />} />
              <Route path="reseller" element={<FeatureGuard feature="reseller"><AgentRestrictedGuard><ResellerPage /></AgentRestrictedGuard></FeatureGuard>} />
              <Route path="topup-balance" element={<TopupBalancePage />} />
              <Route path="billing/topup-balance" element={<TopupBalancePage />} />
              <Route path="reseller/plan-permission/:userId" element={<FeatureGuard feature="reseller"><AgentRestrictedGuard><PlanPermissionPage /></AgentRestrictedGuard></FeatureGuard>} />
              <Route path="reseller/login-log" element={<FeatureGuard feature="reseller"><AgentRestrictedGuard><LoginLogPage /></AgentRestrictedGuard></FeatureGuard>} />
              <Route path="reseller/login-log/:userId" element={<FeatureGuard feature="reseller"><AgentRestrictedGuard><LoginLogPage /></AgentRestrictedGuard></FeatureGuard>} />
              <Route path="report" element={<Navigate to="/dashboard/report/reseller-wise-customers" replace />} />
              <Route path="report/reseller-wise-customers" element={<FeatureGuard feature="reseller"><ResellerWiseCustomersPage /></FeatureGuard>} />
              <Route path="report/area-wise-customers" element={<AreaWiseCustomersPage />} />
              <Route path="report/server-wise-customers" element={<AdminOnlyGuard><ServerWiseCustomersPage /></AdminOnlyGuard>} />
              <Route path="report/btrc" element={<AdminOnlyGuard><BtrcReportPage /></AdminOnlyGuard>} />
              <Route path="report/ledger" element={<AdminOnlyGuard><FinancialLedgerPage /></AdminOnlyGuard>} />
              <Route path="report/financial-ledger" element={<AdminOnlyGuard><FinancialLedgerPage /></AdminOnlyGuard>} />
              <Route path="report/reconciliation" element={<AdminOnlyGuard><ReconciliationReportPage /></AdminOnlyGuard>} />
              <Route path="report/online-transactions" element={<AdminOnlyGuard><OnlineTransactionsPage /></AdminOnlyGuard>} />
              <Route path="report/merchant-payments" element={<MerchantAccessGuard><MerchantPaymentsPage /></MerchantAccessGuard>} />
              <Route path="report/customer-payments" element={<CustomerPaymentsPage />} />
              <Route path="report/recharge-history" element={<RechargeHistoryPage />} />
              <Route path="report/invoices" element={<InvoicesReportPage />} />
              <Route path="report/activity-logs" element={<ActivityLogsPage />} />
              <Route path="activity-logs" element={<ActivityLogsPage />} />
              <Route path="support/activity-log" element={<ActivityLogsPage />} />
              <Route
                path="map"
                element={
                  <FeatureGuard feature="map">
                    <MapPage />
                  </FeatureGuard>
                }
              />
              <Route
                path="map/ftth"
                element={
                  <FeatureGuard feature="map">
                    <FtthMapPage />
                  </FeatureGuard>
                }
              />
              <Route path="support/:type" element={<SupportPage />} />
              <Route path="support" element={<Navigate to="/dashboard/support/ticket" replace />} />
              <Route path="network/mikrotik" element={<AdminOnlyGuard><MikroTikPage /></AdminOnlyGuard>} />
              <Route path="network/package-copy" element={<AdminOnlyGuard><PackageCopyPage /></AdminOnlyGuard>} />
              <Route path="network/packages" element={<AdminOnlyGuard><PackagePlansPage /></AdminOnlyGuard>} />
              <Route path="network/monitoring" element={<AdminOnlyGuard><NetworkMonitoringPage /></AdminOnlyGuard>} />
              <Route path="network/monitoring/live-traffic" element={<AdminOnlyGuard><LiveTrafficPage /></AdminOnlyGuard>} />
              <Route path="network/outage-broadcast" element={<AdminOnlyGuard><OutageBroadcastPage /></AdminOnlyGuard>} />
              <Route path="network/olt" element={<AdminOnlyGuard><OltPage /></AdminOnlyGuard>} />
              <Route path="network/olt/:id" element={<AdminOnlyGuard><OltDetailPage /></AdminOnlyGuard>} />
              <Route path="network/olt/view/:id" element={<AdminOnlyGuard><OltDetailPage /></AdminOnlyGuard>} />
              <Route path="network/:type" element={<AdminOnlyGuard><NetworkPage /></AdminOnlyGuard>} />
              <Route path="network" element={<Navigate to="/dashboard/network/mikrotik" replace />} />
              <Route path="service-area/areas" element={<ServiceAreasPage />} />
              <Route path="service-area/sub-areas" element={<SubAreasPage />} />
              <Route path="settings" element={<Navigate to="/dashboard/settings/company-profile" replace />} />
              <Route path="settings/company-profile" element={<AdminOnlyGuard><CompanyProfilePage /></AdminOnlyGuard>} />
              <Route path="subscription" element={<AdminOnlyGuard><TenantSaasBillingPage /></AdminOnlyGuard>} />
              <Route path="saas-billing" element={<Navigate to="/dashboard/subscription" replace />} />
              <Route path="settings/auto-cutoff" element={<AdminOnlyGuard><AutoCutoffEnginePage /></AdminOnlyGuard>} />
              <Route path="settings/apps" element={<AdminOnlyGuard><TenantAppsPage /></AdminOnlyGuard>} />
              <Route path="settings/whatsapp" element={<AdminOnlyGuard><TenantWhatsappPage /></AdminOnlyGuard>} />
              <Route path="settings/company-setup" element={<Navigate to="/dashboard/settings/company-profile" replace />} />
              <Route path="settings/company" element={<Navigate to="/dashboard/settings/company-profile" replace />} />
              <Route path="settings/import" element={<AdminOnlyGuard><ImportPage /></AdminOnlyGuard>} />
              <Route path="import" element={<Navigate to="/dashboard/settings/import" replace />} />
              <Route path="profile" element={<AdminOnlyGuard><CompanyProfilePage /></AdminOnlyGuard>} />
              <Route path="change-password" element={<ChangePasswordPage />} />
              {/* Dashboard catch-all: 404 for unknown paths under /dashboard */}
              <Route path="*" element={<ErrorPage status={404} />} />
            </Route>

            {/* Explicit error route: use navigate('/error', { state: { status: 403, message: '...' } }) to show error */}
            <Route path="/error" element={<ErrorPageFromLocation />} />

              {/* Catch-all: 404 for unknown routes */}
              <Route path="*" element={<ErrorPage status={404} />} />
            </Routes>
          )}
          </Suspense>
        </div>
      </div>
    </BrowserRouter>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <LoadingProvider>
            <AppContent />
          </LoadingProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
