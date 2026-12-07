<?php
/**
 * Mugdho ISP SaaS - Active Customer Quota Counter & Auto-Upgrade Engine
 *
 * Rules:
 *  1. Only Active Customers count toward tenant package customer limits:
 *     status = 'active', billing_status NOT IN ('Expired', 'Left'),
 *     and latest non-cancelled service expires_at is NULL or >= NOW().
 *  2. Never hard-block ISP operations on customer creation/import/activation.
 *  3. Whenever active customer count exceeds the tenant's current package limit,
 *     automatically upgrade to the next eligible package in the same billing cycle.
 *  4. Never auto-downgrade (downgrades are strictly SaaS-Admin manual actions).
 *  5. Never generate a mid-month invoice; new pricing applies from next billing cycle.
 *  6. Log upgrade event + notify both ISP Admin and SaaS Admin.
 */

class SaaSPackageAutoUpgradeService {
    private static bool $tableEnsured = false;

    /**
     * Reusable correlated SQL expression matching DashboardController active customer definition.
     */
    public static function activeCustomersSubquery(string $tenantColumnRef = 't.tenant_id'): string {
        return "(SELECT COUNT(DISTINCT c_act.customer_id)
            FROM customers c_act
            LEFT JOIN customer_services cs_act ON cs_act.customer_id = c_act.customer_id
                AND cs_act.customer_service_id = (
                    SELECT MAX(cs_sub.customer_service_id)
                    FROM customer_services cs_sub
                    WHERE cs_sub.customer_id = c_act.customer_id AND cs_sub.status != 'cancelled'
                )
            WHERE c_act.tenant_id = {$tenantColumnRef}
              AND c_act.status = 'active'
              AND COALESCE(c_act.billing_status, '') NOT IN ('Expired', 'Left')
              AND (cs_act.expires_at IS NULL OR cs_act.expires_at >= NOW()))";
    }

    public static function ensureTable(PDO $db): void {
        if (self::$tableEnsured) {
            return;
        }
        $db->exec("CREATE TABLE IF NOT EXISTS `saas_package_upgrade_logs` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `from_package_id` bigint(20) unsigned DEFAULT NULL,
            `from_package_name` varchar(150) NOT NULL,
            `from_max_customers` int(11) NOT NULL DEFAULT 0,
            `from_price` decimal(12,2) NOT NULL DEFAULT 0.00,
            `to_package_id` bigint(20) unsigned NOT NULL,
            `to_package_name` varchar(150) NOT NULL,
            `to_max_customers` int(11) NOT NULL DEFAULT 0,
            `to_price` decimal(12,2) NOT NULL DEFAULT 0.00,
            `active_customers_count` int(11) NOT NULL DEFAULT 0,
            `billing_cycle` varchar(20) NOT NULL DEFAULT 'monthly',
            `trigger_source` varchar(64) NOT NULL DEFAULT 'customer_activation',
            `triggered_by_user_id` bigint(20) unsigned DEFAULT NULL,
            `isp_notified_read` tinyint(1) NOT NULL DEFAULT 0,
            `saas_notified_read` tinyint(1) NOT NULL DEFAULT 0,
            `effective_note` varchar(255) NOT NULL DEFAULT 'New package price applies from your next billing cycle.',
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_saas_upg_tenant` (`tenant_id`, `created_at`),
            KEY `idx_saas_upg_isp_read` (`tenant_id`, `isp_notified_read`),
            KEY `idx_saas_upg_saas_read` (`saas_notified_read`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        self::$tableEnsured = true;
    }

    public static function countActiveCustomers(PDO $db, int $tenantId): int {
        $sql = "SELECT COUNT(DISTINCT c.customer_id)
            FROM customers c
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
                AND cs.customer_service_id = (
                    SELECT MAX(cs2.customer_service_id)
                    FROM customer_services cs2
                    WHERE cs2.customer_id = c.customer_id AND cs2.status != 'cancelled'
                )
            WHERE c.tenant_id = :tid
              AND c.status = 'active'
              AND COALESCE(c.billing_status, '') NOT IN ('Expired', 'Left')
              AND (cs.expires_at IS NULL OR cs.expires_at >= NOW())";
        $stmt = $db->prepare($sql);
        $stmt->execute(['tid' => $tenantId]);
        return (int)($stmt->fetchColumn() ?: 0);
    }

    /**
     * Evaluate tenant active customer count and auto-upgrade if limit is exceeded.
     * Safe to invoke after any customer create/import/activate/renew commit.
     */
    public static function evaluateAndAutoUpgrade(
        PDO $db,
        int $tenantId,
        ?int $actorUserId = null,
        string $triggerSource = 'customer_activation'
    ): ?array {
        if ($tenantId <= 0) {
            return null;
        }

        $lockAcquired = false;
        $lockName = "mugdho_saas_upg_{$tenantId}";

        try {
            $tStmt = $db->prepare("SELECT t.tenant_id, t.tenant_name, t.saas_package_id, tl.max_customers as limit_max_customers
                FROM tenants t
                LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
                WHERE t.tenant_id = :tid
                LIMIT 1");
            $tStmt->execute(['tid' => $tenantId]);
            $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);

            if (!$tenant || empty($tenant['saas_package_id'])) {
                return null;
            }

            $pkgStmt = $db->prepare("SELECT * FROM saas_packages WHERE id = :pid LIMIT 1");
            $pkgStmt->execute(['pid' => (int)$tenant['saas_package_id']]);
            $currentPkg = $pkgStmt->fetch(PDO::FETCH_ASSOC);
            if (!$currentPkg) {
                return null;
            }

            $currentLimit = (int)($tenant['limit_max_customers'] ?: $currentPkg['max_customers']);
            if ($currentLimit <= 0) {
                return null;
            }

            $activeCount = self::countActiveCustomers($db, $tenantId);
            if ($activeCount <= $currentLimit) {
                return null;
            }

            // Acquire short MySQL advisory lock to guarantee atomic single upgrade per threshold crossing
            $lStmt = $db->prepare("SELECT GET_LOCK(:lname, 3)");
            $lStmt->execute(['lname' => $lockName]);
            $lockAcquired = ((int)$lStmt->fetchColumn() === 1);

            // Re-read inside lock to avoid race condition from concurrent activations/imports
            $tStmt->execute(['tid' => $tenantId]);
            $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
            if (!$tenant || empty($tenant['saas_package_id'])) {
                return null;
            }
            $pkgStmt->execute(['pid' => (int)$tenant['saas_package_id']]);
            $currentPkg = $pkgStmt->fetch(PDO::FETCH_ASSOC);
            if (!$currentPkg) {
                return null;
            }
            $currentLimit = (int)($tenant['limit_max_customers'] ?: $currentPkg['max_customers']);
            $activeCount = self::countActiveCustomers($db, $tenantId);
            if ($currentLimit <= 0 || $activeCount <= $currentLimit) {
                return null;
            }

            $cycle = $currentPkg['billing_cycle'] ?: 'monthly';
            // 1. Prefer smallest active package in the same cycle that fits $activeCount
            $nextStmt = $db->prepare("SELECT * FROM saas_packages
                WHERE status = 'active'
                  AND billing_cycle = :cycle
                  AND id != :cur_id
                  AND max_customers > :cur_limit
                  AND max_customers >= :active_cnt
                ORDER BY max_customers ASC, price ASC, id ASC
                LIMIT 1");
            $nextStmt->execute([
                'cycle' => $cycle,
                'cur_id' => (int)$currentPkg['id'],
                'cur_limit' => $currentLimit,
                'active_cnt' => $activeCount,
            ]);
            $nextPkg = $nextStmt->fetch(PDO::FETCH_ASSOC);

            // 2. Fallback: if active count exceeds even the largest plan, move up to the highest available plan
            if (!$nextPkg) {
                $topStmt = $db->prepare("SELECT * FROM saas_packages
                    WHERE status = 'active'
                      AND billing_cycle = :cycle
                      AND id != :cur_id
                      AND max_customers > :cur_limit
                    ORDER BY max_customers DESC, price DESC, id DESC
                    LIMIT 1");
                $topStmt->execute([
                    'cycle' => $cycle,
                    'cur_id' => (int)$currentPkg['id'],
                    'cur_limit' => $currentLimit,
                ]);
                $nextPkg = $topStmt->fetch(PDO::FETCH_ASSOC);
            }

            if (!$nextPkg) {
                return null;
            }

            // Preserve any existing enabled feature flags so upgrades never disable capabilities
            $setStmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings
                WHERE tenant_id = :tid AND setting_key IN ('map_enabled', 'sms_enabled', 'customer_portal_enabled', 'reseller_enabled')");
            $setStmt->execute(['tid' => $tenantId]);
            $curFlags = $setStmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

            $mergedOverrides = [
                'mapEnabled'            => !empty($nextPkg['map_enabled']) || !empty($curFlags['map_enabled']),
                'smsEnabled'            => !empty($nextPkg['sms_enabled']) || !empty($curFlags['sms_enabled']),
                'customerPortalEnabled' => !empty($nextPkg['customer_portal_enabled']) || !empty($curFlags['customer_portal_enabled']),
                'resellerEnabled'       => !empty($nextPkg['reseller_enabled']) || !empty($curFlags['reseller_enabled']),
            ];

            require_once __DIR__ . '/../controllers/SaaSPackagesController.php';
            SaaSPackagesController::syncTenantPackageQuotas($db, $tenantId, $nextPkg, $mergedOverrides);

            self::ensureTable($db);
            $effectiveNote = 'Active customer limit exceeded; new package rate applies from next billing cycle.';

            $insStmt = $db->prepare("INSERT INTO saas_package_upgrade_logs
                (tenant_id, from_package_id, from_package_name, from_max_customers, from_price, to_package_id, to_package_name, to_max_customers, to_price, active_customers_count, billing_cycle, trigger_source, triggered_by_user_id, effective_note)
                VALUES
                (:tid, :fpid, :fname, :fmax, :fprice, :tpid, :tname, :tmax, :tprice, :acnt, :cycle, :src, :uid, :note)");
            $insStmt->execute([
                'tid' => $tenantId,
                'fpid' => (int)$currentPkg['id'],
                'fname' => (string)$currentPkg['name'],
                'fmax' => $currentLimit,
                'fprice' => (float)$currentPkg['price'],
                'tpid' => (int)$nextPkg['id'],
                'tname' => (string)$nextPkg['name'],
                'tmax' => (int)$nextPkg['max_customers'],
                'tprice' => (float)$nextPkg['price'],
                'acnt' => $activeCount,
                'cycle' => $cycle,
                'src' => $triggerSource,
                'uid' => $actorUserId,
                'note' => $effectiveNote,
            ]);
            $logId = (int)$db->lastInsertId();

            try {
                require_once __DIR__ . '/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $actorUserId,
                    'log_type' => 'plan_update',
                    'action' => 'saas_package_auto_upgrade',
                    'module' => 'saas',
                    'target_id' => (string)$tenantId,
                    'target_type' => 'tenant',
                    'description' => "Auto-upgraded {$tenant['tenant_name']} plan from {$currentPkg['name']} ({$currentLimit} active limit) to {$nextPkg['name']} ({$nextPkg['max_customers']} limit) at {$activeCount} active customers",
                    'metadata' => [
                        'upgrade_log_id' => $logId,
                        'from_package' => $currentPkg['name'],
                        'to_package' => $nextPkg['name'],
                        'from_max_customers' => $currentLimit,
                        'to_max_customers' => (int)$nextPkg['max_customers'],
                        'active_customers' => $activeCount,
                        'trigger_source' => $triggerSource,
                        'effective_note' => $effectiveNote,
                    ],
                ]);
            } catch (\Throwable $actErr) {}

            return [
                'upgraded' => true,
                'logId' => $logId,
                'tenantId' => (string)$tenantId,
                'fromPackageName' => (string)$currentPkg['name'],
                'fromMaxCustomers' => $currentLimit,
                'fromPrice' => (float)$currentPkg['price'],
                'toPackageName' => (string)$nextPkg['name'],
                'toMaxCustomers' => (int)$nextPkg['max_customers'],
                'toPrice' => (float)$nextPkg['price'],
                'activeCustomers' => $activeCount,
                'effectiveNote' => $effectiveNote,
            ];
        } catch (\Throwable $e) {
            error_log("SaaSPackageAutoUpgradeService error for tenant #{$tenantId}: " . $e->getMessage());
            return null;
        } finally {
            if ($lockAcquired) {
                try {
                    $db->prepare("SELECT RELEASE_LOCK(:lname)")->execute(['lname' => $lockName]);
                } catch (\Throwable $ignored) {}
            }
        }
    }

    public static function getRecentUpgradeLogs(PDO $db, ?int $tenantId = null, int $limit = 15, bool $onlyUnreadForRole = false, bool $isSaasAdmin = false): array {
        self::ensureTable($db);
        $where = [];
        $params = [];
        if ($tenantId !== null) {
            $where[] = "l.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }
        if ($onlyUnreadForRole) {
            $where[] = $isSaasAdmin ? "l.saas_notified_read = 0" : "l.isp_notified_read = 0";
        }
        $whereSql = !empty($where) ? ('WHERE ' . implode(' AND ', $where)) : '';
        $limit = max(1, min(100, $limit));

        $sql = "SELECT l.*, t.tenant_name, t.tenant_code
            FROM saas_package_upgrade_logs l
            LEFT JOIN tenants t ON t.tenant_id = l.tenant_id
            {$whereSql}
            ORDER BY l.id DESC
            LIMIT {$limit}";
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        return array_map(static function (array $r): array {
            return [
                'id' => (int)$r['id'],
                'tenantId' => (string)$r['tenant_id'],
                'tenantName' => $r['tenant_name'] ?? ('Tenant #' . $r['tenant_id']),
                'tenantCode' => $r['tenant_code'] ?? '',
                'fromPackageName' => $r['from_package_name'],
                'fromMaxCustomers' => (int)$r['from_max_customers'],
                'fromPrice' => (float)$r['from_price'],
                'toPackageName' => $r['to_package_name'],
                'toMaxCustomers' => (int)$r['to_max_customers'],
                'toPrice' => (float)$r['to_price'],
                'activeCustomersCount' => (int)$r['active_customers_count'],
                'billingCycle' => $r['billing_cycle'],
                'triggerSource' => $r['trigger_source'],
                'ispNotifiedRead' => (bool)$r['isp_notified_read'],
                'saasNotifiedRead' => (bool)$r['saas_notified_read'],
                'effectiveNote' => $r['effective_note'],
                'createdAt' => $r['created_at'],
            ];
        }, $rows);
    }

    public static function markNotificationRead(PDO $db, int $logId, ?int $tenantId, bool $isSaasAdmin): void {
        self::ensureTable($db);
        $col = $isSaasAdmin ? 'saas_notified_read' : 'isp_notified_read';
        if ($isSaasAdmin || $tenantId === null) {
            $stmt = $db->prepare("UPDATE saas_package_upgrade_logs SET {$col} = 1 WHERE id = :id");
            $stmt->execute(['id' => $logId]);
        } else {
            $stmt = $db->prepare("UPDATE saas_package_upgrade_logs SET {$col} = 1 WHERE id = :id AND tenant_id = :tid");
            $stmt->execute(['id' => $logId, 'tid' => $tenantId]);
        }
    }
}
