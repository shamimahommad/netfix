<?php
/**
 * Mugdho ISP SaaS - Activity & Audit Logger Service
 */

require_once __DIR__ . '/../config/database.php';

class ActivityLogger {
    private static bool $loggedThisRequest = false;

    /**
     * Strip sensitive fields before writing request/response metadata to audit logs
     */
    private static function sanitizePayload(array $data): array {
        $sensitive = ['password', 'new_password', 'current_password', 'apipassword', 'api_password', 'token', 'access_token', 'refresh_token', 'secret', 'api_secret', 'pin'];
        $out = [];
        foreach ($data as $k => $v) {
            if (in_array(strtolower((string)$k), $sensitive, true)) {
                $out[$k] = '******';
            } elseif (is_array($v)) {
                $out[$k] = count($v) > 25 ? ['_count' => count($v)] : self::sanitizePayload($v);
            } else {
                $out[$k] = $v;
            }
        }
        return $out;
    }

    /**
     * Automatically log every successful mutating API operation (POST/PUT/PATCH/DELETE)
     * that did not already record a specific ActivityLogger::log() entry.
     */
    public static function autoLogHttpOperation(array $responseData, int $statusCode = 200): void {
        if (self::$loggedThisRequest || PHP_SAPI === 'cli' || $statusCode >= 400) {
            return;
        }
        if (($responseData['success'] ?? false) !== true) {
            return;
        }

        $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
        if (!in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
            return;
        }

        if (!class_exists('AuthMiddleware')) {
            return;
        }
        $user = AuthMiddleware::getCachedUser();
        if (!$user || ($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            return;
        }

        $rawUri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        $uri = preg_replace('#^/backend#', '', $rawUri);
        $uri = preg_replace('#^/api/v1#', '', $uri);
        $uri = preg_replace('#^/api#', '', $uri);
        $uri = rtrim($uri, '/') ?: '/';

        // Skip high-frequency non-audit endpoints
        if (
            preg_match('#^/(auth/refresh|customers/reserve-id|customers/release-id|network/test-connection)#', $uri) ||
            preg_match('#^/network/devices/[^/]+/(ping|ping-now)$#', $uri)
        ) {
            return;
        }

        $segments = array_values(array_filter(explode('/', trim($uri, '/'))));
        $first = strtolower($segments[0] ?? 'system');

        // Module & log_type mapping
        $moduleMap = [
            'customers'       => ['customers', 'client_task'],
            'billing'         => ['billing', 'client_task'],
            'invoices'        => ['billing', 'client_task'],
            'payments'        => ['payments', 'client_task'],
            'paybill'         => ['payments', 'client_task'],
            'access-profiles' => ['packages', 'plan_update'],
            'packages'        => ['packages', 'plan_update'],
            'saas'            => ['saas', 'activity'],
            'network'         => ['network', 'activity'],
            'routers'         => ['network', 'activity'],
            'service-area'    => ['service_areas', 'activity'],
            'resellers'       => ['resellers', 'activity'],
            'reseller'        => ['resellers', 'activity'],
            'users'           => ['users', 'activity'],
            'tickets'         => ['tickets', 'activity'],
            'sms'             => ['sms', 'activity'],
            'ftth'            => ['ftth', 'activity'],
            'tenants'         => ['settings', 'activity'],
            'tenant'          => ['settings', 'activity'],
            'company-profile' => ['settings', 'activity'],
            'hotspot'         => ['hotspot', 'activity'],
            'btrc'            => ['reports', 'activity'],
            'auth'            => ['auth', 'activity'],
        ];

        [$module, $logType] = $moduleMap[$first] ?? [$first, 'activity'];

        $verb = match ($method) {
            'POST'   => 'create',
            'PUT', 'PATCH' => 'update',
            'DELETE' => 'delete',
            default  => strtolower($method),
        };

        $actionParts = array_values(array_filter($segments, fn($s) => !preg_match('/^\d+$/', $s)));
        $actionBase = strtolower(preg_replace('/[^a-zA-Z0-9]+/', '_', implode('_', array_slice($actionParts, 0, 3))));
        $actionBase = trim($actionBase, '_') ?: $module;
        $action = "{$actionBase}_{$verb}";

        // Detect numeric target ID if present in URI or response data
        $targetId = null;
        $targetType = rtrim($module, 's') ?: 'record';
        foreach ($segments as $seg) {
            if (ctype_digit($seg)) {
                $targetId = $seg;
                break;
            }
        }
        $respData = is_array($responseData['data'] ?? null) ? $responseData['data'] : [];
        if ($targetId === null) {
            foreach (['customerId', 'deviceId', 'invoiceId', 'ticketId', 'userId', 'id'] as $idKey) {
                if (!empty($respData[$idKey])) {
                    $targetId = (string)$respData[$idKey];
                    break;
                }
            }
        }

        $rawInput = json_decode((string)@file_get_contents('php://input'), true);
        $safeInput = is_array($rawInput) ? self::sanitizePayload($rawInput) : [];

        $labelParts = [];
        foreach (['deviceName', 'fullName', 'full_name', 'name', 'profileName', 'username', 'subject', 'title'] as $nameKey) {
            if (!empty($safeInput[$nameKey]) && is_scalar($safeInput[$nameKey])) {
                $labelParts[] = (string)$safeInput[$nameKey];
                break;
            }
            if (!empty($respData[$nameKey]) && is_scalar($respData[$nameKey])) {
                $labelParts[] = (string)$respData[$nameKey];
                break;
            }
        }

        $respMsg = trim((string)($responseData['message'] ?? ''));
        $targetLabel = !empty($labelParts) ? " ({$labelParts[0]})" : ($targetId ? " #{$targetId}" : '');
        $description = $respMsg !== ''
            ? "[{$module}] {$respMsg}{$targetLabel}"
            : "[{$module}] {$method} {$uri}{$targetLabel}";

        $tenantId = AuthMiddleware::getTenantId();
        $effectiveTenantId = $tenantId !== null
            ? (int)$tenantId
            : (int)($respData['tenantId'] ?? $safeInput['tenantId'] ?? $user['tenant_id'] ?? 1);

        self::log([
            'tenant_id'   => $effectiveTenantId,
            'user_id'     => (int)$user['user_id'],
            'log_type'    => $logType,
            'action'      => substr($action, 0, 100),
            'module'      => substr($module, 0, 100),
            'target_id'   => $targetId,
            'target_type' => substr($targetType, 0, 50),
            'description' => $description,
            'metadata'    => [
                'method'  => $method,
                'uri'     => $uri,
                'payload' => $safeInput,
            ],
        ]);
    }
    /**
     * Parse simple browser and OS from user agent
     */
    public static function parseUserAgent(?string $ua): array {
        if (!$ua) {
            return ['browser' => 'Unknown', 'platform' => 'Unknown'];
        }

        $browser = 'Other';
        if (stripos($ua, 'Firefox') !== false) {
            $browser = 'Firefox';
        } elseif (stripos($ua, 'Edg') !== false || stripos($ua, 'Edge') !== false) {
            $browser = 'Edge';
        } elseif (stripos($ua, 'Chrome') !== false) {
            $browser = 'Chrome';
        } elseif (stripos($ua, 'Safari') !== false) {
            $browser = 'Safari';
        } elseif (stripos($ua, 'Opera') !== false || stripos($ua, 'OPR') !== false) {
            $browser = 'Opera';
        }

        $platform = 'Other';
        if (stripos($ua, 'Windows') !== false) {
            $platform = 'Windows';
        } elseif (stripos($ua, 'Android') !== false) {
            $platform = 'Android';
        } elseif (stripos($ua, 'iPhone') !== false || stripos($ua, 'iPad') !== false) {
            $platform = 'iOS';
        } elseif (stripos($ua, 'Mac') !== false) {
            $platform = 'macOS';
        } elseif (stripos($ua, 'Linux') !== false) {
            $platform = 'Linux';
        }

        return ['browser' => $browser, 'platform' => $platform];
    }

    /**
     * Get client IP address
     */
    public static function getClientIp(): string {
        $remote = trim((string)($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'));
        $isTrustedProxy = $remote !== '' && filter_var($remote, FILTER_VALIDATE_IP) !== false
            && filter_var($remote, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;

        if ($isTrustedProxy) {
            $headers = [
                'HTTP_CF_CONNECTING_IP',
                'HTTP_X_REAL_IP',
                'HTTP_X_FORWARDED_FOR',
            ];
            foreach ($headers as $h) {
                if (!empty($_SERVER[$h])) {
                    $ips = explode(',', (string)$_SERVER[$h]);
                    $ip = trim($ips[0]);
                    if (filter_var($ip, FILTER_VALIDATE_IP)) {
                        return $ip;
                    }
                }
            }
        }
        return $remote !== '' ? $remote : '127.0.0.1';
    }

    /**
     * Record an audit log entry
     */
    public static function log(array $params): bool {
        self::$loggedThisRequest = true;
        try {
            $db = Database::getConnection();
            self::ensureTable($db);

            $tenantId = isset($params['tenant_id']) && $params['tenant_id'] !== null && $params['tenant_id'] !== ''
                ? (int)$params['tenant_id']
                : 1;
            $userId = isset($params['user_id']) ? (int)$params['user_id'] : null;
            $logType = $params['log_type'] ?? 'activity';
            $action = $params['action'] ?? 'action';
            $module = $params['module'] ?? null;
            $targetId = isset($params['target_id']) ? (string)$params['target_id'] : null;
            $targetType = $params['target_type'] ?? null;
            $description = $params['description'] ?? null;

            $metadata = null;
            if (isset($params['metadata'])) {
                $metadata = is_array($params['metadata'])
                    ? (json_encode($params['metadata'], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}')
                    : (string)$params['metadata'];
            }

            $ip = $params['ip_address'] ?? self::getClientIp();
            $ua = $params['user_agent'] ?? ($_SERVER['HTTP_USER_AGENT'] ?? null);

            $parsed = self::parseUserAgent($ua);
            $browser = $params['browser'] ?? $parsed['browser'];
            $platform = $params['platform'] ?? $parsed['platform'];

            $stmt = $db->prepare("INSERT INTO activity_logs (
                tenant_id, user_id, log_type, action, module, 
                target_id, target_type, description, metadata, 
                ip_address, user_agent, browser, platform, created_at
            ) VALUES (
                :tenant_id, :user_id, :log_type, :action, :module, 
                :target_id, :target_type, :description, :metadata, 
                :ip_address, :user_agent, :browser, :platform, NOW()
            )");

            return $stmt->execute([
                ':tenant_id'   => $tenantId,
                ':user_id'     => $userId,
                ':log_type'    => $logType,
                ':action'      => $action,
                ':module'      => $module,
                ':target_id'   => $targetId,
                ':target_type' => $targetType,
                ':description' => $description,
                ':metadata'    => $metadata,
                ':ip_address'  => substr($ip, 0, 45),
                ':user_agent'  => substr($ua ?? '', 0, 255),
                ':browser'     => substr($browser, 0, 100),
                ':platform'    => substr($platform, 0, 100),
            ]);
        } catch (Throwable $e) {
            error_log('ActivityLogger error: ' . $e->getMessage());
            return false;
        }
    }

    /**
     * Ensure activity_logs table exists
     */
    public static function ensureTable(PDO $pdo): void {
        static $ensured = false;
        if ($ensured) return;

        // Pure SELECT avoids implicit MySQL/MariaDB DDL commits inside active transactions
        try {
            $exists = $pdo->query("SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'activity_logs' LIMIT 1")->fetchColumn();
            if ($exists) {
                $ensured = true;
                return;
            }
        } catch (Throwable $ignore) {}

        // Never issue CREATE TABLE DDL while a transaction is active (MariaDB auto-commits active transactions on DDL)
        if ($pdo->inTransaction()) {
            return;
        }

        $ensured = true;

        $pdo->exec("CREATE TABLE IF NOT EXISTS `activity_logs` (
            `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            `tenant_id` BIGINT UNSIGNED NOT NULL,
            `user_id` BIGINT UNSIGNED DEFAULT NULL,
            `log_type` ENUM('activity', 'login', 'client_task', 'plan_update') NOT NULL DEFAULT 'activity',
            `action` VARCHAR(100) NOT NULL,
            `module` VARCHAR(100) DEFAULT NULL,
            `target_id` VARCHAR(100) DEFAULT NULL,
            `target_type` VARCHAR(50) DEFAULT NULL,
            `description` TEXT DEFAULT NULL,
            `metadata` LONGTEXT DEFAULT NULL,
            `ip_address` VARCHAR(45) DEFAULT NULL,
            `user_agent` VARCHAR(255) DEFAULT NULL,
            `browser` VARCHAR(100) DEFAULT NULL,
            `platform` VARCHAR(100) DEFAULT NULL,
            `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`id`),
            KEY `idx_act_tenant_type_created` (`tenant_id`, `log_type`, `created_at` DESC),
            KEY `idx_act_tenant_user_created` (`tenant_id`, `user_id`, `created_at` DESC),
            KEY `idx_act_tenant_action` (`tenant_id`, `action`),
            KEY `idx_act_target` (`tenant_id`, `target_type`, `target_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;");
    }
}
