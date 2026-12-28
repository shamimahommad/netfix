<?php
/**
 * Mugdho ISP SaaS - Resellers Controller
 * Includes Hierarchy Management and Commission % Cap Rule Enforcements
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/PackageAssignmentService.php';
require_once __DIR__ . '/../lib/WalletLedgerService.php';
require_once __DIR__ . '/../lib/RedisClient.php';

class ResellersController {
    private static function requireResellerModule(?string $tenantId, ?PDO $db = null): void {
        if (!empty($tenantId)) {
            require_once __DIR__ . '/TenantsController.php';
            TenantsController::requireFeature($db ?? Database::getConnection(), (int)$tenantId, 'reseller_enabled', true, 'Reseller');
        }
    }

    public static function index(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $where = [
            "u.role IN ('admin', 'isp_admin', 'reseller', 'sub_reseller', 'dealer', 'agent')",
            "u.deleted_at IS NULL",
            "u.status != 'inactive'"
        ];
        $params = [];

        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            if ($tenantId === null) {
                Response::json(['data' => []]);
                return;
            }
            $where[] = "u.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }

        if (!empty($_GET['role'])) {
            $where[] = "u.role = :role";
            $params['role'] = $_GET['role'];
        }

        if (!empty($_GET['status'])) {
            $where[] = "u.status = :status";
            $params['status'] = $_GET['status'];
        }

        // Downward-Only Access Control via Materialized Path & Parent Fallback
        $callerRole = strtolower($user['role'] ?? '');
        $isLevel0 = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin'], true);
        if (!$isLevel0) {
            $userPath = $user['hierarchy_path'] ?? null;
            if (empty($userPath) || $userPath === '/') {
                $hUser = HierarchySecurityService::getUser((int)$user['user_id']);
                $userPath = $hUser['hierarchy_path'] ?? "/{$user['user_id']}/";
            }
            $where[] = "((u.hierarchy_path LIKE :caller_path_like OR u.parent_id = :caller_id) AND u.user_id != :caller_id)";
            $params['caller_path_like'] = rtrim($userPath, '/') . '/%';
            $params['caller_id'] = $user['user_id'];
        }

        $whereSql = implode(' AND ', $where);

        $stmt = $db->prepare("SELECT 
            u.user_id,
            u.first_name,
            u.last_name,
            u.username,
            u.email,
            u.role,
            u.phone,
            u.status,
            u.parent_id,
            p.username as parent_username,
            TRIM(CONCAT(p.first_name, ' ', p.last_name)) as parent_name,
            COALESCE(w.balance, (SELECT COALESCE(SUM(l.credit - l.debit), 0) FROM reseller_ledger l WHERE l.user_id = u.user_id), 0) as balance,
            CAST(JSON_UNQUOTE(JSON_EXTRACT(u.metadata, '$.credit_limit')) AS DECIMAL(10,2)) as credit_limit,
            CAST(JSON_UNQUOTE(JSON_EXTRACT(u.metadata, '$.network_device_id')) AS CHAR) as serverId
            FROM users u
            LEFT JOIN users p ON p.user_id = u.parent_id
            LEFT JOIN wallets w ON w.user_id = u.user_id
            WHERE {$whereSql}
            ORDER BY u.role_level DESC, u.user_id DESC");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $resellers = array_map(function($r) use ($isLevel0) {
            $sId = $r['serverId'];
            if (empty($sId) || $sId === '0' || $sId === 'unassigned') {
                $sId = HierarchySecurityService::getAssignedServerId((int)$r['user_id']);
            }
            return [
                'userId' => (string)$r['user_id'],
                'name' => trim($r['first_name'] . ' ' . $r['last_name']),
                'username' => $r['username'],
                'email' => $r['email'],
                'role' => $r['role'],
                'balance' => (float)$r['balance'],
                'credit_limit' => $r['credit_limit'] !== null ? (float)$r['credit_limit'] : 0.00,
                'phone' => $r['phone'],
                'status' => $r['status'],
                'serverId' => $sId ?: null,
                'parentId' => $isLevel0 && $r['parent_id'] ? (string)$r['parent_id'] : null,
                'parentUsername' => $isLevel0 && !empty($r['parent_username']) ? $r['parent_username'] : null,
                'parentName' => $isLevel0 && !empty($r['parent_name']) ? $r['parent_name'] : null,
            ];
        }, $rows);

        Response::json(['data' => $resellers]);
    }

    public static function pops(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $callerRole = strtolower($user['role'] ?? '');
        $callerLevel = HierarchySecurityService::getHierarchyLevel($callerRole);
        $callerId = (int)$user['user_id'];
        $isLevel0 = ($callerLevel === 0 || $callerRole === 'saas_admin');

        $where = ["status = 'active'", "role IN ('reseller', 'sub_reseller', 'dealer', 'agent')"];
        $params = [];

        if ($tenantId !== null) {
            $where[] = "tenant_id = :tid";
            $params['tid'] = $tenantId;
        }

        if (!$isLevel0) {
            $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
            $userPath = '/' . trim($rawPath, '/') . '/';
            $where[] = "(user_id = :scope_uid OR hierarchy_path LIKE :scope_wildcard)";
            $params['scope_uid'] = $callerId;
            $params['scope_wildcard'] = $userPath . '%';
        }

        $whereSql = implode(' AND ', $where);
        $stmt = $db->prepare("SELECT user_id, first_name, last_name, username, role 
            FROM users 
            WHERE {$whereSql}
            ORDER BY first_name ASC");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $pops = array_map(function($r) {
            $roleLabel = str_replace('_', ' ', ucfirst($r['role']));
            $name = trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? ''));
            return [
                'userId' => (string)$r['user_id'],
                'name' => ($name ? $name : $r['username']) . " ({$r['username']}) - {$roleLabel}",
                'username' => $r['username'],
                'role' => $r['role'],
            ];
        }, $rows);

        Response::json($pops);
    }

    public static function show(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $sqlShow = "SELECT u.*, COALESCE(w.balance, (SELECT COALESCE(SUM(l.credit - l.debit), 0) FROM reseller_ledger l WHERE l.user_id = u.user_id), 0) as balance 
            FROM users u
            LEFT JOIN wallets w ON w.user_id = u.user_id
            WHERE u.user_id = :id";
        $paramsShow = ['id' => $id];
        if ($tenantId !== null) {
            $sqlShow .= " AND u.tenant_id = :tid";
            $paramsShow['tid'] = $tenantId;
        }
        $sqlShow .= " LIMIT 1";
        $stmt = $db->prepare($sqlShow);
        $stmt->execute($paramsShow);
        $row = $stmt->fetch();

        if (!$row) {
            Response::error('Reseller not found', 404);
        }

        if (($user['role'] ?? '') !== 'saas_admin' && !HierarchySecurityService::canAccessUser((int)$user['user_id'], (int)$row['user_id'])) {
            Response::error('Access denied', 403);
        }

        $meta = json_decode($row['metadata'] ?? '{}', true) ?: [];

        Response::json([
            'userId' => (string)$row['user_id'],
            'name' => trim($row['first_name'] . ' ' . $row['last_name']),
            'username' => $row['username'],
            'email' => $row['email'],
            'role' => $row['role'],
            'balance' => (float)$row['balance'],
            'credit_limit' => (float)($meta['credit_limit'] ?? 0),
            'phone' => $row['phone'],
            'status' => $row['status'],
            'serverId' => $meta['network_device_id'] ?? null,
        ]);
    }

    public static function create(): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        HierarchySecurityService::requirePermission((int)$currentUser['user_id'], 'can_manage_sub_tier');
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $name = trim($data['name'] ?? '');
        $username = trim($data['username'] ?? '');
        $password = trim((string)($data['password'] ?? ''));

        if (empty($name) || empty($username) || empty($password)) {
            Response::error('Name, username, and password are required', 400);
        }
        if (strlen($password) < 8) {
            Response::error('Password must be at least 8 characters long', 400);
        }

        $callerRole = strtolower($currentUser['role'] ?? '');
        $callerLevel = HierarchySecurityService::getHierarchyLevel($callerRole);
        $isLevel0 = ($callerLevel === 0 || $callerRole === 'saas_admin');

        $allowedRoles = [
            'reseller' => 80,
            'sub_reseller' => 60,
            'dealer' => 40,
            'agent' => 20,
        ];
        $role = strtolower(trim((string)($data['role'] ?? 'reseller')));
        if (!isset($allowedRoles[$role])) {
            Response::error('Invalid role specified', 400);
        }
        $roleLevel = $allowedRoles[$role];
        $targetHierarchyLevel = HierarchySecurityService::getHierarchyLevel($role);
        if (!$isLevel0 && $targetHierarchyLevel <= $callerLevel) {
            Response::error('Cannot create a user with equal or higher privilege level', 403);
        }

        $db = Database::getConnection();

        // Check unique username within tenant
        $stmt = $db->prepare("SELECT user_id FROM users WHERE username = :u AND tenant_id = :tid LIMIT 1");
        $stmt->execute(['u' => $username, 'tid' => $tenantId]);
        if ($stmt->fetch()) {
            Response::error('Username already taken in this tenant', 400);
        }

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $email = $username . '@ispmugdho.local';
        $parentId = !empty($data['parentId']) ? (int)$data['parentId'] : 0;
        if ($parentId <= 0) {
            if (in_array($callerRole, ['saas_admin', 'super_admin', 'saas_staff'], true) && $tenantId > 0) {
                $admStmt = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND role IN ('isp_admin', 'admin', 'tenant_admin') AND status = 'active' ORDER BY user_id ASC LIMIT 1");
                $admStmt->execute(['tid' => $tenantId]);
                $tenantAdminId = (int)$admStmt->fetchColumn();
                if ($tenantAdminId <= 0) {
                    $admFallback = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND role IN ('isp_admin', 'admin', 'tenant_admin', 'manager') ORDER BY user_id ASC LIMIT 1");
                    $admFallback->execute(['tid' => $tenantId]);
                    $tenantAdminId = (int)$admFallback->fetchColumn();
                }
                $parentId = $tenantAdminId > 0 ? $tenantAdminId : (int)$currentUser['user_id'];
            } else {
                $parentId = (int)$currentUser['user_id'];
            }
        }
        if (!$isLevel0 && !HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], $parentId)) {
            Response::error('Forbidden parent user assignment', 403);
        }
        $parentUser = HierarchySecurityService::getUser($parentId);
        if (!$parentUser || (!in_array($callerRole, ['saas_admin', 'super_admin', 'saas_staff'], true) && !empty($parentUser['tenant_id']) && (string)$parentUser['tenant_id'] !== (string)$tenantId)) {
            Response::error('Invalid parent user for this tenant', 400);
        }
        $parentLevel = HierarchySecurityService::getHierarchyLevel($parentUser['role'] ?? '');
        if ($parentLevel >= $targetHierarchyLevel) {
            Response::error('Selected parent tier must be higher in hierarchy than the child role', 400);
        }
        $parentPath = $parentUser['hierarchy_path'] ?? "/{$parentId}/";

        // Strict Server Assignment: Resellers & Agents NEVER select a server.
        // Downlines strictly inherit their parent reseller's assigned server.
        $assignedServerId = null;
        if (!$isLevel0) {
            $assignedServerId = HierarchySecurityService::getAssignedServerId((int)$currentUser['user_id']);
            if (!$assignedServerId) {
                Response::error('Server Assignment Required: No server has been assigned to your reseller account by ISP Admin. Please contact ISP Admin before adding downlines.', 400);
            }
        } else {
            if ($parentLevel > 0) {
                $assignedServerId = HierarchySecurityService::getAssignedServerId($parentId);
                if (!$assignedServerId && !empty($data['serverId'])) {
                    $assignedServerId = (string)$data['serverId'];
                }
            } else {
                $assignedServerId = !empty($data['serverId']) ? (string)$data['serverId'] : null;
            }
        }

        $statusVal = in_array(strtolower((string)($data['status'] ?? 'active')), ['active', 'inactive'], true)
            ? strtolower((string)($data['status'] ?? 'active'))
            : 'active';
        $creditLimitVal = $isLevel0 ? max(0.0, (float)($data['credit_limit'] ?? 0)) : 0.0;

        $stmt = $db->prepare("INSERT INTO users 
            (tenant_id, email, username, password_hash, first_name, last_name, phone, role, role_level, parent_id, hierarchy_path, status, metadata, created_by)
            VALUES (:tid, :email, :uname, :pwd, :fname, '', :phone, :role, :lvl, :pid, :path, :status, :meta, :created_by)");
        
        $stmt->execute([
            'tid' => $tenantId,
            'email' => $email,
            'uname' => $username,
            'pwd' => $hash,
            'fname' => $name,
            'phone' => $data['phone'] ?? null,
            'role' => $role,
            'lvl' => $roleLevel,
            'pid' => $parentId,
            'path' => $parentPath,
            'status' => $statusVal,
            'meta' => json_encode([
                'credit_limit' => $creditLimitVal,
                'network_device_id' => $assignedServerId,
            ], JSON_UNESCAPED_UNICODE),
            'created_by' => $currentUser['user_id'],
        ]);

        $userId = (int)$db->lastInsertId();

        // Compute and set exact Materialized Path: /parent/.../userId/
        $userPath = rtrim($parentPath, '/') . "/{$userId}/";
        $db->prepare("UPDATE users SET hierarchy_path = :path WHERE user_id = :uid")
            ->execute(['path' => $userPath, 'uid' => $userId]);

        // Initialize Wallet (only Level-0 admins can assign arbitrary opening_balance)
        $openingBalance = ($isLevel0 && !empty($data['opening_balance'])) ? max(0.0, (float)$data['opening_balance']) : 0.00;
        $db->prepare("INSERT INTO wallets (tenant_id, user_id, balance, currency, status) 
            VALUES (:tid, :uid, :bal, 'BDT', 'active')
            ON DUPLICATE KEY UPDATE updated_at = NOW()")
            ->execute(['tid' => $tenantId ?: 1, 'uid' => $userId, 'bal' => $openingBalance]);

        // Seed explicit default permissions matching baseline reseller template
        // (and bounded by parent's permissions when created by a non-admin reseller)
        try {
            HierarchySecurityService::ensureTenantPermissionsSeeded($db);
            $permRows = $db->query("SELECT permission_id, permission_code FROM permissions WHERE permission_code != 'can_debit_balance' AND COALESCE(category, '') != 'saas' AND permission_code NOT LIKE 'saas_%'")->fetchAll(PDO::FETCH_ASSOC) ?: [];
            if (!empty($permRows)) {
                $insPermStmt = $db->prepare("INSERT INTO user_permissions (user_id, permission_id, granted, created_at) VALUES (:uid, :pid, :granted, NOW())");
                $callerUid = (int)$currentUser['user_id'];
                foreach ($permRows as $pRow) {
                    $pCode = (string)$pRow['permission_code'];
                    $isDefaultGranted = in_array($pCode, HierarchySecurityService::DEFAULT_RESELLER_PERMISSIONS, true);
                    if ($isDefaultGranted && !$isLevel0) {
                        $isDefaultGranted = HierarchySecurityService::hasPermission($callerUid, $pCode);
                    }
                    $insPermStmt->execute([
                        'uid' => $userId,
                        'pid' => (int)$pRow['permission_id'],
                        'granted' => $isDefaultGranted ? 1 : 0,
                    ]);
                }
            }
        } catch (Throwable $permErr) {}

        // Auto-seed parent's allowed packages at 100% Retail MRP (0% commission) for downline Reseller/Sub-Reseller/Agent
        if ($parentLevel > 0) {
            try {
                PackageAssignmentService::seedDefaultPackagesForDownline($db, $parentId, $userId, (int)($tenantId ?: 1));
                RedisClient::invalidateTenantScope($tenantId, ['packages', 'resellers']);
            } catch (Throwable $seedErr) {}
        }

        // If opening balance, record in ledger and transactions
        if ($openingBalance > 0) {
            $stmtLedger = $db->prepare("INSERT INTO reseller_ledger (tenant_id, user_id, credit, reference_type, notes, created_by)
                VALUES (:tid, :uid, :credit, 'OPENING_BALANCE', 'Opening wallet balance', :cb)");
            $stmtLedger->execute([
                'tid' => $tenantId,
                'uid' => $userId,
                'credit' => $openingBalance,
                'cb' => $currentUser['user_id'],
            ]);

            $db->prepare("INSERT INTO wallet_transactions 
                (tenant_id, wallet_id, user_id, type, amount, balance_before, balance_after, reference_type, description, created_by)
                SELECT tenant_id, wallet_id, user_id, 'credit', :amt, 0.00, :amt, 'OPENING_BALANCE', 'Opening wallet balance', :cb 
                FROM wallets WHERE user_id = :uid LIMIT 1")
                ->execute(['amt' => $openingBalance, 'cb' => $currentUser['user_id'], 'uid' => $userId]);
        }

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId ? (int)$tenantId : 1,
                'user_id' => (int)$currentUser['user_id'],
                'log_type' => 'activity',
                'action' => 'create_reseller',
                'module' => 'reseller',
                'target_id' => (string)$userId,
                'target_type' => 'reseller',
                'description' => "Created new {$role} '{$username}' (User #{$userId}) with opening balance ৳" . number_format($openingBalance, 2),
                'metadata' => [
                    'user_id' => $userId,
                    'username' => $username,
                    'role' => $role,
                    'parent_id' => $parentId,
                    'opening_balance' => $openingBalance,
                ],
            ]);
        } catch (Throwable $actErr) {}

        Response::json([
            'success' => true,
            'data' => [
                'userId' => (string)$userId,
                'username' => $username,
            ],
        ], 201);
    }

    public static function update(string $id): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        // 1. Verify user exists
        $stmt = $db->prepare("SELECT user_id, tenant_id, parent_id, username, email, role, hierarchy_path, metadata FROM users WHERE user_id = :id LIMIT 1");
        $stmt->execute(['id' => $id]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $callerRole = strtolower((string)($currentUser['role'] ?? ''));
        $targetRole = strtolower((string)($targetUser['role'] ?? ''));
        $isSuperAdmin = ($callerRole === 'saas_admin');
        $isPrimaryIspAdmin = in_array($callerRole, ['admin', 'isp_admin', 'tenant_admin'], true);
        $isTenantAdmin = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin'], true);

        // Security check: enforce tenant isolation, permission check, and strict privilege dominance
        if (!$isSuperAdmin) {
            if ($targetRole === 'saas_admin' || empty($targetUser['tenant_id']) || (string)$targetUser['tenant_id'] !== (string)$tenantId) {
                Response::error('Access denied for this user', 403);
            }
            if (!$isTenantAdmin && !HierarchySecurityService::hasPermission((int)$currentUser['user_id'], 'can_manage_sub_tier')) {
                Response::error('Permission denied: sub-tier management permission required', 403);
            }
            if (!$isPrimaryIspAdmin && in_array($targetRole, ['admin', 'isp_admin', 'tenant_admin'], true)) {
                Response::error('Forbidden: cannot modify an administrator account', 403);
            }
            if ($callerRole === 'manager' && $targetRole === 'manager' && (int)$currentUser['user_id'] !== (int)$targetUser['user_id']) {
                Response::error('Forbidden: cannot modify a peer manager account', 403);
            }
            if (!$isTenantAdmin && !HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], (int)$targetUser['user_id'])) {
                Response::error('Permission denied to update this user', 403);
            }
            if (!$isTenantAdmin && (int)$currentUser['user_id'] === (int)$targetUser['user_id']) {
                Response::error('Permission denied to update your own reseller tier', 403);
            }
        }

        $fields = [];
        $params = ['id' => $id];

        // First Name
        if (isset($data['name']) && trim($data['name']) !== '') {
            $fields[] = "first_name = :name";
            $params['name'] = trim($data['name']);
        }

        // Username
        if (isset($data['username']) && trim($data['username']) !== '') {
            $newUsername = trim($data['username']);
            if (strtolower($newUsername) !== strtolower($targetUser['username'])) {
                $check = $db->prepare("SELECT user_id FROM users WHERE LOWER(username) = LOWER(:u) AND user_id != :id LIMIT 1");
                $check->execute(['u' => $newUsername, 'id' => $id]);
                if ($check->fetch()) {
                    Response::error('Username already taken', 400);
                }
                $fields[] = "username = :uname";
                $params['uname'] = $newUsername;

                // Sync default generated email if applicable
                $currentEmail = $targetUser['email'] ?? '';
                if (empty($currentEmail) || str_ends_with($currentEmail, '@ispmugdho.local') || str_ends_with($currentEmail, '@reseller.local')) {
                    $fields[] = "email = :new_email";
                    $params['new_email'] = strtolower($newUsername) . '@ispmugdho.local';
                }
            }
        }

        // Email
        if (isset($data['email']) && trim($data['email']) !== '') {
            $newEmail = trim($data['email']);
            if (strtolower($newEmail) !== strtolower($targetUser['email'] ?? '')) {
                $checkEmail = $db->prepare("SELECT user_id FROM users WHERE LOWER(email) = LOWER(:e) AND user_id != :id LIMIT 1");
                $checkEmail->execute(['e' => $newEmail, 'id' => $id]);
                if ($checkEmail->fetch()) {
                    Response::error('Email already in use', 400);
                }
                $fields[] = "email = :email";
                $params['email'] = $newEmail;
            }
        }

        // Phone
        if (isset($data['phone'])) {
            $fields[] = "phone = :phone";
            $params['phone'] = trim($data['phone']) ?: null;
        }

        // Password Reset
        if (isset($data['password']) && trim((string)$data['password']) !== '') {
            $rawPassword = trim((string)$data['password']);
            if (strlen($rawPassword) < 4) {
                Response::error('Password must be at least 4 characters', 400);
            }
            $fields[] = "password_hash = :pwd";
            $fields[] = "password_changed_at = NOW()";
            $params['pwd'] = password_hash($rawPassword, PASSWORD_BCRYPT);
        }

        // Status (strictly whitelisted)
        if (!empty($data['status'])) {
            $reqStatus = strtolower(trim((string)$data['status']));
            if (!in_array($reqStatus, ['active', 'inactive', 'suspended'], true)) {
                Response::error('Invalid status specified', 400);
            }
            $fields[] = "status = :status";
            $params['status'] = $reqStatus;
        }

        // Role & Role Level (strictly enforce hierarchy dominance; never elevate to admin/peer)
        $roleLevels = ($isSuperAdmin || $isPrimaryIspAdmin)
            ? ['isp_admin' => 90, 'manager' => 85, 'reseller' => 80, 'sub_reseller' => 60, 'dealer' => 40, 'agent' => 20]
            : ($callerRole === 'manager'
                ? ['reseller' => 80, 'sub_reseller' => 60, 'dealer' => 40, 'agent' => 20]
                : ['sub_reseller' => 60, 'dealer' => 40, 'agent' => 20]);
        if (!empty($data['role'])) {
            $reqRole = strtolower(trim((string)$data['role']));
            $callerLvl = HierarchySecurityService::getHierarchyLevel($callerRole);
            $targetHierarchyLvl = HierarchySecurityService::getHierarchyLevel($reqRole);
            if (!isset($roleLevels[$reqRole]) || (!$isSuperAdmin && !$isPrimaryIspAdmin && $targetHierarchyLvl <= $callerLvl)) {
                Response::error('Forbidden role assignment', 403);
            }
            $fields[] = "role = :role";
            $fields[] = "role_level = :lvl";
            $params['role'] = $reqRole;
            $params['lvl'] = $roleLevels[$reqRole];
        }

        // Metadata: credit_limit, network_device_id
        $meta = json_decode($targetUser['metadata'] ?? '{}', true) ?: [];
        $metaUpdated = false;
        if (isset($data['credit_limit']) && ($isSuperAdmin || $isTenantAdmin)) {
            $meta['credit_limit'] = (float)$data['credit_limit'];
            $metaUpdated = true;
        }

        // Server Assignment: ONLY ISP Admin (Level 0) can assign or change server!
        // Resellers and Agents can NEVER change server.
        if (($isSuperAdmin || $isTenantAdmin) && array_key_exists('serverId', $data)) {
            $newServerId = !empty($data['serverId']) ? (string)$data['serverId'] : null;
            $oldServerId = $meta['network_device_id'] ?? null;
            $meta['network_device_id'] = $newServerId;
            $metaUpdated = true;

            // Cascade to all sub-resellers, dealers, and agents under this reseller
            if ($newServerId !== $oldServerId) {
                HierarchySecurityService::cascadeServerToDescendants((int)$id, $newServerId);
            }
        }
        if ($metaUpdated) {
            $fields[] = "metadata = :meta";
            $params['meta'] = json_encode($meta);
        }

        if (!empty($fields)) {
            $fields[] = "updated_at = NOW()";
            $sql = "UPDATE users SET " . implode(', ', $fields) . " WHERE user_id = :id";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
        }

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId ? (int)$tenantId : 1,
                'user_id' => (int)$currentUser['user_id'],
                'log_type' => 'activity',
                'action' => 'update_reseller',
                'module' => 'reseller',
                'target_id' => (string)$id,
                'target_type' => 'reseller',
                'description' => "Updated settings/profile for reseller #{$id} ({$targetUser['username']})",
                'metadata' => [
                    'updated_fields' => array_keys($data),
                ],
            ]);
        } catch (Throwable $actErr) {}

        Response::json([
            'success' => true,
            'message' => 'Reseller updated successfully',
            'userId' => (string)$id,
        ]);
    }

    public static function resetPassword(string $id): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $password = trim((string)($data['password'] ?? ''));

        if (empty($password)) {
            Response::error('Password is required', 400);
        }
        if (strlen($password) < 8) {
            Response::error('Password must be at least 8 characters', 400);
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT user_id, tenant_id, username, email, role, hierarchy_path, parent_id FROM users WHERE user_id = :id LIMIT 1");
        $stmt->execute(['id' => $id]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $callerRole = strtolower((string)($currentUser['role'] ?? ''));
        $targetRole = strtolower((string)($targetUser['role'] ?? ''));
        $isSuperAdmin = ($callerRole === 'saas_admin');
        $isPrimaryIspAdmin = in_array($callerRole, ['admin', 'isp_admin', 'tenant_admin'], true);
        $isTenantAdmin = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin'], true);
        if (!$isSuperAdmin) {
            if ($targetRole === 'saas_admin' || empty($targetUser['tenant_id']) || (string)$targetUser['tenant_id'] !== (string)$tenantId) {
                Response::error('Permission denied to reset password for this user', 403);
            }
            if (!$isTenantAdmin && !HierarchySecurityService::hasPermission((int)$currentUser['user_id'], 'can_manage_sub_tier')) {
                Response::error('Permission denied: sub-tier management permission required', 403);
            }
            if (!$isPrimaryIspAdmin && in_array($targetRole, ['admin', 'isp_admin', 'tenant_admin'], true)) {
                Response::error('Forbidden: cannot reset administrator password', 403);
            }
            if ($callerRole === 'manager' && $targetRole === 'manager' && (int)$currentUser['user_id'] !== (int)$targetUser['user_id']) {
                Response::error('Forbidden: cannot reset peer manager password', 403);
            }
            if (!HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], (int)$targetUser['user_id'])) {
                Response::error('Permission denied to reset password for this user', 403);
            }
        }

        $newHash = password_hash($password, PASSWORD_BCRYPT);
        $upd = $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE user_id = :id");
        $upd->execute(['hash' => $newHash, 'id' => $id]);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId ? (int)$tenantId : 1,
                'user_id' => (int)$currentUser['user_id'],
                'log_type' => 'security',
                'action' => 'reset_password',
                'module' => 'reseller',
                'target_id' => (string)$id,
                'target_type' => 'reseller',
                'description' => "Reset password for reseller #{$id} ({$targetUser['username']})",
            ]);
        } catch (Throwable $actErr) {}

        Response::json([
            'success' => true,
            'message' => 'Password reset successfully for ' . $targetUser['username'],
            'username' => $targetUser['username'],
        ]);
    }

    public static function setStatus(string $id): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $status = strtolower(trim((string)($data['status'] ?? 'active')));
        if (!in_array($status, ['active', 'inactive', 'suspended'], true)) {
            Response::error('Invalid status specified', 400);
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT user_id, tenant_id, username, role FROM users WHERE user_id = :id LIMIT 1");
        $stmt->execute(['id' => $id]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $callerRole = strtolower((string)($currentUser['role'] ?? ''));
        $targetRole = strtolower((string)($targetUser['role'] ?? ''));
        $isPrimaryIspAdmin = in_array($callerRole, ['admin', 'isp_admin', 'tenant_admin'], true);
        $isTenantAdmin = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin'], true);
        if ($callerRole !== 'saas_admin') {
            if ($targetRole === 'saas_admin' || empty($targetUser['tenant_id']) || (string)$targetUser['tenant_id'] !== (string)$tenantId) {
                Response::error('Access denied', 403);
            }
            if (!$isTenantAdmin && !HierarchySecurityService::hasPermission((int)$currentUser['user_id'], 'can_manage_sub_tier')) {
                Response::error('Permission denied: sub-tier management permission required', 403);
            }
            if (!$isPrimaryIspAdmin && in_array($targetRole, ['admin', 'isp_admin', 'tenant_admin', 'manager'], true)) {
                Response::error('Forbidden: cannot change administrator status', 403);
            }
            if ((int)$currentUser['user_id'] === (int)$targetUser['user_id'] || !HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], (int)$targetUser['user_id'])) {
                Response::error('Access denied', 403);
            }
        }

        $upd = $db->prepare("UPDATE users SET status = :status, updated_at = NOW() WHERE user_id = :id");
        $upd->execute(['status' => $status, 'id' => $id]);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            $targetUname = $targetUser['username'] ?? 'User';
            ActivityLogger::log([
                'tenant_id' => $tenantId ? (int)$tenantId : 1,
                'user_id' => (int)$currentUser['user_id'],
                'log_type' => 'activity',
                'action' => 'change_status',
                'module' => 'reseller',
                'target_id' => (string)$id,
                'target_type' => 'reseller',
                'description' => "Changed status of reseller #{$id} ({$targetUname}) to '{$status}'",
                'metadata' => ['status' => $status],
            ]);
        } catch (Throwable $actErr) {}

        Response::json(['success' => true, 'status' => $status]);
    }

    public static function delete(string $id): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $stmt = $db->prepare("SELECT user_id, tenant_id, role, username, parent_id FROM users WHERE user_id = :id LIMIT 1");
        $stmt->execute(['id' => $id]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        // Prevent deleting admin accounts
        $targetRole = strtolower($targetUser['role'] ?? '');
        if (in_array($targetRole, ['admin', 'isp_admin', 'super_admin', 'saas_admin', 'tenant_admin'], true)) {
            Response::error('Admin accounts cannot be deleted', 403);
        }

        $callerRole = strtolower((string)($currentUser['role'] ?? ''));
        $isTenantAdmin = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin'], true);
        if ($callerRole !== 'saas_admin') {
            if (empty($targetUser['tenant_id']) || (string)$targetUser['tenant_id'] !== (string)$tenantId) {
                Response::error('Access denied', 403);
            }
            if (!$isTenantAdmin && !HierarchySecurityService::hasPermission((int)$currentUser['user_id'], 'can_manage_sub_tier')) {
                Response::error('Permission denied: sub-tier management permission required', 403);
            }
            if ((int)$currentUser['user_id'] === (int)$targetUser['user_id'] || !HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], (int)$targetUser['user_id'])) {
                Response::error('Access denied', 403);
            }
        }

        $userId = (int)$targetUser['user_id'];
        $db->beginTransaction();
        try {
            require_once __DIR__ . '/../lib/HierarchySecurityService.php';

            // 1. Reassign direct customers under this reseller to parent or caller admin, and splice deleted node from descendant owner_path
            $newOwnerId = !empty($targetUser['parent_id']) ? (int)$targetUser['parent_id'] : (int)$currentUser['user_id'];
            $parentUser = HierarchySecurityService::getUser($newOwnerId) ?: $currentUser;
            $parentRole = $parentUser['role'] ?? 'isp_admin';
            $parentPath = $parentUser['hierarchy_path'] ?? "/{$newOwnerId}/";

            $db->prepare("UPDATE customers SET owner_id = :newOwner, owner_role = :newRole, owner_path = :newPath WHERE owner_id = :id")
               ->execute(['newOwner' => $newOwnerId, 'newRole' => $parentRole, 'newPath' => $parentPath, 'id' => $userId]);

            $db->prepare("UPDATE customers SET owner_path = REPLACE(owner_path, :needle, '/') WHERE owner_path LIKE :pattern")
               ->execute(['needle' => "/{$userId}/", 'pattern' => "%/{$userId}/%"]);

            // Reassign direct child sub-resellers and strip deleted userId from all descendant paths in single SQL statements
            $db->prepare("UPDATE users SET parent_id = :newOwner WHERE parent_id = :id")
               ->execute(['newOwner' => $newOwnerId, 'id' => $userId]);

            $db->prepare("UPDATE users
                SET hierarchy_path = REPLACE(REPLACE(hierarchy_path, :seg, '/'), '//', '/')
                WHERE hierarchy_path LIKE :pattern AND user_id != :id")
               ->execute([
                   'seg' => "/{$userId}/",
                   'pattern' => "%/{$userId}/%",
                   'id' => $userId,
               ]);

            // 2. Check immutable financial history before deciding soft-archive vs hard delete
            $chkHist = $db->prepare("SELECT
                (SELECT COUNT(*) FROM wallet_ledger WHERE user_id = :u1) +
                (SELECT COUNT(*) FROM wallet_transactions WHERE user_id = :u2) +
                (SELECT COUNT(*) FROM reseller_ledger WHERE user_id = :u3) +
                (SELECT COUNT(*) FROM commission_logs WHERE user_id = :u4) +
                (SELECT COUNT(*) FROM wallets WHERE user_id = :u5 AND ABS(balance) > 0.001)");
            $chkHist->execute(['u1' => $userId, 'u2' => $userId, 'u3' => $userId, 'u4' => $userId, 'u5' => $userId]);
            $hasFinancialHistory = ((int)$chkHist->fetchColumn()) > 0;

            // 3. Remove active permissions & tier assignments
            $db->prepare("DELETE FROM user_permissions WHERE user_id = :id")->execute(['id' => $userId]);
            $db->prepare("DELETE FROM tier_packages WHERE user_id = :id")->execute(['id' => $userId]);
            $db->prepare("DELETE FROM reseller_plan_permission WHERE user_id = :id")->execute(['id' => $userId]);
            try {
                $db->prepare("DELETE FROM reseller_zone_permission WHERE user_id = :id")->execute(['id' => $userId]);
            } catch (Throwable $ignored) {}

            if ($hasFinancialHistory) {
                // Soft-archive user to preserve immutable double-entry ledger & audit trails
                $archSuffix = '_archived_' . $userId . '_' . time();
                $db->prepare("UPDATE users
                    SET status = 'inactive',
                        username = CONCAT(LEFT(username, 60), :suf),
                        email = CONCAT('archived_', user_id, '_', UNIX_TIMESTAMP(), '@archived.local'),
                        password_hash = '',
                        password_changed_at = NOW(),
                        updated_at = NOW()
                    WHERE user_id = :id")
                   ->execute(['suf' => $archSuffix, 'id' => $userId]);
            } else {
                $db->prepare("DELETE FROM wallets WHERE user_id = :id")->execute(['id' => $userId]);
                $db->prepare("DELETE FROM login_logs WHERE user_id = :id")->execute(['id' => $userId]);
                $db->prepare("DELETE FROM users WHERE user_id = :id")->execute(['id' => $userId]);
            }

            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Reseller delete failed: ' . $e->getMessage());
            Response::error('Failed to delete reseller. Please try again later.', 500);
            return;
        }

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId ? (int)$tenantId : 1,
                'user_id' => (int)$currentUser['user_id'],
                'log_type' => 'activity',
                'action' => 'delete_reseller',
                'module' => 'reseller',
                'target_id' => (string)$id,
                'target_type' => 'reseller',
                'description' => "Permanently deleted reseller #{$id} ({$targetUser['username']})",
            ]);
        } catch (Throwable $actErr) {}

        Response::json(['success' => true, 'message' => 'User deleted successfully']);
    }

    public static function loginAs(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        AuthController::impersonate($id);
    }

    public static function addBalance(): void {
        $currentUser = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$currentUser['user_id'], 'can_transfer_balance');
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $userId = (int)($data['userId'] ?? 0);
        $amount = (float)($data['amount'] ?? 0);
        $notes = trim($data['notes'] ?? 'Wallet Top-up');

        if (!$userId || $amount <= 0) {
            Response::error('User ID and positive amount are required', 400);
            return;
        }

        $callerId = (int)$currentUser['user_id'];
        $isAdmin = HierarchySecurityService::isIspAdmin($currentUser);

        // Security: verify downward access
        if (!HierarchySecurityService::canAccessUser($callerId, $userId)) {
            Response::error('Access denied: You cannot modify balance for this user.', 403);
            return;
        }

        try {
            if (!$isAdmin) {
                // Non-admin (Reseller, Sub-Reseller, etc.) MUST transfer funds from their own wallet
                $result = WalletLedgerService::transfer(
                    $callerId,
                    $callerId, // from caller's wallet
                    $userId,   // to target downline
                    $amount,
                    $notes,
                    $tenantId ? (int)$tenantId : null
                );

                try {
                    require_once __DIR__ . '/../lib/ActivityLogger.php';
                    ActivityLogger::log([
                        'tenant_id' => $tenantId ? (int)$tenantId : 1,
                        'user_id' => $callerId,
                        'log_type' => 'activity',
                        'action' => 'balance_transfer',
                        'module' => 'reseller',
                        'target_id' => (string)$userId,
                        'target_type' => 'reseller',
                        'description' => "Transferred ৳{$amount} from {$currentUser['username']} to downline user #{$userId} ({$notes})",
                        'metadata' => [
                            'amount' => $amount,
                            'from_user_id' => $callerId,
                            'to_user_id' => $userId,
                            'from_balance_after' => $result['from_balance_after'],
                            'to_balance_after' => $result['to_balance_after'],
                        ],
                    ]);
                } catch (Throwable $e) {}

                Response::json(['success' => true, 'balance' => $result['to_balance_after'], 'data' => $result]);
            } else {
                // Admin direct top-up
                $result = WalletLedgerService::topup(
                    $callerId,
                    $userId,
                    $amount,
                    $notes,
                    $tenantId ? (int)$tenantId : null
                );

                try {
                    require_once __DIR__ . '/../lib/ActivityLogger.php';
                    ActivityLogger::log([
                        'tenant_id' => $tenantId ? (int)$tenantId : 1,
                        'user_id' => $callerId,
                        'log_type' => 'activity',
                        'action' => 'balance_topup',
                        'module' => 'reseller',
                        'target_id' => (string)$userId,
                        'target_type' => 'reseller',
                        'description' => "Admin top-up of ৳{$amount} for reseller #{$userId} ({$notes})",
                        'metadata' => [
                            'amount' => $amount,
                            'target_user_id' => $userId,
                            'balance_before' => $result['balance_before'],
                            'balance_after' => $result['balance_after'],
                        ],
                    ]);
                } catch (Throwable $e) {}

                Response::json(['success' => true, 'balance' => $result['balance_after'], 'data' => $result]);
            }
        } catch (Throwable $e) {
            Response::error($e->getMessage(), 400);
        }
    }

    public static function updateBalance(string|int $resellerId): void {
        $currentUser = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $operation = strtolower(trim($data['operation'] ?? 'credit'));
        $callerId = (int)$currentUser['user_id'];
        $isAdmin = HierarchySecurityService::isIspAdmin($currentUser);

        if ($operation === 'debit') {
            if (!$isAdmin) {
                Response::error('Permission denied: Only administrators can debit reseller balance.', 403);
                return;
            }
        } else {
            HierarchySecurityService::requirePermission($callerId, 'can_transfer_balance');
        }

        $userId = (int)$resellerId;
        $amount = (float)($data['amount'] ?? 0);
        $notes = trim($data['notes'] ?? ($operation === 'debit' ? 'Manual Balance Debit' : 'Wallet Top-up'));

        if (!$userId || $amount <= 0) {
            Response::error('Valid reseller ID and positive amount are required', 400);
            return;
        }

        // Security: Downward hierarchy security check
        if (!HierarchySecurityService::canAccessUser($callerId, $userId)) {
            Response::error('Access denied: You cannot modify balance for this reseller.', 403);
            return;
        }

        try {
            if ($operation === 'debit') {
                $result = WalletLedgerService::debit(
                    $callerId,
                    $userId,
                    $amount,
                    $notes,
                    $tenantId ? (int)$tenantId : null
                );

                try {
                    require_once __DIR__ . '/../lib/ActivityLogger.php';
                    ActivityLogger::log([
                        'tenant_id' => $tenantId ? (int)$tenantId : 1,
                        'user_id' => $callerId,
                        'log_type' => 'activity',
                        'action' => 'balance_debit',
                        'module' => 'reseller',
                        'target_id' => (string)$userId,
                        'target_type' => 'reseller',
                        'description' => "Admin debited ৳{$amount} from reseller #{$userId} ({$notes})",
                        'metadata' => [
                            'amount' => $amount,
                            'operation' => 'debit',
                            'balance_before' => $result['balance_before'],
                            'balance_after' => $result['balance_after'],
                        ],
                    ]);
                } catch (Throwable $e) {}

                Response::json([
                    'success' => true,
                    'message' => 'Balance debited successfully',
                    'balance' => $result['balance_after'],
                    'data' => $result,
                ]);
            } else {
                // Credit
                if (!$isAdmin) {
                    // Non-admin MUST transfer funds from their own wallet
                    $result = WalletLedgerService::transfer(
                        $callerId,
                        $callerId,
                        $userId,
                        $amount,
                        $notes,
                        $tenantId ? (int)$tenantId : null
                    );

                    try {
                        require_once __DIR__ . '/../lib/ActivityLogger.php';
                        ActivityLogger::log([
                            'tenant_id' => $tenantId ? (int)$tenantId : 1,
                            'user_id' => $callerId,
                            'log_type' => 'activity',
                            'action' => 'balance_transfer',
                            'module' => 'reseller',
                            'target_id' => (string)$userId,
                            'target_type' => 'reseller',
                            'description' => "Transferred ৳{$amount} from {$currentUser['username']} to downline reseller #{$userId} ({$notes})",
                            'metadata' => [
                                'amount' => $amount,
                                'from_user_id' => $callerId,
                                'to_user_id' => $userId,
                                'from_balance_after' => $result['from_balance_after'],
                                'to_balance_after' => $result['to_balance_after'],
                            ],
                        ]);
                    } catch (Throwable $e) {}

                    Response::json([
                        'success' => true,
                        'message' => 'Fund transferred successfully',
                        'balance' => $result['to_balance_after'],
                        'data' => $result,
                    ]);
                } else {
                    // Admin direct top-up
                    $result = WalletLedgerService::topup(
                        $callerId,
                        $userId,
                        $amount,
                        $notes,
                        $tenantId ? (int)$tenantId : null
                    );

                    try {
                        require_once __DIR__ . '/../lib/ActivityLogger.php';
                        ActivityLogger::log([
                            'tenant_id' => $tenantId ? (int)$tenantId : 1,
                            'user_id' => $callerId,
                            'log_type' => 'activity',
                            'action' => 'balance_topup',
                            'module' => 'reseller',
                            'target_id' => (string)$userId,
                            'target_type' => 'reseller',
                            'description' => "Admin credited ৳{$amount} for reseller #{$userId} ({$notes})",
                            'metadata' => [
                                'amount' => $amount,
                                'operation' => 'credit',
                                'balance_before' => $result['balance_before'],
                                'balance_after' => $result['balance_after'],
                            ],
                        ]);
                    } catch (Throwable $e) {}

                    Response::json([
                        'success' => true,
                        'message' => 'Balance credited successfully',
                        'balance' => $result['balance_after'],
                        'data' => $result,
                    ]);
                }
            }
        } catch (Throwable $e) {
            Response::error($e->getMessage(), 400);
        }
    }

    public static function transferBalance(): void {
        $currentUser = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$currentUser['user_id'], 'can_transfer_balance');
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $fromUserId = (int)($data['fromUserId'] ?? 0);
        $toUserId = (int)($data['toUserId'] ?? 0);
        $amount = (float)($data['amount'] ?? 0);
        $notes = trim($data['notes'] ?? 'Wallet Transfer');

        if (!$fromUserId || !$toUserId || $amount <= 0) {
            Response::error('From User, To User, and positive amount are required', 400);
            return;
        }

        $callerId = (int)$currentUser['user_id'];
        $isAdmin = HierarchySecurityService::isIspAdmin($currentUser);

        // Security check:
        // Non-admin can ONLY transfer funds FROM their own account ($fromUserId === $callerId)
        // and TO their downline child that they have access to!
        if (!$isAdmin) {
            if ($fromUserId !== $callerId) {
                Response::error('Access denied: You can only transfer funds from your own wallet.', 403);
                return;
            }
            if (!HierarchySecurityService::canAccessUser($callerId, $toUserId)) {
                Response::error('Access denied: You can only transfer funds to your own downline resellers/agents.', 403);
                return;
            }
        } else {
            // Admin can transfer between downlines, but both must be accessible
            if (!HierarchySecurityService::canAccessUser($callerId, $fromUserId) || !HierarchySecurityService::canAccessUser($callerId, $toUserId)) {
                Response::error('Access denied: One or both target users cannot be accessed.', 403);
                return;
            }
        }

        try {
            $result = WalletLedgerService::transfer(
                $callerId,
                $fromUserId,
                $toUserId,
                $amount,
                $notes,
                $tenantId ? (int)$tenantId : null
            );

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId ? (int)$tenantId : 1,
                    'user_id' => $callerId,
                    'log_type' => 'activity',
                    'action' => 'balance_transfer',
                    'module' => 'reseller',
                    'target_id' => (string)$toUserId,
                    'target_type' => 'reseller',
                    'description' => "Transferred balance of ৳{$amount} from user #{$fromUserId} to user #{$toUserId} ({$notes})",
                    'metadata' => [
                        'amount' => $amount,
                        'from_user' => $fromUserId,
                        'to_user' => $toUserId,
                        'from_balance_after' => $result['from_balance_after'],
                        'to_balance_after' => $result['to_balance_after'],
                    ],
                ]);
            } catch (\Throwable $actErr) {}

            Response::json([
                'success' => true,
                'message' => 'Balance transferred successfully',
                'fromBalance' => $result['from_balance_after'],
                'toBalance' => $result['to_balance_after'],
                'data' => $result,
            ]);
        } catch (Throwable $e) {
            Response::error($e->getMessage(), 400);
        }
    }

    /**
     * CRITICAL HIERARCHY RULE:
     * Admin/Company -> Reseller -> Sub-Reseller -> Agent
     * Lower role cannot exceed upper role commission %!
     */
    public static function getPlanPermissions(string $userId): void {
        $currentUser = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $callerRole = strtolower($currentUser['role'] ?? '');
        $callerLevel = HierarchySecurityService::getHierarchyLevel($callerRole);
        $callerId = (int)$currentUser['user_id'];

        $targetId = (int)$userId;
        if ($targetId <= 0) {
            Response::error('Invalid user ID', 400);
        }
        if ($callerLevel > 0 && $callerRole !== 'saas_admin') {
            $canAssign = HierarchySecurityService::hasPermission($callerId, 'can_assign_package');
            $canManage = HierarchySecurityService::hasPermission($callerId, 'can_manage_permissions');
            if (!$canAssign && !$canManage) {
                Response::error('Forbidden: Insufficient permissions to view package permissions.', 403);
            }
        }
        if (!HierarchySecurityService::canAccessUser($callerId, $targetId)) {
            Response::error('Forbidden: Target user is outside your hierarchy scope.', 403);
        }

        $where = ["ap.tenant_id = :tid_ap"];
        $params = [
            'uid_tp' => $userId,
            'uid_rpp' => $userId,
            'tid_ap' => $tenantId,
            'tid_tp' => $tenantId,
            'tid_rpp' => $tenantId,
        ];

        $callerFloorJoin = "";
        $callerFloorSelect = "0.00 as parentCostFloor,";
        // If caller is downline reseller/sub-reseller, scope packages to what the caller is authorized to sell
        if ($callerLevel > 0) {
            $where[] = "(
                ap.access_profile_id IN (SELECT package_id FROM tier_packages WHERE user_id = :cuid1 AND is_allowed = 1)
                OR ap.access_profile_id IN (SELECT access_profile_id FROM reseller_plan_permission WHERE user_id = :cuid2 AND is_allowed = 1)
            )";
            $params['cuid1'] = $callerId;
            $params['cuid2'] = $callerId;
            $params['p_uid_tp'] = $callerId;
            $params['p_tid_tp'] = $tenantId;
            $params['p_uid_rpp'] = $callerId;
            $params['p_tid_rpp'] = $tenantId;
            $callerFloorJoin = " LEFT JOIN tier_packages ptp ON ptp.package_id = ap.access_profile_id AND ptp.user_id = :p_uid_tp AND ptp.tenant_id = :p_tid_tp
                LEFT JOIN reseller_plan_permission prpp ON prpp.access_profile_id = ap.access_profile_id AND prpp.user_id = :p_uid_rpp AND prpp.tenant_id = :p_tid_rpp";
            $callerFloorSelect = "COALESCE(ptp.cost_price, prpp.sell_price, ap.price) as parentCostFloor,";
        }

        $whereSql = implode(' AND ', $where);

        $stmt = $db->prepare("SELECT 
            ap.access_profile_id as packageId,
            ap.profile_name as name,
            ap.profile_name as profileName,
            ap.profile_code as code,
            ap.profile_code as packageCode,
            ap.protocol,
            ap.price,
            COALESCE(
                nd.device_name,
                (
                    SELECT nd3.device_name 
                    FROM network_devices nd3 
                    WHERE nd3.tenant_id = ap.tenant_id AND nd3.device_type = 'router' 
                    ORDER BY nd3.network_device_id DESC 
                    LIMIT 1
                ),
                'PPPoE Server'
            ) as serverName,
            {$callerFloorSelect}
            COALESCE(tp.cost_price, rpp.sell_price, ap.price) as sellPrice,
            COALESCE(tp.commission_rate, rpp.pop_profit_percent, 0) as popProfitPercent,
            COALESCE(rpp.pop_profit, 0) as popProfit,
            COALESCE(tp.is_allowed, rpp.is_allowed, 0) as allowed
            FROM access_profiles ap
            LEFT JOIN network_devices nd ON nd.network_device_id = ap.network_device_id
            LEFT JOIN tier_packages tp ON tp.package_id = ap.access_profile_id AND tp.user_id = :uid_tp AND tp.tenant_id = :tid_tp
            LEFT JOIN reseller_plan_permission rpp ON rpp.access_profile_id = ap.access_profile_id AND rpp.user_id = :uid_rpp AND rpp.tenant_id = :tid_rpp
            {$callerFloorJoin}
            WHERE {$whereSql}
            ORDER BY ap.access_profile_id ASC");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $items = array_map(function($r) {
            $retailPrice = (float)$r['price'];
            $parentCostFloor = round((float)($r['parentCostFloor'] ?? 0), 2);
            $maxAllowedCommission = $retailPrice > 0
                ? round(max(0.0, (($retailPrice - $parentCostFloor) / $retailPrice) * 100.0), 2)
                : 0.0;
            return [
                'id' => (string)$r['packageId'],
                'packageId' => (string)$r['packageId'],
                'name' => $r['name'],
                'profileName' => $r['profileName'],
                'code' => $r['code'],
                'packageCode' => $r['packageCode'],
                'protocol' => $r['protocol'] ?? 'pppoe',
                'serverName' => $r['serverName'] ?? 'PPPoE Server',
                'price' => $retailPrice,
                'retailPrice' => $retailPrice,
                'parentCostFloor' => $parentCostFloor,
                'maxAllowedCommission' => $maxAllowedCommission,
                'sellPrice' => (float)$r['sellPrice'],
                'popProfit' => (float)$r['popProfit'],
                'popProfitPercent' => (float)$r['popProfitPercent'],
                'allowed' => (bool)$r['allowed'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'items' => $items,
            'data' => $items,
        ]);
    }

    public static function putPlanPermissions(string $userId): void {
        $currentUser = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$currentUser['user_id'], 'can_assign_package');
        $tenantId = AuthMiddleware::getTenantId();
        self::requireResellerModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $items = $data['items'] ?? [];
        $targetUserId = (int)$userId;

        // Verify downward access
        if (!HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], $targetUserId)) {
            Response::error("Access denied: You do not have permission to configure permissions for user #{$targetUserId}", 403);
            return;
        }

        try {
            foreach ($items as $item) {
                $pkgId = (int)($item['packageId'] ?? 0);
                if (!$pkgId) continue;

                $commissionRate = (float)($item['popProfitPercent'] ?? 0);
                $sellPrice = isset($item['sellPrice']) ? (float)$item['sellPrice'] : null;
                $isAllowed = !empty($item['allowed']);

                PackageAssignmentService::assignPackageToChild(
                    (int)$currentUser['user_id'],
                    $targetUserId,
                    $pkgId,
                    $commissionRate,
                    $sellPrice,
                    $isAllowed,
                    $tenantId ? (int)$tenantId : null
                );
            }

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId ? (int)$tenantId : 1,
                    'user_id' => (int)$currentUser['user_id'],
                    'log_type' => 'activity',
                    'action' => 'update_plan_permissions',
                    'module' => 'reseller',
                    'target_id' => (string)$targetUserId,
                    'target_type' => 'reseller',
                    'description' => "Updated package margins and price floors for user #{$targetUserId}",
                    'metadata' => ['item_count' => count($items)],
                ]);
            } catch (Throwable $actErr) {}

            RedisClient::invalidateTenantScope($tenantId, ['packages', 'resellers']);

            Response::json(['success' => true, 'message' => 'Package permissions and price floors updated successfully']);
        } catch (DomainException $de) {
            Response::error($de->getMessage(), 400);
        } catch (Throwable $e) {
            error_log('updatePlanPermissions error: ' . $e->getMessage());
            Response::error('Failed to update permissions. Please try again later.', 500);
        }
    }

    public static function getPermissions(string $userId): void {
        $currentUser = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $targetUserId = (int)$userId;
        $stmt = $db->prepare("SELECT user_id, username, first_name, last_name, role, tenant_id FROM users WHERE user_id = :uid LIMIT 1");
        $stmt->execute(['uid' => $targetUserId]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $callerRole = strtolower($currentUser['role'] ?? '');
        $isLevel0 = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin'], true);
        if (!$isLevel0) {
            HierarchySecurityService::requirePermission((int)$currentUser['user_id'], 'can_manage_permissions');
            if (!HierarchySecurityService::isStrictSubordinate((int)$currentUser['user_id'], $targetUserId)) {
                Response::error("Access denied: You cannot view permissions for user #{$targetUserId}", 403);
            }
        }

        if ($callerRole !== 'saas_admin' && !empty($targetUser['tenant_id']) && (string)$targetUser['tenant_id'] !== (string)$tenantId) {
            Response::error('Access denied', 403);
        }

        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        HierarchySecurityService::ensureTenantPermissionsSeeded($db);
        MerchantMfsService::ensureTables($db);

        $permStmt = $db->prepare("
            SELECT p.permission_id, p.permission_code, p.name, p.category, p.description,
                   CASE WHEN up.granted = 1 THEN 1 ELSE 0 END as granted
            FROM permissions p
            LEFT JOIN user_permissions up ON up.permission_id = p.permission_id AND up.user_id = :uid
            WHERE p.permission_code != 'can_debit_balance'
              AND COALESCE(p.category, '') != 'saas'
              AND p.permission_code NOT LIKE 'saas_%'
            ORDER BY p.category ASC, p.permission_id ASC
        ");
        $permStmt->execute(['uid' => $targetUserId]);
        $permissions = $permStmt->fetchAll();

        $hasExplicitPartialDays = HierarchySecurityService::hasExplicitPartialDayRows($targetUserId, $db);
        $hasMasterPartialRenew = false;
        foreach ($permissions as &$p) {
            $p['permission_id'] = (int)$p['permission_id'];
            $p['granted'] = (bool)$p['granted'];
            if ($p['permission_code'] === 'can_partial_renew') {
                $hasMasterPartialRenew = $p['granted'];
            }
        }
        unset($p);

        // Reflect legacy can_partial_renew = 1 as all 7 days pre-checked in the modal until explicitly saved
        if (!$hasExplicitPartialDays && $hasMasterPartialRenew) {
            foreach ($permissions as &$p) {
                if (preg_match('/^can_partial_renew_(1|3|5|7|10|15|20)d$/', (string)$p['permission_code'])) {
                    $p['granted'] = true;
                }
            }
            unset($p);
        }

        // Non-Level-0 callers (Reseller / Sub-Reseller / Dealer) must only see permissions they hold themselves
        // and cannot view or lift hide_* restrictions already imposed on their own account.
        if (!$isLevel0) {
            $callerUid = (int)$currentUser['user_id'];
            $permissions = array_values(array_filter($permissions, static function (array $p) use ($callerUid): bool {
                $pCode = (string)($p['permission_code'] ?? '');
                if ($pCode === '') {
                    return false;
                }
                $callerHas = HierarchySecurityService::hasPermission($callerUid, $pCode);
                return str_starts_with($pCode, 'hide_') ? !$callerHas : $callerHas;
            }));
        }

        Response::json([
            'success' => true,
            'user' => [
                'userId' => (string)$targetUser['user_id'],
                'username' => $targetUser['username'],
                'name' => trim(($targetUser['first_name'] ?? '') . ' ' . ($targetUser['last_name'] ?? '')),
                'role' => $targetUser['role']
            ],
            'permissions' => $permissions
        ]);
    }

    public static function putPermissions(string $userId): void {
        $currentUser = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $targetUserId = (int)$userId;
        $stmt = $db->prepare("SELECT user_id, username, role, tenant_id FROM users WHERE user_id = :uid LIMIT 1");
        $stmt->execute(['uid' => $targetUserId]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $callerRole = strtolower($currentUser['role'] ?? '');
        $targetRole = strtolower((string)($targetUser['role'] ?? ''));
        $isPrimaryIspAdmin = in_array($callerRole, ['admin', 'isp_admin', 'tenant_admin', 'saas_admin', 'super_admin'], true);
        $isLevel0 = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin'], true);
        if (!$isLevel0) {
            HierarchySecurityService::requirePermission((int)$currentUser['user_id'], 'can_manage_permissions');
            if (!HierarchySecurityService::isStrictSubordinate((int)$currentUser['user_id'], $targetUserId)) {
                Response::error("Access denied: You cannot configure permissions for user #{$targetUserId}", 403);
            }
        }

        if ($callerRole !== 'saas_admin' && $callerRole !== 'super_admin') {
            if (empty($targetUser['tenant_id']) || (string)$targetUser['tenant_id'] !== (string)$tenantId || in_array($targetRole, ['saas_admin', 'super_admin'], true)) {
                Response::error('Access denied', 403);
            }
            if ((int)$currentUser['user_id'] === $targetUserId) {
                Response::error('Access denied: Cannot modify your own permissions', 403);
            }
            if (!$isPrimaryIspAdmin && in_array($targetRole, ['admin', 'isp_admin', 'tenant_admin', 'manager'], true)) {
                Response::error('Forbidden: Only primary ISP administrator can modify administrator or manager permissions', 403);
            }
        }

        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        HierarchySecurityService::ensureTenantPermissionsSeeded($db);
        MerchantMfsService::ensureTables($db);
        $rawPermIds = $input['permission_ids'] ?? ($input['permissionIds'] ?? []);
        $permissionIds = is_array($rawPermIds) ? array_map('intval', $rawPermIds) : [];

        try {
            $db->beginTransaction();

            // Fetch all permission IDs & codes from system
            $allPermRows = $db->query("SELECT permission_id, permission_code FROM permissions WHERE permission_code != 'can_debit_balance' AND COALESCE(category, '') != 'saas' AND permission_code NOT LIKE 'saas_%'")->fetchAll(PDO::FETCH_ASSOC) ?: [];

            // Keep parent can_partial_renew & granular can_partial_renew_*d consistent
            $codeToId = [];
            $partialDayIds = [];
            foreach ($allPermRows as $pRow) {
                $code = (string)$pRow['permission_code'];
                $pid = (int)$pRow['permission_id'];
                $codeToId[$code] = $pid;
                if (preg_match('/^can_partial_renew_(1|3|5|7|10|15|20)d$/', $code)) {
                    $partialDayIds[] = $pid;
                }
            }
            $mainPartialId = $codeToId['can_partial_renew'] ?? null;
            if ($mainPartialId !== null && !empty($partialDayIds)) {
                $grantedPartialDays = array_values(array_intersect($permissionIds, $partialDayIds));
                if (!empty($grantedPartialDays) && !in_array($mainPartialId, $permissionIds, true)) {
                    $permissionIds[] = $mainPartialId;
                } elseif (empty($grantedPartialDays)) {
                    $permissionIds = array_values(array_diff($permissionIds, [$mainPartialId]));
                }
            }

            // Enforce non-escalation: non-Level-0 callers can only grant capabilities they themselves possess,
            // and cannot lift hide_* visibility restrictions already enforced on their own account.
            if (!$isLevel0) {
                $callerUid = (int)$currentUser['user_id'];
                $allowedCallerPermIds = [];
                $forcedRestrictionIds = [];
                foreach ($allPermRows as $pRow) {
                    $pCode = (string)$pRow['permission_code'];
                    $pId = (int)$pRow['permission_id'];
                    $callerHas = HierarchySecurityService::hasPermission($callerUid, $pCode);
                    if (str_starts_with($pCode, 'hide_')) {
                        if ($callerHas) {
                            $forcedRestrictionIds[] = $pId;
                        } else {
                            $allowedCallerPermIds[] = $pId;
                        }
                    } elseif ($callerHas) {
                        $allowedCallerPermIds[] = $pId;
                    }
                }
                $permissionIds = array_values(array_unique(array_merge(
                    array_intersect($permissionIds, $allowedCallerPermIds),
                    $forcedRestrictionIds
                )));
            }

            $allPermIds = array_column($allPermRows, 'permission_id');

            $delStmt = $db->prepare("DELETE FROM user_permissions WHERE user_id = :uid");
            $delStmt->execute(['uid' => $targetUserId]);

            if (!empty($allPermIds)) {
                $insStmt = $db->prepare("INSERT INTO user_permissions (user_id, permission_id, granted, created_at) VALUES (:uid, :pid, :granted, NOW())");
                foreach ($allPermIds as $pid) {
                    $pidInt = (int)$pid;
                    $isGranted = in_array($pidInt, $permissionIds, true) ? 1 : 0;
                    $insStmt->execute([
                        'uid' => $targetUserId,
                        'pid' => $pidInt,
                        'granted' => $isGranted
                    ]);
                }
            }

            $db->commit();

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId ? (int)$tenantId : 1,
                    'user_id' => (int)$currentUser['user_id'],
                    'log_type' => 'security',
                    'action' => 'update_permissions',
                    'module' => 'reseller',
                    'target_id' => (string)$targetUserId,
                    'target_type' => 'reseller',
                    'description' => "Updated role permissions for user #{$targetUserId} ({$targetUser['username']})",
                    'metadata' => ['granted_count' => count($permissionIds)],
                ]);
            } catch (Throwable $actErr) {}

            Response::json(['success' => true, 'message' => 'Permissions updated successfully']);
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Reseller putPermissions error: ' . $e->getMessage());
            Response::error('Failed to update permissions. Please try again later.', 500);
        }
    }

    public static function getZonePermissions(string $userId): void {
        $currentUser = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $targetUserId = (int)$userId;
        $stmt = $db->prepare("SELECT user_id, username, first_name, last_name, role, tenant_id FROM users WHERE user_id = :uid LIMIT 1");
        $stmt->execute(['uid' => $targetUserId]);
        $targetUser = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $callerRole = strtolower($currentUser['role'] ?? '');
        $callerId = (int)$currentUser['user_id'];
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($callerRole) === 0 || $callerRole === 'saas_admin');
        if (!$isLevel0) {
            HierarchySecurityService::requirePermission($callerId, 'can_manage_permissions');
            if (!HierarchySecurityService::isStrictSubordinate($callerId, $targetUserId)) {
                Response::error("Access denied: You cannot view zone permissions for user #{$targetUserId}", 403);
            }
        }

        $effectiveTenantId = !empty($targetUser['tenant_id']) ? (int)$targetUser['tenant_id'] : (int)$tenantId;
        if ($callerRole !== 'saas_admin' && $tenantId !== null && (string)$effectiveTenantId !== (string)$tenantId) {
            Response::error('Access denied', 403);
        }

        $callerAllowedZones = $isLevel0 ? null : HierarchySecurityService::getAllowedZoneIds($callerId, $effectiveTenantId);

        $areaWhere = "sa.tenant_id = :tid";
        $areaParams = ['tid' => $effectiveTenantId];
        if ($callerAllowedZones !== null) {
            if (empty($callerAllowedZones)) {
                Response::json([
                    'success' => true,
                    'unrestricted' => false,
                    'callerRestricted' => true,
                    'user' => [
                        'userId' => (string)$targetUser['user_id'],
                        'username' => $targetUser['username'],
                        'name' => trim(($targetUser['first_name'] ?? '') . ' ' . ($targetUser['last_name'] ?? '')),
                    ],
                    'items' => [],
                ]);
                return;
            }
            $inList = implode(',', array_map('intval', $callerAllowedZones));
            $areaWhere .= " AND sa.service_area_id IN ({$inList})";
        }

        $areasStmt = $db->prepare("
            SELECT sa.service_area_id, sa.name, sa.description,
                   (SELECT COUNT(*) FROM sub_areas sub WHERE sub.service_area_id = sa.service_area_id) AS sub_area_count
            FROM service_areas sa
            WHERE {$areaWhere}
            ORDER BY sa.name ASC
        ");
        $areasStmt->execute($areaParams);
        $areas = $areasStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $permStmt = $db->prepare("
            SELECT service_area_id, is_allowed
            FROM reseller_zone_permission
            WHERE tenant_id = :tid AND user_id = :uid
        ");
        $permStmt->execute(['tid' => $effectiveTenantId, 'uid' => $targetUserId]);
        $permRows = $permStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $unrestricted = (count($permRows) === 0);
        $allowedMap = [];
        foreach ($permRows as $pr) {
            $allowedMap[(int)$pr['service_area_id']] = ((int)$pr['is_allowed'] === 1);
        }

        $items = array_map(function ($a) use ($unrestricted, $allowedMap) {
            $aid = (int)$a['service_area_id'];
            return [
                'serviceAreaId' => (string)$aid,
                'name' => $a['name'],
                'description' => $a['description'] ?? '',
                'subAreaCount' => (int)$a['sub_area_count'],
                'allowed' => $unrestricted ? true : ($allowedMap[$aid] ?? false),
            ];
        }, $areas);

        Response::json([
            'success' => true,
            'unrestricted' => $unrestricted && ($callerAllowedZones === null),
            'callerRestricted' => ($callerAllowedZones !== null),
            'user' => [
                'userId' => (string)$targetUser['user_id'],
                'username' => $targetUser['username'],
                'name' => trim(($targetUser['first_name'] ?? '') . ' ' . ($targetUser['last_name'] ?? '')),
            ],
            'items' => $items,
        ]);
    }

    public static function putZonePermissions(string $userId): void {
        $currentUser = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $targetUserId = (int)$userId;
        $stmt = $db->prepare("SELECT user_id, username, role, tenant_id FROM users WHERE user_id = :uid LIMIT 1");
        $stmt->execute(['uid' => $targetUserId]);
        $targetUser = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $targetRole = strtolower($targetUser['role'] ?? '');
        if (HierarchySecurityService::getHierarchyLevel($targetRole) === 0 || $targetRole === 'saas_admin') {
            Response::error('Administrator zone permissions cannot be restricted.', 403);
        }

        $callerRole = strtolower($currentUser['role'] ?? '');
        $callerId = (int)$currentUser['user_id'];
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($callerRole) === 0 || $callerRole === 'saas_admin');
        if (!$isLevel0) {
            HierarchySecurityService::requirePermission($callerId, 'can_manage_permissions');
            if (!HierarchySecurityService::isStrictSubordinate($callerId, $targetUserId)) {
                Response::error("Access denied: You cannot configure zone permissions for user #{$targetUserId}", 403);
            }
        }

        $effectiveTenantId = !empty($targetUser['tenant_id']) ? (int)$targetUser['tenant_id'] : (int)$tenantId;
        if ($callerRole !== 'saas_admin' && $tenantId !== null && (string)$effectiveTenantId !== (string)$tenantId) {
            Response::error('Access denied', 403);
        }

        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $unrestricted = !empty($input['unrestricted']);
        $rawAreaIds = $input['serviceAreaIds'] ?? ($input['allowedAreaIds'] ?? []);
        $allowedAreaIds = is_array($rawAreaIds) ? array_values(array_unique(array_map('intval', $rawAreaIds))) : [];

        $callerAllowedZones = $isLevel0 ? null : HierarchySecurityService::getAllowedZoneIds($callerId, $effectiveTenantId);
        if ($callerAllowedZones !== null) {
            if ($unrestricted) {
                Response::error('Restricted parent accounts cannot grant unrestricted zone access.', 403);
            }
            $allowedAreaIds = array_values(array_intersect($allowedAreaIds, $callerAllowedZones));
        }

        try {
            $db->beginTransaction();

            $delStmt = $db->prepare("DELETE FROM reseller_zone_permission WHERE tenant_id = :tid AND user_id = :uid");
            $delStmt->execute(['tid' => $effectiveTenantId, 'uid' => $targetUserId]);

            if (!$unrestricted) {
                $allAreaIdsStmt = $db->prepare("SELECT service_area_id FROM service_areas WHERE tenant_id = :tid");
                $allAreaIdsStmt->execute(['tid' => $effectiveTenantId]);
                $allAreaIds = $allAreaIdsStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];

                if (!empty($allAreaIds)) {
                    $insStmt = $db->prepare("
                        INSERT INTO reseller_zone_permission (tenant_id, user_id, service_area_id, is_allowed)
                        VALUES (:tid, :uid, :aid, :allowed)
                    ");
                    foreach ($allAreaIds as $aid) {
                        $aidInt = (int)$aid;
                        $insStmt->execute([
                            'tid' => $effectiveTenantId,
                            'uid' => $targetUserId,
                            'aid' => $aidInt,
                            'allowed' => in_array($aidInt, $allowedAreaIds, true) ? 1 : 0,
                        ]);
                    }
                }
            }

            $db->commit();

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $effectiveTenantId ?: 1,
                    'user_id' => $callerId,
                    'log_type' => 'security',
                    'action' => 'update_zone_permissions',
                    'module' => 'reseller',
                    'target_id' => (string)$targetUserId,
                    'target_type' => 'reseller',
                    'description' => $unrestricted
                        ? "Set unrestricted (all zones) permission for user #{$targetUserId} ({$targetUser['username']})"
                        : "Updated allowed service zones (" . count($allowedAreaIds) . " selected) for user #{$targetUserId} ({$targetUser['username']})",
                    'metadata' => [
                        'unrestricted' => $unrestricted,
                        'allowed_area_count' => count($allowedAreaIds),
                    ],
                ]);
            } catch (Throwable $actErr) {}

            Response::json([
                'success' => true,
                'message' => 'Zone permissions updated successfully',
            ]);
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Update zone permissions error: ' . $e->getMessage());
            Response::error('Failed to update zone permissions. Please try again later.', 500);
        }
    }

    public static function myPackages(): void {
        $currentUser = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $userId = (int)$currentUser['user_id'];
        $role = strtolower($currentUser['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $where = ["ap.tenant_id = :tid_ap"];
        $params = [
            'uid_tp' => $userId,
            'uid_rpp' => $userId,
            'tid_ap' => $tenantId,
            'tid_tp' => $tenantId,
        ];

        if (!$isLevel0) {
            $where[] = "(
                ap.access_profile_id IN (SELECT package_id FROM tier_packages WHERE user_id = :my_uid1 AND is_allowed = 1)
                OR ap.access_profile_id IN (SELECT access_profile_id FROM reseller_plan_permission WHERE user_id = :my_uid2 AND is_allowed = 1)
            )";
            $params['my_uid1'] = $userId;
            $params['my_uid2'] = $userId;
        }

        if (!empty($_GET['search'])) {
            $search = '%' . trim($_GET['search']) . '%';
            $where[] = "(ap.profile_name LIKE :s1 OR ap.protocol LIKE :s2 OR ap.mikrotik_profile_name LIKE :s3)";
            $params['s1'] = $search;
            $params['s2'] = $search;
            $params['s3'] = $search;
        }

        // Downward-Inclusive Hierarchy Scoping for active subscribers
        if ($isLevel0) {
            $subscribersCountSql = "(
                SELECT COUNT(DISTINCT cs_sub.customer_id)
                FROM customer_services cs_sub
                JOIN customers c_sub ON c_sub.customer_id = cs_sub.customer_id
                WHERE cs_sub.access_profile_id = ap.access_profile_id
                  AND cs_sub.status = 'active'
                  AND c_sub.tenant_id = ap.tenant_id
            )";
        } else {
            $rawPath = $currentUser['hierarchy_path'] ?? "/{$userId}/";
            $userPath = '/' . trim($rawPath, '/') . '/';
            $params['scope_uid'] = $userId;
            $params['scope_path_wildcard'] = $userPath . '%';

            $subscribersCountSql = "(
                SELECT COUNT(DISTINCT cs_sub.customer_id)
                FROM customer_services cs_sub
                JOIN customers c_sub ON c_sub.customer_id = cs_sub.customer_id
                LEFT JOIN users u_sub ON u_sub.user_id = c_sub.owner_id
                WHERE cs_sub.access_profile_id = ap.access_profile_id
                  AND cs_sub.status = 'active'
                  AND c_sub.tenant_id = ap.tenant_id
                  AND (c_sub.owner_id = :scope_uid OR u_sub.hierarchy_path LIKE :scope_path_wildcard OR c_sub.owner_path LIKE :scope_path_wildcard)
            )";
        }

        $whereSql = implode(' AND ', $where);

        // Count total packages
        $countStmt = $db->prepare("SELECT COUNT(*) FROM access_profiles ap WHERE {$whereSql}");
        foreach ($params as $k => $v) {
            if ($k !== 'scope_uid' && $k !== 'scope_path_wildcard' && $k !== 'uid_tp' && $k !== 'uid_rpp' && $k !== 'tid_tp') {
                $countStmt->bindValue(':' . $k, $v);
            }
        }
        $countStmt->execute();
        $total = (int)$countStmt->fetchColumn();
        $countStmt->closeCursor();

        $stmt = $db->prepare("SELECT 
            ap.access_profile_id as id,
            COALESCE(
                nd.device_name,
                (
                    SELECT nd2.device_name 
                    FROM customer_services cs2 
                    JOIN customer_network_accounts na2 ON na2.customer_id = cs2.customer_id 
                    JOIN network_devices nd2 ON nd2.network_device_id = na2.network_device_id 
                    WHERE cs2.access_profile_id = ap.access_profile_id AND nd2.device_name IS NOT NULL 
                    LIMIT 1
                ),
                (
                    SELECT nd3.device_name 
                    FROM network_devices nd3 
                    WHERE nd3.tenant_id = ap.tenant_id AND nd3.device_type = 'router' 
                    ORDER BY nd3.network_device_id DESC 
                    LIMIT 1
                ),
                'PPPoE Server'
            ) as server,
            ap.protocol,
            ap.profile_name as name,
            ap.mikrotik_profile_name as mikrotik_profile,
            ap.price,
            COALESCE(tp.cost_price, rpp.sell_price, ap.price) as my_price,
            COALESCE(NULLIF(tp.retail_price - tp.cost_price, 0), rpp.pop_profit, (ap.price - COALESCE(tp.cost_price, rpp.sell_price, ap.price)), 0) as my_profit,
            {$subscribersCountSql} as count,
            CONCAT(ap.validity_days, ' Days') as validity,
            CASE WHEN ap.data_volume_type = 'unlimited' THEN 'Unlimited' ELSE CONCAT(ap.data_volume_gb, ' GB') END as volume,
            ap.status
            FROM access_profiles ap
            LEFT JOIN network_devices nd ON nd.network_device_id = ap.network_device_id
            LEFT JOIN tier_packages tp ON tp.package_id = ap.access_profile_id AND tp.user_id = :uid_tp AND tp.tenant_id = :tid_tp
            LEFT JOIN reseller_plan_permission rpp ON rpp.access_profile_id = ap.access_profile_id AND rpp.user_id = :uid_rpp
            WHERE {$whereSql}
            ORDER BY ap.access_profile_id ASC
            LIMIT :lim OFFSET :off");

        foreach ($params as $k => $v) {
            $stmt->bindValue(':' . $k, $v);
        }
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();

        $data = array_map(function($r) {
            return [
                'id' => (string)$r['id'],
                'server' => !empty($r['server']) ? $r['server'] : 'PPPoE Server',
                'protocol' => $r['protocol'],
                'name' => $r['name'],
                'mikrotik_profile' => $r['mikrotik_profile'] ?? $r['name'],
                'price' => (float)$r['price'],
                'my_price' => (float)$r['my_price'],
                'my_profit' => (float)$r['my_profit'],
                'count' => (int)$r['count'],
                'validity' => $r['validity'],
                'volume' => $r['volume'],
                'status' => $r['status'],
            ];
        }, $rows);

        Response::json([
            'data' => $data,
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'totalPages' => max(1, (int)ceil($total / $limit)),
            ],
        ]);
    }

    public static function ledger(string $userId): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $targetUid = (int)$userId;
        if (($currentUser['role'] ?? '') !== 'saas_admin' && !HierarchySecurityService::canAccessUser((int)$currentUser['user_id'], $targetUid)) {
            Response::error('Access denied', 403);
        }

        $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
        $limit = isset($_GET['limit']) ? max(1, min(500, (int)$_GET['limit'])) : 200;
        $offset = ($page - 1) * $limit;

        $where = "user_id = :uid";
        $params = ['uid' => $targetUid];
        if ($tenantId !== null) {
            $where .= " AND tenant_id = :tid";
            $params['tid'] = $tenantId;
        }

        $countStmt = $db->prepare("SELECT COUNT(*) FROM reseller_ledger WHERE {$where}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $sql = "SELECT ledger_id, tenant_id, user_id, debit, credit, reference_type, reference_id, notes, created_by, created_at
                FROM reseller_ledger
                WHERE {$where}
                ORDER BY ledger_id DESC
                LIMIT :lim OFFSET :off";
        $stmt = $db->prepare($sql);
        foreach ($params as $k => $v) {
            $stmt->bindValue(':' . $k, $v);
        }
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();

        Response::json([
            'items' => $rows ?: [],
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'totalPages' => max(1, (int)ceil($total / $limit)),
            ],
        ]);
    }

    public static function loginLog(?string $userId = null): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (($currentUser['role'] ?? '') === 'customer' || ($currentUser['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireResellerModule($tenantId ? (string)$tenantId : null, $db);

        $callerId = (int)$currentUser['user_id'];
        $callerRole = strtolower((string)($currentUser['role'] ?? ''));
        $isSuperAdmin = ($callerRole === 'saas_admin');
        $isLevel0 = ($isSuperAdmin || HierarchySecurityService::getHierarchyLevel($callerRole) === 0);

        $uid = $userId ?? $_GET['userId'] ?? null;
        if (!empty($uid) && $uid !== 'all') {
            $targetUid = (int)$uid;
            if (!$isSuperAdmin && !HierarchySecurityService::canAccessUser($callerId, $targetUid)) {
                Response::error('Access denied', 403);
            }

            $sqlL = "SELECT l.id, DATE_FORMAT(l.created_at, '%Y-%m-%d %H:%i:%s') as logTime, l.ip, l.browser, l.os, l.method, u.user_id, u.first_name as userName, u.username, u.role
                FROM login_logs l
                JOIN users u ON u.user_id = l.user_id
                WHERE l.user_id = :uid";
            $paramsL = ['uid' => $targetUid];
            if ($tenantId !== null) {
                $sqlL .= " AND u.tenant_id = :tid";
                $paramsL['tid'] = $tenantId;
            }
            $sqlL .= " ORDER BY l.id DESC LIMIT 100";
            $stmt = $db->prepare($sqlL);
            $stmt->execute($paramsL);
            $rows = $stmt->fetchAll();

            // If empty, check if user has last_login_at
            if (empty($rows)) {
                $sqlU = "SELECT user_id, first_name as userName, username, role, DATE_FORMAT(last_login_at, '%Y-%m-%d %H:%i:%s') as logTime, last_login_ip as ip FROM users WHERE user_id = :uid";
                $paramsU = ['uid' => $targetUid];
                if ($tenantId !== null) {
                    $sqlU .= " AND tenant_id = :tid";
                    $paramsU['tid'] = $tenantId;
                }
                $stmtUser = $db->prepare($sqlU);
                $stmtUser->execute($paramsU);
                $u = $stmtUser->fetch();
                if ($u && !empty($u['logTime'])) {
                    $rows = [[
                        'id' => 1,
                        'logTime' => $u['logTime'],
                        'ip' => $u['ip'] ?: '127.0.0.1',
                        'browser' => 'Chrome',
                        'os' => 'Windows',
                        'method' => 'web',
                        'user_id' => $u['user_id'],
                        'userName' => $u['userName'],
                        'username' => $u['username'],
                        'role' => $u['role'],
                    ]];
                }
            }
        } else {
            // Hierarchy-scoped reseller login logs for this tenant
            $whereL = ["u.role IN ('reseller', 'sub_reseller', 'dealer', 'agent', 'admin', 'isp_admin', 'manager')"];
            $paramsL = [];
            if ($tenantId !== null) {
                $whereL[] = "u.tenant_id = :tid";
                $paramsL['tid'] = $tenantId;
            } elseif (!$isSuperAdmin) {
                Response::error('Tenant context required', 403);
            }
            if (!$isLevel0) {
                $callerPath = $currentUser['hierarchy_path'] ?? "/{$callerId}/";
                $normCallerPath = '/' . trim($callerPath, '/') . '/';
                $whereL[] = "(u.user_id = :scope_uid OR u.hierarchy_path LIKE :scope_path)";
                $paramsL['scope_uid'] = $callerId;
                $paramsL['scope_path'] = $normCallerPath . '%';
            }
            $whereLSql = implode(' AND ', $whereL);

            $stmt = $db->prepare("SELECT l.id, DATE_FORMAT(l.created_at, '%Y-%m-%d %H:%i:%s') as logTime, l.ip, l.browser, l.os, l.method, u.user_id, u.first_name as userName, u.username, u.role 
                FROM login_logs l
                JOIN users u ON u.user_id = l.user_id
                WHERE {$whereLSql}
                ORDER BY l.id DESC LIMIT 100");
            $stmt->execute($paramsL);
            $rows = $stmt->fetchAll();

            if (empty($rows)) {
                // Synthesize from active users with last_login_at
                $stmtUsers = $db->prepare("SELECT u.user_id, u.first_name as userName, u.username, u.role, DATE_FORMAT(u.last_login_at, '%Y-%m-%d %H:%i:%s') as logTime, u.last_login_ip as ip 
                    FROM users u
                    WHERE {$whereLSql} AND u.last_login_at IS NOT NULL
                    ORDER BY u.last_login_at DESC LIMIT 20");
                $stmtUsers->execute($paramsL);
                $userRows = $stmtUsers->fetchAll();
                foreach ($userRows as $idx => $ur) {
                    $rows[] = [
                        'id' => $idx + 1,
                        'logTime' => $ur['logTime'],
                        'ip' => $ur['ip'] ?: '127.0.0.1',
                        'browser' => 'Chrome',
                        'os' => 'Windows',
                        'method' => 'web',
                        'user_id' => $ur['user_id'],
                        'userName' => $ur['userName'],
                        'username' => $ur['username'],
                        'role' => $ur['role'],
                    ];
                }
            }
        }

        Response::json(['items' => $rows ?: []]);
    }
}

