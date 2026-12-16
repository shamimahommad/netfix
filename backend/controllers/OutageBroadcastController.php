<?php
/**
 * Mugdho ISP SaaS - Area Outage & Scheduled Maintenance Broadcast Controller
 * Allows ISP Admins / Managers to send one-click multi-channel (SMS, WhatsApp,
 * and Customer Portal Banner) alerts to subscribers in an Area, Sub-Area, POP/Router, or All.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/CustomerNotificationsService.php';
require_once __DIR__ . '/../lib/SmsService.php';
require_once __DIR__ . '/../lib/WhatsappService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';
require_once __DIR__ . '/../controllers/TenantsController.php';

class OutageBroadcastController {
    private static function requireAdminTenant(): array {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Access denied', 403);
        }

        $role = strtolower((string)($user['role'] ?? ''));
        $isAllowed = HierarchySecurityService::isIspAdmin($user)
            || in_array($role, ['manager', 'saas_admin', 'super_admin'], true);
        if (!$isAllowed) {
            Response::error('Administrator permissions required to broadcast outage alerts.', 403);
        }

        $tenantId = (int)(AuthMiddleware::getTenantId() ?? ($user['tenant_id'] ?? 0));
        if ($tenantId <= 0) {
            Response::error('Please select an ISP workspace first.', 400);
        }

        return [$user, $tenantId, Database::getConnection()];
    }

    /**
     * Resolve all non-cancelled subscribers for a tenant matching the requested scope.
     */
    private static function resolveTargetCustomers(
        PDO $db,
        int $tenantId,
        string $scope,
        ?int $areaId = null,
        ?int $subAreaId = null,
        ?int $deviceId = null,
        ?int $resellerId = null
    ): array {
        $areaName = null;
        if ($areaId) {
            $stA = $db->prepare("SELECT `name` FROM `service_areas` WHERE `service_area_id` = :aid AND `tenant_id` = :tid LIMIT 1");
            $stA->execute(['aid' => $areaId, 'tid' => $tenantId]);
            $areaName = $stA->fetchColumn() ?: null;
        }

        $subAreaName = null;
        if ($subAreaId) {
            $stS = $db->prepare("SELECT `name` FROM `sub_areas` WHERE `sub_area_id` = :sid AND `tenant_id` = :tid LIMIT 1");
            $stS->execute(['sid' => $subAreaId, 'tid' => $tenantId]);
            $subAreaName = $stS->fetchColumn() ?: null;
        }

        $stmt = $db->prepare("
            SELECT DISTINCT
                c.`customer_id`,
                c.`customer_code`,
                c.`full_name`,
                c.`phone`,
                c.`owner_id`,
                c.`owner_path`,
                c.`metadata`,
                cs.`network_device_id` AS cs_device_id,
                cs.`pppoe_username` AS cs_username,
                na.`network_device_id` AS na_device_id,
                na.`username` AS na_username
            FROM `customers` c
            LEFT JOIN `customer_services` cs
                ON cs.`customer_id` = c.`customer_id` AND cs.`status` != 'cancelled'
            LEFT JOIN `customer_network_accounts` na
                ON na.`customer_id` = c.`customer_id`
            WHERE c.`tenant_id` = :tid
              AND c.`status` NOT IN ('cancelled', 'terminated')
            ORDER BY c.`customer_id` ASC
        ");
        $stmt->execute(['tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $matched = [];
        foreach ($rows as $r) {
            $cid = (int)$r['customer_id'];
            if (isset($matched[$cid])) {
                continue;
            }

            $meta = !empty($r['metadata']) ? (json_decode((string)$r['metadata'], true) ?: []) : [];
            $custAreaId = (int)($meta['service_area_id'] ?? $meta['area_id'] ?? 0);
            $custAreaName = trim((string)($meta['area_name'] ?? $meta['area'] ?? ''));
            $custSubId = (int)($meta['sub_area_id'] ?? $meta['subAreaId'] ?? 0);
            $custSubName = trim((string)($meta['sub_area_name'] ?? $meta['subArea'] ?? ''));
            $custDev1 = (int)($r['cs_device_id'] ?? 0);
            $custDev2 = (int)($r['na_device_id'] ?? 0);
            $custOwnerId = (int)($r['owner_id'] ?? 0);
            $custOwnerPath = (string)($r['owner_path'] ?? '');

            $matchArea = !$areaId || ($custAreaId === $areaId) || ($areaName !== null && strcasecmp($custAreaName, (string)$areaName) === 0);
            $matchSub = !$subAreaId || ($custSubId === $subAreaId) || ($subAreaName !== null && strcasecmp($custSubName, (string)$subAreaName) === 0);
            $matchDev = !$deviceId || ($custDev1 === $deviceId || $custDev2 === $deviceId);
            $matchReseller = !$resellerId || ($custOwnerId === $resellerId) || str_contains($custOwnerPath, "/{$resellerId}/");

            $ok = match ($scope) {
                'all' => $matchArea && $matchSub && $matchDev && $matchReseller,
                'filtered' => $matchArea && $matchSub && $matchDev && $matchReseller,
                'area' => $areaId && $matchArea && $matchSub && $matchDev && $matchReseller,
                'sub_area' => $subAreaId && $matchSub && $matchArea && $matchDev && $matchReseller,
                'router' => $deviceId && $matchDev && $matchArea && $matchSub && $matchReseller,
                default => false,
            };

            if (!$ok) {
                continue;
            }

            $username = trim((string)($r['cs_username'] ?? $r['na_username'] ?? ''));
            $matched[$cid] = [
                'customerId' => $cid,
                'customerCode' => (string)$r['customer_code'],
                'fullName' => (string)$r['full_name'],
                'username' => $username,
                'phone' => trim((string)($r['phone'] ?? '')),
                'areaName' => $custAreaName,
                'subAreaName' => $custSubName,
            ];
        }

        return array_values($matched);
    }

    /**
     * GET /outage-broadcasts
     */
    public static function overview(): void {
        [$user, $tenantId, $db] = self::requireAdminTenant();
        CustomerNotificationsService::ensureTables($db);

        try {
            $areasStmt = $db->prepare("SELECT `service_area_id` AS id, `name`, `description` FROM `service_areas` WHERE `tenant_id` = :tid ORDER BY `name` ASC");
            $areasStmt->execute(['tid' => $tenantId]);
            $areas = $areasStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $subStmt = $db->prepare("SELECT `sub_area_id` AS id, `service_area_id` AS areaId, `name`, `description` FROM `sub_areas` WHERE `tenant_id` = :tid ORDER BY `name` ASC");
            $subStmt->execute(['tid' => $tenantId]);
            $subAreas = $subStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $devStmt = $db->prepare("SELECT `network_device_id` AS id, `device_name` AS name, `device_type` AS deviceType, `status`
                FROM `network_devices`
                WHERE `tenant_id` = :tid AND `status` != 'decommissioned'
                ORDER BY `device_name` ASC");
            $devStmt->execute(['tid' => $tenantId]);
            $devices = $devStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $resStmt = $db->prepare("SELECT `user_id` AS id, `first_name`, `last_name`, `username`, `role`
                FROM `users`
                WHERE `tenant_id` = :tid AND `status` = 'active'
                  AND `role` IN ('reseller', 'sub_reseller', 'dealer', 'agent')
                ORDER BY `role_level` ASC, `first_name` ASC, `username` ASC");
            $resStmt->execute(['tid' => $tenantId]);
            $resellers = array_map(function ($u) {
                $full = trim((string)(($u['first_name'] ?? '') . ' ' . ($u['last_name'] ?? '')));
                return [
                    'id' => (string)$u['id'],
                    'name' => $full !== '' ? $full : (string)$u['username'],
                    'username' => (string)$u['username'],
                    'role' => (string)$u['role'],
                ];
            }, $resStmt->fetchAll(PDO::FETCH_ASSOC) ?: []);

            $smsEnabled = TenantsController::isFeatureEnabled($db, $tenantId, 'sms_enabled', true);
            $smsBalanceInfo = $smsEnabled ? SmsService::getBalance($db, $tenantId) : ['balance' => 0, 'provider' => 'disabled'];
            $waCfg = WhatsappService::getTenantConfig($db, $tenantId, false);

            $bStmt = $db->prepare("
                SELECT
                    n.*,
                    sa.`name` AS target_area_name,
                    sub.`name` AS target_sub_area_name,
                    nd.`device_name` AS target_device_name,
                    u.`username` AS sender_username,
                    u.`first_name` AS sender_first_name,
                    (SELECT COUNT(*) FROM `customer_app_notification_reads` r WHERE r.`notification_id` = n.`id`) AS read_count
                FROM `customer_app_notifications` n
                LEFT JOIN `service_areas` sa ON sa.`service_area_id` = n.`target_area_id`
                LEFT JOIN `sub_areas` sub ON sub.`sub_area_id` = n.`target_sub_area_id`
                LEFT JOIN `network_devices` nd ON nd.`network_device_id` = n.`target_device_id`
                LEFT JOIN `users` u ON u.`user_id` = n.`sender_user_id`
                WHERE n.`tenant_id` = :tid
                  AND (n.`notice_type` = 'maintenance' OR n.`severity` IN ('outage', 'maintenance'))
                ORDER BY n.`id` DESC
                LIMIT 50
            ");
            $bStmt->execute(['tid' => $tenantId]);
            $rows = $bStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $broadcasts = array_map(function ($r) {
                $scope = (string)$r['target_scope'];
                $targetLabel = match ($scope) {
                    'all' => 'All Subscribers',
                    'area' => $r['target_area_name'] ? "Area: {$r['target_area_name']}" : 'Selected Area',
                    'sub_area' => $r['target_sub_area_name'] ? "Sub-Area: {$r['target_sub_area_name']}" : 'Selected Sub-Area',
                    'router' => $r['target_device_name'] ? "POP / Device: {$r['target_device_name']}" : 'Selected POP',
                    default => ucfirst($scope),
                };

                return [
                    'id' => (int)$r['id'],
                    'title' => (string)$r['title'],
                    'message' => (string)$r['message'],
                    'severity' => (string)($r['severity'] ?: 'maintenance'),
                    'targetScope' => $scope,
                    'targetLabel' => $targetLabel,
                    'showBanner' => !empty($r['show_banner']) && !empty($r['is_active']) && empty($r['resolved_at']),
                    'isActive' => !empty($r['is_active']) && empty($r['resolved_at']),
                    'etaRestoreAt' => $r['eta_restore_at'] ?: null,
                    'resolvedAt' => $r['resolved_at'] ?: null,
                    'expiresAt' => $r['expires_at'] ?: null,
                    'recipientsCount' => (int)($r['recipients_count'] ?? 0),
                    'smsSentCount' => (int)($r['sms_sent_count'] ?? 0),
                    'waQueuedCount' => (int)($r['wa_queued_count'] ?? 0),
                    'readCount' => (int)($r['read_count'] ?? 0),
                    'senderName' => trim((string)($r['sender_first_name'] ?: $r['sender_username'] ?: 'Admin')),
                    'createdAt' => (string)$r['created_at'],
                ];
            }, $rows);

            Response::json([
                'success' => true,
                'data' => [
                    'areas' => array_map(fn($a) => ['id' => (string)$a['id'], 'name' => (string)$a['name']], $areas),
                    'subAreas' => array_map(fn($s) => ['id' => (string)$s['id'], 'areaId' => (string)$s['areaId'], 'name' => (string)$s['name']], $subAreas),
                    'devices' => array_map(fn($d) => [
                        'id' => (string)$d['id'],
                        'name' => (string)$d['name'],
                        'deviceType' => (string)$d['deviceType'],
                        'status' => (string)$d['status'],
                    ], $devices),
                    'resellers' => $resellers,
                    'channels' => [
                        'smsEnabled' => $smsEnabled,
                        'smsBalance' => (float)($smsBalanceInfo['balance'] ?? 0),
                        'smsMode' => (string)($smsBalanceInfo['mode'] ?? $smsBalanceInfo['provider'] ?? 'own'),
                        'whatsappEnabled' => ($waCfg['deliveryMode'] ?? 'disabled') !== 'disabled',
                        'whatsappMode' => (string)($waCfg['deliveryMode'] ?? 'disabled'),
                        'whatsappSentToday' => (int)($waCfg['sentToday'] ?? 0),
                        'whatsappDailyLimit' => (int)($waCfg['dailyLimit'] ?? 0),
                    ],
                    'broadcasts' => $broadcasts,
                ],
            ]);
        } catch (\Throwable $e) {
            error_log('OutageBroadcastController::overview error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * GET /outage-broadcasts/preview-count
     */
    public static function previewCount(): void {
        [$user, $tenantId, $db] = self::requireAdminTenant();

        $scope = strtolower(trim((string)($_GET['scope'] ?? 'filtered')));
        $areaId = !empty($_GET['areaId']) ? (int)$_GET['areaId'] : null;
        $subAreaId = !empty($_GET['subAreaId']) ? (int)$_GET['subAreaId'] : null;
        $deviceId = !empty($_GET['deviceId']) ? (int)$_GET['deviceId'] : null;
        $resellerId = !empty($_GET['resellerId']) ? (int)$_GET['resellerId'] : null;
        $includeCustomers = !empty($_GET['includeCustomers']);

        if (!in_array($scope, ['all', 'area', 'sub_area', 'router', 'filtered'], true)) {
            Response::json(['success' => true, 'data' => ['totalCustomers' => 0, 'validPhoneCount' => 0, 'customers' => []]]);
            return;
        }
        if (($scope === 'area' && !$areaId) || ($scope === 'sub_area' && !$subAreaId) || ($scope === 'router' && !$deviceId)) {
            Response::json(['success' => true, 'data' => ['totalCustomers' => 0, 'validPhoneCount' => 0, 'customers' => []]]);
            return;
        }

        $customers = self::resolveTargetCustomers($db, $tenantId, $scope, $areaId, $subAreaId, $deviceId, $resellerId);
        $validPhones = [];
        foreach ($customers as $c) {
            $clean = SmsService::formatPhoneNumber($c['phone'], '880');
            if ($clean !== '' && strlen($clean) >= 11) {
                $validPhones[$clean] = true;
            }
        }

        $payload = [
            'totalCustomers' => count($customers),
            'validPhoneCount' => count($validPhones),
        ];
        if ($includeCustomers) {
            $payload['customers'] = array_map(fn($c) => [
                'customerId' => (string)$c['customerId'],
                'customerCode' => (string)$c['customerCode'],
                'fullName' => (string)$c['fullName'],
                'username' => (string)($c['username'] ?? ''),
                'phone' => (string)$c['phone'],
                'areaName' => (string)($c['areaName'] ?? ''),
                'subAreaName' => (string)($c['subAreaName'] ?? ''),
            ], $customers);
        }

        Response::json([
            'success' => true,
            'data' => $payload,
        ]);
    }

    /**
     * POST /outage-broadcasts
     */
    public static function create(): void {
        [$user, $tenantId, $db] = self::requireAdminTenant();
        CustomerNotificationsService::ensureTables($db);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $title = substr(trim((string)($data['title'] ?? '')), 0, 140);
        $message = trim((string)($data['message'] ?? ''));
        $severity = strtolower(trim((string)($data['severity'] ?? 'outage')));
        if (!in_array($severity, ['outage', 'maintenance'], true)) {
            $severity = 'maintenance';
        }

        $scope = strtolower(trim((string)($data['targetScope'] ?? 'area')));
        if (!in_array($scope, ['all', 'area', 'sub_area', 'router', 'filtered'], true)) {
            Response::error('Invalid broadcast target scope selected.', 400);
            return;
        }

        $areaId = !empty($data['targetAreaId']) ? (int)$data['targetAreaId'] : null;
        $subAreaId = !empty($data['targetSubAreaId']) ? (int)$data['targetSubAreaId'] : null;
        $deviceId = !empty($data['targetDeviceId']) ? (int)$data['targetDeviceId'] : null;
        $resellerId = !empty($data['targetResellerId']) ? (int)$data['targetResellerId'] : null;
        $excludedIds = array_values(array_unique(array_filter(array_map('intval', is_array($data['excludedCustomerIds'] ?? null) ? $data['excludedCustomerIds'] : []), fn($id) => $id > 0)));

        if ($title === '' || $message === '') {
            Response::error('Alert title and message are required.', 400);
            return;
        }

        // Validate target ownership strictly inside tenant
        $targetLabel = 'All Subscribers';
        if ($scope === 'area') {
            if (!$areaId) {
                Response::error('Please select a target Area.', 400);
                return;
            }
            $st = $db->prepare("SELECT `name` FROM `service_areas` WHERE `service_area_id` = :id AND `tenant_id` = :tid LIMIT 1");
            $st->execute(['id' => $areaId, 'tid' => $tenantId]);
            $name = $st->fetchColumn();
            if (!$name) {
                Response::error('Selected service area was not found.', 404);
                return;
            }
            $targetLabel = "Area: {$name}";
        } elseif ($scope === 'sub_area') {
            if (!$subAreaId) {
                Response::error('Please select a target Sub-Area.', 400);
                return;
            }
            $st = $db->prepare("SELECT `name` FROM `sub_areas` WHERE `sub_area_id` = :id AND `tenant_id` = :tid LIMIT 1");
            $st->execute(['id' => $subAreaId, 'tid' => $tenantId]);
            $name = $st->fetchColumn();
            if (!$name) {
                Response::error('Selected sub-area was not found.', 404);
                return;
            }
            $targetLabel = "Sub-Area: {$name}";
        } elseif ($scope === 'router') {
            if (!$deviceId) {
                Response::error('Please select a target POP / Router / OLT device.', 400);
                return;
            }
            $st = $db->prepare("SELECT `device_name` FROM `network_devices` WHERE `network_device_id` = :id AND `tenant_id` = :tid LIMIT 1");
            $st->execute(['id' => $deviceId, 'tid' => $tenantId]);
            $name = $st->fetchColumn();
            if (!$name) {
                Response::error('Selected network device was not found.', 404);
                return;
            }
            $targetLabel = "POP: {$name}";
        } elseif ($scope === 'filtered') {
            $parts = [];
            if ($resellerId) $parts[] = "Reseller";
            if ($areaId) $parts[] = "Area";
            if ($subAreaId) $parts[] = "Sub-Area";
            if ($deviceId) $parts[] = "Router";
            $targetLabel = empty($parts) ? 'All Clients' : ('Filtered (' . implode(' · ', $parts) . ')');
        }

        $sendPortalBanner = !isset($data['sendPortalBanner']) || !empty($data['sendPortalBanner']);
        $sendSms = !empty($data['sendSms']);
        $sendWhatsapp = !empty($data['sendWhatsapp']);

        if (!$sendPortalBanner && !$sendSms && !$sendWhatsapp) {
            Response::error('Select at least one delivery channel (Portal Banner, SMS, or WhatsApp).', 400);
            return;
        }

        $etaRaw = trim((string)($data['etaRestoreAt'] ?? ''));
        $etaRestoreAt = null;
        if ($etaRaw !== '') {
            $ts = strtotime($etaRaw);
            if ($ts !== false) {
                $etaRestoreAt = date('Y-m-d H:i:s', $ts);
            }
        }

        $durationHours = !empty($data['durationHours']) ? max(1, min(720, (int)$data['durationHours'])) : 24;
        $expiresAt = date('Y-m-d H:i:s', time() + ($durationHours * 3600));

        $customers = self::resolveTargetCustomers(
            $db,
            $tenantId,
            $scope,
            $areaId,
            $subAreaId,
            $deviceId,
            $resellerId
        );
        if (!empty($excludedIds)) {
            $customers = array_values(array_filter(
                $customers,
                fn($c) => !in_array((int)$c['customerId'], $excludedIds, true)
            ));
        }
        $recipientsCount = count($customers);
        $explicitCustomerIdsJson = (!empty($excludedIds) || $scope === 'filtered')
            ? json_encode(array_map(fn($c) => (int)$c['customerId'], $customers))
            : null;

        // Fetch tenant name for SMS/WhatsApp signature
        $stTenant = $db->prepare("SELECT `tenant_name` FROM `tenants` WHERE `tenant_id` = :tid LIMIT 1");
        $stTenant->execute(['tid' => $tenantId]);
        $ispName = trim((string)($stTenant->fetchColumn() ?: 'Broadband Support'));

        $etaText = $etaRestoreAt ? ("\nEst. Restore: " . date('d M, h:i A', strtotime($etaRestoreAt))) : '';
        $prefixTag = ($severity === 'outage') ? '[OUTAGE ALERT]' : '[MAINTENANCE]';
        $channelText = "{$prefixTag} {$title}\n{$message}{$etaText}\n- {$ispName}";

        $smsSent = 0;
        $smsFailed = 0;
        $smsNote = null;
        if ($sendSms) {
            $callerId = (int)($user['user_id'] ?? 0);
            if (!HierarchySecurityService::hasPermission($callerId, 'can_send_sms') && !HierarchySecurityService::isIspAdmin($user)) {
                $smsNote = 'SMS skipped: permission not granted';
            } elseif (!TenantsController::isFeatureEnabled($db, $tenantId, 'sms_enabled', true)) {
                $smsNote = 'SMS feature is disabled';
            } else {
                $uniquePhones = [];
                foreach ($customers as $c) {
                    $clean = SmsService::formatPhoneNumber($c['phone'], '880');
                    if ($clean !== '' && strlen($clean) >= 11) {
                        $uniquePhones[$clean] = true;
                    }
                }
                $phoneList = array_keys($uniquePhones);
                if (!empty($phoneList)) {
                    $smsRes = SmsService::sendBulk($db, $tenantId, $phoneList, $channelText, 'alert');
                    $smsSent = (int)($smsRes['sent'] ?? 0);
                    $smsFailed = (int)($smsRes['failed'] ?? 0);
                    if ($smsSent === 0 && !empty($smsRes['results'][0]['error'])) {
                        $smsNote = $smsRes['results'][0]['error'];
                    }
                } else {
                    $smsNote = 'No valid customer mobile numbers in target group';
                }
            }
        }

        $waQueued = 0;
        $waSkipped = 0;
        $waNote = null;
        if ($sendWhatsapp) {
            $waCfg = WhatsappService::getTenantConfig($db, $tenantId, false);
            if (($waCfg['deliveryMode'] ?? 'disabled') === 'disabled') {
                $waNote = 'WhatsApp delivery is disabled in settings';
            } else {
                $seenWaPhones = [];
                foreach ($customers as $c) {
                    $clean = WhatsappService::formatPhone($c['phone']);
                    if ($clean === '' || strlen($clean) < 10 || isset($seenWaPhones[$clean])) {
                        continue;
                    }
                    $seenWaPhones[$clean] = true;
                    $enq = WhatsappService::enqueueCustomerNotification(
                        $db,
                        $tenantId,
                        $clean,
                        $c['fullName'],
                        $channelText,
                        'outage_broadcast',
                        false
                    );
                    if (!empty($enq['success'])) {
                        $waQueued++;
                    } else {
                        $waSkipped++;
                        if ($waNote === null && !empty($enq['error'])) {
                            $waNote = $enq['error'];
                        }
                    }
                }
                if ($waQueued > 0) {
                    try {
                        WhatsappService::processQueue($db, min(15, $waQueued));
                    } catch (\Throwable $e) {}
                }
            }
        }

        try {
            $ins = $db->prepare("INSERT INTO `customer_app_notifications` (
                    `tenant_id`, `sender_user_id`, `title`, `message`, `notice_type`, `severity`,
                    `target_scope`, `target_area_id`, `target_sub_area_id`, `target_device_id`, `target_reseller_id`, `target_customer_ids`,
                    `show_banner`, `eta_restore_at`, `recipients_count`, `sms_sent_count`, `wa_queued_count`,
                    `is_active`, `expires_at`, `created_at`
                ) VALUES (
                    :tid, :uid, :title, :msg, 'maintenance', :sev,
                    :scope, :aid, :said, :did, :rid, :cids,
                    :banner, :eta, :rcnt, :scnt, :wcnt,
                    :active, :exp, NOW()
                )");
            $ins->execute([
                'tid' => $tenantId,
                'uid' => (int)($user['user_id'] ?? 0),
                'title' => $title,
                'msg' => $message,
                'sev' => $severity,
                'scope' => $scope,
                'aid' => $areaId,
                'said' => $subAreaId,
                'did' => $deviceId,
                'rid' => $resellerId,
                'cids' => $explicitCustomerIdsJson,
                'banner' => $sendPortalBanner ? 1 : 0,
                'eta' => $etaRestoreAt,
                'rcnt' => $recipientsCount,
                'scnt' => $smsSent,
                'wcnt' => $waQueued,
                'active' => $sendPortalBanner ? 1 : 0,
                'exp' => $expiresAt,
            ]);
            $broadcastId = (int)$db->lastInsertId();

            try {
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $user['user_id'] ?? null,
                    'log_type' => 'network_task',
                    'action' => 'outage_broadcast',
                    'module' => 'network',
                    'target_id' => (string)$broadcastId,
                    'target_type' => 'broadcast',
                    'description' => "Sent {$severity} broadcast '{$title}' to {$targetLabel} ({$recipientsCount} customers, {$smsSent} SMS, {$waQueued} WhatsApp)",
                ]);
            } catch (\Throwable $e) {}

            Response::json([
                'success' => true,
                'id' => $broadcastId,
                'message' => 'Outage & maintenance broadcast published.',
                'summary' => [
                    'targetLabel' => $targetLabel,
                    'recipientsCount' => $recipientsCount,
                    'portalBannerActive' => $sendPortalBanner,
                    'smsSent' => $smsSent,
                    'smsFailed' => $smsFailed,
                    'smsNote' => $smsNote,
                    'waQueued' => $waQueued,
                    'waSkipped' => $waSkipped,
                    'waNote' => $waNote,
                ],
            ], 201);
        } catch (\Throwable $e) {
            error_log('OutageBroadcastController::create error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /outage-broadcasts/{id}/resolve
     */
    public static function resolve(string $id): void {
        [$user, $tenantId, $db] = self::requireAdminTenant();
        CustomerNotificationsService::ensureTables($db);

        $bid = (int)$id;
        $stmt = $db->prepare("SELECT * FROM `customer_app_notifications` WHERE `id` = :id AND `tenant_id` = :tid LIMIT 1");
        $stmt->execute(['id' => $bid, 'tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            Response::error('Broadcast alert not found.', 404);
            return;
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $sendRestoredNotice = !empty($data['sendRestoredNotice']);

        $upd = $db->prepare("UPDATE `customer_app_notifications`
            SET `resolved_at` = NOW(), `show_banner` = 0, `is_active` = 0
            WHERE `id` = :id AND `tenant_id` = :tid");
        $upd->execute(['id' => $bid, 'tid' => $tenantId]);

        $smsSent = 0;
        $waQueued = 0;
        if ($sendRestoredNotice) {
            $restoredMsg = trim((string)($data['restoredMessage'] ?? ''));
            if ($restoredMsg === '') {
                $restoredMsg = "Service has been restored for \"{$row['title']}\". Thank you for your patience.";
            }
            $restoredTitle = 'Service Restored: ' . $row['title'];

            $ins = $db->prepare("INSERT INTO `customer_app_notifications` (
                    `tenant_id`, `sender_user_id`, `title`, `message`, `notice_type`, `severity`,
                    `target_scope`, `target_area_id`, `target_sub_area_id`, `target_device_id`,
                    `show_banner`, `is_active`, `expires_at`, `created_at`
                ) VALUES (
                    :tid, :uid, :title, :msg, 'info', 'info',
                    :scope, :aid, :said, :did,
                    0, 1, DATE_ADD(NOW(), INTERVAL 12 HOUR), NOW()
                )");
            $ins->execute([
                'tid' => $tenantId,
                'uid' => (int)($user['user_id'] ?? 0),
                'title' => substr($restoredTitle, 0, 140),
                'msg' => $restoredMsg,
                'scope' => $row['target_scope'],
                'aid' => $row['target_area_id'],
                'said' => $row['target_sub_area_id'],
                'did' => $row['target_device_id'],
            ]);

            if (!empty($data['notifySms']) || !empty($data['notifyWhatsapp'])) {
                $customers = self::resolveTargetCustomers(
                    $db,
                    $tenantId,
                    (string)$row['target_scope'],
                    !empty($row['target_area_id']) ? (int)$row['target_area_id'] : null,
                    !empty($row['target_sub_area_id']) ? (int)$row['target_sub_area_id'] : null,
                    !empty($row['target_device_id']) ? (int)$row['target_device_id'] : null
                );

                $stTenant = $db->prepare("SELECT `tenant_name` FROM `tenants` WHERE `tenant_id` = :tid LIMIT 1");
                $stTenant->execute(['tid' => $tenantId]);
                $ispName = trim((string)($stTenant->fetchColumn() ?: 'Broadband Support'));
                $txt = "[SERVICE RESTORED] {$row['title']}\n{$restoredMsg}\n- {$ispName}";

                if (!empty($data['notifySms']) && TenantsController::isFeatureEnabled($db, $tenantId, 'sms_enabled', true)) {
                    $phones = [];
                    foreach ($customers as $c) {
                        $clean = SmsService::formatPhoneNumber($c['phone'], '880');
                        if ($clean !== '' && strlen($clean) >= 11) {
                            $phones[$clean] = true;
                        }
                    }
                    if (!empty($phones)) {
                        $resSms = SmsService::sendBulk($db, $tenantId, array_keys($phones), $txt, 'alert');
                        $smsSent = (int)($resSms['sent'] ?? 0);
                    }
                }

                if (!empty($data['notifyWhatsapp'])) {
                    $waCfg = WhatsappService::getTenantConfig($db, $tenantId, false);
                    if (($waCfg['deliveryMode'] ?? 'disabled') !== 'disabled') {
                        $seenWa = [];
                        foreach ($customers as $c) {
                            $clean = WhatsappService::formatPhone($c['phone']);
                            if ($clean === '' || strlen($clean) < 10 || isset($seenWa[$clean])) {
                                continue;
                            }
                            $seenWa[$clean] = true;
                            $enq = WhatsappService::enqueueCustomerNotification($db, $tenantId, $clean, $c['fullName'], $txt, 'outage_restored', false);
                            if (!empty($enq['success'])) {
                                $waQueued++;
                            }
                        }
                        if ($waQueued > 0) {
                            try {
                                WhatsappService::processQueue($db, min(15, $waQueued));
                            } catch (\Throwable $e) {}
                        }
                    }
                }
            }
        }

        Response::json([
            'success' => true,
            'message' => 'Alert marked as resolved and cleared from Customer Portal.',
            'smsSent' => $smsSent,
            'waQueued' => $waQueued,
        ]);
    }

    /**
     * DELETE /outage-broadcasts/{id}
     */
    public static function delete(string $id): void {
        [$user, $tenantId, $db] = self::requireAdminTenant();
        CustomerNotificationsService::ensureTables($db);

        $bid = (int)$id;
        $stmt = $db->prepare("UPDATE `customer_app_notifications` SET `is_active` = 0, `show_banner` = 0 WHERE `id` = :id AND `tenant_id` = :tid");
        $stmt->execute(['id' => $bid, 'tid' => $tenantId]);

        Response::json([
            'success' => true,
            'message' => 'Broadcast removed.',
        ]);
    }
}
