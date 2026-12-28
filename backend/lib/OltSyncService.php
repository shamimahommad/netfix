<?php
/**
 * Mugdho ISP SaaS - OLT Background & Scheduled Sync Service
 * Manages periodic (1-3 hours) OLT telemetry syncing and fast local DB storage
 */

require_once __DIR__ . '/VsolOltClient.php';
require_once __DIR__ . '/FocuscomOltClient.php';
require_once __DIR__ . '/BtponOltClient.php';
require_once __DIR__ . '/BdcomOltClient.php';
require_once __DIR__ . '/BdcomWebOltClient.php';
require_once __DIR__ . '/AtopOltClient.php';
require_once __DIR__ . '/CdataOltClient.php';
require_once __DIR__ . '/OltLaserHistoryService.php';

class OltSyncService {
    public const DEFAULT_SYNC_INTERVAL_SECONDS = 7200; // 2 Hours

    /**
     * Synchronize a specific OLT device with local database storage.
     * Only connects to hardware if interval has elapsed or if $force is true.
     */
    public static function sync(PDO $db, array $oltDev, bool $force = false, ?int $intervalSeconds = null): array {
        @set_time_limit(300);
        @ini_set('max_execution_time', '300');
        $syncStartTimestamp = microtime(true);

        $deviceId = (int)$oltDev['network_device_id'];
        $tenantId = (int)$oltDev['tenant_id'];

        $settings = self::getSettings($tenantId);
        if ($intervalSeconds === null) {
            $intervalSeconds = $settings['syncIntervalMinutes'] * 60;
        }

        $ageSeconds = PHP_INT_MAX;
        if (!empty($oltDev['last_sync_at'])) {
            try {
                $ageStmt = $db->prepare("SELECT TIMESTAMPDIFF(SECOND, :ls, NOW())");
                $ageStmt->execute(['ls' => $oltDev['last_sync_at']]);
                $diffVal = $ageStmt->fetchColumn();
                if ($diffVal !== false && $diffVal !== null) {
                    $ageSeconds = (int)$diffVal;
                }
            } catch (\Throwable $e) {
                $ageSeconds = time() - strtotime($oltDev['last_sync_at']);
            }
        }

        // Only connect to hardware if $force is true OR device has never synced OR interval has elapsed
        $needsSync = $force || empty($oltDev['last_sync_at']) || ($ageSeconds >= $intervalSeconds);
        if (!$needsSync) {
            return self::getLocalData($db, $tenantId, $deviceId, $oltDev);
        }

        // Live hardware sync from OLT
        $ip = $oltDev['management_ip'] ?? '';
        if (empty($ip)) {
            return self::getLocalData($db, $tenantId, $deviceId, $oltDev);
        }

        $vendor = strtolower(trim($oltDev['vendor'] ?? 'vsol'));
        $isBdcom = ($vendor === 'bdcom');
        $isBtpon = in_array($vendor, ['btpon', 'tbs', 'ip-com', 'ipcom']);
        $isFocuscom = ($vendor === 'focuscom');
        $isAtop = ($vendor === 'atop');
        $isCdata = in_array($vendor, ['cdata', 'itlink', 'it-link', 'itcom', 'cortina']);
        $mode = strtolower(trim((string)($oltDev['connection_mode'] ?? 'direct')));

        [$port, $proto] = self::resolvePortAndProtocol($oltDev);
        $user = $oltDev['api_username'] ?: ($isAtop ? 'root' : (($isBdcom || $isFocuscom || $isBtpon || $isCdata) ? 'admin' : 'star'));
        $pass = $oltDev['api_password'] ?: (($isBdcom || $isFocuscom || $isBtpon || $isAtop || $isCdata) ? 'admin' : 'star321');

        $totalPonPorts = (int)($oltDev['total_pon_ports'] ?? (($isFocuscom || $isBdcom || $isCdata) ? 4 : 8));
        if ($totalPonPorts <= 0) $totalPonPorts = (($isFocuscom || $isBdcom || $isCdata) ? 4 : 8);
        $ponType = strtolower($oltDev['pon_type'] ?? 'epon');

        // Fast Pre-Flight Check: Verify OLT IP:Port responds to TCP socket (2.5s timeout for remote routed networks)
        require_once __DIR__ . '/RedisClient.php';
        $oltOfflineKey = "olt:unreachable:{$deviceId}";
        $oltOfflineFile = __DIR__ . '/../cache/olt_' . $deviceId . '_unreachable.txt';

        $fp = @fsockopen($ip, $port, $errno, $errstr, 2.5);
        if (!$fp && $vendor === 'vsol' && $mode !== 'vpn_tunnel') {
            // Auto-fallback between standard web ports (80 <-> 443) for VSOL web management
            $altPort = ($port === 443) ? 80 : (($port === 80) ? 443 : 0);
            if ($altPort > 0) {
                $altFp = @fsockopen($ip, $altPort, $errno, $errstr, 2.5);
                if ($altFp) {
                    fclose($altFp);
                    $port = $altPort;
                    $proto = ($port === 443) ? 'https' : 'http';
                    // Auto-update web_port in DB so subsequent calls don't need fallback
                    try {
                        $db->prepare("UPDATE network_devices SET web_port = :wp WHERE network_device_id = :did")
                            ->execute(['wp' => $port, 'did' => $deviceId]);
                    } catch (\Throwable $e) {}
                    $fp = true;
                }
            }
        }

        if (!$fp) {
            RedisClient::cacheSet($oltOfflineKey, (string)time(), 60, $oltOfflineFile);
            $local = self::getLocalData($db, $tenantId, $deviceId, $oltDev);
            $local['syncError'] = "OLT hardware at {$ip}:{$port} is currently unreachable or offline.";
            $local['isOnline'] = false;
            return $local;
        }
        if (is_resource($fp)) {
            fclose($fp);
        }

        RedisClient::cacheDel($oltOfflineKey, $oltOfflineFile);

        $cfgTimeout = max(10, (int)($settings['syncTimeoutSeconds'] ?? 30));
        // Honor SaaS Admin socket timeout while giving dense 8+ port OLTs at least 45s
        $timeout = ($totalPonPorts > 4) ? max($cfgTimeout, 45) : $cfgTimeout;

        if ($isBdcom) {
            if ($proto === 'http' || $proto === 'https' || $port === 2321 || $port === 80 || $port === 8080) {
                $client = new BdcomWebOltClient($ip, $port, $user, $pass, $proto, $timeout);
            } else {
                $client = new BdcomOltClient($ip, $port, $user, $pass, $proto, $timeout);
            }
        } elseif ($isCdata) {
            $client = new CdataOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isBtpon) {
            $client = new BtponOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isFocuscom) {
            $client = new FocuscomOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isAtop) {
            $client = new AtopOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } else {
            $client = new VsolOltClient($ip, $port, $user, $pass, $proto, $timeout);
            // If VSOL client auto-switched port during login, persist to DB
            if ($client->getPort() !== $port) {
                $port = $client->getPort();
                $proto = $client->getProtocol();
                try {
                    $db->prepare("UPDATE network_devices SET web_port = :wp WHERE network_device_id = :did")
                        ->execute(['wp' => $port, 'did' => $deviceId]);
                } catch (\Throwable $e) {}
            }
        }
        $sysInfo = $client->getSystemInfo($totalPonPorts);
        $ponPorts = $client->getPonPorts($totalPonPorts, $ponType);
        $onus = $client->getOnus(null, true);

        // Option 2: Live MAC Address Table from OLT (includes Router MAC, VLAN ID, Port ID)
        $macTable = [];
        try {
            $macTable = $client->getMacTable(null, $onus);
        } catch (\Throwable $e) {
            error_log("[OLT SYNC] Device #{$deviceId} ({$vendor}) getMacTable warning: " . $e->getMessage());
        }

        if (!$sysInfo && empty($onus)) {
            // If connection failed, return honest error so user knows hardware was unreachable
            $local = self::getLocalData($db, $tenantId, $deviceId, $oltDev);
            $protoName = ($isBdcom && ($proto === 'http' || $proto === 'https' || $port === 2321)) ? 'Web Management' : ($isBdcom ? 'Telnet CLI' : 'API/Web');
            $local['syncError'] = "Could not connect to OLT {$protoName} at {$ip}:{$port}. Please verify the IP address, {$protoName} port, and credentials.";
            $local['isOnline'] = false;
            return $local;
        }

        // Auto-migrate olt_onus schema if missing columns (router_mac, vlan_id, pppoe_username)
        self::ensureOltSchema($db);

        if ($isBdcom) {
            $defaultModel = 'BDCOM P3310D';
        } elseif ($isCdata) {
            $defaultModel = 'C-Data / ITCOM EPON OLT';
        } elseif ($isBtpon) {
            $defaultModel = 'BTPON PTF-EP8X4G8';
        } elseif ($isFocuscom) {
            $defaultModel = 'Focuscom EP5800-04';
        } elseif ($isAtop) {
            $defaultModel = 'ATOP PPSL-10E08';
        } else {
            $defaultModel = ($totalPonPorts > 4) 
                ? "VSOL " . strtoupper($ponType) . " {$totalPonPorts}-Port OLT" 
                : 'V1601E04-DP';
        }

        $onlineCount = 0;
        foreach ($onus as $o) {
            if (($o['status'] ?? 'online') === 'online') {
                $onlineCount++;
            }
        }

        // Update network_devices table with telemetry JSON & last_sync_at
        $telemetry = [
            'system' => $sysInfo,
            'model' => !empty($sysInfo['model']) ? $sysInfo['model'] : $defaultModel,
            'firmware' => $sysInfo['firmware'] ?? '',
            'hardware' => $sysInfo['hardware'] ?? '',
            'serial' => $sysInfo['serial'] ?? '',
            'mac' => $sysInfo['mac'] ?? '',
            'uptime' => $sysInfo['uptime'] ?? '',
            'cpuUsagePercent' => $sysInfo['cpuUsagePercent'] ?? 0,
            'memoryUsagePercent' => $sysInfo['memoryUsagePercent'] ?? 0,
            'temperatureC' => !empty($sysInfo['cpuTemp']) ? (float)str_replace('°C', '', $sysInfo['cpuTemp']) : null,
            'totalPonPorts' => $totalPonPorts,
            'ponPorts' => $ponPorts,
            'totalOnus' => count($onus),
            'totalOnusOnline' => $onlineCount,
            'lastHardwareSync' => date('Y-m-d H:i:s'),
        ];

        $upStmt = $db->prepare("UPDATE network_devices SET telemetry = :telemetry, last_sync_at = NOW() WHERE network_device_id = :did");
        $upStmt->execute([
            'telemetry' => json_encode($telemetry),
            'did' => $deviceId,
        ]);

        // Upsert ONUs into olt_onus table with Router MAC and VLAN ID from Option 2
        // Anchor syncStartTime to MySQL NOW() so timezone differences between PHP and MariaDB never skew pruning
        $syncStartTime = (string)($db->query("SELECT NOW()")->fetchColumn() ?: date('Y-m-d H:i:s'));
        if (!empty($onus)) {
            // Pre-load customer accounts to resolve PPPoE username by Router MAC
            $custMap = [];
            try {
                $cStmt = $db->prepare("SELECT na.username, na.mac_address 
                    FROM customer_network_accounts na
                    WHERE (na.tenant_id = :tid OR na.tenant_id = :ctid) AND na.mac_address IS NOT NULL AND na.mac_address != ''");
                $cStmt->execute(['tid' => $tenantId, 'ctid' => $oltDev['tenant_id'] ?? $tenantId]);
                $cRows = $cStmt->fetchAll();
                foreach ($cRows as $cr) {
                    $m = strtoupper(str_replace(['-', '.', ' '], ':', trim($cr['mac_address'])));
                    $custMap[$m] = trim($cr['username']);
                }
            } catch (\Throwable $e) {}

            try {
                $db->beginTransaction();
                foreach (array_chunk($onus, 250) as $batch) {
                    $placeholders = [];
                    $bindings = [];
                    foreach ($batch as $onu) {
                        $onuId = $onu['onuId'] ?? 1;
                        $ponNum = (int)($onu['ponPort'] ?? 1);
                        $subOnuNum = preg_match('/:(\d+)$/', (string)$onuId, $sm) ? (int)$sm[1] : null;
                        $onuMac = strtoupper(trim((string)($onu['macAddress'] ?? ($onu['mac'] ?? ''))));
                        $macEntry = $macTable[$onuId]
                            ?? ($subOnuNum !== null ? ($macTable["EPON0/{$ponNum}:{$subOnuNum}"] ?? $macTable["GPON0/{$ponNum}:{$subOnuNum}"] ?? $macTable["PON0/{$ponNum}:{$subOnuNum}"] ?? $macTable["{$ponNum}:{$subOnuNum}"] ?? null) : null)
                            ?? ($macTable[$onuMac] ?? null);
                        $routerMac = $macEntry['routerMac'] ?? null;
                        $vlanId = $macEntry['vlanId'] ?? null;
                        $pppoeUser = ($routerMac && isset($custMap[$routerMac])) ? $custMap[$routerMac] : null;
                        $pName = !empty($onu['ponPortName']) ? $onu['ponPortName'] : (!empty($onu['portName']) ? $onu['portName'] : ('PON0/0/' . ($onu['ponPort'] ?? 1)));
                        $uptimeVal = !empty($onu['aliveTime']) ? $onu['aliveTime'] : (!empty($onu['uptime']) ? $onu['uptime'] : null);

                        $placeholders[] = '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())';
                        array_push(
                            $bindings,
                            $tenantId,
                            $deviceId,
                            $onu['ponPort'] ?? 1,
                            $pName,
                            $onuId,
                            $onuMac,
                            $routerMac,
                            $vlanId,
                            $pppoeUser,
                            $onu['rxPowerDbm'] ?? null,
                            $onu['status'] ?? 'online',
                            $uptimeVal
                        );
                    }
                    $bulkSql = "INSERT INTO olt_onus (tenant_id, network_device_id, pon_port, pon_port_name, onu_id, mac_address, router_mac, vlan_id, pppoe_username, rx_power_dbm, status, uptime, last_sync_at)
                                VALUES " . implode(', ', $placeholders) . "
                                ON DUPLICATE KEY UPDATE
                                    pon_port = VALUES(pon_port),
                                    pon_port_name = VALUES(pon_port_name),
                                    onu_id = VALUES(onu_id),
                                    router_mac = COALESCE(VALUES(router_mac), router_mac),
                                    vlan_id = COALESCE(VALUES(vlan_id), vlan_id),
                                    pppoe_username = COALESCE(VALUES(pppoe_username), pppoe_username),
                                    rx_power_dbm = VALUES(rx_power_dbm),
                                    status = VALUES(status),
                                    uptime = VALUES(uptime),
                                    last_sync_at = NOW()";
                    $db->prepare($bulkSql)->execute($bindings);
                    unset($placeholders, $bindings);
                }
                $db->commit();
            } catch (\Throwable $e) {
                if ($db->inTransaction()) $db->rollBack();
                error_log("OLT ONU detailed sync error: " . $e->getMessage() . " - attempting basic fallback");

                // Fallback: bulk insert with basic columns guaranteed in standard schema
                try {
                    $db->beginTransaction();
                    foreach (array_chunk($onus, 250) as $batch) {
                        $placeholders = [];
                        $bindings = [];
                        foreach ($batch as $onu) {
                            $pName = !empty($onu['ponPortName']) ? $onu['ponPortName'] : (!empty($onu['portName']) ? $onu['portName'] : ('PON0/0/' . ($onu['ponPort'] ?? 1)));
                            $uptimeVal = !empty($onu['aliveTime']) ? $onu['aliveTime'] : (!empty($onu['uptime']) ? $onu['uptime'] : null);
                            $placeholders[] = '(?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())';
                            array_push(
                                $bindings,
                                $tenantId,
                                $deviceId,
                                $onu['ponPort'] ?? 1,
                                $pName,
                                $onu['onuId'] ?? 1,
                                $onu['macAddress'] ?? ($onu['mac'] ?? ''),
                                $onu['rxPowerDbm'] ?? null,
                                $onu['status'] ?? 'online',
                                $uptimeVal
                            );
                        }
                        $basicBulkSql = "INSERT INTO olt_onus (tenant_id, network_device_id, pon_port, pon_port_name, onu_id, mac_address, rx_power_dbm, status, uptime, last_sync_at)
                                         VALUES " . implode(', ', $placeholders) . "
                                         ON DUPLICATE KEY UPDATE
                                             pon_port = VALUES(pon_port),
                                             pon_port_name = VALUES(pon_port_name),
                                             onu_id = VALUES(onu_id),
                                             rx_power_dbm = VALUES(rx_power_dbm),
                                             status = VALUES(status),
                                             uptime = VALUES(uptime),
                                             last_sync_at = NOW()";
                        $db->prepare($basicBulkSql)->execute($bindings);
                        unset($placeholders, $bindings);
                    }
                    $db->commit();
                } catch (\Throwable $e2) {
                    if ($db->inTransaction()) $db->rollBack();
                    error_log("OLT ONU basic fallback sync failed: " . $e2->getMessage());
                }
            }
            unset($custMap, $macTable);

            // Record deduplicated 15-day optical laser history snapshots
            OltLaserHistoryService::recordBatch($db, $tenantId, $deviceId, $onus, 30, 0.40, true);
        }

        // Auto-reconciliation: Purge any ONUs from the database that were removed/deleted on the physical OLT
        if (is_array($onus) && !empty($onus)) {
            try {
                $pruneStmt = $db->prepare("DELETE FROM olt_onus 
                    WHERE network_device_id = :did 
                      AND (last_sync_at < :syncStart OR last_sync_at IS NULL)");
                $pruneStmt->execute([
                    'did' => $deviceId,
                    'syncStart' => $syncStartTime,
                ]);
                $prunedCount = $pruneStmt->rowCount();
                if ($prunedCount > 0) {
                    error_log("[OLT RECONCILIATION] Auto-pruned {$prunedCount} deleted/deregistered ONU(s) from OLT ID {$deviceId}");
                }
            } catch (\Throwable $pe) {
                error_log("[OLT RECONCILIATION] Prune stale ONUs warning: " . $pe->getMessage());
            }
        }

        $totalDuration = round(microtime(true) - $syncStartTimestamp, 2);
        error_log("[OLT SYNC] Device #{$deviceId} ({$vendor}) sync finished in {$totalDuration}s. ONUs: " . count($onus) . ", Pruned: " . ($prunedCount ?? 0));

        // Reconcile telemetry totals with actual deduplicated DB rows so device cards & /olt-status always match
        $actualTotal = count($onus);
        $actualOnline = $onlineCount;
        try {
            $cntStmt = $db->prepare("SELECT COUNT(*) AS cnt, SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) AS on_cnt FROM olt_onus WHERE network_device_id = :did");
            $cntStmt->execute(['did' => $deviceId]);
            $cntRow = $cntStmt->fetch();
            if ($cntRow && (int)$cntRow['cnt'] > 0) {
                $actualTotal = (int)$cntRow['cnt'];
                $actualOnline = (int)($cntRow['on_cnt'] ?? 0);
            }
        } catch (\Throwable $e) {}

        // Update telemetry with reconciled totals and execution duration
        $telemetry['totalOnus'] = $actualTotal;
        $telemetry['totalOnusOnline'] = $actualOnline;
        $telemetry['syncDurationSeconds'] = $totalDuration;
        $telemetry['prunedOnus'] = $prunedCount ?? 0;
        try {
            $db->prepare("UPDATE network_devices SET telemetry = :telemetry WHERE network_device_id = :did")
                ->execute(['telemetry' => json_encode($telemetry), 'did' => $deviceId]);
        } catch (\Throwable $e) {}

        // Refresh device row and return local data
        $refStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did");
        $refStmt->execute(['did' => $deviceId]);
        $freshDev = $refStmt->fetch() ?: $oltDev;

        $localData = self::getLocalData($db, $tenantId, $deviceId, $freshDev);
        $localData['syncDurationSeconds'] = $totalDuration;
        $localData['prunedOnus'] = $prunedCount ?? 0;
        return $localData;
    }

    /**
     * Retrieve local OLT data from database in < 5ms without contacting hardware.
     */
    public static function getLocalData(PDO $db, int $tenantId, int $deviceId, array $oltDev): array {
        $telemetry = json_decode($oltDev['telemetry'] ?? '{}', true) ?: [];
        $lastSync = $oltDev['last_sync_at'] ?? null;
        $syncAgeMinutes = null;
        if ($lastSync) {
            try {
                $diffStmt = $db->prepare("SELECT TIMESTAMPDIFF(MINUTE, :ls, NOW())");
                $diffStmt->execute(['ls' => $lastSync]);
                $m = $diffStmt->fetchColumn();
                if ($m !== false && $m !== null) {
                    $syncAgeMinutes = max(0, (int)$m);
                }
            } catch (\Throwable $e) {
                $syncAgeMinutes = max(0, (int)round((time() - strtotime($lastSync)) / 60));
            }
        }

        // Fetch stored ONUs count by PON port
        $devTid = (int)($oltDev['tenant_id'] ?? $tenantId);
        $stmtCounts = $db->prepare("SELECT pon_port, COUNT(*) as count, SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) as online_count FROM olt_onus WHERE (tenant_id = :tid OR tenant_id = :dtid) AND network_device_id = :did GROUP BY pon_port");
        $stmtCounts->execute(['tid' => $tenantId, 'dtid' => $devTid, 'did' => $deviceId]);
        $countsByPon = [];
        $onlineByPon = [];
        $totalStored = 0;
        $totalOnline = 0;
        foreach ($stmtCounts->fetchAll() as $row) {
            $p = (int)$row['pon_port'];
            $countsByPon[$p] = (int)$row['count'];
            $onlineByPon[$p] = (int)($row['online_count'] ?? $row['count']);
            $totalStored += (int)$row['count'];
            $totalOnline += (int)($row['online_count'] ?? $row['count']);
        }

        $totalPonPorts = (int)($oltDev['total_pon_ports'] ?? 8);
        if ($totalPonPorts <= 0) $totalPonPorts = 8;
        $ponType = strtolower($oltDev['pon_type'] ?? 'epon');
        $prefix = ($ponType === 'gpon') ? 'GPON 0/' : 'EPON 0/';

        $ponPorts = $telemetry['ponPorts'] ?? [];
        if (empty($ponPorts)) {
            for ($p = 1; $p <= $totalPonPorts; $p++) {
                $count = $countsByPon[$p] ?? 0;
                $ponPorts[] = [
                    'portNum' => $p,
                    'port' => "PON$p",
                    'portName' => "{$prefix}{$p}",
                    'status' => $count > 0 ? 'online' : 'offline',
                    'operStatus' => $count > 0 ? 'up' : 'down',
                    'txPowerDbm' => null,
                    'temperatureC' => null,
                    'connectedOnus' => $count,
                ];
            }
        } else {
            // If telemetry has fewer ports than configured, extend them dynamically
            $existingNums = array_map(function($pp) {
                return (int)($pp['portNum'] ?? str_replace('PON', '', $pp['port']));
            }, $ponPorts);

            for ($p = 1; $p <= $totalPonPorts; $p++) {
                if (!in_array($p, $existingNums)) {
                    $count = $countsByPon[$p] ?? 0;
                    $ponPorts[] = [
                        'portNum' => $p,
                        'port' => "PON$p",
                        'portName' => "{$prefix}{$p}",
                        'status' => $count > 0 ? 'online' : 'offline',
                        'operStatus' => $count > 0 ? 'up' : 'down',
                        'txPowerDbm' => null,
                        'temperatureC' => null,
                        'connectedOnus' => $count,
                    ];
                }
            }

            usort($ponPorts, function($a, $b) {
                $na = (int)($a['portNum'] ?? str_replace('PON', '', $a['port']));
                $nb = (int)($b['portNum'] ?? str_replace('PON', '', $b['port']));
                return $na <=> $nb;
            });

            foreach ($ponPorts as &$pp) {
                $pNum = (int)($pp['portNum'] ?? str_replace('PON', '', $pp['port']));
                $pp['connectedOnus'] = $countsByPon[$pNum] ?? 0;
                $pp['onlineOnus'] = $onlineByPon[$pNum] ?? 0;
            }
            unset($pp);
        }

        $defaultModel = ($oltDev['vendor'] === 'atop')
            ? "ATOP " . strtoupper($ponType) . " {$totalPonPorts}-Port OLT"
            : (($totalPonPorts > 4) 
                ? "VSOL " . strtoupper($ponType) . " {$totalPonPorts}-Port OLT" 
                : 'V1601E04-DP');

        $isSynced = !empty($telemetry['system']) || !empty($lastSync);
        $system = $telemetry['system'] ?? [
            'vendor' => strtoupper($oltDev['vendor'] ?: 'VSOL'),
            'model' => $defaultModel,
            'serial' => $oltDev['device_code'] ?? '',
            'hardware' => null,
            'firmware' => null,
            'uptime' => null,
            'cpuTemp' => null,
            'cpuUsage' => null,
            'memoryUsage' => null,
            'totalPonPorts' => $totalPonPorts,
            'totalGePorts' => 8,
        ];
        $system['totalPonPorts'] = $totalPonPorts;

        $settings = self::getSettings($tenantId);
        $syncIntervalMins = $settings['syncIntervalMinutes'] ?? 120;

        return [
            'isStored' => true,
            'isSynced' => $isSynced,
            'isOnline' => $isSynced,
            'lastSyncAt' => $lastSync,
            'syncAgeMinutes' => $syncAgeMinutes,
            'syncIntervalMinutes' => $syncIntervalMins,
            'nextScheduledSyncMinutes' => max(0, $syncIntervalMins - ($syncAgeMinutes ?? 0)),
            'system' => $system,
            'model' => $telemetry['model'] ?? $system['model'] ?? $defaultModel,
            'firmware' => $telemetry['firmware'] ?? $system['firmware'] ?? null,
            'uptime' => $telemetry['uptime'] ?? $system['uptime'] ?? null,
            'cpuUsagePercent' => $telemetry['cpuUsagePercent'] ?? ($system['cpuUsagePercent'] ?? null),
            'memoryUsagePercent' => $telemetry['memoryUsagePercent'] ?? ($system['memoryUsagePercent'] ?? null),
            'temperatureC' => $telemetry['temperatureC'] ?? null,
            'totalPonPorts' => $totalPonPorts,
            'ponPorts' => $ponPorts,
            'totalOnus' => $totalStored,
            'totalOnusOnline' => $totalOnline,
            'totalOnusOffline' => max(0, $totalStored - $totalOnline),
        ];
    }

    /**
     * Get OLT sync settings (checks tenant-specific, then global SaaS tenant_id = 0)
     */
    public static function getSettings(?int $tenantId = null): array {
        $db = Database::getConnection();
        self::ensureOltCronSchema($db);

        $rows = [];

        // Try tenant-specific if tenantId given
        if ($tenantId !== null && $tenantId > 0) {
            $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key LIKE 'olt_sync_%'");
            $stmt->execute(['tid' => $tenantId]);
            $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        }

        // Fall back to global (tenant_id = 0)
        if (empty($rows)) {
            $stmt = $db->query("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key LIKE 'olt_sync_%'");
            $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        }

        return [
            'autoSyncEnabled' => ($rows['olt_sync_enabled'] ?? '1') === '1',
            'syncIntervalMinutes' => max(5, (int)($rows['olt_sync_interval'] ?? 120)),
            'syncTimeoutSeconds' => max(10, min(120, (int)($rows['olt_sync_timeout'] ?? 30))),
        ];
    }

    /**
     * Save OLT sync settings (restricted to SaaS Admin or Tenant Admin)
     */
    public static function saveSettings(array $settings, ?int $tenantId = null): bool {
        $db = Database::getConnection();
        self::ensureOltCronSchema($db);

        $targetTenantId = ($tenantId !== null) ? $tenantId : 0;

        $enabled = isset($settings['autoSyncEnabled']) ? ($settings['autoSyncEnabled'] ? '1' : '0') : null;
        $interval = isset($settings['syncIntervalMinutes']) ? (string)max(5, (int)$settings['syncIntervalMinutes']) : null;
        $timeout = isset($settings['syncTimeoutSeconds']) ? (string)max(10, min(120, (int)$settings['syncTimeoutSeconds'])) : null;

        $items = [
            'olt_sync_enabled' => $enabled,
            'olt_sync_interval' => $interval,
            'olt_sync_timeout' => $timeout,
        ];

        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at) 
            VALUES (:tid, :k, :v, NOW(), NOW()) 
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");

        foreach ($items as $k => $v) {
            if ($v !== null) {
                $stmt->execute(['tid' => $targetTenantId, 'k' => $k, 'v' => $v]);
            }
        }

        // If saving global (0), also propagate to all existing rows
        if ($targetTenantId === 0) {
            foreach ($items as $k => $v) {
                if ($v !== null) {
                    $uStmt = $db->prepare("UPDATE tenant_settings SET setting_value = :v, updated_at = NOW() WHERE setting_key = :k");
                    $uStmt->execute(['v' => $v, 'k' => $k]);
                }
            }
        }

        return true;
    }

    /**
     * Run Scheduled OLT Sync Job across all eligible active OLTs
     */
    public static function runScheduledSync(?int $tenantId = null, string $triggerType = 'scheduled', bool $force = false): array {
        @set_time_limit(600);
        @ini_set('max_execution_time', '600');
        $startTime = microtime(true);
        $db = Database::getConnection();
        self::ensureOltCronSchema($db);

        $settings = self::getSettings($tenantId);
        $intervalSeconds = $settings['syncIntervalMinutes'] * 60;
        // Account for up to 10% (min 60s, max 10m) sync duration drift so OLTs synced last in a batch remain due on the next cycle
        $graceSeconds = min(600, max(60, (int)round($intervalSeconds * 0.1)));
        $dueThresholdSeconds = ($intervalSeconds > $graceSeconds) ? ($intervalSeconds - $graceSeconds) : $intervalSeconds;

        // If auto-sync is disabled and this is a scheduled cron run, skip execution
        if (!$settings['autoSyncEnabled'] && !$force && $triggerType === 'scheduled') {
            return [
                'success' => false,
                'runId' => 0,
                'status' => 'disabled',
                'message' => 'OLT Auto-Sync Cron is currently disabled in SaaS Admin settings.',
                'totalOlts' => 0,
                'syncedOlts' => 0,
                'failedOlts' => 0,
                'skippedOlts' => 0,
                'totalOnus' => 0,
                'onlineOnus' => 0,
                'offlineOnus' => 0,
                'durationMs' => 0,
            ];
        }

        // Prevent overlapping background cron workers when a slow OLT batch is still syncing
        $lockFp = null;
        if ($triggerType === 'scheduled' && !$force) {
            $lockFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'mugdho_olt_sync_' . (int)($tenantId ?? 0) . '.lock';
            $lockFp = @fopen($lockFile, 'c+');
            if ($lockFp && !@flock($lockFp, LOCK_EX | LOCK_NB)) {
                @fclose($lockFp);
                return [
                    'success' => true,
                    'runId' => 0,
                    'status' => 'already_running',
                    'message' => 'Another OLT sync cycle is currently in progress.',
                    'totalOlts' => 0,
                    'syncedOlts' => 0,
                    'failedOlts' => 0,
                    'skippedOlts' => 0,
                    'totalOnus' => 0,
                    'onlineOnus' => 0,
                    'offlineOnus' => 0,
                    'durationMs' => 0,
                ];
            }
        }

        try {
            require_once __DIR__ . '/RedisClient.php';

            // 1. Query active OLT devices using DB NOW() so PHP vs MariaDB timezone differences never skew age
            if ($tenantId !== null && $tenantId > 0) {
                $stmt = $db->prepare("SELECT *, TIMESTAMPDIFF(SECOND, last_sync_at, NOW()) AS last_sync_age_seconds FROM network_devices WHERE device_type = 'olt' AND status = 'active' AND tenant_id = :tid");
                $stmt->execute(['tid' => $tenantId]);
            } else {
                $stmt = $db->query("SELECT *, TIMESTAMPDIFF(SECOND, last_sync_at, NOW()) AS last_sync_age_seconds FROM network_devices WHERE device_type = 'olt' AND status = 'active'");
            }
            $olts = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $totalOlts = count($olts);
            $syncedCount = 0;
            $failedCount = 0;
            $skippedCount = 0;
            $totalOnus = 0;
            $onlineOnus = 0;
            $offlineOnus = 0;
            $errors = [];
            $syncedDetails = [];
            $dueOlts = [];

            foreach ($olts as $olt) {
                $oltId = (int)$olt['network_device_id'];
                $oltName = $olt['device_name'];
                $hasLastSync = !empty($olt['last_sync_at']);
                $age = ($hasLastSync && isset($olt['last_sync_age_seconds']))
                    ? (int)$olt['last_sync_age_seconds']
                    : PHP_INT_MAX;

                $isDue = $force || !$hasLastSync || ($age >= $dueThresholdSeconds);

                if (!$isDue) {
                    $skippedCount++;
                    $syncedDetails[] = [
                        'oltId' => $oltId,
                        'name' => $oltName,
                        'ip' => $olt['management_ip'],
                        'status' => 'skipped',
                        'reason' => 'Synced ' . max(0, round($age / 60)) . ' mins ago (Interval: ' . $settings['syncIntervalMinutes'] . 'm)',
                    ];
                    continue;
                }

                // Backoff unreachable OLTs for the current cycle during 5m cron checks so logs are not flooded
                if (!$force && $triggerType === 'scheduled') {
                    $failKey = "olt:sched_fail:{$oltId}";
                    $failFile = __DIR__ . '/../cache/olt_' . $oltId . '_sched_fail.txt';
                    if (RedisClient::cacheGet($failKey, $failFile, $dueThresholdSeconds) !== null) {
                        $skippedCount++;
                        $syncedDetails[] = [
                            'oltId' => $oltId,
                            'name' => $oltName,
                            'ip' => $olt['management_ip'],
                            'status' => 'skipped',
                            'reason' => 'Cooling down until next ' . $settings['syncIntervalMinutes'] . 'm cycle after recent connection failure',
                        ];
                        continue;
                    }
                }

                $dueOlts[] = $olt;
            }

            // On scheduled cron ticks where zero OLTs are due yet, return quietly without spamming olt_cron_runs
            if (!$force && $triggerType === 'scheduled' && empty($dueOlts)) {
                return [
                    'success' => true,
                    'runId' => 0,
                    'status' => 'up_to_date',
                    'triggerType' => $triggerType,
                    'totalOlts' => $totalOlts,
                    'syncedOlts' => 0,
                    'failedOlts' => 0,
                    'skippedOlts' => $skippedCount,
                    'totalOnus' => 0,
                    'onlineOnus' => 0,
                    'offlineOnus' => 0,
                    'durationMs' => (int)round((microtime(true) - $startTime) * 1000),
                    'errors' => [],
                    'details' => $syncedDetails,
                    'timestamp' => date('Y-m-d H:i:s'),
                ];
            }

            // 2. Initialize run record in olt_cron_runs
            $runStmt = $db->prepare("INSERT INTO olt_cron_runs (tenant_id, trigger_type, status, started_at) 
                VALUES (:tid, :trigger, 'running', NOW())");
            $runStmt->execute([
                'tid' => $tenantId,
                'trigger' => $triggerType,
            ]);
            $runId = (int)$db->lastInsertId();

            foreach ($dueOlts as $olt) {
                $oltId = (int)$olt['network_device_id'];
                $oltName = $olt['device_name'];
                $failKey = "olt:sched_fail:{$oltId}";
                $failFile = __DIR__ . '/../cache/olt_' . $oltId . '_sched_fail.txt';

                try {
                    $res = self::sync($db, $olt, true, $intervalSeconds);
                    if (!empty($res['syncError'])) {
                        $failedCount++;
                        $errors[] = "{$oltName}: {$res['syncError']}";
                        $syncedDetails[] = [
                            'oltId' => $oltId,
                            'name' => $oltName,
                            'ip' => $olt['management_ip'],
                            'status' => 'failed',
                            'error' => $res['syncError'],
                        ];
                        if ($triggerType === 'scheduled') {
                            RedisClient::cacheSet($failKey, (string)time(), $dueThresholdSeconds, $failFile);
                        }
                    } else {
                        $syncedCount++;
                        $totalOnus += (int)($res['totalOnus'] ?? 0);
                        $onlineOnus += (int)($res['totalOnusOnline'] ?? 0);
                        $offlineOnus += (int)($res['totalOnusOffline'] ?? 0);
                        $syncedDetails[] = [
                            'oltId' => $oltId,
                            'name' => $oltName,
                            'ip' => $olt['management_ip'],
                            'status' => 'synced',
                            'totalOnus' => (int)($res['totalOnus'] ?? 0),
                            'onlineOnus' => (int)($res['totalOnusOnline'] ?? 0),
                        ];
                        RedisClient::cacheDel($failKey, $failFile);
                    }
                } catch (\Throwable $e) {
                    $failedCount++;
                    $errors[] = "{$oltName}: " . $e->getMessage();
                    $syncedDetails[] = [
                        'oltId' => $oltId,
                        'name' => $oltName,
                        'ip' => $olt['management_ip'],
                        'status' => 'failed',
                        'error' => $e->getMessage(),
                    ];
                    if ($triggerType === 'scheduled') {
                        RedisClient::cacheSet($failKey, (string)time(), $dueThresholdSeconds, $failFile);
                    }
                }
            }

            $durationMs = (int)round((microtime(true) - $startTime) * 1000);
            $finalStatus = ($failedCount > 0 && $syncedCount === 0 && $totalOlts > 0) ? 'failed' : 'completed';

            // 3. Update olt_cron_runs table
            $upStmt = $db->prepare("UPDATE olt_cron_runs SET 
                status = :status,
                total_olts = :tot,
                synced_olts = :synced,
                failed_olts = :failed,
                skipped_olts = :skipped,
                total_onus = :onus,
                online_onus = :on_onus,
                offline_onus = :off_onus,
                duration_ms = :dur,
                error_summary = :err,
                completed_at = NOW()
                WHERE id = :rid");

            $upStmt->execute([
                'status' => $finalStatus,
                'tot' => $totalOlts,
                'synced' => $syncedCount,
                'failed' => $failedCount,
                'skipped' => $skippedCount,
                'onus' => $totalOnus,
                'on_onus' => $onlineOnus,
                'off_onus' => $offlineOnus,
                'dur' => $durationMs,
                'err' => !empty($errors) ? implode('; ', array_slice($errors, 0, 5)) : null,
                'rid' => $runId,
            ]);

            return [
                'success' => ($finalStatus === 'completed'),
                'runId' => $runId,
                'status' => $finalStatus,
                'triggerType' => $triggerType,
                'totalOlts' => $totalOlts,
                'syncedOlts' => $syncedCount,
                'failedOlts' => $failedCount,
                'skippedOlts' => $skippedCount,
                'totalOnus' => $totalOnus,
                'onlineOnus' => $onlineOnus,
                'offlineOnus' => $offlineOnus,
                'durationMs' => $durationMs,
                'errors' => $errors,
                'details' => $syncedDetails,
                'timestamp' => date('Y-m-d H:i:s'),
            ];
        } finally {
            if ($lockFp) {
                @flock($lockFp, LOCK_UN);
                @fclose($lockFp);
            }
        }
    }

    /**
     * Get detailed status, metrics, and history for OLT Cron
     */
    public static function getStatus(?int $tenantId = null): array {
        $db = Database::getConnection();
        self::ensureOltCronSchema($db);

        $settings = self::getSettings($tenantId);
        $intervalMinutes = $settings['syncIntervalMinutes'];

        // Metrics
        $totalStmt = $db->query("SELECT COUNT(*) FROM network_devices WHERE device_type = 'olt'");
        $totalOlts = (int)$totalStmt->fetchColumn();

        $activeStmt = $db->query("SELECT COUNT(*) FROM network_devices WHERE device_type = 'olt' AND status = 'active'");
        $activeOlts = (int)$activeStmt->fetchColumn();

        $syncedWindowStmt = $db->prepare("SELECT COUNT(*) FROM network_devices 
            WHERE device_type = 'olt' AND status = 'active' AND last_sync_at >= DATE_SUB(NOW(), INTERVAL :mins MINUTE)");
        $syncedWindowStmt->execute(['mins' => $intervalMinutes]);
        $syncedInWindow = (int)$syncedWindowStmt->fetchColumn();

        $needsSync = max(0, $activeOlts - $syncedInWindow);

        $onuStmt = $db->query("SELECT COUNT(*) as total, SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) as online_cnt FROM olt_onus");
        $onuData = $onuStmt->fetch(PDO::FETCH_ASSOC);
        $totalOnus = (int)($onuData['total'] ?? 0);
        $onlineOnus = (int)($onuData['online_cnt'] ?? 0);

        // Last Run
        $lastRunStmt = $db->query("SELECT * FROM olt_cron_runs ORDER BY id DESC LIMIT 1");
        $lastRun = $lastRunStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        // History
        $histStmt = $db->query("SELECT * FROM olt_cron_runs ORDER BY id DESC LIMIT 10");
        $history = $histStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $cronScriptPath = realpath(__DIR__ . '/../cron/sync_olt.php') ?: (__DIR__ . '/../cron/sync_olt.php');

        return [
            'engineStatus' => $settings['autoSyncEnabled'] ? 'active' : 'paused',
            'serverTime' => date('Y-m-d H:i:s'),
            'settings' => $settings,
            'metrics' => [
                'totalOlts' => $totalOlts,
                'activeOlts' => $activeOlts,
                'syncedInWindow' => $syncedInWindow,
                'needsSync' => $needsSync,
                'totalOnus' => $totalOnus,
                'onlineOnus' => $onlineOnus,
            ],
            'lastRun' => $lastRun,
            'history' => $history,
            'cronCommands' => [
                'linux' => "*/5 * * * * php " . $cronScriptPath . " >> /var/log/mugdho_olt_sync.log 2>&1",
                'windows' => 'php "' . $cronScriptPath . '"',
                'webUrl' => '/cron/sync-olt',
            ],
        ];
    }

    /**
     * Resolve connect port and protocol, honoring target_lan_port when OLT is behind a VPN router forward.
     */
    private static function resolvePortAndProtocol(array $oltDev): array {
        $vendor = strtolower(trim($oltDev['vendor'] ?? 'vsol'));
        $isBdcom = ($vendor === 'bdcom');
        $isBtpon = in_array($vendor, ['btpon', 'tbs', 'ip-com', 'ipcom']);
        $isFocuscom = ($vendor === 'focuscom');
        $isAtop = ($vendor === 'atop');
        $isCdata = in_array($vendor, ['cdata', 'itlink', 'it-link', 'itcom', 'cortina']);
        $targetLanPort = (int)($oltDev['target_lan_port'] ?? 0);

        if ($isBdcom) {
            $webP = (int)($oltDev['web_port'] ?? 0);
            $mgmtP = (int)($oltDev['management_port'] ?? 0);
            if ($webP > 0 || $mgmtP === 2321 || $mgmtP === 80 || $mgmtP === 8080) {
                $port = $webP ?: ($mgmtP ?: 2321);
                $protoPort = $targetLanPort > 0 ? $targetLanPort : $port;
                $proto = ($protoPort == 443) ? 'https' : 'http';
            } else {
                $port = $mgmtP ?: 23;
                $proto = 'telnet';
            }
            return [$port, $proto];
        }

        if ($isCdata) {
            $port = (int)($oltDev['web_port'] ?: ($oltDev['management_port'] ?: 1014));
            $protoPort = $targetLanPort > 0 ? $targetLanPort : $port;
            $proto = ($protoPort == 443) ? 'https' : 'http';
            return [$port, $proto];
        }

        $defaultPort = $isBtpon ? 16148 : ($isFocuscom ? 2322 : ($isAtop ? 2000 : 1010));
        $port = (int)($oltDev['web_port'] ?: ($oltDev['management_port'] ?: $defaultPort));
        $protoPort = $targetLanPort > 0 ? $targetLanPort : $port;
        $proto = ($protoPort == 443) ? 'https' : 'http';
        if ($vendor === 'vsol' && $protoPort != 80) {
            $proto = 'https';
        }
        return [$port, $proto];
    }

    /**
     * Build the right vendor OLT client cleanly for both full sync & ultra-fast single-PON check.
     */
    private static function buildVendorClient(PDO $db, array $oltDev, int $timeout = 12): array {
        $deviceId = (int)$oltDev['network_device_id'];
        $mode = strtolower((string)($oltDev['connection_mode'] ?? 'direct'));
        $ip = ($mode === 'vpn_tunnel' && !empty($oltDev['vpn_ip'])) ? trim((string)$oltDev['vpn_ip']) : trim((string)($oltDev['management_ip'] ?? ''));
        if ($ip === '') {
            return ['error' => 'OLT management IP is missing.'];
        }

        $vendor = strtolower(trim($oltDev['vendor'] ?? 'vsol'));
        $isBdcom = ($vendor === 'bdcom');
        $isBtpon = in_array($vendor, ['btpon', 'tbs', 'ip-com', 'ipcom']);
        $isFocuscom = ($vendor === 'focuscom');
        $isAtop = ($vendor === 'atop');
        $isCdata = in_array($vendor, ['cdata', 'itlink', 'it-link', 'itcom', 'cortina']);

        [$port, $proto] = self::resolvePortAndProtocol($oltDev);

        $user = $oltDev['api_username'] ?: ($isAtop ? 'root' : (($isBdcom || $isFocuscom || $isBtpon || $isCdata) ? 'admin' : 'star'));
        $pass = $oltDev['api_password'] ?: (($isBdcom || $isFocuscom || $isBtpon || $isAtop || $isCdata) ? 'admin' : 'star321');

        $fp = @fsockopen($ip, $port, $errno, $errstr, 2.5);
        if (!$fp && $vendor === 'vsol' && $mode !== 'vpn_tunnel') {
            $altPort = ($port === 443) ? 80 : (($port === 80) ? 443 : 0);
            if ($altPort > 0) {
                $altFp = @fsockopen($ip, $altPort, $errno, $errstr, 2.5);
                if ($altFp) {
                    fclose($altFp);
                    $port = $altPort;
                    $proto = ($port === 443) ? 'https' : 'http';
                    try {
                        $db->prepare("UPDATE network_devices SET web_port = :wp WHERE network_device_id = :did")
                            ->execute(['wp' => $port, 'did' => $deviceId]);
                    } catch (\Throwable $e) {}
                    $fp = true;
                }
            }
        }

        if (!$fp) {
            return ['error' => 'OLT hardware is currently unreachable or offline.'];
        }
        if (is_resource($fp)) {
            fclose($fp);
        }

        if ($isBdcom) {
            $client = ($proto === 'http' || $proto === 'https' || $port === 2321 || $port === 80 || $port === 8080)
                ? new BdcomWebOltClient($ip, $port, $user, $pass, $proto, $timeout)
                : new BdcomOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isCdata) {
            $client = new CdataOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isBtpon) {
            $client = new BtponOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isFocuscom) {
            $client = new FocuscomOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } elseif ($isAtop) {
            $client = new AtopOltClient($ip, $port, $user, $pass, $proto, $timeout);
        } else {
            $client = new VsolOltClient($ip, $port, $user, $pass, $proto, $timeout);
        }

        return ['client' => $client, 'vendor' => $vendor];
    }

    /**
     * Upsert basic ONU telemetry rows into olt_onus and return normalized MACs found.
     */
    private static function upsertOnusBasicBatch(PDO $db, int $tenantId, int $deviceId, array $onus, int $fallbackPon = 1): array {
        self::ensureOltSchema($db);
        $sql = "INSERT INTO olt_onus (tenant_id, network_device_id, pon_port, pon_port_name, onu_id, mac_address, rx_power_dbm, status, uptime, last_sync_at)
                VALUES (:tid, :did, :pon, :pname, :onuid, :mac, :rx, :status, :uptime, NOW())
                ON DUPLICATE KEY UPDATE
                    pon_port = VALUES(pon_port),
                    pon_port_name = VALUES(pon_port_name),
                    onu_id = VALUES(onu_id),
                    rx_power_dbm = VALUES(rx_power_dbm),
                    status = VALUES(status),
                    uptime = VALUES(uptime),
                    last_sync_at = NOW()";
        $stmt = $db->prepare($sql);

        $matchedMacs = [];
        $db->beginTransaction();
        try {
            foreach ($onus as $onu) {
                $mac = trim((string)($onu['macAddress'] ?? ($onu['mac'] ?? '')));
                if ($mac === '') {
                    continue;
                }
                $ponNum = max(1, (int)($onu['ponPort'] ?? $fallbackPon));
                $pName = !empty($onu['ponPortName']) ? (string)$onu['ponPortName'] : (!empty($onu['portName']) ? (string)$onu['portName'] : ("EPON 0/{$ponNum}"));
                $rawRx = $onu['rxPowerDbm'] ?? null;
                $rxDbm = ($rawRx !== null && is_numeric($rawRx)) ? round((float)$rawRx, 2) : null;
                $stmt->execute([
                    'tid' => $tenantId,
                    'did' => $deviceId,
                    'pon' => $ponNum,
                    'pname' => substr($pName, 0, 20),
                    'onuid' => (string)($onu['onuId'] ?? 1),
                    'mac' => substr($mac, 0, 30),
                    'rx' => $rxDbm,
                    'status' => substr((string)($onu['status'] ?? 'online'), 0, 30),
                    'uptime' => !empty($onu['aliveTime']) ? substr((string)$onu['aliveTime'], 0, 60) : (!empty($onu['uptime']) ? substr((string)$onu['uptime'], 0, 60) : null),
                ]);
                $matchedMacs[] = OltLaserHistoryService::normalizeMac($mac);
            }
            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            throw $e;
        }

        return array_values(array_unique(array_filter($matchedMacs)));
    }

    /**
     * Ultra-fast single-PON live refresh (~400-900ms for VSOL Web OLTs).
     * Updates status, rx_power_dbm, uptime and last_sync_at ONLY for ONUs on $ponPort.
     */
    public static function syncSinglePon(PDO $db, array $oltDev, int $ponPort): array {
        $t0 = microtime(true);
        $deviceId = (int)$oltDev['network_device_id'];
        $tenantId = (int)$oltDev['tenant_id'];
        $ponPort = max(1, $ponPort);

        $built = self::buildVendorClient($db, $oltDev, 12);
        if (!empty($built['error']) || empty($built['client'])) {
            return ['success' => false, 'message' => $built['error'] ?? 'OLT unreachable'];
        }

        $client = $built['client'];
        $onus = $client->getOnus($ponPort, true);
        if (empty($onus)) {
            return ['success' => false, 'matchedMacs' => [], 'message' => "Unable to fetch live telemetry for PON {$ponPort}"];
        }

        try {
            $matchedMacs = self::upsertOnusBasicBatch($db, $tenantId, $deviceId, $onus, $ponPort);
        } catch (\Throwable $e) {
            error_log('OLT syncSinglePon DB error: ' . $e->getMessage());
            return ['success' => false, 'message' => 'Service temporarily unavailable.'];
        }

        // Record immediate optical laser snapshot for this PON refresh
        OltLaserHistoryService::recordBatch($db, $tenantId, $deviceId, $onus, 1, 0.15, false);

        return [
            'success' => true,
            'ponPort' => $ponPort,
            'count' => count($onus),
            'matchedMacs' => $matchedMacs,
            'durationMs' => (int)round((microtime(true) - $t0) * 1000),
        ];
    }

    /**
     * Refresh live ONU telemetry for a single customer (~0.5s).
     */
    public static function refreshCustomerOnu(PDO $db, int $tenantId, int $customerId): array {
        $cStmt = $db->prepare("SELECT c.tenant_id AS c_tid, na.username, na.mac_address
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.customer_id = :cid LIMIT 1");
        $cStmt->execute(['cid' => $customerId]);
        $cust = $cStmt->fetch(PDO::FETCH_ASSOC);
        if (!$cust) {
            return ['success' => false, 'message' => 'Customer not found.'];
        }

        $ctid = (int)($cust['c_tid'] ?? $tenantId);
        $targetMac = !empty($cust['mac_address']) ? strtoupper(str_replace(['-', '.', ' '], ':', trim((string)$cust['mac_address']))) : '';
        $targetUser = trim((string)($cust['username'] ?? ''));

        $clauses = [];
        $params = ['tid' => $tenantId, 'ctid' => $ctid];
        if ($targetMac !== '') {
            $clauses[] = "(o.router_mac = :rmac OR o.mac_address = :mmac)";
            $params['rmac'] = $targetMac;
            $params['mmac'] = $targetMac;
        }
        if ($targetUser !== '') {
            $clauses[] = "(o.pppoe_username IS NOT NULL AND LOWER(o.pppoe_username) = LOWER(:uname))";
            $params['uname'] = $targetUser;
        }
        if (empty($clauses)) {
            return ['success' => false, 'message' => 'No MAC or PPPoE mapping found for this subscriber.'];
        }

        $sql = "SELECT o.onu_record_id AS row_id, o.pon_port, o.mac_address AS matched_onu_mac, nd.*
                FROM olt_onus o
                JOIN network_devices nd ON nd.network_device_id = o.network_device_id
                WHERE (o.tenant_id = :tid OR o.tenant_id = :ctid)
                  AND (" . implode(' OR ', $clauses) . ")
                LIMIT 1";
        $st = $db->prepare($sql);
        $st->execute($params);
        $matched = $st->fetch(PDO::FETCH_ASSOC);
        if (!$matched) {
            return ['success' => false, 'message' => 'No linked ONU found for this subscriber yet. Run an OLT sync first.'];
        }

        $pon = (int)($matched['pon_port'] ?? 1);
        $expectedOnuMac = OltLaserHistoryService::normalizeMac($matched['matched_onu_mac'] ?? '');
        $syncRes = self::syncSinglePon($db, $matched, $pon);

        // Cross-PON Auto-Discovery: if ONU was moved from PON $pon to another PON port on the same OLT,
        // scan all PONs on this OLT once (rate-limited to 60s) so the new PON port is detected immediately.
        $foundOnCachedPon = !empty($syncRes['success'])
            && $expectedOnuMac !== ''
            && in_array($expectedOnuMac, $syncRes['matchedMacs'] ?? [], true);

        if (!$foundOnCachedPon) {
            require_once __DIR__ . '/RedisClient.php';
            $did = (int)$matched['network_device_id'];
            $devTid = (int)$matched['tenant_id'];
            $scanCoolKey = "olt:relocate_scan:{$did}";
            $scanCoolFile = __DIR__ . "/../cache/olt_relocate_{$did}.txt";
            if (!RedisClient::cacheGet($scanCoolKey, $scanCoolFile)) {
                RedisClient::cacheSet($scanCoolKey, (string)time(), 60, $scanCoolFile);
                $builtAll = self::buildVendorClient($db, $matched, 20);
                if (empty($builtAll['error']) && !empty($builtAll['client'])) {
                    try {
                        $allOnus = $builtAll['client']->getOnus(null, true);
                        if (!empty($allOnus)) {
                            self::upsertOnusBasicBatch($db, $devTid, $did, $allOnus, $pon);
                            OltLaserHistoryService::recordBatch($db, $devTid, $did, $allOnus, 1, 0.15, false);
                            $syncRes['success'] = true;
                        }
                    } catch (\Throwable $e) {
                        error_log('OLT cross-PON relocation scan warning: ' . $e->getMessage());
                    }
                }
            }
        }

        if (empty($syncRes['success'])) {
            return $syncRes;
        }

        $reStmt = $db->prepare("SELECT o.*, nd.device_name FROM olt_onus o JOIN network_devices nd ON nd.network_device_id = o.network_device_id WHERE o.onu_record_id = :rid LIMIT 1");
        $reStmt->execute(['rid' => (int)$matched['row_id']]);
        $fresh = $reStmt->fetch(PDO::FETCH_ASSOC) ?: $matched;
        $pon = max(1, (int)($fresh['pon_port'] ?? $pon));

        $onuIdFormatted = str_contains((string)$fresh['onu_id'], ':') ? explode(':', (string)$fresh['onu_id'])[1] : $fresh['onu_id'];
        require_once __DIR__ . '/MacVendorService.php';

        $onuObj = [
            'oltId' => isset($fresh['network_device_id']) ? (int)$fresh['network_device_id'] : null,
            'olt' => $fresh['device_name'],
            'onuMac' => $fresh['mac_address'],
            'routerMac' => $fresh['router_mac'] ?? null,
            'ponId' => $fresh['pon_port_name'] . ' (#' . $onuIdFormatted . ')',
            'vlan' => !empty($fresh['vlan_id']) ? (string)$fresh['vlan_id'] : '—',
            'power' => $fresh['rx_power_dbm'] !== null ? $fresh['rx_power_dbm'] . ' dBm' : '—',
            'rxPower' => $fresh['rx_power_dbm'] !== null ? (float)$fresh['rx_power_dbm'] : null,
            'status' => $fresh['status'],
            'uptime' => (!empty($fresh['uptime']) && $fresh['uptime'] !== '00:00:00') ? (string)$fresh['uptime'] : null,
            'distance' => ucfirst((string)$fresh['status']),
            'lastUpdate' => $fresh['last_sync_at'],
            'onuVendor' => !empty($fresh['mac_address']) ? MacVendorService::resolveVendor((string)$fresh['mac_address'], $db) : null,
        ];

        $statusText = strtoupper((string)($fresh['status'] ?? 'unknown'));
        $rxText = $fresh['rx_power_dbm'] !== null ? ($fresh['rx_power_dbm'] . ' dBm') : 'N/A';

        $onuObj['laserHistory'] = OltLaserHistoryService::getCustomerHistory($db, $tenantId, $ctid, $fresh, 15);

        return [
            'success' => true,
            'ponPort' => $pon,
            'elapsedMs' => $syncRes['durationMs'] ?? 0,
            'durationMs' => $syncRes['durationMs'] ?? 0,
            'message' => "Live ONU status: {$statusText} (Rx: {$rxText})",
            'onu' => $onuObj,
            'data' => $onuObj,
        ];
    }

    /**
     * Auto-reconcile PON ports where PPPoE subscribers are currently ONLINE
     * but cached `olt_onus.status` is still OFFLINE (e.g. post load-shedding recovery).
     * Strictly rate-limited with a 5-minute per-PON cooldown so OLT hardware is never overloaded.
     */
    public static function reconcileOnlineMismatchOnus(PDO $db, ?int $tenantId = null, int $maxPons = 3): int {
        require_once __DIR__ . '/RedisClient.php';
        $where = ["o.status = 'offline'", "na.is_online = 1", "nd.device_type = 'olt'", "nd.status NOT IN ('inactive', 'decommissioned')"];
        $params = [];
        if ($tenantId !== null) {
            $where[] = "o.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }
        $sql = "SELECT DISTINCT nd.*, o.pon_port
                FROM olt_onus o
                JOIN network_devices nd ON nd.network_device_id = o.network_device_id
                JOIN customer_network_accounts na ON na.tenant_id = o.tenant_id
                     AND (
                         (o.pppoe_username IS NOT NULL AND LOWER(o.pppoe_username) = LOWER(na.username))
                         OR (o.router_mac IS NOT NULL AND na.mac_address IS NOT NULL AND UPPER(o.router_mac) = UPPER(na.mac_address))
                     )
                WHERE " . implode(' AND ', $where) . "
                LIMIT " . max(1, min(10, $maxPons));

        try {
            $st = $db->prepare($sql);
            $st->execute($params);
            $targets = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {
            return 0;
        }

        $syncedPons = 0;
        foreach ($targets as $row) {
            $did = (int)$row['network_device_id'];
            $pon = max(1, (int)$row['pon_port']);
            $coolKey = "olt:pon_reconcile:{$did}:{$pon}";
            $coolFile = __DIR__ . "/../cache/olt_pon_{$did}_{$pon}.txt";
            if (RedisClient::cacheGet($coolKey, $coolFile)) {
                continue;
            }
            RedisClient::cacheSet($coolKey, (string)time(), 300, $coolFile);
            try {
                $r = self::syncSinglePon($db, $row, $pon);
                if (!empty($r['success'])) {
                    $syncedPons++;
                }
            } catch (\Throwable $e) {}
        }
        return $syncedPons;
    }

    /**
     * Ensures olt_cron_runs table exists
     */
    public static function ensureOltCronSchema(PDO $db): void {
        static $checked = false;
        if ($checked) return;

        try {
            $db->exec("CREATE TABLE IF NOT EXISTS `olt_cron_runs` (
              `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
              `tenant_id` bigint(20) unsigned DEFAULT NULL,
              `trigger_type` enum('scheduled','manual','api') NOT NULL DEFAULT 'scheduled',
              `status` enum('running','completed','failed') NOT NULL DEFAULT 'running',
              `total_olts` int(11) NOT NULL DEFAULT 0,
              `synced_olts` int(11) NOT NULL DEFAULT 0,
              `failed_olts` int(11) NOT NULL DEFAULT 0,
              `skipped_olts` int(11) NOT NULL DEFAULT 0,
              `total_onus` int(11) NOT NULL DEFAULT 0,
              `online_onus` int(11) NOT NULL DEFAULT 0,
              `offline_onus` int(11) NOT NULL DEFAULT 0,
              `duration_ms` int(11) NOT NULL DEFAULT 0,
              `error_summary` text DEFAULT NULL,
              `started_at` datetime NOT NULL,
              `completed_at` datetime DEFAULT NULL,
              PRIMARY KEY (`id`),
              KEY `idx_olt_cron_tenant` (`tenant_id`),
              KEY `idx_olt_cron_status` (`status`),
              KEY `idx_olt_cron_started` (`started_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            $checked = true;
        } catch (\Throwable $e) {
            error_log("Failed to ensure olt_cron_runs table: " . $e->getMessage());
        }
    }

    /**
     * Ensures all modern schema columns exist in olt_onus table
     */
    public static function ensureOltSchema(PDO $db): void {
        static $checked = false;
        if ($checked) return;

        try {
            $colsStmt = $db->query("SHOW COLUMNS FROM olt_onus");
            $existingCols = [];
            while ($c = $colsStmt->fetch(PDO::FETCH_ASSOC)) {
                $existingCols[] = strtolower($c['Field']);
            }

            if (!in_array('router_mac', $existingCols)) {
                $db->exec("ALTER TABLE olt_onus ADD COLUMN router_mac VARCHAR(30) NULL AFTER mac_address");
            }
            if (!in_array('vlan_id', $existingCols)) {
                $db->exec("ALTER TABLE olt_onus ADD COLUMN vlan_id INT NULL AFTER router_mac");
            }
            if (!in_array('pppoe_username', $existingCols)) {
                $db->exec("ALTER TABLE olt_onus ADD COLUMN pppoe_username VARCHAR(100) NULL AFTER vlan_id");
            }
            if (!in_array('uptime', $existingCols)) {
                $db->exec("ALTER TABLE olt_onus ADD COLUMN uptime VARCHAR(60) NULL AFTER status");
            }
            $checked = true;
        } catch (\Throwable $e) {
            error_log("Failed to auto-migrate olt_onus table: " . $e->getMessage());
        }
    }
}

