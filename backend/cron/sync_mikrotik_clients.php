<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
/**
 * Mugdho ISP SaaS - Non-blocking Background MikroTik Customer Sync Worker
 * Pushes PPPoE secrets/profiles/comments/status to MikroTik with live Redis/file
 * progress updates, then immediately reconciles active online sessions.
 *
 * Usage:
 *   php sync_mikrotik_clients.php {deviceId}
 */

declare(ticks = 1);
ini_set('memory_limit', '512M');
set_time_limit(600);

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/RedisClient.php';
require_once __DIR__ . '/../lib/MikrotikSyncService.php';

$deviceId = null;
foreach ($argv ?? [] as $arg) {
    if (is_numeric($arg) && (int)$arg > 0) {
        $deviceId = (int)$arg;
    } elseif (str_starts_with($arg, '--device=')) {
        $deviceId = (int)substr($arg, 9);
    }
}

if (!$deviceId) {
    error_log('[MIKROTIK CLIENT SYNC] Error: No deviceId provided');
    exit(1);
}

$statusKey = 'mikrotik:client_sync:' . $deviceId;
$statusFile = __DIR__ . '/../cache/mikrotik_client_sync_' . $deviceId . '.json';
$startTime = microtime(true);

$writeStatus = function (string $status, string $step, array $extra = []) use ($statusKey, $statusFile, $deviceId, $startTime): void {
    $payload = array_merge([
        'deviceId' => $deviceId,
        'status' => $status, // 'running' | 'completed' | 'failed'
        'step' => $step,
        'startedAt' => (int)round($startTime),
        'updatedAt' => time(),
        'durationSeconds' => round(microtime(true) - $startTime, 1),
    ], $extra);
    RedisClient::cacheSet($statusKey, json_encode($payload) ?: '{}', 600, $statusFile);
};

$api = null;

try {
    $db = Database::getConnection();

    $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id LIMIT 1");
    $stmt->execute(['id' => $deviceId]);
    $router = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$router) {
        $writeStatus('failed', 'Router not found', [
            'error' => 'Selected router could not be found.',
            'finishedAt' => time(),
        ]);
        exit(1);
    }

    $tenantId = (int)($router['tenant_id'] ?? 0);
    $deviceName = (string)($router['device_name'] ?? ('Router #' . $deviceId));

    $cntStmt = $db->prepare("SELECT COUNT(*) FROM customer_network_accounts WHERE network_device_id = :did AND protocol = 'pppoe' AND username IS NOT NULL AND username != ''");
    $cntStmt->execute(['did' => $deviceId]);
    $expectedTotal = (int)$cntStmt->fetchColumn();

    $writeStatus('running', "Connecting to {$deviceName}...", [
        'deviceName' => $deviceName,
        'totalClients' => $expectedTotal,
        'processed' => 0,
        'createdCount' => 0,
        'updatedCount' => 0,
        'unchangedCount' => 0,
        'syncedCount' => 0,
        'onlineCount' => 0,
        'percentage' => 0,
        'currentUsername' => null,
    ]);

    $api = MikrotikSyncService::connect($router, 8, true);
    if (!$api) {
        $writeStatus('failed', 'Router connection failed', [
            'deviceName' => $deviceName,
            'totalClients' => $expectedTotal,
            'error' => "Could not connect to {$deviceName}. Please check router IP, API port, and credentials.",
            'finishedAt' => time(),
        ]);
        exit(1);
    }

    $result = MikrotikSyncService::syncAllRouterCustomers(
        $db,
        $router,
        $api,
        $tenantId,
        function (array $progress) use ($writeStatus, $deviceName): void {
            $writeStatus('running', $progress['step'] ?? 'Syncing customers to router...', array_merge($progress, [
                'deviceName' => $deviceName,
            ]));
        }
    );

    try {
        $api->disconnect();
    } catch (\Throwable $ignored) {}
    $api = null;

    $totalClients = (int)($result['totalClients'] ?? $expectedTotal);
    $createdCount = (int)($result['createdCount'] ?? 0);
    $updatedCount = (int)($result['updatedCount'] ?? 0);
    $unchangedCount = (int)($result['unchangedCount'] ?? max(0, $totalClients - $createdCount - $updatedCount));
    $syncedCount = (int)($result['syncedCount'] ?? ($createdCount + $updatedCount));

    $writeStatus('running', 'Syncing live active sessions from router...', [
        'deviceName' => $deviceName,
        'totalClients' => $totalClients,
        'processed' => $totalClients,
        'createdCount' => $createdCount,
        'updatedCount' => $updatedCount,
        'unchangedCount' => $unchangedCount,
        'syncedCount' => $syncedCount,
        'onlineCount' => 0,
        'percentage' => 96,
        'currentUsername' => null,
    ]);

    $sessionResult = MikrotikSyncService::syncAllActiveSessions($db, $tenantId, $deviceId, 'reconcile');
    $onlineCount = (int)($sessionResult['totalActive'] ?? 0);

    try {
        RedisClient::invalidateTenantScope($tenantId, ['network', 'dash']);
    } catch (\Throwable $ignored) {}

    $summaryMsg = $syncedCount === 0
        ? "All {$totalClients} customers are already synced ({$onlineCount} online)."
        : "{$syncedCount} of {$totalClients} customers synced ({$createdCount} new, {$updatedCount} updated, {$onlineCount} online).";

    $writeStatus('completed', $summaryMsg, [
        'deviceName' => $deviceName,
        'totalClients' => $totalClients,
        'processed' => $totalClients,
        'createdCount' => $createdCount,
        'updatedCount' => $updatedCount,
        'unchangedCount' => $unchangedCount,
        'syncedCount' => $syncedCount,
        'onlineCount' => $onlineCount,
        'percentage' => 100,
        'currentUsername' => null,
        'message' => $summaryMsg,
        'finishedAt' => time(),
    ]);
} catch (\Throwable $e) {
    error_log('[MIKROTIK CLIENT SYNC] Error for device ' . $deviceId . ': ' . $e->getMessage());
    if ($api !== null) {
        try {
            $api->disconnect();
        } catch (\Throwable $ignored) {}
    }
    $writeStatus('failed', 'Customer sync interrupted', [
        'error' => 'Synchronization could not be completed. Please verify router connectivity and try again.',
        'finishedAt' => time(),
    ]);
    exit(1);
}
