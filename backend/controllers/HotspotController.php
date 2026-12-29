<?php
/**
 * Mugdho ISP SaaS - Complete Hotspot Voucher, Session Monitor, Router Setup & Captive Portal Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/RateLimiter.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/WalletLedgerService.php';
require_once __DIR__ . '/../lib/MikrotikSyncService.php';
require_once __DIR__ . '/../lib/PaymentGatewayService.php';
require_once __DIR__ . '/../lib/HotspotService.php';
require_once __DIR__ . '/TenantsController.php';
require_once __DIR__ . '/PaymentGatewayController.php';

class HotspotController {

    private static function requireHotspotContext(string $permCode = 'hotspot_manage'): array {
        $user = AuthMiddleware::requireAuth();
        $db = Database::getConnection();
        HotspotService::ensureSchema($db);

        $tenantId = (int)(AuthMiddleware::getTenantId() ?? ($user['tenant_id'] ?? 0));
        if ($tenantId <= 0) {
            Response::error('Invalid tenant context', 400);
        }

        TenantsController::requireFeature($db, $tenantId, 'hotspot_enabled', false, 'Hotspot');

        $uid = (int)($user['user_id'] ?? 0);
        $callerLevel = HierarchySecurityService::getHierarchyLevel((string)($user['role'] ?? ''));
        if ($callerLevel > 0) {
            $hasAny = HierarchySecurityService::hasPermission($uid, $permCode)
                || ($permCode === 'hotspot_manage' && (
                    HierarchySecurityService::hasPermission($uid, 'hotspot_generate_card') ||
                    HierarchySecurityService::hasPermission($uid, 'hotspot_print')
                ));
            if (!$hasAny) {
                Response::error('Permission denied for Hotspot module', 403);
            }
        }

        return [$user, $db, $tenantId, $uid, $callerLevel];
    }

    private static function getScopedUserIds(PDO $db, int $tenantId, int $uid, int $callerLevel): ?array {
        if ($callerLevel === 0) {
            return null;
        }
        $me = HierarchySecurityService::getUser($uid);
        $myPath = rtrim((string)($me['hierarchy_path'] ?? "/{$uid}/"), '/') . '/';
        $st = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND (user_id = :uid OR hierarchy_path LIKE :hp)");
        $st->execute(['tid' => $tenantId, 'uid' => $uid, 'hp' => $myPath . '%']);
        $ids = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN) ?: [$uid]);
        if (!in_array($uid, $ids, true)) {
            $ids[] = $uid;
        }
        return $ids;
    }

    private static function resolveResellerPackageUnitCost(PDO $db, int $tenantId, int $uid, int $packageId, float $retailPrice): float {
        try {
            $st = $db->prepare("SELECT sell_price, commission_value, commission_type FROM reseller_plan_permission WHERE user_id = :uid AND access_profile_id = :pid AND is_allowed = 1 LIMIT 1");
            $st->execute(['uid' => $uid, 'pid' => $packageId]);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                $sell = (float)($row['sell_price'] ?? 0);
                if ($sell > 0) return $sell;
            }
            $st2 = $db->prepare("SELECT cost_price FROM tier_packages WHERE user_id = :uid AND package_id = :pid AND is_allowed = 1 LIMIT 1");
            $st2->execute(['uid' => $uid, 'pid' => $packageId]);
            $rp = $st2->fetchColumn();
            if ($rp !== false && (float)$rp > 0) {
                return (float)$rp;
            }
        } catch (\Throwable $ignore) {}
        return max(0.0, $retailPrice);
    }

    /**
     * GET /hotspot/vouchers
     * Search, filter, inspect batches, packages, routers & KPI counts.
     */
    public static function listVouchers(): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');

        $doSync = !empty($_GET['sync']) && $_GET['sync'] === '1';
        $deviceIdFilter = isset($_GET['deviceId']) && ctype_digit((string)$_GET['deviceId']) ? (int)$_GET['deviceId'] : null;
        if ($doSync) {
            try {
                HotspotService::syncRouterVouchersUsageAndExpiry($db, $tenantId, $deviceIdFilter);
            } catch (\Throwable $ignore) {}
        }

        $search = trim((string)($_GET['search'] ?? ''));
        $status = strtoupper(trim((string)($_GET['status'] ?? '')));
        $batch = trim((string)($_GET['batchCode'] ?? ''));
        $packageId = isset($_GET['packageId']) && ctype_digit((string)$_GET['packageId']) ? (int)$_GET['packageId'] : null;
        $limit = max(10, min(500, (int)($_GET['limit'] ?? 200)));

        $where = ['v.tenant_id = :tid'];
        $params = ['tid' => $tenantId];

        $scopedUids = self::getScopedUserIds($db, $tenantId, $uid, $callerLevel);
        if ($scopedUids !== null) {
            $uPlace = [];
            foreach ($scopedUids as $idx => $sid) {
                $k = "su{$idx}";
                $uPlace[] = ":{$k}";
                $params[$k] = $sid;
            }
            $where[] = 'v.created_by_user_id IN (' . implode(',', $uPlace) . ')';
        }

        if ($deviceIdFilter !== null) {
            $where[] = 'v.network_device_id = :did';
            $params['did'] = $deviceIdFilter;
        }
        if ($packageId !== null) {
            $where[] = 'v.access_profile_id = :pid';
            $params['pid'] = $packageId;
        }
        if (in_array($status, ['UNUSED', 'ACTIVE', 'EXPIRED', 'DISABLED'], true)) {
            $where[] = 'v.status = :st';
            $params['st'] = $status;
        }
        if ($batch !== '') {
            $where[] = 'v.batch_code = :bc';
            $params['bc'] = $batch;
        }
        if ($search !== '') {
            $where[] = '(v.voucher_code LIKE :s1 OR v.batch_code LIKE :s2 OR v.customer_phone LIKE :s3 OR v.mac_address LIKE :s4)';
            $like = '%' . $search . '%';
            $params['s1'] = $like;
            $params['s2'] = $like;
            $params['s3'] = $like;
            $params['s4'] = $like;
        }

        $whereSql = implode(' AND ', $where);

        $sql = "SELECT v.*,
                COALESCE(ap.profile_name, v.mikrotik_profile, '—') AS package_name,
                ap.download_speed_kbps, ap.upload_speed_kbps,
                nd.device_name AS router_name,
                COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))), ''), u.username, v.created_by_role) AS creator_name
            FROM hotspot_vouchers v
            LEFT JOIN access_profiles ap ON ap.access_profile_id = v.access_profile_id
            LEFT JOIN network_devices nd ON nd.network_device_id = v.network_device_id
            LEFT JOIN users u ON u.user_id = v.created_by_user_id
            WHERE {$whereSql}
            ORDER BY v.created_at DESC, v.id DESC
            LIMIT :lim";

        $stmt = $db->prepare($sql);
        foreach ($params as $k => $val) {
            $stmt->bindValue(':' . $k, $val);
        }
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Summary KPI counts scoped to caller
        $sumWhere = ['v.tenant_id = :tid'];
        $sumParams = ['tid' => $tenantId];
        if ($scopedUids !== null) {
            $uPlace2 = [];
            foreach ($scopedUids as $idx => $sid) {
                $k = "ssu{$idx}";
                $uPlace2[] = ":{$k}";
                $sumParams[$k] = $sid;
            }
            $sumWhere[] = 'v.created_by_user_id IN (' . implode(',', $uPlace2) . ')';
        }
        $sumSql = "SELECT
            COUNT(*) AS total_cards,
            SUM(CASE WHEN v.status = 'UNUSED' THEN 1 ELSE 0 END) AS unused_cards,
            SUM(CASE WHEN v.status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_cards,
            SUM(CASE WHEN v.status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired_cards,
            SUM(CASE WHEN v.status = 'DISABLED' THEN 1 ELSE 0 END) AS disabled_cards,
            COALESCE(SUM(CASE WHEN v.status IN ('ACTIVE','EXPIRED') THEN v.price ELSE 0 END), 0) AS sold_revenue
            FROM hotspot_vouchers v
            WHERE " . implode(' AND ', $sumWhere);
        $sumStmt = $db->prepare($sumSql);
        $sumStmt->execute($sumParams);
        $sumRow = $sumStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        // Distinct recent batches
        $bSql = "SELECT v.batch_code, COUNT(*) AS count, MIN(v.created_at) AS created_at,
                    MAX(COALESCE(ap.profile_name, v.mikrotik_profile, '—')) AS package_name,
                    MAX(nd.device_name) AS router_name
                 FROM hotspot_vouchers v
                 LEFT JOIN access_profiles ap ON ap.access_profile_id = v.access_profile_id
                 LEFT JOIN network_devices nd ON nd.network_device_id = v.network_device_id
                 WHERE " . implode(' AND ', $sumWhere) . "
                 GROUP BY v.batch_code
                 ORDER BY created_at DESC LIMIT 40";
        $bStmt = $db->prepare($bSql);
        $bStmt->execute($sumParams);
        $batches = $bStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Routers + Hotspot packages available to caller
        $configuredOnly = !empty($_GET['configuredOnly']) && in_array(strtolower((string)$_GET['configuredOnly']), ['1', 'true'], true);
        $hotspotFilterSql = $configuredOnly
            ? " AND (
                    nd.hotspot_configured = 1
                    OR EXISTS (
                        SELECT 1 FROM access_profiles ap_hs
                        WHERE ap_hs.tenant_id = nd.tenant_id
                          AND ap_hs.network_device_id = nd.network_device_id
                          AND ap_hs.protocol = 'hotspot'
                          AND ap_hs.status = 'enabled'
                    )
                    OR EXISTS (
                        SELECT 1 FROM hotspot_vouchers hv_hs
                        WHERE hv_hs.tenant_id = nd.tenant_id
                          AND hv_hs.network_device_id = nd.network_device_id
                    )
                )"
            : '';
        $rStmt = $db->prepare("SELECT nd.network_device_id AS id, nd.device_name AS name, nd.management_ip AS ip, nd.status FROM network_devices nd WHERE nd.tenant_id = :tid AND nd.device_type IN ('mikrotik','router') AND nd.status != 'deleted'{$hotspotFilterSql} ORDER BY nd.device_name ASC");
        $rStmt->execute(['tid' => $tenantId]);
        $routers = $rStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        if ($callerLevel === 0) {
            $pStmt = $db->prepare("SELECT access_profile_id AS id, profile_name AS name, network_device_id AS deviceId, price, download_speed_kbps, upload_speed_kbps, validity_days, validity_hours, data_volume_type, data_volume_gb, mikrotik_profile_name
                FROM access_profiles
                WHERE tenant_id = :tid AND protocol = 'hotspot' AND status = 'enabled'
                ORDER BY price ASC, profile_name ASC");
            $pStmt->execute(['tid' => $tenantId]);
            $packages = $pStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } else {
            $pStmt = $db->prepare("SELECT DISTINCT ap.access_profile_id AS id, ap.profile_name AS name, ap.network_device_id AS deviceId,
                    COALESCE(NULLIF(rpp.sell_price, 0), NULLIF(tp.cost_price, 0), ap.price) AS price,
                    ap.download_speed_kbps, ap.upload_speed_kbps, ap.validity_days, ap.validity_hours, ap.data_volume_type, ap.data_volume_gb, ap.mikrotik_profile_name
                FROM access_profiles ap
                LEFT JOIN reseller_plan_permission rpp ON rpp.access_profile_id = ap.access_profile_id AND rpp.user_id = :uid1 AND rpp.is_allowed = 1
                LEFT JOIN tier_packages tp ON tp.package_id = ap.access_profile_id AND tp.user_id = :uid2 AND tp.is_allowed = 1
                WHERE ap.tenant_id = :tid AND ap.protocol = 'hotspot' AND ap.status = 'enabled'
                  AND (rpp.access_profile_id IS NOT NULL OR tp.id IS NOT NULL)
                ORDER BY price ASC, ap.profile_name ASC");
            $pStmt->execute(['uid1' => $uid, 'uid2' => $uid, 'tid' => $tenantId]);
            $packages = $pStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        }

        // Tenant brand info for print headers
        require_once __DIR__ . '/CompanyProfileController.php';
        CompanyProfileController::ensureLogoColumns($db);
        $tStmt = $db->prepare("SELECT tenant_name, support_phone, business_phone, logo_url, logo_dark_url, logo_invoice_url, logo_hotspot_url FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $tStmt->execute(['tid' => $tenantId]);
        $tInfo = $tStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $walletBalance = null;
        if ($callerLevel > 0) {
            try {
                $w = WalletLedgerService::ensureWallet($uid, $tenantId);
                $walletBalance = round((float)($w['balance'] ?? 0), 2);
            } catch (\Throwable $ignore) {}
        }

        $formatted = array_map(function ($r) {
            return [
                'id' => (string)$r['id'],
                'batchCode' => (string)$r['batch_code'],
                'voucherCode' => (string)$r['voucher_code'],
                'pin' => (string)($r['pin'] ?? $r['voucher_code']),
                'deviceId' => $r['network_device_id'] ? (string)$r['network_device_id'] : null,
                'routerName' => (string)($r['router_name'] ?? '—'),
                'packageId' => $r['access_profile_id'] ? (string)$r['access_profile_id'] : null,
                'packageName' => (string)($r['package_name'] ?? '—'),
                'mikrotikProfile' => (string)($r['mikrotik_profile'] ?? 'default'),
                'downloadMbps' => !empty($r['download_speed_kbps']) ? round((float)$r['download_speed_kbps'] / 1024, 1) : null,
                'uploadMbps' => !empty($r['upload_speed_kbps']) ? round((float)$r['upload_speed_kbps'] / 1024, 1) : null,
                'price' => (float)$r['price'],
                'validityDays' => (int)$r['validity_days'],
                'validityHours' => (int)$r['validity_hours'],
                'dataLimitMb' => (int)$r['data_limit_mb'],
                'status' => (string)$r['status'],
                'firstLoginAt' => $r['first_login_at'],
                'expiresAt' => $r['expires_at'],
                'customerPhone' => $r['customer_phone'],
                'macAddress' => $r['mac_address'],
                'currentIp' => $r['current_ip'],
                'downloadBytes' => (int)$r['download_bytes'],
                'uploadBytes' => (int)$r['upload_bytes'],
                'uptimeSeconds' => (int)$r['uptime_seconds'],
                'creatorName' => (string)($r['creator_name'] ?? 'Admin'),
                'paymentMethod' => $r['payment_method'],
                'createdAt' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'vouchers' => $formatted,
            'summary' => [
                'total' => (int)($sumRow['total_cards'] ?? 0),
                'unused' => (int)($sumRow['unused_cards'] ?? 0),
                'active' => (int)($sumRow['active_cards'] ?? 0),
                'expired' => (int)($sumRow['expired_cards'] ?? 0),
                'disabled' => (int)($sumRow['disabled_cards'] ?? 0),
                'soldRevenue' => round((float)($sumRow['sold_revenue'] ?? 0), 2),
            ],
            'batches' => $batches,
            'routers' => $routers,
            'packages' => array_map(fn($p) => [
                'id' => (string)$p['id'],
                'name' => (string)$p['name'],
                'deviceId' => $p['deviceId'] ? (string)$p['deviceId'] : null,
                'price' => (float)$p['price'],
                'downloadMbps' => round(((int)$p['download_speed_kbps']) / 1024, 1),
                'uploadMbps' => round(((int)$p['upload_speed_kbps']) / 1024, 1),
                'validityDays' => (int)($p['validity_days'] ?? 0),
                'validityHours' => (int)($p['validity_hours'] ?? 0),
                'dataVolumeType' => (string)($p['data_volume_type'] ?? 'unlimited'),
                'dataVolumeGb' => !empty($p['data_volume_gb']) ? (int)$p['data_volume_gb'] : null,
            ], $packages),
            'walletBalance' => $walletBalance,
            'isReseller' => ($callerLevel > 0),
            'branding' => [
                'tenantName' => (string)($tInfo['tenant_name'] ?? 'WiFi Hotspot'),
                'supportPhone' => (string)($tInfo['support_phone'] ?: $tInfo['business_phone'] ?: ''),
                'logoUrl' => $tInfo['logo_url'] ?? '/logo-icon.svg',
                'logoDarkUrl' => $tInfo['logo_dark_url'] ?? null,
                'logoInvoiceUrl' => $tInfo['logo_invoice_url'] ?? null,
                'logoHotspotUrl' => $tInfo['logo_hotspot_url'] ?? null,
                'portalBaseUrl' => PaymentGatewayController::getFrontendBaseUrl() . "/hotspot-portal/{$tenantId}",
            ],
        ]);
    }

    /**
     * POST /hotspot/vouchers/generate
     * Generate a batch of passwordless single-code Hotspot cards, debit reseller wallet if non-admin, and push to MikroTik.
     */
    public static function generateBatch(): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_generate_card');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $deviceId = !empty($data['deviceId']) ? (int)$data['deviceId'] : 0;
        $packageId = !empty($data['packageId']) ? (int)$data['packageId'] : 0;
        $quantity = min(200, max(1, (int)($data['quantity'] ?? 10)));
        $prefix = strtoupper(preg_replace('/[^a-zA-Z0-9]/', '', (string)($data['prefix'] ?? 'HS')));
        $prefix = substr($prefix, 0, 5);
        $codeLength = min(10, max(5, (int)($data['codeLength'] ?? 6)));
        $notes = substr(trim((string)($data['notes'] ?? '')), 0, 200);

        if ($deviceId <= 0 || $packageId <= 0) {
            Response::error('MikroTik Router and Hotspot Package are required', 400);
        }

        // Validate router belongs to tenant
        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Selected router not found in your network', 404);
        }

        // Validate hotspot package belongs to tenant
        $pStmt = $db->prepare("SELECT * FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid AND protocol = 'hotspot' LIMIT 1");
        $pStmt->execute(['pid' => $packageId, 'tid' => $tenantId]);
        $pkg = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$pkg) {
            Response::error('Selected Hotspot package not found', 404);
        }

        // Determine validity & limits (admin can override in modal; resellers use package defaults)
        $pkgDays = (int)($pkg['validity_days'] ?? 0);
        $pkgHours = (int)($pkg['validity_hours'] ?? 0);
        $vDays = ($callerLevel === 0 && isset($data['validityDays'])) ? max(0, (int)$data['validityDays']) : $pkgDays;
        $vHours = ($callerLevel === 0 && isset($data['validityHours'])) ? max(0, (int)$data['validityHours']) : $pkgHours;
        if ($vDays === 0 && $vHours === 0) {
            $vDays = 1;
        }

        $pkgDataMb = (($pkg['data_volume_type'] ?? 'unlimited') === 'gb' && !empty($pkg['data_volume_gb']))
            ? (int)$pkg['data_volume_gb'] * 1024
            : 0;
        $dataLimitMb = ($callerLevel === 0 && isset($data['dataLimitMb'])) ? max(0, (int)$data['dataLimitMb']) : $pkgDataMb;

        $retailPrice = ($callerLevel === 0 && isset($data['price']) && (float)$data['price'] >= 0)
            ? (float)$data['price']
            : (float)$pkg['price'];
        $unitCharge = $callerLevel > 0
            ? self::resolveResellerPackageUnitCost($db, $tenantId, $uid, $packageId, (float)$pkg['price'])
            : $retailPrice;

        $batchCode = 'HS-' . date('ymd') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 4));
        $charset = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

        $db->beginTransaction();
        try {
            // Resellers / Agents pay batch cost upfront from their wallet
            $walletResult = null;
            if ($callerLevel > 0 && $unitCharge > 0) {
                $totalDebit = round($unitCharge * $quantity, 2);
                $walletResult = WalletLedgerService::debit(
                    $uid,
                    $uid,
                    $totalDebit,
                    "Generated {$quantity} Hotspot cards ({$pkg['profile_name']}, Batch {$batchCode})",
                    $tenantId
                );
            }

            $inserted = [];
            $seenCodes = [];
            $insStmt = $db->prepare("INSERT INTO hotspot_vouchers
                (id, tenant_id, network_device_id, access_profile_id, created_by_user_id, created_by_role, batch_code, voucher_code, pin, mikrotik_profile,
                 price, validity_days, validity_hours, data_limit_mb, status, notes)
                VALUES
                (:id, :tid, :did, :pid, :uid, :role, :batch, :code, :pin, :mp, :price, :vd, :vh, :dlm, 'UNUSED', :notes)");

            for ($i = 0; $i < $quantity; $i++) {
                $attempts = 0;
                do {
                    $randPart = '';
                    for ($c = 0; $c < $codeLength; $c++) {
                        $randPart .= $charset[random_int(0, strlen($charset) - 1)];
                    }
                    $code = $prefix . $randPart;
                    $attempts++;
                } while (isset($seenCodes[$code]) && $attempts < 15);
                $seenCodes[$code] = true;

                $id = 'hsp-' . bin2hex(random_bytes(8));
                $insStmt->execute([
                    'id' => $id,
                    'tid' => $tenantId,
                    'did' => $deviceId,
                    'pid' => $packageId,
                    'uid' => $uid,
                    'role' => (string)($user['role'] ?? 'isp_admin'),
                    'batch' => $batchCode,
                    'code' => $code,
                    'pin' => $code, // Passwordless single code
                    'mp' => (string)($pkg['mikrotik_profile_name'] ?: $pkg['profile_name']),
                    'price' => $unitCharge,
                    'vd' => $vDays,
                    'vh' => $vHours,
                    'dlm' => $dataLimitMb,
                    'notes' => $notes ?: null,
                ]);

                $inserted[] = [
                    'id' => $id,
                    'batch_code' => $batchCode,
                    'voucher_code' => $code,
                    'pin' => $code,
                    'price' => $unitCharge,
                    'validity_days' => $vDays,
                    'validity_hours' => $vHours,
                    'data_limit_mb' => $dataLimitMb,
                ];
            }

            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            if ($e instanceof DomainException || $e instanceof InvalidArgumentException) {
                Response::error($e->getMessage(), 400);
            }
            error_log('HotspotController::generateBatch failed: ' . $e->getMessage());
            Response::error('Failed to generate Hotspot cards. Please try again.', 500);
        }

        try {
            require_once __DIR__ . '/../lib/RedisClient.php';
            RedisClient::invalidateTenantScope($tenantId, ['dash']);
        } catch (\Throwable $ignore) {}

        Response::json([
            'success' => true,
            'message' => "Generated {$quantity} cards in batch {$batchCode}.",
            'batchCode' => $batchCode,
            'quantity' => $quantity,
            'walletBalanceAfter' => $walletResult['balance_after'] ?? null,
            'routerSynced' => 0,
        ], 201);
    }

    /**
     * POST /hotspot/vouchers/{id}/toggle
     */
    public static function toggleVoucher(string $id): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');

        $st = $db->prepare("SELECT * FROM hotspot_vouchers WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $st->execute(['id' => $id, 'tid' => $tenantId]);
        $v = $st->fetch(PDO::FETCH_ASSOC);
        if (!$v) {
            Response::error('Hotspot card not found', 404);
        }

        if ($callerLevel > 0) {
            $scoped = self::getScopedUserIds($db, $tenantId, $uid, $callerLevel);
            if (!in_array((int)$v['created_by_user_id'], $scoped, true)) {
                Response::error('Access denied for this card', 403);
            }
        }

        $wasDisabled = ($v['status'] === 'DISABLED');
        $newStatus = $wasDisabled ? (!empty($v['first_login_at']) ? 'ACTIVE' : 'UNUSED') : 'DISABLED';

        // When disabling, kick active session & remove user from router so router never retains disabled cards.
        // When re-enabling, user activates seamlessly on MikroTik on next Captive Portal login.
        if (!$wasDisabled && !empty($v['network_device_id'])) {
            $rSt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
            $rSt->execute(['did' => (int)$v['network_device_id'], 'tid' => $tenantId]);
            $router = $rSt->fetch(PDO::FETCH_ASSOC);
            if ($router) {
                $api = MikrotikSyncService::connect($router, 4);
                if ($api) {
                    try {
                        HotspotService::kickAndUpdateHotspotUser($api, (string)$v['voucher_code'], 'remove');
                    } finally {
                        $api->disconnect();
                    }
                }
            }
        }

        $db->prepare("UPDATE hotspot_vouchers SET status = :st WHERE id = :id AND tenant_id = :tid")
           ->execute(['st' => $newStatus, 'id' => $id, 'tid' => $tenantId]);

        try {
            require_once __DIR__ . '/../lib/RedisClient.php';
            RedisClient::invalidateTenantScope($tenantId, ['dash']);
        } catch (\Throwable $ignore) {}

        Response::json([
            'success' => true,
            'status' => $newStatus,
            'message' => $wasDisabled ? 'Voucher enabled successfully' : 'Voucher disabled and disconnected',
        ]);
    }

    /**
     * DELETE /hotspot/vouchers/{id}
     */
    public static function deleteVoucher(string $id): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');

        $st = $db->prepare("SELECT * FROM hotspot_vouchers WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $st->execute(['id' => $id, 'tid' => $tenantId]);
        $v = $st->fetch(PDO::FETCH_ASSOC);
        if (!$v) {
            Response::error('Hotspot card not found', 404);
        }

        if ($callerLevel > 0) {
            $scoped = self::getScopedUserIds($db, $tenantId, $uid, $callerLevel);
            if (!in_array((int)$v['created_by_user_id'], $scoped, true)) {
                Response::error('Access denied for this card', 403);
            }
        }

        if (!empty($v['network_device_id'])) {
            $rSt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
            $rSt->execute(['did' => (int)$v['network_device_id'], 'tid' => $tenantId]);
            $router = $rSt->fetch(PDO::FETCH_ASSOC);
            if ($router) {
                $api = MikrotikSyncService::connect($router, 4);
                if ($api) {
                    try {
                        HotspotService::kickAndUpdateHotspotUser($api, (string)$v['voucher_code'], 'remove');
                    } finally {
                        $api->disconnect();
                    }
                }
            }
        }

        $db->prepare("DELETE FROM hotspot_vouchers WHERE id = :id AND tenant_id = :tid")
           ->execute(['id' => $id, 'tid' => $tenantId]);

        try {
            require_once __DIR__ . '/../lib/RedisClient.php';
            RedisClient::invalidateTenantScope($tenantId, ['dash']);
        } catch (\Throwable $ignore) {}

        Response::json(['success' => true, 'message' => 'Voucher deleted from software and router']);
    }

    /**
     * GET /hotspot/sessions?mode=online|offline&deviceId=...
     * Live /ip/hotspot/active & /ip/hotspot/user status merged with DB vouchers and Hotspot customers.
     */
    public static function listSessions(): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');

        $mode = strtolower(trim((string)($_GET['mode'] ?? 'online')));
        $deviceIdFilter = isset($_GET['deviceId']) && ctype_digit((string)$_GET['deviceId']) ? (int)$_GET['deviceId'] : 0;

        $rSql = "SELECT * FROM network_devices WHERE tenant_id = :tid AND device_type IN ('mikrotik','router') AND status != 'deleted'";
        $rParams = ['tid' => $tenantId];
        if ($deviceIdFilter > 0) {
            $rSql .= " AND network_device_id = :did";
            $rParams['did'] = $deviceIdFilter;
        }
        $rStmt = $db->prepare($rSql . " ORDER BY device_name ASC");
        $rStmt->execute($rParams);
        $routers = $rStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // All tenant routers for filter dropdown
        $allRStmt = $db->prepare("SELECT network_device_id AS id, device_name AS name, status FROM network_devices WHERE tenant_id = :tid AND device_type IN ('mikrotik','router') AND status != 'deleted' ORDER BY device_name ASC");
        $allRStmt->execute(['tid' => $tenantId]);
        $allRouters = $allRStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Scoped DB vouchers + customers lookup map
        $scopedUids = self::getScopedUserIds($db, $tenantId, $uid, $callerLevel);
        $vWhere = ['v.tenant_id = :tid'];
        $vParams = ['tid' => $tenantId];
        if ($scopedUids !== null) {
            $up = [];
            foreach ($scopedUids as $i => $s) {
                $k = "u{$i}";
                $up[] = ":{$k}";
                $vParams[$k] = $s;
            }
            $vWhere[] = 'v.created_by_user_id IN (' . implode(',', $up) . ')';
        }
        $vMap = [];
        $vStmt = $db->prepare("SELECT v.*, ap.profile_name FROM hotspot_vouchers v LEFT JOIN access_profiles ap ON ap.access_profile_id = v.access_profile_id WHERE " . implode(' AND ', $vWhere));
        $vStmt->execute($vParams);
        foreach ($vStmt->fetchAll(PDO::FETCH_ASSOC) as $vr) {
            $vMap[(int)$vr['network_device_id'] . ':' . strtolower((string)$vr['voucher_code'])] = $vr;
        }

        $cMap = [];
        $cStmt = $db->prepare("SELECT c.customer_id, c.full_name, c.phone, c.customer_code, na.network_device_id, na.username, ap.profile_name
            FROM customer_network_accounts na
            JOIN customers c ON c.customer_id = na.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            WHERE na.tenant_id = :tid AND na.protocol = 'hotspot'");
        $cStmt->execute(['tid' => $tenantId]);
        foreach ($cStmt->fetchAll(PDO::FETCH_ASSOC) as $cr) {
            $cMap[(int)$cr['network_device_id'] . ':' . strtolower((string)$cr['username'])] = $cr;
        }

        $items = [];
        $unreachableRouters = [];
        $onlineKeys = [];

        foreach ($routers as $router) {
            $rid = (int)$router['network_device_id'];
            $api = MikrotikSyncService::connect($router, 3);
            if (!$api) {
                $unreachableRouters[] = (string)$router['device_name'];
                continue;
            }

            try {
                $activeRows = $api->comm('/ip/hotspot/active/print');
                if (is_array($activeRows)) {
                    foreach ($activeRows as $act) {
                        $uname = trim((string)($act['user'] ?? ''));
                        if ($uname === '') continue;
                        $key = $rid . ':' . strtolower($uname);
                        $onlineKeys[$key] = true;
                        if ($mode === 'online') {
                            $v = $vMap[$key] ?? null;
                            $c = $cMap[$key] ?? null;
                            if ($callerLevel > 0 && !$v && !$c) {
                                continue; // enforce hierarchy privacy
                            }
                            $items[] = [
                                'deviceId' => (string)$rid,
                                'routerName' => (string)$router['device_name'],
                                'username' => $uname,
                                'customerId' => $c ? (string)$c['customer_id'] : null,
                                'customerName' => $c ? (string)$c['full_name'] : ($v['customer_phone'] ?: 'Voucher User'),
                                'packageName' => $v['profile_name'] ?? ($c['profile_name'] ?? 'Hotspot'),
                                'batchCode' => $v['batch_code'] ?? null,
                                'ipAddress' => (string)($act['address'] ?? '—'),
                                'macAddress' => (string)($act['mac-address'] ?? '—'),
                                'uptime' => (string)($act['uptime'] ?? '0s'),
                                'downloadBytes' => (int)($act['bytes-out'] ?? 0),
                                'uploadBytes' => (int)($act['bytes-in'] ?? 0),
                                'expiresAt' => $v['expires_at'] ?? null,
                                'isOnline' => true,
                            ];
                        }
                    }
                }
            } finally {
                $api->disconnect();
            }
        }

        // For offline mode: pull server-stored vouchers + monthly hotspot customers not currently online
        if ($mode !== 'online') {
            $routerNameMap = [];
            foreach ($allRouters as $ar) {
                $routerNameMap[(string)$ar['id']] = (string)$ar['name'];
            }
            $seenOffline = [];
            foreach ($cMap as $key => $c) {
                $rid = (int)($c['network_device_id'] ?? 0);
                if ($deviceIdFilter > 0 && $rid !== $deviceIdFilter) continue;
                if (isset($onlineKeys[$key])) continue;
                $seenOffline[$key] = true;
                $items[] = [
                    'deviceId' => (string)$rid,
                    'routerName' => $routerNameMap[(string)$rid] ?? '—',
                    'username' => (string)$c['username'],
                    'customerId' => (string)$c['customer_id'],
                    'customerName' => (string)$c['full_name'],
                    'packageName' => (string)($c['profile_name'] ?? 'Hotspot'),
                    'batchCode' => null,
                    'status' => 'OFFLINE',
                    'macAddress' => '—',
                    'uptime' => '0s',
                    'downloadBytes' => 0,
                    'uploadBytes' => 0,
                    'expiresAt' => null,
                    'isOnline' => false,
                ];
            }
            foreach ($vMap as $key => $v) {
                $rid = (int)($v['network_device_id'] ?? 0);
                if ($deviceIdFilter > 0 && $rid !== $deviceIdFilter) continue;
                if (isset($onlineKeys[$key]) || isset($seenOffline[$key])) continue;
                $items[] = [
                    'deviceId' => (string)$rid,
                    'routerName' => $routerNameMap[(string)$rid] ?? '—',
                    'username' => (string)$v['voucher_code'],
                    'customerId' => null,
                    'voucherId' => (string)$v['id'],
                    'customerName' => $v['customer_phone'] ?: 'Voucher User',
                    'packageName' => (string)($v['profile_name'] ?? ($v['mikrotik_profile'] ?? 'Hotspot')),
                    'batchCode' => $v['batch_code'] ?? null,
                    'status' => (string)$v['status'],
                    'macAddress' => (string)($v['mac_address'] ?? '—'),
                    'uptime' => !empty($v['uptime_seconds']) ? gmdate('H\hi\ms\s', (int)$v['uptime_seconds']) : '0s',
                    'downloadBytes' => (int)($v['download_bytes'] ?? 0),
                    'uploadBytes' => (int)($v['upload_bytes'] ?? 0),
                    'expiresAt' => $v['expires_at'] ?? null,
                    'isOnline' => false,
                ];
            }
        }

        Response::json([
            'success' => true,
            'mode' => $mode,
            'items' => $items,
            'routers' => $allRouters,
            'unreachableRouters' => $unreachableRouters,
        ]);
    }

    /**
     * POST /hotspot/sessions/disconnect
     */
    public static function disconnectSession(): void {
        [$user, $db, $tenantId] = self::requireHotspotContext('hotspot_manage');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $deviceId = !empty($data['deviceId']) ? (int)$data['deviceId'] : 0;
        $username = trim((string)($data['username'] ?? ''));
        if ($deviceId <= 0 || $username === '') {
            Response::error('Router ID and username are required', 400);
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
        $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found', 404);
        }

        $api = MikrotikSyncService::connect($router, 4);
        if (!$api) {
            Response::error("Router '{$router['device_name']}' is currently unreachable", 503);
        }
        try {
            $res = HotspotService::kickAndUpdateHotspotUser($api, $username, 'kick_only');
        } finally {
            $api->disconnect();
        }

        if ($imported > 0 || $skipped > 0) {
            HotspotService::setRouterHotspotConfigured($db, $deviceId, true);
        }

        Response::json([
            'success' => true,
            'kicked' => $res['kicked'],
            'message' => $res['kicked'] > 0
                ? "Disconnected active session for '{$username}'."
                : "No active session found for '{$username}'.",
        ]);
    }

    /**
     * GET /hotspot/logs?deviceId=...
     * Fetch live MikroTik Hotspot logs (/log/print filtered by hotspot topics) enriched with voucher/customer details.
     */
    public static function listLogs(): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');

        $deviceIdFilter = isset($_GET['deviceId']) && ctype_digit((string)$_GET['deviceId']) ? (int)$_GET['deviceId'] : 0;

        $rSql = "SELECT * FROM network_devices WHERE tenant_id = :tid AND device_type IN ('mikrotik','router') AND status != 'deleted'";
        $rParams = ['tid' => $tenantId];
        if ($deviceIdFilter > 0) {
            $rSql .= " AND network_device_id = :did";
            $rParams['did'] = $deviceIdFilter;
        }
        $rStmt = $db->prepare($rSql . " ORDER BY device_name ASC");
        $rStmt->execute($rParams);
        $routers = $rStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $allRStmt = $db->prepare("SELECT network_device_id AS id, device_name AS name, status FROM network_devices WHERE tenant_id = :tid AND device_type IN ('mikrotik','router') AND status != 'deleted' ORDER BY device_name ASC");
        $allRStmt->execute(['tid' => $tenantId]);
        $allRouters = $allRStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $scopedUids = self::getScopedUserIds($db, $tenantId, $uid, $callerLevel);
        $vWhere = ['v.tenant_id = :tid'];
        $vParams = ['tid' => $tenantId];
        if ($scopedUids !== null) {
            $up = [];
            foreach ($scopedUids as $i => $s) {
                $k = "u{$i}";
                $up[] = ":{$k}";
                $vParams[$k] = $s;
            }
            $vWhere[] = 'v.created_by_user_id IN (' . implode(',', $up) . ')';
        }
        $vMap = [];
        $vStmt = $db->prepare("SELECT v.network_device_id, v.voucher_code, v.customer_phone, v.mac_address, v.batch_code, ap.profile_name
            FROM hotspot_vouchers v
            LEFT JOIN access_profiles ap ON ap.access_profile_id = v.access_profile_id
            WHERE " . implode(' AND ', $vWhere));
        $vStmt->execute($vParams);
        foreach ($vStmt->fetchAll(PDO::FETCH_ASSOC) as $vr) {
            $vMap[(int)$vr['network_device_id'] . ':' . strtolower((string)$vr['voucher_code'])] = $vr;
        }

        $cMap = [];
        $cStmt = $db->prepare("SELECT c.customer_id, c.full_name, c.phone, na.network_device_id, na.username, ap.profile_name
            FROM customer_network_accounts na
            JOIN customers c ON c.customer_id = na.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            WHERE na.tenant_id = :tid AND na.protocol = 'hotspot'");
        $cStmt->execute(['tid' => $tenantId]);
        foreach ($cStmt->fetchAll(PDO::FETCH_ASSOC) as $cr) {
            $cMap[(int)$cr['network_device_id'] . ':' . strtolower((string)$cr['username'])] = $cr;
        }

        $logs = [];
        $unreachableRouters = [];

        foreach ($routers as $router) {
            $rid = (int)$router['network_device_id'];
            $rName = (string)$router['device_name'];
            $api = MikrotikSyncService::connect($router, 3);
            if (!$api) {
                $unreachableRouters[] = $rName;
                continue;
            }

            try {
                $rawLogs = $api->comm('/log/print');
                if (!is_array($rawLogs)) continue;

                // Reverse so newest Hotspot events come first
                $reversed = array_reverse($rawLogs);
                foreach ($reversed as $entry) {
                    if (!is_array($entry)) continue;
                    $topics = strtolower(trim((string)($entry['topics'] ?? '')));
                    $msg = trim((string)($entry['message'] ?? ''));
                    if ($msg === '') continue;

                    $isHotspot = str_contains($topics, 'hotspot') || str_contains(strtolower($msg), 'hotspot');
                    if (!$isHotspot) continue;

                    $msgLower = strtolower($msg);
                    $eventType = 'info';
                    if (str_contains($msgLower, 'logged out') || str_contains($msgLower, 'disconnected')) {
                        $eventType = 'logout';
                    } elseif (
                        str_contains($msgLower, 'failed') ||
                        str_contains($msgLower, 'invalid') ||
                        str_contains($msgLower, 'rejected') ||
                        str_contains($msgLower, 'not allowed') ||
                        str_contains($msgLower, 'no more sessions') ||
                        str_contains($msgLower, 'not enough permissions') ||
                        str_contains($topics, 'error') ||
                        str_contains($topics, 'warning')
                    ) {
                        $eventType = 'failed';
                    } elseif (str_contains($msgLower, 'logged in') || str_contains($msgLower, 'authenticated')) {
                        $eventType = 'login';
                    }

                    $username = '';
                    if (preg_match('/(?:for\s+user|user)\s+([^\s(:]+)/i', $msg, $um)) {
                        $username = trim($um[1], ':,;');
                    } elseif (preg_match('/^([^\s(:]+)\s*\(\d{1,3}(?:\.\d{1,3}){3}\):/', $msg, $um2)) {
                        $username = trim($um2[1], ':,;');
                    }

                    $ipAddr = '';
                    if (preg_match('/\b(\d{1,3}(?:\.\d{1,3}){3})\b/', $msg, $im)) {
                        $ipAddr = $im[1];
                    }

                    $macAddr = '';
                    if (preg_match('/\b([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})\b/', $msg, $mm)) {
                        $macAddr = strtoupper($mm[1]);
                    }

                    $key = $username !== '' ? ($rid . ':' . strtolower($username)) : '';
                    $v = $key !== '' ? ($vMap[$key] ?? null) : null;
                    $c = $key !== '' ? ($cMap[$key] ?? null) : null;

                    if ($callerLevel > 0 && !$v && !$c) {
                        continue;
                    }

                    if ($macAddr === '' && !empty($v['mac_address'])) {
                        $macAddr = (string)$v['mac_address'];
                    }

                    $logs[] = [
                        'id' => $rid . '-' . (string)($entry['.id'] ?? count($logs)),
                        'time' => (string)($entry['time'] ?? '—'),
                        'topics' => (string)($entry['topics'] ?? 'hotspot'),
                        'eventType' => $eventType,
                        'deviceId' => (string)$rid,
                        'routerName' => $rName,
                        'username' => $username !== '' ? $username : null,
                        'customerName' => $c ? (string)$c['full_name'] : ($v['customer_phone'] ?? null),
                        'packageName' => $v['profile_name'] ?? ($c['profile_name'] ?? null),
                        'batchCode' => $v['batch_code'] ?? null,
                        'ipAddress' => $ipAddr !== '' ? $ipAddr : null,
                        'macAddress' => $macAddr !== '' ? $macAddr : null,
                        'message' => $msg,
                    ];

                    if (count($logs) >= 500) {
                        break;
                    }
                }
            } finally {
                $api->disconnect();
            }
        }

        Response::json([
            'success' => true,
            'items' => $logs,
            'routers' => $allRouters,
            'unreachableRouters' => $unreachableRouters,
        ]);
    }

    /**
     * POST /hotspot/import-router
     * Import existing /ip/hotspot/user accounts from MikroTik into hotspot_vouchers.
     */
    public static function importFromRouter(): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_generate_card');
        if ($callerLevel > 0) {
            Response::error('Only ISP administrators can bulk-import existing router Hotspot users', 403);
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $deviceId = !empty($data['deviceId']) ? (int)$data['deviceId'] : 0;
        if ($deviceId <= 0) {
            Response::error('Router ID is required', 400);
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
        $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found', 404);
        }

        $api = MikrotikSyncService::connect($router, 5);
        if (!$api) {
            Response::error("Could not connect to router '{$router['device_name']}'", 503);
        }

        $imported = 0;
        $skipped = 0;
        $batchCode = 'IMP-' . date('ymd-Hi');
        try {
            $hsUsers = $api->comm('/ip/hotspot/user/print');
            if (!is_array($hsUsers)) $hsUsers = [];

            // Match package profile by name
            $pStmt = $db->prepare("SELECT access_profile_id, profile_name, mikrotik_profile_name, price, validity_days, validity_hours FROM access_profiles WHERE tenant_id = :tid AND protocol = 'hotspot'");
            $pStmt->execute(['tid' => $tenantId]);
            $profMap = [];
            foreach ($pStmt->fetchAll(PDO::FETCH_ASSOC) as $p) {
                $profMap[strtolower(trim((string)$p['profile_name']))] = $p;
                if (!empty($p['mikrotik_profile_name'])) {
                    $profMap[strtolower(trim((string)$p['mikrotik_profile_name']))] = $p;
                }
            }

            $chkStmt = $db->prepare("SELECT 1 FROM hotspot_vouchers WHERE tenant_id = :tid AND network_device_id = :did AND voucher_code = :vc LIMIT 1");
            $insStmt = $db->prepare("INSERT INTO hotspot_vouchers
                (id, tenant_id, network_device_id, access_profile_id, created_by_user_id, created_by_role, batch_code, voucher_code, pin, mikrotik_profile,
                 price, validity_days, validity_hours, status, mac_address, download_bytes, upload_bytes, uptime_seconds, mikrotik_user_id, notes)
                VALUES
                (:id, :tid, :did, :pid, :uid, 'isp_admin', :batch, :vc, :pin, :mp, :pr, :vd, :vh, :st, :mac, :dl, :ul, :up, :mid, 'Imported from MikroTik')");

            foreach ($hsUsers as $hu) {
                $uname = trim((string)($hu['name'] ?? ''));
                if ($uname === '' || $uname === 'default-trial') continue;
                $chkStmt->execute(['tid' => $tenantId, 'did' => $deviceId, 'vc' => $uname]);
                if ($chkStmt->fetchColumn()) {
                    $skipped++;
                    continue;
                }
                $profName = trim((string)($hu['profile'] ?? 'default'));
                $pkg = $profMap[strtolower($profName)] ?? null;
                $upSec = MikrotikSyncService::parseUptime($hu['uptime'] ?? '');
                $isDisabled = ($hu['disabled'] ?? 'false') === 'true';
                $status = $isDisabled ? 'DISABLED' : ($upSec > 0 ? 'ACTIVE' : 'UNUSED');

                $insStmt->execute([
                    'id' => 'hsp-' . bin2hex(random_bytes(8)),
                    'tid' => $tenantId,
                    'did' => $deviceId,
                    'pid' => $pkg ? (int)$pkg['access_profile_id'] : null,
                    'uid' => $uid,
                    'batch' => $batchCode,
                    'vc' => $uname,
                    'pin' => trim((string)($hu['password'] ?? $uname)) ?: $uname,
                    'mp' => $profName,
                    'pr' => $pkg ? (float)$pkg['price'] : 0.0,
                    'vd' => $pkg ? (int)($pkg['validity_days'] ?? 1) : 1,
                    'vh' => $pkg ? (int)($pkg['validity_hours'] ?? 0) : 0,
                    'st' => $status,
                    'mac' => !empty($hu['mac-address']) ? strtoupper(trim((string)$hu['mac-address'])) : null,
                    'dl' => (int)($hu['bytes-out'] ?? 0),
                    'ul' => (int)($hu['bytes-in'] ?? 0),
                    'up' => $upSec,
                    'mid' => $hu['.id'] ?? null,
                ]);
                $imported++;
            }
        } finally {
            $api->disconnect();
        }

        if ($imported > 0 || $skipped > 0) {
            HotspotService::setRouterHotspotConfigured($db, $deviceId, true);
        }

        Response::json([
            'success' => true,
            'imported' => $imported,
            'skipped' => $skipped,
            'batchCode' => $batchCode,
            'message' => "Imported {$imported} Hotspot users from '{$router['device_name']}' ({$skipped} already existed).",
        ]);
    }

    /**
     * POST /hotspot/portal-setup/{deviceId}
     * One-click setup: Walled-Garden whitelist + HTTP PAP/CHAP auth + push/return login.html.
     */
    public static function setupCaptivePortal(string $deviceId): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');
        if ($callerLevel > 0) {
            Response::error('Only ISP administrators can configure router Captive Portal settings', 403);
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $rStmt->execute(['did' => (int)$deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found', 404);
        }

        $res = HotspotService::configureCaptivePortalOnRouter($db, $router, $tenantId);
        if (!empty($res['success'])) {
            HotspotService::setRouterHotspotConfigured($db, (int)$deviceId, true);
        }
        Response::json($res, !empty($res['success']) ? 200 : 200);
    }

    /**
     * GET /hotspot/router-setup/{deviceId}
     * Dedicated Hotspot Setup Inspector: routers, live interfaces, pools, DHCP, hotspot servers & packages.
     */
    public static function getRouterSetup(string $deviceId): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');
        if ($callerLevel > 0) {
            Response::error('Only ISP administrators can access Hotspot Setup', 403);
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $rStmt->execute(['did' => (int)$deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found', 404);
        }

        $state = HotspotService::inspectRouterHotspotSetup($db, $router, $tenantId);

        $pStmt = $db->prepare("SELECT access_profile_id, profile_name, mikrotik_profile_name, price, download_speed_kbps, upload_speed_kbps,
                validity_days, validity_hours, data_volume_type, data_volume_gb, COALESCE(shared_users, 1) AS shared_users, color_hex, network_device_id, status
            FROM access_profiles
            WHERE tenant_id = :tid AND protocol = 'hotspot' AND (network_device_id = :did OR network_device_id IS NULL OR network_device_id = 0)
            ORDER BY price ASC, profile_name ASC");
        $pStmt->execute(['tid' => $tenantId, 'did' => (int)$deviceId]);
        $pkgRows = $pStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $routerProfileSet = [];
        foreach (($state['routerUserProfiles'] ?? []) as $rp) {
            $routerProfileSet[strtolower(trim((string)$rp))] = true;
        }

        $packages = array_map(function ($p) use ($routerProfileSet) {
            $mpName = trim((string)($p['mikrotik_profile_name'] ?: $p['profile_name']));
            return [
                'id' => (string)$p['access_profile_id'],
                'name' => (string)$p['profile_name'],
                'mikrotikProfileName' => $mpName,
                'deviceId' => $p['network_device_id'] ? (string)$p['network_device_id'] : '0',
                'price' => (float)$p['price'],
                'downloadMbps' => round(((int)$p['download_speed_kbps']) / 1024, 1),
                'uploadMbps' => round(((int)$p['upload_speed_kbps']) / 1024, 1),
                'validityDays' => (int)($p['validity_days'] ?? 0),
                'validityHours' => (int)($p['validity_hours'] ?? 0),
                'dataVolumeType' => (string)($p['data_volume_type'] ?? 'unlimited'),
                'dataVolumeGb' => !empty($p['data_volume_gb']) ? (int)$p['data_volume_gb'] : null,
                'sharedUsers' => max(1, (int)($p['shared_users'] ?? 1)),
                'color' => (string)($p['color_hex'] ?? '#2563EB'),
                'status' => (string)($p['status'] ?? 'enabled'),
                'syncedOnRouter' => isset($routerProfileSet[strtolower($mpName)]),
            ];
        }, $pkgRows);

        Response::json([
            'success' => true,
            'router' => [
                'id' => (string)$router['network_device_id'],
                'name' => (string)$router['device_name'],
                'ip' => (string)$router['management_ip'],
                'status' => (string)$router['status'],
            ],
            'state' => $state,
            'packages' => $packages,
        ]);
    }

    /**
     * POST /hotspot/router-setup/{deviceId}
     * Execute zero-Winbox full Hotspot setup (IP Pool, Interface IP, DHCP, NAT, Hotspot Server & Captive Portal).
     */
    public static function applyRouterSetup(string $deviceId): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');
        if ($callerLevel > 0) {
            Response::error('Only ISP administrators can configure router Hotspot settings', 403);
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $rStmt->execute(['did' => (int)$deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found', 404);
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        try {
            $res = HotspotService::applyFullHotspotSetup($db, $router, $tenantId, $data);
            Response::json($res);
        } catch (\InvalidArgumentException $ie) {
            Response::error($ie->getMessage(), 400);
        } catch (\Throwable $e) {
            error_log('HotspotController::applyRouterSetup failed: ' . $e->getMessage());
            Response::error('Router setup encountered an error. Check router reachability and settings.', 500);
        }
    }

    /**
     * Insert or update one Hotspot package record in access_profiles.
     */
    private static function upsertHotspotPackageRow(PDO $db, int $tenantId, int $defaultDeviceId, array $item): array {
        $packageId = !empty($item['id']) ? (int)$item['id'] : 0;
        $deviceId = isset($item['deviceId']) && ctype_digit((string)$item['deviceId'])
            ? (int)$item['deviceId']
            : $defaultDeviceId;
        $name = trim((string)($item['name'] ?? ''));
        $price = max(0.0, (float)($item['price'] ?? 0));
        $dlMbps = max(0.5, (float)($item['downloadMbps'] ?? 5));
        $ulMbps = max(0.5, (float)($item['uploadMbps'] ?? $dlMbps));
        $dlKbps = (int)round($dlMbps * 1024);
        $ulKbps = (int)round($ulMbps * 1024);
        $vDays = isset($item['validityDays']) ? max(0, (int)$item['validityDays']) : 0;
        $vHours = isset($item['validityHours']) ? max(0, min(23, (int)$item['validityHours'])) : 0;
        if ($vDays === 0 && $vHours === 0) {
            $vDays = 1;
        }
        $volumeType = (($item['dataVolumeType'] ?? 'unlimited') === 'gb') ? 'gb' : 'unlimited';
        $volumeGb = ($volumeType === 'gb' && !empty($item['dataVolumeGb'])) ? max(1, (int)$item['dataVolumeGb']) : null;
        $sharedUsers = max(1, min(50, (int)($item['sharedUsers'] ?? 1)));
        $color = trim((string)($item['color'] ?? '#2563EB')) ?: '#2563EB';
        $mpName = trim((string)($item['mikrotikProfileName'] ?? $name)) ?: $name;

        if ($name === '') {
            Response::error('Package name is required', 400);
        }

        // Match existing package by name on this router when creating without id to avoid duplicates
        if ($packageId <= 0) {
            $dupStmt = $db->prepare("SELECT access_profile_id FROM access_profiles
                WHERE tenant_id = :tid AND protocol = 'hotspot'
                  AND LOWER(TRIM(profile_name)) = LOWER(:pname)
                  AND (network_device_id = :did OR network_device_id IS NULL OR network_device_id = 0)
                LIMIT 1");
            $dupStmt->execute(['tid' => $tenantId, 'pname' => $name, 'did' => $deviceId]);
            $foundId = (int)$dupStmt->fetchColumn();
            if ($foundId > 0) {
                $packageId = $foundId;
            }
        }

        if ($packageId > 0) {
            $db->prepare("UPDATE access_profiles SET
                network_device_id = :did,
                profile_name = :pname,
                mikrotik_profile_name = :mpname,
                color_hex = :color,
                download_speed_kbps = :dl,
                upload_speed_kbps = :ul,
                price = :price,
                validity_days = :vd,
                validity_hours = :vh,
                data_volume_type = :vt,
                data_volume_gb = :vg,
                shared_users = :su,
                updated_at = NOW()
                WHERE access_profile_id = :pid AND tenant_id = :tid AND protocol = 'hotspot'")
               ->execute([
                   'did' => $deviceId,
                   'pname' => $name,
                   'mpname' => $mpName,
                   'color' => $color,
                   'dl' => $dlKbps,
                   'ul' => $ulKbps,
                   'price' => $price,
                   'vd' => $vDays,
                   'vh' => $vHours,
                   'vt' => $volumeType,
                   'vg' => $volumeGb,
                   'su' => $sharedUsers,
                   'pid' => $packageId,
                   'tid' => $tenantId,
               ]);
        } else {
            $code = 'HS-' . strtoupper(substr(preg_replace('/[^a-zA-Z0-9]/', '', $name), 0, 8)) . '-' . rand(100, 999);
            $db->prepare("INSERT INTO access_profiles
                (tenant_id, network_device_id, profile_code, profile_name, protocol, color_hex, download_speed_kbps, upload_speed_kbps,
                 price, validity_days, validity_hours, data_volume_type, data_volume_gb, shared_users, privacy, status, mikrotik_profile_name)
                VALUES
                (:tid, :did, :code, :pname, 'hotspot', :color, :dl, :ul, :price, :vd, :vh, :vt, :vg, :su, 'public', 'enabled', :mpname)")
               ->execute([
                   'tid' => $tenantId,
                   'did' => $deviceId,
                   'code' => $code,
                   'pname' => $name,
                   'color' => $color,
                   'dl' => $dlKbps,
                   'ul' => $ulKbps,
                   'price' => $price,
                   'vd' => $vDays,
                   'vh' => $vHours,
                   'vt' => $volumeType,
                   'vg' => $volumeGb,
                   'su' => $sharedUsers,
                   'mpname' => $mpName,
               ]);
            $packageId = (int)$db->lastInsertId();
        }

        return [
            'packageId' => (string)$packageId,
            'deviceId' => $deviceId,
            'profile_name' => $name,
            'mikrotik_profile_name' => $mpName,
            'download_speed_kbps' => $dlKbps,
            'upload_speed_kbps' => $ulKbps,
            'shared_users' => $sharedUsers,
        ];
    }

    /**
     * POST /hotspot/packages
     * Create/update one or batch Hotspot packages and immediately sync /ip/hotspot/user/profile on router in a single connection.
     */
    public static function saveHotspotPackage(): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');
        if ($callerLevel > 0) {
            Response::error('Only ISP administrators can manage Hotspot packages', 403);
        }

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $defaultDeviceId = isset($data['deviceId']) && ctype_digit((string)$data['deviceId']) ? (int)$data['deviceId'] : 0;
        $syncRouter = !isset($data['syncToRouter']) || (bool)$data['syncToRouter'];

        $isBatch = isset($data['packages']) && is_array($data['packages']);
        $items = $isBatch ? $data['packages'] : [$data];
        if (empty($items)) {
            Response::error('At least one Hotspot package is required', 400);
        }

        $savedRows = [];
        foreach ($items as $item) {
            if (!is_array($item)) continue;
            $savedRows[] = self::upsertHotspotPackageRow($db, $tenantId, $defaultDeviceId, $item);
        }

        try {
            require_once __DIR__ . '/../lib/RedisClient.php';
            RedisClient::invalidateTenantScope($tenantId, ['packages']);
        } catch (\Throwable $ignore) {}

        $syncedCount = 0;
        $syncError = null;
        $targetDeviceId = $defaultDeviceId > 0 ? $defaultDeviceId : (!empty($savedRows[0]['deviceId']) ? (int)$savedRows[0]['deviceId'] : 0);

        if ($syncRouter && $targetDeviceId > 0) {
            $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
            $rStmt->execute(['did' => $targetDeviceId, 'tid' => $tenantId]);
            $router = $rStmt->fetch(PDO::FETCH_ASSOC);
            if ($router) {
                $api = MikrotikSyncService::connect($router, 6);
                if (!$api) {
                    $syncError = "Could not connect to router '{$router['device_name']}'.";
                } else {
                    try {
                        foreach ($savedRows as $row) {
                            HotspotService::ensureHotspotProfileOnRouter($api, $row, true);
                            $syncedCount++;
                        }
                    } catch (\Throwable $e) {
                        $syncError = $e->getMessage();
                    } finally {
                        $api->disconnect();
                    }
                }
            } else {
                $syncError = 'Selected router not found.';
            }
        }

        $totalCount = count($savedRows);
        $routerSynced = ($totalCount > 0 && $syncedCount === $totalCount);

        if ($isBatch) {
            Response::json([
                'success' => true,
                'totalCount' => $totalCount,
                'syncedCount' => $syncedCount,
                'routerSynced' => $routerSynced,
                'syncError' => $syncError,
                'message' => $routerSynced
                    ? "{$syncedCount} package(s) saved and synced to router!"
                    : ($syncError
                        ? "{$totalCount} package(s) saved in panel, router sync notice: {$syncError}"
                        : "{$totalCount} package(s) saved."),
            ]);
        }

        $firstName = $savedRows[0]['profile_name'] ?? 'Package';
        Response::json([
            'success' => true,
            'packageId' => $savedRows[0]['packageId'] ?? '',
            'routerSynced' => $routerSynced,
            'syncError' => $syncError,
            'message' => $routerSynced
                ? "Hotspot package '{$firstName}' saved and synced to router!"
                : ($syncError
                    ? "Hotspot package '{$firstName}' saved in panel, router sync notice: {$syncError}"
                    : "Hotspot package '{$firstName}' saved."),
        ]);
    }

    /**
     * POST /hotspot/packages/{id}/sync-router
     */
    public static function syncHotspotPackage(string $id): void {
        [$user, $db, $tenantId, $uid, $callerLevel] = self::requireHotspotContext('hotspot_manage');
        if ($callerLevel > 0) {
            Response::error('Permission denied', 403);
        }
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $deviceId = !empty($data['deviceId']) ? (int)$data['deviceId'] : 0;

        $pStmt = $db->prepare("SELECT * FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid AND protocol = 'hotspot' LIMIT 1");
        $pStmt->execute(['pid' => (int)$id, 'tid' => $tenantId]);
        $pkg = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$pkg) {
            Response::error('Hotspot package not found', 404);
        }
        $targetDid = $deviceId > 0 ? $deviceId : (int)$pkg['network_device_id'];
        if ($targetDid <= 0) {
            Response::error('Select a router to push this profile to', 400);
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $rStmt->execute(['did' => $targetDid, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found', 404);
        }

        $api = MikrotikSyncService::connect($router, 4);
        if (!$api) {
            Response::error("Router '{$router['device_name']}' is unreachable", 503);
        }
        try {
            $profName = HotspotService::ensureHotspotProfileOnRouter($api, $pkg, true);
        } finally {
            $api->disconnect();
        }

        if ($imported > 0 || $skipped > 0) {
            HotspotService::setRouterHotspotConfigured($db, $deviceId, true);
        }

        Response::json([
            'success' => true,
            'profileName' => $profName,
            'message' => "Profile '{$profName}' synced to router '{$router['device_name']}'.",
        ]);
    }

    // =========================================================================
    // PUBLIC CAPTIVE PORTAL ENDPOINTS (UNAUTHENTICATED, TENANT-SCOPED)
    // =========================================================================

    /**
     * GET /public/hotspot/portal/{tenantId}/{deviceId}
     */
    public static function publicPortalInfo(string $tenantIdRaw, string $deviceIdRaw): void {
        $tenantId = (int)$tenantIdRaw;
        $deviceId = (int)$deviceIdRaw;
        if ($tenantId <= 0 || $deviceId <= 0) {
            Response::error('Invalid Hotspot portal link', 400);
        }

        $db = Database::getConnection();
        HotspotService::ensureSchema($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, $tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Hotspot portal is temporarily unavailable for this provider.', 403);
        }

        if (!TenantsController::isFeatureEnabled($db, $tenantId, 'hotspot_enabled', false)) {
            Response::error('Hotspot module is not enabled for this provider.', 403);
        }

        require_once __DIR__ . '/CompanyProfileController.php';
        CompanyProfileController::ensureLogoColumns($db);
        $tStmt = $db->prepare("SELECT tenant_name, support_phone, business_phone, logo_url, logo_dark_url, logo_invoice_url, logo_hotspot_url FROM tenants WHERE tenant_id = :tid AND status = 'active' LIMIT 1");
        $tStmt->execute(['tid' => $tenantId]);
        $tenant = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tenant) {
            Response::error('Internet service provider not found', 404);
        }

        $rStmt = $db->prepare("SELECT network_device_id, device_name FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid AND status != 'deleted' LIMIT 1");
        $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Hotspot access router not found', 404);
        }

        // Fetch Hotspot packages assigned to this router (or global ISP packages with network_device_id IS NULL)
        $pStmt = $db->prepare("SELECT access_profile_id AS id, profile_name AS name, price,
                download_speed_kbps, upload_speed_kbps, validity_days, validity_hours,
                data_volume_type, data_volume_gb, color_hex
            FROM access_profiles
            WHERE tenant_id = :tid AND protocol = 'hotspot' AND status = 'enabled'
              AND (network_device_id = :did OR network_device_id IS NULL OR network_device_id = 0)
            ORDER BY price ASC, profile_name ASC");
        $pStmt->execute(['tid' => $tenantId, 'did' => $deviceId]);
        $packages = $pStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Payment gateways active for this tenant (Official + Personal MFS SMS numbers)
        $activeGws = PaymentGatewayService::getActiveGateways($db, $tenantId);
        $methods = [];
        foreach ($activeGws as $gw) {
            $code = (string)$gw['gateway'];
            $isBkash = ($code === 'bkash');
            $isSurjo = ($code === 'surjopay');
            $methods[] = [
                'gateway' => ($code === 'ssl' || $code === 'sslcommerz') ? 'sslcommerz' : $code,
                'type' => 'gateway',
                'label' => $isBkash ? 'bKash' : ($isSurjo ? 'SurjoPay PGW' : 'Card / Nagad / SSLCommerz'),
            ];
        }

        // Personal MFS Send Money settings if configured
        $mfsStmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings
            WHERE tenant_id = :tid AND setting_key IN ('bkash_merchant_number','nagad_merchant_number','personal_bkash','personal_nagad','mfs_send_money_enabled')");
        $mfsStmt->execute(['tid' => $tenantId]);
        $mfsSet = $mfsStmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        $sendMoneyNumber = trim((string)($mfsSet['bkash_merchant_number'] ?? $mfsSet['personal_bkash'] ?? $mfsSet['nagad_merchant_number'] ?? $mfsSet['personal_nagad'] ?? ''));
        if ($sendMoneyNumber !== '') {
            $methods[] = [
                'gateway' => 'mfs_manual',
                'type' => 'send_money',
                'label' => 'bKash / Nagad Send Money (Auto-Active)',
                'number' => $sendMoneyNumber,
            ];
        }

        Response::json([
            'success' => true,
            'branding' => [
                'tenantId' => (string)$tenantId,
                'tenantName' => (string)$tenant['tenant_name'],
                'supportPhone' => (string)($tenant['support_phone'] ?: $tenant['business_phone'] ?: ''),
                'logoUrl' => $tenant['logo_url'] ?: '/logo-icon.svg',
                'logoDarkUrl' => $tenant['logo_dark_url'] ?? null,
                'logoHotspotUrl' => $tenant['logo_hotspot_url'] ?? null,
                'logoInvoiceUrl' => $tenant['logo_invoice_url'] ?? null,
                'routerName' => 'Wi-Fi Hotspot',
            ],
            'packages' => array_map(fn($p) => [
                'id' => (string)$p['id'],
                'name' => (string)$p['name'],
                'price' => (float)$p['price'],
                'downloadMbps' => round(((int)$p['download_speed_kbps']) / 1024, 1),
                'uploadMbps' => round(((int)$p['upload_speed_kbps']) / 1024, 1),
                'validityDays' => (int)($p['validity_days'] ?? 0),
                'validityHours' => (int)($p['validity_hours'] ?? 0),
                'dataVolumeType' => (string)($p['data_volume_type'] ?? 'unlimited'),
                'dataVolumeGb' => !empty($p['data_volume_gb']) ? (int)$p['data_volume_gb'] : null,
                'color' => (string)($p['color_hex'] ?? '#2563EB'),
            ], $packages),
            'paymentMethods' => $methods,
        ]);
    }

    /**
     * POST /public/hotspot/verify-login
     * Passwordless login verification by Mobile Number or Voucher Code.
     * Validates active status, starts First-Login timer if UNUSED, ensures user on MikroTik, and returns credentials for hidden auto-submit.
     */
    public static function publicVerifyLogin(): void {
        RateLimiter::enforce('public_hotspot_login', RateLimiter::getClientIp(), 25, 60);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $tenantId = (int)($data['tenantId'] ?? 0);
        $deviceId = (int)($data['deviceId'] ?? 0);
        $rawInput = trim((string)($data['code'] ?? ($data['username'] ?? '')));
        $rawMac = strtoupper(trim((string)($data['mac'] ?? '')));
        $mac = ($rawMac !== '' && filter_var($rawMac, FILTER_VALIDATE_MAC)) ? $rawMac : '';

        if ($tenantId <= 0 || $deviceId <= 0 || $rawInput === '') {
            Response::error('Please enter your Mobile Number or Voucher Code', 400);
        }
        RateLimiter::enforce('public_hotspot_target', $tenantId . ':' . strtolower($rawInput), 8, 60);

        $db = Database::getConnection();
        HotspotService::ensureSchema($db);
        $normPhone = HotspotService::normalizePhone($rawInput);

        // 1. Check hotspot_vouchers table
        $vStmt = $db->prepare("SELECT v.*, ap.profile_name, ap.mikrotik_profile_name, ap.download_speed_kbps, ap.upload_speed_kbps, COALESCE(ap.shared_users, 1) AS shared_users
            FROM hotspot_vouchers v
            LEFT JOIN access_profiles ap ON ap.access_profile_id = v.access_profile_id
            WHERE v.tenant_id = :tid AND (v.network_device_id = :did OR v.network_device_id IS NULL)
              AND (UPPER(v.voucher_code) = UPPER(:c1) OR (:ph != '' AND v.customer_phone = :ph2))
            ORDER BY v.created_at DESC LIMIT 1");
        $vStmt->execute([
            'tid' => $tenantId,
            'did' => $deviceId,
            'c1' => $rawInput,
            'ph' => $normPhone,
            'ph2' => $normPhone,
        ]);
        $voucher = $vStmt->fetch(PDO::FETCH_ASSOC);

        if ($voucher) {
            if ($voucher['status'] === 'DISABLED') {
                Response::error('This voucher or number is disabled. Please contact support.', 403);
            }
            if ($voucher['status'] === 'EXPIRED' || (!empty($voucher['expires_at']) && strtotime($voucher['expires_at']) <= time())) {
                $db->prepare("UPDATE hotspot_vouchers SET status = 'EXPIRED' WHERE id = :id")->execute(['id' => $voucher['id']]);
                Response::error('Your package has expired. Please choose a package below to reconnect.', 402);
            }
            if ((int)$voucher['data_limit_mb'] > 0 && ($voucher['download_bytes'] + $voucher['upload_bytes']) >= ((int)$voucher['data_limit_mb'] * 1048576)) {
                $db->prepare("UPDATE hotspot_vouchers SET status = 'EXPIRED' WHERE id = :id")->execute(['id' => $voucher['id']]);
                Response::error('Your data limit has been used up. Please purchase a new package below.', 402);
            }

            // Enforce single-person / single-device lock per voucher card (including when mac is omitted)
            $boundMacRaw = strtoupper(trim((string)($voucher['mac_address'] ?? '')));
            $boundMac = ($boundMacRaw !== '' && filter_var($boundMacRaw, FILTER_VALIDATE_MAC)) ? $boundMacRaw : '';
            if ($boundMac !== '' && ($mac === '' || !hash_equals($boundMac, $mac))) {
                Response::error('This voucher card is already locked to another device. Only one device per card is allowed.', 403);
            }

            $lockKey = 'hs_voucher_' . preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$voucher['id']);
            $lockStmt = $db->prepare("SELECT GET_LOCK(:lk, 5)");
            $lockStmt->execute(['lk' => $lockKey]);
            $gotLock = (int)$lockStmt->fetchColumn() === 1;
            if (!$gotLock) {
                Response::error('Voucher verification is busy. Please try again in a moment.', 503);
            }

            try {
                // Re-read voucher under advisory lock to prevent concurrent MAC binding / double activation race
                $reStmt = $db->prepare("SELECT * FROM hotspot_vouchers WHERE id = :id LIMIT 1");
                $reStmt->execute(['id' => $voucher['id']]);
                $freshV = $reStmt->fetch(PDO::FETCH_ASSOC);
                if ($freshV) {
                    $voucher = array_merge($voucher, $freshV);
                    $boundMacRaw = strtoupper(trim((string)($voucher['mac_address'] ?? '')));
                    $boundMac = ($boundMacRaw !== '' && filter_var($boundMacRaw, FILTER_VALIDATE_MAC)) ? $boundMacRaw : '';
                    if ($boundMac !== '' && ($mac === '' || !hash_equals($boundMac, $mac))) {
                        Response::error('This voucher card is already locked to another device. Only one device per card is allowed.', 403);
                    }
                }

                // Provision on MikroTik just-in-time on portal login (no unused cards stored on router)
                $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
                $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
                $router = $rStmt->fetch(PDO::FETCH_ASSOC);
                if (!$router) {
                    Response::error('Hotspot router is not configured. Please contact support.', 503);
                }
                $api = MikrotikSyncService::connect($router, 4);
                if (!$api) {
                    Response::error('Wi-Fi router is temporarily unreachable. Please try again in a moment.', 503);
                }

                $uname = (string)$voucher['voucher_code'];
                $pwd = (string)($voucher['pin'] ?: $uname);
                $effectiveExpires = $voucher['expires_at'];

                // Check live MikroTik active sessions to prevent a second device from hijacking an active voucher
                try {
                    $activeRows = $api->comm('/ip/hotspot/active/print', ['?user' => $uname]);
                    if (is_array($activeRows)) {
                        foreach ($activeRows as $actRow) {
                            $actMac = strtoupper(trim((string)($actRow['mac-address'] ?? '')));
                            if ($actMac !== '' && filter_var($actMac, FILTER_VALIDATE_MAC)) {
                                if ($boundMac === '') {
                                    $boundMac = $actMac;
                                    $db->prepare("UPDATE hotspot_vouchers SET mac_address = :mac WHERE id = :id")
                                       ->execute(['mac' => $boundMac, 'id' => $voucher['id']]);
                                }
                                if ($mac === '' || $mac !== $actMac) {
                                    $api->disconnect();
                                    Response::error('This voucher card is currently active on another device. Only one device per card is allowed.', 403);
                                }
                            }
                        }
                    }
                } catch (\Throwable $ignore) {}

                $effectiveMac = $boundMac !== '' ? $boundMac : $mac;

                // Transition UNUSED -> ACTIVE on first portal login attempt
                if ($voucher['status'] === 'UNUSED') {
                    $nowStr = date('Y-m-d H:i:s');
                    $effectiveExpires = HotspotService::parseValidityToExpiresAt((int)$voucher['validity_days'], (int)$voucher['validity_hours'], $nowStr);
                    $db->prepare("UPDATE hotspot_vouchers SET status = 'ACTIVE', first_login_at = :fl, expires_at = :exp, mac_address = COALESCE(:mac, mac_address) WHERE id = :id")
                       ->execute([
                           'fl' => $nowStr,
                           'exp' => $effectiveExpires,
                           'mac' => $effectiveMac !== '' ? $effectiveMac : null,
                           'id' => $voucher['id'],
                       ]);
                } elseif ($effectiveMac !== '' && empty($voucher['mac_address'])) {
                    $db->prepare("UPDATE hotspot_vouchers SET mac_address = :mac WHERE id = :id")
                       ->execute(['mac' => $effectiveMac, 'id' => $voucher['id']]);
                }

                try {
                    $voucherProfile = $voucher;
                    $voucherProfile['shared_users'] = 1; // Strict 1 concurrent session per voucher card
                    $profName = HotspotService::ensureHotspotProfileOnRouter($api, $voucherProfile);
                    HotspotService::upsertHotspotUserOnRouter(
                        $api,
                        $uname,
                        $pwd,
                        $profName,
                        HotspotService::formatLimitUptime((int)$voucher['validity_days'], (int)$voucher['validity_hours']),
                        HotspotService::formatLimitBytes((int)$voucher['data_limit_mb']),
                        false,
                        "MUGDHO-HS | {$voucher['batch_code']}",
                        $effectiveMac !== '' ? $effectiveMac : null
                    );
                } finally {
                    $api->disconnect();
                }
            } finally {
                try {
                    $db->prepare("SELECT RELEASE_LOCK(:lk)")->execute(['lk' => $lockKey]);
                } catch (\Throwable $ignore) {}
            }

            try {
                require_once __DIR__ . '/../lib/RedisClient.php';
                RedisClient::invalidateTenantScope($tenantId, ['dash']);
            } catch (\Throwable $ignore) {}

            Response::json([
                'success' => true,
                'username' => $uname,
                'password' => $pwd,
                'expiresAt' => $effectiveExpires,
            ]);
        }

        // 2. Check regular monthly Hotspot Customers (customers + customer_network_accounts)
        $cleanPhoneTail = strlen($normPhone) >= 10 ? substr($normPhone, -10) : '';
        $cStmt = $db->prepare("SELECT c.customer_id, c.status, c.billing_status, c.customer_category, cs.expires_at, na.username, na.password,
                ap.profile_name, ap.mikrotik_profile_name, ap.download_speed_kbps, ap.upload_speed_kbps, COALESCE(ap.shared_users, 1) AS shared_users
            FROM customers c
            JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            WHERE c.tenant_id = :tid AND c.status != 'cancelled' AND na.protocol = 'hotspot'
              AND (LOWER(na.username) = LOWER(:u1) OR (:phtail != '' AND RIGHT(REPLACE(REPLACE(REPLACE(c.phone,'+88',''),'-',''),' ',''), 10) = :phtail2))
            ORDER BY cs.customer_service_id DESC LIMIT 1");
        $cStmt->execute([
            'tid' => $tenantId,
            'u1' => $rawInput,
            'phtail' => $cleanPhoneTail,
            'phtail2' => $cleanPhoneTail,
        ]);
        $cust = $cStmt->fetch(PDO::FETCH_ASSOC);

        if ($cust) {
            $isFree = strtolower((string)($cust['customer_category'] ?? '')) === 'free';
            if (strtolower((string)$cust['status']) === 'suspended') {
                Response::error('Your Hotspot account is suspended. Please contact support.', 403);
            }
            if (!$isFree && (strcasecmp((string)($cust['billing_status'] ?? ''), 'Expired') === 0 || (!empty($cust['expires_at']) && strtotime($cust['expires_at']) < time()))) {
                Response::error('Your monthly Hotspot plan has expired. Please pay your bill or select a package below.', 402);
            }

            $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
            $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
            $router = $rStmt->fetch(PDO::FETCH_ASSOC);
            if ($router) {
                $api = MikrotikSyncService::connect($router, 4);
                if (!$api) {
                    Response::error('Wi-Fi router is temporarily unreachable. Please try again in a moment.', 503);
                }
                $uname = (string)$cust['username'];
                $pwd = (string)($cust['password'] ?: $uname);
                try {
                    $profName = HotspotService::ensureHotspotProfileOnRouter($api, $cust);
                    HotspotService::upsertHotspotUserOnRouter($api, $uname, $pwd, $profName, null, null, false, 'MUGDHO-HS Customer');
                } finally {
                    $api->disconnect();
                }
            }

            Response::json([
                'success' => true,
                'username' => (string)$cust['username'],
                'password' => (string)($cust['password'] ?: $cust['username']),
                'expiresAt' => $cust['expires_at'],
            ]);
        }

        Response::error('Mobile number or voucher code not found. Choose a package below to get instant Wi-Fi!', 404);
    }

    /**
     * GET /public/hotspot/usage?tenantId=...&deviceId=...&code=...
     * Public self-check endpoint showing customer's live package, remaining time, uptime & data consumption.
     */
    public static function publicUsageLookup(): void {
        RateLimiter::enforce('public_hotspot_usage', RateLimiter::getClientIp(), 30, 60);
        $tenantId = (int)($_GET['tenantId'] ?? 0);
        $deviceId = (int)($_GET['deviceId'] ?? 0);
        $rawInput = trim((string)($_GET['code'] ?? ''));
        if ($tenantId <= 0 || $deviceId <= 0 || $rawInput === '') {
            Response::error('Please enter your Mobile Number or Voucher Code', 400);
        }

        $db = Database::getConnection();
        HotspotService::ensureSchema($db);
        $normPhone = HotspotService::normalizePhone($rawInput);

        $vStmt = $db->prepare("SELECT v.*, ap.profile_name
            FROM hotspot_vouchers v
            LEFT JOIN access_profiles ap ON ap.access_profile_id = v.access_profile_id
            WHERE v.tenant_id = :tid AND (v.network_device_id = :did OR v.network_device_id IS NULL)
              AND (UPPER(v.voucher_code) = UPPER(:c1) OR (:ph != '' AND v.customer_phone = :ph2))
            ORDER BY v.created_at DESC LIMIT 1");
        $vStmt->execute([
            'tid' => $tenantId,
            'did' => $deviceId,
            'c1' => $rawInput,
            'ph' => $normPhone,
            'ph2' => $normPhone,
        ]);
        $v = $vStmt->fetch(PDO::FETCH_ASSOC);
        if (!$v) {
            Response::error('No voucher or account found for this number/code.', 404);
        }

        $uname = (string)$v['voucher_code'];
        $dlBytes = (int)($v['download_bytes'] ?? 0);
        $ulBytes = (int)($v['upload_bytes'] ?? 0);
        $uptimeSec = (int)($v['uptime_seconds'] ?? 0);
        $isOnline = false;

        // Pull real-time router counters if reachable
        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
        $rStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $router = $rStmt->fetch(PDO::FETCH_ASSOC);
        if ($router) {
            $api = MikrotikSyncService::connect($router, 3);
            if ($api) {
                try {
                    $uRows = $api->comm('/ip/hotspot/user/print', ['?name' => $uname]);
                    if (is_array($uRows) && !empty($uRows[0])) {
                        $dlBytes = max($dlBytes, (int)($uRows[0]['bytes-out'] ?? 0));
                        $ulBytes = max($ulBytes, (int)($uRows[0]['bytes-in'] ?? 0));
                        $uptimeSec = max($uptimeSec, MikrotikSyncService::parseUptime($uRows[0]['uptime'] ?? ''));
                    }
                    $aRows = $api->comm('/ip/hotspot/active/print', ['?user' => $uname]);
                    if (is_array($aRows) && !empty($aRows[0])) {
                        $isOnline = true;
                        $dlBytes = max($dlBytes, (int)($aRows[0]['bytes-out'] ?? 0));
                        $ulBytes = max($ulBytes, (int)($aRows[0]['bytes-in'] ?? 0));
                        $uptimeSec = max($uptimeSec, MikrotikSyncService::parseUptime($aRows[0]['uptime'] ?? ''));
                    }
                } finally {
                    $api->disconnect();
                }
            }
        }

        $status = (string)$v['status'];
        $expiresAt = $v['expires_at'] ?? null;
        $remainingSec = null;
        if ($expiresAt) {
            $diff = strtotime((string)$expiresAt) - time();
            $remainingSec = max(0, $diff);
            if ($diff <= 0 && $status === 'ACTIVE') {
                $status = 'EXPIRED';
            }
        }

        Response::json([
            'success' => true,
            'usage' => [
                'username' => $uname,
                'packageName' => (string)($v['profile_name'] ?: $v['mikrotik_profile'] ?: 'Hotspot'),
                'status' => $status,
                'isOnline' => $isOnline,
                'validityDays' => (int)($v['validity_days'] ?? 0),
                'validityHours' => (int)($v['validity_hours'] ?? 0),
                'expiresAt' => $expiresAt,
                'remainingSeconds' => $remainingSec,
                'uptimeSeconds' => $uptimeSec,
                'downloadBytes' => $dlBytes,
                'uploadBytes' => $ulBytes,
                'totalBytes' => $dlBytes + $ulBytes,
                'dataLimitMb' => (int)($v['data_limit_mb'] ?? 0),
            ],
        ]);
    }

    /**
     * POST /public/hotspot/initiate-purchase
     */
    public static function publicInitiatePurchase(): void {
        RateLimiter::enforce('public_hotspot_buy', RateLimiter::getClientIp(), 15, 60);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $tenantId = (int)($data['tenantId'] ?? 0);
        $deviceId = (int)($data['deviceId'] ?? 0);
        $packageId = (int)($data['packageId'] ?? 0);
        $phone = HotspotService::normalizePhone((string)($data['phone'] ?? ''));
        $rawMac = strtoupper(trim((string)($data['mac'] ?? '')));
        $mac = ($rawMac !== '' && filter_var($rawMac, FILTER_VALIDATE_MAC)) ? $rawMac : '';
        $gateway = strtolower(trim((string)($data['gateway'] ?? 'bkash')));
        if ($gateway === 'sslcommerz') $gateway = 'ssl';

        if ($tenantId <= 0 || $deviceId <= 0 || $packageId <= 0) {
            Response::error('Invalid router or package selection', 400);
        }
        if (strlen($phone) < 10) {
            Response::error('Please enter a valid 11-digit mobile number (e.g. 017XXXXXXXX)', 400);
        }

        $db = Database::getConnection();
        HotspotService::ensureSchema($db);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $ts = TenantBillingGuardService::syncTenantExpiryState($db, $tenantId);
        if (!empty($ts['isSuspended'])) {
            Response::error('Online hotspot purchase is temporarily unavailable.', 403);
        }

        $pStmt = $db->prepare("SELECT * FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid AND protocol = 'hotspot' AND status = 'enabled' LIMIT 1");
        $pStmt->execute(['pid' => $packageId, 'tid' => $tenantId]);
        $pkg = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$pkg || (float)$pkg['price'] <= 0) {
            Response::error('Selected hotspot package is unavailable', 404);
        }

        $amount = round((float)$pkg['price'], 2);
        $orderRef = 'HS' . strtoupper(bin2hex(random_bytes(6)));
        require_once __DIR__ . '/../lib/JWT.php';
        $orderToken = JWT::encode([
            'typ' => 'hs_ord',
            'tid' => $tenantId,
            'ref' => $orderRef,
        ], 7200);

        $db->prepare("INSERT INTO hotspot_portal_orders
            (tenant_id, network_device_id, access_profile_id, order_ref, customer_phone, mac_address, amount, payment_method, status)
            VALUES (:tid, :did, :pid, :ref, :ph, :mac, :amt, :gw, 'pending')")
           ->execute([
               'tid' => $tenantId,
               'did' => $deviceId,
               'pid' => $packageId,
               'ref' => $orderRef,
               'ph' => $phone,
               'mac' => $mac !== '' ? $mac : null,
               'amt' => $amount,
               'gw' => $gateway,
           ]);

        if ($gateway === 'mfs_manual') {
            $mfsStmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings
                WHERE tenant_id = :tid AND setting_key IN ('bkash_merchant_number','nagad_merchant_number','personal_bkash','personal_nagad')");
            $mfsStmt->execute(['tid' => $tenantId]);
            $mfsSet = $mfsStmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
            $sendNumber = trim((string)($mfsSet['bkash_merchant_number'] ?? $mfsSet['personal_bkash'] ?? $mfsSet['nagad_merchant_number'] ?? $mfsSet['personal_nagad'] ?? ''));

            Response::json([
                'success' => true,
                'mode' => 'mfs_manual',
                'orderRef' => $orderRef,
                'orderToken' => $orderToken,
                'amount' => $amount,
                'sendMoneyNumber' => $sendNumber,
                'phone' => $phone,
                'packageName' => $pkg['profile_name'],
            ]);
        }

        $rawGateway = $gateway;
        $rIpStmt = $db->prepare("SELECT management_ip FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
        $rIpStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $routerIp = (string)($rIpStmt->fetchColumn() ?: '');

        $portalBaseUrl = HotspotService::buildPortalUrl($tenantId, $deviceId, $routerIp ?: null);
        $frontendOrigin = preg_replace('#/hotspot-portal/.*$#', '', $portalBaseUrl);

        $linkLogin = trim((string)($data['linkLogin'] ?? ''));
        $linkOrig = trim((string)($data['linkOrig'] ?? ''));
        $cbQuery = http_build_query(array_filter([
            'tenant_id' => $tenantId,
            'device_id' => $deviceId,
            'order_ref' => $orderRef,
            'mac' => $mac,
            'link_login' => $linkLogin,
            'link_orig' => $linkOrig,
        ], fn($v) => $v !== '' && $v !== null));

        $callbackUrl = $frontendOrigin . '/api/v1/public/hotspot/callback?' . $cbQuery;
        $res = PaymentGatewayService::initiatePayment(
            $db,
            $tenantId,
            $rawGateway,
            $amount,
            null,
            null,
            $callbackUrl,
            [
                'flow' => 'hotspot_purchase',
                'order_ref' => $orderRef,
                'network_device_id' => $deviceId,
                'access_profile_id' => $packageId,
                'customer_phone' => $phone,
            ]
        );

        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Payment gateway initialization failed', 400);
        }

        Response::json([
            'success' => true,
            'mode' => 'gateway',
            'orderRef' => $orderRef,
            'payment_url' => $res['payment_url'] ?? '',
            'transaction_ref' => $res['transaction_ref'] ?? $orderRef,
        ]);
    }

    /**
     * GET /public/hotspot/order-status?tenantId=...&orderRef=...&orderToken=...
     */
    public static function publicOrderStatus(): void {
        RateLimiter::enforce('public_hotspot_order_status', RateLimiter::getClientIp(), 25, 60);
        $tenantId = (int)($_GET['tenantId'] ?? 0);
        $orderRef = trim((string)($_GET['orderRef'] ?? ''));
        $orderToken = trim((string)($_GET['orderToken'] ?? ''));
        if ($tenantId <= 0 || $orderRef === '' || $orderToken === '') {
            Response::error('Invalid order query', 400);
        }

        require_once __DIR__ . '/../lib/JWT.php';
        $tokPayload = JWT::decode($orderToken);
        if (
            !$tokPayload ||
            ($tokPayload['typ'] ?? '') !== 'hs_ord' ||
            (int)($tokPayload['tid'] ?? 0) !== $tenantId ||
            !hash_equals((string)($tokPayload['ref'] ?? ''), $orderRef)
        ) {
            Response::error('Unauthorized order status request', 403);
        }

        $db = Database::getConnection();
        HotspotService::ensureSchema($db);
        $st = $db->prepare("SELECT status, voucher_code, expires_at, amount FROM hotspot_portal_orders WHERE tenant_id = :tid AND order_ref = :ref LIMIT 1");
        $st->execute(['tid' => $tenantId, 'ref' => $orderRef]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            Response::error('Order not found', 404);
        }

        Response::json([
            'success' => true,
            'status' => (string)$row['status'],
            'voucherCode' => $row['voucher_code'],
            'password' => $row['voucher_code'],
            'expiresAt' => $row['expires_at'],
            'amount' => (float)$row['amount'],
        ]);
    }

    /**
     * GET /public/hotspot/callback (and POST /public/hotspot/confirm-purchase)
     */
    public static function publicPaymentCallback(): void {
        $tenantId = (int)($_REQUEST['tenant_id'] ?? $_REQUEST['tenantId'] ?? 0);
        $deviceId = (int)($_REQUEST['device_id'] ?? $_REQUEST['deviceId'] ?? 0);
        $orderRef = trim((string)($_REQUEST['order_ref'] ?? $_REQUEST['orderRef'] ?? ''));
        $paymentId = trim((string)($_REQUEST['paymentID'] ?? $_REQUEST['payment_id'] ?? $_REQUEST['tran_id'] ?? ''));
        $statusParam = strtolower(trim((string)($_REQUEST['status'] ?? '')));

        $macParam = trim((string)($_REQUEST['mac'] ?? ''));
        $linkLoginParam = trim((string)($_REQUEST['link_login'] ?? ''));
        $linkOrigParam = trim((string)($_REQUEST['link_orig'] ?? ''));

        $db = Database::getConnection();
        HotspotService::ensureSchema($db);

        $rIpStmt = $db->prepare("SELECT management_ip FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
        $rIpStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
        $routerIp = (string)($rIpStmt->fetchColumn() ?: '');

        $portalUrl = HotspotService::buildPortalUrl($tenantId, $deviceId, $routerIp ?: null);
        $extraCtx = '';
        if ($macParam !== '') $extraCtx .= '&mac=' . urlencode($macParam);
        if ($linkLoginParam !== '') $extraCtx .= '&link_login=' . urlencode($linkLoginParam);
        if ($linkOrigParam !== '') $extraCtx .= '&link_orig=' . urlencode($linkOrigParam);

        if ($statusParam === 'cancel' || $statusParam === 'failure' || $statusParam === 'failed') {
            header("Location: {$portalUrl}?payment_status=failed&order_ref=" . urlencode($orderRef) . $extraCtx);
            exit;
        }

        // If already fulfilled (e.g. by Sandbox Simulator confirmation), redirect directly with active voucher code
        if ($orderRef !== '' && $tenantId > 0) {
            $stOrd = $db->prepare("SELECT status, voucher_code FROM hotspot_portal_orders WHERE tenant_id = :tid AND order_ref = :ref LIMIT 1");
            $stOrd->execute(['tid' => $tenantId, 'ref' => $orderRef]);
            $ordRow = $stOrd->fetch(PDO::FETCH_ASSOC);
            if ($ordRow && ($ordRow['status'] ?? '') === 'paid' && !empty($ordRow['voucher_code'])) {
                $vCode = (string)$ordRow['voucher_code'];
                if ($_SERVER['REQUEST_METHOD'] === 'POST') {
                    Response::json(['success' => true, 'voucherCode' => $vCode, 'orderRef' => $orderRef]);
                }
                header("Location: {$portalUrl}?payment_status=success&order_ref=" . urlencode($orderRef) . "&auto_code=" . urlencode($vCode) . $extraCtx);
                exit;
            }
        }

        $stPi = $db->prepare("SELECT * FROM payment_intents WHERE (gateway_payment_id = :gpid OR transaction_ref = :tref) ORDER BY id DESC LIMIT 1");
        $stPi->execute(['gpid' => $paymentId, 'tref' => $paymentId ?: $orderRef]);
        $intent = $stPi->fetch(PDO::FETCH_ASSOC);

        if ($intent) {
            $tid = (int)$intent['tenant_id'];
            $meta = json_decode((string)($intent['metadata'] ?? '{}'), true) ?: [];
            $gw = (string)$intent['gateway'];
            $amt = (float)$intent['amount'];
            $verifyRes = PaymentGatewayController::verifyGatewayTransaction($db, $tid, $gw, $paymentId ?: (string)$intent['transaction_ref'], $amt, array_merge($_REQUEST, ['_force_global' => !empty($meta['used_global_gateway'])]));
            if (!empty($verifyRes['success'])) {
                $settle = PaymentGatewayService::processPaymentSuccess(
                    $db,
                    $tid,
                    $gw,
                    $paymentId ?: (string)$intent['gateway_payment_id'],
                    (string)($verifyRes['trxID'] ?? $orderRef),
                    (float)($verifyRes['amount'] ?? $amt),
                    null,
                    null,
                    $verifyRes['data'] ?? $_REQUEST
                );
                $vCode = $settle['voucher_code'] ?? '';
                if ($_SERVER['REQUEST_METHOD'] === 'POST') {
                    Response::json(['success' => true, 'voucherCode' => $vCode, 'orderRef' => $orderRef]);
                }
                header("Location: {$portalUrl}?payment_status=success&order_ref=" . urlencode($orderRef) . "&auto_code=" . urlencode($vCode) . $extraCtx);
                exit;
            }
        }

        if ($_SERVER['REQUEST_METHOD'] === 'POST') {
            Response::error('Payment could not be verified yet', 402);
        }
        header("Location: {$portalUrl}?payment_status=failed&order_ref=" . urlencode($orderRef) . $extraCtx);
        exit;
    }
}
