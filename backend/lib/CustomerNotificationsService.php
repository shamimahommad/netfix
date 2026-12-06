<?php
/**
 * Mugdho ISP SaaS - Tenant-Scoped Customer App Notifications Service
 * Strictly isolates notifications per ISP (`tenant_id`) so subscribers
 * only ever receive messages from their own service provider.
 */

require_once __DIR__ . '/../config/database.php';

class CustomerNotificationsService {
    private static bool $tablesEnsured = false;

    public static function ensureTables(PDO $db): void {
        if (self::$tablesEnsured) {
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `customer_app_notifications` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `sender_user_id` bigint(20) unsigned NOT NULL,
            `title` varchar(140) NOT NULL,
            `message` text NOT NULL,
            `notice_type` enum('info','billing','maintenance','offer') NOT NULL DEFAULT 'info',
            `target_scope` enum('all','active','expired','area','customer') NOT NULL DEFAULT 'all',
            `target_area_id` bigint(20) unsigned DEFAULT NULL,
            `target_customer_id` bigint(20) unsigned DEFAULT NULL,
            `is_active` tinyint(1) NOT NULL DEFAULT 1,
            `expires_at` datetime DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_cust_notif_tenant` (`tenant_id`, `is_active`, `created_at`),
            KEY `idx_cust_notif_scope` (`tenant_id`, `target_scope`, `target_area_id`, `target_customer_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `customer_app_notification_reads` (
            `notification_id` bigint(20) unsigned NOT NULL,
            `customer_id` bigint(20) unsigned NOT NULL,
            `read_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`notification_id`, `customer_id`),
            KEY `idx_notif_read_cust` (`customer_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        self::$tablesEnsured = true;
    }

    public static function getForCustomer(PDO $db, int $tenantId, int $customerId): array {
        self::ensureTables($db);

        $cStmt = $db->prepare("SELECT `customer_id`, `status`, `billing_status`, `metadata`
            FROM `customers`
            WHERE `customer_id` = :cid AND `tenant_id` = :tid LIMIT 1");
        $cStmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $cust = $cStmt->fetch(PDO::FETCH_ASSOC);
        if (!$cust) {
            return ['items' => [], 'unreadCount' => 0];
        }

        $meta = !empty($cust['metadata']) ? (json_decode((string)$cust['metadata'], true) ?: []) : [];
        $rawArea = $meta['service_area_id'] ?? $meta['area_id'] ?? $meta['area'] ?? null;
        $areaId = 0;
        if (is_numeric($rawArea)) {
            $areaId = (int)$rawArea;
        } elseif (is_string($rawArea) && trim($rawArea) !== '') {
            $aStmt = $db->prepare("SELECT `service_area_id` FROM `service_areas` WHERE `tenant_id` = :tid AND `name` = :aname LIMIT 1");
            $aStmt->execute(['tid' => $tenantId, 'aname' => trim($rawArea)]);
            $areaId = (int)($aStmt->fetchColumn() ?: 0);
        }
        $isActive = strtolower((string)($cust['status'] ?? '')) === 'active'
            && strtolower((string)($cust['billing_status'] ?? '')) === 'paid';
        $isExpired = strtolower((string)($cust['billing_status'] ?? '')) !== 'paid';

        $stmt = $db->prepare("
            SELECT
                n.`id`,
                n.`title`,
                n.`message`,
                n.`notice_type`,
                n.`target_scope`,
                n.`target_area_id`,
                n.`target_customer_id`,
                n.`created_at`,
                CASE WHEN r.`customer_id` IS NOT NULL THEN 1 ELSE 0 END AS is_read
            FROM `customer_app_notifications` n
            LEFT JOIN `customer_app_notification_reads` r
                ON r.`notification_id` = n.`id` AND r.`customer_id` = :cid1
            WHERE n.`tenant_id` = :tid
              AND n.`is_active` = 1
              AND (n.`expires_at` IS NULL OR n.`expires_at` > NOW())
            ORDER BY n.`id` DESC
            LIMIT 40
        ");
        $stmt->execute(['cid1' => $customerId, 'tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $items = [];
        $unread = 0;
        foreach ($rows as $row) {
            $scope = (string)$row['target_scope'];
            $matches = match ($scope) {
                'all' => true,
                'active' => $isActive,
                'expired' => $isExpired,
                'area' => $areaId > 0 && (int)$row['target_area_id'] === $areaId,
                'customer' => (int)$row['target_customer_id'] === $customerId,
                default => false,
            };
            if (!$matches) {
                continue;
            }
            $isRead = !empty($row['is_read']);
            if (!$isRead) {
                $unread++;
            }
            $items[] = [
                'id' => (int)$row['id'],
                'title' => (string)$row['title'],
                'message' => (string)$row['message'],
                'noticeType' => (string)$row['notice_type'],
                'isRead' => $isRead,
                'createdAt' => (string)$row['created_at'],
            ];
            if (count($items) >= 25) {
                break;
            }
        }

        return [
            'items' => $items,
            'unreadCount' => $unread,
        ];
    }

    public static function markRead(PDO $db, int $tenantId, int $customerId, ?int $notificationId = null): void {
        self::ensureTables($db);

        if ($notificationId !== null && $notificationId > 0) {
            // Verify notification belongs to customer's tenant
            $chk = $db->prepare("SELECT `id` FROM `customer_app_notifications` WHERE `id` = :nid AND `tenant_id` = :tid LIMIT 1");
            $chk->execute(['nid' => $notificationId, 'tid' => $tenantId]);
            if ($chk->fetchColumn()) {
                $ins = $db->prepare("INSERT IGNORE INTO `customer_app_notification_reads` (`notification_id`, `customer_id`, `read_at`) VALUES (:nid, :cid, NOW())");
                $ins->execute(['nid' => $notificationId, 'cid' => $customerId]);
            }
            return;
        }

        // Mark all currently matching notifications for this customer as read
        $res = self::getForCustomer($db, $tenantId, $customerId);
        $ins = $db->prepare("INSERT IGNORE INTO `customer_app_notification_reads` (`notification_id`, `customer_id`, `read_at`) VALUES (:nid, :cid, NOW())");
        foreach ($res['items'] as $item) {
            if (!$item['isRead']) {
                $ins->execute(['nid' => (int)$item['id'], 'cid' => $customerId]);
            }
        }
    }
}
