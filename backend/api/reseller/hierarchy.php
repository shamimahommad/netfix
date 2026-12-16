<?php
/**
 * Mugdho ISP SaaS - Reseller Hierarchy & Downline Tree Endpoint
 * Returns downward-scoped downline tree and flat list for UI visualization.
 * Endpoint: GET /api/reseller/hierarchy.php (or GET /api/reseller/hierarchy)
 */

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../lib/Response.php';
require_once __DIR__ . '/../../lib/AuthMiddleware.php';
require_once __DIR__ . '/../../lib/HierarchySecurityService.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    Response::error('Method Not Allowed', 405);
}

$currentUser = AuthMiddleware::requireStaffAuth();
$callerId = (int)$currentUser['user_id'];
$tenantId = AuthMiddleware::getTenantId();
$tenantIdInt = $tenantId ? (int)$tenantId : null;

$treeRootId = $callerId;
$callerRole = strtolower(trim((string)($currentUser['role'] ?? '')));
if ($tenantIdInt !== null && in_array($callerRole, ['saas_admin', 'super_admin', 'saas_staff'], true)) {
    $db = Database::getConnection();
    $admStmt = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND role IN ('isp_admin', 'admin', 'tenant_admin') AND status = 'active' ORDER BY user_id ASC LIMIT 1");
    $admStmt->execute(['tid' => $tenantIdInt]);
    $tenantRootId = (int)$admStmt->fetchColumn();
    $admStmt->closeCursor();
    if ($tenantRootId <= 0) {
        $admFallback = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND role IN ('isp_admin', 'admin', 'tenant_admin', 'manager') ORDER BY user_id ASC LIMIT 1");
        $admFallback->execute(['tid' => $tenantIdInt]);
        $tenantRootId = (int)$admFallback->fetchColumn();
        $admFallback->closeCursor();
    }
    if ($tenantRootId > 0) {
        $treeRootId = $tenantRootId;
    }
}

$tree = HierarchySecurityService::getDownlineTree($treeRootId, $tenantIdInt);
$flat = HierarchySecurityService::getDownlineUsers($treeRootId, $tenantIdInt);

Response::json([
    'success' => true,
    'current_user' => [
        'user_id' => $callerId,
        'username' => $currentUser['username'],
        'role' => $currentUser['role'],
        'hierarchy_path' => $currentUser['hierarchy_path'] ?? "/{$callerId}/",
        'hierarchy_level' => HierarchySecurityService::getHierarchyLevel($currentUser['role']),
        'can_create_downline' => HierarchySecurityService::getAllowedChildRole($currentUser['role']) !== null,
        'allowed_child_role' => HierarchySecurityService::getAllowedChildRole($currentUser['role']),
    ],
    'tree' => $tree,
    'downlines' => $flat,
    'total_downlines' => count($flat),
]);

