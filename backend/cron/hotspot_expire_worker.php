<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
/**
 * Mugdho ISP SaaS - Zero-Load Hotspot Voucher Expiry & Usage Worker
 *
 * Modes:
 *   Default (1-minute cron): Fast indexed DB check for due ACTIVE vouchers (expires_at <= NOW()).
 *     Exits immediately with 0 MikroTik connections when nothing is due.
 *   --sync-usage (5-minute cron): Full usage/first-login sync and expired router cleanup
 *     for active tenants that currently have UNUSED/ACTIVE vouchers or recent expiries.
 */

ini_set('memory_limit', '128M');
set_time_limit(90);

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/HotspotService.php';
require_once __DIR__ . '/../controllers/TenantsController.php';

$syncUsage = in_array('--sync-usage', $argv, true);
$lockKey = $syncUsage ? 'mugdho_hotspot_usage_sync' : 'mugdho_hotspot_fast_expire';

$db = Database::getConnection();
$lockFilePath = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . $lockKey . '.lock';
$lockFp = @fopen($lockFilePath, 'c');
if ($lockFp && !@flock($lockFp, LOCK_EX | LOCK_NB)) {
    exit(0);
}

$lockStmt = $db->prepare('SELECT GET_LOCK(:lname, 0)');
$lockStmt->execute(['lname' => $lockKey]);
if ((int)$lockStmt->fetchColumn() !== 1) {
    if ($lockFp) {
        @flock($lockFp, LOCK_UN);
        @fclose($lockFp);
    }
    exit(0);
}

register_shutdown_function(static function () use ($db, $lockKey, $lockFp): void {
    try {
        $db->prepare('SELECT RELEASE_LOCK(:lname)')->execute(['lname' => $lockKey]);
    } catch (\Throwable $e) {}
    if ($lockFp) {
        @flock($lockFp, LOCK_UN);
        @fclose($lockFp);
    }
});

try {
    HotspotService::ensureSchema($db);
    $fast = HotspotService::expireDueVouchersFast($db);
    if (($fast['expired'] ?? 0) > 0) {
        echo '[' . date('Y-m-d H:i:s') . "] Fast Hotspot Expiry: {$fast['expired']} voucher(s) expired across {$fast['routersConnected']} router(s).\n";
    }

    if ($syncUsage) {
        // Only query tenants that actually have pending/active/recently-expired Hotspot vouchers (zero work otherwise)
        $tenantIds = $db->query("SELECT DISTINCT v.tenant_id
            FROM hotspot_vouchers v
            JOIN tenants t ON t.tenant_id = v.tenant_id AND t.status = 'active'
            WHERE v.status IN ('UNUSED', 'ACTIVE')
               OR (v.status = 'EXPIRED' AND v.expires_at >= DATE_SUB(NOW(), INTERVAL 48 HOUR))")
            ->fetchAll(PDO::FETCH_COLUMN) ?: [];

        $totalActivated = 0;
        $totalExpired = 0;
        foreach ($tenantIds as $tidRaw) {
            $tid = (int)$tidRaw;
            if (!TenantsController::isFeatureEnabled($db, $tid, 'hotspot_enabled', false)) {
                continue;
            }
            $res = HotspotService::syncRouterVouchersUsageAndExpiry($db, $tid);
            $totalActivated += (int)($res['activated'] ?? 0);
            $totalExpired += (int)($res['expired'] ?? 0);
        }
        if ($totalActivated > 0 || $totalExpired > 0) {
            echo '[' . date('Y-m-d H:i:s') . "] Hotspot Usage Sync: activated={$totalActivated}, expired={$totalExpired}.\n";
        }
    }
    exit(0);
} catch (\Throwable $e) {
    echo '[' . date('Y-m-d H:i:s') . '] Hotspot worker error: ' . $e->getMessage() . "\n";
    exit(1);
}
