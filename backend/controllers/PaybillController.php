<?php
/**
 * Mugdho ISP SaaS - Standard MFS Pay Bill Engine (bKash, Nagad, Rocket, Upay)
 * 
 * Provides standard Biller Solution API endpoints:
 * 1. Bill Inquiry API:  GET/POST /api/paybill/inquiry
 * 2. Bill Payment API:  POST     /api/paybill/payment
 * 
 * Supports both explicit tenant scoping (via ?isp=TENANT_CODE or header X-Biller-Code)
 * and global auto-scoping across multi-tenant pure numeric customer sequences.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/RateLimiter.php';
require_once __DIR__ . '/../lib/MikrotikSyncService.php';
require_once __DIR__ . '/../lib/PaymentSplitService.php';

class PaybillController {

    /**
     * Resolve Tenant from request params, headers, or customer code
     */
    private static function resolveTenant(PDO $db, array $data, string $accountNo = ''): ?array {
        $ispIdentifier = trim(
            $data['isp'] ?? 
            ($data['isp_id'] ?? 
            ($data['tenant_code'] ?? 
            ($data['biller_id'] ?? 
            ($_GET['isp'] ?? 
            ($_GET['isp_id'] ?? 
            ($_SERVER['HTTP_X_BILLER_CODE'] ?? ''))))))
        );

        if (!empty($ispIdentifier)) {
            $stmt = $db->prepare("SELECT * FROM tenants WHERE tenant_code = :code OR tenant_id = :tid OR tenant_slug = :slug LIMIT 1");
            $stmt->execute([
                'code' => $ispIdentifier,
                'tid' => is_numeric($ispIdentifier) ? (int)$ispIdentifier : 0,
                'slug' => $ispIdentifier,
            ]);
            $tenant = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($tenant) {
                return $tenant;
            }
        }

        // Fallback: If customer account number is provided, deduce tenant from customer ownership
        if (!empty($accountNo)) {
            $stmt = $db->prepare("SELECT t.* FROM customers c 
                JOIN tenants t ON t.tenant_id = c.tenant_id 
                LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                WHERE (c.customer_code = :q1 OR c.customer_id = :q2 OR c.phone = :q3 OR na.username = :q4)
                LIMIT 1");
            $stmt->execute([
                'q1' => $accountNo,
                'q2' => is_numeric($accountNo) ? (int)$accountNo : 0,
                'q3' => $accountNo,
                'q4' => $accountNo,
            ]);
            $tenant = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($tenant) {
                return $tenant;
            }
        }

        return null;
    }

    /**
     * Standard MFS Bill Inquiry API
     * GET/POST /api/paybill/inquiry
     * 
     * Called by bKash, Nagad, Rocket, Upay when customer enters their ID in MFS App.
     */
    public static function inquiry(): void {
        RateLimiter::enforce('paybill_inquiry', RateLimiter::getClientIp(), 30, 60);
        $rawInput = file_get_contents('php://input');
        $data = json_decode($rawInput, true) ?: [];
        if (empty($data)) {
            $data = $_REQUEST;
        }

        $accountNo = trim(
            $data['bill_account_number'] ?? 
            ($data['customer_id'] ?? 
            ($data['customer_code'] ?? 
            ($data['account_no'] ?? 
            ($data['account_number'] ?? 
            ($data['username'] ?? 
            ($data['phone'] ?? 
            ($data['q'] ?? 
            ($_GET['q'] ?? ''))))))))
        );

        if ($accountNo === '') {
            http_response_code(400);
            echo json_encode([
                'status' => '1001',
                'message' => 'Bill account number / Customer ID is required',
            ]);
            return;
        }

        $db = Database::getConnection();
        $tenant = self::resolveTenant($db, $data, '');
        if (!$tenant) {
            http_response_code(400);
            echo json_encode([
                'status' => '1002',
                'message' => 'Biller / ISP identifier (?isp=...) is required for bill inquiry.',
            ]);
            return;
        }

        $params = [
            'q1' => $accountNo,
            'q2' => is_numeric($accountNo) ? (int)$accountNo : 0,
            'q3' => $accountNo,
            'q4' => $accountNo,
            'tid' => (int)$tenant['tenant_id'],
        ];
        $tenantClause = "AND c.tenant_id = :tid";

        $sql = "SELECT c.*, t.tenant_name, t.tenant_code,
                       cs.customer_service_id, cs.expires_at, cs.status AS service_status,
                       ap.profile_name, ap.price,
                       na.username AS pppoe_username
                FROM customers c
                JOIN tenants t ON t.tenant_id = c.tenant_id
                LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                WHERE (c.customer_code = :q1 OR c.customer_id = :q2 OR c.phone = :q3 OR na.username = :q4)
                {$tenantClause}
                LIMIT 1";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $cust = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$cust) {
            http_response_code(404);
            echo json_encode([
                'status' => '2001',
                'message' => 'Customer account not found for account number: ' . $accountNo,
                'bill_account_number' => $accountNo,
            ]);
            return;
        }

        $cid = (int)$cust['customer_id'];
        $tid = (int)$cust['tenant_id'];

        // Query pending invoice due or package price
        $stmtDue = $db->prepare("SELECT COALESCE(SUM(balance_due), 0) FROM invoices 
            WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid')");
        $stmtDue->execute(['cid' => $cid, 'tid' => $tid]);
        $dueAmount = (float)$stmtDue->fetchColumn();

        $monthlyBill = (float)($cust['price'] ?? 500.00);
        $payableAmount = $dueAmount > 0 ? $dueAmount : $monthlyBill;

        // Current & Projected Expiry
        $currentExpires = $cust['expires_at'];
        $baseTime = $currentExpires ? strtotime($currentExpires) : time();
        if ($baseTime < time()) {
            $baseTime = time();
        }
        $newExpires = date('Y-m-d H:i:s', strtotime('+30 days', $baseTime));

        // Mask PII on unauthenticated public inquiry unless authenticated or signed with PAYBILL_WEBHOOK_SECRET
        $expectedSecret = trim((string)(getenv('PAYBILL_WEBHOOK_SECRET') ?: ''));
        $providedSecret = trim((string)($_SERVER['HTTP_X_PAYBILL_SECRET'] ?? $_SERVER['HTTP_X_WEBHOOK_SECRET'] ?? ''));
        $isSignedInquiry = ($expectedSecret !== '' && $providedSecret !== '' && hash_equals($expectedSecret, $providedSecret));
        if (!$isSignedInquiry) {
            require_once __DIR__ . '/../lib/AuthMiddleware.php';
            $isSignedInquiry = AuthMiddleware::getUser() !== null;
        }
        $displayName = (string)$cust['full_name'];
        $displayPhone = (string)$cust['phone'];
        if (!$isSignedInquiry) {
            $words = preg_split('/\s+/', trim($displayName)) ?: [];
            $displayName = implode(' ', array_map(fn($w) => mb_substr($w, 0, 1) . str_repeat('*', max(1, min(4, mb_strlen($w) - 1))), $words));
            $displayPhone = strlen($displayPhone) >= 6
                ? substr($displayPhone, 0, 3) . str_repeat('*', max(2, strlen($displayPhone) - 5)) . substr($displayPhone, -2)
                : '***';
        }

        http_response_code(200);
        echo json_encode([
            'status' => '0000',
            'message' => 'Bill inquiry successful',
            'biller_id' => $cust['tenant_code'],
            'tenant_name' => $cust['tenant_name'],
            'bill_account_number' => $cust['customer_code'] ?: (string)$cust['customer_id'],
            'customer_id' => (string)$cust['customer_id'],
            'customer_code' => (string)$cust['customer_code'],
            'customer_name' => $displayName,
            'username' => $cust['pppoe_username'] ?: $cust['customer_code'],
            'phone' => $displayPhone,
            'package_name' => $cust['profile_name'] ?: 'Broadband Internet',
            'bill_amount' => $monthlyBill,
            'due_amount' => $dueAmount,
            'total_payable' => $payableAmount,
            'bill_month' => date('F Y'),
            'due_date' => date('Y-m-t'),
            'current_expiry' => $currentExpires,
            'new_expiry' => $newExpires,
            'billing_status' => $cust['billing_status'],
            'account_status' => $cust['status'],
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    }

    /**
     * Standard MFS Bill Payment API
     * POST /api/paybill/payment
     * 
     * Called by bKash, Nagad, Rocket, Upay upon customer PIN confirmation.
     */
    public static function payment(): void {
        RateLimiter::enforce('paybill_payment', RateLimiter::getClientIp(), 20, 60);
        $rawInput = file_get_contents('php://input');

        // Security Gate: Require shared secret HMAC signature or API key (fail closed)
        $paybillSecret = trim((string)(getenv('PAYBILL_WEBHOOK_SECRET') ?: ($_ENV['PAYBILL_WEBHOOK_SECRET'] ?? '')));
        $providedSig = trim((string)($_SERVER['HTTP_X_PAYBILL_SIGNATURE'] ?? ($_SERVER['HTTP_X_WEBHOOK_SIGNATURE'] ?? '')));
        $providedKey = trim((string)($_SERVER['HTTP_X_API_KEY'] ?? ''));

        $sigValid = ($paybillSecret !== '' && $providedSig !== '' && hash_equals(hash_hmac('sha256', (string)$rawInput, $paybillSecret), $providedSig));
        $keyValid = ($paybillSecret !== '' && $providedKey !== '' && hash_equals($paybillSecret, $providedKey));
        if (!$sigValid && !$keyValid) {
            http_response_code(401);
            echo json_encode([
                'status' => '4001',
                'message' => 'Unauthorized paybill request: missing or invalid signature.',
            ]);
            return;
        }

        $data = json_decode($rawInput, true) ?: [];
        if (empty($data)) {
            $data = $_POST;
        }

        $accountNo = trim(
            $data['bill_account_number'] ?? 
            ($data['customer_id'] ?? 
            ($data['customer_code'] ?? 
            ($data['account_no'] ?? 
            ($data['account_number'] ?? 
            ($data['username'] ?? '')))))
        );

        $amount = (float)($data['amount'] ?? 0);
        $trxId = trim($data['trx_id'] ?? ($data['transaction_id'] ?? ($data['trxID'] ?? ($data['payment_id'] ?? ''))));
        $gateway = strtolower(trim($data['gateway'] ?? ($data['provider'] ?? 'paybill')));
        if ($gateway === 'paybill' || empty($gateway)) {
            $gateway = 'paybill';
        }

        if (empty($accountNo) || $amount <= 0) {
            http_response_code(400);
            echo json_encode([
                'status' => '1002',
                'message' => 'Invalid payment parameters. Account number and positive amount are required.',
            ]);
            return;
        }

        $finalTrxId = !empty($trxId) ? $trxId : ('TRX-PB-' . strtoupper(bin2hex(random_bytes(5))));
        $db = Database::getConnection();

        // 1. Resolve Tenant & Customer (tenant hint required to prevent cross-tenant collision)
        $tenant = self::resolveTenant($db, $data, $accountNo);
        if (!$tenant) {
            http_response_code(400);
            echo json_encode([
                'status' => '1002',
                'message' => 'Biller / ISP identifier is required for payment settlement',
            ]);
            return;
        }
        $tenantClause = "AND c.tenant_id = :tid";
        $params = [
            'q1' => $accountNo,
            'q2' => is_numeric($accountNo) ? (int)$accountNo : 0,
            'q3' => $accountNo,
            'q4' => $accountNo,
            'tid' => (int)$tenant['tenant_id'],
        ];

        $stmtCust = $db->prepare("SELECT c.*, t.tenant_name, t.tenant_code,
            cs.customer_service_id, cs.expires_at, cs.access_profile_id,
            na.username AS pppoe_username
            FROM customers c
            JOIN tenants t ON t.tenant_id = c.tenant_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE (c.customer_code = :q1 OR c.customer_id = :q2 OR c.phone = :q3 OR na.username = :q4)
            {$tenantClause}
            LIMIT 1");
        $stmtCust->execute($params);
        $cust = $stmtCust->fetch(PDO::FETCH_ASSOC);

        if (!$cust) {
            http_response_code(404);
            echo json_encode([
                'status' => '2001',
                'message' => 'Customer account not found for payment settlement',
            ]);
            return;
        }

        $customerId = (int)$cust['customer_id'];
        $tenantId = (int)$cust['tenant_id'];

        $isNested = $db->inTransaction();
        if (!$isNested) {
            $db->beginTransaction();
        }
        try {
            // 2. Transactional Idempotency Check with Row Lock (tenant-scoped)
            $stmtCheck = $db->prepare("SELECT transaction_id, amount FROM transactions WHERE tenant_id = :tid AND transaction_ref = :ref LIMIT 1 FOR UPDATE");
            $stmtCheck->execute(['tid' => $tenantId, 'ref' => $finalTrxId]);
            $existingTx = $stmtCheck->fetch(PDO::FETCH_ASSOC);
            if ($existingTx) {
                if (!$isNested) {
                    $db->commit();
                }
                http_response_code(200);
                echo json_encode([
                    'status' => '0000',
                    'message' => 'Payment already verified and credited previously.',
                    'trx_id' => $finalTrxId,
                    'amount' => (float)$existingTx['amount'],
                ]);
                return;
            }

            // 3. Find pending invoice with lock & validate payable amount
            $stmtInv = $db->prepare("SELECT invoice_id, balance_due, total_amount FROM invoices 
                WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue') 
                ORDER BY invoice_id ASC LIMIT 1 FOR UPDATE");
            $stmtInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $invRow = $stmtInv->fetch(PDO::FETCH_ASSOC);
            $invId = $invRow ? (int)$invRow['invoice_id'] : 0;

            $expectedDue = 0.0;
            if ($invRow) {
                $expectedDue = (float)($invRow['balance_due'] > 0 ? $invRow['balance_due'] : $invRow['total_amount']);
            } elseif (!empty($cust['access_profile_id'])) {
                $stPkg = $db->prepare("SELECT price FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid LIMIT 1");
                $stPkg->execute(['pid' => (int)$cust['access_profile_id'], 'tid' => $tenantId]);
                $expectedDue = (float)($stPkg->fetchColumn() ?: 0.0);
            }

            if ($expectedDue > 0 && ($amount + 0.01) < $expectedDue) {
                if (!$isNested && $db->inTransaction()) {
                    $db->rollBack();
                }
                http_response_code(422);
                echo json_encode([
                    'status' => '1003',
                    'message' => 'Payment amount is less than the required bill amount.',
                    'expected_amount' => round($expectedDue, 2),
                ]);
                return;
            }

            // Settle invoice if exists
            if ($invId > 0) {
                $db->prepare("UPDATE invoices SET status = 'paid', paid_amount = total_amount, balance_due = 0.00, payment_method = :pm, paid_at = NOW(), updated_at = NOW() WHERE invoice_id = :id")
                   ->execute(['pm' => $gateway, 'id' => $invId]);
            }

            // Extend customer subscription by 30 days
            $db->prepare("UPDATE customer_services 
                SET expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL 30 DAY),
                    status = 'active',
                    updated_at = NOW()
                WHERE customer_id = :cid AND tenant_id = :tid")
               ->execute(['cid' => $customerId, 'tid' => $tenantId]);

            // Reactivate customer status
            $db->prepare("UPDATE customers 
                SET status = 'active', billing_status = 'Paid', updated_at = NOW() 
                WHERE customer_id = :cid AND tenant_id = :tid")
               ->execute(['cid' => $customerId, 'tid' => $tenantId]);

            // Insert into transactions (Classified as Online Gateway Collection)
            $db->prepare("INSERT INTO transactions 
                (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description, metadata)
                VALUES (:tid, :cid, :ref, 'GATEWAY_PAYMENT', :amt, :method, 0, 'paybill', :desc, :meta)")
               ->execute([
                   'tid' => $tenantId,
                   'cid' => $customerId,
                   'ref' => $finalTrxId,
                   'amt' => $amount,
                   'method' => $gateway,
                   'desc' => strtoupper($gateway) . " MFS Paybill Payment (Ref: {$finalTrxId})",
                   'meta' => json_encode($data),
               ]);

            // Execute Multi-Tier Split atomically if invoice exists
            if ($invId > 0) {
                $splitService = new PaymentSplitService($db);
                $splitService->processCustomerPayment($invId, $amount, $gateway, ['trx_id' => $finalTrxId]);
            }

            if (!$isNested) {
                $db->commit();
            }
        } catch (\Throwable $e) {
            if (!$isNested && $db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Paybill transaction failed: ' . $e->getMessage());
            http_response_code(500);
            echo json_encode([
                'status' => '5001',
                'message' => 'Payment transaction failed. Please try again later.',
            ]);
            return;
        }

        // 4. Instant MikroTik router unblock / reactivation
        $mtMsg = 'Reconnected';
        try {
            $mtRes = MikrotikSyncService::renewCustomer($db, $customerId);
            if (!empty($mtRes['message'])) {
                $mtMsg = $mtRes['message'];
            }
        } catch (\Throwable $me) {
            error_log('Paybill MikroTik sync error: ' . $me->getMessage());
            $mtMsg = 'Mikrotik sync queued.';
        }

        if (!$isNested) {
            try {
                require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
                SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade($db, (int)$tenantId, null, 'paybill_renew');
            } catch (\Throwable $upgErr) {}
        }

        // Fetch updated expiry date
        $stmtExp = $db->prepare("SELECT expires_at FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
        $stmtExp->execute(['cid' => $customerId]);
        $newExpires = $stmtExp->fetchColumn();

        http_response_code(200);
        echo json_encode([
            'status' => '0000',
            'message' => 'Payment accepted and internet subscription renewed successfully',
            'biller_id' => $cust['tenant_code'],
            'customer_id' => (string)$cust['customer_code'],
            'customer_name' => $cust['full_name'],
            'trx_id' => $finalTrxId,
            'amount' => $amount,
            'new_expiry' => $newExpires,
            'mikrotik' => $mtMsg,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    }
}
