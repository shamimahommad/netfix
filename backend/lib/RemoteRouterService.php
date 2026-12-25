<?php
/**
 * Mugdho ISP SaaS - Remote Customer Router Access Service
 * Coordinates 6-digit OTP pairing and reverse-tunnel state synchronization
 * between PHP API, Node.js WebSocket Relay (127.0.0.1:4105), and Customer App.
 */

require_once __DIR__ . '/Response.php';
require_once __DIR__ . '/ActivityLogger.php';
require_once __DIR__ . '/HierarchySecurityService.php';

class RemoteRouterService {
    public const CODE_LENGTH = 6;
    public const REQUEST_TTL_SECONDS = 600;   // 10 min for customer to approve request
    public const SESSION_TTL_SECONDS = 1800;  // 30 min max active router tunnel
    public const MAX_FAILED_ATTEMPTS = 5;
    public const ALLOWED_PORTS = [80, 81, 443, 8000, 8080, 8081, 8443, 8888];

    private static bool $schemaEnsured = false;

    public static function ensureSchema(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }
        self::$schemaEnsured = true;
        try {
            $db->exec("CREATE TABLE IF NOT EXISTS `remote_router_sessions` (
                `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                `session_uid` VARCHAR(64) NOT NULL,
                `tenant_id` BIGINT UNSIGNED NOT NULL,
                `customer_id` BIGINT UNSIGNED NOT NULL,
                `requested_by_user_id` BIGINT UNSIGNED NOT NULL,
                `requested_by_name` VARCHAR(120) DEFAULT NULL,
                `requested_by_role` VARCHAR(50) DEFAULT NULL,
                `status` ENUM('requested','approved','connected','verified','closed','expired') NOT NULL DEFAULT 'requested',
                `pairing_code_hash` VARCHAR(128) DEFAULT NULL,
                `pairing_code_plain` VARCHAR(12) DEFAULT NULL,
                `tunnel_token` VARCHAR(96) NOT NULL,
                `relay_token` VARCHAR(96) DEFAULT NULL,
                `router_ip` VARCHAR(45) DEFAULT NULL,
                `router_port` SMALLINT UNSIGNED NOT NULL DEFAULT 80,
                `router_scheme` VARCHAR(10) NOT NULL DEFAULT 'http',
                `wifi_ssid` VARCHAR(120) DEFAULT NULL,
                `device_name` VARCHAR(120) DEFAULT NULL,
                `failed_attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
                `bytes_in` BIGINT UNSIGNED NOT NULL DEFAULT 0,
                `bytes_out` BIGINT UNSIGNED NOT NULL DEFAULT 0,
                `requested_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                `approved_at` DATETIME DEFAULT NULL,
                `verified_at` DATETIME DEFAULT NULL,
                `closed_at` DATETIME DEFAULT NULL,
                `expires_at` DATETIME NOT NULL,
                `last_seen_at` DATETIME DEFAULT NULL,
                `closed_reason` VARCHAR(120) DEFAULT NULL,
                `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uq_rr_session_uid` (`session_uid`),
                UNIQUE KEY `uq_rr_relay_token` (`relay_token`),
                KEY `idx_rr_customer_status` (`tenant_id`, `customer_id`, `status`, `expires_at`),
                KEY `idx_rr_expires` (`status`, `expires_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (Throwable $e) {
            error_log('RemoteRouterService ensureSchema notice: ' . $e->getMessage());
        }
    }

    private static function getStateDir(): string {
        $custom = getenv('REMOTE_ROUTER_STATE_DIR');
        $base = $custom ? rtrim($custom, '/\\') : dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'remote-router';
        foreach (['', 'tunnels', 'relays', 'stats'] as $sub) {
            $dir = $sub === '' ? $base : $base . DIRECTORY_SEPARATOR . $sub;
            if (!is_dir($dir)) {
                @mkdir($dir, 0775, true);
            }
        }
        return $base;
    }

    private static function getInternalSecret(): string {
        $envSecret = getenv('REMOTE_ROUTER_INTERNAL_SECRET');
        if ($envSecret) {
            return $envSecret;
        }
        $base = getenv('JWT_SECRET') ?: 'mugdho-isp-remote-router-relay-local-key';
        return hash('sha256', 'rr:' . $base);
    }

    private static function hashPairingCode(string $sessionUid, string $code): string {
        return hash_hmac('sha256', $sessionUid . ':' . $code, self::getInternalSecret());
    }

    public static function validateLanRouterIp(?string $ip): ?string {
        if (!$ip) return null;
        $ip = trim($ip);
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return null;
        }
        $long = ip2long($ip);
        if ($long === false) return null;
        $unsigned = (int)sprintf('%u', $long);

        // Strictly allow ONLY private RFC1918 IPv4 LAN gateways
        // 10.0.0.0/8 (167772160 .. 184549375)
        // 172.16.0.0/12 (2886729728 .. 2887778303)
        // 192.168.0.0/16 (3232235520 .. 3232301055)
        $isPrivate =
            ($unsigned >= 167772160 && $unsigned <= 184549375) ||
            ($unsigned >= 2886729728 && $unsigned <= 2887778303) ||
            ($unsigned >= 3232235520 && $unsigned <= 3232301055);

        return $isPrivate ? $ip : null;
    }

    public static function validateRouterPort($port): int {
        $p = (int)$port;
        return in_array($p, self::ALLOWED_PORTS, true) ? $p : 80;
    }

    public static function validateRouterScheme(?string $scheme): string {
        return strtolower(trim((string)$scheme)) === 'https' ? 'https' : 'http';
    }

    private static function writeJsonAtomic(string $path, array $payload): void {
        $tmp = $path . '.' . getmypid() . '.' . uniqid('', true) . '.tmp';
        @file_put_contents($tmp, json_encode($payload, JSON_UNESCAPED_SLASHES));
        @rename($tmp, $path);
    }

    private static function readStatsFile(string $sessionUid): array {
        $dir = self::getStateDir();
        $statsFile = $dir . DIRECTORY_SEPARATOR . 'stats' . DIRECTORY_SEPARATOR . basename($sessionUid) . '.json';
        if (!is_file($statsFile)) {
            return ['connected' => false, 'bytes_in' => 0, 'bytes_out' => 0, 'requests_count' => 0];
        }
        $raw = @file_get_contents($statsFile);
        $decoded = $raw ? json_decode($raw, true) : null;
        return is_array($decoded) ? $decoded : ['connected' => false, 'bytes_in' => 0, 'bytes_out' => 0, 'requests_count' => 0];
    }

    private static function syncRelayFiles(array $session): void {
        $dir = self::getStateDir();
        $sessionUid = basename((string)$session['session_uid']);
        $expiresAtMs = strtotime($session['expires_at'] . ' UTC') ? (strtotime($session['expires_at']) * 1000) : ((time() + self::SESSION_TTL_SECONDS) * 1000);
        // Server runs in Asia/Dhaka via PHP timezone; strtotime($session['expires_at']) matches PHP date()
        $expiresTs = strtotime((string)$session['expires_at']);
        if ($expiresTs !== false) {
            $expiresAtMs = $expiresTs * 1000;
        }

        $tunnelFile = $dir . DIRECTORY_SEPARATOR . 'tunnels' . DIRECTORY_SEPARATOR . $sessionUid . '.json';
        $tunnelData = [
            'session_uid' => $sessionUid,
            'tunnel_token' => (string)$session['tunnel_token'],
            'relay_token' => !empty($session['relay_token']) ? (string)$session['relay_token'] : null,
            'status' => (string)$session['status'],
            'router_ip' => $session['router_ip'] ?? null,
            'router_port' => (int)($session['router_port'] ?? 80),
            'router_scheme' => (string)($session['router_scheme'] ?? 'http'),
            'expires_at_ms' => $expiresAtMs,
            'updated_at_ms' => (int)(microtime(true) * 1000),
        ];
        self::writeJsonAtomic($tunnelFile, $tunnelData);

        if (!empty($session['relay_token'])) {
            $relayToken = basename((string)$session['relay_token']);
            $relayFile = $dir . DIRECTORY_SEPARATOR . 'relays' . DIRECTORY_SEPARATOR . $relayToken . '.json';
            if (in_array($session['status'], ['closed', 'expired'], true)) {
                @unlink($relayFile);
            } else {
                self::writeJsonAtomic($relayFile, [
                    'relay_token' => $relayToken,
                    'session_uid' => $sessionUid,
                    'router_ip' => $session['router_ip'] ?? null,
                    'router_port' => (int)($session['router_port'] ?? 80),
                    'router_scheme' => (string)($session['router_scheme'] ?? 'http'),
                    'expires_at_ms' => $expiresAtMs,
                ]);
            }
        }
    }

    private static function notifyRelay(string $endpoint, array $payload): void {
        $relayBase = rtrim(getenv('REMOTE_ROUTER_RELAY_URL') ?: 'http://127.0.0.1:4105', '/');
        $url = $relayBase . $endpoint;
        $ctx = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: application/json\r\nX-Relay-Secret: " . self::getInternalSecret() . "\r\n",
                'content' => json_encode($payload, JSON_UNESCAPED_SLASHES),
                'timeout' => 1.5,
                'ignore_errors' => true,
            ],
        ]);
        @file_get_contents($url, false, $ctx);
    }

    public static function sweepExpired(PDO $db): void {
        try {
            $stmt = $db->query("SELECT session_uid, relay_token FROM remote_router_sessions WHERE status IN ('requested','approved','connected','verified') AND expires_at <= NOW() LIMIT 50");
            $expired = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
            if (!empty($expired)) {
                $db->exec("UPDATE remote_router_sessions SET status = 'expired', closed_at = NOW(), closed_reason = 'expired', pairing_code_plain = NULL WHERE status IN ('requested','approved','connected','verified') AND expires_at <= NOW()");
                foreach ($expired as $row) {
                    $row['status'] = 'expired';
                    $row['expires_at'] = date('Y-m-d H:i:s', time() - 60);
                    self::syncRelayFiles($row);
                    self::notifyRelay('/internal/close', ['session_uid' => $row['session_uid']]);
                }
            }
        } catch (Throwable $e) {
            error_log('RemoteRouterService sweepExpired notice: ' . $e->getMessage());
        }
    }

    public static function getActiveForCustomer(PDO $db, int $tenantId, int $customerId): ?array {
        self::ensureSchema($db);
        self::sweepExpired($db);
        $stmt = $db->prepare("SELECT * FROM remote_router_sessions
            WHERE tenant_id = :tid AND customer_id = :cid
              AND status IN ('requested','approved','connected','verified')
              AND expires_at > NOW()
            ORDER BY id DESC LIMIT 1");
        $stmt->execute(['tid' => $tenantId, 'cid' => $customerId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }
        $tunnelFile = self::getStateDir() . DIRECTORY_SEPARATOR . 'tunnels' . DIRECTORY_SEPARATOR . basename((string)$row['session_uid']) . '.json';
        if (is_file($tunnelFile)) {
            $tRaw = @file_get_contents($tunnelFile);
            $tJson = $tRaw ? json_decode($tRaw, true) : null;
            if (is_array($tJson) && ($tJson['status'] ?? '') === 'closed') {
                $reason = substr((string)($tJson['closed_reason'] ?? 'closed_from_bar'), 0, 120);
                $db->prepare("UPDATE remote_router_sessions SET status = 'closed', closed_at = COALESCE(closed_at, NOW()), closed_reason = :reason, pairing_code_plain = NULL WHERE id = :id")
                   ->execute(['reason' => $reason, 'id' => $row['id']]);
                return null;
            }
        }
        $stats = self::readStatsFile((string)$row['session_uid']);
        $row['_tunnel_connected'] = (bool)($stats['connected'] ?? false);
        $row['_bytes_in'] = (int)($stats['bytes_in'] ?? 0);
        $row['_bytes_out'] = (int)($stats['bytes_out'] ?? 0);
        $row['_requests_count'] = (int)($stats['requests_count'] ?? 0);

        if ($row['_tunnel_connected'] && $row['status'] === 'approved') {
            $db->prepare("UPDATE remote_router_sessions SET status = 'connected', last_seen_at = NOW(), bytes_in = :bi, bytes_out = :bo WHERE id = :id")
               ->execute(['bi' => $row['_bytes_in'], 'bo' => $row['_bytes_out'], 'id' => $row['id']]);
            $row['status'] = 'connected';
        } elseif ($row['_tunnel_connected']) {
            $db->prepare("UPDATE remote_router_sessions SET last_seen_at = NOW(), bytes_in = :bi, bytes_out = :bo WHERE id = :id")
               ->execute(['bi' => $row['_bytes_in'], 'bo' => $row['_bytes_out'], 'id' => $row['id']]);
        }
        return $row;
    }

    /**
     * Format session row for ISP Staff (NEVER includes pairing_code_plain or tunnel_token)
     */
    public static function formatStaffPayload(?array $row, int $viewerUserId, bool $isAdmin = false): array {
        if (!$row) {
            return [
                'active' => false,
                'session' => null,
            ];
        }
        $expiresAtTs = strtotime((string)$row['expires_at']) ?: time();
        $remainingSeconds = max(0, $expiresAtTs - time());
        $canViewRelayUrl = ($row['status'] === 'verified')
            && !empty($row['relay_token'])
            && ($isAdmin || (int)$row['requested_by_user_id'] === $viewerUserId);

        return [
            'active' => true,
            'session' => [
                'sessionUid' => (string)$row['session_uid'],
                'status' => (string)$row['status'],
                'tunnelConnected' => (bool)($row['_tunnel_connected'] ?? false),
                'requestedByName' => $row['requested_by_name'] ?? 'ISP Staff',
                'requestedByRole' => $row['requested_by_role'] ?? 'staff',
                'routerIp' => $row['router_ip'] ?? null,
                'routerPort' => (int)($row['router_port'] ?? 80),
                'routerScheme' => $row['router_scheme'] ?? 'http',
                'wifiSsid' => $row['wifi_ssid'] ?? null,
                'deviceName' => $row['device_name'] ?? null,
                'failedAttempts' => (int)($row['failed_attempts'] ?? 0),
                'maxAttempts' => self::MAX_FAILED_ATTEMPTS,
                'bytesIn' => (int)($row['_bytes_in'] ?? $row['bytes_in'] ?? 0),
                'bytesOut' => (int)($row['_bytes_out'] ?? $row['bytes_out'] ?? 0),
                'requestsCount' => (int)($row['_requests_count'] ?? 0),
                'requestedAt' => $row['requested_at'],
                'approvedAt' => $row['approved_at'],
                'verifiedAt' => $row['verified_at'],
                'expiresAt' => $row['expires_at'],
                'remainingSeconds' => $remainingSeconds,
                'relayUrl' => $canViewRelayUrl ? ('/rh/' . $row['relay_token'] . '/') : null,
            ],
        ];
    }

    /**
     * Format session row for Subscriber Customer App
     */
    public static function formatCustomerPayload(?array $row, string $ispName = 'Your ISP'): array {
        if (!$row) {
            return [
                'active' => false,
                'session' => null,
            ];
        }
        $expiresAtTs = strtotime((string)$row['expires_at']) ?: time();
        $remainingSeconds = max(0, $expiresAtTs - time());
        $sessionUid = (string)$row['session_uid'];
        $tunnelToken = (string)$row['tunnel_token'];

        return [
            'active' => true,
            'session' => [
                'sessionUid' => $sessionUid,
                'status' => (string)$row['status'],
                'ispName' => $ispName,
                'requestedByName' => $row['requested_by_name'] ?? 'ISP Support',
                'requestedByRole' => $row['requested_by_role'] ?? 'staff',
                'pairingCode' => !empty($row['pairing_code_plain']) ? (string)$row['pairing_code_plain'] : null,
                'tunnelToken' => $tunnelToken,
                'wsPath' => '/ws/rh-tunnel?session=' . rawurlencode($sessionUid) . '&token=' . rawurlencode($tunnelToken),
                'tunnelConnected' => (bool)($row['_tunnel_connected'] ?? false),
                'routerIp' => $row['router_ip'] ?? null,
                'routerPort' => (int)($row['router_port'] ?? 80),
                'routerScheme' => $row['router_scheme'] ?? 'http',
                'wifiSsid' => $row['wifi_ssid'] ?? null,
                'bytesIn' => (int)($row['_bytes_in'] ?? $row['bytes_in'] ?? 0),
                'bytesOut' => (int)($row['_bytes_out'] ?? $row['bytes_out'] ?? 0),
                'requestsCount' => (int)($row['_requests_count'] ?? 0),
                'requestedAt' => $row['requested_at'],
                'approvedAt' => $row['approved_at'],
                'verifiedAt' => $row['verified_at'],
                'expiresAt' => $row['expires_at'],
                'remainingSeconds' => $remainingSeconds,
            ],
        ];
    }

    public static function createOrRefreshRequest(PDO $db, int $tenantId, int $customerId, array $actorUser): array {
        self::ensureSchema($db);
        self::sweepExpired($db);

        // Close any previous open/unverified sessions cleanly
        $prevStmt = $db->prepare("SELECT session_uid, relay_token FROM remote_router_sessions WHERE tenant_id = :tid AND customer_id = :cid AND status IN ('requested','approved','connected')");
        $prevStmt->execute(['tid' => $tenantId, 'cid' => $customerId]);
        foreach ($prevStmt->fetchAll(PDO::FETCH_ASSOC) as $prev) {
            self::closeSessionByUid($db, $tenantId, $customerId, (string)$prev['session_uid'], 'replaced_by_new_request');
        }

        // If already verified session exists, keep it unless closed; or allow new request if requested explicitly
        $sessionUid = 'rr_' . bin2hex(random_bytes(16));
        $tunnelToken = bin2hex(random_bytes(24));
        $code = str_pad((string)random_int(0, 999999), self::CODE_LENGTH, '0', STR_PAD_LEFT);
        $codeHash = self::hashPairingCode($sessionUid, $code);
        $expiresAt = date('Y-m-d H:i:s', time() + self::REQUEST_TTL_SECONDS);

        $actorName = trim((string)($actorUser['full_name'] ?? $actorUser['name'] ?? $actorUser['username'] ?? 'ISP Support'));
        $actorRole = (string)($actorUser['role'] ?? 'staff');

        $stmt = $db->prepare("INSERT INTO remote_router_sessions
            (session_uid, tenant_id, customer_id, requested_by_user_id, requested_by_name, requested_by_role, status, pairing_code_hash, pairing_code_plain, tunnel_token, expires_at)
            VALUES (:uid, :tid, :cid, :actor_id, :actor_name, :actor_role, 'requested', :code_hash, :code_plain, :tunnel_token, :expires_at)");
        $stmt->execute([
            'uid' => $sessionUid,
            'tid' => $tenantId,
            'cid' => $customerId,
            'actor_id' => (int)($actorUser['user_id'] ?? 0),
            'actor_name' => mb_substr($actorName, 0, 120),
            'actor_role' => mb_substr($actorRole, 0, 50),
            'code_hash' => $codeHash,
            'code_plain' => $code,
            'tunnel_token' => $tunnelToken,
            'expires_at' => $expiresAt,
        ]);

        try {
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => $actorUser['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'remote_router_requested',
                'module' => 'customers',
                'target_id' => (string)$customerId,
                'target_type' => 'customer',
                'description' => "Requested remote router access session ({$sessionUid}) for customer #{$customerId}",
                'metadata' => ['session_uid' => $sessionUid, 'customer_id' => $customerId],
            ]);
        } catch (Throwable $e) {}

        return self::getActiveForCustomer($db, $tenantId, $customerId) ?? [];
    }

    public static function customerApprove(PDO $db, int $tenantId, int $customerId, array $input): array {
        self::ensureSchema($db);
        self::sweepExpired($db);

        $routerIp = self::validateLanRouterIp($input['router_ip'] ?? $input['routerIp'] ?? null);
        if (!$routerIp) {
            Response::error('Please connect to your home Wi-Fi router network (valid LAN gateway IP required).', 400);
        }
        $routerPort = self::validateRouterPort($input['router_port'] ?? $input['routerPort'] ?? 80);
        $routerScheme = self::validateRouterScheme($input['router_scheme'] ?? $input['routerScheme'] ?? 'http');
        $wifiSsid = isset($input['wifi_ssid']) ? mb_substr(trim((string)$input['wifi_ssid']), 0, 120) : (isset($input['wifiSsid']) ? mb_substr(trim((string)$input['wifiSsid']), 0, 120) : null);
        $deviceName = isset($input['device_name']) ? mb_substr(trim((string)$input['device_name']), 0, 120) : (isset($input['deviceName']) ? mb_substr(trim((string)$input['deviceName']), 0, 120) : null);
        $requestedUid = trim((string)($input['session_uid'] ?? $input['sessionUid'] ?? ''));

        $expiresAt = date('Y-m-d H:i:s', time() + self::SESSION_TTL_SECONDS);

        $existing = self::getActiveForCustomer($db, $tenantId, $customerId);
        if ($existing && ($requestedUid === '' || $existing['session_uid'] === $requestedUid)) {
            $newStatus = in_array($existing['status'], ['connected', 'verified'], true) ? $existing['status'] : 'approved';
            // Ensure pairing code exists if previously cleared or missing
            $plainCode = !empty($existing['pairing_code_plain'])
                ? (string)$existing['pairing_code_plain']
                : str_pad((string)random_int(0, 999999), self::CODE_LENGTH, '0', STR_PAD_LEFT);
            $codeHash = !empty($existing['pairing_code_hash']) && !empty($existing['pairing_code_plain'])
                ? (string)$existing['pairing_code_hash']
                : self::hashPairingCode((string)$existing['session_uid'], $plainCode);

            $stmt = $db->prepare("UPDATE remote_router_sessions
                SET status = :st,
                    pairing_code_hash = :ch,
                    pairing_code_plain = :cp,
                    router_ip = :rip,
                    router_port = :rport,
                    router_scheme = :rscheme,
                    wifi_ssid = COALESCE(:ssid, wifi_ssid),
                    device_name = COALESCE(:dname, device_name),
                    approved_at = COALESCE(approved_at, NOW()),
                    expires_at = :exp
                WHERE id = :id");
            $stmt->execute([
                'st' => $newStatus,
                'ch' => $codeHash,
                'cp' => $plainCode,
                'rip' => $routerIp,
                'rport' => $routerPort,
                'rscheme' => $routerScheme,
                'ssid' => $wifiSsid ?: null,
                'dname' => $deviceName ?: null,
                'exp' => $expiresAt,
                'id' => $existing['id'],
            ]);
        } else {
            // Self-initiated customer support session (no prior staff click needed)
            $sessionUid = 'rr_' . bin2hex(random_bytes(16));
            $tunnelToken = bin2hex(random_bytes(24));
            $plainCode = str_pad((string)random_int(0, 999999), self::CODE_LENGTH, '0', STR_PAD_LEFT);
            $codeHash = self::hashPairingCode($sessionUid, $plainCode);

            $stmt = $db->prepare("INSERT INTO remote_router_sessions
                (session_uid, tenant_id, customer_id, requested_by_user_id, requested_by_name, requested_by_role, status, pairing_code_hash, pairing_code_plain, tunnel_token, router_ip, router_port, router_scheme, wifi_ssid, device_name, approved_at, expires_at)
                VALUES (:uid, :tid, :cid, 0, 'Customer Self-Support', 'customer', 'approved', :ch, :cp, :tt, :rip, :rport, :rscheme, :ssid, :dname, NOW(), :exp)");
            $stmt->execute([
                'uid' => $sessionUid,
                'tid' => $tenantId,
                'cid' => $customerId,
                'ch' => $codeHash,
                'cp' => $plainCode,
                'tt' => $tunnelToken,
                'rip' => $routerIp,
                'rport' => $routerPort,
                'rscheme' => $routerScheme,
                'ssid' => $wifiSsid ?: null,
                'dname' => $deviceName ?: null,
                'exp' => $expiresAt,
            ]);
        }

        $updated = self::getActiveForCustomer($db, $tenantId, $customerId);
        if ($updated) {
            self::syncRelayFiles($updated);
            self::notifyRelay('/internal/session-sync', [
                'session_uid' => $updated['session_uid'],
                'status' => $updated['status'],
            ]);
        }
        return $updated ?? [];
    }

    public static function verifyCodeAndIssueRelay(PDO $db, int $tenantId, int $customerId, array $actorUser, string $code): array {
        self::ensureSchema($db);
        self::sweepExpired($db);

        $cleanCode = preg_replace('/\D/', '', trim($code));
        if (strlen($cleanCode) !== self::CODE_LENGTH) {
            Response::error('Please enter the valid 6-digit verification code from the customer app.', 400);
        }

        $session = self::getActiveForCustomer($db, $tenantId, $customerId);
        if (!$session) {
            Response::error('No active remote router session found. Click "Request Remote Access" first.', 404);
        }
        if ($session['status'] === 'requested') {
            Response::error('Waiting for customer approval in their Mobile App on Home Wi-Fi.', 409);
        }
        if (empty($session['router_ip'])) {
            Response::error('Customer router gateway is not detected yet. Ask customer to tap Approve & Connect on Home Wi-Fi.', 409);
        }

        $expectedHash = (string)($session['pairing_code_hash'] ?? '');
        $providedHash = self::hashPairingCode((string)$session['session_uid'], $cleanCode);

        if ($expectedHash === '' || !hash_equals($expectedHash, $providedHash)) {
            $attempts = (int)($session['failed_attempts'] ?? 0) + 1;
            $remaining = max(0, self::MAX_FAILED_ATTEMPTS - $attempts);
            if ($attempts >= self::MAX_FAILED_ATTEMPTS) {
                self::closeSessionByUid($db, $tenantId, $customerId, (string)$session['session_uid'], 'max_attempts_exceeded');
                Response::error('Too many incorrect 6-digit codes. Session closed for security. Please request a new session.', 423);
            }
            $db->prepare("UPDATE remote_router_sessions SET failed_attempts = :fa WHERE id = :id")
               ->execute(['fa' => $attempts, 'id' => $session['id']]);
            Response::error("Invalid 6-digit verification code. {$remaining} attempt(s) remaining.", 403);
        }

        if ($session['status'] === 'verified' && !empty($session['relay_token'])) {
            self::syncRelayFiles($session);
            return $session;
        }

        // Valid 6-digit code! Generate unguessable relay token & mark verified
        $relayToken = bin2hex(random_bytes(24));
        $db->prepare("UPDATE remote_router_sessions
            SET status = 'verified',
                relay_token = :rt,
                requested_by_user_id = CASE WHEN requested_by_user_id = 0 THEN :uid ELSE requested_by_user_id END,
                pairing_code_plain = NULL,
                verified_at = NOW()
            WHERE id = :id")
           ->execute([
               'rt' => $relayToken,
               'uid' => (int)($actorUser['user_id'] ?? 0),
               'id' => $session['id'],
           ]);

        $verifiedSession = self::getActiveForCustomer($db, $tenantId, $customerId) ?? [];
        if ($verifiedSession) {
            self::syncRelayFiles($verifiedSession);
            self::notifyRelay('/internal/session-sync', [
                'session_uid' => $verifiedSession['session_uid'],
                'status' => 'verified',
            ]);
        }

        try {
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => $actorUser['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'remote_router_verified',
                'module' => 'customers',
                'target_id' => (string)$customerId,
                'target_type' => 'customer',
                'description' => "Verified 6-digit remote router code and opened tunnel for customer #{$customerId}",
                'metadata' => ['session_uid' => $session['session_uid'], 'router_ip' => $session['router_ip']],
            ]);
        } catch (Throwable $e) {}

        return $verifiedSession;
    }

    public static function closeActiveForCustomer(PDO $db, int $tenantId, int $customerId, string $reason = 'closed_by_user', ?int $actorUserId = null): bool {
        self::ensureSchema($db);
        $stmt = $db->prepare("SELECT session_uid, relay_token FROM remote_router_sessions WHERE tenant_id = :tid AND customer_id = :cid AND status IN ('requested','approved','connected','verified')");
        $stmt->execute(['tid' => $tenantId, 'cid' => $customerId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if (empty($rows)) {
            return false;
        }
        foreach ($rows as $row) {
            self::closeSessionByUid($db, $tenantId, $customerId, (string)$row['session_uid'], $reason);
        }
        if ($actorUserId) {
            try {
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $actorUserId,
                    'log_type' => 'client_task',
                    'action' => 'remote_router_closed',
                    'module' => 'customers',
                    'target_id' => (string)$customerId,
                    'target_type' => 'customer',
                    'description' => "Ended remote router session for customer #{$customerId} ({$reason})",
                ]);
            } catch (Throwable $e) {}
        }
        return true;
    }

    private static function closeSessionByUid(PDO $db, int $tenantId, int $customerId, string $sessionUid, string $reason): void {
        $stmt = $db->prepare("SELECT * FROM remote_router_sessions WHERE tenant_id = :tid AND customer_id = :cid AND session_uid = :uid LIMIT 1");
        $stmt->execute(['tid' => $tenantId, 'cid' => $customerId, 'uid' => $sessionUid]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return;

        $stats = self::readStatsFile($sessionUid);
        $db->prepare("UPDATE remote_router_sessions
            SET status = 'closed',
                closed_at = NOW(),
                closed_reason = :reason,
                pairing_code_plain = NULL,
                bytes_in = GREATEST(bytes_in, :bi),
                bytes_out = GREATEST(bytes_out, :bo)
            WHERE id = :id")
           ->execute([
               'reason' => mb_substr($reason, 0, 120),
               'bi' => (int)($stats['bytes_in'] ?? 0),
               'bo' => (int)($stats['bytes_out'] ?? 0),
               'id' => $row['id'],
           ]);

        $row['status'] = 'closed';
        self::syncRelayFiles($row);
        self::notifyRelay('/internal/close', ['session_uid' => $sessionUid]);
    }
}
