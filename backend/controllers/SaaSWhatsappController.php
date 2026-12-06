<?php
/**
 * Mugdho ISP SaaS - SaaS Admin Master WhatsApp & NOC Group Mapping Controller
 * Strictly restricted to SaaS Super Admin.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/WhatsappService.php';

class SaaSWhatsappController {
    private static function requireSaasAdmin(): array {
        $user = AuthMiddleware::requireAuth();
        $isSaas = ($user['role'] ?? '') === 'saas_admin' || ($user['user_type'] ?? '') === 'saas';
        if (!$isSaas) {
            Response::error('Forbidden: Platform Administrator access required', 403);
        }
        return [$user, Database::getConnection()];
    }

    public static function overview(): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);

        try {
            $cfg = WhatsappService::getSaasConfig($db, false);

            // Sync live master session status if gateway URL is present
            if ($cfg['gatewayConfigured']) {
                $live = WhatsappService::getSessionLiveStatus($db, $cfg['masterSessionName']);
                $liveStatus = $live['status'] ?? 'disconnected';
                $livePhone = $live['phone'] ?? null;
                if ($liveStatus !== $cfg['masterStatus'] || ($livePhone && $livePhone !== $cfg['masterPhone'])) {
                    $up = $db->prepare("UPDATE `saas_whatsapp_config` SET `master_status` = :st, `master_phone` = COALESCE(:ph, `master_phone`) WHERE `id` = 1");
                    $up->execute(['st' => $liveStatus, 'ph' => $livePhone]);
                    $cfg['masterStatus'] = $liveStatus;
                    if ($livePhone) $cfg['masterPhone'] = $livePhone;
                }
            }

            // Tenants + mapped NOC group alerts
            $tStmt = $db->query("
                SELECT
                    t.`tenant_id`,
                    t.`tenant_name`,
                    t.`tenant_code` AS company_code,
                    t.`status`,
                    g.`group_id`,
                    g.`group_name`,
                    COALESCE(g.`alerts_enabled`, 1) AS alerts_enabled,
                    COALESCE(g.`notify_router_down`, 1) AS notify_router_down,
                    COALESCE(g.`notify_olt_down`, 1) AS notify_olt_down,
                    COALESCE(g.`notify_recovery`, 1) AS notify_recovery,
                    tw.`delivery_mode` AS tenant_wa_mode,
                    tw.`qr_status` AS tenant_qr_status,
                    tw.`sent_today` AS tenant_sent_today
                FROM `tenants` t
                LEFT JOIN `saas_whatsapp_tenant_groups` g ON g.`tenant_id` = t.`tenant_id`
                LEFT JOIN `tenant_whatsapp_configs` tw ON tw.`tenant_id` = t.`tenant_id`
                ORDER BY t.`tenant_name` ASC
            ");
            $tenantRows = $tStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $tenants = array_map(function ($r) {
                return [
                    'tenantId' => (string)$r['tenant_id'],
                    'tenantName' => (string)$r['tenant_name'],
                    'companyCode' => (string)($r['company_code'] ?? ''),
                    'status' => (string)($r['status'] ?? 'active'),
                    'groupId' => (string)($r['group_id'] ?? ''),
                    'groupName' => (string)($r['group_name'] ?? ''),
                    'alertsEnabled' => !empty($r['alerts_enabled']),
                    'notifyRouterDown' => !empty($r['notify_router_down']),
                    'notifyOltDown' => !empty($r['notify_olt_down']),
                    'notifyRecovery' => !empty($r['notify_recovery']),
                    'tenantWaMode' => (string)($r['tenant_wa_mode'] ?? 'disabled'),
                    'tenantQrStatus' => (string)($r['tenant_qr_status'] ?? 'disconnected'),
                    'tenantSentToday' => (int)($r['tenant_sent_today'] ?? 0),
                ];
            }, $tenantRows);

            // Recent NOC group alert logs
            $lStmt = $db->query("
                SELECT
                    q.`id`,
                    q.`tenant_id`,
                    t.`tenant_name`,
                    q.`recipient`,
                    q.`message_type`,
                    q.`message_body`,
                    q.`status`,
                    q.`error_reason`,
                    q.`sent_at`,
                    q.`created_at`
                FROM `whatsapp_message_queue` q
                LEFT JOIN `tenants` t ON t.`tenant_id` = q.`tenant_id`
                WHERE q.`channel_scope` = 'master_noc'
                ORDER BY q.`id` DESC
                LIMIT 50
            ");
            $logRows = $lStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $logs = array_map(function ($l) {
                return [
                    'id' => (int)$l['id'],
                    'tenantName' => (string)($l['tenant_name'] ?: 'System'),
                    'recipient' => (string)$l['recipient'],
                    'messageType' => (string)$l['message_type'],
                    'messageBody' => (string)$l['message_body'],
                    'status' => (string)$l['status'],
                    'errorReason' => $l['error_reason'] ?: null,
                    'sentAt' => $l['sent_at'],
                    'createdAt' => (string)$l['created_at'],
                ];
            }, $logRows);

            Response::json([
                'success' => true,
                'data' => [
                    'config' => $cfg,
                    'tenants' => $tenants,
                    'logs' => $logs,
                ],
            ]);
        } catch (Throwable $e) {
            error_log('SaaSWhatsappController::overview error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function saveConfig(): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $gatewayDriver = ($data['gatewayDriver'] ?? 'standard') === 'extended' ? 'extended' : 'standard';
        $isEnabled = !empty($data['isEnabled']) ? 1 : 0;
        $deviceAlerts = isset($data['deviceAlertsEnabled']) ? (!empty($data['deviceAlertsEnabled']) ? 1 : 0) : 1;
        $sendRecovery = isset($data['sendRecoveryAlert']) ? (!empty($data['sendRecoveryAlert']) ? 1 : 0) : 1;
        $debounce = max(1, min(10, (int)($data['debounceFailures'] ?? 2)));
        $cooldown = max(1, min(1440, (int)($data['alertCooldownMinutes'] ?? 15)));
        $minDelay = max(2, min(60, (int)($data['antiBanMinDelaySec'] ?? 5)));
        $maxDelay = max($minDelay, min(120, (int)($data['antiBanMaxDelaySec'] ?? 12)));
        $dailyLimit = max(20, min(5000, (int)($data['defaultDailyLimit'] ?? 250)));

        $rawUrl = trim((string)($data['gatewayUrl'] ?? ''));
        $validUrl = WhatsappService::validateGatewayUrl($rawUrl);
        if ($validUrl === null) {
            Response::error('Please provide a valid HTTP or HTTPS service address.', 400);
            return;
        }

        $sets = [
            '`is_enabled` = :en',
            '`gateway_driver` = :drv',
            '`gateway_url_enc` = :gurl',
            '`device_alerts_enabled` = :da',
            '`debounce_failures` = :deb',
            '`alert_cooldown_minutes` = :cd',
            '`send_recovery_alert` = :rec',
            '`anti_ban_min_delay_sec` = :mnd',
            '`anti_ban_max_delay_sec` = :mxd',
            '`default_daily_limit` = :dlim',
        ];
        $params = [
            'en' => $isEnabled,
            'drv' => $gatewayDriver,
            'gurl' => $validUrl !== '' ? WhatsappService::encryptSecret($validUrl) : null,
            'da' => $deviceAlerts,
            'deb' => $debounce,
            'cd' => $cooldown,
            'rec' => $sendRecovery,
            'mnd' => $minDelay,
            'mxd' => $maxDelay,
            'dlim' => $dailyLimit,
        ];

        $newKey = trim((string)($data['gatewayApiKey'] ?? ''));
        if ($newKey !== '') {
            $sets[] = '`gateway_api_key_enc` = :gkey';
            $params['gkey'] = WhatsappService::encryptSecret($newKey);
        } elseif (!empty($data['clearApiKey'])) {
            $sets[] = '`gateway_api_key_enc` = NULL';
        }

        $sql = 'UPDATE `saas_whatsapp_config` SET ' . implode(', ', $sets) . ' WHERE `id` = 1';
        $db->prepare($sql)->execute($params);

        Response::json([
            'success' => true,
            'message' => 'WhatsApp platform configuration saved successfully.',
        ]);
    }

    public static function connectMaster(): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);
        $cfg = WhatsappService::getSaasConfig($db, false);

        $res = WhatsappService::ensureSessionStarted($db, $cfg['masterSessionName']);
        $st = $res['status'] ?? 'disconnected';
        $phone = $res['phone'] ?? null;

        $db->prepare("UPDATE `saas_whatsapp_config` SET `master_status` = :st, `master_phone` = COALESCE(:ph, `master_phone`) WHERE `id` = 1")
           ->execute(['st' => $st, 'ph' => $phone]);

        Response::json([
            'success' => !empty($res['ok']),
            'status' => $st,
            'phone' => $phone,
            'qrDataUri' => $res['qrDataUri'] ?? null,
            'message' => $res['message'] ?? ($st === 'connected' ? 'Master WhatsApp connected.' : 'Scan the QR code using WhatsApp Linked Devices.'),
        ]);
    }

    public static function disconnectMaster(): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);
        $cfg = WhatsappService::getSaasConfig($db, false);

        WhatsappService::disconnectSession($db, $cfg['masterSessionName']);
        $db->exec("UPDATE `saas_whatsapp_config` SET `master_status` = 'disconnected', `master_phone` = NULL WHERE `id` = 1");

        Response::json([
            'success' => true,
            'message' => 'Master WhatsApp session disconnected.',
        ]);
    }

    public static function listMasterGroups(): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);
        $groups = WhatsappService::fetchMasterGroups($db);
        Response::json([
            'success' => true,
            'data' => $groups,
        ]);
    }

    public static function saveTenantGroup(string $tenantId): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);

        $tid = (int)$tenantId;
        $chk = $db->prepare("SELECT `tenant_id` FROM `tenants` WHERE `tenant_id` = :tid LIMIT 1");
        $chk->execute(['tid' => $tid]);
        if (!$chk->fetchColumn()) {
            Response::error('ISP tenant not found.', 404);
            return;
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $groupId = trim((string)($data['groupId'] ?? ''));
        $groupName = substr(trim((string)($data['groupName'] ?? '')), 0, 190);
        $alertsEnabled = isset($data['alertsEnabled']) ? (!empty($data['alertsEnabled']) ? 1 : 0) : 1;
        $routerDown = isset($data['notifyRouterDown']) ? (!empty($data['notifyRouterDown']) ? 1 : 0) : 1;
        $oltDown = isset($data['notifyOltDown']) ? (!empty($data['notifyOltDown']) ? 1 : 0) : 1;
        $recovery = isset($data['notifyRecovery']) ? (!empty($data['notifyRecovery']) ? 1 : 0) : 1;

        $stmt = $db->prepare("
            INSERT INTO `saas_whatsapp_tenant_groups` (
                `tenant_id`, `group_id`, `group_name`, `alerts_enabled`,
                `notify_router_down`, `notify_olt_down`, `notify_recovery`
            ) VALUES (
                :tid, :gid, :gname, :ae, :rd, :od, :rec
            )
            ON DUPLICATE KEY UPDATE
                `group_id` = VALUES(`group_id`),
                `group_name` = VALUES(`group_name`),
                `alerts_enabled` = VALUES(`alerts_enabled`),
                `notify_router_down` = VALUES(`notify_router_down`),
                `notify_olt_down` = VALUES(`notify_olt_down`),
                `notify_recovery` = VALUES(`notify_recovery`)
        ");
        $stmt->execute([
            'tid' => $tid,
            'gid' => $groupId,
            'gname' => $groupName,
            'ae' => $alertsEnabled,
            'rd' => $routerDown,
            'od' => $oltDown,
            'rec' => $recovery,
        ]);

        Response::json([
            'success' => true,
            'message' => 'ISP NOC alert group saved successfully.',
        ]);
    }

    public static function testGroupAlert(string $tenantId): void {
        [$user, $db] = self::requireSaasAdmin();
        WhatsappService::ensureTables($db);

        $tid = (int)$tenantId;
        $stmt = $db->prepare("SELECT g.*, t.`tenant_name` FROM `saas_whatsapp_tenant_groups` g INNER JOIN `tenants` t ON t.`tenant_id` = g.`tenant_id` WHERE g.`tenant_id` = :tid LIMIT 1");
        $stmt->execute(['tid' => $tid]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row || trim((string)$row['group_id']) === '') {
            Response::error('Please assign a target WhatsApp group to this ISP first.', 400);
            return;
        }

        $msg = "🔔 *NOC ALERT TEST*\nISP: {$row['tenant_name']}\nGroup: " . ($row['group_name'] ?: $row['group_id']) . "\nDevice alerts are configured and ready.";
        $res = WhatsappService::sendMasterGroupAlert($db, $tid, (string)$row['group_id'], $msg, 'test', true);

        if (!empty($res['success'])) {
            Response::json(['success' => true, 'message' => 'Test alert delivered to the mapped group.']);
            return;
        }
        Response::error($res['error'] ?? 'Unable to deliver test alert right now.', 400);
    }
}
