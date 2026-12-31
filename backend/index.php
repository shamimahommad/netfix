<?php
/**
 * Mugdho ISP Billing & Bandwidth Management SaaS - Core PHP API Engine
 * Unified Single Entry Point with Clean URL Routing
 * Full REST API Implementation matching NestJS and React contracts
 */

require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/cors.php';
handleCors();

$isProductionEnv = in_array(strtolower((string)(getenv('APP_ENV') ?: 'production')), ['production', 'prod', 'live'], true);
ini_set('display_errors', $isProductionEnv ? '0' : '1');
ini_set('log_errors', '1');

require_once __DIR__ . '/lib/Response.php';
require_once __DIR__ . '/lib/JWT.php';
require_once __DIR__ . '/lib/AuthMiddleware.php';

// Global Exception Handler for Clean JSON Responses
set_exception_handler(function (Throwable $e) {
    error_log('Uncaught Exception: ' . $e->getMessage() . "\n" . $e->getTraceAsString());
    Response::error('Service temporarily unavailable. Please try again later.', 500);
});

// Controllers
require_once __DIR__ . '/controllers/AuthController.php';
require_once __DIR__ . '/controllers/DashboardController.php';
require_once __DIR__ . '/controllers/CustomersController.php';
require_once __DIR__ . '/controllers/BillingController.php';
require_once __DIR__ . '/controllers/PaymentsController.php';
require_once __DIR__ . '/controllers/PaymentGatewayController.php';
require_once __DIR__ . '/controllers/ResellersController.php';
require_once __DIR__ . '/controllers/AccessProfilesController.php';
require_once __DIR__ . '/controllers/NetworkController.php';
require_once __DIR__ . '/controllers/ServiceAreaController.php';
require_once __DIR__ . '/controllers/SmsController.php';
require_once __DIR__ . '/controllers/TenantsController.php';
require_once __DIR__ . '/controllers/CustomerPortalController.php';
require_once __DIR__ . '/controllers/UsersController.php';
require_once __DIR__ . '/controllers/SaaSWhatsappController.php';
require_once __DIR__ . '/controllers/TenantWhatsappController.php';
require_once __DIR__ . '/controllers/SearchController.php';
require_once __DIR__ . '/controllers/TaskLogsController.php';
require_once __DIR__ . '/controllers/CustomerLogsController.php';
require_once __DIR__ . '/controllers/ActivityLogsController.php';
require_once __DIR__ . '/lib/ActivityLogger.php';
require_once __DIR__ . '/controllers/PublicTopupController.php';
require_once __DIR__ . '/controllers/CompanyProfileController.php';
require_once __DIR__ . '/controllers/SaaSPackagesController.php';
require_once __DIR__ . '/controllers/SaaSPlatformBillingController.php';
require_once __DIR__ . '/controllers/HealthController.php';
require_once __DIR__ . '/controllers/BillingCronController.php';
require_once __DIR__ . '/controllers/OltCronController.php';
require_once __DIR__ . '/controllers/PlatformSettingsController.php';
require_once __DIR__ . '/controllers/FtthController.php';
require_once __DIR__ . '/controllers/BtrcReportController.php';
require_once __DIR__ . '/controllers/TicketController.php';
require_once __DIR__ . '/controllers/SaaSAppsController.php';
require_once __DIR__ . '/controllers/MerchantAppController.php';
require_once __DIR__ . '/controllers/HotspotController.php';
require_once __DIR__ . '/controllers/TenantAppsController.php';
require_once __DIR__ . '/controllers/OutageBroadcastController.php';
require_once __DIR__ . '/controllers/SaaSGlobalFinanceController.php';
require_once __DIR__ . '/controllers/SaasTeamController.php';

// Parse Request Path and Method
$rawUri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Normalize URI (strip /backend, /api/v1, /api prefixes)
$uri = preg_replace('#^/backend#', '', $rawUri);
$uri = preg_replace('#^/api/v1#', '', $uri);
$uri = preg_replace('#^/api#', '', $uri);
$uri = rtrim($uri, '/');
if ($uri === '') {
    $uri = '/';
}

// ---------------------------------------------------------------------
// HEALTH CHECK & SYSTEM INIT
// ---------------------------------------------------------------------
if (in_array($uri, ['/', '/health', '/healthcheck', '/health-check', '/ping', '/status', '/api/health', '/api/healthcheck'], true)) {
    HealthController::check();
}

if ($method === 'GET' && in_array($uri, ['/saas/telemetry', '/saas/health', '/api/saas/telemetry'], true)) {
    HealthController::detailed();
}

if ($uri === '/system/init-db') {
    if ($isProductionEnv) {
        Response::error('Endpoint disabled in production.', 403);
    }
    $user = AuthMiddleware::requireAuth();
    if (($user['role'] ?? '') !== 'saas_admin') {
        Response::error('Forbidden: SaaS Admin required.', 403);
    }
    try {
        $db = Database::getConnection();
        Database::ensureTables($db, true);
        $count = (int)$db->query("SELECT COUNT(*) FROM users")->fetchColumn();
        Response::json([
            'success' => true,
            'message' => "Database auto-migrated successfully. Found {$count} registered users.",
            'users_count' => $count,
        ]);
    } catch (Throwable $e) {
        error_log('Failed to initialize database: ' . $e->getMessage());
        Response::error('Service temporarily unavailable. Please try again later.', 500);
    }
}

// ---------------------------------------------------------------------
// AUTHENTICATION ROUTES
// ---------------------------------------------------------------------
if ($method === 'POST' && $uri === '/auth/login') {
    AuthController::login();
}
if ($method === 'POST' && $uri === '/auth/customer-login') {
    AuthController::customerLogin();
}
if ($method === 'POST' && $uri === '/auth/refresh') {
    AuthController::refresh();
}
if ($method === 'POST' && $uri === '/auth/logout') {
    AuthController::logout();
}
if ($method === 'GET' && $uri === '/auth/me') {
    AuthController::me();
}
if ($method === 'PUT' && ($uri === '/auth/profile' || $uri === '/users/profile' || $uri === '/users/me')) {
    AuthController::updateProfile();
}
if ($method === 'POST' && $uri === '/auth/change-password') {
    AuthController::changePassword();
}
if ($method === 'GET' && preg_match('#^/auth/impersonate/can/([^/]+)$#', $uri, $m)) {
    AuthController::canImpersonate($m[1]);
}
if ($method === 'GET' && $uri === '/auth/impersonate/can-batch') {
    AuthController::canImpersonateBatch();
}
if ($method === 'POST' && preg_match('#^/auth/impersonate/exit$#', $uri)) {
    AuthController::exitImpersonate();
}
if ($method === 'POST' && preg_match('#^/auth/impersonate/([^/]+)$#', $uri, $m)) {
    AuthController::impersonate($m[1]);
}

// ---------------------------------------------------------------------
// DASHBOARD ROUTES
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/dashboard/saas' || $uri === '/saas/dashboard')) {
    DashboardController::saasStats();
}

// ---------------------------------------------------------------------
// SAAS PACKAGES & PLATFORM SUBSCRIPTION BILLING
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/public/saas/packages' || $uri === '/public/packages')) {
    SaaSPackagesController::publicList();
}
if ($method === 'GET' && ($uri === '/saas/packages' || $uri === '/packages/saas')) {
    SaaSPackagesController::list();
}
if ($method === 'POST' && ($uri === '/saas/packages' || $uri === '/packages/saas')) {
    SaaSPackagesController::create();
}
if ($method === 'POST' && $uri === '/saas/packages/assign') {
    SaaSPackagesController::assignTenantPackage();
}
if ($method === 'PUT' && preg_match('#^/saas/packages/([^/]+)$#', $uri, $m)) {
    SaaSPackagesController::update($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/saas/packages/([^/]+)$#', $uri, $m)) {
    SaaSPackagesController::delete($m[1]);
}
if ($method === 'GET' && ($uri === '/saas/billing/overview' || $uri === '/saas/billing')) {
    SaaSPlatformBillingController::overview();
}
if ($method === 'POST' && $uri === '/saas/billing/record-payment') {
    SaaSPlatformBillingController::recordPayment();
}
if ($method === 'POST' && $uri === '/saas/billing/extend-trial') {
    SaaSPlatformBillingController::extendTrial();
}
if ($method === 'POST' && $uri === '/saas/billing/generate-invoice') {
    SaaSPlatformBillingController::generateInvoice();
}
if ($method === 'POST' && $uri === '/saas/billing/run-auto') {
    SaaSPlatformBillingController::runAutoBilling();
}
// SAAS GLOBAL GATEWAY, SMS POOL, SMTP & PROFIT ANALYTICS
if ($method === 'GET' && $uri === '/saas/global-gateway/overview') {
    SaaSGlobalFinanceController::getGlobalGatewayOverview();
}
if ($method === 'POST' && $uri === '/saas/global-gateway/gateways') {
    SaaSGlobalFinanceController::savePlatformGateways();
}
if ($method === 'POST' && $uri === '/saas/global-gateway/test') {
    SaaSGlobalFinanceController::testPlatformGateway();
}
if ($method === 'PUT' && preg_match('#^/saas/tenants/([^/]+)/gateway-sms-mode$#', $uri, $m)) {
    SaaSGlobalFinanceController::updateTenantGatewaySmsMode($m[1]);
}
if ($method === 'POST' && $uri === '/saas/global-gateway/payouts') {
    SaaSGlobalFinanceController::createPayout();
}
if ($method === 'GET' && $uri === '/saas/sms/overview') {
    SaaSGlobalFinanceController::getPlatformSmsOverview();
}
if ($method === 'POST' && $uri === '/saas/sms/config') {
    SaaSGlobalFinanceController::savePlatformSmsConfig();
}
if ($method === 'POST' && $uri === '/saas/sms/test') {
    SaaSGlobalFinanceController::testPlatformSms();
}
if ($method === 'POST' && $uri === '/saas/sms/credit-adjust') {
    SaaSGlobalFinanceController::adjustTenantSmsCredit();
}
if ($method === 'GET' && $uri === '/saas/smtp-settings') {
    SaaSGlobalFinanceController::getSmtpConfig();
}
if ($method === 'POST' && $uri === '/saas/smtp-settings') {
    SaaSGlobalFinanceController::saveSmtpConfig();
}
if ($method === 'POST' && $uri === '/saas/smtp-settings/test') {
    SaaSGlobalFinanceController::sendTestEmail();
}
if ($method === 'GET' && $uri === '/saas/finance/overview') {
    SaaSGlobalFinanceController::getFinanceOverview();
}
if ($method === 'POST' && $uri === '/saas/finance/expenses') {
    SaaSGlobalFinanceController::createExpense();
}
if ($method === 'DELETE' && preg_match('#^/saas/finance/expenses/([0-9]+)$#', $uri, $m)) {
    SaaSGlobalFinanceController::deleteExpense($m[1]);
}
// ISP ADMIN: SAAS SUBSCRIPTION, GLOBAL GATEWAY EARNINGS & SMS WALLET
if ($method === 'GET' && $uri === '/tenant/saas-billing/summary') {
    SaaSGlobalFinanceController::getTenantBillingSummary();
}
if ($method === 'POST' && $uri === '/tenant/saas-billing/pay-invoice') {
    SaaSGlobalFinanceController::initiateSaasInvoicePayment();
}
if ($method === 'POST' && $uri === '/tenant/saas-billing/pay-invoice-from-global') {
    SaaSGlobalFinanceController::paySaasInvoiceFromGlobalBalance();
}
if ($method === 'POST' && $uri === '/tenant/saas-billing/sms-topup') {
    SaaSGlobalFinanceController::initiateSmsCreditTopup();
}
if ($method === 'POST' && $uri === '/tenant/saas-billing/sms-from-global') {
    SaaSGlobalFinanceController::buySmsCreditFromGlobalBalance();
}
if ($method === 'POST' && $uri === '/tenant/saas-billing/request-payout') {
    SaaSGlobalFinanceController::requestTenantPayout();
}
if ($method === 'GET' && ($uri === '/saas/customers' || $uri === '/api/saas/customers')) {
    CustomersController::saasIndex();
}
if ($method === 'GET' && ($uri === '/saas/network' || $uri === '/api/saas/network')) {
    NetworkController::saasIndex();
}
if ($method === 'GET' && $uri === '/saas/team') {
    SaasTeamController::index();
}
if ($method === 'POST' && $uri === '/saas/team') {
    SaasTeamController::create();
}
if ($method === 'PUT' && preg_match('#^/saas/team/([0-9]+)$#', $uri, $m)) {
    SaasTeamController::update($m[1]);
}
if ($method === 'POST' && preg_match('#^/saas/team/([0-9]+)/reset-password$#', $uri, $m)) {
    SaasTeamController::resetPassword($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/saas/team/([0-9]+)$#', $uri, $m)) {
    SaasTeamController::delete($m[1]);
}
if ($method === 'GET' && $uri === '/saas/apps') {
    SaaSAppsController::overview();
}
if ($method === 'PUT' && $uri === '/saas/apps/settings') {
    SaaSAppsController::updateSettings();
}
if ($method === 'POST' && $uri === '/saas/apps/prune-stale') {
    SaaSAppsController::pruneStaleDevices();
}
if ($method === 'GET' && preg_match('#^/saas/apps/([a-z0-9_]+)/devices$#', $uri, $m)) {
    SaaSAppsController::devices($m[1]);
}
if ($method === 'PUT' && preg_match('#^/saas/apps/([a-z0-9_]+)$#', $uri, $m)) {
    SaaSAppsController::updateApp($m[1]);
}
if ($method === 'GET' && $uri === '/saas/whatsapp') {
    SaaSWhatsappController::overview();
}
if ($method === 'PUT' && $uri === '/saas/whatsapp/config') {
    SaaSWhatsappController::saveConfig();
}
if ($method === 'POST' && $uri === '/saas/whatsapp/master/connect') {
    SaaSWhatsappController::connectMaster();
}
if ($method === 'POST' && $uri === '/saas/whatsapp/master/disconnect') {
    SaaSWhatsappController::disconnectMaster();
}
if ($method === 'GET' && $uri === '/saas/whatsapp/master/groups') {
    SaaSWhatsappController::listMasterGroups();
}
if ($method === 'PUT' && preg_match('#^/saas/whatsapp/tenants/([0-9]+)/group$#', $uri, $m)) {
    SaaSWhatsappController::saveTenantGroup($m[1]);
}
if ($method === 'POST' && preg_match('#^/saas/whatsapp/tenants/([0-9]+)/test$#', $uri, $m)) {
    SaaSWhatsappController::testGroupAlert($m[1]);
}
if ($method === 'GET' && $uri === '/dashboard/stats') {
    DashboardController::stats();
}
if ($method === 'GET' && $uri === '/dashboard/charts') {
    DashboardController::charts();
}
if ($method === 'GET' && $uri === '/dashboard/recent-activity') {
    DashboardController::recentActivity();
}

// ---------------------------------------------------------------------
// CUSTOMERS ROUTES
// ---------------------------------------------------------------------
if ($method === 'POST' && ($uri === '/customers/sync-online' || $uri === '/customers/sync-active-sessions' || $uri === '/network/sync-active-sessions')) {
    CustomersController::syncOnlineSessions();
}
if ($method === 'GET' && $uri === '/customers') {
    CustomersController::index();
}
if ($method === 'GET' && $uri === '/customers/next-code') {
    CustomersController::nextCode();
}
if ($method === 'POST' && ($uri === '/customers/reserve-id' || $uri === '/api/customers/reserve-id' || $uri === '/api/customers/reserve-id.php')) {
    CustomersController::reserveId();
}
if ($method === 'POST' && ($uri === '/customers/release-id' || $uri === '/api/customers/release-id' || $uri === '/api/customers/release-id.php')) {
    CustomersController::releaseId();
}
if ($method === 'GET' && $uri === '/customers/reports/reseller-wise') {
    CustomersController::reportsResellerWise();
}
if ($method === 'GET' && $uri === '/customers/reports/area-wise') {
    CustomersController::reportsAreaWise();
}
if ($method === 'GET' && $uri === '/customers/reports/server-wise') {
    CustomersController::reportsServerWise();
}
if ($method === 'GET' && $uri === '/customers/map') {
    CustomersController::map();
}
if ($method === 'GET' && $uri === '/customers/high-traffic') {
    CustomersController::highTraffic();
}
if ($method === 'GET' && $uri === '/customers/second-router-routers') {
    CustomersController::secondRouterRouters();
}
if ($method === 'GET' && $uri === '/customers/second-router-users') {
    CustomersController::secondRouterUsers();
}
if ($method === 'POST' && $uri === '/customers/second-router-setup') {
    CustomersController::secondRouterSetup();
}
if ($method === 'POST' && $uri === '/customers/second-router-action') {
    CustomersController::secondRouterAction();
}
if ($method === 'POST' && $uri === '/customers/onboard') {
    CustomersController::onboard();
}
if ($method === 'POST' && $uri === '/customers/import-batch') {
    CustomersController::importBatch();
}
if ($method === 'POST' && $uri === '/customers/delete-all') {
    CustomersController::deleteAll();
}
if ($method === 'POST' && $uri === '/customers') {
    CustomersController::create();
}
if ($method === 'GET' && ($uri === '/customers/list' || $uri === '/customers/list.php')) {
    require __DIR__ . '/api/customers/list.php';
    exit;
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/mac-status$#', $uri, $m)) {
    CustomersController::macStatus($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/sync$#', $uri, $m)) {
    CustomersController::syncSession($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/refresh-onu$#', $uri, $m)) {
    CustomersController::refreshOnu($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/onu-history$#', $uri, $m)) {
    CustomersController::onuHistory($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/provision$#', $uri, $m)) {
    CustomersController::provisionSecret($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/disconnect$#', $uri, $m)) {
    CustomersController::disconnectSession($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/(?:toggle-suspend|suspend-restore)$#', $uri, $m)) {
    CustomersController::toggleSuspend($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/bind-mac$#', $uri, $m)) {
    CustomersController::bindMac($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/router$#', $uri, $m)) {
    CustomersController::getRouter($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/router$#', $uri, $m)) {
    CustomersController::saveRouter($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/remote-router/status$#', $uri, $m)) {
    CustomersController::remoteRouterStatus($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/remote-router/request$#', $uri, $m)) {
    CustomersController::remoteRouterRequest($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/remote-router/verify$#', $uri, $m)) {
    CustomersController::remoteRouterVerify($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/remote-router/close$#', $uri, $m)) {
    CustomersController::remoteRouterClose($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/ping$#', $uri, $m)) {
    CustomersController::ping($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/mark-left$#', $uri, $m)) {
    CustomersController::markLeft($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/(?:activate|activate-left)$#', $uri, $m)) {
    CustomersController::activateLeft($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/wallet-topup$#', $uri, $m)) {
    CustomersController::walletTopup($m[1]);
}
if ($method === 'POST' && preg_match('#^/customers/([^/]+)/auto-renew$#', $uri, $m)) {
    CustomersController::toggleAutoRenew($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/wallet-ledger$#', $uri, $m)) {
    CustomersController::walletLedger($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/services$#', $uri, $m)) {
    CustomersController::services($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/network-accounts$#', $uri, $m)) {
    CustomersController::networkAccounts($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)/billing-summary$#', $uri, $m)) {
    CustomersController::billingSummary($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/([^/]+)$#', $uri, $m)) {
    CustomersController::show($m[1]);
}
if ($method === 'PATCH' && preg_match('#^/customers/([^/]+)$#', $uri, $m)) {
    CustomersController::update($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/customers/([^/]+)$#', $uri, $m)) {
    CustomersController::delete($m[1]);
}

// ---------------------------------------------------------------------
// BILLING & INVOICES ROUTES
// ---------------------------------------------------------------------
if ($method === 'GET' && preg_match('#^/billing/accounts/([^/]+)$#', $uri, $m)) {
    BillingController::accounts($m[1]);
}
if ($method === 'GET' && $uri === '/billing/accounts') {
    BillingController::accounts('all');
}
if ($method === 'POST' && ($uri === '/billing/renew' || $uri === '/api/renew.php' || $uri === '/api/renew')) {
    BillingController::renew();
}
if ($method === 'POST' && ($uri === '/billing/bulk-renew' || $uri === '/api/billing/bulk-renew')) {
    BillingController::bulkRenew();
}
if ($method === 'POST' && $uri === '/billing/change-package') {
    BillingController::changePackage();
}
if ($method === 'GET' && $uri === '/billing/invoices') {
    BillingController::invoices();
}
if ($method === 'GET' && (preg_match('#^/billing/customers/([^/]+)/invoices$#', $uri, $m) || preg_match('#^/customers/([^/]+)/invoices$#', $uri, $m))) {
    BillingController::customerInvoices($m[1]);
}
if ($method === 'POST' && preg_match('#^/billing/invoices/([^/]+)/cancel$#', $uri, $m)) {
    BillingController::cancelInvoice($m[1]);
}
if ($method === 'POST' && preg_match('#^/billing/invoices/([^/]+)/return$#', $uri, $m)) {
    BillingController::returnInvoice($m[1]);
}
if ($method === 'POST' && preg_match('#^/billing/invoices/([^/]+)/transfer$#', $uri, $m)) {
    BillingController::transferInvoice($m[1]);
}
if ($method === 'GET' && preg_match('#^/billing/invoices/([^/]+)$#', $uri, $m)) {
    BillingController::invoiceDetail($m[1]);
}
if ($method === 'GET' && $uri === '/billing/cutoff/status') {
    BillingCronController::status();
}
if ($method === 'POST' && $uri === '/billing/cutoff/run') {
    BillingCronController::run();
}
if ($method === 'POST' && $uri === '/billing/reminders/run') {
    BillingCronController::runReminders();
}
if ($method === 'POST' && $uri === '/billing/cutoff/settings') {
    BillingCronController::saveSettings();
}
if ($method === 'POST' && $uri === '/billing/cutoff/provision-expiry-portal') {
    BillingCronController::provisionExpiryPortal();
}
if ($method === 'POST' && $uri === '/billing/cutoff/router-policy') {
    BillingCronController::saveRouterPolicy();
}
if ($method === 'GET' && in_array($uri, ['/saas/cron/olt/status', '/cron/olt/status', '/network/olt/cron/status'], true)) {
    OltCronController::status();
}
if ($method === 'POST' && in_array($uri, ['/saas/cron/olt/settings', '/cron/olt/settings'], true)) {
    OltCronController::saveSettings();
}
if ($method === 'POST' && in_array($uri, ['/saas/cron/olt/run', '/cron/olt/run', '/network/olt/cron/run'], true)) {
    OltCronController::run();
}
if (($method === 'GET' || $method === 'POST') && in_array($uri, ['/cron/sync-olt', '/api/cron/sync-olt'], true)) {
    OltCronController::webCron();
}
if ($method === 'GET' && in_array($uri, ['/saas/syslog-settings', '/api/saas/syslog-settings'], true)) {
    PlatformSettingsController::getSyslogSettings();
}
if ($method === 'POST' && in_array($uri, ['/saas/syslog-settings', '/api/saas/syslog-settings'], true)) {
    PlatformSettingsController::saveSyslogSettings();
}
if ($method === 'GET' && in_array($uri, ['/saas/cron-jobs', '/api/saas/cron-jobs'], true)) {
    PlatformSettingsController::getCronJobs();
}
if ($method === 'GET' && in_array($uri, ['/saas/vpn-hub', '/api/saas/vpn-hub'], true)) {
    PlatformSettingsController::getVpnHubSettings();
}
if ($method === 'POST' && in_array($uri, ['/saas/vpn-hub', '/api/saas/vpn-hub'], true)) {
    PlatformSettingsController::saveVpnHubSettings();
}
if ($method === 'POST' && in_array($uri, ['/saas/vpn-hub/test', '/api/saas/vpn-hub/test'], true)) {
    PlatformSettingsController::testVpnHub();
}
if ($method === 'POST' && in_array($uri, ['/saas/vpn-hub/auto-setup', '/api/saas/vpn-hub/auto-setup'], true)) {
    PlatformSettingsController::autoSetupVpnHub();
}
if ($method === 'GET' && in_array($uri, ['/saas/whitelist-ips', '/api/saas/whitelist-ips'], true)) {
    PlatformSettingsController::getWhitelistIps();
}
if ($method === 'POST' && in_array($uri, ['/saas/whitelist-ips', '/api/saas/whitelist-ips'], true)) {
    PlatformSettingsController::addWhitelistIp();
}
if ($method === 'POST' && in_array($uri, ['/saas/whitelist-ips/toggle', '/api/saas/whitelist-ips/toggle'], true)) {
    PlatformSettingsController::toggleWhitelistIp();
}
if ($method === 'POST' && in_array($uri, ['/saas/whitelist-ips/delete', '/api/saas/whitelist-ips/delete'], true)) {
    PlatformSettingsController::deleteWhitelistIp();
}
if ($method === 'DELETE' && preg_match('#^/(?:api/)?saas/whitelist-ips/([^/]+)$#', $uri, $m)) {
    PlatformSettingsController::deleteWhitelistIp($m[1]);
}
if ($method === 'POST' && in_array($uri, ['/saas/whitelist-ips/reset', '/api/saas/whitelist-ips/reset'], true)) {
    PlatformSettingsController::resetWhitelistIps();
}

// ---------------------------------------------------------------------
// PAYMENTS & ONLINE TRANSACTIONS
// ---------------------------------------------------------------------
if ($method === 'POST' && $uri === '/payments') {
    PaymentsController::create();
}
if ($method === 'GET' && $uri === '/payments/online-transactions') {
    PaymentsController::onlineTransactions();
}
if ($method === 'GET' && $uri === '/payments/merchant-payments') {
    PaymentsController::merchantPayments();
}
if ($method === 'POST' && $uri === '/payments/merchant-payments') {
    PaymentsController::createMerchantPayment();
}
if ($method === 'POST' && preg_match('#^/payments/online/(\d+)/transfer$#', $uri, $m)) {
    PaymentsController::transferOnlinePayment($m[1]);
}
if ($method === 'POST' && preg_match('#^/payments/online/(\d+)/cancel$#', $uri, $m)) {
    PaymentsController::cancelOnlinePayment($m[1]);
}
if ($method === 'GET' && $uri === '/payments/recharge-history') {
    PaymentsController::rechargeHistory();
}
if ($method === 'GET' && ($uri === '/payments/customer-payments' || $uri === '/payments/recharge-history-combined')) {
    PaymentsController::customerPayments();
}
if ($method === 'GET' && ($uri === '/payments/unmatched' || $uri === '/api/payments/unmatched')) {
    PaymentsController::unmatchedPayments();
}
if ($method === 'POST' && ($uri === '/payments/assign-unmatched' || $uri === '/api/payments/assign-unmatched')) {
    PaymentsController::assignUnmatched();
}
if ($method === 'POST' && ($uri === '/payments/ignore-unmatched' || $uri === '/api/payments/ignore-unmatched')) {
    PaymentsController::ignoreUnmatched();
}

// ---------------------------------------------------------------------
// MERCHANT APP (MFS AUTO-TOPUP & RECONCILIATION)
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/merchant-app/dashboard') {
    MerchantAppController::dashboard();
}
if ($method === 'POST' && $uri === '/merchant-app/ingest') {
    MerchantAppController::ingest();
}
if ($method === 'GET' && $uri === '/merchant-app/unmatched') {
    MerchantAppController::unmatched();
}
if ($method === 'GET' && $uri === '/merchant-app/history') {
    MerchantAppController::history();
}
if ($method === 'GET' && $uri === '/merchant-app/customers/search') {
    MerchantAppController::searchCustomers();
}
if ($method === 'POST' && $uri === '/merchant-app/assign') {
    MerchantAppController::assign();
}
if ($method === 'POST' && $uri === '/merchant-app/ignore') {
    MerchantAppController::ignore();
}
if ($method === 'POST' && $uri === '/payments/bkash/callback') {
    PaymentGatewayController::handleGatewayCallback('bkash');
}
if (preg_match('#^/payments/callback/([^/]+)$#', $uri, $m)) {
    PaymentGatewayController::handleGatewayCallback($m[1]);
}
if ($method === 'POST' && ($uri === '/payments/initiate-balance-topup' || $uri === '/initiate-balance-topup')) {
    PaymentGatewayController::initiateBalanceTopup();
}
if ($method === 'POST' && ($uri === '/payments/confirm-balance-topup' || $uri === '/confirm-balance-topup')) {
    PaymentGatewayController::confirmBalanceTopup();
}
if ($method === 'POST' && $uri === '/payments/simulator/confirm') {
    $appEnv = strtolower(getenv('APP_ENV') ?: ($_ENV['APP_ENV'] ?? 'production'));
    if ($appEnv === 'production' || $appEnv === 'live') {
        Response::error('Payment simulator is disabled in production', 403);
    }
    PaymentGatewayController::simulatorConfirm();
}

// ---------------------------------------------------------------------
// MULTI-TIER RESELLER HIERARCHY & CASCADING PRICE FLOOR APIS
// ---------------------------------------------------------------------
if ($method === 'POST' && ($uri === '/reseller/create_downline' || $uri === '/reseller/create-downline' || $uri === '/reseller/create_downline.php')) {
    require __DIR__ . '/api/reseller/create_downline.php';
    exit;
}
if ($method === 'POST' && ($uri === '/reseller/assign_package' || $uri === '/reseller/assign-package' || $uri === '/reseller/assign_package.php')) {
    require __DIR__ . '/api/reseller/assign_package.php';
    exit;
}
if ($method === 'GET' && ($uri === '/reseller/hierarchy' || $uri === '/resellers/hierarchy' || $uri === '/reseller/hierarchy.php')) {
    require __DIR__ . '/api/reseller/hierarchy.php';
    exit;
}
if ($method === 'GET' && ($uri === '/reseller/pricing_matrix' || $uri === '/resellers/pricing-matrix' || $uri === '/reseller/pricing_matrix.php')) {
    require __DIR__ . '/api/reseller/pricing_matrix.php';
    exit;
}
// /customers/list handled before dynamic /customers/{id} matcher above

// ---------------------------------------------------------------------
// FINANCIAL STATEMENTS & DOUBLE-ENTRY LEDGER AUDIT APIS
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/reports/ledger_statement' || $uri === '/reports/ledger-statement' || $uri === '/api/reports/ledger_statement.php' || $uri === '/reports/ledger_statement.php')) {
    require __DIR__ . '/api/reports/ledger_statement.php';
    exit;
}
if ($method === 'GET' && ($uri === '/reports/reconciliation' || $uri === '/api/reports/reconciliation.php' || $uri === '/reports/reconciliation.php')) {
    require __DIR__ . '/api/reports/reconciliation.php';
    exit;
}

// ---------------------------------------------------------------------
// BTRC MONTHLY RETURN REPORTS (HOME, CORPORATE, SME & BANDWIDTH)
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/reports/btrc' || $uri === '/report/btrc')) {
    BtrcReportController::getReportData();
    exit;
}
if ($method === 'POST' && ($uri === '/reports/btrc/settings' || $uri === '/report/btrc/settings')) {
    BtrcReportController::updateBtrcSettings();
    exit;
}
if ($method === 'POST' && ($uri === '/reports/btrc/categorize' || $uri === '/report/btrc/categorize')) {
    BtrcReportController::bulkUpdateCustomerCategory();
    exit;
}
if (($method === 'POST' || $method === 'GET' || $method === 'HEAD') && (
    $uri === '/payment/webhook' || 
    $uri === '/payments/webhook' || 
    $uri === '/payments/bkash-ipn' ||
    $uri === '/api/payment/webhook.php' || 
    $uri === '/payment/webhook.php' ||
    preg_match('#^/payment/webhook/([^/]+)$#', $uri, $m) ||
    preg_match('#^/payments/webhook/([^/]+)$#', $uri, $m) ||
    preg_match('#^/payments/bkash-ipn/([^/]+)$#', $uri, $m)
)) {
    if (isset($m[1])) {
        $_GET['isp_id'] = $m[1];
    }
    require __DIR__ . '/api/payment/webhook.php';
    exit;
}

if ($method === 'GET' && $uri === '/payments/bkash-webhook-status') {
    PaymentGatewayController::getBkashWebhookStatus(null);
}
if ($method === 'GET' && preg_match('#^/tenants/([^/]+)/bkash-webhook-status$#', $uri, $m)) {
    PaymentGatewayController::getBkashWebhookStatus($m[1]);
}
if ($method === 'POST' && $uri === '/payments/bkash-webhook-config') {
    PaymentGatewayController::saveBkashWebhookConfig(null);
}
if ($method === 'POST' && preg_match('#^/tenants/([^/]+)/bkash-webhook-config$#', $uri, $m)) {
    PaymentGatewayController::saveBkashWebhookConfig($m[1]);
}

// ---------------------------------------------------------------------
// MFS PAY BILL (bKash, Nagad, Rocket, Upay) Biller Engine
// ---------------------------------------------------------------------
if (
    $uri === '/api/paybill/inquiry' ||
    $uri === '/paybill/inquiry' ||
    $uri === '/api/paybill/check' ||
    $uri === '/paybill/check' ||
    preg_match('#^/(?:api/)?paybill/inquiry/([^/]+)$#', $uri, $m)
) {
    if (isset($m[1])) {
        $_GET['isp'] = $m[1];
    }
    require_once __DIR__ . '/controllers/PaybillController.php';
    PaybillController::inquiry();
    exit;
}

if (
    $uri === '/api/paybill/payment' ||
    $uri === '/paybill/payment' ||
    $uri === '/api/paybill/pay' ||
    $uri === '/paybill/pay' ||
    preg_match('#^/(?:api/)?paybill/payment/([^/]+)$#', $uri, $m)
) {
    if (isset($m[1])) {
        $_GET['isp'] = $m[1];
    }
    require_once __DIR__ . '/controllers/PaybillController.php';
    PaybillController::payment();
    exit;
}

// ---------------------------------------------------------------------
// RESELLERS & POP HIERARCHY
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/resellers') {
    ResellersController::index();
}
if ($method === 'GET' && $uri === '/resellers/pops') {
    ResellersController::pops();
}
if ($method === 'GET' && $uri === '/resellers/my-packages') {
    ResellersController::myPackages();
}
if ($method === 'POST' && $uri === '/resellers') {
    ResellersController::create();
}
if ($method === 'POST' && $uri === '/resellers/add-balance') {
    ResellersController::addBalance();
}
if (($method === 'PATCH' || $method === 'POST') && preg_match('#^/resellers/([^/]+)/balance$#', $uri, $m)) {
    ResellersController::updateBalance($m[1]);
}
if ($method === 'POST' && $uri === '/resellers/transfer-balance') {
    ResellersController::transferBalance();
}
if ($method === 'GET' && preg_match('#^/resellers/([^/]+)/plan-permissions$#', $uri, $m)) {
    ResellersController::getPlanPermissions($m[1]);
}
if ($method === 'PUT' && preg_match('#^/resellers/([^/]+)/plan-permissions$#', $uri, $m)) {
    ResellersController::putPlanPermissions($m[1]);
}
if ($method === 'GET' && preg_match('#^/resellers/([^/]+)/permissions$#', $uri, $m)) {
    ResellersController::getPermissions($m[1]);
}
if ($method === 'PUT' && preg_match('#^/resellers/([^/]+)/permissions$#', $uri, $m)) {
    ResellersController::putPermissions($m[1]);
}
if ($method === 'GET' && preg_match('#^/resellers/([^/]+)/zone-permissions$#', $uri, $m)) {
    ResellersController::getZonePermissions($m[1]);
}
if ($method === 'PUT' && preg_match('#^/resellers/([^/]+)/zone-permissions$#', $uri, $m)) {
    ResellersController::putZonePermissions($m[1]);
}
if ($method === 'GET' && preg_match('#^/resellers/([^/]+)/ledger$#', $uri, $m)) {
    ResellersController::ledger($m[1]);
}
if ($method === 'GET' && ($uri === '/resellers/login-log' || $uri === '/reseller/login-log')) {
    ResellersController::loginLog(null);
}
if ($method === 'GET' && preg_match('#^/resellers/([^/]+)/login-log$#', $uri, $m)) {
    ResellersController::loginLog($m[1]);
}
if ($method === 'POST' && preg_match('#^/resellers/([^/]+)/login-as$#', $uri, $m)) {
    ResellersController::loginAs($m[1]);
}
if ($method === 'PATCH' && preg_match('#^/resellers/([^/]+)/status$#', $uri, $m)) {
    ResellersController::setStatus($m[1]);
}
if ($method === 'POST' && preg_match('#^/resellers/([^/]+)/reset-password$#', $uri, $m)) {
    ResellersController::resetPassword($m[1]);
}
if ($method === 'GET' && preg_match('#^/resellers/([^/]+)$#', $uri, $m)) {
    ResellersController::show($m[1]);
}
if ($method === 'PATCH' && preg_match('#^/resellers/([^/]+)$#', $uri, $m)) {
    ResellersController::update($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/resellers/([^/]+)$#', $uri, $m)) {
    ResellersController::delete($m[1]);
}

// ---------------------------------------------------------------------
// ACCESS PROFILES & BANDWIDTH PACKAGES
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/access-profiles/dropdown' || $uri === '/network/packages/dropdown')) {
    AccessProfilesController::dropdown();
}
if ($method === 'GET' && ($uri === '/access-profiles/mikrotik-preview' || $uri === '/network/packages/mikrotik-preview')) {
    AccessProfilesController::mikrotikPreview();
}
if ($method === 'POST' && ($uri === '/access-profiles/mikrotik-import' || $uri === '/network/packages/mikrotik-import')) {
    AccessProfilesController::mikrotikImport();
}
if ($method === 'GET' && ($uri === '/access-profiles' || $uri === '/network/packages')) {
    AccessProfilesController::index();
}
if ($method === 'POST' && ($uri === '/access-profiles' || $uri === '/network/packages')) {
    AccessProfilesController::create();
}
if ($method === 'PUT' && preg_match('#^/(access-profiles|network/packages)/([^/]+)$#', $uri, $m)) {
    AccessProfilesController::update($m[2]);
}
if ($method === 'DELETE' && preg_match('#^/(access-profiles|network/packages)/([^/]+)$#', $uri, $m)) {
    AccessProfilesController::delete($m[2]);
}

// ---------------------------------------------------------------------
// NETWORK & MIKROTIK & OLT
// ---------------------------------------------------------------------
if ($method === 'GET' && (
    $uri === '/routers/details.php' || 
    $uri === '/routers/details' || 
    $rawUri === '/api/routers/details.php' || 
    preg_match('#^/network/devices/([^/]+)/details$#', $uri, $m)
)) {
    if (!empty($m[1])) {
        $_GET['id'] = $m[1];
    }
    require __DIR__ . '/api/routers/details.php';
    exit;
}
if ($method === 'GET' && $uri === '/network/devices') {
    NetworkController::index();
}
if ($method === 'GET' && $uri === '/network/devices/next-code') {
    NetworkController::nextCode();
}
if ($method === 'GET' && $uri === '/network/devices/dropdown') {
    NetworkController::dropdown();
}
if ($method === 'GET' && $uri === '/network/devices/ping-status') {
    NetworkController::pingStatus();
}
if ($method === 'POST' && $uri === '/network/devices/test-connection') {
    NetworkController::testConnection();
}
if ($method === 'POST' && $uri === '/network/devices') {
    NetworkController::create();
}
if ($method === 'POST' && $uri === '/network/devices/olt') {
    NetworkController::createOlt();
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/olt-status$#', $uri, $m)) {
    NetworkController::oltStatus($m[1]);
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/onus$#', $uri, $m)) {
    NetworkController::oltOnus($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/network/devices/([^/]+)/onus/([^/]+)$#', $uri, $m)) {
    NetworkController::deleteOnu($m[2]);
}
if ($method === 'DELETE' && preg_match('#^/network/onus/([^/]+)$#', $uri, $m)) {
    NetworkController::deleteOnu($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/prune-onus$#', $uri, $m)) {
    NetworkController::pruneStaleOnus($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/sync-olt$#', $uri, $m)) {
    NetworkController::syncOlt($m[1]);
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/sync-status$#', $uri, $m)) {
    NetworkController::syncStatus($m[1]);
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/client-sync-status$#', $uri, $m)) {
    NetworkController::clientSyncStatus($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/action$#', $uri, $m)) {
    NetworkController::executeAction($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/ping-now$#', $uri, $m)) {
    NetworkController::pingNow($m[1]);
}
if (($method === 'PATCH' || $method === 'POST' || $method === 'PUT') && preg_match('#^/network/devices/([^/]+)/ping-interval$#', $uri, $m)) {
    NetworkController::updatePingInterval($m[1]);
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/profiles$#', $uri, $m)) {
    NetworkController::getProfiles($m[1]);
}
if ($method === 'GET' && $uri === '/network/vpn-hub-meta') {
    NetworkController::getPublicVpnMeta();
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/vpn-script$#', $uri, $m)) {
    NetworkController::getVpnScript($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/vpn-sync$#', $uri, $m)) {
    NetworkController::syncVpnTunnel($m[1]);
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)/vpn-status$#', $uri, $m)) {
    NetworkController::getVpnTunnelStatus($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/winbox-access$#', $uri, $m)) {
    NetworkController::winboxAccess($m[1]);
}
if ($method === 'POST' && preg_match('#^/network/devices/([^/]+)/olt-nat-sync$#', $uri, $m)) {
    NetworkController::syncOltRouterNat($m[1]);
}
if ($method === 'GET' && preg_match('#^/network/devices/([^/]+)$#', $uri, $m)) {
    NetworkController::show($m[1]);
}
if ($method === 'PUT' && preg_match('#^/network/devices/([^/]+)$#', $uri, $m)) {
    NetworkController::update($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/network/devices/([^/]+)$#', $uri, $m)) {
    NetworkController::delete($m[1]);
}
if ($method === 'GET' && ($uri === '/network/mikrotik/live-traffic' || $uri === '/monitoring/live-traffic')) {
    NetworkController::liveTraffic();
}
if ($method === 'GET' && ($uri === '/network/mikrotik/sessions' || $uri === '/monitoring/interfaces')) {
    NetworkController::activeSessions();
}
if ($method === 'GET' && preg_match('#^/monitoring/servers/([^/]+)/interfaces$#', $uri, $m)) {
    NetworkController::activeSessions($m[1]);
}
if ($method === 'GET' && ($uri === '/logs/pppoe' || $uri === '/logs/pppoe.php')) {
    require __DIR__ . '/api/logs/pppoe.php';
    exit;
}
if (($method === 'GET' || $method === 'POST') && ($uri === '/routers/syslog_setup_script.php' || $uri === '/routers/syslog-script' || $uri === '/routers/syslog-auto-setup' || $uri === '/network/mikrotik/syslog-script')) {
    require __DIR__ . '/api/routers/syslog_setup_script.php';
    exit;
}
if ($method === 'GET' && ($uri === '/network/mikrotik/pppoe-logs' || $uri === '/network/pppoe-logs')) {
    NetworkController::pppoeLogs();
}
if ($method === 'GET' && $uri === '/network/mikrotik/import-preview') {
    NetworkController::mikrotikImportPreview();
}
if ($method === 'POST' && $uri === '/network/mikrotik/import-confirm') {
    NetworkController::mikrotikImportConfirm();
}
if ($method === 'POST' && $uri === '/network/mikrotik/relock-tampered') {
    NetworkController::reLockTamperedUsers();
}
if ($method === 'GET' && $uri === '/network/tamper-alerts') {
    NetworkController::tamperAlerts();
}
if ($method === 'POST' && $uri === '/network/tamper-alerts/resolve-all') {
    NetworkController::resolveAllTamperAlerts();
}
if ($method === 'POST' && preg_match('#^/network/tamper-alerts/([^/]+)/resolve$#', $uri, $m)) {
    NetworkController::resolveTamperAlert($m[1]);
}

// ---------------------------------------------------------------------
// SERVICE AREAS & SUB-AREAS
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/service-area/areas') {
    ServiceAreaController::listAreas();
}
if ($method === 'POST' && $uri === '/service-area/areas') {
    ServiceAreaController::createArea();
}
if ($method === 'PUT' && preg_match('#^/service-area/areas/([^/]+)$#', $uri, $m)) {
    ServiceAreaController::updateArea($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/service-area/areas/([^/]+)$#', $uri, $m)) {
    ServiceAreaController::deleteArea($m[1]);
}
if ($method === 'GET' && $uri === '/service-area/sub-areas') {
    ServiceAreaController::listSubAreas();
}
if ($method === 'POST' && $uri === '/service-area/sub-areas') {
    ServiceAreaController::createSubArea();
}
if ($method === 'PUT' && preg_match('#^/service-area/sub-areas/([^/]+)$#', $uri, $m)) {
    ServiceAreaController::updateSubArea($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/service-area/sub-areas/([^/]+)$#', $uri, $m)) {
    ServiceAreaController::deleteSubArea($m[1]);
}

// ---------------------------------------------------------------------
// FTTH SPLITTER & BOX NETWORK MAP
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/ftth/boxes') {
    FtthController::listBoxes();
}
if ($method === 'POST' && $uri === '/ftth/boxes') {
    FtthController::createBox();
}
if ($method === 'GET' && preg_match('#^/ftth/boxes/(\d+)$#', $uri, $m)) {
    FtthController::getBox($m[1]);
}
if ($method === 'PUT' && preg_match('#^/ftth/boxes/(\d+)$#', $uri, $m)) {
    FtthController::updateBox($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/ftth/boxes/(\d+)$#', $uri, $m)) {
    FtthController::deleteBox($m[1]);
}
if ($method === 'POST' && preg_match('#^/ftth/boxes/(\d+)/assign$#', $uri, $m)) {
    FtthController::assignPort($m[1]);
}
if ($method === 'POST' && preg_match('#^/ftth/boxes/(\d+)/unassign$#', $uri, $m)) {
    FtthController::unassignPort($m[1]);
}
if ($method === 'GET' && $uri === '/ftth/nearest') {
    FtthController::findNearest();
}
if ($method === 'GET' && $uri === '/ftth/cables') {
    FtthController::listCables();
}
if ($method === 'POST' && $uri === '/ftth/cables') {
    FtthController::saveCable();
}
if ($method === 'DELETE' && preg_match('#^/ftth/cables/(\d+)$#', $uri, $m)) {
    FtthController::deleteCable($m[1]);
}
if ($method === 'GET' && $uri === '/ftth/stats') {
    FtthController::stats();
}
if ($method === 'GET' && $uri === '/ftth/nocs') {
    FtthController::listNocs();
}
if ($method === 'POST' && $uri === '/ftth/nocs') {
    FtthController::saveNoc();
}
if ($method === 'DELETE' && preg_match('#^/ftth/nocs/(\d+)$#', $uri, $m)) {
    FtthController::deleteNoc($m[1]);
}
if ($method === 'GET' && $uri === '/ftth/devices') {
    FtthController::listDevices();
}
if ($method === 'POST' && $uri === '/ftth/devices') {
    FtthController::createDevice();
}
if ($method === 'DELETE' && preg_match('#^/ftth/devices/(\d+)$#', $uri, $m)) {
    FtthController::deleteDevice($m[1]);
}
if (($method === 'PATCH' || $method === 'POST') && preg_match('#^/ftth/nocs/(\d+)/location$#', $uri, $m)) {
    FtthController::updateNocLocation($m[1]);
}
if (($method === 'PATCH' || $method === 'POST') && preg_match('#^/ftth/boxes/(\d+)/location$#', $uri, $m)) {
    FtthController::updateBoxLocation($m[1]);
}

// ---------------------------------------------------------------------
// SMS GATEWAY & TEMPLATES
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/sms/templates') {
    SmsController::getTemplates();
}
if ($method === 'POST' && $uri === '/sms/templates') {
    SmsController::saveTemplates();
}
if ($method === 'GET' && $uri === '/sms/log') {
    SmsController::getLog();
}
if ($method === 'POST' && $uri === '/sms/send') {
    SmsController::send();
}
if ($method === 'GET' && $uri === '/sms/balance') {
    SmsController::getBalance();
}

// ---------------------------------------------------------------------
// COMPANY PROFILE & BRANDING
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/company/profile' || $uri === '/settings/company-profile' || $uri === '/tenants/my/profile' || $uri === '/tenants/my/company')) {
    CompanyProfileController::show();
}
if (($method === 'POST' || $method === 'PUT') && ($uri === '/company/profile' || $uri === '/settings/company-profile' || $uri === '/tenants/my/profile' || $uri === '/tenants/my/company')) {
    CompanyProfileController::update();
}
if ($method === 'GET' && preg_match('#^/(?:api/v1/)?uploads/logos/([a-zA-Z0-9_\-\.]+)$#', $uri, $m)) {
    $filename = basename($m[1]);
    $filePath = __DIR__ . '/uploads/logos/' . $filename;
    if (file_exists($filePath) && is_file($filePath)) {
        $ext = strtolower(pathinfo($filePath, PATHINFO_EXTENSION));
        $mimes = [
            'png'  => 'image/png',
            'jpg'  => 'image/jpeg',
            'jpeg' => 'image/jpeg',
            'webp' => 'image/webp',
            'gif'  => 'image/gif',
        ];
        if (!isset($mimes[$ext])) {
            http_response_code(404);
            exit;
        }
        header('X-Content-Type-Options: nosniff');
        header('Content-Type: ' . $mimes[$ext]);
        header('Cache-Control: public, max-age=86400');
        readfile($filePath);
        exit;
    }
    http_response_code(404);
    exit;
}

// ---------------------------------------------------------------------
// TENANTS & MULTI-TENANCY
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/tenants') {
    TenantsController::index();
}
if ($method === 'GET' && $uri === '/tenants/next-code') {
    TenantsController::nextCode();
}
if ($method === 'GET' && preg_match('#^/tenants/lookup/([^/]+)$#', $uri, $m)) {
    TenantsController::lookup($m[1]);
}
if ($method === 'GET' && $uri === '/tenants/sms-providers') {
    TenantsController::smsProviders();
}
if ($method === 'GET' && $uri === '/tenants/my/settings') {
    TenantsController::mySettings();
}
if ($method === 'GET' && $uri === '/tenants/upgrade-notifications') {
    TenantsController::packageUpgradeNotifications();
}
if ($method === 'POST' && preg_match('#^/tenants/upgrade-notifications/([^/]+)/dismiss$#', $uri, $m)) {
    TenantsController::dismissPackageUpgradeNotification($m[1]);
}
if ($method === 'POST' && $uri === '/tenants') {
    TenantsController::create();
}
if ($method === 'GET' && preg_match('#^/tenants/([^/]+)/profile$#', $uri, $m)) {
    TenantsController::profile($m[1]);
}
if ($method === 'PUT' && preg_match('#^/tenants/([^/]+)/features$#', $uri, $m)) {
    TenantsController::updateFeatures($m[1]);
}
if ($method === 'PUT' && preg_match('#^/tenants/([^/]+)/payment-gateways$#', $uri, $m)) {
    TenantsController::updatePaymentGateways($m[1]);
}
if ($method === 'POST' && (preg_match('#^/tenants/([^/]+)/payment-gateways/test$#', $uri, $m) || preg_match('#^/tenants/([^/]+)/bkash-create-payment$#', $uri, $m))) {
    PaymentGatewayController::testPaymentFlow($m[1]);
}
if ($method === 'PUT' && preg_match('#^/tenants/([^/]+)/sms-gateway$#', $uri, $m)) {
    TenantsController::updateSmsGateway($m[1]);
}
if ($method === 'POST' && preg_match('#^/tenants/([^/]+)/sms-test$#', $uri, $m)) {
    TenantsController::sendSmsTest($m[1]);
}
if ($method === 'PATCH' && preg_match('#^/tenants/([^/]+)/limits$#', $uri, $m)) {
    TenantsController::updateLimits($m[1]);
}
if (($method === 'PUT' || $method === 'POST') && preg_match('#^/tenants/([^/]+)/log-policy$#', $uri, $m)) {
    TenantsController::updateLogPolicy($m[1]);
}
if ($method === 'POST' && preg_match('#^/tenants/([^/]+)/reset-admin-password$#', $uri, $m)) {
    TenantsController::resetAdminPassword($m[1]);
}
if ($method === 'GET' && preg_match('#^/tenants/([^/]+)$#', $uri, $m)) {
    TenantsController::show($m[1]);
}
if ($method === 'PUT' && preg_match('#^/tenants/([^/]+)$#', $uri, $m)) {
    TenantsController::update($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/tenants/([^/]+)$#', $uri, $m)) {
    TenantsController::delete($m[1]);
}

// ---------------------------------------------------------------------
// CUSTOMER PORTAL
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/customer/dashboard') {
    CustomerPortalController::dashboard();
}
if ($method === 'GET' && $uri === '/customer/session-log') {
    CustomerPortalController::sessionLog();
}
if ($method === 'GET' && $uri === '/customer/live-traffic') {
    CustomerPortalController::liveTraffic();
}
if ($method === 'POST' && $uri === '/customer/renew') {
    CustomerPortalController::renew();
}
if ($method === 'POST' && $uri === '/customer/change-password') {
    CustomerPortalController::changePassword();
}
if ($method === 'POST' && $uri === '/customer/update-profile') {
    CustomerPortalController::updateProfile();
}
if ($method === 'GET' && $uri === '/customer/invoices') {
    CustomerPortalController::invoices();
}
if ($method === 'GET' && $uri === '/customer/payment-history') {
    CustomerPortalController::paymentHistory();
}
if ($method === 'GET' && $uri === '/customer/packages') {
    CustomerPortalController::packages();
}
if ($method === 'GET' && $uri === '/customer/payment-methods') {
    PaymentGatewayController::getCustomerPaymentMethods();
}
if ($method === 'GET' && $uri === '/customer/mfs-status') {
    PaymentGatewayController::customerMfsStatus();
}
if ($method === 'POST' && $uri === '/customer/initiate-payment') {
    PaymentGatewayController::customerInitiatePayment();
}
if ($method === 'POST' && $uri === '/customer/initiate-renew-payment') {
    PaymentGatewayController::customerInitiateRenewPayment();
}
if ($method === 'POST' && $uri === '/customer/confirm-payment') {
    PaymentGatewayController::customerConfirmPayment();
}
if ($method === 'POST' && $uri === '/customer/toggle-auto-renew') {
    CustomerPortalController::toggleAutoRenew();
}
if ($method === 'GET' && $uri === '/customer/tickets') {
    CustomerPortalController::tickets();
}
if ($method === 'POST' && $uri === '/customer/tickets') {
    CustomerPortalController::createTicket();
}
if ($method === 'GET' && ($uri === '/customer/notifications' || $uri === '/customer-portal/notifications')) {
    CustomerPortalController::getNotifications();
}
if ($method === 'POST' && ($uri === '/customer/notifications/read' || $uri === '/customer-portal/notifications/read')) {
    CustomerPortalController::markNotificationsRead();
}
if ($method === 'GET' && $uri === '/customer/remote-router/pending') {
    CustomerPortalController::remoteRouterPending();
}
if ($method === 'POST' && $uri === '/customer/remote-router/approve') {
    CustomerPortalController::remoteRouterApprove();
}
if ($method === 'POST' && $uri === '/customer/remote-router/stop') {
    CustomerPortalController::remoteRouterStop();
}

// ---------------------------------------------------------------------
// SUPPORT & TICKET MANAGEMENT (ISP ADMIN / STAFF)
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/support/tickets' || $uri === '/api/support/tickets')) {
    TicketController::index();
}
if ($method === 'POST' && ($uri === '/support/tickets' || $uri === '/api/support/tickets')) {
    TicketController::create();
}
if (($method === 'POST' || $method === 'PUT') && preg_match('#^/support/tickets/([^/]+)/status$#', $uri, $m)) {
    TicketController::updateStatus($m[1]);
}
if ($method === 'GET' && ($uri === '/support/numbers' || $uri === '/api/support/numbers')) {
    TicketController::getSupportNumbers();
}
if (($method === 'POST' || $method === 'PUT') && ($uri === '/support/numbers' || $uri === '/api/support/numbers')) {
    TicketController::saveSupportNumbers();
}

// ---------------------------------------------------------------------
// USERS & SEARCH & TASK LOGS
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/users') {
    UsersController::index();
}
if ($method === 'GET' && $uri === '/users/received-by-options') {
    UsersController::receivedByOptions();
}
if ($method === 'GET' && $uri === '/search/customers') {
    SearchController::customers();
}
if ($method === 'GET' && preg_match('#^/task-logs/customers/([^/]+)$#', $uri, $m)) {
    TaskLogsController::getByCustomerId($m[1]);
}
if ($method === 'GET' && preg_match('#^/customers/logs/([^/]+)$#', $uri, $m)) {
    CustomerLogsController::getLogs($m[1]);
}
if ($method === 'GET' && $uri === '/task-logs/check') {
    TaskLogsController::check();
}

// ---------------------------------------------------------------------
// ACTIVITY & AUDIT LOGS
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/activity-logs/stats') {
    ActivityLogsController::stats();
}
if ($method === 'GET' && $uri === '/activity-logs/filters') {
    ActivityLogsController::filters();
}
if ($method === 'GET' && ($uri === '/activity-logs' || $uri === '/activity-logs/list')) {
    ActivityLogsController::list();
}
if ($method === 'GET' && preg_match('#^/activity-logs/detail/([^/]+)$#', $uri, $m)) {
    ActivityLogsController::detail($m[1]);
}

// ---------------------------------------------------------------------
// PUBLIC TOPUP & RECHARGE
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/public/topup/tenants' || $uri === '/topup/tenants')) {
    PublicTopupController::tenants();
}
if ($method === 'GET' && ($uri === '/public/topup/lookup' || $uri === '/topup/lookup')) {
    PublicTopupController::lookup();
}
if ($method === 'GET' && ($uri === '/public/topup/payment-methods' || $uri === '/topup/payment-methods')) {
    PublicTopupController::paymentMethods();
}
if ($method === 'POST' && ($uri === '/public/topup/mfs-session' || $uri === '/topup/mfs-session')) {
    PublicTopupController::mfsSession();
}
if ($method === 'GET' && ($uri === '/public/topup/mfs-status' || $uri === '/topup/mfs-status')) {
    PublicTopupController::mfsStatus();
}
if ($method === 'POST' && ($uri === '/public/topup/initiate' || $uri === '/topup/initiate')) {
    PublicTopupController::initiate();
}
if ($method === 'POST' && ($uri === '/public/topup/confirm' || $uri === '/topup/confirm')) {
    PublicTopupController::confirm();
}
if ($method === 'GET' && ($uri === '/public/topup' || $uri === '/topup' || $uri === '/customer/payment-callback')) {
    PaymentGatewayController::handlePublicTopupGetCallback();
}

// ---------------------------------------------------------------------
// HOTSPOT VOUCHERS, SESSIONS, ROUTER PORTAL & PUBLIC CAPTIVE PORTAL
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/hotspot/vouchers' || $uri === '/hotspot')) {
    HotspotController::listVouchers();
}
if ($method === 'POST' && ($uri === '/hotspot/vouchers/generate' || $uri === '/hotspot/generate-batch')) {
    HotspotController::generateBatch();
}
if ($method === 'POST' && preg_match('#^/hotspot/vouchers/([^/]+)/toggle$#', $uri, $m)) {
    HotspotController::toggleVoucher($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/hotspot/vouchers/([^/]+)$#', $uri, $m)) {
    HotspotController::deleteVoucher($m[1]);
}
if ($method === 'GET' && $uri === '/hotspot/sessions') {
    HotspotController::listSessions();
}
if ($method === 'GET' && $uri === '/hotspot/logs') {
    HotspotController::listLogs();
}
if ($method === 'POST' && $uri === '/hotspot/sessions/disconnect') {
    HotspotController::disconnectSession();
}
if ($method === 'POST' && $uri === '/hotspot/import-router') {
    HotspotController::importFromRouter();
}
if ($method === 'POST' && preg_match('#^/hotspot/portal-setup/([0-9]+)$#', $uri, $m)) {
    HotspotController::setupCaptivePortal($m[1]);
}
if ($method === 'GET' && preg_match('#^/hotspot/router-setup/([0-9]+)$#', $uri, $m)) {
    HotspotController::getRouterSetup($m[1]);
}
if ($method === 'POST' && preg_match('#^/hotspot/router-setup/([0-9]+)$#', $uri, $m)) {
    HotspotController::applyRouterSetup($m[1]);
}
if ($method === 'POST' && $uri === '/hotspot/packages') {
    HotspotController::saveHotspotPackage();
}
if ($method === 'POST' && preg_match('#^/hotspot/packages/([0-9]+)/sync-router$#', $uri, $m)) {
    HotspotController::syncHotspotPackage($m[1]);
}
if ($method === 'GET' && preg_match('#^/public/hotspot/portal/([0-9]+)/([0-9]+)$#', $uri, $m)) {
    HotspotController::publicPortalInfo($m[1], $m[2]);
}
if ($method === 'POST' && $uri === '/public/hotspot/verify-login') {
    HotspotController::publicVerifyLogin();
}
if ($method === 'POST' && $uri === '/public/hotspot/initiate-purchase') {
    HotspotController::publicInitiatePurchase();
}
if ($method === 'GET' && $uri === '/public/hotspot/order-status') {
    HotspotController::publicOrderStatus();
}
if ($method === 'GET' && $uri === '/public/hotspot/usage') {
    HotspotController::publicUsageLookup();
}
if (($method === 'GET' || $method === 'POST') && ($uri === '/public/hotspot/callback' || $uri === '/public/hotspot/confirm-purchase')) {
    HotspotController::publicPaymentCallback();
}

// ---------------------------------------------------------------------
// PUBLIC MOBILE APPS VERSION CHECK & TELEMETRY
// ---------------------------------------------------------------------
if ($method === 'GET' && ($uri === '/public/app-config' || $uri === '/apps/version-check')) {
    SaaSAppsController::publicAppConfig();
}
if ($method === 'POST' && $uri === '/apps/heartbeat') {
    SaaSAppsController::heartbeat();
}
if ($method === 'GET' && ($uri === '/apps/notices' || $uri === '/public/app-notices')) {
    SaaSAppsController::publicNotices();
}
if ($method === 'GET' && preg_match('#^/apps/download/([a-z0-9_]+)$#', $uri, $m)) {
    SaaSAppsController::downloadApp($m[1]);
}

// ---------------------------------------------------------------------
// ISP ADMIN SETTINGS > APPS & CUSTOMER NOTIFICATIONS
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/tenant/apps') {
    TenantAppsController::overview();
}
if ($method === 'POST' && $uri === '/tenant/apps/mfs-settings') {
    TenantAppsController::saveMfsSettings();
}
if ($method === 'POST' && $uri === '/tenant/apps/notifications') {
    TenantAppsController::createNotification();
}
if ($method === 'DELETE' && preg_match('#^/tenant/apps/notifications/([0-9]+)$#', $uri, $m)) {
    TenantAppsController::deleteNotification($m[1]);
}

// ---------------------------------------------------------------------
// AREA OUTAGE & SCHEDULED MAINTENANCE BROADCAST
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/outage-broadcasts') {
    OutageBroadcastController::overview();
}
if ($method === 'GET' && $uri === '/outage-broadcasts/preview-count') {
    OutageBroadcastController::previewCount();
}
if ($method === 'POST' && $uri === '/outage-broadcasts') {
    OutageBroadcastController::create();
}
if ($method === 'POST' && preg_match('#^/outage-broadcasts/([0-9]+)/resolve$#', $uri, $m)) {
    OutageBroadcastController::resolve($m[1]);
}
if ($method === 'DELETE' && preg_match('#^/outage-broadcasts/([0-9]+)$#', $uri, $m)) {
    OutageBroadcastController::delete($m[1]);
}

// ---------------------------------------------------------------------
// ISP ADMIN SETTINGS > WHATSAPP NOTIFICATIONS
// ---------------------------------------------------------------------
if ($method === 'GET' && $uri === '/tenant/whatsapp') {
    TenantWhatsappController::overview();
}
if ($method === 'PUT' && $uri === '/tenant/whatsapp/config') {
    TenantWhatsappController::saveConfig();
}
if ($method === 'POST' && $uri === '/tenant/whatsapp/qr/connect') {
    TenantWhatsappController::connectQr();
}
if ($method === 'GET' && $uri === '/tenant/whatsapp/qr/status') {
    TenantWhatsappController::qrStatus();
}
if ($method === 'POST' && $uri === '/tenant/whatsapp/qr/disconnect') {
    TenantWhatsappController::disconnectQr();
}
if ($method === 'POST' && $uri === '/tenant/whatsapp/send') {
    TenantWhatsappController::sendMessage();
}

// ---------------------------------------------------------------------
// 404 NOT FOUND FALLBACK
// ---------------------------------------------------------------------
Response::json([
    'success' => false,
    'statusCode' => 404,
    'message' => "Endpoint not found: {$method} {$rawUri} (normalized: {$uri})",
], 404);
