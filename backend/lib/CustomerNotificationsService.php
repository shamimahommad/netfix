<?php
/**
 * Mugdho ISP SaaS - Tenant-Scoped Customer App & Portal Notifications Service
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
            `severity` enum('outage','maintenance','info') NOT NULL DEFAULT 'info',
            `target_scope` enum('all','active','expired','area','sub_area','router','customer','filtered') NOT NULL DEFAULT 'all',
            `target_area_id` bigint(20) unsigned DEFAULT NULL,
            `target_sub_area_id` bigint(20) unsigned DEFAULT NULL,
            `target_device_id` bigint(20) unsigned DEFAULT NULL,
            `target_reseller_id` bigint(20) unsigned DEFAULT NULL,
            `target_customer_id` bigint(20) unsigned DEFAULT NULL,
            `target_customer_ids` longtext DEFAULT NULL,
            `show_banner` tinyint(1) NOT NULL DEFAULT 0,
            `eta_restore_at` datetime DEFAULT NULL,
            `resolved_at` datetime DEFAULT NULL,
            `recipients_count` int(11) NOT NULL DEFAULT 0,
            `sms_sent_count` int(11) NOT NULL DEFAULT 0,
            `wa_queued_count` int(11) NOT NULL DEFAULT 0,
            `is_active` tinyint(1) NOT NULL DEFAULT 1,
            `expires_at` datetime DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_cust_notif_tenant` (`tenant_id`, `is_active`, `created_at`),
            KEY `idx_cust_notif_scope` (`tenant_id`, `target_scope`, `target_area_id`, `target_customer_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        // Idempotent column upgrades for existing installations
        try {
            $cols = [];
            foreach ($db->query("SHOW COLUMNS FROM `customer_app_notifications`")->fetchAll(PDO::FETCH_ASSOC) as $col) {
                $cols[$col['Field']] = $col;
            }
            if (isset($cols['target_scope']) && (stripos((string)$cols['target_scope']['Type'], 'sub_area') === false || stripos((string)$cols['target_scope']['Type'], 'filtered') === false)) {
                $db->exec("ALTER TABLE `customer_app_notifications` MODIFY COLUMN `target_scope` enum('all','active','expired','area','sub_area','router','customer','filtered') NOT NULL DEFAULT 'all'");
            }
            $adds = [
                'severity' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `severity` enum('outage','maintenance','info') NOT NULL DEFAULT 'info' AFTER `notice_type`",
                'target_sub_area_id' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `target_sub_area_id` bigint(20) unsigned DEFAULT NULL AFTER `target_area_id`",
                'target_device_id' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `target_device_id` bigint(20) unsigned DEFAULT NULL AFTER `target_sub_area_id`",
                'target_reseller_id' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `target_reseller_id` bigint(20) unsigned DEFAULT NULL AFTER `target_device_id`",
                'target_customer_ids' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `target_customer_ids` longtext DEFAULT NULL AFTER `target_customer_id`",
                'show_banner' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `show_banner` tinyint(1) NOT NULL DEFAULT 0 AFTER `target_customer_id`",
                'eta_restore_at' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `eta_restore_at` datetime DEFAULT NULL AFTER `show_banner`",
                'resolved_at' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `resolved_at` datetime DEFAULT NULL AFTER `eta_restore_at`",
                'recipients_count' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `recipients_count` int(11) NOT NULL DEFAULT 0 AFTER `resolved_at`",
                'sms_sent_count' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `sms_sent_count` int(11) NOT NULL DEFAULT 0 AFTER `recipients_count`",
                'wa_queued_count' => "ALTER TABLE `customer_app_notifications` ADD COLUMN `wa_queued_count` int(11) NOT NULL DEFAULT 0 AFTER `sms_sent_count`",
            ];
            foreach ($adds as $colName => $sql) {
                if (!isset($cols[$colName])) {
                    $db->exec($sql);
                }
            }
        } catch (\Throwable $e) {
            error_log('CustomerNotificationsService::ensureTables upgrade notice: ' . $e->getMessage());
        }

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

        $rawSubArea = $meta['sub_area_id'] ?? $meta['subAreaId'] ?? $meta['sub_area_name'] ?? null;
        $subAreaId = 0;
        if (is_numeric($rawSubArea)) {
            $subAreaId = (int)$rawSubArea;
        } elseif (is_string($rawSubArea) && trim($rawSubArea) !== '') {
            $saStmt = $db->prepare("SELECT `sub_area_id` FROM `sub_areas` WHERE `tenant_id` = :tid AND `name` = :sname LIMIT 1");
            $saStmt->execute(['tid' => $tenantId, 'sname' => trim($rawSubArea)]);
            $subAreaId = (int)($saStmt->fetchColumn() ?: 0);
        }

        $deviceIds = [];
        try {
            $dStmt = $db->prepare("SELECT DISTINCT network_device_id FROM (
                SELECT network_device_id FROM customer_services WHERE customer_id = :cid1 AND status != 'cancelled' AND network_device_id IS NOT NULL
                UNION ALL
                SELECT network_device_id FROM customer_network_accounts WHERE customer_id = :cid2 AND network_device_id IS NOT NULL
            ) dev");
            $dStmt->execute(['cid1' => $customerId, 'cid2' => $customerId]);
            foreach ($dStmt->fetchAll(PDO::FETCH_COLUMN) as $did) {
                if ((int)$did > 0) {
                    $deviceIds[] = (int)$did;
                }
            }
        } catch (\Throwable $e) {}

        $isActive = strtolower((string)($cust['status'] ?? '')) === 'active'
            && strtolower((string)($cust['billing_status'] ?? '')) === 'paid';
        $isExpired = strtolower((string)($cust['billing_status'] ?? '')) !== 'paid';

        $stmt = $db->prepare("
            SELECT
                n.`id`,
                n.`title`,
                n.`message`,
                n.`notice_type`,
                n.`severity`,
                n.`target_scope`,
                n.`target_area_id`,
                n.`target_sub_area_id`,
                n.`target_device_id`,
                n.`target_reseller_id`,
                n.`target_customer_id`,
                n.`target_customer_ids`,
                n.`show_banner`,
                n.`eta_restore_at`,
                n.`created_at`,
                CASE WHEN r.`customer_id` IS NOT NULL THEN 1 ELSE 0 END AS is_read
            FROM `customer_app_notifications` n
            LEFT JOIN `customer_app_notification_reads` r
                ON r.`notification_id` = n.`id` AND r.`customer_id` = :cid1
            WHERE n.`tenant_id` = :tid
              AND n.`is_active` = 1
              AND n.`resolved_at` IS NULL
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
            $explicitIds = !empty($row['target_customer_ids']) ? json_decode((string)$row['target_customer_ids'], true) : null;
            if (is_array($explicitIds)) {
                $matches = in_array($customerId, array_map('intval', $explicitIds), true);
            } else {
                $matches = match ($scope) {
                    'all' => true,
                    'active' => $isActive,
                    'expired' => $isExpired,
                    'area' => $areaId > 0 && (int)$row['target_area_id'] === $areaId,
                    'sub_area' => $subAreaId > 0 && (int)($row['target_sub_area_id'] ?? 0) === $subAreaId,
                    'router' => !empty($deviceIds) && in_array((int)($row['target_device_id'] ?? 0), $deviceIds, true),
                    'filtered' => true,
                    'customer' => (int)$row['target_customer_id'] === $customerId,
                    default => false,
                };
            }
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
                'severity' => (string)($row['severity'] ?? 'info'),
                'showBanner' => !empty($row['show_banner']),
                'etaRestoreAt' => $row['eta_restore_at'] ?: null,
                'targetScope' => $scope,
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
            $chk = $db->prepare("SELECT `id` FROM `customer_app_notifications` WHERE `id` = :nid AND `tenant_id` = :tid LIMIT 1");
            $chk->execute(['nid' => $notificationId, 'tid' => $tenantId]);
            if ($chk->fetchColumn()) {
                $ins = $db->prepare("INSERT IGNORE INTO `customer_app_notification_reads` (`notification_id`, `customer_id`, `read_at`) VALUES (:nid, :cid, NOW())");
                $ins->execute(['nid' => $notificationId, 'cid' => $customerId]);
            }
            return;
        }

        $res = self::getForCustomer($db, $tenantId, $customerId);
        $ins = $db->prepare("INSERT IGNORE INTO `customer_app_notification_reads` (`notification_id`, `customer_id`, `read_at`) VALUES (:nid, :cid, NOW())");
        foreach ($res['items'] as $item) {
            if (!$item['isRead']) {
                $ins->execute(['nid' => (int)$item['id'], 'cid' => $customerId]);
            }
        }
    }
}
