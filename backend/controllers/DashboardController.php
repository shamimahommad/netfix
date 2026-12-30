<?php
/**
 * Mugdho ISP SaaS - Dashboard Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/RedisClient.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
require_once __DIR__ . '/HealthController.php';

class DashboardController {
    public static function stats(): void {
        $user = AuthMiddleware::requireStaffAuth();
        if (strtolower((string)($user['role'] ?? '')) === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            SaasPermissionService::requireAny(['saas_view_overview', 'saas_view_tenants', 'saas_impersonate_tenant']);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $callerId = (int)$user['user_id'];
        $hideSales = HierarchySecurityService::hasPermission($callerId, 'hide_dashboard_sales');
        $cacheNs = "dash:" . (int)($tenantId ?: 0);
        $cacheSubKey = "stats:u{$callerId}:hs" . ($hideSales ? '1' : '0');

        $payload = RedisClient::rememberJson($cacheNs, $cacheSubKey, 20, static function () use ($db, $user, $tenantId, $callerId, $hideSales) {
            $scope = HierarchySecurityService::getDownwardScopeClause($callerId, $tenantId ? (int)$tenantId : null, 'c', 'u');
            $custWhere = !empty($scope['whereSql']) ? "WHERE {$scope['whereSql']}" : "WHERE c.tenant_id = :tid";
            $custParams = $scope['params'];
            if (empty($custParams['scope_tenant_id']) && $tenantId) {
                $custParams['tid'] = $tenantId;
            }

            $isFreeSql = QueryHelper::freeCategorySql('c');

            // 1. Customer metrics scoped downward to user and descendants (sargable date predicates)
            $stmt = $db->prepare("SELECT 
                COUNT(c.customer_id) as total_customers,
                SUM(CASE WHEN c.status = 'active' AND ({$isFreeSql} OR (COALESCE(c.billing_status, '') != 'Expired' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW()))) THEN 1 ELSE 0 END) as active_customers,
                SUM(CASE WHEN c.created_at >= CURDATE() AND c.created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) THEN 1 ELSE 0 END) as today_join,
                SUM(CASE WHEN c.customer_type = 'individual' THEN 1 ELSE 0 END) as home_customers,
                SUM(CASE WHEN c.created_at >= DATE_SUB(CURDATE(), INTERVAL 1 MONTH) AND c.created_at < DATE_FORMAT(NOW(), '%Y-%m-01') THEN 1 ELSE 0 END) as last_month_join,
                SUM(CASE WHEN c.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN 1 ELSE 0 END) as this_month_join,
                SUM(CASE WHEN NOT {$isFreeSql} AND (c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW())) AND c.status != 'cancelled' AND c.status != 'terminated' THEN 1 ELSE 0 END) as expired_customers,
                SUM(CASE WHEN c.status = 'suspended' AND (COALESCE(c.billing_status, '') != 'Expired' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW())) THEN 1 ELSE 0 END) as suspended_customers,
                SUM(CASE WHEN c.status = 'cancelled' OR c.status = 'terminated' THEN 1 ELSE 0 END) as left_customers
                FROM customers c
                LEFT JOIN users u ON u.user_id = c.owner_id
                LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                {$custWhere}");
            $stmt->execute($custParams);
            $c = $stmt->fetch() ?: [];

            // 2. Collection metrics scoped downward to user's branch
            $isLevel0 = (HierarchySecurityService::getHierarchyLevel($user['role'] ?? '') === 0 || ($user['role'] ?? '') === 'saas_admin');
            $txParams = ['scope_tenant_id' => $tenantId];
            $onlineCondition = "(t.transaction_type NOT IN ('REFUND', 'UNMATCHED_PAYMENT', 'IGNORED_PAYMENT') AND (t.transaction_type = 'GATEWAY_PAYMENT' OR LOWER(COALESCE(t.method, '')) IN ('bkash', 'nagad', 'rocket', 'upay', 'sslcommerz', 'ssl', 'surjopay', 'shurjopay', 'aamarpay', 'online', 'webhook', 'paybill', 'pgw')))";

            if ($isLevel0) {
                $txWhere = "WHERE t.tenant_id = :scope_tenant_id";
                $txJoinCollector = "";
            } else {
                $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
                $userPath = '/' . trim($rawPath, '/') . '/';
                $txParams['scope_uid'] = $callerId;
                $txParams['scope_path_wildcard'] = $userPath . '%';
                $txJoinCollector = "LEFT JOIN users u_coll ON u_coll.user_id = t.collector_user_id";
                $txWhere = "WHERE t.tenant_id = :scope_tenant_id 
                    AND (
                        t.initiator_user_id = :scope_uid
                        OR u_init.hierarchy_path LIKE :scope_path_wildcard
                        OR t.collector_user_id = :scope_uid
                        OR u_coll.hierarchy_path LIKE :scope_path_wildcard
                        OR (
                            {$onlineCondition}
                            AND (c.owner_id = :scope_uid OR u.hierarchy_path LIKE :scope_path_wildcard OR c.owner_path LIKE :scope_path_wildcard)
                        )
                    )";
            }

            $validTxTypeCondition = "t.transaction_type NOT IN ('REFUND', 'UNMATCHED_PAYMENT', 'IGNORED_PAYMENT')";
            $stmt = $db->prepare("SELECT 
                SUM(CASE WHEN t.created_at >= CURDATE() AND t.created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND {$validTxTypeCondition} THEN t.amount ELSE 0 END) as today_collection,
                SUM(CASE WHEN t.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') AND {$validTxTypeCondition} THEN t.amount ELSE 0 END) as this_month_collection,
                SUM(CASE WHEN t.created_at >= DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 1 MONTH), '%Y-%m-01') AND t.created_at < DATE_FORMAT(NOW(), '%Y-%m-01') AND {$validTxTypeCondition} THEN t.amount ELSE 0 END) as last_month_collection,
                SUM(CASE WHEN t.created_at >= CURDATE() AND t.created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND {$onlineCondition} THEN t.amount ELSE 0 END) as online_today,
                SUM(CASE WHEN t.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') AND {$onlineCondition} THEN t.amount ELSE 0 END) as online_this_month,
                SUM(CASE WHEN t.created_at >= DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 1 MONTH), '%Y-%m-01') AND t.created_at < DATE_FORMAT(NOW(), '%Y-%m-01') AND {$onlineCondition} THEN t.amount ELSE 0 END) as online_last_month
                FROM transactions t
                LEFT JOIN customers c ON c.customer_id = t.customer_id
                LEFT JOIN users u ON u.user_id = c.owner_id
                LEFT JOIN users u_init ON u_init.user_id = t.initiator_user_id
                {$txJoinCollector}
                {$txWhere}");
            $stmt->execute($txParams);
            $t = $stmt->fetch() ?: [];

            // 3. Due metrics scoped downward to user's customers
            $dueStmt = $db->prepare("SELECT 
                COUNT(DISTINCT c.customer_id) as due_customers,
                COALESCE(SUM(i.balance_due), 0) as total_due_amount
                FROM invoices i
                INNER JOIN customers c ON c.customer_id = i.customer_id
                LEFT JOIN users u ON u.user_id = c.owner_id
                {$custWhere} AND i.status = 'pending' AND i.balance_due > 0");
            $dueStmt->execute($custParams);
            $dueData = $dueStmt->fetch() ?: [];

            // 4. Hotspot voucher metrics scoped downward to user's branch
            $hotspotStats = [
                'total' => 0,
                'unused' => 0,
                'active' => 0,
                'expired' => 0,
                'today_sales' => 0.0,
                'month_sales' => 0.0,
            ];
            try {
                require_once __DIR__ . '/../lib/HotspotService.php';
                HotspotService::ensureSchema($db);

                if ($isLevel0) {
                    $hsWhere = "WHERE v.tenant_id = :tid";
                    $hsParams = ['tid' => $tenantId];
                } else {
                    $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
                    $userPath = '/' . trim($rawPath, '/') . '/';
                    $hsWhere = "WHERE v.tenant_id = :tid AND (v.created_by_user_id = :uid OR u.hierarchy_path LIKE :hp)";
                    $hsParams = ['tid' => $tenantId, 'uid' => $callerId, 'hp' => $userPath . '%'];
                }

                $hsStmt = $db->prepare("SELECT
                    COUNT(*) AS total,
                    COALESCE(SUM(CASE WHEN v.status = 'UNUSED' THEN 1 ELSE 0 END), 0) AS unused,
                    COALESCE(SUM(CASE WHEN v.status = 'ACTIVE' AND (v.expires_at IS NULL OR v.expires_at > NOW()) THEN 1 ELSE 0 END), 0) AS active_cnt,
                    COALESCE(SUM(CASE WHEN v.status = 'EXPIRED' OR (v.status = 'ACTIVE' AND v.expires_at IS NOT NULL AND v.expires_at <= NOW()) THEN 1 ELSE 0 END), 0) AS expired_cnt,
                    COALESCE(SUM(CASE WHEN v.first_login_at >= CURDATE() AND v.first_login_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND v.status IN ('ACTIVE','EXPIRED') THEN v.price ELSE 0 END), 0) AS today_sales,
                    COALESCE(SUM(CASE WHEN v.first_login_at >= DATE_FORMAT(NOW(), '%Y-%m-01') AND v.status IN ('ACTIVE','EXPIRED') THEN v.price ELSE 0 END), 0) AS month_sales
                    FROM hotspot_vouchers v
                    LEFT JOIN users u ON u.user_id = v.created_by_user_id
                    {$hsWhere}");
                $hsStmt->execute($hsParams);
                $hsRow = $hsStmt->fetch(PDO::FETCH_ASSOC) ?: [];
                $hotspotStats = [
                    'total' => (int)($hsRow['total'] ?? 0),
                    'unused' => (int)($hsRow['unused'] ?? 0),
                    'active' => (int)($hsRow['active_cnt'] ?? 0),
                    'expired' => (int)($hsRow['expired_cnt'] ?? 0),
                    'today_sales' => (float)($hsRow['today_sales'] ?? 0),
                    'month_sales' => (float)($hsRow['month_sales'] ?? 0),
                ];
            } catch (\Throwable $ignore) {}

            return [
                'totalCustomers' => (int)($c['total_customers'] ?? 0),
                'totalActive' => (int)($c['active_customers'] ?? 0),
                'todayJoin' => (int)($c['today_join'] ?? 0),
                'homeCustomers' => (int)($c['home_customers'] ?? 0),
                'lastMonthJoin' => (int)($c['last_month_join'] ?? 0),
                'thisMonthJoin' => (int)($c['this_month_join'] ?? 0),
                'expiredCustomers' => (int)($c['expired_customers'] ?? 0),
                'suspendedCustomers' => (int)($c['suspended_customers'] ?? 0),
                'leftCustomers' => (int)($c['left_customers'] ?? 0),
                'dueCustomers' => (int)($dueData['due_customers'] ?? 0),
                'totalDueAmount' => (float)($dueData['total_due_amount'] ?? 0),
                'todayCollection' => $hideSales ? 0.0 : (float)($t['today_collection'] ?? 0),
                'thisMonthCollection' => $hideSales ? 0.0 : (float)($t['this_month_collection'] ?? 0),
                'lastMonthCollection' => $hideSales ? 0.0 : (float)($t['last_month_collection'] ?? 0),
                'hotspotTotal' => $hotspotStats['total'],
                'hotspotUnused' => $hotspotStats['unused'],
                'hotspotActive' => $hotspotStats['active'],
                'hotspotExpired' => $hotspotStats['expired'],
                'hotspotTodaySales' => $hideSales ? 0.0 : $hotspotStats['today_sales'],
                'hotspotMonthSales' => $hideSales ? 0.0 : $hotspotStats['month_sales'],
                'onlinePaymentToday' => $hideSales ? 0.0 : (float)($t['online_today'] ?? 0),
                'onlinePaymentThisMonth' => $hideSales ? 0.0 : (float)($t['online_this_month'] ?? 0),
                'onlinePaymentLastMonth' => $hideSales ? 0.0 : (float)($t['online_last_month'] ?? 0),
                'isSalesHidden' => $hideSales,
            ];
        });

        Response::json($payload);
    }

    public static function charts(): void {
        $user = AuthMiddleware::requireStaffAuth();
        if (strtolower((string)($user['role'] ?? '')) === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            SaasPermissionService::requireAny(['saas_view_overview', 'saas_view_tenants', 'saas_impersonate_tenant']);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $callerId = (int)$user['user_id'];
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        $cacheNs = "dash:" . (int)($tenantId ?: 0);
        $cacheSubKey = "charts:u{$callerId}";

        $payload = RedisClient::rememberJson($cacheNs, $cacheSubKey, 20, static function () use ($db, $user, $tenantId, $callerId, $isLevel0) {
            $params = ['tid' => $tenantId];

            // 1. Online sessions count (downward scoped for non-admins)
            if ($isLevel0) {
                $stmt = $db->prepare("SELECT 
                    COUNT(*) as total_accounts,
                    SUM(CASE WHEN is_online = 1 THEN 1 ELSE 0 END) as online_accounts
                    FROM customer_network_accounts WHERE tenant_id = :tid");
                $stmt->execute($params);
            } else {
                $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
                $userPath = '/' . trim($rawPath, '/') . '/';
                $params['scope_uid'] = $callerId;
                $params['scope_path_wildcard'] = $userPath . '%';

                $stmt = $db->prepare("SELECT 
                    COUNT(na.network_account_id) as total_accounts,
                    SUM(CASE WHEN na.is_online = 1 THEN 1 ELSE 0 END) as online_accounts
                    FROM customer_network_accounts na
                    JOIN customers c ON c.customer_id = na.customer_id
                    LEFT JOIN users u ON u.user_id = c.owner_id
                    WHERE na.tenant_id = :tid
                      AND (c.owner_id = :scope_uid OR u.hierarchy_path LIKE :scope_path_wildcard OR c.owner_path LIKE :scope_path_wildcard)");
                $stmt->execute($params);
            }
            $net = $stmt->fetch() ?: [];

            // 2. SMS stats (sargable date filters)
            if ($isLevel0) {
                $stmt = $db->prepare("SELECT 
                    SUM(CASE WHEN created_at >= CURDATE() AND created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) THEN 1 ELSE 0 END) as sms_today,
                    SUM(CASE WHEN created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN 1 ELSE 0 END) as sms_this_month,
                    SUM(CASE WHEN sms_type = 'alert' THEN 1 ELSE 0 END) as sms_alert,
                    SUM(CASE WHEN sms_type = 'recharge' THEN 1 ELSE 0 END) as sms_recharge,
                    SUM(CASE WHEN sms_type = 'new_customer' THEN 1 ELSE 0 END) as sms_new_customer
                    FROM sms_log WHERE tenant_id = :tid");
                $stmt->execute(['tid' => $tenantId]);
            } else {
                $stmt = $db->prepare("SELECT 
                    SUM(CASE WHEN s.created_at >= CURDATE() AND s.created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) THEN 1 ELSE 0 END) as sms_today,
                    SUM(CASE WHEN s.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN 1 ELSE 0 END) as sms_this_month,
                    SUM(CASE WHEN s.sms_type = 'alert' THEN 1 ELSE 0 END) as sms_alert,
                    SUM(CASE WHEN s.sms_type = 'recharge' THEN 1 ELSE 0 END) as sms_recharge,
                    SUM(CASE WHEN s.sms_type = 'new_customer' THEN 1 ELSE 0 END) as sms_new_customer
                    FROM sms_log s
                    JOIN customers c ON c.tenant_id = s.tenant_id AND (c.phone = s.to_number OR c.phone = SUBSTRING(s.to_number, -10))
                    LEFT JOIN users u ON u.user_id = c.owner_id
                    WHERE s.tenant_id = :tid
                      AND (c.owner_id = :scope_uid OR u.hierarchy_path LIKE :scope_path_wildcard OR c.owner_path LIKE :scope_path_wildcard)");
                $stmt->execute($params);
            }
            $sms = $stmt->fetch() ?: [];

            // 3. Tickets (scoped for non-admins)
            if ($isLevel0) {
                $stmt = $db->prepare("SELECT 
                    SUM(CASE WHEN status IN ('open', 'in_progress') THEN 1 ELSE 0 END) as pending_tickets,
                    SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) as solved_tickets
                    FROM customer_tickets WHERE tenant_id = :tid");
                $stmt->execute(['tid' => $tenantId]);
            } else {
                $stmt = $db->prepare("SELECT 
                    SUM(CASE WHEN ct.status IN ('open', 'in_progress') THEN 1 ELSE 0 END) as pending_tickets,
                    SUM(CASE WHEN ct.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) as solved_tickets
                    FROM customer_tickets ct
                    JOIN customers c ON c.customer_id = ct.customer_id
                    LEFT JOIN users u ON u.user_id = c.owner_id
                    WHERE ct.tenant_id = :tid
                      AND (c.owner_id = :scope_uid OR u.hierarchy_path LIKE :scope_path_wildcard OR c.owner_path LIKE :scope_path_wildcard)");
                $stmt->execute($params);
            }
            $tickets = $stmt->fetch() ?: [];

            // 4. Real 12-Month Active vs Online Trend (strictly scoped to caller's user/customer hierarchy)
            $nowTs = time();
            $currentYm = date('Y-m', $nowTs);
            $firstOfCurrentMonthTs = strtotime(date('Y-m-01 00:00:00', $nowTs));
            $winStartTs = strtotime('-11 months', $firstOfCurrentMonthTs);
            $winStart = date('Y-m-01 00:00:00', $winStartTs);

            $monthMeta = [];
            for ($i = 0; $i < 12; $i++) {
                $mTs = strtotime("+{$i} months", $winStartTs);
                $monthMeta[] = [
                    'ym' => date('Y-m', $mTs),
                    'label' => date('M', $mTs),
                ];
            }

            $buildScope = static function (string $suffix) use ($isLevel0, $tenantId, $callerId, $user): array {
                if ($isLevel0) {
                    return [
                        'join' => '',
                        'where' => "c.tenant_id = :tid{$suffix}",
                        'params' => ["tid{$suffix}" => $tenantId],
                    ];
                }
                $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
                $userPath = '/' . trim($rawPath, '/') . '/';
                return [
                    'join' => 'LEFT JOIN users u ON u.user_id = c.owner_id',
                    'where' => "c.tenant_id = :tid{$suffix} AND (c.owner_id = :uid{$suffix} OR u.hierarchy_path LIKE :wild1{$suffix} OR c.owner_path LIKE :wild2{$suffix})",
                    'params' => [
                        "tid{$suffix}" => $tenantId,
                        "uid{$suffix}" => $callerId,
                        "wild1{$suffix}" => $userPath . '%',
                        "wild2{$suffix}" => $userPath . '%',
                    ],
                ];
            };

            $sc = $buildScope('');

            // Baseline active customer count prior to the 12-month window
            $stmtBase = $db->prepare("SELECT COUNT(*) FROM customers c {$sc['join']} WHERE {$sc['where']} AND c.created_at < :ws1 AND (c.status NOT IN ('cancelled', 'terminated') OR c.updated_at >= :ws2)");
            $stmtBase->execute(array_merge($sc['params'], ['ws1' => $winStart, 'ws2' => $winStart]));
            $runningActive = (int)($stmtBase->fetchColumn() ?: 0);

            // Monthly new customer joins within window
            $stmtJoins = $db->prepare("SELECT DATE_FORMAT(c.created_at, '%Y-%m') AS ym, COUNT(*) AS cnt FROM customers c {$sc['join']} WHERE {$sc['where']} AND c.created_at >= :ws GROUP BY DATE_FORMAT(c.created_at, '%Y-%m')");
            $stmtJoins->execute(array_merge($sc['params'], ['ws' => $winStart]));
            $joinsByMonth = [];
            foreach ($stmtJoins->fetchAll(PDO::FETCH_ASSOC) ?: [] as $row) {
                $joinsByMonth[(string)$row['ym']] = (int)$row['cnt'];
            }

            // Monthly cancelled/terminated customers within window
            $stmtLeft = $db->prepare("SELECT DATE_FORMAT(c.updated_at, '%Y-%m') AS ym, COUNT(*) AS cnt FROM customers c {$sc['join']} WHERE {$sc['where']} AND c.status IN ('cancelled', 'terminated') AND c.updated_at >= :ws GROUP BY DATE_FORMAT(c.updated_at, '%Y-%m')");
            $stmtLeft->execute(array_merge($sc['params'], ['ws' => $winStart]));
            $leftByMonth = [];
            foreach ($stmtLeft->fetchAll(PDO::FETCH_ASSOC) ?: [] as $row) {
                $leftByMonth[(string)$row['ym']] = (int)$row['cnt'];
            }

            // Exact live active customer count for the current month (matches dashboard stats)
            $isFreeChartSql = QueryHelper::freeCategorySql('c');
            $stmtLiveActive = $db->prepare("SELECT COUNT(DISTINCT CASE WHEN c.status = 'active' AND ({$isFreeChartSql} OR (COALESCE(c.billing_status, '') != 'Expired' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW()))) THEN c.customer_id END) FROM customers c {$sc['join']} LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled' WHERE {$sc['where']}");
            $stmtLiveActive->execute($sc['params']);
            $liveActiveCustomers = (int)($stmtLiveActive->fetchColumn() ?: 0);

            // Monthly distinct active/connected customer count (payments/renewals + last recorded online sessions)
            $scA = $buildScope('_a');
            $scB = $buildScope('_b');
            $stmtOnlineHist = $db->prepare("SELECT ym, COUNT(DISTINCT cid) AS cnt FROM (
                SELECT DATE_FORMAT(t.created_at, '%Y-%m') AS ym, t.customer_id AS cid
                FROM transactions t
                INNER JOIN customers c ON c.customer_id = t.customer_id
                {$scA['join']}
                WHERE {$scA['where']} AND t.customer_id IS NOT NULL AND t.transaction_type NOT IN ('REFUND', 'UNMATCHED_PAYMENT', 'IGNORED_PAYMENT') AND t.created_at >= :ws_a
                UNION
                SELECT DATE_FORMAT(na.last_online_at, '%Y-%m') AS ym, na.customer_id AS cid
                FROM customer_network_accounts na
                INNER JOIN customers c ON c.customer_id = na.customer_id
                {$scB['join']}
                WHERE {$scB['where']} AND na.last_online_at >= :ws_b
            ) sub GROUP BY ym");
            $stmtOnlineHist->execute(array_merge($scA['params'], $scB['params'], ['ws_a' => $winStart, 'ws_b' => $winStart]));
            $onlineByMonth = [];
            foreach ($stmtOnlineHist->fetchAll(PDO::FETCH_ASSOC) ?: [] as $row) {
                $onlineByMonth[(string)$row['ym']] = (int)$row['cnt'];
            }

            $liveOnlineCount = (int)($net['online_accounts'] ?? 0);
            $trend = [];
            foreach ($monthMeta as $mm) {
                $ym = $mm['ym'];
                $runningActive = max(0, $runningActive + ($joinsByMonth[$ym] ?? 0) - ($leftByMonth[$ym] ?? 0));
                $isCurrent = ($ym === $currentYm);
                $trend[] = [
                    'month' => $ym,
                    'date' => $mm['label'],
                    'Active' => $isCurrent ? $liveActiveCustomers : $runningActive,
                    'Online' => $isCurrent ? $liveOnlineCount : (int)($onlineByMonth[$ym] ?? 0),
                ];
            }

            return [
                'activeUsers' => (int)($net['total_accounts'] ?? 0),
                'onlineUsers' => $liveOnlineCount,
                'trend' => $trend,
                'smsSentToday' => (int)($sms['sms_today'] ?? 0),
                'smsSentThisMonth' => (int)($sms['sms_this_month'] ?? 0),
                'smsAveragePerDay' => round(((int)($sms['sms_this_month'] ?? 0)) / max(1, (int)date('j')), 1),
                'smsAlert' => (int)($sms['sms_alert'] ?? 0),
                'smsRecharge' => (int)($sms['sms_recharge'] ?? 0),
                'smsNewCustomer' => (int)($sms['sms_new_customer'] ?? 0),
                'smsOther' => 0,
                'ticketPending' => (int)($tickets['pending_tickets'] ?? 0),
                'ticketSolved' => (int)($tickets['solved_tickets'] ?? 0),
            ];
        });

        Response::json($payload);
    }

    public static function recentActivity(): void {
        $user = AuthMiddleware::requireStaffAuth();
        if (strtolower((string)($user['role'] ?? '')) === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            SaasPermissionService::requireAny(['saas_view_overview', 'saas_view_tenants', 'saas_impersonate_tenant', 'saas_manage_settings']);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $limit = isset($_GET['limit']) ? max(1, min(100, (int)$_GET['limit'])) : 15;
        $db = Database::getConnection();

        try {
            // Ensure table exists & seed initial baseline logs if empty
            require_once __DIR__ . '/ActivityLogsController.php';
            if (!empty($tenantId)) {
                ActivityLogsController::syncInitialLogsIfEmpty($db, (int)$tenantId);
            }

            $callerId = (int)$user['user_id'];
            $role = strtolower($user['role'] ?? '');
            $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

            $where = [];
            $params = [];

            if (!empty($tenantId)) {
                $where[] = "l.tenant_id = :tid";
                $params['tid'] = (int)$tenantId;
            } elseif (!$isLevel0) {
                $where[] = "l.tenant_id = :tid";
                $params['tid'] = (int)($user['tenant_id'] ?? 1);
            }

            // Downward Hierarchy Access Control:
            // Level 0 (ISP Admin / Manager): Can see all activities within the tenant.
            // Level > 0 (Reseller, Sub-Reseller, Dealer, Agent):
            // Can ONLY see actions performed by themselves OR by their strictly subordinate downline users.
            // Under no circumstances can a lower tier user see an upper tier's (Admin / parent) activity,
            // nor any sibling/peer reseller's activities.
            if (!$isLevel0) {
                $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
                $userPath = '/' . trim($rawPath, '/') . '/';
                $params['scope_uid'] = $callerId;
                $params['scope_path_wildcard'] = $userPath . '%';
                $where[] = "(l.user_id = :scope_uid OR (u.hierarchy_path LIKE :scope_path_wildcard AND u.user_id != :scope_uid))";
            }

            $whereSql = !empty($where) ? implode(' AND ', $where) : '1=1';

            $stmt = $db->prepare("SELECT 
                l.id as logId,
                COALESCE(CAST(l.target_id AS UNSIGNED), 0) as customerId,
                l.log_type as actionType,
                CASE 
                    WHEN l.action = 'client_renew' THEN 'Subscription Renewed'
                    WHEN l.action = 'customer_onboard' THEN 'Customer Created'
                    WHEN l.action = 'user_login' THEN 'User Login'
                    WHEN l.action = 'extend_expiry_date' THEN 'Expiry Extended'
                    WHEN l.action = 'change_package' THEN 'Package Changed'
                    WHEN l.action = 'balance_transfer' THEN 'Balance Transferred'
                    WHEN l.action = 'bind_mac_address' THEN 'MAC Address Bound'
                    WHEN l.action = 'customer_delete' THEN 'Customer Deleted'
                    WHEN l.action = 'customer_left' THEN 'Marked as Left'
                    WHEN l.action = 'customer_reactivated' THEN 'Customer Reactivated'
                    WHEN l.action = 'pppoe_disconnect' THEN 'PPPoE Disconnected'
                    WHEN l.action = 'suspend_toggle' THEN 'Status Toggled'
                    WHEN l.action = 'payment_collected' THEN 'Payment Received'
                    ELSE REPLACE(CONCAT(UCASE(LEFT(l.action, 1)), SUBSTRING(l.action, 2)), '_', ' ')
                END as actionTitle,
                l.description as actionDetails,
                COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.username, 'System') as performedByName,
                COALESCE(u.role, 'system') as performedByRole,
                DATE_FORMAT(l.created_at, '%Y-%m-%dT%H:%i:%sZ') as createdAt
                FROM activity_logs l
                LEFT JOIN users u ON u.user_id = l.user_id
                WHERE {$whereSql}
                ORDER BY l.created_at DESC, l.id DESC
                LIMIT :lim");

            foreach ($params as $k => $v) {
                $stmt->bindValue(':' . $k, $v);
            }
            $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
            $stmt->execute();
            $items = $stmt->fetchAll(PDO::FETCH_ASSOC);

            Response::json([
                'success' => true,
                'data' => $items ?: [],
            ]);
        } catch (\Throwable $e) {
            error_log('RecentActivity error: ' . $e->getMessage());
            Response::json([
                'success' => true,
                'data' => [],
            ]);
        }
    }

    public static function saasStats(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        [$user, $db] = SaasPermissionService::requireAny('saas_view_overview');
        require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
        SaaSSchemaHelper::ensureTables($db);

        // 1. Tenants Aggregate (ISPs using our SaaS)
        $stmt = $db->query("SELECT 
            COUNT(*) as total_tenants,
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_tenants,
            SUM(CASE WHEN status = 'trial' THEN 1 ELSE 0 END) as trial_tenants,
            SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_tenants,
            SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) as expired_tenants,
            SUM(CASE WHEN created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN 1 ELSE 0 END) as new_tenants_this_month
            FROM tenants");
        $tenantStats = $stmt->fetch() ?: [];

        // Check optional SaaS packages / invoices schema presence
        $hasSaasPackages = (bool)$db->query("SHOW TABLES LIKE 'saas_packages'")->fetchColumn();
        $hasSaasInvoices = (bool)$db->query("SHOW TABLES LIKE 'saas_invoices'")->fetchColumn();
        $hasPackageCol = (bool)$db->query("SHOW COLUMNS FROM tenants LIKE 'saas_package_id'")->fetchColumn();

        // 2. SaaS Packages & Subscriptions Aggregate
        $totalPackages = 0;
        $subscribedTenants = 0;
        $mrr = 0.0;

        if ($hasSaasPackages) {
            $totalPackages = (int)($db->query("SELECT COUNT(*) FROM saas_packages WHERE status = 'active'")->fetchColumn() ?: 0);
            if ($hasPackageCol) {
                $subRow = $db->query("SELECT 
                    COUNT(CASE WHEN t.saas_package_id IS NOT NULL THEN 1 END) as subscribed_tenants,
                    COALESCE(SUM(CASE WHEN t.status = 'active' AND p.id IS NOT NULL THEN (CASE WHEN p.billing_cycle = 'yearly' THEN p.price / 12 ELSE p.price END) ELSE 0 END), 0) as mrr
                    FROM tenants t
                    LEFT JOIN saas_packages p ON p.id = t.saas_package_id")->fetch(PDO::FETCH_ASSOC) ?: [];
                $subscribedTenants = (int)($subRow['subscribed_tenants'] ?? 0);
                $mrr = round((float)($subRow['mrr'] ?? 0), 2);
            }
        }

        // 3. SaaS Subscription Invoices Aggregate (Platform Revenue Sold to ISPs)
        $saasRevenueThisMonth = 0.0;
        $totalSaasCollected = 0.0;
        $paidInvoicesCount = 0;
        $totalSaasDue = 0.0;
        $dueInvoicesCount = 0;

        if ($hasSaasInvoices) {
            $invStats = $db->query("SELECT 
                COALESCE(SUM(CASE WHEN paid_at >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN paid_amount ELSE 0 END), 0) as saas_rev_month,
                COALESCE(SUM(paid_amount), 0) as total_saas_collected,
                SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) as paid_invoices_count,
                COALESCE(SUM(CASE WHEN status IN ('due', 'overdue') THEN balance_due ELSE 0 END), 0) as total_saas_due,
                SUM(CASE WHEN status IN ('due', 'overdue') THEN 1 ELSE 0 END) as due_invoices_count
                FROM saas_invoices")->fetch(PDO::FETCH_ASSOC) ?: [];
            $saasRevenueThisMonth = round((float)($invStats['saas_rev_month'] ?? 0), 2);
            $totalSaasCollected = round((float)($invStats['total_saas_collected'] ?? 0), 2);
            $paidInvoicesCount = (int)($invStats['paid_invoices_count'] ?? 0);
            $totalSaasDue = round((float)($invStats['total_saas_due'] ?? 0), 2);
            $dueInvoicesCount = (int)($invStats['due_invoices_count'] ?? 0);
        }

        // 4. Registered ISP Tenants Detailed List (single grouped join eliminates correlated per-row subqueries)
        $pkgSelect = ($hasSaasPackages && $hasPackageCol)
            ? "p.name as package_name, p.code as package_code, p.price as package_price, p.billing_cycle"
            : "NULL as package_name, NULL as package_code, 0 as package_price, NULL as billing_cycle";
        $pkgJoin = ($hasSaasPackages && $hasPackageCol)
            ? "LEFT JOIN saas_packages p ON p.id = t.saas_package_id"
            : "";
        $invSelect = $hasSaasInvoices
            ? "COALESCE(si.saas_paid, 0) as saas_paid,
               COALESCE(si.saas_due, 0) as saas_due,
               si.next_due_date"
            : "0 as saas_paid, 0 as saas_due, NULL as next_due_date";
        $invJoin = $hasSaasInvoices
            ? "LEFT JOIN (
                   SELECT tenant_id,
                          COALESCE(SUM(paid_amount), 0) as saas_paid,
                          COALESCE(SUM(CASE WHEN status IN ('due', 'overdue') THEN balance_due ELSE 0 END), 0) as saas_due,
                          MIN(CASE WHEN status IN ('due', 'overdue') THEN due_date ELSE NULL END) as next_due_date
                   FROM saas_invoices
                   GROUP BY tenant_id
               ) si ON si.tenant_id = t.tenant_id"
            : "";

        $stmt = $db->query("SELECT 
            t.tenant_id,
            t.tenant_code,
            t.tenant_name,
            t.status,
            t.country_code,
            t.business_email,
            t.business_phone,
            t.trial_ends_at,
            t.created_at,
            {$pkgSelect},
            {$invSelect}
            FROM tenants t
            {$pkgJoin}
            {$invJoin}
            ORDER BY t.tenant_id DESC");
        $tenantsList = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $now = new DateTime();
        $paidTenantsCount = 0;
        $dueTenantsCount = 0;
        $mappedTenants = [];

        foreach ($tenantsList as $t) {
            $tStatus = (string)($t['status'] ?? 'active');
            $trialEnds = !empty($t['trial_ends_at']) ? new DateTime($t['trial_ends_at']) : null;
            $isTrial = ($tStatus === 'trial') || ($trialEnds && $trialEnds > $now);
            $saasDue = round((float)($t['saas_due'] ?? 0), 2);
            $saasPaid = round((float)($t['saas_paid'] ?? 0), 2);

            if ($isTrial) {
                $billingStatus = 'trial';
            } elseif ($tStatus === 'suspended') {
                $billingStatus = 'suspended';
                if ($saasDue > 0) $dueTenantsCount++;
            } elseif ($tStatus === 'expired') {
                $billingStatus = 'expired';
                if ($saasDue > 0) $dueTenantsCount++;
            } elseif ($saasDue > 0) {
                $billingStatus = 'due';
                $dueTenantsCount++;
            } else {
                $billingStatus = 'paid';
                if ($tStatus === 'active') $paidTenantsCount++;
            }

            $mappedTenants[] = [
                'tenantId' => (string)$t['tenant_id'],
                'tenantCode' => $t['tenant_code'],
                'tenantName' => $t['tenant_name'],
                'status' => $tStatus,
                'billingStatus' => $billingStatus,
                'countryCode' => $t['country_code'] ?? 'BD',
                'businessEmail' => $t['business_email'],
                'businessPhone' => $t['business_phone'],
                'createdAt' => $t['created_at'],
                'trialEndsAt' => $t['trial_ends_at'],
                'packageName' => $t['package_name'] ?? null,
                'packageCode' => $t['package_code'] ?? null,
                'packagePrice' => round((float)($t['package_price'] ?? 0), 2),
                'billingCycle' => $t['billing_cycle'] ?? null,
                'saasPaid' => $saasPaid,
                'saasDue' => $saasDue,
                'nextDueDate' => $t['next_due_date'] ?? null,
            ];
        }

        // 5. Recent Platform & ISP Admin Login Activity (no customer/reseller noise)
        $stmt = $db->query("SELECT 
            ll.id as logId,
            CASE 
                WHEN LOWER(u.role) IN ('saas_admin', 'super_admin', 'superadmin') THEN 'Mugdho'
                ELSE COALESCE(
                    NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''),
                    NULLIF(TRIM(t.tenant_name), ''),
                    u.username,
                    'Admin'
                )
            END as displayName,
            CASE 
                WHEN LOWER(u.role) IN ('saas_admin', 'super_admin', 'superadmin') THEN 'Mugdho'
                ELSE COALESCE(
                    NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''),
                    NULLIF(TRIM(t.tenant_name), ''),
                    u.username,
                    'Admin'
                )
            END as username,
            t.tenant_name as tenantName,
            t.tenant_code as tenantCode,
            CASE WHEN LOWER(u.role) IN ('saas_admin', 'super_admin', 'superadmin') THEN 'Platform' ELSE u.email END as email,
            ll.ip,
            ll.browser,
            ll.os,
            ll.created_at as createdAt
            FROM login_logs ll
            LEFT JOIN users u ON u.user_id = ll.user_id
            LEFT JOIN tenants t ON t.tenant_id = u.tenant_id
            WHERE LOWER(u.role) IN ('saas_admin', 'saas_staff', 'super_admin', 'admin', 'isp_admin', 'tenant_admin')
            ORDER BY ll.id DESC LIMIT 8");
        $recentLogs = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // 6. Infrastructure Health & Comprehensive Diagnostics (Restricted to SaaS Admin)
        $diagnostics = HealthController::getDetailedDiagnostics();
        $health = [
            'phpVersion' => PHP_VERSION,
            'memoryUsage' => round(memory_get_usage(true) / 1024 / 1024, 2) . ' MB',
            'serverTime' => date('Y-m-d H:i:s'),
            'serverTimeIso' => date('c'),
            'serverTimezone' => date_default_timezone_get() . ' (UTC' . date('P') . ')',
            'apiPort' => 4000,
            'dbStatus' => (($diagnostics['checks']['database']['status'] ?? 'healthy') === 'healthy') ? 'connected' : 'error',
            'telemetryStatus' => 'active',
        ];

        Response::json([
            'success' => true,
            'overview' => [
                'totalTenants' => (int)($tenantStats['total_tenants'] ?? 0),
                'activeTenants' => (int)($tenantStats['active_tenants'] ?? 0),
                'trialTenants' => (int)($tenantStats['trial_tenants'] ?? 0),
                'suspendedTenants' => (int)($tenantStats['suspended_tenants'] ?? 0),
                'expiredTenants' => (int)($tenantStats['expired_tenants'] ?? 0),
                'newTenantsThisMonth' => (int)($tenantStats['new_tenants_this_month'] ?? 0),
                'totalPackages' => $totalPackages,
                'subscribedTenants' => $subscribedTenants,
                'paidTenantsCount' => $paidTenantsCount,
                'dueTenantsCount' => $dueTenantsCount,
                'mrr' => $mrr,
                'saasRevenueThisMonth' => $saasRevenueThisMonth,
                'totalSaasCollected' => $totalSaasCollected,
                'paidInvoicesCount' => $paidInvoicesCount,
                'totalSaasDue' => $totalSaasDue,
                'dueInvoicesCount' => $dueInvoicesCount,
            ],
            'tenants' => $mappedTenants,
            'recentLogs' => $recentLogs,
            'health' => $health,
            'telemetry' => $diagnostics
        ]);
    }
}
