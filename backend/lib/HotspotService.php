<?php
/**
 * Mugdho ISP SaaS - Complete Hotspot Voucher, MikroTik Sync & Captive Portal Service
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/MikrotikSyncService.php';
require_once __DIR__ . '/WalletLedgerService.php';
require_once __DIR__ . '/HierarchySecurityService.php';
require_once __DIR__ . '/ActivityLogger.php';

class HotspotService {
    private static bool $schemaEnsured = false;

    public static function ensureSchema(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }
        $marker = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_hotspot_schema_v3.ok';
        if (@file_exists($marker)) {
            self::$schemaEnsured = true;
            return;
        }

        try {
            $chkCol = $db->query("SHOW COLUMNS FROM `access_profiles` LIKE 'shared_users'")->fetch();
            if (!$chkCol) {
                $db->exec("ALTER TABLE `access_profiles` ADD COLUMN `shared_users` INT UNSIGNED NOT NULL DEFAULT 1 AFTER `data_volume_gb`");
            }
        } catch (\Throwable $ignore) {}

        try {
            Database::ensureColumn($db, 'network_devices', 'hotspot_configured', 'TINYINT(1) NOT NULL DEFAULT 0');
        } catch (\Throwable $ignore) {}

        $db->exec("CREATE TABLE IF NOT EXISTS `hotspot_vouchers` (
            `id` VARCHAR(40) NOT NULL,
            `tenant_id` BIGINT UNSIGNED NOT NULL,
            `network_device_id` BIGINT UNSIGNED DEFAULT NULL,
            `access_profile_id` BIGINT UNSIGNED DEFAULT NULL,
            `created_by_user_id` BIGINT UNSIGNED DEFAULT NULL,
            `created_by_role` VARCHAR(32) NOT NULL DEFAULT 'isp_admin',
            `batch_code` VARCHAR(64) NOT NULL,
            `voucher_code` VARCHAR(100) NOT NULL,
            `pin` VARCHAR(100) DEFAULT NULL,
            `mikrotik_profile` VARCHAR(150) DEFAULT NULL,
            `price` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
            `validity_days` INT UNSIGNED NOT NULL DEFAULT 0,
            `validity_hours` INT UNSIGNED NOT NULL DEFAULT 0,
            `data_limit_mb` INT UNSIGNED NOT NULL DEFAULT 0,
            `status` ENUM('UNUSED','ACTIVE','EXPIRED','DISABLED') NOT NULL DEFAULT 'UNUSED',
            `first_login_at` DATETIME DEFAULT NULL,
            `expires_at` DATETIME DEFAULT NULL,
            `customer_phone` VARCHAR(32) DEFAULT NULL,
            `mac_address` VARCHAR(32) DEFAULT NULL,
            `current_ip` VARCHAR(45) DEFAULT NULL,
            `download_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
            `upload_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
            `uptime_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
            `payment_method` VARCHAR(40) DEFAULT NULL,
            `payment_ref` VARCHAR(100) DEFAULT NULL,
            `mikrotik_user_id` VARCHAR(64) DEFAULT NULL,
            `notes` VARCHAR(255) DEFAULT NULL,
            `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (`id`),
            UNIQUE KEY `uk_hs_tenant_router_code` (`tenant_id`, `network_device_id`, `voucher_code`),
            KEY `idx_hs_tenant_status` (`tenant_id`, `status`, `created_at`),
            KEY `idx_hs_batch` (`tenant_id`, `batch_code`),
            KEY `idx_hs_phone` (`tenant_id`, `customer_phone`),
            KEY `idx_hs_status_exp` (`status`, `expires_at`),
            KEY `idx_hs_creator` (`tenant_id`, `created_by_user_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `hotspot_portal_orders` (
            `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            `tenant_id` BIGINT UNSIGNED NOT NULL,
            `network_device_id` BIGINT UNSIGNED NOT NULL,
            `access_profile_id` BIGINT UNSIGNED NOT NULL,
            `order_ref` VARCHAR(40) NOT NULL,
            `customer_phone` VARCHAR(32) NOT NULL,
            `mac_address` VARCHAR(32) DEFAULT NULL,
            `amount` DECIMAL(10,2) NOT NULL,
            `payment_method` VARCHAR(40) DEFAULT NULL,
            `payment_ref` VARCHAR(100) DEFAULT NULL,
            `voucher_id` VARCHAR(40) DEFAULT NULL,
            `voucher_code` VARCHAR(100) DEFAULT NULL,
            `status` ENUM('pending','paid','failed','expired') NOT NULL DEFAULT 'pending',
            `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            `paid_at` DATETIME DEFAULT NULL,
            `expires_at` DATETIME DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `uk_hs_order_ref` (`order_ref`),
            KEY `idx_hs_order_lookup` (`tenant_id`, `status`, `customer_phone`),
            KEY `idx_hs_order_created` (`created_at`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        // Ensure hotspot RBAC permissions exist
        $perms = [
            ['hotspot_manage', 'Manage Hotspot & Monitor', 'hotspot', 'View hotspot dashboard, online/offline users, and disconnect sessions'],
            ['hotspot_generate_card', 'Generate Hotspot Cards', 'hotspot', 'Generate voucher card batches using wallet balance or quota'],
            ['hotspot_print', 'Print Hotspot Cards', 'hotspot', 'Access Card Print sheet & Thermal receipt views'],
        ];
        try {
            $pStmt = $db->prepare("INSERT IGNORE INTO permissions (permission_code, name, category, description) VALUES (:c, :n, :cat, :d)");
            foreach ($perms as [$c, $n, $cat, $d]) {
                $pStmt->execute(['c' => $c, 'n' => $n, 'cat' => $cat, 'd' => $d]);
            }
        } catch (\Throwable $ignore) {}

        self::$schemaEnsured = true;
        @file_put_contents($marker, (string)time());
    }

    public static function normalizePhone(?string $phone): string {
        $digits = preg_replace('/\D+/', '', (string)$phone);
        if (strlen($digits) >= 11 && str_starts_with(substr($digits, -11), '01')) {
            return substr($digits, -11);
        }
        if (strlen($digits) === 10 && str_starts_with($digits, '1')) {
            return '0' . $digits;
        }
        return $digits;
    }

    public static function formatLimitUptime(int $days, int $hours): ?string {
        $totalSeconds = ($days * 86400) + ($hours * 3600);
        if ($totalSeconds <= 0) {
            return null;
        }
        $d = intdiv($totalSeconds, 86400);
        $h = intdiv($totalSeconds % 86400, 3600);
        $parts = [];
        if ($d > 0) $parts[] = "{$d}d";
        if ($h > 0) $parts[] = "{$h}h";
        return implode('', $parts) ?: null;
    }

    public static function formatLimitBytes(int $dataLimitMb): ?string {
        if ($dataLimitMb <= 0) {
            return null;
        }
        return (string)((int)$dataLimitMb * 1048576);
    }

    public static function parseValidityToExpiresAt(int $days, int $hours, ?string $fromDateTime = null): ?string {
        $totalSeconds = ($days * 86400) + ($hours * 3600);
        if ($totalSeconds <= 0) {
            return null;
        }
        $base = $fromDateTime ? strtotime($fromDateTime) : time();
        if ($base === false) {
            $base = time();
        }
        return date('Y-m-d H:i:s', $base + $totalSeconds);
    }

    /**
     * Extract RouterOS API/REST error string when a command traps or fails.
     */
    private static function getRouterCmdError(object $api, $res): string {
        if (is_array($res)) {
            if (!empty($res['!trap'][0]['message'])) {
                return (string)$res['!trap'][0]['message'];
            }
            if (!empty($res['!fatal'][0]['message'])) {
                return (string)$res['!fatal'][0]['message'];
            }
            if (isset($res['error'])) {
                return (string)($res['detail'] ?? $res['message'] ?? $res['error']);
            }
        }
        $lastErr = trim((string)($api->lastError ?? ''));
        if ($lastErr !== '') return $lastErr;
        $errStr = trim((string)($api->error_str ?? ''));
        if ($errStr !== '') return $errStr;
        return '';
    }

    /**
     * Resolve, create, or update a MikroTik /ip/hotspot/user/profile entry (ROS v6 & v7 latest compatible).
     */
    public static function ensureHotspotProfileOnRouter(object $api, array $pkg, bool $forceUpdate = false): string {
        $profName = trim((string)($pkg['mikrotik_profile_name'] ?? $pkg['profile_name'] ?? 'default'));
        if ($profName === '') {
            $profName = 'default';
        }
        if (strtolower($profName) === 'default') {
            return 'default';
        }

        $dlKbps = max(512, (int)($pkg['download_speed_kbps'] ?? 5120));
        $ulKbps = max(512, (int)($pkg['upload_speed_kbps'] ?? $dlKbps));
        $fmtRate = static fn(int $kbps): string => ($kbps >= 1024 && ($kbps % 1024) === 0)
            ? ((int)($kbps / 1024) . 'M')
            : ($kbps . 'k');
        $rateLimit = $fmtRate($ulKbps) . '/' . $fmtRate($dlKbps);
        $sharedUsers = (string)max(1, (int)($pkg['shared_users'] ?? 1));

        $existingId = null;
        $matchedName = null;
        $all = $api->comm('/ip/hotspot/user/profile/print');
        if (is_array($all)) {
            foreach ($all as $p) {
                if (isset($p['name']) && strcasecmp(trim((string)$p['name']), $profName) === 0) {
                    $matchedName = (string)$p['name'];
                    $existingId = $p['.id'] ?? null;
                    break;
                }
            }
        }

        if ($matchedName !== null) {
            if ($forceUpdate && $existingId !== null) {
                $coreParams = [
                    '=.id=' . $existingId,
                    '=rate-limit=' . $rateLimit,
                    '=shared-users=' . $sharedUsers,
                ];
                $res = $api->comm('/ip/hotspot/user/profile/set', array_merge($coreParams, [
                    '=keepalive-timeout=2m',
                    '=status-autorefresh=1m',
                    '=add-mac-cookie=yes',
                    '=mac-cookie-timeout=3d',
                ]));
                if (self::getRouterCmdError($api, $res) !== '') {
                    $res2 = $api->comm('/ip/hotspot/user/profile/set', array_merge($coreParams, ['=keepalive-timeout=2m']));
                    if (self::getRouterCmdError($api, $res2) !== '') {
                        $res3 = $api->comm('/ip/hotspot/user/profile/set', $coreParams);
                        $err = self::getRouterCmdError($api, $res3);
                        if ($err !== '') {
                            throw new \RuntimeException("Router profile update failed ({$matchedName}): {$err}");
                        }
                    }
                }
            }
            return $matchedName;
        }

        $minimalAdd = [
            '=name=' . $profName,
            '=rate-limit=' . $rateLimit,
            '=shared-users=' . $sharedUsers,
        ];
        $res = $api->comm('/ip/hotspot/user/profile/add', array_merge($minimalAdd, [
            '=keepalive-timeout=2m',
            '=status-autorefresh=1m',
            '=add-mac-cookie=yes',
            '=mac-cookie-timeout=3d',
        ]));
        if (self::getRouterCmdError($api, $res) !== '') {
            $res2 = $api->comm('/ip/hotspot/user/profile/add', array_merge($minimalAdd, ['=keepalive-timeout=2m']));
            if (self::getRouterCmdError($api, $res2) !== '') {
                $res3 = $api->comm('/ip/hotspot/user/profile/add', $minimalAdd);
                $err3 = self::getRouterCmdError($api, $res3);
                if ($err3 !== '') {
                    throw new \RuntimeException("Router rejected profile '{$profName}': {$err3}");
                }
            }
        }

        return $profName;
    }

    /**
     * Create or update a Hotspot user on MikroTik.
     * Note: Passwordless single-code login sets password = username invisibly so 1-box portal logins work smoothly.
     * When $macAddress is a valid MAC, locks the MikroTik user strictly to that single device.
     */
    public static function upsertHotspotUserOnRouter(
        object $api,
        string $username,
        string $password,
        string $profileName,
        ?string $limitUptime = null,
        ?string $limitBytes = null,
        bool $disabled = false,
        string $comment = 'MUGDHO-HS',
        ?string $macAddress = null
    ): ?string {
        $cleanMac = $macAddress !== null ? strtoupper(trim($macAddress)) : '';
        $validMac = ($cleanMac !== '' && filter_var($cleanMac, FILTER_VALIDATE_MAC)) ? $cleanMac : null;

        $existing = $api->comm('/ip/hotspot/user/print', ['?name' => $username]);
        if (!empty($existing) && isset($existing[0]['.id'])) {
            $id = (string)$existing[0]['.id'];
            $params = [
                '=.id=' . $id,
                '=password=' . ($password !== '' ? $password : $username),
                '=profile=' . ($profileName !== '' ? $profileName : 'default'),
                '=disabled=' . ($disabled ? 'yes' : 'no'),
                '=comment=' . $comment,
            ];
            if ($limitUptime !== null) {
                $params[] = '=limit-uptime=' . $limitUptime;
            }
            if ($limitBytes !== null) {
                $params[] = '=limit-bytes-total=' . $limitBytes;
            }
            if ($validMac !== null) {
                $params[] = '=mac-address=' . $validMac;
            }
            $api->comm('/ip/hotspot/user/set', $params);
            return $id;
        }

        $params = [
            '=name=' . $username,
            '=password=' . ($password !== '' ? $password : $username),
            '=profile=' . ($profileName !== '' ? $profileName : 'default'),
            '=disabled=' . ($disabled ? 'yes' : 'no'),
            '=comment=' . $comment,
        ];
        if ($limitUptime !== null) {
            $params[] = '=limit-uptime=' . $limitUptime;
        }
        if ($limitBytes !== null) {
            $params[] = '=limit-bytes-total=' . $limitBytes;
        }
        if ($validMac !== null) {
            $params[] = '=mac-address=' . $validMac;
        }
        $addRes = $api->comm('/ip/hotspot/user/add', $params);
        if (is_string($addRes) && $addRes !== '') {
            return $addRes;
        }
        $recheck = $api->comm('/ip/hotspot/user/print', ['?name' => $username]);
        return !empty($recheck[0]['.id']) ? (string)$recheck[0]['.id'] : null;
    }

    /**
     * Kick active hotspot session(s) and optionally disable or delete the user.
     */
    public static function kickAndUpdateHotspotUser(object $api, string $username, string $mode = 'disable'): array {
        $kicked = 0;
        $activeList = $api->comm('/ip/hotspot/active/print', ['?user' => $username]);
        if (is_array($activeList)) {
            foreach ($activeList as $act) {
                if (!empty($act['.id'])) {
                    $api->comm('/ip/hotspot/active/remove', ['=.id=' . $act['.id']]);
                    $kicked++;
                }
            }
        }

        if ($mode === 'kick_only') {
            return ['kicked' => $kicked];
        }

        $userList = $api->comm('/ip/hotspot/user/print', ['?name' => $username]);
        if (is_array($userList)) {
            foreach ($userList as $u) {
                if (empty($u['.id'])) continue;
                if ($mode === 'remove') {
                    $api->comm('/ip/hotspot/user/remove', ['=.id=' . $u['.id']]);
                } elseif ($mode === 'enable') {
                    $api->comm('/ip/hotspot/user/set', ['=.id=' . $u['.id'], '=disabled=no']);
                } else {
                    $api->comm('/ip/hotspot/user/set', ['=.id=' . $u['.id'], '=disabled=yes']);
                }
            }
        }

        // Also clear hotspot cookie if disabling/removing so auto-cookie doesn't keep them logged in
        if ($mode === 'remove' || $mode === 'disable') {
            try {
                $cookies = $api->comm('/ip/hotspot/cookie/print', ['?user' => $username]);
                if (is_array($cookies)) {
                    foreach ($cookies as $ck) {
                        if (!empty($ck['.id'])) {
                            $api->comm('/ip/hotspot/cookie/remove', ['=.id=' . $ck['.id']]);
                        }
                    }
                }
            } catch (\Throwable $ignore) {}
        }

        return ['kicked' => $kicked];
    }

    /**
     * Push newly generated voucher batch to MikroTik in one connection.
     */
    public static function pushVoucherBatchToRouter(PDO $db, int $tenantId, int $deviceId, array $vouchers, array $pkg): array {
        if ($deviceId <= 0 || empty($vouchers)) {
            return ['synced' => 0, 'routerConnected' => false, 'message' => 'Skipped router push'];
        }
        $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $stmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $router = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            return ['synced' => 0, 'routerConnected' => false, 'message' => 'Router not found'];
        }

        $api = MikrotikSyncService::connect($router, 5);
        if (!$api) {
            return [
                'synced' => 0,
                'routerConnected' => false,
                'message' => "Vouchers saved locally, but router '{$router['device_name']}' is currently unreachable.",
            ];
        }

        $synced = 0;
        try {
            $profName = self::ensureHotspotProfileOnRouter($api, $pkg);
            $updStmt = $db->prepare("UPDATE hotspot_vouchers SET mikrotik_user_id = :mid, mikrotik_profile = :prof WHERE id = :id");

            foreach ($vouchers as $v) {
                $code = (string)$v['voucher_code'];
                $pin = (string)($v['pin'] ?: $code);
                $limitUptime = self::formatLimitUptime((int)$v['validity_days'], (int)$v['validity_hours']);
                $limitBytes = self::formatLimitBytes((int)$v['data_limit_mb']);
                $comment = 'MUGDHO-HS | ' . ($v['batch_code'] ?? 'BATCH') . ' | BDT ' . number_format((float)$v['price'], 0, '.', '');
                $mid = self::upsertHotspotUserOnRouter($api, $code, $pin, $profName, $limitUptime, $limitBytes, false, $comment);
                $updStmt->execute(['mid' => $mid, 'prof' => $profName, 'id' => $v['id']]);
                $synced++;
            }
        } finally {
            $api->disconnect();
        }

        return [
            'synced' => $synced,
            'routerConnected' => true,
            'message' => "{$synced} voucher(s) synced to router '{$router['device_name']}'.",
        ];
    }

    /**
     * Sync live MikroTik Hotspot usage, enforce First-Login calendar expiry, and disable/kick expired vouchers.
     */
    public static function syncRouterVouchersUsageAndExpiry(PDO $db, int $tenantId, ?int $deviceId = null): array {
        self::ensureSchema($db);

        // 1. Mark any already time-expired DB vouchers regardless of router reachability
        $expiredVouchers = [];
        try {
            $sqlExp = "SELECT * FROM hotspot_vouchers
                WHERE tenant_id = :tid AND status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at <= NOW()";
            $paramsExp = ['tid' => $tenantId];
            if ($deviceId !== null && $deviceId > 0) {
                $sqlExp .= " AND network_device_id = :did";
                $paramsExp['did'] = $deviceId;
            }
            $stExp = $db->prepare($sqlExp);
            $stExp->execute($paramsExp);
            $expiredVouchers = $stExp->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $ignore) {}

        // 2. Fetch routers to inspect live active/user stats for First-Login transitions & byte tracking
        $rSql = "SELECT * FROM network_devices WHERE tenant_id = :tid AND device_type IN ('mikrotik','router') AND status != 'deleted'";
        $rParams = ['tid' => $tenantId];
        if ($deviceId !== null && $deviceId > 0) {
            $rSql .= " AND network_device_id = :did";
            $rParams['did'] = $deviceId;
        }
        $routers = $db->prepare($rSql);
        $routers->execute($rParams);
        $routerRows = $routers->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $activatedCount = 0;
        $expiredCount = 0;

        // Pre-group DB vouchers by router
        $vSql = "SELECT * FROM hotspot_vouchers WHERE tenant_id = :tid AND status IN ('UNUSED','ACTIVE')";
        $vParams = ['tid' => $tenantId];
        if ($deviceId !== null && $deviceId > 0) {
            $vSql .= " AND network_device_id = :did";
            $vParams['did'] = $deviceId;
        }
        $vStmt = $db->prepare($vSql);
        $vStmt->execute($vParams);
        $dbVouchers = $vStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $byRouter = [];
        foreach ($dbVouchers as $v) {
            $rid = (int)($v['network_device_id'] ?? 0);
            $byRouter[$rid][strtolower(trim((string)$v['voucher_code']))] = $v;
        }

        foreach ($routerRows as $router) {
            $rid = (int)$router['network_device_id'];
            $api = MikrotikSyncService::connect($router, 3);
            if (!$api) {
                continue;
            }

            try {
                $activeRows = $api->comm('/ip/hotspot/active/print');
                $userRows = $api->comm('/ip/hotspot/user/print');

                $activeByCode = [];
                if (is_array($activeRows)) {
                    foreach ($activeRows as $act) {
                        $u = strtolower(trim((string)($act['user'] ?? '')));
                        if ($u !== '') {
                            $activeByCode[$u] = $act;
                        }
                    }
                }

                $routerVouchers = $byRouter[$rid] ?? [];
                if (is_array($userRows) && !empty($routerVouchers)) {
                    foreach ($userRows as $uRow) {
                        $code = strtolower(trim((string)($uRow['name'] ?? '')));
                        if ($code === '' || !isset($routerVouchers[$code])) {
                            continue;
                        }
                        $v = $routerVouchers[$code];
                        $uptimeSec = MikrotikSyncService::parseUptime($uRow['uptime'] ?? '');
                        $bytesOut = (int)($uRow['bytes-out'] ?? 0); // user download
                        $bytesIn = (int)($uRow['bytes-in'] ?? 0);   // user upload
                        $act = $activeByCode[$code] ?? null;

                        if ($act) {
                            $bytesOut = max($bytesOut, (int)($act['bytes-out'] ?? 0));
                            $bytesIn = max($bytesIn, (int)($act['bytes-in'] ?? 0));
                            $uptimeSec = max($uptimeSec, MikrotikSyncService::parseUptime($act['uptime'] ?? ''));
                        }

                        $mac = $act['mac-address'] ?? ($uRow['mac-address'] ?? $v['mac_address']);
                        $ip = $act['address'] ?? $v['current_ip'];

                        $newStatus = $v['status'];
                        $firstLogin = $v['first_login_at'];
                        $expiresAt = $v['expires_at'];

                        // First-Login detection: UNUSED becomes ACTIVE when uptime > 0 or active session exists
                        if ($v['status'] === 'UNUSED' && ($uptimeSec > 0 || $act !== null || ($bytesOut + $bytesIn) > 0)) {
                            $newStatus = 'ACTIVE';
                            $firstLogin = date('Y-m-d H:i:s');
                            $expiresAt = self::parseValidityToExpiresAt((int)$v['validity_days'], (int)$v['validity_hours'], $firstLogin);
                            $activatedCount++;
                        }

                        // Check data exhaustion or time expiration
                        $dataLimitBytes = (int)$v['data_limit_mb'] * 1048576;
                        $hitDataCap = ($dataLimitBytes > 0 && ($bytesOut + $bytesIn) >= $dataLimitBytes);
                        $hitTimeCap = ($expiresAt !== null && strtotime($expiresAt) <= time());

                        $macNorm = $mac ? strtoupper(trim((string)$mac)) : '';
                        $validMac = ($macNorm !== '' && filter_var($macNorm, FILTER_VALIDATE_MAC)) ? $macNorm : null;

                        if ($newStatus === 'ACTIVE' && ($hitDataCap || $hitTimeCap)) {
                            $newStatus = 'EXPIRED';
                            $expiredCount++;
                            self::kickAndUpdateHotspotUser($api, (string)$v['voucher_code'], 'remove');
                        } elseif ($newStatus === 'ACTIVE' && $validMac !== null && empty($uRow['mac-address']) && !empty($uRow['.id'])) {
                            // Enforce strict single-device lock on MikroTik as soon as first MAC is observed
                            $api->comm('/ip/hotspot/user/set', [
                                '=.id=' . $uRow['.id'],
                                '=mac-address=' . $validMac,
                            ]);
                        }

                        $db->prepare("UPDATE hotspot_vouchers SET
                            status = :st,
                            first_login_at = COALESCE(:fl, first_login_at),
                            expires_at = COALESCE(:exp, expires_at),
                            mac_address = COALESCE(:mac, mac_address),
                            current_ip = COALESCE(:ip, current_ip),
                            download_bytes = GREATEST(download_bytes, :dl),
                            upload_bytes = GREATEST(upload_bytes, :ul),
                            uptime_seconds = GREATEST(uptime_seconds, :up)
                            WHERE id = :id")
                           ->execute([
                               'st' => $newStatus,
                               'fl' => $firstLogin,
                               'exp' => $expiresAt,
                               'mac' => $validMac,
                               'ip' => $ip ? trim((string)$ip) : null,
                               'dl' => $bytesOut,
                               'ul' => $bytesIn,
                               'up' => $uptimeSec,
                               'id' => $v['id'],
                           ]);
                    }
                }

                // Also clean up any DB-expired vouchers (including recent offline-router retries) from MikroTik so router holds zero expired cards
                $cleanupMap = [];
                foreach ($expiredVouchers as $ev) {
                    if ((int)($ev['network_device_id'] ?? 0) === $rid && !empty($ev['voucher_code'])) {
                        $cleanupMap[strtolower(trim((string)$ev['voucher_code']))] = (string)$ev['voucher_code'];
                    }
                }
                try {
                    $recStmt = $db->prepare("SELECT voucher_code FROM hotspot_vouchers
                        WHERE tenant_id = :tid AND network_device_id = :did
                          AND status = 'EXPIRED'
                          AND expires_at IS NOT NULL
                          AND expires_at >= DATE_SUB(NOW(), INTERVAL 48 HOUR)");
                    $recStmt->execute(['tid' => $tenantId, 'did' => $rid]);
                    foreach ($recStmt->fetchAll(PDO::FETCH_COLUMN) as $recCode) {
                        $k = strtolower(trim((string)$recCode));
                        if ($k !== '' && !isset($cleanupMap[$k])) {
                            $cleanupMap[$k] = (string)$recCode;
                        }
                    }
                } catch (\Throwable $ignore) {}

                if (!empty($cleanupMap)) {
                    $presentOnRouter = [];
                    if (is_array($activeRows)) {
                        foreach ($activeRows as $act) {
                            $u = strtolower(trim((string)($act['user'] ?? '')));
                            if ($u !== '') $presentOnRouter[$u] = true;
                        }
                    }
                    if (is_array($userRows)) {
                        foreach ($userRows as $uRow) {
                            $u = strtolower(trim((string)($uRow['name'] ?? '')));
                            if ($u !== '') $presentOnRouter[$u] = true;
                        }
                    }
                    foreach ($cleanupMap as $k => $rawCode) {
                        if (isset($presentOnRouter[$k])) {
                            self::kickAndUpdateHotspotUser($api, $rawCode, 'remove');
                        }
                    }
                }
            } finally {
                $api->disconnect();
            }
        }

        // Persist EXPIRED status for any time-expired DB rows even if router was offline
        if (!empty($expiredVouchers)) {
            $ids = array_column($expiredVouchers, 'id');
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $db->prepare("UPDATE hotspot_vouchers SET status = 'EXPIRED' WHERE id IN ({$placeholders}) AND status = 'ACTIVE'")
               ->execute($ids);
            $expiredCount = max($expiredCount, count($ids));
        }

        if ($activatedCount > 0 || $expiredCount > 0) {
            try {
                require_once __DIR__ . '/RedisClient.php';
                RedisClient::invalidateTenantScope($tenantId, ['dash']);
            } catch (\Throwable $ignore) {}
        }

        return [
            'activated' => $activatedCount,
            'expired' => $expiredCount,
        ];
    }

    /**
     * Ultra-lightweight, zero-load Hotspot expiry check (designed to run every 1 minute).
     * Uses idx_hs_status_exp to check due vouchers; skips all router connections unless something actually expired.
     */
    public static function expireDueVouchersFast(PDO $db, ?int $tenantId = null): array {
        self::ensureSchema($db);

        $sql = "SELECT v.id, v.tenant_id, v.network_device_id, v.voucher_code
                FROM hotspot_vouchers v
                JOIN tenants t ON t.tenant_id = v.tenant_id AND t.status = 'active'
                WHERE v.status = 'ACTIVE'
                  AND v.expires_at IS NOT NULL
                  AND v.expires_at <= NOW()";
        $params = [];
        if ($tenantId !== null && $tenantId > 0) {
            $sql .= " AND v.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }
        $sql .= " LIMIT 500";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $dueRows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        if (empty($dueRows)) {
            return ['expired' => 0, 'routersConnected' => 0];
        }

        require_once __DIR__ . '/MikrotikSyncService.php';

        $byRouter = [];
        $allIds = [];
        foreach ($dueRows as $row) {
            $allIds[] = $row['id'];
            $rid = (int)($row['network_device_id'] ?? 0);
            $tid = (int)$row['tenant_id'];
            if ($rid > 0) {
                $byRouter["{$tid}:{$rid}"]['tenantId'] = $tid;
                $byRouter["{$tid}:{$rid}"]['deviceId'] = $rid;
                $byRouter["{$tid}:{$rid}"]['codes'][] = (string)$row['voucher_code'];
            }
        }

        $routersConnected = 0;
        if (!empty($byRouter)) {
            $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
            foreach ($byRouter as $group) {
                $rStmt->execute(['did' => $group['deviceId'], 'tid' => $group['tenantId']]);
                $router = $rStmt->fetch(PDO::FETCH_ASSOC);
                if (!$router) {
                    continue;
                }
                $api = MikrotikSyncService::connect($router, 3);
                if (!$api) {
                    continue;
                }
                $routersConnected++;
                try {
                    foreach ($group['codes'] as $code) {
                        if ($code !== '') {
                            self::kickAndUpdateHotspotUser($api, $code, 'remove');
                        }
                    }
                } finally {
                    $api->disconnect();
                }
            }
        }

        $placeholders = implode(',', array_fill(0, count($allIds), '?'));
        $db->prepare("UPDATE hotspot_vouchers SET status = 'EXPIRED' WHERE id IN ({$placeholders}) AND status = 'ACTIVE'")
           ->execute($allIds);

        try {
            require_once __DIR__ . '/RedisClient.php';
            $touchedTenants = array_unique(array_map(static fn($r) => (int)$r['tenant_id'], $dueRows));
            foreach ($touchedTenants as $ttid) {
                if ($ttid > 0) {
                    RedisClient::invalidateTenantScope($ttid, ['dash']);
                }
            }
        } catch (\Throwable $ignore) {}

        return [
            'expired' => count($allIds),
            'routersConnected' => $routersConnected,
        ];
    }

    /**
     * Resolve local LAN IPv4 reachable from the MikroTik router during local dev so phones on Wi-Fi can open the portal.
     */
    private static function detectLocalLanIp(?string $routerIp = null): ?string {
        $targetIp = ($routerIp && filter_var($routerIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) ? $routerIp : '192.168.1.1';
        if (function_exists('socket_create')) {
            try {
                $sock = @socket_create(AF_INET, SOCK_DGRAM, SOL_UDP);
                if ($sock !== false) {
                    @socket_connect($sock, $targetIp, 80);
                    $localAddr = '';
                    @socket_getsockname($sock, $localAddr);
                    @socket_close($sock);
                    if ($localAddr !== '' && filter_var($localAddr, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && !str_starts_with($localAddr, '127.')) {
                        return $localAddr;
                    }
                }
            } catch (\Throwable $ignore) {}
        }
        $hostIp = @gethostbyname((string)@gethostname());
        if ($hostIp && filter_var($hostIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && !str_starts_with($hostIp, '127.')) {
            return $hostIp;
        }
        return null;
    }

    /**
     * Build Captive Portal URL for a tenant + router.
     */
    public static function buildPortalUrl(int $tenantId, int $deviceId, ?string $routerIp = null): string {
        $appEnv = strtolower(trim((string)(getenv('APP_ENV') ?: ($_ENV['APP_ENV'] ?? 'production'))));
        if (!in_array($appEnv, ['production', 'live', 'prod'], true)) {
            $lanIp = self::detectLocalLanIp($routerIp);
            if ($lanIp !== null) {
                return "http://{$lanIp}:4001/hotspot-portal/{$tenantId}/{$deviceId}";
            }
        }
        require_once __DIR__ . '/../controllers/PaymentGatewayController.php';
        $base = rtrim(PaymentGatewayController::getFrontendBaseUrl(), '/');
        return "{$base}/hotspot-portal/{$tenantId}/{$deviceId}";
    }

    /**
     * Build branded HTML bundle for all 5 core MikroTik Hotspot files:
     * login.html, alogin.html, status.html, logout.html, and error.html.
     */
    public static function buildHotspotPagesBundle(string $portalUrl, string $brandName, string $supportPhone): array {
        $safeBrand = htmlspecialchars($brandName ?: 'WiFi Hotspot', ENT_QUOTES, 'UTF-8');
        $safePhone = htmlspecialchars($supportPhone ?: '', ENT_QUOTES, 'UTF-8');
        $safeUrl = htmlspecialchars($portalUrl, ENT_QUOTES, 'UTF-8');
        $phoneBadge = $safePhone !== ''
            ? "<a href=\"tel:{$safePhone}\" class=\"pill\">Support: {$safePhone}</a>"
            : '';

        // Studio CSS matching LoginPage & CustomerLoginPage aesthetic (supports Light & Dark mode seamlessly offline)
        $baseCss = <<<'CSS'
:root{--bg:#e6ecf4;--card:#ffffff;--back:#d6dfed;--text:#0f172a;--muted:#475569;--border:rgba(15,23,42,.13);--well:#f4f7fb;--accent:#059669;--accent-hov:#10b981;--accent-lip:#047857;--accent-txt:#ffffff;--danger-bg:#fef2f2;--danger-bd:rgba(239,68,68,.35);--danger-tx:#b91c1c;--ok:#059669}
html.dark{--bg:#0b0f17;--card:#141a24;--back:#0f1520;--text:#f1f5f9;--muted:#94a3b8;--border:rgba(255,255,255,.09);--well:#1a2230;--accent:#10b981;--accent-hov:#34d399;--accent-lip:#059669;--accent-txt:#020617;--danger-bg:rgba(69,10,10,.45);--danger-bd:rgba(239,68,68,.32);--danger-tx:#fca5a5;--ok:#34d399}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow-x:hidden;transition:background .2s,color .2s}
.bg-glow{position:fixed;inset:0;pointer-events:none;z-index:0;background:radial-gradient(ellipse 70% 50% at 50% 0%,rgba(16,185,129,.12),transparent 70%),radial-gradient(circle at 12% 15%,rgba(16,185,129,.14),transparent 38%),radial-gradient(circle at 88% 85%,rgba(56,189,248,.12),transparent 40%)}
.topbar{position:relative;z-index:2;width:100%;max-width:960px;margin:0 auto;padding:16px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.logo-box{width:40px;height:40px;border-radius:14px;background:var(--card);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;color:var(--ok);box-shadow:0 8px 18px -6px rgba(15,23,42,.2);flex-shrink:0}
.brand-name{font-size:16px;font-weight:700;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.brand-sub{font-size:11px;color:var(--muted)}
.top-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
.pill{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;background:var(--card);border:1px solid var(--border);color:var(--text);font-size:12px;font-weight:600;text-decoration:none;cursor:pointer}
.stage{position:relative;z-index:2;flex:1;display:flex;align-items:center;justify-content:center;padding:16px}
.wrap{position:relative;width:100%;max-width:420px}
.backplate{position:absolute;left:-10px;right:-10px;top:12px;bottom:-12px;border-radius:28px;background:var(--back);border:1px solid var(--border);z-index:0}
.card{position:relative;z-index:1;width:100%;background:var(--card);border:1px solid var(--border);border-radius:26px;padding:24px;box-shadow:0 24px 54px -14px rgba(15,23,42,.22)}
.head{display:flex;align-items:center;gap:12px;margin-bottom:18px}
.head-ico{width:46px;height:46px;border-radius:15px;background:var(--well);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;color:var(--ok);flex-shrink:0}
h1{margin:0;font-size:19px;font-weight:700;letter-spacing:-.01em}
.muted{color:var(--muted);font-size:13px;margin:4px 0 0}
.err{background:var(--danger-bg);border:1px solid var(--danger-bd);color:var(--danger-tx);padding:11px 13px;border-radius:14px;font-size:13px;font-weight:500;margin:0 0 14px}
.ok-box{background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.28);color:var(--ok);padding:12px 14px;border-radius:14px;font-size:13px;font-weight:600;margin:0 0 14px;text-align:center}
.rows{background:var(--well);border:1px solid var(--border);border-radius:16px;padding:6px 14px;margin:14px 0}
.row{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px}
.row:last-child{border-bottom:none}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:46px;border-radius:15px;border:none;background:var(--accent);color:var(--accent-txt);font-weight:700;font-size:14px;cursor:pointer;text-decoration:none;box-shadow:0 4px 0 var(--accent-lip),0 10px 22px -6px rgba(16,185,129,.35);transition:transform .12s,background .15s;margin-top:10px}
.btn:hover{background:var(--accent-hov)}
.btn:active{transform:translateY(2px)}
.btn-alt{background:var(--well);color:var(--text);border:1px solid var(--border);box-shadow:none}
.btn-alt:hover{opacity:.9}
.btn-red{background:#dc2626;color:#fff;box-shadow:0 4px 0 #991b1b}
.btn-red:hover{background:#ef4444}
.foot{margin-top:18px;padding-top:14px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--muted)}
.bottom-bar{position:relative;z-index:2;text-align:center;padding:12px;font-size:11px;color:var(--muted)}
@media (max-width:480px){.backplate{display:none}.card{border-radius:24px;padding:20px}}
CSS;

        $themeScript = <<<'JS'
<script>(function(){try{var s=localStorage.getItem('theme');if(s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme:dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})();function toggleMgdTheme(){var d=document.documentElement.classList.toggle('dark');try{localStorage.setItem('theme',d?'dark':'light')}catch(e){}}</script>
JS;
        $wifiIconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>';

        $shellHeader = <<<HTML
<div class="bg-glow"></div>
<header class="topbar">
  <div class="brand">
    <div class="logo-box">{$wifiIconSvg}</div>
    <div style="min-width:0">
      <div class="brand-name">{$safeBrand}</div>
      <div class="brand-sub">High-Speed Wi-Fi Hotspot</div>
    </div>
  </div>
  <div class="top-actions">
    {$phoneBadge}
    <button type="button" class="pill" onclick="toggleMgdTheme()" aria-label="Toggle theme">Theme</button>
  </div>
</header>
HTML;

        $loginHtml = <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="pragma" content="no-cache">
<meta http-equiv="expires" content="-1">
<title>{$safeBrand} - Wi-Fi Sign In</title>
<style>{$baseCss}</style>
{$themeScript}
</head>
<body>
{$shellHeader}
<main class="stage">
  <div class="wrap">
    <div class="backplate"></div>
    <section class="card">
      <div class="head">
        <div class="head-ico">{$wifiIconSvg}</div>
        <div>
          <h1>Connect to Wi-Fi</h1>
          <p class="muted">Opening hotspot sign-in &amp; packages...</p>
        </div>
      </div>
      $(if error)<div class="err">$(error)</div>$(endif)
      <form id="portalRedirect" method="get" action="{$safeUrl}">
        <input type="hidden" name="mac" value="$(mac)" />
        <input type="hidden" name="ip" value="$(ip)" />
        <input type="hidden" name="username" value="$(username)" />
        <input type="hidden" name="link_login" value="$(link-login-only)" />
        <input type="hidden" name="link_orig" value="$(link-orig)" />
        <input type="hidden" name="error" value="$(error)" />
        <button type="submit" class="btn">Open Wi-Fi Portal &rarr;</button>
      </form>
      <div class="foot"><span>Encrypted Wi-Fi session</span><span>{$safeBrand}</span></div>
    </section>
  </div>
</main>
<footer class="bottom-bar">{$safeBrand} Hotspot Portal</footer>
<script>try{setTimeout(function(){var f=document.getElementById('portalRedirect');if(f)f.submit()},60)}catch(e){}</script>
</body>
</html>
HTML;

        $aloginHtml = <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="refresh" content="2; url=$(link-redirect)">
<title>{$safeBrand} - Wi-Fi Connected</title>
<style>{$baseCss}</style>
{$themeScript}
</head>
<body>
{$shellHeader}
<main class="stage">
  <div class="wrap">
    <div class="backplate"></div>
    <section class="card">
      <div class="ok-box">Wi-Fi Connected!</div>
      <div class="head">
        <div class="head-ico">{$wifiIconSvg}</div>
        <div>
          <h1>{$safeBrand}</h1>
          <p class="muted">Signed in as <strong>$(username)</strong>. Starting internet...</p>
        </div>
      </div>
      <a href="$(link-redirect)" class="btn">Start Browsing &rarr;</a>
      <a href="$(link-status)" class="btn btn-alt">View Connection Status</a>
      <div class="foot"><span>Encrypted Wi-Fi session</span><span>{$safeBrand}</span></div>
    </section>
  </div>
</main>
<footer class="bottom-bar">{$safeBrand} Hotspot Portal</footer>
</body>
</html>
HTML;

        $statusHtml = <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="refresh" content="30">
<meta http-equiv="pragma" content="no-cache">
<title>{$safeBrand} - Session Status</title>
<style>{$baseCss}</style>
{$themeScript}
</head>
<body>
{$shellHeader}
<main class="stage">
  <div class="wrap">
    <div class="backplate"></div>
    <section class="card">
      <div class="ok-box">Active Wi-Fi Session</div>
      <div class="head">
        <div class="head-ico">{$wifiIconSvg}</div>
        <div>
          <h1>$(username)</h1>
          <p class="muted">{$safeBrand} Live Usage</p>
        </div>
      </div>
      <div class="rows">
        <div class="row"><span class="muted">IP Address</span><strong>$(ip)</strong></div>
        <div class="row"><span class="muted">MAC Address</span><strong>$(mac)</strong></div>
        <div class="row"><span class="muted">Uptime</span><strong>$(uptime)</strong></div>
        $(if session-time-left)<div class="row"><span class="muted">Time Left</span><strong style="color:var(--ok)">$(session-time-left)</strong></div>$(endif)
        <div class="row"><span class="muted">DL / UL</span><strong>$(bytes-out-nice) / $(bytes-in-nice)</strong></div>
      </div>
      <a href="{$safeUrl}" class="btn">Buy New Package &rarr;</a>
      <form action="$(link-logout)" method="get" style="margin:0;">
        <button type="submit" class="btn btn-red">Disconnect / Logout</button>
      </form>
      <div class="foot"><span>Encrypted Wi-Fi session</span><span>{$safeBrand}</span></div>
    </section>
  </div>
</main>
<footer class="bottom-bar">{$safeBrand} Hotspot Portal</footer>
</body>
</html>
HTML;

        $logoutHtml = <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="pragma" content="no-cache">
<title>{$safeBrand} - Disconnected</title>
<style>{$baseCss}</style>
{$themeScript}
</head>
<body>
{$shellHeader}
<main class="stage">
  <div class="wrap">
    <div class="backplate"></div>
    <section class="card">
      <div class="head">
        <div class="head-ico">{$wifiIconSvg}</div>
        <div>
          <h1>Session Ended</h1>
          <p class="muted">You have been signed out of {$safeBrand}</p>
        </div>
      </div>
      <div class="rows">
        <div class="row"><span class="muted">Account</span><strong>$(username)</strong></div>
        <div class="row"><span class="muted">Uptime</span><strong>$(uptime)</strong></div>
        <div class="row"><span class="muted">DL / UL</span><strong>$(bytes-out-nice) / $(bytes-in-nice)</strong></div>
      </div>
      <a href="$(link-login)" class="btn">Sign in again &rarr;</a>
      <a href="{$safeUrl}" class="btn btn-alt">Browse Wi-Fi Packages</a>
      <div class="foot"><span>Encrypted Wi-Fi session</span><span>{$safeBrand}</span></div>
    </section>
  </div>
</main>
<footer class="bottom-bar">{$safeBrand} Hotspot Portal</footer>
</body>
</html>
HTML;

        $errorHtml = <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{$safeBrand} - Sign-in Notice</title>
<style>{$baseCss}</style>
{$themeScript}
</head>
<body>
{$shellHeader}
<main class="stage">
  <div class="wrap">
    <div class="backplate"></div>
    <section class="card">
      <div class="head">
        <div class="head-ico">{$wifiIconSvg}</div>
        <div>
          <h1>Wi-Fi Notice</h1>
          <p class="muted">{$safeBrand}</p>
        </div>
      </div>
      <div class="err">$(error)</div>
      <form method="get" action="{$safeUrl}">
        <input type="hidden" name="mac" value="$(mac)" />
        <input type="hidden" name="ip" value="$(ip)" />
        <input type="hidden" name="link_login" value="$(link-login-only)" />
        <input type="hidden" name="link_orig" value="$(link-orig)" />
        <input type="hidden" name="error" value="$(error)" />
        <button type="submit" class="btn">Back to Wi-Fi Portal &rarr;</button>
      </form>
      <div class="foot"><span>Encrypted Wi-Fi session</span><span>{$safeBrand}</span></div>
    </section>
  </div>
</main>
<footer class="bottom-bar">{$safeBrand} Hotspot Portal</footer>
</body>
</html>
HTML;

        return [
            'login.html' => $loginHtml,
            'alogin.html' => $aloginHtml,
            'status.html' => $statusHtml,
            'logout.html' => $logoutHtml,
            'error.html' => $errorHtml,
        ];
    }

    /**
     * Generate MikroTik Hotspot login.html that forwards device/session parameters
     * seamlessly to our dynamic Captive Portal page.
     */
    public static function buildHotspotLoginHtml(string $portalUrl, string $brandName, string $supportPhone): string {
        $bundle = self::buildHotspotPagesBundle($portalUrl, $brandName, $supportPhone);
        return $bundle['login.html'];
    }

    /**
     * Configure RouterOS Walled-Garden + Hotspot Profile authentication methods cleanly.
     */
    public static function configureCaptivePortalOnRouter(PDO $db, array $router, int $tenantId): array {
        $portalUrl = self::buildPortalUrl($tenantId, (int)$router['network_device_id'], (string)($router['management_ip'] ?? ''));
        $parsed = parse_url($portalUrl);
        $portalHost = $parsed['host'] ?? '';

        $stmtTenant = $db->prepare("SELECT tenant_name, support_phone, business_phone FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtTenant->execute(['tid' => $tenantId]);
        $tRow = $stmtTenant->fetch(PDO::FETCH_ASSOC) ?: [];
        $brandName = trim((string)($tRow['tenant_name'] ?? 'Mugdho WiFi'));
        $supportPhone = trim((string)($tRow['support_phone'] ?: $tRow['business_phone'] ?: ''));

        $loginHtml = self::buildHotspotLoginHtml($portalUrl, $brandName, $supportPhone);

        $api = MikrotikSyncService::connect($router, 5);
        if (!$api) {
            return [
                'success' => false,
                'routerConnected' => false,
                'portalUrl' => $portalUrl,
                'loginHtml' => $loginHtml,
                'message' => "Router '{$router['device_name']}' is unreachable. Download login.html below once reachable.",
            ];
        }

        $addedHosts = [];
        try {
            // 1. Whitelist our Portal host & active payment gateway domains in /ip/hotspot/walled-garden
            $hostsToAllow = array_filter(array_unique([
                $portalHost,
                'tokenized.pay.bka.sh',
                'checkout.pay.bka.sh',
                'sandbox.sslcommerz.com',
                'securepay.sslcommerz.com',
                'engine.shurjopayment.com',
                'sandbox.shurjopayment.com',
            ]));

            $existingWg = $api->comm('/ip/hotspot/walled-garden/print');
            $existingMap = [];
            if (is_array($existingWg)) {
                foreach ($existingWg as $w) {
                    if (!empty($w['dst-host'])) {
                        $existingMap[strtolower(trim((string)$w['dst-host']))] = true;
                    }
                }
            }

            foreach ($hostsToAllow as $host) {
                $hLower = strtolower(trim($host));
                if ($hLower === '' || $hLower === 'localhost' || filter_var($hLower, FILTER_VALIDATE_IP)) {
                    continue;
                }
                if (!isset($existingMap[$hLower])) {
                    $api->comm('/ip/hotspot/walled-garden/add', [
                        '=dst-host=' . $hLower,
                        '=action=allow',
                        '=comment=Mugdho Hotspot Portal & PGW',
                    ]);
                    $addedHosts[] = $hLower;
                }
            }

            // If local IP portal is used, whitelist in /ip/hotspot/walled-garden/ip
            if ($portalHost !== '' && filter_var($portalHost, FILTER_VALIDATE_IP)) {
                $wgIps = $api->comm('/ip/hotspot/walled-garden/ip/print');
                $ipExists = false;
                if (is_array($wgIps)) {
                    foreach ($wgIps as $wi) {
                        if (($wi['dst-address'] ?? '') === $portalHost) {
                            $ipExists = true;
                            break;
                        }
                    }
                }
                if (!$ipExists) {
                    $api->comm('/ip/hotspot/walled-garden/ip/add', [
                        '=dst-address=' . $portalHost,
                        '=action=accept',
                        '=comment=Mugdho Portal IP',
                    ]);
                    $addedHosts[] = $portalHost;
                }
            }

            // 2. Ensure Hotspot Server Profile enables HTTP PAP & CHAP + Cookie + MAC-Cookie for seamless auto-reconnect
            $hsProfs = $api->comm('/ip/hotspot/profile/print');
            if (is_array($hsProfs)) {
                foreach ($hsProfs as $hp) {
                    if (!empty($hp['.id']) && ($hp['name'] ?? '') !== 'default') {
                        $rLb = $api->comm('/ip/hotspot/profile/set', [
                            '=.id=' . $hp['.id'],
                            '=login-by=cookie,http-chap,http-pap,mac-cookie',
                        ]);
                        if (self::getRouterCmdError($api, $rLb) !== '') {
                            $api->comm('/ip/hotspot/profile/set', [
                                '=.id=' . $hp['.id'],
                                '=login-by=http-chap,http-pap,cookie',
                            ]);
                        }
                    }
                }
            }

            // 3. Push all branded Hotspot HTML pages (login, alogin, status, logout, error) onto router
            $htmlDir = self::detectHtmlDirectory($api);
            $hsList = $api->comm('/ip/hotspot/print');
            $firstHsId = (is_array($hsList) && !empty($hsList[0]['.id'])) ? (string)$hsList[0]['.id'] : null;
            $pagesBundle = self::buildHotspotPagesBundle($portalUrl, $brandName, $supportPhone);
            $pushedFile = self::pushHotspotFilesToRouter($api, $pagesBundle, $htmlDir, $firstHsId, $router);
        } finally {
            $api->disconnect();
        }

        self::setRouterHotspotConfigured($db, (int)$router['network_device_id'], true);

        return [
            'success' => true,
            'routerConnected' => true,
            'portalUrl' => $portalUrl,
            'addedWalledGarden' => $addedHosts,
            'pushedLoginHtml' => $pushedFile,
            'loginHtml' => $loginHtml,
            'message' => $pushedFile
                ? "Walled-Garden configured & login.html updated on '{$router['device_name']}'."
                : "Walled-Garden & auth methods configured on '{$router['device_name']}'. Upload the downloaded login.html into router's hotspot folder if not yet placed.",
        ];
    }

    /**
     * Parse CIDR (e.g. 10.50.0.1/22) into gateway IP, network CIDR, and default DHCP/Hotspot IP pool range.
     */
    public static function parseHotspotSubnetSpec(string $gatewayCidr, ?string $customPoolRange = null): array {
        $raw = trim($gatewayCidr);
        if (!str_contains($raw, '/')) {
            if (!filter_var($raw, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                throw new \InvalidArgumentException('Valid IPv4 Gateway/Subnet CIDR required (e.g. 10.50.0.1/22).');
            }
            $raw .= '/24';
        }
        [$ipPart, $prefixPart] = explode('/', $raw, 2);
        $ipPart = trim($ipPart);
        $prefix = (int)trim($prefixPart);
        if (!filter_var($ipPart, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) || $prefix < 16 || $prefix > 29) {
            throw new \InvalidArgumentException('Use IPv4 CIDR between /16 and /29 (e.g. 10.50.0.1/22 or 192.168.88.1/24).');
        }

        $ipLong = ip2long($ipPart);
        $mask = (-1 << (32 - $prefix)) & 0xFFFFFFFF;
        $networkLong = $ipLong & $mask;
        $broadcastLong = $networkLong | (~$mask & 0xFFFFFFFF);

        // If caller passed network IP (.0), shift gateway to +1 automatically
        if ($ipLong === $networkLong || $ipLong === $broadcastLong) {
            $ipLong = $networkLong + 1;
            $ipPart = long2ip($ipLong);
        }

        $rangeStart = long2ip(($ipLong === $networkLong + 1) ? $networkLong + 2 : $networkLong + 1);
        $rangeEnd = long2ip($broadcastLong - 1);
        $poolRange = trim((string)$customPoolRange) !== '' ? trim((string)$customPoolRange) : "{$rangeStart}-{$rangeEnd}";

        return [
            'gatewayIp' => $ipPart,
            'prefix' => $prefix,
            'gatewayCidr' => "{$ipPart}/{$prefix}",
            'networkCidr' => long2ip($networkLong) . "/{$prefix}",
            'poolRange' => $poolRange,
            'networkStartLong' => (int)sprintf('%u', $networkLong),
            'networkEndLong' => (int)sprintf('%u', $broadcastLong),
            'poolBounds' => self::extractIpBounds($poolRange),
        ];
    }

    /**
     * Parse CIDR, range (a-b), comma-separated segments, or single IPv4 into [startInt, endInt] pairs.
     */
    private static function extractIpBounds(string $spec): array {
        $bounds = [];
        foreach (explode(',', $spec) as $seg) {
            $seg = trim($seg);
            if ($seg === '') continue;
            if (str_contains($seg, '/')) {
                [$ipStr, $pfxStr] = explode('/', $seg, 2);
                $ipStr = trim($ipStr);
                $pfx = (int)trim($pfxStr);
                if (filter_var($ipStr, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && $pfx >= 1 && $pfx <= 32) {
                    $ipLong = ip2long($ipStr);
                    $mask = $pfx === 0 ? 0 : ((-1 << (32 - $pfx)) & 0xFFFFFFFF);
                    $net = (float)sprintf('%u', $ipLong & $mask);
                    $bcast = (float)sprintf('%u', ($ipLong & $mask) | (~$mask & 0xFFFFFFFF));
                    $bounds[] = [$net, $bcast];
                }
            } elseif (str_contains($seg, '-')) {
                [$sIp, $eIp] = explode('-', $seg, 2);
                $sIp = trim($sIp);
                $eIp = trim($eIp);
                if (filter_var($sIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && filter_var($eIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    $sF = (float)sprintf('%u', ip2long($sIp));
                    $eF = (float)sprintf('%u', ip2long($eIp));
                    $bounds[] = [min($sF, $eF), max($sF, $eF)];
                }
            } elseif (filter_var($seg, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                $v = (float)sprintf('%u', ip2long($seg));
                $bounds[] = [$v, $v];
            }
        }
        return $bounds;
    }

    /**
     * Collect all occupied IP subnets & pools on a router for conflict detection and clean IP suggestion.
     */
    private static function buildOccupiedIpRanges(array $addresses, array $pools, array $dhcpNetworks): array {
        $occupied = [];
        foreach ($addresses as $ad) {
            $cidr = trim((string)($ad['address'] ?? ''));
            $iface = trim((string)($ad['interface'] ?? ''));
            foreach (self::extractIpBounds($cidr) as [$s, $e]) {
                $occupied[] = [
                    'source' => 'address',
                    'label' => "Interface {$iface} ({$cidr})",
                    'rangeText' => $cidr,
                    'interfaceName' => $iface,
                    'poolName' => null,
                    'start' => $s,
                    'end' => $e,
                ];
            }
        }
        foreach ($pools as $pl) {
            $pname = trim((string)($pl['name'] ?? ''));
            $ranges = trim((string)($pl['ranges'] ?? ''));
            foreach (self::extractIpBounds($ranges) as [$s, $e]) {
                $occupied[] = [
                    'source' => 'pool',
                    'label' => "Pool {$pname} ({$ranges})",
                    'rangeText' => $ranges,
                    'interfaceName' => null,
                    'poolName' => $pname,
                    'start' => $s,
                    'end' => $e,
                ];
            }
        }
        foreach ($dhcpNetworks as $dn) {
            $cidr = trim((string)($dn['address'] ?? ''));
            foreach (self::extractIpBounds($cidr) as [$s, $e]) {
                $occupied[] = [
                    'source' => 'dhcp',
                    'label' => "DHCP Network ({$cidr})",
                    'rangeText' => $cidr,
                    'interfaceName' => null,
                    'poolName' => null,
                    'start' => $s,
                    'end' => $e,
                ];
            }
        }
        return $occupied;
    }

    /**
     * Find any overlap between target bounds and router's occupied IP ranges (ignoring same interface/pool on reconfigure).
     */
    private static function findSubnetConflict(
        array $targetBounds,
        array $occupied,
        ?string $ignoreInterface = null,
        ?string $ignorePoolName = null,
        ?string $ignoreNetworkCidr = null
    ): ?array {
        foreach ($targetBounds as [$ts, $te]) {
            foreach ($occupied as $occ) {
                if ($ignoreInterface !== null && $occ['source'] === 'address' && strcasecmp((string)$occ['interfaceName'], $ignoreInterface) === 0) {
                    continue;
                }
                if ($ignorePoolName !== null && $occ['source'] === 'pool' && strcasecmp((string)$occ['poolName'], $ignorePoolName) === 0) {
                    continue;
                }
                if ($ignoreNetworkCidr !== null && $occ['source'] === 'dhcp' && strcasecmp((string)$occ['rangeText'], $ignoreNetworkCidr) === 0) {
                    continue;
                }
                if ($ts <= $occ['end'] && $occ['start'] <= $te) {
                    return $occ;
                }
            }
        }
        return null;
    }

    /**
     * Pick a completely unused private IP subnet & pool name that does not overlap anything on the router.
     */
    private static function suggestConflictFreeSubnet(array $occupied, array $existingPools): array {
        $candidates = [
            '10.55.0.1/22', '10.66.0.1/22', '10.77.0.1/22', '10.88.0.1/22',
            '10.99.0.1/22', '10.120.0.1/22', '10.150.0.1/22', '10.180.0.1/22', '10.210.0.1/22',
            '172.24.0.1/22', '172.25.0.1/22', '172.26.0.1/22', '172.27.0.1/22', '172.28.0.1/22',
            '192.168.55.1/24', '192.168.66.1/24', '192.168.77.1/24', '192.168.99.1/24',
            '192.168.144.1/24', '192.168.188.1/24', '192.168.222.1/24',
        ];

        $chosenSpec = null;
        foreach ($candidates as $cand) {
            $spec = self::parseHotspotSubnetSpec($cand);
            $bounds = [[(float)$spec['networkStartLong'], (float)$spec['networkEndLong']]];
            if (self::findSubnetConflict($bounds, $occupied) === null) {
                $chosenSpec = $spec;
                break;
            }
        }
        if ($chosenSpec === null) {
            // Dynamic sweep across 10.128..250.0/22
            for ($oct = 130; $oct <= 250; $oct += 4) {
                $spec = self::parseHotspotSubnetSpec("10.{$oct}.0.1/22");
                $bounds = [[(float)$spec['networkStartLong'], (float)$spec['networkEndLong']]];
                if (self::findSubnetConflict($bounds, $occupied) === null) {
                    $chosenSpec = $spec;
                    break;
                }
            }
        }
        if ($chosenSpec === null) {
            $chosenSpec = self::parseHotspotSubnetSpec('10.240.0.1/22');
        }

        // Choose unique pool name too
        $poolNames = [];
        foreach ($existingPools as $pl) {
            $poolNames[strtolower(trim((string)($pl['name'] ?? '')))] = true;
        }
        $poolName = 'mugdho-hs-pool';
        $idx = 2;
        while (isset($poolNames[strtolower($poolName)])) {
            $poolName = "mugdho-hs-pool-{$idx}";
            $idx++;
        }

        return [
            'gatewayCidr' => $chosenSpec['gatewayCidr'],
            'networkCidr' => $chosenSpec['networkCidr'],
            'poolRange' => $chosenSpec['poolRange'],
            'poolName' => $poolName,
        ];
    }

    /**
     * Detect whether RouterBOARD uses flash/hotspot or hotspot directory (ROS v6 & ROS v7 safe).
     * Checks Hotspot profiles and flash storage BEFORE non-flash 'hotspot' directory.
     */
    private static function detectHtmlDirectory(object $api): string {
        try {
            $hsProfs = $api->comm('/ip/hotspot/profile/print');
            if (is_array($hsProfs)) {
                foreach ($hsProfs as $hp) {
                    $hd = trim((string)($hp['html-directory'] ?? ''));
                    if ($hd !== '' && str_contains(strtolower($hd), 'flash/')) {
                        return rtrim($hd, '/');
                    }
                }
            }
            $files = $api->comm('/file/print');
            if (is_array($files)) {
                foreach ($files as $f) {
                    $name = strtolower(trim((string)($f['name'] ?? '')));
                    if ($name === 'flash/hotspot' || $name === 'flash/hotspot/login.html') {
                        return 'flash/hotspot';
                    }
                }
                foreach ($files as $f) {
                    $name = strtolower(trim((string)($f['name'] ?? '')));
                    if ($name === 'flash' || str_starts_with($name, 'flash/')) {
                        return 'flash/hotspot';
                    }
                }
                foreach ($files as $f) {
                    $name = strtolower(trim((string)($f['name'] ?? '')));
                    if ($name === 'hotspot' || $name === 'hotspot/login.html') {
                        return 'hotspot';
                    }
                }
            }
        } catch (\Throwable $ignore) {}
        return 'hotspot';
    }

    /**
     * Push all Hotspot HTML templates (login.html, alogin.html, status.html, logout.html, error.html)
     * in a single ROS6/ROS7 REST/FTP pass. Returns true when login.html succeeds.
     */
    private static function pushHotspotFilesToRouter(
        object $api,
        array $filesMap,
        string $htmlDir,
        ?string $serverId = null,
        ?array $router = null
    ): bool {
        $dirClean = rtrim($htmlDir, '/');
        $allFiles = $api->comm('/file/print');
        $hasLogin = false;
        if (is_array($allFiles)) {
            foreach ($allFiles as $f) {
                if (strcasecmp(trim((string)($f['name'] ?? '')), $dirClean . '/login.html') === 0) {
                    $hasLogin = true;
                    break;
                }
            }
        }
        if (!$hasLogin && $serverId !== null) {
            $api->comm('/ip/hotspot/reset-html', ['=numbers=' . $serverId]);
            $allFiles = $api->comm('/file/print');
        }

        $fileIdByLowerPath = [];
        if (is_array($allFiles)) {
            foreach ($allFiles as $f) {
                if (!empty($f['name']) && !empty($f['.id'])) {
                    $fileIdByLowerPath[strtolower(trim((string)$f['name']))] = (string)$f['.id'];
                }
            }
        }

        // Open REST helper once when connected via RouterOS v7 Binary API
        $restClient = null;
        if ($router !== null && !($api instanceof MikrotikRestClient)) {
            $ip = trim((string)($router['management_ip'] ?? ''));
            $user = (string)($router['api_username'] ?? '');
            $pass = (string)($router['api_password'] ?? '');
            if ($ip !== '' && $user !== '') {
                $candidates = [];
                $services = $api->comm('/ip/service/print');
                if (is_array($services)) {
                    foreach ($services as $svc) {
                        $sname = strtolower(trim((string)($svc['name'] ?? '')));
                        $disabled = (($svc['disabled'] ?? 'false') === 'true');
                        $sport = (int)($svc['port'] ?? 0);
                        if (!$disabled && $sport > 0 && in_array($sname, ['www', 'www-ssl'], true)) {
                            $candidates[] = [$sport, $sname === 'www-ssl' ? 'https' : 'http'];
                        }
                    }
                }
                $webPort = (int)($router['web_port'] ?? 0);
                if ($webPort > 0) {
                    $candidates[] = [$webPort, $webPort === 443 ? 'https' : 'http'];
                }
                foreach ($candidates as [$rPort, $rProto]) {
                    $rc = new MikrotikRestClient($ip, $rPort, $user, $pass, $rProto);
                    if ($rc->connect($ip, $user, $pass, $rPort, $rProto)) {
                        $restClient = $rc;
                        break;
                    }
                }
            }
        }

        $loginOk = false;
        foreach ($filesMap as $filename => $content) {
            $targetPath = $dirClean . '/' . $filename;
            $expectedLen = strlen($content);
            $existingId = $fileIdByLowerPath[strtolower($targetPath)] ?? null;
            $uploaded = false;

            try {
                // 1. Direct /file/set (ROS v6 binary API or direct REST client)
                if ($existingId !== null) {
                    $setRes = $api->comm('/file/set', ['=.id=' . $existingId, '=contents=' . $content]);
                    if (self::getRouterCmdError($api, $setRes) === '') {
                        $v = $api->comm('/file/print', ['?name' => $targetPath]);
                        if (is_array($v) && !empty($v[0]) && (int)($v[0]['size'] ?? 0) === $expectedLen) {
                            $uploaded = true;
                        }
                    }
                }

                // 2. Direct /file/add when using MikrotikRestClient
                if (!$uploaded && ($api instanceof MikrotikRestClient)) {
                    if ($existingId !== null) {
                        $api->comm('/file/remove', ['=.id=' . $existingId]);
                    }
                    $addRes = $api->comm('/file/add', ['=name=' . $targetPath, '=contents=' . $content]);
                    if (self::getRouterCmdError($api, $addRes) === '') {
                        $uploaded = true;
                    }
                }

                // 3. Shared REST client fallback for ROS v7 binary API
                if (!$uploaded && $restClient !== null) {
                    if ($existingId !== null) {
                        $api->comm('/file/remove', ['=.id=' . $existingId]);
                    }
                    $addRes = $restClient->comm('/file/add', ['=name=' . $targetPath, '=contents=' . $content]);
                    if (self::getRouterCmdError($restClient, $addRes) === '') {
                        $v = $api->comm('/file/print', ['?name' => $targetPath]);
                        if (is_array($v) && !empty($v[0]) && (int)($v[0]['size'] ?? 0) === $expectedLen) {
                            $uploaded = true;
                        }
                    }
                }
            } catch (\Throwable $ignore) {}

            if ($filename === 'login.html') {
                $loginOk = $uploaded;
            }
        }
        return $loginOk;
    }

    /**
     * Push login.html cleanly on both RouterOS v6 (/file/set) and RouterOS v7 (REST PUT /rest/file or FTP fallback),
     * preserving existing file if upload isn't possible on the router.
     */
    private static function pushLoginHtmlToRouter(
        object $api,
        string $loginHtml,
        string $htmlDir,
        ?string $serverId = null,
        ?array $router = null
    ): bool {
        return self::pushHotspotFilesToRouter($api, ['login.html' => $loginHtml], $htmlDir, $serverId, $router);
    }

    /**
     * Inspect live router state (interfaces, pools, DHCP, Hotspot servers & profiles) for Dedicated Hotspot Setup.
     */
    public static function inspectRouterHotspotSetup(PDO $db, array $router, int $tenantId): array {
        $portalUrl = self::buildPortalUrl($tenantId, (int)$router['network_device_id'], (string)($router['management_ip'] ?? ''));
        $stmtT = $db->prepare("SELECT tenant_name, support_phone, business_phone FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtT->execute(['tid' => $tenantId]);
        $tRow = $stmtT->fetch(PDO::FETCH_ASSOC) ?: [];
        $loginHtml = self::buildHotspotLoginHtml(
            $portalUrl,
            trim((string)($tRow['tenant_name'] ?? 'WiFi Hotspot')),
            trim((string)($tRow['support_phone'] ?: $tRow['business_phone'] ?: ''))
        );

        $api = MikrotikSyncService::connect($router, 4);
        if (!$api) {
            return [
                'routerConnected' => false,
                'rosVersion' => null,
                'isRos7' => false,
                'boardName' => null,
                'interfaces' => [],
                'addresses' => [],
                'pools' => [],
                'dhcpServers' => [],
                'hotspotServers' => [],
                'hotspotProfiles' => [],
                'routerUserProfiles' => [],
                'occupiedSubnets' => [],
                'suggestedSubnet' => [
                    'gatewayCidr' => '10.55.0.1/22',
                    'networkCidr' => '10.55.0.0/22',
                    'poolRange' => '10.55.0.2-10.55.3.254',
                    'poolName' => 'mugdho-hs-pool',
                ],
                'portalUrl' => $portalUrl,
                'loginHtml' => $loginHtml,
                'loginHtmlPresent' => false,
                'loginHtmlConnected' => false,
                'loginHtmlPath' => null,
                'blockRouterSharing' => false,
                'message' => "Router '{$router['device_name']}' is currently unreachable.",
            ];
        }

        try {
            $resPrint = $api->comm('/system/resource/print');
            $sysRes = is_array($resPrint) && !empty($resPrint[0]) ? $resPrint[0] : [];
            $rosVersion = (string)($sysRes['version'] ?? '');
            $boardName = (string)($sysRes['board-name'] ?? '');
            $isRos7 = str_starts_with(trim($rosVersion), '7.');

            $pppoeIfaceMap = [];
            try {
                $pppoeServers = $api->comm('/interface/pppoe-server/server/print');
                if (is_array($pppoeServers)) {
                    foreach ($pppoeServers as $ps) {
                        $pi = strtolower(trim((string)($ps['interface'] ?? '')));
                        if ($pi !== '') $pppoeIfaceMap[$pi] = true;
                    }
                }
            } catch (\Throwable $ignore) {}

            $rawIfaces = $api->comm('/interface/print');
            $interfaces = [];
            $excludedTypes = [
                'pppoe-in', 'pppoe-out', 'sstp-in', 'sstp-out', 'ovpn-in', 'ovpn-out',
                'l2tp-in', 'l2tp-out', 'pptp-in', 'pptp-out', 'wg', 'wireguard',
                'gre-tunnel', 'eoip-tunnel', 'ipip-tunnel', '6to4-tunnel',
            ];
            if (is_array($rawIfaces)) {
                foreach ($rawIfaces as $if) {
                    $name = trim((string)($if['name'] ?? ''));
                    if ($name === '' || str_starts_with($name, '<')) continue;
                    $type = strtolower((string)($if['type'] ?? 'ether'));
                    $nameLower = strtolower($name);
                    if (
                        in_array($type, $excludedTypes, true) ||
                        str_contains($nameLower, 'pppoe') ||
                        isset($pppoeIfaceMap[$nameLower])
                    ) {
                        continue;
                    }
                    $interfaces[] = [
                        'name' => $name,
                        'type' => (string)($if['type'] ?? 'ether'),
                        'running' => (($if['running'] ?? 'false') === 'true'),
                        'disabled' => (($if['disabled'] ?? 'false') === 'true'),
                        'mac' => (string)($if['mac-address'] ?? ''),
                    ];
                }
            }

            $rawAddrs = $api->comm('/ip/address/print');
            $addresses = [];
            if (is_array($rawAddrs)) {
                foreach ($rawAddrs as $a) {
                    $addresses[] = [
                        'address' => (string)($a['address'] ?? ''),
                        'network' => (string)($a['network'] ?? ''),
                        'interface' => (string)($a['interface'] ?? ''),
                        'disabled' => (($a['disabled'] ?? 'false') === 'true'),
                    ];
                }
            }

            $rawPools = $api->comm('/ip/pool/print');
            $pools = [];
            if (is_array($rawPools)) {
                foreach ($rawPools as $pl) {
                    $pools[] = [
                        'name' => (string)($pl['name'] ?? ''),
                        'ranges' => (string)($pl['ranges'] ?? ''),
                    ];
                }
            }

            $rawDhcp = $api->comm('/ip/dhcp-server/print');
            $dhcpServers = [];
            if (is_array($rawDhcp)) {
                foreach ($rawDhcp as $dh) {
                    $dhcpServers[] = [
                        'name' => (string)($dh['name'] ?? ''),
                        'interface' => (string)($dh['interface'] ?? ''),
                        'addressPool' => (string)($dh['address-pool'] ?? ''),
                        'disabled' => (($dh['disabled'] ?? 'false') === 'true'),
                    ];
                }
            }

            $rawHs = $api->comm('/ip/hotspot/print');
            $hotspotServers = [];
            if (is_array($rawHs)) {
                foreach ($rawHs as $hs) {
                    $hotspotServers[] = [
                        'id' => (string)($hs['.id'] ?? ''),
                        'name' => (string)($hs['name'] ?? ''),
                        'interface' => (string)($hs['interface'] ?? ''),
                        'addressPool' => (string)($hs['address-pool'] ?? ''),
                        'profile' => (string)($hs['profile'] ?? ''),
                        'addressesPerMac' => (string)($hs['addresses-per-mac'] ?? '1'),
                        'idleTimeout' => (string)($hs['idle-timeout'] ?? '5m'),
                        'disabled' => (($hs['disabled'] ?? 'false') === 'true'),
                    ];
                }
            }

            $rawHsProfs = $api->comm('/ip/hotspot/profile/print');
            $hotspotProfiles = [];
            if (is_array($rawHsProfs)) {
                foreach ($rawHsProfs as $hp) {
                    $hotspotProfiles[] = [
                        'name' => (string)($hp['name'] ?? ''),
                        'hotspotAddress' => (string)($hp['hotspot-address'] ?? ''),
                        'dnsName' => (string)($hp['dns-name'] ?? ''),
                        'htmlDirectory' => (string)($hp['html-directory'] ?? 'hotspot'),
                        'loginBy' => (string)($hp['login-by'] ?? ''),
                    ];
                }
            }

            $rawUserProfs = $api->comm('/ip/hotspot/user/profile/print');
            $routerUserProfiles = [];
            if (is_array($rawUserProfs)) {
                foreach ($rawUserProfs as $up) {
                    if (!empty($up['name'])) {
                        $routerUserProfiles[] = (string)$up['name'];
                    }
                }
            }

            $rawDhcpNets = $api->comm('/ip/dhcp-server/network/print');
            self::setRouterHotspotConfigured($db, (int)$router['network_device_id'], !empty($hotspotServers));
            $dhcpNetworks = is_array($rawDhcpNets) ? $rawDhcpNets : [];
            $occupied = self::buildOccupiedIpRanges($addresses, $pools, $dhcpNetworks);
            $suggested = self::suggestConflictFreeSubnet($occupied, $pools);

            // Strictly filter exposed UI lists to Hotspot-only items (never expose PPPoE pools/interfaces)
            $hsIfaceSet = [];
            $hsPoolSet = [];
            foreach ($hotspotServers as $hs) {
                if (!empty($hs['interface'])) $hsIfaceSet[strtolower(trim($hs['interface']))] = true;
                if (!empty($hs['addressPool'])) $hsPoolSet[strtolower(trim($hs['addressPool']))] = true;
            }
            $hotspotAddresses = array_values(array_filter(
                $addresses,
                fn($a) => isset($hsIfaceSet[strtolower(trim((string)($a['interface'] ?? '')))])
            ));
            $hotspotPools = array_values(array_filter($pools, function ($pl) use ($hsPoolSet) {
                $pn = strtolower(trim((string)($pl['name'] ?? '')));
                if ($pn === '') return false;
                return isset($hsPoolSet[$pn]) || str_contains($pn, 'hotspot') || str_contains($pn, '-hs-');
            }));
            $hotspotDhcpServers = array_values(array_filter(
                $dhcpServers,
                fn($dh) => isset($hsIfaceSet[strtolower(trim((string)($dh['interface'] ?? '')))])
                    || isset($hsPoolSet[strtolower(trim((string)($dh['addressPool'] ?? '')))])
            ));

            // Keep conflict check comprehensive while sanitizing non-Hotspot labels so PPPoE pool names never show in UI
            $sanitizedOccupied = array_map(function ($occ) use ($hsPoolSet, $hsIfaceSet) {
                $isHs = ($occ['source'] === 'pool' && isset($hsPoolSet[strtolower((string)$occ['poolName'])]))
                    || ($occ['source'] === 'address' && isset($hsIfaceSet[strtolower((string)$occ['interfaceName'])]));
                if (!$isHs) {
                    $occ['label'] = "Existing Router Subnet ({$occ['rangeText']})";
                }
                return $occ;
            }, $occupied);

            // Inspect whether login.html already exists on router & points to our Captive Portal
            $loginHtmlPresent = false;
            $loginHtmlConnected = false;
            $loginHtmlPath = null;
            try {
                $htmlDir = self::detectHtmlDirectory($api);
                $candidatePaths = array_unique([
                    rtrim($htmlDir, '/') . '/login.html',
                    'hotspot/login.html',
                    'flash/hotspot/login.html',
                ]);
                $allFiles = $api->comm('/file/print');
                if (is_array($allFiles)) {
                    foreach ($allFiles as $fl) {
                        $fn = trim((string)($fl['name'] ?? ''));
                        foreach ($candidatePaths as $cp) {
                            if (strcasecmp($fn, $cp) === 0) {
                                $loginHtmlPresent = true;
                                $loginHtmlPath = $fn;
                                $contents = (string)($fl['contents'] ?? '');
                                $fileSize = (int)($fl['size'] ?? 0);
                                if ($contents === '') {
                                    $one = $api->comm('/file/print', ['?name' => $fn]);
                                    $contents = (string)($one[0]['contents'] ?? '');
                                    $fileSize = max($fileSize, (int)($one[0]['size'] ?? 0));
                                }
                                if (
                                    ($contents !== '' && (str_contains($contents, $portalUrl) || str_contains($contents, "/hotspot-portal/{$tenantId}/"))) ||
                                    ($fileSize > 0 && $fileSize === strlen($loginHtml))
                                ) {
                                    $loginHtmlConnected = true;
                                }
                                break 2;
                            }
                        }
                    }
                }
            } catch (\Throwable $ignore) {}

            $blockRouterSharing = false;
            try {
                $mangles = $api->comm('/ip/firewall/mangle/print');
                if (is_array($mangles)) {
                    foreach ($mangles as $mg) {
                        if (($mg['disabled'] ?? 'false') === 'true') continue;
                        $cmt = trim((string)($mg['comment'] ?? ''));
                        $act = strtolower(trim((string)($mg['action'] ?? '')));
                        $nttl = strtolower(trim((string)($mg['new-ttl'] ?? '')));
                        if (
                            $cmt === 'Mugdho Hotspot Anti-Share TTL1' ||
                            ($act === 'change-ttl' && ($nttl === 'set:1' || $nttl === '1') && ($mg['chain'] ?? '') === 'postrouting')
                        ) {
                            $blockRouterSharing = true;
                            break;
                        }
                    }
                }
            } catch (\Throwable $ignore) {}

            return [
                'routerConnected' => true,
                'rosVersion' => $rosVersion,
                'isRos7' => $isRos7,
                'boardName' => $boardName,
                'interfaces' => $interfaces,
                'addresses' => $hotspotAddresses,
                'pools' => $hotspotPools,
                'dhcpServers' => $hotspotDhcpServers,
                'hotspotServers' => $hotspotServers,
                'hotspotProfiles' => $hotspotProfiles,
                'routerUserProfiles' => $routerUserProfiles,
                'occupiedSubnets' => $sanitizedOccupied,
                'suggestedSubnet' => $suggested,
                'portalUrl' => $portalUrl,
                'loginHtml' => $loginHtml,
                'loginHtmlPresent' => $loginHtmlPresent,
                'loginHtmlConnected' => $loginHtmlConnected,
                'loginHtmlPath' => $loginHtmlPath,
                'blockRouterSharing' => $blockRouterSharing,
                'message' => 'Router state loaded',
            ];
        } finally {
            $api->disconnect();
        }
    }

    /**
     * Full zero-Winbox Hotspot Server setup (Interface, IP, Pool, DHCP, DNS, NAT, Hotspot Server, Walled-Garden & Portal)
     * compatible with RouterOS v6 and RouterOS v7 latest.
     */
    public static function applyFullHotspotSetup(PDO $db, array $router, int $tenantId, array $input): array {
        $interfaceName = trim((string)($input['interfaceName'] ?? ''));
        $gatewayCidrInput = trim((string)($input['gatewayCidr'] ?? '10.50.0.1/22'));
        $poolName = preg_replace('/[^a-zA-Z0-9_-]/', '', trim((string)($input['poolName'] ?? 'mugdho-hs-pool'))) ?: 'mugdho-hs-pool';
        $customPoolRange = trim((string)($input['poolRange'] ?? ''));
        $serverName = preg_replace('/[^a-zA-Z0-9_-]/', '', trim((string)($input['serverName'] ?? 'mugdho-hotspot'))) ?: 'mugdho-hotspot';
        $profileName = preg_replace('/[^a-zA-Z0-9_-]/', '', trim((string)($input['profileName'] ?? ($serverName . '-prof')))) ?: ($serverName . '-prof');
        $dnsName = trim((string)($input['dnsName'] ?? 'wifi.mugdho.net'));
        $dnsServers = trim((string)($input['dnsServers'] ?? '8.8.8.8,1.1.1.1')) ?: '8.8.8.8,1.1.1.1';
        $addressesPerMac = max(1, min(10, (int)($input['addressesPerMac'] ?? 1)));
        $idleTimeout = trim((string)($input['idleTimeout'] ?? '5m')) ?: '5m';
        $keepaliveTimeout = trim((string)($input['keepaliveTimeout'] ?? '2m')) ?: '2m';
        $cookieLifetime = trim((string)($input['cookieLifetime'] ?? '3d')) ?: '3d';
        $createDhcp = !isset($input['createDhcp']) || (bool)$input['createDhcp'];
        $enableMasquerade = !isset($input['enableMasquerade']) || (bool)$input['enableMasquerade'];
        $setupPortal = !isset($input['setupPortal']) || (bool)$input['setupPortal'];
        $blockRouterSharing = !isset($input['blockRouterSharing']) || (bool)$input['blockRouterSharing'];

        if ($interfaceName === '') {
            throw new \InvalidArgumentException('Please select a target Router Interface for Hotspot.');
        }

        $netSpec = self::parseHotspotSubnetSpec($gatewayCidrInput, $customPoolRange !== '' ? $customPoolRange : null);
        $gatewayIp = $netSpec['gatewayIp'];
        $gatewayCidr = $netSpec['gatewayCidr'];
        $networkCidr = $netSpec['networkCidr'];
        $poolRange = $netSpec['poolRange'];

        $portalUrl = self::buildPortalUrl($tenantId, (int)$router['network_device_id'], (string)($router['management_ip'] ?? ''));
        $portalHost = parse_url($portalUrl, PHP_URL_HOST) ?: '';

        $stmtT = $db->prepare("SELECT tenant_name, support_phone, business_phone FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtT->execute(['tid' => $tenantId]);
        $tRow = $stmtT->fetch(PDO::FETCH_ASSOC) ?: [];
        $loginHtml = self::buildHotspotLoginHtml(
            $portalUrl,
            trim((string)($tRow['tenant_name'] ?? 'WiFi Hotspot')),
            trim((string)($tRow['support_phone'] ?: $tRow['business_phone'] ?: ''))
        );

        $api = MikrotikSyncService::connect($router, 6);
        if (!$api) {
            return [
                'success' => false,
                'routerConnected' => false,
                'portalUrl' => $portalUrl,
                'loginHtml' => $loginHtml,
                'steps' => [],
                'message' => "Could not connect to router '{$router['device_name']}'.",
            ];
        }

        $steps = [];
        $pushedFile = false;
        try {
            // 0. Strict IP Conflict Guard against existing router interfaces, IP pools, and DHCP networks
            $curAddrs = $api->comm('/ip/address/print');
            $curPools = $api->comm('/ip/pool/print');
            $curDhcpNets = $api->comm('/ip/dhcp-server/network/print');
            $occupied = self::buildOccupiedIpRanges(
                is_array($curAddrs) ? $curAddrs : [],
                is_array($curPools) ? $curPools : [],
                is_array($curDhcpNets) ? $curDhcpNets : []
            );
            $targetBounds = array_merge(
                [[(float)$netSpec['networkStartLong'], (float)$netSpec['networkEndLong']]],
                $netSpec['poolBounds'] ?? []
            );
            $conflict = self::findSubnetConflict($targetBounds, $occupied, $interfaceName, $poolName, $networkCidr);
            if ($conflict !== null) {
                throw new \InvalidArgumentException("IP conflict detected with {$conflict['label']}. Please choose a different non-overlapping subnet.");
            }

            // 1. IP Pool (/ip/pool)
            $pools = $api->comm('/ip/pool/print', ['?name' => $poolName]);
            if (!empty($pools[0]['.id'])) {
                $api->comm('/ip/pool/set', ['=.id=' . $pools[0]['.id'], '=ranges=' . $poolRange]);
                $steps[] = "IP Pool '{$poolName}' updated ({$poolRange})";
            } else {
                $api->comm('/ip/pool/add', ['=name=' . $poolName, '=ranges=' . $poolRange]);
                $steps[] = "IP Pool '{$poolName}' created ({$poolRange})";
            }

            // 2. Interface IP Address (/ip/address)
            $addrs = $api->comm('/ip/address/print', ['?interface' => $interfaceName]);
            $hasIpOnIface = false;
            if (is_array($addrs)) {
                foreach ($addrs as $ad) {
                    if (($ad['address'] ?? '') === $gatewayCidr || str_starts_with((string)($ad['address'] ?? ''), $gatewayIp . '/')) {
                        $hasIpOnIface = true;
                        break;
                    }
                }
            }
            if (!$hasIpOnIface) {
                $api->comm('/ip/address/add', [
                    '=address=' . $gatewayCidr,
                    '=interface=' . $interfaceName,
                    '=comment=Mugdho Hotspot Gateway',
                ]);
                $steps[] = "Gateway IP {$gatewayCidr} assigned on {$interfaceName}";
            } else {
                $steps[] = "Gateway IP {$gatewayCidr} already present on {$interfaceName}";
            }

            // 3. DHCP Network & Server
            if ($createDhcp) {
                $nets = $api->comm('/ip/dhcp-server/network/print', ['?address' => $networkCidr]);
                if (!empty($nets[0]['.id'])) {
                    $api->comm('/ip/dhcp-server/network/set', [
                        '=.id=' . $nets[0]['.id'],
                        '=gateway=' . $gatewayIp,
                        '=dns-server=' . $dnsServers,
                    ]);
                } else {
                    $api->comm('/ip/dhcp-server/network/add', [
                        '=address=' . $networkCidr,
                        '=gateway=' . $gatewayIp,
                        '=dns-server=' . $dnsServers,
                        '=comment=Mugdho Hotspot Network',
                    ]);
                }

                $dhcps = $api->comm('/ip/dhcp-server/print', ['?interface' => $interfaceName]);
                if (!empty($dhcps[0]['.id'])) {
                    $api->comm('/ip/dhcp-server/set', [
                        '=.id=' . $dhcps[0]['.id'],
                        '=address-pool=' . $poolName,
                        '=disabled=no',
                    ]);
                    $steps[] = "DHCP Server updated on {$interfaceName} (pool: {$poolName})";
                } else {
                    $api->comm('/ip/dhcp-server/add', [
                        '=name=dhcp-' . $serverName,
                        '=interface=' . $interfaceName,
                        '=address-pool=' . $poolName,
                        '=lease-time=1h',
                        '=disabled=no',
                    ]);
                    $steps[] = "DHCP Server 'dhcp-{$serverName}' created on {$interfaceName}";
                }
            }

            // 4. DNS Remote Requests (critical for captive portal popup detection)
            try {
                $dnsInfo = $api->comm('/ip/dns/print');
                $curDns = is_array($dnsInfo) && !empty($dnsInfo[0]['servers']) ? trim((string)$dnsInfo[0]['servers']) : '';
                $dnsParams = ['=allow-remote-requests=yes'];
                if ($curDns === '') {
                    $dnsParams[] = '=servers=' . $dnsServers;
                }
                $api->comm('/ip/dns/set', $dnsParams);
                $steps[] = "DNS allow-remote-requests enabled";
            } catch (\Throwable $ignore) {}

            // 5. NAT Masquerade for Hotspot subnet
            if ($enableMasquerade) {
                $nats = $api->comm('/ip/firewall/nat/print', ['?chain' => 'srcnat']);
                $hasNat = false;
                if (is_array($nats)) {
                    foreach ($nats as $nt) {
                        if (($nt['src-address'] ?? '') === $networkCidr && ($nt['action'] ?? '') === 'masquerade') {
                            $hasNat = true;
                            break;
                        }
                    }
                }
                if (!$hasNat) {
                    $api->comm('/ip/firewall/nat/add', [
                        '=chain=srcnat',
                        '=src-address=' . $networkCidr,
                        '=action=masquerade',
                        '=comment=Mugdho Hotspot NAT',
                    ]);
                    $steps[] = "NAT Masquerade rule added for {$networkCidr}";
                } else {
                    $steps[] = "NAT Masquerade rule already exists for {$networkCidr}";
                }
            }

            // 5.5 Anti-Share Secondary Router Protection (Mangle postrouting TTL = 1 on Hotspot interface)
            try {
                $existingMangles = $api->comm('/ip/firewall/mangle/print');
                $managedMangleId = null;
                if (is_array($existingMangles)) {
                    foreach ($existingMangles as $mg) {
                        if (trim((string)($mg['comment'] ?? '')) === 'Mugdho Hotspot Anti-Share TTL1' && !empty($mg['.id'])) {
                            $managedMangleId = (string)$mg['.id'];
                            break;
                        }
                    }
                }
                if ($blockRouterSharing) {
                    $mangleBase = [
                        '=chain=postrouting',
                        '=out-interface=' . $interfaceName,
                        '=action=change-ttl',
                        '=passthrough=yes',
                        '=disabled=no',
                        '=comment=Mugdho Hotspot Anti-Share TTL1',
                    ];
                    if ($managedMangleId !== null) {
                        $mRes = $api->comm('/ip/firewall/mangle/set', array_merge(['=.id=' . $managedMangleId, '=new-ttl=set:1'], $mangleBase));
                        if (self::getRouterCmdError($api, $mRes) !== '') {
                            $api->comm('/ip/firewall/mangle/set', array_merge(['=.id=' . $managedMangleId, '=new-ttl=1'], $mangleBase));
                        }
                        $steps[] = "Anti-Share Router Block (TTL=1) updated on {$interfaceName}";
                    } else {
                        $mRes = $api->comm('/ip/firewall/mangle/add', array_merge(['=new-ttl=set:1'], $mangleBase));
                        if (self::getRouterCmdError($api, $mRes) !== '') {
                            $api->comm('/ip/firewall/mangle/add', array_merge(['=new-ttl=1'], $mangleBase));
                        }
                        $steps[] = "Anti-Share Router Block (TTL=1) enabled on {$interfaceName}";
                    }
                } elseif ($managedMangleId !== null) {
                    $api->comm('/ip/firewall/mangle/remove', ['=.id=' . $managedMangleId]);
                    $steps[] = "Anti-Share Router Block (TTL=1) removed";
                }
            } catch (\Throwable $ignore) {}

            // 6. Hotspot Server Profile (ROS 6 + ROS 7 latest safe)
            $htmlDir = self::detectHtmlDirectory($api);
            $hsProfs = $api->comm('/ip/hotspot/profile/print', ['?name' => $profileName]);
            $profCore = [
                '=hotspot-address=' . $gatewayIp,
                '=html-directory=' . $htmlDir,
                '=http-cookie-lifetime=' . $cookieLifetime,
            ];
            if ($dnsName !== '') {
                $profCore[] = '=dns-name=' . $dnsName;
            }
            $loginWithMacCookie = '=login-by=cookie,http-chap,http-pap,mac-cookie';
            $loginUniversal = '=login-by=cookie,http-chap,http-pap';

            if (!empty($hsProfs[0]['.id'])) {
                $pId = $hsProfs[0]['.id'];
                $r1 = $api->comm('/ip/hotspot/profile/set', array_merge(['=.id=' . $pId, $loginWithMacCookie], $profCore));
                if (is_array($r1) && isset($r1['error'])) {
                    $api->comm('/ip/hotspot/profile/set', array_merge(['=.id=' . $pId, $loginUniversal], $profCore));
                }
                $steps[] = "Hotspot Server Profile '{$profileName}' updated ({$htmlDir})";
            } else {
                $r1 = $api->comm('/ip/hotspot/profile/add', array_merge(['=name=' . $profileName, $loginWithMacCookie], $profCore));
                if (is_array($r1) && isset($r1['error'])) {
                    $api->comm('/ip/hotspot/profile/add', array_merge(['=name=' . $profileName, $loginUniversal], $profCore));
                }
                $steps[] = "Hotspot Server Profile '{$profileName}' created ({$htmlDir})";
            }

            // 7. Hotspot Server instance on interface
            $hsServers = $api->comm('/ip/hotspot/print');
            $matchedServerId = null;
            if (is_array($hsServers)) {
                foreach ($hsServers as $hs) {
                    if (strcasecmp((string)($hs['name'] ?? ''), $serverName) === 0 || ($hs['interface'] ?? '') === $interfaceName) {
                        $matchedServerId = (string)$hs['.id'];
                        break;
                    }
                }
            }
            $hsParams = [
                '=name=' . $serverName,
                '=interface=' . $interfaceName,
                '=address-pool=' . $poolName,
                '=profile=' . $profileName,
                '=addresses-per-mac=' . $addressesPerMac,
                '=idle-timeout=' . $idleTimeout,
                '=keepalive-timeout=' . $keepaliveTimeout,
                '=disabled=no',
            ];
            if ($matchedServerId !== null) {
                $api->comm('/ip/hotspot/set', array_merge(['=.id=' . $matchedServerId], $hsParams));
                $steps[] = "Hotspot Server '{$serverName}' updated on {$interfaceName}";
            } else {
                $api->comm('/ip/hotspot/add', $hsParams);
                $steps[] = "Hotspot Server '{$serverName}' created on {$interfaceName}";
                $reHs = $api->comm('/ip/hotspot/print', ['?name' => $serverName]);
                if (!empty($reHs[0]['.id'])) {
                    $matchedServerId = (string)$reHs[0]['.id'];
                }
            }

            // 8. Walled-Garden + login.html connected to our server
            if ($setupPortal) {
                $hostsToAllow = array_filter(array_unique([
                    $portalHost,
                    'tokenized.pay.bka.sh',
                    'checkout.pay.bka.sh',
                    'sandbox.sslcommerz.com',
                    'securepay.sslcommerz.com',
                    'engine.shurjopayment.com',
                    'sandbox.shurjopayment.com',
                ]));
                $existingWg = $api->comm('/ip/hotspot/walled-garden/print');
                $existingMap = [];
                if (is_array($existingWg)) {
                    foreach ($existingWg as $w) {
                        if (!empty($w['dst-host'])) {
                            $existingMap[strtolower(trim((string)$w['dst-host']))] = true;
                        }
                    }
                }
                foreach ($hostsToAllow as $host) {
                    $hl = strtolower(trim((string)$host));
                    if ($hl === '' || $hl === 'localhost' || filter_var($hl, FILTER_VALIDATE_IP)) continue;
                    if (!isset($existingMap[$hl])) {
                        $api->comm('/ip/hotspot/walled-garden/add', [
                            '=dst-host=' . $hl,
                            '=action=allow',
                            '=comment=Mugdho Hotspot Portal & PGW',
                        ]);
                    }
                }
                if ($portalHost !== '' && filter_var($portalHost, FILTER_VALIDATE_IP)) {
                    $wgIps = $api->comm('/ip/hotspot/walled-garden/ip/print');
                    $hasIpWg = false;
                    if (is_array($wgIps)) {
                        foreach ($wgIps as $wi) {
                            if (($wi['dst-address'] ?? '') === $portalHost) {
                                $hasIpWg = true;
                                break;
                            }
                        }
                    }
                    if (!$hasIpWg) {
                        $api->comm('/ip/hotspot/walled-garden/ip/add', [
                            '=dst-address=' . $portalHost,
                            '=action=accept',
                            '=comment=Mugdho Portal IP',
                        ]);
                    }
                }
                $pagesBundle = self::buildHotspotPagesBundle(
                    $portalUrl,
                    trim((string)($tRow['tenant_name'] ?? 'WiFi Hotspot')),
                    trim((string)($tRow['support_phone'] ?: $tRow['business_phone'] ?: ''))
                );
                $pushedFile = self::pushHotspotFilesToRouter($api, $pagesBundle, $htmlDir, $matchedServerId, $router);
                $steps[] = $pushedFile
                    ? "Walled-Garden configured & Hotspot pages synced to {$htmlDir}/"
                    : "Walled-Garden configured (download login.html to upload into {$htmlDir}/ if needed)";
            }
        } finally {
            $api->disconnect();
        }

        self::setRouterHotspotConfigured($db, (int)$router['network_device_id'], true);

        return [
            'success' => true,
            'routerConnected' => true,
            'portalUrl' => $portalUrl,
            'pushedLoginHtml' => $pushedFile,
            'loginHtml' => $loginHtml,
            'steps' => $steps,
            'message' => "Hotspot Server '{$serverName}' configured successfully on '{$router['device_name']}'.",
        ];
    }

    public static function setRouterHotspotConfigured(PDO $db, int $deviceId, bool $configured): void {
        if ($deviceId <= 0) {
            return;
        }
        try {
            Database::ensureColumn($db, 'network_devices', 'hotspot_configured', 'TINYINT(1) NOT NULL DEFAULT 0');
            $stmt = $db->prepare("UPDATE `network_devices` SET `hotspot_configured` = :val WHERE `network_device_id` = :did");
            $stmt->execute(['val' => $configured ? 1 : 0, 'did' => $deviceId]);
        } catch (\Throwable $ignore) {}
    }

    /**
     * Fulfill a paid Hotspot Captive Portal self-buy order:
     * Creates/renews customer's passwordless voucher (voucher_code = customer_phone) and provisions MikroTik.
     */
    public static function fulfillPortalOrder(
        PDO $db,
        int $tenantId,
        string $orderRef,
        string $gateway,
        string $trxId,
        float $paidAmount,
        bool $runMikrotikSync = true
    ): array {
        self::ensureSchema($db);

        $ownTx = !$db->inTransaction();
        if ($ownTx) {
            $db->beginTransaction();
        }

        try {
            $stOrd = $db->prepare("SELECT * FROM hotspot_portal_orders WHERE tenant_id = :tid AND order_ref = :ref LIMIT 1 FOR UPDATE");
            $stOrd->execute(['tid' => $tenantId, 'ref' => $orderRef]);
            $order = $stOrd->fetch(PDO::FETCH_ASSOC);
            if (!$order) {
                if ($ownTx) $db->rollBack();
                return ['success' => false, 'message' => 'Hotspot portal order not found'];
            }
            if ($order['status'] === 'paid' && !empty($order['voucher_code'])) {
                if ($ownTx) $db->commit();
                return [
                    'success' => true,
                    'already_settled' => true,
                    'voucher_code' => $order['voucher_code'],
                    'expires_at' => $order['expires_at'],
                ];
            }

            $pkgStmt = $db->prepare("SELECT * FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid LIMIT 1");
            $pkgStmt->execute(['pid' => (int)$order['access_profile_id'], 'tid' => $tenantId]);
            $pkg = $pkgStmt->fetch(PDO::FETCH_ASSOC);
            if (!$pkg) {
                if ($ownTx) $db->rollBack();
                return ['success' => false, 'message' => 'Selected hotspot package no longer exists'];
            }

            $phone = self::normalizePhone((string)$order['customer_phone']);
            $deviceId = (int)$order['network_device_id'];
            $vDays = (int)($pkg['validity_days'] ?? 0);
            $vHours = (int)($pkg['validity_hours'] ?? 0);
            if ($vDays === 0 && $vHours === 0) {
                $vDays = 1;
            }
            $dataMb = (($pkg['data_volume_type'] ?? 'unlimited') === 'gb' && !empty($pkg['data_volume_gb']))
                ? (int)$pkg['data_volume_gb'] * 1024
                : 0;

            $nowStr = date('Y-m-d H:i:s');
            $expiresAt = self::parseValidityToExpiresAt($vDays, $vHours, $nowStr);

            // Phone number becomes customer's passwordless Hotspot login username
            $voucherCode = $phone;

            $existingStmt = $db->prepare("SELECT * FROM hotspot_vouchers WHERE tenant_id = :tid AND network_device_id = :did AND voucher_code = :vc LIMIT 1 FOR UPDATE");
            $existingStmt->execute(['tid' => $tenantId, 'did' => $deviceId, 'vc' => $voucherCode]);
            $existingVoucher = $existingStmt->fetch(PDO::FETCH_ASSOC);

            if ($existingVoucher) {
                $voucherId = (string)$existingVoucher['id'];
                $db->prepare("UPDATE hotspot_vouchers SET
                    access_profile_id = :pid,
                    pin = :pin,
                    mikrotik_profile = :mp,
                    price = :pr,
                    validity_days = :vd,
                    validity_hours = :vh,
                    data_limit_mb = :dlm,
                    status = 'ACTIVE',
                    first_login_at = :fl,
                    expires_at = :exp,
                    customer_phone = :ph,
                    mac_address = COALESCE(:mac, mac_address),
                    download_bytes = 0,
                    upload_bytes = 0,
                    uptime_seconds = 0,
                    payment_method = :pm,
                    payment_ref = :pref,
                    updated_at = NOW()
                    WHERE id = :id")
                   ->execute([
                       'pid' => (int)$pkg['access_profile_id'],
                       'pin' => $voucherCode,
                       'mp' => (string)($pkg['mikrotik_profile_name'] ?: $pkg['profile_name']),
                       'pr' => $paidAmount > 0 ? $paidAmount : (float)$pkg['price'],
                       'vd' => $vDays,
                       'vh' => $vHours,
                       'dlm' => $dataMb,
                       'fl' => $nowStr,
                       'exp' => $expiresAt,
                       'ph' => $phone,
                       'mac' => $order['mac_address'] ?: null,
                       'pm' => $gateway,
                       'pref' => $trxId,
                       'id' => $voucherId,
                   ]);
            } else {
                $voucherId = 'hsp-' . bin2hex(random_bytes(8));
                $db->prepare("INSERT INTO hotspot_vouchers
                    (id, tenant_id, network_device_id, access_profile_id, created_by_role, batch_code, voucher_code, pin, mikrotik_profile,
                     price, validity_days, validity_hours, data_limit_mb, status, first_login_at, expires_at, customer_phone, mac_address,
                     payment_method, payment_ref, notes)
                    VALUES
                    (:id, :tid, :did, :pid, 'portal_self', :batch, :vc, :pin, :mp,
                     :pr, :vd, :vh, :dlm, 'ACTIVE', :fl, :exp, :ph, :mac, :pm, :pref, :notes)")
                   ->execute([
                       'id' => $voucherId,
                       'tid' => $tenantId,
                       'did' => $deviceId,
                       'pid' => (int)$pkg['access_profile_id'],
                       'batch' => 'PORTAL-' . date('ymd'),
                       'vc' => $voucherCode,
                       'pin' => $voucherCode,
                       'mp' => (string)($pkg['mikrotik_profile_name'] ?: $pkg['profile_name']),
                       'pr' => $paidAmount > 0 ? $paidAmount : (float)$pkg['price'],
                       'vd' => $vDays,
                       'vh' => $vHours,
                       'dlm' => $dataMb,
                       'fl' => $nowStr,
                       'exp' => $expiresAt,
                       'ph' => $phone,
                       'mac' => $order['mac_address'] ?: null,
                       'pm' => $gateway,
                       'pref' => $trxId,
                       'notes' => "Captive portal self-purchase ({$orderRef})",
                   ]);
            }

            $claimOrd = $db->prepare("UPDATE hotspot_portal_orders SET
                status = 'paid',
                payment_method = :pm,
                payment_ref = :pref,
                voucher_id = :vid,
                voucher_code = :vc,
                paid_at = NOW(),
                expires_at = :exp
                WHERE id = :id AND status != 'paid'");
            $claimOrd->execute([
                'pm' => $gateway,
                'pref' => $trxId,
                'vid' => $voucherId,
                'vc' => $voucherCode,
                'exp' => $expiresAt,
                'id' => $order['id'],
            ]);

            if ($ownTx) {
                $db->commit();
            }
        } catch (\Throwable $e) {
            if ($ownTx && $db->inTransaction()) {
                $db->rollBack();
            }
            return ['success' => false, 'message' => 'Failed to fulfill hotspot order'];
        }

        $routerSynced = false;
        if ($runMikrotikSync) {
            try {
                $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
                $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
                $router = $rStmt->fetch(PDO::FETCH_ASSOC);
                if ($router) {
                    $api = MikrotikSyncService::connect($router, 4);
                    if ($api) {
                        try {
                            $profName = self::ensureHotspotProfileOnRouter($api, $pkg);
                            $limitUptime = self::formatLimitUptime($vDays, $vHours);
                            $limitBytes = self::formatLimitBytes($dataMb);
                            $mid = self::upsertHotspotUserOnRouter(
                                $api,
                                $voucherCode,
                                $voucherCode,
                                $profName,
                                $limitUptime,
                                $limitBytes,
                                false,
                                "MUGDHO-HS Portal | {$orderRef} | {$phone}",
                                $order['mac_address'] ?: null
                            );
                            if ($mid) {
                                $db->prepare("UPDATE hotspot_vouchers SET mikrotik_user_id = :mid WHERE id = :id")
                                   ->execute(['mid' => $mid, 'id' => $voucherId]);
                            }
                            $routerSynced = true;
                        } finally {
                            $api->disconnect();
                        }
                    }
                }
            } catch (\Throwable $mkErr) {
                error_log('HotspotService::fulfillPortalOrder MikroTik notice: ' . $mkErr->getMessage());
            }
        }

        return [
            'success' => true,
            'voucher_id' => $voucherId,
            'voucher_code' => $voucherCode,
            'expires_at' => $expiresAt,
            'router_synced' => $routerSynced,
        ];
    }

    /**
     * Match an incoming Merchant MFS SMS against pending Captive Portal orders
     * by exact order_ref (in SMS reference) or customer_phone + expected amount.
     */
    public static function tryMatchMfsOrder(
        PDO $db,
        int $tenantId,
        string $rawReference,
        string $senderPhone,
        float $amount,
        string $gateway,
        string $trxId
    ): ?array {
        self::ensureSchema($db);
        $refClean = strtoupper(ltrim(trim($rawReference), '#'));

        $order = null;
        if ($refClean !== '') {
            $st = $db->prepare("SELECT * FROM hotspot_portal_orders
                WHERE tenant_id = :tid AND status = 'pending' AND UPPER(order_ref) = :ref
                ORDER BY id DESC LIMIT 1");
            $st->execute(['tid' => $tenantId, 'ref' => $refClean]);
            $order = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        if (!$order) {
            $normSender = self::normalizePhone($senderPhone);
            $normRefPhone = self::normalizePhone($rawReference);
            $phoneLookup = strlen($normRefPhone) === 11 ? $normRefPhone : $normSender;
            if (strlen($phoneLookup) === 11) {
                $st2 = $db->prepare("SELECT * FROM hotspot_portal_orders
                    WHERE tenant_id = :tid AND status = 'pending'
                      AND customer_phone = :ph
                      AND created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)
                      AND ABS(amount - :amt) <= 0.01
                    ORDER BY id DESC LIMIT 1");
                $st2->execute(['tid' => $tenantId, 'ph' => $phoneLookup, 'amt' => $amount]);
                $order = $st2->fetch(PDO::FETCH_ASSOC) ?: null;
            }
        }

        if (!$order) {
            return null;
        }

        if ($amount + 0.01 < (float)$order['amount']) {
            return null;
        }

        $res = self::fulfillPortalOrder($db, $tenantId, (string)$order['order_ref'], $gateway, $trxId, $amount, true);
        if (empty($res['success'])) {
            return null;
        }
        $res['order_ref'] = $order['order_ref'];
        return $res;
    }
}
