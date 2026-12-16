<?php
/**
 * Mugdho ISP SaaS - SaaS Apps Management, Telemetry & Force Update Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/MobileAppsService.php';

class SaaSAppsController {
    private static function requireSaasAdmin(): array {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        [$user] = SaasPermissionService::requireAny('saas_manage_apps');
        return $user;
    }

    private static function formatAppRow(array $row, array $stats, array $versions): array {
        $catalog = MobileAppsService::getDefaultCatalog();
        $meta = $catalog[$row['app_key']] ?? [];
        $latestCode = max(1, (int)($row['latest_version_code'] ?? 1));
        $minCode = max(1, (int)($row['min_supported_version_code'] ?? 1));

        return [
            'appKey' => $row['app_key'],
            'appName' => $row['app_name'],
            'packageId' => $row['package_id'],
            'description' => $meta['description'] ?? '',
            'lifecycleStatus' => $row['lifecycle_status'],
            'latestVersionName' => (string)$row['latest_version_name'],
            'latestVersionCode' => $latestCode,
            'minSupportedVersionCode' => $minCode,
            'forceUpdate' => (bool)$row['force_update'],
            'downloadUrl' => (string)($row['download_url'] ?? ''),
            'updateTitle' => (string)($row['update_title'] ?? 'Update Required'),
            'updateMessage' => (string)($row['update_message'] ?? ''),
            'maintenanceMode' => (bool)$row['maintenance_mode'],
            'maintenanceMessage' => (string)($row['maintenance_message'] ?? ''),
            'updatedAt' => $row['updated_at'],
            'stats' => $stats,
            'versions' => $versions,
        ];
    }

    /**
     * Public version check & lightweight telemetry endpoint used by all mobile apps.
     */
    public static function publicAppConfig(): void {
        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);

            $appKey = strtolower(trim((string)($_GET['app_key'] ?? $_SERVER['HTTP_X_APP_KEY'] ?? 'customer_app')));
            $config = MobileAppsService::getAppConfig($db, $appKey);
            if (!$config) {
                Response::error('Application configuration not found', 404);
                return;
            }

            $clientCode = max(0, (int)($_GET['version_code'] ?? $_SERVER['HTTP_X_APP_VERSION_CODE'] ?? 0));
            $clientVersionName = trim((string)($_GET['version_name'] ?? $_SERVER['HTTP_X_APP_VERSION'] ?? '1.0.0'));
            $deviceId = trim((string)($_GET['device_id'] ?? $_SERVER['HTTP_X_DEVICE_ID'] ?? ''));

            $authUser = AuthMiddleware::getUser();
            if ($deviceId !== '') {
                MobileAppsService::recordFromHeaders($db, $authUser, [
                    'app_key' => $appKey,
                    'device_id' => $deviceId,
                    'version_code' => $clientCode > 0 ? $clientCode : 1,
                    'version_name' => $clientVersionName !== '' ? $clientVersionName : '1.0.0',
                    'device_model' => $_GET['device_model'] ?? ($_SERVER['HTTP_X_DEVICE_MODEL'] ?? null),
                    'os_version' => $_GET['os_version'] ?? ($_SERVER['HTTP_X_OS_VERSION'] ?? null),
                ]);
            }

            $settings = MobileAppsService::getSettings($db);
            $payload = MobileAppsService::evaluateVersionStatus($config, $clientCode);
            $payload['check_interval_minutes'] = $settings['checkIntervalMinutes'];
            $payload['global_notice'] = $settings['globalNotice'];

            // Attach short-lived signed download grant for private Merchant / ISP APKs when authenticated
            if (in_array($appKey, ['merchant_app', 'isp_app'], true) && $authUser !== null && !empty($payload['download_url'])) {
                $allowed = false;
                if ($appKey === 'merchant_app') {
                    require_once __DIR__ . '/../lib/MerchantMfsService.php';
                    $allowed = MerchantMfsService::canUseMerchantApp($authUser);
                } else {
                    $allowed = (($authUser['role'] ?? '') !== 'customer' && ($authUser['user_type'] ?? '') !== 'customer');
                }
                if ($allowed) {
                    $exp = time() + 600;
                    $grant = self::makeDownloadGrant($appKey, $exp);
                    $sep = str_contains($payload['download_url'], '?') ? '&' : '?';
                    $payload['download_url'] .= "{$sep}exp={$exp}&grant={$grant}";
                }
            }

            Response::json(array_merge(['success' => true], $payload));
        } catch (Throwable $e) {
            error_log('SaaSAppsController::publicAppConfig error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * Explicit telemetry & update check heartbeat (POST /apps/heartbeat).
     */
    public static function heartbeat(): void {
        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);
            $data = json_decode(file_get_contents('php://input'), true) ?: [];

            $appKey = strtolower(trim((string)($data['app_key'] ?? $_SERVER['HTTP_X_APP_KEY'] ?? '')));
            $config = MobileAppsService::getAppConfig($db, $appKey);
            if (!$config) {
                Response::error('Application configuration not found', 404);
                return;
            }

            $clientCode = max(0, (int)($data['version_code'] ?? $_SERVER['HTTP_X_APP_VERSION_CODE'] ?? 0));
            $authUser = AuthMiddleware::getUser();
            MobileAppsService::recordFromHeaders($db, $authUser, [
                'app_key' => $appKey,
                'device_id' => $data['device_id'] ?? ($_SERVER['HTTP_X_DEVICE_ID'] ?? ''),
                'version_code' => $clientCode > 0 ? $clientCode : 1,
                'version_name' => $data['version_name'] ?? ($_SERVER['HTTP_X_APP_VERSION'] ?? '1.0.0'),
                'device_model' => $data['device_model'] ?? ($_SERVER['HTTP_X_DEVICE_MODEL'] ?? null),
                'os_version' => $data['os_version'] ?? ($_SERVER['HTTP_X_OS_VERSION'] ?? null),
                'platform' => $data['platform'] ?? ($_SERVER['HTTP_X_CLIENT_TYPE'] ?? 'android'),
            ]);

            $settings = MobileAppsService::getSettings($db);
            $payload = MobileAppsService::evaluateVersionStatus($config, $clientCode);
            $payload['check_interval_minutes'] = $settings['checkIntervalMinutes'];
            $payload['global_notice'] = $settings['globalNotice'];
            Response::json(array_merge(['success' => true], $payload));
        } catch (Throwable $e) {
            error_log('SaaSAppsController::heartbeat error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * Public & authenticated list of SaaS Admin platform notices (GET /apps/notices).
     */
    public static function publicNotices(): void {
        try {
            $db = Database::getConnection();
            $appKey = strtolower(trim((string)($_GET['app_key'] ?? $_SERVER['HTTP_X_APP_KEY'] ?? 'isp_app')));
            if (!in_array($appKey, MobileAppsService::VALID_APP_KEYS, true)) {
                $appKey = 'isp_app';
            }
            $data = MobileAppsService::listNotices($db, $appKey, 50);
            Response::json(array_merge(['success' => true], $data));
        } catch (Throwable $e) {
            error_log('SaaSAppsController::publicNotices error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * SaaS Admin Overview: global settings, all 4 app configs, version distributions & active user counts.
     */
    public static function overview(): void {
        self::requireSaasAdmin();
        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);

            $settings = MobileAppsService::getSettings($db);
            $winMins = max(1, min(1440, (int)$settings['activeWindowMinutes']));

            $configs = $db->query("SELECT * FROM `mobile_app_configs` ORDER BY FIELD(`app_key`, 'customer_app', 'isp_app', 'merchant_app', 'sms_app')")->fetchAll(PDO::FETCH_ASSOC);

            // Aggregate device & user stats grouped by app_key
            $statsStmt = $db->query("
                SELECT
                    d.`app_key`,
                    COUNT(*) AS total_devices,
                    COUNT(DISTINCT CASE WHEN d.`user_id` IS NOT NULL THEN CONCAT(COALESCE(d.`user_type`, ''), ':', d.`user_id`) END) AS active_users,
                    SUM(CASE WHEN d.`last_seen_at` >= DATE_SUB(NOW(), INTERVAL {$winMins} MINUTE) THEN 1 ELSE 0 END) AS online_now,
                    SUM(CASE WHEN d.`last_seen_at` >= DATE_SUB(NOW(), INTERVAL 24 HOUR) THEN 1 ELSE 0 END) AS active_24h,
                    SUM(CASE WHEN d.`last_seen_at` >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS active_7d,
                    SUM(CASE WHEN d.`last_seen_at` >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS active_30d,
                    SUM(CASE WHEN d.`version_code` < c.`latest_version_code` THEN 1 ELSE 0 END) AS outdated_devices,
                    SUM(CASE WHEN d.`version_code` < c.`min_supported_version_code` OR (c.`force_update` = 1 AND d.`version_code` < c.`latest_version_code`) THEN 1 ELSE 0 END) AS force_blocked_devices
                FROM `mobile_app_devices` d
                JOIN `mobile_app_configs` c ON c.`app_key` = d.`app_key`
                GROUP BY d.`app_key`
            ");
            $statsMap = [];
            foreach ($statsStmt->fetchAll(PDO::FETCH_ASSOC) as $s) {
                $statsMap[$s['app_key']] = [
                    'totalDevices' => (int)$s['total_devices'],
                    'activeUsers' => (int)$s['active_users'],
                    'onlineNow' => (int)$s['online_now'],
                    'active24h' => (int)$s['active_24h'],
                    'active7d' => (int)$s['active_7d'],
                    'active30d' => (int)$s['active_30d'],
                    'outdatedDevices' => (int)$s['outdated_devices'],
                    'forceBlockedDevices' => (int)$s['force_blocked_devices'],
                ];
            }

            // Version distribution grouped by app_key + version
            $verRows = $db->query("
                SELECT
                    `app_key`,
                    `version_name`,
                    `version_code`,
                    COUNT(*) AS device_count,
                    COUNT(DISTINCT CASE WHEN `user_id` IS NOT NULL THEN CONCAT(COALESCE(`user_type`, ''), ':', `user_id`) END) AS user_count,
                    MAX(`last_seen_at`) AS last_seen_at
                FROM `mobile_app_devices`
                GROUP BY `app_key`, `version_code`, `version_name`
                ORDER BY `app_key`, `version_code` DESC, device_count DESC
            ")->fetchAll(PDO::FETCH_ASSOC);

            $versionsMap = [];
            foreach ($verRows as $v) {
                $k = $v['app_key'];
                if (!isset($versionsMap[$k])) {
                    $versionsMap[$k] = [];
                }
                $versionsMap[$k][] = [
                    'versionName' => (string)$v['version_name'],
                    'versionCode' => (int)$v['version_code'],
                    'deviceCount' => (int)$v['device_count'],
                    'userCount' => (int)$v['user_count'],
                    'lastSeenAt' => $v['last_seen_at'],
                ];
            }

            $apps = [];
            foreach ($configs as $cfg) {
                $key = $cfg['app_key'];
                $defaultStats = [
                    'totalDevices' => 0,
                    'activeUsers' => 0,
                    'onlineNow' => 0,
                    'active24h' => 0,
                    'active7d' => 0,
                    'active30d' => 0,
                    'outdatedDevices' => 0,
                    'forceBlockedDevices' => 0,
                ];
                $appStats = $statsMap[$key] ?? $defaultStats;
                $total = max(0, $appStats['totalDevices']);
                $minCode = max(1, (int)$cfg['min_supported_version_code']);
                $latestCode = max(1, (int)$cfg['latest_version_code']);
                $isForce = !empty($cfg['force_update']);

                $verList = array_map(function ($v) use ($total, $minCode, $latestCode, $isForce) {
                    $vc = (int)$v['versionCode'];
                    $share = $total > 0 ? round(($v['deviceCount'] / $total) * 100, 1) : 0;
                    $status = 'latest';
                    if ($vc < $minCode || ($isForce && $vc < $latestCode)) {
                        $status = 'blocked';
                    } elseif ($vc < $latestCode) {
                        $status = 'outdated';
                    }
                    return array_merge($v, [
                        'sharePercent' => $share,
                        'status' => $status,
                    ]);
                }, $versionsMap[$key] ?? []);

                $apps[] = self::formatAppRow($cfg, $appStats, $verList);
            }

            Response::json([
                'success' => true,
                'data' => [
                    'settings' => $settings,
                    'apps' => $apps,
                ],
            ]);
        } catch (Throwable $e) {
            error_log('SaaSAppsController::overview error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * Update global mobile apps settings (PUT /saas/apps/settings).
     */
    public static function updateSettings(): void {
        $admin = self::requireSaasAdmin();
        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);
            $prevSettings = MobileAppsService::getSettings($db);
            $prevNotice = trim((string)($prevSettings['globalNotice'] ?? ''));
            $data = json_decode(file_get_contents('php://input'), true) ?: [];

            $telemetryEnabled = !empty($data['telemetryEnabled']) ? 1 : 0;
            $activeWindowMinutes = max(1, min(1440, (int)($data['activeWindowMinutes'] ?? 15)));
            $staleDeviceDays = max(7, min(3650, (int)($data['staleDeviceDays'] ?? 90)));
            $checkIntervalMinutes = max(1, min(1440, (int)($data['checkIntervalMinutes'] ?? 30)));
            $defaultDownloadBaseUrl = substr(trim((string)($data['defaultDownloadBaseUrl'] ?? 'https://app.mugdho.net/downloads')), 0, 255);
            $globalNotice = substr(trim((string)($data['globalNotice'] ?? '')), 0, 500);

            $stmt = $db->prepare("
                UPDATE `mobile_app_settings` SET
                    `telemetry_enabled` = :tel,
                    `active_window_minutes` = :win,
                    `stale_device_days` = :stale,
                    `check_interval_minutes` = :chk,
                    `default_download_base_url` = :base,
                    `global_notice` = :notice,
                    `updated_at` = NOW()
                WHERE `id` = 1
            ");
            $stmt->execute([
                'tel' => $telemetryEnabled,
                'win' => $activeWindowMinutes,
                'stale' => $staleDeviceDays,
                'chk' => $checkIntervalMinutes,
                'base' => $defaultDownloadBaseUrl,
                'notice' => $globalNotice !== '' ? $globalNotice : null,
            ]);

            if ($globalNotice !== '' && $globalNotice !== $prevNotice) {
                MobileAppsService::recordNotice($db, $globalNotice, !empty($admin['user_id']) ? (int)$admin['user_id'] : null);
            }

            Response::json([
                'success' => true,
                'message' => 'Global app settings updated successfully',
                'data' => MobileAppsService::getSettings($db),
            ]);
        } catch (Throwable $e) {
            error_log('SaaSAppsController::updateSettings error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * Update version, lifecycle status & force update rules for a single app (PUT /saas/apps/:appKey).
     */
    public static function updateApp(string $appKey): void {
        $admin = self::requireSaasAdmin();
        $appKey = strtolower(trim($appKey));
        if (!in_array($appKey, MobileAppsService::VALID_APP_KEYS, true)) {
            Response::error('Invalid application key', 404);
            return;
        }

        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);
            $data = json_decode(file_get_contents('php://input'), true) ?: [];

            $lifecycleStatus = strtolower(trim((string)($data['lifecycleStatus'] ?? 'active')));
            if (!in_array($lifecycleStatus, ['active', 'future', 'beta', 'disabled'], true)) {
                Response::error('Invalid lifecycle status', 400);
                return;
            }

            $latestVersionName = substr(trim((string)($data['latestVersionName'] ?? '1.0.0')), 0, 32);
            if ($latestVersionName === '') {
                Response::error('Latest version name is required', 400);
                return;
            }

            $latestVersionCode = max(1, (int)($data['latestVersionCode'] ?? 1));
            $minSupportedVersionCode = max(1, (int)($data['minSupportedVersionCode'] ?? 1));
            if ($minSupportedVersionCode > $latestVersionCode) {
                $minSupportedVersionCode = $latestVersionCode;
            }

            $forceUpdate = !empty($data['forceUpdate']) ? 1 : 0;
            $downloadUrl = substr(trim((string)($data['downloadUrl'] ?? '')), 0, 500);
            $updateTitle = substr(trim((string)($data['updateTitle'] ?? 'Update Required')), 0, 160) ?: 'Update Required';
            $updateMessage = trim((string)($data['updateMessage'] ?? ''));
            $maintenanceMode = !empty($data['maintenanceMode']) ? 1 : 0;
            $maintenanceMessage = substr(trim((string)($data['maintenanceMessage'] ?? '')), 0, 500);

            $stmt = $db->prepare("
                UPDATE `mobile_app_configs` SET
                    `lifecycle_status` = :status,
                    `latest_version_name` = :vname,
                    `latest_version_code` = :vcode,
                    `min_supported_version_code` = :mincode,
                    `force_update` = :force_upd,
                    `download_url` = :dl_url,
                    `update_title` = :utitle,
                    `update_message` = :umsg,
                    `maintenance_mode` = :maint,
                    `maintenance_message` = :maint_msg,
                    `updated_by` = :uid,
                    `updated_at` = NOW()
                WHERE `app_key` = :key
            ");
            $stmt->execute([
                'status' => $lifecycleStatus,
                'vname' => $latestVersionName,
                'vcode' => $latestVersionCode,
                'mincode' => $minSupportedVersionCode,
                'force_upd' => $forceUpdate,
                'dl_url' => $downloadUrl,
                'utitle' => $updateTitle,
                'umsg' => $updateMessage,
                'maint' => $maintenanceMode,
                'maint_msg' => $maintenanceMessage !== '' ? $maintenanceMessage : null,
                'uid' => !empty($admin['user_id']) ? (int)$admin['user_id'] : null,
                'key' => $appKey,
            ]);

            Response::json([
                'success' => true,
                'message' => 'App configuration updated successfully',
            ]);
        } catch (Throwable $e) {
            error_log('SaaSAppsController::updateApp error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * List active/recent devices and linked users for a specific app (GET /saas/apps/:appKey/devices).
     */
    public static function devices(string $appKey): void {
        self::requireSaasAdmin();
        $appKey = strtolower(trim($appKey));
        if (!in_array($appKey, MobileAppsService::VALID_APP_KEYS, true)) {
            Response::error('Invalid application key', 404);
            return;
        }

        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);

            $config = MobileAppsService::getAppConfig($db, $appKey);
            $settings = MobileAppsService::getSettings($db);
            $winMins = (int)$settings['activeWindowMinutes'];

            $search = trim((string)($_GET['search'] ?? ''));
            $filter = strtolower(trim((string)($_GET['filter'] ?? 'all')));
            $limit = max(10, min(200, (int)($_GET['limit'] ?? 50)));
            $page = max(1, (int)($_GET['page'] ?? 1));
            $offset = ($page - 1) * $limit;

            $where = ['d.`app_key` = :app_key'];
            $params = ['app_key' => $appKey];

            if ($search !== '') {
                $where[] = '(d.`user_display` LIKE :q1 OR d.`device_model` LIKE :q2 OR d.`version_name` LIKE :q3 OR t.`tenant_name` LIKE :q4)';
                $like = '%' . $search . '%';
                $params['q1'] = $like;
                $params['q2'] = $like;
                $params['q3'] = $like;
                $params['q4'] = $like;
            }

            if ($filter === 'online') {
                $where[] = 'd.`last_seen_at` >= DATE_SUB(NOW(), INTERVAL ' . $winMins . ' MINUTE)';
            } elseif ($filter === 'outdated' && $config) {
                $where[] = 'd.`version_code` < ' . (int)$config['latest_version_code'];
            }

            $whereSql = implode(' AND ', $where);

            $countStmt = $db->prepare("
                SELECT COUNT(*)
                FROM `mobile_app_devices` d
                LEFT JOIN `tenants` t ON t.`tenant_id` = d.`tenant_id`
                WHERE {$whereSql}
            ");
            $countStmt->execute($params);
            $total = (int)$countStmt->fetchColumn();

            $listStmt = $db->prepare("
                SELECT
                    d.`id`,
                    d.`device_id`,
                    d.`tenant_id`,
                    t.`tenant_name`,
                    d.`user_id`,
                    d.`user_type`,
                    d.`user_display`,
                    d.`version_name`,
                    d.`version_code`,
                    d.`platform`,
                    d.`device_model`,
                    d.`os_version`,
                    d.`first_seen_at`,
                    d.`last_seen_at`
                FROM `mobile_app_devices` d
                LEFT JOIN `tenants` t ON t.`tenant_id` = d.`tenant_id`
                WHERE {$whereSql}
                ORDER BY d.`last_seen_at` DESC
                LIMIT {$limit} OFFSET {$offset}
            ");
            $listStmt->execute($params);
            $rows = $listStmt->fetchAll(PDO::FETCH_ASSOC);

            $latestCode = (int)($config['latest_version_code'] ?? 1);
            $minCode = (int)($config['min_supported_version_code'] ?? 1);
            $isForce = !empty($config['force_update']);

            $items = array_map(function ($r) use ($latestCode, $minCode, $isForce, $winMins) {
                $vc = (int)$r['version_code'];
                $lastSeenTs = strtotime((string)$r['last_seen_at']);
                $isOnline = $lastSeenTs !== false && (time() - $lastSeenTs) <= ($winMins * 60);
                $updateStatus = 'up_to_date';
                if ($vc < $minCode || ($isForce && $vc < $latestCode)) {
                    $updateStatus = 'force_required';
                } elseif ($vc < $latestCode) {
                    $updateStatus = 'outdated';
                }
                return [
                    'id' => (int)$r['id'],
                    'deviceKey' => substr((string)$r['device_id'], 0, 12),
                    'tenantId' => $r['tenant_id'] ? (string)$r['tenant_id'] : null,
                    'tenantName' => $r['tenant_name'] ?: null,
                    'userId' => $r['user_id'] ? (string)$r['user_id'] : null,
                    'userType' => $r['user_type'] ?: null,
                    'userDisplay' => $r['user_display'] ?: 'Pre-login / Guest',
                    'versionName' => (string)$r['version_name'],
                    'versionCode' => $vc,
                    'platform' => (string)$r['platform'],
                    'deviceModel' => $r['device_model'] ?: 'Android Device',
                    'osVersion' => $r['os_version'] ?: 'Android',
                    'isOnline' => $isOnline,
                    'updateStatus' => $updateStatus,
                    'firstSeenAt' => $r['first_seen_at'],
                    'lastSeenAt' => $r['last_seen_at'],
                ];
            }, $rows);

            Response::json([
                'success' => true,
                'data' => $items,
                'meta' => [
                    'total' => $total,
                    'page' => $page,
                    'limit' => $limit,
                ],
            ]);
        } catch (Throwable $e) {
            error_log('SaaSAppsController::devices error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * Prune stale inactive device rows older than configured stale_device_days.
     */
    public static function pruneStaleDevices(): void {
        self::requireSaasAdmin();
        try {
            $db = Database::getConnection();
            MobileAppsService::ensureTables($db);
            $settings = MobileAppsService::getSettings($db);
            $days = max(7, min(3650, (int)$settings['staleDeviceDays']));

            $deleted = $db->exec("DELETE FROM `mobile_app_devices` WHERE `last_seen_at` < DATE_SUB(NOW(), INTERVAL {$days} DAY)");

            Response::json([
                'success' => true,
                'removed' => (int)$deleted,
                'message' => 'Stale device records cleaned up successfully',
            ]);
        } catch (Throwable $e) {
            error_log('SaaSAppsController::pruneStaleDevices error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    private static function makeDownloadGrant(string $appKey, int $exp): string {
        $secret = trim((string)(getenv('JWT_SECRET') ?: (defined('JWT_SECRET_FALLBACK') ? JWT_SECRET_FALLBACK : '')));
        if ($secret === '') {
            throw new RuntimeException('JWT_SECRET must be configured for app download grants.');
        }
        return hash_hmac('sha256', $appKey . '|' . $exp, $secret);
    }

    /**
     * Private authenticated APK download handler (GET /apps/download/:appKey).
     * Public anonymous visitors are denied (401/403) for merchant_app and isp_app.
     */
    public static function downloadApp(string $appKey): void {
        $appKey = strtolower(trim($appKey));
        if (!in_array($appKey, ['customer_app', 'merchant_app', 'isp_app'], true)) {
            Response::error('Application package not found.', 404);
            return;
        }

        if ($appKey !== 'customer_app') {
            $exp = (int)($_GET['exp'] ?? 0);
            $grant = trim((string)($_GET['grant'] ?? ''));
            $hasValidGrant = $exp > time() && $grant !== '' && hash_equals(self::makeDownloadGrant($appKey, $exp), $grant);

            if (!$hasValidGrant) {
                $user = AuthMiddleware::requireAuth();
                if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
                    Response::error('Forbidden', 403);
                }
                if ($appKey === 'merchant_app') {
                    require_once __DIR__ . '/../lib/MerchantMfsService.php';
                    $db = Database::getConnection();
                    MerchantMfsService::ensureTables($db);
                    if (!MerchantMfsService::canUseMerchantApp($user)) {
                        Response::error('Permission denied to download Merchant App.', 403);
                    }
                } else {
                    require_once __DIR__ . '/../lib/HierarchySecurityService.php';
                    if (!HierarchySecurityService::isIspAdmin($user) && ($user['role'] ?? '') !== 'saas_admin') {
                        Response::error('Administrator access required.', 403);
                    }
                }
            }
        }

        $candidates = match ($appKey) {
            'customer_app' => [
                __DIR__ . '/../../frontend/public/downloads/mugdho-customer.apk',
                __DIR__ . '/../../public/downloads/mugdho-customer.apk',
            ],
            'merchant_app' => [
                __DIR__ . '/../storage/apps/mugdho-merchant.apk',
            ],
            'isp_app' => [
                __DIR__ . '/../storage/apps/mugdho-isp-admin.apk',
            ],
        };

        $filePath = null;
        foreach ($candidates as $cand) {
            if (is_file($cand)) {
                $filePath = $cand;
                break;
            }
        }

        if (!$filePath) {
            Response::error('Application package is not yet published.', 404);
            return;
        }

        $downloadName = match ($appKey) {
            'customer_app' => 'Mugdho-Customer-App.apk',
            'merchant_app' => 'Mugdho-Merchant-App.apk',
            'isp_app' => 'Mugdho-ISP-Admin-App.apk',
        };

        if (ob_get_level()) {
            ob_end_clean();
        }
        header('Content-Type: application/vnd.android.package-archive');
        header('Content-Disposition: attachment; filename="' . $downloadName . '"');
        header('Content-Length: ' . filesize($filePath));
        header('Cache-Control: no-store, no-cache, must-revalidate');
        header('X-Content-Type-Options: nosniff');
        readfile($filePath);
        exit;
    }
}
