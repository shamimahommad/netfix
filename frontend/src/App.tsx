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
import SaaSDashboard from './pages/SaaSDashboard';
import SaaSPackagesPage from './pages/SaaSPackagesPage';
import SaaSPlatformBillingPage from './pages/SaaSPlatformBillingPage';
import SaaSSettingsPage from './pages/SaaSSettingsPage';
import SaaSAppsPage from './pages/SaaSAppsPage';
import SaaSWhatsappPage from './pages/SaaSWhatsappPage';
import SaaSTeamPage from './pages/SaaSTeamPage';
import SaaSGlobalGatewayPage from './pages/SaaSGlobalGatewayPage';
import SaaSSmsPage from './pages/SaaSSmsPage';
import SaaSFinancePage from './pages/SaaSFinancePage';
import TenantSaasBillingPage from './pages/TenantSaasBillingPage';
import LegalPolicyPage from './pages/LegalPolicyPage';
const PromoReelPage = lazy(() => import('./pages/PromoReelPage'));
import GlobalCustomersPage from './pages/GlobalCustomersPage';
import GlobalNetworkPage from './pages/GlobalNetworkPage';
import TenantDashboard from './pages/TenantDashboard';
import CustomersPage from './pages/CustomersPage';
import CustomerDetailPage from './pages/CustomerDetailPage';
import EditCustomerPage from './pages/EditCustomerPage';
import ISPsListPage from './pages/ISPsListPage';
import ISPProfilePage from './pages/ISPProfilePage';
import BillingPage from './pages/BillingPage';
import AutoCutoffEnginePage from './pages/AutoCutoffEnginePage';
import SMSPage from './pages/SMSPage';
import SupportPage from './pages/SupportPage';
import NetworkPage from './pages/NetworkPage';
import MikroTikPage from './pages/MikroTikPage';
import OltPage from './pages/OltPage';
import OltDetailPage from './pages/OltDetailPage';
import PackageCopyPage from './pages/PackageCopyPage';
import PlaceholderPage from './pages/PlaceholderPage';
import PppoeLogsPage from './pages/PppoeLogsPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import SaaSProfilePage from './pages/SaaSProfilePage';
import MerchantPaymentsPage from './pages/MerchantPaymentsPage';
import FeatureGuard from './components/FeatureGuard';
import PackagePlansPage from './pages/PackagePlansPage';
import { RouteGuard } from './components/RouteGuard';
import { AdminOnlyGuard } from './components/AdminOnlyGuard';
import AgentRestrictedGuard from './components/AgentRestrictedGuard';
import ServiceAreasPage from './pages/ServiceAreasPage';
import SubAreasPage from './pages/SubAreasPage';
import LiveTrafficPage from './pages/LiveTrafficPage';
import NetworkMonitoringPage from './pages/NetworkMonitoringPage';
import ResellerPage from './pages/ResellerPage';
import PlanPermissionPage from './pages/PlanPermissionPage';
import LoginLogPage from './pages/LoginLogPage';
import CustomerTaskLogsPage from './pages/CustomerTaskLogsPage';
import CustomerLogsPage from './pages/CustomerLogsPage';
import CustomerInvoicesPage from './pages/CustomerInvoicesPage';
import BulkCustomerRenewPage from './pages/BulkCustomerRenewPage';
import RechargeHistoryPage from './pages/RechargeHistoryPage';
import CustomerPaymentsPage from './pages/CustomerPaymentsPage';
import TopupBalancePage from './pages/TopupBalancePage';
import ResellerWiseCustomersPage from './pages/ResellerWiseCustomersPage';
import MyPackagesPage from './pages/MyPackagesPage';
import AreaWiseCustomersPage from './pages/AreaWiseCustomersPage';
import ImportPage from './pages/ImportPage';
import CompanyProfilePage from './pages/CompanyProfilePage';
import TenantAppsPage from './pages/TenantAppsPage';
import TenantWhatsappPage from './pages/TenantWhatsappPage';
import OutageBroadcastPage from './pages/OutageBroadcastPage';
import ServerWiseCustomersPage from './pages/ServerWiseCustomersPage';
import InvoicesReportPage from './pages/InvoicesReportPage';
import FinancialLedgerPage from './pages/FinancialLedgerPage';
import ReconciliationReportPage from './pages/ReconciliationReportPage';
import OnlineTransactionsPage from './pages/OnlineTransactionsPage';
import BtrcReportPage from './pages/BtrcReportPage';
import MapPage from './pages/MapPage';
import FtthMapPage from './pages/FtthMapPage';
import ActivityLogsPage from './pages/ActivityLogsPage';
import PaymentCallbackPage from './pages/PaymentCallbackPage';
import CustomerLoginPage from './pages/CustomerLoginPage';
import CustomerDashboardPage from './pages/CustomerDashboardPage';
import CustomerPayBillPage from './pages/CustomerPayBillPage';
import CustomerPaymentHistoryPage from './pages/CustomerPaymentHistoryPage';
import CustomerTicketPage from './pages/CustomerTicketPage';
import CustomerReportPage from './pages/CustomerReportPage';
import CustomerPaymentCallbackPage from './pages/CustomerPaymentCallbackPage';
import PublicTopupPage from './pages/PublicTopupPage';
import MockGatewayCheckoutPage from './pages/MockGatewayCheckoutPage';
import CustomerPortalLayout from './components/layout/CustomerPortalLayout';
import Footer from './components/layout/Footer';
import { CustomerPortalProvider } from './contexts/CustomerPortalContext';
import ErrorPage from './pages/ErrorPage';
import LandingPage from './pages/LandingPage';
import { getPortalSurface } from './lib/domainRouting';
import { useAuthStore } from './stores/authStore';
import { usePermissions } from './hooks/usePermissions';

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
        <Route path="payment-history" element={<CustomerPaymentHistoryPage />} />
        <Route path="ticket" element={<CustomerTicketPage />} />
        <Route path="report" element={<CustomerReportPage />} />
      </Route>
    </>
  );

  return (
    <BrowserRouter>
      <div className="h-screen flex flex-col overflow-hidden">
        <main className="flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden">
          {surface === 'landing' ? (
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/promo-reel" element={<Suspense fallback={<div className="min-h-screen bg-[#040711]" />}><PromoReelPage /></Suspense>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          ) : surface === 'pay' ? (
            <Routes>
              <Route path="/" element={<PublicTopupPage />} />
              {customerRoutes}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          ) : (
            <Routes>
              {/* App / Local Public & Auth routes */}
              <Route path="/landing" element={<LandingPage />} />
              <Route path="/promo-reel" element={<Suspense fallback={<div className="min-h-screen bg-[#040711]" />}><PromoReelPage /></Suspense>} />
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
              <Route path="hotspot/card-search" element={<FeatureGuard feature="hotspot"><PlaceholderPage title="Card Search" description="Search for hotspot cards by card number, username, or other criteria." /></FeatureGuard>} />
              <Route path="hotspot/card-generator" element={<FeatureGuard feature="hotspot"><PlaceholderPage title="Card Generator" description="Generate new hotspot access cards with customizable validity periods and data limits." /></FeatureGuard>} />
              <Route path="hotspot/card-print" element={<FeatureGuard feature="hotspot"><PlaceholderPage title="Card Print" description="Print hotspot access cards with QR codes and credentials." /></FeatureGuard>} />
              <Route path="hotspot/online" element={<FeatureGuard feature="hotspot"><PlaceholderPage title="Hotspot Online Customers" description="View all currently active hotspot sessions and connected users." /></FeatureGuard>} />
              <Route path="hotspot/offline" element={<FeatureGuard feature="hotspot"><PlaceholderPage title="Hotspot Offline Customers" description="View all disconnected hotspot users and session history." /></FeatureGuard>} />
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
              <Route path="saas-billing" element={<AdminOnlyGuard><TenantSaasBillingPage /></AdminOnlyGuard>} />
              <Route path="settings/auto-cutoff" element={<AdminOnlyGuard><AutoCutoffEnginePage /></AdminOnlyGuard>} />
              <Route path="settings/apps" element={<AdminOnlyGuard><TenantAppsPage /></AdminOnlyGuard>} />
              <Route path="settings/whatsapp" element={<AdminOnlyGuard><TenantWhatsappPage /></AdminOnlyGuard>} />
              <Route path="settings/company-setup" element={<Navigate to="/dashboard/settings/company-profile" replace />} />
              <Route path="settings/company" element={<Navigate to="/dashboard/settings/company-profile" replace />} />
              <Route path="settings/import" element={<AdminOnlyGuard><ImportPage /></AdminOnlyGuard>} />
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
        </main>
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
