<?php
/**
 * Mugdho ISP SaaS - Automated Gateway Webhook & IPN Handler
 * 
 * Supports: bKash Tokenized, Nagad, SSLCommerz, SurjoPay, and Simulator IPNs.
 * Invokes PaymentSplitService to execute double-entry ledger margin splits atomically.
 */

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../services/PaymentSplitService.php';
require_once __DIR__ . '/../../lib/PaymentGatewayService.php';
require_once __DIR__ . '/../../lib/MikrotikSyncService.php';
require_once __DIR__ . '/../../lib/BkashSnsWebhookService.php';

try {
    $db = Database::getConnection();

    // 1. Read Payload
    $rawInput = file_get_contents('php://input');
    $payload = json_decode($rawInput, true);
    if (!is_array($payload)) {
        $payload = array_merge($_GET, $_POST);
    }

    // 1a. Handle bKash Merchant Webhook (AWS SNS: SubscriptionConfirmation / Notification / UnsubscribeConfirmation)
    if (BkashSnsWebhookService::isSnsRequest($payload, $_SERVER)) {
        $urlIspIdentifier = trim((string)(
            $_GET['isp_id']
            ?? $_GET['tenant_code']
            ?? $_GET['isp']
            ?? ($_SERVER['HTTP_X_ISP_ID'] ?? '')
        ));
        $urlTenantId = $urlIspIdentifier !== ''
            ? BkashSnsWebhookService::resolveTenantByIdentifier($db, $urlIspIdentifier)
            : null;

        if ($urlIspIdentifier !== '' && !$urlTenantId) {
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'Unknown ISP tenant identifier on webhook URL.',
            ]);
            exit;
        }

        $snsResult = BkashSnsWebhookService::processSnsWebhook($db, $payload, $urlTenantId);
        http_response_code((int)($snsResult['http_code'] ?? 200));
        echo json_encode($snsResult['body'] ?? ['success' => true]);
        exit;
    }

    // 2. Extract Identifier Parameters
    $gateway = strtolower(trim($payload['gateway'] ?? ($payload['channel'] ?? ($_GET['gateway'] ?? 'bkash'))));
    if ($gateway === 'sslcommerz') $gateway = 'ssl';

    $paymentId = trim($payload['paymentID'] ?? ($payload['payment_id'] ?? ($payload['order_id'] ?? ($payload['tran_id'] ?? ''))));
    $trxId     = trim($payload['trxID'] ?? ($payload['bank_tran_id'] ?? ($payload['transaction_id'] ?? ($payload['val_id'] ?? ''))));
    $status    = strtolower(trim($payload['status'] ?? ($payload['sp_massage'] ?? ($payload['transaction_status'] ?? ''))));
    $amount    = (float)($payload['amount'] ?? 0);
    $invoiceId = $payload['invoice_id'] ?? ($payload['invoice_no'] ?? null);
    $ref       = trim(
        $payload['reference'] 
        ?? ($payload['payerReference'] 
        ?? ($payload['merchantInvoiceNumber'] 
        ?? ($payload['ref'] 
        ?? ($payload['customer_id'] 
        ?? ($payload['customer_code'] 
        ?? ($payload['account_number'] 
        ?? ($payload['bill_account_number'] ?? '')))))))
    );
    if (empty($invoiceId) && !empty($ref)) {
        $invoiceId = $ref;
    }

    if (empty($paymentId) && empty($trxId) && empty($invoiceId) && empty($ref)) {
        $reqMethod = $_SERVER['REQUEST_METHOD'] ?? 'POST';
        if ($reqMethod === 'GET' || $reqMethod === 'HEAD') {
            http_response_code(200);
            if ($reqMethod === 'GET') {
                echo json_encode([
                    'success' => true,
                    'status' => 'ready',
                    'message' => 'Webhook endpoint is active and ready to receive HTTPS POST notifications.',
                ]);
            }
            exit;
        }
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Missing required payment identifiers (paymentID, trxID, reference, or invoice_id).'
        ]);
        exit;
    }

    // 3. Resolve Intent or Invoice
    $intent = null;
    if (!empty($paymentId) || !empty($trxId)) {
        $stmtIntent = $db->prepare("SELECT * FROM payment_intents 
            WHERE (gateway_payment_id = :gpid OR transaction_ref = :ref) 
            ORDER BY id DESC LIMIT 1");
        $stmtIntent->execute([
            'gpid' => $paymentId,
            'ref' => $trxId ?: $paymentId,
        ]);
        $intent = $stmtIntent->fetch(PDO::FETCH_ASSOC);
        $stmtIntent->closeCursor();
    }

    if ($intent && strtolower((string)($intent['status'] ?? '')) === 'completed') {
        http_response_code(200);
        echo json_encode([
            'success' => true,
            'already_processed' => true,
            'message' => 'Payment intent has already been completed.',
            'invoice_id' => $intent['invoice_id'] ?? null,
        ]);
        exit;
    }

    // 4. Resolve ISP / Tenant by Unique ISP ID Number (tenant_code, tenant_id, or URL parameter)
    $ispIdentifier = trim(
        $payload['isp_id'] 
        ?? $payload['tenant_code'] 
        ?? $payload['isp_code'] 
        ?? $payload['tenant_id'] 
        ?? $_GET['isp_id'] 
        ?? $_GET['tenant_code'] 
        ?? $_GET['isp'] 
        ?? ($_SERVER['HTTP_X_ISP_ID'] ?? '')
    );

    $tenantId = null;
    if (!empty($ispIdentifier)) {
        // Priority 1: Check by tenant_code (ISP unique numeric ID)
        $stmtTenantLookup = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_code = :code LIMIT 1");
        $stmtTenantLookup->execute(['code' => $ispIdentifier]);
        $foundTid = $stmtTenantLookup->fetchColumn();

        // Priority 2: Fallback to internal tenant_id or slug if not found by tenant_code
        if (!$foundTid) {
            $stmtTenantFallback = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_id = :tid OR tenant_slug = :slug LIMIT 1");
            $stmtTenantFallback->execute([
                'tid' => is_numeric($ispIdentifier) ? (int)$ispIdentifier : 0,
                'slug' => $ispIdentifier
            ]);
            $foundTid = $stmtTenantFallback->fetchColumn();
        }

        if ($foundTid) {
            $tenantId = (int)$foundTid;
        }
    }

    if ($intent && $tenantId && (int)$intent['tenant_id'] !== (int)$tenantId) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Tenant mismatch for payment intent.',
        ]);
        exit;
    }
    if (!$tenantId && $intent) {
        $tenantId = (int)$intent['tenant_id'];
    }
    if (!$tenantId && !empty($invoiceId)) {
        $stmtInvTid = $db->prepare("SELECT tenant_id FROM invoices WHERE (invoice_id = :id OR invoice_number = :no OR invoice_no = :no2) LIMIT 1");
        $stmtInvTid->execute(['id' => is_numeric($invoiceId) ? (int)$invoiceId : 0, 'no' => (string)$invoiceId, 'no2' => (string)$invoiceId]);
        $invTid = $stmtInvTid->fetchColumn();
        if ($invTid) {
            $tenantId = (int)$invTid;
        }
    }
    if (!$tenantId) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Unable to resolve tenant identifier for payment webhook.',
        ]);
        exit;
    }

    // Security Gate: Cryptographic HMAC signature verification OR server-to-server gateway verification
    $webhookSecret = trim((string)(getenv('WEBHOOK_SECRET') ?: ($_ENV['WEBHOOK_SECRET'] ?? '')));
    $providedSig = trim((string)($_SERVER['HTTP_X_WEBHOOK_SIGNATURE'] ?? ''));
    $hmacVerified = false;
    if ($webhookSecret !== '' && $providedSig !== '') {
        $expectedSig = hash_hmac('sha256', (string)$rawInput, $webhookSecret);
        $hmacVerified = hash_equals($expectedSig, $providedSig);
    }

    $gatewayVerified = false;
    $valId = trim((string)($payload['val_id'] ?? ($payload['valId'] ?? '')));
    $expectedAmt = $intent ? (float)$intent['amount'] : $amount;

    if (!$hmacVerified) {
        $settings = PaymentGatewayService::getGatewaySettings($db, (int)$tenantId, $gateway ?: 'bkash');
        if ($settings) {
            if ($gateway === 'bkash' && !empty($paymentId) && !empty($settings['app_key'])) {
                $vRes = PaymentGatewayService::bkashExecutePayment($settings, $paymentId);
                if (!empty($vRes['success']) && !empty($vRes['trxID'])) {
                    $vAmt = (float)($vRes['amount'] ?? 0);
                    if ($vAmt > 0 && ($expectedAmt <= 0 || abs($vAmt - $expectedAmt) <= 0.01)) {
                        $gatewayVerified = true;
                        $trxId = (string)$vRes['trxID'];
                        $amount = $vAmt;
                    }
                }
            } elseif ($gateway === 'surjopay' && !empty($paymentId)) {
                $vRes = PaymentGatewayService::surjopayVerifyOrder($settings, $paymentId);
                if (!empty($vRes['success']) && !empty($vRes['trxID'])) {
                    $vAmt = (float)($vRes['amount'] ?? 0);
                    if ($vAmt > 0 && ($expectedAmt <= 0 || abs($vAmt - $expectedAmt) <= 0.01)) {
                        $gatewayVerified = true;
                        $trxId = (string)$vRes['trxID'];
                        $amount = $vAmt;
                    }
                }
            } elseif ($gateway === 'ssl' && $valId !== '') {
                $vRes = PaymentGatewayService::sslValidatePayment($settings, $valId, $paymentId, $expectedAmt);
                if (!empty($vRes['success']) && !empty($vRes['trxID'])) {
                    $vAmt = (float)($vRes['amount'] ?? 0);
                    if ($vAmt > 0 && ($expectedAmt <= 0 || abs($vAmt - $expectedAmt) <= 0.01)) {
                        $gatewayVerified = true;
                        $trxId = (string)$vRes['trxID'];
                        $amount = $vAmt;
                    }
                }
            }
        }
    }

    if (!$hmacVerified && !$gatewayVerified) {
        http_response_code(401);
        echo json_encode([
            'success' => false,
            'message' => 'Webhook verification failed: invalid signature or unverified gateway transaction.',
        ]);
        exit;
    }

    $customerId = $intent && $intent['customer_id'] ? (int)$intent['customer_id'] : null;
    $resolvedInvoiceId = $intent && $intent['invoice_id'] ? (int)$intent['invoice_id'] : null;

    if (!$resolvedInvoiceId && !empty($invoiceId)) {
        // Priority A: Try finding invoice strictly within this tenant
        $stmtInvLookup = $db->prepare("SELECT invoice_id, tenant_id, customer_id, total_amount 
            FROM invoices WHERE (invoice_id = :id OR invoice_number = :no OR invoice_no = :no2)
            AND (tenant_id = :tid OR :tid2 = 0) LIMIT 1");
        $stmtInvLookup->execute([
            'id' => is_numeric($invoiceId) ? (int)$invoiceId : 0,
            'no' => (string)$invoiceId,
            'no2' => (string)$invoiceId,
            'tid' => $tenantId,
            'tid2' => $tenantId,
        ]);
        $invRow = $stmtInvLookup->fetch(PDO::FETCH_ASSOC);
        $stmtInvLookup->closeCursor();

        if ($invRow) {
            $resolvedInvoiceId = (int)$invRow['invoice_id'];
            $tenantId = (int)$invRow['tenant_id'];
            $customerId = (int)$invRow['customer_id'];
            if ($amount <= 0) {
                $amount = (float)$invRow['total_amount'];
            }
        }
    }

    // Priority B: If no invoice matched directly, search customer by Reference/Code within this tenant
    if (!$resolvedInvoiceId && !$customerId && !empty($ref)) {
        $stmtCustLookup = $db->prepare("SELECT c.customer_id, c.tenant_id, c.customer_code, c.full_name
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE (c.tenant_id = :tid OR :tid2 = 0)
              AND (c.customer_code = :q1 OR c.customer_id = :q2 OR c.phone = :q3 OR na.username = :q4)
            LIMIT 1");
        $stmtCustLookup->execute([
            'tid' => $tenantId,
            'tid2' => $tenantId,
            'q1' => $ref,
            'q2' => is_numeric($ref) ? (int)$ref : 0,
            'q3' => $ref,
            'q4' => $ref,
        ]);
        $custRow = $stmtCustLookup->fetch(PDO::FETCH_ASSOC);
        $stmtCustLookup->closeCursor();

        if ($custRow) {
            $customerId = (int)$custRow['customer_id'];
            $tenantId = (int)$custRow['tenant_id'];
        }
    }

    if (!$resolvedInvoiceId && $customerId) {
        // Find most recent pending/unpaid invoice
        $stmtFindInv = $db->prepare("SELECT invoice_id, total_amount, balance_due FROM invoices 
            WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue')
            ORDER BY invoice_id DESC LIMIT 1");
        $stmtFindInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $foundInv = $stmtFindInv->fetch(PDO::FETCH_ASSOC);
        $stmtFindInv->closeCursor();

        if ($foundInv) {
            $resolvedInvoiceId = (int)$foundInv['invoice_id'];
            if ($amount <= 0) {
                $amount = (float)($foundInv['balance_due'] > 0 ? $foundInv['balance_due'] : $foundInv['total_amount']);
            }
        }
    }

    // Security Gate: If customer or invoice does NOT belong to this tenant, record as UNMATCHED
    // Money is safely credited in merchant account, but another ISP's customer is NEVER falsely renewed!
    if (!$resolvedInvoiceId && !$customerId) {
        $finalTrxId = $trxId ?: ('TRX-UNMATCHED-' . strtoupper(bin2hex(random_bytes(4))));
        try {
            $stmtCheckTx = $db->prepare("SELECT transaction_id FROM transactions WHERE transaction_ref = :ref LIMIT 1");
            $stmtCheckTx->execute(['ref' => $finalTrxId]);
            if (!$stmtCheckTx->fetch()) {
                $db->prepare("INSERT INTO transactions 
                    (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description, metadata)
                    VALUES (:tid, NULL, :ref, 'UNMATCHED_PAYMENT', :amt, :method, 0, 'webhook', :desc, :meta)")
                   ->execute([
                       'tid' => $tenantId,
                       'ref' => $finalTrxId,
                       'amt' => $amount,
                       'method' => $gateway ?: 'bkash',
                       'desc' => strtoupper($gateway ?: 'MFS') . " Payment with Unmatched Reference '{$ref}' (TrxID: {$finalTrxId})",
                       'meta' => json_encode($payload),
                   ]);
            }
        } catch (\Throwable $txe) {
            error_log("Unmatched transaction log note: " . $txe->getMessage());
        }

        http_response_code(200);
        echo json_encode([
            'success' => true,
            'unmatched' => true,
            'message' => "Payment received in ISP merchant account, but reference '{$ref}' does not belong to any customer of this ISP. Logged as unmatched payment.",
            'trx_id' => $finalTrxId,
            'amount' => $amount,
            'tenant_id' => $tenantId,
            'reference' => $ref,
        ]);
        exit;
    }

    // 4. Verification Check: Explicitly reject failed/cancelled/pending statuses even if gateway reference exists
    $failedStatuses = ['failed', 'fail', 'cancelled', 'canceled', 'pending', 'expired', 'declined', 'rejected', 'error', 'invalid', 'initiated'];
    $successStatuses = ['success', 'completed', 'valid', 'validated', 'paid'];
    $isSuccess = !in_array($status, $failedStatuses, true) && (in_array($status, $successStatuses, true) || ($status === '' && ($gatewayVerified || $hmacVerified)));
    if (!$isSuccess) {
        http_response_code(200);
        echo json_encode([
            'success' => false,
            'message' => "Payment status is {$status}. No disbursement processed.",
            'invoice_id' => $resolvedInvoiceId,
        ]);
        exit;
    }

    $finalTrxId = $trxId ?: ('TRX-' . strtoupper($gateway ?: 'GW') . '-' . strtoupper(bin2hex(random_bytes(4))));

    $db->beginTransaction();
    try {
        if ($intent) {
            $lockIntent = $db->prepare("SELECT status FROM payment_intents WHERE id = :id LIMIT 1 FOR UPDATE");
            $lockIntent->execute(['id' => $intent['id']]);
            $curIntentStatus = strtolower((string)$lockIntent->fetchColumn());
            if ($curIntentStatus === 'completed') {
                $db->commit();
                http_response_code(200);
                echo json_encode([
                    'success' => true,
                    'already_processed' => true,
                    'message' => 'Payment intent has already been completed.',
                    'invoice_id' => $intent['invoice_id'] ?? null,
                ]);
                exit;
            }
        }

        // 4b. Replay Protection: Reject if this gateway transaction reference has already been settled
        $stmtReplay = $db->prepare("SELECT transaction_id FROM transactions WHERE transaction_ref = :ref AND tenant_id = :tid LIMIT 1 FOR UPDATE");
        $stmtReplay->execute(['ref' => $finalTrxId, 'tid' => $tenantId]);
        if ($stmtReplay->fetch()) {
            $db->commit();
            http_response_code(200);
            echo json_encode([
                'success' => true,
                'already_processed' => true,
                'message' => 'Transaction reference has already been processed.',
                'trx_id' => $finalTrxId,
                'invoice_id' => $resolvedInvoiceId,
            ]);
            exit;
        }

        // 4c. Validate paid amount against invoice due before settling
        $stmtInvAmt = $db->prepare("SELECT total_amount, balance_due, status FROM invoices WHERE invoice_id = :id AND tenant_id = :tid LIMIT 1 FOR UPDATE");
        $stmtInvAmt->execute(['id' => $resolvedInvoiceId, 'tid' => $tenantId]);
        $invDueRow = $stmtInvAmt->fetch(PDO::FETCH_ASSOC);
        $stmtInvAmt->closeCursor();
        if (!$invDueRow) {
            $db->rollBack();
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Invoice not found for tenant.']);
            exit;
        }
        $expectedDue = (float)($invDueRow['balance_due'] > 0 ? $invDueRow['balance_due'] : $invDueRow['total_amount']);
        if ($expectedDue > 0 && ($amount + 0.01) < $expectedDue) {
            $db->rollBack();
            http_response_code(422);
            echo json_encode([
                'success' => false,
                'message' => 'Payment amount is less than the invoice balance due.',
                'invoice_id' => $resolvedInvoiceId,
            ]);
            exit;
        }

        // 5. Invoke Multi-Tier Payment Split Engine
        $splitService = new PaymentSplitService($db);
        $splitResult = $splitService->processCustomerPayment(
            $resolvedInvoiceId,
            $amount,
            $gateway,
            [
                'payment_id' => $paymentId,
                'trx_id' => $finalTrxId,
                'tenant_id' => $tenantId,
                'raw_webhook' => $payload,
            ]
        );

        // 5b. Record in transactions table as online payment (atomic with first settlement)
        if (empty($splitResult['already_processed'])) {
            $stmtTrx = $db->prepare("INSERT INTO transactions 
                (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description, metadata)
                VALUES (:tid, :cid, :ref, 'GATEWAY_PAYMENT', :amt, :method, 0, 'webhook', :desc, :meta)");
            $stmtTrx->execute([
                'tid' => $tenantId,
                'cid' => $customerId ?: null,
                'ref' => $finalTrxId,
                'amt' => $amount,
                'method' => strtolower($gateway ?: 'webhook'),
                'desc' => strtoupper($gateway ?: 'ONLINE') . " Webhook / Paybill Payment (Ref: {$finalTrxId})",
                'meta' => json_encode($payload),
            ]);
        }

        // 6. Extend Customer Subscription in DB atomically on first settlement
        if ($customerId && empty($splitResult['already_processed'])) {
            $stmtCs = $db->prepare("UPDATE customer_services 
                SET expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL 30 DAY),
                    status = 'active',
                    updated_at = NOW()
                WHERE customer_id = :cid AND tenant_id = :tid");
            $stmtCs->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $stmtCs->closeCursor();

            $stmtCust = $db->prepare("UPDATE customers 
                SET status = 'active', billing_status = 'Paid', updated_at = NOW() 
                WHERE customer_id = :cid AND tenant_id = :tid");
            $stmtCust->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $stmtCust->closeCursor();
        }

        // 7. Update Payment Intent if found
        if ($intent) {
            $db->prepare("UPDATE payment_intents SET status = 'completed', metadata = :meta WHERE id = :id")
               ->execute([
                   'meta' => json_encode($payload),
                   'id' => $intent['id'],
               ]);
        }

        $db->commit();
    } catch (Throwable $whErr) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        error_log('Webhook atomic settlement error: ' . $whErr->getMessage());
        http_response_code(500);
        echo json_encode(['success' => false, 'message' => 'Payment settlement failed.']);
        exit;
    }

    // Post-commit MikroTik router sync (outside DB transaction)
    $mikrotikResult = null;
    if ($customerId && empty($splitResult['already_processed'])) {
        try {
            $mikrotikResult = MikrotikSyncService::renewCustomer($db, $customerId);
        } catch (Throwable $mke) {
            error_log('Webhook MikroTik renew error: ' . $mke->getMessage());
            $mikrotikResult = ['success' => false, 'message' => 'Router synchronization queued.'];
        }
    }

    // 8. Return Webhook Response
    http_response_code(200);
    echo json_encode([
        'success' => true,
        'message' => 'Webhook verified, payment split disbursed, and subscription renewed successfully.',
        'invoice_id' => $resolvedInvoiceId,
        'txn_group_id' => $splitResult['txn_group_id'] ?? null,
        'trx_id' => $finalTrxId,
        'total_paid' => $splitResult['total_paid'] ?? $amount,
        'total_disbursed' => $splitResult['total_disbursed'] ?? 0,
        'disbursements' => $splitResult['disbursements'] ?? [],
        'mikrotik' => $mikrotikResult,
    ]);
} catch (Throwable $e) {
    error_log('Webhook processing failed: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Webhook processing failed.',
    ]);
}

