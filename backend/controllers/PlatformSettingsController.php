<?php
/**
 * Mugdho ISP SaaS - Platform-Wide Syslog & Infrastructure Settings Controller
 * Stores SaaS Admin global settings in tenant_settings (tenant_id = 0).
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/RedisClient.php';
require_once __DIR__ . '/../lib/OltSyncService.php';

class PlatformSettingsController {

    /**
     * Read saved platform syslog settings from tenant_settings (tenant_id = 0).
     * Shared helper used by both SaaS Settings UI and MikroTik Syslog Setup engine.
     */
    public static function getSyslogConfig(?PDO $db = null): array {
        $conn = $db ?? Database::getConnection();
        $stmt = $conn->prepare(
            "SELECT setting_key, setting_value
             FROM tenant_settings
             WHERE tenant_id = 0 AND setting_key IN ('syslog_server_ip', 'syslog_server_port')"
        );
        $stmt->execute();
        $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $savedIp = trim((string)($rows['syslog_server_ip'] ?? ''));
        $savedPortRaw = trim((string)($rows['syslog_server_port'] ?? ''));
        $envPort = (int)(getenv('SYSLOG_PORT') ?: 514);
        $port = ($savedPortRaw !== '' && ctype_digit($savedPortRaw) && (int)$savedPortRaw >= 1 && (int)$savedPortRaw <= 65535)
            ? (int)$savedPortRaw
            : ($envPort > 0 ? $envPort : 514);

        return [
            'syslogServerIp' => $savedIp,
            'syslogServerPort' => $port,
        ];
    }

    /**
     * GET /saas/syslog-settings
     */
    public static function getSyslogSettings(): void {
        $user = AuthMiddleware::requireAuth();
        if (strtolower((string)($user['role'] ?? '')) !== 'saas_admin') {
            Response::error('Access restricted to SaaS Administrator', 403);
            return;
        }

        try {
            $config = self::getSyslogConfig();
            $envIp = trim((string)(getenv('SYSLOG_PUBLIC_IP') ?: getenv('SERVER_PUBLIC_IP') ?: ''));
            $detectedIp = $config['syslogServerIp'] !== ''
                ? $config['syslogServerIp']
                : ($envIp !== '' ? $envIp : ($_SERVER['SERVER_ADDR'] ?? ''));

            Response::json([
                'success' => true,
                'data' => [
                    'syslogServerIp' => $config['syslogServerIp'],
                    'syslogServerPort' => $config['syslogServerPort'],
                    'envServerIp' => $envIp,
                    'effectiveServerIp' => $detectedIp,
                ],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::getSyslogSettings error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/syslog-settings
     */
    public static function saveSyslogSettings(): void {
        $user = AuthMiddleware::requireAuth();
        if (strtolower((string)($user['role'] ?? '')) !== 'saas_admin') {
            Response::error('Access restricted to SaaS Administrator', 403);
            return;
        }

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $ip = trim((string)($body['syslogServerIp'] ?? ''));
        $port = isset($body['syslogServerPort']) ? (int)$body['syslogServerPort'] : 514;

        // Strip accidental :port suffix if admin pasted ip:port
        if ($ip !== '' && preg_match('/^([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+):[0-9]+$/', $ip, $m)) {
            $ip = $m[1];
        }

        if ($ip !== '' && !filter_var($ip, FILTER_VALIDATE_IP)) {
            Response::error('Please enter a valid IPv4 or IPv6 address (e.g. 10.10.11.253), or leave empty for automatic detection.', 400);
            return;
        }

        if ($port < 1 || $port > 65535) {
            Response::error('UDP Port must be between 1 and 65535.', 400);
            return;
        }

        try {
            $db = Database::getConnection();
            $stmt = $db->prepare(
                "INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
                 VALUES (0, :k, :v, NOW(), NOW())
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()"
            );

            $stmt->execute(['k' => 'syslog_server_ip', 'v' => $ip]);
            $stmt->execute(['k' => 'syslog_server_port', 'v' => (string)$port]);

            $updated = self::getSyslogConfig($db);
            $envIp = trim((string)(getenv('SYSLOG_PUBLIC_IP') ?: getenv('SERVER_PUBLIC_IP') ?: ''));
            $effectiveIp = $updated['syslogServerIp'] !== ''
                ? $updated['syslogServerIp']
                : ($envIp !== '' ? $envIp : ($_SERVER['SERVER_ADDR'] ?? ''));

            Response::json([
                'success' => true,
                'message' => $ip !== ''
                    ? "Syslog Server IP saved as {$ip}:{$updated['syslogServerPort']}."
                    : 'Fixed Syslog Server IP cleared. Automatic detection will be used.',
                'data' => [
                    'syslogServerIp' => $updated['syslogServerIp'],
                    'syslogServerPort' => $updated['syslogServerPort'],
                    'envServerIp' => $envIp,
                    'effectiveServerIp' => $effectiveIp,
                ],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::saveSyslogSettings error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * Record lightweight execution heartbeat for CLI cron scripts (Redis + /tmp fallback).
     */
    public static function recordCronHeartbeat(string $jobId, string $status, array $meta = []): void {
        $payload = [
            'job_id' => $jobId,
            'status' => $status,
            'lastRunAt' => date('c'),
            'meta' => $meta,
        ];
        $encoded = json_encode($payload, JSON_UNESCAPED_SLASHES);
        if (!$encoded) {
            return;
        }

        try {
            $redis = RedisClient::getInstance();
            if ($redis && $redis->isConnected()) {
                $redis->set("cron:heartbeat:{$jobId}", $encoded, 86400 * 7);
            }
        } catch (\Throwable $ignored) {}

        try {
            $file = sys_get_temp_dir() . DIRECTORY_SEPARATOR . "mugdho_cron_{$jobId}.json";
            @file_put_contents($file, $encoded);
        } catch (\Throwable $ignored) {}
    }

    /**
     * Read execution heartbeat for a cron job from Redis or /tmp fallback.
     */
    private static function readCronHeartbeat(string $jobId): ?array {
        try {
            $redis = RedisClient::getInstance();
            if ($redis && $redis->isConnected()) {
                $raw = $redis->get("cron:heartbeat:{$jobId}");
                if (is_string($raw) && $raw !== '') {
                    $decoded = json_decode($raw, true);
                    if (is_array($decoded)) {
                        return $decoded;
                    }
                }
            }
        } catch (\Throwable $ignored) {}

        try {
            $file = sys_get_temp_dir() . DIRECTORY_SEPARATOR . "mugdho_cron_{$jobId}.json";
            if (is_file($file)) {
                $raw = @file_get_contents($file);
                if (is_string($raw) && $raw !== '') {
                    $decoded = json_decode($raw, true);
                    if (is_array($decoded)) {
                        return $decoded;
                    }
                }
            }
        } catch (\Throwable $ignored) {}

        return null;
    }

    /**
     * Inspect Linux container processes (/proc) & /etc/crontabs/root safely without shell_exec.
     */
    private static function inspectSystemScheduler(): array {
        $isLinux = (PHP_OS_FAMILY === 'Linux');
        $crondRunning = false;
        $syslogCollectorRunning = false;
        $crontabContent = '';

        if ($isLinux) {
            $procDirs = @glob('/proc/[0-9]*/cmdline', GLOB_NOSORT) ?: [];
            foreach ($procDirs as $cmdlinePath) {
                $raw = @file_get_contents($cmdlinePath);
                if ($raw === false || $raw === '') {
                    continue;
                }
                $cmd = str_replace("\0", ' ', $raw);
                if (preg_match('/\bcrond\b/', $cmd)) {
                    $crondRunning = true;
                }
                if (str_contains($cmd, 'syslog_collector.php')) {
                    $syslogCollectorRunning = true;
                }
                if ($crondRunning && $syslogCollectorRunning) {
                    break;
                }
            }

            if (is_readable('/etc/crontabs/root')) {
                $crontabContent = (string)@file_get_contents('/etc/crontabs/root');
            }
        }

        return [
            'osFamily' => PHP_OS_FAMILY,
            'isLinuxContainer' => $isLinux,
            'crondRunning' => $crondRunning,
            'syslogCollectorRunning' => $syslogCollectorRunning,
            'crontabReadable' => $crontabContent !== '',
            'crontabContent' => $crontabContent,
        ];
    }

    /**
     * GET /saas/cron-jobs
     * Lists all platform cron jobs, background daemons, and live status for SaaS Admin.
     */
    public static function getCronJobs(): void {
        $user = AuthMiddleware::requireAuth();
        if (strtolower((string)($user['role'] ?? '')) !== 'saas_admin') {
            Response::error('Access restricted to SaaS Administrator', 403);
            return;
        }

        try {
            $db = Database::getConnection();
            $sys = self::inspectSystemScheduler();

            // Fetch latest Billing Auto-Cutoff run
            $lastBilling = null;
            try {
                $stmt = $db->query("SELECT status, trigger_type, expired_processed, mikrotik_disabled, error_count, duration_ms, started_at, completed_at FROM billing_cron_runs ORDER BY id DESC LIMIT 1");
                $lastBilling = $stmt ? ($stmt->fetch(PDO::FETCH_ASSOC) ?: null) : null;
            } catch (\Throwable $ignored) {}

            // Fetch latest OLT Sync run & global pause setting
            $lastOlt = null;
            $oltAutoSyncEnabled = true;
            $oltIntervalMinutes = 120;
            try {
                $oltSettings = OltSyncService::getSettings(null);
                $oltAutoSyncEnabled = (bool)($oltSettings['autoSyncEnabled'] ?? true);
                $oltIntervalMinutes = (int)($oltSettings['syncIntervalMinutes'] ?? 120);
                $stmt = $db->query("SELECT status, trigger_type, total_olts, synced_olts, failed_olts, skipped_olts, total_onus, duration_ms, started_at, completed_at FROM olt_cron_runs ORDER BY id DESC LIMIT 1");
                $lastOlt = $stmt ? ($stmt->fetch(PDO::FETCH_ASSOC) ?: null) : null;
            } catch (\Throwable $ignored) {}

            $hbPolling5m = self::readCronHeartbeat('pppoe_polling_5m');
            $hbReconcile30m = self::readCronHeartbeat('pppoe_reconcile_30m');
            $hbCleanup = self::readCronHeartbeat('log_cleanup_daily');

            $crontab = $sys['crontabContent'];
            $isLinux = $sys['isLinuxContainer'];
            $crondUp = $sys['crondRunning'];

            $resolveCronStatus = static function (string $matchToken, bool $enabledInApp = true) use ($isLinux, $crondUp, $crontab, $sys): string {
                if (!$enabledInApp) {
                    return 'paused';
                }
                if (!$isLinux) {
                    return 'local_dev';
                }
                $inCrontab = $sys['crontabReadable'] ? str_contains($crontab, $matchToken) : true;
                if ($crondUp && $inCrontab) {
                    return 'active';
                }
                return $inCrontab ? 'stopped' : 'unscheduled';
            };

            $jobs = [
                [
                    'id' => 'pppoe_polling_5m',
                    'name' => 'PPPoE Active Session Polling',
                    'category' => 'cron',
                    'schedule' => '*/5 * * * *',
                    'scheduleLabel' => 'Every 5 minutes',
                    'command' => 'php backend/cron/sync_pppoe_sessions.php --mode=polling_5m',
                    'description' => 'Polls active MikroTik PPPoE sessions, bandwidth usage, and connection events for polling-mode tenants.',
                    'status' => $resolveCronStatus('--mode=polling_5m'),
                    'lastRunAt' => $hbPolling5m['lastRunAt'] ?? null,
                    'lastRunStatus' => $hbPolling5m['status'] ?? null,
                    'lastRunSummary' => isset($hbPolling5m['meta']['totalActive'])
                        ? "Active: {$hbPolling5m['meta']['totalActive']} sessions"
                        : null,
                ],
                [
                    'id' => 'pppoe_reconcile_30m',
                    'name' => 'Hybrid Syslog Session Reconciliation',
                    'category' => 'cron',
                    'schedule' => '*/30 * * * *',
                    'scheduleLabel' => 'Every 30 minutes',
                    'command' => 'php backend/cron/sync_pppoe_sessions.php --mode=reconcile',
                    'description' => 'Safety-net reconciliation for syslog-hybrid routers in case any UDP syslog packet was missed.',
                    'status' => $resolveCronStatus('--mode=reconcile'),
                    'lastRunAt' => $hbReconcile30m['lastRunAt'] ?? null,
                    'lastRunStatus' => $hbReconcile30m['status'] ?? null,
                    'lastRunSummary' => isset($hbReconcile30m['meta']['totalActive'])
                        ? "Active: {$hbReconcile30m['meta']['totalActive']} sessions"
                        : null,
                ],
                [
                    'id' => 'auto_cutoff_10m',
                    'name' => 'Subscriber Expiry & Auto-Cutoff',
                    'category' => 'cron',
                    'schedule' => '*/10 * * * *',
                    'scheduleLabel' => 'Every 10 minutes',
                    'command' => 'php backend/cron/expire_worker.php',
                    'description' => 'Enforces per-ISP auto-cutoff (with VIP/Free protection rules) and dispatches 3-day & 1-day pre-expiry SMS reminders.',
                    'status' => $resolveCronStatus('expire_worker.php'),
                    'lastRunAt' => $lastBilling['started_at'] ?? null,
                    'lastRunStatus' => $lastBilling['status'] ?? null,
                    'lastRunSummary' => $lastBilling
                        ? "Expired: {$lastBilling['expired_processed']}, Cutoff: {$lastBilling['mikrotik_disabled']} (" . round(((int)$lastBilling['duration_ms']) / 1000, 2) . "s)"
                        : null,
                ],
                [
                    'id' => 'olt_sync_2h',
                    'name' => 'OLT Hardware Telemetry Auto-Sync',
                    'category' => 'cron',
                    'schedule' => '0 */2 * * *',
                    'scheduleLabel' => "Every 2 hours (config: {$oltIntervalMinutes}m)",
                    'command' => 'php backend/cron/sync_olt.php',
                    'description' => 'Polls optical power, PON ports, and ONU status from OLT hardware based on platform interval settings.',
                    'status' => $resolveCronStatus('sync_olt.php', $oltAutoSyncEnabled),
                    'lastRunAt' => $lastOlt['started_at'] ?? null,
                    'lastRunStatus' => $lastOlt['status'] ?? null,
                    'lastRunSummary' => $lastOlt
                        ? "Synced: {$lastOlt['synced_olts']}/{$lastOlt['total_olts']} OLTs, ONUs: {$lastOlt['total_onus']}"
                        : null,
                ],
                [
                    'id' => 'log_cleanup_daily',
                    'name' => 'Log Retention Housekeeping',
                    'category' => 'cron',
                    'schedule' => '0 0 * * *',
                    'scheduleLabel' => 'Daily at 00:00',
                    'command' => 'php backend/cron/cleanup_logs.php',
                    'description' => 'Enforces per-ISP Redis live log buffer limits and retention policy housekeeping.',
                    'status' => $resolveCronStatus('cleanup_logs.php'),
                    'lastRunAt' => $hbCleanup['lastRunAt'] ?? null,
                    'lastRunStatus' => $hbCleanup['status'] ?? null,
                    'lastRunSummary' => isset($hbCleanup['meta']['tenantsProcessed'])
                        ? "Tenants: {$hbCleanup['meta']['tenantsProcessed']}, Trimmed: " . ($hbCleanup['meta']['totalTrimmed'] ?? 0)
                        : null,
                ],
                [
                    'id' => 'syslog_collector',
                    'name' => 'Real-Time MikroTik Syslog Collector',
                    'category' => 'daemon',
                    'schedule' => 'Continuous (Supervisor)',
                    'scheduleLabel' => 'Always-on UDP listener',
                    'command' => 'php backend/bin/syslog_collector.php',
                    'description' => 'Listens on UDP port 514/5514 for live PPPoE connect/disconnect/auth logs into Redis & VictoriaLogs.',
                    'status' => $isLinux ? ($sys['syslogCollectorRunning'] ? 'active' : 'stopped') : 'local_dev',
                    'lastRunAt' => null,
                    'lastRunStatus' => $sys['syslogCollectorRunning'] ? 'running' : null,
                    'lastRunSummary' => $sys['syslogCollectorRunning'] ? 'Listening on UDP syslog socket' : null,
                ],
                [
                    'id' => 'sync_single_device',
                    'name' => 'Single OLT Background Sync Worker',
                    'category' => 'on_demand',
                    'schedule' => 'On-Demand',
                    'scheduleLabel' => 'Triggered per OLT refresh',
                    'command' => 'php backend/cron/sync_single_device.php {deviceId}',
                    'description' => 'Spawns an isolated non-blocking worker when refreshing a single OLT device from the UI.',
                    'status' => 'standby',
                    'lastRunAt' => null,
                    'lastRunStatus' => null,
                    'lastRunSummary' => null,
                ],
                [
                    'id' => 'sync_pppoe_logs',
                    'name' => 'PPPoE Router Log Pull Worker',
                    'category' => 'on_demand',
                    'schedule' => 'Manual CLI',
                    'scheduleLabel' => 'Replaced by Syslog Collector',
                    'command' => 'php backend/cron/sync_pppoe_logs.php',
                    'description' => 'Optional CLI script to pull recent router PPPoE logs directly into Redis on demand.',
                    'status' => 'standby',
                    'lastRunAt' => null,
                    'lastRunStatus' => null,
                    'lastRunSummary' => null,
                ],
            ];

            $activeScheduled = count(array_filter($jobs, static fn($j) => $j['category'] === 'cron' && $j['status'] === 'active'));
            $totalScheduled = count(array_filter($jobs, static fn($j) => $j['category'] === 'cron'));
            $activeDaemons = count(array_filter($jobs, static fn($j) => $j['category'] === 'daemon' && $j['status'] === 'active'));

            Response::json([
                'success' => true,
                'data' => [
                    'summary' => [
                        'totalScheduled' => $totalScheduled,
                        'activeScheduled' => $activeScheduled,
                        'activeDaemons' => $activeDaemons,
                        'totalJobs' => count($jobs),
                        'isLinuxContainer' => $sys['isLinuxContainer'],
                        'crondRunning' => $sys['crondRunning'],
                        'syslogCollectorRunning' => $sys['syslogCollectorRunning'],
                        'serverTime' => date('c'),
                    ],
                    'jobs' => $jobs,
                ],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::getCronJobs error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    private static function requireSaasAdmin(): void {
        $user = AuthMiddleware::requireAuth();
        if (strtolower((string)($user['role'] ?? '')) !== 'saas_admin') {
            Response::error('Access restricted to SaaS Administrator', 403);
            exit;
        }
    }

    /**
     * GET /saas/vpn-hub
     */
    public static function getVpnHubSettings(): void {
        self::requireSaasAdmin();
        require_once __DIR__ . '/../lib/VpnHubService.php';
        try {
            $db = Database::getConnection();
            VpnHubService::ensureSchema($db);
            $cfg = VpnHubService::getHubConfig($db, false);
            $hubScript = VpnHubService::generateMainHubSetupScript($db);

            Response::json([
                'success' => true,
                'data' => $cfg,
                'setupScript' => $hubScript,
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::getVpnHubSettings error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/vpn-hub
     */
    public static function saveVpnHubSettings(): void {
        self::requireSaasAdmin();
        require_once __DIR__ . '/../lib/VpnHubService.php';
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        try {
            $db = Database::getConnection();
            VpnHubService::ensureSchema($db);
            $res = VpnHubService::saveHubConfig($db, $body);
            if (!$res['success']) {
                Response::error($res['message'] ?? 'Invalid VPN Hub settings', 400);
                return;
            }
            $hubScript = VpnHubService::generateMainHubSetupScript($db);
            Response::json([
                'success' => true,
                'message' => 'Main MikroTik VPN Hub configuration saved.',
                'data' => $res['data'],
                'setupScript' => $hubScript,
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::saveVpnHubSettings error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/vpn-hub/test
     */
    public static function testVpnHub(): void {
        self::requireSaasAdmin();
        require_once __DIR__ . '/../lib/VpnHubService.php';
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        try {
            $db = Database::getConnection();
            $res = VpnHubService::testHubConnection($db, $body);
            if ($res['success']) {
                Response::json($res);
            } else {
                Response::json($res, 400);
            }
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::testVpnHub error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/vpn-hub/auto-setup
     */
    public static function autoSetupVpnHub(): void {
        self::requireSaasAdmin();
        require_once __DIR__ . '/../lib/VpnHubService.php';
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        try {
            $db = Database::getConnection();
            $res = VpnHubService::autoConfigureHub($db, $body);
            if (!empty($res['success']) || !empty($res['steps'])) {
                Response::json($res);
            } else {
                Response::json($res, 400);
            }
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::autoSetupVpnHub error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }
}
