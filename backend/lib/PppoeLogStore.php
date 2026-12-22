<?php
/**
 * Mugdho ISP SaaS - Unified PPPoE Log Store (Redis + VictoriaLogs Only)
 * Zero MySQL storage for PPPoE logs: routes live events to Redis and long-term history to VictoriaLogs.
 */

require_once __DIR__ . '/RedisClient.php';
require_once __DIR__ . '/VictoriaLogsClient.php';

class PppoeLogStore {
    private static array $policyCache = [];

    /**
     * Resolve per-tenant sync & storage policy from tenants table.
     */
    public static function getTenantPolicy(PDO $db, ?int $tenantId): array {
        $key = $tenantId ?? 0;
        if (isset(self::$policyCache[$key])) {
            return self::$policyCache[$key];
        }

        $policy = [
            'mode' => 'short_term_redis',
            'retention_days' => 365,
            'max_live_logs' => 1000,
            'sync_mode' => 'polling_5m',
        ];

        if ($tenantId !== null && $tenantId > 0) {
            try {
                $stmt = $db->prepare("SELECT log_storage_mode, log_retention_days, max_live_logs, pppoe_sync_mode FROM tenants WHERE tenant_id = :tid LIMIT 1");
                $stmt->execute(['tid' => $tenantId]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($row) {
                    $policy['mode'] = $row['log_storage_mode'] ?: 'short_term_redis';
                    $policy['retention_days'] = max(1, (int)($row['log_retention_days'] ?: 365));
                    $policy['max_live_logs'] = max(100, (int)($row['max_live_logs'] ?: 1000));
                    $policy['sync_mode'] = $row['pppoe_sync_mode'] ?: 'polling_5m';
                }
            } catch (\Throwable $ignored) {}
        }

        self::$policyCache[$key] = $policy;
        return $policy;
    }

    /**
     * Append normalized PPPoE events to Redis (hot buffer) and VictoriaLogs (persistent archive).
     */
    public static function appendEvents(array $records, int $tenantId, string $storageMode = 'short_term_redis', int $maxLiveLogs = 1000): array {
        if (empty($records) || $storageMode === 'disabled') {
            return ['redis' => 0, 'victoria' => 0];
        }

        $normalized = [];
        $jsonList = [];
        foreach ($records as $r) {
            $evType = strtolower((string)($r['event_type'] ?? 'info'));
            $action = $r['action'] ?? ($evType === 'connected' ? 'login' : ($evType === 'disconnected' ? 'logout' : ($evType === 'auth_failed' ? 'failed' : 'info')));
            $loggedAt = $r['logged_at'] ?? $r['time'] ?? date('Y-m-d H:i:s');
            $uname = trim((string)($r['username'] ?? ''));

            $item = [
                'id' => (string)($r['id'] ?? uniqid('pppoe_', true)),
                'tenant_id' => $tenantId,
                'router_id' => (string)($r['router_id'] ?? '0'),
                'router_name' => $r['router_name'] ?? null,
                'username' => $uname,
                'event_type' => $evType,
                'action' => $action,
                'assigned_ip' => $r['assigned_ip'] ?? ($r['ip'] ?? null),
                'caller_mac' => $r['caller_mac'] ?? ($r['mac'] ?? null),
                'interface_name' => $r['interface_name'] ?? ($uname !== '' ? "pppoe-{$uname}" : null),
                'session_time_seconds' => isset($r['session_time_seconds']) ? (int)$r['session_time_seconds'] : null,
                'bytes_uploaded' => isset($r['bytes_uploaded']) ? (int)$r['bytes_uploaded'] : null,
                'bytes_downloaded' => isset($r['bytes_downloaded']) ? (int)$r['bytes_downloaded'] : null,
                'disconnect_reason' => $r['disconnect_reason'] ?? null,
                'raw_message' => substr((string)($r['raw_message'] ?? ($r['message'] ?? '')), 0, 500),
                'message' => substr((string)($r['message'] ?? ($r['raw_message'] ?? '')), 0, 500),
                'logged_at' => $loggedAt,
                'time' => $loggedAt,
            ];

            $normalized[] = $item;
            $encoded = json_encode($item, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            if (is_string($encoded)) {
                $jsonList[] = $encoded;
            }
        }

        $redisCount = 0;
        $victoriaCount = 0;

        // 1. Hot In-Memory Buffer -> Redis
        if (!empty($jsonList)) {
            try {
                $redis = RedisClient::getInstance();
                if ($redis && $redis->isConnected()) {
                    $key = "logs:tenant:{$tenantId}";
                    $res = $redis->lpush($key, ...$jsonList);
                    if ($res !== false) {
                        $redis->ltrim($key, 0, max(0, $maxLiveLogs - 1));
                        $redis->expire($key, 86400);
                        $redisCount = count($jsonList);
                    }
                }
            } catch (\Throwable $ignored) {}
        }

        // 2. Persistent Compressed Archive -> VictoriaLogs
        if (!empty($normalized)) {
            try {
                $victoria = VictoriaLogsClient::getInstance();
                if ($victoria && $victoria->insertJsonLines($normalized)) {
                    $victoriaCount = count($normalized);
                }
            } catch (\Throwable $ignored) {}
        }

        return ['redis' => $redisCount, 'victoria' => $victoriaCount];
    }

    /**
     * Read recent live logs from Redis for a tenant.
     */
    public static function readRedisTenantLogs(?int $tenantId, int $limit = 1000): array {
        if ($tenantId === null || $tenantId <= 0) {
            return [];
        }
        try {
            $redis = RedisClient::getInstance();
            if (!$redis || !$redis->isConnected()) {
                return [];
            }
            $rawList = $redis->lrange("logs:tenant:{$tenantId}", 0, max(0, $limit - 1));
            $items = [];
            foreach ($rawList as $str) {
                $decoded = json_decode($str, true);
                if (is_array($decoded)) {
                    $items[] = $decoded;
                }
            }
            return $items;
        } catch (\Throwable $ignored) {
            return [];
        }
    }

    /**
     * Read tenant logs from VictoriaLogs honoring per-ISP retention window.
     */
    public static function readVictoriaTenantLogs(?int $tenantId, int $retentionDays = 365, int $limit = 2000, ?string $username = null, ?string $eventType = null, ?string $search = null, ?string $dateFrom = null, ?string $dateTo = null): array {
        try {
            $victoria = VictoriaLogsClient::getInstance();
            $filters = [];
            if ($tenantId !== null && $tenantId > 0) {
                $filters[] = 'tenant_id:="' . VictoriaLogsClient::escapeQuote((string)$tenantId) . '"';
            } else {
                $filters[] = 'tenant_id:*';
            }
            if ($username !== null && $username !== '') {
                $filters[] = 'username:="' . VictoriaLogsClient::escapeQuote($username) . '"';
            }
            if ($eventType !== null && $eventType !== '' && $eventType !== 'all') {
                $filters[] = 'event_type:="' . VictoriaLogsClient::escapeQuote(strtolower($eventType)) . '"';
            }
            if ($search !== null && $search !== '') {
                $filters[] = '"' . VictoriaLogsClient::escapeQuote($search) . '"';
            }

            $retentionCutoff = strtotime("-" . max(1, $retentionDays) . " days");
            $fromTs = !empty($dateFrom) ? strtotime($dateFrom . ' 00:00:00') : false;
            $startTs = ($fromTs !== false) ? max($retentionCutoff, $fromTs) : $retentionCutoff;
            $startIso = date('c', $startTs);
            $endIso = !empty($dateTo) ? date('c', strtotime($dateTo . ' 23:59:59') ?: time()) : null;

            return $victoria->queryLogs(implode(' AND ', $filters), $limit, $startIso, $endIso);
        } catch (\Throwable $ignored) {
            return [];
        }
    }

    /**
     * Query customer-specific PPPoE logs/sessions across VictoriaLogs and Redis (deduplicated, newest-first).
     *
     * @param int|null $routerId Optional network_device_id to isolate events to the customer's assigned router
     * @param bool $matchMacFallback When false and $username is provided, matches only username (prevents shared/cloned MACs from mixing other users' sessions)
     */
    public static function queryCustomerEvents(PDO $db, int $tenantId, string $username, string $callerMac = '', int $limit = 10000, array $eventTypes = [], ?int $routerId = null, bool $matchMacFallback = true): array {
        $policy = self::getTenantPolicy($db, $tenantId);
        if ($policy['mode'] === 'disabled') {
            return [];
        }

        $retentionDays = $policy['retention_days'];
        $startIso = date('c', strtotime("-{$retentionDays} days"));
        $uname = trim($username);
        $mac = trim($callerMac);
        $useMacFilter = ($mac !== '') && ($uname === '' || $matchMacFallback);

        if ($uname === '' && !$useMacFilter) {
            return [];
        }

        $identityParts = [];
        if ($uname !== '') {
            $identityParts[] = 'username:="' . VictoriaLogsClient::escapeQuote($uname) . '"';
        }
        if ($useMacFilter) {
            $identityParts[] = 'caller_mac:="' . VictoriaLogsClient::escapeQuote($mac) . '"';
        }

        $filters = [
            'tenant_id:="' . VictoriaLogsClient::escapeQuote((string)$tenantId) . '"',
        ];
        if ($routerId !== null && $routerId > 0) {
            $filters[] = 'router_id:="' . VictoriaLogsClient::escapeQuote((string)$routerId) . '"';
        }
        $filters[] = count($identityParts) > 1 ? '(' . implode(' OR ', $identityParts) . ')' : $identityParts[0];

        if (!empty($eventTypes)) {
            $evFilters = array_map(
                fn($ev) => 'event_type:="' . VictoriaLogsClient::escapeQuote(strtolower((string)$ev)) . '"',
                $eventTypes
            );
            $filters[] = count($evFilters) > 1 ? '(' . implode(' OR ', $evFilters) . ')' : $evFilters[0];
        }

        $victoriaRows = [];
        try {
            $victoria = VictoriaLogsClient::getInstance();
            $victoriaRows = $victoria->queryLogs(implode(' AND ', $filters), $limit, $startIso);
        } catch (\Throwable $ignored) {}

        // Merge recent Redis entries (captures current sub-second stream not yet queried/indexed)
        $redisRows = self::readRedisTenantLogs($tenantId, $policy['max_live_logs']);
        $matchedRedis = [];
        $lowerU = strtolower($uname);
        $normMac = strtoupper(str_replace(['-', '.', ' '], ':', $mac));
        $allowedEvents = array_map('strtolower', $eventTypes);

        foreach ($redisRows as $r) {
            if ($routerId !== null && $routerId > 0) {
                $rRouterId = (int)($r['router_id'] ?? 0);
                if ($rRouterId > 0 && $rRouterId !== $routerId) {
                    continue;
                }
            }
            $rUser = strtolower(trim((string)($r['username'] ?? '')));
            $rMac = strtoupper(str_replace(['-', '.', ' '], ':', trim((string)($r['caller_mac'] ?? ''))));
            $rEv = strtolower(trim((string)($r['event_type'] ?? '')));

            if (!empty($allowedEvents) && !in_array($rEv, $allowedEvents, true)) {
                continue;
            }
            $matchesUser = ($lowerU !== '' && $rUser === $lowerU);
            $matchesMac = ($useMacFilter && $normMac !== '' && $rMac === $normMac);
            if ($matchesUser || $matchesMac) {
                $matchedRedis[] = $r;
            }
        }

        return self::mergeAndDedupe($matchedRedis, $victoriaRows, $limit);
    }

    /**
     * Merge Redis + VictoriaLogs arrays newest-first without duplicates.
     */
    public static function mergeAndDedupe(array $primary, array $secondary, int $limit = 10000): array {
        $seenIds = [];
        $seenSig = [];
        $merged = [];

        foreach (array_merge($primary, $secondary) as $item) {
            $id = (string)($item['id'] ?? '');
            $loggedAt = (string)($item['logged_at'] ?? ($item['time'] ?? ''));
            $uname = strtolower(trim((string)($item['username'] ?? '')));
            $ev = strtolower(trim((string)($item['event_type'] ?? '')));
            $sig = "{$uname}|{$ev}|{$loggedAt}|" . (string)($item['raw_message'] ?? '');

            if ($id !== '' && isset($seenIds[$id])) {
                continue;
            }
            if (isset($seenSig[$sig])) {
                continue;
            }

            if ($id !== '') {
                $seenIds[$id] = true;
            }
            $seenSig[$sig] = true;
            $item['logged_at'] = $loggedAt;
            $item['time'] = $item['time'] ?? $loggedAt;
            $merged[] = $item;
        }

        usort($merged, static function ($a, $b): int {
            $ta = strtotime((string)($a['logged_at'] ?? '')) ?: 0;
            $tb = strtotime((string)($b['logged_at'] ?? '')) ?: 0;
            return $tb <=> $ta;
        });

        return count($merged) > $limit ? array_slice($merged, 0, $limit) : $merged;
    }
}
