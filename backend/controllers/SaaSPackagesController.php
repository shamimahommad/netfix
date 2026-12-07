<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';

class SaaSPackagesController {
    private static function checkSaasAdmin(): array {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') !== 'saas_admin' && ($user['user_type'] ?? '') !== 'saas') {
            Response::json([
                'success' => false,
                'message' => 'Access denied: SaaS Administrator privileges required'
            ], 403);
            exit;
        }
        require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
        SaaSSchemaHelper::ensureTables(Database::getConnection());
        return $user;
    }

    /**
     * Normalize package highlights into a clean string array
     */
    private static function parseHighlights($raw): array {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            $items = is_array($decoded) ? $decoded : preg_split('/\r\n|\r|\n/', $raw);
        } elseif (is_array($raw)) {
            $items = $raw;
        } else {
            return [];
        }

        $clean = [];
        foreach ($items as $item) {
            $text = trim((string)$item);
            if ($text !== '') {
                $clean[] = $text;
            }
        }
        return array_values($clean);
    }

    /**
     * Format a DB row from saas_packages for API output
     */
    private static function formatPackage(array $p, ?array $assigned = null): array {
        $base = [
            'id' => (int)$p['id'],
            'code' => $p['code'],
            'name' => $p['name'],
            'tagline' => $p['tagline'] ?? '',
            'highlights' => self::parseHighlights($p['highlights'] ?? null),
            'price' => (float)$p['price'],
            'billingCycle' => $p['billing_cycle'],
            'limits' => [
                'maxCustomers' => (int)$p['max_customers'],
                'maxRouters' => (int)$p['max_routers'],
                'maxOlts' => (int)$p['max_olts'],
                'maxUsers' => (int)$p['max_users'],
            ],
            'permissions' => [
                'mapEnabled' => (bool)$p['map_enabled'],
                'monitoringEnabled' => (bool)$p['monitoring_enabled'],
                'smsEnabled' => (bool)$p['sms_enabled'],
                'customerPortalEnabled' => (bool)$p['customer_portal_enabled'],
                'resellerEnabled' => (bool)$p['reseller_enabled'],
            ],
            'isPopular' => (bool)$p['is_popular'],
            'showOnLanding' => isset($p['show_on_landing']) ? (bool)$p['show_on_landing'] : true,
            'status' => $p['status'],
            'createdAt' => $p['created_at'],
        ];

        if ($assigned !== null) {
            $base['assignedTenantsCount'] = count($assigned);
            $base['assignedTenants'] = $assigned;
        }

        return $base;
    }

    /**
     * Format strictly whitelisted public fields for the unauthenticated Landing Page
     * (never exposes internal codes, timestamps, status flags, or RBAC/permission schemas).
     */
    private static function formatPublicPackage(array $p): array {
        $maxCustomers = (int)($p['max_customers'] ?? 0);
        $maxRouters = (int)($p['max_routers'] ?? 0);
        $maxOlts = (int)($p['max_olts'] ?? 0);
        $maxUsers = (int)($p['max_users'] ?? 0);

        $infraLabel = ($maxRouters >= 99 && $maxOlts >= 99)
            ? 'Unlimited Infra'
            : ($maxRouters === $maxOlts
                ? $maxRouters . ' ' . ($maxRouters === 1 ? 'Router / OLT' : 'Routers / OLTs')
                : "{$maxRouters} Routers · {$maxOlts} OLTs");

        $tagline = trim((string)($p['tagline'] ?? ''));
        $capacity = $tagline !== ''
            ? $tagline
            : ('Up to ' . number_format($maxCustomers) . ' Users · ' . $infraLabel);

        $highlights = self::parseHighlights($p['highlights'] ?? null);
        if (empty($highlights)) {
            $highlights = [
                "Up to {$maxUsers} Staff & Operator Accounts",
                !empty($p['sms_enabled']) ? 'Automated SMS Reminders & Pay Link' : 'Invoice & Self-Care Pay Portal',
                !empty($p['reseller_enabled'])
                    ? 'Multi-Tier Reseller Margin Engine'
                    : (!empty($p['map_enabled']) ? 'FTTH Fiber Mapping & OLT Sync' : 'Real-Time PPPoE & Billing Sync'),
            ];
        }

        return [
            'id' => (int)$p['id'],
            'name' => $p['name'],
            'capacity' => $capacity,
            'highlights' => $highlights,
            'price' => (float)$p['price'],
            'billingCycle' => $p['billing_cycle'],
            'isPopular' => (bool)$p['is_popular'],
        ];
    }

    /**
     * GET /public/saas/packages
     * Public endpoint for the Marketing Landing Page Pricing section
     */
    public static function publicList(): void {
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
        $db = Database::getConnection();
        SaaSSchemaHelper::ensureTables($db);

        $stmt = $db->query("SELECT id, name, tagline, highlights, price, billing_cycle, max_customers, max_routers, max_olts, max_users, map_enabled, sms_enabled, reseller_enabled, is_popular FROM saas_packages WHERE status = 'active' AND show_on_landing = 1 ORDER BY price ASC, id ASC");
        $packages = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $result = array_map(fn($p) => self::formatPublicPackage($p), $packages);

        Response::json([
            'success' => true,
            'data' => $result,
        ]);
    }

    /**
     * GET /saas/packages
     * List all SaaS packages with assigned ISP tenants and limits
     */
    public static function list(): void {
        self::checkSaasAdmin();
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        $db = Database::getConnection();

        $stmt = $db->query("SELECT * FROM saas_packages ORDER BY price ASC, id ASC");
        $packages = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        $activeCustomersSub = SaaSPackageAutoUpgradeService::activeCustomersSubquery('t.tenant_id');

        // Fetch tenants with their assigned package
        $tStmt = $db->query("SELECT 
            t.tenant_id,
            t.tenant_code,
            t.tenant_name,
            t.business_email,
            t.business_phone,
            t.status,
            t.saas_package_id,
            t.trial_ends_at,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
            {$activeCustomersSub} as active_customers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'olt') as total_olts
            FROM tenants t
            ORDER BY t.tenant_id ASC");
        $allTenants = $tStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Group tenants by saas_package_id
        $tenantsByPackage = [];
        $unassignedTenants = [];
        foreach ($allTenants as $t) {
            $pkgId = $t['saas_package_id'] ? (int)$t['saas_package_id'] : null;
            $formattedTenant = [
                'tenantId' => (string)$t['tenant_id'],
                'tenantCode' => $t['tenant_code'],
                'tenantName' => $t['tenant_name'],
                'businessEmail' => $t['business_email'],
                'businessPhone' => $t['business_phone'],
                'status' => $t['status'],
                'totalCustomers' => (int)($t['total_customers'] ?? 0),
                'activeCustomers' => (int)($t['active_customers'] ?? 0),
                'totalRouters' => (int)($t['total_routers'] ?? 0),
                'totalOlts' => (int)($t['total_olts'] ?? 0),
                'trialEndsAt' => $t['trial_ends_at'],
            ];
            if ($pkgId) {
                if (!isset($tenantsByPackage[$pkgId])) {
                    $tenantsByPackage[$pkgId] = [];
                }
                $tenantsByPackage[$pkgId][] = $formattedTenant;
            } else {
                $unassignedTenants[] = $formattedTenant;
            }
        }

        $result = array_map(function($p) use ($tenantsByPackage) {
            $pkgId = (int)$p['id'];
            $assigned = $tenantsByPackage[$pkgId] ?? [];
            return self::formatPackage($p, $assigned);
        }, $packages);

        Response::json([
            'success' => true,
            'data' => $result,
            'unassignedTenants' => $unassignedTenants,
            'totalPackages' => count($result)
        ]);
    }

    /**
     * Extract validated package write fields shared by create and update
     */
    private static function extractPackageFields(array $input): array {
        $limits = $input['limits'] ?? [];
        $permissions = $input['permissions'] ?? [];
        $highlightsList = self::parseHighlights($input['highlights'] ?? []);

        return [
            'name' => trim((string)($input['name'] ?? '')),
            'tagline' => trim((string)($input['tagline'] ?? '')),
            'highlights' => json_encode($highlightsList, JSON_UNESCAPED_UNICODE),
            'price' => (float)($input['price'] ?? 0),
            'cycle' => in_array($input['billingCycle'] ?? 'monthly', ['monthly', 'yearly'], true) ? $input['billingCycle'] : 'monthly',
            'mc' => (int)($limits['maxCustomers'] ?? 1000),
            'mr' => (int)($limits['maxRouters'] ?? 5),
            'mo' => (int)($limits['maxOlts'] ?? 2),
            'mu' => (int)($limits['maxUsers'] ?? 10),
            'map' => !empty($permissions['mapEnabled']) ? 1 : 0,
            'mon' => !empty($permissions['monitoringEnabled']) ? 1 : 0,
            'sms' => !empty($permissions['smsEnabled']) ? 1 : 0,
            'cp' => !empty($permissions['customerPortalEnabled']) ? 1 : 0,
            'res' => !empty($permissions['resellerEnabled']) ? 1 : 0,
            'pop' => !empty($input['isPopular']) ? 1 : 0,
            'landing' => array_key_exists('showOnLanding', $input) ? (!empty($input['showOnLanding']) ? 1 : 0) : 1,
            'status' => in_array($input['status'] ?? 'active', ['active', 'inactive'], true) ? $input['status'] : 'active',
        ];
    }

    /**
     * POST /saas/packages
     * Create a new SaaS Package
     */
    public static function create(): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $fields = self::extractPackageFields($input);
        if (empty($fields['name'])) {
            Response::json(['success' => false, 'message' => 'Package name is required'], 400);
            return;
        }

        $code = trim((string)($input['code'] ?? ''));
        if (empty($code)) {
            $code = trim(strtolower(preg_replace('/[^a-zA-Z0-9]+/', '-', $fields['name'])), '-');
            if ($code === '') {
                $code = 'pkg-' . substr(uniqid(), -6);
            }
        }

        $dupCheck = $db->prepare("SELECT id FROM saas_packages WHERE code = :code LIMIT 1");
        $dupCheck->execute(['code' => $code]);
        if ($dupCheck->fetch()) {
            $code .= '-' . substr(uniqid(), -4);
        }

        $stmt = $db->prepare("INSERT INTO saas_packages 
            (code, name, tagline, highlights, price, billing_cycle, max_customers, max_routers, max_olts, max_users, map_enabled, monitoring_enabled, sms_enabled, customer_portal_enabled, reseller_enabled, is_popular, show_on_landing, status)
            VALUES (:code, :name, :tagline, :highlights, :price, :cycle, :mc, :mr, :mo, :mu, :map, :mon, :sms, :cp, :res, :pop, :landing, :status)");
        
        $stmt->execute(array_merge(['code' => $code], $fields));

        Response::json([
            'success' => true,
            'message' => 'SaaS Package created successfully',
            'id' => (int)$db->lastInsertId()
        ], 201);
    }

    /**
     * PUT /saas/packages/{id}
     * Update an existing package
     */
    public static function update(string $id): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $pkgId = (int)$id;
        $check = $db->prepare("SELECT id FROM saas_packages WHERE id = :id");
        $check->execute(['id' => $pkgId]);
        if (!$check->fetch()) {
            Response::json(['success' => false, 'message' => 'Package not found'], 404);
            return;
        }

        $fields = self::extractPackageFields($input);
        if (empty($fields['name'])) {
            Response::json(['success' => false, 'message' => 'Package name is required'], 400);
            return;
        }

        $stmt = $db->prepare("UPDATE saas_packages SET 
            name = :name, tagline = :tagline, highlights = :highlights, price = :price, billing_cycle = :cycle,
            max_customers = :mc, max_routers = :mr, max_olts = :mo, max_users = :mu,
            map_enabled = :map, monitoring_enabled = :mon, sms_enabled = :sms, 
            customer_portal_enabled = :cp, reseller_enabled = :res, is_popular = :pop,
            show_on_landing = :landing, status = :status
            WHERE id = :id");

        $stmt->execute(array_merge(['id' => $pkgId], $fields));

        Response::json([
            'success' => true,
            'message' => 'Package updated successfully'
        ]);
    }

    /**
     * DELETE /saas/packages/{id}
     * Deactivate / delete package
     */
    public static function delete(string $id): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $pkgId = (int)$id;

        // Check if tenants are assigned
        $stmt = $db->prepare("SELECT COUNT(*) FROM tenants WHERE saas_package_id = :id");
        $stmt->execute(['id' => $pkgId]);
        $count = (int)$stmt->fetchColumn();

        if ($count > 0) {
            Response::json([
                'success' => false,
                'message' => "Cannot delete package: {$count} active ISP tenants are currently assigned to this package. Reassign them first."
            ], 400);
            return;
        }

        $stmt = $db->prepare("DELETE FROM saas_packages WHERE id = :id");
        $stmt->execute(['id' => $pkgId]);

        Response::json([
            'success' => true,
            'message' => 'Package removed successfully'
        ]);
    }

    /**
     * Sync saas_package_id, tenant_limits, and module permissions for a tenant.
     */
    public static function syncTenantPackageQuotas(PDO $db, int $tenantId, array $pkg, array $limitOverrides = []): void {
        $db->prepare("UPDATE tenants SET saas_package_id = :pid WHERE tenant_id = :tid")
           ->execute(['pid' => (int)$pkg['id'], 'tid' => $tenantId]);

        $maxCustomers = isset($limitOverrides['maxCustomers']) ? (int)$limitOverrides['maxCustomers'] : (int)($pkg['max_customers'] ?? 5000);
        $maxRouters = isset($limitOverrides['maxRouters']) ? (int)$limitOverrides['maxRouters'] : (int)($pkg['max_routers'] ?? 10);
        $maxUsers = isset($limitOverrides['maxUsers']) ? (int)$limitOverrides['maxUsers'] : (int)($pkg['max_users'] ?? 50);

        $limStmt = $db->prepare("INSERT INTO tenant_limits 
            (tenant_id, max_customers, max_routers, max_resellers)
            VALUES (:tid, :mc, :mr, :mu)
            ON DUPLICATE KEY UPDATE 
            max_customers = VALUES(max_customers),
            max_routers = VALUES(max_routers),
            max_resellers = VALUES(max_resellers)");
        $limStmt->execute([
            'tid' => $tenantId,
            'mc' => $maxCustomers,
            'mr' => $maxRouters,
            'mu' => $maxUsers,
        ]);

        $flagVal = static function (string $overrideKey, string $pkgCol, bool $default = false) use ($limitOverrides, $pkg): string {
            if (array_key_exists($overrideKey, $limitOverrides)) {
                return !empty($limitOverrides[$overrideKey]) ? '1' : '0';
            }
            return array_key_exists($pkgCol, $pkg) ? (!empty($pkg[$pkgCol]) ? '1' : '0') : ($default ? '1' : '0');
        };

        $setStmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value)
            VALUES (:tid, :key, :val)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");
        $pkgFeatureMap = [
            'map_enabled'             => $flagVal('mapEnabled', 'map_enabled', true),
            'monitoring_enabled'      => '1',
            'sms_enabled'             => $flagVal('smsEnabled', 'sms_enabled', true),
            'customer_portal_enabled' => $flagVal('customerPortalEnabled', 'customer_portal_enabled', true),
            'reseller_enabled'        => $flagVal('resellerEnabled', 'reseller_enabled', true),
        ];
        foreach ($pkgFeatureMap as $sKey => $sVal) {
            $setStmt->execute(['tid' => $tenantId, 'key' => $sKey, 'val' => $sVal]);
        }
    }

    /**
     * POST /saas/packages/assign
     * Assign / Change package for a tenant and sync quotas/permissions
     */
    public static function assignTenantPackage(): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $tenantId = (int)($input['tenantId'] ?? 0);
        $packageId = (int)($input['packageId'] ?? 0);

        if (!$tenantId || !$packageId) {
            Response::json(['success' => false, 'message' => 'tenantId and packageId are required'], 400);
            return;
        }

        // Fetch package details
        $stmt = $db->prepare("SELECT * FROM saas_packages WHERE id = :id");
        $stmt->execute(['id' => $packageId]);
        $pkg = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$pkg) {
            Response::json(['success' => false, 'message' => 'Target package not found'], 404);
            return;
        }

        self::syncTenantPackageQuotas($db, $tenantId, $pkg);

        Response::json([
            'success' => true,
            'message' => "Successfully assigned {$pkg['name']} to ISP tenant",
            'package' => [
                'id' => (int)$pkg['id'],
                'name' => $pkg['name'],
                'price' => (float)$pkg['price'],
                'limits' => [
                    'maxCustomers' => (int)$pkg['max_customers'],
                    'maxRouters' => (int)$pkg['max_routers'],
                    'maxOlts' => (int)$pkg['max_olts'],
                    'maxUsers' => (int)$pkg['max_users']
                ]
            ]
        ]);
    }
}

