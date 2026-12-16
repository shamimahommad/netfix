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
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);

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
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);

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

        $file = sys_get_temp_dir() . DIRECTORY_SEPARATOR . "mugdho_cron_{$jobId}.json";
        RedisClient::cacheSet("cron:heartbeat:{$jobId}", $encoded, 86400 * 7, $file);
    }

    /**
     * Read execution heartbeat for a cron job from Redis or /tmp fallback.
     */
    private static function readCronHeartbeat(string $jobId): ?array {
        $file = sys_get_temp_dir() . DIRECTORY_SEPARATOR . "mugdho_cron_{$jobId}.json";
        $raw = RedisClient::cacheGet("cron:heartbeat:{$jobId}", $file);
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                return $decoded;
            }
        }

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
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny('saas_manage_settings');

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
                    'schedule' => '*/5 * * * *',
                    'scheduleLabel' => $oltIntervalMinutes >= 60 && $oltIntervalMinutes % 60 === 0
                        ? 'Every ' . ($oltIntervalMinutes / 60) . 'h (5m check)'
                        : "Every {$oltIntervalMinutes}m (5m check)",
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
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny('saas_manage_vpn_hub');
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

    /**
     * Default curated IP / CIDR / Domain whitelist for expired captive portal & payment gateways.
     */
    public static function getDefaultExpiryWhitelist(): array {
        return [
            ['id' => 'wl_portal_ip', 'address' => '114.130.99.97', 'label' => 'Mugdho Live Server (pay & app)', 'category' => 'Portal', 'enabled' => true],
            ['id' => 'wl_portal_pay', 'address' => 'pay.mugdho.net', 'label' => 'Public Payment Portal Domain', 'category' => 'Portal', 'enabled' => true],
            ['id' => 'wl_portal_app', 'address' => 'app.mugdho.net', 'label' => 'App Domain', 'category' => 'Portal', 'enabled' => true],

            ['id' => 'wl_bkash_live', 'address' => '159.60.154.110', 'label' => 'bKash Tokenized & Checkout Live', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_sbx', 'address' => '159.60.154.109', 'label' => 'bKash Sandbox Checkout', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_cdn', 'address' => '18.66.57.0/24', 'label' => 'bKash Checkout Scripts CDN', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_short1', 'address' => '104.18.10.174', 'label' => 'bKash Shortlink (bka.sh #1)', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_short2', 'address' => '104.18.11.174', 'label' => 'bKash Shortlink (bka.sh #2)', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_web1', 'address' => '104.18.12.30', 'label' => 'bKash Web (www.bkash.com #1)', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_web2', 'address' => '104.18.13.30', 'label' => 'bKash Web (www.bkash.com #2)', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_pay_dom', 'address' => 'payment.bkash.com', 'label' => 'bKash Live Checkout Page', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_tc_val', 'address' => 'tc-customer-validation.pgw-tc.pay.bka.sh', 'label' => 'bKash Customer Validation API', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_tok_dom', 'address' => 'tokenized.pay.bka.sh', 'label' => 'bKash Tokenized Hostname', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_chk_dom', 'address' => 'checkout.pay.bka.sh', 'label' => 'bKash Checkout Hostname', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_bkash_scr_dom', 'address' => 'scripts.pay.bka.sh', 'label' => 'bKash Scripts Hostname', 'category' => 'bKash', 'enabled' => true],
            ['id' => 'wl_cf_turnstile', 'address' => 'challenges.cloudflare.com', 'label' => 'bKash Turnstile Verification', 'category' => 'bKash', 'enabled' => true],

            ['id' => 'wl_nagad_live', 'address' => '103.147.110.123', 'label' => 'Nagad Payment & API Live', 'category' => 'Nagad', 'enabled' => true],
            ['id' => 'wl_nagad_sbx', 'address' => '103.147.110.152', 'label' => 'Nagad Sandbox', 'category' => 'Nagad', 'enabled' => true],
            ['id' => 'wl_nagad_api_dom', 'address' => 'api.mynagad.com', 'label' => 'Nagad API Hostname', 'category' => 'Nagad', 'enabled' => true],
            ['id' => 'wl_nagad_pay_dom', 'address' => 'payment.mynagad.com', 'label' => 'Nagad Payment Hostname', 'category' => 'Nagad', 'enabled' => true],

            ['id' => 'wl_sslc_live', 'address' => '103.26.139.148', 'label' => 'SSLCommerz SecurePay Live', 'category' => 'SSLCommerz', 'enabled' => true],
            ['id' => 'wl_sslc_epay', 'address' => '103.26.139.200', 'label' => 'SSLCommerz ePay', 'category' => 'SSLCommerz', 'enabled' => true],
            ['id' => 'wl_sslc_sbx', 'address' => '103.26.139.87', 'label' => 'SSLCommerz Sandbox', 'category' => 'SSLCommerz', 'enabled' => true],
            ['id' => 'wl_sslc_dom', 'address' => 'securepay.sslcommerz.com', 'label' => 'SSLCommerz SecurePay Hostname', 'category' => 'SSLCommerz', 'enabled' => true],

            ['id' => 'wl_shurjopay', 'address' => '160.191.150.111', 'label' => 'ShurjoPay Live Engine', 'category' => 'Other', 'enabled' => true],
            ['id' => 'wl_aamarpay', 'address' => '160.187.130.200', 'label' => 'aamarPay Live Secure', 'category' => 'Other', 'enabled' => true],
        ];
    }

    /**
     * Read global expiry portal whitelist entries from tenant_settings (tenant_id = 0).
     */
    public static function getExpiryWhitelistItems(?PDO $db = null): array {
        $pdo = $db ?: Database::getConnection();
        $stmt = $pdo->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'expiry_portal_whitelist' LIMIT 1");
        $stmt->execute();
        $raw = $stmt->fetchColumn();
        if ($raw === false || $raw === null || trim((string)$raw) === '') {
            return self::getDefaultExpiryWhitelist();
        }
        $decoded = json_decode((string)$raw, true);
        if (!is_array($decoded)) {
            return self::getDefaultExpiryWhitelist();
        }
        $clean = [];
        $presentAddresses = [];
        foreach ($decoded as $item) {
            if (!is_array($item) || empty($item['address'])) continue;
            $addr = trim((string)$item['address']);
            $presentAddresses[strtolower($addr)] = true;
            $clean[] = [
                'id' => (string)($item['id'] ?? ('wl_' . substr(md5($addr), 0, 10))),
                'address' => $addr,
                'label' => trim((string)($item['label'] ?? '')),
                'category' => trim((string)($item['category'] ?? 'Custom')) ?: 'Custom',
                'enabled' => array_key_exists('enabled', $item) ? (bool)$item['enabled'] : true,
            ];
        }

        // Ensure critical gateway hostnames added in updates are present if not yet saved
        $requiredDefaultIds = ['wl_bkash_pay_dom', 'wl_bkash_tc_val', 'wl_cf_turnstile'];
        foreach (self::getDefaultExpiryWhitelist() as $def) {
            if (in_array($def['id'], $requiredDefaultIds, true) && !isset($presentAddresses[strtolower($def['address'])])) {
                $clean[] = $def;
                $presentAddresses[strtolower($def['address'])] = true;
            }
        }
        return $clean;
    }

    private static function saveExpiryWhitelistItems(PDO $db, array $items): void {
        $stmt = $db->prepare(
            "INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
             VALUES (0, 'expiry_portal_whitelist', :v, NOW(), NOW())
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()"
        );
        $stmt->execute(['v' => json_encode(array_values($items), JSON_UNESCAPED_UNICODE)]);
    }

    private static function normalizeAndValidateWhitelistAddress(string $raw): string {
        $addr = trim($raw);
        $addr = preg_replace('#^https?://#i', '', $addr);
        // Preserve CIDR /prefix if valid CIDR, otherwise strip URL path
        if (str_contains($addr, '/')) {
            $parts = explode('/', $addr, 2);
            $ipPart = trim($parts[0]);
            $maskPart = trim($parts[1]);
            if (filter_var($ipPart, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && ctype_digit($maskPart)) {
                $prefix = (int)$maskPart;
                if ($prefix >= 8 && $prefix <= 32 && !str_starts_with($ipPart, '127.') && $ipPart !== '0.0.0.0') {
                    return "{$ipPart}/{$prefix}";
                }
            }
            // Otherwise strip path from pasted URL
            $addr = $ipPart;
        }
        $addr = strtolower(trim(rtrim($addr, '.')));
        if ($addr === '') {
            throw new \InvalidArgumentException('IP address, CIDR, or domain is required.');
        }
        if (filter_var($addr, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            if (str_starts_with($addr, '127.') || $addr === '0.0.0.0') {
                throw new \InvalidArgumentException('Loopback or 0.0.0.0 addresses cannot be whitelisted.');
            }
            return $addr;
        }
        if (preg_match('/^[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?)+$/', $addr)) {
            return $addr;
        }
        throw new \InvalidArgumentException('Invalid IPv4, CIDR (e.g. 18.66.57.0/24), or hostname.');
    }

    /**
     * GET /saas/whitelist-ips
     */
    public static function getWhitelistIps(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);
        try {
            $db = Database::getConnection();
            $items = self::getExpiryWhitelistItems($db);
            Response::json([
                'success' => true,
                'data' => [
                    'items' => $items,
                    'totalCount' => count($items),
                ],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::getWhitelistIps error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/whitelist-ips
     * Add an IP, CIDR, or domain (optionally resolving domain A records to explicit IPs).
     */
    public static function addWhitelistIp(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $rawAddr = trim((string)($body['address'] ?? ''));
        $label = trim((string)($body['label'] ?? ''));
        $category = trim((string)($body['category'] ?? 'Custom')) ?: 'Custom';
        $resolveDomain = !empty($body['resolveDomain']);

        try {
            $addr = self::normalizeAndValidateWhitelistAddress($rawAddr);
            $db = Database::getConnection();
            $items = self::getExpiryWhitelistItems($db);

            $existing = [];
            foreach ($items as $it) {
                $existing[strtolower($it['address'])] = true;
            }

            $added = [];
            $isDomain = !filter_var($addr, FILTER_VALIDATE_IP) && !str_contains($addr, '/');

            if ($isDomain && $resolveDomain) {
                $resolvedIps = @gethostbynamel($addr) ?: [];
                foreach ($resolvedIps as $rip) {
                    if (!filter_var($rip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) continue;
                    if (str_starts_with($rip, '127.') || $rip === '0.0.0.0') continue;
                    if (isset($existing[strtolower($rip)])) continue;
                    $existing[strtolower($rip)] = true;
                    $entry = [
                        'id' => 'wl_' . bin2hex(random_bytes(5)),
                        'address' => $rip,
                        'label' => $label !== '' ? "{$label} ({$addr})" : "Resolved from {$addr}",
                        'category' => $category,
                        'enabled' => true,
                    ];
                    $items[] = $entry;
                    $added[] = $entry;
                }
            }

            if (!isset($existing[strtolower($addr)])) {
                $entry = [
                    'id' => 'wl_' . bin2hex(random_bytes(5)),
                    'address' => $addr,
                    'label' => $label !== '' ? $label : ($isDomain ? "Domain {$addr}" : "Whitelisted {$addr}"),
                    'category' => $category,
                    'enabled' => true,
                ];
                $items[] = $entry;
                $added[] = $entry;
            } elseif (empty($added)) {
                Response::error("'{$addr}' is already in the whitelist.", 409);
                return;
            }

            self::saveExpiryWhitelistItems($db, $items);
            Response::json([
                'success' => true,
                'message' => count($added) > 1
                    ? ('Added ' . count($added) . ' whitelist entries (domain + resolved IPs).')
                    : ("Added '{$added[0]['address']}' to whitelist."),
                'data' => [
                    'items' => $items,
                    'added' => $added,
                ],
            ]);
        } catch (\InvalidArgumentException $iae) {
            Response::error($iae->getMessage(), 400);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::addWhitelistIp error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/whitelist-ips/toggle
     */
    public static function toggleWhitelistIp(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $id = trim((string)($body['id'] ?? ''));
        $enabled = !empty($body['enabled']);
        if ($id === '') {
            Response::error('Entry ID is required.', 400);
            return;
        }

        try {
            $db = Database::getConnection();
            $items = self::getExpiryWhitelistItems($db);
            $found = false;
            foreach ($items as &$it) {
                if ((string)$it['id'] === $id) {
                    $it['enabled'] = $enabled;
                    $found = true;
                    break;
                }
            }
            unset($it);
            if (!$found) {
                Response::error('Whitelist entry not found.', 404);
                return;
            }
            self::saveExpiryWhitelistItems($db, $items);
            Response::json([
                'success' => true,
                'message' => $enabled ? 'Whitelist entry enabled.' : 'Whitelist entry paused.',
                'data' => ['items' => $items],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::toggleWhitelistIp error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * DELETE /saas/whitelist-ips/{id} or POST /saas/whitelist-ips/delete
     */
    public static function deleteWhitelistIp(?string $idParam = null): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $id = trim((string)($idParam ?: ($body['id'] ?? '')));
        if ($id === '') {
            Response::error('Entry ID is required.', 400);
            return;
        }

        try {
            $db = Database::getConnection();
            $items = self::getExpiryWhitelistItems($db);
            $filtered = array_values(array_filter($items, static fn($it) => (string)$it['id'] !== $id));
            if (count($filtered) === count($items)) {
                Response::error('Whitelist entry not found.', 404);
                return;
            }
            self::saveExpiryWhitelistItems($db, $filtered);
            Response::json([
                'success' => true,
                'message' => 'Whitelist entry removed.',
                'data' => ['items' => $filtered],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::deleteWhitelistIp error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    /**
     * POST /saas/whitelist-ips/reset
     */
    public static function resetWhitelistIps(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        SaasPermissionService::requireAny(['saas_manage_settings', 'saas_manage_vpn_hub']);

        try {
            $db = Database::getConnection();
            $defaults = self::getDefaultExpiryWhitelist();
            self::saveExpiryWhitelistItems($db, $defaults);
            Response::json([
                'success' => true,
                'message' => 'Default payment gateway & portal IP whitelist restored.',
                'data' => ['items' => $defaults],
            ]);
        } catch (\Throwable $e) {
            error_log('PlatformSettingsController::resetWhitelistIps error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }
}
