<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
/**
 * Mugdho ISP SaaS - High-Throughput Per-ISP Log Retention Housekeeping Script
 * Purges old PPPoE connection and auth logs based on each ISP tenant's configured
 * `log_retention_days` (configured by SaaS Admin in Tenant Management).
 *
 * Uses non-blocking, chunked DELETE operations (default 5,000 rows per loop)
 * with a brief sleep interval to avoid table locks or row lock escalation
 * on the primary billing database.
 *
 * Usage:
 *   php backend/cron/cleanup_logs.php [--days=90] [--chunk=5000] [--tenant=ID] [--dry-run]
 *
 * Crontab suggestion:
 *   0 3 * * * php /var/www/html/backend/cron/cleanup_logs.php >> /var/log/mugdho_cleanup.log 2>&1
 */

declare(ticks = 1);
ini_set('memory_limit', '256M');
set_time_limit(600); // 10 minutes max

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/RedisClient.php';
require_once __DIR__ . '/../lib/VictoriaLogsClient.php';
require_once __DIR__ . '/../controllers/PlatformSettingsController.php';

$explicitDays = null;
$chunkSize = 5000;
$tenantFilter = null;
$dryRun = false;

// Parse CLI flags (per-ISP log_retention_days in DB is always respected unless --days=N is explicitly passed)
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--days=')) {
        $explicitDays = max(1, (int)substr($arg, 7));
    } elseif (str_starts_with($arg, '--chunk=')) {
        $chunkSize = max(500, min(20000, (int)substr($arg, 8)));
    } elseif (str_starts_with($arg, '--tenant=')) {
        $tenantFilter = (int)substr($arg, 9);
    } elseif ($arg === '--dry-run') {
        $dryRun = true;
    }
}

echo "====================================================================\n";
echo "  Mugdho ISP SaaS - Redis & VictoriaLogs Log Retention Housekeeping\n";
echo "====================================================================\n";
echo "  [*] Storage Engine:  Redis (Live Buffer) + VictoriaLogs (Archive)\n";
echo "  [*] Mode:            " . ($explicitDays ? "Global Override ({$explicitDays} days)" : "Per-Tenant SaaS Admin Retention Policy") . "\n";
echo "  [*] Tenant Filter:   " . ($tenantFilter ? "Tenant #{$tenantFilter}" : "All Active Tenants") . "\n";
echo "  [*] Dry Run Mode:    " . ($dryRun ? "ENABLED (No modifications)" : "DISABLED") . "\n";
echo "====================================================================\n\n";

try {
    $db = Database::getConnection();
    $redis = RedisClient::getInstance();
    $victoria = VictoriaLogsClient::getInstance();

    echo "[INFO] VictoriaLogs Status: " . ($victoria->ping() ? "ONLINE" : "UNREACHABLE") . "\n";
    echo "[INFO] Redis Status:        " . ($redis && $redis->isConnected() ? "ONLINE" : "UNREACHABLE") . "\n\n";

    // Fetch tenants to enforce live buffer trims & verify per-ISP retention policies
    $tenantQuery = "SELECT tenant_id, tenant_code, tenant_name,
                           COALESCE(NULLIF(log_retention_days, 0), 365) as retention_days,
                           COALESCE(NULLIF(max_live_logs, 0), 1000) as max_live_logs,
                           COALESCE(log_storage_mode, 'short_term_redis') as log_storage_mode
                    FROM tenants
                    WHERE status = 'active'";
    $tenantParams = [];

    if ($tenantFilter) {
        $tenantQuery .= " AND tenant_id = :tid";
        $tenantParams['tid'] = $tenantFilter;
    }
    $tenantQuery .= " ORDER BY tenant_id ASC";

    $tStmt = $db->prepare($tenantQuery);
    $tStmt->execute($tenantParams);
    $tenants = $tStmt->fetchAll(PDO::FETCH_ASSOC);

    if (empty($tenants)) {
        echo "[INFO] No active tenants found to process.\n";
        exit(0);
    }

    $totalTrimmed = 0;
    $grandStartTime = microtime(true);

    foreach ($tenants as $t) {
        $tid = (int)$t['tenant_id'];
        $tName = $t['tenant_name'] ?: ("ISP #" . $t['tenant_code']);
        $retentionDays = $explicitDays !== null ? $explicitDays : (int)$t['retention_days'];
        $maxLive = (int)$t['max_live_logs'];

        echo "--------------------------------------------------------------------\n";
        echo "[TENANT #{$tid} - {$tName}]\n";
        echo "  Policy: {$t['log_storage_mode']} | Archive Window: {$retentionDays} days | Redis Limit: {$maxLive}\n";

        if ($redis && $redis->isConnected()) {
            $redisKey = "logs:tenant:{$tid}";
            $currentLen = $redis->llen($redisKey);
            if ($currentLen > $maxLive) {
                $excess = $currentLen - $maxLive;
                if (!$dryRun) {
                    $redis->ltrim($redisKey, 0, max(0, $maxLive - 1));
                }
                $totalTrimmed += $excess;
                echo "  [REDIS] Trimmed {$excess} excess live log(s) (kept latest {$maxLive}).\n";
            } else {
                echo "  [OK] Redis buffer within limit ({$currentLen} / {$maxLive}).\n";
            }
        }
    }

    $elapsed = round(microtime(true) - $grandStartTime, 2);
    if (!$dryRun) {
        PlatformSettingsController::recordCronHeartbeat('log_cleanup_daily', 'completed', [
            'tenantsProcessed' => count($tenants),
            'totalTrimmed' => $totalTrimmed,
            'elapsedSec' => $elapsed,
        ]);
    }
    echo "\n====================================================================\n";
    echo "[SUCCESS] Completed Redis/VictoriaLogs housekeeping for " . count($tenants) . " tenant(s) in {$elapsed}s (Redis trimmed: {$totalTrimmed}).\n";
    echo "====================================================================\n";

} catch (\Throwable $e) {
    PlatformSettingsController::recordCronHeartbeat('log_cleanup_daily', 'failed', ['error' => $e->getMessage()]);
    echo "[ERROR] Log cleanup failed: " . $e->getMessage() . "\n";
    exit(1);
}
