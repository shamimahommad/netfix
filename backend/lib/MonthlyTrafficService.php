<?php
/**
 * Mugdho ISP SaaS - Monthly Cumulative Bandwidth Rollup & High-Traffic Monitoring Service
 *
 * Accumulates accurate monthly Download / Upload bytes per customer across PPPoE reconnects
 * and router reboots by tracking monotonic counter deltas in `customer_monthly_traffic`.
 */

require_once __DIR__ . '/HierarchySecurityService.php';

class MonthlyTrafficService {
    private static bool $schemaEnsured = false;

    public const HEAVY_THRESHOLD_BYTES = 268435456000;   // 250 GiB
    public const EXTREME_THRESHOLD_BYTES = 536870912000; // 500 GiB

    public static function ensureTable(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }
        $markerFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_monthly_traffic_v1.ok';
        if (@file_exists($markerFile)) {
            self::$schemaEnsured = true;
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `customer_monthly_traffic` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `customer_id` bigint(20) unsigned NOT NULL,
            `network_account_id` bigint(20) unsigned DEFAULT NULL,
            `usage_month` char(7) NOT NULL,
            `download_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
            `upload_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
            `total_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
            `last_seen_download` bigint(20) unsigned NOT NULL DEFAULT 0,
            `last_seen_upload` bigint(20) unsigned NOT NULL DEFAULT 0,
            `session_count` int(10) unsigned NOT NULL DEFAULT 1,
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`id`),
            UNIQUE KEY `uq_cmt_tenant_cust_month` (`tenant_id`, `customer_id`, `usage_month`),
            KEY `idx_cmt_month_total` (`tenant_id`, `usage_month`, `total_bytes`),
            KEY `idx_cmt_month_dl` (`tenant_id`, `usage_month`, `download_bytes`),
            KEY `idx_cmt_month_ul` (`tenant_id`, `usage_month`, `upload_bytes`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        self::$schemaEnsured = true;
        @file_put_contents($markerFile, (string)time());
    }

    public static function normalizeMonth(?string $raw): string {
        $m = trim((string)$raw);
        if (preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $m)) {
            return $m;
        }
        return date('Y-m');
    }

    /**
     * Record a batch of live/disconnect byte counters into the monthly rollup table.
     * Each item: ['tenant_id' => int, 'customer_id' => int, 'network_account_id' => ?int, 'download_bytes' => int|float, 'upload_bytes' => int|float]
     */
    public static function recordSamples(PDO $db, array $samples, ?string $usageMonth = null): void {
        if (empty($samples)) {
            return;
        }

        self::ensureTable($db);
        $ym = self::normalizeMonth($usageMonth);

        // Deduplicate per (tenant_id, customer_id) within the batch keeping the max counters
        $deduped = [];
        foreach ($samples as $s) {
            $tid = (int)($s['tenant_id'] ?? 0);
            $cid = (int)($s['customer_id'] ?? 0);
            if ($tid <= 0 || $cid <= 0) {
                continue;
            }
            $dl = max(0, (int)round((float)($s['download_bytes'] ?? 0)));
            $ul = max(0, (int)round((float)($s['upload_bytes'] ?? 0)));
            if ($dl === 0 && $ul === 0) {
                continue;
            }
            $nid = !empty($s['network_account_id']) ? (int)$s['network_account_id'] : null;
            $key = "{$tid}:{$cid}";
            if (!isset($deduped[$key])) {
                $deduped[$key] = [$tid, $cid, $nid, $dl, $ul];
            } else {
                $deduped[$key][3] = max($deduped[$key][3], $dl);
                $deduped[$key][4] = max($deduped[$key][4], $ul);
            }
        }

        if (empty($deduped)) {
            return;
        }

        try {
            foreach (array_chunk(array_values($deduped), 250) as $chunk) {
                $placeholders = [];
                $bindings = [];
                foreach ($chunk as $row) {
                    $placeholders[] = '(?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW())';
                    $tot = $row[3] + $row[4];
                    array_push($bindings, $row[0], $row[1], $row[2], $ym, $row[3], $row[4], $tot, $row[3], $row[4]);
                }

                // Note: evaluate download_bytes / upload_bytes / session_count BEFORE updating last_seen_*
                $sql = "INSERT INTO customer_monthly_traffic
                    (tenant_id, customer_id, network_account_id, usage_month, download_bytes, upload_bytes, total_bytes, last_seen_download, last_seen_upload, session_count, updated_at)
                    VALUES " . implode(', ', $placeholders) . "
                    ON DUPLICATE KEY UPDATE
                        network_account_id = COALESCE(VALUES(network_account_id), network_account_id),
                        download_bytes = download_bytes + IF(VALUES(download_bytes) >= last_seen_download, VALUES(download_bytes) - last_seen_download, VALUES(download_bytes)),
                        upload_bytes = upload_bytes + IF(VALUES(upload_bytes) >= last_seen_upload, VALUES(upload_bytes) - last_seen_upload, VALUES(upload_bytes)),
                        total_bytes = download_bytes + upload_bytes,
                        session_count = session_count + IF(VALUES(download_bytes) < last_seen_download OR VALUES(upload_bytes) < last_seen_upload, 1, 0),
                        last_seen_download = VALUES(download_bytes),
                        last_seen_upload = VALUES(upload_bytes),
                        updated_at = NOW()";
                $db->prepare($sql)->execute($bindings);
            }
        } catch (\Throwable $e) {
            error_log('MonthlyTrafficService::recordSamples warning: ' . $e->getMessage());
        }
    }

    /**
     * Reset last_seen session counters when a session terminates so the next reconnect
     * accumulates 100% of its new bytes cleanly.
     */
    public static function resetLastSeenForDisconnected(PDO $db, array $items, ?string $usageMonth = null): void {
        if (empty($items)) {
            return;
        }
        self::ensureTable($db);
        $ym = self::normalizeMonth($usageMonth);

        try {
            $stmt = $db->prepare("UPDATE customer_monthly_traffic
                SET last_seen_download = 0, last_seen_upload = 0
                WHERE tenant_id = :tid AND customer_id = :cid AND usage_month = :ym");
            foreach ($items as $it) {
                $tid = (int)($it['tenant_id'] ?? 0);
                $cid = (int)($it['customer_id'] ?? 0);
                if ($tid > 0 && $cid > 0) {
                    $stmt->execute(['tid' => $tid, 'cid' => $cid, 'ym' => $ym]);
                }
            }
        } catch (\Throwable $e) {
            error_log('MonthlyTrafficService::resetLastSeenForDisconnected warning: ' . $e->getMessage());
        }
    }

    /**
     * Record final disconnect bytes and reset last_seen counters by (tenant_id, router_id, username)
     * for real-time UDP syslog disconnect events.
     */
    public static function recordDisconnectByUsername(
        PDO $db,
        int $tenantId,
        int $routerId,
        string $username,
        float $dlBytes,
        float $ulBytes
    ): void {
        $uname = trim($username);
        if ($tenantId <= 0 || $uname === '') {
            return;
        }
        try {
            $st = $db->prepare('SELECT network_account_id, customer_id FROM customer_network_accounts WHERE tenant_id = :tid AND network_device_id = :rid AND username = :u LIMIT 1');
            $st->execute(['tid' => $tenantId, 'rid' => $routerId, 'u' => $uname]);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            if (!$row) {
                return;
            }
            $cid = (int)$row['customer_id'];
            if ($dlBytes > 0 || $ulBytes > 0) {
                self::recordSamples($db, [[
                    'tenant_id' => $tenantId,
                    'customer_id' => $cid,
                    'network_account_id' => (int)$row['network_account_id'],
                    'download_bytes' => $dlBytes,
                    'upload_bytes' => $ulBytes,
                ]]);
            }
            self::resetLastSeenForDisconnected($db, [[
                'tenant_id' => $tenantId,
                'customer_id' => $cid,
            ]]);
        } catch (\Throwable $e) {
            error_log('MonthlyTrafficService::recordDisconnectByUsername warning: ' . $e->getMessage());
        }
    }

    /**
     * Seed baseline rows for the current month from existing `customer_network_accounts`
     * counters if the tenant does not yet have monthly rollup entries.
     */
    public static function seedCurrentMonthFromAccounts(PDO $db, ?int $tenantId = null): void {
        self::ensureTable($db);
        $ym = date('Y-m');

        try {
            $where = ['(na.download_bytes > 0 OR na.upload_bytes > 0)'];
            $params = ['ym' => $ym];
            if ($tenantId !== null && $tenantId > 0) {
                $where[] = 'na.tenant_id = :tid';
                $params['tid'] = $tenantId;
            }
            $sql = "INSERT IGNORE INTO customer_monthly_traffic
                (tenant_id, customer_id, network_account_id, usage_month, download_bytes, upload_bytes, total_bytes, last_seen_download, last_seen_upload, session_count, updated_at)
                SELECT
                    na.tenant_id,
                    na.customer_id,
                    na.network_account_id,
                    :ym,
                    GREATEST(0, COALESCE(na.download_bytes, 0)),
                    GREATEST(0, COALESCE(na.upload_bytes, 0)),
                    GREATEST(0, COALESCE(na.download_bytes, 0)) + GREATEST(0, COALESCE(na.upload_bytes, 0)),
                    CASE WHEN na.is_online = 1 THEN GREATEST(0, COALESCE(na.download_bytes, 0)) ELSE 0 END,
                    CASE WHEN na.is_online = 1 THEN GREATEST(0, COALESCE(na.upload_bytes, 0)) ELSE 0 END,
                    1,
                    NOW()
                FROM customer_network_accounts na
                JOIN customers c ON c.customer_id = na.customer_id
                WHERE " . implode(' AND ', $where);
            $db->prepare($sql)->execute($params);
        } catch (\Throwable $e) {
            error_log('MonthlyTrafficService::seedCurrentMonthFromAccounts warning: ' . $e->getMessage());
        }
    }

    /**
     * Build ranked monthly high-traffic report strictly scoped to caller's downward hierarchy.
     */
    public static function getHighTrafficReport(PDO $db, array $callerUser, ?int $tenantId, array $filters = []): array {
        self::ensureTable($db);

        $callerId = (int)($callerUser['user_id'] ?? 0);
        $callerRole = strtolower(trim((string)($callerUser['role'] ?? ($callerUser['role_code'] ?? 'isp_admin'))));
        $isLevel0 = HierarchySecurityService::getHierarchyLevel($callerRole) === 0 || $callerRole === 'saas_admin';

        $currentMonth = date('Y-m');
        $month = self::normalizeMonth($filters['month'] ?? $currentMonth);
        $prevMonth = date('Y-m', strtotime($month . '-01 -1 month'));

        if ($month === $currentMonth) {
            self::seedCurrentMonthFromAccounts($db, $tenantId);
        }

        $minGb = max(0, (float)($filters['minGb'] ?? 0));
        $minBytes = (int)round($minGb * 1073741824);
        $sortKey = strtolower(trim((string)($filters['sort'] ?? 'total')));
        $limit = max(10, min(250, (int)($filters['limit'] ?? 50)));
        $search = trim((string)($filters['search'] ?? ''));
        $serverId = trim((string)($filters['serverId'] ?? 'all'));

        $orderCol = match ($sortKey) {
            'download' => 'COALESCE(cmt.download_bytes, 0)',
            'upload' => 'COALESCE(cmt.upload_bytes, 0)',
            default => 'COALESCE(cmt.total_bytes, 0)',
        };

        $where = ["c.status NOT IN ('cancelled', 'terminated')"];
        $params = ['ym' => $month, 'prevYm' => $prevMonth];

        $scope = HierarchySecurityService::getDownwardScopeClause($callerId, $tenantId, 'c', 'u');
        if (!empty($scope['whereSql'])) {
            $where[] = $scope['whereSql'];
            $params = array_merge($params, $scope['params']);
        } elseif ($tenantId !== null && $tenantId > 0) {
            $where[] = 'c.tenant_id = :tid';
            $params['tid'] = $tenantId;
        }

        if ($isLevel0 && $serverId !== '' && $serverId !== 'all' && ctype_digit($serverId)) {
            $where[] = 'COALESCE(na.network_device_id, cs.network_device_id) = :sid';
            $params['sid'] = (int)$serverId;
        }

        if ($minBytes > 0) {
            $where[] = 'COALESCE(cmt.total_bytes, 0) >= :minBytes';
            $params['minBytes'] = $minBytes;
        } else {
            // Only show customers with recorded monthly usage > 0
            $where[] = 'COALESCE(cmt.total_bytes, 0) > 0';
        }

        if ($search !== '') {
            $s = '%' . $search . '%';
            $where[] = '(c.full_name LIKE :s1 OR c.customer_code LIKE :s2 OR c.phone LIKE :s3 OR na.username LIKE :s4 OR sa.name LIKE :s5)';
            $params['s1'] = $s;
            $params['s2'] = $s;
            $params['s3'] = $s;
            $params['s4'] = $s;
            $params['s5'] = $s;
        }

        $whereSql = implode(' AND ', $where);

        $fromSql = "FROM customers c
            LEFT JOIN tenants t ON t.tenant_id = c.tenant_id
            LEFT JOIN users u ON u.user_id = c.owner_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN service_areas sa ON sa.service_area_id = CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')), '') AS UNSIGNED)
            LEFT JOIN customer_monthly_traffic cmt ON cmt.customer_id = c.customer_id AND cmt.tenant_id = c.tenant_id AND cmt.usage_month = :ym
            LEFT JOIN customer_monthly_traffic prev_cmt ON prev_cmt.customer_id = c.customer_id AND prev_cmt.tenant_id = c.tenant_id AND prev_cmt.usage_month = :prevYm";

        // Summary KPI query across full scoped dataset for this month (prevYm not needed for sumRow)
        $sumStmt = $db->prepare("SELECT
            COUNT(DISTINCT c.customer_id) AS total_users,
            COALESCE(SUM(COALESCE(cmt.download_bytes, 0)), 0) AS sum_dl,
            COALESCE(SUM(COALESCE(cmt.upload_bytes, 0)), 0) AS sum_ul,
            COALESCE(SUM(COALESCE(cmt.total_bytes, 0)), 0) AS sum_total,
            SUM(CASE WHEN COALESCE(cmt.total_bytes, 0) >= " . self::HEAVY_THRESHOLD_BYTES . " THEN 1 ELSE 0 END) AS heavy_count
            {$fromSql}
            WHERE {$whereSql}");
        $sumStmt->execute($params);
        $sumRow = $sumStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $totalUsers = (int)($sumRow['total_users'] ?? 0);
        $sumDl = (float)($sumRow['sum_dl'] ?? 0);
        $sumUl = (float)($sumRow['sum_ul'] ?? 0);
        $sumTot = (float)($sumRow['sum_total'] ?? 0);

        // Ranked list query
        $listSql = "SELECT
            c.customer_id,
            c.customer_code,
            c.full_name,
            c.phone,
            c.status AS customer_status,
            na.username,
            na.is_online,
            na.current_ip,
            COALESCE(ap.profile_name, '—') AS package_name,
            COALESCE(ap.price, 0) AS package_price,
            COALESCE(sa.name, JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area_name')), '—') AS area_name,
            t.tenant_name,
            COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.username, '') AS owner_full_name,
            COALESCE(u.role, c.owner_role, 'isp_admin') AS owner_role,
            COALESCE(cmt.download_bytes, 0) AS month_dl_bytes,
            COALESCE(cmt.upload_bytes, 0) AS month_ul_bytes,
            COALESCE(cmt.total_bytes, 0) AS month_total_bytes,
            COALESCE(prev_cmt.total_bytes, 0) AS prev_month_total_bytes,
            COALESCE(cmt.session_count, 0) AS session_count,
            cmt.updated_at AS last_traffic_at
            {$fromSql}
            WHERE {$whereSql}
            ORDER BY {$orderCol} DESC, c.customer_id DESC
            LIMIT :lim";
        $listStmt = $db->prepare($listSql);
        foreach ($params as $k => $v) {
            $listStmt->bindValue(':' . $k, $v);
        }
        $listStmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $listStmt->execute();
        $rows = $listStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $items = [];
        $rank = 1;
        $resellerRoles = ['reseller', 'sub_reseller', 'dealer', 'agent'];
        foreach ($rows as $r) {
            $dl = (float)$r['month_dl_bytes'];
            $ul = (float)$r['month_ul_bytes'];
            $tot = (float)$r['month_total_bytes'];
            $prevTot = (float)($r['prev_month_total_bytes'] ?? 0);
            $growthPercent = $prevTot > 0 ? round((($tot - $prevTot) / $prevTot) * 100, 1) : null;

            $severity = 'normal';
            if ($tot >= self::EXTREME_THRESHOLD_BYTES) {
                $severity = 'extreme';
            } elseif ($tot >= self::HEAVY_THRESHOLD_BYTES) {
                $severity = 'heavy';
            }

            $ownerRoleLower = strtolower(trim((string)($r['owner_role'] ?? 'isp_admin')));
            $tenantCompanyName = trim((string)($r['tenant_name'] ?? ''));
            $ownerName = in_array($ownerRoleLower, $resellerRoles, true)
                ? (trim((string)($r['owner_full_name'] ?? '')) ?: ucfirst(str_replace('_', ' ', $ownerRoleLower)))
                : ($tenantCompanyName ?: (trim((string)($r['owner_full_name'] ?? '')) ?: 'Admin'));

            $items[] = [
                'rank' => $rank++,
                'customerId' => (string)$r['customer_id'],
                'customerCode' => (string)($r['customer_code'] ?? $r['customer_id']),
                'fullName' => (string)($r['full_name'] ?? 'Customer'),
                'username' => (string)($r['username'] ?? ''),
                'phone' => $r['phone'] ?? null,
                'ownerName' => $ownerName,
                'packageName' => (string)($r['package_name'] ?? '—'),
                'packagePrice' => (float)($r['package_price'] ?? 0),
                'areaName' => (string)(($r['area_name'] && $r['area_name'] !== 'null') ? $r['area_name'] : '—'),
                'isOnline' => (bool)$r['is_online'],
                'isSuspended' => (($r['customer_status'] ?? '') === 'suspended'),
                'currentIp' => $r['current_ip'] ?? null,
                'downloadBytes' => $dl,
                'uploadBytes' => $ul,
                'totalBytes' => $tot,
                'downloadGb' => round($dl / 1073741824, 2),
                'uploadGb' => round($ul / 1073741824, 2),
                'totalGb' => round($tot / 1073741824, 2),
                'prevMonthBytes' => $prevTot,
                'prevMonthGb' => round($prevTot / 1073741824, 2),
                'growthPercent' => $growthPercent,
                'sessionCount' => (int)($r['session_count'] ?? 0),
                'severity' => $severity,
                'lastUpdatedAt' => $r['last_traffic_at'] ?? null,
            ];
        }

        // Available months dropdown
        $months = [$currentMonth];
        try {
            $mSql = 'SELECT DISTINCT usage_month FROM customer_monthly_traffic';
            $mParams = [];
            if ($tenantId !== null && $tenantId > 0) {
                $mSql .= ' WHERE tenant_id = :tid';
                $mParams['tid'] = $tenantId;
            }
            $mSql .= ' ORDER BY usage_month DESC LIMIT 12';
            $mSt = $db->prepare($mSql);
            $mSt->execute($mParams);
            foreach ($mSt->fetchAll(PDO::FETCH_COLUMN) as $mVal) {
                if ($mVal && !in_array($mVal, $months, true)) {
                    $months[] = $mVal;
                }
            }
            rsort($months);
        } catch (\Throwable $ignored) {}

        // Routers list (only for admin/level 0 filter)
        $routers = [];
        if ($isLevel0 && $tenantId !== null && $tenantId > 0) {
            try {
                $rSt = $db->prepare("SELECT network_device_id AS id, device_name AS name FROM network_devices WHERE tenant_id = :tid AND (device_type = 'router' OR vendor = 'mikrotik') AND device_type != 'olt' AND status != 'decommissioned' ORDER BY device_name ASC");
                $rSt->execute(['tid' => $tenantId]);
                $routers = $rSt->fetchAll(PDO::FETCH_ASSOC) ?: [];
            } catch (\Throwable $ignored) {}
        }

        return [
            'month' => $month,
            'monthLabel' => date('F Y', strtotime($month . '-01')),
            'prevMonthLabel' => date('M Y', strtotime($prevMonth . '-01')),
            'availableMonths' => $months,
            'canFilterRouter' => $isLevel0,
            'routers' => $routers,
            'summary' => [
                'totalUsers' => $totalUsers,
                'totalDownloadBytes' => $sumDl,
                'totalUploadBytes' => $sumUl,
                'totalBytes' => $sumTot,
                'totalDownloadGb' => round($sumDl / 1073741824, 2),
                'totalUploadGb' => round($sumUl / 1073741824, 2),
                'totalGb' => round($sumTot / 1073741824, 2),
                'heavyCount' => (int)($sumRow['heavy_count'] ?? 0),
                'avgBytes' => $totalUsers > 0 ? round($sumTot / $totalUsers) : 0,
                'avgGb' => $totalUsers > 0 ? round(($sumTot / $totalUsers) / 1073741824, 2) : 0,
                'topUser' => $items[0] ?? null,
            ],
            'items' => $items,
        ];
    }
}
