<?php
/**
 * Mugdho ISP SaaS - Merchant App API Controller
 * Handles ISP Admin / Permitted Reseller MFS auto-capture, unmatched queue,
 * customer search, manual assignment, and wallet-aware settlements.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/MerchantMfsService.php';
require_once __DIR__ . '/../lib/MobileAppsService.php';

class MerchantAppController {
    private static function requireAuthorizedUser(): array {
        $user = AuthMiddleware::requireAuth();
        $db = Database::getConnection();
        MerchantMfsService::ensureTables($db);

        if (!MerchantMfsService::canUseMerchantApp($user)) {
            Response::error('Merchant App access is not enabled for your account. Contact your administrator.', 403);
        }
        $tenantId = (int)(AuthMiddleware::getTenantId() ?? ($user['tenant_id'] ?? 0));
        if ($tenantId <= 0) {
            Response::error('An ISP workspace account is required to use the Merchant App.', 400);
        }
        return [$user, $tenantId, $db];
    }

    private static function eventScopeCondition(array $user): string {
        if (HierarchySecurityService::isIspAdmin($user)) {
            return "LOWER(e.`receiver_role`) IN ('isp_admin', 'admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin')";
        }
        return 'e.`receiver_user_id` = ' . (int)$user['user_id'];
    }

    public static function dashboard(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        MobileAppsService::recordFromHeaders($db, $user);

        try {
            $uid = (int)$user['user_id'];
            $isAdmin = HierarchySecurityService::isIspAdmin($user);
            $scopeClause = self::eventScopeCondition($user);

            $sumStmt = $db->prepare("SELECT
                COALESCE(SUM(CASE WHEN e.`status` = 'matched' AND DATE(e.`received_at`) = CURDATE() THEN e.`amount` ELSE 0 END), 0) AS today_matched_amount,
                COALESCE(SUM(CASE WHEN e.`status` = 'matched' AND DATE(e.`received_at`) = CURDATE() THEN 1 ELSE 0 END), 0) AS today_matched_count,
                COALESCE(SUM(CASE WHEN e.`status` = 'matched' AND e.`received_at` >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN e.`amount` ELSE 0 END), 0) AS month_matched_amount,
                COALESCE(SUM(CASE WHEN e.`status` = 'unmatched' THEN 1 ELSE 0 END), 0) AS unmatched_count,
                COALESCE(SUM(CASE WHEN e.`status` = 'unmatched' THEN e.`amount` ELSE 0 END), 0) AS unmatched_amount
                FROM `merchant_mfs_events` e
                WHERE e.`tenant_id` = :tid AND {$scopeClause}");
            $sumStmt->execute(['tid' => $tenantId]);
            $sum = $sumStmt->fetch(PDO::FETCH_ASSOC) ?: [];

            // Also include any legacy unmatched transactions created outside merchant_mfs_events for admin visibility
            if ($isAdmin) {
                $extraUnm = $db->prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(t.`amount`), 0) as amt
                    FROM `transactions` t
                    LEFT JOIN `merchant_mfs_events` e ON e.`transaction_id` = t.`transaction_id`
                    WHERE t.`tenant_id` = :tid AND t.`transaction_type` = 'UNMATCHED_PAYMENT' AND e.`id` IS NULL
                      AND LOWER(COALESCE(t.`initiator_role`, 'isp_admin')) NOT IN ('reseller', 'sub_reseller', 'dealer', 'agent')");
                $extraUnm->execute(['tid' => $tenantId]);
                $ex = $extraUnm->fetch(PDO::FETCH_ASSOC);
                if ($ex) {
                    $sum['unmatched_count'] = (int)$sum['unmatched_count'] + (int)$ex['cnt'];
                    $sum['unmatched_amount'] = (float)$sum['unmatched_amount'] + (float)$ex['amt'];
                }
            }

            // Wallet balance for reseller view
            $wStmt = $db->prepare("SELECT `balance` FROM `wallets` WHERE `user_id` = :uid LIMIT 1");
            $wStmt->execute(['uid' => $uid]);
            $walletBal = (float)($wStmt->fetchColumn() ?: 0.0);

            // Tenant brand info
            $tStmt = $db->prepare("SELECT `tenant_name`, `logo_url` FROM `tenants` WHERE `tenant_id` = :tid LIMIT 1");
            $tStmt->execute(['tid' => $tenantId]);
            $tenantRow = $tStmt->fetch(PDO::FETCH_ASSOC) ?: [];

            Response::json([
                'success' => true,
                'data' => [
                    'ispName' => $tenantRow['tenant_name'] ?? 'Broadband ISP',
                    'logoUrl' => $tenantRow['logo_url'] ?? null,
                    'role' => $user['role'],
                    'isAdmin' => $isAdmin,
                    'userName' => trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? '')) ?: ($user['username'] ?? $user['email'] ?? ''),
                    'walletBalance' => $walletBal,
                    'todayMatchedAmount' => (float)($sum['today_matched_amount'] ?? 0),
                    'todayMatchedCount' => (int)($sum['today_matched_count'] ?? 0),
                    'monthMatchedAmount' => (float)($sum['month_matched_amount'] ?? 0),
                    'unmatchedCount' => (int)($sum['unmatched_count'] ?? 0),
                    'unmatchedAmount' => (float)($sum['unmatched_amount'] ?? 0),
                ],
            ]);
        } catch (Throwable $e) {
            error_log('MerchantAppController::dashboard error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function ingest(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        MobileAppsService::recordFromHeaders($db, $user);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $res = MerchantMfsService::ingestMfsPayment($db, $user, $tenantId, $data);
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Unable to record payment.', (int)($res['statusCode'] ?? 400));
            return;
        }
        Response::json($res);
    }

    public static function unmatched(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        try {
            $scopeClause = self::eventScopeCondition($user);

            $stmt = $db->prepare("SELECT
                e.`id`, e.`gateway`, e.`payment_channel`, e.`source_type`, e.`sender_phone`,
                e.`amount`, e.`trx_id`, e.`raw_reference`, e.`unmatched_reason`, e.`received_at`,
                e.`receiver_user_id`, e.`transaction_id`,
                TRIM(CONCAT(COALESCE(u.`first_name`, ''), ' ', COALESCE(u.`last_name`, ''))) AS receiver_name,
                u.`username` AS receiver_username
                FROM `merchant_mfs_events` e
                LEFT JOIN `users` u ON u.`user_id` = e.`receiver_user_id`
                WHERE e.`tenant_id` = :tid AND e.`status` = 'unmatched' AND {$scopeClause}
                ORDER BY e.`id` DESC
                LIMIT 100");
            $stmt->execute(['tid' => $tenantId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $items = array_map(function ($r) {
                return [
                    'eventId' => (int)$r['id'],
                    'transactionId' => $r['transaction_id'] ? (int)$r['transaction_id'] : null,
                    'gateway' => (string)$r['gateway'],
                    'paymentChannel' => (string)$r['payment_channel'],
                    'sourceType' => (string)$r['source_type'],
                    'senderPhone' => (string)($r['sender_phone'] ?? ''),
                    'amount' => (float)$r['amount'],
                    'trxId' => (string)$r['trx_id'],
                    'reference' => (string)($r['raw_reference'] ?? ''),
                    'reason' => (string)($r['unmatched_reason'] ?? 'no_reference'),
                    'receiverName' => trim((string)$r['receiver_name']) ?: (string)($r['receiver_username'] ?? 'Admin'),
                    'receivedAt' => $r['received_at'],
                ];
            }, $rows);

            Response::json(['success' => true, 'data' => $items]);
        } catch (Throwable $e) {
            error_log('MerchantAppController::unmatched error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function history(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        try {
            $gateway = strtolower(trim((string)($_GET['gateway'] ?? 'all')));
            $search = trim((string)($_GET['search'] ?? ''));

            $where = ['e.`tenant_id` = :tid', "e.`status` = 'matched'", self::eventScopeCondition($user)];
            $params = ['tid' => $tenantId];
            if ($gateway !== '' && $gateway !== 'all') {
                $where[] = 'LOWER(e.`gateway`) = :gw';
                $params['gw'] = $gateway;
            }
            if ($search !== '') {
                $where[] = '(e.`trx_id` LIKE :q1 OR e.`sender_phone` LIKE :q2 OR e.`raw_reference` LIKE :q3 OR c.`full_name` LIKE :q4 OR c.`customer_code` LIKE :q5)';
                $like = '%' . $search . '%';
                $params['q1'] = $like;
                $params['q2'] = $like;
                $params['q3'] = $like;
                $params['q4'] = $like;
                $params['q5'] = $like;
            }
            $whereSql = implode(' AND ', $where);

            $stmt = $db->prepare("SELECT
                e.`id`, e.`gateway`, e.`payment_channel`, e.`source_type`, e.`sender_phone`,
                e.`amount`, e.`trx_id`, e.`raw_reference`, e.`received_at`, e.`reconciled_at`,
                c.`customer_id`, c.`customer_code`, c.`full_name` AS customer_name, c.`phone` AS customer_phone
                FROM `merchant_mfs_events` e
                LEFT JOIN `customers` c ON c.`customer_id` = e.`matched_customer_id`
                WHERE {$whereSql}
                ORDER BY e.`id` DESC
                LIMIT 100");
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $items = array_map(function ($r) {
                return [
                    'eventId' => (int)$r['id'],
                    'gateway' => (string)$r['gateway'],
                    'paymentChannel' => (string)$r['payment_channel'],
                    'amount' => (float)$r['amount'],
                    'trxId' => (string)$r['trx_id'],
                    'senderPhone' => (string)($r['sender_phone'] ?? ''),
                    'reference' => (string)($r['raw_reference'] ?? ''),
                    'customerId' => $r['customer_id'] ? (string)$r['customer_id'] : null,
                    'customerCode' => (string)($r['customer_code'] ?? ''),
                    'customerName' => (string)($r['customer_name'] ?? 'Customer'),
                    'receivedAt' => $r['received_at'],
                    'reconciledAt' => $r['reconciled_at'],
                ];
            }, $rows);

            Response::json(['success' => true, 'data' => $items]);
        } catch (Throwable $e) {
            error_log('MerchantAppController::history error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function searchCustomers(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        try {
            $q = trim((string)($_GET['q'] ?? ''));
            $uid = (int)$user['user_id'];
            $isAdmin = HierarchySecurityService::isIspAdmin($user);

            $where = ['c.`tenant_id` = :tid'];
            $params = ['tid' => $tenantId];
            $ownerJoin = '';
            if (!$isAdmin) {
                $scope = HierarchySecurityService::getDownwardScopeClause($uid, (int)$tenantId, 'c', 'm_scope');
                if (!empty($scope['whereSql'])) {
                    $where[] = $scope['whereSql'];
                }
                $params = array_merge($params, $scope['params']);
                $ownerJoin = 'LEFT JOIN `users` m_scope ON m_scope.`user_id` = c.`owner_id`';
            }
            if ($q !== '') {
                $where[] = '(c.`full_name` LIKE :s1 OR c.`customer_code` LIKE :s2 OR c.`phone` LIKE :s3 OR cna.`username` LIKE :s4)';
                $like = '%' . $q . '%';
                $params['s1'] = $like;
                $params['s2'] = $like;
                $params['s3'] = $like;
                $params['s4'] = $like;
            }

            $whereSql = implode(' AND ', $where);
            $stmt = $db->prepare("SELECT
                c.`customer_id`, c.`customer_code`, c.`full_name`, c.`phone`, c.`billing_status`,
                cna.`username` AS pppoe_username, ap.`profile_name`, ap.`price` AS package_price
                FROM `customers` c
                {$ownerJoin}
                LEFT JOIN `customer_network_accounts` cna ON cna.`customer_id` = c.`customer_id`
                LEFT JOIN `customer_services` cs ON cs.`customer_id` = c.`customer_id` AND cs.`status` != 'cancelled'
                LEFT JOIN `access_profiles` ap ON ap.`access_profile_id` = cs.`access_profile_id`
                WHERE {$whereSql}
                GROUP BY c.`customer_id`
                ORDER BY c.`customer_id` DESC
                LIMIT 30");
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $items = array_map(function ($r) {
                return [
                    'customerId' => (string)$r['customer_id'],
                    'customerCode' => (string)$r['customer_code'],
                    'fullName' => (string)$r['full_name'],
                    'phone' => (string)($r['phone'] ?? ''),
                    'pppoeUsername' => (string)($r['pppoe_username'] ?? ''),
                    'packageName' => (string)($r['profile_name'] ?? ''),
                    'packagePrice' => (float)($r['package_price'] ?? 0),
                    'billingStatus' => (string)($r['billing_status'] ?? ''),
                ];
            }, $rows);

            Response::json(['success' => true, 'data' => $items]);
        } catch (Throwable $e) {
            error_log('MerchantAppController::searchCustomers error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function assign(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $res = MerchantMfsService::assignEventToCustomer($db, $user, $tenantId, $data);
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Unable to assign payment.', (int)($res['statusCode'] ?? 400));
            return;
        }
        Response::json($res);
    }

    public static function ignore(): void {
        [$user, $tenantId, $db] = self::requireAuthorizedUser();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $res = MerchantMfsService::ignoreEvent($db, $user, $tenantId, $data);
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Unable to update payment.', (int)($res['statusCode'] ?? 400));
            return;
        }
        Response::json($res);
    }
}
