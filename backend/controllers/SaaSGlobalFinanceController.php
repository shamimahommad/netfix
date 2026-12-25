<?php
/**
 * Mugdho ISP SaaS - Global Gateway, Platform SMS, Settlements, SMTP & Finance Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
require_once __DIR__ . '/../lib/CryptoService.php';
require_once __DIR__ . '/../lib/PaymentGatewayService.php';
require_once __DIR__ . '/../lib/SmsService.php';
require_once __DIR__ . '/../lib/EmailService.php';
require_once __DIR__ . '/PaymentGatewayController.php';

class SaaSGlobalFinanceController {

    private static function requireSaasAdmin(array|string $perms = 'saas_manage_finance'): array {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        [$user, $db] = SaasPermissionService::requireAny($perms);
        SaaSSchemaHelper::ensureTables($db);
        return $user;
    }

    private static function requireTenantAdmin(): array {
        $user = AuthMiddleware::requireAuth();
        $tenantId = (int)AuthMiddleware::getTenantId();
        if ($tenantId <= 0) {
            Response::error('No ISP company context selected', 400);
            exit;
        }
        $role = strtolower(trim((string)($user['role'] ?? '')));
        $userType = strtolower(trim((string)($user['user_type'] ?? '')));
        if ($userType !== 'saas' && !in_array($role, ['admin', 'isp_admin', 'tenant_admin', 'manager', 'saas_admin', 'super_admin'], true)) {
            Response::error('Access denied: ISP Administrator privileges required', 403);
            exit;
        }
        SaaSSchemaHelper::ensureTables(Database::getConnection());
        return ['user' => $user, 'tenantId' => $tenantId];
    }

    private static function saveTenantSetting(PDO $db, int $tenantId, string $key, string $val): void {
        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, :k, :v, NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");
        $stmt->execute(['tid' => $tenantId, 'k' => $key, 'v' => $val]);
    }

    private static function getPlatformFeeConfig(PDO $db): array {
        $keys = [
            'global_gw_charge_bkash',
            'global_gw_charge_ssl',
            'global_gw_charge_surjopay',
            'global_platform_fee_pct',
            'global_payout_min_amount',
            'global_payout_cycle',
        ];
        $ph = implode(',', array_fill(0, count($keys), '?'));
        $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key IN ({$ph})");
        $stmt->execute($keys);
        $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        return [
            'bkashChargePct' => isset($rows['global_gw_charge_bkash']) ? (float)$rows['global_gw_charge_bkash'] : 1.50,
            'sslChargePct' => isset($rows['global_gw_charge_ssl']) ? (float)$rows['global_gw_charge_ssl'] : 2.50,
            'surjopayChargePct' => isset($rows['global_gw_charge_surjopay']) ? (float)$rows['global_gw_charge_surjopay'] : 2.00,
            'platformFeePct' => isset($rows['global_platform_fee_pct']) ? (float)$rows['global_platform_fee_pct'] : 0.50,
            'minPayoutAmount' => isset($rows['global_payout_min_amount']) ? (float)$rows['global_payout_min_amount'] : 500.00,
            'payoutCycle' => (string)($rows['global_payout_cycle'] ?? 'monthly'),
        ];
    }

    // =========================================================================
    // 1. SAAS GLOBAL GATEWAY OVERVIEW, PLATFORM CREDENTIALS & PAYOUTS
    // =========================================================================

    public static function getGlobalGatewayOverview(): void {
        self::requireSaasAdmin(['saas_view_finance', 'saas_manage_finance']);
        $db = Database::getConnection();
        $month = trim((string)($_GET['month'] ?? ''));

        // Platform own gateways (tenant_id = 0)
        $stmtPg = $db->query("SELECT * FROM payment_gateway_settings WHERE tenant_id = 0");
        $pgRows = $stmtPg->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $pgByCode = [];
        foreach ($pgRows as $r) {
            $pgByCode[$r['gateway']] = $r;
        }

        $gateways = [];
        foreach (['bkash', 'ssl', 'surjopay'] as $code) {
            $r = $pgByCode[$code] ?? null;
            $creds = [];
            if ($code === 'bkash') {
                $creds = [
                    'appKey' => $r['app_key'] ?? '',
                    'appSecret' => !empty($r['app_secret']) ? '********' : '',
                    'username' => $r['username'] ?? '',
                    'password' => !empty($r['password']) ? '********' : '',
                    'apiContextRoot' => $r['api_context_root'] ?? '',
                    'sandbox' => $r ? (bool)$r['is_sandbox'] : true,
                ];
            } elseif ($code === 'ssl') {
                $creds = [
                    'store_id' => $r['app_key'] ?? '',
                    'store_passwd' => !empty($r['app_secret']) ? '********' : '',
                    'sandbox' => $r ? (bool)$r['is_sandbox'] : true,
                ];
            } else {
                $creds = [
                    'prefix' => $r['app_key'] ?? 'NOK',
                    'username' => $r['username'] ?? '',
                    'password' => !empty($r['password']) ? '********' : '',
                    'sandbox' => $r ? (bool)$r['is_sandbox'] : true,
                ];
            }

            $gateways[] = [
                'gateway' => $code,
                'isEnabled' => $r ? (bool)$r['is_active'] : false,
                'credentials' => $creds,
                'updatedAt' => $r['updated_at'] ?? null,
            ];
        }

        $feeConfig = self::getPlatformFeeConfig($db);

        // Tenant-by-tenant Global Gateway accounting
        $monthFilterSql = $month !== '' ? " AND l.billing_month = :m1" : "";
        $stmtSummary = $db->prepare("SELECT
                t.tenant_id,
                t.tenant_code,
                t.tenant_name,
                t.business_phone,
                t.business_email,
                t.status as tenant_status,
                t.gateway_mode,
                t.global_gateway_fee_pct,
                COALESCE(SUM(l.gross_amount), 0) as gross_collected,
                COALESCE(SUM(l.gateway_fee_amount), 0) as gateway_fees,
                COALESCE(SUM(l.platform_fee_amount), 0) as platform_fees,
                COALESCE(SUM(l.net_isp_amount), 0) as net_payable,
                COALESCE(SUM(CASE WHEN l.settlement_status IN ('settled','adjusted') THEN l.net_isp_amount ELSE 0 END), 0) as settled_amount,
                COALESCE(SUM(CASE WHEN l.settlement_status = 'pending' THEN l.net_isp_amount ELSE 0 END), 0) as pending_balance,
                COUNT(l.id) as txn_count
            FROM tenants t
            LEFT JOIN global_gateway_ledger l ON l.tenant_id = t.tenant_id {$monthFilterSql}
            GROUP BY t.tenant_id
            ORDER BY pending_balance DESC, gross_collected DESC, t.tenant_id ASC");
        $stmtSummary->execute($month !== '' ? ['m1' => $month] : []);
        $ispRows = $stmtSummary->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $totals = [
            'grossCollected' => 0.0,
            'gatewayFees' => 0.0,
            'platformFees' => 0.0,
            'netPayable' => 0.0,
            'settledAmount' => 0.0,
            'pendingBalance' => 0.0,
            'globalTenantsCount' => 0,
            'totalTxns' => 0,
        ];

        $ispBreakdown = [];
        foreach ($ispRows as $r) {
            $gross = (float)$r['gross_collected'];
            $gwFee = (float)$r['gateway_fees'];
            $pfFee = (float)$r['platform_fees'];
            $net = (float)$r['net_payable'];
            $settled = (float)$r['settled_amount'];
            $pending = (float)$r['pending_balance'];
            $cnt = (int)$r['txn_count'];

            if (($r['gateway_mode'] ?? 'own') === 'global') {
                $totals['globalTenantsCount']++;
            }
            $totals['grossCollected'] += $gross;
            $totals['gatewayFees'] += $gwFee;
            $totals['platformFees'] += $pfFee;
            $totals['netPayable'] += $net;
            $totals['settledAmount'] += $settled;
            $totals['pendingBalance'] += $pending;
            $totals['totalTxns'] += $cnt;

            $ispBreakdown[] = [
                'tenantId' => (string)$r['tenant_id'],
                'tenantCode' => (string)$r['tenant_code'],
                'tenantName' => (string)$r['tenant_name'],
                'businessPhone' => $r['business_phone'] ?? '',
                'gatewayMode' => $r['gateway_mode'] ?? 'own',
                'customPlatformFeePct' => $r['global_gateway_fee_pct'] !== null ? (float)$r['global_gateway_fee_pct'] : null,
                'grossCollected' => round($gross, 2),
                'gatewayFees' => round($gwFee, 2),
                'platformFees' => round($pfFee, 2),
                'netPayable' => round($net, 2),
                'settledAmount' => round($settled, 2),
                'pendingBalance' => round($pending, 2),
                'txnCount' => $cnt,
            ];
        }

        // Monthly aggregate trend
        $monthlyRows = $db->query("SELECT billing_month,
                COUNT(*) as txn_count,
                COALESCE(SUM(gross_amount), 0) as gross_collected,
                COALESCE(SUM(gateway_fee_amount), 0) as gateway_fees,
                COALESCE(SUM(platform_fee_amount), 0) as platform_fees,
                COALESCE(SUM(net_isp_amount), 0) as net_payable,
                COALESCE(SUM(CASE WHEN settlement_status IN ('settled','adjusted') THEN net_isp_amount ELSE 0 END), 0) as settled_amount,
                COALESCE(SUM(CASE WHEN settlement_status = 'pending' THEN net_isp_amount ELSE 0 END), 0) as pending_balance
            FROM global_gateway_ledger
            GROUP BY billing_month
            ORDER BY billing_month DESC
            LIMIT 12")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        // Recent ledger entries
        $ledgerSql = "SELECT l.*, t.tenant_name, t.tenant_code, c.full_name as customer_name, c.customer_code
            FROM global_gateway_ledger l
            LEFT JOIN tenants t ON t.tenant_id = l.tenant_id
            LEFT JOIN customers c ON c.customer_id = l.customer_id
            WHERE 1=1";
        $ledgerParams = [];
        if ($month !== '') {
            $ledgerSql .= " AND l.billing_month = :m";
            $ledgerParams['m'] = $month;
        }
        $ledgerSql .= " ORDER BY l.id DESC LIMIT 100";
        $stmtLedger = $db->prepare($ledgerSql);
        $stmtLedger->execute($ledgerParams);
        $ledgerEntries = array_map(fn($x) => [
            'id' => (string)$x['id'],
            'tenantId' => (string)$x['tenant_id'],
            'tenantName' => $x['tenant_name'] ?? 'ISP',
            'tenantCode' => $x['tenant_code'] ?? '',
            'customerName' => $x['customer_name'] ?? 'Subscriber / Reseller',
            'customerCode' => $x['customer_code'] ?? '',
            'gateway' => $x['gateway'],
            'gatewayTrxId' => $x['gateway_trx_id'],
            'grossAmount' => (float)$x['gross_amount'],
            'gatewayFeePct' => (float)$x['gateway_fee_pct'],
            'gatewayFeeAmount' => (float)$x['gateway_fee_amount'],
            'platformFeePct' => (float)$x['platform_fee_pct'],
            'platformFeeAmount' => (float)$x['platform_fee_amount'],
            'netIspAmount' => (float)$x['net_isp_amount'],
            'settlementStatus' => $x['settlement_status'],
            'payoutId' => $x['payout_id'] ? (string)$x['payout_id'] : null,
            'billingMonth' => $x['billing_month'],
            'createdAt' => $x['created_at'],
        ], $stmtLedger->fetchAll(PDO::FETCH_ASSOC) ?: []);

        // Payout history
        $payoutRows = $db->query("SELECT p.*, t.tenant_name, t.tenant_code
            FROM global_gateway_payouts p
            LEFT JOIN tenants t ON t.tenant_id = p.tenant_id
            ORDER BY p.id DESC LIMIT 100")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $payouts = array_map(fn($p) => [
            'id' => (string)$p['id'],
            'payoutRef' => $p['payout_ref'],
            'tenantId' => (string)$p['tenant_id'],
            'tenantName' => $p['tenant_name'] ?? '',
            'tenantCode' => $p['tenant_code'] ?? '',
            'amount' => (float)$p['amount'],
            'payoutMethod' => $p['payout_method'],
            'accountNumber' => $p['account_number'] ?? '',
            'transactionRef' => $p['transaction_ref'] ?? '',
            'status' => $p['status'],
            'periodMonth' => $p['period_month'] ?? '',
            'notes' => $p['notes'] ?? '',
            'requestedAt' => $p['requested_at'],
            'paidAt' => $p['paid_at'],
            'createdAt' => $p['created_at'],
        ], $payoutRows);

        Response::json([
            'success' => true,
            'gateways' => $gateways,
            'feeConfig' => $feeConfig,
            'totals' => array_map(fn($v) => is_float($v) ? round($v, 2) : $v, $totals),
            'ispBreakdown' => $ispBreakdown,
            'monthlySummary' => array_map(fn($m) => [
                'billingMonth' => $m['billing_month'],
                'txnCount' => (int)$m['txn_count'],
                'grossCollected' => round((float)$m['gross_collected'], 2),
                'gatewayFees' => round((float)$m['gateway_fees'], 2),
                'platformFees' => round((float)$m['platform_fees'], 2),
                'netPayable' => round((float)$m['net_payable'], 2),
                'settledAmount' => round((float)$m['settled_amount'], 2),
                'pendingBalance' => round((float)$m['pending_balance'], 2),
            ], $monthlyRows),
            'ledger' => $ledgerEntries,
            'payouts' => $payouts,
        ]);
    }

    public static function savePlatformGateways(): void {
        self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $gateways = $data['gateways'] ?? [];
        $db = Database::getConnection();

        foreach ($gateways as $gw) {
            $name = strtolower(trim((string)($gw['gateway'] ?? '')));
            if ($name === 'sslcommerz') {
                $name = 'ssl';
            }
            if (!in_array($name, ['bkash', 'ssl', 'surjopay'], true)) {
                continue;
            }
            $enabled = !empty($gw['isEnabled']) ? 1 : 0;
            $creds = $gw['credentials'] ?? [];
            $isSandbox = isset($creds['sandbox']) ? ($creds['sandbox'] ? 1 : 0) : 1;
            $apiContextRoot = trim((string)($creds['apiContextRoot'] ?? ($creds['api_context_root'] ?? ''))) ?: null;

            $appKey = '';
            $appSecret = '';
            $username = '';
            $password = '';
            if ($name === 'bkash') {
                $appKey = (string)($creds['appKey'] ?? '');
                $appSecret = (string)($creds['appSecret'] ?? '');
                $username = (string)($creds['username'] ?? '');
                $password = (string)($creds['password'] ?? '');
            } elseif ($name === 'ssl') {
                $appKey = (string)($creds['store_id'] ?? ($creds['storeId'] ?? ''));
                $appSecret = (string)($creds['store_passwd'] ?? ($creds['storePassword'] ?? ''));
            } else {
                $appKey = (string)($creds['prefix'] ?? 'NOK');
                $username = (string)($creds['username'] ?? '');
                $password = (string)($creds['password'] ?? '');
            }

            $stmt = $db->prepare("SELECT id, app_secret, password FROM payment_gateway_settings WHERE tenant_id = 0 AND gateway = :gw LIMIT 1");
            $stmt->execute(['gw' => $name]);
            $exists = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($exists) {
                $finalSecret = ($appSecret === '' || $appSecret === '********') ? ($exists['app_secret'] ?? '') : CryptoService::encrypt($appSecret);
                $finalPass = ($password === '' || $password === '********') ? ($exists['password'] ?? '') : CryptoService::encrypt($password);
                $db->prepare("UPDATE payment_gateway_settings 
                    SET is_active = :act, app_key = :ak, app_secret = :as, username = :un, password = :pw, api_context_root = :acr, is_sandbox = :sb, updated_at = NOW()
                    WHERE id = :id")
                   ->execute([
                       'act' => $enabled,
                       'ak' => $appKey,
                       'as' => $finalSecret,
                       'un' => $username,
                       'pw' => $finalPass,
                       'acr' => $apiContextRoot,
                       'sb' => $isSandbox,
                       'id' => $exists['id'],
                   ]);
            } else {
                $db->prepare("INSERT INTO payment_gateway_settings 
                    (tenant_id, gateway, app_key, app_secret, username, password, api_context_root, is_sandbox, is_active)
                    VALUES (0, :gw, :ak, :as, :un, :pw, :acr, :sb, :act)")
                   ->execute([
                       'gw' => $name,
                       'ak' => $appKey,
                       'as' => ($appSecret === '********' ? '' : (CryptoService::encrypt($appSecret) ?? '')),
                       'un' => $username,
                       'pw' => ($password === '********' ? '' : (CryptoService::encrypt($password) ?? '')),
                       'acr' => $apiContextRoot,
                       'sb' => $isSandbox,
                       'act' => $enabled,
                   ]);
            }
        }

        if (!empty($data['feeConfig']) && is_array($data['feeConfig'])) {
            $fc = $data['feeConfig'];
            if (isset($fc['bkashChargePct'])) self::saveTenantSetting($db, 0, 'global_gw_charge_bkash', (string)(float)$fc['bkashChargePct']);
            if (isset($fc['sslChargePct'])) self::saveTenantSetting($db, 0, 'global_gw_charge_ssl', (string)(float)$fc['sslChargePct']);
            if (isset($fc['surjopayChargePct'])) self::saveTenantSetting($db, 0, 'global_gw_charge_surjopay', (string)(float)$fc['surjopayChargePct']);
            if (isset($fc['platformFeePct'])) self::saveTenantSetting($db, 0, 'global_platform_fee_pct', (string)(float)$fc['platformFeePct']);
            if (isset($fc['minPayoutAmount'])) self::saveTenantSetting($db, 0, 'global_payout_min_amount', (string)(float)$fc['minPayoutAmount']);
            if (isset($fc['payoutCycle'])) self::saveTenantSetting($db, 0, 'global_payout_cycle', trim((string)$fc['payoutCycle']) ?: 'monthly');
        }

        Response::json(['success' => true, 'message' => 'Platform payment gateways & fee settings saved']);
    }

    public static function testPlatformGateway(): void {
        $user = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $gateway = strtolower(trim((string)($data['gateway'] ?? 'bkash')));
        if ($gateway === 'sslcommerz') $gateway = 'ssl';
        $amount = max(10.0, (float)($data['amount'] ?? 10.0));

        $db = Database::getConnection();
        $callbackUrl = PaymentGatewayController::getFrontendBaseUrl() . '/saas/global-gateway';
        $res = PaymentGatewayService::initiatePayment(
            $db,
            0,
            $gateway,
            $amount,
            null,
            null,
            $callbackUrl,
            ['flow' => 'saas_admin_test', 'force_global_gateway' => 1, 'user_id' => $user['user_id'] ?? null]
        );

        if (!$res['success']) {
            Response::error($res['message'] ?? 'Platform gateway test failed', 400);
            return;
        }
        Response::json([
            'success' => true,
            'payment_url' => $res['payment_url'] ?? '',
            'transaction_ref' => $res['transaction_ref'] ?? '',
        ]);
    }

    public static function updateTenantGatewaySmsMode(string $tenantId): void {
        self::requireSaasAdmin();
        $tid = (int)$tenantId;
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $updates = [];
        $params = ['tid' => $tid];

        if (isset($data['gatewayMode'])) {
            $gm = $data['gatewayMode'] === 'global' ? 'global' : 'own';
            $updates[] = "gateway_mode = :gm";
            $params['gm'] = $gm;
        }
        if (array_key_exists('customPlatformFeePct', $data)) {
            $updates[] = "global_gateway_fee_pct = :gf";
            $params['gf'] = ($data['customPlatformFeePct'] === null || $data['customPlatformFeePct'] === '')
                ? null
                : (float)$data['customPlatformFeePct'];
        }
        if (isset($data['smsMode'])) {
            $sm = $data['smsMode'] === 'global' ? 'global' : 'own';
            $updates[] = "sms_mode = :sm";
            $params['sm'] = $sm;
        }
        if (array_key_exists('smsRatePerSms', $data)) {
            $updates[] = "sms_rate_per_sms = :sr";
            $params['sr'] = ($data['smsRatePerSms'] === null || $data['smsRatePerSms'] === '')
                ? null
                : (float)$data['smsRatePerSms'];
        }

        if (empty($updates)) {
            Response::error('No valid fields provided', 400);
            return;
        }

        $sql = "UPDATE tenants SET " . implode(', ', $updates) . ", updated_at = NOW() WHERE tenant_id = :tid";
        $db->prepare($sql)->execute($params);
        Response::json(['success' => true, 'message' => 'ISP gateway & SMS preferences updated']);
    }

    /**
     * Settle pending global_gateway_ledger entries atomically up to payout amount.
     * Supports partial row splitting so no pending balance can ever remain unsettled after payout.
     */
    private static function settlePendingLedgerForPayout(PDO $db, int $tenantId, float $amount, int $payoutId, string $status = 'settled'): float {
        $stmt = $db->prepare("SELECT * FROM global_gateway_ledger
            WHERE tenant_id = :tid AND settlement_status = 'pending'
            ORDER BY id ASC FOR UPDATE");
        $stmt->execute(['tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $remaining = round($amount, 2);
        $settledTotal = 0.0;
        $updFull = $db->prepare("UPDATE global_gateway_ledger SET settlement_status = :st, payout_id = :pid, updated_at = NOW() WHERE id = :id");
        $updRemainder = $db->prepare("UPDATE global_gateway_ledger
            SET gross_amount = :gross, gateway_fee_amount = :gw_amt, platform_fee_amount = :pf_amt, net_isp_amount = :net, updated_at = NOW()
            WHERE id = :id");
        $insSlice = $db->prepare("INSERT INTO global_gateway_ledger
            (tenant_id, payment_intent_id, transaction_id, customer_id, invoice_id, gateway, gateway_trx_id, gross_amount, gateway_fee_pct, gateway_fee_amount, platform_fee_pct, platform_fee_amount, net_isp_amount, settlement_status, payout_id, billing_month, notes)
            VALUES
            (:tid, NULL, :tx, :cid, :inv, :gw, :trx, :gross, :gw_pct, :gw_amt, :pf_pct, :pf_amt, :net, :st, :pid, :month, :notes)");

        foreach ($rows as $row) {
            if ($remaining <= 0.009) {
                break;
            }
            $rowNet = round((float)$row['net_isp_amount'], 2);
            if ($rowNet <= 0.0) {
                continue;
            }

            if ($rowNet <= $remaining + 0.01) {
                $updFull->execute(['st' => $status, 'pid' => $payoutId, 'id' => $row['id']]);
                $remaining = round($remaining - $rowNet, 2);
                $settledTotal = round($settledTotal + $rowNet, 2);
            } else {
                // Split row proportionally: settle $remaining slice linked to $payoutId, leave remainder pending
                $sliceNet = round($remaining, 2);
                $remNet = round($rowNet - $sliceNet, 2);
                $ratio = $rowNet > 0 ? ($sliceNet / $rowNet) : 0.0;

                $rowGross = round((float)$row['gross_amount'], 2);
                $rowGwAmt = round((float)$row['gateway_fee_amount'], 2);
                $rowPfAmt = round((float)$row['platform_fee_amount'], 2);

                $sliceGross = round($rowGross * $ratio, 2);
                $sliceGwAmt = round($rowGwAmt * $ratio, 2);
                $slicePfAmt = round($rowPfAmt * $ratio, 2);

                $updRemainder->execute([
                    'gross' => max(0.0, round($rowGross - $sliceGross, 2)),
                    'gw_amt' => max(0.0, round($rowGwAmt - $sliceGwAmt, 2)),
                    'pf_amt' => max(0.0, round($rowPfAmt - $slicePfAmt, 2)),
                    'net' => $remNet,
                    'id' => $row['id'],
                ]);

                $insSlice->execute([
                    'tid' => (int)$row['tenant_id'],
                    'tx' => $row['transaction_id'] ?: null,
                    'cid' => $row['customer_id'] ?: null,
                    'inv' => $row['invoice_id'] ?: null,
                    'gw' => (string)$row['gateway'],
                    'trx' => (string)$row['gateway_trx_id'] . '#S' . $payoutId . '-' . $row['id'],
                    'gross' => $sliceGross,
                    'gw_pct' => (float)$row['gateway_fee_pct'],
                    'gw_amt' => $sliceGwAmt,
                    'pf_pct' => (float)$row['platform_fee_pct'],
                    'pf_amt' => $slicePfAmt,
                    'net' => $sliceNet,
                    'st' => $status,
                    'pid' => $payoutId,
                    'month' => (string)$row['billing_month'],
                    'notes' => trim(((string)($row['notes'] ?? '')) . " [Partial split for payout #{$payoutId}]"),
                ]);

                $settledTotal = round($settledTotal + $sliceNet, 2);
                $remaining = 0.0;
            }
        }
        return round($settledTotal, 2);
    }

    private static function getAvailablePendingBalance(PDO $db, int $tenantId, int $excludePayoutId = 0): float {
        $stmtPend = $db->prepare("SELECT COALESCE(SUM(net_isp_amount), 0) FROM global_gateway_ledger WHERE tenant_id = :tid AND settlement_status = 'pending' FOR UPDATE");
        $stmtPend->execute(['tid' => $tenantId]);
        $pending = (float)$stmtPend->fetchColumn();

        $stmtReq = $db->prepare("SELECT COALESCE(SUM(amount), 0) FROM global_gateway_payouts WHERE tenant_id = :tid AND status IN ('requested', 'approved') AND id != :ex_pid FOR UPDATE");
        $stmtReq->execute(['tid' => $tenantId, 'ex_pid' => $excludePayoutId]);
        $reserved = (float)$stmtReq->fetchColumn();

        return max(0.0, round($pending - $reserved, 2));
    }

    public static function createPayout(): void {
        $admin = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $action = (string)($data['action'] ?? 'create');
        $payoutId = !empty($data['payoutId']) ? (int)$data['payoutId'] : 0;

        if ($action === 'reject' && $payoutId > 0) {
            $db->prepare("UPDATE global_gateway_payouts SET status = 'rejected', processed_by_user_id = :aid, notes = COALESCE(:notes, notes), updated_at = NOW() WHERE id = :id AND status = 'requested'")
               ->execute(['aid' => $admin['user_id'] ?? null, 'notes' => $data['notes'] ?? null, 'id' => $payoutId]);
            Response::json(['success' => true, 'message' => 'Payout request rejected']);
            return;
        }

        $db->beginTransaction();
        try {
            if ($action === 'approve' && $payoutId > 0) {
                $stmtP = $db->prepare("SELECT * FROM global_gateway_payouts WHERE id = :id LIMIT 1 FOR UPDATE");
                $stmtP->execute(['id' => $payoutId]);
                $pRow = $stmtP->fetch(PDO::FETCH_ASSOC);
                if (!$pRow || $pRow['status'] !== 'requested') {
                    $db->rollBack();
                    Response::error('Payout request not found or already processed', 404);
                    return;
                }
                $tid = (int)$pRow['tenant_id'];
                $amt = (float)$pRow['amount'];
                $trxRef = trim((string)($data['transactionRef'] ?? $pRow['transaction_ref'] ?? ''));

                $avail = self::getAvailablePendingBalance($db, $tid, $payoutId);
                if ($amt > $avail + 0.01) {
                    $db->rollBack();
                    Response::error('Insufficient pending balance for this payout', 400);
                    return;
                }

                $db->prepare("UPDATE global_gateway_payouts SET status = 'paid', processed_by_user_id = :aid, transaction_ref = :ref, notes = COALESCE(:notes, notes), paid_at = NOW() WHERE id = :id")
                   ->execute(['aid' => $admin['user_id'] ?? null, 'ref' => $trxRef, 'notes' => $data['notes'] ?? null, 'id' => $payoutId]);
                $settledAmt = self::settlePendingLedgerForPayout($db, $tid, $amt, $payoutId, 'settled');
                if ($settledAmt + 0.01 < $amt) {
                    $db->rollBack();
                    Response::error('Unable to settle full payout amount against pending ledger', 409);
                    return;
                }
                $db->commit();
                Response::json(['success' => true, 'message' => 'Payout approved and settled successfully']);
                return;
            }

            $tid = (int)($data['tenantId'] ?? 0);
            $amount = round((float)($data['amount'] ?? 0), 2);
            $method = (string)($data['payoutMethod'] ?? 'bkash');
            $accountNo = trim((string)($data['accountNumber'] ?? ''));
            $trxRef = trim((string)($data['transactionRef'] ?? ''));
            $notes = trim((string)($data['notes'] ?? ''));

            if ($tid <= 0 || $amount <= 0) {
                $db->rollBack();
                Response::error('Valid ISP and payout amount are required', 400);
                return;
            }

            $avail = self::getAvailablePendingBalance($db, $tid);
            if ($amount > $avail + 0.01) {
                $db->rollBack();
                Response::error("Payout amount exceeds available pending balance ({$avail})", 400);
                return;
            }

            $payoutRef = 'PAYOUT-' . date('ymd') . '-' . strtoupper(substr(uniqid(), -5));
            $db->prepare("INSERT INTO global_gateway_payouts
                (payout_ref, tenant_id, processed_by_user_id, amount, payout_method, account_number, transaction_ref, status, period_month, notes, paid_at)
                VALUES (:ref, :tid, :aid, :amt, :pm, :acc, :trx, 'paid', :pmon, :notes, NOW())")
               ->execute([
                   'ref' => $payoutRef,
                   'tid' => $tid,
                   'aid' => $admin['user_id'] ?? null,
                   'amt' => $amount,
                   'pm' => in_array($method, ['bkash', 'nagad', 'bank', 'saas_invoice_adjust', 'sms_credit_adjust'], true) ? $method : 'bkash',
                   'acc' => $accountNo,
                   'trx' => $trxRef,
                   'pmon' => date('Y-m'),
                   'notes' => $notes,
               ]);
            $newPayoutId = (int)$db->lastInsertId();
            $settledAmt = self::settlePendingLedgerForPayout($db, $tid, $amount, $newPayoutId, 'settled');
            if ($settledAmt + 0.01 < $amount) {
                $db->rollBack();
                Response::error('Unable to settle full payout amount against pending ledger', 409);
                return;
            }
            $db->commit();

            // Send email notification if SMTP configured
            try {
                $tEmail = $db->prepare("SELECT tenant_name, business_email FROM tenants WHERE tenant_id = :tid LIMIT 1");
                $tEmail->execute(['tid' => $tid]);
                $tRow = $tEmail->fetch(PDO::FETCH_ASSOC);
                if ($tRow && !empty($tRow['business_email'])) {
                    EmailService::send(
                        $db,
                        $tRow['business_email'],
                        "Payout Settled: BDT {$amount} ({$payoutRef})",
                        "<p>Hello <strong>{$tRow['tenant_name']}</strong>,</p><p>Your Global Gateway settlement of <strong>BDT " . number_format($amount, 2) . "</strong> via <strong>" . strtoupper($method) . "</strong> (Ref: {$payoutRef}, TrxID: {$trxRef}) has been processed.</p>"
                    );
                }
            } catch (\Throwable $mailErr) {}

            Response::json(['success' => true, 'message' => 'Payout recorded and ledger settled', 'payoutRef' => $payoutRef]);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            error_log('createPayout error: ' . $e->getMessage());
            Response::error('Failed to process payout', 500);
        }
    }

    // =========================================================================
    // 2. SAAS OWN SMS & GLOBAL SMS CREDIT POOL
    // =========================================================================

    public static function getPlatformSmsOverview(): void {
        self::requireSaasAdmin(['saas_view_sms', 'saas_manage_sms']);
        $db = Database::getConnection();

        $stmtS = $db->query("SELECT * FROM sms_gateway_settings WHERE tenant_id = 0 LIMIT 1");
        $row = $stmtS->fetch(PDO::FETCH_ASSOC);

        $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
        $defaultRate = (float)($defRateStmt->fetchColumn() ?: 0.35);

        $tenants = $db->query("SELECT t.tenant_id, t.tenant_code, t.tenant_name, t.sms_mode, t.sms_balance, t.sms_rate_per_sms,
                (SELECT COUNT(*) FROM sms_log sl WHERE sl.tenant_id = t.tenant_id AND sl.status = 'success') as total_sent
            FROM tenants t ORDER BY t.sms_mode DESC, t.sms_balance DESC, t.tenant_id ASC")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $txns = $db->query("SELECT sct.*, t.tenant_name, t.tenant_code
            FROM sms_credit_transactions sct
            LEFT JOIN tenants t ON t.tenant_id = sct.tenant_id
            ORDER BY sct.id DESC LIMIT 60")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        Response::json([
            'success' => true,
            'config' => [
                'provider' => $row['provider'] ?? 'mim_sms',
                'isEnabled' => $row ? (bool)$row['is_active'] : false,
                'apiUsername' => $row['api_username'] ?? '',
                'apiKey' => !empty($row['api_key']) ? '********' : '',
                'senderId' => $row['sender_id'] ?? '',
                'defaultRatePerSms' => $defaultRate,
            ],
            'tenants' => array_map(fn($t) => [
                'tenantId' => (string)$t['tenant_id'],
                'tenantCode' => (string)$t['tenant_code'],
                'tenantName' => (string)$t['tenant_name'],
                'smsMode' => $t['sms_mode'] ?? 'own',
                'smsBalance' => round((float)$t['sms_balance'], 2),
                'smsRatePerSms' => $t['sms_rate_per_sms'] !== null ? (float)$t['sms_rate_per_sms'] : null,
                'effectiveRate' => $t['sms_rate_per_sms'] !== null ? (float)$t['sms_rate_per_sms'] : $defaultRate,
                'totalSent' => (int)$t['total_sent'],
            ], $tenants),
            'transactions' => array_map(fn($x) => [
                'id' => (string)$x['id'],
                'tenantId' => (string)$x['tenant_id'],
                'tenantName' => $x['tenant_name'] ?? '',
                'txnType' => $x['txn_type'],
                'amount' => (float)$x['amount'],
                'smsCount' => (int)$x['sms_count'],
                'ratePerSms' => (float)$x['rate_per_sms'],
                'balanceAfter' => (float)$x['balance_after'],
                'reference' => $x['reference'] ?? '',
                'notes' => $x['notes'] ?? '',
                'createdAt' => $x['created_at'],
            ], $txns),
        ]);
    }

    public static function savePlatformSmsConfig(): void {
        self::requireSaasAdmin('saas_manage_sms');
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $provider = trim((string)($data['provider'] ?? 'mim_sms'));
        $enabled = !empty($data['isEnabled']) ? 1 : 0;
        $apiUser = trim((string)($data['apiUsername'] ?? ''));
        $apiKey = trim((string)($data['apiKey'] ?? ''));
        $senderId = trim((string)($data['senderId'] ?? ''));

        $stmt = $db->query("SELECT id, api_key FROM sms_gateway_settings WHERE tenant_id = 0 LIMIT 1");
        $exists = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($exists) {
            $finalKey = ($apiKey === '' || $apiKey === '********') ? ($exists['api_key'] ?? '') : CryptoService::encrypt($apiKey);
            $db->prepare("UPDATE sms_gateway_settings SET provider = :p, api_username = :u, api_key = :k, sender_id = :s, is_active = :a, updated_at = NOW() WHERE id = :id")
               ->execute(['p' => $provider, 'u' => $apiUser ?: null, 'k' => $finalKey, 's' => $senderId, 'a' => $enabled, 'id' => $exists['id']]);
        } else {
            $db->prepare("INSERT INTO sms_gateway_settings (tenant_id, provider, api_username, api_key, sender_id, is_active) VALUES (0, :p, :u, :k, :s, :a)")
               ->execute(['p' => $provider, 'u' => $apiUser ?: null, 'k' => ($apiKey === '********' ? '' : (CryptoService::encrypt($apiKey) ?? '')), 's' => $senderId, 'a' => $enabled]);
        }

        if (isset($data['defaultRatePerSms'])) {
            self::saveTenantSetting($db, 0, 'global_sms_rate', (string)max(0.05, (float)$data['defaultRatePerSms']));
        }

        Response::json(['success' => true, 'message' => 'Platform Global SMS settings saved']);
    }

    public static function testPlatformSms(): void {
        self::requireSaasAdmin('saas_manage_sms');
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $phone = trim((string)($data['phone'] ?? ''));
        $message = trim((string)($data['message'] ?? 'Mugdho SaaS Global SMS Gateway test message.'));
        if ($phone === '') {
            Response::error('Recipient phone number is required', 400);
            return;
        }
        $db = Database::getConnection();
        $res = SmsService::sendSingle($db, 0, $phone, $message, 'saas_test');
        if (empty($res['success'])) {
            Response::error($res['error'] ?? 'SMS test failed', 400);
            return;
        }
        Response::json(['success' => true, 'message' => 'Test SMS dispatched successfully', 'data' => $res]);
    }

    public static function adjustTenantSmsCredit(): void {
        $admin = self::requireSaasAdmin('saas_manage_sms');
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $tid = (int)($data['tenantId'] ?? 0);
        $amount = round((float)($data['amount'] ?? 0), 2);
        $type = ($data['type'] ?? 'topup') === 'deduct' ? 'admin_adjust' : 'topup';
        $notes = trim((string)($data['notes'] ?? 'Admin SMS credit adjustment'));

        if ($tid <= 0 || $amount == 0.0) {
            Response::error('Valid ISP and non-zero amount are required', 400);
            return;
        }

        $db = Database::getConnection();
        $db->beginTransaction();
        try {
            $stmtT = $db->prepare("SELECT sms_balance, sms_rate_per_sms FROM tenants WHERE tenant_id = :tid LIMIT 1 FOR UPDATE");
            $stmtT->execute(['tid' => $tid]);
            $tRow = $stmtT->fetch(PDO::FETCH_ASSOC);
            if (!$tRow) {
                $db->rollBack();
                Response::error('ISP tenant not found', 404);
                return;
            }
            $before = (float)$tRow['sms_balance'];
            $delta = $type === 'admin_adjust' ? -abs($amount) : abs($amount);
            $after = round(max(0.0, $before + $delta), 2);

            $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
            $defRate = (float)($defRateStmt->fetchColumn() ?: 0.35);
            $effRate = !empty($tRow['sms_rate_per_sms']) ? (float)$tRow['sms_rate_per_sms'] : $defRate;
            $estCount = $effRate > 0 ? (int)floor(abs($delta) / $effRate) : 0;

            $db->prepare("UPDATE tenants SET sms_balance = :bal, sms_mode = 'global', updated_at = NOW() WHERE tenant_id = :tid")
               ->execute(['bal' => $after, 'tid' => $tid]);
            $db->prepare("INSERT INTO sms_credit_transactions
                (tenant_id, txn_type, amount, sms_count, rate_per_sms, balance_before, balance_after, reference, notes, created_by)
                VALUES (:tid, :tt, :amt, :cnt, :rate, :bb, :ba, :ref, :notes, :uid)")
               ->execute([
                   'tid' => $tid,
                   'tt' => $type,
                   'amt' => abs($delta),
                   'cnt' => $estCount,
                   'rate' => $effRate,
                   'bb' => $before,
                   'ba' => $after,
                   'ref' => 'ADM-' . date('ymdHis'),
                   'notes' => $notes,
                   'uid' => $admin['user_id'] ?? null,
               ]);
            $db->commit();
            Response::json(['success' => true, 'message' => 'SMS balance updated', 'balance' => $after]);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            Response::error('Failed to update SMS credit', 500);
        }
    }

    // =========================================================================
    // 3. PLATFORM SMTP EMAIL SETTINGS
    // =========================================================================

    public static function getSmtpConfig(): void {
        self::requireSaasAdmin('saas_manage_settings');
        $db = Database::getConnection();
        $cfg = EmailService::getSmtpConfig($db);
        $cfg['password'] = $cfg['password'] !== '' ? '********' : '';
        Response::json(['success' => true, 'data' => $cfg]);
    }

    public static function saveSmtpConfig(): void {
        self::requireSaasAdmin('saas_manage_settings');
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        self::saveTenantSetting($db, 0, 'smtp_enabled', !empty($data['enabled']) ? '1' : '0');
        self::saveTenantSetting($db, 0, 'smtp_host', trim((string)($data['host'] ?? '')));
        self::saveTenantSetting($db, 0, 'smtp_port', (string)max(1, (int)($data['port'] ?? 587)));
        self::saveTenantSetting($db, 0, 'smtp_encryption', trim((string)($data['encryption'] ?? 'tls')));
        self::saveTenantSetting($db, 0, 'smtp_username', trim((string)($data['username'] ?? '')));
        self::saveTenantSetting($db, 0, 'smtp_from_email', trim((string)($data['fromEmail'] ?? '')));
        self::saveTenantSetting($db, 0, 'smtp_from_name', trim((string)($data['fromName'] ?? 'Mugdho ISP SaaS')));

        $pass = (string)($data['password'] ?? '');
        if ($pass !== '' && $pass !== '********') {
            self::saveTenantSetting($db, 0, 'smtp_password', (string)CryptoService::encrypt($pass));
        }

        Response::json(['success' => true, 'message' => 'SMTP email configuration saved']);
    }

    public static function sendTestEmail(): void {
        self::requireSaasAdmin('saas_manage_settings');
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $to = trim((string)($data['toEmail'] ?? ''));
        $db = Database::getConnection();
        $res = EmailService::send(
            $db,
            $to,
            'Mugdho ISP SaaS — SMTP Test Email',
            '<h3>SMTP Configuration Verified</h3><p>Your platform SMTP email server is working properly.</p>'
        );
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Test email failed', 400);
            return;
        }
        Response::json(['success' => true, 'message' => 'Test email sent successfully']);
    }

    // =========================================================================
    // 4. SAAS PROFIT & CASHFLOW + EXPENSES
    // =========================================================================

    public static function getFinanceOverview(): void {
        self::requireSaasAdmin(['saas_view_finance', 'saas_manage_finance']);
        $db = Database::getConnection();

        $subCollected = (float)$db->query("SELECT COALESCE(SUM(paid_amount), 0) FROM saas_invoices")->fetchColumn();
        $subDue = (float)$db->query("SELECT COALESCE(SUM(balance_due), 0) FROM saas_invoices WHERE status IN ('due', 'overdue')")->fetchColumn();

        $ggStats = $db->query("SELECT
                COALESCE(SUM(gross_amount), 0) as gross,
                COALESCE(SUM(gateway_fee_amount), 0) as gw_fees,
                COALESCE(SUM(platform_fee_amount), 0) as pf_fees,
                COALESCE(SUM(net_isp_amount), 0) as isp_net,
                COALESCE(SUM(CASE WHEN settlement_status IN ('settled','adjusted') THEN net_isp_amount ELSE 0 END), 0) as settled,
                COALESCE(SUM(CASE WHEN settlement_status = 'pending' THEN net_isp_amount ELSE 0 END), 0) as pending
            FROM global_gateway_ledger")->fetch(PDO::FETCH_ASSOC) ?: [];

        $smsTopups = (float)$db->query("SELECT COALESCE(SUM(amount), 0) FROM sms_credit_transactions WHERE txn_type = 'topup'")->fetchColumn();
        $totalExpenses = (float)$db->query("SELECT COALESCE(SUM(amount), 0) FROM saas_expenses")->fetchColumn();

        $expenses = $db->query("SELECT * FROM saas_expenses ORDER BY expense_date DESC, id DESC LIMIT 100")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $monthlySubs = $db->query("SELECT DATE_FORMAT(paid_at, '%Y-%m') as ym, COALESCE(SUM(paid_amount), 0) as total
            FROM saas_invoices WHERE paid_at IS NOT NULL GROUP BY ym ORDER BY ym DESC LIMIT 6")->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        $monthlyExp = $db->query("SELECT DATE_FORMAT(expense_date, '%Y-%m') as ym, COALESCE(SUM(amount), 0) as total
            FROM saas_expenses GROUP BY ym ORDER BY ym DESC LIMIT 6")->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $months = array_values(array_unique(array_merge(array_keys($monthlySubs), array_keys($monthlyExp))));
        rsort($months);
        $cashflow = array_map(fn($ym) => [
            'month' => $ym,
            'subscriptionIncome' => round((float)($monthlySubs[$ym] ?? 0), 2),
            'expenses' => round((float)($monthlyExp[$ym] ?? 0), 2),
            'netCashflow' => round((float)($monthlySubs[$ym] ?? 0) - (float)($monthlyExp[$ym] ?? 0), 2),
        ], array_slice($months, 0, 6));

        $pfFeeIncome = (float)($ggStats['pf_fees'] ?? 0);
        $totalPlatformIncome = round($subCollected + $pfFeeIncome + $smsTopups, 2);
        $netProfit = round($totalPlatformIncome - $totalExpenses, 2);

        Response::json([
            'success' => true,
            'summary' => [
                'subscriptionRevenue' => round($subCollected, 2),
                'subscriptionDue' => round($subDue, 2),
                'platformFeeIncome' => round($pfFeeIncome, 2),
                'smsCreditRevenue' => round($smsTopups, 2),
                'totalPlatformIncome' => $totalPlatformIncome,
                'totalExpenses' => round($totalExpenses, 2),
                'netProfit' => $netProfit,
                'globalGrossHeld' => round((float)($ggStats['gross'] ?? 0), 2),
                'globalPendingPayout' => round((float)($ggStats['pending'] ?? 0), 2),
                'globalSettledPayout' => round((float)($ggStats['settled'] ?? 0), 2),
            ],
            'cashflow' => $cashflow,
            'expenses' => array_map(fn($e) => [
                'id' => (string)$e['id'],
                'title' => $e['title'],
                'category' => $e['category'],
                'amount' => (float)$e['amount'],
                'expenseDate' => $e['expense_date'],
                'reference' => $e['reference'] ?? '',
                'notes' => $e['notes'] ?? '',
            ], $expenses),
        ]);
    }

    public static function createExpense(): void {
        $admin = self::requireSaasAdmin();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $title = trim((string)($data['title'] ?? ''));
        $category = (string)($data['category'] ?? 'other');
        $amount = round((float)($data['amount'] ?? 0), 2);
        $date = trim((string)($data['expenseDate'] ?? date('Y-m-d')));

        if ($title === '' || $amount <= 0) {
            Response::error('Expense title and positive amount are required', 400);
            return;
        }
        $db = Database::getConnection();
        $db->prepare("INSERT INTO saas_expenses (title, category, amount, expense_date, reference, notes, created_by)
            VALUES (:t, :c, :a, :d, :r, :n, :u)")
           ->execute([
               't' => $title,
               'c' => in_array($category, ['server', 'sms_vendor', 'gateway_fee', 'marketing', 'salary', 'other'], true) ? $category : 'other',
               'a' => $amount,
               'd' => $date,
               'r' => trim((string)($data['reference'] ?? '')),
               'n' => trim((string)($data['notes'] ?? '')),
               'u' => $admin['user_id'] ?? null,
           ]);
        Response::json(['success' => true, 'message' => 'Expense recorded']);
    }

    public static function deleteExpense(string $id): void {
        self::requireSaasAdmin();
        $db = Database::getConnection();
        $db->prepare("DELETE FROM saas_expenses WHERE id = :id")->execute(['id' => (int)$id]);
        Response::json(['success' => true, 'message' => 'Expense deleted']);
    }

    // =========================================================================
    // 5. ISP ADMIN PORTAL: SAAS SUBSCRIPTION, GLOBAL EARNINGS & SMS WALLET
    // =========================================================================

    public static function getTenantBillingSummary(): void {
        $ctx = self::requireTenantAdmin();
        $tenantId = $ctx['tenantId'];
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $tenantState = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tenantId);

        $stmtT = $db->prepare("SELECT t.*, p.name as package_name, p.code as package_code, p.price as package_price, p.billing_cycle,
                p.max_customers, p.max_routers, p.max_olts, p.max_users
            FROM tenants t
            LEFT JOIN saas_packages p ON p.id = t.saas_package_id
            WHERE t.tenant_id = :tid LIMIT 1");
        $stmtT->execute(['tid' => $tenantId]);
        $tRow = $stmtT->fetch(PDO::FETCH_ASSOC);
        if (!$tRow) {
            Response::error('Company not found', 404);
            return;
        }

        $totalCustomers = (int)$db->query("SELECT COUNT(*) FROM customers WHERE tenant_id = {$tenantId}")->fetchColumn();
        $totalRouters = (int)$db->query("SELECT COUNT(*) FROM network_devices WHERE tenant_id = {$tenantId} AND device_type = 'router'")->fetchColumn();

        // SaaS Invoices
        $stmtInv = $db->prepare("SELECT * FROM saas_invoices WHERE tenant_id = :tid ORDER BY id DESC LIMIT 50");
        $stmtInv->execute(['tid' => $tenantId]);
        $invoices = array_map(fn($i) => [
            'id' => (string)$i['id'],
            'invoiceNo' => $i['invoice_no'],
            'packageName' => $i['package_name'] ?? ($tRow['package_name'] ?? 'SaaS Plan'),
            'amount' => (float)$i['amount'],
            'paidAmount' => (float)$i['paid_amount'],
            'balanceDue' => (float)$i['balance_due'],
            'status' => $i['status'],
            'dueDate' => $i['due_date'],
            'paidAt' => $i['paid_at'],
            'paymentMethod' => $i['payment_method'] ?? '',
            'transactionRef' => $i['transaction_ref'] ?? '',
        ], $stmtInv->fetchAll(PDO::FETCH_ASSOC) ?: []);

        // Global Gateway Ledger Summary for this ISP
        $stmtSum = $db->prepare("SELECT
                COALESCE(SUM(gross_amount), 0) as gross_collected,
                COALESCE(SUM(gateway_fee_amount), 0) as gateway_fees,
                COALESCE(SUM(platform_fee_amount), 0) as platform_fees,
                COALESCE(SUM(net_isp_amount), 0) as net_payable,
                COALESCE(SUM(CASE WHEN settlement_status IN ('settled','adjusted') THEN net_isp_amount ELSE 0 END), 0) as settled_amount,
                COALESCE(SUM(CASE WHEN settlement_status = 'pending' THEN net_isp_amount ELSE 0 END), 0) as pending_balance
            FROM global_gateway_ledger WHERE tenant_id = :tid");
        $stmtSum->execute(['tid' => $tenantId]);
        $ggSum = $stmtSum->fetch(PDO::FETCH_ASSOC) ?: [];

        $stmtMon = $db->prepare("SELECT billing_month,
                COUNT(*) as txn_count,
                COALESCE(SUM(gross_amount), 0) as gross_collected,
                COALESCE(SUM(gateway_fee_amount + platform_fee_amount), 0) as total_fees,
                COALESCE(SUM(net_isp_amount), 0) as net_payable,
                COALESCE(SUM(CASE WHEN settlement_status IN ('settled','adjusted') THEN net_isp_amount ELSE 0 END), 0) as settled_amount,
                COALESCE(SUM(CASE WHEN settlement_status = 'pending' THEN net_isp_amount ELSE 0 END), 0) as pending_balance
            FROM global_gateway_ledger WHERE tenant_id = :tid
            GROUP BY billing_month ORDER BY billing_month DESC LIMIT 12");
        $stmtMon->execute(['tid' => $tenantId]);
        $monthly = array_map(fn($m) => [
            'billingMonth' => $m['billing_month'],
            'txnCount' => (int)$m['txn_count'],
            'grossCollected' => round((float)$m['gross_collected'], 2),
            'totalFees' => round((float)$m['total_fees'], 2),
            'netPayable' => round((float)$m['net_payable'], 2),
            'settledAmount' => round((float)$m['settled_amount'], 2),
            'pendingBalance' => round((float)$m['pending_balance'], 2),
        ], $stmtMon->fetchAll(PDO::FETCH_ASSOC) ?: []);

        $stmtLed = $db->prepare("SELECT l.*, c.full_name as customer_name, c.customer_code
            FROM global_gateway_ledger l
            LEFT JOIN customers c ON c.customer_id = l.customer_id
            WHERE l.tenant_id = :tid ORDER BY l.id DESC LIMIT 60");
        $stmtLed->execute(['tid' => $tenantId]);
        $ledger = array_map(fn($x) => [
            'id' => (string)$x['id'],
            'customerName' => $x['customer_name'] ?? 'Subscriber',
            'customerCode' => $x['customer_code'] ?? '',
            'gateway' => $x['gateway'],
            'gatewayTrxId' => $x['gateway_trx_id'],
            'grossAmount' => (float)$x['gross_amount'],
            'totalFee' => round((float)$x['gateway_fee_amount'] + (float)$x['platform_fee_amount'], 2),
            'netIspAmount' => (float)$x['net_isp_amount'],
            'settlementStatus' => $x['settlement_status'],
            'billingMonth' => $x['billing_month'],
            'createdAt' => $x['created_at'],
        ], $stmtLed->fetchAll(PDO::FETCH_ASSOC) ?: []);

        $stmtPay = $db->prepare("SELECT * FROM global_gateway_payouts WHERE tenant_id = :tid ORDER BY id DESC LIMIT 30");
        $stmtPay->execute(['tid' => $tenantId]);
        $payouts = array_map(fn($p) => [
            'id' => (string)$p['id'],
            'payoutRef' => $p['payout_ref'],
            'amount' => (float)$p['amount'],
            'payoutMethod' => $p['payout_method'],
            'accountNumber' => $p['account_number'] ?? '',
            'transactionRef' => $p['transaction_ref'] ?? '',
            'status' => $p['status'],
            'paidAt' => $p['paid_at'],
            'createdAt' => $p['created_at'],
        ], $stmtPay->fetchAll(PDO::FETCH_ASSOC) ?: []);

        // SMS wallet & transactions
        $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
        $defRate = (float)($defRateStmt->fetchColumn() ?: 0.35);
        $effSmsRate = !empty($tRow['sms_rate_per_sms']) ? (float)$tRow['sms_rate_per_sms'] : $defRate;

        $stmtSct = $db->prepare("SELECT * FROM sms_credit_transactions WHERE tenant_id = :tid ORDER BY id DESC LIMIT 30");
        $stmtSct->execute(['tid' => $tenantId]);
        $smsTxns = array_map(fn($x) => [
            'id' => (string)$x['id'],
            'txnType' => $x['txn_type'],
            'amount' => (float)$x['amount'],
            'smsCount' => (int)$x['sms_count'],
            'balanceAfter' => (float)$x['balance_after'],
            'reference' => $x['reference'] ?? '',
            'notes' => $x['notes'] ?? '',
            'createdAt' => $x['created_at'],
        ], $stmtSct->fetchAll(PDO::FETCH_ASSOC) ?: []);

        // Platform active payment methods (for paying SaaS bill or buying SMS credit)
        $platformGws = PaymentGatewayService::getActiveGateways($db, 0, true);
        $paymentMethods = array_map(fn($gw) => [
            'gateway' => $gw['gateway'],
            'label' => $gw['gateway'] === 'bkash' ? 'bKash' : ($gw['gateway'] === 'ssl' ? 'SSLCommerz' : 'ShurjoPay'),
        ], $platformGws);

        $feeConfig = self::getPlatformFeeConfig($db);

        Response::json([
            'success' => true,
            'subscription' => [
                'tenantName' => $tRow['tenant_name'],
                'tenantCode' => $tRow['tenant_code'],
                'tenantSlug' => $tRow['tenant_slug'],
                'status' => $tRow['status'],
                'isSuspended' => (bool)$tenantState['isSuspended'],
                'expiresAt' => $tenantState['expiresAt'],
                'packageName' => $tRow['package_name'] ?? 'Custom Plan',
                'packagePrice' => (float)($tRow['package_price'] ?? 0),
                'billingCycle' => $tRow['billing_cycle'] ?? 'monthly',
                'trialEndsAt' => $tRow['trial_ends_at'],
                'nextBillingDate' => $tRow['next_billing_date'],
                'usage' => [
                    'customers' => $totalCustomers,
                    'maxCustomers' => (int)($tRow['max_customers'] ?? 1000),
                    'routers' => $totalRouters,
                    'maxRouters' => (int)($tRow['max_routers'] ?? 5),
                ],
                'publicPayLink' => "/topup?isp=" . urlencode((string)$tRow['tenant_code']),
            ],
            'invoices' => $invoices,
            'globalGateway' => [
                'gatewayMode' => $tRow['gateway_mode'] ?? 'own',
                'minPayoutAmount' => $feeConfig['minPayoutAmount'],
                'summary' => [
                    'grossCollected' => round((float)($ggSum['gross_collected'] ?? 0), 2),
                    'totalFees' => round((float)($ggSum['gateway_fees'] ?? 0) + (float)($ggSum['platform_fees'] ?? 0), 2),
                    'netPayable' => round((float)($ggSum['net_payable'] ?? 0), 2),
                    'settledAmount' => round((float)($ggSum['settled_amount'] ?? 0), 2),
                    'pendingBalance' => round((float)($ggSum['pending_balance'] ?? 0), 2),
                ],
                'monthly' => $monthly,
                'ledger' => $ledger,
                'payouts' => $payouts,
            ],
            'smsWallet' => [
                'smsMode' => $tRow['sms_mode'] ?? 'own',
                'balance' => round((float)($tRow['sms_balance'] ?? 0), 2),
                'ratePerSms' => $effSmsRate,
                'transactions' => $smsTxns,
            ],
            'paymentMethods' => $paymentMethods,
        ]);
    }

    public static function initiateSaasInvoicePayment(): void {
        $ctx = self::requireTenantAdmin();
        $tenantId = $ctx['tenantId'];
        $user = $ctx['user'];
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $invoiceId = (int)($data['invoiceId'] ?? 0);
        $gateway = strtolower(trim((string)($data['gateway'] ?? 'bkash')));
        if ($gateway === 'sslcommerz') $gateway = 'ssl';

        $db = Database::getConnection();
        $stmtInv = $db->prepare("SELECT * FROM saas_invoices WHERE id = :id AND tenant_id = :tid AND status IN ('due', 'overdue') LIMIT 1");
        $stmtInv->execute(['id' => $invoiceId, 'tid' => $tenantId]);
        $inv = $stmtInv->fetch(PDO::FETCH_ASSOC);
        if (!$inv || (float)$inv['balance_due'] <= 0) {
            Response::error('Subscription invoice not found or already paid', 404);
            return;
        }

        $callbackUrl = PaymentGatewayController::getFrontendBaseUrl() . '/dashboard/subscription';
        $res = PaymentGatewayService::initiatePayment(
            $db,
            $tenantId,
            $gateway,
            (float)$inv['balance_due'],
            null,
            null,
            $callbackUrl,
            [
                'flow' => 'saas_subscription',
                'saas_invoice_id' => $invoiceId,
                'force_global_gateway' => 1,
                'user_id' => $user['user_id'] ?? null,
            ]
        );
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Unable to initiate payment', 400);
            return;
        }
        Response::json([
            'success' => true,
            'payment_url' => $res['payment_url'] ?? '',
            'transaction_ref' => $res['transaction_ref'] ?? '',
        ]);
    }

    public static function paySaasInvoiceFromGlobalBalance(): void {
        $ctx = self::requireTenantAdmin();
        $tenantId = $ctx['tenantId'];
        $user = $ctx['user'];
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $invoiceId = (int)($data['invoiceId'] ?? 0);

        $db = Database::getConnection();
        $db->beginTransaction();
        try {
            $stmtInv = $db->prepare("SELECT * FROM saas_invoices WHERE id = :id AND tenant_id = :tid AND status IN ('due','overdue') LIMIT 1 FOR UPDATE");
            $stmtInv->execute(['id' => $invoiceId, 'tid' => $tenantId]);
            $inv = $stmtInv->fetch(PDO::FETCH_ASSOC);
            if (!$inv || (float)$inv['balance_due'] <= 0) {
                $db->rollBack();
                Response::error('Subscription invoice not found or already paid', 404);
                return;
            }
            $amt = (float)$inv['balance_due'];

            $avail = self::getAvailablePendingBalance($db, $tenantId);
            if ($amt > $avail + 0.01) {
                $db->rollBack();
                Response::error('Insufficient Global Gateway pending balance', 400);
                return;
            }

            $ref = 'ADJ-SAAS-' . date('ymd') . '-' . strtoupper(substr(uniqid(), -5));
            $db->prepare("INSERT INTO global_gateway_payouts
                (payout_ref, tenant_id, requested_by_user_id, processed_by_user_id, amount, payout_method, transaction_ref, status, period_month, notes, paid_at)
                VALUES (:ref, :tid, :uid, :uid2, :amt, 'saas_invoice_adjust', :trx, 'paid', :mon, :notes, NOW())")
               ->execute([
                   'ref' => $ref,
                   'tid' => $tenantId,
                   'uid' => $user['user_id'] ?? null,
                   'uid2' => $user['user_id'] ?? null,
                   'amt' => $amt,
                   'trx' => $inv['invoice_no'],
                   'mon' => date('Y-m'),
                   'notes' => "Paid SaaS Invoice {$inv['invoice_no']} from Global Gateway balance",
               ]);
            $payoutId = (int)$db->lastInsertId();
            $settledAmt = self::settlePendingLedgerForPayout($db, $tenantId, $amt, $payoutId, 'adjusted');
            if ($settledAmt + 0.01 < $amt) {
                $db->rollBack();
                Response::error('Unable to settle full invoice adjustment against pending balance', 409);
                return;
            }

            $db->prepare("UPDATE saas_invoices SET paid_amount = amount, balance_due = 0, status = 'paid', paid_at = NOW(), payment_method = 'global_balance', transaction_ref = :ref WHERE id = :id")
               ->execute(['ref' => $ref, 'id' => $invoiceId]);

            $stmtRem = $db->prepare("SELECT COUNT(*) FROM saas_invoices WHERE tenant_id = :tid AND status IN ('due', 'overdue') AND balance_due > 0");
            $stmtRem->execute(['tid' => $tenantId]);
            if ((int)$stmtRem->fetchColumn() === 0) {
                require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
                TenantBillingGuardService::reactivateTenantAndDownlines($db, (int)$tenantId, true);
            }

            $db->commit();
            Response::json(['success' => true, 'message' => 'Subscription invoice paid from wallet balance']);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            Response::error('Adjustment failed', 500);
        }
    }

    public static function initiateSmsCreditTopup(): void {
        $ctx = self::requireTenantAdmin();
        $tenantId = $ctx['tenantId'];
        $user = $ctx['user'];
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $amount = round((float)($data['amount'] ?? 0), 2);
        $gateway = strtolower(trim((string)($data['gateway'] ?? 'bkash')));
        if ($gateway === 'sslcommerz') $gateway = 'ssl';

        if ($amount < 50) {
            Response::error('Minimum SMS credit purchase is BDT 50', 400);
            return;
        }

        $db = Database::getConnection();
        $callbackUrl = PaymentGatewayController::getFrontendBaseUrl() . '/dashboard/subscription';
        $res = PaymentGatewayService::initiatePayment(
            $db,
            $tenantId,
            $gateway,
            $amount,
            null,
            null,
            $callbackUrl,
            [
                'flow' => 'sms_credit_topup',
                'force_global_gateway' => 1,
                'user_id' => $user['user_id'] ?? null,
            ]
        );
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Unable to initiate SMS wallet topup', 400);
            return;
        }
        Response::json([
            'success' => true,
            'payment_url' => $res['payment_url'] ?? '',
            'transaction_ref' => $res['transaction_ref'] ?? '',
        ]);
    }

    public static function buySmsCreditFromGlobalBalance(): void {
        $ctx = self::requireTenantAdmin();
        $tenantId = $ctx['tenantId'];
        $user = $ctx['user'];
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $amount = round((float)($data['amount'] ?? 0), 2);
        if ($amount < 50) {
            Response::error('Minimum conversion amount is BDT 50', 400);
            return;
        }

        $db = Database::getConnection();
        $db->beginTransaction();
        try {
            $avail = self::getAvailablePendingBalance($db, $tenantId);
            if ($amount > $avail + 0.01) {
                $db->rollBack();
                Response::error('Insufficient Global Gateway pending balance', 400);
                return;
            }

            $ref = 'ADJ-SMS-' . date('ymd') . '-' . strtoupper(substr(uniqid(), -5));
            $db->prepare("INSERT INTO global_gateway_payouts
                (payout_ref, tenant_id, requested_by_user_id, processed_by_user_id, amount, payout_method, transaction_ref, status, period_month, notes, paid_at)
                VALUES (:ref, :tid, :uid, :uid2, :amt, 'sms_credit_adjust', :trx, 'paid', :mon, 'Converted Global Gateway balance to SMS credit', NOW())")
               ->execute(['ref' => $ref, 'tid' => $tenantId, 'uid' => $user['user_id'] ?? null, 'uid2' => $user['user_id'] ?? null, 'amt' => $amount, 'trx' => $ref, 'mon' => date('Y-m')]);
            $payoutId = (int)$db->lastInsertId();
            $settledAmt = self::settlePendingLedgerForPayout($db, $tenantId, $amount, $payoutId, 'adjusted');
            if ($settledAmt + 0.01 < $amount) {
                $db->rollBack();
                Response::error('Unable to settle full SMS credit conversion against pending balance', 409);
                return;
            }

            $stmtT = $db->prepare("SELECT sms_balance, sms_rate_per_sms FROM tenants WHERE tenant_id = :tid LIMIT 1 FOR UPDATE");
            $stmtT->execute(['tid' => $tenantId]);
            $tRow = $stmtT->fetch(PDO::FETCH_ASSOC);
            $before = (float)($tRow['sms_balance'] ?? 0);
            $after = round($before + $amount, 2);

            $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
            $defRate = (float)($defRateStmt->fetchColumn() ?: 0.35);
            $effRate = !empty($tRow['sms_rate_per_sms']) ? (float)$tRow['sms_rate_per_sms'] : $defRate;

            $db->prepare("UPDATE tenants SET sms_balance = :bal, sms_mode = 'global' WHERE tenant_id = :tid")
               ->execute(['bal' => $after, 'tid' => $tenantId]);
            $db->prepare("INSERT INTO sms_credit_transactions (tenant_id, txn_type, amount, sms_count, rate_per_sms, balance_before, balance_after, reference, notes, created_by)
                VALUES (:tid, 'topup', :amt, :cnt, :rate, :bb, :ba, :ref, 'Converted from Global Gateway balance', :uid)")
               ->execute([
                   'tid' => $tenantId,
                   'amt' => $amount,
                   'cnt' => $effRate > 0 ? (int)floor($amount / $effRate) : 0,
                   'rate' => $effRate,
                   'bb' => $before,
                   'ba' => $after,
                   'ref' => $ref,
                   'uid' => $user['user_id'] ?? null,
               ]);

            $db->commit();
            Response::json(['success' => true, 'message' => 'SMS credit added from Global Gateway balance']);
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            Response::error('Failed to convert balance', 500);
        }
    }

    public static function requestTenantPayout(): void {
        $ctx = self::requireTenantAdmin();
        $tenantId = $ctx['tenantId'];
        $user = $ctx['user'];
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $amount = round((float)($data['amount'] ?? 0), 2);
        $method = (string)($data['payoutMethod'] ?? 'bkash');
        $accountNo = trim((string)($data['accountNumber'] ?? ''));
        $notes = trim((string)($data['notes'] ?? ''));

        if ($amount <= 0 || $accountNo === '') {
            Response::error('Amount and payout account number are required', 400);
            return;
        }

        $db = Database::getConnection();
        $feeConfig = self::getPlatformFeeConfig($db);
        if ($amount < $feeConfig['minPayoutAmount']) {
            Response::error("Minimum payout request is BDT {$feeConfig['minPayoutAmount']}", 400);
            return;
        }

        $db->beginTransaction();
        try {
            $avail = self::getAvailablePendingBalance($db, $tenantId);
            if ($amount > $avail + 0.01) {
                $db->rollBack();
                Response::error('Requested amount exceeds available pending balance', 400);
                return;
            }

            $payoutRef = 'REQ-' . date('ymd') . '-' . strtoupper(substr(uniqid(), -5));
            $db->prepare("INSERT INTO global_gateway_payouts
                (payout_ref, tenant_id, requested_by_user_id, amount, payout_method, account_number, status, period_month, notes, requested_at)
                VALUES (:ref, :tid, :uid, :amt, :pm, :acc, 'requested', :mon, :notes, NOW())")
               ->execute([
                   'ref' => $payoutRef,
                   'tid' => $tenantId,
                   'uid' => $user['user_id'] ?? null,
                   'amt' => $amount,
                   'pm' => in_array($method, ['bkash', 'nagad', 'bank'], true) ? $method : 'bkash',
                   'acc' => $accountNo,
                   'mon' => date('Y-m'),
                   'notes' => $notes,
               ]);
            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            Response::error('Failed to submit payout request', 500);
            return;
        }

        Response::json(['success' => true, 'message' => 'Payout request submitted for settlement', 'payoutRef' => $payoutRef]);
    }
}
