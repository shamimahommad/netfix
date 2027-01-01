<?php
/**
 * Mugdho ISP SaaS - MikroTik Real Hardware Sync & Provisioning Engine
 * Communicates with RouterOS v6/v7 to manage PPPoE secrets, active sessions,
 * MAC binding, bandwidth profiles, and live online telemetry.
 */

require_once __DIR__ . '/RouterosAPI.php';
require_once __DIR__ . '/MikrotikRestClient.php';
require_once __DIR__ . '/PppoeLogStore.php';
require_once __DIR__ . '/MonthlyTrafficService.php';

class MikrotikSyncService {
    /**
     * Parse RouterOS uptime string into integer seconds
     */
    public static function parseUptime(?string $uptime): int {
        if (empty($uptime)) return 0;
        $uptime = trim($uptime);
        if (is_numeric($uptime)) return (int)$uptime;
        
        $seconds = 0;
        // Check for "Xw" (weeks)
        if (preg_match('/(\d+)\s*w/i', $uptime, $m)) {
            $seconds += (int)$m[1] * 7 * 86400;
        }
        // Check for "Xd" (days)
        if (preg_match('/(\d+)\s*d/i', $uptime, $m)) {
            $seconds += (int)$m[1] * 86400;
        }
        // Check for "Xh" (hours)
        if (preg_match('/(\d+)\s*h/i', $uptime, $m)) {
            $seconds += (int)$m[1] * 3600;
        }
        // Check for "Xm" (minutes)
        if (preg_match('/(\d+)\s*m/i', $uptime, $m)) {
            $seconds += (int)$m[1] * 60;
        }
        // Check for "Xs" (seconds)
        if (preg_match('/(\d+)\s*s/i', $uptime, $m)) {
            $seconds += (int)$m[1];
        }
        // Check for HH:MM:SS or HH:MM format (e.g. "14d 06:22:15" or alone "06:22:15")
        if (preg_match('/(?:^|\s+|d)(\d{1,2}):(\d{2})(?::(\d{2}))?/', $uptime, $m)) {
            $seconds += (int)$m[1] * 3600;
            $seconds += (int)$m[2] * 60;
            if (!empty($m[3])) {
                $seconds += (int)$m[3];
            }
        }
        return $seconds;
    }

    /**
     * Resolve the MikroTik router for a customer
     */
    public static function getRouter(PDO $db, $customerId, ?int $tenantId = null): ?array {
        // First check customer_network_accounts
        $stmt = $db->prepare("SELECT nd.* 
            FROM customer_network_accounts na
            JOIN network_devices nd ON nd.network_device_id = na.network_device_id
            WHERE na.customer_id = :cid AND nd.device_type != 'olt' LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $router = $stmt->fetch();
        if ($router) return $router;

        // Second check customer_services
        $stmt = $db->prepare("SELECT nd.* 
            FROM customer_services cs
            JOIN network_devices nd ON nd.network_device_id = cs.network_device_id
            WHERE cs.customer_id = :cid AND nd.device_type != 'olt' LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $router = $stmt->fetch();
        if ($router) return $router;

        // Fallback to active router for tenant
        if ($tenantId) {
            $stmt = $db->prepare("SELECT * FROM network_devices 
                WHERE tenant_id = :tid AND (device_type = 'router' OR vendor = 'mikrotik') AND device_type != 'olt' AND status = 'active' 
                ORDER BY network_device_id ASC LIMIT 1");
            $stmt->execute(['tid' => $tenantId]);
            return $stmt->fetch() ?: null;
        }

        // Global fallback
        $stmt = $db->query("SELECT * FROM network_devices 
            WHERE (device_type = 'router' OR vendor = 'mikrotik') AND device_type != 'olt' AND status = 'active' 
            ORDER BY network_device_id ASC LIMIT 1");
        return $stmt->fetch() ?: null;
    }

    /**
     * Detect configured Winbox service port from connected RouterOS (/ip/service/print).
     */
    public static function detectWinboxPort(object $api): ?int {
        try {
            $services = $api->comm('/ip/service/print');
            if (!is_array($services)) {
                return null;
            }
            foreach ($services as $svc) {
                if (!is_array($svc)) continue;
                if (strtolower(trim((string)($svc['name'] ?? ''))) === 'winbox') {
                    $port = (int)($svc['port'] ?? 0);
                    if ($port >= 1 && $port <= 65535) {
                        return $port;
                    }
                }
            }
        } catch (\Throwable $e) {
            // Non-fatal: router user may lack read policy or transient timeout
        }
        return null;
    }

    /**
     * Auto-update network_devices.winbox_port whenever we log into a MikroTik router
     * if winbox_port is missing or differs from the router's actual /ip/service config.
     */
    public static function syncWinboxPort(object $api, array $router, bool $forceCheck = false): ?int {
        $deviceType = strtolower(trim((string)($router['device_type'] ?? 'router')));
        $vendor = strtolower(trim((string)($router['vendor'] ?? 'mikrotik')));
        if ($deviceType !== 'router' && $vendor !== 'mikrotik') {
            return null;
        }

        require_once __DIR__ . '/RedisClient.php';
        $routerId = (int)($router['network_device_id'] ?? $router['id'] ?? 0);
        $currentPort = (int)($router['winbox_port'] ?? 0);

        $cacheDir = __DIR__ . '/../cache';
        $winboxKey = $routerId > 0 ? "router:winbox_checked:{$routerId}" : null;
        $cacheFile = $routerId > 0 ? ($cacheDir . '/router_' . $routerId . '_winbox_checked.txt') : null;

        if (!$forceCheck && $winboxKey && $currentPort > 0 && RedisClient::cacheGet($winboxKey, $cacheFile, 600) !== null) {
            return $currentPort;
        }

        $detected = self::detectWinboxPort($api);
        if ($winboxKey) {
            RedisClient::cacheSet($winboxKey, (string)($detected ?? $currentPort), 600, $cacheFile);
        }

        if ($detected !== null && $detected !== $currentPort && $routerId > 0) {
            try {
                require_once __DIR__ . '/../config/database.php';
                $db = Database::getConnection();
                $stmt = $db->prepare("UPDATE network_devices SET winbox_port = :wp WHERE network_device_id = :id");
                $stmt->execute(['wp' => $detected, 'id' => $routerId]);
            } catch (\Throwable $e) {
                // Non-fatal
            }
        }

        return $detected ?? ($currentPort > 0 ? $currentPort : null);
    }

    private static function markRouterReachability(int $routerId, bool $online, ?string $prevStatus = null): void {
        if ($routerId <= 0) {
            return;
        }
        require_once __DIR__ . '/RedisClient.php';
        $offlineKey = "router:unreachable:{$routerId}";
        $offlineFile = __DIR__ . '/../cache/router_' . $routerId . '_unreachable.txt';

        if ($online) {
            RedisClient::cacheDel($offlineKey, $offlineFile);
            if ($prevStatus === 'offline') {
                try {
                    require_once __DIR__ . '/../config/database.php';
                    $db = Database::getConnection();
                    $db->prepare("UPDATE network_devices SET status = 'active', last_sync_at = NOW() WHERE network_device_id = :id AND status = 'offline'")
                        ->execute(['id' => $routerId]);
                } catch (\Throwable $ignored) {}
            }
            return;
        }

        RedisClient::cacheSet($offlineKey, (string)time(), 120, $offlineFile);
        if ($prevStatus === null || $prevStatus === 'active') {
            try {
                require_once __DIR__ . '/../config/database.php';
                $db = Database::getConnection();
                $db->prepare("UPDATE network_devices SET status = 'offline', last_sync_at = NOW() WHERE network_device_id = :id AND status = 'active'")
                    ->execute(['id' => $routerId]);
            } catch (\Throwable $ignored) {}
        }
    }

    private static function finalizeConnectedClient(object $client, array $router, bool $force = false): object {
        $routerId = (int)($router['network_device_id'] ?? $router['id'] ?? 0);
        self::markRouterReachability($routerId, true, $router['status'] ?? null);
        self::syncWinboxPort($client, $router, $force);
        return $client;
    }

    /**
     * Connect to a MikroTik router using RouterosAPI with real validation
     */
    public static function connect(array $router, int $timeout = 2, bool $force = false): ?object {
        $ip = trim($router['management_ip'] ?? '');
        if (empty($ip)) return null;

        require_once __DIR__ . '/RedisClient.php';
        $routerId = (int)($router['network_device_id'] ?? $router['id'] ?? 0);
        $offlineKey = "router:unreachable:{$routerId}";
        $offlineFile = __DIR__ . '/../cache/router_' . $routerId . '_unreachable.txt';

        // 1. Fast path: If recently verified offline (< 120 seconds) or DB already offline and not forced, return immediately
        if (!$force && $routerId > 0) {
            if (($router['status'] ?? '') === 'offline' || RedisClient::cacheGet($offlineKey, $offlineFile, 120) !== null) {
                return null;
            }
        }

        $user = $router['api_username'] ?: 'admin';
        $pass = $router['api_password'] ?: '';
        $port = (int)($router['management_port'] ?: 8728);
        $webPort = (int)($router['web_port'] ?? 0);
        $explicitApiType = strtolower(trim((string)($router['api_type'] ?? '')));

        $envTimeout = (int)(getenv('MIKROTIK_TIMEOUT') ?: 3);
        $effectiveTimeout = max(2, min(max($timeout, $envTimeout), 10));
        $preflightTimeout = max(1.5, min(2.5, (float)$effectiveTimeout));

        // Explicit Mode Enforcement:
        // - 'rest': Connect strictly via RouterOS v7 REST API (web_port)
        // - 'api' / 'api-ssl': Connect strictly via RouterOS binary API (management_port)
        if ($explicitApiType === 'rest') {
            $restPort = ($webPort > 0)
                ? $webPort
                : ((in_array($port, [80, 443, 8080, 50000], true)) ? $port : 80);
            $fp = @fsockopen($ip, $restPort, $errno, $errstr, $preflightTimeout);
            if (!$fp) {
                self::markRouterReachability($routerId, false, $router['status'] ?? null);
                return null;
            }
            fclose($fp);
            if ($routerId > 0) RedisClient::cacheDel($offlineKey, $offlineFile);

            $client = new MikrotikRestClient();
            $client->timeout = $effectiveTimeout;
            return $client->connect($ip, $user, $pass, $restPort)
                ? self::finalizeConnectedClient($client, $router, $force)
                : null;
        }

        if ($explicitApiType === 'api' || $explicitApiType === 'api-ssl') {
            $apiPort = $port > 0 ? $port : ($explicitApiType === 'api-ssl' ? 8729 : 8728);
            $fp = @fsockopen($ip, $apiPort, $errno, $errstr, $preflightTimeout);
            if (!$fp) {
                self::markRouterReachability($routerId, false, $router['status'] ?? null);
                return null;
            }
            fclose($fp);
            if ($routerId > 0) RedisClient::cacheDel($offlineKey, $offlineFile);

            $api = new RouterosAPI();
            $api->port = $apiPort;
            $api->ssl = ($explicitApiType === 'api-ssl' || $apiPort === 8729 || !empty($router['use_ssl']));
            $api->timeout = $effectiveTimeout;
            $api->attempts = 1;
            return $api->connect($ip, $user, $pass, $apiPort)
                ? self::finalizeConnectedClient($api, $router, $force)
                : null;
        }

        // Legacy fallback when api_type is unset
        $portReachable = false;
        $webPortReachable = false;
        $primaryFp = @fsockopen($ip, $port, $errno, $errstr, $preflightTimeout);
        if ($primaryFp) {
            fclose($primaryFp);
            $portReachable = true;
        }
        if ($webPort > 0 && $webPort !== $port && !$portReachable) {
            $webFp = @fsockopen($ip, $webPort, $errno, $errstr, $preflightTimeout);
            if ($webFp) {
                fclose($webFp);
                $webPortReachable = true;
            }
        }
        $reachable = $portReachable || $webPortReachable;

        if (!$reachable) {
            self::markRouterReachability($routerId, false, $router['status'] ?? null);
            return null;
        }

        // Router is reachable: clear unreachable marker
        if ($routerId > 0) {
            RedisClient::cacheDel($offlineKey, $offlineFile);
        }

        $isRestPrimary = (in_array($port, [80, 443, 8080, 50000], true) || ($webPort > 0 && $port === $webPort) || (!$portReachable && $webPortReachable));

        if ($isRestPrimary) {
            $restPort = (!$portReachable && $webPortReachable)
                ? $webPort
                : (in_array($port, [80, 443, 8080, 50000], true) ? $port : ($webPort > 0 ? $webPort : 80));
            $client = new MikrotikRestClient();
            $client->timeout = $effectiveTimeout;
            if ($client->connect($ip, $user, $pass, $restPort)) {
                return self::finalizeConnectedClient($client, $router, $force);
            }
        }

        if ($portReachable) {
            // Try standard RouterosAPI
            $api = new RouterosAPI();
            $api->port = $port;
            $api->ssl = ($port === 8729 || !empty($router['use_ssl']));
            $api->timeout = $effectiveTimeout;
            $api->attempts = 1;

            if ($api->connect($ip, $user, $pass, $port)) {
                return self::finalizeConnectedClient($api, $router, $force);
            }
        }

        // Fallback: If binary API failed and router has web_port, try REST API
        if (!$isRestPrimary && $webPort > 0) {
            $client = new MikrotikRestClient();
            $client->timeout = $effectiveTimeout;
            if ($client->connect($ip, $user, $pass, $webPort)) {
                return self::finalizeConnectedClient($client, $router, $force);
            }
        }

        return null;
    }

    /**
     * Parse RouterOS date string (e.g. 'nov/06/2026 18:38:50') to MySQL DATETIME ('YYYY-MM-DD HH:MM:SS')
     */
    public static function parseRouterDate(?string $raw): ?string {
        if (empty($raw)) return null;
        $raw = trim($raw);
        if (str_starts_with($raw, '1970') || str_starts_with($raw, 'jan/01/1970') || str_starts_with($raw, '0000') || strtolower($raw) === 'never' || str_contains(strtolower($raw), 'never')) {
            return null;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $raw)) {
            return $raw;
        }
        $dt = DateTime::createFromFormat('M/d/Y H:i:s', ucfirst($raw));
        if ($dt) {
            return $dt->format('Y-m-d H:i:s');
        }
        $clean = str_replace('/', ' ', $raw);
        $ts = strtotime($clean);
        if ($ts && $ts > 86400) {
            return date('Y-m-d H:i:s', $ts);
        }
        return null;
    }

    /**
     * Quick check customer live status from MikroTik (fast timeout for page view)
     */
    public static function checkCustomerLiveStatus(PDO $db, $customerId, array &$net): void {
        $username = trim($net['username'] ?? '');
        if (empty($username)) return;

        $tenantId = !empty($net['tenant_id']) ? (int)$net['tenant_id'] : null;
        $router = self::getRouter($db, $customerId, $tenantId);
        if (!$router) return;

        // Fast bail-out: If router is offline/unreachable, mark customer offline immediately without waiting
        if (($router['status'] ?? '') === 'offline') {
            $net['is_online'] = 0;
            $net['uptime_seconds'] = 0;
            return;
        }

        $api = self::connect($router, 1);
        if (!$api) {
            $net['is_online'] = 0;
            $net['uptime_seconds'] = 0;
            return;
        }

        $isHotspot = (strtolower(trim((string)($net['protocol'] ?? 'pppoe'))) === 'hotspot');
        try {
            if ($isHotspot) {
                $activeList = $api->comm('/ip/hotspot/active/print', ['?user' => $username]);
                if (!empty($activeList[0]['address'])) {
                    $act = $activeList[0];
                    $net['is_online'] = 1;
                    $net['current_ip'] = $act['address'];
                    $net['mac_address'] = $act['mac-address'] ?? $net['mac_address'];
                    $net['uptime_seconds'] = self::parseUptime($act['uptime'] ?? '');
                    $net['download_bytes'] = (float)($act['bytes-out'] ?? 0);
                    $net['upload_bytes'] = (float)($act['bytes-in'] ?? 0);

                    $db->prepare("UPDATE customer_network_accounts 
                        SET is_online = 1, current_ip = :ip, mac_address = :mac, uptime_seconds = :uptime,
                            upload_bytes = COALESCE(:up, upload_bytes),
                            download_bytes = COALESCE(:down, download_bytes),
                            last_online_at = NOW()
                        WHERE customer_id = :cid")
                       ->execute([
                           'ip' => $net['current_ip'],
                           'mac' => $net['mac_address'],
                           'uptime' => $net['uptime_seconds'],
                           'up' => $net['upload_bytes'],
                           'down' => $net['download_bytes'],
                           'cid' => $customerId,
                       ]);
                    if (!empty($net['tenant_id']) && (!empty($net['download_bytes']) || !empty($net['upload_bytes']))) {
                        MonthlyTrafficService::recordSamples($db, [[
                            'tenant_id' => (int)$net['tenant_id'],
                            'customer_id' => (int)$customerId,
                            'network_account_id' => !empty($net['network_account_id']) ? (int)$net['network_account_id'] : null,
                            'download_bytes' => $net['download_bytes'] ?? 0,
                            'upload_bytes' => $net['upload_bytes'] ?? 0,
                        ]]);
                    }
                } else {
                    $net['is_online'] = 0;
                    $net['uptime_seconds'] = 0;
                    $hsUsers = $api->comm('/ip/hotspot/user/print', ['?name' => $username]);
                    if (!empty($hsUsers[0]) && empty($net['mac_address']) && !empty($hsUsers[0]['mac-address'])) {
                        $net['mac_address'] = $hsUsers[0]['mac-address'];
                    }
                    $db->prepare("UPDATE customer_network_accounts SET is_online = 0, uptime_seconds = 0, mac_address = COALESCE(:mac, mac_address) WHERE customer_id = :cid")
                       ->execute(['mac' => $net['mac_address'] ?? null, 'cid' => $customerId]);
                }
                return;
            }

            $activeList = $api->comm('/ppp/active/print', ['?name' => $username]);
            if (!empty($activeList) && isset($activeList[0]['address'])) {
                $act = $activeList[0];
                $net['is_online'] = 1;
                $net['current_ip'] = $act['address'];
                $net['mac_address'] = $act['caller-id'] ?? $net['mac_address'];
                $net['uptime_seconds'] = self::parseUptime($act['uptime'] ?? '');

                // Query live interface traffic counters
                $iface = $api->comm('/interface/print', ['?name' => '<pppoe-' . $username . '>']);
                if (empty($iface)) {
                    $iface = $api->comm('/interface/print', ['?name' => 'pppoe-' . $username]);
                }
                if (!empty($iface[0])) {
                    // MikroTik dynamic PPPoE interface:
                    // tx-byte = router transmits out to client = client download
                    // rx-byte = router receives from client = client upload
                    $net['download_bytes'] = (float)($iface[0]['tx-byte'] ?? 0);
                    $net['upload_bytes'] = (float)($iface[0]['rx-byte'] ?? 0);
                }

                // Query secret to get last logout time, disconnect reason, and MAC binding (caller-id)
                $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                if (!empty($secList[0])) {
                    $sec = $secList[0];
                    $boundCaller = trim((string)($sec['caller-id'] ?? ''));
                    $net['has_caller_id'] = ($boundCaller !== '');
                    $net['caller_id'] = ($boundCaller !== '') ? $boundCaller : null;
                    if (!empty($sec['last-logged-out'])) {
                        $parsedOff = self::parseRouterDate($sec['last-logged-out']);
                        if ($parsedOff) {
                            $net['last_offline_at'] = $parsedOff;
                        }
                    }
                    if (!empty($sec['last-disconnect-reason'])) {
                        $net['last_disconnect_reason'] = $sec['last-disconnect-reason'];
                    }
                }

                // Keep local DB updated
                $upStmt = $db->prepare("UPDATE customer_network_accounts 
                    SET is_online = 1, current_ip = :ip, mac_address = :mac, uptime_seconds = :uptime, 
                        upload_bytes = COALESCE(:up, upload_bytes),
                        download_bytes = COALESCE(:down, download_bytes),
                        last_offline_at = COALESCE(:off, last_offline_at),
                        last_disconnect_reason = COALESCE(:reason, last_disconnect_reason),
                        last_online_at = NOW() 
                    WHERE customer_id = :cid");
                $upStmt->execute([
                    'ip' => $net['current_ip'],
                    'mac' => $net['mac_address'],
                    'uptime' => $net['uptime_seconds'],
                    'up' => $net['upload_bytes'] ?? null,
                    'down' => $net['download_bytes'] ?? null,
                    'off' => $net['last_offline_at'] ?? null,
                    'reason' => $net['last_disconnect_reason'] ?? null,
                    'cid' => $customerId,
                ]);
                if (!empty($net['tenant_id']) && (!empty($net['download_bytes']) || !empty($net['upload_bytes']))) {
                    MonthlyTrafficService::recordSamples($db, [[
                        'tenant_id' => (int)$net['tenant_id'],
                        'customer_id' => (int)$customerId,
                        'network_account_id' => !empty($net['network_account_id']) ? (int)$net['network_account_id'] : null,
                        'download_bytes' => $net['download_bytes'] ?? 0,
                        'upload_bytes' => $net['upload_bytes'] ?? 0,
                    ]]);
                }
            } else {
                $net['is_online'] = 0;
                $net['uptime_seconds'] = 0; // Strictly 0 when offline

                // Query secret to get last logout time, disconnect reason, and caller ID
                $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                if (!empty($secList[0])) {
                    $sec = $secList[0];
                    $boundCaller = trim((string)($sec['caller-id'] ?? ''));
                    $net['has_caller_id'] = ($boundCaller !== '');
                    $net['caller_id'] = ($boundCaller !== '') ? $boundCaller : null;
                    if (!empty($sec['last-logged-out'])) {
                        $parsedOff = self::parseRouterDate($sec['last-logged-out']);
                        if ($parsedOff) {
                            $net['last_offline_at'] = $parsedOff;
                        }
                    }
                    if (!empty($sec['last-disconnect-reason'])) {
                        $net['last_disconnect_reason'] = $sec['last-disconnect-reason'];
                    }
                    if (empty($net['mac_address'])) {
                        $lastCaller = $sec['last-caller-id'] ?? $sec['caller-id'] ?? null;
                        if ($lastCaller) {
                            $net['mac_address'] = $lastCaller;
                        }
                    }
                }

                $db->prepare("UPDATE customer_network_accounts 
                    SET is_online = 0, uptime_seconds = 0, 
                        last_offline_at = COALESCE(:off, last_offline_at),
                        last_disconnect_reason = COALESCE(:reason, last_disconnect_reason),
                        mac_address = COALESCE(:mac, mac_address)
                    WHERE customer_id = :cid")
                   ->execute([
                       'off' => $net['last_offline_at'] ?? null,
                       'reason' => $net['last_disconnect_reason'] ?? null,
                       'mac' => $net['mac_address'] ?? null,
                       'cid' => $customerId,
                   ]);
            }

            // If last_offline_at is still empty or invalid, only reuse already-queried secret (avoid duplicate login/query)
            if (empty($secList) && (empty($net['last_offline_at']) || str_starts_with($net['last_offline_at'], '1970') || str_starts_with($net['last_offline_at'], '0000'))) {
                $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                if (!empty($secList[0])) {
                    if (!empty($secList[0]['last-logged-out'])) {
                        $parsedOff = self::parseRouterDate($secList[0]['last-logged-out']);
                        if ($parsedOff) {
                            $net['last_offline_at'] = $parsedOff;
                        }
                    }
                    if (!empty($secList[0]['last-disconnect-reason'])) {
                        $net['last_disconnect_reason'] = $secList[0]['last-disconnect-reason'];
                    }
                }
            }
        } catch (\Throwable $e) {
        } finally {
            $api->disconnect();
        }
    }

    /**
     * Resolve Expired / Suspended Pool cutoff policy for a tenant or specific router.
     * Returns ['hasPool' => bool, 'cutoffAction' => string, 'suspendedProfile' => ?string]
     */
    public static function resolveCutoffPolicy(int $tenantId, ?array $profileSet = null, ?int $routerId = null): array {
        require_once __DIR__ . '/BillingCronService.php';
        $policy = BillingCronService::resolveEffectivePolicy($tenantId, $routerId);
        $cutoffAction = strtolower(trim((string)($policy['cutoffAction'] ?? 'disable_secret')));
        $suspendedProfileRaw = trim((string)($policy['suspendedProfileName'] ?? ''));

        if ($cutoffAction !== 'suspended_profile' || $suspendedProfileRaw === '') {
            return [
                'hasPool' => false,
                'cutoffAction' => 'disable_secret',
                'suspendedProfile' => null,
            ];
        }

        if (is_array($profileSet) && !empty($profileSet)) {
            $matched = $profileSet[strtolower($suspendedProfileRaw)] ?? null;
            if (!$matched) {
                return [
                    'hasPool' => false,
                    'cutoffAction' => 'disable_secret',
                    'suspendedProfile' => null,
                ];
            }
            return [
                'hasPool' => true,
                'cutoffAction' => 'suspended_profile',
                'suspendedProfile' => $matched,
            ];
        }

        return [
            'hasPool' => true,
            'cutoffAction' => 'suspended_profile',
            'suspendedProfile' => $suspendedProfileRaw,
        ];
    }

    /**
     * Full Sync of a customer with MikroTik and match with OLT ONU
     */
    public static function syncCustomer(PDO $db, $customerId, ?int $tenantId = null, bool $allowProvision = false): array {
        // Fetch customer and network account
        $stmt = $db->prepare("SELECT c.*, na.username, na.password, na.mac_address, na.current_ip, na.network_device_id, na.protocol, cs.access_profile_id, cs.expires_at, cs.status as service_status, COALESCE(ap.mikrotik_profile_name, ap.profile_name) as profile_name,
                ap.download_speed_kbps, ap.upload_speed_kbps, ap.validity_days, ap.validity_hours, ap.data_volume_type, ap.data_volume_gb,
                sa.name as area_name, sub.name as sub_area_name
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN service_areas sa ON sa.service_area_id = CASE
                WHEN c.metadata IS NOT NULL AND JSON_VALID(c.metadata)
                    THEN CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')), '') AS UNSIGNED)
                ELSE NULL
            END
            LEFT JOIN sub_areas sub ON sub.sub_area_id = CASE
                WHEN c.metadata IS NOT NULL AND JSON_VALID(c.metadata)
                    THEN CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.sub_area_id')), '') AS UNSIGNED)
                ELSE NULL
            END
            WHERE c.customer_id = :cid
            ORDER BY (cs.status != 'cancelled') DESC, cs.customer_service_id DESC LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $cust = $stmt->fetch();

        if (!$cust) {
            return [
                'success' => false,
                'message' => 'Customer not found',
            ];
        }

        $username = trim($cust['username'] ?: $cust['phone'] ?: 'customer_' . $customerId);
        $router = self::getRouter($db, $customerId, $tenantId ?: (int)$cust['tenant_id']);

        if (!$router) {
            return [
                'success' => false,
                'message' => 'No active MikroTik router found for this customer.',
                'username' => $username,
            ];
        }

        $api = self::connect($router, 4);
        if (!$api) {
            return [
                'success' => false,
                'message' => "Could not connect to MikroTik router '{$router['device_name']}' at {$router['management_ip']}:{$router['management_port']}.",
                'username' => $username,
            ];
        }

        $isHotspot = (strtolower(trim((string)($cust['protocol'] ?? 'pppoe'))) === 'hotspot');
        $lines = [];
        $lines[] = "Router: {$router['device_name']} ({$router['management_ip']})";
        $lines[] = "Target User: {$username} (" . ($isHotspot ? 'Hotspot' : 'PPPoE') . ")";
        $lines[] = "---------------------------------------------";

        $isOnline = false;
        $currentIp = null;
        $callerId = null;
        $uptime = null;

        try {
            // 1. Hotspot Protocol Sync Branch
            if ($isHotspot) {
                require_once __DIR__ . '/HotspotService.php';
                $actualTenantId = (int)($tenantId ?: $cust['tenant_id']);
                $custMeta = json_decode((string)($cust['metadata'] ?? '{}'), true) ?: [];
                $custCat = strtolower(trim((string)($cust['customer_category'] ?? ($custMeta['clientCategory'] ?? 'prepaid'))));
                $isFreeCat = ($custCat === 'free');
                $cStatus = strtolower((string)($cust['status'] ?? 'active'));
                $sStatus = strtolower((string)($cust['service_status'] ?? 'active'));
                $isLeft = in_array($cStatus, ['cancelled', 'terminated'], true) || $sStatus === 'cancelled';
                $isSuspended = ($cStatus === 'suspended' || $sStatus === 'suspended');
                $isExpired = !$isFreeCat && (
                    strcasecmp((string)($cust['billing_status'] ?? ''), 'Expired') === 0 ||
                    (!empty($cust['expires_at']) && strtotime($cust['expires_at']) < time())
                );
                $isEligibleActive = (!$isLeft && !$isSuspended && !$isExpired);

                $activeList = $api->comm('/ip/hotspot/active/print', ['?user' => $username]);
                $txBytes = null;
                $rxBytes = null;
                if (!empty($activeList[0])) {
                    $act = $activeList[0];
                    $isOnline = true;
                    $currentIp = $act['address'] ?? null;
                    $callerId = $act['mac-address'] ?? null;
                    $uptime = $act['uptime'] ?? null;
                    $txBytes = isset($act['bytes-out']) ? (float)$act['bytes-out'] : null;
                    $rxBytes = isset($act['bytes-in']) ? (float)$act['bytes-in'] : null;
                    $lines[] = "Session Status: ONLINE (Hotspot)";
                    $lines[] = "IP Address: " . ($currentIp ?: 'N/A');
                    $lines[] = "MAC Address: " . ($callerId ?: 'N/A');
                    $lines[] = "Active Uptime: " . ($uptime ?: 'N/A');
                } else {
                    $lines[] = "Session Status: OFFLINE (No active Hotspot session)";
                }

                $hsUsers = $api->comm('/ip/hotspot/user/print', ['?name' => $username]);
                $secretExists = false;
                $netStatusSync = null;
                if (!empty($hsUsers[0])) {
                    $hu = $hsUsers[0];
                    $secretExists = true;
                    $isDisabled = ($hu['disabled'] ?? 'false') === 'true';
                    $hsProf = HotspotService::ensureHotspotProfileOnRouter($api, $cust);
                    $curProf = trim((string)($hu['profile'] ?? 'default'));

                    if ($isEligibleActive) {
                        if ($isDisabled || ($hsProf !== '' && strcasecmp($curProf, $hsProf) !== 0)) {
                            $api->comm('/ip/hotspot/user/set', [
                                '=.id=' . $hu['.id'],
                                '=disabled=no',
                                '=profile=' . $hsProf,
                            ]);
                            $isDisabled = false;
                            $lines[] = "Auto-Restored Hotspot User: ENABLED (Profile: '{$hsProf}')";
                        }
                    } else {
                        if (!$isDisabled) {
                            HotspotService::kickAndUpdateHotspotUser($api, $username, 'disable');
                            $isDisabled = true;
                            $isOnline = false;
                            $lines[] = "Auto-Disabled Hotspot User: " . ($isLeft ? 'Cancelled' : 'Expired/Suspended');
                        }
                    }

                    $netStatusSync = $isDisabled ? 'disabled' : 'active';
                    $lines[] = "Hotspot User: Found on Router";
                    $lines[] = "Profile: " . ($hu['profile'] ?? 'default');
                    $lines[] = "Account State: " . ($isDisabled ? 'DISABLED / SUSPENDED' : 'ENABLED / ACTIVE');
                    if ($txBytes === null && isset($hu['bytes-out'])) {
                        $txBytes = (float)$hu['bytes-out'];
                        $rxBytes = (float)($hu['bytes-in'] ?? 0);
                    }
                    if (!$callerId && !empty($hu['mac-address'])) {
                        $callerId = $hu['mac-address'];
                    }
                } elseif ($allowProvision) {
                    $hsProf = HotspotService::ensureHotspotProfileOnRouter($api, $cust);
                    $pwd = trim((string)($cust['password'] ?: $username));
                    $disabledVal = !$isEligibleActive;
                    HotspotService::upsertHotspotUserOnRouter(
                        $api,
                        $username,
                        $pwd,
                        $hsProf,
                        null,
                        null,
                        $disabledVal,
                        self::formatSecretComment($cust)
                    );
                    $secretExists = true;
                    $netStatusSync = $disabledVal ? 'disabled' : 'active';
                    $lines[] = "Hotspot User: Provisioned on router (profile '{$hsProf}')";
                } else {
                    $lines[] = "Hotspot User: NOT FOUND on Router";
                }

                $db->prepare("UPDATE customer_network_accounts SET
                    status = COALESCE(:net_status, status),
                    is_online = :online,
                    current_ip = :ip,
                    mac_address = COALESCE(:mac, mac_address),
                    uptime_seconds = :uptime,
                    upload_bytes = COALESCE(:up, upload_bytes),
                    download_bytes = COALESCE(:down, download_bytes),
                    last_online_at = CASE WHEN :online1 = 1 THEN NOW() ELSE last_online_at END
                    WHERE customer_id = :cid")
                   ->execute([
                       'net_status' => $netStatusSync,
                       'online' => $isOnline ? 1 : 0,
                       'ip' => $currentIp,
                       'mac' => $callerId,
                       'uptime' => $isOnline ? self::parseUptime($uptime) : 0,
                       'up' => $rxBytes,
                       'down' => $txBytes,
                       'online1' => $isOnline ? 1 : 0,
                       'cid' => $customerId,
                   ]);

                return [
                    'success' => true,
                    'message' => $secretExists
                        ? 'MikroTik Hotspot session synchronized successfully'
                        : "Hotspot user '{$username}' is not provisioned on router {$router['device_name']}",
                    'data' => [
                        'username' => $username,
                        'protocol' => 'hotspot',
                        'isOnline' => $isOnline,
                        'secretExists' => $secretExists,
                        'currentIp' => $currentIp,
                        'macAddress' => $callerId,
                        'uptime' => $uptime,
                        'macBindingStatus' => null,
                        'mikrotikDetailLines' => $lines,
                    ],
                ];
            }

            // 1. Check Active Session
            $activeList = $api->comm('/ppp/active/print', ['?name' => $username]);
            if (!empty($activeList)) {
                $act = $activeList[0];
                $isOnline = true;
                $currentIp = $act['address'] ?? null;
                $callerId = $act['caller-id'] ?? null;
                $uptime = $act['uptime'] ?? null;

                $lines[] = "Session Status: ONLINE";
                $lines[] = "IP Address: " . ($currentIp ?: 'N/A');
                $lines[] = "Caller ID (MAC): " . ($callerId ?: 'N/A');
                $lines[] = "Active Uptime: " . ($uptime ?: 'N/A');
                $lines[] = "Encoding: " . ($act['encoding'] ?? 'N/A');
            } else {
                $lines[] = "Session Status: OFFLINE (No active PPPoE session)";
            }

            $lastLoggedOut = null;
            $disconnectReason = null;
            $secretExists = false;
            $netStatusSync = null;

            // Evaluate authoritative software state
            $actualTenantId = (int)($tenantId ?: $cust['tenant_id']);
            $custMeta = json_decode((string)($cust['metadata'] ?? '{}'), true) ?: [];
            $custCat = strtolower(trim((string)($cust['customer_category'] ?? ($custMeta['clientCategory'] ?? 'prepaid'))));
            $isFreeCat = ($custCat === 'free');
            $cStatus = strtolower((string)($cust['status'] ?? 'active'));
            $sStatus = strtolower((string)($cust['service_status'] ?? 'active'));
            $isLeft = in_array($cStatus, ['cancelled', 'terminated'], true) || $sStatus === 'cancelled';
            $isSuspended = ($cStatus === 'suspended' || $sStatus === 'suspended');
            $isExpired = !$isFreeCat && (
                strcasecmp((string)($cust['billing_status'] ?? ''), 'Expired') === 0 ||
                (!empty($cust['expires_at']) && strtotime($cust['expires_at']) < time())
            );
            $isEligibleActive = (!$isLeft && !$isSuspended && !$isExpired);

            // 2. Check PPPoE Secret
            $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
            $secretCallerId = null;
            if (!empty($secList)) {
                $sec = $secList[0];
                $secretExists = true;
                $isDisabled = ($sec['disabled'] ?? 'false') === 'true';
                $secretCallerId = trim((string)($sec['caller-id'] ?? ''));

                $allProfs = $api->comm('/ppp/profile/print');
                $profileSet = [];
                if (is_array($allProfs)) {
                    foreach ($allProfs as $p) {
                        if (!empty($p['name'])) {
                            $profileSet[strtolower(trim($p['name']))] = $p['name'];
                        }
                    }
                }
                $routerId = (int)($router['network_device_id'] ?? 0);
                $policy = self::resolveCutoffPolicy($actualTenantId, $profileSet, $routerId > 0 ? $routerId : null);
                $curProf = trim((string)($sec['profile'] ?? ''));
                $rawPkgProf = trim((string)($cust['profile_name'] ?: ''));
                $paidProfile = ($rawPkgProf !== '' && isset($profileSet[strtolower($rawPkgProf)]))
                    ? $profileSet[strtolower($rawPkgProf)]
                    : null;
                $inSuspendedPool = (
                    (!empty($policy['suspendedProfile']) && strcasecmp($curProf, $policy['suspendedProfile']) === 0) ||
                    strcasecmp($curProf, 'MUGDHO_EXPIRED') === 0
                );

                $needKick = false;
                if ($isEligibleActive) {
                    if ($isDisabled || $inSuspendedPool) {
                        $setParams = [
                            '=.id=' . $sec['.id'],
                            '=disabled=no',
                        ];
                        $profileChanged = ($paidProfile !== null && strcasecmp($curProf, $paidProfile) !== 0);
                        if ($profileChanged) {
                            $setParams[] = '=profile=' . $paidProfile;
                            $sec['profile'] = $paidProfile;
                        }
                        $api->comm('/ppp/secret/set', $setParams);
                        $needKick = ($isDisabled || $inSuspendedPool || $profileChanged);
                        $isDisabled = false;
                        $lines[] = "Auto-Restored Secret: ENABLED on MikroTik" . ($profileChanged ? " (Restored to '{$paidProfile}')" : '');
                    }
                } elseif ($isLeft) {
                    if (!$isDisabled) {
                        $api->comm('/ppp/secret/set', [
                            '=.id=' . $sec['.id'],
                            '=disabled=yes',
                        ]);
                        $isDisabled = true;
                        $needKick = true;
                        $lines[] = "Auto-Disabled Secret: Customer is Cancelled/Left";
                    }
                } else {
                    // Expired or Suspended customer
                    if ($policy['hasPool'] && !empty($policy['suspendedProfile'])) {
                        $targetSuspProf = $policy['suspendedProfile'];
                        $profileChanged = (strcasecmp($curProf, $targetSuspProf) !== 0);
                        if ($isDisabled || $profileChanged) {
                            $api->comm('/ppp/secret/set', [
                                '=.id=' . $sec['.id'],
                                '=disabled=no',
                                '=profile=' . $targetSuspProf,
                            ]);
                            $sec['profile'] = $targetSuspProf;
                            $isDisabled = false;
                            $needKick = true;
                            $lines[] = "Auto-Moved Secret: Switched to Expired Pool '{$targetSuspProf}'";
                        }
                    } elseif (!$isDisabled) {
                        $api->comm('/ppp/secret/set', [
                            '=.id=' . $sec['.id'],
                            '=disabled=yes',
                        ]);
                        $isDisabled = true;
                        $needKick = true;
                        $lines[] = "Auto-Disabled Secret: Customer is Expired/Suspended";
                    }
                }

                if ($needKick && !empty($activeList)) {
                    foreach ($activeList as $actRow) {
                        if (!empty($actRow['.id'])) {
                            $api->comm('/ppp/active/remove', ['=.id=' . $actRow['.id']]);
                        }
                    }
                    $isOnline = false;
                    $currentIp = null;
                    $uptime = null;
                    $lines[] = "Session Reset: Disconnected active PPPoE session to apply profile change immediately";
                }

                $netStatusSync = $isDisabled ? 'disabled' : 'active';
                $lines[] = "PPPoE Secret: Found on Router";
                $lines[] = "Profile: " . ($sec['profile'] ?? 'default');
                $lines[] = "Account State: " . ($isDisabled ? 'DISABLED / SUSPENDED' : 'ENABLED / ACTIVE');
                $lines[] = "Bound Caller ID: " . (!empty($sec['caller-id']) ? $sec['caller-id'] : 'None (Unbound)');
                
                $rawLogout = trim($sec['last-logged-out'] ?? '');
                if (!empty($rawLogout) && !str_starts_with($rawLogout, '1970') && !str_starts_with($rawLogout, 'jan/01/1970') && $rawLogout !== '0000-00-00 00:00:00') {
                    $lastLoggedOut = $rawLogout;
                    $lines[] = "Last Logged Out: " . $lastLoggedOut;
                } else {
                    $lines[] = "Last Logged Out: Never (No session history)";
                }

                if (!empty($sec['last-disconnect-reason'])) {
                    $disconnectReason = $sec['last-disconnect-reason'];
                    $lines[] = "Disconnect Reason: " . $disconnectReason;
                }
                if (!$callerId && !empty($sec['last-caller-id'])) {
                    $callerId = $sec['last-caller-id'];
                }
            } elseif ($allowProvision) {
                // User explicitly triggered Provision to Router
                $lines[] = "PPPoE Secret: Provisioning new secret to router...";
                $allProfs = $api->comm('/ppp/profile/print');
                $profileSet = [];
                if (is_array($allProfs)) {
                    foreach ($allProfs as $p) {
                        if (!empty($p['name'])) {
                            $profileSet[strtolower(trim($p['name']))] = $p['name'];
                        }
                    }
                }
                $rawPkgProf = trim((string)($cust['profile_name'] ?: 'default'));
                $pkgProfile = $profileSet[strtolower($rawPkgProf)] ?? 'default';

                $routerId = (int)($router['network_device_id'] ?? 0);
                $policy = self::resolveCutoffPolicy($actualTenantId, $profileSet, $routerId > 0 ? $routerId : null);
                if ($isLeft) {
                    $disabledVal = 'yes';
                    $targetProfile = $pkgProfile;
                } elseif ($isSuspended || $isExpired) {
                    if ($policy['hasPool'] && !empty($policy['suspendedProfile'])) {
                        $disabledVal = 'no';
                        $targetProfile = $policy['suspendedProfile'];
                    } else {
                        $disabledVal = 'yes';
                        $targetProfile = $pkgProfile;
                    }
                } else {
                    $disabledVal = 'no';
                    $targetProfile = $pkgProfile;
                }

                $api->comm('/ppp/secret/add', [
                    '=name=' . $username,
                    '=password=' . ($cust['password'] ?: '123456'),
                    '=profile=' . $targetProfile,
                    '=service=pppoe',
                    '=disabled=' . $disabledVal,
                    '=comment=' . self::formatSecretComment($cust),
                ]);
                $netStatusSync = ($disabledVal === 'yes' ? 'disabled' : 'active');
                $db->prepare("UPDATE customer_network_accounts SET status = :nst, updated_at = NOW() WHERE customer_id = :cid")
                   ->execute(['nst' => $netStatusSync, 'cid' => $customerId]);
                $lines[] = "PPPoE Secret: Provisioned on router (profile '{$targetProfile}', disabled={$disabledVal})";
                $secretExists = true;
            } else {
                // Pure Sync inspection: Truthfully report that secret does NOT exist on MikroTik
                $lines[] = "PPPoE Secret: NOT FOUND on Router";
                $lines[] = "Account State: Not Provisioned on MikroTik";
                $lines[] = "Notice: User '{$username}' does not exist in router's PPPoE secrets.";
            }

            $txBytes = null;
            $rxBytes = null;
            if ($isOnline) {
                $iface = $api->comm('/interface/print', ['?name' => '<pppoe-' . $username . '>']);
                if (empty($iface)) {
                    $iface = $api->comm('/interface/print', ['?name' => 'pppoe-' . $username]);
                }
                if (!empty($iface[0])) {
                    $txBytes = (float)($iface[0]['tx-byte'] ?? 0);
                    $rxBytes = (float)($iface[0]['rx-byte'] ?? 0);
                    $lines[] = "Traffic Download (Tx): " . self::formatBytes($txBytes);
                    $lines[] = "Traffic Upload (Rx): " . self::formatBytes($rxBytes);
                }
            }

            // Update database with latest live values
            $parsedLogout = self::parseRouterDate($lastLoggedOut);
            $upStmt = $db->prepare("UPDATE customer_network_accounts SET 
                status = COALESCE(:net_status, status),
                is_online = :online,
                current_ip = :ip,
                mac_address = COALESCE(:mac, mac_address),
                uptime_seconds = :uptime,
                upload_bytes = COALESCE(:up, upload_bytes),
                download_bytes = COALESCE(:down, download_bytes),
                last_offline_at = COALESCE(:off, last_offline_at),
                last_disconnect_reason = COALESCE(:reason, last_disconnect_reason),
                last_online_at = CASE WHEN :online1 = 1 THEN NOW() ELSE last_online_at END
                WHERE customer_id = :cid");
            $upStmt->execute([
                'net_status' => $netStatusSync,
                'online' => $isOnline ? 1 : 0,
                'ip' => $currentIp,
                'mac' => $callerId,
                'uptime' => $isOnline ? self::parseUptime($uptime) : 0,
                'up' => $rxBytes,
                'down' => $txBytes,
                'off' => $parsedLogout,
                'reason' => $disconnectReason,
                'online1' => $isOnline ? 1 : 0,
                'cid' => $customerId,
            ]);

            // 3. Match with OLT ONUs
            $finalMac = $callerId ?: $cust['mac_address'] ?: null;
            if (!empty($finalMac)) {
                $cleanMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($finalMac)));
                $onuStmt = $db->prepare("SELECT o.*, nd.device_name 
                    FROM olt_onus o 
                    JOIN network_devices nd ON nd.network_device_id = o.network_device_id 
                    WHERE o.mac_address = :mac LIMIT 1");
                $onuStmt->execute(['mac' => $cleanMac]);
                $onu = $onuStmt->fetch();
                if ($onu) {
                    $lines[] = "---------------------------------------------";
                    $lines[] = "Matched OLT: {$onu['device_name']}";
                    $lines[] = "PON Port: {$onu['pon_port_name']} ({$onu['onu_id']})";
                    $lines[] = "Optical Signal (Rx): {$onu['rx_power_dbm']} dBm";
                    $lines[] = "Fiber Status: " . strtoupper($onu['status']);
                }
            }

        } finally {
            $api->disconnect();
        }

        return [
            'success' => true,
            'message' => $secretExists 
                ? 'MikroTik live session and secret synchronized successfully'
                : "Customer '{$username}' is not provisioned on router {$router['device_name']}",
            'data' => [
                'username' => $username,
                'isOnline' => $isOnline,
                'secretExists' => $secretExists,
                'currentIp' => $currentIp,
                'macAddress' => $callerId,
                'uptime' => $uptime,
                'macBindingStatus' => $secretExists ? [
                    'hasCallerId' => !empty($secretCallerId),
                    'callerId' => !empty($secretCallerId) ? $secretCallerId : null,
                    'detectedMac' => $callerId ?: ($cust['mac_address'] ?: null),
                ] : null,
                'mikrotikDetailLines' => $lines,
            ],
        ];
    }

    /**
     * Explicitly push and provision customer secret to MikroTik
     */
    public static function provisionSecret(PDO $db, $customerId, ?int $tenantId = null): array {
        return self::syncCustomer($db, $customerId, $tenantId, true);
    }

    /**
     * Force Disconnect an active PPPoE session from MikroTik
     */
    public static function disconnect(PDO $db, $customerId, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT na.username, na.protocol, c.tenant_id 
            FROM customer_network_accounts na 
            JOIN customers c ON c.customer_id = na.customer_id 
            WHERE na.customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $row = $stmt->fetch();

        if (!$row || empty($row['username'])) {
            return ['success' => false, 'message' => 'Customer network account not found'];
        }

        $username = trim($row['username']);
        $isHotspot = (strtolower(trim((string)($row['protocol'] ?? 'pppoe'))) === 'hotspot');
        $router = self::getRouter($db, $customerId, $tenantId ?: (int)$row['tenant_id']);
        if (!$router) {
            return ['success' => false, 'message' => 'No active router configured for this customer'];
        }

        $api = self::connect($router, 4);
        if (!$api) {
            return ['success' => false, 'message' => "Could not connect to router {$router['device_name']}"];
        }

        $disconnected = false;
        try {
            if ($isHotspot) {
                $activeList = $api->comm('/ip/hotspot/active/print', ['?user' => $username]);
                if (!empty($activeList)) {
                    $lastDown = !empty($activeList[0]['bytes-out']) ? (float)$activeList[0]['bytes-out'] : null;
                    $lastUp = !empty($activeList[0]['bytes-in']) ? (float)$activeList[0]['bytes-in'] : null;
                    if ($lastDown !== null || $lastUp !== null) {
                        try {
                            $db->prepare("UPDATE customer_network_accounts SET upload_bytes = COALESCE(:up, upload_bytes), download_bytes = COALESCE(:down, download_bytes) WHERE customer_id = :cid")
                               ->execute(['up' => $lastUp, 'down' => $lastDown, 'cid' => $customerId]);
                        } catch (\Throwable $e) {}
                    }
                    foreach ($activeList as $session) {
                        if (isset($session['.id'])) {
                            $api->comm('/ip/hotspot/active/remove', ['=.id=' . $session['.id']]);
                            $disconnected = true;
                        }
                    }
                }
            } else {
                $activeList = $api->comm('/ppp/active/print', ['?name' => $username]);
                if (!empty($activeList)) {
                    // Capture final session traffic before terminating session
                    $iface = $api->comm('/interface/print', ['?name' => '<pppoe-' . $username . '>']);
                    if (empty($iface)) {
                        $iface = $api->comm('/interface/print', ['?name' => 'pppoe-' . $username]);
                    }
                    $lastDown = !empty($iface[0]['tx-byte']) ? (float)$iface[0]['tx-byte'] : null;
                    $lastUp = !empty($iface[0]['rx-byte']) ? (float)$iface[0]['rx-byte'] : null;
                    if ($lastDown !== null || $lastUp !== null) {
                        try {
                            $db->prepare("UPDATE customer_network_accounts SET 
                                upload_bytes = COALESCE(:up, upload_bytes),
                                download_bytes = COALESCE(:down, download_bytes)
                                WHERE customer_id = :cid")
                               ->execute(['up' => $lastUp, 'down' => $lastDown, 'cid' => $customerId]);
                        } catch (\Throwable $e) {}
                    }

                    foreach ($activeList as $session) {
                        if (isset($session['.id'])) {
                            $api->comm('/ppp/active/remove', ['=.id=' . $session['.id']]);
                            $disconnected = true;
                        }
                    }
                }
            }
        } finally {
            $api->disconnect();
        }

        // Update database
        $db->prepare("UPDATE customer_network_accounts SET is_online = 0, last_offline_at = NOW() WHERE customer_id = :cid")
           ->execute(['cid' => $customerId]);

        return [
            'success' => true,
            'message' => $disconnected 
                ? "Active session for '{$username}' disconnected successfully from {$router['device_name']}."
                : "No active session was found on {$router['device_name']} for '{$username}'. Status updated to offline.",
        ];
    }

    /**
     * Toggle Suspend / Restore for a customer on MikroTik and Database
     */
    /**
     * Toggle Suspend / Restore for a customer on MikroTik and Database
     * Respects tenant's cutoff action: 'disable_secret' vs 'suspended_profile' (pool)
     */
    public static function toggleSuspend(PDO $db, $customerId, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT c.status, c.billing_status, na.username, na.protocol, c.tenant_id, cs.expires_at,
                COALESCE(ap.mikrotik_profile_name, ap.profile_name) as original_profile_name
            FROM customers c 
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id 
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            WHERE c.customer_id = :cid 
            ORDER BY cs.customer_service_id DESC LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $cust = $stmt->fetch();

        if (!$cust) {
            return ['success' => false, 'message' => 'Customer not found'];
        }

        $actualTenantId = (int)($tenantId ?: $cust['tenant_id']);
        require_once __DIR__ . '/BillingCronService.php';
        $originalProfile = !empty($cust['original_profile_name']) ? trim($cust['original_profile_name']) : 'default';

        $newStatus = ($cust['status'] === 'suspended') ? 'active' : 'suspended';
        $username = trim($cust['username'] ?? '');
        $isHotspot = (strtolower(trim((string)($cust['protocol'] ?? 'pppoe'))) === 'hotspot');

        // Update MikroTik Secret / Hotspot User if router is accessible
        $router = self::getRouter($db, $customerId, $actualTenantId);
        $routerId = (int)($router['network_device_id'] ?? 0);
        $policy = self::resolveCutoffPolicy($actualTenantId, null, $routerId > 0 ? $routerId : null);
        $cutoffAction = $isHotspot ? 'disable_secret' : $policy['cutoffAction'];
        $suspendedProfile = !empty($policy['suspendedProfile']) ? $policy['suspendedProfile'] : 'MUGDHO_EXPIRED';

        if ($router && !empty($username)) {
            $api = self::connect($router, 4);
            if ($api) {
                try {
                    if ($isHotspot) {
                        require_once __DIR__ . '/HotspotService.php';
                        HotspotService::kickAndUpdateHotspotUser(
                            $api,
                            $username,
                            $newStatus === 'suspended' ? 'disable' : 'enable'
                        );
                    } else {
                        $routerProfiles = $api->comm('/ppp/profile/print');
                        $profileSet = [];
                        if (is_array($routerProfiles)) {
                            foreach ($routerProfiles as $rp) {
                                if (!empty($rp['name'])) {
                                    $profileSet[strtolower(trim($rp['name']))] = $rp['name'];
                                }
                            }
                        }
                        $policy = self::resolveCutoffPolicy($actualTenantId, $profileSet, $routerId > 0 ? $routerId : null);
                        $cutoffAction = $policy['cutoffAction'];
                        $suspendedProfile = !empty($policy['suspendedProfile']) ? $policy['suspendedProfile'] : 'MUGDHO_EXPIRED';

                        $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                        if (!empty($secList)) {
                            $secId = $secList[0]['.id'];
                            $setParams = ['=.id=' . $secId];

                            if ($newStatus === 'suspended') {
                                if ($cutoffAction === 'suspended_profile') {
                                    // Transfer to suspended profile / pool
                                    $setParams[] = '=profile=' . $suspendedProfile;
                                    $setParams[] = '=disabled=no';
                                } else {
                                    // Default: disable secret
                                    $setParams[] = '=disabled=yes';
                                }
                            } else {
                                // Unsuspending / Restoring original package profile & enabling secret
                                $setParams[] = '=disabled=no';
                                if (!empty($originalProfile)) {
                                    $setParams[] = '=profile=' . $originalProfile;
                                }
                            }

                            $api->comm('/ppp/secret/set', $setParams);
                        }

                        // Kick active session so suspension or restoration takes effect immediately
                        $activeList = $api->comm('/ppp/active/print', ['?name' => $username]);
                        foreach ($activeList as $s) {
                            if (isset($s['.id'])) {
                                $api->comm('/ppp/active/remove', ['=.id=' . $s['.id']]);
                            }
                        }
                    }
                } finally {
                    $api->disconnect();
                }
            }
        }

        // Determine billing status on unsuspend:
        if ($newStatus === 'suspended') {
            $newBillingStatus = 'Suspended';
        } else {
            $isExp = (!empty($cust['expires_at']) && strtotime($cust['expires_at']) < time());
            $newBillingStatus = $isExp ? 'Expired' : 'Paid';
        }

        // Update database
        $db->prepare("UPDATE customers SET status = :st, billing_status = :bs, updated_at = NOW() WHERE customer_id = :cid")
           ->execute([
               'st' => $newStatus,
               'bs' => $newBillingStatus,
               'cid' => $customerId,
           ]);

        $db->prepare("UPDATE customer_services SET status = :st, updated_at = NOW() WHERE customer_id = :cid")
           ->execute([
               'st' => ($newStatus === 'suspended' ? 'suspended' : 'active'),
               'cid' => $customerId,
           ]);

        $db->prepare("UPDATE customer_network_accounts SET status = :nst, is_online = CASE WHEN :st1 = 'suspended' THEN 0 ELSE is_online END, updated_at = NOW() WHERE customer_id = :cid")
           ->execute([
               'nst' => ($newStatus === 'suspended' ? ($cutoffAction === 'suspended_profile' ? 'active' : 'disabled') : 'active'),
               'st1' => $newStatus,
               'cid' => $customerId,
           ]);

        return [
            'success' => true,
            'message' => "Customer successfully " . ($newStatus === 'suspended' ? 'suspended' : 'restored') . " on MikroTik and database.",
            'action' => ($newStatus === 'suspended' ? 'suspended' : 'restored'),
            'isSuspended' => ($newStatus === 'suspended'),
            'billingStatus' => $newBillingStatus,
        ];
    }

    /**
     * Bind or Unbind MAC address in MikroTik PPPoE secret
     */
    public static function bindMac(PDO $db, $customerId, ?string $mac = null, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT na.username, na.mac_address, c.tenant_id 
            FROM customer_network_accounts na 
            JOIN customers c ON c.customer_id = na.customer_id 
            WHERE na.customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $row = $stmt->fetch();

        if (!$row || empty($row['username'])) {
            return ['success' => false, 'message' => 'Customer account not found'];
        }

        $username = trim($row['username']);
        $router = self::getRouter($db, $customerId, $tenantId ?: (int)$row['tenant_id']);
        if (!$router) {
            return ['success' => false, 'message' => 'No active router configured for this customer'];
        }

        $api = self::connect($router, 4);
        if (!$api) {
            return ['success' => false, 'message' => "Could not connect to router {$router['device_name']}"];
        }

        try {
            // 1. Verify profile on router, resolve exact casing or auto-create with rate limit if missing
            if (!empty($profileName) && strtolower($profileName) !== 'default') {
                $allProfs = $api->comm('/ppp/profile/print');
                $matchedProf = null;
                foreach ($allProfs as $p) {
                    if (isset($p['name']) && strcasecmp($p['name'], $profileName) === 0) {
                        $matchedProf = $p['name'];
                        break;
                    }
                }
                if ($matchedProf) {
                    $profileName = $matchedProf;
                } else {
                    $rateLimit = $cust['rate_limit'] ?? ($cust['bandwidth_limit'] ?? '10M/10M');
                    $api->comm('/ppp/profile/add', [
                        '=name=' => $profileName,
                        '=rate-limit=' => $rateLimit,
                    ]);
                }
            }

            // 2. Secret check and set/add with disabled=no
            $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
            if (empty($secList)) {
                return ['success' => false, 'message' => "PPPoE secret '{$username}' not found on MikroTik"];
            }

            $sec = $secList[0];
            $currentCallerId = trim($sec['caller-id'] ?? '');

            if (!empty($currentCallerId) && empty($mac)) {
                // UNBIND: clear caller-id
                $api->comm('/ppp/secret/set', [
                    '=.id=' . $sec['.id'],
                    '=caller-id=',
                ]);
                $db->prepare("UPDATE customer_network_accounts SET mac_address = NULL WHERE customer_id = :cid")
                   ->execute(['cid' => $customerId]);

                return [
                    'success' => true,
                    'message' => "MAC address {$currentCallerId} unbound successfully from PPPoE secret.",
                    'bound' => false,
                    'callerId' => null,
                ];
            } else {
                // BIND: Determine MAC address
                $targetMac = $mac ?: $row['mac_address'];
                if (empty($targetMac)) {
                    // Try to get from active session
                    $actList = $api->comm('/ppp/active/print', ['?name' => $username]);
                    if (!empty($actList[0]['caller-id'])) {
                        $targetMac = $actList[0]['caller-id'];
                    } elseif (!empty($sec['last-caller-id'])) {
                        $targetMac = $sec['last-caller-id'];
                    }
                }

                if (empty($targetMac)) {
                    return ['success' => false, 'message' => 'No MAC address detected to bind. Customer must be online or MAC entered manually.'];
                }

                $cleanMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($targetMac)));
                $api->comm('/ppp/secret/set', [
                    '=.id=' . $sec['.id'],
                    '=caller-id=' . $cleanMac,
                ]);

                $db->prepare("UPDATE customer_network_accounts SET mac_address = :mac WHERE customer_id = :cid")
                   ->execute(['mac' => $cleanMac, 'cid' => $customerId]);

                return [
                    'success' => true,
                    'message' => "MAC address {$cleanMac} bound successfully to PPPoE secret.",
                    'bound' => true,
                    'callerId' => $cleanMac,
                ];
            }
        } finally {
            $api->disconnect();
        }
    }

    /**
     * Automatic MikroTik renewal: Unblock, apply profile, refresh session
     */
    public static function renewCustomer(PDO $db, $customerId, ?int $planId = null): array {
        $stmt = $db->prepare("SELECT c.*, na.username, na.password, na.protocol, cs.access_profile_id, cs.expires_at,
                COALESCE(ap.mikrotik_profile_name, ap.profile_name) as profile_name,
                ap.download_speed_kbps, ap.upload_speed_kbps, ap.validity_days, ap.validity_hours, ap.data_volume_type, ap.data_volume_gb,
                sa.name as area_name, sub.name as sub_area_name
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
            LEFT JOIN access_profiles ap ON ap.access_profile_id = COALESCE(:pid, cs.access_profile_id)
            LEFT JOIN service_areas sa ON sa.service_area_id = CASE
                WHEN c.metadata IS NOT NULL AND JSON_VALID(c.metadata)
                    THEN CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')), '') AS UNSIGNED)
                ELSE NULL
            END
            LEFT JOIN sub_areas sub ON sub.sub_area_id = CASE
                WHEN c.metadata IS NOT NULL AND JSON_VALID(c.metadata)
                    THEN CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.sub_area_id')), '') AS UNSIGNED)
                ELSE NULL
            END
            WHERE c.customer_id = :cid
            ORDER BY (cs.status != 'cancelled') DESC, cs.customer_service_id DESC LIMIT 1");
        $stmt->execute(['pid' => $planId, 'cid' => $customerId]);
        $cust = $stmt->fetch();

        if (!$cust || empty($cust['username'])) {
            return ['success' => false, 'message' => 'Customer or PPPoE username not found'];
        }

        $username = trim($cust['username']);
        $router = self::getRouter($db, $customerId, (int)$cust['tenant_id']);
        if (!$router) {
            return ['success' => false, 'message' => 'No active router configured for this customer'];
        }

        $api = self::connect($router, 4);
        if (!$api) {
            // Router is temporarily offline: Return success for DB renewal with offline queue notice
            return [
                'success' => true,
                'synced_to_router' => false,
                'message' => "Renewal recorded in database. Note: Router '{$router['device_name']}' is currently offline/unreachable. Secret is queued and will automatically activate on the router within 5 minutes when the router reconnects.",
            ];
        }

        $profileName = $cust['profile_name'] ?: 'default';
        $isHotspot = (strtolower(trim((string)($cust['protocol'] ?? 'pppoe'))) === 'hotspot');

        try {
            if ($isHotspot) {
                require_once __DIR__ . '/HotspotService.php';
                $hsProf = HotspotService::ensureHotspotProfileOnRouter($api, $cust);
                $pwd = trim((string)($cust['password'] ?: $username));
                HotspotService::upsertHotspotUserOnRouter(
                    $api,
                    $username,
                    $pwd,
                    $hsProf,
                    null,
                    null,
                    false,
                    self::formatSecretComment($cust)
                );
                HotspotService::kickAndUpdateHotspotUser($api, $username, 'kick_only');
                $db->prepare("UPDATE customer_network_accounts SET status = 'active' WHERE customer_id = :cid")
                   ->execute(['cid' => $customerId]);
            } else {
                // 1. Verify profile on router, resolve exact casing or auto-create with rate limit if missing
                if (!empty($profileName) && strtolower($profileName) !== 'default') {
                    $allProfs = $api->comm('/ppp/profile/print');
                    $matchedProf = null;
                    foreach ($allProfs as $p) {
                        if (isset($p['name']) && strcasecmp($p['name'], $profileName) === 0) {
                            $matchedProf = $p['name'];
                            break;
                        }
                    }
                    if ($matchedProf) {
                        $profileName = $matchedProf;
                    } else {
                        $dlKbps = (int)($cust['download_speed_kbps'] ?? 0);
                        $ulKbps = (int)($cust['upload_speed_kbps'] ?? 0);
                        $computedRate = ($dlKbps > 0 && $ulKbps > 0)
                            ? (($ulKbps >= 1024 ? round($ulKbps / 1024) . 'M' : $ulKbps . 'k') . '/' . ($dlKbps >= 1024 ? round($dlKbps / 1024) . 'M' : $dlKbps . 'k'))
                            : '10M/10M';
                        $rateLimit = $cust['rate_limit'] ?? ($cust['bandwidth_limit'] ?? $computedRate);
                        $api->comm('/ppp/profile/add', [
                            '=name=' . $profileName,
                            '=rate-limit=' . $rateLimit,
                        ]);
                    }
                }

                // 2. Secret check and set/add with disabled=no and updated standard comment
                $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                $comment = self::formatSecretComment($cust);
                if (!empty($secList)) {
                    $sec = $secList[0];
                    $setParams = [
                        '=.id=' . $sec['.id'],
                        '=disabled=no',
                        '=comment=' . $comment,
                    ];
                    if (!empty($profileName)) {
                        $setParams[] = '=profile=' . $profileName;
                    }
                    $api->comm('/ppp/secret/set', $setParams);
                } else {
                    // Create secret if missing
                    $api->comm('/ppp/secret/add', [
                        '=name=' . $username,
                        '=password=' . ($cust['password'] ?: '123456'),
                        '=profile=' . $profileName,
                        '=service=pppoe',
                        '=disabled=no',
                        '=comment=' . $comment,
                    ]);
                }

                // Disconnect active session so client reconnects with new renewed profile / resets counters
                $activeList = $api->comm('/ppp/active/print', ['?name' => $username]);
                foreach ($activeList as $s) {
                    if (isset($s['.id'])) {
                        $api->comm('/ppp/active/remove', ['=.id=' . $s['.id']]);
                    }
                }

                // Update database network account status
                $db->prepare("UPDATE customer_network_accounts SET status = 'active' WHERE customer_id = :cid")
                   ->execute(['cid' => $customerId]);
            }

        } finally {
            $api->disconnect();
        }

        return [
            'success' => true,
            'message' => "Customer '{$username}' unblocked and renewed on MikroTik with profile '{$profileName}'.",
        ];
    }

    /**
     * Check if customer's MAC address is strictly BOUND in MikroTik PPPoE secret caller-id
     */
    public static function getMacBindingStatus(PDO $db, $customerId, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT c.tenant_id, na.username, na.mac_address, na.current_ip, na.is_online 
            FROM customers c 
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id 
            WHERE c.customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $row = $stmt->fetch();

        if (!$row || empty($row['username'])) {
            return [
                'hasCallerId' => false,
                'callerId' => null,
                'detectedMac' => null,
            ];
        }

        $username = trim($row['username']);
        $router = self::getRouter($db, $customerId, $tenantId ?: (int)$row['tenant_id']);

        $hasCallerId = false;
        $callerId = null;
        $detectedMac = !empty($row['mac_address']) ? $row['mac_address'] : null;

        if ($router) {
            $api = self::connect($router, 3);
            if ($api) {
                try {
                    $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                    if (!empty($secList[0])) {
                        $sec = $secList[0];
                        $secretCallerId = trim($sec['caller-id'] ?? '');
                        if (!empty($secretCallerId)) {
                            $hasCallerId = true;
                            $callerId = $secretCallerId;
                        }
                        if (empty($detectedMac) && !empty($sec['last-caller-id'])) {
                            $detectedMac = $sec['last-caller-id'];
                        }
                    }

                    // If not bound, also check active session for live MAC
                    if (!$hasCallerId) {
                        $actList = $api->comm('/ppp/active/print', ['?name' => $username]);
                        if (!empty($actList[0]['caller-id'])) {
                            $detectedMac = $actList[0]['caller-id'];
                        }
                    }
                } catch (\Throwable $e) {
                } finally {
                    $api->disconnect();
                }
            }
        }

        return [
            'hasCallerId' => $hasCallerId,
            'callerId' => $callerId,
            'detectedMac' => $detectedMac,
        ];
    }

    /**
     * Ping customer CPE IP directly from their MikroTik gateway router
     */
    public static function pingCustomer(PDO $db, $customerId, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT c.customer_id, c.tenant_id, c.full_name, c.customer_code, 
                na.username, na.current_ip, na.remote_address, na.is_online, na.uptime_seconds 
            FROM customers c 
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id 
            WHERE c.customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $row = $stmt->fetch();

        if (!$row) {
            return [
                'success' => false,
                'error' => 'Customer account not found',
                'lines' => [],
                'bandwidthLines' => [],
            ];
        }

        $username = trim($row['username'] ?? '');
        $router = self::getRouter($db, $customerId, $tenantId ?: (int)$row['tenant_id']);
        if (!$router) {
            return [
                'success' => false,
                'error' => 'No active MikroTik router found for this customer.',
                'lines' => [],
                'bandwidthLines' => [],
            ];
        }

        $api = self::connect($router, 5);
        if (!$api) {
            return [
                'success' => false,
                'error' => "Could not connect to router {$router['device_name']} ({$router['management_ip']}).",
                'lines' => [],
                'bandwidthLines' => [],
            ];
        }

        $ip = trim($row['current_ip'] ?: $row['remote_address'] ?: '');
        $isOnline = (bool)($row['is_online'] ?? false);
        $uptimeStr = 'Offline';

        try {
            // Check live active session on MikroTik to get exact current IP
            if (!empty($username)) {
                $actList = $api->comm('/ppp/active/print', ['?name' => $username]);
                if (!empty($actList[0]['address'])) {
                    $ip = $actList[0]['address'];
                    $isOnline = true;
                    $uptimeStr = $actList[0]['uptime'] ?? 'Online';
                }
            }

            if (empty($ip)) {
                return [
                    'success' => false,
                    'error' => "Customer '{$username}' is currently offline with no assigned IP address.",
                    'lines' => ["Target: {$username}", "Status: OFFLINE (No IP assigned)"],
                    'bandwidthLines' => [],
                ];
            }

            // Run real ICMP ping from MikroTik to Customer IP
            $pingResults = $api->comm('/ping', [
                '=address=' . $ip,
                '=count=4',
            ]);

            $lines = [];
            $lines[] = "PING {$ip} from {$router['device_name']} ({$router['management_ip']}): 56 data bytes";

            $sent = 0;
            $received = 0;
            $minRtt = null;
            $avgRtt = null;
            $maxRtt = null;

            foreach ($pingResults as $p) {
                $sent++;
                $seq = (int)($p['seq'] ?? ($sent - 1)) + 1;
                $host = $p['host'] ?? $ip;

                if (!empty($p['status']) && $p['status'] === 'timeout') {
                    $lines[] = "Request timeout for icmp_seq {$seq}";
                } elseif (!empty($p['time'])) {
                    $received++;
                    $ttl = $p['ttl'] ?? '64';
                    $time = $p['time'];
                    $lines[] = "64 bytes from {$host}: icmp_seq={$seq} ttl={$ttl} time={$time}";
                } elseif (!empty($p['packet-loss']) && (int)$p['packet-loss'] === 100) {
                    $lines[] = "Request timeout for icmp_seq {$seq}";
                } else {
                    $lines[] = "64 bytes from {$host}: icmp_seq={$seq}";
                    $received++;
                }

                if (isset($p['min-rtt'])) $minRtt = $p['min-rtt'];
                if (isset($p['avg-rtt'])) $avgRtt = $p['avg-rtt'];
                if (isset($p['max-rtt'])) $maxRtt = $p['max-rtt'];
            }

            $loss = $sent > 0 ? round((($sent - $received) / $sent) * 100) : 100;
            $lines[] = "--- {$ip} ping statistics ---";
            $lines[] = "{$sent} packets transmitted, {$received} packets received, {$loss}% packet loss";
            if ($minRtt && $avgRtt && $maxRtt && $received > 0) {
                $lines[] = "rtt min/avg/max = {$minRtt} / {$avgRtt} / {$maxRtt}";
            }

            // Query live interface traffic
            $bandwidthLines = [];
            if (!empty($username)) {
                $iface = $api->comm('/interface/print', ['?name' => '<pppoe-' . $username . '>']);
                if (!empty($iface[0])) {
                    $rx = (float)($iface[0]['rx-byte'] ?? 0);
                    $tx = (float)($iface[0]['tx-byte'] ?? 0);
                    $bandwidthLines[] = "Interface: <pppoe-{$username}> (Active Link)";
                    $bandwidthLines[] = "Total Session Tx: " . self::formatBytes($tx) . " | Rx: " . self::formatBytes($rx);
                    if (!empty($iface[0]['last-link-up-time'])) {
                        $bandwidthLines[] = "Connected Since: {$iface[0]['last-link-up-time']}";
                    }
                } else {
                    $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
                    if (!empty($secList[0]['profile'])) {
                        $bandwidthLines[] = "Configured Profile: {$secList[0]['profile']}";
                    }
                    if (!$isOnline) {
                        $bandwidthLines[] = "Session Status: Offline (No active interface)";
                    }
                }
            }

            return [
                'success' => ($received > 0),
                'address' => $ip,
                'uptime' => $uptimeStr,
                'lines' => $lines,
                'bandwidthLines' => $bandwidthLines,
                'error' => ($received === 0) ? "Host {$ip} did not respond to ICMP ping (100% loss)" : null,
                'data' => [
                    'sent' => $sent,
                    'received' => $received,
                    'loss' => $loss,
                    'rtt' => $avgRtt,
                ],
            ];
        } finally {
            $api->disconnect();
        }
    }

    public static function formatBytes(float $bytes): string {
        if ($bytes >= 1073741824) return round($bytes / 1073741824, 2) . ' GB';
        if ($bytes >= 1048576) return round($bytes / 1048576, 2) . ' MB';
        if ($bytes >= 1024) return round($bytes / 1024, 2) . ' KB';
        return $bytes . ' B';
    }

    /**
     * High-speed bulk sync of active PPPoE sessions from MikroTik routers into database.
     * Completes in < 1 second for thousands of sessions.
     */
    public static function syncAllActiveSessions(PDO $db, ?int $tenantId = null, ?int $routerId = null, string $mode = 'sessions'): array {
        $where = ["(device_type = 'router' OR vendor = 'mikrotik') AND status NOT IN ('inactive', 'decommissioned')"];
        $params = [];
        if ($tenantId !== null) {
            $where[] = "tenant_id = :tid";
            $params['tid'] = $tenantId;
        }
        if ($routerId !== null) {
            $where[] = "network_device_id = :did";
            $params['did'] = $routerId;
        }
        $whereSql = implode(' AND ', $where);
        $stmt = $db->prepare("SELECT * FROM network_devices WHERE {$whereSql}");
        $stmt->execute($params);
        $routers = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $totalActive = 0;
        $totalOnlineUpdated = 0;
        $totalOfflineUpdated = 0;
        $errors = [];

        foreach ($routers as $router) {
            $rId = (int)$router['network_device_id'];

            // Fetch existing network accounts for this router; skip router completely if none exist in software
            $acctStmt = $db->prepare("SELECT network_account_id, tenant_id, customer_id, username, is_online FROM customer_network_accounts WHERE network_device_id = :did");
            $acctStmt->execute(['did' => $rId]);
            $accts = $acctStmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($accts)) {
                continue;
            }

            $api = self::connect($router, 5, true);
            if (!$api) {
                $port = $router['management_port'] ?: 8728;
                $errors[] = "Could not connect to router {$router['device_name']} ({$router['management_ip']}:{$port})";
                continue;
            }

            try {
                $activeList = $api->comm('/ppp/active/print');
                if (!is_array($activeList)) {
                    $activeList = [];
                }
                $totalActive += count($activeList);

                // Fetch dynamic interface traffic counters
                $ifaces = $api->comm('/interface/print', ['?type' => 'pppoe-in']);
                $trafficMap = [];
                if (is_array($ifaces)) {
                    foreach ($ifaces as $if) {
                        $rawName = $if['name'] ?? '';
                        $cleanUser = trim($rawName, '<>');
                        if (str_starts_with($cleanUser, 'pppoe-')) {
                            $cleanUser = substr($cleanUser, 6);
                        }
                        if ($cleanUser !== '') {
                            $trafficMap[strtolower($cleanUser)] = [
                                'rx' => (float)($if['rx-byte'] ?? 0),
                                'tx' => (float)($if['tx-byte'] ?? 0),
                            ];
                        }
                    }
                }

                // Fetch secrets for last-logged-out, disconnect reason, and auto MAC bind
                $secrets = $api->comm('/ppp/secret/print');
                $offlineMap = [];
                $secretRawMap = [];
                if (is_array($secrets)) {
                    foreach ($secrets as $s) {
                        $u = trim($s['name'] ?? '');
                        if ($u !== '') {
                            $parsedOff = !empty($s['last-logged-out']) ? self::parseRouterDate($s['last-logged-out']) : null;
                            $offlineMap[strtolower($u)] = [
                                'last_offline_at' => $parsedOff,
                                'reason' => $s['last-disconnect-reason'] ?? null,
                            ];
                            $secretRawMap[strtolower($u)] = $s;
                        }
                    }
                }

                // Build lookup of active users
                $activeMap = [];
                foreach ($activeList as $act) {
                    $u = trim($act['name'] ?? '');
                    if ($u !== '') {
                        $activeMap[strtolower($u)] = $act;
                    }
                }

                $db->beginTransaction();

                $upOnline = $db->prepare("UPDATE customer_network_accounts 
                    SET is_online = 1, 
                        current_ip = :ip, 
                        mac_address = COALESCE(:mac, mac_address), 
                        uptime_seconds = :uptime, 
                        upload_bytes = :up,
                        download_bytes = :down,
                        last_offline_at = COALESCE(:off, last_offline_at),
                        last_disconnect_reason = COALESCE(:reason, last_disconnect_reason),
                        last_online_at = NOW() 
                    WHERE network_account_id = :nid");

                $upOffline = $db->prepare("UPDATE customer_network_accounts 
                    SET is_online = 0, 
                        uptime_seconds = 0, 
                        last_offline_at = COALESCE(:off, last_offline_at),
                        last_disconnect_reason = COALESCE(:reason, last_disconnect_reason)
                    WHERE network_account_id = :nid");

                $monthlySamples = [];
                $monthlyDisconnectResets = [];

                foreach ($accts as $acct) {
                    $lowerU = strtolower(trim($acct['username']));
                    $offData = $offlineMap[$lowerU] ?? null;
                    $lastOff = $offData['last_offline_at'] ?? null;
                    $reason = $offData['reason'] ?? null;

                    if (isset($activeMap[$lowerU])) {
                        $act = $activeMap[$lowerU];
                        $ip = $act['address'] ?? null;
                        $mac = $act['caller-id'] ?? null;
                        $uptime = self::parseUptime($act['uptime'] ?? '');

                        // Per-Router Auto MAC Bind: bind first connected MAC to MikroTik caller-id when unbound
                        if (!empty($router['auto_mac_bind']) && $mac !== null) {
                            $cleanMac = strtoupper(trim((string)$mac));
                            if (preg_match('/^([0-9A-F]{2}[:\-]){5}[0-9A-F]{2}$/', $cleanMac)) {
                                $secRaw = $secretRawMap[$lowerU] ?? null;
                                $existingCallerId = trim((string)($secRaw['caller-id'] ?? ''));
                                if ($existingCallerId === '' && !empty($secRaw['.id'])) {
                                    try {
                                        $api->comm('/ppp/secret/set', [
                                            '.id' => $secRaw['.id'],
                                            'caller-id' => $cleanMac,
                                        ]);
                                        $secretRawMap[$lowerU]['caller-id'] = $cleanMac;
                                        $mac = $cleanMac;
                                    } catch (\Throwable $ambErr) {}
                                }
                            }
                        }
                        $tf = $trafficMap[$lowerU] ?? ['rx' => 0, 'tx' => 0];

                        $upOnline->execute([
                            'ip' => $ip,
                            'mac' => $mac,
                            'uptime' => $uptime,
                            'up' => $tf['rx'],
                            'down' => $tf['tx'],
                            'off' => $lastOff,
                            'reason' => $reason,
                            'nid' => $acct['network_account_id'],
                        ]);
                        $totalOnlineUpdated++;

                        if ($tf['tx'] > 0 || $tf['rx'] > 0) {
                            $monthlySamples[] = [
                                'tenant_id' => (int)($acct['tenant_id'] ?: ($router['tenant_id'] ?? 0)),
                                'customer_id' => (int)$acct['customer_id'],
                                'network_account_id' => (int)$acct['network_account_id'],
                                'download_bytes' => $tf['tx'],
                                'upload_bytes' => $tf['rx'],
                            ];
                        }
                    } else {
                        $upOffline->execute([
                            'off' => $lastOff,
                            'reason' => $reason,
                            'nid' => $acct['network_account_id'],
                        ]);
                        $totalOfflineUpdated++;
                        if ((int)($acct['is_online'] ?? 0) === 1) {
                            $monthlyDisconnectResets[] = [
                                'tenant_id' => (int)($acct['tenant_id'] ?: ($router['tenant_id'] ?? 0)),
                                'customer_id' => (int)$acct['customer_id'],
                            ];
                        }
                    }
                }

                $db->commit();

                MonthlyTrafficService::recordSamples($db, $monthlySamples);
                MonthlyTrafficService::resetLastSeenForDisconnected($db, $monthlyDisconnectResets);

                // Automatically mark router active and stamp last_sync_at on successful sync
                try {
                    $upDev = $db->prepare("UPDATE network_devices SET status = 'active', last_sync_at = NOW() WHERE network_device_id = :did");
                    $upDev->execute(['did' => $rId]);
                } catch (\Throwable $t) {}

                // During 30m reconcile, cache router vs software PPPoE user counts for instant display on Monitoring page
                $rTenantId = (int)($router['tenant_id'] ?? $tenantId ?? 0);
                if ($mode === 'reconcile' && is_array($secretRawMap) && $rTenantId > 0) {
                    try {
                        $stKnown = $db->prepare("SELECT LOWER(username) FROM customer_network_accounts WHERE tenant_id = :tid AND protocol = 'pppoe'");
                        $stKnown->execute(['tid' => $rTenantId]);
                        $knownList = $stKnown->fetchAll(PDO::FETCH_COLUMN) ?: [];
                        $knownSet = array_flip($knownList);
                        $routerTotal = count($secretRawMap);
                        $inSoftware = 0;
                        foreach ($secretRawMap as $unameLower => $_sec) {
                            if (isset($knownSet[$unameLower])) {
                                $inSoftware++;
                            }
                        }
                        self::saveRouterUserAudit($db, $rTenantId, $rId, $routerTotal, $inSoftware, max(0, $routerTotal - $inSoftware));
                    } catch (\Throwable $audEx) {}
                }
            } catch (\Throwable $e) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                $errors[] = "Error on {$router['device_name']}: " . $e->getMessage();
            } finally {
                try {
                    $api->disconnect();
                } catch (\Throwable $e) {}
            }
        }

        return [
            'success' => true,
            'totalActive' => $totalActive,
            'totalOnlineUpdated' => $totalOnlineUpdated,
            'totalOfflineUpdated' => $totalOfflineUpdated,
            'errors' => $errors,
        ];
    }

    /**
     * Format standard PPPoE Secret Comment:
     * Format: ID Number | Name | Phone | Area | Expire Date
     * Example: 105896 | Shamim | 01774581701 | Kutubpur | 29/11/26
     */
    public static function formatSecretComment(array $customer): string {
        $code = trim(str_replace('|', '', (string)($customer['customer_code'] ?? '0')));
        if (empty($code)) $code = '0';

        $name = trim(str_replace('|', '', (string)($customer['full_name'] ?? $customer['name'] ?? 'Customer')));
        if (empty($name)) $name = 'Customer';

        $phone = trim(str_replace('|', '', (string)($customer['phone'] ?? $customer['mobile'] ?? '')));
        if (empty($phone)) $phone = '01700000000';

        $areaCandidates = [
            $customer['sub_area_name'] ?? null,
            $customer['area_name'] ?? null,
            $customer['area'] ?? null,
            $customer['state_province'] ?? null,
            $customer['city'] ?? null,
        ];
        $area = '';
        foreach ($areaCandidates as $cand) {
            $cleaned = trim(str_replace('|', '', (string)$cand));
            if ($cleaned !== '' && $cleaned !== 'Dhaka, Bangladesh') {
                $area = $cleaned;
                break;
            }
        }
        if ($area === '') {
            $area = 'General';
        }

        $rawExpiry = $customer['expires_at'] ?? $customer['expiry_date'] ?? null;
        if (!empty($rawExpiry)) {
            $ts = strtotime($rawExpiry);
            $expiry = $ts ? date('d/m/y', $ts) : date('d/m/y', strtotime('+30 days'));
        } else {
            $expiry = date('d/m/y', strtotime('+30 days'));
        }

        return "{$code} | {$name} | {$phone} | {$area} | {$expiry}";
    }

    /**
     * Parse standard PPPoE Secret Comment:
     * ID Number | Name | Phone | Area | Expire Date
     */
    public static function parseSecretComment(string $comment): array {
        $comment = trim($comment);
        $result = [
            'customer_code' => null,
            'name' => null,
            'phone' => null,
            'area' => null,
            'expiry_date' => null,
        ];

        if (empty($comment)) {
            return $result;
        }

        if (strpos($comment, '|') !== false) {
            $parts = array_values(array_filter(array_map('trim', explode('|', $comment))));
            if (count($parts) >= 5) {
                // 105896 | Shamim | 01774581701 | Kutubpur | 29/11/26
                $result['customer_code'] = $parts[0];
                $result['name'] = $parts[1];
                $result['phone'] = $parts[2];
                $result['area'] = $parts[3];
                $result['expiry_date'] = self::normalizeCommentDate($parts[4]);
                return $result;
            } elseif (count($parts) === 4) {
                if (preg_match('/^\d{4,8}$/', $parts[0])) {
                    $result['customer_code'] = $parts[0];
                    $result['name'] = $parts[1];
                    $result['phone'] = $parts[2];
                    $result['expiry_date'] = self::normalizeCommentDate($parts[3]);
                } else {
                    $result['name'] = $parts[0];
                    $result['phone'] = $parts[1];
                    $result['area'] = $parts[2];
                    $result['expiry_date'] = self::normalizeCommentDate($parts[3]);
                }
                return $result;
            } elseif (count($parts) === 3) {
                if (preg_match('/^\d{4,8}$/', $parts[0])) {
                    $result['customer_code'] = $parts[0];
                    $result['name'] = $parts[1];
                    $result['phone'] = $parts[2];
                } else {
                    $result['name'] = $parts[0];
                    $result['phone'] = $parts[1];
                    $result['expiry_date'] = self::normalizeCommentDate($parts[2]);
                }
                return $result;
            } elseif (count($parts) === 2) {
                if (preg_match('/^01[3-9]\d{8}$/', $parts[1])) {
                    $result['name'] = $parts[0];
                    $result['phone'] = $parts[1];
                } elseif (preg_match('/^\d{4,8}$/', $parts[1])) {
                    $result['name'] = $parts[0];
                    $result['customer_code'] = $parts[1];
                } elseif (preg_match('/^\d{4,8}$/', $parts[0])) {
                    $result['customer_code'] = $parts[0];
                    $result['name'] = $parts[1];
                } else {
                    $result['name'] = $parts[0];
                }
                return $result;
            }
        }

        // Fallback: Regex extraction
        if (preg_match('/(01[3-9]\d{8})/', $comment, $pm)) {
            $result['phone'] = $pm[1];
        }
        if (preg_match('#(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})#', $comment, $dm)) {
            $result['expiry_date'] = self::normalizeCommentDate($dm[1]);
        }
        if (preg_match('/\b(\d{5,7})\b/', $comment, $cm)) {
            if ($cm[1] !== ($result['phone'] ?? '')) {
                $result['customer_code'] = $cm[1];
            }
        }

        return $result;
    }

    /**
     * Normalize various date formats to Y-m-d (e.g. 29/11/26 -> 2026-11-29)
     */
    public static function normalizeCommentDate(?string $raw): ?string {
        if (empty($raw)) return null;
        $raw = trim($raw);

        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw)) {
            return $raw;
        }

        if (preg_match('#^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$#', $raw, $m)) {
            $day = str_pad($m[1], 2, '0', STR_PAD_LEFT);
            $month = str_pad($m[2], 2, '0', STR_PAD_LEFT);
            $year = $m[3];
            if (strlen($year) === 2) {
                $year = '20' . $year;
            }
            return "{$year}-{$month}-{$day}";
        }

        $ts = strtotime($raw);
        if ($ts && $ts > 0) {
            return date('Y-m-d', $ts);
        }
        return null;
    }

    /**
     * Synchronize all customers assigned to a specific MikroTik router.
     * Pushes secret credentials, profiles, enabled/disabled state, and
     * standardized comment: ID Number | Name | Phone | Area | Expire Date
     */
    public static function syncAllRouterCustomers(PDO $db, array $router, object $api, int $tenantId, ?callable $onProgress = null): array {
        @set_time_limit(0);
        $deviceId = (int)$router['network_device_id'];

        require_once __DIR__ . '/BillingCronService.php';
        $devicePolicy = BillingCronService::resolveEffectivePolicy($tenantId, $deviceId > 0 ? $deviceId : null);
        $cutoffAction = $devicePolicy['cutoffAction'] ?? 'disable_secret';
        $suspendedProfileRaw = !empty($devicePolicy['suspendedProfileName'])
            ? trim((string)$devicePolicy['suspendedProfileName'])
            : 'MUGDHO_EXPIRED';

        $stmt = $db->prepare("SELECT 
                c.customer_id, 
                c.customer_code, 
                c.full_name, 
                c.phone, 
                c.city,
                c.state_province,
                c.status as customer_status, 
                c.billing_status,
                c.customer_category,
                c.metadata,
                na.network_account_id,
                na.username, 
                na.password, 
                na.mac_address,
                cs.access_profile_id, 
                cs.expires_at, 
                cs.status as service_status,
                COALESCE(ap.mikrotik_profile_name, ap.profile_name, 'default') as profile_name,
                sa.name as area_name,
                sub.name as sub_area_name
            FROM customer_network_accounts na
            JOIN customers c ON c.customer_id = na.customer_id
            LEFT JOIN customer_services cs ON cs.customer_service_id = (
                SELECT cs2.customer_service_id
                FROM customer_services cs2
                WHERE cs2.customer_id = c.customer_id
                ORDER BY (cs2.status != 'cancelled') DESC, cs2.customer_service_id DESC
                LIMIT 1
            )
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN service_areas sa ON sa.service_area_id = CASE
                WHEN c.metadata IS NOT NULL AND JSON_VALID(c.metadata)
                    THEN CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')), '') AS UNSIGNED)
                ELSE NULL
            END
            LEFT JOIN sub_areas sub ON sub.sub_area_id = CASE
                WHEN c.metadata IS NOT NULL AND JSON_VALID(c.metadata)
                    THEN CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.sub_area_id')), '') AS UNSIGNED)
                ELSE NULL
            END
            WHERE na.network_device_id = :did AND na.protocol = 'pppoe' AND na.username IS NOT NULL AND na.username != ''");
        $stmt->execute(['did' => $deviceId]);
        $clients = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $totalClients = count($clients);

        $emitProgress = function (string $step, int $processed, int $createdCount, int $updatedCount, ?string $currentUsername = null) use ($onProgress, $totalClients): void {
            if ($onProgress === null) {
                return;
            }
            $unchanged = max(0, $processed - $createdCount - $updatedCount);
            // Reserve 95%..100% for final active-session reconciliation
            $pct = $totalClients > 0 ? min(95, (int)floor(($processed / $totalClients) * 95)) : 95;
            $onProgress([
                'step' => $step,
                'totalClients' => $totalClients,
                'processed' => $processed,
                'createdCount' => $createdCount,
                'updatedCount' => $updatedCount,
                'unchangedCount' => $unchanged,
                'syncedCount' => $createdCount + $updatedCount,
                'percentage' => $pct,
                'currentUsername' => $currentUsername,
            ]);
        };

        $emitProgress('Fetching router secrets and profiles...', 0, 0, 0, null);

        $secrets = $api->comm('/ppp/secret/print');
        $secretMap = [];
        if (is_array($secrets)) {
            foreach ($secrets as $s) {
                if (!empty($s['name'])) {
                    $secretMap[strtolower(trim($s['name']))] = $s;
                }
            }
        }

        $activeSessions = $api->comm('/ppp/active/print');
        $activeIdsByUser = [];
        if (is_array($activeSessions)) {
            foreach ($activeSessions as $act) {
                if (!empty($act['name']) && !empty($act['.id'])) {
                    $activeIdsByUser[strtolower(trim($act['name']))][] = $act['.id'];
                }
            }
        }

        $routerProfiles = $api->comm('/ppp/profile/print');
        $profileSet = [];
        if (is_array($routerProfiles)) {
            foreach ($routerProfiles as $rp) {
                if (!empty($rp['name'])) {
                    $profileSet[strtolower(trim($rp['name']))] = $rp['name'];
                }
            }
        }

        $suspendedProfile = $profileSet[strtolower($suspendedProfileRaw)] ?? $suspendedProfileRaw;

        $stmtUpdAcct = $db->prepare("UPDATE customer_network_accounts
            SET status = :nst,
                is_online = CASE WHEN :kicked = 1 THEN 0 ELSE is_online END,
                updated_at = NOW()
            WHERE network_account_id = :nid");

        $createdCount = 0;
        $updatedCount = 0;
        $processedCount = 0;
        $lastEmitAt = microtime(true);

        $emitProgress("Syncing {$totalClients} customer secrets to router...", 0, 0, 0, null);

        foreach ($clients as $c) {
            $processedCount++;
            $username = trim($c['username']);
            if (empty($username)) {
                if ($onProgress !== null && ($processedCount === $totalClients || ($processedCount % 5 === 0 && (microtime(true) - $lastEmitAt) >= 0.35))) {
                    $emitProgress("Syncing {$processedCount} / {$totalClients} customers...", $processedCount, $createdCount, $updatedCount, null);
                    $lastEmitAt = microtime(true);
                }
                continue;
            }

            $lowerUname = strtolower($username);
            $comment = self::formatSecretComment($c);

            $rawPaidProf = trim((string)($c['profile_name'] ?: 'default'));
            $paidProfile = $profileSet[strtolower($rawPaidProf)] ?? null;

            $custMeta    = json_decode((string)($c['metadata'] ?? '{}'), true) ?: [];
            $custCat     = strtolower(trim((string)($c['customer_category'] ?? ($custMeta['clientCategory'] ?? 'prepaid'))));
            $custStatus  = strtolower((string)($c['customer_status'] ?? 'active'));
            $svcStatus   = strtolower((string)($c['service_status'] ?? 'active'));
            $isLeft      = in_array($custStatus, ['cancelled', 'terminated'], true) || $svcStatus === 'cancelled';
            $isSuspended = ($custStatus === 'suspended' || $svcStatus === 'suspended');
            $isFreeCat   = ($custCat === 'free');
            $isExpired   = !$isFreeCat && (
                strcasecmp((string)($c['billing_status'] ?? ''), 'Expired') === 0 ||
                (!empty($c['expires_at']) && strtotime($c['expires_at']) < time())
            );

            $useCutoffPool = (!$isLeft && ($isSuspended || $isExpired) && $cutoffAction === 'suspended_profile');

            if ($isLeft) {
                $disabledVal = 'yes';
                $targetProfile = $paidProfile;
            } elseif ($isSuspended || $isExpired) {
                if ($cutoffAction === 'suspended_profile') {
                    $disabledVal = 'no';
                    $targetProfile = $suspendedProfile;
                } else {
                    $disabledVal = 'yes';
                    $targetProfile = $paidProfile;
                }
            } else {
                // Active / Paid customer
                $disabledVal = 'no';
                $targetProfile = $paidProfile;
            }

            $password = !empty($c['password']) ? $c['password'] : '123456';
            $kicked = 0;

            if (isset($secretMap[$lowerUname])) {
                $sec = $secretMap[$lowerUname];
                $secId = $sec['.id'];
                $currDisabled = strtolower((string)($sec['disabled'] ?? 'no')) === 'yes' ? 'yes' : 'no';
                $currProfile  = trim((string)($sec['profile'] ?? ''));
                $currComment  = trim((string)($sec['comment'] ?? ''));
                $currPassword = (string)($sec['password'] ?? '');

                $effectiveTargetProfile = $targetProfile ?: ($currProfile !== '' ? $currProfile : 'default');
                $profileChanged  = (strtolower($currProfile) !== strtolower($effectiveTargetProfile));
                $disabledChanged = ($currDisabled !== $disabledVal);
                $commentChanged  = ($currComment !== $comment);
                $passwordChanged = (!empty($password) && $currPassword !== $password);

                if ($profileChanged || $disabledChanged || $commentChanged || $passwordChanged) {
                    $updateParams = [
                        '=.id=' . $secId,
                        '=comment=' . $comment,
                        '=disabled=' . $disabledVal,
                    ];
                    if ($passwordChanged) {
                        $updateParams[] = '=password=' . $password;
                    }
                    if ($profileChanged) {
                        $updateParams[] = '=profile=' . $effectiveTargetProfile;
                    }
                    $api->comm('/ppp/secret/set', $updateParams);
                    $updatedCount++;

                    // Immediately disconnect active session when status or pool/profile changes
                    if (($disabledChanged || $profileChanged) && !empty($activeIdsByUser[$lowerUname])) {
                        foreach ($activeIdsByUser[$lowerUname] as $aid) {
                            $api->comm('/ppp/active/remove', ['=.id=' . $aid]);
                        }
                        $kicked = 1;
                    }
                }
            } else {
                $addProfile = $targetProfile ?: 'default';
                $addParams = [
                    '=name=' . $username,
                    '=password=' . $password,
                    '=profile=' . $addProfile,
                    '=service=pppoe',
                    '=comment=' . $comment,
                    '=disabled=' . $disabledVal,
                ];
                $api->comm('/ppp/secret/add', $addParams);
                $createdCount++;
            }

            $dbNetStatus = ($disabledVal === 'yes') ? 'disabled' : 'active';
            $stmtUpdAcct->execute([
                'nst'    => $dbNetStatus,
                'kicked' => $kicked,
                'nid'    => (int)$c['network_account_id'],
            ]);

            if ($onProgress !== null && ($processedCount === $totalClients || $processedCount === 1 || $processedCount % 5 === 0 || (microtime(true) - $lastEmitAt) >= 0.35)) {
                $emitProgress("Syncing {$processedCount} / {$totalClients} customers...", $processedCount, $createdCount, $updatedCount, $username);
                $lastEmitAt = microtime(true);
            }
        }

        $unchangedCount = max(0, $totalClients - $createdCount - $updatedCount);

        return [
            'totalClients' => $totalClients,
            'createdCount' => $createdCount,
            'updatedCount' => $updatedCount,
            'unchangedCount' => $unchangedCount,
            'syncedCount'  => $createdCount + $updatedCount,
            'cutoffAction' => $cutoffAction,
            'usedPool'     => $cutoffAction === 'suspended_profile' ? $suspendedProfile : null,
        ];
    }

    /**
     * Automatically provision/sync single customer PPPoE secret on MikroTik router
     */
    public static function provisionCustomerSecret(PDO $db, int $customerId, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT 
                c.customer_id, 
                c.customer_code, 
                c.full_name, 
                c.phone, 
                c.city,
                c.state_province,
                c.status as customer_status, 
                c.billing_status,
                c.customer_category,
                c.metadata,
                c.tenant_id,
                na.username, 
                na.password, 
                na.network_device_id,
                cs.access_profile_id, 
                cs.expires_at, 
                cs.status as service_status,
                COALESCE(ap.mikrotik_profile_name, ap.profile_name, 'default') as profile_name,
                sa.name as area_name,
                sub.name as sub_area_name
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN service_areas sa ON sa.service_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')) AS UNSIGNED)
            LEFT JOIN sub_areas sub ON sub.sub_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.sub_area_id')) AS UNSIGNED)
            WHERE c.customer_id = :cid
            LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $c = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$c || empty($c['username'])) {
            return ['success' => false, 'message' => 'Customer or PPPoE username not found'];
        }

        $router = self::getRouter($db, $customerId, $tenantId ?: (int)$c['tenant_id']);
        if (!$router) {
            return ['success' => false, 'message' => 'No active router configured for customer'];
        }

        $api = self::connect($router, 4);
        if (!$api) {
            return ['success' => false, 'message' => "Could not connect to router {$router['device_name']}"];
        }

        try {
            $username = trim($c['username']);
            $comment = self::formatSecretComment($c);

            $routerProfiles = $api->comm('/ppp/profile/print');
            $profileSet = [];
            if (is_array($routerProfiles)) {
                foreach ($routerProfiles as $rp) {
                    if (!empty($rp['name'])) {
                        $profileSet[strtolower(trim($rp['name']))] = $rp['name'];
                    }
                }
            }
            $rawProf = trim($c['profile_name'] ?: 'default');
            $paidProfile = isset($profileSet[strtolower($rawProf)]) ? $profileSet[strtolower($rawProf)] : 'default';

            $custMeta    = json_decode((string)($c['metadata'] ?? '{}'), true) ?: [];
            $custCat     = strtolower(trim((string)($c['customer_category'] ?? ($custMeta['clientCategory'] ?? 'prepaid'))));
            $custStatus  = strtolower((string)($c['customer_status'] ?? 'active'));
            $svcStatus   = strtolower((string)($c['service_status'] ?? 'active'));
            $isLeft      = in_array($custStatus, ['cancelled', 'terminated'], true) || $svcStatus === 'cancelled';
            $isSuspended = ($custStatus === 'suspended' || $svcStatus === 'suspended');
            $isFreeCat   = ($custCat === 'free');
            $isExpired   = !$isFreeCat && (
                strcasecmp((string)($c['billing_status'] ?? ''), 'Expired') === 0 ||
                (!empty($c['expires_at']) && strtotime($c['expires_at']) < time())
            );

            $actualTenantId = (int)($tenantId ?: $c['tenant_id']);
            $routerId = (int)($router['network_device_id'] ?? 0);
            $policy = self::resolveCutoffPolicy($actualTenantId, $profileSet, $routerId > 0 ? $routerId : null);

            if ($isLeft) {
                $disabledVal = 'yes';
                $profile = $paidProfile;
            } elseif ($isSuspended || $isExpired) {
                if ($policy['hasPool'] && !empty($policy['suspendedProfile'])) {
                    $disabledVal = 'no';
                    $profile = $policy['suspendedProfile'];
                } else {
                    $disabledVal = 'yes';
                    $profile = $paidProfile;
                }
            } else {
                $disabledVal = 'no';
                $profile = $paidProfile;
            }

            $password = !empty($c['password']) ? $c['password'] : '123456';

            $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
            if (!empty($secList[0])) {
                $sec = $secList[0];
                $api->comm('/ppp/secret/set', [
                    '=.id=' . $sec['.id'],
                    '=comment=' . $comment,
                    '=password=' . $password,
                    '=profile=' . $profile,
                    '=disabled=' . $disabledVal,
                ]);
            } else {
                $api->comm('/ppp/secret/add', [
                    '=name=' . $username,
                    '=password=' . $password,
                    '=profile=' . $profile,
                    '=service=pppoe',
                    '=comment=' . $comment,
                    '=disabled=' . $disabledVal,
                ]);
            }

            $db->prepare("UPDATE customer_network_accounts SET status = :nst, updated_at = NOW() WHERE customer_id = :cid")
               ->execute([
                   'nst' => ($disabledVal === 'yes' ? 'disabled' : 'active'),
                   'cid' => $customerId,
               ]);

            return [
                'success' => true,
                'message' => "Secret for '{$username}' provisioned on router (profile: {$profile}, state: " . ($disabledVal === 'yes' ? 'disabled' : 'enabled') . ")",
            ];
        } finally {
            $api->disconnect();
        }
    }

    /**
     * Enforce expired/cutoff policy on MikroTik for a single customer:
     * Moves secret to Expired/Suspended Pool if active; otherwise disables secret, and kicks active session.
     */
    public static function disableCustomer(PDO $db, int $customerId, ?int $tenantId = null): array {
        $stmt = $db->prepare("SELECT c.customer_id, c.tenant_id, na.username
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $customerId]);
        $cust = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$cust || empty($cust['username'])) {
            $db->prepare("UPDATE customer_network_accounts SET status = 'disabled', is_online = 0, uptime_seconds = 0, updated_at = NOW() WHERE customer_id = :cid")
               ->execute(['cid' => $customerId]);
            return ['success' => false, 'message' => 'Customer PPPoE username not found'];
        }

        $actualTenantId = (int)($tenantId ?: $cust['tenant_id']);
        $username = trim((string)$cust['username']);
        $router = self::getRouter($db, $customerId, $actualTenantId);
        $routerId = (int)($router['network_device_id'] ?? 0);
        if (!$router) {
            $policy = self::resolveCutoffPolicy($actualTenantId);
            $db->prepare("UPDATE customer_network_accounts SET status = :nst, is_online = 0, uptime_seconds = 0, updated_at = NOW() WHERE customer_id = :cid")
               ->execute(['nst' => ($policy['hasPool'] ? 'active' : 'disabled'), 'cid' => $customerId]);
            return ['success' => false, 'message' => 'No active router configured'];
        }

        $api = self::connect($router, 4, true);
        if (!$api) {
            $policy = self::resolveCutoffPolicy($actualTenantId, null, $routerId > 0 ? $routerId : null);
            $db->prepare("UPDATE customer_network_accounts SET status = :nst, is_online = 0, uptime_seconds = 0, updated_at = NOW() WHERE customer_id = :cid")
               ->execute(['nst' => ($policy['hasPool'] ? 'active' : 'disabled'), 'cid' => $customerId]);
            return ['success' => false, 'message' => "Could not connect to router {$router['device_name']}"];
        }

        try {
            $routerProfiles = $api->comm('/ppp/profile/print');
            $profileSet = [];
            if (is_array($routerProfiles)) {
                foreach ($routerProfiles as $rp) {
                    if (!empty($rp['name'])) {
                        $profileSet[strtolower(trim($rp['name']))] = $rp['name'];
                    }
                }
            }
            $policy = self::resolveCutoffPolicy($actualTenantId, $profileSet, $routerId > 0 ? $routerId : null);

            $secList = $api->comm('/ppp/secret/print', ['?name' => $username]);
            if (!empty($secList[0])) {
                $sec = $secList[0];
                $setParams = ['=.id=' . $sec['.id']];
                if ($policy['hasPool'] && !empty($policy['suspendedProfile'])) {
                    $setParams[] = '=disabled=no';
                    $setParams[] = '=profile=' . $policy['suspendedProfile'];
                } else {
                    $setParams[] = '=disabled=yes';
                }
                $api->comm('/ppp/secret/set', $setParams);
            } else {
                $db->prepare("UPDATE customer_network_accounts SET status = 'disabled', is_online = 0, uptime_seconds = 0, updated_at = NOW() WHERE customer_id = :cid")
                   ->execute(['cid' => $customerId]);
                return [
                    'success' => true,
                    'message' => 'Customer PPPoE secret not present on router; marked disabled in database.',
                ];
            }

            // Drop active session so policy (pool switch or secret disable) takes effect immediately
            $activeList = $api->comm('/ppp/active/print', ['?name' => $username]);
            if (is_array($activeList)) {
                foreach ($activeList as $s) {
                    if (!empty($s['.id'])) {
                        $api->comm('/ppp/active/remove', ['=.id=' . $s['.id']]);
                    }
                }
            }

            $dbNetStatus = ($policy['hasPool'] && !empty($policy['suspendedProfile'])) ? 'active' : 'disabled';
            $db->prepare("UPDATE customer_network_accounts SET status = :nst, is_online = 0, uptime_seconds = 0, updated_at = NOW() WHERE customer_id = :cid")
               ->execute(['nst' => $dbNetStatus, 'cid' => $customerId]);

            return [
                'success' => true,
                'action' => $policy['cutoffAction'],
                'profile' => $policy['suspendedProfile'],
                'message' => $policy['hasPool']
                    ? "Customer '{$username}' moved to Expired/Suspended Pool '{$policy['suspendedProfile']}'"
                    : "Customer '{$username}' secret disabled on router",
            ];
        } finally {
            $api->disconnect();
        }
    }

    /**
     * Re-enable customer on MikroTik and restore their package profile (used on recharge/transfer).
     */
    public static function enableCustomer(PDO $db, int $customerId, ?int $planId = null): array {
        return self::renewCustomer($db, $customerId, $planId);
    }

    /**
     * Bind MAC address ONLY for secrets belonging to customers in our software.
     */
    public static function bindAllSecretsMac(object $api, PDO $db, int $deviceId): array {
        @set_time_limit(0);
        $stmtNet = $db->prepare("SELECT network_account_id, LOWER(username) as uname, mac_address FROM customer_network_accounts WHERE network_device_id = :did AND protocol = 'pppoe' AND username IS NOT NULL AND username != ''");
        $stmtNet->execute(['did' => $deviceId]);
        $softwareMap = [];
        while ($r = $stmtNet->fetch(PDO::FETCH_ASSOC)) {
            $softwareMap[trim((string)$r['uname'])] = [
                'nid' => (int)$r['network_account_id'],
                'mac' => !empty($r['mac_address']) ? trim((string)$r['mac_address']) : null,
            ];
        }

        if (empty($softwareMap)) {
            return ['bound' => 0, 'total' => 0];
        }

        $secrets = $api->comm('/ppp/secret/print');
        $activeSessions = $api->comm('/ppp/active/print');
        $activeMacMap = [];
        if (is_array($activeSessions)) {
            foreach ($activeSessions as $act) {
                if (!empty($act['name']) && !empty($act['caller-id'])) {
                    $activeMacMap[strtolower(trim($act['name']))] = trim($act['caller-id']);
                }
            }
        }

        $stmtSaveMac = $db->prepare("UPDATE customer_network_accounts SET mac_address = :mac, updated_at = NOW() WHERE network_account_id = :nid");

        $bound = 0;
        $matchedSoftware = 0;
        if (is_array($secrets)) {
            foreach ($secrets as $s) {
                $name = strtolower(trim($s['name'] ?? ''));
                if ($name === '' || !isset($softwareMap[$name])) {
                    continue;
                }
                $matchedSoftware++;

                $currentCallerId = trim($s['caller-id'] ?? '');
                if (!empty($currentCallerId)) {
                    continue;
                }

                $targetMac = $activeMacMap[$name] ?? ($softwareMap[$name]['mac'] ?? trim($s['last-caller-id'] ?? ''));
                if (!empty($targetMac)) {
                    $cleanMac = strtoupper(str_replace(['-', '.', ' '], ':', $targetMac));
                    $api->comm('/ppp/secret/set', [
                        '=.id=' . $s['.id'],
                        '=caller-id=' . $cleanMac,
                    ]);
                    $stmtSaveMac->execute([
                        'mac' => substr($cleanMac, 0, 17),
                        'nid' => $softwareMap[$name]['nid'],
                    ]);
                    $bound++;
                }
            }
        }

        return ['bound' => $bound, 'total' => $matchedSoftware];
    }

    /**
     * Clear / Unbind MAC address ONLY for secrets belonging to customers in our software.
     */
    public static function unbindAllSecretsMac(object $api, PDO $db, int $deviceId): array {
        @set_time_limit(0);
        $stmtNet = $db->prepare("SELECT network_account_id, LOWER(username) as uname FROM customer_network_accounts WHERE network_device_id = :did AND protocol = 'pppoe' AND username IS NOT NULL AND username != ''");
        $stmtNet->execute(['did' => $deviceId]);
        $softwareSet = [];
        while ($r = $stmtNet->fetch(PDO::FETCH_ASSOC)) {
            $softwareSet[trim((string)$r['uname'])] = (int)$r['network_account_id'];
        }

        if (empty($softwareSet)) {
            return ['unbound' => 0, 'total' => 0];
        }

        $secrets = $api->comm('/ppp/secret/print');
        $stmtClearMac = $db->prepare("UPDATE customer_network_accounts SET mac_address = NULL, updated_at = NOW() WHERE network_account_id = :nid");

        $unbound = 0;
        $matchedSoftware = 0;
        if (is_array($secrets)) {
            foreach ($secrets as $s) {
                $name = strtolower(trim($s['name'] ?? ''));
                if ($name === '' || !isset($softwareSet[$name])) {
                    continue;
                }
                $matchedSoftware++;

                $currentCallerId = trim($s['caller-id'] ?? '');
                if (!empty($currentCallerId)) {
                    $api->comm('/ppp/secret/set', [
                        '=.id=' . $s['.id'],
                        '=caller-id=',
                    ]);
                    $stmtClearMac->execute(['nid' => $softwareSet[$name]]);
                    $unbound++;
                }
            }
        }
        return ['unbound' => $unbound, 'total' => $matchedSoftware];
    }

    /**
     * 5-Minute Ingestion / Polling Worker
     * Logs into MikroTik routers, checks active users, tracks bandwidth/bytes,
     * detects connects and disconnects, records historical logs into pppoe_connection_logs,
     * and keeps online user count synchronized.
     */
    public static function pollAndRecordPppoeSessions(PDO $db, ?int $tenantId = null, ?int $routerId = null, string $mode = 'all'): array {
        $where = ["(nd.device_type = 'router' OR nd.vendor = 'mikrotik') AND nd.status NOT IN ('inactive', 'decommissioned')"];
        $params = [];
        if ($tenantId !== null) {
            $where[] = "nd.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }
        if ($routerId !== null) {
            $where[] = "nd.network_device_id = :did";
            $params['did'] = $routerId;
        }
        if ($mode === 'polling_5m') {
            $where[] = "COALESCE(t.pppoe_sync_mode, 'polling_5m') = 'polling_5m'";
        } elseif ($mode === 'reconcile') {
            $where[] = "COALESCE(t.pppoe_sync_mode, 'polling_5m') = 'syslog_hybrid'";
        }
        $whereSql = implode(' AND ', $where);
        $stmt = $db->prepare("SELECT nd.*, COALESCE(t.pppoe_sync_mode, 'polling_5m') as pppoe_sync_mode
                              FROM network_devices nd
                              LEFT JOIN tenants t ON t.tenant_id = nd.tenant_id
                              WHERE {$whereSql}");
        $stmt->execute($params);
        $routers = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $totalActive = 0;
        $totalOnlineUpdated = 0;
        $totalOfflineUpdated = 0;
        $totalConnectedLogs = 0;
        $totalDisconnectedLogs = 0;
        $errors = [];

        $tenantPolicyCache = [];

        foreach ($routers as $router) {
            $rId = (int)$router['network_device_id'];
            $rTenantId = (int)$router['tenant_id'];
            $isReconcile = ($mode === 'reconcile') || (($router['pppoe_sync_mode'] ?? 'polling_5m') === 'syslog_hybrid');
            $api = self::connect($router, 5, true);
            if (!$api) {
                $port = $router['management_port'] ?: 8728;
                $errors[] = "Could not connect to router {$router['device_name']} ({$router['management_ip']}:{$port})";
                continue;
            }

            try {
                // 0. Process any queued PPPoE username renames BEFORE fetching secrets/sessions
                self::processPendingPppoeRenamesForRouter($db, $api, $rId);

                // 1. Fetch active sessions
                $activeList = $api->comm('/ppp/active/print');
                if (!is_array($activeList)) {
                    $activeList = [];
                }
                $totalActive += count($activeList);

                // 2. Fetch traffic on dynamic interfaces (pppoe-in)
                $ifaces = $api->comm('/interface/print', ['?type' => 'pppoe-in']);
                $trafficMap = [];
                if (is_array($ifaces)) {
                    foreach ($ifaces as $if) {
                        $rawName = $if['name'] ?? '';
                        $cleanUser = trim($rawName, '<>');
                        if (str_starts_with($cleanUser, 'pppoe-')) {
                            $cleanUser = substr($cleanUser, 6);
                        }
                        if ($cleanUser !== '') {
                            $trafficMap[strtolower($cleanUser)] = [
                                'rx' => (float)($if['rx-byte'] ?? 0),
                                'tx' => (float)($if['tx-byte'] ?? 0),
                                'name' => $rawName,
                            ];
                        }
                    }
                }

                // 3. Fetch secrets for disconnect reasons, last-logged-out, and auto-reconciliation
                $secrets = $api->comm('/ppp/secret/print');
                $secretMap = [];
                $secretRawMap = [];
                if (is_array($secrets)) {
                    foreach ($secrets as $s) {
                        $u = trim($s['name'] ?? '');
                        if ($u !== '') {
                            $parsedOff = !empty($s['last-logged-out']) ? self::parseRouterDate($s['last-logged-out']) : null;
                            $secretMap[strtolower($u)] = [
                                'last_offline_at' => $parsedOff,
                                'reason' => $s['last-disconnect-reason'] ?? null,
                            ];
                            $secretRawMap[strtolower($u)] = $s;
                        }
                    }
                }

                // 4. Map active users
                $activeMap = [];
                foreach ($activeList as $act) {
                    $u = trim($act['name'] ?? '');
                    if ($u !== '') {
                        $activeMap[strtolower($u)] = $act;
                    }
                }

                $db->beginTransaction();

                // Fetch existing network accounts for this router with customer billing and expiry status for auto-reconciliation
                $acctStmt = $db->prepare("SELECT na.network_account_id, na.tenant_id, na.customer_id, na.username, na.is_online, na.current_ip, na.mac_address, na.uptime_seconds, na.upload_bytes, na.download_bytes, na.last_online_at, na.last_offline_at,
                        c.status as customer_status, c.billing_status, c.customer_category, cs.expires_at,
                        COALESCE(ap.mikrotik_profile_name, ap.profile_name, 'default') as profile_name
                    FROM customer_network_accounts na
                    JOIN customers c ON c.customer_id = na.customer_id
                    LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                    LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                    WHERE na.network_device_id = :did");
                $acctStmt->execute(['did' => $rId]);
                $accts = $acctStmt->fetchAll(PDO::FETCH_ASSOC);

                $upOnline = $db->prepare("UPDATE customer_network_accounts 
                    SET is_online = 1, 
                        current_ip = :ip, 
                        mac_address = COALESCE(:mac, mac_address), 
                        uptime_seconds = :uptime, 
                        upload_bytes = :up,
                        download_bytes = :down,
                        last_offline_at = COALESCE(:off, last_offline_at),
                        last_disconnect_reason = COALESCE(:reason, last_disconnect_reason),
                        last_online_at = CASE WHEN is_online = 0 THEN :conn_at ELSE COALESCE(last_online_at, :conn_at2) END
                    WHERE network_account_id = :nid");

                $upOffline = $db->prepare("UPDATE customer_network_accounts 
                    SET is_online = 0, 
                        uptime_seconds = 0, 
                        last_offline_at = COALESCE(:off, NOW()), 
                        last_disconnect_reason = COALESCE(:reason, last_disconnect_reason)
                    WHERE network_account_id = :nid");

                $logEventsByTenant = [];
                $monthlyPollSamples = [];
                $monthlyPollDisconnects = [];
                $now = date('Y-m-d H:i:s');
                $bulkOfflineNoReasonIds = [];
                $pendingRouterOps = [];

                foreach ($accts as $acct) {
                    $lowerU = strtolower(trim($acct['username']));
                    $secData = $secretMap[$lowerU] ?? null;
                    $lastOff = $secData['last_offline_at'] ?? null;
                    $reason = $secData['reason'] ?? null;
                    $wasOnline = (int)($acct['is_online'] ?? 0) === 1;
                    $acctTid = (int)($acct['tenant_id'] ?: $rTenantId);

                    if (isset($activeMap[$lowerU])) {
                        // User is ACTIVE in MikroTik
                        $act = $activeMap[$lowerU];
                        $ip = $act['address'] ?? null;
                        $mac = $act['caller-id'] ?? null;
                        $uptime = self::parseUptime($act['uptime'] ?? '');

                        // Per-Router Auto MAC Bind: queue RouterOS update to execute after DB commit
                        if (!empty($router['auto_mac_bind']) && $mac !== null) {
                            $cleanMac = strtoupper(trim((string)$mac));
                            if (preg_match('/^([0-9A-F]{2}[:\-]){5}[0-9A-F]{2}$/', $cleanMac)) {
                                $secRaw = $secretRawMap[$lowerU] ?? null;
                                $existingCallerId = trim((string)($secRaw['caller-id'] ?? ''));
                                if ($existingCallerId === '' && !empty($secRaw['.id'])) {
                                    $pendingRouterOps[] = ['/ppp/secret/set', ['.id' => $secRaw['.id'], 'caller-id' => $cleanMac]];
                                    $secretRawMap[$lowerU]['caller-id'] = $cleanMac;
                                    $mac = $cleanMac;
                                }
                            }
                        }
                        $tf = $trafficMap[$lowerU] ?? ['rx' => 0, 'tx' => 0, 'name' => "<pppoe-{$act['name']}>"];
                        $connectTime = date('Y-m-d H:i:s', time() - $uptime);

                        $hasDelta = !$isReconcile
                            || !$wasOnline
                            || ($acct['current_ip'] ?? null) !== $ip
                            || ($mac !== null && ($acct['mac_address'] ?? null) !== $mac)
                            || (float)($acct['upload_bytes'] ?? 0) !== (float)$tf['rx']
                            || (float)($acct['download_bytes'] ?? 0) !== (float)$tf['tx']
                            || abs((int)($acct['uptime_seconds'] ?? 0) - $uptime) >= 30;

                        if ($hasDelta) {
                            $upOnline->execute([
                                'ip' => $ip,
                                'mac' => $mac,
                                'uptime' => $uptime,
                                'up' => $tf['rx'],
                                'down' => $tf['tx'],
                                'off' => $lastOff,
                                'reason' => $reason,
                                'conn_at' => $connectTime,
                                'conn_at2' => $connectTime,
                                'nid' => $acct['network_account_id'],
                            ]);
                            $totalOnlineUpdated++;
                        }

                        if ($tf['tx'] > 0 || $tf['rx'] > 0) {
                            $monthlyPollSamples[] = [
                                'tenant_id' => $acctTid,
                                'customer_id' => (int)$acct['customer_id'],
                                'network_account_id' => (int)$acct['network_account_id'],
                                'download_bytes' => $tf['tx'],
                                'upload_bytes' => $tf['rx'],
                            ];
                        }

                        // Record new session connect into Redis + VictoriaLogs (zero MySQL pppoe_connection_logs writes)
                        if (!$wasOnline) {
                            $logEventsByTenant[$acctTid][] = [
                                'router_id' => (string)$rId,
                                'router_name' => $router['device_name'] ?? "Router #{$rId}",
                                'username' => $acct['username'],
                                'event_type' => 'connected',
                                'assigned_ip' => $ip,
                                'caller_mac' => $mac,
                                'interface_name' => $tf['name'] ?? "pppoe-{$acct['username']}",
                                'session_time_seconds' => $uptime,
                                'bytes_uploaded' => $tf['rx'],
                                'bytes_downloaded' => $tf['tx'],
                                'disconnect_reason' => null,
                                'raw_message' => "PPPoE user {$acct['username']} connected from IP {$ip}, MAC {$mac}",
                                'logged_at' => $connectTime,
                            ];
                            $totalConnectedLogs++;
                        }
                    } else {
                        // User is NOT active in MikroTik
                        // In reconcile mode, skip DB write for users who are already marked offline
                        if (!$isReconcile || $wasOnline || empty($acct['last_offline_at'])) {
                            if ($reason === null && $lastOff === null) {
                                $bulkOfflineNoReasonIds[] = (int)$acct['network_account_id'];
                            } else {
                                $upOffline->execute([
                                    'off' => $lastOff ?: $now,
                                    'reason' => $reason,
                                    'nid' => $acct['network_account_id'],
                                ]);
                            }
                            $totalOfflineUpdated++;
                        }

                        // If user was previously online and just went offline (or missed UDP disconnect), log to Redis + VictoriaLogs
                        if ($wasOnline) {
                            $monthlyPollDisconnects[] = [
                                'tenant_id' => $acctTid,
                                'customer_id' => (int)$acct['customer_id'],
                            ];
                            $disconnectTime = $lastOff ?: $now;
                            $disconnectReason = $reason ?: ($isReconcile ? 'Reconciled Offline' : 'Session Terminated');
                            $logEventsByTenant[$acctTid][] = [
                                'router_id' => (string)$rId,
                                'router_name' => $router['device_name'] ?? "Router #{$rId}",
                                'username' => $acct['username'],
                                'event_type' => 'disconnected',
                                'assigned_ip' => $acct['current_ip'],
                                'caller_mac' => $acct['mac_address'],
                                'interface_name' => "pppoe-{$acct['username']}",
                                'session_time_seconds' => (int)($acct['uptime_seconds'] ?? 0),
                                'bytes_uploaded' => (int)($acct['upload_bytes'] ?? 0),
                                'bytes_downloaded' => (int)($acct['download_bytes'] ?? 0),
                                'disconnect_reason' => $disconnectReason,
                                'raw_message' => "PPPoE user {$acct['username']} disconnected ({$disconnectReason}), session time: " . ($acct['uptime_seconds'] ?? 0) . "s",
                                'logged_at' => $disconnectTime,
                            ];
                            $totalDisconnectedLogs++;
                        }
                    }

                    // Automatic Desired-State Reconciliation (respecting Free/VIP/BillingCronService cutoff state; executed after DB commit)
                    if ($rawSec = ($secretRawMap[$lowerU] ?? null)) {
                        $secDisabled = ($rawSec['disabled'] ?? '') === 'true' || ($rawSec['disabled'] ?? '') === 'yes' || ($rawSec['disabled'] ?? '') === true;
                        $secId = $rawSec['.id'] ?? null;
                        $currSecProfile = trim((string)($rawSec['profile'] ?? ''));
                        $isFreeCat = strtolower((string)($acct['customer_category'] ?? '')) === 'free';
                        $isExp = !$isFreeCat && (strcasecmp($acct['billing_status'] ?? '', 'Expired') === 0);
                        $isSusp = ($acct['customer_status'] === 'suspended');

                        $acctTid = (int)($acct['tenant_id'] ?: $rTenantId);
                        $policyCacheKey = "{$acctTid}:{$rId}";
                        if (!isset($tenantPolicyCache[$policyCacheKey])) {
                            $tenantPolicyCache[$policyCacheKey] = self::resolveCutoffPolicy($acctTid, null, $rId > 0 ? (int)$rId : null);
                        }
                        $acctPolicy = $tenantPolicyCache[$policyCacheKey];

                        if (($isExp || $isSusp) && $secId) {
                            if ($acctPolicy['hasPool'] && !empty($acctPolicy['suspendedProfile'])) {
                                $poolName = $acctPolicy['suspendedProfile'];
                                if ($secDisabled || strcasecmp($currSecProfile, $poolName) !== 0) {
                                    $pendingRouterOps[] = ['/ppp/secret/set', ['=.id=' . $secId, '=disabled=no', '=profile=' . $poolName]];
                                    if (isset($activeMap[$lowerU]['.id'])) {
                                        $pendingRouterOps[] = ['/ppp/active/remove', ['=.id=' . $activeMap[$lowerU]['.id']]];
                                    }
                                }
                            } elseif (!$secDisabled) {
                                $pendingRouterOps[] = ['/ppp/secret/set', ['=.id=' . $secId, '=disabled=yes']];
                                if (isset($activeMap[$lowerU]['.id'])) {
                                    $pendingRouterOps[] = ['/ppp/active/remove', ['=.id=' . $activeMap[$lowerU]['.id']]];
                                }
                            }
                        } elseif (!$isExp && !$isSusp && $secId) {
                            $inSuspPool = ($acctPolicy['hasPool'] && !empty($acctPolicy['suspendedProfile']) && strcasecmp($currSecProfile, $acctPolicy['suspendedProfile']) === 0);
                            if ($secDisabled || $inSuspPool) {
                                $setParams = ['=.id=' . $secId, '=disabled=no'];
                                if (!empty($acct['profile_name']) && strtolower($acct['profile_name']) !== 'default') {
                                    $setParams[] = '=profile=' . $acct['profile_name'];
                                }
                                $pendingRouterOps[] = ['/ppp/secret/set', $setParams];
                                if ($inSuspPool && isset($activeMap[$lowerU]['.id'])) {
                                    $pendingRouterOps[] = ['/ppp/active/remove', ['=.id=' . $activeMap[$lowerU]['.id']]];
                                }
                            }
                        }
                    }
                }

                if (!empty($bulkOfflineNoReasonIds)) {
                    foreach (array_chunk($bulkOfflineNoReasonIds, 500) as $offChunk) {
                        $ph = implode(',', array_fill(0, count($offChunk), '?'));
                        $stmtBulkOff = $db->prepare("UPDATE customer_network_accounts SET is_online = 0, uptime_seconds = 0, last_offline_at = ? WHERE network_account_id IN ({$ph})");
                        $stmtBulkOff->execute(array_merge([$now], $offChunk));
                    }
                    unset($bulkOfflineNoReasonIds);
                }

                $db->commit();

                // Execute queued MikroTik API state reconciliations strictly outside DB transaction
                foreach ($pendingRouterOps as [$cmd, $cmdArgs]) {
                    try {
                        $api->comm($cmd, $cmdArgs);
                    } catch (\Throwable $ignored) {}
                }

                MonthlyTrafficService::recordSamples($db, $monthlyPollSamples);
                MonthlyTrafficService::resetLastSeenForDisconnected($db, $monthlyPollDisconnects);

                if ($totalOnlineUpdated > 0 || $totalOfflineUpdated > 0) {
                    try {
                        require_once __DIR__ . '/RedisClient.php';
                        RedisClient::invalidateTenantScope($rTenantId, ['dash', 'network']);
                    } catch (\Throwable $ignored) {}
                }

                // Flush session connect/disconnect transitions to Redis + VictoriaLogs
                foreach ($logEventsByTenant as $tId => $events) {
                    $pol = PppoeLogStore::getTenantPolicy($db, (int)$tId);
                    PppoeLogStore::appendEvents($events, (int)$tId, $pol['mode'], $pol['max_live_logs']);
                }

                // Update router sync status
                try {
                    $upDev = $db->prepare("UPDATE network_devices SET status = 'active', last_sync_at = NOW() WHERE network_device_id = :did");
                    $upDev->execute(['did' => $rId]);
                } catch (\Throwable $t) {}

                // During 30m reconcile, cache router vs software PPPoE user counts for instant display on Monitoring page
                $rTenantId = (int)($router['tenant_id'] ?? $tenantId ?? 0);
                if ($mode === 'reconcile' && is_array($secretRawMap) && $rTenantId > 0) {
                    try {
                        $stKnown = $db->prepare("SELECT LOWER(username) FROM customer_network_accounts WHERE tenant_id = :tid AND protocol = 'pppoe'");
                        $stKnown->execute(['tid' => $rTenantId]);
                        $knownList = $stKnown->fetchAll(PDO::FETCH_COLUMN) ?: [];
                        $knownSet = array_flip($knownList);
                        $routerTotal = count($secretRawMap);
                        $inSoftware = 0;
                        foreach ($secretRawMap as $unameLower => $_sec) {
                            if (isset($knownSet[$unameLower])) {
                                $inSoftware++;
                            }
                        }
                        self::saveRouterUserAudit($db, $rTenantId, $rId, $routerTotal, $inSoftware, max(0, $routerTotal - $inSoftware));
                    } catch (\Throwable $audEx) {}
                }

                // Reconcile PON ports where PPPoE just came online while OLT cache still says offline
                if ($totalOnlineUpdated > 0) {
                    try {
                        require_once __DIR__ . '/OltSyncService.php';
                        OltSyncService::reconcileOnlineMismatchOnus($db, (int)($router['tenant_id'] ?? 0), 3);
                    } catch (\Throwable $oltEx) {}
                }

                unset($activeList, $ifaces, $secrets, $activeMap, $trafficMap, $secretMap, $secretRawMap, $accts, $logEventsByTenant);

            } catch (\Throwable $e) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                $errors[] = "Error on {$router['device_name']}: " . $e->getMessage();
            } finally {
                try {
                    $api->disconnect();
                } catch (\Throwable $e) {}
            }
        }

        return [
            'success' => true,
            'totalActive' => $totalActive,
            'totalOnlineUpdated' => $totalOnlineUpdated,
            'totalOfflineUpdated' => $totalOfflineUpdated,
            'connectedLogsRecorded' => $totalConnectedLogs,
            'disconnectedLogsRecorded' => $totalDisconnectedLogs,
            'errors' => $errors,
        ];
    }

    public static function ensureRouterUserAuditTable(PDO $db): void {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;
        try {
            $db->exec("CREATE TABLE IF NOT EXISTS `router_user_audits` (
                `network_device_id` bigint(20) unsigned NOT NULL,
                `tenant_id` bigint(20) unsigned NOT NULL,
                `router_total_users` int(10) unsigned NOT NULL DEFAULT 0,
                `software_users` int(10) unsigned NOT NULL DEFAULT 0,
                `missing_users_count` int(10) unsigned NOT NULL DEFAULT 0,
                `audited_at` datetime NOT NULL DEFAULT current_timestamp(),
                PRIMARY KEY (`network_device_id`),
                KEY `idx_rua_tenant` (`tenant_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (\Throwable $e) {}
    }

    public static function saveRouterUserAudit(
        PDO $db,
        int $tenantId,
        int $deviceId,
        int $routerTotal,
        int $inSoftware,
        int $missingCount
    ): void {
        self::ensureRouterUserAuditTable($db);
        try {
            $db->prepare("INSERT INTO router_user_audits
                (network_device_id, tenant_id, router_total_users, software_users, missing_users_count, audited_at)
                VALUES (:did, :tid, :rtot, :sw, :miss, NOW())
                ON DUPLICATE KEY UPDATE
                    tenant_id = VALUES(tenant_id),
                    router_total_users = VALUES(router_total_users),
                    software_users = VALUES(software_users),
                    missing_users_count = VALUES(missing_users_count),
                    audited_at = NOW()")
               ->execute([
                   'did' => $deviceId,
                   'tid' => $tenantId,
                   'rtot' => $routerTotal,
                   'sw' => $inSoftware,
                   'miss' => $missingCount,
               ]);
        } catch (\Throwable $e) {}
    }

    public static function ensurePendingPppoeRenamesTable(PDO $db): void {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;
        try {
            $db->exec("CREATE TABLE IF NOT EXISTS `pending_pppoe_renames` (
                `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
                `tenant_id` bigint(20) unsigned NOT NULL,
                `customer_id` bigint(20) unsigned NOT NULL,
                `network_device_id` bigint(20) unsigned NOT NULL DEFAULT 0,
                `old_username` varchar(100) NOT NULL,
                `new_username` varchar(100) NOT NULL,
                `last_error` varchar(255) DEFAULT NULL,
                `attempts` int(10) unsigned NOT NULL DEFAULT 0,
                `created_at` datetime NOT NULL DEFAULT current_timestamp(),
                `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (`id`),
                UNIQUE KEY `uq_ppr_cust` (`customer_id`),
                KEY `idx_ppr_tenant_dev` (`tenant_id`, `network_device_id`),
                KEY `idx_ppr_tenant_old` (`tenant_id`, `old_username`),
                KEY `idx_ppr_tenant_new` (`tenant_id`, `new_username`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (\Throwable $e) {
            error_log('ensurePendingPppoeRenamesTable error: ' . $e->getMessage());
        }
    }

    public static function queuePendingPppoeRename(
        PDO $db,
        int $tenantId,
        int $customerId,
        int $deviceId,
        string $oldUsername,
        string $newUsername,
        string $errorMsg = 'Router offline'
    ): void {
        self::ensurePendingPppoeRenamesTable($db);
        try {
            $existingStmt = $db->prepare("SELECT id, old_username FROM pending_pppoe_renames WHERE customer_id = :cid LIMIT 1");
            $existingStmt->execute(['cid' => $customerId]);
            $existing = $existingStmt->fetch(PDO::FETCH_ASSOC);

            if ($existing) {
                $originalOld = trim((string)$existing['old_username']);
                // If user reverted back to the username that is still on the router, cancel the pending rename
                if ($originalOld === $newUsername) {
                    $db->prepare("DELETE FROM pending_pppoe_renames WHERE customer_id = :cid")
                       ->execute(['cid' => $customerId]);
                    return;
                }
                $db->prepare("UPDATE pending_pppoe_renames
                    SET network_device_id = :did,
                        new_username = :newu,
                        last_error = :err,
                        updated_at = NOW()
                    WHERE customer_id = :cid")
                   ->execute([
                       'did' => $deviceId,
                       'newu' => $newUsername,
                       'err' => substr($errorMsg, 0, 255),
                       'cid' => $customerId,
                   ]);
                return;
            }

            $db->prepare("INSERT INTO pending_pppoe_renames
                (tenant_id, customer_id, network_device_id, old_username, new_username, last_error, attempts)
                VALUES (:tid, :cid, :did, :oldu, :newu, :err, 0)")
               ->execute([
                   'tid' => $tenantId,
                   'cid' => $customerId,
                   'did' => $deviceId,
                   'oldu' => $oldUsername,
                   'newu' => $newUsername,
                   'err' => substr($errorMsg, 0, 255),
               ]);
        } catch (\Throwable $e) {
            error_log("queuePendingPppoeRename error (#{$customerId}): " . $e->getMessage());
        }
    }

    public static function clearPendingPppoeRename(PDO $db, int $customerId): void {
        self::ensurePendingPppoeRenamesTable($db);
        try {
            $db->prepare("DELETE FROM pending_pppoe_renames WHERE customer_id = :cid")
               ->execute(['cid' => $customerId]);
        } catch (\Throwable $e) {}
    }

    /**
     * Rename a PPPoE secret on an active MikroTik API connection and disconnect old active session.
     */
    public static function applyRouterPppoeRename(object $api, string $oldUsername, string $newUsername, string $syncPassword = ''): array {
        try {
            $oldSecrets = $api->comm('/ppp/secret/print', ['?name' => $oldUsername]);
            $newSecrets = (strcasecmp($oldUsername, $newUsername) === 0)
                ? $oldSecrets
                : $api->comm('/ppp/secret/print', ['?name' => $newUsername]);

            if (!empty($oldSecrets[0]['.id'])) {
                $oldId = $oldSecrets[0]['.id'];
                if (!empty($newSecrets[0]['.id']) && $newSecrets[0]['.id'] !== $oldId) {
                    return [
                        'success' => false,
                        'status' => 'conflict',
                        'message' => "PPPoE secret '{$newUsername}' already exists on the router.",
                    ];
                }

                $setArgs = [
                    '.id' => $oldId,
                    'name' => $newUsername,
                ];
                if ($syncPassword !== '') {
                    $setArgs['password'] = $syncPassword;
                }
                $api->comm('/ppp/secret/set', $setArgs);

                $actives = $api->comm('/ppp/active/print', ['?name' => $oldUsername]);
                if (is_array($actives)) {
                    foreach ($actives as $act) {
                        if (!empty($act['.id'])) {
                            $api->comm('/ppp/active/remove', ['.id' => $act['.id']]);
                        }
                    }
                }

                return [
                    'success' => true,
                    'status' => 'renamed',
                    'message' => 'PPPoE username renamed on router',
                ];
            }

            if (!empty($newSecrets[0]['.id'])) {
                return [
                    'success' => true,
                    'status' => 'already_renamed',
                    'message' => 'PPPoE username already synced on router',
                ];
            }

            return [
                'success' => false,
                'status' => 'not_found',
                'message' => "PPPoE secret '{$oldUsername}' not found on router",
            ];
        } catch (\Throwable $e) {
            return [
                'success' => false,
                'status' => 'error',
                'message' => $e->getMessage(),
            ];
        }
    }

    /**
     * Immediately attempt to rename PPPoE secret on router; queue for cron if router is offline.
     */
    public static function renameCustomerPppoeUsername(
        PDO $db,
        int $customerId,
        int $tenantId,
        int $deviceId,
        string $oldUsername,
        string $newUsername
    ): array {
        self::ensurePendingPppoeRenamesTable($db);

        // Preserve original router username if a previous offline rename is still pending
        $effectiveOld = $oldUsername;
        try {
            $stOld = $db->prepare("SELECT old_username FROM pending_pppoe_renames WHERE customer_id = :cid LIMIT 1");
            $stOld->execute(['cid' => $customerId]);
            $pendingOld = $stOld->fetchColumn();
            if (is_string($pendingOld) && trim($pendingOld) !== '') {
                $effectiveOld = trim($pendingOld);
            }
        } catch (\Throwable $ignored) {}

        if ($effectiveOld === $newUsername) {
            self::clearPendingPppoeRename($db, $customerId);
            return ['synced' => true, 'queued' => false, 'message' => 'PPPoE username matches router secret'];
        }

        $router = self::getRouter($db, $customerId, $tenantId);
        if (!$router) {
            if ($deviceId > 0 && $effectiveOld !== '') {
                self::queuePendingPppoeRename($db, $tenantId, $customerId, $deviceId, $effectiveOld, $newUsername, 'Router unavailable - queued for cron sync');
                return ['synced' => false, 'queued' => true, 'message' => 'Router unavailable. Username rename queued for automatic cron sync.'];
            }
            return ['synced' => false, 'queued' => false, 'message' => 'No router assigned'];
        }

        $effectiveDeviceId = (int)($router['network_device_id'] ?? $deviceId);
        $api = null;
        try {
            $api = self::connect($router, 3);
        } catch (\Throwable $e) {
            $api = null;
        }

        if (!$api) {
            if ($effectiveOld !== '') {
                self::queuePendingPppoeRename($db, $tenantId, $customerId, $effectiveDeviceId, $effectiveOld, $newUsername, 'Router offline - queued for cron sync');
            }
            return ['synced' => false, 'queued' => true, 'message' => 'Router is offline. Username rename queued for automatic cron sync.'];
        }

        try {
            $res = ($effectiveOld !== '')
                ? self::applyRouterPppoeRename($api, $effectiveOld, $newUsername)
                : ['success' => false, 'status' => 'not_found', 'message' => 'No previous username'];

            if ($res['status'] === 'not_found') {
                $prov = self::provisionCustomerSecret($db, $customerId, $tenantId);
                if (!empty($prov['success'])) {
                    self::clearPendingPppoeRename($db, $customerId);
                    return ['synced' => true, 'queued' => false, 'message' => 'PPPoE secret provisioned with new username'];
                }
            }

            if (!empty($res['success'])) {
                self::clearPendingPppoeRename($db, $customerId);
                return ['synced' => true, 'queued' => false, 'message' => $res['message']];
            }

            if ($effectiveOld !== '') {
                self::queuePendingPppoeRename($db, $tenantId, $customerId, $effectiveDeviceId, $effectiveOld, $newUsername, $res['message'] ?? 'Router rename failed');
            }
            return ['synced' => false, 'queued' => true, 'message' => $res['message'] ?? 'Queued for cron sync'];
        } finally {
            try {
                $api->disconnect();
            } catch (\Throwable $ignored) {}
        }
    }

    /**
     * Process all pending PPPoE username renames for a router that just came online (called by cron).
     */
    public static function processPendingPppoeRenamesForRouter(PDO $db, object $api, int $routerId): int {
        if ($routerId <= 0) {
            return 0;
        }
        self::ensurePendingPppoeRenamesTable($db);
        $processed = 0;

        try {
            $stmt = $db->prepare("SELECT p.id, p.tenant_id, p.customer_id, p.old_username, p.new_username,
                    na.username AS current_db_username,
                    na.password AS current_db_password
                FROM pending_pppoe_renames p
                LEFT JOIN customer_network_accounts na ON na.customer_id = p.customer_id
                WHERE p.network_device_id = :did AND p.attempts < 100
                ORDER BY p.updated_at ASC");
            $stmt->execute(['did' => $routerId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
            if (empty($rows)) {
                return 0;
            }

            foreach ($rows as $row) {
                $pid = (int)$row['id'];
                $cid = (int)$row['customer_id'];
                $tid = (int)$row['tenant_id'];
                $oldU = trim((string)$row['old_username']);
                $targetU = trim((string)($row['current_db_username'] ?: $row['new_username']));
                $targetPwd = trim((string)($row['current_db_password'] ?? ''));

                if ($targetU === '' || $oldU === '' || $oldU === $targetU) {
                    $db->prepare("DELETE FROM pending_pppoe_renames WHERE id = :id")->execute(['id' => $pid]);
                    continue;
                }

                $res = self::applyRouterPppoeRename($api, $oldU, $targetU, $targetPwd);
                if ($res['status'] === 'not_found') {
                    $prov = self::provisionCustomerSecret($db, $cid, $tid);
                    if (!empty($prov['success'])) {
                        $res['success'] = true;
                    }
                }

                if (!empty($res['success'])) {
                    $db->prepare("DELETE FROM pending_pppoe_renames WHERE id = :id")->execute(['id' => $pid]);
                    $processed++;
                } else {
                    $db->prepare("UPDATE pending_pppoe_renames SET attempts = attempts + 1, last_error = :err, updated_at = NOW() WHERE id = :id")
                       ->execute([
                           'err' => substr((string)($res['message'] ?? 'Sync failed'), 0, 255),
                           'id' => $pid,
                       ]);
                }
            }
        } catch (\Throwable $e) {
            error_log("processPendingPppoeRenamesForRouter error (router #{$routerId}): " . $e->getMessage());
        }

        return $processed;
    }
}
