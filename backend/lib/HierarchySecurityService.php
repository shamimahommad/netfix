<?php
/**
 * Mugdho ISP SaaS - Hierarchy & Downward-Only Access Control Security Service
 * Implements strict Materialized Path access control (RBAC & ABAC),
 * IDOR prevention, and granular permissions enforcement.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/Response.php';

class HierarchySecurityService {
    public const ROLE_ISP_ADMIN    = 'isp_admin';
    public const ROLE_RESELLER     = 'reseller';
    public const ROLE_SUB_RESELLER = 'sub_reseller';
    public const ROLE_DEALER       = 'dealer';
    public const ROLE_AGENT        = 'agent';

    /**
     * Strict Tier Level Mapping
     * Level 0: ISP Admin (Company)
     * Level 1: Reseller
     * Level 2: Sub-Reseller
     * Level 3: Dealer
     * Level 4: Agent
     */
    public static function getHierarchyLevel(string $role): int {
        $r = strtolower(trim($role));
        if (in_array($r, ['isp_admin', 'admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin'], true)) {
            return 0;
        }
        return match ($r) {
            self::ROLE_RESELLER     => 1,
            self::ROLE_SUB_RESELLER => 2,
            self::ROLE_DEALER       => 3,
            self::ROLE_AGENT        => 4,
            default                 => 99,
        };
    }

    private static function isSaasSupportAuthorized(array $user): bool {
        $r = strtolower(trim((string)($user['role'] ?? '')));
        if (in_array($r, ['saas_admin', 'super_admin'], true)) {
            return true;
        }
        if ($r === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/SaasPermissionService.php';
            return SaasPermissionService::hasPermission(Database::getConnection(), $user, 'saas_impersonate_tenant');
        }
        return false;
    }

    public static function isIspAdmin(mixed $userOrRole): bool {
        if (is_array($userOrRole) && strtolower(trim((string)($userOrRole['role'] ?? ''))) === 'saas_staff') {
            return self::isSaasSupportAuthorized($userOrRole);
        }
        $role = is_array($userOrRole) ? ($userOrRole['role'] ?? '') : (string)$userOrRole;
        return in_array(strtolower(trim($role)), ['isp_admin', 'admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin'], true);
    }

    /**
     * Strict Allowed Downline Child Role per Tier
     * Level 0 (ISP Admin) -> Level 1 (Reseller)
     * Level 1 (Reseller) -> Level 2 (Sub-Reseller)
     * Level 2 (Sub-Reseller) -> Level 3 (Dealer)
     * Level 3 (Dealer) -> Level 4 (Agent)
     * Level 4 (Agent) -> Cannot create downline
     */
    public static function getAllowedChildRole(string $parentRole): ?string {
        $level = self::getHierarchyLevel($parentRole);
        return match ($level) {
            0 => self::ROLE_RESELLER,
            1 => self::ROLE_SUB_RESELLER,
            2 => self::ROLE_DEALER,
            3 => self::ROLE_AGENT,
            default => null,
        };
    }

    /**
     * Fetch user record by ID with hierarchy details
     */
    public static function getUser(int $userId): ?array {
        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT user_id, tenant_id, email, username, first_name, last_name, 
            phone, status, role, role_level, parent_id, hierarchy_path 
            FROM users WHERE user_id = :uid LIMIT 1");
        $stmt->execute(['uid' => $userId]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        $stmt->closeCursor();
        return $user ?: null;
    }

    /**
     * Check if a user can access a target user (target is self or descendant)
     * Prevents horizontal and upward leaks.
     */
    public static function canAccessUser(int $currentUserId, int $targetUserId): bool {
        $cachedCaller = AuthMiddleware::getCachedUser();
        if ($cachedCaller && (($cachedCaller['role'] ?? '') === 'customer' || ($cachedCaller['user_type'] ?? '') === 'customer')) {
            return false;
        }
        if ($currentUserId === $targetUserId) {
            return true;
        }

        $currentUser = self::getUser($currentUserId);
        $targetUser = self::getUser($targetUserId);

        if (!$currentUser || !$targetUser) {
            return false;
        }

        // Cross-tenant & SaaS-admin protection
        if (!self::isSaasSupportAuthorized($currentUser)) {
            if (in_array(($targetUser['role'] ?? ''), ['saas_admin', 'super_admin', 'saas_staff'], true)) {
                return false;
            }
            if (empty($currentUser['tenant_id']) || empty($targetUser['tenant_id']) || (int)$currentUser['tenant_id'] !== (int)$targetUser['tenant_id']) {
                return false;
            }
        }

        // Level 0 ISP Admin or authorized SaaS Support has downward visibility
        if (self::getHierarchyLevel($currentUser['role']) === 0 || self::isSaasSupportAuthorized($currentUser)) {
            return true;
        }

        $parentPath = $currentUser['hierarchy_path'] ?? '';
        $targetPath = $targetUser['hierarchy_path'] ?? '';

        if (empty($parentPath) || empty($targetPath)) {
            return false;
        }

        // Target path MUST strictly start with current user's path + be longer
        return str_starts_with($targetPath, $parentPath) && $targetPath !== $parentPath;
    }

    /**
     * Check whether targetUserId is a strict downline subordinate (never self) of currentUserId.
     */
    public static function isStrictSubordinate(int $currentUserId, int $targetUserId): bool {
        if ($currentUserId <= 0 || $targetUserId <= 0 || $currentUserId === $targetUserId) {
            return false;
        }
        return self::canAccessUser($currentUserId, $targetUserId);
    }

    /**
     * Check if current authenticated user has permission to impersonate a target user.
     * Enforces strict downward-only hierarchical access:
     * - Disallow self-impersonation
     * - Disallow nested impersonation (cannot impersonate while already impersonating)
     * - Target user must exist and be active
     * - Target user cannot be saas_admin
     * - SaaS Super Admin (saas_admin) can impersonate any non-saas_admin user across tenants
     * - ISP Admin (Level 0: admin, isp_admin, tenant_admin, manager) can impersonate any downline in their tenant (reseller, sub_reseller, dealer, agent)
     * - Downline Reseller tiers (Level 1 Reseller, Level 2 Sub-Reseller, Level 3 Dealer) can impersonate active users strictly beneath them in their hierarchy tree:
     *     * Same tenant
     *     * Target role level > Caller role level
     *     * Target is direct child (parent_id == caller.user_id) OR descendant in materialized path
     * - Level 4 (Agent) has no downline and cannot impersonate
     */
    public static function canImpersonateUser(array|int $currentUser, int $targetUserId): bool {
        if (is_int($currentUser)) {
            $currentUser = self::getUser($currentUser);
        }
        if (!$currentUser || empty($currentUser['user_id'])) {
            return false;
        }

        $callerId = (int)$currentUser['user_id'];
        if ($callerId <= 0 || $targetUserId <= 0) {
            return false;
        }

        // 1. Cannot impersonate self
        if ($callerId === $targetUserId) {
            return false;
        }

        // 2. Disallow nested impersonation
        if (!empty($currentUser['impersonated'])) {
            return false;
        }

        // 3. Fetch target user
        $targetUser = self::getUser($targetUserId);
        if (!$targetUser) {
            return false;
        }

        // Target user must be active
        if (($targetUser['status'] ?? 'active') !== 'active') {
            return false;
        }

        $targetRole = strtolower(trim($targetUser['role'] ?? ''));

        // 4. No one can impersonate a saas_admin or saas_staff
        if (in_array($targetRole, ['saas_admin', 'super_admin', 'saas_staff'], true)) {
            return false;
        }

        $callerRole = strtolower(trim($currentUser['role'] ?? ''));

        // 5. SaaS Admin or authorized SaaS Support has global downward authority across tenant users
        if (self::isSaasSupportAuthorized($currentUser)) {
            return true;
        }

        // 6. Tenant boundary: caller and target must belong to the exact same tenant
        $callerTenantId = !empty($currentUser['tenant_id']) ? (int)$currentUser['tenant_id'] : null;
        $targetTenantId = !empty($targetUser['tenant_id']) ? (int)$targetUser['tenant_id'] : null;

        if ($callerTenantId === null || $targetTenantId === null || $callerTenantId !== $targetTenantId) {
            return false;
        }

        $callerLevel = self::getHierarchyLevel($callerRole);
        $targetLevel = self::getHierarchyLevel($targetRole);

        // 7. ISP Company Admin (Level 0: admin, isp_admin, manager, tenant_admin)
        if ($callerLevel === 0) {
            // Level 0 admin can impersonate all subordinate roles in their tenant (resellers, sub-resellers, dealers, agents)
            return $targetLevel > 0;
        }

        // 8. Agent (Level 4) has no subordinate users
        if ($callerLevel >= 4) {
            return false;
        }

        // 9. Downline Reseller tiers (Level 1 Reseller, Level 2 Sub-Reseller, Level 3 Dealer):
        // Target role level must be strictly lower rank (higher level number)
        if ($targetLevel <= $callerLevel) {
            return false;
        }

        // Target must belong to caller's hierarchy tree:
        // A) Direct child
        $targetParentId = !empty($targetUser['parent_id']) ? (int)$targetUser['parent_id'] : null;
        if ($targetParentId === $callerId) {
            return true;
        }

        // B) Descendant via materialized path
        $callerPath = $currentUser['hierarchy_path'] ?? null;
        if (empty($callerPath) || $callerPath === '/') {
            $hCaller = self::getUser($callerId);
            $callerPath = $hCaller['hierarchy_path'] ?? "/{$callerId}/";
        }
        $callerPath = '/' . trim($callerPath, '/') . '/';

        $targetPath = $targetUser['hierarchy_path'] ?? '';
        if (!empty($targetPath)) {
            $targetPath = '/' . trim($targetPath, '/') . '/';
            if (str_starts_with($targetPath, $callerPath) && $targetPath !== $callerPath) {
                return true;
            }
            if (str_contains($targetPath, "/{$callerId}/")) {
                return true;
            }
        }

        // C) Fallback: walk up parent_id chain (up to 10 hops)
        $currParent = $targetParentId;
        $hops = 0;
        while ($currParent && $hops < 10) {
            if ($currParent === $callerId) {
                return true;
            }
            $pUser = self::getUser($currParent);
            if (!$pUser || empty($pUser['parent_id'])) {
                break;
            }
            $currParent = (int)$pUser['parent_id'];
            $hops++;
        }

        return false;
    }

    /**
     * IDOR Security Guard: Verify whether a user can view or manage a customer record.
     * Enforces strict downward-inclusive hierarchy isolation:
     * - A user can access their OWN direct customers.
     * - A user can access any DESCENDANT customer belonging to sub-tiers beneath them.
     * - Returns HTTP 403 Forbidden if unauthorized (when $enforceHttp403 = true).
     */
    public static function canViewCustomer(
        int $currentUserId, 
        int $customerId, 
        ?int $tenantId = null, 
        bool $enforceHttp403 = true
    ): bool {
        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT 
            c.customer_id, 
            c.tenant_id, 
            c.owner_id, 
            c.owner_path, 
            u.hierarchy_path as owner_user_hierarchy_path, 
            u.role as owner_role 
            FROM customers c 
            LEFT JOIN users u ON u.user_id = c.owner_id 
            WHERE c.customer_id = :cid 
            LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $customer = $stmt->fetch(PDO::FETCH_ASSOC);
        $stmt->closeCursor();

        $authorized = false;

        if ($customer) {
            // 0. Never allow customer portal tokens in staff customer-management checks
            $cachedCaller = AuthMiddleware::getCachedUser();
            if ($cachedCaller && (($cachedCaller['role'] ?? '') === 'customer' || ($cachedCaller['user_type'] ?? '') === 'customer')) {
                if ($enforceHttp403) {
                    Response::error('Access Denied: Insufficient permissions.', 403);
                }
                return false;
            }

            // 1. Cross-tenant isolation check (caller AND optional $tenantId must match customer's tenant unless authorized SaaS)
            $currentUser = self::getUser($currentUserId);
            $callerIsSaas = $currentUser && self::isSaasSupportAuthorized($currentUser);
            $tenantMismatch = ($tenantId !== null && (int)$customer['tenant_id'] !== (int)$tenantId);
            if ($currentUser && !$callerIsSaas) {
                if (empty($currentUser['tenant_id']) || (int)$currentUser['tenant_id'] !== (int)$customer['tenant_id']) {
                    $tenantMismatch = true;
                }
            }

            if (!$tenantMismatch) {
                if ($currentUser) {
                    $currentUserRole = $currentUser['role'] ?? '';
                    $isLevel0 = (self::getHierarchyLevel($currentUserRole) === 0 || $callerIsSaas);

                    // 2. Level 0 ISP Admin has authority over all customers within their tenant
                    if ($isLevel0) {
                        $authorized = true;
                    } else {
                        $ownerId = (int)($customer['owner_id'] ?? 0);

                        // 3. Direct Ownership check (user owns this customer directly)
                        if ($ownerId === $currentUserId) {
                            $authorized = true;
                        } else {
                            $rawUserPath = $currentUser['hierarchy_path'] ?? "/{$currentUserId}/";
                            $userPath = '/' . trim($rawUserPath, '/') . '/';

                            $ownerPath = (string)($customer['owner_path'] ?? '');
                            $ownerUserPath = (string)($customer['owner_user_hierarchy_path'] ?? '');

                            // 4. Materialized Path Check: Does customer's owner path start with current user's path?
                            if (!empty($ownerPath) && $ownerPath !== '/') {
                                $normOwnerPath = '/' . trim($ownerPath, '/') . '/';
                                if (str_starts_with($normOwnerPath, $userPath)) {
                                    $authorized = true;
                                }
                            }

                            // 5. Check owner user's hierarchy path
                            if (!$authorized && !empty($ownerUserPath) && $ownerUserPath !== '/') {
                                $normOwnerUserPath = '/' . trim($ownerUserPath, '/') . '/';
                                if (str_starts_with($normOwnerUserPath, $userPath)) {
                                    $authorized = true;
                                }
                            }

                            // 6. Fallback: check if ownerId is a verified descendant user
                            if (!$authorized && $ownerId > 0) {
                                $authorized = self::canAccessUser($currentUserId, $ownerId);
                            }
                        }
                    }
                }
            }
        }

        if (!$authorized) {
            if ($enforceHttp403) {
                Response::error('Access Denied: You do not have permission to view or manage this customer record.', 403);
                exit;
            }
            return false;
        }

        return true;
    }

    /**
     * Backward-compatible boolean check for customer access.
     */
    public static function canAccessCustomer(int $currentUserId, int $customerId, ?int $tenantId = null): bool {
        return self::canViewCustomer($currentUserId, $customerId, $tenantId, false);
    }

    /**
     * Build Downward-Inclusive Hierarchy Scoping SQL Clause
     * Generates strictly parameterized SQL where clause ensuring zero horizontal leakage.
     * Pattern:
     * WHERE c.tenant_id = :scope_tenant_id 
     *   AND (c.owner_id = :scope_uid OR u.hierarchy_path LIKE :scope_path_wildcard OR c.owner_path LIKE :scope_path_wildcard)
     */
    public static function getDownwardScopeClause(
        int $currentUserId,
        ?int $tenantId = null,
        string $customerAlias = 'c',
        ?string $userAlias = 'u'
    ): array {
        $cachedCaller = AuthMiddleware::getCachedUser();
        if ($cachedCaller && (($cachedCaller['role'] ?? '') === 'customer' || ($cachedCaller['user_type'] ?? '') === 'customer')) {
            return ['whereSql' => '1=0', 'params' => []];
        }
        $currentUser = self::getUser($currentUserId);
        $role = $currentUser['role'] ?? '';
        $isLevel0 = (self::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        $where = [];
        $params = [];

        if ($tenantId !== null) {
            $where[] = "{$customerAlias}.tenant_id = :scope_tenant_id";
            $params['scope_tenant_id'] = $tenantId;
        }

        if (!$isLevel0) {
            $rawPath = $currentUser['hierarchy_path'] ?? "/{$currentUserId}/";
            $userPath = '/' . trim($rawPath, '/') . '/';
            $pathWildcard = $userPath . '%';

            $scopeClauses = ["{$customerAlias}.owner_id = :scope_uid"];
            if (!empty($userAlias)) {
                $scopeClauses[] = "{$userAlias}.hierarchy_path LIKE :scope_path_wildcard";
            }
            $scopeClauses[] = "{$customerAlias}.owner_path LIKE :scope_path_wildcard";

            $where[] = '(' . implode(' OR ', $scopeClauses) . ')';
            $params['scope_uid'] = $currentUserId;
            $params['scope_path_wildcard'] = $pathWildcard;
        }

        return [
            'whereSql' => implode(' AND ', $where),
            'params' => $params,
            'user' => $currentUser,
            'isLevel0' => $isLevel0,
        ];
    }

    /**
     * Enforce downward-only scope SQL snippet for customer queries
     */
    public static function enforceDownwardScope(
        int $currentUserId,
        ?int $tenantId,
        string $ownerIdCol = 'c.owner_id',
        string $ownerPathCol = 'c.owner_path'
    ): array {
        $custAlias = explode('.', $ownerIdCol)[0] ?? 'c';
        return self::getDownwardScopeClause($currentUserId, $tenantId, $custAlias, 'u');
    }

    /**
     * Compute new child hierarchy path based on parent path and new user ID
     */
    public static function buildChildHierarchyPath(int $parentUserId, int $newUserId): string {
        $parent = self::getUser($parentUserId);
        $parentPath = $parent['hierarchy_path'] ?? "/{$parentUserId}/";
        return rtrim($parentPath, '/') . "/{$newUserId}/";
    }

    /**
     * Default permission set for newly created resellers (aligned with baseline reseller profile)
     */
    public const DEFAULT_RESELLER_PERMISSIONS = [
        'can_view_invoice',
        'can_recharge',
        'can_create_customer',
        'can_edit_customer',
        'can_change_package',
        'can_change_zone',
        'pppoe_manage',
        'pppoe_create',
        'pppoe_disconnect',
        'pppoe_bind_mac',
        'can_manage_sub_tier',
        'can_assign_package',
        'can_manage_permissions',
    ];

    public const PARTIAL_RENEW_DAYS = [1, 3, 5, 7, 10, 15, 20];

    public static function partialRenewPermissionCode(int $days): string {
        return "can_partial_renew_{$days}d";
    }

    /**
     * Canonical ISP/Reseller permission catalog seeded idempotently so fresh or minimal DBs
     * always expose the full Permission Manager checklist (excluding SaaS platform permissions).
     */
    public const TENANT_PERMISSIONS = [
        ['can_create_customer', 'Create Customer', 'customers', 'Permission to onboard new customer subscribers'],
        ['can_edit_customer', 'Edit Customer', 'customers', 'Permission to modify existing customer subscriber info'],
        ['can_delete_customer', 'Delete Customer', 'customers', 'Permission to delete or cancel customers'],
        ['can_view_invoice', 'View Invoices', 'billing', 'Permission to view invoices and billing records'],
        ['can_recharge', 'Recharge Customer', 'billing', 'Permission to recharge/renew customer subscriptions'],
        ['can_manage_sub_tier', 'Manage Sub-Tier', 'reseller', 'Permission to create and manage downline resellers, dealers, agents'],
        ['can_assign_package', 'Assign Packages', 'reseller', 'Permission to set package commissions and sell prices for downlines'],
        ['can_transfer_balance', 'Transfer Balance', 'reseller', 'Permission to transfer wallet balance to downlines'],
        ['pppoe_manage', 'PPPoE Access', 'pppoe', 'View and monitor PPPoE users and sessions'],
        ['pppoe_create', 'Create PPPoE', 'pppoe', 'Permission to create new PPPoE accounts'],
        ['pppoe_disconnect', 'Disconnect Session', 'pppoe', 'Permission to kill/disconnect active sessions'],
        ['pppoe_bind_mac', 'Bind/Unbind MAC', 'pppoe', 'Permission to bind or release MAC address lock'],
        ['pppoe_static_ip', 'Assign Static IP', 'pppoe', 'Permission to assign static IP to subscribers'],
        ['pppoe_change_username', 'Change PPPoE Username', 'pppoe', 'Permission to rename a subscriber PPPoE secret username'],
        ['pppoe_remote_router', 'Remote Router Access', 'pppoe', 'Request remote customer router access via Customer App (6-digit code)'],
        ['hotspot_manage', 'Manage Hotspot & Monitor', 'hotspot', 'View hotspot cards, online/offline users, and disconnect sessions'],
        ['hotspot_generate_card', 'Generate Hotspot Cards', 'hotspot', 'Generate voucher card batches using wallet balance'],
        ['hotspot_print', 'Print Hotspot Cards', 'hotspot', 'Print Hotspot A4 sheets and POS thermal vouchers'],
        ['can_extend_date', 'Extend Expiry Date', 'customers', 'Permission to extend subscription validity date'],
        ['can_change_package', 'Change Package', 'customers', 'Permission to upgrade or downgrade customer package'],
        ['can_change_zone', 'Change Zone', 'customers', 'Permission to change customer zone/area'],
        ['can_import_customers', 'Import Customers', 'customers', 'Permission to import customers from Excel or MikroTik'],
        ['can_partial_renew', 'Partial Renewal', 'billing', 'Permission to perform partial/custom day renewals'],
        ['can_partial_renew_1d', 'Partial Renew: 1 Day', 'billing', 'Permission to recharge customer for 1 day'],
        ['can_partial_renew_3d', 'Partial Renew: 3 Days', 'billing', 'Permission to recharge customer for 3 days'],
        ['can_partial_renew_5d', 'Partial Renew: 5 Days', 'billing', 'Permission to recharge customer for 5 days'],
        ['can_partial_renew_7d', 'Partial Renew: 7 Days', 'billing', 'Permission to recharge customer for 7 days'],
        ['can_partial_renew_10d', 'Partial Renew: 10 Days', 'billing', 'Permission to recharge customer for 10 days'],
        ['can_partial_renew_15d', 'Partial Renew: 15 Days', 'billing', 'Permission to recharge customer for 15 days'],
        ['can_partial_renew_20d', 'Partial Renew: 20 Days', 'billing', 'Permission to recharge customer for 20 days'],
        ['can_edit_invoice', 'Edit Invoices', 'billing', 'Permission to edit invoices and provide custom discounts'],
        ['can_collect_payment', 'Collect Payment', 'billing', 'Permission to collect bill payments'],
        ['can_manage_permissions', 'Manage Permissions', 'reseller', 'Permission to configure feature access for downlines'],
        ['hide_customer_password', 'Hide Password', 'visibility', 'Hide subscriber PPPoE password from display'],
        ['hide_dashboard_sales', 'Hide Sales', 'visibility', 'Hide financial sales overview on reseller dashboard'],
        ['hide_dashboard_balance', 'Hide Balance Widget', 'visibility', 'Hide main balance card on dashboard'],
        ['hide_downline_invoices', 'Hide Downline Invoices', 'visibility', 'Hide direct invoices generated by downlines'],
        ['can_export_data', 'Export Data', 'system', 'Permission to export Excel, PDF, and CSV reports'],
        ['can_send_sms', 'Send SMS', 'system', 'Permission to send manual and custom SMS notifications'],
        ['can_use_merchant_app', 'Use Merchant App (MFS Auto-Topup)', 'billing', 'Allow user to log in to the Merchant App and auto-topup downline customers from received MFS payments (requires wallet balance).'],
    ];

    private static bool $tenantPermissionsSeeded = false;

    public static function ensureTenantPermissionsSeeded(PDO $db): void {
        if (self::$tenantPermissionsSeeded) {
            return;
        }
        try {
            $stmt = $db->prepare("INSERT IGNORE INTO permissions (permission_code, name, category, description) VALUES (:code, :name, :cat, :descr)");
            foreach (self::TENANT_PERMISSIONS as [$code, $name, $cat, $descr]) {
                $stmt->execute([
                    'code'  => $code,
                    'name'  => $name,
                    'cat'   => $cat,
                    'descr' => $descr,
                ]);
            }
            self::$tenantPermissionsSeeded = true;
        } catch (Throwable $e) {
            error_log('Tenant permission seed notice: ' . $e->getMessage());
        }
    }

    /**
     * Check if user has specific granular action permission
     */
    public static function hasPermission(int $userId, string $permissionCode): bool {
        $cachedCaller = AuthMiddleware::getCachedUser();
        if ($cachedCaller && (($cachedCaller['role'] ?? '') === 'customer' || ($cachedCaller['user_type'] ?? '') === 'customer')) {
            return false;
        }
        $user = self::getUser($userId);
        if (!$user) {
            return false;
        }

        // Level 0 has full authority
        if (self::getHierarchyLevel($user['role']) === 0 || $user['role'] === 'saas_admin') {
            if (str_starts_with($permissionCode, 'hide_')) {
                return false;
            }
            return true;
        }

        if ($permissionCode === 'can_debit_balance') {
            return false;
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT up.granted 
            FROM user_permissions up
            JOIN permissions p ON p.permission_id = up.permission_id
            WHERE up.user_id = :uid AND p.permission_code = :pcode
            LIMIT 1");
        $stmt->execute(['uid' => $userId, 'pcode' => $permissionCode]);
        $val = $stmt->fetchColumn();
        $stmt->closeCursor();

        if ($val !== false) {
            return (bool)$val;
        }

        // Backward compatibility for live resellers who had can_partial_renew granted before per-day options existed
        if (preg_match('/^can_partial_renew_(1|3|5|7|10|15|20)d$/', $permissionCode)) {
            if (!self::hasExplicitPartialDayRows($userId, $db)) {
                return self::hasPermission($userId, 'can_partial_renew');
            }
            return false;
        }

        // Default role permissions if not explicitly stored
        $role = strtolower($user['role'] ?? '');
        if (in_array($role, [self::ROLE_RESELLER, self::ROLE_SUB_RESELLER, self::ROLE_DEALER, self::ROLE_AGENT], true)) {
            return in_array($permissionCode, self::DEFAULT_RESELLER_PERMISSIONS, true);
        }

        return false;
    }

    /**
     * Check if user has any explicit partial-day permission rows persisted in user_permissions
     */
    public static function hasExplicitPartialDayRows(int $userId, ?PDO $db = null): bool {
        $conn = $db ?: Database::getConnection();
        $stmt = $conn->prepare("SELECT COUNT(*) FROM user_permissions up
            JOIN permissions p ON p.permission_id = up.permission_id
            WHERE up.user_id = :uid AND p.permission_code LIKE 'can_partial_renew_%d'");
        $stmt->execute(['uid' => $userId]);
        return ((int)$stmt->fetchColumn()) > 0;
    }

    /**
     * Resolve exact allowed partial/day-based recharge durations for a user (empty array if disallowed)
     */
    public static function getAllowedPartialDays(int $userId, ?PDO $db = null): array {
        if (!self::hasPermission($userId, 'can_partial_renew')) {
            return [];
        }
        $user = self::getUser($userId);
        if (!$user) {
            return [];
        }
        if (self::getHierarchyLevel($user['role'] ?? '') === 0 || ($user['role'] ?? '') === 'saas_admin') {
            return self::PARTIAL_RENEW_DAYS;
        }
        $conn = $db ?: Database::getConnection();
        if (!self::hasExplicitPartialDayRows($userId, $conn)) {
            return self::PARTIAL_RENEW_DAYS;
        }
        $allowed = [];
        foreach (self::PARTIAL_RENEW_DAYS as $day) {
            if (self::hasPermission($userId, self::partialRenewPermissionCode($day))) {
                $allowed[] = $day;
            }
        }
        return $allowed;
    }

    /**
     * Require permission or fail with HTTP 403 Forbidden
     */
    public static function requirePermission(int $userId, string $permissionCode): void {
        if (!self::hasPermission($userId, $permissionCode)) {
            Response::error("Forbidden: You do not have the required permission '{$permissionCode}'", 403);
            exit;
        }
    }

    /**
     * Resolve allowed service_area_id list for a user (intersecting any non-admin ancestor restrictions).
     * Returns null if unrestricted (all zones allowed).
     * Returns int[] (possibly empty) when explicit zone restrictions apply.
     */
    public static function getAllowedZoneIds(int $userId, ?int $tenantId = null): ?array {
        $cached = AuthMiddleware::getCachedUser();
        if ($cached && (($cached['user_type'] ?? '') === 'customer' || ($cached['role'] ?? '') === 'customer')) {
            return [];
        }

        $user = self::getUser($userId);
        if (!$user) {
            return [];
        }

        if (self::getHierarchyLevel($user['role'] ?? '') === 0 || self::isSaasSupportAuthorized($user)) {
            return null;
        }

        $effectiveTenantId = $tenantId ?? (!empty($user['tenant_id']) ? (int)$user['tenant_id'] : null);
        $rawPath = trim((string)($user['hierarchy_path'] ?? ''), '/');
        $chainIds = $rawPath !== ''
            ? array_values(array_unique(array_filter(array_map('intval', explode('/', $rawPath)), fn($v) => $v > 0)))
            : [$userId];
        if (!in_array($userId, $chainIds, true)) {
            $chainIds[] = $userId;
        }

        $db = Database::getConnection();
        try {
            $placeholders = implode(',', array_fill(0, count($chainIds), '?'));
            $sql = "SELECT rzp.user_id, rzp.service_area_id, rzp.is_allowed
                FROM reseller_zone_permission rzp
                JOIN users u ON u.user_id = rzp.user_id
                WHERE rzp.user_id IN ({$placeholders})
                  AND LOWER(COALESCE(u.role, '')) NOT IN ('admin', 'isp_admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin')";
            $params = $chainIds;
            if ($effectiveTenantId !== null) {
                $sql .= " AND rzp.tenant_id = ?";
                $params[] = $effectiveTenantId;
            }
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (Throwable $e) {
            return [];
        }

        if (empty($rows)) {
            return null;
        }

        $byUser = [];
        foreach ($rows as $row) {
            $uid = (int)$row['user_id'];
            if (!isset($byUser[$uid])) {
                $byUser[$uid] = [];
            }
            if ((int)$row['is_allowed'] === 1) {
                $byUser[$uid][] = (int)$row['service_area_id'];
            }
        }

        $intersection = null;
        foreach ($byUser as $allowedList) {
            $uniqueList = array_values(array_unique($allowedList));
            if ($intersection === null) {
                $intersection = $uniqueList;
            } else {
                $intersection = array_values(array_intersect($intersection, $uniqueList));
            }
        }

        return $intersection ?? [];
    }

    /**
     * Check whether a user is allowed to use a given service area (by ID or name).
     */
    public static function canUseServiceArea(int $userId, ?int $tenantId, int|string|null $areaId, ?string $areaName = null): bool {
        $allowedIds = self::getAllowedZoneIds($userId, $tenantId);
        if ($allowedIds === null) {
            return true;
        }
        if (empty($allowedIds)) {
            return false;
        }

        $resolvedId = is_numeric($areaId) ? (int)$areaId : 0;
        if ($resolvedId <= 0 && !empty($areaName)) {
            $db = Database::getConnection();
            $sql = "SELECT service_area_id FROM service_areas WHERE LOWER(TRIM(name)) = LOWER(TRIM(:name))";
            $params = ['name' => $areaName];
            if ($tenantId !== null) {
                $sql .= " AND tenant_id = :tid";
                $params['tid'] = $tenantId;
            }
            $sql .= " LIMIT 1";
            $st = $db->prepare($sql);
            $st->execute($params);
            $val = $st->fetchColumn();
            if ($val !== false) {
                $resolvedId = (int)$val;
            }
        }

        return $resolvedId > 0 && in_array($resolvedId, $allowedIds, true);
    }

    /**
     * Get all direct and indirect downline users for a user
     */
    public static function getDownlineUsers(int $currentUserId, ?int $tenantId = null): array {
        $cached = AuthMiddleware::getCachedUser();
        if ($cached && (($cached['user_type'] ?? '') === 'customer' || ($cached['role'] ?? '') === 'customer')) {
            return [];
        }

        $currentUser = self::getUser($currentUserId);
        if (!$currentUser) {
            return [];
        }

        $db = Database::getConnection();
        $isLevel0 = self::getHierarchyLevel($currentUser['role']) === 0 || $currentUser['role'] === 'saas_admin';

        $where = ["u.user_id != :cuid"];
        $params = ['cuid' => $currentUserId];

        if ($tenantId !== null) {
            $where[] = "u.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }

        if (!$isLevel0) {
            $userPath = $currentUser['hierarchy_path'] ?? "/{$currentUserId}/";
            $where[] = "u.hierarchy_path LIKE :path_like";
            $params['path_like'] = rtrim($userPath, '/') . '/%';
        } else {
            $where[] = "u.role IN ('reseller', 'sub_reseller', 'dealer', 'agent')";
        }

        $whereSql = implode(' AND ', $where);

        $stmt = $db->prepare("SELECT 
            u.user_id,
            u.tenant_id,
            u.username,
            u.email,
            u.first_name,
            u.last_name,
            u.phone,
            u.role,
            u.role_level,
            u.parent_id,
            u.hierarchy_path,
            u.status,
            COALESCE(w.balance, 0.00) as wallet_balance,
            (SELECT COUNT(*) FROM customers c WHERE c.owner_id = u.user_id) as direct_customers_count,
            (SELECT COUNT(*) FROM users sub WHERE sub.parent_id = u.user_id) as direct_downlines_count
            FROM users u
            LEFT JOIN wallets w ON w.user_id = u.user_id
            WHERE {$whereSql}
            ORDER BY u.role_level DESC, u.user_id ASC");
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $stmt->closeCursor();

        return $rows ?: [];
    }

    /**
     * Build nested recursive tree structure for downline visualization
     */
    public static function getDownlineTree(int $rootUserId, ?int $tenantId = null): array {
        $cached = AuthMiddleware::getCachedUser();
        if ($cached && (($cached['user_type'] ?? '') === 'customer' || ($cached['role'] ?? '') === 'customer')) {
            return [];
        }

        $downlines = self::getDownlineUsers($rootUserId, $tenantId);
        $rootUser = self::getUser($rootUserId);
        if (!$rootUser) {
            return [];
        }

        // Add wallet balance to root user (tenant-scoped when available)
        $db = Database::getConnection();
        if ($tenantId !== null) {
            $balStmt = $db->prepare("SELECT balance FROM wallets WHERE user_id = :uid AND tenant_id = :tid LIMIT 1");
            $balStmt->execute(['uid' => $rootUserId, 'tid' => $tenantId]);
        } else {
            $balStmt = $db->prepare("SELECT balance FROM wallets WHERE user_id = :uid LIMIT 1");
            $balStmt->execute(['uid' => $rootUserId]);
        }
        $rootUser['wallet_balance'] = (float)($balStmt->fetchColumn() ?: 0.00);
        $balStmt->closeCursor();

        // Index children by parent_id (attach orphaned downlines under Level-0 root so sibling/tenant-admin branches always render)
        $downlineIds = [];
        foreach ($downlines as $node) {
            $downlineIds[(int)$node['user_id']] = true;
        }
        $rootIsLevel0 = self::getHierarchyLevel($rootUser['role'] ?? '') === 0;
        $childrenByParent = [];
        foreach ($downlines as $node) {
            $pid = (int)($node['parent_id'] ?? 0);
            if ($rootIsLevel0 && ($pid <= 0 || ($pid !== $rootUserId && !isset($downlineIds[$pid])))) {
                $pid = $rootUserId;
            }
            $childrenByParent[$pid][] = $node;
        }

        $buildSubtree = function(array $node) use (&$buildSubtree, &$childrenByParent): array {
            $uid = (int)$node['user_id'];
            $children = $childrenByParent[$uid] ?? [];
            $node['children'] = array_map($buildSubtree, $children);
            return $node;
        };

        $rootNode = [
            'user_id' => $rootUser['user_id'],
            'username' => $rootUser['username'],
            'first_name' => $rootUser['first_name'],
            'last_name' => $rootUser['last_name'],
            'phone' => $rootUser['phone'],
            'role' => $rootUser['role'],
            'role_level' => $rootUser['role_level'],
            'hierarchy_path' => $rootUser['hierarchy_path'],
            'wallet_balance' => (float)$rootUser['wallet_balance'],
            'parent_id' => $rootUser['parent_id'],
            'status' => $rootUser['status'],
        ];

        return $buildSubtree($rootNode);
    }

    /**
     * Resolve the assigned network device (server/router) ID for any user.
     * Enforces strict hierarchy inheritance:
     * - Checks user's direct metadata->network_device_id
     * - If empty, walks upward along hierarchy_path to find ancestor reseller's assigned server
     * - Automatically syncs/heals the resolved server into this user's metadata for performance
     */
    public static function getAssignedServerId(int $userId): ?string {
        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT user_id, tenant_id, role, parent_id, hierarchy_path, metadata FROM users WHERE user_id = :uid LIMIT 1");
        $stmt->execute(['uid' => $userId]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        $stmt->closeCursor();

        if (!$user) {
            return null;
        }

        // 1. Direct check
        $meta = json_decode($user['metadata'] ?? '{}', true) ?: [];
        $directServerId = $meta['network_device_id'] ?? $meta['serverId'] ?? null;
        if (!empty($directServerId) && (string)$directServerId !== '0' && (string)$directServerId !== 'unassigned') {
            return (string)$directServerId;
        }

        // 2. Upward hierarchy walk (Sub-resellers and Agents inherit from parent Reseller)
        $path = trim($user['hierarchy_path'] ?? '', '/');
        if (!empty($path)) {
            $ancestorIds = array_filter(array_map('intval', explode('/', $path)));
            // Exclude self and sort closest ancestor first (reverse order)
            $ancestorIds = array_values(array_filter($ancestorIds, fn($id) => $id !== (int)$userId));
            $ancestorIds = array_reverse($ancestorIds);

            foreach ($ancestorIds as $aId) {
                $aStmt = $db->prepare("SELECT user_id, role, metadata FROM users WHERE user_id = :uid LIMIT 1");
                $aStmt->execute(['uid' => $aId]);
                $aUser = $aStmt->fetch(PDO::FETCH_ASSOC);
                $aStmt->closeCursor();

                if ($aUser) {
                    $aMeta = json_decode($aUser['metadata'] ?? '{}', true) ?: [];
                    $aServerId = $aMeta['network_device_id'] ?? $aMeta['serverId'] ?? null;
                    if (!empty($aServerId) && (string)$aServerId !== '0' && (string)$aServerId !== 'unassigned') {
                        // Heal child metadata
                        try {
                            $meta['network_device_id'] = (string)$aServerId;
                            $db->prepare("UPDATE users SET metadata = :m WHERE user_id = :uid")
                               ->execute(['m' => json_encode($meta, JSON_UNESCAPED_UNICODE), 'uid' => $userId]);
                        } catch (\Throwable $e) {}

                        return (string)$aServerId;
                    }
                }
            }
        }

        return null;
    }

    /**
     * Resolve full details of the assigned server/router for a user.
     */
    public static function getAssignedServer(int $userId): ?array {
        $serverId = self::getAssignedServerId($userId);
        if (!$serverId) {
            return null;
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT network_device_id as id, device_name as name, device_type as type, vendor, status, management_ip 
            FROM network_devices 
            WHERE network_device_id = :did LIMIT 1");
        $stmt->execute(['did' => $serverId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        $stmt->closeCursor();

        if (!$row) {
            return null;
        }

        return [
            'id' => (string)$row['id'],
            'name' => $row['name'],
            'type' => $row['type'],
            'vendor' => $row['vendor'],
            'status' => $row['status'],
            'management_ip' => $row['management_ip'],
        ];
    }

    /**
     * Cascade server reassignment to all downstream users (sub-resellers, dealers, agents)
     * when ISP Admin updates a Reseller's server.
     */
    public static function cascadeServerToDescendants(int $parentUserId, ?string $newServerId): int {
        $db = Database::getConnection();
        $parentUser = self::getUser($parentUserId);
        if (!$parentUser) {
            return 0;
        }

        $parentPath = rtrim($parentUser['hierarchy_path'] ?? "/{$parentUserId}/", '/') . '/';
        $stmt = $db->prepare("SELECT user_id, metadata FROM users WHERE hierarchy_path LIKE :p_like AND user_id != :pid");
        $stmt->execute([
            'p_like' => $parentPath . '%',
            'pid' => $parentUserId
        ]);
        $descendants = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $stmt->closeCursor();

        $count = 0;
        $upStmt = $db->prepare("UPDATE users SET metadata = :m WHERE user_id = :uid");
        foreach ($descendants as $d) {
            $dMeta = json_decode($d['metadata'] ?? '{}', true) ?: [];
            $dMeta['network_device_id'] = $newServerId;
            $upStmt->execute([
                'm' => json_encode($dMeta, JSON_UNESCAPED_UNICODE),
                'uid' => $d['user_id']
            ]);
            $count++;
        }

        return $count;
    }
}

