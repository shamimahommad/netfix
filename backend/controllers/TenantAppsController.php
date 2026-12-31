<?php
/**
 * Mugdho ISP SaaS - ISP Admin Settings > Apps & Customer Notification Controller
 * Strictly tenant-isolated: ISP Admin sees only their own connected devices & notifications,
 * can privately download Merchant/Admin/Customer APKs, and broadcast alerts strictly to their own subscribers.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/MobileAppsService.php';
require_once __DIR__ . '/../lib/CustomerNotificationsService.php';
require_once __DIR__ . '/../lib/MerchantMfsService.php';

class TenantAppsController {
    private static function requireIspAdmin(): array {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $isLevel0 = HierarchySecurityService::isIspAdmin($user) || (($user['role'] ?? '') === 'saas_admin');
        if (!$isLevel0) {
            Response::error('Access denied: Administrator permissions required', 403);
        }
        $tenantId = (int)(AuthMiddleware::getTenantId() ?? ($user['tenant_id'] ?? 0));
        if ($tenantId <= 0) {
            Response::error('Please select an ISP workspace first.', 400);
        }
        return [$user, $tenantId, Database::getConnection()];
    }

    public static function overview(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        MobileAppsService::ensureTables($db);
        CustomerNotificationsService::ensureTables($db);

        try {
            $configs = $db->query("SELECT * FROM `mobile_app_configs` WHERE `app_key` IN ('customer_app', 'merchant_app', 'isp_app') ORDER BY FIELD(`app_key`, 'customer_app', 'merchant_app', 'isp_app')")->fetchAll(PDO::FETCH_ASSOC);

            // Count ONLY this ISP's connected devices (strict tenant isolation)
            $devStmt = $db->prepare("
                SELECT
                    `app_key`,
                    COUNT(*) AS total_devices,
                    COUNT(DISTINCT CASE WHEN `user_id` IS NOT NULL THEN CONCAT(COALESCE(`user_type`, ''), ':', `user_id`) END) AS active_users,
                    SUM(CASE WHEN `last_seen_at` >= DATE_SUB(NOW(), INTERVAL 24 HOUR) THEN 1 ELSE 0 END) AS active_24h
                FROM `mobile_app_devices`
                WHERE `tenant_id` = :tid
                GROUP BY `app_key`
            ");
            $devStmt->execute(['tid' => $tenantId]);
            $devStats = [];
            foreach ($devStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $devStats[$r['app_key']] = [
                    'totalDevices' => (int)$r['total_devices'],
                    'activeUsers' => (int)$r['active_users'],
                    'active24h' => (int)$r['active_24h'],
                ];
            }

            $catalog = MobileAppsService::getDefaultCatalog();
            $apps = [];
            foreach ($configs as $cfg) {
                $key = $cfg['app_key'];
                $st = $devStats[$key] ?? ['totalDevices' => 0, 'activeUsers' => 0, 'active24h' => 0];
                $isPublicCustomer = ($key === 'customer_app');
                $apkAvailable = match ($key) {
                    'customer_app' => is_file(__DIR__ . '/../../frontend/public/downloads/mugdho-customer.apk')
                        || is_file(__DIR__ . '/../../public/downloads/mugdho-customer.apk'),
                    'merchant_app' => is_file(__DIR__ . '/../storage/apps/mugdho-merchant.apk'),
                    'isp_app' => is_file(__DIR__ . '/../storage/apps/mugdho-isp-admin.apk'),
                    default => false,
                };

                $apps[] = [
                    'appKey' => $key,
                    'appName' => $cfg['app_name'],
                    'description' => $catalog[$key]['description'] ?? '',
                    'lifecycleStatus' => $cfg['lifecycle_status'],
                    'latestVersionName' => (string)$cfg['latest_version_name'],
                    'latestVersionCode' => (int)$cfg['latest_version_code'],
                    'isPublic' => $isPublicCustomer,
                    'apkAvailable' => $apkAvailable,
                    'downloadPath' => $isPublicCustomer
                        ? '/downloads/mugdho-customer.apk'
                        : "/api/v1/apps/download/{$key}",
                    'stats' => $st,
                ];
            }

            // Recent notifications sent by this ISP only
            $nStmt = $db->prepare("
                SELECT
                    n.*,
                    sa.`name` AS target_area_name,
                    c.`full_name` AS target_customer_name,
                    c.`customer_code` AS target_customer_code,
                    (SELECT COUNT(*) FROM `customer_app_notification_reads` r WHERE r.`notification_id` = n.`id`) AS read_count
                FROM `customer_app_notifications` n
                LEFT JOIN `service_areas` sa ON sa.`service_area_id` = n.`target_area_id`
                LEFT JOIN `customers` c ON c.`customer_id` = n.`target_customer_id`
                WHERE n.`tenant_id` = :tid AND n.`is_active` = 1
                ORDER BY n.`id` DESC
                LIMIT 50
            ");
            $nStmt->execute(['tid' => $tenantId]);
            $notifRows = $nStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $notifications = array_map(function ($r) {
                return [
                    'id' => (int)$r['id'],
                    'title' => (string)$r['title'],
                    'message' => (string)$r['message'],
                    'noticeType' => (string)$r['notice_type'],
                    'targetScope' => (string)$r['target_scope'],
                    'targetAreaName' => $r['target_area_name'] ?: null,
                    'targetCustomerName' => $r['target_customer_name']
                        ? "{$r['target_customer_name']} (#{$r['target_customer_code']})"
                        : null,
                    'readCount' => (int)($r['read_count'] ?? 0),
                    'expiresAt' => $r['expires_at'],
                    'createdAt' => (string)$r['created_at'],
                ];
            }, $notifRows);

            // Tenant service areas for targeted zone alerts
            $areaStmt = $db->prepare("SELECT `service_area_id` AS id, `name` FROM `service_areas` WHERE `tenant_id` = :tid ORDER BY `name` ASC");
            $areaStmt->execute(['tid' => $tenantId]);
            $areas = $areaStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            Response::json([
                'success' => true,
                'data' => [
                    'apps' => $apps,
                    'notifications' => $notifications,
                    'areas' => $areas,
                    'mfsPortalConfig' => MerchantMfsService::getPortalMfsConfig($db, $tenantId),
                ],
            ]);
        } catch (Throwable $e) {
            error_log('TenantAppsController::overview error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function createNotification(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        CustomerNotificationsService::ensureTables($db);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $title = substr(trim((string)($data['title'] ?? '')), 0, 140);
        $message = trim((string)($data['message'] ?? ''));
        $noticeType = strtolower(trim((string)($data['noticeType'] ?? 'info')));
        $targetScope = strtolower(trim((string)($data['targetScope'] ?? 'all')));
        $targetAreaId = !empty($data['targetAreaId']) ? (int)$data['targetAreaId'] : null;
        $targetCustomerId = !empty($data['targetCustomerId']) ? (int)$data['targetCustomerId'] : null;
        $expiresInDays = !empty($data['expiresInDays']) ? max(1, min(365, (int)$data['expiresInDays'])) : null;

        if ($title === '' || $message === '') {
            Response::error('Notification title and message are required.', 400);
            return;
        }
        if (!in_array($noticeType, ['info', 'billing', 'maintenance', 'offer'], true)) {
            $noticeType = 'info';
        }
        if (!in_array($targetScope, ['all', 'active', 'expired', 'area', 'customer'], true)) {
            $targetScope = 'all';
        }

        if ($targetScope === 'area') {
            if (!$targetAreaId) {
                Response::error('Please select a target area.', 400);
                return;
            }
            $chk = $db->prepare("SELECT `service_area_id` FROM `service_areas` WHERE `service_area_id` = :aid AND `tenant_id` = :tid LIMIT 1");
            $chk->execute(['aid' => $targetAreaId, 'tid' => $tenantId]);
            if (!$chk->fetchColumn()) {
                Response::error('Selected service area does not belong to your ISP.', 403);
                return;
            }
        } else {
            $targetAreaId = null;
        }

        if ($targetScope === 'customer') {
            if (!$targetCustomerId) {
                Response::error('Please select a target subscriber.', 400);
                return;
            }
            $chkC = $db->prepare("SELECT `customer_id` FROM `customers` WHERE `customer_id` = :cid AND `tenant_id` = :tid LIMIT 1");
            $chkC->execute(['cid' => $targetCustomerId, 'tid' => $tenantId]);
            if (!$chkC->fetchColumn()) {
                Response::error('Selected customer does not belong to your ISP.', 403);
                return;
            }
        } else {
            $targetCustomerId = null;
        }

        $expiresAt = $expiresInDays !== null ? date('Y-m-d H:i:s', time() + ($expiresInDays * 86400)) : null;

        try {
            $stmt = $db->prepare("INSERT INTO `customer_app_notifications` (
                    `tenant_id`, `sender_user_id`, `title`, `message`, `notice_type`,
                    `target_scope`, `target_area_id`, `target_customer_id`, `is_active`, `expires_at`, `created_at`
                ) VALUES (
                    :tid, :uid, :title, :msg, :ntype,
                    :scope, :aid, :cid, 1, :exp, NOW()
                )");
            $stmt->execute([
                'tid' => $tenantId,
                'uid' => (int)$user['user_id'],
                'title' => $title,
                'msg' => $message,
                'ntype' => $noticeType,
                'scope' => $targetScope,
                'aid' => $targetAreaId,
                'cid' => $targetCustomerId,
                'exp' => $expiresAt,
            ]);

            Response::json([
                'success' => true,
                'id' => (int)$db->lastInsertId(),
                'message' => 'Notification published to your Customer App subscribers.',
            ], 201);
        } catch (Throwable $e) {
            error_log('TenantAppsController::createNotification error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function deleteNotification(string $id): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        CustomerNotificationsService::ensureTables($db);

        $nid = (int)$id;
        $stmt = $db->prepare("UPDATE `customer_app_notifications` SET `is_active` = 0 WHERE `id` = :id AND `tenant_id` = :tid");
        $stmt->execute(['id' => $nid, 'tid' => $tenantId]);

        Response::json([
            'success' => true,
            'message' => 'Notification removed.',
        ]);
    }

    public static function saveMfsSettings(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $saved = MerchantMfsService::savePortalMfsConfig($db, $tenantId, $data);

        Response::json([
            'success' => true,
            'message' => 'Merchant App MFS payment settings saved.',
            'data' => $saved,
        ]);
    }
}
