<?php
/**
 * Mugdho ISP SaaS - Customers Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/TenantSequenceService.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
require_once __DIR__ . '/../lib/RedisClient.php';

class CustomersController {
    private static function normalizeCustomerCategory(?string $raw, array $meta = []): string {
        $cand = strtolower(trim((string)($raw
            ?? ($meta['clientCategory'] ?? null)
            ?? ($meta['customer_category'] ?? null)
            ?? ($meta['customer_type'] ?? null)
            ?? ($meta['type'] ?? ''))));
        if ($cand === '' && !empty($meta['is_vip']) && filter_var($meta['is_vip'], FILTER_VALIDATE_BOOLEAN)) {
            $cand = 'vip';
        } elseif ($cand === '' && !empty($meta['is_free']) && filter_var($meta['is_free'], FILTER_VALIDATE_BOOLEAN)) {
            $cand = 'free';
        }
        return in_array($cand, ['prepaid', 'postpaid', 'vip', 'free'], true) ? $cand : 'prepaid';
    }

    public static function index(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
        $limit = isset($_GET['limit']) ? max(1, min(100000, (int)$_GET['limit'])) : 20;
        $offset = ($page - 1) * $limit;

        $where = [];
        $params = [];
        if ($tenantId !== null) {
            $where[] = "c.tenant_id = :tid";
            $params['tid'] = $tenantId;
        } elseif (($user['role'] ?? '') !== 'saas_admin') {
            Response::error('Tenant context required', 403);
        }

        // Filter: type (online, offline, suspended, expired, expiring-soon, left)
        $rawType = strtolower(trim((string)($_GET['type'] ?? 'all')));
        $rawStatus = strtolower(trim((string)($_GET['status'] ?? '')));
        $hasSearch = trim((string)($_GET['search'] ?? '')) !== '';

        $isFreeSql = QueryHelper::freeCategorySql('c');

        if (!empty($_GET['type'])) {
            $type = $rawType;
            if ($type === 'online') {
                $where[] = "na.is_online = 1";
            } elseif ($type === 'offline') {
                $where[] = "(na.is_online = 0 OR na.is_online IS NULL)";
            } elseif ($type === 'suspended') {
                $where[] = "c.status = 'suspended' AND (COALESCE(c.billing_status, '') != 'Expired' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW()))";
            } elseif ($type === 'expired') {
                $where[] = "NOT {$isFreeSql} AND (c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW())) AND c.status != 'cancelled' AND c.status != 'terminated'";
            } elseif ($type === 'expiring-soon') {
                $where[] = "c.status = 'active' AND NOT {$isFreeSql} AND cs.expires_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 7 DAY)";
            } elseif ($type === 'left') {
                $where[] = "(c.status IN ('cancelled', 'terminated') OR c.billing_status = 'Left')";
            } elseif ($type === 'vip') {
                $where[] = "(c.customer_category = 'vip' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.clientCategory'))) = 'vip' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_vip'))) = 'true')";
            } elseif ($type === 'free') {
                $where[] = $isFreeSql;
            }
        }

        // Exclude Left/cancelled customers from default lists (All, Offline, VIP, Free, etc.) unless searching or explicitly viewing Left
        if (!$hasSearch && $rawType !== 'left' && !in_array($rawStatus, ['left', 'cancelled', 'terminated'], true)) {
            $where[] = "c.status NOT IN ('cancelled', 'terminated') AND COALESCE(c.billing_status, '') != 'Left'";
        }

        // Filter: status
        if (!empty($_GET['status']) && $_GET['status'] !== 'all') {
            $status = trim($_GET['status']);
            if (strcasecmp($status, 'expired') === 0) {
                $where[] = "NOT {$isFreeSql} AND (c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW())) AND c.status != 'cancelled' AND c.status != 'terminated'";
            } elseif ($status === 'suspended') {
                $where[] = "c.status = 'suspended' AND (COALESCE(c.billing_status, '') != 'Expired' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW()))";
            } elseif ($status === 'active') {
                $where[] = "c.status = 'active' AND ({$isFreeSql} OR (COALESCE(c.billing_status, '') != 'Expired' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW())))";
            } elseif (strcasecmp($status, 'free') === 0) {
                $where[] = $isFreeSql;
            } elseif (strcasecmp($status, 'due') === 0) {
                $where[] = "(c.billing_status = 'Due' OR EXISTS (SELECT 1 FROM invoices inv_chk WHERE inv_chk.customer_id = c.customer_id AND inv_chk.status = 'pending' AND inv_chk.balance_due > 0))";
            } elseif (in_array($status, ['Paid', 'Left', 'Suspended', 'Pending'])) {
                $where[] = "c.billing_status = :bstatus";
                $params['bstatus'] = $status;
            } else {
                $where[] = "c.status = :status";
                $params['status'] = $status;
            }
        }

        // Filter: search
        if (!empty($_GET['search'])) {
            $search = '%' . trim($_GET['search']) . '%';
            $where[] = "(c.full_name LIKE :s1 OR c.phone LIKE :s2 OR c.customer_code LIKE :s3 OR na.username LIKE :s4)";
            $params['s1'] = $search;
            $params['s2'] = $search;
            $params['s3'] = $search;
            $params['s4'] = $search;
        }

        // Filter: ownerId (Reseller / Agent filter) with IDOR Protection
        if (!empty($_GET['ownerId'])) {
            $targetOwnerId = (int)$_GET['ownerId'];
            if (!HierarchySecurityService::canAccessUser((int)$user['user_id'], $targetOwnerId)) {
                Response::error("Access Denied: You do not have permission to filter by user #{$targetOwnerId}", 403);
            }
            $where[] = "c.owner_id = :ownerId";
            $params['ownerId'] = $targetOwnerId;
        }

        // Filter: serverId (network_device_id)
        if (isset($_GET['serverId']) && $_GET['serverId'] !== '' && $_GET['serverId'] !== 'all') {
            $srvVal = (string)$_GET['serverId'];
            if ($srvVal === 'unassigned' || $srvVal === '0' || $srvVal === 'none') {
                $where[] = "(cs.network_device_id IS NULL OR cs.network_device_id = 0 OR cs.network_device_id NOT IN (SELECT network_device_id FROM network_devices WHERE tenant_id = :tid_nd))";
                $params['tid_nd'] = $tenantId;
            } else {
                $where[] = "(cs.network_device_id = :srvId OR na.network_device_id = :srvId2)";
                $params['srvId'] = $srvVal;
                $params['srvId2'] = $srvVal;
            }
        }

        // Filter: area
        if (!empty($_GET['area']) && $_GET['area'] !== 'all') {
            $where[] = "JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')) = :areaId";
            $params['areaId'] = $_GET['area'];
        }

        // Strict Downward-Only Access Control via Materialized Path
        $callerId = (int)$user['user_id'];
        $scope = HierarchySecurityService::getDownwardScopeClause($callerId, null, 'c', 'u');
        if (!empty($scope['whereSql'])) {
            $where[] = $scope['whereSql'];
            $params = array_merge($params, $scope['params']);
        }

        $whereSql = implode(' AND ', $where);

        // Count total
        $countStmt = $db->prepare("SELECT COUNT(DISTINCT c.customer_id) as total 
            FROM customers c 
            LEFT JOIN users u ON u.user_id = c.owner_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id 
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        // Query data with joins
        $query = "SELECT 
            c.customer_id,
            c.customer_code,
            c.customer_category,
            c.metadata,
            c.full_name,
            c.phone,
            c.email,
            c.status,
            c.billing_status as raw_billing_status,
            c.installation_address,
            c.connection_date,
            c.created_at,
            c.owner_id,
            c.owner_path,
            na.username,
            na.password,
            COALESCE(cs.protocol, na.protocol, ap.protocol, 'pppoe') as protocol,
            na.is_online as online_status,
            na.current_ip as ip_address,
            na.mac_address,
            na.uptime_seconds,
            na.upload_bytes,
            na.download_bytes,
            na.last_offline_at,
            na.last_disconnect_reason,
            COALESCE(ap.profile_name, '30Mbps') as package_name,
            COALESCE(ap.price, 500.00) as package_price,
            cs.expires_at as expiry_date,
            cs.billing_cycle,
            nd.device_name as server_name,
            sa.name as area_name,
            sub.name as sub_area_name,
            u.username as owner_username,
            u.first_name as owner_first_name,
            u.last_name as owner_last_name,
            COALESCE(u.role, c.owner_role, 'isp_admin') as owner_role,
            t.tenant_name
            FROM customers c
            LEFT JOIN tenants t ON t.tenant_id = c.tenant_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN network_devices nd ON nd.network_device_id = cs.network_device_id
            LEFT JOIN service_areas sa ON sa.service_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')) AS UNSIGNED)
            LEFT JOIN sub_areas sub ON sub.sub_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.sub_area_id')) AS UNSIGNED)
            LEFT JOIN users u ON u.user_id = c.owner_id
            WHERE {$whereSql}
            ORDER BY c.customer_id DESC
            LIMIT :lim OFFSET :off";

        try {
            $stmt = $db->prepare($query);
            foreach ($params as $k => $v) {
                $stmt->bindValue(str_starts_with((string)$k, ':') ? $k : (':' . $k), $v);
            }
            $stmt->bindValue(':lim', (int)$limit, PDO::PARAM_INT);
            $stmt->bindValue(':off', (int)$offset, PDO::PARAM_INT);
            $stmt->execute();
            $rows = $stmt->fetchAll();
        } catch (\PDOException $pe) {
            // Defensive recovery if column na.last_disconnect_reason is missing on remote database
            if (str_contains($pe->getMessage(), 'last_disconnect_reason')) {
                try {
                    $db->exec("ALTER TABLE `customer_network_accounts` ADD COLUMN IF NOT EXISTS `last_disconnect_reason` VARCHAR(100) DEFAULT NULL");
                } catch (\Throwable $ignored) {}
                $fallbackQuery = str_replace('na.last_disconnect_reason,', 'NULL as last_disconnect_reason,', $query);
                $stmt = $db->prepare($fallbackQuery);
                foreach ($params as $k => $v) {
                    $stmt->bindValue(str_starts_with((string)$k, ':') ? $k : (':' . $k), $v);
                }
                $stmt->bindValue(':lim', (int)$limit, PDO::PARAM_INT);
                $stmt->bindValue(':off', (int)$offset, PDO::PARAM_INT);
                $stmt->execute();
                $rows = $stmt->fetchAll();
            } else {
                throw $pe;
            }
        }

        QueryHelper::enrichCustomerBillingMeta($db, $rows);

        // Batch-enrich OLT / PON / Optical Rx (Laser) from olt_onus in a single query
        $onuByUser = [];
        $onuByMac = [];
        try {
            if (!empty($rows)) {
                $usernames = [];
                $macs = [];
                foreach ($rows as $r) {
                    $uName = strtolower(trim((string)($r['username'] ?? '')));
                    if ($uName !== '') {
                        $usernames[$uName] = true;
                    }
                    $macClean = strtoupper(str_replace(['-', '.', ' '], ':', trim((string)($r['mac_address'] ?? ''))));
                    if ($macClean !== '') {
                        $macs[$macClean] = true;
                    }
                }

                $conds = [];
                $onuParams = [];
                $idx = 0;
                if (!empty($usernames)) {
                    $uPh = [];
                    foreach (array_keys($usernames) as $uVal) {
                        $k = 'ou_' . ($idx++);
                        $uPh[] = ':' . $k;
                        $onuParams[$k] = $uVal;
                    }
                    $conds[] = 'LOWER(o.pppoe_username) IN (' . implode(',', $uPh) . ')';
                }
                if (!empty($macs)) {
                    $mPh = [];
                    foreach (array_keys($macs) as $mVal) {
                        $k1 = 'om_' . ($idx++);
                        $mPh[] = ':' . $k1;
                        $onuParams[$k1] = $mVal;
                    }
                    $inList = implode(',', $mPh);
                    $conds[] = "(UPPER(o.mac_address) IN ({$inList}) OR UPPER(o.router_mac) IN ({$inList}))";
                }

                if (!empty($conds)) {
                    $tenantFilter = '';
                    if ($tenantId !== null) {
                        $tenantFilter = 'o.tenant_id = :onu_tid AND ';
                        $onuParams['onu_tid'] = $tenantId;
                    }
                    $onuSql = "SELECT o.network_device_id, o.pon_port, o.pon_port_name, o.onu_id, o.mac_address, o.router_mac, o.pppoe_username, o.rx_power_dbm, o.status, nd.device_name
                        FROM olt_onus o
                        JOIN network_devices nd ON nd.network_device_id = o.network_device_id
                        WHERE {$tenantFilter}(" . implode(' OR ', $conds) . ")";
                    $onuStmt = $db->prepare($onuSql);
                    $onuStmt->execute($onuParams);
                    foreach ($onuStmt->fetchAll(PDO::FETCH_ASSOC) as $oRow) {
                        $uKey = strtolower(trim((string)($oRow['pppoe_username'] ?? '')));
                        if ($uKey !== '' && !isset($onuByUser[$uKey])) {
                            $onuByUser[$uKey] = $oRow;
                        }
                        foreach (['mac_address', 'router_mac'] as $mCol) {
                            $mKey = strtoupper(trim((string)($oRow[$mCol] ?? '')));
                            if ($mKey !== '' && !isset($onuByMac[$mKey])) {
                                $onuByMac[$mKey] = $oRow;
                            }
                        }
                    }
                }
            }
        } catch (\Throwable $ignored) {}

        $now = time();
        $isHidePassword = HierarchySecurityService::hasPermission($callerId, 'hide_customer_password');
        $formatted = array_map(function($row) use ($now, $callerId, $isHidePassword, $onuByUser, $onuByMac) {
            $rowMeta = json_decode((string)($row['metadata'] ?? '{}'), true) ?: [];
            $custCategory = self::normalizeCustomerCategory($row['customer_category'] ?? null, $rowMeta);
            $expiresAtTs = !empty($row['expiry_date']) ? strtotime($row['expiry_date']) : null;
            $dueAmount = (float)($row['balance_due'] ?? 0);
            $isExpired = ($custCategory !== 'free') && (strcasecmp($row['raw_billing_status'] ?? '', 'expired') === 0 || ($expiresAtTs !== null && $expiresAtTs < $now));

            if ($row['status'] === 'cancelled' || $row['status'] === 'terminated') {
                $billingStatus = 'Left';
            } elseif ($isExpired) {
                // Subscription validity ended -> Always Expired!
                $billingStatus = 'Expired';
            } elseif ($row['status'] === 'suspended') {
                // Manually suspended while still within validity
                $billingStatus = 'Suspended';
            } elseif ($dueAmount > 0 || strcasecmp($row['raw_billing_status'] ?? '', 'due') === 0) {
                $billingStatus = 'Due';
            } else {
                $billingStatus = 'Paid';
            }

            $collectorName = trim(($row['last_collector_first_name'] ?? '') . ' ' . ($row['last_collector_last_name'] ?? ''));
            $rechargedBy = null;
            if ($collectorName || !empty($row['last_collector_username'])) {
                $label = $collectorName ?: $row['last_collector_username'];
                $rechargedBy = "Recharged by: {$label}";
            } elseif (!empty($row['tx_method'])) {
                $rechargedBy = "Paid via " . ucfirst($row['tx_method']);
            }

            $balance = $dueAmount > 0 ? -$dueAmount : 0.0;
            $ownerRoleLower = strtolower((string)($row['owner_role'] ?? 'isp_admin'));
            $isResellerOwner = in_array($ownerRoleLower, ['reseller', 'sub_reseller', 'dealer', 'agent'], true);
            $ownerFullName = trim(($row['owner_first_name'] ?? '') . ' ' . ($row['owner_last_name'] ?? ''));
            $ownerDisplayName = $isResellerOwner
                ? ($ownerFullName ?: ($row['owner_username'] ?? 'Reseller'))
                : (trim((string)($row['tenant_name'] ?? '')) ?: ($ownerFullName ?: ($row['owner_username'] ?? 'ISP Admin')));
            $isDirect = ((int)($row['owner_id'] ?? 0) === $callerId);

            $uLookup = strtolower(trim((string)($row['username'] ?? '')));
            $mLookup = strtoupper(str_replace(['-', '.', ' '], ':', trim((string)($row['mac_address'] ?? ''))));
            $matchedOnu = ($uLookup !== '' && isset($onuByUser[$uLookup]))
                ? $onuByUser[$uLookup]
                : (($mLookup !== '' && isset($onuByMac[$mLookup])) ? $onuByMac[$mLookup] : null);
            $onuIdShort = $matchedOnu
                ? (str_contains((string)($matchedOnu['onu_id'] ?? ''), ':') ? explode(':', (string)$matchedOnu['onu_id'])[1] : (string)($matchedOnu['onu_id'] ?? ''))
                : null;
            $ponLabel = $matchedOnu
                ? trim((string)($matchedOnu['pon_port_name'] ?: ('PON ' . ($matchedOnu['pon_port'] ?? '')))) . ($onuIdShort ? " (#{$onuIdShort})" : '')
                : null;

            return [
                'customer_id' => (string)$row['customer_id'],
                'customer_code' => $row['customer_code'],
                'customerId' => (string)$row['customer_id'],
                'customerCode' => $row['customer_code'],
                'customer_category' => $custCategory,
                'clientCategory' => $custCategory,
                'customerCategory' => $custCategory,
                'is_vip' => ($custCategory === 'vip'),
                'is_free' => ($custCategory === 'free'),
                'full_name' => $row['full_name'],
                'fullName' => $row['full_name'],
                'phone' => $row['phone'],
                'mobile' => $row['phone'],
                'email' => $row['email'],
                'username' => $row['username'],
                'password' => $isHidePassword ? '••••••••' : ($row['password'] ?? ''),
                'status' => $isExpired ? 'expired' : $row['status'],
                'billing_status' => $billingStatus,
                'billingStatus' => $billingStatus,
                'account_status' => $isExpired ? 'expired' : $row['status'],
                'connection_date' => $row['connection_date'],
                'connectionDate' => $row['connection_date'],
                'online_status' => (bool)$row['online_status'],
                'ip_address' => $row['ip_address'],
                'mac_address' => $row['mac_address'],
                'uptime_seconds' => (int)($row['uptime_seconds'] ?? 0),
                'upload_bytes' => (int)($row['upload_bytes'] ?? 0),
                'download_bytes' => (int)($row['download_bytes'] ?? 0),
                'last_offline_at' => $row['last_offline_at'],
                'last_logout_at' => $row['last_offline_at'],
                'last_disconnect_reason' => $row['last_disconnect_reason'],
                'protocol' => strtoupper($row['protocol'] ?: 'PPPoE'),
                'package_name' => $row['package_name'],
                'packageName' => $row['package_name'],
                'package_price' => (float)$row['package_price'],
                'packagePrice' => (float)$row['package_price'],
                'bill_amount' => (float)$row['package_price'],
                'billAmount' => (float)$row['package_price'],
                'balance' => $balance,
                'balance_due' => $dueAmount,
                'balanceDue' => $dueAmount,
                'expiry_date' => ($custCategory === 'free' ? null : $row['expiry_date']),
                'expiryDate' => ($custCategory === 'free' ? null : $row['expiry_date']),
                'billing_cycle' => $row['billing_cycle'] ?: 'monthly',
                'billingCycle' => $row['billing_cycle'] ?: 'monthly',
                'last_payment_date' => $row['last_payment_date'],
                'lastPaymentDate' => $row['last_payment_date'],
                'last_payment_by' => $rechargedBy,
                'lastPaymentBy' => $rechargedBy,
                'server_name' => $row['server_name'],
                'area_name' => $row['area_name'],
                'sub_area_name' => $row['sub_area_name'],
                'owner_id' => $row['owner_id'] ? (string)$row['owner_id'] : null,
                'ownerId' => $row['owner_id'] ? (string)$row['owner_id'] : null,
                'owner_name' => $ownerDisplayName,
                'ownerName' => $ownerDisplayName,
                'owner_role' => $row['owner_role'] ?? 'isp_admin',
                'ownerRole' => $row['owner_role'] ?? 'isp_admin',
                'owner_path' => $row['owner_path'] ?? '',
                'ownerPath' => $row['owner_path'] ?? '',
                'is_direct' => $isDirect,
                'isDirect' => $isDirect,
                'olt_name' => $matchedOnu ? $matchedOnu['device_name'] : null,
                'oltName' => $matchedOnu ? $matchedOnu['device_name'] : null,
                'pon_port' => $matchedOnu && $matchedOnu['pon_port'] !== null ? (int)$matchedOnu['pon_port'] : null,
                'ponPort' => $matchedOnu && $matchedOnu['pon_port'] !== null ? (int)$matchedOnu['pon_port'] : null,
                'pon_id' => $ponLabel,
                'ponId' => $ponLabel,
                'rx_power' => ($matchedOnu && $matchedOnu['rx_power_dbm'] !== null) ? (float)$matchedOnu['rx_power_dbm'] : null,
                'rxPower' => ($matchedOnu && $matchedOnu['rx_power_dbm'] !== null) ? (float)$matchedOnu['rx_power_dbm'] : null,
                'onu_status' => $matchedOnu ? $matchedOnu['status'] : null,
                'onuStatus' => $matchedOnu ? $matchedOnu['status'] : null,
                'onu_mac' => $matchedOnu ? $matchedOnu['mac_address'] : null,
                'onuMac' => $matchedOnu ? $matchedOnu['mac_address'] : null,
                'created_at' => $row['created_at'],
                'createdAt' => $row['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $formatted,
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'totalPages' => (int)ceil($total / $limit),
            ],
        ]);
    }

    public static function show(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        // Match by either numeric customer_id or string customer_code
        if (($user['user_type'] ?? '') === 'saas') {
            $stmt = $db->prepare("SELECT * FROM customers WHERE (customer_id = :id OR customer_code = :id) LIMIT 1");
            $stmt->execute(['id' => $id]);
        } else {
            $stmt = $db->prepare("SELECT * FROM customers WHERE (customer_id = :id OR customer_code = :id) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $id, 'tid' => $tenantId]);
        }
        $customer = $stmt->fetch();

        // Soft fallback ONLY for SaaS admin if tenant_id context was switched
        if (!$customer && (($user['user_type'] ?? '') === 'saas' || ($user['role'] ?? '') === 'saas_admin')) {
            $stmt = $db->prepare("SELECT * FROM customers WHERE customer_id = :id OR customer_code = :id LIMIT 1");
            $stmt->execute(['id' => $id]);
            $customer = $stmt->fetch();
        }

        if (!$customer) {
            Response::error('Customer not found', 404);
        }

        // IDOR Protection: Enforce Downward-Only Access
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], (int)$customer['customer_id'], (int)$customer['tenant_id']);

        $realCid = $customer['customer_id'];
        $customerTenantId = $customer['tenant_id'];

        // Get active service
        $stmtService = $db->prepare("SELECT cs.*, ap.profile_name, ap.price 
            FROM customer_services cs 
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            WHERE cs.customer_id = :cid ORDER BY cs.customer_service_id DESC LIMIT 1");
        $stmtService->execute(['cid' => $realCid]);
        $service = $stmtService->fetch();

        // Get network account
        $stmtNet = $db->prepare("SELECT na.*, nd.device_name 
            FROM customer_network_accounts na 
            LEFT JOIN network_devices nd ON nd.network_device_id = na.network_device_id
            WHERE na.customer_id = :cid LIMIT 1");
        $stmtNet->execute(['cid' => $realCid]);
        $net = $stmtNet->fetch();

        // Check MikroTik live connection status in real-time (skipped when caller just synced)
        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $skipLiveCheck = !empty($_GET['skip_live_check']);
        if (!$skipLiveCheck && $net && !empty($net['username'])) {
            $net['tenant_id'] = $customerTenantId;
            MikrotikSyncService::checkCustomerLiveStatus($db, $realCid, $net);
        }

        // Get last invoice/payment
        $stmtBilling = $db->prepare("SELECT * FROM invoices WHERE customer_id = :cid ORDER BY invoice_id DESC LIMIT 1");
        $stmtBilling->execute(['cid' => $realCid]);
        $inv = $stmtBilling->fetch();

        $lastRechargedByName = null;
        $lastRechargedByRole = null;
        $lastRechargedAt = $inv ? ($inv['invoice_date'] ?? $inv['created_at'] ?? null) : null;
        $rechargerUid = $inv
            ? (!empty($inv['collected_by']) ? (int)$inv['collected_by'] : (!empty($inv['created_by']) ? (int)$inv['created_by'] : (!empty($inv['charged_user_id']) ? (int)$inv['charged_user_id'] : 0)))
            : 0;
        $txFallbackMethod = null;
        if ($rechargerUid <= 0) {
            try {
                $txStmt = $db->prepare("SELECT initiator_user_id, collector_user_id, method, created_at FROM transactions WHERE customer_id = :cid AND transaction_type != 'REFUND' ORDER BY transaction_id DESC LIMIT 1");
                $txStmt->execute(['cid' => $realCid]);
                $lastTx = $txStmt->fetch(PDO::FETCH_ASSOC);
                if ($lastTx) {
                    $rechargerUid = !empty($lastTx['collector_user_id']) ? (int)$lastTx['collector_user_id'] : (!empty($lastTx['initiator_user_id']) ? (int)$lastTx['initiator_user_id'] : 0);
                    $txFallbackMethod = !empty($lastTx['method']) ? trim((string)$lastTx['method']) : null;
                    if (!$lastRechargedAt && !empty($lastTx['created_at'])) {
                        $lastRechargedAt = $lastTx['created_at'];
                    }
                }
            } catch (\Throwable $ignored) {}
        }
        if ($rechargerUid > 0) {
            $rchUsers = QueryHelper::batchFetchUsersById($db, [$rechargerUid], 'user_id, first_name, last_name, username, role');
            if (!empty($rchUsers[$rechargerUid])) {
                $ru = $rchUsers[$rechargerUid];
                $rRole = strtolower(trim((string)($ru['role'] ?? '')));
                $rFull = trim(($ru['first_name'] ?? '') . ' ' . ($ru['last_name'] ?? ''));
                $lastRechargedByName = $rFull !== '' ? $rFull : ($ru['username'] ?? null);
                $lastRechargedByRole = $rRole ?: null;
                if (in_array($rRole, ['admin', 'isp_admin', 'tenant_admin', 'saas_admin'], true)) {
                    $lastRechargedByName = $lastRechargedByName ?: 'Admin';
                }
            }
        } elseif ($txFallbackMethod) {
            $lastRechargedByName = 'Paid via ' . ucfirst($txFallbackMethod);
        }

        $metadata = json_decode($customer['metadata'] ?? '{}', true) ?: [];

        // Resolve ONU Information by matching Customer's Router MAC or PPPoE Username with stored OLT Connected ONUs (Option 2)
        $onuData = [
            'hasOltDevice' => false,
            'oltId' => null,
            'olt' => null,
            'onuMac' => null,
            'routerMac' => null,
            'ponId' => null,
            'vlan' => null,
            'power' => null,
            'rxPower' => null,
            'distance' => null,
            'status' => null,
            'uptime' => null,
            'lastUpdate' => null,
        ];

        $targetMac = !empty($net['mac_address']) ? trim($net['mac_address']) : '';
        $targetUser = !empty($net['username']) ? trim($net['username']) : '';

        try {
            $cleanMac = !empty($targetMac) ? strtoupper(str_replace(['-', '.', ' '], ':', trim($targetMac))) : '';
            
            $sql = "SELECT o.*, nd.device_name 
                FROM olt_onus o 
                JOIN network_devices nd ON nd.network_device_id = o.network_device_id 
                WHERE (o.tenant_id = :tid OR o.tenant_id = :ctid) ";
            
            $clauses = [];
            $params = ['tid' => $tenantId, 'ctid' => $customerTenantId];

            if ($cleanMac) {
                $clauses[] = "(o.router_mac = :cleanMac OR o.mac_address = :cleanMac)";
                $params['cleanMac'] = $cleanMac;
            }
            if ($targetUser) {
                $clauses[] = "(o.pppoe_username IS NOT NULL AND LOWER(o.pppoe_username) = LOWER(:uName))";
                $params['uName'] = $targetUser;
            }

            if (!empty($clauses)) {
                $sql .= " AND (" . implode(" OR ", $clauses) . ") LIMIT 1";
                $onuStmt = $db->prepare($sql);
                $onuStmt->execute($params);
                $matchedOnu = $onuStmt->fetch();

                if ($matchedOnu) {
                    $onuIdFormatted = str_contains($matchedOnu['onu_id'], ':') ? explode(':', $matchedOnu['onu_id'])[1] : $matchedOnu['onu_id'];
                    require_once __DIR__ . '/../lib/OltLaserHistoryService.php';
                    OltLaserHistoryService::seedInitialPointIfMissing($db, $matchedOnu);
                    $laserHistory = OltLaserHistoryService::getCustomerHistory($db, (int)$tenantId, (int)$customerTenantId, $matchedOnu, 15);

                    $onuData = [
                        'hasOltDevice' => true,
                        'oltId' => isset($matchedOnu['network_device_id']) ? (int)$matchedOnu['network_device_id'] : null,
                        'olt' => $matchedOnu['device_name'],
                        'onuMac' => $matchedOnu['mac_address'],
                        'routerMac' => $matchedOnu['router_mac'],
                        'ponId' => $matchedOnu['pon_port_name'] . ' (#' . $onuIdFormatted . ')',
                        'vlan' => !empty($matchedOnu['vlan_id']) ? (string)$matchedOnu['vlan_id'] : '—',
                        'power' => $matchedOnu['rx_power_dbm'] !== null ? $matchedOnu['rx_power_dbm'] . ' dBm' : '—',
                        'rxPower' => $matchedOnu['rx_power_dbm'] !== null ? (float)$matchedOnu['rx_power_dbm'] : null,
                        'status' => $matchedOnu['status'],
                        'uptime' => (!empty($matchedOnu['uptime']) && $matchedOnu['uptime'] !== '00:00:00') ? (string)$matchedOnu['uptime'] : null,
                        'distance' => ucfirst($matchedOnu['status']),
                        'lastUpdate' => $matchedOnu['last_sync_at'],
                        'laserHistory' => $laserHistory,
                    ];

                    // If customer network account was missing router_mac, backfill it
                    if (empty($net['mac_address']) && !empty($matchedOnu['router_mac'])) {
                        $net['mac_address'] = $matchedOnu['router_mac'];
                        try {
                            $db->prepare("UPDATE customer_network_accounts SET mac_address = :rmac WHERE customer_id = :cid")
                               ->execute(['rmac' => $matchedOnu['router_mac'], 'cid' => $realCid]);
                        } catch (\Throwable $e) {}
                    }
                }
            }
            if (empty($onuData['oltId'])) {
                $oltCheck = $db->prepare("SELECT 1 FROM network_devices WHERE tenant_id = :tid AND device_type = 'olt' AND status != 'decommissioned' LIMIT 1");
                $oltCheck->execute(['tid' => (int)$customerTenantId]);
                $onuData['hasOltDevice'] = (bool)$oltCheck->fetchColumn();
            }
        } catch (\Throwable $e) {}

        // Resolve Device / Router Vendor via MACVendors.com API with local DB caching (re-resolves automatically if MAC changed)
        require_once __DIR__ . '/../lib/MacVendorService.php';
        $storedVendor = !empty($net['device_vendor']) ? $net['device_vendor'] : null;
        $vendorSource = !empty($net['vendor_source']) ? $net['vendor_source'] : 'macvendors.com';
        $effectiveMac = $net['mac_address'] ?? $targetMac ?: ($onuData['routerMac'] ?? null);
        $deviceVendor = MacVendorService::resolveForCustomer($effectiveMac, $storedVendor, (int)$realCid, $db, false);
        if ($deviceVendor && $deviceVendor !== 'Unknown' && $deviceVendor !== $storedVendor) {
            $vendorSource = 'macvendors.com';
        }

        // Also resolve physical ONU hardware vendor if ONU MAC is present (Redis/DB only on page view)
        if (!empty($onuData['onuMac'])) {
            $onuData['onuVendor'] = MacVendorService::resolveVendor($onuData['onuMac'], $db, false);
        }

        // Resolve Connected By: Strictly show the lowest/last reseller or agent under whom this customer is
        $targetConnectedUser = null;
        $resellerRoles = ['agent', 'dealer', 'sub_reseller', 'reseller'];

        $candidateOwnerId = !empty($customer['owner_id']) ? (int)$customer['owner_id'] : null;
        $pathIds = !empty($customer['owner_path'])
            ? array_filter(array_map('intval', explode('/', trim($customer['owner_path'], '/'))))
            : [];
        $createdById = !empty($customer['created_by']) ? (int)$customer['created_by'] : null;

        // Batch-load all candidate hierarchy users in one query (eliminates N+1 path queries)
        $userMap = QueryHelper::batchFetchUsersById(
            $db,
            array_merge($candidateOwnerId ? [$candidateOwnerId] : [], $pathIds, $createdById ? [$createdById] : []),
            'user_id, first_name, last_name, username, role'
        );

        // 1. Check direct owner_id first if owner is a reseller/agent
        if ($candidateOwnerId && isset($userMap[$candidateOwnerId])) {
            $ownerRow = $userMap[$candidateOwnerId];
            if (in_array(strtolower($ownerRow['role'] ?? ''), $resellerRoles, true)) {
                $targetConnectedUser = $ownerRow;
            }
        }

        // 2. Inspect owner_path from right to left (deepest / leaf downline first)
        if (!$targetConnectedUser && !empty($pathIds)) {
            foreach (array_reverse($pathIds) as $pUid) {
                if (isset($userMap[$pUid]) && in_array(strtolower($userMap[$pUid]['role'] ?? ''), $resellerRoles, true)) {
                    $targetConnectedUser = $userMap[$pUid];
                    break;
                }
            }
        }

        // 3. Fallback to created_by if created by a reseller/agent
        if (!$targetConnectedUser && $createdById && isset($userMap[$createdById])) {
            if (in_array(strtolower($userMap[$createdById]['role'] ?? ''), $resellerRoles, true)) {
                $targetConnectedUser = $userMap[$createdById];
            }
        }

        // 4. Fall back to owner or creator (direct office / admin)
        if (!$targetConnectedUser) {
            $fallbackUid = $candidateOwnerId ?: $createdById;
            if ($fallbackUid && isset($userMap[$fallbackUid])) {
                $targetConnectedUser = $userMap[$fallbackUid];
            }
        }

        $isResellerCustomer = false;
        if ($targetConnectedUser && in_array(strtolower($targetConnectedUser['role'] ?? ''), ['agent', 'dealer', 'sub_reseller', 'reseller'], true)) {
            $connectedFullName = trim(($targetConnectedUser['first_name'] ?? '') . ' ' . ($targetConnectedUser['last_name'] ?? ''));
            $connectedByName = $connectedFullName ?: ($targetConnectedUser['username'] ?: 'Reseller');
            $connectedByRole = strtolower($targetConnectedUser['role']);
            $connectedById = (string)$targetConnectedUser['user_id'];
            $connectedByUsername = $targetConnectedUser['username'] ?? '';
            $isResellerCustomer = true;
        } else {
            $companyName = '';
            if (!empty($customer['tenant_id'])) {
                try {
                    $tStmt = $db->prepare("SELECT tenant_name FROM tenants WHERE tenant_id = :tid LIMIT 1");
                    $tStmt->execute(['tid' => (int)$customer['tenant_id']]);
                    $companyName = trim((string)($tStmt->fetchColumn() ?: ''));
                } catch (\Throwable $ignored) {}
            }
            $connectedByName = $companyName ?: 'Admin';
            $connectedByRole = 'admin';
            $connectedById = !empty($targetConnectedUser['user_id']) ? (string)$targetConnectedUser['user_id'] : null;
            $connectedByUsername = $targetConnectedUser['username'] ?? 'admin';
            $isResellerCustomer = false;
        }

        $isHidePassword = HierarchySecurityService::hasPermission((int)$user['user_id'], 'hide_customer_password');

        $resolvedCategory = self::normalizeCustomerCategory($customer['customer_category'] ?? null, $metadata);
        $now = time();
        $serviceExpiryTs = !empty($service['expires_at']) ? strtotime($service['expires_at']) : null;
        $isExpired = ($resolvedCategory !== 'free') && (
            ($serviceExpiryTs !== null && $serviceExpiryTs < $now)
            || strcasecmp($customer['billing_status'] ?? '', 'expired') === 0
        );

        // Compute total pending due balance
        $stmtDue = $db->prepare("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE customer_id = :cid AND status = 'pending'");
        $stmtDue->execute(['cid' => $realCid]);
        $totalCustomerDue = (float)$stmtDue->fetchColumn();

        $detailBillingStatus = 'Paid';
        $detailAccountStatus = 'active';
        if ($customer['status'] === 'cancelled' || $customer['status'] === 'terminated') {
            $detailBillingStatus = 'Left';
            $detailAccountStatus = 'cancelled';
        } elseif ($isExpired) {
            $detailBillingStatus = 'Expired';
            $detailAccountStatus = 'expired';
        } elseif ($customer['status'] === 'suspended') {
            $detailBillingStatus = 'Suspended';
            $detailAccountStatus = 'suspended';
        } elseif ($totalCustomerDue > 0 || (float)($inv['balance_due'] ?? 0) > 0 || strcasecmp($customer['billing_status'] ?? '', 'due') === 0) {
            $detailBillingStatus = 'Due';
            $detailAccountStatus = 'active';
        }

        $resolvedAreaName = $metadata['area_name'] ?? null;
        if (empty($resolvedAreaName) && !empty($metadata['service_area_id'])) {
            try {
                $stArea = $db->prepare("SELECT name FROM service_areas WHERE service_area_id = :aid LIMIT 1");
                $stArea->execute(['aid' => (int)$metadata['service_area_id']]);
                $resolvedAreaName = $stArea->fetchColumn() ?: null;
            } catch (\Throwable $ignored) {}
        }

        $resolvedSubAreaName = $metadata['sub_area_name'] ?? null;
        if (empty($resolvedSubAreaName) && !empty($metadata['sub_area_id'])) {
            try {
                $stSub = $db->prepare("SELECT name FROM sub_areas WHERE sub_area_id = :sid LIMIT 1");
                $stSub->execute(['sid' => (int)$metadata['sub_area_id']]);
                $resolvedSubAreaName = $stSub->fetchColumn() ?: null;
            } catch (\Throwable $ignored) {}
        }

        $resolvedDistrict = $customer['city'] ?: ($metadata['district'] ?? null);
        $resolvedThana = $customer['state_province'] ?: ($metadata['thana'] ?? null);

        Response::json([
            'success' => true,
            'data' => [
                'customer' => [
                    'customerId' => (string)$customer['customer_id'],
                    'customer_id' => (string)$customer['customer_id'],
                    'customerCode' => $customer['customer_code'],
                    'customerType' => $customer['customer_type'],
                    'customerCategory' => $resolvedCategory,
                    'clientCategory' => $resolvedCategory,
                    'isVip' => ($resolvedCategory === 'vip'),
                    'isFree' => ($resolvedCategory === 'free'),
                    'fullName' => $customer['full_name'],
                    'full_name' => $customer['full_name'],
                    'email' => $customer['email'],
                    'phone' => $customer['phone'],
                    'alternatePhone' => $customer['alternate_phone'],
                    'nationalId' => $customer['national_id'],
                    'dob' => $metadata['dob'] ?? null,
                    'taxIdentifier' => $customer['tax_identifier'],
                    'billingAddress' => $customer['billing_address'],
                    'installationAddress' => $customer['installation_address'],
                    'city' => $resolvedDistrict,
                    'district' => $resolvedDistrict,
                    'stateProvince' => $resolvedThana,
                    'thana' => $resolvedThana,
                    'postalCode' => $customer['postal_code'],
                    'countryCode' => $customer['country_code'] ?: 'BD',
                    'latitude' => $customer['latitude'] ? (float)$customer['latitude'] : null,
                    'longitude' => $customer['longitude'] ? (float)$customer['longitude'] : null,
                    'status' => $isExpired ? 'expired' : $customer['status'],
                    'billingStatus' => $detailBillingStatus,
                    'billing_status' => $detailBillingStatus,
                    'account_status' => $detailAccountStatus,
                    'connectionDate' => $customer['connection_date'],
                    'creditLimit' => (float)($customer['credit_limit'] ?? 0),
                    'internalNotes' => $customer['internal_notes'],
                    'ownerId' => $customer['owner_id'] ? (string)$customer['owner_id'] : null,
                    'ownerName' => $connectedByName,
                    'ownerRole' => $connectedByRole,
                    'resellerId' => $isResellerCustomer ? $connectedById : null,
                    'resellerName' => $isResellerCustomer ? $connectedByName : null,
                    'isResellerCustomer' => $isResellerCustomer,
                    'area' => $resolvedAreaName,
                    'subArea' => $resolvedSubAreaName,
                    'createdAt' => $customer['created_at'],
                    'updatedAt' => $customer['updated_at'],
                ],
                'service' => [
                    'packageId' => !empty($service['access_profile_id']) ? (string)$service['access_profile_id'] : null,
                    'packageName' => $service['profile_name'] ?? 'None',
                    'expiryDate' => ($resolvedCategory === 'free' ? null : ($service['expires_at'] ?? null)),
                    'dataUsed' => '0 GB',
                    'price' => (float)($service['price'] ?? 0),
                    'billingCycle' => $service['billing_cycle'] ?? 'monthly',
                    'billingType' => $resolvedCategory === 'free' ? 'Free' : ($resolvedCategory === 'vip' ? 'VIP' : 'Paid'),
                    'customerType' => strtoupper($resolvedCategory === 'vip' ? 'VIP' : ucfirst($resolvedCategory)),
                ],
                'network' => [
                    'protocolType' => $net['protocol'] ?? 'pppoe',
                    'serverId' => $net['network_device_id'] ?? null,
                    'networkDeviceId' => $net['network_device_id'] ?? null,
                    'serverName' => $net['device_name'] ?? 'Core Router',
                    'username' => $net['username'] ?? '',
                    'password' => $isHidePassword ? '••••••••' : ($net['password'] ?? ''),
                    'isPasswordHidden' => $isHidePassword,
                    'ipAddress' => $net['current_ip'] ?? $net['remote_address'] ?? null,
                    'macAddress' => $effectiveMac,
                    'activeMacAddress' => $effectiveMac,
                    'deviceVendor' => $deviceVendor ?: ($effectiveMac ? 'Unknown' : '—'),
                    'vendorSource' => $vendorSource,
                    'uptime' => (!empty($net['is_online']) && !empty($net['uptime_seconds'])) ? (int)$net['uptime_seconds'] : 0,
                    'onlineStatus' => (bool)($net['is_online'] ?? false),
                    'lastLogoutTime' => $net['last_offline_at'] ?? null,
                    'lastDisconnectReason' => $net['last_disconnect_reason'] ?? null,
                    'uploadBytes' => (float)($net['upload_bytes'] ?? 0),
                    'downloadBytes' => (float)($net['download_bytes'] ?? 0),
                    'totalDataUsed' => (float)(($net['upload_bytes'] ?? 0) + ($net['download_bytes'] ?? 0)),
                    'isSuspended' => ($customer['status'] === 'suspended' && !$isExpired),
                    'macBinding' => isset($net['has_caller_id']) ? [
                        'hasCallerId' => (bool)$net['has_caller_id'],
                        'callerId' => $net['caller_id'] ?? null,
                    ] : null,
                ],
                'billing' => [
                    'balance' => $totalCustomerDue > 0 ? -$totalCustomerDue : 0.0,
                    'balanceDue' => $totalCustomerDue,
                    'currentBalance' => $totalCustomerDue > 0 ? -$totalCustomerDue : 0.0,
                    'walletBalance' => round((float)($customer['wallet_balance'] ?? 0), 2),
                    'autoRenew' => (bool)((int)($customer['auto_renew'] ?? 1)),
                    'planPrice' => (float)($service['price'] ?? 0),
                    'billingStatus' => $detailBillingStatus,
                    'accountStatus' => $detailAccountStatus,
                    'expiryDate' => $service['expires_at'] ?? null,
                    'lastPaymentDate' => $inv['invoice_date'] ?? null,
                    'lastRechargedBy' => $lastRechargedByName,
                    'lastRechargedByRole' => $lastRechargedByRole,
                    'lastRechargedAt' => $lastRechargedAt,
                    'connectedBy' => $connectedByName,
                    'connectedById' => $connectedById,
                    'connectedByRole' => $connectedByRole,
                    'connectedByUsername' => $connectedByUsername,
                    'isResellerCustomer' => $isResellerCustomer,
                    'location' => $customer['installation_address'] ?? '',
                ],
                'walletLedger' => CustomerWalletService::getLedger($db, (int)$customerTenantId, (int)$realCid, 25),
                'onu' => $onuData,
            ],
        ]);
    }

    public static function nextCode(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $code = TenantSequenceService::peekNextCode($db, (string)$tenantId, 'customer', 6);

        Response::json(['customerCode' => $code]);
    }

    public static function reserveId(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId() ?: 0;
        $db = Database::getConnection();

        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true) ?: [];
        $sessionToken = trim($data['session_token'] ?? $data['lease_token'] ?? '');

        require_once __DIR__ . '/../lib/CustomerIdReservationService.php';

        try {
            $result = CustomerIdReservationService::reserve(
                $db,
                (int)$tenantId,
                (int)($user['user_id'] ?? 0),
                !empty($sessionToken) ? $sessionToken : null
            );

            Response::json($result);
        } catch (\Throwable $e) {
            error_log('reserveId fallback: ' . $e->getMessage());
            require_once __DIR__ . '/../lib/TenantSequenceService.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
require_once __DIR__ . '/../lib/RedisClient.php';
            $fallbackCode = TenantSequenceService::peekNextCode($db, (string)$tenantId, 'customer', 6);
            Response::json([
                'success' => true,
                'customer_code' => $fallbackCode,
                'lease_token' => $sessionToken ?: ('fallback_' . time()),
                'expires_in' => 900,
                'fallback' => true,
            ]);
        }
    }

    public static function releaseId(): void {
        AuthMiddleware::requireStaffAuth();
        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true);
        if (!$data && !empty($_POST)) {
            $data = $_POST;
        }

        $code = trim($data['customer_code'] ?? $data['customerCode'] ?? $_GET['customer_code'] ?? '');
        $token = trim($data['lease_token'] ?? $data['session_token'] ?? $data['token'] ?? $_GET['lease_token'] ?? '');

        if (empty($code) || empty($token)) {
            Response::error('customer_code and lease_token are required to release reservation', 400);
            return;
        }

        require_once __DIR__ . '/../lib/CustomerIdReservationService.php';
        $db = Database::getConnection();

        $released = CustomerIdReservationService::release($db, $code, $token);

        Response::json([
            'success' => true,
            'message' => $released ? 'Reservation released successfully' : 'No active reservation found or already released',
        ]);
    }

    public static function create(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_create_customer');
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $fullName = trim($data['clientName'] ?? $data['fullName'] ?? $data['full_name'] ?? $data['name'] ?? '');
        $phone = trim($data['mobileNo'] ?? $data['mobile'] ?? $data['phone'] ?? '');
        $address = trim($data['address'] ?? $data['installationAddress'] ?? $data['installation_address'] ?? 'Dhaka, Bangladesh');

        if (empty($fullName) || empty($phone)) {
            Response::error('Full Name and Phone are required', 400);
        }

        $db = Database::getConnection();
        ActivityLogger::ensureTable($db);
        $db->beginTransaction();

        try {
            $rawCustCode = preg_replace('/\D/', '', (string)($data['customerCode'] ?? ''));
            if (!empty($rawCustCode) && strlen($rawCustCode) >= 6) {
                $checkStmt = $db->prepare("SELECT COUNT(*) FROM customers WHERE customer_code = :code");
                $checkStmt->execute(['code' => $rawCustCode]);
                if ((int)$checkStmt->fetchColumn() > 0) {
                    $db->rollBack();
                    Response::error("Customer ID {$rawCustCode} is already taken across the platform. Please use a unique ID.", 409);
                    return;
                }
                $customerCode = $rawCustCode;
            } else {
                $customerCode = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'customer', 6);
            }

            $requestedOwnerId = !empty($data['ownerId']) ? (int)$data['ownerId'] : null;
            if ($requestedOwnerId !== null && $requestedOwnerId !== (int)$user['user_id']) {
                if (!HierarchySecurityService::canAccessUser((int)$user['user_id'], $requestedOwnerId)) {
                    $db->rollBack();
                    Response::error("Access Denied: You cannot assign customers to unauthorized user #{$requestedOwnerId}.", 403);
                    return;
                }
            }
            $ownerCtx = CustomerImportAuditHelper::resolveTargetOwner(
                $db,
                $user,
                $tenantId ? (int)$tenantId : null,
                $requestedOwnerId
            );
            $ownerId = $ownerCtx['ownerId'];
            $ownerUser = $ownerCtx['ownerUser'];
            $ownerPath = $ownerCtx['ownerPath'];
            $ownerRole = $ownerCtx['ownerRole'];
            $ownerLevel = $ownerCtx['ownerLevel'];

            $stmt = $db->prepare("INSERT INTO customers 
                (tenant_id, customer_code, customer_type, full_name, email, phone, installation_address, status, billing_status, connection_date, owner_id, owner_role, owner_role_level, owner_path, created_by)
                VALUES (:tid, :code, :type, :name, :email, :phone, :addr, 'active', 'Expired', CURDATE(), :oid, :orole, :olevel, :opath, :created_by)");
            $stmt->execute([
                'tid' => $tenantId,
                'code' => $customerCode,
                'type' => $data['customerType'] ?? 'individual',
                'name' => $fullName,
                'email' => $data['email'] ?? null,
                'phone' => $phone,
                'addr' => $address,
                'oid' => $ownerId,
                'orole' => $ownerRole,
                'olevel' => $ownerLevel,
                'opath' => $ownerPath,
                'created_by' => $user['user_id'],
            ]);

            $customerId = $db->lastInsertId();
            $db->commit();

            require_once __DIR__ . '/../lib/CustomerIdReservationService.php';
            $leaseToken = trim($data['leaseToken'] ?? $data['lease_token'] ?? $data['session_token'] ?? '');
            CustomerIdReservationService::markUsed($db, $customerCode, $leaseToken ?: null);

            self::evaluateSaasAutoUpgrade($db, (int)$tenantId, isset($user['user_id']) ? (int)$user['user_id'] : null, 'customer_create');

            Response::json([
                'success' => true,
                'message' => 'Customer created successfully',
                'customerId' => (string)$customerId,
                'customerCode' => $customerCode,
                'data' => [
                    'customerId' => (string)$customerId,
                    'customerCode' => $customerCode,
                ],
            ], 201);
        } catch (Throwable $e) {
            $db->rollBack();
            if ($e instanceof PDOException && (int)($e->errorInfo[1] ?? 0) === 1062) {
                Response::error('Duplicate customer ID detected. Customer ID must be globally unique across the system.', 409);
            }
            error_log('Create customer error: ' . $e->getMessage());
            Response::error('Failed to create customer. Please try again later.', 500);
        }
    }

    public static function onboard(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_create_customer');
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $db = Database::getConnection();
        ActivityLogger::ensureTable($db);
        $db->beginTransaction();

        try {
            $fullName = trim($data['clientName'] ?? $data['fullName'] ?? $data['full_name'] ?? $data['name'] ?? '');
            $phone = trim($data['mobileNo'] ?? $data['mobile'] ?? $data['phone'] ?? '');
            $address = trim($data['address'] ?? $data['installationAddress'] ?? $data['installation_address'] ?? 'Dhaka, Bangladesh');
            $username = trim($data['username'] ?? '');
            $password = trim($data['password'] ?? 'pass123');
            $packageId = $data['packageId'] ?? $data['access_profile_id'] ?? null;
            $deviceId = $data['serverId'] ?? $data['network_device_id'] ?? null;

            require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
require_once __DIR__ . '/../lib/RedisClient.php';
            $callerRole = strtolower($user['role'] ?? '');
            $callerLevel = HierarchySecurityService::getHierarchyLevel($callerRole);
            $isLevel0 = ($callerLevel === 0 || $callerRole === 'saas_admin');

            $ownerId = (int)($data['ownerId'] ?? $user['user_id']);
            $ownerUser = HierarchySecurityService::getUser($ownerId);
            $ownerRole = $ownerUser['role'] ?? $callerRole;
            $ownerLevel = HierarchySecurityService::getHierarchyLevel($ownerRole);

            // Server Assignment Rule: Reseller or Agent can NEVER pick or change server.
            // If caller is not ISP Admin, force server to caller's assigned server.
            if (!$isLevel0) {
                $assignedServerId = HierarchySecurityService::getAssignedServerId((int)$user['user_id']);
                if (!$assignedServerId) {
                    $db->rollBack();
                    Response::error('Server Assignment Required: No server has been assigned to your reseller account by ISP Admin. Please contact ISP Admin.', 400);
                    return;
                }
                $deviceId = $assignedServerId;
                if (!HierarchySecurityService::canUseServiceArea((int)$user['user_id'], $tenantId ? (int)$tenantId : null, $data['areaId'] ?? null, $data['area'] ?? null)) {
                    $db->rollBack();
                    Response::error('Access Denied: Selected service area is not permitted for your account.', 403);
                    return;
                }
            } elseif ($ownerLevel > 0) {
                // If ISP Admin is onboarding on behalf of a reseller/agent, lock to that reseller's assigned server
                $ownerServerId = HierarchySecurityService::getAssignedServerId($ownerId);
                if ($ownerServerId) {
                    $deviceId = $ownerServerId;
                }
            }

            if (empty($fullName) || empty($phone) || empty($username)) {
                $db->rollBack();
                Response::error('Full name, phone, and PPPoE username are required', 400);
                return;
            }

            if (empty($deviceId) || empty($packageId)) {
                $db->rollBack();
                Response::error('Network router and internet package plan are required', 400);
                return;
            }

            // Strictly validate that the router device belongs to this tenant
            if (($user['role'] ?? '') !== 'saas_admin' || $tenantId !== null) {
                $devCheck = $db->prepare("SELECT network_device_id FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
                $devCheck->execute(['did' => $deviceId, 'tid' => $tenantId]);
                if (!$devCheck->fetch()) {
                    $db->rollBack();
                    Response::error('Invalid network server: The selected router does not belong to your network.', 403);
                    return;
                }

                $pkgCheck = $db->prepare("SELECT access_profile_id FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid LIMIT 1");
                $pkgCheck->execute(['pid' => $packageId, 'tid' => $tenantId]);
                if (!$pkgCheck->fetch()) {
                    $db->rollBack();
                    Response::error('Invalid package plan: The selected package does not belong to your network.', 403);
                    return;
                }

                // If caller is Reseller/Agent, ensure package is assigned to them
                require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
require_once __DIR__ . '/../lib/RedisClient.php';
                $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
                if ($callerLevel > 0) {
                    $stmtAllowPkg = $db->prepare("SELECT (
                        (SELECT COUNT(*) FROM tier_packages WHERE user_id = :uid1 AND package_id = :pid1 AND is_allowed = 1) +
                        (SELECT COUNT(*) FROM reseller_plan_permission WHERE user_id = :uid2 AND access_profile_id = :pid2 AND is_allowed = 1)
                    )");
                    $stmtAllowPkg->execute([
                        'uid1' => (int)$user['user_id'],
                        'pid1' => (int)$packageId,
                        'uid2' => (int)$user['user_id'],
                        'pid2' => (int)$packageId,
                    ]);
                    $allowedPkg = (int)$stmtAllowPkg->fetchColumn();
                    if ($allowedPkg <= 0) {
                        $db->rollBack();
                        Response::error('Access Denied: The selected package has not been assigned to your account.', 403);
                        return;
                    }
                }

                $ownerId = (int)($data['ownerId'] ?? $user['user_id']);
                if ($ownerId > 0 && $ownerId !== (int)$user['user_id']) {
                    $ownerCheck = $db->prepare("SELECT user_id FROM users WHERE user_id = :oid AND tenant_id = :tid LIMIT 1");
                    $ownerCheck->execute(['oid' => $ownerId, 'tid' => $tenantId]);
                    if (!$ownerCheck->fetch()) {
                        $db->rollBack();
                        Response::error('Invalid reseller: The selected user does not belong to your network.', 403);
                        return;
                    }
                    if (!$isLevel0 && !HierarchySecurityService::canAccessUser((int)$user['user_id'], $ownerId)) {
                        $db->rollBack();
                        Response::error('Access Denied: Cannot assign customer ownership outside your downline hierarchy.', 403);
                        return;
                    }
                }
            }

            $rawCustCode = preg_replace('/\D/', '', (string)($data['customerCode'] ?? ''));
            if (!empty($rawCustCode) && strlen($rawCustCode) >= 6) {
                $checkStmt = $db->prepare("SELECT COUNT(*) FROM customers WHERE customer_code = :code");
                $checkStmt->execute(['code' => $rawCustCode]);
                if ((int)$checkStmt->fetchColumn() > 0) {
                    $db->rollBack();
                    Response::error("Customer ID {$rawCustCode} is already taken across the platform. Please use a unique ID.", 409);
                    return;
                }
                $customerCode = $rawCustCode;
            } else {
                $customerCode = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'customer', 6);
            }

            // 1. Insert Customer (Starts as Expired unless Free category, which is active with no billing expiry)
            $ownerId = (int)($data['ownerId'] ?? $user['user_id']);
            $ownerUser = HierarchySecurityService::getUser($ownerId);
            $ownerPath = $ownerUser['hierarchy_path'] ?? "/{$ownerId}/";
            $clientCategory = self::normalizeCustomerCategory(
                $data['clientCategory'] ?? $data['customerCategory'] ?? null,
                is_array($data['metadata'] ?? null) ? $data['metadata'] : []
            );
            if ($callerLevel > 0 && $clientCategory === 'free') {
                $db->rollBack();
                Response::error('Access Denied: Only ISP administrators can create Free customers.', 403);
                return;
            }
            $isFreeCategory = ($clientCategory === 'free');
            $initialBillingStatus = $isFreeCategory ? 'Paid' : 'Expired';

            $stmt = $db->prepare("INSERT INTO customers 
                (tenant_id, customer_code, customer_type, customer_category, full_name, email, phone, national_id, installation_address, city, state_province, latitude, longitude, status, billing_status, connection_date, owner_id, owner_role, owner_role_level, owner_path, metadata, created_by)
                VALUES (:tid, :code, :type, :ccat, :name, :email, :phone, :nid, :addr, :city, :thana, :lat, :lng, 'active', :bstat, CURDATE(), :oid, :orole, :olevel, :opath, :meta, :created_by)");
            $stmt->execute([
                'tid' => $tenantId,
                'code' => $customerCode,
                'type' => $data['customerType'] ?? 'individual',
                'ccat' => $clientCategory,
                'name' => $fullName,
                'email' => $data['email'] ?? null,
                'phone' => $phone,
                'nid' => !empty($data['nidNo']) ? trim((string)$data['nidNo']) : null,
                'addr' => $address,
                'city' => !empty($data['district']) ? trim((string)$data['district']) : null,
                'thana' => !empty($data['thana']) ? trim((string)$data['thana']) : null,
                'lat' => isset($data['latitude']) && $data['latitude'] !== '' ? (float)$data['latitude'] : null,
                'lng' => isset($data['longitude']) && $data['longitude'] !== '' ? (float)$data['longitude'] : null,
                'bstat' => $initialBillingStatus,
                'oid' => $ownerId,
                'orole' => $ownerRole,
                'olevel' => $ownerLevel,
                'opath' => $ownerPath,
                'meta' => json_encode([
                    'service_area_id' => $data['areaId'] ?? null,
                    'sub_area_id' => $data['subAreaId'] ?? null,
                    'area_name' => $data['area'] ?? null,
                    'sub_area_name' => $data['subArea'] ?? null,
                    'district' => $data['district'] ?? null,
                    'thana' => $data['thana'] ?? null,
                    'dob' => $data['dob'] ?? null,
                    'clientCategory' => $clientCategory,
                    'customer_type' => $clientCategory,
                    'is_vip' => ($clientCategory === 'vip'),
                    'is_free' => $isFreeCategory,
                ], JSON_UNESCAPED_UNICODE),
                'created_by' => $user['user_id'],
            ]);
            $customerId = $db->lastInsertId();

            // 2. Insert Customer Service (Free stays active without expiry; others await Recharge/Renew)
            $rawProto = strtolower(trim((string)($data['protocol'] ?? ($data['protocolType'] ?? 'pppoe'))));
            $protocol = in_array($rawProto, ['pppoe', 'hotspot', 'static', 'ovpn', 'pptp'], true) ? $rawProto : 'pppoe';
            if ($protocol === 'hotspot') {
                require_once __DIR__ . '/TenantsController.php';
                TenantsController::requireFeature($db, (int)$tenantId, 'hotspot_enabled', false, 'Hotspot');
            }

            if ($isFreeCategory) {
                $stmtService = $db->prepare("INSERT INTO customer_services 
                    (tenant_id, customer_id, access_profile_id, network_device_id, protocol, billing_cycle, status, starts_at, expires_at, created_by)
                    VALUES (:tid, :cid, :pid, :did, :proto, 'monthly', 'active', NOW(), NULL, :uid)");
            } else {
                $stmtService = $db->prepare("INSERT INTO customer_services 
                    (tenant_id, customer_id, access_profile_id, network_device_id, protocol, billing_cycle, status, starts_at, expires_at, created_by)
                    VALUES (:tid, :cid, :pid, :did, :proto, 'monthly', 'inactive', NOW(), DATE_SUB(NOW(), INTERVAL 1 SECOND), :uid)");
            }
            $stmtService->execute([
                'tid' => $tenantId,
                'cid' => $customerId,
                'pid' => $packageId,
                'did' => $deviceId,
                'proto' => $protocol,
                'uid' => $user['user_id'],
            ]);
            $serviceId = $db->lastInsertId();

            // 3. Insert Network Account (PPPoE Secret / Hotspot User):
            // Free stays active; Paid awaits Recharge/Renew (or Suspended Pool if configured).
            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            $cutoffPolicy = MikrotikSyncService::resolveCutoffPolicy((int)$tenantId, null, $deviceId ? (int)$deviceId : null);
            $initialNetStatus = ($isFreeCategory || ($protocol === 'pppoe' && $cutoffPolicy['hasPool'])) ? 'active' : 'disabled';

            $stmtNet = $db->prepare("INSERT INTO customer_network_accounts 
                (tenant_id, customer_id, network_device_id, protocol, username, password, status, is_online)
                VALUES (:tid, :cid, :did, :proto, :uname, :pwd, :nst, 0)");
            $stmtNet->execute([
                'tid' => $tenantId,
                'cid' => $customerId,
                'did' => $deviceId,
                'proto' => $protocol,
                'uname' => $username,
                'pwd' => $password,
                'nst' => $initialNetStatus,
            ]);

            $db->commit();

            require_once __DIR__ . '/../lib/CustomerIdReservationService.php';
            $leaseToken = trim($data['leaseToken'] ?? $data['lease_token'] ?? $data['session_token'] ?? '');
            CustomerIdReservationService::markUsed($db, $customerCode, $leaseToken ?: null);

            // Auto-provision account on MikroTik Router when permitted
            $provisionRes = ['success' => false, 'message' => ''];
            $canProvision = HierarchySecurityService::hasPermission((int)$user['user_id'], 'pppoe_create')
                || ($protocol === 'hotspot' && (
                    HierarchySecurityService::hasPermission((int)$user['user_id'], 'hotspot_manage') ||
                    HierarchySecurityService::hasPermission((int)$user['user_id'], 'hotspot_generate_card')
                ));
            if ($canProvision) {
                try {
                    $provisionRes = MikrotikSyncService::provisionCustomerSecret($db, (int)$customerId, (int)$tenantId);
                } catch (\Throwable $mkErr) {
                    error_log("MikroTik auto-provision notice on customer creation: " . $mkErr->getMessage());
                }
            }

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $user['user_id'] ?? null,
                    'log_type' => 'client_task',
                    'action' => 'customer_onboard',
                    'module' => 'customers',
                    'target_id' => (string)$customerId,
                    'target_type' => 'customer',
                    'description' => $isFreeCategory
                        ? "Created new Free customer #{$customerCode} ({$fullName}) with username {$username} (Active without expiry)"
                        : "Created new customer #{$customerCode} ({$fullName}) with username {$username} as Expired (pending Recharge/Renew)",
                    'metadata' => [
                        'customer_id' => $customerId,
                        'customer_code' => $customerCode,
                        'username' => $username,
                        'full_name' => $fullName,
                        'customer_category' => $clientCategory,
                        'billing_status' => $initialBillingStatus,
                        'cutoff_pool' => $isFreeCategory ? 'active_free' : ($cutoffPolicy['hasPool'] ? $cutoffPolicy['suspendedProfile'] : 'disabled'),
                    ],
                ]);
            } catch (\Throwable $actErr) {}

            self::evaluateSaasAutoUpgrade($db, (int)$tenantId, isset($user['user_id']) ? (int)$user['user_id'] : null, 'customer_onboard');
            RedisClient::invalidateTenantScope($tenantId, ['dash', 'areas']);

            Response::json([
                'success' => true,
                'message' => ($isFreeCategory
                    ? 'Customer created (Free - Active without expiry). '
                    : 'Customer created (Expired until recharged/renewed). ') . ($provisionRes['message'] ?? ''),
                'customerId' => (string)$customerId,
                'customerCode' => $customerCode,
                'data' => [
                    'customerId' => (string)$customerId,
                    'customerCode' => $customerCode,
                    'username' => $username,
                    'customerCategory' => $clientCategory,
                    'billingStatus' => $initialBillingStatus,
                    'serviceId' => (string)$serviceId,
                ],
            ], 201);
        } catch (Throwable $e) {
            $db->rollBack();
            if ($e instanceof DomainException) {
                Response::error($e->getMessage(), 400);
            }
            if ($e instanceof PDOException && (int)($e->errorInfo[1] ?? 0) === 1062) {
                Response::error('Duplicate customer ID or PPPoE username detected. Must be unique across the platform.', 409);
            }
            error_log('Customer onboard error: ' . $e->getMessage());
            Response::error('Failed to onboard customer. Please try again later.', 500);
        }
    }

    public static function update(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        // 1. Locate customer by customer_id or customer_code (tenant-scoped when non-saas_admin or tenant selected)
        $sqlC = "SELECT * FROM customers WHERE (customer_id = :id OR customer_code = :code)";
        $paramsC = ['id' => is_numeric($id) ? (int)$id : 0, 'code' => $id];
        if ($tenantId !== null) {
            $sqlC .= " AND tenant_id = :tid";
            $paramsC['tid'] = $tenantId;
        }
        $sqlC .= " LIMIT 1";
        $stmtC = $db->prepare($sqlC);
        $stmtC->execute($paramsC);
        $customer = $stmtC->fetch();
        if (!$customer) {
            Response::error('Customer not found', 404);
        }

        // IDOR Protection: Enforce Downward-Only & Tenant Access
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], (int)$customer['customer_id'], $tenantId !== null ? (int)$tenantId : (int)$customer['tenant_id']);
        $realCid = (int)$customer['customer_id'];
        $customerTenantId = (int)$customer['tenant_id'];
        $callerUid = (int)$user['user_id'];

        $curNetStmt = $db->prepare("SELECT username, protocol, network_device_id, mac_address, remote_address FROM customer_network_accounts WHERE customer_id = :cid LIMIT 1");
        $curNetStmt->execute(['cid' => $realCid]);
        $curNet = $curNetStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $newUsernameInput = null;
        if (isset($data['username'])) {
            $newUsernameInput = trim((string)$data['username']);
        } elseif (isset($data['pppoeUsername'])) {
            $newUsernameInput = trim((string)$data['pppoeUsername']);
        } elseif (isset($data['pppoe_username'])) {
            $newUsernameInput = trim((string)$data['pppoe_username']);
        }
        $oldUsername = trim((string)($curNet['username'] ?? ''));
        $usernameChanged = ($newUsernameInput !== null && $newUsernameInput !== $oldUsername);
        $renameQueued = false;
        $renameStatusMsg = null;

        if ($usernameChanged) {
            HierarchySecurityService::requirePermission($callerUid, 'pppoe_change_username');
            if ($newUsernameInput === '' || strlen($newUsernameInput) > 100 || preg_match('/\s/', $newUsernameInput)) {
                Response::error('PPPoE Secret Username must be 1 to 100 characters without spaces.', 400);
                return;
            }

            $dupNetStmt = $db->prepare("SELECT customer_id FROM customer_network_accounts WHERE tenant_id = :tid AND LOWER(username) = LOWER(:uname) AND customer_id != :cid LIMIT 1");
            $dupNetStmt->execute(['tid' => $customerTenantId, 'uname' => $newUsernameInput, 'cid' => $realCid]);
            if ($dupNetStmt->fetchColumn()) {
                Response::error("PPPoE username '{$newUsernameInput}' is already assigned to another subscriber.", 409);
                return;
            }

            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            MikrotikSyncService::ensurePendingPppoeRenamesTable($db);
            $dupPendStmt = $db->prepare("SELECT customer_id FROM pending_pppoe_renames WHERE tenant_id = :tid AND (LOWER(old_username) = LOWER(:u1) OR LOWER(new_username) = LOWER(:u2)) AND customer_id != :cid LIMIT 1");
            $dupPendStmt->execute(['tid' => $customerTenantId, 'u1' => $newUsernameInput, 'u2' => $newUsernameInput, 'cid' => $realCid]);
            if ($dupPendStmt->fetchColumn()) {
                Response::error("PPPoE username '{$newUsernameInput}' is reserved by a pending router sync.", 409);
                return;
            }

            if (strcasecmp($oldUsername, $newUsernameInput) !== 0) {
                try {
                    $chkRouter = MikrotikSyncService::getRouter($db, $realCid, $customerTenantId);
                    if ($chkRouter) {
                        $chkApi = MikrotikSyncService::connect($chkRouter, 2);
                        if ($chkApi) {
                            try {
                                $existingOnRouter = $chkApi->comm('/ppp/secret/print', ['?name' => $newUsernameInput]);
                                if (!empty($existingOnRouter[0]['.id'])) {
                                    Response::error("PPPoE username '{$newUsernameInput}' already exists on the router.", 409);
                                    return;
                                }
                            } finally {
                                try { $chkApi->disconnect(); } catch (\Throwable $ignored) {}
                            }
                        }
                    }
                } catch (\Throwable $ignored) {}
            }
        }

        $curSvcStmt = $db->prepare("SELECT access_profile_id, expires_at FROM customer_services WHERE customer_id = :cid LIMIT 1");
        $curSvcStmt->execute(['cid' => $realCid]);
        $curSvc = $curSvcStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $hasGeneralEdit = isset($data['fullName']) || isset($data['full_name'])
            || isset($data['phone']) || isset($data['mobileNumber'])
            || isset($data['alternatePhone']) || isset($data['alternate_phone'])
            || array_key_exists('email', $data)
            || array_key_exists('nationalId', $data) || array_key_exists('national_id', $data)
            || array_key_exists('taxIdentifier', $data) || array_key_exists('tax_identifier', $data)
            || isset($data['status'])
            || isset($data['installationAddress']) || isset($data['address']) || isset($data['installation_address'])
            || isset($data['billingAddress']) || isset($data['billing_address'])
            || isset($data['postalCode']) || isset($data['postal_code'])
            || isset($data['connectionDate']) || isset($data['connection_date'])
            || array_key_exists('internalNotes', $data) || array_key_exists('internal_notes', $data)
            || (isset($data['password']) && strlen(trim((string)$data['password'])) > 0)
            || !empty($data['billingCycle']) || !empty($data['billing_cycle'])
            || isset($data['dob'])
            || isset($data['clientCategory']) || isset($data['customerCategory']) || isset($data['customer_category'])
            || isset($data['metadata']['clientCategory']);
        if ($hasGeneralEdit) {
            HierarchySecurityService::requirePermission($callerUid, 'can_edit_customer');
        }

        $fields = [];
        $params = ['cid' => $realCid];

        if (isset($data['fullName']) || isset($data['full_name'])) {
            $fields[] = "full_name = :name";
            $params['name'] = trim($data['fullName'] ?? $data['full_name']);
        }
        if (isset($data['phone']) || isset($data['mobileNumber'])) {
            $fields[] = "phone = :phone";
            $params['phone'] = trim($data['phone'] ?? $data['mobileNumber']);
        }
        if (isset($data['alternatePhone']) || isset($data['alternate_phone'])) {
            $fields[] = "alternate_phone = :alt_phone";
            $params['alt_phone'] = trim($data['alternatePhone'] ?? $data['alternate_phone']);
        }
        if (array_key_exists('email', $data)) {
            $fields[] = "email = :email";
            $params['email'] = $data['email'] ? trim($data['email']) : null;
        }
        if (array_key_exists('nationalId', $data) || array_key_exists('national_id', $data)) {
            $fields[] = "national_id = :nid";
            $params['nid'] = $data['nationalId'] ?? $data['national_id'] ?? null;
        }
        if (array_key_exists('taxIdentifier', $data) || array_key_exists('tax_identifier', $data)) {
            $fields[] = "tax_identifier = :tax";
            $params['tax'] = $data['taxIdentifier'] ?? $data['tax_identifier'] ?? null;
        }
        if (isset($data['status'])) {
            $allowedStatuses = ['pending_activation', 'active', 'suspended', 'terminated', 'cancelled'];
            $candStatus = strtolower(trim((string)$data['status']));
            if (in_array($candStatus, $allowedStatuses, true)) {
                $fields[] = "status = :status";
                $params['status'] = $candStatus;
            }
        }
        // Billing status is controlled exclusively via Recharge/Renew, Invoice, and Cutoff actions
        if (isset($data['installationAddress']) || isset($data['address']) || isset($data['installation_address'])) {
            $fields[] = "installation_address = :addr";
            $params['addr'] = trim($data['installationAddress'] ?? $data['address'] ?? $data['installation_address']);
        }
        if (isset($data['billingAddress']) || isset($data['billing_address'])) {
            $fields[] = "billing_address = :baddr";
            $params['baddr'] = trim($data['billingAddress'] ?? $data['billing_address']);
        }
        if (isset($data['district']) || isset($data['city'])) {
            $fields[] = "city = :city";
            $params['city'] = trim($data['district'] ?? $data['city']);
        }
        if (isset($data['thana']) || isset($data['state_province'])) {
            $fields[] = "state_province = :thana";
            $params['thana'] = trim($data['thana'] ?? $data['state_province']);
        }
        if (isset($data['postalCode']) || isset($data['postal_code'])) {
            $fields[] = "postal_code = :pcode";
            $params['pcode'] = trim($data['postalCode'] ?? $data['postal_code']);
        }
        if (isset($data['connectionDate']) || isset($data['connection_date'])) {
            $cdate = trim((string)($data['connectionDate'] ?? $data['connection_date']));
            $fields[] = "connection_date = :cdate";
            $params['cdate'] = $cdate !== '' ? $cdate : null;
        }
        if (array_key_exists('internalNotes', $data) || array_key_exists('internal_notes', $data)) {
            $fields[] = "internal_notes = :notes";
            $params['notes'] = $data['internalNotes'] ?? $data['internal_notes'] ?? null;
        }

        // Handle metadata (merge existing with new area, subArea, dob, etc.)
        $meta = json_decode($customer['metadata'] ?? '{}', true) ?: [];
        if (isset($data['metadata']) && is_array($data['metadata'])) {
            $meta = array_merge($meta, $data['metadata']);
        }
        $zoneChanged = false;
        if (isset($data['area']) && trim((string)$data['area']) !== (string)($meta['area_name'] ?? '')) $zoneChanged = true;
        if (isset($data['subArea']) && trim((string)$data['subArea']) !== (string)($meta['sub_area_name'] ?? '')) $zoneChanged = true;
        if (isset($data['district']) && trim((string)$data['district']) !== (string)($customer['city'] ?? $meta['district'] ?? '')) $zoneChanged = true;
        if (isset($data['thana']) && trim((string)$data['thana']) !== (string)($customer['state_province'] ?? $meta['thana'] ?? '')) $zoneChanged = true;
        if (isset($data['zoneId']) && (string)$data['zoneId'] !== (string)($meta['zone_id'] ?? '')) $zoneChanged = true;
        if (isset($data['service_area_id']) && (string)$data['service_area_id'] !== (string)($meta['service_area_id'] ?? '')) $zoneChanged = true;
        if (isset($data['metadata']['area']) && (string)$data['metadata']['area'] !== (string)($meta['area_name'] ?? '')) $zoneChanged = true;
        if (isset($data['metadata']['subArea']) && (string)$data['metadata']['subArea'] !== (string)($meta['sub_area_name'] ?? '')) $zoneChanged = true;
        if ($zoneChanged) {
            HierarchySecurityService::requirePermission($callerUid, 'can_change_zone');
            $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
            if ($callerLevel > 0 && (isset($data['area']) || isset($data['service_area_id']) || isset($data['zoneId']) || isset($data['metadata']['area']))) {
                $targetAreaId = $data['service_area_id'] ?? $data['zoneId'] ?? null;
                $targetAreaName = $data['area'] ?? ($data['metadata']['area'] ?? null);
                if (!HierarchySecurityService::canUseServiceArea($callerUid, $customerTenantId, $targetAreaId, $targetAreaName)) {
                    Response::error('Access Denied: Selected service area is not permitted for your account.', 403);
                    return;
                }
            }
        }
        if (isset($data['area'])) $meta['area_name'] = $data['area'];
        if (isset($data['subArea'])) $meta['sub_area_name'] = $data['subArea'];
        if (isset($data['dob'])) $meta['dob'] = $data['dob'];
        if (isset($data['district'])) $meta['district'] = $data['district'];
        if (isset($data['thana'])) $meta['thana'] = $data['thana'];

        $rawCategoryUpdate = $data['clientCategory']
            ?? $data['customerCategory']
            ?? $data['customer_category']
            ?? ($data['metadata']['clientCategory'] ?? null);
        $switchedToFree = false;
        if ($rawCategoryUpdate !== null && $rawCategoryUpdate !== '') {
            $normalizedCat = self::normalizeCustomerCategory((string)$rawCategoryUpdate, $meta);
            $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
            if ($callerLevel > 0 && $normalizedCat === 'free') {
                Response::error('Access Denied: Only ISP administrators can set a customer to Free.', 403);
                return;
            }
            $fields[] = "customer_category = :ccat";
            $params['ccat'] = $normalizedCat;
            $meta['clientCategory'] = $normalizedCat;
            $meta['customer_type'] = $normalizedCat;
            $meta['is_vip'] = ($normalizedCat === 'vip');
            $meta['is_free'] = ($normalizedCat === 'free');
            if ($normalizedCat === 'free') {
                $switchedToFree = true;
                $fields[] = "billing_status = 'Paid'";
                $fields[] = "status = 'active'";
            }
        }

        $fields[] = "metadata = :meta";
        $params['meta'] = json_encode($meta, JSON_UNESCAPED_UNICODE);

        if (isset($data['ownerId']) || isset($data['owner_id'])) {
            $userRole = strtolower(trim($user['role'] ?? ''));
            $allowedRoles = ['admin', 'saas_admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin'];
            if (!in_array($userRole, $allowedRoles, true)) {
                Response::error('Access denied. Only ISP administrators and managers can transfer customer ownership.', 403);
                return;
            }
            $newOwnerId = (int)($data['ownerId'] ?? $data['owner_id']);
            require_once __DIR__ . '/../lib/HierarchySecurityService.php';
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            $ownerUser = HierarchySecurityService::getUser($newOwnerId);
            if (!$ownerUser || (int)($ownerUser['tenant_id'] ?? 0) !== $customerTenantId) {
                Response::error('Invalid target owner for this tenant', 400);
                return;
            }
            $fields[] = "owner_id = :oid";
            $params['oid'] = $newOwnerId;
            $fields[] = "owner_role = :orole";
            $params['orole'] = $ownerUser['role'] ?? 'reseller';
            $fields[] = "owner_role_level = :olevel";
            $params['olevel'] = $ownerUser['role_level'] ?? 10;
            $fields[] = "owner_path = :opath";
            $params['opath'] = $ownerUser['hierarchy_path'] ?? "/{$newOwnerId}/";
        }

        if (!empty($fields)) {
            $sql = "UPDATE customers SET " . implode(', ', $fields) . " WHERE customer_id = :cid";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
        }

        if ($switchedToFree) {
            try {
                $db->prepare("UPDATE customer_services SET status = 'active', expires_at = NULL, updated_at = NOW() WHERE customer_id = :cid AND status != 'cancelled'")
                   ->execute(['cid' => $realCid]);
                $db->prepare("UPDATE customer_network_accounts SET status = 'active', updated_at = NOW() WHERE customer_id = :cid")
                   ->execute(['cid' => $realCid]);
                require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                MikrotikSyncService::provisionCustomerSecret($db, $realCid, $customerTenantId);
            } catch (\Throwable $ignored) {}
        }

        // 2. Handle Network Account (username, password, mac, ip, router)
        $netFields = [];
        $netParams = ['cid' => $realCid];
        $newPassword = null;

        if ($usernameChanged) {
            $netFields[] = "username = :uname";
            $netParams['uname'] = $newUsernameInput;
        }

        if (isset($data['password']) && strlen(trim($data['password'])) > 0 && trim($data['password']) !== '••••••••') {
            $newPassword = trim($data['password']);
            $netFields[] = "password = :pwd";
            $netParams['pwd'] = $newPassword;
        }

        if (isset($data['macAddress']) || isset($data['mac_address'])) {
            $newMac = trim($data['macAddress'] ?? $data['mac_address']);
            if ($newMac !== (string)($curNet['mac_address'] ?? '')) {
                HierarchySecurityService::requirePermission($callerUid, 'pppoe_bind_mac');
            }
            $netFields[] = "mac_address = :mac";
            $netParams['mac'] = $newMac ?: null;

            if (!empty($newMac)) {
                require_once __DIR__ . '/../lib/MacVendorService.php';
                $vendor = MacVendorService::resolveVendor($newMac, $db);
                if ($vendor && $vendor !== 'Unknown') {
                    $netFields[] = "device_vendor = :dvendor";
                    $netParams['dvendor'] = $vendor;
                    $netFields[] = "vendor_source = 'macvendors.com'";
                }
            }
        }

        if (isset($data['ipAddress']) || isset($data['ip_address']) || isset($data['remote_address'])) {
            $newIp = trim($data['ipAddress'] ?? $data['ip_address'] ?? $data['remote_address']);
            if ($newIp !== (string)($curNet['remote_address'] ?? '')) {
                HierarchySecurityService::requirePermission($callerUid, 'pppoe_static_ip');
            }
            $netFields[] = "remote_address = :rip";
            $netParams['rip'] = $newIp ?: null;
        }

        if (!empty($netFields)) {
            $netSql = "UPDATE customer_network_accounts SET " . implode(', ', $netFields) . " WHERE customer_id = :cid";
            $stmtNet = $db->prepare($netSql);
            $stmtNet->execute($netParams);
        }

        if ($usernameChanged) {
            if ($oldUsername !== '') {
                try {
                    $db->prepare("UPDATE olt_onus SET pppoe_username = :newu WHERE tenant_id = :tid AND LOWER(pppoe_username) = LOWER(:oldu)")
                       ->execute(['newu' => $newUsernameInput, 'tid' => $customerTenantId, 'oldu' => $oldUsername]);
                } catch (\Throwable $ignored) {}
                try {
                    $db->prepare("UPDATE pending_router_cutoffs SET pppoe_username = :newu WHERE customer_id = :cid AND LOWER(pppoe_username) = LOWER(:oldu)")
                       ->execute(['newu' => $newUsernameInput, 'cid' => $realCid, 'oldu' => $oldUsername]);
                } catch (\Throwable $ignored) {}
                try {
                    $db->prepare("UPDATE router_tamper_alerts SET pppoe_username = :newu WHERE customer_id = :cid AND status = 'open' AND LOWER(pppoe_username) = LOWER(:oldu)")
                       ->execute(['newu' => $newUsernameInput, 'cid' => $realCid, 'oldu' => $oldUsername]);
                } catch (\Throwable $ignored) {}
            }

            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            $effectiveDevId = (int)($curNet['network_device_id'] ?? 0);
            $renameRes = MikrotikSyncService::renameCustomerPppoeUsername($db, $realCid, $customerTenantId, $effectiveDevId, $oldUsername, $newUsernameInput);
            $renameQueued = !empty($renameRes['queued']);
            $renameStatusMsg = $renameRes['message'] ?? null;

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $customerTenantId,
                    'user_id' => $callerUid,
                    'log_type' => 'client_task',
                    'action' => 'pppoe_username_change',
                    'module' => 'customers',
                    'target_id' => (string)$realCid,
                    'target_type' => 'customer',
                    'description' => "Changed PPPoE username from '{$oldUsername}' to '{$newUsernameInput}' for customer #{$realCid}" . ($renameQueued ? ' (queued for router sync)' : ''),
                    'metadata' => [
                        'customer_id' => $realCid,
                        'old_username' => $oldUsername,
                        'new_username' => $newUsernameInput,
                        'queued_for_router_sync' => $renameQueued,
                    ],
                ]);
            } catch (\Throwable $ignored) {}
        }

        if ($newPassword !== null) {
            // Also sync new password to MikroTik router secret if available
            try {
                require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                $router = MikrotikSyncService::getRouter($db, $realCid, $customerTenantId);
                if ($router) {
                    $api = MikrotikSyncService::connect($router, 2);
                    if ($api) {
                        $stmtU = $db->prepare("SELECT username FROM customer_network_accounts WHERE customer_id = :cid");
                        $stmtU->execute(['cid' => $realCid]);
                        $currUser = $stmtU->fetchColumn();
                        if ($currUser) {
                            $secrets = $api->comm('/ppp/secret/print', ['?name' => $currUser]);
                            if (!empty($secrets[0]['.id'])) {
                                $api->comm('/ppp/secret/set', [
                                    '.id' => $secrets[0]['.id'],
                                    'password' => $newPassword
                                ]);
                            }
                        }
                        $api->disconnect();
                    }
                }
            } catch (\Throwable $e) {}
        }

        // 3. Handle Package / Access Profile update if passed (routes through prorated upgrade + MikroTik sync)
        $newPlanId = $data['planId'] ?? $data['plan_id'] ?? $data['access_profile_id'] ?? null;
        if (!empty($newPlanId) && (string)$newPlanId !== (string)($curSvc['access_profile_id'] ?? '')) {
            HierarchySecurityService::requirePermission($callerUid, 'can_change_package');
            require_once __DIR__ . '/BillingController.php';
            try {
                BillingController::executePackageChange($db, $user, $customerTenantId, (int)$realCid, (int)$newPlanId);
            } catch (DomainException | InvalidArgumentException $de) {
                $code = str_contains($de->getMessage(), 'assigned to your account') ? 403 : 400;
                Response::error($de->getMessage(), $code);
                return;
            }
        }

        // 4. Handle Server / Router change if passed (ONLY ISP Admin / Level 0 can change server!)
        $callerRole = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($callerRole) === 0 || $callerRole === 'saas_admin');

        $newServerId = $data['serverId'] ?? $data['server_id'] ?? $data['network_device_id'] ?? null;
        if ($isLevel0 && $newServerId !== null && $newServerId !== '') {
            $parsedSrvId = ((int)$newServerId > 0) ? (int)$newServerId : null;

            // Update or insert customer_services
            $chkCs = $db->prepare("SELECT customer_service_id FROM customer_services WHERE customer_id = :cid LIMIT 1");
            $chkCs->execute(['cid' => $realCid]);
            $hasCs = $chkCs->fetchColumn();

            if ($hasCs) {
                $stmtSrv = $db->prepare("UPDATE customer_services SET network_device_id = :did WHERE customer_id = :cid");
                $stmtSrv->execute(['did' => $parsedSrvId, 'cid' => $realCid]);
            } else {
                $stmtSrv = $db->prepare("INSERT INTO customer_services 
                    (tenant_id, customer_id, network_device_id, protocol, billing_cycle, status, starts_at, expires_at, created_by)
                    VALUES (:tid, :cid, :did, 'pppoe', 'monthly', 'active', NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY), :uid)");
                $stmtSrv->execute([
                    'tid' => $customerTenantId,
                    'cid' => $realCid,
                    'did' => $parsedSrvId,
                    'uid' => (int)$user['user_id']
                ]);
            }

            // Update or insert customer_network_accounts
            $chkNa = $db->prepare("SELECT network_account_id FROM customer_network_accounts WHERE customer_id = :cid LIMIT 1");
            $chkNa->execute(['cid' => $realCid]);
            $hasNa = $chkNa->fetchColumn();

            if ($hasNa) {
                $stmtNetSrv = $db->prepare("UPDATE customer_network_accounts SET network_device_id = :did WHERE customer_id = :cid");
                $stmtNetSrv->execute(['did' => $parsedSrvId, 'cid' => $realCid]);
            } else {
                $uname = !empty($data['username']) ? trim($data['username']) : ($customer['customer_code'] ?? 'user' . $realCid);
                $stmtNetSrv = $db->prepare("INSERT INTO customer_network_accounts 
                    (tenant_id, customer_id, network_device_id, protocol, username, password, status, is_online)
                    VALUES (:tid, :cid, :did, 'pppoe', :uname, '123456', 'active', 0)");
                $stmtNetSrv->execute([
                    'tid' => $customerTenantId,
                    'cid' => $realCid,
                    'did' => $parsedSrvId,
                    'uname' => $uname
                ]);
            }
        }

        // 5. Handle billingCycle if passed
        if (!empty($data['billingCycle']) || !empty($data['billing_cycle'])) {
            $bCycle = trim($data['billingCycle'] ?? $data['billing_cycle']);
            $stmtBc = $db->prepare("UPDATE customer_services SET billing_cycle = :bc WHERE customer_id = :cid");
            $stmtBc->execute(['bc' => $bCycle, 'cid' => $realCid]);
        }

        // 6. Handle expiryDate if passed
        if (!empty($data['expiryDate']) || !empty($data['expiry_date'])) {
            HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_extend_date');
            $expDate = trim($data['expiryDate'] ?? $data['expiry_date']);
            $newExpTs = strtotime($expDate);
            if ($newExpTs === false) {
                Response::error('Invalid expiry date format.', 400);
                return;
            }

            $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
            $oldBaseTs = (!empty($curSvc['expires_at']) && strtotime($curSvc['expires_at']) > time())
                ? strtotime($curSvc['expires_at'])
                : time();
            $addedDays = (int)ceil(($newExpTs - $oldBaseTs) / 86400);

            if ($callerLevel > 0 && $addedDays > 0) {
                $planId = (int)($data['packageId'] ?? $data['package_id'] ?? $curSvc['access_profile_id'] ?? 0);
                if ($planId <= 0) {
                    Response::error('Customer package not found. Cannot extend expiry without an assigned package.', 400);
                    return;
                }

                $stmtPkg = $db->prepare("SELECT access_profile_id, profile_name, price FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid LIMIT 1");
                $stmtPkg->execute(['pid' => $planId, 'tid' => $customerTenantId]);
                $pkgRow = $stmtPkg->fetch(PDO::FETCH_ASSOC);
                if (!$pkgRow || (float)$pkgRow['price'] <= 0) {
                    Response::error('Selected package has invalid server price configuration.', 400);
                    return;
                }

                require_once __DIR__ . '/../lib/BillingCronService.php';
                require_once __DIR__ . '/../lib/WalletLedgerService.php';

                $daysInMonth = (int)date('t', $oldBaseTs);
                if ($daysInMonth <= 0) {
                    $daysInMonth = 30;
                }
                $retailCalc = ((float)$pkgRow['price'] / $daysInMonth) * $addedDays;
                $totalAmount = $retailCalc < 1 ? max(1.0, round($retailCalc, 2)) : (float)round($retailCalc);

                $db->beginTransaction();
                try {
                    $invNumber = TenantSequenceService::generateNextCode($db, (string)$customerTenantId, 'invoice', 4);
                    $rechargeResult = WalletLedgerService::rechargeWithMarginCascade(
                        $callerUid,
                        $realCid,
                        $planId,
                        $invNumber,
                        $customerTenantId,
                        1,
                        $addedDays,
                        $daysInMonth
                    );
                    $actorDeduction = (float)($rechargeResult['actor_deduction'] ?? $totalAmount);
                    $rechargeRef = $rechargeResult['recharge_ref'] ?? null;

                    $db->prepare("UPDATE customer_services SET expires_at = :exp, status = 'active' WHERE customer_id = :cid")
                       ->execute(['exp' => $expDate, 'cid' => $realCid]);
                    $db->prepare("UPDATE customers SET status = 'active', billing_status = 'Paid' WHERE customer_id = :cid")
                       ->execute(['cid' => $realCid]);

                    $notes = "Expiry Extension: {$addedDays} Day(s) (Package: " . ($pkgRow['profile_name'] ?? 'Plan') . ")" . ($rechargeRef ? " • Ref: {$rechargeRef}" : '');
                    $db->prepare("INSERT INTO invoices
                        (tenant_id, customer_id, invoice_number, invoice_no, invoice_date, due_date, status, subtotal, total_amount, paid_amount, balance_due, base_price, sell_price, collected_by, charged_user_id, renew_mode, notes, previous_expire_date, new_expire_date, created_by)
                        VALUES (:tid, :cid, :inv_num, :inv_no, CURDATE(), CURDATE(), 'paid', :sub, :tot, :paid, 0.00, :base, :sell, :coll, :chg, 'DAY_RENEW', :notes, :prev_exp, :new_exp, :uid)")
                       ->execute([
                           'tid' => $customerTenantId,
                           'cid' => $realCid,
                           'inv_num' => $invNumber,
                           'inv_no' => $invNumber,
                           'sub' => $totalAmount,
                           'tot' => $totalAmount,
                           'paid' => $totalAmount,
                           'base' => $actorDeduction,
                           'sell' => $totalAmount,
                           'coll' => $callerUid,
                           'chg' => $callerUid,
                           'notes' => $notes,
                           'prev_exp' => $curSvc['expires_at'] ?? null,
                           'new_exp' => $expDate,
                           'uid' => $callerUid,
                       ]);

                    $invId = (int)$db->lastInsertId();

                    $trxRef = 'TRX-EXT-' . strtoupper(bin2hex(random_bytes(4)));
                    $db->prepare("INSERT INTO transactions
                        (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description, metadata)
                        VALUES (:tid, :cid, :ref, 'RENEW_DEBIT', :amt, 'cash', :uid, :role, :coll, :descr, :meta)")
                       ->execute([
                           'tid' => $customerTenantId,
                           'cid' => $realCid,
                           'ref' => $trxRef,
                           'amt' => $actorDeduction,
                           'uid' => $callerUid,
                           'role' => $user['role'] ?? 'reseller',
                           'coll' => $callerUid,
                           'descr' => "Customer expiry extension ({$addedDays} Days)",
                           'meta' => json_encode([
                               'invoice_id' => $invId,
                               'invoice_number' => $invNumber,
                               'retail_amount' => $totalAmount,
                               'actor_deduction' => $actorDeduction,
                           ]),
                       ]);

                    $db->commit();
                } catch (DomainException $de) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    Response::error($de->getMessage(), 400);
                    return;
                } catch (Throwable $extErr) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    error_log('Expiry extension billing error: ' . $extErr->getMessage());
                    Response::error('Failed to extend expiry date.', 500);
                    return;
                }
            } else {
                $stmtExp = $db->prepare("UPDATE customer_services SET expires_at = :exp WHERE customer_id = :cid");
                $stmtExp->execute(['exp' => $expDate, 'cid' => $realCid]);
            }

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $user['user_id'] ?? null,
                    'log_type' => 'client_task',
                    'action' => 'extend_expiry_date',
                    'module' => 'customers',
                    'target_id' => (string)$realCid,
                    'target_type' => 'customer',
                    'description' => "Modified validity expiration date to {$expDate} for customer #{$realCid}",
                    'metadata' => ['customer_id' => $realCid, 'new_expiry' => $expDate, 'added_days' => max(0, $addedDays)],
                ]);
            } catch (\Throwable $actErr) {}
        }

        if (!empty($customerTenantId)) {
            self::evaluateSaasAutoUpgrade($db, (int)$customerTenantId, isset($user['user_id']) ? (int)$user['user_id'] : null, 'customer_update');
            RedisClient::invalidateTenantScope($customerTenantId, ['dash', 'areas']);
        }

        Response::json([
            'success' => true,
            'message' => $renameQueued
                ? 'Customer updated. Router is offline, so PPPoE username rename has been queued for automatic cron sync.'
                : 'Customer updated successfully',
            'queuedForRouterSync' => $renameQueued,
            'routerSyncMessage' => $renameStatusMsg,
        ]);
    }

    public static function delete(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_delete_customer');

        // 1. Locate customer by customer_id or customer_code (tenant-scoped)
        $sqlC = "SELECT * FROM customers WHERE (customer_id = :id OR customer_code = :code)";
        $paramsC = ['id' => is_numeric($id) ? (int)$id : 0, 'code' => $id];
        if ($tenantId !== null) {
            $sqlC .= " AND tenant_id = :tid";
            $paramsC['tid'] = $tenantId;
        }
        $sqlC .= " LIMIT 1";
        $stmtC = $db->prepare($sqlC);
        $stmtC->execute($paramsC);
        $customer = $stmtC->fetch();
        if (!$customer) {
            Response::error('Customer not found', 404);
            return;
        }

        $cid = (int)$customer['customer_id'];
        $customerTenantId = (int)$customer['tenant_id'];

        // Enforce hierarchy scoping
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tenantId !== null ? (int)$tenantId : $customerTenantId);

        // Best effort: Remove PPPoE secret & active sessions from MikroTik router
        try {
            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            $router = MikrotikSyncService::getRouter($db, $cid, $customerTenantId);
            if ($router) {
                $api = MikrotikSyncService::connect($router, 2);
                if ($api) {
                    $stmtU = $db->prepare("SELECT username FROM customer_network_accounts WHERE customer_id = :cid");
                    $stmtU->execute(['cid' => $cid]);
                    $currUser = $stmtU->fetchColumn();
                    if ($currUser) {
                        $actives = $api->comm('/ppp/active/print', ['?name' => $currUser]);
                        if (!empty($actives[0]['.id'])) {
                            $api->comm('/ppp/active/remove', ['.id' => $actives[0]['.id']]);
                        }
                        $secrets = $api->comm('/ppp/secret/print', ['?name' => $currUser]);
                        if (!empty($secrets[0]['.id'])) {
                            $api->comm('/ppp/secret/remove', ['.id' => $secrets[0]['.id']]);
                        }
                    }
                }
            }
        } catch (\Throwable $mtErr) {
            error_log("Mikrotik delete customer secret notice: " . $mtErr->getMessage());
        }

        // 2. Perform permanent cascading deletion
        $db->beginTransaction();
        try {
            $db->prepare("DELETE FROM customer_network_accounts WHERE customer_id = :cid")->execute(['cid' => $cid]);
            $db->prepare("DELETE FROM customer_services WHERE customer_id = :cid")->execute(['cid' => $cid]);
            $db->prepare("DELETE FROM client_task_logs WHERE customer_id = :cid")->execute(['cid' => $cid]);
            $db->prepare("DELETE FROM customer_tickets WHERE customer_id = :cid")->execute(['cid' => $cid]);
            $db->prepare("DELETE FROM payment_intents WHERE customer_id = :cid")->execute(['cid' => $cid]);
            $db->prepare("DELETE FROM invoices WHERE customer_id = :cid")->execute(['cid' => $cid]);
            $db->prepare("DELETE FROM transactions WHERE customer_id = :cid")->execute(['cid' => $cid]);
            try {
                $db->prepare("DELETE FROM router_tamper_alerts WHERE customer_id = :cid")->execute(['cid' => $cid]);
            } catch (\Throwable $ignore) {}
            $db->prepare("UPDATE wallet_ledger SET source_customer_id = NULL WHERE source_customer_id = :cid")->execute(['cid' => $cid]);

            if (!empty($customer['login_user_id'])) {
                $db->prepare("DELETE FROM users WHERE user_id = :uid AND role = 'customer'")->execute(['uid' => $customer['login_user_id']]);
            }

            $stmtDel = $db->prepare("DELETE FROM customers WHERE customer_id = :id");
            $stmtDel->execute(['id' => $cid]);

            $db->commit();

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $customerTenantId,
                    'user_id' => $user['user_id'] ?? null,
                    'log_type' => 'client_task',
                    'action' => 'customer_delete',
                    'module' => 'customers',
                    'target_id' => (string)$cid,
                    'target_type' => 'customer',
                    'description' => "Permanently deleted customer record #{$cid} (" . ($customer['full_name'] ?? 'Customer') . ")",
                    'metadata' => [
                        'customer_id' => $cid,
                        'customer_code' => $customer['customer_code'] ?? null,
                    ],
                ]);
            } catch (\Throwable $actErr) {}
        } catch (\Throwable $e) {
            $db->rollBack();
            error_log('Customer delete error: ' . $e->getMessage());
            Response::error('Failed to permanently delete customer. Please try again later.', 500);
            return;
        }

        RedisClient::invalidateTenantScope($customer['tenant_id'] ?? $tenantId, ['dash', 'areas']);

        Response::json([
            'success' => true,
            'message' => 'Customer permanently deleted successfully',
        ]);
    }

    /**
     * Bulk/all customer permanent deletion strictly restricted to SaaS Admin.
     * Other roles must process Left / Delete individually one-by-one.
     */
    public static function deleteAll(): void {
        $user = AuthMiddleware::requireAuth();
        if (strtolower((string)($user['role'] ?? '')) !== 'saas_admin') {
            Response::error('Forbidden: Only SaaS Admin can delete all customers at once.', 403);
            return;
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $tenantId = !empty($data['tenantId']) ? (int)$data['tenantId'] : (int)(AuthMiddleware::getTenantId() ?? 0);
        if ($tenantId <= 0) {
            Response::error('Target tenant is required to delete customers.', 400);
            return;
        }

        $requestedIds = [];
        if (!empty($data['customerIds']) && is_array($data['customerIds'])) {
            $requestedIds = array_values(array_unique(array_filter(array_map('intval', $data['customerIds']), fn($v) => $v > 0)));
        }
        $deleteAllFlag = !empty($data['deleteAll']);

        if (empty($requestedIds) && !$deleteAllFlag) {
            Response::error('Specify deleteAll or valid customerIds.', 400);
            return;
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/ActivityLogger.php';
        ActivityLogger::ensureTable($db);

        if (!empty($requestedIds)) {
            $placeholders = implode(',', array_fill(0, count($requestedIds), '?'));
            $stmtFetch = $db->prepare("SELECT customer_id, login_user_id FROM customers WHERE tenant_id = ? AND customer_id IN ({$placeholders})");
            $stmtFetch->execute(array_merge([$tenantId], $requestedIds));
        } else {
            $stmtFetch = $db->prepare("SELECT customer_id, login_user_id FROM customers WHERE tenant_id = ?");
            $stmtFetch->execute([$tenantId]);
        }

        $rows = $stmtFetch->fetchAll(PDO::FETCH_ASSOC);
        if (empty($rows)) {
            Response::json([
                'success' => true,
                'deletedCount' => 0,
                'message' => 'No customers found to delete',
            ]);
            return;
        }

        $customerIds = array_values(array_unique(array_map(fn($r) => (int)$r['customer_id'], $rows)));
        $loginUserIds = array_values(array_unique(array_filter(array_map(fn($r) => (int)($r['login_user_id'] ?? 0), $rows))));

        // Best-effort MikroTik cleanup grouped once per router
        try {
            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            $byDevice = [];
            foreach (array_chunk($customerIds, 500) as $idChunk) {
                $ph = implode(',', array_fill(0, count($idChunk), '?'));
                $stmtNet = $db->prepare("SELECT DISTINCT network_device_id, username FROM customer_network_accounts WHERE tenant_id = ? AND customer_id IN ({$ph}) AND network_device_id IS NOT NULL AND username IS NOT NULL AND username != ''");
                $stmtNet->execute(array_merge([$tenantId], $idChunk));
                foreach ($stmtNet->fetchAll(PDO::FETCH_ASSOC) as $nr) {
                    $did = (int)$nr['network_device_id'];
                    if ($did > 0) {
                        $byDevice[$did][] = (string)$nr['username'];
                    }
                }
            }
            $stmtDev = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
            foreach ($byDevice as $did => $usernames) {
                $stmtDev->execute(['did' => $did, 'tid' => $tenantId]);
                $router = $stmtDev->fetch(PDO::FETCH_ASSOC);
                if (!$router) continue;
                $api = MikrotikSyncService::connect($router, 2);
                if (!$api) continue;
                try {
                    foreach (array_unique($usernames) as $uname) {
                        try {
                            $actives = $api->comm('/ppp/active/print', ['?name' => $uname]);
                            if (!empty($actives[0]['.id'])) {
                                $api->comm('/ppp/active/remove', ['.id' => $actives[0]['.id']]);
                            }
                            $secrets = $api->comm('/ppp/secret/print', ['?name' => $uname]);
                            if (!empty($secrets[0]['.id'])) {
                                $api->comm('/ppp/secret/remove', ['.id' => $secrets[0]['.id']]);
                            }
                        } catch (\Throwable $ignore) {}
                    }
                } finally {
                    $api->disconnect();
                }
            }
        } catch (\Throwable $mtErr) {
            error_log("Mikrotik bulk delete notice: " . $mtErr->getMessage());
        }

        $db->beginTransaction();
        try {
            $tablesByCid = [
                'customer_network_accounts',
                'customer_services',
                'client_task_logs',
                'customer_tickets',
                'payment_intents',
                'invoices',
                'transactions',
            ];
            foreach (array_chunk($customerIds, 500) as $idChunk) {
                $ph = implode(',', array_fill(0, count($idChunk), '?'));
                foreach ($tablesByCid as $tbl) {
                    $db->prepare("DELETE FROM {$tbl} WHERE customer_id IN ({$ph})")->execute($idChunk);
                }
                try {
                    $db->prepare("DELETE FROM router_tamper_alerts WHERE customer_id IN ({$ph})")->execute($idChunk);
                } catch (\Throwable $ignore) {}
                $db->prepare("UPDATE wallet_ledger SET source_customer_id = NULL WHERE source_customer_id IN ({$ph})")->execute($idChunk);
                $db->prepare("DELETE FROM customers WHERE tenant_id = ? AND customer_id IN ({$ph})")->execute(array_merge([$tenantId], $idChunk));
            }

            foreach (array_chunk($loginUserIds, 500) as $uChunk) {
                $ph = implode(',', array_fill(0, count($uChunk), '?'));
                $db->prepare("DELETE FROM users WHERE role = 'customer' AND user_id IN ({$ph})")->execute($uChunk);
            }

            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Bulk customer delete error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
            return;
        }

        $deletedCount = count($customerIds);
        try {
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'customer_delete_all',
                'module' => 'customers',
                'target_id' => null,
                'target_type' => 'customer_batch',
                'description' => "SaaS Admin permanently deleted {$deletedCount} customer(s) for tenant #{$tenantId}",
                'metadata' => [
                    'deleted_count' => $deletedCount,
                    'delete_all' => $deleteAllFlag && empty($requestedIds),
                ],
            ]);
        } catch (\Throwable $ignore) {}

        Response::json([
            'success' => true,
            'deletedCount' => $deletedCount,
            'message' => "Deleted {$deletedCount} customer(s) successfully",
        ]);
    }

    public static function services(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $cid = is_numeric($id) ? (int)$id : (int)self::getRealCustomerId($db, $id, $tenantId, false);
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tenantId ? (int)$tenantId : null);

        $stmt = $db->prepare("SELECT cs.*, ap.profile_name, ap.price, nd.device_name 
            FROM customer_services cs
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN network_devices nd ON nd.network_device_id = cs.network_device_id
            WHERE cs.customer_id = :cid AND cs.tenant_id = :tid
            ORDER BY cs.customer_service_id DESC");
        $stmt->execute(['cid' => $cid, 'tid' => $tenantId]);
        $rows = $stmt->fetchAll();

        Response::json([
            'success' => true,
            'data' => $rows ?: [],
        ]);
    }

    public static function networkAccounts(string $id): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $cid = is_numeric($id) ? (int)$id : (int)self::getRealCustomerId($db, $id, $tenantId, false);
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tenantId ? (int)$tenantId : null);

        $stmt = $db->prepare("SELECT na.*, nd.device_name 
            FROM customer_network_accounts na
            LEFT JOIN network_devices nd ON nd.network_device_id = na.network_device_id
            WHERE na.customer_id = :cid AND na.tenant_id = :tid");
        $stmt->execute(['cid' => $cid, 'tid' => $tenantId]);
        $rows = $stmt->fetchAll() ?: [];

        $hidePassword = HierarchySecurityService::hasPermission((int)$user['user_id'], 'hide_customer_password');
        if ($hidePassword) {
            foreach ($rows as &$r) {
                if (isset($r['password']) && $r['password'] !== '') {
                    $r['password'] = '••••••••';
                }
            }
            unset($r);
        }

        Response::json([
            'success' => true,
            'data' => $rows,
        ]);
    }

    public static function billingSummary(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $cid = is_numeric($id) ? (int)$id : (int)self::getRealCustomerId($db, $id, $tenantId, false);
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tenantId ? (int)$tenantId : null);

        $stmt = $db->prepare("SELECT 
            COALESCE(SUM(total_amount), 0) as totalBilled,
            COALESCE(SUM(paid_amount), 0) as totalPaid,
            COALESCE(SUM(balance_due), 0) as totalDue
            FROM invoices WHERE customer_id = :cid AND tenant_id = :tid");
        $stmt->execute(['cid' => $cid, 'tid' => $tenantId]);
        $row = $stmt->fetch();

        Response::json([
            'success' => true,
            'data' => [
                'totalBilled' => (float)($row['totalBilled'] ?? 0),
                'totalPaid' => (float)($row['totalPaid'] ?? 0),
                'totalDue' => (float)($row['totalDue'] ?? 0),
            ],
        ]);
    }

    public static function reportsResellerWise(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        if (!empty($tenantId)) {
            require_once __DIR__ . '/TenantsController.php';
            TenantsController::requireFeature($db, (int)$tenantId, 'reseller_enabled', true, 'Reseller');
        }

        $scope = HierarchySecurityService::getDownwardScopeClause((int)$user['user_id'], $tenantId ? (int)$tenantId : null, 'c', 'u');
        $whereSql = !empty($scope['whereSql']) ? $scope['whereSql'] : "c.tenant_id = :tid";
        $params = $scope['params'];
        if (empty($params['scope_tenant_id']) && $tenantId) {
            $params['tid'] = $tenantId;
        }

        $stmt = $db->prepare("SELECT 
            u.user_id as resellerId,
            COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.username, 'Direct / Admin') as resellerName,
            u.role as resellerRole,
            COUNT(c.customer_id) as total,
            SUM(CASE WHEN c.status = 'active' AND (COALESCE(c.customer_category, 'prepaid') = 'free' OR COALESCE(c.billing_status, '') != 'Expired') THEN 1 ELSE 0 END) as active,
            SUM(CASE WHEN c.billing_status = 'Expired' AND COALESCE(c.customer_category, 'prepaid') != 'free' THEN 1 ELSE 0 END) as expired,
            SUM(CASE WHEN c.status = 'cancelled' THEN 1 ELSE 0 END) as `left`,
            SUM(CASE WHEN c.status = 'pending_activation' THEN 1 ELSE 0 END) as pending,
            COUNT(c.customer_id) as pppoe,
            0 as hotspot,
            SUM(CASE WHEN c.customer_category = 'free' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_free'))) = 'true' THEN 1 ELSE 0 END) as free,
            SUM(CASE WHEN c.customer_category = 'vip' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_vip'))) = 'true' THEN 1 ELSE 0 END) as vip
            FROM customers c
            LEFT JOIN users u ON u.user_id = c.owner_id
            WHERE {$whereSql}
            GROUP BY u.user_id, u.first_name, u.last_name, u.username, u.role");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $mapped = array_map(function($r) {
            $uLookup = strtolower(trim((string)($row['username'] ?? '')));
            $mLookup = strtoupper(str_replace(['-', '.', ' '], ':', trim((string)($row['mac_address'] ?? ''))));
            $matchedOnu = ($uLookup !== '' && isset($onuByUser[$uLookup]))
                ? $onuByUser[$uLookup]
                : (($mLookup !== '' && isset($onuByMac[$mLookup])) ? $onuByMac[$mLookup] : null);
            $onuIdShort = $matchedOnu
                ? (str_contains((string)($matchedOnu['onu_id'] ?? ''), ':') ? explode(':', (string)$matchedOnu['onu_id'])[1] : (string)($matchedOnu['onu_id'] ?? ''))
                : null;
            $ponLabel = $matchedOnu
                ? trim((string)($matchedOnu['pon_port_name'] ?: ('PON ' . ($matchedOnu['pon_port'] ?? '')))) . ($onuIdShort ? " (#{$onuIdShort})" : '')
                : null;

            return [
                'resellerId' => $r['resellerId'] !== null ? (string)$r['resellerId'] : null,
                'resellerName' => (string)($r['resellerName'] ?? 'Direct / Admin'),
                'resellerRole' => $r['resellerRole'],
                'total' => (int)($r['total'] ?? 0),
                'active' => (int)($r['active'] ?? 0),
                'expired' => (int)($r['expired'] ?? 0),
                'left' => (int)($r['left'] ?? 0),
                'pending' => (int)($r['pending'] ?? 0),
                'pppoe' => (int)($r['pppoe'] ?? 0),
                'hotspot' => (int)($r['hotspot'] ?? 0),
                'free' => (int)($r['free'] ?? 0),
                'vip' => (int)($r['vip'] ?? 0),
            ];
        }, $rows ?: []);

        Response::json($mapped);
    }

    public static function reportsAreaWise(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $scope = HierarchySecurityService::getDownwardScopeClause((int)$user['user_id'], $tenantId ? (int)$tenantId : null, 'c', 'u');
        $whereSql = !empty($scope['whereSql']) ? $scope['whereSql'] : "c.tenant_id = :tid";
        $params = $scope['params'];
        if (empty($params['scope_tenant_id']) && $tenantId) {
            $params['tid'] = $tenantId;
        }

        $stmt = $db->prepare("SELECT 
            COALESCE(sa.name, NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area_name')), ''), NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area')), ''), 'Unassigned Area') as areaName,
            COUNT(DISTINCT c.customer_id) as total,
            COUNT(DISTINCT CASE WHEN c.status = 'active' AND (COALESCE(c.customer_category, 'prepaid') = 'free' OR COALESCE(c.billing_status, '') NOT IN ('Expired', 'Left')) THEN c.customer_id END) as active,
            COUNT(DISTINCT CASE WHEN COALESCE(c.customer_category, 'prepaid') != 'free' AND (c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW())) AND c.status NOT IN ('cancelled', 'terminated') THEN c.customer_id END) as expired,
            COUNT(DISTINCT CASE WHEN c.status IN ('cancelled', 'terminated', 'left') OR c.billing_status = 'Left' THEN c.customer_id END) as `left`,
            COUNT(DISTINCT CASE WHEN c.status = 'pending_activation' OR c.billing_status = 'Pending' THEN c.customer_id END) as pending,
            COUNT(DISTINCT CASE WHEN COALESCE(na.protocol, cs.protocol, 'pppoe') = 'pppoe' AND c.customer_id IS NOT NULL THEN c.customer_id END) as pppoe,
            COUNT(DISTINCT CASE WHEN COALESCE(na.protocol, cs.protocol) = 'hotspot' THEN c.customer_id END) as hotspot,
            COUNT(DISTINCT CASE WHEN c.customer_category = 'free'
                    OR c.customer_type = 'free' 
                    OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_free'))) = 'true' 
                    OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.customer_type'))) = 'free' 
                    OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.type'))) = 'free' 
                THEN c.customer_id END) as free,
            COUNT(DISTINCT CASE WHEN c.customer_category = 'vip'
                    OR c.customer_type = 'vip' 
                    OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_vip'))) = 'true' 
                    OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.customer_type'))) = 'vip' 
                    OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.type'))) = 'vip' 
                THEN c.customer_id END) as vip
            FROM customers c
            LEFT JOIN users u ON u.user_id = c.owner_id
            LEFT JOIN service_areas sa ON sa.tenant_id = c.tenant_id AND (
                sa.service_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')) AS UNSIGNED)
                OR sa.name = JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id'))
                OR sa.name = JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area_name'))
                OR sa.name = JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area'))
            )
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE {$whereSql}
            GROUP BY COALESCE(sa.name, NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area_name')), ''), NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.area')), ''), 'Unassigned Area')");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $mapped = array_map(function($r) {
            $uLookup = strtolower(trim((string)($row['username'] ?? '')));
            $mLookup = strtoupper(str_replace(['-', '.', ' '], ':', trim((string)($row['mac_address'] ?? ''))));
            $matchedOnu = ($uLookup !== '' && isset($onuByUser[$uLookup]))
                ? $onuByUser[$uLookup]
                : (($mLookup !== '' && isset($onuByMac[$mLookup])) ? $onuByMac[$mLookup] : null);
            $onuIdShort = $matchedOnu
                ? (str_contains((string)($matchedOnu['onu_id'] ?? ''), ':') ? explode(':', (string)$matchedOnu['onu_id'])[1] : (string)($matchedOnu['onu_id'] ?? ''))
                : null;
            $ponLabel = $matchedOnu
                ? trim((string)($matchedOnu['pon_port_name'] ?: ('PON ' . ($matchedOnu['pon_port'] ?? '')))) . ($onuIdShort ? " (#{$onuIdShort})" : '')
                : null;

            return [
                'areaName' => (string)($r['areaName'] ?? 'Unassigned Area'),
                'total' => (int)($r['total'] ?? 0),
                'active' => (int)($r['active'] ?? 0),
                'expired' => (int)($r['expired'] ?? 0),
                'left' => (int)($r['left'] ?? 0),
                'pending' => (int)($r['pending'] ?? 0),
                'pppoe' => (int)($r['pppoe'] ?? 0),
                'hotspot' => (int)($r['hotspot'] ?? 0),
                'free' => (int)($r['free'] ?? 0),
                'vip' => (int)($r['vip'] ?? 0),
            ];
        }, $rows ?: []);

        Response::json($mapped);
    }

    public static function reportsServerWise(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();

        // Server-wise customers report is restricted to ISP Admin / Company roles only
        $role = strtolower($user['role'] ?? $user['role_code'] ?? '');
        $allowedRoles = ['admin', 'manager', 'isp_admin', 'tenant_admin', 'saas_admin', 'super_admin'];
        if (!in_array($role, $allowedRoles, true)) {
            Response::error('Access denied. Server-wise customer reports are restricted to ISP Admin/Company only.', 403);
            return;
        }

        $db = Database::getConnection();

        // 1. Fetch all router devices registered for this tenant
        $routerStmt = $db->prepare("SELECT 
            network_device_id as serverId,
            device_name as serverName,
            management_ip as serverIp,
            status as deviceStatus
            FROM network_devices 
            WHERE tenant_id = :tid AND device_type = 'router'
            ORDER BY device_name ASC");
        $routerStmt->execute(['tid' => $tenantId]);
        $routers = $routerStmt->fetchAll() ?: [];

        // 2. Fetch customer metrics aggregated per server/router
        $custStmt = $db->prepare("SELECT 
            COALESCE(cs.network_device_id, 0) as serverId,
            COALESCE(nd.device_name, 'Direct / Unassigned') as serverName,
            nd.management_ip as serverIp,
            nd.status as deviceStatus,
            COUNT(c.customer_id) as total,
            SUM(CASE WHEN c.status = 'active' AND COALESCE(c.billing_status, '') != 'Left' THEN 1 ELSE 0 END) as active,
            SUM(CASE WHEN c.status = 'active' AND COALESCE(c.billing_status, '') != 'Left' AND na.is_online = 1 THEN 1 ELSE 0 END) as online_cnt,
            SUM(CASE WHEN c.status = 'active' AND COALESCE(c.billing_status, '') != 'Left' AND (na.is_online = 0 OR na.is_online IS NULL) THEN 1 ELSE 0 END) as offline_cnt,
            SUM(CASE WHEN (c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW())) AND c.status NOT IN ('cancelled', 'terminated', 'left') AND COALESCE(c.billing_status, '') != 'Left' THEN 1 ELSE 0 END) as expired_cnt,
            SUM(CASE WHEN c.status IN ('cancelled', 'terminated', 'left') OR c.billing_status = 'Left' THEN 1 ELSE 0 END) as left_cnt,
            SUM(CASE WHEN c.status = 'pending_activation' OR c.billing_status = 'Pending' THEN 1 ELSE 0 END) as pending_cnt,
            COUNT(c.customer_id) as pppoe,
            0 as hotspot,
            SUM(CASE WHEN c.customer_category = 'free' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_free'))) = 'true' THEN 1 ELSE 0 END) as free,
            SUM(CASE WHEN c.customer_category = 'vip' OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.is_vip'))) = 'true' THEN 1 ELSE 0 END) as vip
            FROM customers c
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
            LEFT JOIN network_devices nd ON nd.network_device_id = cs.network_device_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.tenant_id = :tid
            GROUP BY COALESCE(cs.network_device_id, 0), nd.device_name, nd.management_ip, nd.status");
        $custStmt->execute(['tid' => $tenantId]);
        $custRows = $custStmt->fetchAll() ?: [];

        // Index server stats by serverId
        $custMap = [];
        foreach ($custRows as $cr) {
            $sId = (string)($cr['serverId'] ?? 0);
            $custMap[$sId] = $cr;
        }

        // 3. Fetch reseller / POP breakdown per server
        $resellerStmt = $db->prepare("SELECT 
            COALESCE(cs.network_device_id, 0) as serverId,
            c.owner_id as resellerId,
            COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))), ''), u.username, 'Direct Office') as resellerName,
            COUNT(c.customer_id) as total,
            SUM(CASE WHEN c.status = 'active' AND COALESCE(c.billing_status, '') != 'Left' THEN 1 ELSE 0 END) as active,
            SUM(CASE WHEN c.status = 'active' AND COALESCE(c.billing_status, '') != 'Left' AND na.is_online = 1 THEN 1 ELSE 0 END) as online_cnt,
            SUM(CASE WHEN c.status = 'active' AND COALESCE(c.billing_status, '') != 'Left' AND (na.is_online = 0 OR na.is_online IS NULL) THEN 1 ELSE 0 END) as offline_cnt,
            SUM(CASE WHEN (c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW())) AND c.status NOT IN ('cancelled', 'terminated', 'left') AND COALESCE(c.billing_status, '') != 'Left' THEN 1 ELSE 0 END) as expired_cnt,
            SUM(CASE WHEN c.status IN ('cancelled', 'terminated', 'left') OR c.billing_status = 'Left' THEN 1 ELSE 0 END) as left_cnt
            FROM customers c
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN users u ON u.user_id = c.owner_id
            WHERE c.tenant_id = :tid
            GROUP BY COALESCE(cs.network_device_id, 0), c.owner_id, u.first_name, u.last_name, u.username
            ORDER BY active DESC, total DESC");
        $resellerStmt->execute(['tid' => $tenantId]);
        $resellerRows = $resellerStmt->fetchAll() ?: [];

        // Group resellers by serverId
        $resellersByServer = [];
        foreach ($resellerRows as $rr) {
            $sId = (string)($rr['serverId'] ?? 0);
            if (!isset($resellersByServer[$sId])) {
                $resellersByServer[$sId] = [];
            }
            $resellersByServer[$sId][] = [
                'resellerId' => $rr['resellerId'],
                'resellerName' => $rr['resellerName'],
                'total' => (int)($rr['total'] ?? 0),
                'active' => (int)($rr['active'] ?? 0),
                'online' => (int)($rr['online_cnt'] ?? 0),
                'offline' => (int)($rr['offline_cnt'] ?? 0),
                'expired' => (int)($rr['expired_cnt'] ?? 0),
                'left' => (int)($rr['left_cnt'] ?? 0),
            ];
        }

        // 4. Build consolidated response
        $result = [];
        $handledServerIds = [];

        // First, add all defined routers
        foreach ($routers as $r) {
            $sId = (string)$r['serverId'];
            $handledServerIds[$sId] = true;
            $stats = $custMap[$sId] ?? null;

            $total = (int)($stats['total'] ?? 0);
            $active = (int)($stats['active'] ?? 0);
            $online = (int)($stats['online_cnt'] ?? 0);
            $offline = (int)($stats['offline_cnt'] ?? 0);
            $expired = (int)($stats['expired_cnt'] ?? 0);
            $left = (int)($stats['left_cnt'] ?? 0);
            $pending = (int)($stats['pending_cnt'] ?? 0);

            $result[] = [
                'serverId' => $sId,
                'serverName' => $r['serverName'] ?: 'Router #' . $sId,
                'serverIp' => $r['serverIp'] ?? null,
                'deviceStatus' => $r['deviceStatus'] ?? 'active',
                'total' => $total,
                'active' => $active,
                'online' => $online,
                'offline' => $offline,
                'expired' => $expired,
                'left' => $left,
                'pending' => $pending,
                'pppoe' => (int)($stats['pppoe'] ?? $total),
                'hotspot' => 0,
                'free' => 0,
                'vip' => 0,
                'resellers' => $resellersByServer[$sId] ?? [],
            ];
        }

        // Next, check for any customers on unassigned/other servers not already handled
        foreach ($custMap as $sId => $stats) {
            if (!isset($handledServerIds[$sId]) && (int)($stats['total'] ?? 0) > 0) {
                $total = (int)($stats['total'] ?? 0);
                $active = (int)($stats['active'] ?? 0);
                $online = (int)($stats['online_cnt'] ?? 0);
                $offline = (int)($stats['offline_cnt'] ?? 0);
                $expired = (int)($stats['expired_cnt'] ?? 0);

                $result[] = [
                    'serverId' => $sId === '0' ? null : $sId,
                    'serverName' => $stats['serverName'] ?: 'Other / Unassigned',
                    'serverIp' => $stats['serverIp'] ?? null,
                    'deviceStatus' => $stats['deviceStatus'] ?? 'active',
                    'total' => $total,
                    'active' => $active,
                    'online' => $online,
                    'offline' => $offline,
                    'expired' => $expired,
                    'left' => (int)($stats['left_cnt'] ?? 0),
                    'pending' => (int)($stats['pending_cnt'] ?? 0),
                    'pppoe' => (int)($stats['pppoe'] ?? $total),
                    'hotspot' => 0,
                    'free' => 0,
                    'vip' => 0,
                    'resellers' => $resellersByServer[$sId] ?? [],
                ];
            }
        }

        Response::json($result);
    }

    private static function getRealCustomerId(PDO $db, string $id, ?string $tenantId, bool $isSaas, ?int $callerUserId = null): ?string {
        if ($isSaas || $tenantId === null) {
            $stmt = $db->prepare("SELECT customer_id FROM customers WHERE customer_id = :id OR customer_code = :code LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id]);
        } else {
            $stmt = $db->prepare("SELECT customer_id FROM customers WHERE (customer_id = :id OR customer_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id, 'tid' => $tenantId]);
        }
        $val = $stmt->fetchColumn();
        if ($val === false) {
            return null;
        }
        $uid = $callerUserId ?? (int)(AuthMiddleware::getUser()['user_id'] ?? 0);
        if ($uid > 0 && !$isSaas) {
            HierarchySecurityService::canViewCustomer($uid, (int)$val, $tenantId !== null ? (int)$tenantId : null);
        }
        return (string)$val;
    }

    public static function macStatus(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $callerUid = (int)$user['user_id'];
        if (
            !HierarchySecurityService::hasPermission($callerUid, 'pppoe_manage')
            && !HierarchySecurityService::hasPermission($callerUid, 'pppoe_bind_mac')
        ) {
            Response::error("Forbidden: You do not have permission to view MAC binding status", 403);
            return;
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $status = MikrotikSyncService::getMacBindingStatus($db, $realCid, $tenantId);

        Response::json([
            'success' => true,
            'data' => $status,
        ]);
    }

    public static function syncSession(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $allowProvision = !empty($_GET['provision']);
        HierarchySecurityService::requirePermission((int)$user['user_id'], $allowProvision ? 'pppoe_create' : 'pppoe_manage');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $res = MikrotikSyncService::syncCustomer($db, $realCid, $tenantId, $allowProvision);

        Response::json($res);
    }

    public static function refreshOnu(string $id): void {
        $user = AuthMiddleware::requireStaffAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        // Resolve actual customer tenant_id for saas_admin cross-tenant inspections
        $stmtT = $db->prepare('SELECT tenant_id FROM customers WHERE customer_id = ? LIMIT 1');
        $stmtT->execute([$realCid]);
        $custTenant = (int)($stmtT->fetchColumn() ?: $tenantId);

        require_once __DIR__ . '/../lib/OltSyncService.php';
        $res = OltSyncService::refreshCustomerOnu($db, $custTenant, (int)$realCid);
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Unable to refresh optical terminal status', 422);
            return;
        }

        Response::json($res);
    }

    public static function onuHistory(string $id): void {
        $user = AuthMiddleware::requireStaffAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        $days = isset($_GET['days']) ? max(1, min(30, (int)$_GET['days'])) : 15;

        $cStmt = $db->prepare("SELECT c.tenant_id AS c_tid, na.username, na.mac_address
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.customer_id = :cid LIMIT 1");
        $cStmt->execute(['cid' => $realCid]);
        $cust = $cStmt->fetch(PDO::FETCH_ASSOC);
        $custTenant = (int)($cust['c_tid'] ?? $tenantId ?? 0);
        $effTid = (int)($tenantId ?: $custTenant);

        $targetMac = !empty($cust['mac_address']) ? strtoupper(str_replace(['-', '.', ' '], ':', trim((string)$cust['mac_address']))) : '';
        $targetUser = trim((string)($cust['username'] ?? ''));

        $clauses = [];
        $params = ['tid' => $effTid, 'ctid' => $custTenant];
        if ($targetMac !== '') {
            $clauses[] = "(o.router_mac = :rmac OR o.mac_address = :mmac)";
            $params['rmac'] = $targetMac;
            $params['mmac'] = $targetMac;
        }
        if ($targetUser !== '') {
            $clauses[] = "(o.pppoe_username IS NOT NULL AND LOWER(o.pppoe_username) = LOWER(:uname))";
            $params['uname'] = $targetUser;
        }

        require_once __DIR__ . '/../lib/OltLaserHistoryService.php';

        $matchedOnu = [];
        if (!empty($clauses)) {
            $sql = "SELECT o.* FROM olt_onus o
                    WHERE (o.tenant_id = :tid OR o.tenant_id = :ctid)
                      AND (" . implode(' OR ', $clauses) . ")
                    LIMIT 1";
            $st = $db->prepare($sql);
            $st->execute($params);
            $matchedOnu = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        }

        if (!empty($matchedOnu)) {
            OltLaserHistoryService::seedInitialPointIfMissing($db, $matchedOnu);
        }

        $history = OltLaserHistoryService::getCustomerHistory($db, $effTid, $custTenant, $matchedOnu, $days);

        Response::json([
            'success' => true,
            'data' => $history,
        ]);
    }

    public static function highTraffic(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/MonthlyTrafficService.php';
        $effTid = ($tenantId !== null && (int)$tenantId > 0) ? (int)$tenantId : null;

        $report = MonthlyTrafficService::getHighTrafficReport($db, $user, $effTid, [
            'month' => $_GET['month'] ?? null,
            'serverId' => $_GET['serverId'] ?? 'all',
            'minGb' => $_GET['minGb'] ?? 0,
            'sort' => $_GET['sort'] ?? 'total',
            'limit' => $_GET['limit'] ?? 50,
            'search' => $_GET['search'] ?? '',
        ]);

        Response::json([
            'success' => true,
            'data' => $report,
        ]);
    }

    public static function secondRouterRouters(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        if (!$tenantId) {
            Response::error('Tenant context required', 400);
            return;
        }
        TenantsController::requireFeature($db, (int)$tenantId, 'second_router_enabled', false, '2nd Router List');

        require_once __DIR__ . '/../lib/MikrotikSecondRouterService.php';
        $routers = MikrotikSecondRouterService::getTenantRouters($db, (int)$tenantId);

        Response::json([
            'success' => true,
            'data' => $routers,
        ]);
    }

    public static function secondRouterUsers(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        if (!$tenantId) {
            Response::error('Tenant context required', 400);
            return;
        }
        TenantsController::requireFeature($db, (int)$tenantId, 'second_router_enabled', false, '2nd Router List');

        $rawIds = $_GET['router_ids'] ?? $_GET['routerIds'] ?? '';
        $routerIds = is_array($rawIds) ? $rawIds : explode(',', (string)$rawIds);
        $listName = (string)($_GET['list_name'] ?? $_GET['listName'] ?? 'SECOND_ROUTER_LIST');

        require_once __DIR__ . '/../lib/MikrotikSecondRouterService.php';
        $result = MikrotikSecondRouterService::scanSelectedRouters($db, $user, (int)$tenantId, $routerIds, $listName);

        Response::json([
            'success' => true,
            'data' => $result,
        ]);
    }

    public static function secondRouterSetup(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        if (!$tenantId) {
            Response::error('Tenant context required', 400);
            return;
        }
        TenantsController::requireFeature($db, (int)$tenantId, 'second_router_enabled', false, '2nd Router List');

        $role = strtolower(trim((string)($user['role'] ?? $user['role_code'] ?? '')));
        if (HierarchySecurityService::getHierarchyLevel($role) !== 0 && $role !== 'saas_admin') {
            HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $routerIds = is_array($data['routerIds'] ?? null) ? $data['routerIds'] : [];
        $detectEnabled = array_key_exists('detectEnabled', $data) ? (bool)$data['detectEnabled'] : true;
        $blockEnabled = !empty($data['blockEnabled']);
        $listName = (string)($data['listName'] ?? 'SECOND_ROUTER_LIST');
        $timeout = trim((string)($data['timeout'] ?? '00:10:00'));
        if (!preg_match('/^\d{2}:\d{2}:\d{2}$|^\d+[smhdw]$/i', $timeout)) {
            $timeout = '00:10:00';
        }

        require_once __DIR__ . '/../lib/MikrotikSecondRouterService.php';
        $res = MikrotikSecondRouterService::provisionRouters(
            $db,
            (int)$tenantId,
            $routerIds,
            $detectEnabled,
            $blockEnabled,
            $listName,
            $timeout
        );

        Response::json($res);
    }

    public static function secondRouterAction(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        if (!$tenantId) {
            Response::error('Tenant context required', 400);
            return;
        }
        TenantsController::requireFeature($db, (int)$tenantId, 'second_router_enabled', false, '2nd Router List');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = trim((string)($data['action'] ?? ''));
        $routerId = (int)($data['routerId'] ?? 0);
        $ipAddress = trim((string)($data['ipAddress'] ?? ''));
        $username = trim((string)($data['username'] ?? ''));
        $listName = (string)($data['listName'] ?? 'SECOND_ROUTER_LIST');

        $role = strtolower(trim((string)($user['role'] ?? $user['role_code'] ?? '')));
        if (HierarchySecurityService::getHierarchyLevel($role) !== 0 && $role !== 'saas_admin') {
            $perm = ($action === 'disconnect') ? 'pppoe_disconnect' : 'pppoe_manage';
            HierarchySecurityService::requirePermission((int)$user['user_id'], $perm);
        }

        require_once __DIR__ . '/../lib/MikrotikSecondRouterService.php';
        $res = MikrotikSecondRouterService::performAction(
            $db,
            (int)$tenantId,
            $routerId,
            $action,
            $ipAddress,
            $username,
            $listName
        );

        Response::json($res);
    }

    public static function provisionSecret(string $id): void {
        $user = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_create');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $res = MikrotikSyncService::provisionSecret($db, $realCid, $tenantId);

        Response::json($res);
    }

    public static function disconnectSession(string $id): void {
        $user = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_disconnect');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $res = MikrotikSyncService::disconnect($db, $realCid, $tenantId);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'pppoe_disconnect',
                'module' => 'network',
                'target_id' => (string)$realCid,
                'target_type' => 'customer',
                'description' => "Disconnected active PPPoE session from MikroTik router for customer #{$realCid}",
                'metadata' => ['customer_id' => $realCid, 'action' => 'disconnect'],
            ]);
        } catch (\Throwable $actErr) {}

        Response::json($res);
    }

    public static function toggleSuspend(string $id): void {
        $user = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_edit_customer');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $res = MikrotikSyncService::toggleSuspend($db, $realCid, $tenantId);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'suspend_toggle',
                'module' => 'customers',
                'target_id' => (string)$realCid,
                'target_type' => 'customer',
                'description' => "Toggled customer suspension status for subscriber #{$realCid}",
                'metadata' => ['customer_id' => $realCid, 'result' => $res],
            ]);
        } catch (\Throwable $actErr) {}

        if (($res['newStatus'] ?? ($res['status'] ?? '')) === 'active' || !empty($res['success'])) {
            self::evaluateSaasAutoUpgrade($db, (int)$tenantId, isset($user['user_id']) ? (int)$user['user_id'] : null, 'customer_unsuspend');
        }

        Response::json($res);
    }

    public static function bindMac(string $id): void {
        $user = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_bind_mac');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin', (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $mac = !empty($body['mac']) ? trim($body['mac']) : null;

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $res = MikrotikSyncService::bindMac($db, $realCid, $mac, $tenantId);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'bind_mac_address',
                'module' => 'network',
                'target_id' => (string)$realCid,
                'target_type' => 'customer',
                'description' => "Bound caller MAC address (" . ($mac ?: 'Caller MAC') . ") to PPPoE subscriber #{$realCid}",
                'metadata' => ['customer_id' => $realCid, 'mac' => $mac],
            ]);
        } catch (\Throwable $actErr) {}

        Response::json($res);
    }

    public static function getRouter(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        $isSaas = (($user['role'] ?? '') === 'saas_admin');
        $realCid = self::getRealCustomerId($db, $id, $tenantId, $isSaas, (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        $stmt = $db->prepare("SELECT c.metadata, na.remote_address
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $realCid]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
        $meta = !empty($row['metadata']) ? (json_decode($row['metadata'], true) ?: []) : [];
        $cfg = is_array($meta['router_config'] ?? null) ? $meta['router_config'] : [];
        $hidePwd = HierarchySecurityService::hasPermission((int)$user['user_id'], 'hide_customer_password');

        Response::json([
            'success' => true,
            'data' => [
                'routerIp' => (string)($cfg['routerIp'] ?? ($row['remote_address'] ?? '')),
                'routerModel' => (string)($cfg['routerModel'] ?? ''),
                'routerPort' => (string)($cfg['routerPort'] ?? '80'),
                'routerUsername' => (string)($cfg['routerUsername'] ?? ''),
                'routerPassword' => $hidePwd ? '' : (string)($cfg['routerPassword'] ?? ''),
            ],
        ]);
    }

    public static function saveRouter(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_edit_customer');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        $isSaas = (($user['role'] ?? '') === 'saas_admin');
        $realCid = self::getRealCustomerId($db, $id, $tenantId, $isSaas, (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $routerIp = trim((string)($data['routerIp'] ?? ''));
        if ($routerIp === '') {
            Response::error('Router IP address is required', 400);
            return;
        }
        $routerModel = trim((string)($data['routerModel'] ?? ''));
        $rawPort = trim((string)($data['routerPort'] ?? '80'));
        $routerPort = ($rawPort !== '' && ctype_digit($rawPort) && (int)$rawPort >= 1 && (int)$rawPort <= 65535) ? $rawPort : '80';
        $routerUsername = trim((string)($data['routerUsername'] ?? ($data['username'] ?? '')));
        $incomingPwd = array_key_exists('routerPassword', $data)
            ? (string)$data['routerPassword']
            : (string)($data['password'] ?? '');

        $stmt = $db->prepare("SELECT tenant_id, metadata FROM customers WHERE customer_id = :cid LIMIT 1");
        $stmt->execute(['cid' => $realCid]);
        $cust = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$cust) {
            Response::error('Customer not found', 404);
            return;
        }

        $meta = !empty($cust['metadata']) ? (json_decode($cust['metadata'], true) ?: []) : [];
        $existingCfg = is_array($meta['router_config'] ?? null) ? $meta['router_config'] : [];
        $hidePwd = HierarchySecurityService::hasPermission((int)$user['user_id'], 'hide_customer_password');
        $finalPwd = ($hidePwd && $incomingPwd === '')
            ? (string)($existingCfg['routerPassword'] ?? '')
            : $incomingPwd;

        $routerCfg = [
            'routerIp' => $routerIp,
            'routerModel' => $routerModel,
            'routerPort' => $routerPort,
            'routerUsername' => $routerUsername,
            'routerPassword' => $finalPwd,
            'updatedAt' => date('c'),
        ];
        $meta['router_config'] = $routerCfg;

        $upStmt = $db->prepare("UPDATE customers SET metadata = :meta, updated_at = NOW() WHERE customer_id = :cid");
        $upStmt->execute([
            'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
            'cid' => $realCid,
        ]);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => (int)($cust['tenant_id'] ?? $tenantId ?? 1),
                'user_id' => (int)$user['user_id'],
                'log_type' => 'client_task',
                'action' => 'save_customer_router',
                'module' => 'customers',
                'target_id' => (string)$realCid,
                'target_type' => 'customer',
                'description' => "Saved CPE router config ({$routerIp}:{$routerPort}) for customer #{$realCid}",
                'metadata' => ['customer_id' => $realCid, 'router_ip' => $routerIp, 'router_port' => $routerPort],
            ]);
        } catch (\Throwable $ignored) {}

        Response::json([
            'success' => true,
            'message' => 'Router login configuration saved',
            'data' => [
                'routerIp' => $routerIp,
                'routerModel' => $routerModel,
                'routerPort' => $routerPort,
                'routerUsername' => $routerUsername,
                'routerPassword' => $hidePwd ? '' : $finalPwd,
            ],
        ]);
    }

    public static function ping(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $realCid = self::getRealCustomerId($db, $id, $tenantId, ($user['role'] ?? '') === 'saas_admin');
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $res = MikrotikSyncService::pingCustomer($db, $realCid, $tenantId);

        Response::json(array_merge([
            'success' => $res['success'] ?? false,
            'data' => $res,
        ], $res));
    }

    public static function markLeft(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_delete_customer');
        $db = Database::getConnection();
        $isSaas = (($user['role'] ?? '') === 'saas_admin');
        $realCid = self::getRealCustomerId($db, $id, $tenantId, $isSaas, (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }
        if ($isSaas || $tenantId === null) {
            $stmt = $db->prepare("UPDATE customers SET status = 'cancelled', billing_status = 'Left' WHERE customer_id = :cid");
            $stmt->execute(['cid' => $realCid]);
        } else {
            $stmt = $db->prepare("UPDATE customers SET status = 'cancelled', billing_status = 'Left' WHERE customer_id = :cid AND tenant_id = :tid");
            $stmt->execute(['cid' => $realCid, 'tid' => $tenantId]);
        }

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId ?? 1,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'customer_left',
                'module' => 'customers',
                'target_id' => (string)$realCid,
                'target_type' => 'customer',
                'description' => "Marked customer account #{$realCid} as left/cancelled",
                'metadata' => ['customer_id' => $realCid, 'status' => 'cancelled'],
            ]);
        } catch (\Throwable $actErr) {}

        Response::json([
            'success' => true,
            'message' => 'Customer marked as left/inactive',
        ]);
    }

    public static function activateLeft(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_edit_customer');
        $db = Database::getConnection();
        $isSaas = (($user['role'] ?? '') === 'saas_admin');
        $realCid = self::getRealCustomerId($db, $id, $tenantId, $isSaas, (int)$user['user_id']);
        if (!$realCid) {
            Response::error('Customer not found', 404);
            return;
        }
        if ($isSaas || $tenantId === null) {
            $stmt = $db->prepare("UPDATE customers SET status = 'active', billing_status = 'Paid' WHERE customer_id = :cid");
            $stmt->execute(['cid' => $realCid]);
        } else {
            $stmt = $db->prepare("UPDATE customers SET status = 'active', billing_status = 'Paid' WHERE customer_id = :cid AND tenant_id = :tid");
            $stmt->execute(['cid' => $realCid, 'tid' => $tenantId]);
        }

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId ?? 1,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'customer_reactivated',
                'module' => 'customers',
                'target_id' => (string)$realCid,
                'target_type' => 'customer',
                'description' => "Reactivated previously cancelled customer #{$realCid}",
                'metadata' => ['customer_id' => $realCid, 'status' => 'active'],
            ]);
        } catch (\Throwable $actErr) {}

        if ($tenantId) {
            self::evaluateSaasAutoUpgrade($db, (int)$tenantId, isset($user['user_id']) ? (int)$user['user_id'] : null, 'customer_reactivate');
        }

        Response::json([
            'success' => true,
            'message' => 'Customer account reactivated successfully',
        ]);
    }

    public static function importBatch(): void {
        $user = AuthMiddleware::requireAuth();
        $role = strtolower(trim($user['role'] ?? ''));
        if (!in_array($role, ['saas_admin', 'admin', 'manager', 'isp_admin', 'tenant_admin', 'super_admin'], true)) {
            Response::error('Access denied. Customer import is restricted to ISP administrators only.', 403);
            return;
        }
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $clients = $data['clients'] ?? [];
        if (empty($clients) || !is_array($clients)) {
            Response::error('No clients provided for import', 400);
            return;
        }

        $importTarget = $data['importTarget'] ?? 'admin';
        $importAs = strtolower($data['importAs'] ?? 'prepaid');
        $globalExpiryDate = !empty($data['expiryDate']) ? trim($data['expiryDate']) : null;
        $globalInvoiceMonth = !empty($data['invoiceMonth']) ? trim($data['invoiceMonth']) : date('Y-m');
        $createInvoice = isset($data['createInvoice']) ? (bool)$data['createInvoice'] : true;
        $defaultDeviceId = $data['defaultDeviceId'] ?? null;
        $defaultPackageId = $data['defaultPackageId'] ?? null;
        $defaultAreaId = $data['defaultAreaId'] ?? null;
        $globalDistrict = !empty($data['district']) ? trim((string)$data['district']) : null;
        $globalThana = !empty($data['thana']) ? trim((string)$data['thana']) : null;

        $db = Database::getConnection();
        ActivityLogger::ensureTable($db);
        require_once __DIR__ . '/../lib/CustomerImportAuditHelper.php';
        $actor = CustomerImportAuditHelper::resolveActor($user, $data, $tenantId ? (int)$tenantId : null, $db);

        $db->beginTransaction();

        try {
            // Determine owner (never assign ISP customers to saas_admin)
            $requestedOwnerId = ($importTarget !== 'admin' && !empty($importTarget)) ? (int)$importTarget : null;
            $ownerCtx = CustomerImportAuditHelper::resolveTargetOwner(
                $db,
                $user,
                $tenantId ? (int)$tenantId : null,
                $requestedOwnerId
            );
            $ownerId = $ownerCtx['ownerId'];
            $ownerUser = $ownerCtx['ownerUser'];
            $ownerRole = $ownerCtx['ownerRole'];
            $ownerLevel = $ownerCtx['ownerLevel'];
            $ownerPath = $ownerCtx['ownerPath'];

            $hasTenantScope = !empty($tenantId);
            $isSaasGlobal = (!$hasTenantScope && $role === 'saas_admin') ? 1 : 0;

            // Pre-fetch routers for tenant
            $routerStmt = $db->prepare("SELECT network_device_id, LOWER(device_name) as dname, management_ip FROM network_devices WHERE tenant_id = :tid OR :is_saas_global = 1");
            $routerStmt->execute(['tid' => $tenantId, 'is_saas_global' => $isSaasGlobal]);
            $routerMap = [];
            $firstRouterId = null;
            while ($r = $routerStmt->fetch()) {
                if (!$firstRouterId) $firstRouterId = $r['network_device_id'];
                $routerMap[trim($r['dname'])] = $r['network_device_id'];
                $routerMap[trim($r['management_ip'])] = $r['network_device_id'];
            }

            // Pre-fetch packages for tenant (track router-scoped map + fallback)
            $pkgStmt = $db->prepare("SELECT access_profile_id, network_device_id, LOWER(profile_name) as pprof, LOWER(COALESCE(mikrotik_profile_name, '')) as mprof, price FROM access_profiles WHERE tenant_id = :tid OR :is_saas_global = 1");
            $pkgStmt->execute(['tid' => $tenantId, 'is_saas_global' => $isSaasGlobal]);
            $pkgMapByRouter = [];
            $pkgMap = [];
            $pkgPrices = [];
            $firstPkgId = null;
            while ($p = $pkgStmt->fetch()) {
                $pid = $p['access_profile_id'];
                $pDevId = (int)($p['network_device_id'] ?? 0);
                if (!$firstPkgId) $firstPkgId = $pid;
                $pkgPrices[$pid] = (float)$p['price'];
                foreach (array_filter([trim((string)$p['pprof']), trim((string)$p['mprof'])]) as $k) {
                    $pkgMapByRouter[$pDevId][$k] = $pid;
                    if (!isset($pkgMap[$k]) || $pDevId === 0) {
                        $pkgMap[$k] = $pid;
                    }
                }
            }

            // Pre-fetch areas
            $areaStmt = $db->prepare("SELECT service_area_id, LOWER(name) as aname FROM service_areas WHERE tenant_id = :tid");
            $areaStmt->execute(['tid' => $tenantId]);
            $areaMap = [];
            while ($a = $areaStmt->fetch()) {
                $areaMap[trim($a['aname'])] = $a['service_area_id'];
            }

            // Pre-fetch existing pppoe usernames and customer codes
            $existingUsernamesStmt = $db->prepare("SELECT LOWER(username) FROM customer_network_accounts WHERE tenant_id = :tid");
            $existingUsernamesStmt->execute(['tid' => $tenantId]);
            $existingUsernames = array_flip($existingUsernamesStmt->fetchAll(PDO::FETCH_COLUMN));

            $existingCodesStmt = $db->query("SELECT LOWER(customer_code) FROM customers WHERE customer_code IS NOT NULL");
            $existingCodes = array_flip($existingCodesStmt->fetchAll(PDO::FETCH_COLUMN));

            $imported = 0;
            $skipped = 0;
            $invoicedCount = 0;
            $errors = [];

            // Prepared statements
            $stmtCustomer = $db->prepare("INSERT INTO customers 
                (tenant_id, customer_code, customer_type, full_name, email, phone, installation_address, city, state_province, district, thana, status, billing_status, connection_date, owner_id, owner_role, owner_role_level, owner_path, metadata, created_by)
                VALUES (:tid, :code, :type, :name, :email, :phone, :addr, :city, :state_prov, :district, :thana, :status, :bstatus, :conn_date, :oid, :orole, :olevel, :opath, :meta, :created_by)");

            $stmtService = $db->prepare("INSERT INTO customer_services 
                (tenant_id, customer_id, access_profile_id, network_device_id, protocol, billing_cycle, status, starts_at, expires_at, created_by)
                VALUES (:tid, :cid, :pid, :did, 'pppoe', 'monthly', :cstatus, :starts, :expires, :uid)");

            $stmtNet = $db->prepare("INSERT INTO customer_network_accounts 
                (tenant_id, customer_id, network_device_id, protocol, username, password, status, is_online)
                VALUES (:tid, :cid, :did, 'pppoe', :uname, :pwd, :nstatus, 0)");

            foreach ($clients as $idx => $row) {
                $name = trim($row['name'] ?? $row['full_name'] ?? $row['client_name'] ?? '');
                $pppoeId = trim($row['pppoe_id'] ?? $row['username'] ?? $row['user_id'] ?? '');
                $rawPkg = trim($row['package'] ?? $row['plan'] ?? $row['package_name'] ?? '');
                $phone = trim($row['mobile'] ?? $row['phone'] ?? $row['mobile_no'] ?? '');
                $password = trim($row['pppoe_pass'] ?? $row['password'] ?? 'pass123');
                $email = !empty($row['email']) ? trim($row['email']) : null;
                $address = !empty($row['address']) ? trim($row['address']) : 'Dhaka, Bangladesh';
                $status = !empty($row['status']) ? strtolower(trim($row['status'])) : 'active';
                if (!in_array($status, ['active', 'suspended', 'pending', 'cancelled'])) $status = 'active';

                if (empty($name) || empty($pppoeId)) {
                    $errors[] = "Row #" . ($idx + 1) . ": Name and PPPoE Username are required";
                    $skipped++;
                    continue;
                }

                $lowerPppoe = strtolower($pppoeId);
                if (isset($existingUsernames[$lowerPppoe])) {
                    $errors[] = "Row #" . ($idx + 1) . " (User: {$pppoeId}): PPPoE username already exists in software";
                    $skipped++;
                    continue;
                }

                // Resolve router first so package lookup prefers this router's profile
                $deviceId = $defaultDeviceId;
                $rawRouter = trim($row['router'] ?? $row['server'] ?? '');
                if (!empty($rawRouter) && isset($routerMap[strtolower($rawRouter)])) {
                    $deviceId = $routerMap[strtolower($rawRouter)];
                }
                if (!$deviceId) {
                    $deviceId = $firstRouterId;
                }

                // Resolve package
                $pkgId = $defaultPackageId;
                if (!empty($rawPkg)) {
                    $rawPkgKey = strtolower($rawPkg);
                    $didInt = (int)$deviceId;
                    if ($didInt > 0 && isset($pkgMapByRouter[$didInt][$rawPkgKey])) {
                        $pkgId = $pkgMapByRouter[$didInt][$rawPkgKey];
                    } elseif (isset($pkgMap[$rawPkgKey])) {
                        $pkgId = $pkgMap[$rawPkgKey];
                    }
                } elseif (!empty($row['package_id']) && isset($pkgPrices[$row['package_id']])) {
                    $pkgId = $row['package_id'];
                }
                if (!$pkgId) {
                    $pkgId = $firstPkgId;
                }
                if (!$pkgId) {
                    $errors[] = "Row #" . ($idx + 1) . " (User: {$pppoeId}): No valid package found in system";
                    $skipped++;
                    continue;
                }
                if (!$deviceId) {
                    $errors[] = "Row #" . ($idx + 1) . " (User: {$pppoeId}): No network router configured";
                    $skipped++;
                    continue;
                }

                // Resolve area
                $areaId = $defaultAreaId;
                $rawArea = trim($row['area'] ?? $row['zone'] ?? '');
                if (!empty($rawArea) && isset($areaMap[strtolower($rawArea)])) {
                    $areaId = $areaMap[strtolower($rawArea)];
                }

                // Generate collision-free customer code
                $rawCode = preg_replace('/\D/', '', (string)($row['client_code'] ?? ''));
                if (!empty($rawCode) && strlen($rawCode) >= 6 && !isset($existingCodes[strtolower($rawCode)])) {
                    $customerCode = $rawCode;
                } else {
                    do {
                        $customerCode = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'customer', 6);
                    } while (isset($existingCodes[strtolower($customerCode)]));
                }
                $existingCodes[strtolower($customerCode)] = true;

                // Dates & Expiry
                $joinDate = !empty($row['join_date']) ? date('Y-m-d', strtotime($row['join_date'])) : date('Y-m-d');
                $hasExplicitExpiry = !empty($row['expiry_date']) || !empty($globalExpiryDate);
                $rowExpiry = !empty($row['expiry_date']) ? date('Y-m-d', strtotime($row['expiry_date'])) : null;

                if ($hasExplicitExpiry) {
                    $effectiveExpiry = $globalExpiryDate ?: $rowExpiry;
                    $isExpired = (strtotime($effectiveExpiry . ' 23:59:59') < time());
                    $billingStatus = $isExpired ? 'Expired' : 'Paid';
                } else {
                    // Rule: If no expiry date is given during import, customer is EXPIRED
                    $effectiveExpiry = date('Y-m-d', strtotime('-1 day'));
                    $isExpired = true;
                    $billingStatus = 'Expired';
                }

                if ($billingStatus === 'Expired' && $status === 'suspended') {
                    $status = 'active';
                }

                $rowDistrict = !empty($row['district']) ? trim((string)$row['district']) : $globalDistrict;
                $rowThana = !empty($row['thana']) ? trim((string)$row['thana']) : $globalThana;

                // Insert customer
                $stmtCustomer->execute([
                    'tid' => $tenantId,
                    'code' => $customerCode,
                    'type' => 'individual',
                    'name' => $name,
                    'email' => $email,
                    'phone' => $phone ?: '01700000000',
                    'addr' => $address,
                    'city' => $rowDistrict,
                    'state_prov' => $rowThana,
                    'district' => $rowDistrict,
                    'thana' => $rowThana,
                    'status' => $status,
                    'bstatus' => $billingStatus,
                    'conn_date' => $joinDate,
                    'oid' => $ownerId,
                    'orole' => $ownerRole,
                    'olevel' => $ownerLevel,
                    'opath' => $ownerPath,
                    'meta' => json_encode([
                        'service_area_id' => $areaId,
                        'zone' => $row['zone'] ?? null,
                        'district' => $rowDistrict,
                        'thana' => $rowThana,
                        'onu_mac' => $row['onu_mac'] ?? null,
                        'ip_address' => $row['ip_address'] ?? null,
                        'remarks' => $row['remarks'] ?? null,
                        'imported_by_user_id' => $actor['loggedUserId'],
                        'imported_by_name' => $actor['loggedUserName'],
                        'topup_by_user_id' => $actor['topupByUserId'],
                        'topup_by_name' => $actor['topupByName'],
                    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}',
                    'created_by' => $actor['loggedUserId'],
                ]);
                $customerId = $db->lastInsertId();

                // Insert customer service
                $stmtService->execute([
                    'tid' => $tenantId,
                    'cid' => $customerId,
                    'pid' => $pkgId,
                    'did' => $deviceId,
                    'cstatus' => $isExpired ? 'inactive' : 'active',
                    'starts' => $joinDate . ' 00:00:00',
                    'expires' => $effectiveExpiry . ' 23:59:59',
                    'uid' => $actor['loggedUserId'],
                ]);
                $serviceId = $db->lastInsertId();

                // Insert network account
                $stmtNet->execute([
                    'tid' => $tenantId,
                    'cid' => $customerId,
                    'did' => $deviceId,
                    'uname' => $pppoeId,
                    'pwd' => $password,
                    'nstatus' => $isExpired ? 'disabled' : 'active',
                ]);
                $existingUsernames[$lowerPppoe] = true;

                // Record activation/top-up invoice, transaction, and logs for the logged-in / top-up user
                $pkgPrice = $pkgPrices[$pkgId] ?? (!empty($row['monthly_bill']) ? (float)$row['monthly_bill'] : 0.00);
                $resellerTargetId = ($importTarget !== 'admin' && !empty($importTarget)) ? (int)$importTarget : null;
                $deductResellerBalance = isset($data['deductResellerBalance']) ? (bool)$data['deductResellerBalance'] : true;
                $auditRes = CustomerImportAuditHelper::recordCustomerActivationAndLogs($db, [
                    'tenantId'              => (int)$tenantId,
                    'customerId'            => (int)$customerId,
                    'customerCode'          => $customerCode,
                    'customerName'          => $name,
                    'username'              => $pppoeId,
                    'serviceId'             => (int)$serviceId,
                    'packageId'             => $pkgId,
                    'packagePrice'          => $pkgPrice,
                    'effectiveExpiry'       => $effectiveExpiry,
                    'isExpired'             => $isExpired,
                    'billingStatus'         => $billingStatus,
                    'importAs'              => $importAs,
                    'generateInvoice'       => $createInvoice,
                    'invoiceMonth'          => $globalInvoiceMonth,
                    'chargedUserId'         => $resellerTargetId ?: $actor['topupByUserId'],
                    'deductResellerBalance' => $deductResellerBalance,
                    'actor'                 => $actor,
                    'sourceLabel'           => 'CSV/XLSX Batch Import',
                ]);
                if (!empty($auditRes['invoiceCreated'])) {
                    $invoicedCount++;
                }

                $imported++;
            }

            if ($db->inTransaction()) {
                $db->commit();
            }

            try {
                $resellerTargetIdSummary = ($importTarget !== 'admin' && !empty($importTarget)) ? (int)$importTarget : null;
                CustomerImportAuditHelper::recordBatchSummaryLog($actor, (int)$tenantId, [
                    'source'           => 'batch',
                    'sourceLabel'      => 'CSV/XLSX Batch Import',
                    'imported'         => $imported,
                    'skipped'          => $skipped,
                    'invoiced'         => $invoicedCount,
                    'expiryLabel'      => $globalExpiryDate ?: 'Per-row / Default',
                    'topupByName'      => $actor['topupByName'],
                    'zeroAmountImport' => (CustomerImportAuditHelper::resolveWalletActorId($actor, $resellerTargetIdSummary) === 0),
                ]);
            } catch (Throwable $ignore) {}

            self::evaluateSaasAutoUpgrade($db, (int)$tenantId, isset($user['user_id']) ? (int)$user['user_id'] : null, 'batch_import');

            Response::json([
                'success' => true,
                'message' => "Successfully imported {$imported} client(s)" . ($skipped > 0 ? " ({$skipped} skipped)" : ""),
                'importedCount' => $imported,
                'skippedCount' => $skipped,
                'invoicedCount' => $invoicedCount,
                'topupByName' => $actor['topupByName'],
                'loggedUserName' => $actor['loggedUserName'],
                'errors' => $errors,
            ]);
        } catch (DomainException $de) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            Response::error($de->getMessage(), 400);
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Import clients error: ' . $e->getMessage());
            Response::error('Failed to import clients. Please try again later.', 500);
        }
    }

    public static function syncOnlineSessions(): void {
        $user = AuthMiddleware::requireAuth();
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $routerId = !empty($_GET['router_id']) ? (int)$_GET['router_id'] : null;
        $result = MikrotikSyncService::syncAllActiveSessions($db, $tenantId, $routerId);

        $totalSynced = (int)($result['totalOnlineUpdated'] ?? 0) + (int)($result['totalOfflineUpdated'] ?? 0);
        if ($totalSynced === 0 && !empty($result['errors'])) {
            Response::json([
                'success' => false,
                'message' => implode('; ', $result['errors']),
                'data' => $result,
            ], 400);
            return;
        }

        Response::json([
            'success' => true,
            'message' => "Active sessions synced: {$result['totalOnlineUpdated']} online, {$result['totalOfflineUpdated']} offline.",
            'data' => $result,
        ]);
    }

    /**
     * SaaS Super Admin Global Customers Query
     * Allows searching and filtering customers across all ISP tenants or a specific tenant.
     */
    public static function saasIndex(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        [$user, $db] = SaasPermissionService::requireAny(['saas_view_tenants', 'saas_manage_tenants']);

        $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
        $limit = isset($_GET['limit']) ? max(1, min(100000, (int)$_GET['limit'])) : 25;
        $offset = ($page - 1) * $limit;

        $where = [];
        $params = [];

        // Tenant filter
        if (!empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all') {
            $where[] = "c.tenant_id = :tenant_id";
            $params['tenant_id'] = (int)$_GET['tenant_id'];
        }

        // Status filter
        if (!empty($_GET['status']) && $_GET['status'] !== 'all') {
            $status = trim($_GET['status']);
            if (strcasecmp($status, 'active') === 0) {
                $where[] = "c.status = 'active'";
            } elseif (strcasecmp($status, 'suspended') === 0) {
                $where[] = "c.status = 'suspended'";
            } elseif (strcasecmp($status, 'expired') === 0) {
                $where[] = "(c.billing_status = 'Expired' OR (cs.expires_at IS NOT NULL AND cs.expires_at < NOW()))";
            } else {
                $where[] = "c.status = :status";
                $params['status'] = $status;
            }
        }

        // Search filter
        if (!empty($_GET['search'])) {
            $s = '%' . trim($_GET['search']) . '%';
            $where[] = "(c.customer_code LIKE :s OR c.full_name LIKE :s OR c.phone LIKE :s OR c.email LIKE :s OR na.username LIKE :s OR na.current_ip LIKE :s OR t.tenant_name LIKE :s OR t.tenant_code LIKE :s)";
            $params['s'] = $s;
        }

        $whereSql = !empty($where) ? "WHERE " . implode(' AND ', $where) : "";

        // Platform-wide Metrics (always across all or filtered tenant)
        $metricWhere = !empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all' ? "WHERE c.tenant_id = " . (int)$_GET['tenant_id'] : "";
        $metricsStmt = $db->query("SELECT 
            COUNT(c.customer_id) as total_customers,
            SUM(CASE WHEN c.status = 'active' THEN 1 ELSE 0 END) as active_customers,
            SUM(CASE WHEN c.status = 'suspended' THEN 1 ELSE 0 END) as suspended_customers,
            SUM(CASE WHEN c.billing_status = 'Expired' OR c.status = 'terminated' THEN 1 ELSE 0 END) as expired_customers,
            SUM(CASE WHEN c.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') THEN 1 ELSE 0 END) as new_this_month
            FROM customers c {$metricWhere}");
        $metrics = $metricsStmt->fetch() ?: [];

        // Count total matching
        $countStmt = $db->prepare("SELECT COUNT(DISTINCT c.customer_id) as total 
            FROM customers c 
            LEFT JOIN tenants t ON t.tenant_id = c.tenant_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        // Query customers list
        $query = "SELECT 
            c.customer_id,
            c.tenant_id,
            c.customer_code,
            c.customer_type,
            c.full_name,
            c.phone,
            c.email,
            c.status,
            c.billing_status,
            c.installation_address,
            c.created_at,
            t.tenant_name,
            t.tenant_code,
            na.username,
            na.current_ip as ip_address,
            na.mac_address,
            na.is_online,
            COALESCE(ap.profile_name, 'Standard') as package_name,
            COALESCE(ap.price, 0) as package_price,
            cs.expires_at as expiry_date
            FROM customers c
            LEFT JOIN tenants t ON t.tenant_id = c.tenant_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            {$whereSql}
            ORDER BY c.customer_id DESC
            LIMIT :limit OFFSET :offset";

        $stmt = $db->prepare($query);
        foreach ($params as $k => $v) {
            $stmt->bindValue(':' . $k, $v);
        }
        $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();

        $customers = array_map(function($r) {
            return [
                'customerId' => (string)$r['customer_id'],
                'tenantId' => (string)$r['tenant_id'],
                'tenantName' => $r['tenant_name'] ?? 'Unknown Tenant',
                'tenantCode' => $r['tenant_code'] ?? 'N/A',
                'customerCode' => $r['customer_code'],
                'customerType' => $r['customer_type'] ?? 'individual',
                'fullName' => $r['full_name'],
                'phone' => $r['phone'],
                'email' => $r['email'],
                'status' => $r['status'],
                'billingStatus' => $r['billing_status'],
                'installationAddress' => $r['installation_address'],
                'username' => $r['username'],
                'ipAddress' => $r['ip_address'],
                'macAddress' => $r['mac_address'],
                'isOnline' => (bool)($r['is_online'] ?? false),
                'packageName' => $r['package_name'],
                'packagePrice' => (float)$r['package_price'],
                'expiryDate' => $r['expiry_date'],
                'createdAt' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'customers' => $customers,
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
            'metrics' => [
                'totalCustomers' => (int)($metrics['total_customers'] ?? 0),
                'activeCustomers' => (int)($metrics['active_customers'] ?? 0),
                'suspendedCustomers' => (int)($metrics['suspended_customers'] ?? 0),
                'expiredCustomers' => (int)($metrics['expired_customers'] ?? 0),
                'newThisMonth' => (int)($metrics['new_this_month'] ?? 0),
            ]
        ]);
    }

    public static function map(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $where = [
            "c.latitude IS NOT NULL",
            "c.longitude IS NOT NULL",
            "(c.latitude != 0 OR c.longitude != 0)",
            "c.status NOT IN ('cancelled', 'terminated')",
        ];
        $params = [];

        if ($tenantId !== null) {
            $where[] = "c.tenant_id = :tid";
            $params['tid'] = $tenantId;
        } elseif (($user['role'] ?? '') !== 'saas_admin') {
            Response::error('Tenant context required', 403);
        }

        $callerId = (int)$user['user_id'];
        $scope = HierarchySecurityService::getDownwardScopeClause($callerId, null, 'c', 'u');
        if (!empty($scope['whereSql'])) {
            $where[] = $scope['whereSql'];
            $params = array_merge($params, $scope['params']);
        }

        $whereSql = implode(' AND ', $where);
        $sql = "SELECT
            c.customer_id,
            c.full_name,
            c.phone,
            c.status as raw_status,
            c.billing_status,
            c.latitude,
            c.longitude,
            na.username,
            na.is_online,
            cs.expires_at
            FROM customers c
            LEFT JOIN users u ON u.user_id = c.owner_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            WHERE {$whereSql}
            GROUP BY c.customer_id
            ORDER BY c.customer_id DESC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $now = time();
        $result = [];
        foreach ($rows as $row) {
            $rawStatus = strtolower((string)($row['raw_status'] ?? 'active'));
            $billingStatus = strtolower((string)($row['billing_status'] ?? ''));
            $expiresAt = $row['expires_at'] ?? null;
            $isExpired = ($billingStatus === 'expired' || $rawStatus === 'expired');
            if (!$isExpired && !empty($expiresAt) && !str_starts_with((string)$expiresAt, '0000')) {
                $expTs = strtotime((string)$expiresAt);
                if ($expTs !== false && $expTs < $now) {
                    $isExpired = true;
                }
            }

            if ($isExpired) {
                $mapStatus = 'expired';
            } elseif ($rawStatus === 'suspended' || $billingStatus === 'suspended') {
                $mapStatus = 'suspended';
            } elseif (!empty($row['is_online'])) {
                $mapStatus = 'online';
            } else {
                $mapStatus = 'offline';
            }

            $result[] = [
                'customerId' => (string)$row['customer_id'],
                'fullName' => (string)$row['full_name'],
                'phone' => $row['phone'] !== null ? (string)$row['phone'] : null,
                'username' => !empty($row['username']) ? (string)$row['username'] : null,
                'expDate' => $expiresAt ? (string)$expiresAt : null,
                'status' => $mapStatus,
                'latitude' => (float)$row['latitude'],
                'longitude' => (float)$row['longitude'],
            ];
        }

        Response::json($result);
    }

    public static function walletTopup(string $id): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        $stmtC = $db->prepare("SELECT customer_id, tenant_id FROM customers WHERE (customer_id = :id OR customer_code = :id2)" . ($tenantId ? " AND tenant_id = :tid" : "") . " LIMIT 1");
        $paramsC = ['id' => $id, 'id2' => $id];
        if ($tenantId) $paramsC['tid'] = $tenantId;
        $stmtC->execute($paramsC);
        $custRow = $stmtC->fetch(PDO::FETCH_ASSOC);
        if (!$custRow) {
            Response::error('Customer not found', 404);
        }

        $cid = (int)$custRow['customer_id'];
        $tid = (int)$custRow['tenant_id'];
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tid);

        $callerLevel = HierarchySecurityService::getHierarchyLevel((string)($user['role'] ?? ''));
        if ($callerLevel > 0) {
            if (!HierarchySecurityService::hasPermission((int)$user['user_id'], 'can_collect_payment')
                && !HierarchySecurityService::hasPermission((int)$user['user_id'], 'can_recharge')) {
                Response::error('Forbidden: You do not have permission to add customer wallet balance.', 403);
            }
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $amount = round((float)($data['amount'] ?? 0), 2);
        $notes = trim((string)($data['notes'] ?? ''));
        if ($amount < 1 || $amount > 100000) {
            Response::error('Top-up amount must be between 1 and 100,000', 400);
        }

        $purpose = $callerLevel === 0 ? 'admin_topup' : 'reseller_topup';
        $desc = $notes !== ''
            ? $notes
            : ($callerLevel === 0
                ? 'Customer prepaid wallet top-up by ISP Admin'
                : 'Customer prepaid wallet top-up funded from reseller wallet');

        try {
            $res = CustomerWalletService::topupCustomerWallet(
                $db,
                $tid,
                $cid,
                $amount,
                $purpose,
                (int)$user['user_id'],
                null,
                $desc,
                true
            );
            Response::json([
                'success' => true,
                'message' => !empty($res['auto_renew']['renewed'])
                    ? "Wallet credited (৳{$amount}) & expired plan auto-renewed! Remaining wallet: ৳{$res['wallet_balance']}"
                    : "Customer wallet credited with ৳{$amount}. Current balance: ৳{$res['wallet_balance']}",
                'data' => $res,
            ]);
        } catch (DomainException | InvalidArgumentException $e) {
            Response::error($e->getMessage(), 400);
        } catch (Throwable $e) {
            error_log('Customer walletTopup error: ' . $e->getMessage());
            Response::error('Unable to process wallet top-up right now. Please try again.', 500);
        }
    }

    public static function toggleAutoRenew(string $id): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        $stmtC = $db->prepare("SELECT customer_id, tenant_id, COALESCE(auto_renew, 1) AS auto_renew, COALESCE(wallet_balance, 0) AS wallet_balance FROM customers WHERE (customer_id = :id OR customer_code = :id2)" . ($tenantId ? " AND tenant_id = :tid" : "") . " LIMIT 1");
        $paramsC = ['id' => $id, 'id2' => $id];
        if ($tenantId) $paramsC['tid'] = $tenantId;
        $stmtC->execute($paramsC);
        $custRow = $stmtC->fetch(PDO::FETCH_ASSOC);
        if (!$custRow) {
            Response::error('Customer not found', 404);
        }

        $cid = (int)$custRow['customer_id'];
        $tid = (int)$custRow['tenant_id'];
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tid);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $enabled = isset($data['autoRenew'])
            ? (bool)$data['autoRenew']
            : (isset($data['auto_renew']) ? (bool)$data['auto_renew'] : !((int)$custRow['auto_renew'] === 1));

        CustomerWalletService::setAutoRenew($db, $tid, $cid, $enabled);

        Response::json([
            'success' => true,
            'autoRenew' => $enabled,
            'walletBalance' => round((float)$custRow['wallet_balance'], 2),
            'message' => $enabled ? 'Customer auto-renew enabled' : 'Customer auto-renew disabled',
        ]);
    }

    public static function walletLedger(string $id): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        $stmtC = $db->prepare("SELECT customer_id, tenant_id, COALESCE(wallet_balance, 0) AS wallet_balance, COALESCE(auto_renew, 1) AS auto_renew FROM customers WHERE (customer_id = :id OR customer_code = :id2)" . ($tenantId ? " AND tenant_id = :tid" : "") . " LIMIT 1");
        $paramsC = ['id' => $id, 'id2' => $id];
        if ($tenantId) $paramsC['tid'] = $tenantId;
        $stmtC->execute($paramsC);
        $custRow = $stmtC->fetch(PDO::FETCH_ASSOC);
        if (!$custRow) {
            Response::error('Customer not found', 404);
        }

        $cid = (int)$custRow['customer_id'];
        $tid = (int)$custRow['tenant_id'];
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], $cid, $tid);

        $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : 30;
        Response::json([
            'success' => true,
            'walletBalance' => round((float)$custRow['wallet_balance'], 2),
            'autoRenew' => (bool)((int)$custRow['auto_renew']),
            'data' => CustomerWalletService::getLedger($db, $tid, $cid, $limit),
        ]);
    }

    private static function resolveRemoteRouterContext(string $id): array {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $userId = (int)($user['user_id'] ?? 0);
        HierarchySecurityService::requirePermission($userId, 'pppoe_remote_router');

        $tenantId = AuthMiddleware::getTenantId();
        $isSaas = (($user['role'] ?? '') === 'saas_admin');
        $db = Database::getConnection();
        $realCid = self::getRealCustomerId($db, $id, $tenantId, $isSaas, $userId);
        if (!$realCid) {
            Response::error('Customer not found', 404);
        }
        $stmtT = $db->prepare("SELECT tenant_id FROM customers WHERE customer_id = :cid LIMIT 1");
        $stmtT->execute(['cid' => $realCid]);
        $custTid = (int)($stmtT->fetchColumn() ?: ($tenantId ?? 0));
        if ($custTid <= 0) {
            Response::error('Customer tenant not resolved', 404);
        }
        HierarchySecurityService::canViewCustomer($userId, $realCid, $custTid);
        $isAdmin = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '') === 0 || $isSaas;
        return [$db, $user, $userId, $custTid, $realCid, $isAdmin];
    }

    public static function remoteRouterStatus(string $id): void {
        [$db, , $userId, $custTid, $realCid, $isAdmin] = self::resolveRemoteRouterContext($id);
        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        $row = RemoteRouterService::getActiveForCustomer($db, $custTid, $realCid);
        Response::json(array_merge(
            ['success' => true],
            RemoteRouterService::formatStaffPayload($row, $userId, $isAdmin)
        ));
    }

    public static function remoteRouterRequest(string $id): void {
        [$db, $user, $userId, $custTid, $realCid, $isAdmin] = self::resolveRemoteRouterContext($id);
        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        $row = RemoteRouterService::createOrRefreshRequest($db, $custTid, $realCid, $user);
        Response::json(array_merge(
            ['success' => true, 'message' => 'Remote router access request sent to customer app.'],
            RemoteRouterService::formatStaffPayload($row, $userId, $isAdmin)
        ));
    }

    public static function remoteRouterVerify(string $id): void {
        [$db, $user, $userId, $custTid, $realCid, $isAdmin] = self::resolveRemoteRouterContext($id);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $code = (string)($data['code'] ?? $data['pairingCode'] ?? $data['pin'] ?? '');
        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        $row = RemoteRouterService::verifyCodeAndIssueRelay($db, $custTid, $realCid, $user, $code);
        Response::json(array_merge(
            ['success' => true, 'message' => '6-digit code verified. Remote router tunnel is ready.'],
            RemoteRouterService::formatStaffPayload($row, $userId, $isAdmin)
        ));
    }

    public static function remoteRouterClose(string $id): void {
        [$db, , $userId, $custTid, $realCid] = self::resolveRemoteRouterContext($id);
        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        RemoteRouterService::closeActiveForCustomer($db, $custTid, $realCid, 'closed_by_staff', $userId);
        Response::json([
            'success' => true,
            'active' => false,
            'session' => null,
            'message' => 'Remote router session closed.',
        ]);
    }

    private static function evaluateSaasAutoUpgrade(PDO $db, int $tenantId, ?int $actorUserId, string $triggerSource): ?array {
        if ($tenantId <= 0) {
            return null;
        }
        try {
            require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
            return SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade($db, $tenantId, $actorUserId, $triggerSource);
        } catch (\Throwable $e) {
            error_log('SaaS auto-upgrade hook note: ' . $e->getMessage());
            return null;
        }
    }
}

