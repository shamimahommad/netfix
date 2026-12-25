<?php
/**
 * Mugdho ISP SaaS - Billing Cron & Auto-Cutoff Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/BillingCronService.php';

class BillingCronController {
    /**
     * GET /billing/cutoff/status
     */
    public static function status(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        if (!$isLevel0) {
            Response::error('Access restricted to ISP Administrator', 403);
            return;
        }
        @set_time_limit(180);

        $res = BillingCronService::getStatus($tenantId ? (int)$tenantId : null);
        Response::json([
            'success' => true,
            'data' => $res,
        ]);
    }

    /**
     * POST /billing/cutoff/run
     * Trigger instant manual auto-cutoff routine
     */
    public static function run(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        if (!$isLevel0) {
            Response::error('Access restricted to ISP Administrator', 403);
            return;
        }
        @set_time_limit(180);

        $res = BillingCronService::runAutoCutoff($tenantId ? (int)$tenantId : null, 'manual');
        Response::json([
            'success' => $res['success'] ?? false,
            'message' => "Auto-cutoff executed successfully. Processed: " . ($res['expiredProcessed'] ?? 0) . " subscribers, MikroTik cutoffs: " . ($res['mikrotikDisabled'] ?? 0) . ".",
            'data' => $res,
        ]);
    }

    /**
     * POST /billing/reminders/run
     * Manually dispatch pre-expiry SMS reminders (with Public Topup payment links)
     */
    public static function runReminders(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        if (!$isLevel0) {
            Response::error('Access restricted to ISP Administrator', 403);
            return;
        }
        @set_time_limit(180);

        $res = BillingCronService::runPreExpiryReminders($tenantId ? (int)$tenantId : null, true);
        Response::json([
            'success' => $res['success'] ?? false,
            'message' => "Pre-expiry reminders finished. Sent: " . ($res['sentCount'] ?? 0) . ", Failed: " . ($res['failedCount'] ?? 0) . ", Skipped: " . ($res['skippedCount'] ?? 0) . ".",
            'data' => $res,
        ]);
    }

    /**
     * POST /billing/cutoff/settings
     */
    public static function saveSettings(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        if (!$isLevel0) {
            Response::error('Access restricted to ISP Administrator', 403);
            return;
        }
        @set_time_limit(180);

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        if (!$tenantId || (int)$tenantId <= 0) {
            Response::error('No ISP tenant context selected.', 400);
            return;
        }
        $tid = (int)$tenantId;

        $prevSettings = BillingCronService::getSettings($tid);
        if (($body['cutoffAction'] ?? '') === 'suspended_profile' && empty($body['suspendedProfileName'])) {
            $body['suspendedProfileName'] = 'MUGDHO_EXPIRED';
        }
        BillingCronService::saveSettings($tid, $body);
        $saved = BillingCronService::getSettings($tid);

        $provision = null;
        $forceProvision = !empty($body['provisionRouters']);
        $suspendedConfigChanged = (
            ($prevSettings['cutoffAction'] ?? '') !== ($saved['cutoffAction'] ?? '')
            || ($prevSettings['suspendedProfileName'] ?? '') !== ($saved['suspendedProfileName'] ?? '')
            || ($prevSettings['suspendedIpPool'] ?? '') !== ($saved['suspendedIpPool'] ?? '')
            || (bool)($prevSettings['expiryPageEnabled'] ?? false) !== (bool)($saved['expiryPageEnabled'] ?? false)
        );
        if (
            ($saved['cutoffAction'] ?? '') === 'suspended_profile'
            && ($forceProvision || $suspendedConfigChanged)
            && !empty($saved['suspendedIpPool'])
        ) {
            try {
                require_once __DIR__ . '/../lib/MikrotikExpiryPortalService.php';
                $targetRouterId = !empty($body['targetRouterId']) ? (int)$body['targetRouterId'] : null;
                $provision = MikrotikExpiryPortalService::provisionTenantRouters(
                    $tid,
                    (string)($saved['suspendedProfileName'] ?: MikrotikExpiryPortalService::EXPIRED_PROFILE_NAME),
                    (string)$saved['suspendedIpPool'],
                    !empty($saved['expiryPageEnabled']),
                    $targetRouterId,
                    $targetRouterId === null
                );
            } catch (\Throwable $pErr) {
                error_log('BillingCronController saveSettings provision error: ' . $pErr->getMessage());
                $provision = [
                    'success' => false,
                    'totalRouters' => 0,
                    'succeeded' => 0,
                    'failed' => 1,
                    'results' => [],
                    'message' => 'Router provisioning encountered a temporary error. Please verify router connectivity.',
                ];
            }
        }

        Response::json([
            'success' => true,
            'message' => $provision
                ? ("Settings saved. " . ($provision['message'] ?? 'Router sync completed.'))
                : 'Auto-cutoff & billing engine settings saved successfully',
            'data' => $saved,
            'provision' => $provision,
        ]);
    }

    /**
     * POST /billing/cutoff/provision-expiry-portal
     * Save Suspended Pool / Expiry Page settings and auto-configure active MikroTik router(s).
     */
    public static function provisionExpiryPortal(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        if (!$isLevel0) {
            Response::error('Access restricted to ISP Administrator', 403);
            return;
        }
        @set_time_limit(180);

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        if (!$tenantId || (int)$tenantId <= 0) {
            Response::error('No ISP tenant context selected.', 400);
            return;
        }
        $tid = (int)$tenantId;

        require_once __DIR__ . '/../lib/MikrotikExpiryPortalService.php';
        $profileName = MikrotikExpiryPortalService::EXPIRED_PROFILE_NAME;
        $ipPool = trim((string)($body['suspendedIpPool'] ?? ''));
        $expiryPageEnabled = !empty($body['expiryPageEnabled']);
        $targetRouterId = !empty($body['targetRouterId']) ? (int)$body['targetRouterId'] : null;

        try {
            if ($ipPool === '') {
                Response::error('MikroTik Suspended IP Pool is required (e.g. 172.30.0.2-172.30.0.254 or 172.30.0.0/24).', 400);
                return;
            }
            MikrotikExpiryPortalService::parsePoolSpec($ipPool);

            if ($targetRouterId !== null && $targetRouterId > 0) {
                $mode = $expiryPageEnabled ? 'expiry_page' : 'suspended_pool_1k';
                BillingCronService::saveRouterPolicy($tid, $targetRouterId, [
                    'mode' => $mode,
                    'suspendedProfileName' => $profileName,
                    'suspendedIpPool' => $ipPool,
                ]);
            } else {
                BillingCronService::saveSettings($tid, [
                    'cutoffAction' => 'suspended_profile',
                    'suspendedProfileName' => $profileName,
                    'suspendedIpPool' => $ipPool,
                    'expiryPageEnabled' => $expiryPageEnabled,
                ]);
            }

            $provision = MikrotikExpiryPortalService::provisionTenantRouters(
                $tid,
                $profileName,
                $ipPool,
                $expiryPageEnabled,
                $targetRouterId
            );

            Response::json([
                'success' => !empty($provision['success']),
                'message' => $provision['message'] ?? 'MikroTik router setup finished.',
                'data' => BillingCronService::getSettings($tid),
                'statusData' => BillingCronService::getStatus($tid),
                'provision' => $provision,
            ]);
        } catch (\InvalidArgumentException $iae) {
            Response::error($iae->getMessage(), 400);
        } catch (\Throwable $e) {
            error_log('provisionExpiryPortal error: ' . $e->getMessage());
            Response::error('Failed to setup suspended pool & expiry portal on router.', 500);
        }
    }

    /**
     * POST /billing/cutoff/router-policy
     * Save a per-router expiry mode ('inherit' | 'disable_secret' | 'suspended_pool_1k' | 'expiry_page')
     * and optionally apply/sync it on that MikroTik router immediately.
     */
    public static function saveRouterPolicy(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        if (!$isLevel0) {
            Response::error('Access restricted to ISP Administrator', 403);
            return;
        }
        @set_time_limit(180);

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        if (!$tenantId || (int)$tenantId <= 0) {
            Response::error('No ISP tenant context selected.', 400);
            return;
        }
        $tid = (int)$tenantId;
        $routerId = (int)($body['routerId'] ?? 0);
        $mode = strtolower(trim((string)($body['mode'] ?? 'inherit')));
        $ipPool = trim((string)($body['suspendedIpPool'] ?? ''));
        $applyToRouter = !array_key_exists('applyToRouter', $body) || !empty($body['applyToRouter']);

        if ($routerId <= 0) {
            Response::error('Valid routerId is required', 400);
            return;
        }

        try {
            $db = Database::getConnection();
            $chkR = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid AND tenant_id = :tid LIMIT 1");
            $chkR->execute(['rid' => $routerId, 'tid' => $tid]);
            $routerRow = $chkR->fetch(PDO::FETCH_ASSOC);
            if (!$routerRow) {
                Response::error('Router not found for this ISP', 404);
                return;
            }

            require_once __DIR__ . '/../lib/MikrotikExpiryPortalService.php';
            $global = BillingCronService::getSettings($tid);
            $effectivePool = $ipPool !== '' ? $ipPool : trim((string)($global['suspendedIpPool'] ?? ''));

            if (in_array($mode, ['suspended_pool_1k', 'expiry_page'], true)) {
                if ($effectivePool === '') {
                    Response::error('Suspended IP Pool is required for Expired Pool / Expiry Page mode (e.g. 172.30.0.2-172.30.0.254).', 400);
                    return;
                }
                MikrotikExpiryPortalService::parsePoolSpec($effectivePool);
            }

            $resolved = BillingCronService::saveRouterPolicy($tid, $routerId, [
                'mode' => $mode,
                'suspendedProfileName' => MikrotikExpiryPortalService::EXPIRED_PROFILE_NAME,
                'suspendedIpPool' => $effectivePool,
            ]);

            $provision = null;
            if ($applyToRouter) {
                if (($resolved['cutoffAction'] ?? 'disable_secret') === 'disable_secret') {
                    $single = MikrotikExpiryPortalService::cleanupSingleRouter($routerRow);
                    $provision = [
                        'success' => !empty($single['success']),
                        'totalRouters' => 1,
                        'succeeded' => !empty($single['success']) ? 1 : 0,
                        'failed' => !empty($single['success']) ? 0 : 1,
                        'results' => [$single],
                        'message' => $single['message'] ?? 'Router updated.',
                    ];
                } else {
                    $rPool = trim((string)($resolved['suspendedIpPool'] ?? '')) ?: $effectivePool;
                    if ($rPool !== '') {
                        $provision = MikrotikExpiryPortalService::provisionTenantRouters(
                            $tid,
                            MikrotikExpiryPortalService::EXPIRED_PROFILE_NAME,
                            $rPool,
                            !empty($resolved['expiryPageEnabled']),
                            $routerId
                        );
                    }
                }
            }

            Response::json([
                'success' => true,
                'message' => $provision ? ($provision['message'] ?? 'Router policy saved and applied.') : 'Router policy saved.',
                'data' => BillingCronService::getStatus($tid),
                'provision' => $provision,
            ]);
        } catch (\InvalidArgumentException $iae) {
            Response::error($iae->getMessage(), 400);
        } catch (\Throwable $e) {
            error_log('saveRouterPolicy error: ' . $e->getMessage());
            Response::error('Failed to update router expiry policy.', 500);
        }
    }
}
