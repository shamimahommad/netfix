<?php
/**
 * Mugdho ISP SaaS - SaaS Team & Permission Manager Controller
 * Allows SaaS Owner to invite SaaS Staff and assign/revoke section-wise permissions.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/SaasPermissionService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';

class SaasTeamController {

    private static function formatMember(PDO $db, array $row): array {
        $role = strtolower(trim((string)($row['role'] ?? '')));
        $isOwner = in_array($role, ['saas_admin', 'super_admin'], true);
        $permMap = SaasPermissionService::getUserPermissionMap($db, $row);
        $grantedCodes = [];
        foreach ($permMap as $code => $isOn) {
            if ($isOn) {
                $grantedCodes[] = $code;
            }
        }
        $meta = [];
        if (!empty($row['metadata'])) {
            $decoded = json_decode((string)$row['metadata'], true);
            if (is_array($decoded)) {
                $meta = $decoded;
            }
        }

        return [
            'userId' => (string)$row['user_id'],
            'firstName' => (string)($row['first_name'] ?? ''),
            'lastName' => (string)($row['last_name'] ?? ''),
            'email' => (string)($row['email'] ?? ''),
            'username' => (string)($row['username'] ?? ''),
            'phone' => (string)($row['phone'] ?? ''),
            'role' => $role,
            'isOwner' => $isOwner,
            'jobTitle' => (string)($meta['job_title'] ?? ($isOwner ? 'Platform Owner' : 'SaaS Staff')),
            'status' => (string)($row['status'] ?? 'active'),
            'permissions' => $grantedCodes,
            'lastLoginAt' => $row['last_login_at'] ?? null,
            'createdAt' => $row['created_at'] ?? null,
        ];
    }

    /**
     * GET /saas/team
     */
    public static function index(): void {
        [$caller, $db] = SaasPermissionService::requireOwnerOrTeamManager();
        SaasPermissionService::ensureSchema($db);

        $stmt = $db->query("SELECT user_id, tenant_id, email, username, first_name, last_name, phone, status, role, metadata, last_login_at, created_at
            FROM users
            WHERE tenant_id IS NULL
              AND deleted_at IS NULL
              AND LOWER(role) IN ('saas_admin', 'super_admin', 'saas_staff')
            ORDER BY FIELD(LOWER(role), 'saas_admin', 'super_admin', 'saas_staff'), user_id ASC");
        $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];

        $members = array_map(fn($r) => self::formatMember($db, $r), $rows ?: []);

        $catalog = [];
        foreach (SaasPermissionService::PERMISSIONS as $code => $meta) {
            $catalog[] = [
                'code' => $code,
                'label' => $meta['label'],
                'section' => $meta['section'],
                'description' => $meta['description'],
            ];
        }

        $presets = [];
        foreach (SaasPermissionService::PRESETS as $key => $p) {
            $presets[] = [
                'key' => $key,
                'name' => $p['name'],
                'description' => $p['description'],
                'permissions' => $p['permissions'],
            ];
        }

        Response::json([
            'success' => true,
            'data' => [
                'members' => $members,
                'permissionsCatalog' => $catalog,
                'presets' => $presets,
                'callerIsOwner' => SaasPermissionService::isSaasOwner($caller),
            ],
        ]);
    }

    /**
     * POST /saas/team
     */
    public static function create(): void {
        [$caller, $db] = SaasPermissionService::requireOwnerOrTeamManager();
        SaasPermissionService::ensureSchema($db);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $firstName = trim((string)($data['firstName'] ?? ($data['first_name'] ?? '')));
        $lastName = trim((string)($data['lastName'] ?? ($data['last_name'] ?? '')));
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $phone = trim((string)($data['phone'] ?? ''));
        $password = (string)($data['password'] ?? '');
        $jobTitle = trim((string)($data['jobTitle'] ?? ($data['job_title'] ?? 'SaaS Operations Manager')));
        $requestedPerms = is_array($data['permissions'] ?? null) ? $data['permissions'] : [];

        if ($firstName === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Valid first name and email address are required.', 400);
            return;
        }
        if (strlen($password) < 8) {
            Response::error('Password must be at least 8 characters.', 400);
            return;
        }

        // Prevent privilege escalation by non-owner team managers
        $isOwner = SaasPermissionService::isSaasOwner($caller);
        if (!$isOwner) {
            $callerMap = SaasPermissionService::getUserPermissionMap($db, $caller);
            $requestedPerms = array_values(array_filter($requestedPerms, fn($c) => !empty($callerMap[$c]) && $c !== 'saas_manage_team'));
        }

        $chk = $db->prepare("SELECT user_id FROM users WHERE LOWER(email) = :em LIMIT 1");
        $chk->execute(['em' => $email]);
        if ($chk->fetchColumn()) {
            Response::error('An account with this email already exists.', 409);
            return;
        }

        $username = preg_replace('/[^a-z0-9._-]/', '', explode('@', $email)[0]) ?: ('staff' . random_int(100, 999));
        $chkUn = $db->prepare("SELECT user_id FROM users WHERE username = :un LIMIT 1");
        $chkUn->execute(['un' => $username]);
        if ($chkUn->fetchColumn()) {
            $username .= '_' . random_int(100, 999);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        $metaJson = json_encode(['job_title' => substr($jobTitle, 0, 80)], JSON_UNESCAPED_UNICODE);
        $callerId = (int)$caller['user_id'];

        $db->beginTransaction();
        try {
            $ins = $db->prepare("INSERT INTO users
                (tenant_id, email, username, password_hash, password_changed_at, first_name, last_name, phone, status, email_verified, parent_id, hierarchy_path, role, role_level, metadata, created_by, created_at)
                VALUES (NULL, :em, :un, :pw, NOW(), :fn, :ln, :ph, 'active', 1, :pid, '/', 'saas_staff', 1, :meta, :cb, NOW())");
            $ins->execute([
                'em' => $email,
                'un' => $username,
                'pw' => $hash,
                'fn' => substr($firstName, 0, 100),
                'ln' => substr($lastName, 0, 100),
                'ph' => $phone !== '' ? substr($phone, 0, 20) : null,
                'pid' => $callerId,
                'meta' => $metaJson,
                'cb' => $callerId,
            ]);
            $newId = (int)$db->lastInsertId();

            $path = "/{$callerId}/{$newId}/";
            $db->prepare("UPDATE users SET hierarchy_path = :hp WHERE user_id = :uid")->execute(['hp' => $path, 'uid' => $newId]);

            SaasPermissionService::syncUserPermissions($db, $newId, $requestedPerms);
            $db->commit();

            ActivityLogger::log([
                'tenant_id' => 0,
                'user_id' => $callerId,
                'log_type' => 'security',
                'action' => 'saas_staff_created',
                'module' => 'saas_team',
                'description' => "Created SaaS team member {$firstName} ({$email}) with " . count($requestedPerms) . " permissions",
            ]);

            $stmtNew = $db->prepare("SELECT user_id, tenant_id, email, username, first_name, last_name, phone, status, role, metadata, last_login_at, created_at FROM users WHERE user_id = :id LIMIT 1");
            $stmtNew->execute(['id' => $newId]);
            $newRow = $stmtNew->fetch(PDO::FETCH_ASSOC);

            Response::json([
                'success' => true,
                'message' => 'SaaS team member created successfully.',
                'data' => $newRow ? self::formatMember($db, $newRow) : null,
            ], 201);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('SaasTeamController::create error: ' . $e->getMessage());
            Response::error('Could not create team member. Please try again later.', 500);
        }
    }

    /**
     * PUT /saas/team/{id}
     */
    public static function update(string $id): void {
        [$caller, $db] = SaasPermissionService::requireOwnerOrTeamManager();
        $targetId = (int)$id;
        if ($targetId <= 0) {
            Response::error('Invalid team member ID.', 400);
            return;
        }

        $stmt = $db->prepare("SELECT * FROM users WHERE user_id = :id AND tenant_id IS NULL AND deleted_at IS NULL LIMIT 1");
        $stmt->execute(['id' => $targetId]);
        $target = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$target || strtolower((string)($target['role'] ?? '')) !== 'saas_staff') {
            Response::error('SaaS staff member not found (owner accounts cannot be modified here).', 404);
            return;
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $firstName = trim((string)($data['firstName'] ?? ($target['first_name'] ?? '')));
        $lastName = trim((string)($data['lastName'] ?? ($target['last_name'] ?? '')));
        $email = strtolower(trim((string)($data['email'] ?? ($target['email'] ?? ''))));
        $phone = trim((string)($data['phone'] ?? ($target['phone'] ?? '')));
        $status = strtolower(trim((string)($data['status'] ?? ($target['status'] ?? 'active'))));
        if (!in_array($status, ['active', 'inactive', 'suspended'], true)) {
            $status = 'active';
        }
        $jobTitle = trim((string)($data['jobTitle'] ?? ''));

        if ($firstName === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Valid name and email address are required.', 400);
            return;
        }

        $chk = $db->prepare("SELECT user_id FROM users WHERE LOWER(email) = :em AND user_id != :id LIMIT 1");
        $chk->execute(['em' => $email, 'id' => $targetId]);
        if ($chk->fetchColumn()) {
            Response::error('Another account already uses this email address.', 409);
            return;
        }

        $meta = json_decode((string)($target['metadata'] ?? '{}'), true) ?: [];
        if ($jobTitle !== '') {
            $meta['job_title'] = substr($jobTitle, 0, 80);
        }

        $isOwner = SaasPermissionService::isSaasOwner($caller);
        $requestedPerms = array_key_exists('permissions', $data) && is_array($data['permissions'])
            ? $data['permissions']
            : null;
        if ($requestedPerms !== null && !$isOwner) {
            if ($targetId === (int)$caller['user_id']) {
                Response::error('You cannot modify your own permissions.', 403);
                return;
            }
            $callerMap = SaasPermissionService::getUserPermissionMap($db, $caller);
            $requestedPerms = array_values(array_filter($requestedPerms, fn($c) => !empty($callerMap[$c]) && $c !== 'saas_manage_team'));
        }

        $invalidateSessionSql = ($status !== 'active') ? ', password_changed_at = NOW()' : '';

        $db->beginTransaction();
        try {
            $up = $db->prepare("UPDATE users
                SET first_name = :fn, last_name = :ln, email = :em, phone = :ph, status = :st, metadata = :meta {$invalidateSessionSql}
                WHERE user_id = :id LIMIT 1");
            $up->execute([
                'fn' => substr($firstName, 0, 100),
                'ln' => substr($lastName, 0, 100),
                'em' => $email,
                'ph' => $phone !== '' ? substr($phone, 0, 20) : null,
                'st' => $status,
                'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
                'id' => $targetId,
            ]);

            if ($requestedPerms !== null) {
                SaasPermissionService::syncUserPermissions($db, $targetId, $requestedPerms);
            }
            $db->commit();

            ActivityLogger::log([
                'tenant_id' => 0,
                'user_id' => (int)$caller['user_id'],
                'log_type' => 'security',
                'action' => 'saas_staff_updated',
                'module' => 'saas_team',
                'description' => "Updated SaaS team member #{$targetId} ({$email}) — status={$status}",
            ]);

            $stmtAfter = $db->prepare("SELECT user_id, tenant_id, email, username, first_name, last_name, phone, status, role, metadata, last_login_at, created_at FROM users WHERE user_id = :id LIMIT 1");
            $stmtAfter->execute(['id' => $targetId]);
            $afterRow = $stmtAfter->fetch(PDO::FETCH_ASSOC);

            Response::json([
                'success' => true,
                'message' => 'Team member and permissions updated.',
                'data' => $afterRow ? self::formatMember($db, $afterRow) : null,
            ]);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('SaasTeamController::update error: ' . $e->getMessage());
            Response::error('Could not update team member.', 500);
        }
    }

    /**
     * POST /saas/team/{id}/reset-password
     */
    public static function resetPassword(string $id): void {
        [$caller, $db] = SaasPermissionService::requireOwnerOrTeamManager();
        $targetId = (int)$id;
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $newPassword = (string)($data['password'] ?? ($data['newPassword'] ?? ''));

        if ($targetId <= 0 || strlen($newPassword) < 8) {
            Response::error('Password must be at least 8 characters.', 400);
            return;
        }

        $stmt = $db->prepare("SELECT user_id, role, email FROM users WHERE user_id = :id AND tenant_id IS NULL AND deleted_at IS NULL LIMIT 1");
        $stmt->execute(['id' => $targetId]);
        $target = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$target || strtolower((string)($target['role'] ?? '')) !== 'saas_staff') {
            Response::error('SaaS staff member not found.', 404);
            return;
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $db->prepare("UPDATE users SET password_hash = :pw, password_changed_at = NOW() WHERE user_id = :id LIMIT 1")
           ->execute(['pw' => $hash, 'id' => $targetId]);

        ActivityLogger::log([
            'tenant_id' => 0,
            'user_id' => (int)$caller['user_id'],
            'log_type' => 'security',
            'action' => 'saas_staff_password_reset',
            'module' => 'saas_team',
            'description' => "Reset password for SaaS team member {$target['email']}",
        ]);

        Response::json([
            'success' => true,
            'message' => 'Password updated and previous sessions logged out.',
        ]);
    }

    /**
     * DELETE /saas/team/{id}
     */
    public static function delete(string $id): void {
        [$caller, $db] = SaasPermissionService::requireOwnerOrTeamManager();
        $targetId = (int)$id;
        if ($targetId <= 0 || $targetId === (int)$caller['user_id']) {
            Response::error('Invalid operation.', 400);
            return;
        }

        $stmt = $db->prepare("SELECT user_id, role, email FROM users WHERE user_id = :id AND tenant_id IS NULL AND deleted_at IS NULL LIMIT 1");
        $stmt->execute(['id' => $targetId]);
        $target = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$target || strtolower((string)($target['role'] ?? '')) !== 'saas_staff') {
            Response::error('SaaS staff member not found.', 404);
            return;
        }

        $db->beginTransaction();
        try {
            $db->prepare("DELETE FROM user_permissions WHERE user_id = :id")->execute(['id' => $targetId]);
            $db->prepare("DELETE FROM users WHERE user_id = :id AND role = 'saas_staff' LIMIT 1")->execute(['id' => $targetId]);
            $db->commit();

            ActivityLogger::log([
                'tenant_id' => 0,
                'user_id' => (int)$caller['user_id'],
                'log_type' => 'security',
                'action' => 'saas_staff_deleted',
                'module' => 'saas_team',
                'description' => "Removed SaaS team member {$target['email']}",
            ]);

            Response::json([
                'success' => true,
                'message' => 'SaaS team member removed.',
            ]);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('SaasTeamController::delete error: ' . $e->getMessage());
            Response::error('Could not remove team member.', 500);
        }
    }
}
