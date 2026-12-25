<?php
/**
 * Mugdho ISP SaaS - OLT ONU 15-Day Optical Laser History Service
 *
 * Stores deduplicated optical Rx power (dBm) & online/offline snapshots
 * during OLT cron/manual syncs and single-ONU Live Checks, retaining 16 days
 * of rolling history for fast 15-day customer profile diagnostics.
 */

class OltLaserHistoryService {
    private static bool $schemaEnsured = false;

    public const DEFAULT_RETENTION_DAYS = 16;

    public static function ensureTable(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }
        $markerFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_laser_hist_v1.ok';
        if (@file_exists($markerFile)) {
            self::$schemaEnsured = true;
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `olt_onu_laser_history` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `network_device_id` bigint(20) unsigned NOT NULL,
            `pon_port` int(11) NOT NULL DEFAULT 1,
            `mac_address` varchar(30) NOT NULL,
            `rx_power_dbm` decimal(5,2) DEFAULT NULL,
            `status` varchar(30) NOT NULL DEFAULT 'online',
            `recorded_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_laser_hist_lookup` (`tenant_id`, `network_device_id`, `mac_address`, `recorded_at`),
            KEY `idx_laser_hist_mac_time` (`tenant_id`, `mac_address`, `recorded_at`),
            KEY `idx_laser_hist_recorded` (`recorded_at`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        self::$schemaEnsured = true;
        @file_put_contents($markerFile, (string)time());
    }

    public static function normalizeMac(?string $mac): string {
        return strtoupper(str_replace(['-', '.', ' '], ':', trim((string)$mac)));
    }

    /**
     * Record a batch of ONU readings with smart deduplication so frequent OLT polling
     * does not bloat the table while still capturing all status transitions, signal shifts,
     * and periodic snapshots.
     */
    public static function recordBatch(
        PDO $db,
        int $tenantId,
        int $deviceId,
        array $onus,
        int $minIntervalMinutes = 30,
        float $rxDeltaThreshold = 0.40,
        bool $pruneOld = false
    ): int {
        if ($tenantId <= 0 || $deviceId <= 0 || empty($onus)) {
            return 0;
        }

        self::ensureTable($db);

        // Fetch latest sample per MAC for this OLT within the last 2 days in one query
        $latestByMac = [];
        try {
            $stmtLatest = $db->prepare("
                SELECT h.mac_address, h.rx_power_dbm, h.status, UNIX_TIMESTAMP(h.recorded_at) AS ts
                FROM olt_onu_laser_history h
                INNER JOIN (
                    SELECT mac_address, MAX(id) AS max_id
                    FROM olt_onu_laser_history
                    WHERE tenant_id = :tid
                      AND network_device_id = :did
                      AND recorded_at >= DATE_SUB(NOW(), INTERVAL 2 DAY)
                    GROUP BY mac_address
                ) latest ON latest.max_id = h.id
            ");
            $stmtLatest->execute(['tid' => $tenantId, 'did' => $deviceId]);
            foreach ($stmtLatest->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $m = self::normalizeMac($row['mac_address'] ?? '');
                if ($m !== '') {
                    $latestByMac[$m] = [
                        'rx' => $row['rx_power_dbm'] !== null ? (float)$row['rx_power_dbm'] : null,
                        'status' => strtolower(trim((string)($row['status'] ?? 'online'))),
                        'ts' => (int)($row['ts'] ?? 0),
                    ];
                }
            }
        } catch (\Throwable $e) {
            error_log('OltLaserHistoryService::recordBatch latest lookup warning: ' . $e->getMessage());
        }

        $nowTs = time();
        $minIntervalSec = max(30, $minIntervalMinutes * 60);
        $rowsToInsert = [];

        foreach ($onus as $onu) {
            $rawMac = (string)($onu['macAddress'] ?? ($onu['mac'] ?? ($onu['mac_address'] ?? '')));
            $mac = self::normalizeMac($rawMac);
            if ($mac === '') {
                continue;
            }

            $ponPort = max(1, (int)($onu['ponPort'] ?? ($onu['pon_port'] ?? 1)));
            $rawRx = $onu['rxPowerDbm'] ?? ($onu['rx_power_dbm'] ?? null);
            $rx = ($rawRx !== null && is_numeric($rawRx)) ? round((float)$rawRx, 2) : null;
            $status = strtolower(trim((string)($onu['status'] ?? 'online')));
            if ($status === '') {
                $status = 'online';
            }
            $status = substr($status, 0, 30);

            // Offline ONUs often report 0.00 or null dBm; normalize 0.00 to null for offline ONUs
            if ($status !== 'online' && $rx !== null && abs($rx) < 0.001) {
                $rx = null;
            }

            $prev = $latestByMac[$mac] ?? null;
            $shouldInsert = false;

            if ($prev === null) {
                $shouldInsert = true;
            } elseif ($prev['status'] !== $status) {
                $shouldInsert = true;
            } elseif (($nowTs - $prev['ts']) >= $minIntervalSec) {
                $shouldInsert = true;
            } elseif (($prev['rx'] === null) !== ($rx === null)) {
                $shouldInsert = true;
            } elseif ($prev['rx'] !== null && $rx !== null && abs($rx - $prev['rx']) >= $rxDeltaThreshold) {
                $shouldInsert = true;
            }

            if ($shouldInsert) {
                $rowsToInsert[] = [$tenantId, $deviceId, $ponPort, substr($mac, 0, 30), $rx, $status];
                // Update in-memory map in case duplicate MAC appears in same batch
                $latestByMac[$mac] = ['rx' => $rx, 'status' => $status, 'ts' => $nowTs];
            }
        }

        $inserted = 0;
        if (!empty($rowsToInsert)) {
            try {
                foreach (array_chunk($rowsToInsert, 250) as $chunk) {
                    $placeholders = [];
                    $bindings = [];
                    foreach ($chunk as $r) {
                        $placeholders[] = '(?, ?, ?, ?, ?, ?, NOW())';
                        array_push($bindings, $r[0], $r[1], $r[2], $r[3], $r[4], $r[5]);
                    }
                    $sql = 'INSERT INTO olt_onu_laser_history (tenant_id, network_device_id, pon_port, mac_address, rx_power_dbm, status, recorded_at) VALUES '
                        . implode(', ', $placeholders);
                    $db->prepare($sql)->execute($bindings);
                    $inserted += count($chunk);
                }
            } catch (\Throwable $e) {
                error_log('OltLaserHistoryService::recordBatch insert warning: ' . $e->getMessage());
            }
        }

        if ($pruneOld) {
            self::pruneOldRecords($db, self::DEFAULT_RETENTION_DAYS);
        }

        return $inserted;
    }

    /**
     * Seed one baseline point from the current olt_onus snapshot if no history rows exist yet
     * so already-synced customers immediately show their latest known reading.
     */
    public static function seedInitialPointIfMissing(PDO $db, array $matchedOnu): void {
        $tenantId = (int)($matchedOnu['tenant_id'] ?? 0);
        $deviceId = (int)($matchedOnu['network_device_id'] ?? 0);
        $mac = self::normalizeMac($matchedOnu['mac_address'] ?? '');
        if ($tenantId <= 0 || $deviceId <= 0 || $mac === '') {
            return;
        }

        try {
            self::ensureTable($db);
            $chk = $db->prepare('SELECT 1 FROM olt_onu_laser_history WHERE tenant_id = :tid AND network_device_id = :did AND mac_address = :mac LIMIT 1');
            $chk->execute(['tid' => $tenantId, 'did' => $deviceId, 'mac' => $mac]);
            if ($chk->fetchColumn()) {
                return;
            }

            $status = strtolower(trim((string)($matchedOnu['status'] ?? 'online'))) ?: 'online';
            $rawRx = $matchedOnu['rx_power_dbm'] ?? null;
            $rx = ($rawRx !== null && is_numeric($rawRx)) ? round((float)$rawRx, 2) : null;
            if ($status !== 'online' && $rx !== null && abs($rx) < 0.001) {
                $rx = null;
            }
            $recordedAt = !empty($matchedOnu['last_sync_at']) ? (string)$matchedOnu['last_sync_at'] : date('Y-m-d H:i:s');

            $ins = $db->prepare('INSERT INTO olt_onu_laser_history (tenant_id, network_device_id, pon_port, mac_address, rx_power_dbm, status, recorded_at) VALUES (:tid, :did, :pon, :mac, :rx, :st, :rec)');
            $ins->execute([
                'tid' => $tenantId,
                'did' => $deviceId,
                'pon' => max(1, (int)($matchedOnu['pon_port'] ?? 1)),
                'mac' => substr($mac, 0, 30),
                'rx' => $rx,
                'st' => substr($status, 0, 30),
                'rec' => $recordedAt,
            ]);
        } catch (\Throwable $e) {
            error_log('OltLaserHistoryService::seedInitialPointIfMissing warning: ' . $e->getMessage());
        }
    }

    /**
     * Prune records older than retention window in bounded batches.
     */
    public static function pruneOldRecords(PDO $db, int $retentionDays = self::DEFAULT_RETENTION_DAYS): int {
        $days = max(15, $retentionDays);
        try {
            $stmt = $db->prepare("DELETE FROM olt_onu_laser_history WHERE recorded_at < DATE_SUB(NOW(), INTERVAL {$days} DAY) LIMIT 5000");
            $stmt->execute();
            return $stmt->rowCount();
        } catch (\Throwable $e) {
            error_log('OltLaserHistoryService::pruneOldRecords warning: ' . $e->getMessage());
            return 0;
        }
    }

    /**
     * Return 15-day (or N-day) daily aggregation + recent timeline samples for a customer's ONU.
     */
    public static function getCustomerHistory(
        PDO $db,
        int $tenantId,
        int $customerTenantId,
        array $matchedOnu,
        int $days = 15
    ): array {
        $days = max(1, min(30, $days));
        self::ensureTable($db);

        $mac = self::normalizeMac($matchedOnu['mac_address'] ?? '');

        $currentRawRx = $matchedOnu['rx_power_dbm'] ?? ($matchedOnu['rxPower'] ?? null);
        $currentStatus = strtolower(trim((string)($matchedOnu['status'] ?? 'offline')));
        $currentRx = ($currentRawRx !== null && is_numeric($currentRawRx)) ? round((float)$currentRawRx, 2) : null;
        if ($currentStatus !== 'online' && $currentRx !== null && abs($currentRx) < 0.001) {
            $currentRx = null;
        }

        if ($mac === '') {
            return self::emptyHistory($days, $currentRx, $currentStatus);
        }

        $params = [
            'tid' => $tenantId,
            'ctid' => $customerTenantId,
            'mac' => $mac,
        ];

        $stmt = $db->prepare("
            SELECT pon_port, rx_power_dbm, status, recorded_at
            FROM olt_onu_laser_history
            WHERE (tenant_id = :tid OR tenant_id = :ctid)
              AND mac_address = :mac
              AND recorded_at >= DATE_SUB(CURDATE(), INTERVAL " . ($days - 1) . " DAY)
            ORDER BY recorded_at ASC, id ASC
            LIMIT 1200
        ");
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        if (empty($rows)) {
            return self::emptyHistory($days, $currentRx, $currentStatus);
        }

        // Pre-populate full N-day calendar buckets
        $dailyBuckets = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $d = date('Y-m-d', strtotime("-{$i} days"));
            $dailyBuckets[$d] = [
                'date' => $d,
                'label' => date('d M', strtotime($d)),
                'rxValues' => [],
                'latestRx' => null,
                'samples' => 0,
                'onlineCount' => 0,
                'offlineCount' => 0,
                'lastStatus' => null,
            ];
        }

        $validRxAll = [];
        $onlineSamples = 0;
        $offlineSamples = 0;
        $samples = [];

        foreach ($rows as $r) {
            $recAt = (string)$r['recorded_at'];
            $dateKey = substr($recAt, 0, 10);
            $st = strtolower(trim((string)($r['status'] ?? 'online')));
            $rxVal = ($r['rx_power_dbm'] !== null && is_numeric($r['rx_power_dbm'])) ? round((float)$r['rx_power_dbm'], 2) : null;
            if ($st !== 'online' && $rxVal !== null && abs($rxVal) < 0.001) {
                $rxVal = null;
            }
            $isValidSignal = ($rxVal !== null && abs($rxVal) >= 0.001);

            if ($st === 'online') {
                $onlineSamples++;
            } else {
                $offlineSamples++;
            }

            if ($isValidSignal) {
                $validRxAll[] = $rxVal;
            }

            if (isset($dailyBuckets[$dateKey])) {
                $dailyBuckets[$dateKey]['samples']++;
                if ($st === 'online') {
                    $dailyBuckets[$dateKey]['onlineCount']++;
                } else {
                    $dailyBuckets[$dateKey]['offlineCount']++;
                }
                $dailyBuckets[$dateKey]['lastStatus'] = $st;
                if ($isValidSignal) {
                    $dailyBuckets[$dateKey]['rxValues'][] = $rxVal;
                    $dailyBuckets[$dateKey]['latestRx'] = $rxVal;
                }
            }

            $samples[] = [
                'recordedAt' => $recAt,
                'label' => date('d M H:i', strtotime($recAt)),
                'rxPower' => $isValidSignal ? $rxVal : null,
                'status' => $st,
                'ponPort' => (int)($r['pon_port'] ?? 1),
            ];
        }

        $daily = [];
        foreach ($dailyBuckets as $bucket) {
            $vals = $bucket['rxValues'];
            $cnt = count($vals);
            $daily[] = [
                'date' => $bucket['date'],
                'label' => $bucket['label'],
                'avgRx' => $cnt > 0 ? round(array_sum($vals) / $cnt, 2) : null,
                'minRx' => $cnt > 0 ? min($vals) : null,
                'maxRx' => $cnt > 0 ? max($vals) : null,
                'latestRx' => $bucket['latestRx'],
                'samples' => $bucket['samples'],
                'onlineCount' => $bucket['onlineCount'],
                'offlineCount' => $bucket['offlineCount'],
                'status' => $bucket['lastStatus'],
            ];
        }

        // Keep most recent 240 timeline points for crisp UI rendering
        if (count($samples) > 240) {
            $samples = array_slice($samples, -240);
        }

        $totalSamples = count($rows);
        $validCount = count($validRxAll);

        return [
            'days' => $days,
            'summary' => [
                'currentRx' => $currentRx,
                'currentStatus' => $currentStatus ?: null,
                'minRx' => $validCount > 0 ? min($validRxAll) : null,
                'maxRx' => $validCount > 0 ? max($validRxAll) : null,
                'avgRx' => $validCount > 0 ? round(array_sum($validRxAll) / $validCount, 2) : null,
                'totalSamples' => $totalSamples,
                'onlineSamples' => $onlineSamples,
                'offlineSamples' => $offlineSamples,
                'uptimePercent' => $totalSamples > 0 ? round(($onlineSamples / $totalSamples) * 100, 1) : null,
                'firstRecordedAt' => $rows[0]['recorded_at'] ?? null,
                'lastRecordedAt' => $rows[$totalSamples - 1]['recorded_at'] ?? null,
            ],
            'daily' => $daily,
            'samples' => $samples,
        ];
    }

    private static function emptyHistory(int $days, ?float $currentRx, string $currentStatus): array {
        $daily = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $d = date('Y-m-d', strtotime("-{$i} days"));
            $daily[] = [
                'date' => $d,
                'label' => date('d M', strtotime($d)),
                'avgRx' => null,
                'minRx' => null,
                'maxRx' => null,
                'latestRx' => null,
                'samples' => 0,
                'onlineCount' => 0,
                'offlineCount' => 0,
                'status' => null,
            ];
        }

        return [
            'days' => $days,
            'summary' => [
                'currentRx' => $currentRx,
                'currentStatus' => $currentStatus ?: null,
                'minRx' => null,
                'maxRx' => null,
                'avgRx' => null,
                'totalSamples' => 0,
                'onlineSamples' => 0,
                'offlineSamples' => 0,
                'uptimePercent' => null,
                'firstRecordedAt' => null,
                'lastRecordedAt' => null,
            ],
            'daily' => $daily,
            'samples' => [],
        ];
    }
}
