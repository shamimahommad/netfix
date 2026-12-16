<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
/**
 * Mugdho ISP SaaS - WhatsApp Queue & NOC Device Health Worker (CLI Cron)
 *
 * Responsibilities:
 *   1. Probes active/offline routers & OLTs only for tenants with NOC group alerts enabled,
 *      updating `device_alert_states` with anti-flap debounce and queueing DOWN / RECOVERY alerts.
 *   2. Drains `whatsapp_message_queue`:
 *      - Master NOC alerts first (minimal delay)
 *      - Tenant customer notifications with Anti-Ban random delay spacing + daily limit enforcement.
 */

declare(ticks = 1);
ini_set('memory_limit', '256M');
set_time_limit(240);

$lockFile = sys_get_temp_dir() . '/mugdho_wa_worker.lock';
$lockFp = @fopen($lockFile, 'c+');
if ($lockFp && !@flock($lockFp, LOCK_EX | LOCK_NB)) {
    exit(0);
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/WhatsappService.php';

try {
    $db = Database::getConnection();
    WhatsappService::ensureTables($db);
    $saas = WhatsappService::getSaasConfig($db, false);

    // 1. Check Devices for NOC Group Alerts when enabled & tenants have mapped groups
    if ($saas['isEnabled'] && $saas['deviceAlertsEnabled']) {
        $devStmt = $db->query("
            SELECT
                d.`network_device_id`,
                d.`tenant_id`,
                d.`device_name`,
                d.`device_type`,
                d.`management_ip`,
                d.`vpn_ip`,
                d.`connection_mode`,
                d.`management_port`,
                d.`winbox_port`,
                d.`web_port`,
                d.`status`
            FROM `network_devices` d
            INNER JOIN `saas_whatsapp_tenant_groups` g ON g.`tenant_id` = d.`tenant_id`
            WHERE g.`alerts_enabled` = 1
              AND g.`group_id` != ''
              AND d.`status` IN ('active', 'offline', 'auth_failed')
        ");
        $devices = $devStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        foreach ($devices as $dev) {
            $mode = strtolower((string)($dev['connection_mode'] ?? 'direct'));
            $ip = ($mode === 'vpn_tunnel' && !empty($dev['vpn_ip'])) ? $dev['vpn_ip'] : ($dev['management_ip'] ?? '');
            $ip = trim((string)$ip);
            if ($ip === '') continue;

            $dtype = strtolower((string)($dev['device_type'] ?? 'router'));
            $ports = [];
            if (!empty($dev['management_port'])) $ports[] = (int)$dev['management_port'];
            if (!empty($dev['winbox_port'])) $ports[] = (int)$dev['winbox_port'];
            if (!empty($dev['web_port'])) $ports[] = (int)$dev['web_port'];
            if ($dtype === 'olt') {
                $ports = array_merge($ports, [23, 22, 80, 443]);
            } else {
                $ports = array_merge($ports, [8728, 8291, 80]);
            }
            $ports = array_values(array_unique(array_filter($ports, fn($p) => $p > 0 && $p <= 65535)));

            $isOnline = false;
            foreach (array_slice($ports, 0, 3) as $port) {
                $conn = @fsockopen($ip, $port, $errno, $errstr, 1.2);
                if (is_resource($conn)) {
                    fclose($conn);
                    $isOnline = true;
                    break;
                }
            }

            WhatsappService::evaluateDeviceHealth($db, $dev, $isOnline);
        }
        unset($devices);
    }

    // 2. Drain WhatsApp Queue with Anti-Ban random spacing
    $res = WhatsappService::processQueue($db, 20);
    echo "[" . date('Y-m-d H:i:s') . "] WhatsApp Worker Done: sent={$res['sent']}, failed={$res['failed']}, noc={$res['nocCount']}, customer={$res['customerCount']}\n";
} catch (Throwable $e) {
    error_log('whatsapp_worker error: ' . $e->getMessage());
    exit(1);
} finally {
    if ($lockFp) {
        @flock($lockFp, LOCK_UN);
        @fclose($lockFp);
    }
}
