<?php
/**
 * Mugdho ISP SaaS - Mobile Apps Registry, Force Update Policy & Device Telemetry Service
 */

require_once __DIR__ . '/RateLimiter.php';

class MobileAppsService {
    public const VALID_APP_KEYS = ['customer_app', 'isp_app', 'merchant_app', 'sms_app'];

    private static bool $tablesEnsured = false;

    public static function getDefaultCatalog(): array {
        return [
            'customer_app' => [
                'app_name' => 'Customer App',
                'package_id' => 'net.mugdho.customer',
                'lifecycle_status' => 'active',
                'latest_version_name' => '1.1.0',
                'latest_version_code' => 2,
                'min_supported_version_code' => 1,
                'force_update' => 0,
                'download_url' => 'https://app.mugdho.net/downloads/mugdho-customer.apk',
                'update_title' => 'App Update Available',
                'update_message' => 'A newer version of the Customer App is ready with performance and security improvements.',
                'maintenance_mode' => 0,
                'maintenance_message' => 'Customer self-care app is temporarily under scheduled maintenance. Please check back shortly.',
                'description' => 'Subscriber self-care app for live speeds, optical fiber signal check, PPPoE details & instant bill payment.',
            ],
            'isp_app' => [
                'app_name' => "ISP's App",
                'package_id' => 'net.mugdho.isp',
                'lifecycle_status' => 'active',
                'latest_version_name' => '1.1.0',
                'latest_version_code' => 2,
                'min_supported_version_code' => 1,
                'force_update' => 0,
                'download_url' => 'https://app.mugdho.net/api/v1/apps/download/isp_app',
                'update_title' => 'App Update Available',
                'update_message' => "A newer version of ISP's App is available with operational improvements.",
                'maintenance_mode' => 0,
                'maintenance_message' => "ISP's App is temporarily under scheduled maintenance. Please check back shortly.",
                'description' => 'ISP administrator, technician, collector & reseller mobile app for subscriber, OLT & billing operations.',
            ],
            'merchant_app' => [
                'app_name' => 'Merchant App',
                'package_id' => 'net.mugdho.merchant',
                'lifecycle_status' => 'active',
                'latest_version_name' => '1.2.4',
                'latest_version_code' => 7,
                'min_supported_version_code' => 1,
                'force_update' => 0,
                'download_url' => 'https://app.mugdho.net/api/v1/apps/download/merchant_app',
                'update_title' => 'Update Required',
                'update_message' => 'A mandatory update is required for the Merchant App.',
                'maintenance_mode' => 0,
                'maintenance_message' => 'Merchant App is temporarily under scheduled maintenance.',
                'description' => 'ISP Admin & authorized reseller MFS auto-topup app for bKash, Nagad, Rocket & Upay payments.',
            ],
            'sms_app' => [
                'app_name' => 'SMS App',
                'package_id' => 'net.mugdho.sms',
                'lifecycle_status' => 'future',
                'latest_version_name' => '1.1.0',
                'latest_version_code' => 2,
                'min_supported_version_code' => 1,
                'force_update' => 0,
                'download_url' => '',
                'update_title' => 'Update Required',
                'update_message' => 'Please install the latest SMS Gateway App version to maintain message delivery.',
                'maintenance_mode' => 0,
                'maintenance_message' => 'SMS Gateway App is currently in preparation for release.',
                'description' => 'Android SIM gateway companion app for automated billing reminders and OTP SMS dispatch.',
            ],
        ];
    }

    public static function ensureTables(PDO $db): void {
        if (self::$tablesEnsured) {
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `mobile_app_settings` (
            `id` tinyint(3) unsigned NOT NULL DEFAULT 1,
            `telemetry_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `active_window_minutes` int(11) NOT NULL DEFAULT 15,
            `stale_device_days` int(11) NOT NULL DEFAULT 90,
            `check_interval_minutes` int(11) NOT NULL DEFAULT 30,
            `default_download_base_url` varchar(255) NOT NULL DEFAULT 'https://app.mugdho.net/downloads',
            `global_notice` varchar(500) DEFAULT NULL,
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `mobile_app_configs` (
            `app_key` varchar(40) NOT NULL,
            `app_name` varchar(100) NOT NULL,
            `package_id` varchar(120) NOT NULL,
            `lifecycle_status` enum('active','future','beta','disabled') NOT NULL DEFAULT 'future',
            `latest_version_name` varchar(32) NOT NULL DEFAULT '1.0.0',
            `latest_version_code` int(11) NOT NULL DEFAULT 1,
            `min_supported_version_code` int(11) NOT NULL DEFAULT 1,
            `force_update` tinyint(1) NOT NULL DEFAULT 0,
            `download_url` varchar(500) NOT NULL DEFAULT '',
            `update_title` varchar(160) NOT NULL DEFAULT 'Update Required',
            `update_message` text DEFAULT NULL,
            `maintenance_mode` tinyint(1) NOT NULL DEFAULT 0,
            `maintenance_message` varchar(500) DEFAULT NULL,
            `updated_by` bigint(20) unsigned DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`app_key`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `mobile_app_devices` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `app_key` varchar(40) NOT NULL,
            `device_id` varchar(128) NOT NULL,
            `tenant_id` bigint(20) unsigned DEFAULT NULL,
            `user_id` bigint(20) unsigned DEFAULT NULL,
            `user_type` varchar(32) DEFAULT NULL,
            `user_display` varchar(160) DEFAULT NULL,
            `version_name` varchar(32) NOT NULL DEFAULT '1.0.0',
            `version_code` int(11) NOT NULL DEFAULT 1,
            `platform` varchar(24) NOT NULL DEFAULT 'android',
            `device_model` varchar(120) DEFAULT NULL,
            `os_version` varchar(64) DEFAULT NULL,
            `ip_address` varchar(45) DEFAULT NULL,
            `first_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
            `last_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            UNIQUE KEY `uk_mobile_app_device` (`app_key`, `device_id`),
            KEY `idx_mobile_app_last_seen` (`app_key`, `last_seen_at`),
            KEY `idx_mobile_app_version` (`app_key`, `version_code`, `version_name`),
            KEY `idx_mobile_app_tenant` (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `mobile_app_notices` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `app_key` varchar(40) NOT NULL DEFAULT 'all',
            `title` varchar(160) NOT NULL DEFAULT 'Platform Announcement',
            `message` text NOT NULL,
            `severity` varchar(24) NOT NULL DEFAULT 'info',
            `created_by` bigint(20) unsigned DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_mobile_app_notices_created` (`created_at`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        self::seedDefaults($db);
        self::$tablesEnsured = true;
    }

    private static function seedDefaults(PDO $db): void {
        $db->exec("INSERT IGNORE INTO `mobile_app_settings` (`id`, `telemetry_enabled`, `active_window_minutes`, `stale_device_days`, `check_interval_minutes`, `default_download_base_url`)
                   VALUES (1, 1, 15, 90, 30, 'https://app.mugdho.net/downloads')");

        $stmt = $db->prepare("INSERT IGNORE INTO `mobile_app_configs` (
                `app_key`, `app_name`, `package_id`, `lifecycle_status`,
                `latest_version_name`, `latest_version_code`, `min_supported_version_code`,
                `force_update`, `download_url`, `update_title`, `update_message`,
                `maintenance_mode`, `maintenance_message`
            ) VALUES (
                :app_key, :app_name, :package_id, :lifecycle_status,
                :latest_version_name, :latest_version_code, :min_supported_version_code,
                :force_update, :download_url, :update_title, :update_message,
                :maintenance_mode, :maintenance_message
            )");

        foreach (self::getDefaultCatalog() as $appKey => $meta) {
            $stmt->execute([
                'app_key' => $appKey,
                'app_name' => $meta['app_name'],
                'package_id' => $meta['package_id'],
                'lifecycle_status' => $meta['lifecycle_status'],
                'latest_version_name' => $meta['latest_version_name'],
                'latest_version_code' => $meta['latest_version_code'],
                'min_supported_version_code' => $meta['min_supported_version_code'],
                'force_update' => $meta['force_update'],
                'download_url' => $meta['download_url'],
                'update_title' => $meta['update_title'],
                'update_message' => $meta['update_message'],
                'maintenance_mode' => $meta['maintenance_mode'],
                'maintenance_message' => $meta['maintenance_message'],
            ]);
        }

        // Automatically activate Customer App latest version when public APK binary is present
        if (is_file(__DIR__ . '/../../frontend/public/downloads/mugdho-customer.apk') || is_file(__DIR__ . '/../../public/downloads/mugdho-customer.apk')) {
            $db->exec("UPDATE `mobile_app_configs`
                SET `lifecycle_status` = 'active',
                    `download_url` = 'https://app.mugdho.net/downloads/mugdho-customer.apk',
                    `maintenance_mode` = 0,
                    `latest_version_name` = IF(`latest_version_code` < 2, '1.1.0', `latest_version_name`),
                    `latest_version_code` = GREATEST(`latest_version_code`, 2)
                WHERE `app_key` = 'customer_app'");
        }

        // Automatically activate Merchant App when private APK binary is present
        if (is_file(__DIR__ . '/../storage/apps/mugdho-merchant.apk')) {
            $db->exec("UPDATE `mobile_app_configs`
                SET `lifecycle_status` = 'active',
                    `download_url` = 'https://app.mugdho.net/api/v1/apps/download/merchant_app',
                    `maintenance_mode` = 0,
                    `latest_version_name` = IF(`latest_version_code` < 7, '1.2.4', `latest_version_name`),
                    `latest_version_code` = GREATEST(`latest_version_code`, 7)
                WHERE `app_key` = 'merchant_app'");
        }

        // Automatically activate ISP's App when private APK binary is present
        if (is_file(__DIR__ . '/../storage/apps/mugdho-isp-admin.apk')) {
            $db->exec("UPDATE `mobile_app_configs`
                SET `lifecycle_status` = 'active',
                    `download_url` = 'https://app.mugdho.net/api/v1/apps/download/isp_app',
                    `maintenance_mode` = 0,
                    `latest_version_name` = IF(`latest_version_code` < 1, '1.0.0', `latest_version_name`),
                    `latest_version_code` = GREATEST(`latest_version_code`, 1)
                WHERE `app_key` = 'isp_app'");
        }
    }

    public static function getSettings(PDO $db): array {
        self::ensureTables($db);
        $row = $db->query("SELECT * FROM `mobile_app_settings` WHERE `id` = 1 LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return [
                'telemetryEnabled' => true,
                'activeWindowMinutes' => 15,
                'staleDeviceDays' => 90,
                'checkIntervalMinutes' => 30,
                'defaultDownloadBaseUrl' => 'https://app.mugdho.net/downloads',
                'globalNotice' => '',
            ];
        }
        return [
            'telemetryEnabled' => (bool)$row['telemetry_enabled'],
            'activeWindowMinutes' => max(1, (int)$row['active_window_minutes']),
            'staleDeviceDays' => max(1, (int)$row['stale_device_days']),
            'checkIntervalMinutes' => max(1, (int)$row['check_interval_minutes']),
            'defaultDownloadBaseUrl' => (string)($row['default_download_base_url'] ?? ''),
            'globalNotice' => (string)($row['global_notice'] ?? ''),
        ];
    }

    public static function recordNotice(PDO $db, string $message, ?int $userId = null, string $appKey = 'all', string $title = 'Platform Announcement', string $severity = 'info'): void {
        $msg = trim($message);
        if ($msg === '') return;
        self::ensureTables($db);
        $stmt = $db->prepare("INSERT INTO `mobile_app_notices` (`app_key`, `title`, `message`, `severity`, `created_by`, `created_at`) VALUES (:app_key, :title, :msg, :sev, :uid, NOW())");
        $stmt->execute([
            'app_key' => $appKey ?: 'all',
            'title' => substr(trim($title) ?: 'Platform Announcement', 0, 160),
            'msg' => $msg,
            'sev' => substr(trim($severity) ?: 'info', 0, 24),
            'uid' => $userId ?: null,
        ]);
    }

    public static function listNotices(PDO $db, string $appKey = 'isp_app', int $limit = 50): array {
        self::ensureTables($db);
        $settings = self::getSettings($db);
        $activeNotice = trim((string)($settings['globalNotice'] ?? ''));

        $limit = max(1, min(100, $limit));
        $stmt = $db->prepare("SELECT `id`, `app_key`, `title`, `message`, `severity`, `created_at` FROM `mobile_app_notices` WHERE `app_key` IN ('all', :app_key) ORDER BY `id` DESC LIMIT {$limit}");
        $stmt->execute(['app_key' => $appKey]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        if ($activeNotice !== '' && (empty($rows) || trim((string)($rows[0]['message'] ?? '')) !== $activeNotice)) {
            self::recordNotice($db, $activeNotice, null, 'all', 'Platform Announcement', 'info');
            $stmt->execute(['app_key' => $appKey]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        }

        return [
            'active_notice' => $activeNotice,
            'notices' => array_map(static fn(array $r) => [
                'id' => (string)$r['id'],
                'appKey' => (string)$r['app_key'],
                'title' => (string)$r['title'],
                'message' => (string)$r['message'],
                'severity' => (string)$r['severity'],
                'createdAt' => (string)$r['created_at'],
            ], $rows),
        ];
    }

    public static function getAppConfig(PDO $db, string $appKey): ?array {
        self::ensureTables($db);
        if (!in_array($appKey, self::VALID_APP_KEYS, true)) {
            return null;
        }
        $stmt = $db->prepare("SELECT * FROM `mobile_app_configs` WHERE `app_key` = :key LIMIT 1");
        $stmt->execute(['key' => $appKey]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    }

    public static function evaluateVersionStatus(array $config, int $clientVersionCode): array {
        $latestCode = max(1, (int)($config['latest_version_code'] ?? 1));
        $minCode = max(1, (int)($config['min_supported_version_code'] ?? 1));
        $forceFlag = !empty($config['force_update']);

        $belowMin = $clientVersionCode > 0 && $clientVersionCode < $minCode;
        $belowLatest = $clientVersionCode > 0 && $clientVersionCode < $latestCode;

        $forceUpdate = $belowMin || ($forceFlag && $belowLatest);
        $updateAvailable = $belowMin || $belowLatest;

        return [
            'app_key' => $config['app_key'],
            'app_name' => $config['app_name'],
            'package_id' => $config['package_id'],
            'lifecycle_status' => $config['lifecycle_status'],
            'latest_version_name' => (string)$config['latest_version_name'],
            'latest_version_code' => $latestCode,
            'min_supported_version_code' => $minCode,
            'force_update' => $forceUpdate,
            'force_update_enabled' => $forceFlag,
            'update_available' => $updateAvailable,
            'download_url' => (string)($config['download_url'] ?? ''),
            'update_title' => (string)($config['update_title'] ?: 'Update Available'),
            'update_message' => (string)($config['update_message'] ?: 'A newer version is available.'),
            'maintenance_mode' => !empty($config['maintenance_mode']),
            'maintenance_message' => (string)($config['maintenance_message'] ?: ''),
        ];
    }

    /**
     * Upsert device usage telemetry safely without interrupting caller flows.
     */
    public static function recordTelemetry(PDO $db, array $input): void {
        try {
            self::ensureTables($db);
            $settings = self::getSettings($db);
            if (!$settings['telemetryEnabled']) {
                return;
            }

            $appKey = strtolower(trim((string)($input['app_key'] ?? '')));
            $deviceId = substr(trim((string)($input['device_id'] ?? '')), 0, 128);
            if (!in_array($appKey, self::VALID_APP_KEYS, true) || $deviceId === '') {
                return;
            }

            $versionName = substr(trim((string)($input['version_name'] ?? '1.0.0')), 0, 32) ?: '1.0.0';
            $versionCode = max(1, (int)($input['version_code'] ?? 1));
            $platform = substr(strtolower(trim((string)($input['platform'] ?? 'android'))), 0, 24) ?: 'android';
            $deviceModel = substr(trim((string)($input['device_model'] ?? '')), 0, 120) ?: null;
            $osVersion = substr(trim((string)($input['os_version'] ?? '')), 0, 64) ?: null;
            $ipAddress = substr((string)($input['ip_address'] ?? RateLimiter::getClientIp()), 0, 45) ?: null;

            $tenantId = !empty($input['tenant_id']) ? (int)$input['tenant_id'] : null;
            $userId = !empty($input['user_id']) ? (int)$input['user_id'] : null;
            $userType = !empty($input['user_type']) ? substr((string)$input['user_type'], 0, 32) : null;
            $userDisplay = !empty($input['user_display']) ? substr(trim((string)$input['user_display']), 0, 160) : null;

            $stmt = $db->prepare("INSERT INTO `mobile_app_devices` (
                    `app_key`, `device_id`, `tenant_id`, `user_id`, `user_type`, `user_display`,
                    `version_name`, `version_code`, `platform`, `device_model`, `os_version`, `ip_address`,
                    `first_seen_at`, `last_seen_at`
                ) VALUES (
                    :app_key, :device_id, :tenant_id, :user_id, :user_type, :user_display,
                    :version_name, :version_code, :platform, :device_model, :os_version, :ip_address,
                    NOW(), NOW()
                )
                ON DUPLICATE KEY UPDATE
                    `tenant_id` = COALESCE(VALUES(`tenant_id`), `tenant_id`),
                    `user_id` = COALESCE(VALUES(`user_id`), `user_id`),
                    `user_type` = COALESCE(VALUES(`user_type`), `user_type`),
                    `user_display` = COALESCE(VALUES(`user_display`), `user_display`),
                    `version_name` = VALUES(`version_name`),
                    `version_code` = VALUES(`version_code`),
                    `platform` = VALUES(`platform`),
                    `device_model` = COALESCE(VALUES(`device_model`), `device_model`),
                    `os_version` = COALESCE(VALUES(`os_version`), `os_version`),
                    `ip_address` = VALUES(`ip_address`),
                    `last_seen_at` = NOW()");

            $stmt->execute([
                'app_key' => $appKey,
                'device_id' => $deviceId,
                'tenant_id' => $tenantId,
                'user_id' => $userId,
                'user_type' => $userType,
                'user_display' => $userDisplay,
                'version_name' => $versionName,
                'version_code' => $versionCode,
                'platform' => $platform,
                'device_model' => $deviceModel,
                'os_version' => $osVersion,
                'ip_address' => $ipAddress,
            ]);
        } catch (Throwable $ignored) {
            // Telemetry failures must never block authentication or app requests
        }
    }

    /**
     * Extract mobile app metadata headers and record usage if X-App-Key and X-Device-Id are present.
     */
    public static function recordFromHeaders(PDO $db, ?array $authUser = null, array $extra = []): void {
        $appKey = trim((string)($extra['app_key'] ?? $_SERVER['HTTP_X_APP_KEY'] ?? ''));
        $deviceId = trim((string)($extra['device_id'] ?? $_SERVER['HTTP_X_DEVICE_ID'] ?? ''));
        if ($appKey === '' || $deviceId === '') {
            return;
        }

        $userId = $extra['user_id'] ?? ($authUser['user_id'] ?? null);
        $tenantId = $extra['tenant_id'] ?? ($authUser['tenant_id'] ?? null);
        $userType = $extra['user_type'] ?? ($authUser['role'] ?? null);
        $userDisplay = $extra['user_display'] ?? null;

        if ($userDisplay === null && $authUser !== null) {
            $name = trim((string)(($authUser['first_name'] ?? '') . ' ' . ($authUser['last_name'] ?? '')));
            $userDisplay = $name !== '' ? $name : (string)($authUser['email'] ?? $authUser['username'] ?? '');
        }

        self::recordTelemetry($db, [
            'app_key' => $appKey,
            'device_id' => $deviceId,
            'tenant_id' => $tenantId,
            'user_id' => $userId,
            'user_type' => $userType,
            'user_display' => $userDisplay,
            'version_name' => $extra['version_name'] ?? ($_SERVER['HTTP_X_APP_VERSION'] ?? '1.0.0'),
            'version_code' => $extra['version_code'] ?? ($_SERVER['HTTP_X_APP_VERSION_CODE'] ?? 1),
            'platform' => $extra['platform'] ?? ($_SERVER['HTTP_X_CLIENT_TYPE'] ?? 'android'),
            'device_model' => $extra['device_model'] ?? ($_SERVER['HTTP_X_DEVICE_MODEL'] ?? null),
            'os_version' => $extra['os_version'] ?? ($_SERVER['HTTP_X_OS_VERSION'] ?? null),
        ]);
    }
}
