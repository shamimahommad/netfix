<?php
/**
 * Mugdho ISP SaaS - Health & Diagnostic Telemetry Controller
 * Implements industry standard RFC-compliant health check endpoints:
 * - Public /health endpoint returns minimal, non-leaking status for load balancers & monitoring.
 * - Detailed diagnostic telemetry is restricted to authenticated SaaS Super Administrators.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/RedisClient.php';

class HealthController {
    /**
     * Public Minimal Health Check Endpoint
     * Handles /health, /healthcheck, /health-check, /ping, /status
     * Returns ONLY status, service name, and timestamp.
     * Does NOT leak database stats, memory, disk, PHP version, or server internals.
     */
    public static function check(): void {
        $isHealthy = false;
        try {
            $db = Database::tryConnection();
            if ($db !== null) {
                $db->query("SELECT 1");
                $isHealthy = true;
            }
        } catch (\Throwable $e) {
            $isHealthy = false;
        }

        $statusCode = $isHealthy ? 200 : 503;
        header('Content-Type: application/json; charset=utf-8');
        http_response_code($statusCode);
        echo json_encode([
            'status' => $isHealthy ? 'ok' : 'degraded',
            'service' => 'Mugdho ISP SaaS Engine',
            'timestamp' => gmdate('Y-m-d\TH:i:s\Z'),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        exit;
    }

    /**
     * Authenticated Detailed Diagnostic Telemetry Endpoint
     * Restricted to SaaS Super Administrator.
     * Returns comprehensive server telemetry: MySQL latency, disk space, memory, PHP runtime, Redis.
     */
    public static function detailed(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') !== 'saas_admin' && ($user['user_type'] ?? '') !== 'saas') {
            Response::error('Access restricted to SaaS Super Administrator', 403);
            return;
        }

        $diagnostics = self::getDetailedDiagnostics();
        $statusCode = ($diagnostics['overall'] === 'healthy') ? 200 : 503;
        header('Content-Type: application/json; charset=utf-8');
        http_response_code($statusCode);
        echo json_encode($diagnostics, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        exit;
    }

    /**
     * Collect full telemetry and diagnostic checks
     */
    public static function getDetailedDiagnostics(): array {
        $startTime = microtime(true);
        $checks = [];
        $isHealthy = true;

        // 1. MySQL Database Health & Latency Probe
        $dbStart = microtime(true);
        try {
            $db = Database::tryConnection();
            if ($db === null) {
                throw new Exception('Database connection failed');
            }
            $stmt = $db->query("SELECT 1");
            $dbLatencyMs = round((microtime(true) - $dbStart) * 1000, 2);

            $userCount = 0;
            try {
                $userCount = (int)$db->query("SELECT COUNT(*) FROM users")->fetchColumn();
            } catch (\Throwable $e) {}

            $checks['database'] = [
                'status' => 'healthy',
                'driver' => 'mysql',
                'latency_ms' => $dbLatencyMs,
                'registered_users' => $userCount,
                'message' => "Connected ({$dbLatencyMs}ms)",
            ];
        } catch (\Throwable $e) {
            $isHealthy = false;
            $checks['database'] = [
                'status' => 'unhealthy',
                'driver' => 'mysql',
                'error' => 'Database connection failed',
                'message' => 'Unavailable',
            ];
        }

        // 2. Redis Cache Probe (with AUTH verification via RedisClient)
        $redisEnabled = strtolower((string)(getenv('REDIS_ENABLED') ?: ''));
        $redisHost = getenv('REDIS_HOST') ?: '127.0.0.1';
        $redisPort = (int)(getenv('REDIS_PORT') ?: 6379);
        if ($redisEnabled !== 'false' && $redisEnabled !== '0' && $redisEnabled !== 'off' && $redisHost !== 'none') {
            $redisStart = microtime(true);
            try {
                $redis = RedisClient::getInstance();
                $pingOk = ($redis && $redis->isConnected() && $redis->ping());
                $redisLatencyMs = round((microtime(true) - $redisStart) * 1000, 2);

                if ($pingOk) {
                    $checks['redis'] = [
                        'status' => 'healthy',
                        'host' => $redisHost,
                        'port' => $redisPort,
                        'latency_ms' => $redisLatencyMs,
                        'message' => "PONG ({$redisLatencyMs}ms)",
                    ];
                } else {
                    $checks['redis'] = [
                        'status' => 'degraded',
                        'host' => $redisHost,
                        'port' => $redisPort,
                        'latency_ms' => $redisLatencyMs,
                        'message' => 'Redis unreachable or authentication failed',
                    ];
                }
            } catch (\Throwable $e) {
                $checks['redis'] = [
                    'status' => 'degraded',
                    'host' => $redisHost,
                    'port' => $redisPort,
                    'message' => 'Redis check failed',
                ];
            }
        } else {
            $checks['redis'] = [
                'status' => 'skipped',
                'message' => 'Redis disabled for this environment',
            ];
        }

        // 3. VictoriaLogs Probe (if configured)
        $vlogsUrl = getenv('VICTORIALOGS_URL');
        if (!empty($vlogsUrl)) {
            $vlogsStart = microtime(true);
            $ch = curl_init("{$vlogsUrl}/health");
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 2,
                CURLOPT_CONNECTTIMEOUT => 1,
            ]);
            $res = curl_exec($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            $vlogsLatency = round((microtime(true) - $vlogsStart) * 1000, 2);

            $checks['victorialogs'] = [
                'status' => ($httpCode === 200) ? 'healthy' : 'degraded',
                'url' => $vlogsUrl,
                'http_status' => $httpCode,
                'latency_ms' => $vlogsLatency,
                'message' => ($httpCode === 200) ? "Active ({$vlogsLatency}ms)" : "HTTP status {$httpCode}",
            ];
        } else {
            $checks['victorialogs'] = [
                'status' => 'skipped',
                'message' => 'Not configured',
            ];
        }

        // 4. Storage & Filesystem Capacity
        $diskPath = defined('PHP_OS_FAMILY') && PHP_OS_FAMILY === 'Windows' ? 'C:' : '/';
        $freeBytes = @disk_free_space($diskPath);
        $totalBytes = @disk_total_space($diskPath);
        if ($freeBytes !== false && $totalBytes !== false && $totalBytes > 0) {
            $freeGb = round($freeBytes / (1024 * 1024 * 1024), 2);
            $totalGb = round($totalBytes / (1024 * 1024 * 1024), 2);
            $usedPercent = round((1 - ($freeBytes / $totalBytes)) * 100, 1);
            $checks['storage'] = [
                'status' => ($usedPercent > 95) ? 'warning' : 'healthy',
                'free_gb' => $freeGb,
                'total_gb' => $totalGb,
                'used_percentage' => $usedPercent,
                'message' => "{$freeGb} GB free of {$totalGb} GB ({$usedPercent}% used)",
            ];
        }

        // 5. Memory & System RAM Telemetry
        $memUsageMb = round(memory_get_usage(true) / 1024 / 1024, 2);
        $peakMemMb = round(memory_get_peak_usage(true) / 1024 / 1024, 2);
        $memInfo = [
            'status' => 'healthy',
            'current_usage_mb' => $memUsageMb,
            'peak_usage_mb' => $peakMemMb,
            'memory_limit' => ini_get('memory_limit') ?: 'unlimited',
        ];
        if (@is_readable('/proc/meminfo')) {
            $rawMem = @file_get_contents('/proc/meminfo');
            if (is_string($rawMem)) {
                $totalKb = 0;
                $availKb = 0;
                if (preg_match('/^MemTotal:\s+(\d+)\s+kB/m', $rawMem, $m1)) {
                    $totalKb = (int)$m1[1];
                }
                if (preg_match('/^MemAvailable:\s+(\d+)\s+kB/m', $rawMem, $m2)) {
                    $availKb = (int)$m2[1];
                } elseif (preg_match('/^MemFree:\s+(\d+)\s+kB/m', $rawMem, $m2)) {
                    $availKb = (int)$m2[1];
                }
                if ($totalKb > 0) {
                    $usedKb = max(0, $totalKb - $availKb);
                    $memInfo['system_total_mb'] = round($totalKb / 1024, 1);
                    $memInfo['system_used_mb'] = round($usedKb / 1024, 1);
                    $memInfo['system_used_percentage'] = round(($usedKb / $totalKb) * 100, 1);
                }
            }
        }
        $checks['memory'] = $memInfo;

        // 5b. CPU Usage & Load Telemetry (Zero-sleep kernel /proc read on Linux)
        $cores = 1;
        if (@is_readable('/proc/cpuinfo')) {
            $cpuInfo = @file_get_contents('/proc/cpuinfo');
            if (is_string($cpuInfo)) {
                $matched = preg_match_all('/^processor\s*:/m', $cpuInfo);
                if ($matched > 0) {
                    $cores = (int)$matched;
                }
            }
        } elseif (getenv('NUMBER_OF_PROCESSORS')) {
            $cores = max(1, (int)getenv('NUMBER_OF_PROCESSORS'));
        }

        $load1 = null;
        $load5 = null;
        if (function_exists('sys_getloadavg')) {
            $loads = @sys_getloadavg();
            if (is_array($loads) && isset($loads[0])) {
                $load1 = round((float)$loads[0], 2);
                $load5 = isset($loads[1]) ? round((float)$loads[1], 2) : null;
            }
        } elseif (@is_readable('/proc/loadavg')) {
            $rawLoad = @file_get_contents('/proc/loadavg');
            if (is_string($rawLoad)) {
                $parts = preg_split('/\s+/', trim($rawLoad));
                if (isset($parts[0]) && is_numeric($parts[0])) {
                    $load1 = round((float)$parts[0], 2);
                }
                if (isset($parts[1]) && is_numeric($parts[1])) {
                    $load5 = round((float)$parts[1], 2);
                }
            }
        }

        $cpuUsagePct = null;
        if (@is_readable('/proc/stat')) {
            $statRaw = @file_get_contents('/proc/stat');
            if (is_string($statRaw) && preg_match('/^cpu\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)(?:\s+(\d+))?(?:\s+(\d+))?(?:\s+(\d+))?/m', $statRaw, $cm)) {
                $userT = (float)$cm[1];
                $niceT = (float)$cm[2];
                $sysT = (float)$cm[3];
                $idleT = (float)$cm[4] + (float)($cm[5] ?? 0);
                $irqT = (float)($cm[6] ?? 0) + (float)($cm[7] ?? 0);
                $totalT = $userT + $niceT + $sysT + $idleT + $irqT;

                $snapFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_cpu_stat.json';
                $nowTs = time();
                $prev = @is_file($snapFile) ? @json_decode((string)@file_get_contents($snapFile), true) : null;
                @file_put_contents($snapFile, json_encode(['total' => $totalT, 'idle' => $idleT, 'ts' => $nowTs]));

                if (is_array($prev) && isset($prev['total'], $prev['idle'], $prev['ts']) && ($nowTs - (int)$prev['ts']) <= 300) {
                    $dTotal = $totalT - (float)$prev['total'];
                    $dIdle = $idleT - (float)$prev['idle'];
                    if ($dTotal > 0) {
                        $cpuUsagePct = round(max(0, min(100, (1 - ($dIdle / $dTotal)) * 100)), 1);
                    }
                }
            }
        }
        if ($cpuUsagePct === null && $load1 !== null && $cores > 0) {
            $cpuUsagePct = round(min(100, max(0, ($load1 / $cores) * 100)), 1);
        }

        $checks['cpu'] = [
            'status' => ($cpuUsagePct !== null && $cpuUsagePct >= 90) ? 'warning' : 'healthy',
            'usage_percentage' => $cpuUsagePct,
            'cores' => $cores,
            'load_1m' => $load1,
            'load_5m' => $load5,
            'message' => $cpuUsagePct !== null
                ? "{$cpuUsagePct}% across {$cores} core(s)"
                : "{$cores} CPU core(s) detected",
        ];

        // 6. PHP & System Environment
        $requiredExtensions = ['pdo_mysql', 'bcmath', 'sockets', 'curl', 'json'];
        $missingExtensions = [];
        foreach ($requiredExtensions as $ext) {
            if (!extension_loaded($ext)) {
                $missingExtensions[] = $ext;
            }
        }

        $checks['php'] = [
            'status' => empty($missingExtensions) ? 'healthy' : 'warning',
            'version' => PHP_VERSION,
            'sapi' => php_sapi_name(),
            'missing_extensions' => $missingExtensions,
        ];

        $totalLatencyMs = round((microtime(true) - $startTime) * 1000, 2);

        return [
            'status' => $isHealthy ? 'ok' : 'error',
            'overall' => $isHealthy ? 'healthy' : 'unhealthy',
            'service' => 'Mugdho ISP SaaS Engine',
            'version' => '1.0.0',
            'environment' => getenv('APP_ENV') ?: 'production',
            'timestamp' => gmdate('Y-m-d\TH:i:s\Z'),
            'total_latency_ms' => $totalLatencyMs,
            'checks' => $checks,
        ];
    }
}
