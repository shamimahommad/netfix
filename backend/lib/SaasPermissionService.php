<?php
/**
 * Mugdho ISP SaaS - Granular SaaS Team Permission Manager & RBAC Enforcement
 *
 * Allows the SaaS Owner (saas_admin) to invite SaaS Team Staff (saas_staff)
 * with section-by-section permissions (All-in-One day-1 operator or specialized
 * NOC / Onboarding / Finance / Sales / Auditor roles) and revoke/split sections anytime.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/Response.php';
require_once __DIR__ . '/AuthMiddleware.php';

class SaasPermissionService {
    private static bool $schemaSynced = false;

    public const PERMISSIONS = [
        // Overview
        'saas_view_overview' => [
            'label' => 'View Overview Dashboard',
            'section' => 'Overview',
            'description' => 'Access main SaaS dashboard KPIs, growth charts, and platform summary.',
        ],
        // Section 2: NOC / Network & OLT
        'saas_view_network' => [
            'label' => 'View Network, MikroTik & OLTs',
            'section' => 'NOC & Network',
            'description' => 'Inspect Global Network, MikroTik routers, OLT/ONU status, and VPN tunnel scripts.',
        ],
        'saas_manage_network' => [
            'label' => 'Manage MikroTik, OLT & VPN Ops',
            'section' => 'NOC & Network',
            'description' => 'Add/edit routers & OLTs, test connections, sync OLTs, and use Remote Winbox.',
        ],
        'saas_manage_vpn_hub' => [
            'label' => 'Configure Main VPN Hub Server',
            'section' => 'NOC & Network',
            'description' => 'View/modify Main MikroTik SSTP Hub credentials, auto-setup, and syslog config.',
        ],
        // Section 3: ISP Onboarding & Support
        'saas_view_tenants' => [
            'label' => 'View ISP Tenants & Customers',
            'section' => 'ISP Onboarding & Support',
            'description' => 'View ISPs List, ISP Profiles, Global Customers, and bKash webhook delivery logs.',
        ],
        'saas_manage_tenants' => [
            'label' => 'Onboard & Edit ISP Tenants',
            'section' => 'ISP Onboarding & Support',
            'description' => 'Create/edit ISPs, update quotas & features, set Paybill/webhook & reset ISP passwords.',
        ],
        'saas_impersonate_tenant' => [
            'label' => 'Support Login (Enter ISP Dashboard)',
            'section' => 'ISP Onboarding & Support',
            'description' => 'Open any ISP dashboard in support mode (all sessions audited in Activity Log).',
        ],
        'saas_delete_tenants' => [
            'label' => 'Delete ISP Tenants (Destructive)',
            'section' => 'ISP Onboarding & Support',
            'description' => 'Permanently delete an ISP tenant and its associated records.',
        ],
        // Section 4: Packages, Billing & Finance
        'saas_view_billing' => [
            'label' => 'View Packages & Subscriptions',
            'section' => 'Billing & Finance',
            'description' => 'View SaaS subscription plans and ISP platform billing invoices.',
        ],
        'saas_manage_billing' => [
            'label' => 'Manage Packages & SaaS Invoices',
            'section' => 'Billing & Finance',
            'description' => 'Create/edit SaaS plans, generate invoices, and mark platform invoices paid.',
        ],
        'saas_view_finance' => [
            'label' => 'View Global Gateway & Cashflow',
            'section' => 'Billing & Finance',
            'description' => 'View Global Gateway ledger, ISP payout balances, and Profit & Cashflow.',
        ],
        'saas_manage_finance' => [
            'label' => 'Manage Payouts, Gateways & Expenses',
            'section' => 'Billing & Finance',
            'description' => 'Approve ISP payouts, toggle gateway modes, and record SaaS company expenses.',
        ],
        'saas_view_sms' => [
            'label' => 'View Global SMS & Credits',
            'section' => 'Billing & Finance',
            'description' => 'Monitor Global SMS usage, rates, and tenant SMS credit balances.',
        ],
        'saas_manage_sms' => [
            'label' => 'Manage Global SMS & Topups',
            'section' => 'Billing & Finance',
            'description' => 'Adjust SMS rates, credit ISP SMS wallets, and manage Global SMS gateway settings.',
        ],
        // Section 5: Apps & WhatsApp NOC
        'saas_manage_apps' => [
            'label' => 'Manage Mobile Apps & APKs',
            'section' => 'Apps & WhatsApp NOC',
            'description' => 'Configure Android app versions, force-updates, and tenant app rollout.',
        ],
        'saas_manage_whatsapp' => [
            'label' => 'Manage WhatsApp NOC Alerts',
            'section' => 'Apps & WhatsApp NOC',
            'description' => 'Manage master WhatsApp gateway connection, NOC groups, and delivery queue.',
        ],
        // Section 6: Platform Settings & Team
        'saas_manage_settings' => [
            'label' => 'Platform Settings, SMTP & Cron',
            'section' => 'Settings & Team',
            'description' => 'Access SMTP email configuration, cron automation status, and system logs.',
        ],
        'saas_manage_team' => [
            'label' => 'Manage SaaS Team & Permissions',
            'section' => 'Settings & Team',
            'description' => 'Create/edit SaaS team members and update section permissions.',
        ],
    ];

    public const PRESETS = [
        'all_in_one' => [
            'name' => 'All-in-One Operations (Sections 2–6)',
            'description' => 'Ideal for a single starter manager: full NOC, Support, Billing, Finance, Apps & WhatsApp (destructive ISP deletion, VPN Hub master config & Team control stay locked to Owner).',
            'permissions' => [
                'saas_view_overview',
                'saas_view_network', 'saas_manage_network',
                'saas_view_tenants', 'saas_manage_tenants', 'saas_impersonate_tenant',
                'saas_view_billing', 'saas_manage_billing',
                'saas_view_finance', 'saas_manage_finance',
                'saas_view_sms', 'saas_manage_sms',
                'saas_manage_apps', 'saas_manage_whatsapp',
                'saas_manage_settings',
            ],
        ],
        'noc_engineer' => [
            'name' => 'NOC / Network & OLT Engineer',
            'description' => 'MikroTik, SSTP VPN tunnels, OLT/ONU sync, Global Network & WhatsApp NOC alerts.',
            'permissions' => [
                'saas_view_overview',
                'saas_view_tenants', 'saas_impersonate_tenant',
                'saas_view_network', 'saas_manage_network',
                'saas_manage_whatsapp',
            ],
        ],
        'onboarding_support' => [
            'name' => 'ISP Onboarding & Support',
            'description' => 'Create/edit ISPs, Paybill/Webhook URLs, Mobile Apps, WhatsApp NOC & support login.',
            'permissions' => [
                'saas_view_overview',
                'saas_view_tenants', 'saas_manage_tenants', 'saas_impersonate_tenant',
                'saas_manage_apps', 'saas_manage_whatsapp',
            ],
        ],
        'finance_manager' => [
            'name' => 'Finance & Billing Manager',
            'description' => 'SaaS Packages, Subscriptions, Global Gateway payouts, Profit/Cashflow & SMS credits.',
            'permissions' => [
                'saas_view_overview', 'saas_view_tenants',
                'saas_view_billing', 'saas_manage_billing',
                'saas_view_finance', 'saas_manage_finance',
                'saas_view_sms', 'saas_manage_sms',
            ],
        ],
        'sales_executive' => [
            'name' => 'Sales / Partner Executive',
            'description' => 'Onboard new ISPs & view packages without finance, network, or tenant login access.',
            'permissions' => [
                'saas_view_overview',
                'saas_view_tenants', 'saas_manage_tenants',
                'saas_view_billing',
            ],
        ],
        'auditor' => [
            'name' => 'Auditor / Read-Only Viewer',
            'description' => 'View-only visibility across Overview, ISPs, Network, Billing, Finance & SMS.',
            'permissions' => [
                'saas_view_overview',
                'saas_view_tenants',
                'saas_view_network',
                'saas_view_billing',
                'saas_view_finance',
                'saas_view_sms',
            ],
        ],
    ];

    public static function ensureSchema(PDO $db): void {
        if (self::$schemaSynced) {
            return;
        }
        try {
            $stmt = $db->prepare("INSERT IGNORE INTO `permissions` (`permission_code`, `name`, `category`, `description`)
                VALUES (:code, :name, :cat, :desc)");
            foreach (self::PERMISSIONS as $code => $meta) {
                $stmt->execute([
                    'code' => $code,
                    'name' => substr($meta['label'], 0, 100),
                    'cat' => 'saas',
                    'desc' => substr($meta['description'], 0, 255),
                ]);
            }
            self::$schemaSynced = true;
        } catch (\Throwable $e) {
            error_log('SaasPermissionService::ensureSchema note: ' . $e->getMessage());
        }
    }

    public static function isSaasOwner(array $user): bool {
        $role = strtolower(trim((string)($user['role'] ?? '')));
        return in_array($role, ['saas_admin', 'super_admin'], true);
    }

    public static function isSaasUser(array $user): bool {
        if (self::isSaasOwner($user)) {
            return true;
        }
        $role = strtolower(trim((string)($user['role'] ?? '')));
        return $role === 'saas_staff' && empty($user['tenant_id']);
    }

    public static function getAllCodes(): array {
        return array_keys(self::PERMISSIONS);
    }

    /**
     * Resolve exact SaaS permission map [code => bool] for a SaaS user.
     */
    public static function getUserPermissionMap(PDO $db, array $user): array {
        self::ensureSchema($db);
        $map = [];
        if (self::isSaasOwner($user)) {
            foreach (self::PERMISSIONS as $code => $_meta) {
                $map[$code] = true;
            }
            return $map;
        }

        foreach (self::PERMISSIONS as $code => $_meta) {
            $map[$code] = false;
        }

        if (!self::isSaasUser($user) || empty($user['user_id'])) {
            return $map;
        }

        $stmt = $db->prepare("SELECT p.permission_code, up.granted
            FROM user_permissions up
            JOIN permissions p ON p.permission_id = up.permission_id
            WHERE up.user_id = :uid AND p.permission_code LIKE 'saas_%'");
        $stmt->execute(['uid' => (int)$user['user_id']]);
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $c = (string)$row['permission_code'];
            if (array_key_exists($c, $map)) {
                $map[$c] = (bool)$row['granted'];
            }
        }
        return $map;
    }

    public static function hasPermission(PDO $db, array $user, string $permissionCode): bool {
        if (self::isSaasOwner($user)) {
            return true;
        }
        if (!self::isSaasUser($user) || !isset(self::PERMISSIONS[$permissionCode])) {
            return false;
        }
        $map = self::getUserPermissionMap($db, $user);
        return !empty($map[$permissionCode]);
    }

    public static function hasAny(PDO $db, array $user, array $permissionCodes): bool {
        if (self::isSaasOwner($user)) {
            return true;
        }
        if (!self::isSaasUser($user)) {
            return false;
        }
        $map = self::getUserPermissionMap($db, $user);
        foreach ($permissionCodes as $code) {
            if (!empty($map[$code])) {
                return true;
            }
        }
        return false;
    }

    /**
     * Require caller to be a SaaS user holding at least one of the requested SaaS permissions.
     */
    public static function requireAny(array|string $permissionCodes): array {
        $user = AuthMiddleware::requireAuth();
        if (!self::isSaasUser($user)) {
            Response::error('Forbidden: Platform Administrator access required.', 403);
            exit;
        }
        $codes = is_array($permissionCodes) ? $permissionCodes : [$permissionCodes];
        $db = Database::getConnection();
        if (!self::hasAny($db, $user, $codes)) {
            Response::error('Forbidden: You do not have permission to access this SaaS section.', 403);
            exit;
        }
        return [$user, $db];
    }

    /**
     * Require strict SaaS Owner (saas_admin / super_admin) OR explicit saas_manage_team permission.
     */
    public static function requireOwnerOrTeamManager(): array {
        $user = AuthMiddleware::requireAuth();
        if (!self::isSaasUser($user)) {
            Response::error('Forbidden: SaaS Owner access required.', 403);
            exit;
        }
        $db = Database::getConnection();
        if (!self::isSaasOwner($user) && !self::hasPermission($db, $user, 'saas_manage_team')) {
            Response::error('Forbidden: SaaS Team Management permission required.', 403);
            exit;
        }
        return [$user, $db];
    }

    /**
     * Atomically replace granted SaaS permissions for a saas_staff user.
     */
    public static function syncUserPermissions(PDO $db, int $userId, array $requestedCodes): array {
        self::ensureSchema($db);
        $validCodes = array_values(array_intersect(
            array_map('strval', $requestedCodes),
            array_keys(self::PERMISSIONS)
        ));

        $stmtAll = $db->query("SELECT permission_id, permission_code FROM permissions WHERE permission_code LIKE 'saas_%'");
        $idByCode = [];
        while ($r = $stmtAll->fetch(PDO::FETCH_ASSOC)) {
            $idByCode[$r['permission_code']] = (int)$r['permission_id'];
        }

        if (!empty($idByCode)) {
            $ph = implode(',', array_fill(0, count($idByCode), '?'));
            $delStmt = $db->prepare("DELETE FROM user_permissions WHERE user_id = ? AND permission_id IN ({$ph})");
            $delStmt->execute(array_merge([$userId], array_values($idByCode)));
        }

        $insStmt = $db->prepare("INSERT INTO user_permissions (user_id, permission_id, granted, created_at)
            VALUES (:uid, :pid, 1, NOW())
            ON DUPLICATE KEY UPDATE granted = 1");
        foreach ($validCodes as $code) {
            if (isset($idByCode[$code])) {
                $insStmt->execute(['uid' => $userId, 'pid' => $idByCode[$code]]);
            }
        }

        return $validCodes;
    }
}
