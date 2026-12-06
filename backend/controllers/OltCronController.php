<?php
/**
 * Mugdho ISP SaaS - OLT Cron Scheduling & Settings Controller
 * Handles SaaS Admin configuration for OLT sync interval, live status, and manual trigger.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/OltSyncService.php';

class OltCronController {

    /**
     * GET /saas/cron/olt/status or /cron/olt/status
     */
    public static function status(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();

        $role = strtolower($user['role'] ?? '');
        $isSaas = ($role === 'saas_admin');
        if (!$isSaas) {
            Response::error('Access restricted to SaaS Administrator', 403);
            return;
        }

        $status = OltSyncService::getStatus($tenantId ? (int)$tenantId : null);

        Response::json([
            'success' => true,
            'data' => $status,
        ]);
    }

    /**
     * POST /saas/cron/olt/settings
     * Save OLT sync interval and enabled state
     */
    public static function saveSettings(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');

        $isSaas = ($role === 'saas_admin');

        if (!$isSaas) {
            Response::error('Access restricted to SaaS Administrator', 403);
            return;
        }

        @set_time_limit(600);
        @ini_set('max_execution_time', '600');

        $body = json_decode(file_get_contents('php://input'), true) ?: [];

        $targetTenant = ($tenantId !== null && (int)$tenantId > 0) ? (int)$tenantId : null;
        OltSyncService::saveSettings($body, $targetTenant);

        Response::json([
            'success' => true,
            'message' => 'OLT automated sync schedule settings saved successfully.',
            'data' => OltSyncService::getSettings($targetTenant),
        ]);
    }

    /**
     * POST /saas/cron/olt/run
     * Trigger manual instant sync across active OLTs
     */
    public static function run(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');

        $isSaas = ($role === 'saas_admin');

        if (!$isSaas) {
            Response::error('Access restricted to SaaS Administrator', 403);
            return;
        }

        @set_time_limit(600);
        @ini_set('max_execution_time', '600');

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $force = !empty($body['force']);

        $requestedTenant = !empty($body['tenantId']) ? (int)$body['tenantId'] : null;
        $targetTenant = $requestedTenant ?: (($tenantId !== null && (int)$tenantId > 0) ? (int)$tenantId : null);
        $res = OltSyncService::runScheduledSync($targetTenant, 'manual', $force ?: true);

        Response::json([
            'success' => $res['success'] ?? false,
            'message' => "OLT sync completed. Total: {$res['totalOlts']} OLTs, Synced: {$res['syncedOlts']}, Failed: {$res['failedOlts']}, ONUs: {$res['totalOnus']}.",
            'data' => $res,
        ]);
    }

    /**
     * GET /cron/sync-olt or /api/cron/sync-olt
     * Public or API token authenticated cron endpoint for external cron providers
     */
    public static function webCron(): void {
        @set_time_limit(600);
        @ini_set('max_execution_time', '600');

        // Fail closed: CRON_SECRET_KEY must be configured and matched in constant time
        $providedKey = (string)($_GET['key'] ?? ($_SERVER['HTTP_X_CRON_KEY'] ?? ''));
        $configuredKey = getenv('CRON_SECRET_KEY');

        if ($configuredKey === false || $configuredKey === '' || $providedKey === '' || !hash_equals($configuredKey, $providedKey)) {
            Response::error('Invalid or missing cron authentication key', 401);
            return;
        }

        $force = !empty($_GET['force']) && $_GET['force'] === 'true';
        $res = OltSyncService::runScheduledSync(null, 'api', $force);

        Response::json([
            'success' => $res['success'] ?? false,
            'message' => "OLT cron executed via Web API. Synced: {$res['syncedOlts']}/{$res['totalOlts']} OLTs.",
            'data' => $res,
        ]);
    }
}
