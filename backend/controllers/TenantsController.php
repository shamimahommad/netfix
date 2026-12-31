<?php
/**
 * Mugdho ISP SaaS - Tenants & Settings Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/CryptoService.php';

class TenantsController {
    private static function requireSaasAdmin(array|string $perms = 'saas_manage_tenants'): array {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        [$user] = SaasPermissionService::requireAny($perms);
        return $user;
    }

    private static function maskSecret(?string $val): string {
        return ($val !== null && $val !== '') ? '********' : '';
    }

    private static function ensureTenantLimitsOltColumn(PDO $db): void {
        static $checked = false;
        if ($checked) return;
        $checked = true;
        try {
            $hasCol = (bool)$db->query("SHOW COLUMNS FROM `tenant_limits` LIKE 'max_olts'")->fetchColumn();
            if (!$hasCol) {
                $db->exec("ALTER TABLE `tenant_limits` ADD COLUMN `max_olts` INT(11) NULL DEFAULT NULL AFTER `max_routers`");
            }
        } catch (\Throwable $ignored) {}
    }

    public static function isFeatureEnabled(PDO $db, ?int $tenantId, string $settingKey, bool $default = false): bool {
        if (!$tenantId) return $default;
        try {
            $stmt = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = :key LIMIT 1");
            $stmt->execute(['tid' => $tenantId, 'key' => $settingKey]);
            $val = $stmt->fetchColumn();
            if ($val === false || $val === null || $val === '') {
                return $default;
            }
            return filter_var($val, FILTER_VALIDATE_BOOLEAN);
        } catch (\Throwable $e) {
            return $default;
        }
    }

    public static function requireFeature(PDO $db, ?int $tenantId, string $settingKey, bool $default, string $moduleLabel): void {
        if ($tenantId && !self::isFeatureEnabled($db, $tenantId, $settingKey, $default)) {
            Response::error("{$moduleLabel} module is disabled for this ISP. Contact SaaS Administrator to enable it.", 403);
            exit;
        }
    }

    /**
     * Resolve all 6 module feature flags for a tenant cleanly from tenant_settings.
     */
    public static function getTenantFeatureFlags(PDO $db, ?int $tenantId): array {
        $rows = [];
        if ($tenantId) {
            try {
                $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = :tid");
                $stmt->execute(['tid' => $tenantId]);
                $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
            } catch (\Throwable $ignored) {}
        }
        $flag = static function (string $key, bool $default) use ($rows): bool {
            if (!isset($rows[$key]) || $rows[$key] === '' || $rows[$key] === null) {
                return $default;
            }
            return filter_var($rows[$key], FILTER_VALIDATE_BOOLEAN);
        };
        return [
            'mapEnabled'            => $flag('map_enabled', true),
            'monitoringEnabled'     => true,
            'hotspotEnabled'        => $flag('hotspot_enabled', false),
            'smsEnabled'            => $flag('sms_enabled', true),
            'customerPortalEnabled' => $flag('customer_portal_enabled', true),
            'resellerEnabled'       => $flag('reseller_enabled', true),
            'secondRouterEnabled'   => $flag('second_router_enabled', false),
        ];
    }

    /**
     * Resolve effective ISP expiry date from trial_ends_at, next_billing_date, or latest paid invoice period.
     */
    private static function resolveExpiryMeta(array $row, ?string $latestPeriodEnd = null): array {
        $status = strtolower((string)($row['status'] ?? 'active'));
        $trialEndsAt = !empty($row['trial_ends_at']) ? (string)$row['trial_ends_at'] : null;
        $nextBillingDate = !empty($row['next_billing_date']) ? (string)$row['next_billing_date'] : null;
        $invEnd = !empty($latestPeriodEnd) ? (string)$latestPeriodEnd : null;

        $expiresAt = null;
        $expirySource = null;

        if ($status === 'trial') {
            if ($trialEndsAt !== null) {
                $expiresAt = $trialEndsAt;
                $expirySource = 'trial';
            } elseif ($nextBillingDate !== null) {
                $expiresAt = $nextBillingDate;
                $expirySource = 'billing';
            } elseif ($invEnd !== null) {
                $expiresAt = $invEnd;
                $expirySource = 'invoice';
            }
        } else {
            if ($nextBillingDate !== null) {
                $expiresAt = $nextBillingDate;
                $expirySource = 'billing';
            } elseif ($invEnd !== null) {
                $expiresAt = $invEnd;
                $expirySource = 'invoice';
            } elseif ($trialEndsAt !== null) {
                $expiresAt = $trialEndsAt;
                $expirySource = 'trial';
            }
        }

        return [
            'trialEndsAt' => $trialEndsAt,
            'nextBillingDate' => $nextBillingDate,
            'expiresAt' => $expiresAt,
            'expirySource' => $expirySource,
            'trial_ends_at' => $trialEndsAt,
            'next_billing_date' => $nextBillingDate,
            'expires_at' => $expiresAt,
        ];
    }

    private static function getLatestPaidInvoiceEndMap(PDO $db, ?int $tenantId = null): array {
        $map = [];
        try {
            if ($tenantId !== null) {
                $stmt = $db->prepare("SELECT tenant_id, MAX(COALESCE(billing_period_end, due_date)) AS period_end
                    FROM saas_invoices
                    WHERE tenant_id = :tid AND status = 'paid'
                    GROUP BY tenant_id");
                $stmt->execute(['tid' => $tenantId]);
            } else {
                $stmt = $db->query("SELECT tenant_id, MAX(COALESCE(billing_period_end, due_date)) AS period_end
                    FROM saas_invoices
                    WHERE status = 'paid'
                    GROUP BY tenant_id");
            }
            if ($stmt) {
                foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $invRow) {
                    if (!empty($invRow['period_end'])) {
                        $map[(string)$invRow['tenant_id']] = (string)$invRow['period_end'];
                    }
                }
            }
        } catch (\Throwable $ignored) {}
        return $map;
    }

    public static function index(): void {
        $user = self::requireSaasAdmin(['saas_view_tenants', 'saas_manage_tenants', 'saas_view_network', 'saas_manage_network', 'saas_view_billing', 'saas_manage_billing', 'saas_view_finance', 'saas_manage_finance', 'saas_view_sms', 'saas_manage_sms']);
        $db = Database::getConnection();
        self::ensureTenantLimitsOltColumn($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        TenantBillingGuardService::ensureDefaultTenantExpiries($db);

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        $activeCustomersSub = SaaSPackageAutoUpgradeService::activeCustomersSubquery('t.tenant_id');

        $stmt = $db->query("SELECT 
            t.*,
            tl.max_customers,
            tl.max_routers,
            tl.max_olts,
            tl.max_resellers,
            p.max_olts as pkg_max_olts,
            p.name as saas_package_name,
            p.price as saas_package_price,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
            {$activeCustomersSub} as active_customers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'olt') as total_olts,
            (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.tenant_id) as total_users
            FROM tenants t
            LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
            LEFT JOIN saas_packages p ON p.id = t.saas_package_id
            ORDER BY t.tenant_id DESC");
        $rows = $stmt->fetchAll();

        $featureRows = [];
        try {
            $fStmt = $db->query("SELECT tenant_id, setting_key, setting_value FROM tenant_settings WHERE setting_key IN ('map_enabled', 'monitoring_enabled', 'hotspot_enabled', 'sms_enabled', 'customer_portal_enabled', 'reseller_enabled')");
            if ($fStmt) {
                foreach ($fStmt->fetchAll(PDO::FETCH_ASSOC) as $fr) {
                    $featureRows[(string)$fr['tenant_id']][$fr['setting_key']] = $fr['setting_value'];
                }
            }
        } catch (\Throwable $ignored) {}

        $latestInvMap = self::getLatestPaidInvoiceEndMap($db);

        $tenants = array_map(function($r) use ($featureRows, $latestInvMap) {
            $tidKey = (string)$r['tenant_id'];
            $tFlags = $featureRows[$tidKey] ?? [];
            $expiryMeta = self::resolveExpiryMeta($r, $latestInvMap[$tidKey] ?? null);
            $fVal = static fn(string $k, bool $def): bool =>
                (isset($tFlags[$k]) && $tFlags[$k] !== '' && $tFlags[$k] !== null)
                    ? filter_var($tFlags[$k], FILTER_VALIDATE_BOOLEAN)
                    : $def;

            $limits = [
                'maxRouters'            => (int)($r['max_routers'] ?? 10),
                'maxOlts'               => (int)($r['max_olts'] ?? $r['pkg_max_olts'] ?? 5),
                'maxUsers'              => (int)($r['max_resellers'] ?? 50),
                'maxCustomers'          => (int)($r['max_customers'] ?? 5000),
                'mapEnabled'            => $fVal('map_enabled', true),
                'monitoringEnabled'     => true,
                'hotspotEnabled'        => $fVal('hotspot_enabled', false),
                'smsEnabled'            => $fVal('sms_enabled', true),
                'customerPortalEnabled' => $fVal('customer_portal_enabled', true),
                'resellerEnabled'       => $fVal('reseller_enabled', true),
                'secondRouterEnabled'   => $fVal('second_router_enabled', false),
            ];

            return [
                // CamelCase for modern frontend
                'tenantId' => (string)$r['tenant_id'],
                'tenantCode' => $r['tenant_code'],
                'tenantName' => $r['tenant_name'],
                'tenantSlug' => $r['tenant_slug'],
                'businessEmail' => $r['business_email'],
                'businessPhone' => $r['business_phone'],
                'businessAddress' => $r['business_address'],
                'countryCode' => $r['country_code'] ?? 'BD',
                'timezone' => $r['timezone'] ?? 'Asia/Dhaka',
                'currencyCode' => $r['currency_code'] ?? 'BDT',
                'status' => $r['status'] ?? 'active',
                'trialEndsAt' => $expiryMeta['trialEndsAt'],
                'nextBillingDate' => $expiryMeta['nextBillingDate'],
                'expiresAt' => $expiryMeta['expiresAt'],
                'expirySource' => $expiryMeta['expirySource'],
                'activatedAt' => $r['activated_at'],
                'createdAt' => $r['created_at'],
                'updatedAt' => $r['updated_at'] ?? $r['created_at'],
                'totalCustomers' => (int)($r['total_customers'] ?? 0),
                'activeCustomers' => (int)($r['active_customers'] ?? 0),
                'saasPackageId' => $r['saas_package_id'] ? (int)$r['saas_package_id'] : null,
                'saasPackageName' => $r['saas_package_name'] ?? null,
                'totalRouters' => (int)($r['total_routers'] ?? 0),
                'totalOlts' => (int)($r['total_olts'] ?? 0),
                'totalUsers' => (int)($r['total_users'] ?? 0),
                'logStorageMode' => $r['log_storage_mode'] ?? 'short_term_redis',
                'logRetentionDays' => (int)($r['log_retention_days'] ?? 365),
                'maxLiveLogs' => (int)($r['max_live_logs'] ?? 1000),
                'pppoeSyncMode' => $r['pppoe_sync_mode'] ?? 'polling_5m',
                'limits' => $limits,

                // SnakeCase backward compatibility
                'tenant_id' => (string)$r['tenant_id'],
                'tenant_code' => $r['tenant_code'],
                'tenant_name' => $r['tenant_name'],
                'tenant_slug' => $r['tenant_slug'],
                'business_email' => $r['business_email'],
                'business_phone' => $r['business_phone'],
                'business_address' => $r['business_address'],
                'log_storage_mode' => $r['log_storage_mode'] ?? 'short_term_redis',
                'log_retention_days' => (int)($r['log_retention_days'] ?? 365),
                'max_live_logs' => (int)($r['max_live_logs'] ?? 1000),
                'pppoe_sync_mode' => $r['pppoe_sync_mode'] ?? 'polling_5m',
                'total_customers' => (int)($r['total_customers'] ?? 0),
                'active_customers' => (int)($r['active_customers'] ?? 0),
                'total_routers' => (int)($r['total_routers'] ?? 0),
                'total_olts' => (int)($r['total_olts'] ?? 0),
                'total_users' => (int)($r['total_users'] ?? 0),
                'max_customers' => (int)($r['max_customers'] ?? 5000),
                'max_routers' => (int)($r['max_routers'] ?? 10),
                'max_resellers' => (int)($r['max_resellers'] ?? 50),
                'created_at' => $r['created_at'],
                'updated_at' => $r['updated_at'] ?? $r['created_at'],
                'trial_ends_at' => $expiryMeta['trial_ends_at'],
                'next_billing_date' => $expiryMeta['next_billing_date'],
                'expires_at' => $expiryMeta['expires_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $tenants,
        ]);
    }

    public static function show(string $id): void {
        $user = self::requireSaasAdmin(['saas_view_tenants', 'saas_manage_tenants']);
        $db = Database::getConnection();
        self::ensureTenantLimitsOltColumn($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        if (is_numeric($id)) {
            TenantBillingGuardService::syncTenantExpiryState($db, (int)$id);
        }

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        $activeCustomersSub = SaaSPackageAutoUpgradeService::activeCustomersSubquery('t.tenant_id');

        $stmt = $db->prepare("SELECT 
            t.*,
            tl.max_customers,
            tl.max_routers,
            tl.max_olts,
            tl.max_resellers,
            p.max_olts as pkg_max_olts,
            p.name as saas_package_name,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
            {$activeCustomersSub} as active_customers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers
            FROM tenants t
            LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
            LEFT JOIN saas_packages p ON p.id = t.saas_package_id
            WHERE t.tenant_id = :id LIMIT 1");
        $stmt->execute(['id' => $id]);
        $tenant = $stmt->fetch();

        if (!$tenant) {
            Response::error('Tenant not found', 404);
        }

        $flags = self::getTenantFeatureFlags($db, (int)$tenant['tenant_id']);
        $limits = array_merge([
            'maxRouters'   => (int)($tenant['max_routers'] ?? 10),
            'maxOlts'      => (int)($tenant['max_olts'] ?? $tenant['pkg_max_olts'] ?? 5),
            'maxUsers'     => (int)($tenant['max_resellers'] ?? 50),
            'maxCustomers' => (int)($tenant['max_customers'] ?? 5000),
        ], $flags);

        $latestInvMap = self::getLatestPaidInvoiceEndMap($db, (int)$tenant['tenant_id']);
        $expiryMeta = self::resolveExpiryMeta($tenant, $latestInvMap[(string)$tenant['tenant_id']] ?? null);

        $data = [
            // CamelCase
            'tenantId' => (string)$tenant['tenant_id'],
            'tenantCode' => $tenant['tenant_code'],
            'tenantName' => $tenant['tenant_name'],
            'tenantSlug' => $tenant['tenant_slug'],
            'businessEmail' => $tenant['business_email'],
            'businessPhone' => $tenant['business_phone'],
            'businessAddress' => $tenant['business_address'],
            'countryCode' => $tenant['country_code'] ?? 'BD',
            'timezone' => $tenant['timezone'] ?? 'Asia/Dhaka',
            'currencyCode' => $tenant['currency_code'] ?? 'BDT',
            'status' => $tenant['status'] ?? 'active',
            'trialEndsAt' => $expiryMeta['trialEndsAt'],
            'nextBillingDate' => $expiryMeta['nextBillingDate'],
            'expiresAt' => $expiryMeta['expiresAt'],
            'expirySource' => $expiryMeta['expirySource'],
            'activatedAt' => $tenant['activated_at'],
            'createdAt' => $tenant['created_at'],
            'updatedAt' => $tenant['updated_at'] ?? $tenant['created_at'],
            'totalCustomers' => (int)$tenant['total_customers'],
            'activeCustomers' => (int)($tenant['active_customers'] ?? 0),
            'saasPackageName' => $tenant['saas_package_name'] ?? null,
            'totalRouters' => (int)$tenant['total_routers'],
            'logStorageMode' => $tenant['log_storage_mode'] ?? 'short_term_redis',
            'logRetentionDays' => (int)($tenant['log_retention_days'] ?? 365),
            'maxLiveLogs' => (int)($tenant['max_live_logs'] ?? 1000),
            'pppoeSyncMode' => $tenant['pppoe_sync_mode'] ?? 'polling_5m',
            'limits' => $limits,

            // SnakeCase
            'tenant_id' => (string)$tenant['tenant_id'],
            'tenant_code' => $tenant['tenant_code'],
            'tenant_name' => $tenant['tenant_name'],
            'tenant_slug' => $tenant['tenant_slug'],
            'business_email' => $tenant['business_email'],
            'business_phone' => $tenant['business_phone'],
            'business_address' => $tenant['business_address'],
            'log_storage_mode' => $tenant['log_storage_mode'] ?? 'short_term_redis',
            'log_retention_days' => (int)($tenant['log_retention_days'] ?? 365),
            'max_live_logs' => (int)($tenant['max_live_logs'] ?? 1000),
            'pppoe_sync_mode' => $tenant['pppoe_sync_mode'] ?? 'polling_5m',
        ];

        Response::json([
            'success' => true,
            'data' => $data,
        ]);
    }

    public static function profile(string $id): void {
        $user = self::requireSaasAdmin(['saas_view_tenants', 'saas_manage_tenants', 'saas_view_network', 'saas_manage_network']);
        $db = Database::getConnection();
        self::ensureTenantLimitsOltColumn($db);

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        $activeCustomersSub = SaaSPackageAutoUpgradeService::activeCustomersSubquery('t.tenant_id');

        $stmt = $db->prepare("SELECT 
            t.*,
            tl.max_customers,
            tl.max_routers,
            tl.max_olts,
            tl.max_resellers,
            p.max_olts as pkg_max_olts,
            p.name as saas_package_name,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
            {$activeCustomersSub} as active_customers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers
            FROM tenants t
            LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
            LEFT JOIN saas_packages p ON p.id = t.saas_package_id
            WHERE t.tenant_id = :id LIMIT 1");
        $stmt->execute(['id' => $id]);
        $tenant = $stmt->fetch();

        if (!$tenant) {
            Response::error('Tenant not found', 404);
        }

        $flags = self::getTenantFeatureFlags($db, (int)$tenant['tenant_id']);
        $limits = array_merge([
            'maxRouters'   => (int)($tenant['max_routers'] ?? 10),
            'maxOlts'      => (int)($tenant['max_olts'] ?? $tenant['pkg_max_olts'] ?? 5),
            'maxUsers'     => (int)($tenant['max_resellers'] ?? 50),
            'maxCustomers' => (int)($tenant['max_customers'] ?? 5000),
        ], $flags);

        $latestInvMap = self::getLatestPaidInvoiceEndMap($db, (int)$tenant['tenant_id']);
        $expiryMeta = self::resolveExpiryMeta($tenant, $latestInvMap[(string)$tenant['tenant_id']] ?? null);

        $tenantData = [
            'tenantId' => (string)$tenant['tenant_id'],
            'tenantCode' => $tenant['tenant_code'],
            'tenantName' => $tenant['tenant_name'],
            'tenantSlug' => $tenant['tenant_slug'],
            'businessEmail' => $tenant['business_email'],
            'businessPhone' => $tenant['business_phone'],
            'businessAddress' => $tenant['business_address'],
            'countryCode' => $tenant['country_code'] ?? 'BD',
            'timezone' => $tenant['timezone'] ?? 'Asia/Dhaka',
            'currencyCode' => $tenant['currency_code'] ?? 'BDT',
            'status' => $tenant['status'] ?? 'active',
            'trialEndsAt' => $expiryMeta['trialEndsAt'],
            'nextBillingDate' => $expiryMeta['nextBillingDate'],
            'expiresAt' => $expiryMeta['expiresAt'],
            'expirySource' => $expiryMeta['expirySource'],
            'activatedAt' => $tenant['activated_at'],
            'createdAt' => $tenant['created_at'],
            'updatedAt' => $tenant['updated_at'] ?? $tenant['created_at'],
            'totalCustomers' => (int)$tenant['total_customers'],
            'activeCustomers' => (int)($tenant['active_customers'] ?? 0),
            'saasPackageName' => $tenant['saas_package_name'] ?? null,
            'totalRouters' => (int)$tenant['total_routers'],
            'logStorageMode' => $tenant['log_storage_mode'] ?? 'short_term_redis',
            'logRetentionDays' => (int)($tenant['log_retention_days'] ?? 365),
            'maxLiveLogs' => (int)($tenant['max_live_logs'] ?? 1000),
            'pppoeSyncMode' => $tenant['pppoe_sync_mode'] ?? 'polling_5m',
            'limits' => $limits,
            'tenant_id' => (string)$tenant['tenant_id'],
            'tenant_code' => $tenant['tenant_code'],
            'tenant_name' => $tenant['tenant_name'],
            'log_storage_mode' => $tenant['log_storage_mode'] ?? 'short_term_redis',
            'log_retention_days' => (int)($tenant['log_retention_days'] ?? 365),
            'max_live_logs' => (int)($tenant['max_live_logs'] ?? 1000),
            'pppoe_sync_mode' => $tenant['pppoe_sync_mode'] ?? 'polling_5m',
        ];

        // Fetch settings from tenant_settings table
        $stmtSet = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = :tid");
        $stmtSet->execute(['tid' => $id]);
        $settingsRows = $stmtSet->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $settings = [
            'tenantSettingsId'      => (string)$tenant['tenant_id'],
            'tenantId'              => (string)$tenant['tenant_id'],
            'mapEnabled'            => $flags['mapEnabled'],
            'monitoringEnabled'     => $flags['monitoringEnabled'],
            'hotspotEnabled'        => $flags['hotspotEnabled'],
            'smsEnabled'            => $flags['smsEnabled'],
            'customerPortalEnabled' => $flags['customerPortalEnabled'],
            'resellerEnabled'       => $flags['resellerEnabled'],
            'secondRouterEnabled'   => $flags['secondRouterEnabled'],
            'paymentBkashEnabled'   => isset($settingsRows['payment_bkash_enabled']) ? (bool)$settingsRows['payment_bkash_enabled'] : false,
            'paymentSurjopayEnabled'=> isset($settingsRows['payment_surjopay_enabled']) ? (bool)$settingsRows['payment_surjopay_enabled'] : false,
            'paymentSslEnabled'     => isset($settingsRows['payment_ssl_enabled']) ? (bool)$settingsRows['payment_ssl_enabled'] : false,
            'createdAt'             => $tenant['created_at'],
            'updatedAt'             => $tenant['updated_at'] ?? $tenant['created_at'],
        ];

        // Payment gateways
        $realTid = (int)$tenant['tenant_id'];
        $stmtPg = $db->prepare("SELECT * FROM payment_gateway_settings WHERE tenant_id = :tid");
        $stmtPg->execute(['tid' => $realTid]);
        $pgRows = $stmtPg->fetchAll() ?: [];
        $paymentGateways = array_map(function($pg) {
            return [
                'paymentGatewaySettingsId' => (string)$pg['id'],
                'tenantId' => (string)$pg['tenant_id'],
                'gateway' => $pg['gateway'],
                'isEnabled' => (bool)$pg['is_active'],
                'credentials' => [
                    'apiContextRoot' => $pg['api_context_root'] ?? '',
                    'appKey' => $pg['app_key'] ?? '',
                    'appSecret' => self::maskSecret($pg['app_secret'] ?? ''),
                    'username' => $pg['username'] ?? '',
                    'password' => self::maskSecret($pg['password'] ?? ''),
                    'store_id' => $pg['app_key'] ?? '',
                    'store_passwd' => self::maskSecret($pg['app_secret'] ?? ''),
                    'apiKey' => $pg['username'] ?? '',
                    'apiSecret' => self::maskSecret($pg['password'] ?? ''),
                    'prefix' => $pg['app_key'] ?? 'NOK',
                    'sandbox' => (bool)$pg['is_sandbox'],
                ],
                'createdAt' => $pg['created_at'],
                'updatedAt' => $pg['updated_at'],
            ];
        }, $pgRows);

        if (empty($paymentGateways)) {
            $paymentGateways = [
                [
                    'paymentGatewaySettingsId' => '1',
                    'tenantId' => (string)$realTid,
                    'gateway' => 'bkash',
                    'isEnabled' => false,
                    'credentials' => [
                        'apiContextRoot' => '',
                        'appKey' => '',
                        'appSecret' => '',
                        'username' => '',
                        'password' => '',
                        'sandbox' => true,
                    ],
                ],
                [
                    'paymentGatewaySettingsId' => '2',
                    'tenantId' => (string)$realTid,
                    'gateway' => 'surjopay',
                    'isEnabled' => false,
                    'credentials' => [
                        'username' => '',
                        'password' => '',
                        'prefix' => 'NOK',
                        'apiKey' => '',
                        'apiSecret' => '',
                        'sandbox' => true,
                    ],
                ],
                [
                    'paymentGatewaySettingsId' => '3',
                    'tenantId' => (string)$realTid,
                    'gateway' => 'ssl',
                    'isEnabled' => false,
                    'credentials' => [
                        'store_id' => '',
                        'store_passwd' => '',
                        'sandbox' => true,
                    ],
                ],
            ];
        }

        // SMS gateways
        $stmtSms = $db->prepare("SELECT * FROM sms_gateway_settings WHERE tenant_id = :tid");
        $stmtSms->execute(['tid' => $id]);
        $smsRows = $stmtSms->fetchAll() ?: [];
        $smsGateways = array_map(function($sms) {
            return [
                'smsGatewaySettingsId' => (string)$sms['id'],
                'tenantId' => (string)$sms['tenant_id'],
                'providerName' => $sms['provider'],
                'isEnabled' => (bool)$sms['is_active'],
                'credentials' => [
                    'userName' => $sms['api_username'] ?? '',
                    'apiKey' => self::maskSecret($sms['api_key'] ?? ''),
                    'senderId' => $sms['sender_id'] ?? '',
                    'balance' => (float)$sms['balance'],
                ],
                'createdAt' => $sms['created_at'],
                'updatedAt' => $sms['updated_at'],
            ];
        }, $smsRows);

        require_once __DIR__ . '/../lib/VpnHubService.php';
        VpnHubService::ensureSchema($db);

        // Fetch MikroTik Routers (includes credentials strictly for saas_admin view/edit)
        $stmtRouters = $db->prepare("SELECT 
            nd.network_device_id, nd.device_code, nd.device_name, nd.device_type, nd.vendor,
            nd.connection_mode, nd.management_ip, nd.vpn_ip, nd.vpn_username, nd.dns_name,
            nd.management_port, nd.winbox_port, nd.web_port, nd.api_type,
            nd.api_username, nd.api_password, nd.status,
            nd.last_sync_at, nd.created_at,
            (SELECT COUNT(*) FROM customer_network_accounts cna WHERE cna.network_device_id = nd.network_device_id) as total_customers
            FROM network_devices nd 
            WHERE nd.tenant_id = :tid AND nd.device_type = 'router'
            ORDER BY nd.network_device_id DESC");
        $stmtRouters->execute(['tid' => $id]);
        $routersRows = $stmtRouters->fetchAll() ?: [];
        $canViewNetworkCreds = strtolower((string)($user['role'] ?? '')) === 'saas_admin'
            || SaasPermissionService::hasPermission($db, $user, 'saas_manage_network')
            || SaasPermissionService::hasPermission($db, $user, 'saas_manage_tenants');
        $routers = array_map(function($r) use ($canViewNetworkCreds) {
            return [
                'networkDeviceId' => (string)$r['network_device_id'],
                'deviceCode' => $r['device_code'],
                'deviceName' => $r['device_name'],
                'deviceType' => $r['device_type'],
                'vendor' => $r['vendor'],
                'connectionMode' => $r['connection_mode'] ?? 'direct',
                'managementIp' => $r['management_ip'],
                'vpnIp' => $r['vpn_ip'] ?? null,
                'vpnUsername' => $r['vpn_username'] ?? null,
                'dnsName' => $r['dns_name'] ?? null,
                'managementPort' => (int)$r['management_port'],
                'winboxPort' => (int)($r['winbox_port'] ?? 8291),
                'webPort' => (int)($r['web_port'] ?? 80),
                'apiType' => $r['api_type'] ?? 'api',
                'apiUsername' => $r['api_username'] ?? '',
                'apiPassword' => $canViewNetworkCreds ? ($r['api_password'] ?? '') : (!empty($r['api_password']) ? '••••••••' : ''),
                'status' => $r['status'],
                'lastSyncAt' => $r['last_sync_at'],
                'totalCustomers' => (int)($r['total_customers'] ?? 0),
                'createdAt' => $r['created_at'],
            ];
        }, $routersRows);

        // Fetch OLT Devices (includes credentials strictly for saas_admin view/edit)
        $stmtOlts = $db->prepare("SELECT 
            nd.network_device_id, nd.device_code, nd.device_name, nd.device_type, nd.vendor,
            nd.management_ip, nd.dns_name, nd.management_port, nd.web_port,
            nd.api_username, nd.api_password, nd.snmp_community, nd.snmp_port,
            nd.pon_type, nd.total_pon_ports, nd.status,
            nd.last_sync_at, nd.created_at,
            (SELECT COUNT(*) FROM olt_onus o WHERE o.network_device_id = nd.network_device_id) as total_onus
            FROM network_devices nd 
            WHERE nd.tenant_id = :tid AND nd.device_type = 'olt'
            ORDER BY nd.network_device_id DESC");
        $stmtOlts->execute(['tid' => $id]);
        $oltsRows = $stmtOlts->fetchAll() ?: [];
        $olts = array_map(function($o) use ($canViewNetworkCreds) {
            return [
                'networkDeviceId' => (string)$o['network_device_id'],
                'deviceCode' => $o['device_code'],
                'deviceName' => $o['device_name'],
                'deviceType' => $o['device_type'],
                'vendor' => $o['vendor'],
                'managementIp' => $o['management_ip'],
                'dnsName' => $o['dns_name'] ?? null,
                'managementPort' => (int)$o['management_port'],
                'webPort' => (int)($o['web_port'] ?? 80),
                'apiUsername' => $o['api_username'] ?? '',
                'apiPassword' => $canViewNetworkCreds ? ($o['api_password'] ?? '') : (!empty($o['api_password']) ? '••••••••' : ''),
                'snmpCommunity' => $canViewNetworkCreds ? ($o['snmp_community'] ?? 'public') : (!empty($o['snmp_community']) ? '••••••••' : ''),
                'snmpPort' => (int)($o['snmp_port'] ?? 161),
                'ponType' => $o['pon_type'] ?? 'gpon',
                'totalPonPorts' => (int)($o['total_pon_ports'] ?? 8),
                'totalOnus' => (int)($o['total_onus'] ?? 0),
                'status' => $o['status'],
                'lastSyncAt' => $o['last_sync_at'],
                'createdAt' => $o['created_at'],
            ];
        }, $oltsRows);

        // Fetch Tenant Staff / Admin Users
        $stmtUsers = $db->prepare("SELECT user_id, email, username, first_name, last_name, phone, role, status, last_login_at, created_at 
            FROM users 
            WHERE tenant_id = :tid 
            ORDER BY user_id ASC");
        $stmtUsers->execute(['tid' => $id]);
        $userRows = $stmtUsers->fetchAll() ?: [];
        $usersList = array_map(function($u) {
            return [
                'userId' => (string)$u['user_id'],
                'email' => $u['email'],
                'username' => $u['username'],
                'firstName' => $u['first_name'],
                'lastName' => $u['last_name'],
                'phone' => $u['phone'],
                'role' => $u['role'],
                'status' => $u['status'],
                'lastLoginAt' => $u['last_login_at'],
                'createdAt' => $u['created_at'],
            ];
        }, $userRows);

        // Fetch Tenant Statistics
        $stmtStats = $db->prepare("SELECT 
            (SELECT COUNT(*) FROM customers WHERE tenant_id = :tid) as total_customers,
            (SELECT COUNT(*) FROM network_devices WHERE tenant_id = :tid AND device_type = 'router') as total_routers,
            (SELECT COUNT(*) FROM network_devices WHERE tenant_id = :tid AND device_type = 'olt') as total_olts,
            (SELECT COUNT(*) FROM olt_onus WHERE tenant_id = :tid) as total_onus,
            (SELECT COUNT(*) FROM users WHERE tenant_id = :tid AND role IN ('reseller', 'sub_reseller')) as total_resellers");
        $stmtStats->execute(['tid' => $id]);
        $statsRow = $stmtStats->fetch() ?: [];

        $stats = [
            'totalCustomers' => (int)($statsRow['total_customers'] ?? 0),
            'totalRouters' => (int)($statsRow['total_routers'] ?? 0),
            'totalOlts' => (int)($statsRow['total_olts'] ?? 0),
            'totalOnus' => (int)($statsRow['total_onus'] ?? 0),
            'totalResellers' => (int)($statsRow['total_resellers'] ?? 0),
        ];

        Response::json([
            'success' => true,
            'data' => [
                'tenant' => $tenantData,
                'settings' => $settings,
                'paymentGateways' => $paymentGateways,
                'smsGateways' => $smsGateways,
                'smsGateway' => $smsGateways[0] ?? null,
                'routers' => $routers,
                'olts' => $olts,
                'users' => $usersList,
                'stats' => $stats,
                'limits' => $limits,
                'features' => [
                    'mikrotikSync' => true,
                    'customerPortal' => true,
                    'smsNotifications' => true,
                    'resellerCommission' => true,
                ],
            ],
        ]);
    }

    public static function mySettings(): void {
        $user = AuthMiddleware::requireAuth();
        $role = strtolower(trim($user['role'] ?? ''));
        if (!in_array($role, ['saas_admin', 'admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin'], true)) {
            Response::error('Access denied. Administrator permissions required.', 403);
            return;
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $stmtPg = $db->prepare("SELECT * FROM payment_gateway_settings WHERE tenant_id = :tid");
        $stmtPg->execute(['tid' => $tenantId]);
        $pgs = array_map(function($pg) {
            $pg['app_secret'] = self::maskSecret($pg['app_secret'] ?? '');
            $pg['password'] = self::maskSecret($pg['password'] ?? '');
            return $pg;
        }, $stmtPg->fetchAll() ?: []);

        $stmtSms = $db->prepare("SELECT * FROM sms_gateway_settings WHERE tenant_id = :tid");
        $stmtSms->execute(['tid' => $tenantId]);
        $sms = array_map(function($s) {
            $s['api_key'] = self::maskSecret($s['api_key'] ?? '');
            return $s;
        }, $stmtSms->fetchAll() ?: []);

        $tStmt = $db->prepare("SELECT tenant_name, logo_url, business_email, business_phone, support_phone, business_address FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $tStmt->execute(['tid' => $tenantId]);
        $tInfo = $tStmt->fetch(PDO::FETCH_ASSOC);

        // Fetch settings from tenant_settings table
        $stmtSet = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = :tid");
        $stmtSet->execute(['tid' => $tenantId]);
        $settingsRows = $stmtSet->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        Response::json([
            'success' => true,
            'data' => [
                'settings' => [
                    'tenantSettingsId' => (string)$tenantId,
                    'tenantId' => (string)$tenantId,
                    'currency' => 'BDT',
                    'timezone' => 'Asia/Dhaka',
                    'companyName' => $tInfo['tenant_name'] ?? '',
                    'logoUrl' => $tInfo['logo_url'] ?? null,
                    'companyEmail' => $tInfo['business_email'] ?? '',
                    'ownerPhone' => $tInfo['business_phone'] ?? '',
                    'supportPhone' => $tInfo['support_phone'] ?? '',
                    'address' => $tInfo['business_address'] ?? '',
                    'mapEnabled'            => isset($settingsRows['map_enabled']) ? filter_var($settingsRows['map_enabled'], FILTER_VALIDATE_BOOLEAN) : true,
                    'monitoringEnabled'     => true,
                    'hotspotEnabled'        => isset($settingsRows['hotspot_enabled']) ? filter_var($settingsRows['hotspot_enabled'], FILTER_VALIDATE_BOOLEAN) : false,
                    'smsEnabled'            => isset($settingsRows['sms_enabled']) ? filter_var($settingsRows['sms_enabled'], FILTER_VALIDATE_BOOLEAN) : true,
                    'customerPortalEnabled' => isset($settingsRows['customer_portal_enabled']) ? filter_var($settingsRows['customer_portal_enabled'], FILTER_VALIDATE_BOOLEAN) : true,
                    'resellerEnabled'       => isset($settingsRows['reseller_enabled']) ? filter_var($settingsRows['reseller_enabled'], FILTER_VALIDATE_BOOLEAN) : true,
                    'secondRouterEnabled'   => isset($settingsRows['second_router_enabled']) ? filter_var($settingsRows['second_router_enabled'], FILTER_VALIDATE_BOOLEAN) : false,
                    'paymentBkashEnabled' => isset($settingsRows['payment_bkash_enabled']) ? (bool)$settingsRows['payment_bkash_enabled'] : false,
                    'paymentSurjopayEnabled' => isset($settingsRows['payment_surjopay_enabled']) ? (bool)$settingsRows['payment_surjopay_enabled'] : false,
                    'paymentSslEnabled' => isset($settingsRows['payment_ssl_enabled']) ? (bool)$settingsRows['payment_ssl_enabled'] : false,
                ],
                'paymentGateways' => $pgs,
                'smsGateways' => $sms,
            ],
        ]);
    }

    public static function smsProviders(): void {
        AuthMiddleware::requireStaffAuth();
        Response::json([
            'success' => true,
            'data' => [
                ['id' => 'mim_sms', 'name' => 'MIM SMS Gateway (mimsms.com)'],
                ['id' => 'bulksmsbd', 'name' => 'BulkSMS BD (bulksmsbd.net)'],
                ['id' => 'greenweb', 'name' => 'GreenWeb SMS (greenweb.com.bd)'],
                ['id' => 'infobip', 'name' => 'Infobip Global'],
            ],
        ]);
    }

    public static function generateUniqueTenantCode(PDO $db): string {
        $stmt = $db->query("SELECT tenant_code FROM tenants ORDER BY tenant_id DESC");
        $maxNum = 1000;
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $code = $row['tenant_code'] ?? '';
            if (preg_match('/^[0-9]+$/', $code)) {
                $num = (int)$code;
                if ($num > $maxNum) {
                    $maxNum = $num;
                }
            } elseif (preg_match('/([0-9]+)/', $code, $m)) {
                $num = (int)$m[1];
                if ($num < 1000) $num += 1000;
                if ($num > $maxNum) {
                    $maxNum = $num;
                }
            }
        }
        $nextNum = max($maxNum + 1, 1001);
        $candidate = (string)$nextNum;

        // Ensure completely collision-free
        $chk = $db->prepare("SELECT COUNT(*) FROM tenants WHERE tenant_code = :c");
        $chk->execute(['c' => $candidate]);
        while ((int)$chk->fetchColumn() > 0) {
            $nextNum++;
            $candidate = (string)$nextNum;
            $chk->execute(['c' => $candidate]);
        }

        return $candidate;
    }

    public static function nextCode(): void {
        self::requireSaasAdmin();
        $db = Database::getConnection();
        $code = self::generateUniqueTenantCode($db);
        Response::json([
            'success' => true,
            'nextCode' => $code,
            'suggestedCode' => $code
        ]);
    }

    public static function lookup(string $codeOrId): void {
        self::requireSaasAdmin(['saas_view_tenants', 'saas_manage_tenants']);
        $db = Database::getConnection();
        $q = trim($codeOrId);

        // Priority 1: Check by tenant_code (ISP unique ID number)
        $stmt = $db->prepare("SELECT 
            t.*,
            tl.max_customers,
            tl.max_routers,
            tl.max_resellers,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'olt') as total_olts
            FROM tenants t
            LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
            WHERE t.tenant_code = :code
            LIMIT 1");
        $stmt->execute(['code' => $q]);
        $tenant = $stmt->fetch(PDO::FETCH_ASSOC);

        // Fallback: check by tenant_id or slug if not found by code
        if (!$tenant) {
            $stmtFallback = $db->prepare("SELECT 
                t.*,
                tl.max_customers,
                tl.max_routers,
                tl.max_resellers,
                (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
                (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers,
                (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'olt') as total_olts
                FROM tenants t
                LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
                WHERE t.tenant_id = :tid OR t.tenant_slug = :slug
                LIMIT 1");
            $stmtFallback->execute([
                'tid' => is_numeric($q) ? (int)$q : 0,
                'slug' => $q
            ]);
            $tenant = $stmtFallback->fetch(PDO::FETCH_ASSOC);
        }

        if (!$tenant) {
            Response::json(['success' => false, 'message' => "ISP with ID or Code '{$q}' not found"], 404);
            return;
        }

        Response::json([
            'success' => true,
            'data' => [
                'tenantId' => (string)$tenant['tenant_id'],
                'tenantCode' => $tenant['tenant_code'],
                'tenantName' => $tenant['tenant_name'],
                'businessEmail' => $tenant['business_email'],
                'businessPhone' => $tenant['business_phone'],
                'status' => $tenant['status'],
                'webhookUrl' => "/api/payment/webhook?isp_id=" . $tenant['tenant_code'],
                'totalCustomers' => (int)($tenant['total_customers'] ?? 0),
                'totalRouters' => (int)($tenant['total_routers'] ?? 0),
                'totalOlts' => (int)($tenant['total_olts'] ?? 0),
            ]
        ]);
    }

    public static function create(): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $name = trim($data['tenantName'] ?? $data['tenant_name'] ?? '');
        $email = trim($data['businessEmail'] ?? $data['business_email'] ?? '');

        if (empty($name) || empty($email)) {
            Response::error('Tenant Name and Business Email are required', 400);
            return;
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        SaaSSchemaHelper::ensureTables($db);

        // Unique ISP ID Number verification & generation (Digits Only)
        $rawCode = trim($data['tenantCode'] ?? $data['tenant_code'] ?? '');
        $code = preg_replace('/\D/', '', $rawCode);
        if (empty($code)) {
            $code = self::generateUniqueTenantCode($db);
        } else {
            // Strictly enforce unique ISP ID number
            $chk = $db->prepare("SELECT COUNT(*) FROM tenants WHERE tenant_code = :c");
            $chk->execute(['c' => $code]);
            if ((int)$chk->fetchColumn() > 0) {
                Response::error("The ISP ID number '{$code}' is already registered. Please choose a different unique ID number.", 400);
                return;
            }
        }

        $slug = trim($data['tenantSlug'] ?? $data['tenant_slug'] ?? '');
        if (empty($slug)) {
            $slug = strtolower(preg_replace('/[^a-zA-Z0-9]/', '', $name)) . '-' . rand(10, 99);
        }

        $countryCode = strtoupper(trim($data['countryCode'] ?? $data['country_code'] ?? 'BD'));
        $status = $data['status'] ?? 'active';
        $phone = trim((string)($data['businessPhone'] ?? $data['business_phone'] ?? ''));
        $address = $data['businessAddress'] ?? $data['business_address'] ?? null;
        $adminPassword = trim((string)($data['adminPassword'] ?? ''));

        $saasPackageId = !empty($data['saasPackageId'])
            ? (int)$data['saasPackageId']
            : (!empty($data['saas_package_id']) ? (int)$data['saas_package_id'] : null);

        if ($phone === '') {
            Response::error('Business Phone is required', 400);
            return;
        }
        if ($adminPassword === '') {
            Response::error('Initial Admin Password is required', 400);
            return;
        }
        if (!$saasPackageId) {
            Response::error('SaaS Subscription Package is required', 400);
            return;
        }

        $selectedPkg = null;
        if ($saasPackageId) {
            $pkgStmt = $db->prepare("SELECT * FROM saas_packages WHERE id = :pid LIMIT 1");
            $pkgStmt->execute(['pid' => $saasPackageId]);
            $selectedPkg = $pkgStmt->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$selectedPkg) {
                Response::error('Selected SaaS package not found', 400);
                return;
            }
        }

        $defaultExpiryDate = TenantBillingGuardService::getNextMonthTenthDate();
        $parseDateOnly = static function ($v): ?string {
            $s = trim((string)$v);
            if ($s === '') return null;
            $ts = strtotime($s);
            return $ts !== false ? date('Y-m-d', $ts) : null;
        };
        $explicitNext = $parseDateOnly($data['nextBillingDate'] ?? ($data['next_billing_date'] ?? ($data['expiresAt'] ?? ($data['expires_at'] ?? ''))));
        $explicitTrial = $parseDateOnly($data['trialEndsAt'] ?? ($data['trial_ends_at'] ?? ($data['expiresAt'] ?? ($data['expires_at'] ?? ''))));
        $nextBillingDate = $explicitNext ?? $defaultExpiryDate;
        $trialEndsAt = strtolower((string)$status) === 'trial'
            ? (($explicitTrial ?? $defaultExpiryDate) . ' 00:00:00')
            : null;

        $stmt = $db->prepare("INSERT INTO tenants 
            (tenant_code, tenant_name, tenant_slug, business_email, business_phone, business_address, country_code, status, saas_package_id, trial_ends_at, next_billing_date)
            VALUES (:code, :name, :slug, :email, :phone, :addr, :country, :status, :pkg_id, :trial_ends_at, :next_billing_date)");
        $stmt->execute([
            'code' => $code,
            'name' => $name,
            'slug' => $slug,
            'email' => $email,
            'phone' => $phone,
            'addr' => $address,
            'country' => $countryCode,
            'status' => $status,
            'pkg_id' => $selectedPkg ? (int)$selectedPkg['id'] : null,
            'trial_ends_at' => $trialEndsAt,
            'next_billing_date' => $nextBillingDate,
        ]);

        $id = (int)$db->lastInsertId();

        // Sync quotas & feature permissions (from selected SaaS package or custom limits)
        $limits = is_array($data['limits'] ?? null) ? $data['limits'] : [];
        if ($selectedPkg) {
            require_once __DIR__ . '/SaaSPackagesController.php';
            SaaSPackagesController::syncTenantPackageQuotas($db, $id, $selectedPkg, $limits);
        } else {
            $maxCustomers = (int)($limits['maxCustomers'] ?? $limits['max_customers'] ?? 5000);
            $maxRouters = (int)($limits['maxRouters'] ?? $limits['max_routers'] ?? 10);
            $maxUsers = (int)($limits['maxUsers'] ?? $limits['max_resellers'] ?? 50);

            $stmtLim = $db->prepare("INSERT INTO tenant_limits (tenant_id, max_customers, max_routers, max_resellers)
                VALUES (:id, :mc, :mr, :mres)");
            $stmtLim->execute([
                'id' => $id,
                'mc' => $maxCustomers,
                'mr' => $maxRouters,
                'mres' => $maxUsers,
            ]);

            $setFeature = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
                VALUES (:tid, :k, :v, NOW(), NOW())
                ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");
            $defaultFeatures = [
                'map_enabled'             => !empty($limits['mapEnabled']) ? '1' : '0',
                'monitoring_enabled'      => '1',
                'sms_enabled'             => array_key_exists('smsEnabled', $limits) ? (!empty($limits['smsEnabled']) ? '1' : '0') : '1',
                'customer_portal_enabled' => array_key_exists('customerPortalEnabled', $limits) ? (!empty($limits['customerPortalEnabled']) ? '1' : '0') : '1',
                'reseller_enabled'        => array_key_exists('resellerEnabled', $limits) ? (!empty($limits['resellerEnabled']) ? '1' : '0') : '1',
                'second_router_enabled'   => !empty($limits['secondRouterEnabled']) ? '1' : '0',
            ];
            foreach ($defaultFeatures as $fk => $fv) {
                $setFeature->execute(['tid' => $id, 'k' => $fk, 'v' => $fv]);
            }
        }

        // Ensure ALL payment gateways start DISABLED for every newly created ISP
        $stmtInitGw = $db->prepare("INSERT INTO payment_gateway_settings
            (tenant_id, gateway, app_key, app_secret, username, password, is_sandbox, is_active)
            VALUES (:tid, :gw, '', '', '', '', 1, 0)");
        $stmtInitSet = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, :k, '0', NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = '0', updated_at = NOW()");
        foreach (['bkash', 'surjopay', 'ssl'] as $gwCode) {
            try {
                $stmtInitGw->execute(['tid' => $id, 'gw' => $gwCode]);
            } catch (\Throwable $ignore) {}
            try {
                $stmtInitSet->execute(['tid' => $id, 'k' => "payment_{$gwCode}_enabled"]);
            } catch (\Throwable $ignore) {}
        }

        // Create initial tenant admin user
        if (!empty($adminPassword)) {
            $passwordHash = password_hash($adminPassword, PASSWORD_BCRYPT);
            $stmtUser = $db->prepare("INSERT INTO users 
                (tenant_id, email, username, password_hash, first_name, last_name, phone, role, role_level, status)
                VALUES (:tid, :email, :username, :hash, :fn, :ln, :phone, 'admin', 100, 'active')");
            $stmtUser->execute([
                'tid' => $id,
                'email' => $email,
                'username' => strtolower($code) . '_admin',
                'hash' => $passwordHash,
                'fn' => $name,
                'ln' => '',
                'phone' => $phone,
            ]);
        }

        Response::json([
            'success' => true,
            'message' => 'Tenant created successfully',
            'data' => [
                'tenantId' => (string)$id,
                'tenant_id' => (string)$id,
                'tenantCode' => $code,
                'tenant_code' => $code,
                'tenantName' => $name,
                'tenant_name' => $name,
            ],
        ], 201);
    }

    public static function update(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $name = $data['tenantName'] ?? $data['tenant_name'] ?? null;
        $emailRaw = $data['businessEmail'] ?? $data['business_email'] ?? null;
        $email = $emailRaw !== null ? trim((string)$emailRaw) : null;
        $phone = $data['businessPhone'] ?? $data['business_phone'] ?? null;
        $address = $data['businessAddress'] ?? $data['business_address'] ?? null;
        $status = $data['status'] ?? null;
        $country = $data['countryCode'] ?? $data['country_code'] ?? null;
        $rawCode = isset($data['tenantCode']) || isset($data['tenant_code']) ? ($data['tenantCode'] ?? $data['tenant_code']) : null;
        $code = null;
        if ($rawCode !== null && trim((string)$rawCode) !== '') {
            $code = preg_replace('/\D/', '', trim((string)$rawCode));
        }

        $stmtCur = $db->prepare("SELECT tenant_id, business_email, status FROM tenants WHERE tenant_id = :id LIMIT 1");
        $stmtCur->execute(['id' => $id]);
        $currentTenant = $stmtCur->fetch(PDO::FETCH_ASSOC);
        $oldEmail = $currentTenant ? (string)($currentTenant['business_email'] ?? '') : '';

        $updates = [];
        $params = ['id' => $id];

        if ($code !== null && $code !== '') {
            $chk = $db->prepare("SELECT COUNT(*) FROM tenants WHERE tenant_code = :c AND tenant_id != :id");
            $chk->execute(['c' => $code, 'id' => $id]);
            if ((int)$chk->fetchColumn() > 0) {
                Response::error("The ISP ID number '{$code}' is already registered to another ISP.", 400);
                return;
            }
            $updates[] = "tenant_code = :code";
            $params['code'] = $code;
        }

        if ($email !== null && $email !== '') {
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                Response::error('Please enter a valid business email address.', 400);
                return;
            }
            $chkEmail = $db->prepare("SELECT COUNT(*) FROM tenants WHERE LOWER(business_email) = LOWER(:em) AND tenant_id != :id");
            $chkEmail->execute(['em' => $email, 'id' => $id]);
            if ((int)$chkEmail->fetchColumn() > 0) {
                Response::error("The business email '{$email}' is already registered to another ISP.", 400);
                return;
            }
            $updates[] = "business_email = :email";
            $params['email'] = $email;
        }

        if ($name !== null) { $updates[] = "tenant_name = :name"; $params['name'] = $name; }
        if ($phone !== null) { $updates[] = "business_phone = :phone"; $params['phone'] = $phone; }
        if ($address !== null) { $updates[] = "business_address = :addr"; $params['addr'] = $address; }
        if ($status !== null) { $updates[] = "status = :status"; $params['status'] = $status; }
        if ($country !== null) { $updates[] = "country_code = :country"; $params['country'] = $country; }

        $hasExpiryField = array_key_exists('expiresAt', $data) || array_key_exists('expires_at', $data)
            || array_key_exists('nextBillingDate', $data) || array_key_exists('next_billing_date', $data)
            || array_key_exists('trialEndsAt', $data) || array_key_exists('trial_ends_at', $data);
        if ($hasExpiryField) {
            $rawNext = $data['nextBillingDate'] ?? ($data['next_billing_date'] ?? null);
            $rawTrial = $data['trialEndsAt'] ?? ($data['trial_ends_at'] ?? null);
            $rawExp = $data['expiresAt'] ?? ($data['expires_at'] ?? null);
            $effectiveStatus = strtolower((string)($status ?? ($currentTenant['status'] ?? 'active')));

            $parseDateOnly = static function ($v): ?string {
                $s = trim((string)$v);
                if ($s === '') return null;
                $ts = strtotime($s);
                return $ts !== false ? date('Y-m-d', $ts) : null;
            };

            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            $defaultExpiryDate = TenantBillingGuardService::getNextMonthTenthDate();

            if ($rawNext !== null || ($rawExp !== null && $effectiveStatus !== 'trial')) {
                $val = $rawNext !== null ? $parseDateOnly($rawNext) : $parseDateOnly($rawExp);
                if ($val === null && in_array($effectiveStatus, ['active', 'trial'], true)) {
                    $val = $defaultExpiryDate;
                }
                $updates[] = "next_billing_date = :next_billing_date";
                $params['next_billing_date'] = $val;
            }
            if ($rawTrial !== null || ($rawExp !== null && $effectiveStatus === 'trial')) {
                $datePart = $rawTrial !== null ? $parseDateOnly($rawTrial) : $parseDateOnly($rawExp);
                if ($datePart === null && $effectiveStatus === 'trial') {
                    $datePart = $defaultExpiryDate;
                }
                $updates[] = "trial_ends_at = :trial_ends_at";
                $params['trial_ends_at'] = $datePart !== null ? ($datePart . ' 00:00:00') : null;
            }
        }

        if (!empty($updates)) {
            $sql = "UPDATE tenants SET " . implode(', ', $updates) . " WHERE tenant_id = :id";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
        }

        // Sync downline user/reseller suspension if SaaS Admin changed tenant status
        if ($status !== null) {
            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            $newStatusLower = strtolower(trim((string)$status));
            $oldStatusLower = strtolower(trim((string)($currentTenant['status'] ?? 'active')));
            if (in_array($newStatusLower, ['suspended', 'expired', 'terminated'], true)) {
                TenantBillingGuardService::suspendTenantAndDownlines($db, (int)$id, $newStatusLower);
            } elseif ($newStatusLower === 'active' && in_array($oldStatusLower, ['suspended', 'expired'], true)) {
                TenantBillingGuardService::reactivateTenantAndDownlines($db, (int)$id, false);
            }
        }

        // Sync primary ISP admin email if business_email changed and matched the previous tenant email
        if ($email !== null && $email !== '' && strcasecmp($email, $oldEmail) !== 0) {
            try {
                $chkUserEmail = $db->prepare("SELECT COUNT(*) FROM users WHERE LOWER(email) = LOWER(:em) AND tenant_id != :tid");
                $chkUserEmail->execute(['em' => $email, 'tid' => $id]);
                if ((int)$chkUserEmail->fetchColumn() === 0) {
                    $db->prepare("UPDATE users SET email = :em, updated_at = NOW() WHERE tenant_id = :tid AND role IN ('admin', 'isp_admin') AND LOWER(email) = LOWER(:old_em) LIMIT 1")
                       ->execute(['em' => $email, 'tid' => $id, 'old_em' => $oldEmail]);
                }
            } catch (\Throwable $ignore) {}
        }

        // Handle limits update if sent inside update payload
        if (isset($data['limits']) && is_array($data['limits'])) {
            $limits = $data['limits'];
            $maxCustomers = (int)($limits['maxCustomers'] ?? $limits['max_customers'] ?? 5000);
            $maxRouters = (int)($limits['maxRouters'] ?? $limits['max_routers'] ?? 10);
            $maxUsers = (int)($limits['maxUsers'] ?? $limits['max_resellers'] ?? 50);

            $stmtLim = $db->prepare("INSERT INTO tenant_limits (tenant_id, max_customers, max_routers, max_resellers)
                VALUES (:id, :mc, :mr, :mres)
                ON DUPLICATE KEY UPDATE max_customers = VALUES(max_customers), max_routers = VALUES(max_routers), max_resellers = VALUES(max_resellers)");
            $stmtLim->execute([
                'id' => $id,
                'mc' => $maxCustomers,
                'mr' => $maxRouters,
                'mres' => $maxUsers,
            ]);
        }

        // Handle admin password update if provided
        if (!empty($data['adminPassword'])) {
            $passwordHash = password_hash($data['adminPassword'], PASSWORD_BCRYPT);
            
            $tStmt = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_id = :id OR tenant_code = :code OR tenant_slug = :slug LIMIT 1");
            $tStmt->execute(['id' => $id, 'code' => $id, 'slug' => $id]);
            $realTenantId = $tStmt->fetchColumn() ?: (is_numeric($id) ? (int)$id : 0);

            $stmtUser = $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE tenant_id = :tid AND role IN ('admin', 'isp_admin') ORDER BY user_id ASC LIMIT 1");
            $stmtUser->execute([
                'hash' => $passwordHash,
                'tid' => $realTenantId,
            ]);
            if ($stmtUser->rowCount() === 0) {
                $uCheck = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid ORDER BY user_id ASC LIMIT 1");
                $uCheck->execute(['tid' => $realTenantId]);
                $foundUserId = $uCheck->fetchColumn();
                if ($foundUserId) {
                    $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE user_id = :uid")
                        ->execute(['hash' => $passwordHash, 'uid' => $foundUserId]);
                }
            }
        }

        Response::json(['success' => true, 'message' => 'Tenant updated']);
    }

    public static function updateLimits(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();
        self::ensureTenantLimitsOltColumn($db);

        $maxOlts = isset($data['max_olts']) || isset($data['maxOlts'])
            ? (int)($data['max_olts'] ?? $data['maxOlts'])
            : null;

        $stmt = $db->prepare("INSERT INTO tenant_limits (tenant_id, max_customers, max_routers, max_olts, max_resellers)
            VALUES (:id, :mc, :mr, :mo, :mres)
            ON DUPLICATE KEY UPDATE
                max_customers = VALUES(max_customers),
                max_routers = VALUES(max_routers),
                max_olts = COALESCE(VALUES(max_olts), max_olts),
                max_resellers = VALUES(max_resellers)");
        $stmt->execute([
            'id' => $id,
            'mc' => (int)($data['max_customers'] ?? $data['maxCustomers'] ?? 5000),
            'mr' => (int)($data['max_routers'] ?? $data['maxRouters'] ?? 10),
            'mo' => $maxOlts,
            'mres' => (int)($data['max_resellers'] ?? $data['maxUsers'] ?? 50),
        ]);

        Response::json(['success' => true, 'message' => 'Limits updated']);
    }

    public static function updateFeatures(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value) 
            VALUES (:tid, :key, :val) 
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");

        $featureKeyMap = [
            'mapEnabled'            => 'map_enabled',
            'hotspotEnabled'        => 'hotspot_enabled',
            'smsEnabled'            => 'sms_enabled',
            'customerPortalEnabled' => 'customer_portal_enabled',
            'resellerEnabled'       => 'reseller_enabled',
            'secondRouterEnabled'   => 'second_router_enabled',
        ];

        foreach ($featureKeyMap as $payloadKey => $settingKey) {
            if (isset($data[$payloadKey])) {
                $stmt->execute(['tid' => $id, 'key' => $settingKey, 'val' => $data[$payloadKey] ? '1' : '0']);
            }
        }

        // Keep sms_gateway_settings.is_active aligned when SMS module is toggled off/on
        if (isset($data['smsEnabled'])) {
            try {
                $db->prepare("UPDATE sms_gateway_settings SET is_active = :act WHERE tenant_id = :tid")
                   ->execute(['act' => $data['smsEnabled'] ? 1 : 0, 'tid' => $id]);
            } catch (\Throwable $ignored) {}
        }

        Response::json([
            'success' => true,
            'message' => 'Features updated',
            'data' => self::getTenantFeatureFlags($db, (int)$id),
        ]);
    }

    public static function updatePaymentGateways(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $gateways = $data['gateways'] ?? [];
        $db = Database::getConnection();

        // Resolve real integer tenant_id if tenant_code or slug passed
        $tStmt = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_id = :id OR tenant_code = :code OR tenant_slug = :slug LIMIT 1");
        $tStmt->execute(['id' => $id, 'code' => $id, 'slug' => $id]);
        $realTenantId = $tStmt->fetchColumn();
        if (!$realTenantId) {
            $realTenantId = is_numeric($id) ? (int)$id : 0;
        }

        foreach ($gateways as $gw) {
            $name = strtolower(trim($gw['gateway'] ?? ''));
            if ($name === 'sslcommerz') $name = 'ssl';
            $enabled = !empty($gw['isEnabled']) ? 1 : 0;
            $creds = $gw['credentials'] ?? [];

            $appKey = '';
            $appSecret = '';
            $username = '';
            $password = '';
            $apiContextRoot = trim($creds['apiContextRoot'] ?? ($creds['api_context_root'] ?? ''));
            if ($apiContextRoot === '') {
                $apiContextRoot = null;
            }
            $isSandbox = isset($creds['sandbox']) ? ($creds['sandbox'] ? 1 : 0) : 1;

            if ($name === 'bkash') {
                $appKey = $creds['appKey'] ?? ($creds['app_key'] ?? '');
                $appSecret = $creds['appSecret'] ?? ($creds['app_secret'] ?? '');
                $username = $creds['username'] ?? '';
                $password = $creds['password'] ?? '';
            } else if ($name === 'ssl') {
                $appKey = $creds['store_id'] ?? ($creds['storeId'] ?? ($creds['appKey'] ?? ''));
                $appSecret = $creds['store_passwd'] ?? ($creds['storePassword'] ?? ($creds['appSecret'] ?? ''));
            } else if ($name === 'surjopay') {
                $appKey = $creds['prefix'] ?? ($creds['appKey'] ?? 'NOK');
                $username = $creds['username'] ?? ($creds['apiKey'] ?? '');
                $password = $creds['password'] ?? ($creds['apiSecret'] ?? '');
            } else {
                $appKey = $creds['appKey'] ?? '';
                $appSecret = $creds['appSecret'] ?? '';
                $username = $creds['username'] ?? '';
                $password = $creds['password'] ?? '';
            }

            $stmt = $db->prepare("SELECT id, app_secret, password FROM payment_gateway_settings WHERE tenant_id = :tid AND gateway = :gw LIMIT 1");
            $stmt->execute(['tid' => $realTenantId, 'gw' => $name]);
            $exists = $stmt->fetch();

            if ($exists) {
                $finalAppSecret = ($appSecret === '' || $appSecret === '********')
                    ? ($exists['app_secret'] ?? '')
                    : CryptoService::encrypt($appSecret);
                $finalPassword = ($password === '' || $password === '********')
                    ? ($exists['password'] ?? '')
                    : CryptoService::encrypt($password);
                $stmtUp = $db->prepare("UPDATE payment_gateway_settings 
                    SET is_active = :act, 
                        app_key = :ak, 
                        app_secret = :as,
                        username = :un,
                        password = :pw,
                        api_context_root = :acr,
                        is_sandbox = :sb,
                        updated_at = NOW()
                    WHERE id = :id");
                $stmtUp->execute([
                    'act' => $enabled,
                    'ak' => $appKey,
                    'as' => $finalAppSecret,
                    'un' => $username,
                    'pw' => $finalPassword,
                    'acr' => $apiContextRoot,
                    'sb' => $isSandbox,
                    'id' => $exists['id'],
                ]);
            } else {
                $stmtIn = $db->prepare("INSERT INTO payment_gateway_settings 
                    (tenant_id, gateway, app_key, app_secret, username, password, api_context_root, is_sandbox, is_active)
                    VALUES (:tid, :gw, :ak, :as, :un, :pw, :acr, :sb, :act)");
                $stmtIn->execute([
                    'tid' => $realTenantId,
                    'gw' => $name,
                    'ak' => $appKey,
                    'as' => ($appSecret === '********' ? '' : (CryptoService::encrypt($appSecret) ?? '')),
                    'un' => $username,
                    'pw' => ($password === '********' ? '' : (CryptoService::encrypt($password) ?? '')),
                    'acr' => $apiContextRoot,
                    'sb' => $isSandbox,
                    'act' => $enabled,
                ]);
            }

            // Sync with tenant_settings table
            $settingKey = "payment_{$name}_enabled";
            $stmtSet = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
                VALUES (:tid, :k, :v, NOW(), NOW())
                ON DUPLICATE KEY UPDATE setting_value = :v2, updated_at = NOW()");
            $stmtSet->execute([
                'tid' => $realTenantId,
                'k' => $settingKey,
                'v' => (string)$enabled,
                'v2' => (string)$enabled,
            ]);
        }

        Response::json(['success' => true, 'message' => 'Payment gateways updated successfully']);
    }

    public static function updateSmsGateway(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $realTenantId = is_numeric($id) ? (int)$id : 0;
        $tStmt = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_id = :id OR tenant_code = :code OR tenant_slug = :slug LIMIT 1");
        $tStmt->execute(['id' => $realTenantId, 'code' => $id, 'slug' => $id]);
        $tid = $tStmt->fetchColumn();
        if ($tid) {
            $realTenantId = (int)$tid;
        }

        $provider = trim($data['providerName'] ?? ($data['provider'] ?? 'mim_sms'));
        $enabled = !empty($data['isEnabled']) ? 1 : 0;
        $creds = $data['credentials'] ?? [];

        // Ensure api_username column exists even on older databases
        if (!$db->query("SHOW COLUMNS FROM sms_gateway_settings LIKE 'api_username'")->fetchColumn()) {
            $db->exec("ALTER TABLE sms_gateway_settings ADD COLUMN api_username VARCHAR(255) DEFAULT NULL AFTER provider");
        }

        $apiUsername = trim((string)($creds['userName'] ?? ($creds['username'] ?? ($creds['api_username'] ?? ''))));
        $apiKey = trim((string)($creds['apiKey'] ?? ($creds['apikey'] ?? ($creds['api_key'] ?? ''))));
        $senderId = trim((string)($creds['senderId'] ?? ($creds['senderName'] ?? ($creds['sender_id'] ?? ''))));

        $stmt = $db->prepare("SELECT id, api_key FROM sms_gateway_settings WHERE tenant_id = :tid LIMIT 1");
        $stmt->execute(['tid' => $realTenantId]);
        $exists = $stmt->fetch();

        if ($exists) {
            $finalApiKey = ($apiKey === '' || $apiKey === '********')
                ? ($exists['api_key'] ?? '')
                : CryptoService::encrypt($apiKey);
            $stmtUp = $db->prepare("UPDATE sms_gateway_settings 
                SET provider = :p, api_username = :au, is_active = :act, api_key = :ak, sender_id = :sid
                WHERE id = :id");
            $stmtUp->execute([
                'p' => $provider,
                'au' => $apiUsername !== '' ? $apiUsername : null,
                'act' => $enabled,
                'ak' => $finalApiKey,
                'sid' => $senderId,
                'id' => $exists['id'],
            ]);
        } else {
            $stmtIn = $db->prepare("INSERT INTO sms_gateway_settings (tenant_id, provider, api_username, api_key, sender_id, is_active)
                VALUES (:tid, :p, :au, :ak, :sid, :act)");
            $stmtIn->execute([
                'tid' => $realTenantId,
                'p' => $provider,
                'au' => $apiUsername !== '' ? $apiUsername : null,
                'ak' => ($apiKey === '********' ? '' : (CryptoService::encrypt($apiKey) ?? '')),
                'sid' => $senderId,
                'act' => $enabled,
            ]);
        }

        // Sync sms_enabled in tenant_settings
        $stmtSet = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, 'sms_enabled', :v, NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = :v2, updated_at = NOW()");
        $stmtSet->execute([
            'tid' => $realTenantId,
            'v' => (string)$enabled,
            'v2' => (string)$enabled,
        ]);

        Response::json(['success' => true, 'message' => 'SMS gateway updated successfully']);
    }

    public static function sendSmsTest(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $realTenantId = is_numeric($id) ? (int)$id : 0;
        $tStmt = $db->prepare("SELECT tenant_id, tenant_name FROM tenants WHERE tenant_id = :id OR tenant_code = :code OR tenant_slug = :slug LIMIT 1");
        $tStmt->execute(['id' => $realTenantId, 'code' => $id, 'slug' => $id]);
        $row = $tStmt->fetch(PDO::FETCH_ASSOC);
        if ($row) {
            $realTenantId = (int)$row['tenant_id'];
        }

        $mobileNumber = trim($data['mobileNumber'] ?? ($data['phone'] ?? ''));
        if (empty($mobileNumber)) {
            Response::error('Mobile number is required', 400);
            return;
        }

        $ispName = $row['tenant_name'] ?? 'Mugdho';
        $testMsg = "Test SMS from {$ispName}. SMS Gateway is connected and working successfully!";

        require_once __DIR__ . '/../lib/SmsService.php';
        $res = SmsService::sendSingle($db, $realTenantId, $mobileNumber, $testMsg, 'test');

        if (!$res['success']) {
            Response::error($res['error'] ?? 'Failed to send test SMS. Please verify your API Key and Sender ID.', 400);
            return;
        }

        Response::json([
            'success' => true,
            'message' => 'Test SMS sent successfully to ' . $res['to'],
            'trx_id' => $res['trxn_id'],
        ]);
    }

    public static function resetAdminPassword(string $id): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $newPassword = trim($data['password'] ?? '');

        if (strlen($newPassword) < 8) {
            Response::error('Password must be at least 8 characters long', 400);
        }

        $db = Database::getConnection();
        $hash = password_hash($newPassword, PASSWORD_BCRYPT);

        // Resolve real integer tenant_id if tenant_code or slug passed
        $tStmt = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_id = :id OR tenant_code = :code OR tenant_slug = :slug LIMIT 1");
        $tStmt->execute(['id' => $id, 'code' => $id, 'slug' => $id]);
        $realTenantId = $tStmt->fetchColumn();
        if (!$realTenantId) {
            $realTenantId = is_numeric($id) ? (int)$id : 0;
        }

        $stmt = null;
        $targetUserId = !empty($data['userId']) ? (int)$data['userId'] : (!empty($data['user_id']) ? (int)$data['user_id'] : 0);

        if ($targetUserId > 0) {
            $uCheck = $db->prepare("SELECT user_id, username FROM users WHERE user_id = :uid AND tenant_id = :tid LIMIT 1");
            $uCheck->execute(['uid' => $targetUserId, 'tid' => $realTenantId]);
            $targetUser = $uCheck->fetch(PDO::FETCH_ASSOC);
            if (!$targetUser) {
                Response::error('Staff user not found under this tenant', 404);
                return;
            }
            $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE user_id = :uid AND tenant_id = :tid")
                ->execute(['hash' => $hash, 'uid' => $targetUserId, 'tid' => $realTenantId]);
            Response::json(['success' => true, 'message' => "Password reset successfully for {$targetUser['username']}"]);
            return;
        }

        $stmt = $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE tenant_id = :tid AND role IN ('admin', 'isp_admin') ORDER BY user_id ASC LIMIT 1");
        $stmt->execute(['hash' => $hash, 'tid' => $realTenantId]);

        if ($stmt->rowCount() === 0) {
            $uCheck = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid ORDER BY user_id ASC LIMIT 1");
            $uCheck->execute(['tid' => $realTenantId]);
            $foundUserId = $uCheck->fetchColumn();
            if ($foundUserId) {
                $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE user_id = :uid")
                    ->execute(['hash' => $hash, 'uid' => $foundUserId]);
            }
        }

        Response::json(['success' => true, 'message' => 'Admin password has been reset successfully']);
    }

    public static function updateLogPolicy(string $id): void {
        $user = self::requireSaasAdmin();

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $mode = $data['logStorageMode'] ?? $data['log_storage_mode'] ?? 'short_term_redis';
        $retentionDays = max(1, min(1095, (int)($data['logRetentionDays'] ?? $data['log_retention_days'] ?? 365)));
        $maxLiveLogs = max(100, min(50000, (int)($data['maxLiveLogs'] ?? $data['max_live_logs'] ?? 1000)));
        $pppoeSyncMode = $data['pppoeSyncMode'] ?? $data['pppoe_sync_mode'] ?? null;

        $allowedModes = ['short_term_redis', 'long_term_victoria', 'disabled'];
        if (!in_array($mode, $allowedModes, true)) {
            Response::json(['success' => false, 'message' => 'Invalid log_storage_mode. Allowed: short_term_redis, long_term_victoria, disabled'], 400);
            return;
        }

        if ($pppoeSyncMode !== null && !in_array($pppoeSyncMode, ['polling_5m', 'syslog_hybrid'], true)) {
            Response::json(['success' => false, 'message' => 'Invalid pppoe_sync_mode. Allowed: polling_5m, syslog_hybrid'], 400);
            return;
        }

        $db = Database::getConnection();
        $realTid = is_numeric($id) ? (int)$id : 0;

        $sql = "UPDATE tenants 
                SET log_storage_mode = :mode, 
                    log_retention_days = :retention, 
                    max_live_logs = :max_logs";
        $params = [
            'mode' => $mode,
            'retention' => $retentionDays,
            'max_logs' => $maxLiveLogs,
            'tid' => $realTid,
            'tcode' => $id,
        ];
        if ($pppoeSyncMode !== null) {
            $sql .= ", pppoe_sync_mode = :sync_mode";
            $params['sync_mode'] = $pppoeSyncMode;
        }
        $sql .= ", updated_at = NOW() WHERE tenant_id = :tid OR tenant_code = :tcode";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);

        Response::json([
            'success' => true,
            'message' => 'Log & sync policy updated successfully',
            'data' => [
                'logStorageMode' => $mode,
                'logRetentionDays' => $retentionDays,
                'maxLiveLogs' => $maxLiveLogs,
                'pppoeSyncMode' => $pppoeSyncMode ?? 'polling_5m',
            ]
        ]);
    }

    private static function deleteByIds(PDO $db, string $table, string $column, array $ids): void {
        if (empty($ids)) {
            return;
        }
        foreach (array_chunk($ids, 500) as $chunk) {
            $placeholders = implode(',', array_fill(0, count($chunk), '?'));
            $stmt = $db->prepare("DELETE FROM `{$table}` WHERE `{$column}` IN ({$placeholders})");
            $stmt->execute(array_values($chunk));
        }
    }

    public static function delete(string $id): void {
        self::requireSaasAdmin('saas_delete_tenants');
        $db = Database::getConnection();
        $tid = (int)$id;

        if ($tid <= 0) {
            Response::error('Invalid ISP tenant ID', 400);
            return;
        }

        require_once __DIR__ . '/CompanyProfileController.php';
        CompanyProfileController::ensureLogoColumns($db);
        $tStmt = $db->prepare("SELECT tenant_id, tenant_name, logo_url, logo_dark_url, logo_invoice_url, logo_hotspot_url FROM tenants WHERE tenant_id = :id LIMIT 1");
        $tStmt->execute(['id' => $tid]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);

        if (!$tenant) {
            Response::error('ISP tenant not found', 404);
            return;
        }

        $existingTables = [];
        foreach ($db->query("SHOW TABLES")->fetchAll(PDO::FETCH_COLUMN) as $tbl) {
            $existingTables[(string)$tbl] = true;
        }

        // Collect tenant users (never touch platform SaaS admins) and customers
        $uStmt = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND role NOT IN ('saas_admin', 'super_admin', 'superadmin')");
        $uStmt->execute(['tid' => $tid]);
        $userIds = array_map('intval', $uStmt->fetchAll(PDO::FETCH_COLUMN));

        $cStmt = $db->prepare("SELECT customer_id FROM customers WHERE tenant_id = :tid");
        $cStmt->execute(['tid' => $tid]);
        $customerIds = array_map('intval', $cStmt->fetchAll(PDO::FETCH_COLUMN));

        $db->beginTransaction();
        try {
            // 1. User-keyed tables without tenant_id
            foreach (['login_logs', 'user_permissions'] as $tbl) {
                if (isset($existingTables[$tbl])) {
                    self::deleteByIds($db, $tbl, 'user_id', $userIds);
                }
            }

            // 2. Customer-keyed child cleanup (covers any rows linked only by customer_id)
            foreach ([
                'client_task_logs',
                'customer_tickets',
                'customer_network_accounts',
                'customer_services',
                'ftth_box_ports',
                'payment_intents',
                'transactions',
                'invoices',
            ] as $tbl) {
                if (isset($existingTables[$tbl])) {
                    self::deleteByIds($db, $tbl, 'customer_id', $customerIds);
                }
            }

            // 3. All tenant-scoped tables in child-before-parent order
            $tenantTables = [
                'wallet_ledger',
                'wallet_transactions',
                'wallets',
                'reseller_ledger',
                'commission_logs',
                'payment_intents',
                'transactions',
                'invoices',
                'saas_invoices',
                'client_task_logs',
                'pppoe_connection_logs',
                'customer_tickets',
                'customer_network_accounts',
                'customer_services',
                'customer_id_reservations',
                'customers',
                'ftth_box_ports',
                'ftth_boxes',
                'ftth_cables',
                'ftth_noc_stations',
                'olt_onus',
                'olt_cron_runs',
                'access_profiles',
                'tier_packages',
                'reseller_plan_permission',
                'network_devices',
                'sub_areas',
                'service_areas',
                'sms_log',
                'sms_templates',
                'sms_gateway_settings',
                'payment_gateway_settings',
                'activity_logs',
                'billing_cron_runs',
                'tenant_settings',
                'tenant_limits',
                'tenant_sequences',
            ];

            foreach ($tenantTables as $tbl) {
                if (isset($existingTables[$tbl])) {
                    $delStmt = $db->prepare("DELETE FROM `{$tbl}` WHERE tenant_id = :tid");
                    $delStmt->execute(['tid' => $tid]);
                }
            }

            // 4. Delete all staff, reseller, admin, and customer user accounts belonging to this tenant
            $delUsers = $db->prepare("DELETE FROM users WHERE tenant_id = :tid AND role NOT IN ('saas_admin', 'super_admin', 'superadmin')");
            $delUsers->execute(['tid' => $tid]);

            // 5. Delete tenant row itself
            $delTenant = $db->prepare("DELETE FROM tenants WHERE tenant_id = :tid");
            $delTenant->execute(['tid' => $tid]);

            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Tenant permanent delete failed: ' . $e->getMessage());
            Response::error('Failed to delete ISP and its associated records. Please try again later.', 500);
            return;
        }

        // Clean up local uploaded logo files if present
        foreach (['logo_url', 'logo_dark_url', 'logo_invoice_url', 'logo_hotspot_url'] as $logoCol) {
            $logoUrl = trim((string)($tenant[$logoCol] ?? ''));
            if ($logoUrl !== '' && str_contains($logoUrl, '/uploads/logos/')) {
                $logoFile = __DIR__ . '/../uploads/logos/' . basename($logoUrl);
                if (is_file($logoFile)) {
                    @unlink($logoFile);
                }
            }
        }

        Response::json([
            'success' => true,
            'message' => 'ISP and all associated records permanently deleted',
        ]);
    }

    public static function packageUpgradeNotifications(): void {
        $user = AuthMiddleware::requireAuth();
        $role = strtolower(trim($user['role'] ?? ''));
        if (!in_array($role, ['saas_admin', 'super_admin', 'admin', 'isp_admin', 'tenant_admin', 'manager'], true)) {
            Response::error('Forbidden', 403);
            return;
        }
        $db = Database::getConnection();
        $isSaasAdmin = ($role === 'saas_admin' || ($user['user_type'] ?? '') === 'saas');
        $tenantId = $isSaasAdmin ? null : (int)(AuthMiddleware::getTenantId() ?: 0);

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        $unread = SaaSPackageAutoUpgradeService::getRecentUpgradeLogs($db, $tenantId, 10, true, $isSaasAdmin);
        $recent = SaaSPackageAutoUpgradeService::getRecentUpgradeLogs($db, $tenantId, 15, false, $isSaasAdmin);

        $quota = null;
        if (!$isSaasAdmin && $tenantId > 0) {
            $qStmt = $db->prepare("SELECT p.id, p.name, p.price, p.billing_cycle, COALESCE(tl.max_customers, p.max_customers) as max_customers
                FROM tenants t
                LEFT JOIN saas_packages p ON p.id = t.saas_package_id
                LEFT JOIN tenant_limits tl ON tl.tenant_id = t.tenant_id
                WHERE t.tenant_id = :tid LIMIT 1");
            $qStmt->execute(['tid' => $tenantId]);
            $q = $qStmt->fetch(PDO::FETCH_ASSOC);
            if ($q && !empty($q['id'])) {
                $quota = [
                    'packageName' => $q['name'],
                    'packagePrice' => (float)$q['price'],
                    'billingCycle' => $q['billing_cycle'],
                    'maxCustomers' => (int)$q['max_customers'],
                    'activeCustomers' => SaaSPackageAutoUpgradeService::countActiveCustomers($db, $tenantId),
                ];
            }
        }

        Response::json([
            'success' => true,
            'unread' => $unread,
            'recent' => $recent,
            'quota' => $quota,
        ]);
    }

    public static function dismissPackageUpgradeNotification(string $logId): void {
        $user = AuthMiddleware::requireAuth();
        $role = strtolower(trim($user['role'] ?? ''));
        if (!in_array($role, ['saas_admin', 'super_admin', 'admin', 'isp_admin', 'tenant_admin', 'manager'], true)) {
            Response::error('Forbidden', 403);
            return;
        }
        $db = Database::getConnection();
        $isSaasAdmin = ($role === 'saas_admin' || ($user['user_type'] ?? '') === 'saas');
        $tenantId = $isSaasAdmin ? null : (int)(AuthMiddleware::getTenantId() ?: 0);

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        SaaSPackageAutoUpgradeService::markNotificationRead($db, (int)$logId, $tenantId, $isSaasAdmin);

        Response::json(['success' => true]);
    }
}
