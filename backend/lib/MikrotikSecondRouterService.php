<?php
/**
 * Mugdho ISP SaaS - MikroTik 2nd Router (Double-NAT / TTL) Auto-Setup & Detection Service
 *
 * Automatically manages RouterOS v6/v7 firewall rules for detecting secondary routers:
 * - Mangle rules (/ip/firewall/mangle) detecting TTL=62 (Linux/Mobile) and TTL=126 (Windows)
 *   on PPPoE client traffic and adding source IPs to SECOND_ROUTER_LIST.
 * - Optional Filter drop rule (/ip/firewall/filter) blocking traffic from SECOND_ROUTER_LIST.
 * - Live scanning of selected routers to match SECOND_ROUTER_LIST entries with ISP customers.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/MikrotikSyncService.php';
require_once __DIR__ . '/HierarchySecurityService.php';

class MikrotikSecondRouterService {
    public const DEFAULT_LIST_NAME = 'SECOND_ROUTER_LIST';
    public const DEFAULT_TIMEOUT = '00:10:00';
    public const COMMENT_PREFIX = 'Mugdho 2nd Router';
    public const MANGLE_COMMENT_62 = 'Mugdho 2nd Router - Detect TTL 62';
    public const MANGLE_COMMENT_126 = 'Mugdho 2nd Router - Detect TTL 126';
    public const FILTER_DROP_COMMENT = 'Mugdho 2nd Router - Drop';

    public static function sanitizeListName(?string $raw): string {
        $clean = preg_replace('/[^A-Za-z0-9_-]/', '', trim((string)$raw));
        if ($clean === '' || $clean === null) {
            return self::DEFAULT_LIST_NAME;
        }
        return substr($clean, 0, 64);
    }

    /**
     * Fetch MikroTik routers belonging to a tenant (optionally scoped to assigned server).
     */
    public static function getTenantRouters(PDO $db, int $tenantId, ?int $assignedServerId = null): array {
        $sql = "SELECT nd.network_device_id, nd.tenant_id, nd.device_code, nd.device_name,
                       nd.device_type, nd.vendor, nd.status, nd.connection_mode,
                       nd.management_ip, nd.vpn_ip, nd.management_port, nd.api_type,
                       nd.web_port, nd.api_username, nd.api_password,
                       (SELECT COUNT(*) FROM customer_network_accounts na
                        WHERE na.network_device_id = nd.network_device_id AND na.tenant_id = nd.tenant_id) AS total_accounts,
                       (SELECT COUNT(*) FROM customer_network_accounts na
                        WHERE na.network_device_id = nd.network_device_id AND na.tenant_id = nd.tenant_id AND na.is_online = 1) AS online_accounts
                FROM network_devices nd
                WHERE nd.tenant_id = :tid
                  AND (nd.device_type = 'router' OR LOWER(COALESCE(nd.vendor, '')) = 'mikrotik')
                  AND nd.status != 'decommissioned'";
        $params = ['tid' => $tenantId];
        if ($assignedServerId !== null && $assignedServerId > 0) {
            $sql .= " AND nd.network_device_id = :asid";
            $params['asid'] = $assignedServerId;
        }
        $sql .= " ORDER BY nd.device_name ASC, nd.network_device_id ASC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        return array_map(static function (array $r): array {
            return [
                'networkDeviceId' => (string)$r['network_device_id'],
                'deviceCode' => (string)($r['device_code'] ?? ''),
                'deviceName' => (string)($r['device_name'] ?? ''),
                'status' => (string)($r['status'] ?? 'active'),
                'connectionMode' => (string)($r['connection_mode'] ?? 'direct'),
                'managementIp' => (string)($r['management_ip'] ?? ''),
                'hasCredentials' => !empty($r['management_ip']) && !empty($r['api_username']),
                'totalAccounts' => (int)($r['total_accounts'] ?? 0),
                'onlineAccounts' => (int)($r['online_accounts'] ?? 0),
            ];
        }, $rows);
    }

    /**
     * Load raw router rows by IDs strictly within tenant (and optional assigned server).
     */
    private static function loadRoutersByIds(PDO $db, int $tenantId, array $routerIds, ?int $assignedServerId = null): array {
        $ids = array_values(array_unique(array_filter(array_map('intval', $routerIds), static fn($v) => $v > 0)));
        if (empty($ids)) {
            return [];
        }
        $placeholders = [];
        $params = ['tid' => $tenantId];
        foreach ($ids as $idx => $id) {
            $ph = ":rid{$idx}";
            $placeholders[] = $ph;
            $params["rid{$idx}"] = $id;
        }
        $sql = "SELECT network_device_id, tenant_id, device_code, device_name, device_type, vendor, status,
                       connection_mode, management_ip, vpn_ip, management_port, api_type, web_port,
                       api_username, api_password
                FROM network_devices
                WHERE tenant_id = :tid
                  AND network_device_id IN (" . implode(',', $placeholders) . ")
                  AND (device_type = 'router' OR LOWER(COALESCE(vendor, '')) = 'mikrotik')";
        if ($assignedServerId !== null && $assignedServerId > 0) {
            $sql .= " AND network_device_id = :asid";
            $params['asid'] = $assignedServerId;
        }
        $sql .= " ORDER BY device_name ASC, network_device_id ASC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }

    /**
     * Execute RouterOS command and throw descriptive error on !trap or REST error.
     */
    private static function execCmd(object $api, string $command, array $params = []): array {
        $res = $api->comm($command, $params);
        if (!empty($api->error_str)) {
            $errText = (string)$api->error_str;
            if (is_array($res) && (isset($res['error']) || empty($res))) {
                throw new \RuntimeException($errText);
            }
        }
        if (is_array($res)) {
            if (isset($res['error']) && (is_numeric($res['error']) || !empty($res['detail']) || !empty($res['message']))) {
                $detail = trim((string)($res['detail'] ?? $res['message'] ?? 'Router command failed'));
                throw new \RuntimeException($detail !== '' ? $detail : 'Router command failed');
            }
            if (isset($res[0]) && is_array($res[0]) && isset($res[0]['error'])) {
                $detail = trim((string)($res[0]['detail'] ?? $res[0]['message'] ?? 'Router command failed'));
                throw new \RuntimeException($detail !== '' ? $detail : 'Router command failed');
            }
            if (!empty($res['!trap'][0]['message'])) {
                throw new \RuntimeException((string)$res['!trap'][0]['message']);
            }
        }
        return is_array($res) ? $res : [];
    }

    /**
     * Determine whether RouterOS supports in-interface-list=all-ppp or legacy in-interface=all-ppp.
     */
    private static function resolvePppInterfaceMatcher(object $api): array {
        try {
            $ifLists = $api->comm('/interface/list/print');
            if (is_array($ifLists)) {
                foreach ($ifLists as $row) {
                    if (!is_array($row)) continue;
                    $name = strtolower(trim((string)($row['name'] ?? '')));
                    if ($name === 'all-ppp') {
                        return ['=in-interface-list=all-ppp'];
                    }
                }
            }
        } catch (\Throwable $ignored) {}
        return ['=in-interface=all-ppp'];
    }

    private static function isTruthyFlag($val): bool {
        if (is_bool($val)) return $val;
        $s = strtolower(trim((string)$val));
        return in_array($s, ['true', 'yes', '1'], true);
    }

    /**
     * Inspect Mangle + Filter rules on an open API connection.
     */
    private static function inspectRulesOnApi(object $api, string $listName): array {
        $mangles = $api->comm('/ip/firewall/mangle/print');
        if (!is_array($mangles)) $mangles = [];
        $filters = $api->comm('/ip/firewall/filter/print');
        if (!is_array($filters)) $filters = [];

        $detectEnabled = false;
        $managedDetectCount = 0;
        $manualDetectCount = 0;

        foreach ($mangles as $m) {
            if (!is_array($m) || self::isTruthyFlag($m['dynamic'] ?? false)) continue;
            $disabled = self::isTruthyFlag($m['disabled'] ?? false);
            $comment = trim((string)($m['comment'] ?? ''));
            $action = strtolower(trim((string)($m['action'] ?? '')));
            $addrList = trim((string)($m['address-list'] ?? ''));

            $isManaged = str_starts_with($comment, self::COMMENT_PREFIX);
            $isTargetRule = $action === 'add-src-to-address-list' && $addrList === $listName;

            if ($isManaged && $isTargetRule) {
                $managedDetectCount++;
                if (!$disabled) $detectEnabled = true;
            } elseif ($isTargetRule) {
                $manualDetectCount++;
                if (!$disabled) $detectEnabled = true;
            }
        }

        $blockEnabled = false;
        $managedDropCount = 0;
        $manualDropCount = 0;

        foreach ($filters as $f) {
            if (!is_array($f) || self::isTruthyFlag($f['dynamic'] ?? false)) continue;
            $disabled = self::isTruthyFlag($f['disabled'] ?? false);
            $comment = trim((string)($f['comment'] ?? ''));
            $chain = strtolower(trim((string)($f['chain'] ?? '')));
            $action = strtolower(trim((string)($f['action'] ?? '')));
            $srcList = trim((string)($f['src-address-list'] ?? ''));

            $isManaged = $comment === self::FILTER_DROP_COMMENT;
            $isTargetDrop = $chain === 'forward' && $action === 'drop' && $srcList === $listName;

            if ($isManaged && $isTargetDrop) {
                $managedDropCount++;
                if (!$disabled) $blockEnabled = true;
            } elseif ($isTargetDrop) {
                $manualDropCount++;
                if (!$disabled) $blockEnabled = true;
            }
        }

        return [
            'detectEnabled' => $detectEnabled,
            'blockEnabled' => $blockEnabled,
            'managedDetectCount' => $managedDetectCount,
            'manualDetectCount' => $manualDetectCount,
            'managedDropCount' => $managedDropCount,
            'manualDropCount' => $manualDropCount,
            'mangles' => $mangles,
            'filters' => $filters,
        ];
    }

    /**
     * Find safe insertion position in forward filter chain (after established/fasttrack rules).
     */
    private static function findForwardInsertBeforeId(array $filters): ?string {
        $firstFilterId = null;
        $insertBeforeId = null;
        $hasFastPath = false;
        $afterFastPath = false;

        foreach ($filters as $fRow) {
            if (!is_array($fRow) || empty($fRow['.id'])) continue;
            if (self::isTruthyFlag($fRow['dynamic'] ?? false)) continue;
            $fid = (string)$fRow['.id'];
            if ($firstFilterId === null) {
                $firstFilterId = $fid;
            }
            if (self::isTruthyFlag($fRow['disabled'] ?? false)) continue;
            $chain = strtolower(trim((string)($fRow['chain'] ?? '')));
            $action = strtolower(trim((string)($fRow['action'] ?? '')));
            $connState = strtolower(trim((string)($fRow['connection-state'] ?? '')));

            if ($chain === 'forward') {
                $isFast = str_contains($connState, 'established')
                    && in_array($action, ['accept', 'fasttrack-connection'], true)
                    && empty($fRow['src-address'])
                    && empty($fRow['src-address-list']);
                if ($isFast) {
                    $hasFastPath = true;
                    $afterFastPath = true;
                    $insertBeforeId = null;
                } elseif ($afterFastPath && $insertBeforeId === null) {
                    $insertBeforeId = $fid;
                }
            }
        }

        return $hasFastPath ? $insertBeforeId : $firstFilterId;
    }

    private static function addRuleWithOptionalPlaceBefore(object $api, string $tablePath, array $params, ?string $beforeId): void {
        if ($beforeId !== null && $beforeId !== '') {
            try {
                self::execCmd($api, "{$tablePath}/add", array_merge($params, ['=place-before=' . $beforeId]));
                return;
            } catch (\Throwable $ignored) {}
        }
        self::execCmd($api, "{$tablePath}/add", $params);
    }

    /**
     * Auto-provision or remove 2nd router detection/blocking rules on selected routers.
     */
    public static function provisionRouters(
        PDO $db,
        int $tenantId,
        array $routerIds,
        bool $detectEnabled,
        bool $blockEnabled,
        string $listName = self::DEFAULT_LIST_NAME,
        string $timeout = self::DEFAULT_TIMEOUT,
        ?int $assignedServerId = null
    ): array {
        @set_time_limit(120);
        $listName = self::sanitizeListName($listName);
        $routers = self::loadRoutersByIds($db, $tenantId, $routerIds, $assignedServerId);
        if (empty($routers)) {
            return [
                'success' => false,
                'results' => [],
                'message' => 'No matching active MikroTik router selected.',
            ];
        }

        // Blocking requires detection rule to populate the list
        if ($blockEnabled && !$detectEnabled) {
            $detectEnabled = true;
        }

        $results = [];
        $succeeded = 0;
        $failed = 0;

        foreach ($routers as $router) {
            $rid = (int)$router['network_device_id'];
            $rName = (string)($router['device_name'] ?? "Router #{$rid}");
            $api = null;

            try {
                $api = MikrotikSyncService::connect($router, 4, true);
                if (!$api) {
                    throw new \RuntimeException('Router offline or unreachable');
                }

                $inspected = self::inspectRulesOnApi($api, $listName);
                $mangles = $inspected['mangles'];
                $filters = $inspected['filters'];

                // 1. Handle Mangle Rules (Detection)
                if (!$detectEnabled) {
                    foreach ($mangles as $m) {
                        if (!is_array($m) || empty($m['.id']) || self::isTruthyFlag($m['dynamic'] ?? false)) continue;
                        $comment = trim((string)($m['comment'] ?? ''));
                        $action = strtolower(trim((string)($m['action'] ?? '')));
                        $addrList = trim((string)($m['address-list'] ?? ''));
                        if (str_starts_with($comment, self::COMMENT_PREFIX)) {
                            self::execCmd($api, '/ip/firewall/mangle/remove', ['=.id=' . $m['.id']]);
                        } elseif ($action === 'add-src-to-address-list' && $addrList === $listName && !self::isTruthyFlag($m['disabled'] ?? false)) {
                            self::execCmd($api, '/ip/firewall/mangle/set', ['=.id=' . $m['.id'], '=disabled=yes']);
                        }
                    }
                } else {
                    // Clean up old Mugdho-managed mangle rules that point to a different list or are duplicated
                    $has62 = false;
                    $has126 = false;
                    foreach ($mangles as $m) {
                        if (!is_array($m) || empty($m['.id']) || self::isTruthyFlag($m['dynamic'] ?? false)) continue;
                        $comment = trim((string)($m['comment'] ?? ''));
                        $action = strtolower(trim((string)($m['action'] ?? '')));
                        $addrList = trim((string)($m['address-list'] ?? ''));
                        $ttlVal = strtolower(trim((string)($m['ttl'] ?? '')));

                        if (str_starts_with($comment, self::COMMENT_PREFIX)) {
                            if ($addrList !== $listName) {
                                self::execCmd($api, '/ip/firewall/mangle/remove', ['=.id=' . $m['.id']]);
                                continue;
                            }
                            if ($comment === self::MANGLE_COMMENT_62) {
                                if ($has62) {
                                    self::execCmd($api, '/ip/firewall/mangle/remove', ['=.id=' . $m['.id']]);
                                } else {
                                    if (self::isTruthyFlag($m['disabled'] ?? false)) {
                                        self::execCmd($api, '/ip/firewall/mangle/set', ['=.id=' . $m['.id'], '=disabled=no']);
                                    }
                                    $has62 = true;
                                }
                            } elseif ($comment === self::MANGLE_COMMENT_126) {
                                if ($has126) {
                                    self::execCmd($api, '/ip/firewall/mangle/remove', ['=.id=' . $m['.id']]);
                                } else {
                                    if (self::isTruthyFlag($m['disabled'] ?? false)) {
                                        self::execCmd($api, '/ip/firewall/mangle/set', ['=.id=' . $m['.id'], '=disabled=no']);
                                    }
                                    $has126 = true;
                                }
                            }
                        } elseif ($action === 'add-src-to-address-list' && $addrList === $listName && !self::isTruthyFlag($m['disabled'] ?? false)) {
                            // Respect existing active manual TTL rules if they specifically target 62/126
                            if (str_contains($ttlVal, '62')) $has62 = true;
                            if (str_contains($ttlVal, '126')) $has126 = true;
                        }
                    }

                    if (!$has62 || !$has126) {
                        $ifMatcher = self::resolvePppInterfaceMatcher($api);
                        $ttlSpecs = [];
                        if (!$has62) {
                            $ttlSpecs[] = ['ttl' => 'equal:62', 'comment' => self::MANGLE_COMMENT_62];
                        }
                        if (!$has126) {
                            $ttlSpecs[] = ['ttl' => 'equal:126', 'comment' => self::MANGLE_COMMENT_126];
                        }

                        foreach ($ttlSpecs as $spec) {
                            $params = array_merge([
                                '=chain=forward',
                                '=connection-state=new',
                                '=ttl=' . $spec['ttl'],
                                '=action=add-src-to-address-list',
                                '=address-list=' . $listName,
                                '=address-list-timeout=' . $timeout,
                                '=comment=' . $spec['comment'],
                            ], $ifMatcher);
                            try {
                                self::execCmd($api, '/ip/firewall/mangle/add', $params);
                            } catch (\Throwable $e) {
                                // Fallback for older ROS6 where in-interface-list may fail
                                $fallbackParams = array_map(
                                    static fn($p) => str_starts_with($p, '=in-interface-list=') ? '=in-interface=all-ppp' : $p,
                                    $params
                                );
                                self::execCmd($api, '/ip/firewall/mangle/add', $fallbackParams);
                            }
                        }
                    }
                }

                // 2. Handle Filter Rule (Drop / Block)
                if (!$detectEnabled || !$blockEnabled) {
                    foreach ($filters as $f) {
                        if (!is_array($f) || empty($f['.id']) || self::isTruthyFlag($f['dynamic'] ?? false)) continue;
                        $comment = trim((string)($f['comment'] ?? ''));
                        $chain = strtolower(trim((string)($f['chain'] ?? '')));
                        $action = strtolower(trim((string)($f['action'] ?? '')));
                        $srcList = trim((string)($f['src-address-list'] ?? ''));

                        if ($comment === self::FILTER_DROP_COMMENT) {
                            self::execCmd($api, '/ip/firewall/filter/remove', ['=.id=' . $f['.id']]);
                        } elseif ($chain === 'forward' && $action === 'drop' && $srcList === $listName && !self::isTruthyFlag($f['disabled'] ?? false)) {
                            self::execCmd($api, '/ip/firewall/filter/set', ['=.id=' . $f['.id'], '=disabled=yes']);
                        }
                    }
                } else {
                    $hasDrop = false;
                    foreach ($filters as $f) {
                        if (!is_array($f) || empty($f['.id']) || self::isTruthyFlag($f['dynamic'] ?? false)) continue;
                        $comment = trim((string)($f['comment'] ?? ''));
                        $chain = strtolower(trim((string)($f['chain'] ?? '')));
                        $action = strtolower(trim((string)($f['action'] ?? '')));
                        $srcList = trim((string)($f['src-address-list'] ?? ''));

                        if ($comment === self::FILTER_DROP_COMMENT) {
                            if ($srcList !== $listName || $hasDrop) {
                                self::execCmd($api, '/ip/firewall/filter/remove', ['=.id=' . $f['.id']]);
                            } else {
                                if (self::isTruthyFlag($f['disabled'] ?? false)) {
                                    self::execCmd($api, '/ip/firewall/filter/set', ['=.id=' . $f['.id'], '=disabled=no']);
                                }
                                $hasDrop = true;
                            }
                        } elseif ($chain === 'forward' && $action === 'drop' && $srcList === $listName) {
                            if (self::isTruthyFlag($f['disabled'] ?? false)) {
                                self::execCmd($api, '/ip/firewall/filter/set', ['=.id=' . $f['.id'], '=disabled=no']);
                            }
                            $hasDrop = true;
                        }
                    }

                    if (!$hasDrop) {
                        $insertBefore = self::findForwardInsertBeforeId($filters);
                        self::addRuleWithOptionalPlaceBefore(
                            $api,
                            '/ip/firewall/filter',
                            [
                                '=chain=forward',
                                '=src-address-list=' . $listName,
                                '=action=drop',
                                '=comment=' . self::FILTER_DROP_COMMENT,
                            ],
                            $insertBefore
                        );
                    }
                }

                $finalState = self::inspectRulesOnApi($api, $listName);
                $succeeded++;
                $results[] = [
                    'routerId' => (string)$rid,
                    'routerName' => $rName,
                    'success' => true,
                    'detectEnabled' => $finalState['detectEnabled'],
                    'blockEnabled' => $finalState['blockEnabled'],
                    'message' => $detectEnabled
                        ? ($blockEnabled ? 'Detection & blocking rules active' : 'Detection rules active (monitor only)')
                        : '2nd router rules removed/disabled',
                ];
            } catch (\Throwable $e) {
                $failed++;
                $results[] = [
                    'routerId' => (string)$rid,
                    'routerName' => $rName,
                    'success' => false,
                    'detectEnabled' => false,
                    'blockEnabled' => false,
                    'message' => $e->getMessage(),
                ];
            } finally {
                if ($api) {
                    try {
                        $api->disconnect();
                    } catch (\Throwable $ignored) {}
                }
            }
        }

        return [
            'success' => $succeeded > 0 && $failed === 0,
            'succeeded' => $succeeded,
            'failed' => $failed,
            'results' => $results,
            'message' => "Updated {$succeeded}/" . count($routers) . " router(s)" . ($failed > 0 ? " ({$failed} failed)" : '.'),
        ];
    }

    /**
     * Scan selected routers for IPs in SECOND_ROUTER_LIST and match against tenant customers.
     */
    public static function scanSelectedRouters(
        PDO $db,
        array $callerUser,
        int $tenantId,
        array $routerIds,
        string $listName = self::DEFAULT_LIST_NAME,
        ?int $assignedServerId = null
    ): array {
        @set_time_limit(120);
        $listName = self::sanitizeListName($listName);
        $routers = self::loadRoutersByIds($db, $tenantId, $routerIds, $assignedServerId);

        if (empty($routers)) {
            return [
                'listName' => $listName,
                'routersStatus' => [],
                'items' => [],
                'summary' => [
                    'selectedRouters' => 0,
                    'reachableRouters' => 0,
                    'totalDetected' => 0,
                    'matchedCustomers' => 0,
                    'blockingRouters' => 0,
                ],
            ];
        }

        $callerId = (int)($callerUser['user_id'] ?? 0);
        $scope = HierarchySecurityService::getDownwardScopeClause($callerId, $tenantId, 'c', 'u');

        $routersStatus = [];
        $rawDetections = [];
        $reachableCount = 0;
        $blockingCount = 0;

        foreach ($routers as $router) {
            $rid = (int)$router['network_device_id'];
            $rName = (string)($router['device_name'] ?? "Router #{$rid}");
            $api = null;

            try {
                $api = MikrotikSyncService::connect($router, 3, false);
                if (!$api) {
                    $routersStatus[] = [
                        'routerId' => (string)$rid,
                        'routerName' => $rName,
                        'reachable' => false,
                        'detectEnabled' => false,
                        'blockEnabled' => false,
                        'listCount' => 0,
                        'error' => 'Router offline or unreachable',
                    ];
                    continue;
                }

                $reachableCount++;
                $inspected = self::inspectRulesOnApi($api, $listName);
                if ($inspected['blockEnabled']) {
                    $blockingCount++;
                }

                $addrEntries = $api->comm('/ip/firewall/address-list/print', ['?list=' . $listName]);
                if (!is_array($addrEntries)) $addrEntries = [];

                $activePpp = $api->comm('/ppp/active/print');
                if (!is_array($activePpp)) $activePpp = [];

                $ipToActive = [];
                foreach ($activePpp as $act) {
                    if (!is_array($act)) continue;
                    $actIp = trim((string)($act['address'] ?? ''));
                    if ($actIp !== '') {
                        $ipToActive[$actIp] = [
                            'username' => trim((string)($act['name'] ?? '')),
                            'callerId' => trim((string)($act['caller-id'] ?? '')),
                            'uptime' => trim((string)($act['uptime'] ?? '')),
                        ];
                    }
                }

                $seenIps = [];
                $listCount = 0;
                foreach ($addrEntries as $entry) {
                    if (!is_array($entry)) continue;
                    if (trim((string)($entry['list'] ?? '')) !== $listName) continue;
                    if (self::isTruthyFlag($entry['disabled'] ?? false)) continue;

                    $ip = trim((string)($entry['address'] ?? ''));
                    if ($ip === '' || isset($seenIps[$ip])) continue;
                    $seenIps[$ip] = true;
                    $listCount++;

                    $activeInfo = $ipToActive[$ip] ?? null;
                    $rawDetections[] = [
                        'routerId' => $rid,
                        'routerName' => $rName,
                        'ipAddress' => $ip,
                        'timeout' => trim((string)($entry['timeout'] ?? '')),
                        'creationTime' => trim((string)($entry['creation-time'] ?? '')),
                        'dynamic' => self::isTruthyFlag($entry['dynamic'] ?? true),
                        'liveUsername' => $activeInfo['username'] ?? '',
                        'liveMac' => $activeInfo['callerId'] ?? '',
                        'liveUptime' => $activeInfo['uptime'] ?? '',
                    ];
                }

                $routersStatus[] = [
                    'routerId' => (string)$rid,
                    'routerName' => $rName,
                    'reachable' => true,
                    'detectEnabled' => $inspected['detectEnabled'],
                    'blockEnabled' => $inspected['blockEnabled'],
                    'listCount' => $listCount,
                    'error' => null,
                ];
            } catch (\Throwable $e) {
                $routersStatus[] = [
                    'routerId' => (string)$rid,
                    'routerName' => $rName,
                    'reachable' => false,
                    'detectEnabled' => false,
                    'blockEnabled' => false,
                    'listCount' => 0,
                    'error' => $e->getMessage(),
                ];
            } finally {
                if ($api) {
                    try {
                        $api->disconnect();
                    } catch (\Throwable $ignored) {}
                }
            }
        }

        // Load tenant's scoped customer network accounts for selected routers in one query
        $rPlaceholders = [];
        $sqlParams = [];
        foreach ($routers as $idx => $r) {
            $ph = ":srid{$idx}";
            $rPlaceholders[] = $ph;
            $sqlParams["srid{$idx}"] = (int)$r['network_device_id'];
        }

        $where = [
            'na.network_device_id IN (' . implode(',', $rPlaceholders) . ')',
            "c.status NOT IN ('cancelled', 'terminated')",
        ];
        if (!empty($scope['whereSql'])) {
            $where[] = $scope['whereSql'];
            $sqlParams = array_merge($sqlParams, $scope['params']);
        } else {
            $where[] = 'c.tenant_id = :tid';
            $sqlParams['tid'] = $tenantId;
        }

        $custSql = "SELECT c.customer_id, c.customer_code, c.full_name, c.phone, c.installation_address,
                           c.status AS customer_status, c.billing_status,
                           na.network_account_id, na.network_device_id, na.username, na.current_ip,
                           na.mac_address, na.device_vendor, na.is_online,
                           sa.name AS area_name,
                           ap.profile_name AS package_name
                    FROM customer_network_accounts na
                    INNER JOIN customers c ON c.customer_id = na.customer_id AND c.tenant_id = na.tenant_id
                    LEFT JOIN users u ON u.user_id = c.owner_id
                    LEFT JOIN service_areas sa ON sa.service_area_id = CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')), '') AS UNSIGNED)
                    LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.tenant_id = c.tenant_id AND cs.status = 'active'
                    LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                    WHERE " . implode(' AND ', $where);

        $cStmt = $db->prepare($custSql);
        $cStmt->execute($sqlParams);
        $acctRows = $cStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $byRouterUser = [];
        $byRouterIp = [];
        foreach ($acctRows as $ar) {
            $rIdKey = (int)$ar['network_device_id'];
            $uKey = strtolower(trim((string)($ar['username'] ?? '')));
            $ipKey = trim((string)($ar['current_ip'] ?? ''));
            if ($uKey !== '') {
                $byRouterUser["{$rIdKey}|{$uKey}"] = $ar;
            }
            if ($ipKey !== '') {
                $byRouterIp["{$rIdKey}|{$ipKey}"] = $ar;
            }
        }

        $items = [];
        $matchedCount = 0;
        $hasScopeRestriction = !empty($scope['whereSql']);

        foreach ($rawDetections as $det) {
            $rid = (int)$det['routerId'];
            $uLower = strtolower($det['liveUsername']);
            $ip = $det['ipAddress'];

            $matched = null;
            if ($uLower !== '' && isset($byRouterUser["{$rid}|{$uLower}"])) {
                $matched = $byRouterUser["{$rid}|{$uLower}"];
            } elseif (isset($byRouterIp["{$rid}|{$ip}"])) {
                $matched = $byRouterIp["{$rid}|{$ip}"];
            }

            // If caller is a reseller/sub-user with downward scope restriction, hide unmatched IPs outside their scope
            if ($hasScopeRestriction && $matched === null) {
                continue;
            }

            if ($matched !== null) {
                $matchedCount++;
            }

            $items[] = [
                'routerId' => (string)$rid,
                'routerName' => $det['routerName'],
                'ipAddress' => $ip,
                'pppoeUsername' => $det['liveUsername'] !== '' ? $det['liveUsername'] : ($matched['username'] ?? ''),
                'macAddress' => $det['liveMac'] !== '' ? $det['liveMac'] : ($matched['mac_address'] ?? ''),
                'deviceVendor' => $matched['device_vendor'] ?? null,
                'uptime' => $det['liveUptime'],
                'isOnline' => $det['liveUsername'] !== '' || !empty($matched['is_online']),
                'timeout' => $det['timeout'],
                'creationTime' => $det['creationTime'],
                'customerId' => $matched ? (string)$matched['customer_id'] : null,
                'customerCode' => $matched['customer_code'] ?? null,
                'fullName' => $matched['full_name'] ?? null,
                'phone' => $matched['phone'] ?? null,
                'areaName' => $matched['area_name'] ?? null,
                'packageName' => $matched['package_name'] ?? null,
                'billingStatus' => $matched['billing_status'] ?? null,
            ];
        }

        return [
            'listName' => $listName,
            'routersStatus' => $routersStatus,
            'items' => $items,
            'summary' => [
                'selectedRouters' => count($routers),
                'reachableRouters' => $reachableCount,
                'totalDetected' => count($items),
                'matchedCustomers' => $matchedCount,
                'blockingRouters' => $blockingCount,
            ],
        ];
    }

    /**
     * Remove an IP from SECOND_ROUTER_LIST or disconnect an active PPPoE session on a router.
     */
    public static function performAction(
        PDO $db,
        int $tenantId,
        int $routerId,
        string $action,
        string $ipAddress = '',
        string $username = '',
        string $listName = self::DEFAULT_LIST_NAME,
        ?int $assignedServerId = null
    ): array {
        @set_time_limit(120);
        $listName = self::sanitizeListName($listName);
        $routers = self::loadRoutersByIds($db, $tenantId, [$routerId], $assignedServerId);
        if (empty($routers)) {
            return ['success' => false, 'message' => 'Router not found or access denied.'];
        }

        $router = $routers[0];
        $api = null;

        try {
            $api = MikrotikSyncService::connect($router, 5, true);
            if (!$api) {
                return ['success' => false, 'message' => 'Router offline or unreachable.'];
            }

            if ($action === 'remove_from_list') {
                $ipClean = trim($ipAddress);
                if ($ipClean === '') {
                    return ['success' => false, 'message' => 'IP address is required.'];
                }
                $entries = $api->comm('/ip/firewall/address-list/print', ['?list=' . $listName]);
                $removed = 0;
                if (is_array($entries)) {
                    foreach ($entries as $entry) {
                        if (!is_array($entry) || empty($entry['.id'])) continue;
                        if (trim((string)($entry['list'] ?? '')) !== $listName) continue;
                        if (trim((string)($entry['address'] ?? '')) === $ipClean) {
                            self::execCmd($api, '/ip/firewall/address-list/remove', ['=.id=' . $entry['.id']]);
                            $removed++;
                        }
                    }
                }
                return [
                    'success' => true,
                    'message' => $removed > 0
                        ? "Removed {$ipClean} from {$listName}"
                        : "Entry {$ipClean} was already cleared",
                ];
            }

            if ($action === 'disconnect') {
                $userClean = trim($username);
                $ipClean = trim($ipAddress);
                $activeRows = $api->comm('/ppp/active/print');
                $kicked = 0;
                if (is_array($activeRows)) {
                    foreach ($activeRows as $row) {
                        if (!is_array($row) || empty($row['.id'])) continue;
                        $rName = trim((string)($row['name'] ?? ''));
                        $rIp = trim((string)($row['address'] ?? ''));
                        if (($userClean !== '' && strcasecmp($rName, $userClean) === 0) || ($ipClean !== '' && $rIp === $ipClean)) {
                            self::execCmd($api, '/ppp/active/remove', ['=.id=' . $row['.id']]);
                            $kicked++;
                        }
                    }
                }
                return [
                    'success' => $kicked > 0,
                    'message' => $kicked > 0 ? 'PPPoE session disconnected' : 'Active PPPoE session not found',
                ];
            }

            return ['success' => false, 'message' => 'Unsupported action.'];
        } catch (\Throwable $e) {
            return ['success' => false, 'message' => $e->getMessage()];
        } finally {
            if ($api) {
                try {
                    $api->disconnect();
                } catch (\Throwable $ignored) {}
            }
        }
    }
}
