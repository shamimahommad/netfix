<?php
/**
 * Mugdho ISP SaaS - Public Customer & Reseller Topup Controller
 * Unauthenticated endpoints for instant recharge and payment processing
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/RateLimiter.php';
require_once __DIR__ . '/../lib/PaymentGatewayService.php';
require_once __DIR__ . '/PaymentGatewayController.php';

class PublicTopupController {

    /**
     * List active tenants / ISPs for public selector
     * GET /public/topup/tenants
     */
    public static function tenants(): void {
        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);
        try {
            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            TenantBillingGuardService::ensureDefaultTenantExpiries($db);
            $stmt = $db->query("SELECT tenant_id, tenant_code, tenant_name, tenant_slug FROM tenants WHERE status = 'active' AND (next_billing_date IS NULL OR next_billing_date > CURDATE()) ORDER BY tenant_id ASC");
            $rows = $stmt->fetchAll();

            $data = array_map(function($t) {
                return [
                    'tenant_id' => (string)$t['tenant_id'],
                    'tenant_code' => (string)$t['tenant_code'],
                    'tenant_name' => (string)$t['tenant_name'],
                    'tenant_slug' => (string)($t['tenant_slug'] ?? ''),
                ];
            }, $rows);

            Response::json($data);
        } catch (\Throwable $e) {
            Response::json([
                ['tenant_id' => '1', 'tenant_code' => '1001', 'tenant_name' => 'Mugdho Cloud Network', 'tenant_slug' => 'mugdho'],
                ['tenant_id' => '2', 'tenant_code' => '1002', 'tenant_name' => 'SpeedNet Fiber Broadband', 'tenant_slug' => 'speednet'],
            ]);
        }
    }

    /**
     * Search customer or reseller by query & tenant
     * GET /public/topup/lookup?q=...&tenant_id=...
     */
    public static function lookup(): void {
        RateLimiter::enforce('public_topup_lookup', RateLimiter::getClientIp(), 20, 60);
        $q = trim($_GET['q'] ?? '');
        $tenantId = trim($_GET['tenant_id'] ?? '');

        if ($q === '') {
            Response::error('Search query is required', 400);
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
        }

        // 1. Search in Customers table
        $sqlCustomer = "SELECT c.*, t.tenant_name,
                               cs.customer_service_id, cs.expires_at, cs.status AS service_status,
                               ap.profile_name, ap.price,
                               na.username AS pppoe_username
                        FROM customers c
                        LEFT JOIN tenants t ON t.tenant_id = c.tenant_id
                        LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
                        LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                        LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                        WHERE (c.customer_code = :q OR c.phone = :q OR c.email = :q OR na.username = :q)";
        
        $params = ['q' => $q];
        if ($tenantId !== '') {
            $sqlCustomer .= " AND c.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }
        $sqlCustomer .= " ORDER BY c.customer_id ASC LIMIT 1";

        $stmtCust = $db->prepare($sqlCustomer);
        $stmtCust->execute($params);
        $cust = $stmtCust->fetch();

        if ($cust) {
            $cid = $cust['customer_id'];
            $tid = (string)$cust['tenant_id'];
            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tid);
            if (!empty($ts['isSuspended'])) {
                Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
            }

            // Calculate pending invoices due
            $stmtDue = $db->prepare("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE customer_id = :cid AND status IN ('pending', 'partially_paid')");
            $stmtDue->execute(['cid' => $cid]);
            $dueAmount = (float)$stmtDue->fetchColumn();

            $billAmount = (float)($cust['price'] ?? 500);
            $payable = $dueAmount > 0 ? $dueAmount : $billAmount;

            $currentExpires = $cust['expires_at'];
            $baseTime = $currentExpires ? strtotime($currentExpires) : time();
            if ($baseTime < time()) {
                $baseTime = time();
            }
            $newExpires = date('Y-m-d H:i:s', strtotime('+30 days', $baseTime));

            $rawName = (string)($cust['full_name'] ?? 'Subscriber');
            $maskedName = mb_substr($rawName, 0, 2) . str_repeat('*', max(3, mb_strlen($rawName) - 2));

            $billingStatus = (string)($cust['billing_status'] ?? '');
            $custStatus = strtolower(trim((string)($cust['status'] ?? '')));
            $svcStatus = strtolower(trim((string)($cust['service_status'] ?? '')));
            $expTs = $currentExpires ? strtotime((string)$currentExpires) : false;
            $isExpired = (
                strcasecmp($billingStatus, 'Expired') === 0
                || $custStatus === 'suspended'
                || $svcStatus === 'inactive'
                || $svcStatus === 'suspended'
                || ($expTs !== false && $expTs < time())
            );

            Response::json([
                'type' => 'customer',
                'tenant_id' => $tid,
                'tenant_name' => $cust['tenant_name'] ?: 'Broadband Network',
                'customer_id' => (string)$cid,
                'name' => $maskedName,
                'user_id' => (string)$cust['customer_code'],
                'username' => $cust['pppoe_username'] ?: $cust['customer_code'],
                'bill_amount' => $billAmount,
                'package_name' => $cust['profile_name'] ?: 'High-Speed Broadband',
                'payable_amount' => $payable,
                'current_expire_date' => $currentExpires,
                'new_expire_date' => $newExpires,
                'is_expired' => $isExpired,
                'wallet_balance' => round((float)($cust['wallet_balance'] ?? 0), 2),
                'auto_renew' => (bool)((int)($cust['auto_renew'] ?? 1)),
            ]);
            return;
        }

        // 2. Search in Users table for Reseller or Sub-reseller
        $sqlReseller = "SELECT u.*, t.tenant_name 
                        FROM users u
                        LEFT JOIN tenants t ON t.tenant_id = u.tenant_id
                        WHERE (u.username = :q OR u.phone = :q OR u.email = :q) 
                          AND u.role IN ('reseller', 'sub_reseller', 'agent')";
        $resParams = ['q' => $q];
        if ($tenantId !== '') {
            $sqlReseller .= " AND u.tenant_id = :tid";
            $resParams['tid'] = $tenantId;
        }
        $sqlReseller .= " LIMIT 1";

        $stmtRes = $db->prepare($sqlReseller);
        $stmtRes->execute($resParams);
        $reseller = $stmtRes->fetch();

        if ($reseller) {
            $uid = (int)$reseller['user_id'];
            $tid = (string)$reseller['tenant_id'];
            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tid);
            if (!empty($ts['isSuspended'])) {
                Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
            }

            $rawResName = trim(($reseller['first_name'] ?? '') . ' ' . ($reseller['last_name'] ?? '')) ?: ($reseller['username'] ?? 'Reseller');
            $maskedResName = mb_substr($rawResName, 0, 2) . str_repeat('*', max(3, mb_strlen($rawResName) - 2));

            Response::json([
                'type' => 'reseller',
                'tenant_id' => $tid,
                'user_id' => (string)$uid,
                'name' => $maskedResName,
            ]);
            return;
        }

        Response::error('Customer not found', 404);
    }

    /**
     * Get available payment methods for tenant
     * GET /public/topup/payment-methods?tenant_id=...
     */
    public static function paymentMethods(): void {
        $tenantId = isset($_GET['tenant_id']) ? (int)$_GET['tenant_id'] : 2;
        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, $tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::json([]);
            return;
        }

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
        }

        $activeGws = PaymentGatewayService::getActiveGateways($db, $tenantId);
        $list = [];
        foreach ($activeGws as $gw) {
            $code = $gw['gateway'];
            $isBkash = ($code === 'bkash');
            $isSurjo = ($code === 'surjopay');
            $isSsl = ($code === 'ssl' || $code === 'sslcommerz');

            $list[] = [
                'gateway' => $isSsl ? 'sslcommerz' : $code,
                'type' => 'gateway',
                'label' => $isBkash ? 'bKash' : ($isSurjo ? 'SurjoPay PGW' : 'Cards & NetBanking (SSLCommerz)'),
                'description' => $isBkash 
                    ? 'Instant recharge via bKash mobile wallet or QR code' 
                    : ($isSurjo 
                        ? 'Fast checkout via SurjoPay multi-channel' 
                        : 'Visa, MasterCard, Amex, Rocket & Internet Banking'),
            ];
        }

        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        $mfsCfg = MerchantMfsService::getPortalMfsConfig($db, $tenantId);
        if (!empty($mfsCfg['enabled']) && !empty($mfsCfg['activeWallets'])) {
            foreach ($mfsCfg['activeWallets'] as $w) {
                $list[] = $w;
            }
        }

        Response::json($list);
    }

    /**
     * Start Zero-TrxID Merchant App MFS auto-verification watch session
     * POST /public/topup/mfs-session
     */
    public static function mfsSession(): void {
        RateLimiter::enforce('public_topup_mfs_session', RateLimiter::getClientIp(), 20, 60);
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $tenantId = isset($body['tenant_id']) ? (int)$body['tenant_id'] : 0;
        $customerId = isset($body['customer_id']) ? (int)$body['customer_id'] : 0;
        $amount = round((float)($body['amount'] ?? 0), 2);

        if ($tenantId <= 0 || $customerId <= 0) {
            Response::error('Valid ISP and customer ID are required.', 400);
            return;
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, $tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
            return;
        }

        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        $mfsCfg = MerchantMfsService::getPortalMfsConfig($db, $tenantId);
        if (empty($mfsCfg['enabled']) || empty($mfsCfg['activeWallets'])) {
            Response::error('Merchant MFS verification is not enabled for this provider.', 400);
            return;
        }

        $stmt = $db->prepare("SELECT customer_id, customer_code FROM customers WHERE customer_id = :cid AND tenant_id = :tid LIMIT 1");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $cust = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$cust) {
            Response::error('Customer account not found.', 404);
            return;
        }

        $token = MerchantMfsService::createPortalWatchSession($tenantId, $customerId, $amount);
        Response::json([
            'success' => true,
            'token' => $token,
            'reference' => (string)$cust['customer_code'],
            'allow_phone_match' => !empty($mfsCfg['allowPhoneMatch']),
        ]);
    }

    /**
     * Poll Zero-TrxID auto-verification status for Public Topup
     * GET /public/topup/mfs-status?token=...&trx_id=...
     */
    public static function mfsStatus(): void {
        RateLimiter::enforce('public_topup_mfs_status', RateLimiter::getClientIp(), 60, 60);
        $token = trim((string)($_GET['token'] ?? ''));
        $trxId = trim((string)($_GET['trx_id'] ?? ''));
        if ($token === '') {
            Response::error('Verification token is required.', 400);
            return;
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        $res = MerchantMfsService::checkPortalWatchStatus($db, $token, $trxId !== '' ? $trxId : null);
        Response::json($res);
    }

    /**
     * Initiate payment transaction
     * POST /public/topup/initiate
     */
    public static function initiate(): void {
        RateLimiter::enforce('public_topup_initiate', RateLimiter::getClientIp(), 10, 60);
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $tenantId = isset($body['tenant_id']) ? (int)$body['tenant_id'] : null;
        $amount = round((float)($body['amount'] ?? 0), 2);
        $gateway = strtolower(trim($body['gateway'] ?? 'bkash'));
        if ($gateway === 'sslcommerz') $gateway = 'ssl';

        $rawType = strtolower(trim((string)($body['type'] ?? 'customer')));
        $rawMode = strtolower(trim((string)($body['mode'] ?? '')));
        if ($rawMode === 'wallet_topup' || $rawType === 'customer_wallet') {
            $type = 'customer_wallet';
        } elseif ($rawType === 'reseller') {
            $type = 'reseller';
        } else {
            $type = 'customer';
        }
        $customerId = !empty($body['customer_id']) ? (int)$body['customer_id'] : null;
        $userId = !empty($body['user_id']) ? (int)$body['user_id'] : null;

        if (!$tenantId || $amount < 10.0 || $amount > 100000.0) {
            Response::error('Invalid tenant ID or amount (must be between 10 and 100000)', 400);
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
        }

        if ($customerId) {
            $chkC = $db->prepare("SELECT 1 FROM customers WHERE customer_id = :cid AND tenant_id = :tid LIMIT 1");
            $chkC->execute(['cid' => $customerId, 'tid' => $tenantId]);
            if (!$chkC->fetchColumn()) {
                Response::error('Invalid customer target for selected ISP', 400);
            }

            if ($type === 'customer') {
                $stmtDue = $db->prepare("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue')");
                $stmtDue->execute(['cid' => $customerId, 'tid' => $tenantId]);
                $dueAmount = (float)$stmtDue->fetchColumn();

                $stmtPkg = $db->prepare("SELECT ap.price FROM customer_services cs LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id WHERE cs.customer_id = :cid AND cs.tenant_id = :tid ORDER BY cs.customer_service_id DESC LIMIT 1");
                $stmtPkg->execute(['cid' => $customerId, 'tid' => $tenantId]);
                $pkgPrice = (float)($stmtPkg->fetchColumn() ?: 0);

                $minPayable = $dueAmount > 0 ? $dueAmount : $pkgPrice;
                if ($minPayable > 0 && ($amount + 0.01) < $minPayable) {
                    Response::error('Minimum payable amount for full bill settlement and renewal is BDT ' . number_format($minPayable, 2, '.', ''), 400);
                }
            }
        } elseif ($userId) {
            $chkU = $db->prepare("SELECT 1 FROM users WHERE user_id = :uid AND tenant_id = :tid AND status = 'active' LIMIT 1");
            $chkU->execute(['uid' => $userId, 'tid' => $tenantId]);
            if (!$chkU->fetchColumn()) {
                Response::error('Invalid reseller target for selected ISP', 400);
            }
        } else {
            Response::error('Target customer or reseller ID is required', 400);
        }

        $callbackUrl = PaymentGatewayController::getFrontendBaseUrl() . "/api/v1/public/topup";

        $res = PaymentGatewayService::initiatePayment(
            $db,
            $tenantId,
            $gateway,
            $amount,
            $customerId,
            null,
            $callbackUrl,
            ['flow' => 'public_topup', 'type' => $type, 'user_id' => $userId]
        );

        if (!$res['success']) {
            Response::error($res['message'] ?? 'Payment initiation failed', 400);
        }

        Response::json([
            'success' => true,
            'payment_url' => $res['payment_url'],
            'transaction_ref' => $res['transaction_ref'],
        ]);
    }

    /**
     * Confirm public topup payment after gateway redirect fallback
     * POST /public/topup/confirm
     */
    public static function confirm(): void {
        RateLimiter::enforce('public_topup_confirm', RateLimiter::getClientIp(), 15, 60);
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $paymentId = trim((string)($body['paymentID'] ?? ($body['payment_id'] ?? ($body['order_id'] ?? ($body['tran_id'] ?? '')))));
        if ($paymentId === '') {
            Response::error('Payment ID is required', 400);
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        $stmtIntent = $db->prepare("SELECT * FROM payment_intents 
            WHERE (gateway_payment_id = :gpid OR transaction_ref = :ref) 
            ORDER BY id DESC LIMIT 1");
        $stmtIntent->execute([
            'gpid' => $paymentId,
            'ref' => $paymentId,
        ]);
        $intent = $stmtIntent->fetch();
        if (!$intent) {
            Response::error('Payment record not found', 404);
        }

        $intentMeta = json_decode((string)($intent['metadata'] ?? '{}'), true) ?: [];
        if (($intentMeta['flow'] ?? '') !== 'public_topup') {
            Response::error('Invalid payment confirmation flow', 403);
        }

        $tenantId = (int)$intent['tenant_id'];
        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, $tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Online payment portal is temporarily unavailable for this provider.', 403);
        }
        $customerId = $intent['customer_id'] ? (int)$intent['customer_id'] : null;
        $amount = (float)$intent['amount'];
        $gateway = (string)$intent['gateway'];
        $trxId = (string)($intent['transaction_ref'] ?: $paymentId);

        if ($intent['status'] === 'completed' || !empty($intentMeta['settled'])) {
            Response::json([
                'success' => true,
                'result' => 'success',
                'txn_id' => $trxId,
                'amount' => $amount,
                'gateway' => $gateway,
                'message' => 'Payment confirmed and account renewed.',
            ]);
            return;
        }

        $verifyParams = array_merge($body, ['_force_global' => !empty($intentMeta['used_global_gateway'])]);
        $verifyRes = PaymentGatewayController::verifyGatewayTransaction($db, $tenantId, $gateway, $paymentId, $amount, $verifyParams);
        if (empty($verifyRes['success'])) {
            Response::error($verifyRes['message'] ?? 'Payment verification failed', 402);
        }

        $trxId = (string)$verifyRes['trxID'];
        $amount = (float)$verifyRes['amount'];
        $settleRes = PaymentGatewayService::processPaymentSuccess(
            $db,
            $tenantId,
            $gateway,
            $paymentId,
            $trxId,
            $amount,
            $customerId,
            $intent['invoice_id'] ? (int)$intent['invoice_id'] : null,
            $verifyRes['data'] ?? $body
        );

        if (empty($settleRes['success'])) {
            Response::error($settleRes['message'] ?? 'Unable to complete payment', 500);
        }

        Response::json([
            'success' => true,
            'result' => 'success',
            'txn_id' => $trxId,
            'amount' => $amount,
            'gateway' => $gateway,
            'message' => 'Payment confirmed! Internet connection reactivated immediately.',
        ]);
    }
}

