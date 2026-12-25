<?php
/**
 * Mugdho ISP SaaS - Customer Self-Service Portal Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/MacVendorService.php';

class CustomerPortalController {
    private static function requireCustomerAuth(): array {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') !== 'customer' && ($user['user_type'] ?? '') !== 'customer') {
            Response::error('Customer portal access required', 403);
        }
        $cid = $user['customer_id'] ?? null;
        $tenantId = !empty($user['tenant_id']) ? (int)$user['tenant_id'] : 0;
        if (empty($cid) || $tenantId <= 0) {
            Response::error('Customer context not found', 403);
        }

        $db = Database::getConnection();
        require_once __DIR__ . '/TenantsController.php';
        TenantsController::requireFeature($db, $tenantId, 'customer_portal_enabled', true, 'Customer Portal');

        $stmt = $db->prepare("SELECT * FROM customers WHERE customer_id = :cid AND tenant_id = :tid AND status != 'cancelled' LIMIT 1");
        $stmt->execute(['cid' => $cid, 'tid' => $tenantId]);
        $customer = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$customer) {
            Response::error('Customer not found', 404);
        }
        return [$customer, $db];
    }

    private static function getCustomerContext(): array {
        [$customer, $db] = self::requireCustomerAuth();
        return [(string)$customer['customer_id'], (int)$customer['tenant_id'], $customer, $db];
    }

    /**
     * Format seconds into human readable duration string: e.g. "3d 4h 12m" or "45m 10s"
     */
    public static function formatDuration(int $seconds): string {
        if ($seconds <= 0) return '0m';
        $d = floor($seconds / 86400);
        $h = floor(($seconds % 86400) / 3600);
        $m = floor(($seconds % 3600) / 60);
        $s = $seconds % 60;

        $parts = [];
        if ($d > 0) $parts[] = "{$d}d";
        if ($h > 0) $parts[] = "{$h}h";
        if ($m > 0 || empty($parts)) $parts[] = "{$m}m";
        if (empty($parts) || ($d === 0 && $h === 0)) $parts[] = "{$s}s";

        return implode(' ', $parts);
    }

    /**
     * GET /customer/dashboard
     * Full customer self-care telemetry: Company Branding, ONU Laser, Router Info, Monthly Usage, Package, Invoices
     */
    public static function dashboard(): void {
        [$customerId, $tenantId, $customer, $db] = self::getCustomerContext();
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        // 2. Tenant / Company Profile (dynamic company branding - logo & name)
        require_once __DIR__ . '/CompanyProfileController.php';
        CompanyProfileController::ensureLogoColumns($db);
        $stmtTenant = $db->prepare("SELECT tenant_id, tenant_code, tenant_name, business_email, business_phone, support_phone, business_address, logo_url, logo_dark_url FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtTenant->execute(['tid' => $tenantId]);
        $tenant = $stmtTenant->fetch(PDO::FETCH_ASSOC) ?: [];

        $companyInfo = [
            'tenantId' => (string)($tenant['tenant_id'] ?? $tenantId),
            'name' => !empty($tenant['tenant_name']) ? $tenant['tenant_name'] : 'Broadband ISP',
            'logoUrl' => !empty($tenant['logo_url']) ? $tenant['logo_url'] : null,
            'logoDarkUrl' => !empty($tenant['logo_dark_url']) ? $tenant['logo_dark_url'] : null,
            'supportPhone' => !empty($tenant['support_phone']) ? $tenant['support_phone'] : (!empty($tenant['business_phone']) ? $tenant['business_phone'] : null),
            'email' => !empty($tenant['business_email']) ? $tenant['business_email'] : null,
            'address' => !empty($tenant['business_address']) ? $tenant['business_address'] : null,
        ];

        // 3. Active service & package
        $stmtCs = $db->prepare("SELECT cs.*, ap.profile_name, ap.price, ap.download_speed_kbps, ap.upload_speed_kbps, ap.data_volume_type, ap.data_volume_gb 
            FROM customer_services cs
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id AND ap.tenant_id = :tid_ap
            WHERE cs.customer_id = :cid AND cs.tenant_id = :tid ORDER BY cs.customer_service_id DESC LIMIT 1");
        $stmtCs->execute(['cid' => $customerId, 'tid' => $tenantId, 'tid_ap' => $tenantId]);
        $cs = $stmtCs->fetch(PDO::FETCH_ASSOC) ?: [];

        // 4. Network account & Router details
        $stmtNet = $db->prepare("SELECT na.*, nd.device_name as router_device_name, nd.management_ip as router_ip, nd.device_type, nd.status as router_status
            FROM customer_network_accounts na
            LEFT JOIN network_devices nd ON nd.network_device_id = na.network_device_id AND nd.tenant_id = :tid_nd
            WHERE na.customer_id = :cid AND na.tenant_id = :tid LIMIT 1");
        $stmtNet->execute(['cid' => $customerId, 'tid' => $tenantId, 'tid_nd' => $tenantId]);
        $net = $stmtNet->fetch(PDO::FETCH_ASSOC) ?: [];

        $targetUsername = $net['username'] ?? $customer['customer_code'];
        $targetMac = !empty($net['mac_address']) ? trim($net['mac_address']) : '';
        $cleanMac = !empty($targetMac) ? strtoupper(str_replace(['-', '.', ' '], ':', $targetMac)) : '';

        // 5. Match ONU Laser Information (from olt_onus or ftth_box_ports)
        $onuData = [
            'rxPower' => null,
            'power' => '—',
            'status' => 'offline',
            'laserStatus' => 'offline', // 'optimal' | 'warning' | 'critical' | 'offline'
            'oltName' => null,
            'ponPort' => null,
            'onuId' => null,
            'onuMac' => null,
            'uptime' => null,
            'lastSync' => null,
        ];

        try {
            $clauses = [];
            $onuParams = ['tid' => $tenantId];

            if ($cleanMac) {
                $clauses[] = "(o.router_mac = :cleanMac OR o.mac_address = :cleanMac)";
                $onuParams['cleanMac'] = $cleanMac;
            }
            if ($targetUsername) {
                $clauses[] = "(o.pppoe_username IS NOT NULL AND LOWER(o.pppoe_username) = LOWER(:uName))";
                $onuParams['uName'] = $targetUsername;
            }

            if (!empty($clauses)) {
                $onuSql = "SELECT o.*, nd.device_name 
                    FROM olt_onus o 
                    JOIN network_devices nd ON nd.network_device_id = o.network_device_id 
                    WHERE o.tenant_id = :tid AND (" . implode(" OR ", $clauses) . ") 
                    ORDER BY o.last_sync_at DESC LIMIT 1";
                $onuStmt = $db->prepare($onuSql);
                $onuStmt->execute($onuParams);
                $matchedOnu = $onuStmt->fetch();

                if ($matchedOnu) {
                    $rxPower = $matchedOnu['rx_power_dbm'] !== null ? (float)$matchedOnu['rx_power_dbm'] : null;
                    
                    // Laser status threshold evaluation
                    $laserStatus = 'offline';
                    if ($rxPower !== null && $rxPower < -7) {
                        if ($rxPower >= -24.0) {
                            $laserStatus = 'optimal'; // Excellent signal (-12 to -24 dBm)
                        } elseif ($rxPower >= -27.0) {
                            $laserStatus = 'warning'; // Marginal signal (-24 to -27 dBm)
                        } else {
                            $laserStatus = 'critical'; // High loss / weak optical link (< -27 dBm)
                        }
                    }

                    $onuIdFormatted = str_contains((string)$matchedOnu['onu_id'], ':') 
                        ? explode(':', $matchedOnu['onu_id'])[1] 
                        : $matchedOnu['onu_id'];

                    $onuData = [
                        'rxPower' => $rxPower,
                        'power' => $rxPower !== null ? "{$rxPower} dBm" : '—',
                        'status' => $matchedOnu['status'] ?: ($rxPower !== null ? 'online' : 'offline'),
                        'laserStatus' => $laserStatus,
                        'oltName' => $matchedOnu['device_name'],
                        'ponPort' => $matchedOnu['pon_port_name'] . ($onuIdFormatted ? " (#{$onuIdFormatted})" : ''),
                        'onuId' => (string)$matchedOnu['onu_id'],
                        'onuMac' => $matchedOnu['mac_address'],
                        'uptime' => !empty($matchedOnu['uptime']) ? (string)$matchedOnu['uptime'] : null,
                        'lastSync' => $matchedOnu['last_sync_at'],
                    ];

                    // Backfill router_mac if missing
                    if (empty($net['mac_address']) && !empty($matchedOnu['router_mac'])) {
                        $cleanMac = $matchedOnu['router_mac'];
                    }
                }
            }

            // Fallback: Check FTTH box port optical power
            if ($onuData['rxPower'] === null) {
                $ftthStmt = $db->prepare("SELECT optical_rx_power, onu_mac FROM ftth_box_ports WHERE customer_id = :cid AND optical_rx_power IS NOT NULL LIMIT 1");
                $ftthStmt->execute(['cid' => $customerId]);
                $ftthPort = $ftthStmt->fetch();
                if ($ftthPort && $ftthPort['optical_rx_power'] !== null) {
                    $rx = (float)$ftthPort['optical_rx_power'];
                    $onuData['rxPower'] = $rx;
                    $onuData['power'] = "{$rx} dBm";
                    $onuData['laserStatus'] = ($rx >= -24.0) ? 'optimal' : (($rx >= -27.0) ? 'warning' : 'critical');
                    $onuData['onuMac'] = $ftthPort['onu_mac'];
                    $onuData['status'] = 'online';
                }
            }
        } catch (\Throwable $ignored) {}

        // 6. Resolve Device / Router Vendor from MAC (TP-Link, Tenda, MikroTik, Mercusys, etc.)
        $effectiveMac = !empty($net['mac_address']) ? $net['mac_address'] : $cleanMac;
        $deviceVendor = MacVendorService::resolveForCustomer($effectiveMac, $net['device_vendor'] ?? null, (int)$customerId, $db);

        // Router & Session info
        $uptimeSeconds = (int)($net['uptime_seconds'] ?? 0);
        $routerInfo = [
            'routerName' => !empty($net['router_device_name']) ? $net['router_device_name'] : 'MikroTik Core Router',
            'routerIp' => !empty($net['router_ip']) ? $net['router_ip'] : null,
            'macAddress' => $effectiveMac ?: '—',
            'deviceVendor' => $deviceVendor ?: 'Standard Router',
            'currentIp' => !empty($net['current_ip']) ? $net['current_ip'] : (!empty($net['remote_address']) ? $net['remote_address'] : '—'),
            'protocol' => strtoupper($net['protocol'] ?? 'PPPOE'),
            'uptimeSeconds' => $uptimeSeconds,
            'uptimeFormatted' => self::formatDuration($uptimeSeconds),
            'lastOnlineAt' => $net['last_online_at'] ?? null,
            'lastOfflineAt' => $net['last_offline_at'] ?? null,
            'lastDisconnectReason' => $net['last_disconnect_reason'] ?? null,
        ];

        // 7. Monthly Bandwidth Usage (reconstructed from Redis + VictoriaLogs sessions + live account)
        $startOfMonth = date('Y-m-01 00:00:00');
        $startOfMonthTs = strtotime($startOfMonth);
        $routerId = !empty($net['network_device_id']) ? (int)$net['network_device_id'] : null;
        require_once __DIR__ . '/../lib/PppoeLogStore.php';
        $usageRows = PppoeLogStore::queryCustomerEvents(
            $db,
            (int)$tenantId,
            $targetUsername,
            $net['mac_address'] ?? '',
            10000,
            ['connected', 'disconnected'],
            $routerId,
            false
        );

        require_once __DIR__ . '/../lib/SessionLogHelper.php';
        $activeDownBytes = (int)($net['download_bytes'] ?? 0);
        $activeUpBytes = (int)($net['upload_bytes'] ?? 0);
        $monthSessions = SessionLogHelper::reconstructSessions($usageRows, [
            'username' => $targetUsername,
            'is_online' => !empty($net['is_online']),
            'uptime_seconds' => (int)($net['uptime_seconds'] ?? 0),
            'upload_bytes' => (float)$activeUpBytes,
            'download_bytes' => (float)$activeDownBytes,
            'current_ip' => $net['current_ip'] ?? '',
            'mac_address' => $net['mac_address'] ?? '',
            'last_online_at' => $net['last_online_at'] ?? null,
            'last_offline_at' => $net['last_offline_at'] ?? null,
            'updated_at' => $net['updated_at'] ?? null,
        ]);

        $monthDownBytes = 0.0;
        $monthUpBytes = 0.0;
        $monthDisconnects = 0;
        foreach ($monthSessions as $ms) {
            $refTs = $ms['isOngoing'] ? time() : ((int)($ms['endTs'] ?: $ms['startTs']));
            if ($refTs >= $startOfMonthTs) {
                $monthDownBytes += (float)$ms['downloadBytes'];
                $monthUpBytes += (float)$ms['uploadBytes'];
                if (!$ms['isOngoing']) {
                    $monthDisconnects++;
                }
            }
        }
        $totalMonthBytes = $monthDownBytes + $monthUpBytes;

        $monthlyUsage = [
            'downloadBytes' => $monthDownBytes,
            'uploadBytes' => $monthUpBytes,
            'totalBytes' => $totalMonthBytes,
            'downloadGB' => round($monthDownBytes / 1073741824, 2),
            'uploadGB' => round($monthUpBytes / 1073741824, 2),
            'totalGB' => round($totalMonthBytes / 1073741824, 2),
            'monthName' => date('F Y'),
            'disconnectCount' => $monthDisconnects,
            'quotaGB' => !empty($cs['data_volume_gb']) ? (float)$cs['data_volume_gb'] : null,
            'isUnlimited' => empty($cs['data_volume_gb']) || ($cs['data_volume_type'] ?? 'unlimited') === 'unlimited',
        ];

        // 8. Recent invoices
        $stmtInv = $db->prepare("SELECT invoice_id, invoice_number, total_amount, paid_amount, balance_due, status, invoice_date, due_date 
            FROM invoices WHERE customer_id = :cid AND tenant_id = :tid ORDER BY invoice_id DESC LIMIT 5");
        $stmtInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $invoices = $stmtInv->fetchAll();

        // 9. Total due
        $stmtDue = $db->prepare("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue')");
        $stmtDue->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $due = (float)$stmtDue->fetchColumn();

        // 10. Dynamic billing status resolution & Auto-healing
        $nowTs = time();
        $expiresAtTs = !empty($cs['expires_at']) ? strtotime($cs['expires_at']) : null;
        $isPastExpiry = ($expiresAtTs !== null && $expiresAtTs < $nowTs);
        $isFutureExpiry = ($expiresAtTs !== null && $expiresAtTs >= $nowTs);

        $dbBillingStatus = $customer['billing_status'] ?: 'Paid';
        $effectiveBillingStatus = $dbBillingStatus;

        if ($isPastExpiry) {
            $effectiveBillingStatus = 'Expired';
            if ($dbBillingStatus !== 'Expired' && $dbBillingStatus !== 'Left' && $customer['status'] !== 'suspended') {
                $db->prepare("UPDATE customers SET billing_status = 'Expired', updated_at = NOW() WHERE customer_id = :cid")
                   ->execute(['cid' => $customerId]);
            }
        } elseif ($isFutureExpiry) {
            // Customer has renewed with valid future validity
            if ($dbBillingStatus === 'Expired') {
                $effectiveBillingStatus = ($due > 0) ? 'Due' : 'Paid';
                $db->prepare("UPDATE customers SET billing_status = :bs, status = 'active', updated_at = NOW() WHERE customer_id = :cid")
                   ->execute(['bs' => $effectiveBillingStatus, 'cid' => $customerId]);
            }
        }

        Response::json([
            'success' => true,
            'data' => [
                'company' => $companyInfo,
                'customer' => [
                    'customerId' => (string)$customer['customer_id'],
                    'fullName' => $customer['full_name'],
                    'customerCode' => $customer['customer_code'],
                    'phone' => $customer['phone'],
                    'email' => $customer['email'],
                    'address' => $customer['installation_address'] ?: ($customer['billing_address'] ?: ''),
                    'installationAddress' => $customer['installation_address'] ?? '',
                    'billingAddress' => $customer['billing_address'] ?? '',
                ],
                'packageName' => $cs['profile_name'] ?? 'Broadband Standard',
                'expiryDate' => $cs['expires_at'] ?? null,
                'billingStatus' => $effectiveBillingStatus,
                'balance' => $due,
                'walletBalance' => round((float)($customer['wallet_balance'] ?? 0), 2),
                'autoRenew' => (bool)((int)($customer['auto_renew'] ?? 1)),
                'walletLedger' => CustomerWalletService::getLedger($db, $tenantId, (int)$customerId, 20),
                'planPrice' => (float)($cs['price'] ?? 500),
                'billingSummary' => ['totalDue' => $due],
                'onu' => $onuData,
                'router' => $routerInfo,
                'monthlyUsage' => $monthlyUsage,
                'recentInvoices' => array_map(function($i) {
                    return [
                        'invoiceId' => (string)$i['invoice_id'],
                        'invoiceNumber' => $i['invoice_number'],
                        'totalAmount' => (float)$i['total_amount'],
                        'paidAmount' => (float)($i['paid_amount'] ?? 0),
                        'balanceDue' => (float)($i['balance_due'] ?? 0),
                        'status' => $i['status'],
                        'invoiceDate' => $i['invoice_date'],
                        'dueDate' => $i['due_date'],
                    ];
                }, $invoices),
                'totalInvoices' => count($invoices),
                'network' => [
                    'onlineStatus' => (bool)($net['is_online'] ?? false),
                    'username' => $targetUsername,
                    'password' => !empty($net['password']) ? (string)$net['password'] : null,
                    'uploadBytes' => $monthUpBytes,
                    'downloadBytes' => $monthDownBytes,
                    'currentSessionUploadBytes' => $activeUpBytes,
                    'currentSessionDownloadBytes' => $activeDownBytes,
                ],
            ],
        ]);
    }

    /**
     * GET /customer/session-log
     * Connection & Disconnection History ("kobe kobe koto time por por disconnect hoyece")
     * Supports presets: 'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'custom', or 'all'
     * Returns: Range total usage (GB), uptime duration, distinct IPs assigned, daily usage breakdown & session timeline.
     */
    public static function sessionLog(): void {
        [$customerId, $tenantId, , $db] = self::getCustomerContext();

        // Customer & Network info
        $stmt = $db->prepare("SELECT c.tenant_id, na.network_device_id, na.username, na.is_online, na.uptime_seconds, na.upload_bytes, na.download_bytes, na.last_online_at, na.last_offline_at, na.updated_at, na.current_ip, na.mac_address 
            FROM customers c 
            JOIN customer_network_accounts na ON na.customer_id = c.customer_id 
            WHERE c.customer_id = :cid AND c.tenant_id = :tid LIMIT 1");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $cust = $stmt->fetch();

        if (!$cust) {
            Response::json(['success' => true, 'data' => [], 'meta' => ['total' => 0, 'page' => 1, 'limit' => 20, 'totalPages' => 1]]);
            return;
        }

        $username = trim($cust['username'] ?? '');

        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        // Date range filtering parameters
        $preset = strtolower(trim($_GET['preset'] ?? 'all'));
        $startDateParam = trim($_GET['start_date'] ?? $_GET['startDate'] ?? '');
        $endDateParam = trim($_GET['end_date'] ?? $_GET['endDate'] ?? '');

        $rangeStart = null;
        $rangeEnd = null;

        switch ($preset) {
            case 'today':
                $rangeStart = date('Y-m-d 00:00:00');
                $rangeEnd = date('Y-m-d 23:59:59');
                break;
            case 'yesterday':
                $rangeStart = date('Y-m-d 00:00:00', strtotime('-1 day'));
                $rangeEnd = date('Y-m-d 23:59:59', strtotime('-1 day'));
                break;
            case 'this_week':
            case 'thisweek':
                $rangeStart = date('Y-m-d 00:00:00', strtotime('monday this week'));
                $rangeEnd = date('Y-m-d 23:59:59');
                break;
            case 'last_week':
            case 'lastweek':
                $rangeStart = date('Y-m-d 00:00:00', strtotime('monday last week'));
                $rangeEnd = date('Y-m-d 23:59:59', strtotime('sunday last week'));
                break;
            case 'this_month':
            case 'thismonth':
                $rangeStart = date('Y-m-01 00:00:00');
                $rangeEnd = date('Y-m-d 23:59:59');
                break;
            case 'last_month':
            case 'lastmonth':
                $rangeStart = date('Y-m-01 00:00:00', strtotime('first day of last month'));
                $rangeEnd = date('Y-m-t 23:59:59', strtotime('last day of last month'));
                break;
            case 'custom':
                if (!empty($startDateParam)) {
                    $rangeStart = date('Y-m-d 00:00:00', strtotime($startDateParam));
                }
                if (!empty($endDateParam)) {
                    $rangeEnd = date('Y-m-d 23:59:59', strtotime($endDateParam));
                }
                break;
            default:
                if (!empty($startDateParam) && !empty($endDateParam)) {
                    $preset = 'custom';
                    $rangeStart = date('Y-m-d 00:00:00', strtotime($startDateParam));
                    $rangeEnd = date('Y-m-d 23:59:59', strtotime($endDateParam));
                }
                break;
        }

        $nowTs = time();
        $isLiveOnline = !empty($cust['is_online']);
        $includesLiveNow = $isLiveOnline && ($rangeEnd === null || strtotime($rangeEnd) >= $nowTs) && ($rangeStart === null || strtotime($rangeStart) <= $nowTs);

        // Fetch event logs from Redis + VictoriaLogs and reconstruct paired, deduplicated sessions
        $routerId = !empty($cust['network_device_id']) ? (int)$cust['network_device_id'] : null;
        require_once __DIR__ . '/../lib/PppoeLogStore.php';
        $rawRows = PppoeLogStore::queryCustomerEvents(
            $db,
            (int)$tenantId,
            $username,
            $cust['mac_address'] ?? '',
            10000,
            ['connected', 'disconnected'],
            $routerId,
            false
        );

        require_once __DIR__ . '/../lib/SessionLogHelper.php';
        $allSessions = SessionLogHelper::reconstructSessions($rawRows, [
            'username' => $username,
            'is_online' => $isLiveOnline,
            'include_live' => $includesLiveNow,
            'uptime_seconds' => (int)($cust['uptime_seconds'] ?? 0),
            'upload_bytes' => (float)($cust['upload_bytes'] ?? 0),
            'download_bytes' => (float)($cust['download_bytes'] ?? 0),
            'current_ip' => $cust['current_ip'] ?? '',
            'mac_address' => $cust['mac_address'] ?? '',
            'last_online_at' => $cust['last_online_at'] ?? null,
            'last_offline_at' => $cust['last_offline_at'] ?? null,
            'updated_at' => $cust['updated_at'] ?? null,
        ]);

        $rangeStartTs = $rangeStart !== null ? strtotime($rangeStart) : null;
        $rangeEndTs = $rangeEnd !== null ? strtotime($rangeEnd) : null;

        $filteredSessions = [];
        $totalDownBytes = 0.0;
        $totalUpBytes = 0.0;
        $totalUptimeSec = 0;
        $totalDisconnects = 0;
        $closedDurations = [];
        $lastDisconnectedAt = null;
        $distinctIps = [];
        $dailyMap = [];

        foreach ($allSessions as $s) {
            $sessionEndCheck = $s['isOngoing'] ? $nowTs : ((int)($s['endTs'] ?: $s['startTs']));
            if ($rangeStartTs !== null && $sessionEndCheck < $rangeStartTs) {
                continue;
            }
            if ($rangeEndTs !== null && (int)$s['startTs'] > $rangeEndTs) {
                continue;
            }

            $filteredSessions[] = $s;
            $down = (float)$s['downloadBytes'];
            $up = (float)$s['uploadBytes'];
            $dur = (int)$s['durationSeconds'];
            $ip = trim((string)$s['ip']);

            $totalDownBytes += $down;
            $totalUpBytes += $up;
            $totalUptimeSec += $dur;
            if (!$s['isOngoing']) {
                $totalDisconnects++;
                if ($dur > 0) {
                    $closedDurations[] = $dur;
                }
                if ($lastDisconnectedAt === null && !empty($s['end']) && $s['end'] !== '—') {
                    $lastDisconnectedAt = $s['end'];
                }
            }
            if ($ip !== '' && $ip !== '0.0.0.0' && !in_array($ip, $distinctIps, true)) {
                $distinctIps[] = $ip;
            }

            $refTs = $s['isOngoing'] ? $nowTs : ((int)($s['endTs'] ?: $s['startTs']));
            $dDate = date('Y-m-d', $refTs);
            if (!isset($dailyMap[$dDate])) {
                $dailyMap[$dDate] = [
                    'date' => $dDate,
                    'downloadBytes' => 0.0,
                    'uploadBytes' => 0.0,
                    'uptimeSeconds' => 0,
                    'sessionCount' => 0,
                    'disconnectCount' => 0,
                    'assignedIps' => [],
                ];
            }
            $dailyMap[$dDate]['downloadBytes'] += $down;
            $dailyMap[$dDate]['uploadBytes'] += $up;
            $dailyMap[$dDate]['uptimeSeconds'] += $dur;
            $dailyMap[$dDate]['sessionCount'] += 1;
            if (!$s['isOngoing']) {
                $dailyMap[$dDate]['disconnectCount'] += 1;
            }
            if ($ip !== '' && !in_array($ip, $dailyMap[$dDate]['assignedIps'], true)) {
                $dailyMap[$dDate]['assignedIps'][] = $ip;
            }
        }

        $totalUsageBytes = $totalDownBytes + $totalUpBytes;
        $avgSeconds = !empty($closedDurations) ? (array_sum($closedDurations) / count($closedDurations)) : 0;

        $dailyBreakdown = [];
        foreach ($dailyMap as $d) {
            $dailyBreakdown[] = [
                'date' => $d['date'],
                'downloadBytes' => $d['downloadBytes'],
                'uploadBytes' => $d['uploadBytes'],
                'totalBytes' => $d['downloadBytes'] + $d['uploadBytes'],
                'downloadGb' => round($d['downloadBytes'] / (1024 * 1024 * 1024), 2),
                'uploadGb' => round($d['uploadBytes'] / (1024 * 1024 * 1024), 2),
                'totalGb' => round(($d['downloadBytes'] + $d['uploadBytes']) / (1024 * 1024 * 1024), 2),
                'uptimeSeconds' => $d['uptimeSeconds'],
                'uptimeFormatted' => self::formatDuration($d['uptimeSeconds']),
                'sessionCount' => $d['sessionCount'],
                'disconnectCount' => $d['disconnectCount'],
                'assignedIps' => $d['assignedIps'],
            ];
        }

        $totalCount = count($filteredSessions);
        $pagedSessions = array_slice($filteredSessions, $offset, $limit);

        $sessions = [];
        foreach ($pagedSessions as $s) {
            $stime = (int)$s['durationSeconds'];
            $reason = $s['reason'] ?: ($s['isOngoing'] ? 'Active Session (Online Now)' : 'Session Terminated');
            $sessions[] = [
                'session_id' => (string)$s['id'],
                'id' => (string)$s['id'],
                'username' => $s['username'] ?: $username,
                'connection_date' => $s['start'],
                'connectedAt' => $s['start'],
                'disconnection_date' => $s['isOngoing'] ? null : $s['end'],
                'disconnectedAt' => $s['isOngoing'] ? null : $s['end'],
                'upload' => (int)$s['uploadBytes'],
                'uploadBytes' => (int)$s['uploadBytes'],
                'download' => (int)$s['downloadBytes'],
                'downloadBytes' => (int)$s['downloadBytes'],
                'session_time' => $stime,
                'durationSeconds' => $stime,
                'session_time_formatted' => self::formatDuration($stime),
                'disconnect_reason' => $reason,
                'terminateCause' => $reason,
                'caller_mac' => $s['mac'] ?: $cust['mac_address'],
                'callerMac' => $s['mac'] ?: $cust['mac_address'],
                'assigned_ip' => $s['ip'] ?: $cust['current_ip'],
                'framedIp' => $s['ip'] ?: $cust['current_ip'],
                'status' => $s['isOngoing'] ? 'active' : 'disconnected',
            ];
        }

        Response::json([
            'success' => true,
            'data' => $sessions,
            'summary' => [
                'preset' => $preset,
                'startDate' => $rangeStart ? date('Y-m-d', strtotime($rangeStart)) : null,
                'endDate' => $rangeEnd ? date('Y-m-d', strtotime($rangeEnd)) : null,
                'totalSessions' => $totalCount,
                'totalDisconnects' => $totalDisconnects,
                'totalDownloadBytes' => $totalDownBytes,
                'totalDownloadGb' => round($totalDownBytes / (1024 * 1024 * 1024), 2),
                'totalUploadBytes' => $totalUpBytes,
                'totalUploadGb' => round($totalUpBytes / (1024 * 1024 * 1024), 2),
                'totalUsageBytes' => $totalUsageBytes,
                'totalUsageGb' => round($totalUsageBytes / (1024 * 1024 * 1024), 2),
                'totalUptimeSeconds' => $totalUptimeSec,
                'totalUptimeFormatted' => self::formatDuration($totalUptimeSec),
                'assignedIps' => array_values(array_unique(array_filter($distinctIps))),
                'averageSessionMinutes' => round($avgSeconds / 60, 1),
                'averageSessionFormatted' => self::formatDuration((int)$avgSeconds),
                'lastDisconnectedAt' => $lastDisconnectedAt,
                'currentOnline' => $isLiveOnline,
                'dailyBreakdown' => $dailyBreakdown,
            ],
            'meta' => [
                'total' => $totalCount,
                'page' => $page,
                'limit' => $limit,
                'totalPages' => max(1, ceil($totalCount / $limit)),
                'preset' => $preset,
            ],
        ]);
    }

    /**
     * GET /customer/live-traffic
     * Realtime line speed monitor for customer portal (reads live bps from MikroTik)
     */
    public static function liveTraffic(): void {
        [$customerId, $tenantId, , $db] = self::getCustomerContext();

        $stmt = $db->prepare("SELECT na.*, c.tenant_id AS customer_tenant_id, c.customer_code, nd.device_name AS router_device_name
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN network_devices nd ON nd.network_device_id = na.network_device_id
            WHERE c.customer_id = :cid AND c.tenant_id = :tid
            ORDER BY na.is_online DESC, na.network_account_id DESC
            LIMIT 1");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $net = $stmt->fetch();

        if (!$net) {
            Response::json([
                'success' => true,
                'data' => [
                    'timestamp' => date('c'),
                    'download_bps' => 0,
                    'upload_bps' => 0,
                    'download_bytes' => 0,
                    'upload_bytes' => 0,
                    'status' => 'offline',
                    'username' => '',
                    'router_name' => 'PPPoE Router',
                ],
            ]);
            return;
        }

        $tenantId = !empty($net['tenant_id']) ? (int)$net['tenant_id'] : (int)($net['customer_tenant_id'] ?? 0);
        $username = trim((string)($net['username'] ?? $net['customer_code'] ?? ''));
        $serverId = !empty($net['network_device_id']) ? (string)$net['network_device_id'] : '';
        $activeDown = (int)($net['download_bytes'] ?? 0);
        $activeUp = (int)($net['upload_bytes'] ?? 0);

        if ($tenantId > 0 && $username !== '') {
            require_once __DIR__ . '/NetworkController.php';
            try {
                $live = NetworkController::measureLiveTraffic($db, $tenantId, $username, $serverId, '', '', true);
                if (!empty($live['ok']) && !empty($live['data'])) {
                    $payload = $live['data'];
                    $payload['download_bytes'] = $activeDown;
                    $payload['upload_bytes'] = $activeUp;
                    Response::json([
                        'success' => true,
                        'data' => $payload,
                    ]);
                    return;
                }
            } catch (\Throwable $ignored) {}
        }

        Response::json([
            'success' => true,
            'data' => [
                'timestamp' => date('c'),
                'download_bps' => 0,
                'upload_bps' => 0,
                'download_bytes' => $activeDown,
                'upload_bytes' => $activeUp,
                'status' => !empty($net['is_online']) ? 'online' : 'offline',
                'username' => $username,
                'router_name' => $net['router_device_name'] ?? 'PPPoE Router',
            ],
        ]);
    }

    /**
     * POST /customer/renew
     * Disabled: Direct unpaid renewal is not allowed. Customers must initiate and verify payment via PaymentGatewayController.
     */
    public static function renew(): void {
        self::requireCustomerAuth();
        Response::error('Verified online payment is required to renew your subscription. Please use the Pay & Renew checkout.', 402);
    }

    /**
     * POST /customer/change-password
     * Disabled: Customers cannot modify PPPoE passwords. Contact ISP support if needed.
     */
    public static function changePassword(): void {
        self::requireCustomerAuth();
        Response::error('PPPoE password changes are restricted. Please contact your ISP support desk.', 403);
    }

    /**
     * POST /customer/update-profile
     * Customer self-care updates: full_name, phone, installation_address, email
     */
    public static function updateProfile(): void {
        [$customerId, $tenantId, , $db] = self::getCustomerContext();

        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $fields = [];
        $params = ['cid' => $customerId, 'tid' => $tenantId];

        if (isset($input['fullName']) || isset($input['full_name'])) {
            $name = trim($input['fullName'] ?? $input['full_name']);
            if ($name !== '') {
                $fields[] = "full_name = :fname";
                $params['fname'] = $name;
            }
        }

        if (isset($input['phone'])) {
            $phone = trim($input['phone']);
            if ($phone !== '') {
                $fields[] = "phone = :phone";
                $params['phone'] = $phone;
            }
        }

        if (isset($input['address']) || isset($input['installationAddress']) || isset($input['installation_address'])) {
            $addr = trim($input['address'] ?? ($input['installationAddress'] ?? $input['installation_address']));
            $fields[] = "installation_address = :addr";
            $params['addr'] = $addr;
        }

        if (isset($input['email'])) {
            $email = trim($input['email']);
            $fields[] = "email = :email";
            $params['email'] = $email !== '' ? $email : null;
        }

        if (!empty($fields)) {
            $stmt = $db->prepare("UPDATE customers SET " . implode(', ', $fields) . " WHERE customer_id = :cid AND tenant_id = :tid");
            $stmt->execute($params);
        }

        $stmtC = $db->prepare("SELECT customer_id, full_name, customer_code, phone, email, installation_address, billing_address FROM customers WHERE customer_id = :cid AND tenant_id = :tid LIMIT 1");
        $stmtC->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $c = $stmtC->fetch();

        Response::json([
            'success' => true,
            'message' => 'Profile updated successfully.',
            'data' => [
                'customerId' => (string)$c['customer_id'],
                'fullName' => $c['full_name'],
                'customerCode' => $c['customer_code'],
                'phone' => $c['phone'],
                'email' => $c['email'],
                'address' => $c['installation_address'] ?: ($c['billing_address'] ?: ''),
                'installationAddress' => $c['installation_address'] ?? '',
                'billingAddress' => $c['billing_address'] ?? '',
            ],
        ]);
    }

    /**
     * POST /customer/toggle-auto-renew
     */
    public static function toggleAutoRenew(): void {
        [$customerIdStr, $tenantId, , $db] = self::getCustomerContext();
        $customerId = (int)$customerIdStr;
        require_once __DIR__ . '/../lib/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        $stmt = $db->prepare("SELECT tenant_id, COALESCE(auto_renew, 1) AS auto_renew, COALESCE(wallet_balance, 0) AS wallet_balance FROM customers WHERE customer_id = :cid AND tenant_id = :tid LIMIT 1");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $cust = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$cust) {
            Response::error('Customer not found', 404);
        }

        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $enabled = isset($input['autoRenew'])
            ? (bool)$input['autoRenew']
            : (isset($input['auto_renew']) ? (bool)$input['auto_renew'] : !((int)$cust['auto_renew'] === 1));

        CustomerWalletService::setAutoRenew($db, (int)$cust['tenant_id'], $customerId, $enabled);

        Response::json([
            'success' => true,
            'autoRenew' => $enabled,
            'walletBalance' => round((float)$cust['wallet_balance'], 2),
            'message' => $enabled ? 'Auto-renew enabled for your prepaid wallet' : 'Auto-renew disabled',
        ]);
    }

    public static function invoices(): void {
        [$customerId, $tenantId, , $db] = self::getCustomerContext();

        $stmt = $db->prepare("SELECT * FROM invoices WHERE customer_id = :cid AND tenant_id = :tid ORDER BY invoice_id DESC");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $rows = $stmt->fetchAll();

        $data = array_map(function($r) {
            return [
                'invoiceId' => (string)$r['invoice_id'],
                'invoiceNumber' => $r['invoice_number'],
                'totalAmount' => (float)$r['total_amount'],
                'paidAmount' => (float)$r['paid_amount'],
                'balanceDue' => (float)$r['balance_due'],
                'status' => $r['status'],
                'invoiceDate' => $r['invoice_date'],
                'dueDate' => $r['due_date'],
                'remarks' => $r['notes'] ?? 'Internet Subscription Bill',
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $data,
            'meta' => [
                'total' => count($data),
                'page' => 1,
                'limit' => 20,
                'totalPages' => 1,
            ],
        ]);
    }

    public static function paymentHistory(): void {
        [$customerId, $tenantId, , $db] = self::getCustomerContext();

        $stmt = $db->prepare("SELECT * FROM transactions WHERE customer_id = :cid AND tenant_id = :tid AND transaction_type != 'REFUND' ORDER BY transaction_id DESC");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Load customer invoices to resolve retail sell price for reseller-debited RENEW_DEBIT entries
        $invStmt = $db->prepare("SELECT invoice_id, invoice_number, total_amount, sell_price, paid_amount, status, created_at
            FROM invoices WHERE customer_id = :cid AND tenant_id = :tid ORDER BY invoice_id DESC");
        $invStmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $invoices = $invStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $invById = [];
        foreach ($invoices as $inv) {
            $invById[(int)$inv['invoice_id']] = $inv;
        }

        $data = [];
        foreach ($rows as $r) {
            $txType = strtoupper(trim((string)($r['transaction_type'] ?? '')));
            $meta = !empty($r['metadata']) ? (json_decode((string)$r['metadata'], true) ?: []) : [];

            $matchedInv = null;
            if (!empty($meta['invoice_id']) && isset($invById[(int)$meta['invoice_id']])) {
                $matchedInv = $invById[(int)$meta['invoice_id']];
            } elseif ($txType === 'RENEW_DEBIT' && !empty($r['created_at'])) {
                $txTs = strtotime((string)$r['created_at']);
                $bestDiff = 15; // match invoice created within +-15s of renewal transaction
                foreach ($invoices as $inv) {
                    $invTs = !empty($inv['created_at']) ? strtotime((string)$inv['created_at']) : false;
                    if ($invTs !== false && $txTs !== false) {
                        $diff = abs($txTs - $invTs);
                        if ($diff <= $bestDiff) {
                            $bestDiff = $diff;
                            $matchedInv = $inv;
                        }
                    }
                }
            }

            // Skip cancelled/returned renewals from customer's paid history
            if ($matchedInv && in_array(strtolower((string)($matchedInv['status'] ?? '')), ['cancelled', 'returned'], true)) {
                continue;
            }

            // Never expose reseller wholesale cost (base_price) to end customers; always show retail amount
            $displayAmount = (float)$r['amount'];
            if ($txType === 'RENEW_DEBIT') {
                if (isset($meta['retail_amount']) && (float)$meta['retail_amount'] > 0) {
                    $displayAmount = (float)$meta['retail_amount'];
                } elseif ($matchedInv) {
                    $retail = (float)(($matchedInv['sell_price'] ?? 0) > 0 ? $matchedInv['sell_price'] : ($matchedInv['total_amount'] ?? 0));
                    if ($retail > 0) {
                        $displayAmount = $retail;
                    }
                }
            }

            $statusLabel = 'Paid';
            if ($matchedInv && strtolower((string)($matchedInv['status'] ?? '')) === 'pending') {
                $statusLabel = 'Due';
            }

            $data[] = [
                'paymentId' => (string)$r['transaction_id'],
                'tranId' => $r['transaction_ref'] ?: ('TRX-' . $r['transaction_id']),
                'gateway' => strtolower($r['method'] ?: 'cash'),
                'gatewayPaymentId' => $r['transaction_ref'],
                'amount' => $displayAmount,
                'status' => $statusLabel,
                'paidAt' => $r['created_at'],
                'invoiceId' => (string)($matchedInv['invoice_id'] ?? ($meta['invoice_id'] ?? ($r['invoice_id'] ?? ''))),
                'doneBy' => 'Customer',
                'remarks' => ($r['description'] ?? '') ?: 'Customer Self-Care Payment',
            ];
        }

        Response::json([
            'success' => true,
            'data' => $data,
            'meta' => [
                'total' => count($data),
                'page' => 1,
                'limit' => 20,
                'totalPages' => 1,
            ],
        ]);
    }

    public static function packages(): void {
        [, $tenantId, , $db] = self::getCustomerContext();

        $stmt = $db->prepare("SELECT * FROM access_profiles WHERE tenant_id = :tid AND status = 'enabled' ORDER BY price ASC");
        $stmt->execute(['tid' => $tenantId]);
        $rows = $stmt->fetchAll();

        $data = array_map(function($r) {
            return [
                'id' => (string)$r['access_profile_id'],
                'packageId' => (string)$r['access_profile_id'],
                'name' => $r['profile_name'],
                'packageName' => $r['profile_name'],
                'code' => $r['profile_code'] ?? '',
                'price' => (float)$r['price'],
                'protocol' => 'pppoe',
                'downloadSpeed' => (int)(($r['download_speed_kbps'] ?? 10240) / 1024),
                'validityDays' => (int)($r['validity_days'] ?? 30),
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $data,
        ]);
    }

    public static function tickets(): void {
        [$customerId, $tenantId, , $db] = self::getCustomerContext();

        $stmt = $db->prepare("SELECT ticket_id, title, description, status, priority, assigned_to, created_at FROM customer_tickets WHERE customer_id = :cid AND tenant_id = :tid ORDER BY ticket_id DESC");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $rows = $stmt->fetchAll();

        $data = array_map(function($r) {
            return [
                'ticket_id' => (string)$r['ticket_id'],
                'ticket_number' => 'TKT-' . $r['ticket_id'],
                'title' => $r['title'],
                'description' => $r['description'],
                'status' => $r['status'] ?? 'open',
                'assigned_to' => $r['assigned_to'] ?? 'Support Desk',
                'created_at' => $r['created_at'],
            ];
        }, $rows ?: []);

        Response::json([
            'success' => true,
            'data' => $data,
            'meta' => [
                'total' => count($data),
                'page' => 1,
                'limit' => 20,
                'totalPages' => 1,
            ],
        ]);
    }

    public static function createTicket(): void {
        [$customerId, $tenantId, $cust, $db] = self::getCustomerContext();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $title = trim($data['title'] ?? '');
        $desc = trim($data['description'] ?? '');

        if (empty($title)) {
            Response::error('Title is required', 400);
        }

        // Auto-route: Automatically assign to the Reseller/Agent who owns this customer
        $assignedTo = !empty($cust['owner_id']) ? (int)$cust['owner_id'] : (!empty($cust['created_by']) ? (int)$cust['created_by'] : null);

        // Auto-detect priority based on issue subject
        $priority = 'medium';
        $lowerTitle = strtolower($title);
        if (str_contains($lowerTitle, 'red') || str_contains($lowerTitle, 'los') || str_contains($lowerTitle, 'fiber')) {
            $priority = 'critical';
        } elseif (str_contains($lowerTitle, 'slow') || str_contains($lowerTitle, 'ping') || str_contains($lowerTitle, 'buffering') || str_contains($lowerTitle, 'drop')) {
            $priority = 'high';
        }

        $stmt = $db->prepare("INSERT INTO customer_tickets (tenant_id, customer_id, title, description, status, priority, assigned_to, created_at)
            VALUES (:tid, :cid, :title, :desc, 'open', :priority, :assigned_to, NOW())");
        $stmt->execute([
            'tid' => $tenantId,
            'cid' => $customerId,
            'title' => $title,
            'desc' => $desc,
            'priority' => $priority,
            'assigned_to' => $assignedTo,
        ]);
        $ticketId = (int)$db->lastInsertId();
        $ticketNum = 'TKT-' . $ticketId;

        Response::json([
            'success' => true, 
            'message' => 'Ticket created successfully',
            'data' => [
                'ticket_id' => (string)$ticketId,
                'ticket_number' => $ticketNum,
                'title' => $title,
                'description' => $desc,
                'status' => 'open',
                'priority' => $priority,
                'assigned_to' => $assignedTo,
                'created_at' => date('Y-m-d H:i:s'),
            ]
        ], 201);
    }

    /**
     * GET /customer/notifications
     * Fetch announcements targeted ONLY to this subscriber's ISP tenant.
     */
    public static function getNotifications(): void {
        [$customer, $db] = self::requireCustomerAuth();
        require_once __DIR__ . '/../lib/CustomerNotificationsService.php';
        $res = CustomerNotificationsService::getForCustomer(
            $db,
            (int)$customer['tenant_id'],
            (int)$customer['customer_id']
        );
        Response::json([
            'success' => true,
            'unreadCount' => $res['unreadCount'],
            'data' => $res['items'],
        ]);
    }

    /**
     * POST /customer/notifications/read
     */
    public static function markNotificationsRead(): void {
        [$customer, $db] = self::requireCustomerAuth();
        require_once __DIR__ . '/../lib/CustomerNotificationsService.php';
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $nid = !empty($data['id']) ? (int)$data['id'] : null;
        CustomerNotificationsService::markRead(
            $db,
            (int)$customer['tenant_id'],
            (int)$customer['customer_id'],
            $nid
        );
        Response::json(['success' => true]);
    }

    /**
     * GET /customer/remote-router/pending
     */
    public static function remoteRouterPending(): void {
        [$customer, $db] = self::requireCustomerAuth();
        $tenantId = (int)$customer['tenant_id'];
        $customerId = (int)$customer['customer_id'];

        $stmtT = $db->prepare("SELECT tenant_name FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtT->execute(['tid' => $tenantId]);
        $ispName = (string)($stmtT->fetchColumn() ?: 'Your ISP');

        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        $row = RemoteRouterService::getActiveForCustomer($db, $tenantId, $customerId);
        Response::json(array_merge(
            ['success' => true],
            RemoteRouterService::formatCustomerPayload($row, $ispName)
        ));
    }

    /**
     * POST /customer/remote-router/approve
     */
    public static function remoteRouterApprove(): void {
        [$customer, $db] = self::requireCustomerAuth();
        $tenantId = (int)$customer['tenant_id'];
        $customerId = (int)$customer['customer_id'];

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $stmtT = $db->prepare("SELECT tenant_name FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtT->execute(['tid' => $tenantId]);
        $ispName = (string)($stmtT->fetchColumn() ?: 'Your ISP');

        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        $row = RemoteRouterService::customerApprove($db, $tenantId, $customerId, $data);
        Response::json(array_merge(
            ['success' => true, 'message' => 'Remote router tunnel approved. Share the 6-digit code with your ISP support staff.'],
            RemoteRouterService::formatCustomerPayload($row, $ispName)
        ));
    }

    /**
     * POST /customer/remote-router/stop
     */
    public static function remoteRouterStop(): void {
        [$customer, $db] = self::requireCustomerAuth();
        $tenantId = (int)$customer['tenant_id'];
        $customerId = (int)$customer['customer_id'];

        require_once __DIR__ . '/../lib/RemoteRouterService.php';
        RemoteRouterService::closeActiveForCustomer($db, $tenantId, $customerId, 'stopped_by_customer', null);
        Response::json([
            'success' => true,
            'active' => false,
            'session' => null,
            'message' => 'Remote router session stopped.',
        ]);
    }
}
