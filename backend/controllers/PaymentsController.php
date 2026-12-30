<?php
/**
 * Mugdho ISP SaaS - Payments & Online Transactions Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';

class PaymentsController {
    public static function create(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_collect_payment');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $customerId = $data['customerId'] ?? null;
        $amount = (float)($data['amount'] ?? 0);
        $method = $data['paymentMethod'] ?? 'cash';
        $ref = $data['referenceNumber'] ?? ('TRX-' . date('YmdHis'));

        if (!$customerId || $amount <= 0) {
            Response::error('Customer ID and positive amount are required', 400);
        }

        HierarchySecurityService::canViewCustomer((int)$user['user_id'], (int)$customerId, $tenantId ? (int)$tenantId : null);

        $db = Database::getConnection();
        $db->beginTransaction();

        try {
            // Validate collector ID: if caller is Level > 0 (downline reseller/agent), they can only assign to themselves or their accessible downlines
            require_once __DIR__ . '/../lib/HierarchySecurityService.php';
            $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
            $collectorId = !empty($data['receivedByUserId']) ? (int)$data['receivedByUserId'] : (int)$user['user_id'];
            if ($callerLevel > 0 && $collectorId !== (int)$user['user_id']) {
                if (!HierarchySecurityService::canAccessUser((int)$user['user_id'], $collectorId)) {
                    $collectorId = (int)$user['user_id']; // Fallback safely to self
                }
            }

            // 1. Record Transaction
            $stmtTrx = $db->prepare("INSERT INTO transactions 
                (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description)
                VALUES (:tid, :cid, :ref, 'MANUAL_CASH', :amt, :method, :uid, :role, :coll, :notes)");
            $stmtTrx->execute([
                'tid' => $tenantId,
                'cid' => $customerId,
                'ref' => $ref,
                'amt' => $amount,
                'method' => $method,
                'uid' => $user['user_id'],
                'role' => $user['role'],
                'coll' => $collectorId,
                'notes' => $data['notes'] ?? 'Manual payment received',
            ]);
            $trxId = $db->lastInsertId();

            // 2. Adjust pending or partially-paid invoice if any
            $stmtInv = $db->prepare("SELECT * FROM invoices WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue') ORDER BY invoice_id ASC LIMIT 1 FOR UPDATE");
            $stmtInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $inv = $stmtInv->fetch(PDO::FETCH_ASSOC);

            // Financial Safeguard: Non-admin roles (Reseller, Sub-Reseller, Dealer, Agent)
            // cannot create unbacked cash receipts without a pending due invoice, and if they
            // collect cash on a non-prepaid invoice (e.g. ISP Credit Due or monthly generated due),
            // their wallet must fund the wholesale cost + multi-tier cascade atomically.
            if ($callerLevel > 0) {
                if (!$inv) {
                    $db->rollBack();
                    Response::error('No pending due invoice found for this customer. Use Renew or Wallet Top-Up instead.', 400);
                }

                $invRenewMode = strtoupper((string)($inv['renew_mode'] ?? ''));
                $invChargedUid = !empty($inv['charged_user_id']) ? (int)$inv['charged_user_id'] : 0;
                $invChargedUser = $invChargedUid > 0 ? HierarchySecurityService::getUser($invChargedUid) : null;
                $alreadyFundedByReseller = ($invRenewMode === 'RESELLER_CREDIT_DUE' || $invRenewMode === 'RESELLER_COLLECTED')
                    || ($invChargedUser && HierarchySecurityService::getHierarchyLevel((string)($invChargedUser['role'] ?? '')) > 0);

                if (!$alreadyFundedByReseller) {
                    $invRemainingDue = (float)$inv['balance_due'] > 0
                        ? (float)$inv['balance_due']
                        : (float)$inv['total_amount'];
                    if (($amount + 0.01) < $invRemainingDue) {
                        $db->rollBack();
                        Response::error(
                            'Full remaining due (৳' . number_format($invRemainingDue, 2) . ') is required to settle this invoice from your reseller panel.',
                            400
                        );
                    }

                    require_once __DIR__ . '/../lib/WalletLedgerService.php';
                    $svcId = !empty($inv['customer_service_id']) ? (int)$inv['customer_service_id'] : 0;
                    if ($svcId > 0) {
                        $csStmt = $db->prepare("SELECT cs.access_profile_id, ap.price FROM customer_services cs LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id WHERE cs.customer_service_id = :csid LIMIT 1");
                        $csStmt->execute(['csid' => $svcId]);
                    } else {
                        $csStmt = $db->prepare("SELECT cs.access_profile_id, ap.price FROM customer_services cs LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id WHERE cs.customer_id = :cid ORDER BY cs.customer_service_id DESC LIMIT 1");
                        $csStmt->execute(['cid' => $customerId]);
                    }
                    $csRow = $csStmt->fetch(PDO::FETCH_ASSOC);
                    $csStmt->closeCursor();

                    $pkgId = !empty($csRow['access_profile_id']) ? (int)$csRow['access_profile_id'] : 0;
                    $pkgPrice = !empty($csRow['price']) ? (float)$csRow['price'] : 0.0;

                    $actorDeduction = $invRemainingDue;
                    if ($pkgId > 0) {
                        $months = ($pkgPrice > 0 && $invRemainingDue > $pkgPrice)
                            ? max(1, (int)round($invRemainingDue / $pkgPrice))
                            : 1;
                        $cascadeRes = WalletLedgerService::rechargeWithMarginCascade(
                            (int)$user['user_id'],
                            (int)$customerId,
                            $pkgId,
                            (string)($inv['invoice_number'] ?? ''),
                            $tenantId ? (int)$tenantId : null,
                            $months,
                            null
                        );
                        $actorDeduction = (float)($cascadeRes['actor_deduction'] ?? $invRemainingDue);
                    } else {
                        WalletLedgerService::debit(
                            (int)$user['user_id'],
                            (int)$user['user_id'],
                            $invRemainingDue,
                            "Cash collection settlement for Inv #" . ($inv['invoice_number'] ?? $inv['invoice_id']) . " (Customer #{$customerId})",
                            $tenantId ? (int)$tenantId : null
                        );
                    }

                    $db->prepare("UPDATE invoices SET renew_mode = 'RESELLER_COLLECTED', charged_user_id = :chg, base_price = :base, collected_by = :coll WHERE invoice_id = :id")
                       ->execute([
                           'chg'  => (int)$user['user_id'],
                           'base' => $actorDeduction,
                           'coll' => $collectorId,
                           'id'   => $inv['invoice_id'],
                       ]);
                }
            }

            $invoiceData = null;
            if ($inv) {
                $newPaid = (float)$inv['paid_amount'] + $amount;
                $newDue = max(0, (float)$inv['total_amount'] - $newPaid);
                $newStatus = $newDue <= 0 ? 'paid' : 'partially_paid';

                if ($newStatus === 'paid') {
                    $csExpStmt = $db->prepare("SELECT expires_at FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
                    $csExpStmt->execute(['cid' => $customerId]);
                    $curCsExp = $csExpStmt->fetchColumn() ?: null;
                } else {
                    $curCsExp = null;
                }

                $stmtUpdInv = $db->prepare("UPDATE invoices SET paid_amount = :paid, balance_due = :due, status = :status, collected_by = COALESCE(collected_by, :coll), paid_at = IF(:st2 = 'paid', COALESCE(paid_at, NOW()), paid_at), previous_expire_date = COALESCE(previous_expire_date, :prev_exp), new_expire_date = COALESCE(new_expire_date, :new_exp) WHERE invoice_id = :id");
                $stmtUpdInv->execute([
                    'paid'     => $newPaid,
                    'due'      => $newDue,
                    'status'   => $newStatus,
                    'coll'     => $collectorId,
                    'st2'      => $newStatus,
                    'prev_exp' => $curCsExp,
                    'new_exp'  => $curCsExp,
                    'id'       => $inv['invoice_id'],
                ]);

                if ($newDue <= 0) {
                    $stmtDues = $db->prepare("SELECT COUNT(*) FROM invoices WHERE customer_id = :cid AND status IN ('pending', 'partially_paid') AND invoice_id != :inv_id AND balance_due > 0");
                    $stmtDues->execute(['cid' => (int)$customerId, 'inv_id' => (int)$inv['invoice_id']]);
                    $hasOtherDues = (int)$stmtDues->fetchColumn();
                    if ($hasOtherDues === 0) {
                        $stmtCust = $db->prepare("UPDATE customers SET billing_status = 'Paid' WHERE customer_id = :cid AND tenant_id = :tid");
                        $stmtCust->execute(['cid' => $customerId, 'tid' => $tenantId]);
                    }
                }

                // If settling a RESELLER_CREDIT_DUE invoice, reconcile customer negative credit balance
                // and reimburse reseller if an ISP Admin directly collected the payment.
                $invModeNow = strtoupper((string)($inv['renew_mode'] ?? ''));
                $invChargedNow = !empty($inv['charged_user_id']) ? (int)$inv['charged_user_id'] : 0;
                if ($invModeNow === 'RESELLER_CREDIT_DUE') {
                    require_once __DIR__ . '/../lib/CustomerWalletService.php';
                    CustomerWalletService::settleNegativeCreditBalanceOnPayment(
                        $db,
                        (int)$tenantId,
                        (int)$customerId,
                        $amount,
                        $ref,
                        "Credit due invoice #{$inv['invoice_number']} settled via {$method}"
                    );
                    if ($callerLevel === 0 && $invChargedNow > 0 && $invChargedNow !== (int)$user['user_id']) {
                        require_once __DIR__ . '/../lib/WalletLedgerService.php';
                        WalletLedgerService::topup(
                            $invChargedNow,
                            $invChargedNow,
                            $amount,
                            "Credit due customer #{$customerId} invoice #{$inv['invoice_number']} collected by Admin (Ref: {$ref})",
                            (int)$tenantId
                        );
                    }
                }

                $invoiceData = [
                    'invoiceId' => (string)$inv['invoice_id'],
                    'invoiceNumber' => $inv['invoice_number'],
                    'status' => $newStatus,
                    'balanceDue' => $newDue,
                ];
            }

            $db->commit();

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $user['user_id'] ?? null,
                    'log_type' => 'activity',
                    'action' => 'payment_collected',
                    'module' => 'billing',
                    'target_id' => (string)$customerId,
                    'target_type' => 'customer',
                    'description' => "Collected payment of ৳{$amount} via {$method} for customer #{$customerId}",
                    'metadata' => [
                        'customer_id' => $customerId,
                        'amount' => $amount,
                        'method' => $method,
                        'reference' => $ref,
                    ],
                ]);
            } catch (\Throwable $actErr) {}

            Response::json([
                'success' => true,
                'data' => [
                    'paymentId' => (string)$trxId,
                    'tenantId' => (string)$tenantId,
                    'customerId' => (string)$customerId,
                    'invoiceId' => $inv ? (string)$inv['invoice_id'] : null,
                    'amount' => $amount,
                    'paymentMethod' => $method,
                    'referenceNumber' => $ref,
                    'notes' => $data['notes'] ?? '',
                    'paymentDate' => date('Y-m-d'),
                    'createdAt' => date('c'),
                ],
                'invoice' => $invoiceData,
            ], 201);
        } catch (Throwable $e) {
            $db->rollBack();
            error_log('Payment recording failed: ' . $e->getMessage());
            Response::error('Payment recording failed. Please try again later.', 500);
        }
    }

    public static function onlineTransactions(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $callerId = (int)$user['user_id'];
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');
        $hasMerchantPerm = HierarchySecurityService::hasPermission($callerId, 'can_use_merchant_app');

        if (!$isLevel0 && !$hasMerchantPerm) {
            Response::error('Access denied: Administrator permissions required', 403);
            return;
        }

        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100000, (int)($_GET['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $statusFilter = strtolower(trim($_GET['status'] ?? 'all'));
        $gatewayFilter = strtolower(trim($_GET['gateway'] ?? 'all'));
        $typeFilter = strtolower(trim($_GET['type'] ?? 'all'));
        $popInCharge = !empty($_GET['popInCharge']) ? (int)$_GET['popInCharge'] : null;
        $dateFrom = !empty($_GET['dateFrom']) ? trim($_GET['dateFrom']) : null;
        $dateTo = !empty($_GET['dateTo']) ? trim($_GET['dateTo']) : null;
        $search = !empty($_GET['search']) ? trim($_GET['search']) : null;

        $where = ["pi.tenant_id = :tid"];
        $params = ['tid' => $tenantId];

        if (!$isLevel0) {
            $params['scope_uid'] = $callerId;
            $params['scope_uid2'] = $callerId;
            $params['scope_uid3'] = $callerId;
            $where[] = "(
                CAST(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.user_id')) AS UNSIGNED) = :scope_uid
                OR tr.collector_user_id = :scope_uid2
                OR tr.initiator_user_id = :scope_uid3
            )";
        } else {
            // Keep lower-tier Merchant App collections strictly private to the owning reseller/agent
            $where[] = "NOT (
                COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.source')), '') = 'merchant_app'
                AND LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.role')), u_meta.role, '')) IN ('reseller', 'sub_reseller', 'dealer', 'agent')
            )";
        }

        if ($statusFilter !== 'all' && $statusFilter !== '') {
            if ($statusFilter === 'success' || $statusFilter === 'paid') {
                $where[] = "(pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL))";
            } elseif ($statusFilter === 'failed') {
                $where[] = "(pi.status IN ('failed', 'cancelled') AND tr.transaction_id IS NULL)";
            } elseif ($statusFilter === 'pending') {
                $where[] = "(pi.status IN ('initiated', 'pending') AND tr.transaction_id IS NULL)";
            } elseif ($statusFilter === 'expired') {
                $where[] = "(pi.status IN ('expired', 'cancelled') AND tr.transaction_id IS NULL)";
            }
        }

        if ($gatewayFilter !== 'all' && $gatewayFilter !== '') {
            $where[] = "LOWER(pi.gateway) = :gw";
            $params['gw'] = $gatewayFilter;
        }

        if ($typeFilter !== 'all' && $typeFilter !== '') {
            if ($typeFilter === 'customer') {
                $where[] = "pi.customer_id IS NOT NULL";
            } elseif ($typeFilter === 'reseller' || $typeFilter === 'topup') {
                $where[] = "pi.customer_id IS NULL";
            }
        }

        if ($popInCharge) {
            $where[] = "(c.owner_id = :popInCharge OR CAST(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.user_id')) AS UNSIGNED) = :popInCharge)";
            $params['popInCharge'] = $popInCharge;
        }

        if ($dateFrom) {
            $where[] = "DATE(pi.created_at) >= :dateFrom";
            $params['dateFrom'] = $dateFrom;
        }

        if ($dateTo) {
            $where[] = "DATE(pi.created_at) <= :dateTo";
            $params['dateTo'] = $dateTo;
        }

        if ($search) {
            $where[] = "(pi.transaction_ref LIKE :s OR pi.gateway_payment_id LIKE :s OR JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.bank_trx_id')) LIKE :s OR JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.trxID')) LIKE :s OR JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.trxID')) LIKE :s OR c.full_name LIKE :s OR c.phone LIKE :s OR c.customer_code LIKE :s OR u_meta.username LIKE :s OR u_meta.first_name LIKE :s)";
            $params['s'] = "%{$search}%";
        }

        $whereSql = implode(' AND ', $where);

        $originalTrxExpr = "COALESCE(
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.bank_trx_id')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.trxID')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.trxID')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.bank_trx_id')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.bank_tran_id')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.sp_trx_id')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.trx_id')), ''),
            NULLIF(tr.transaction_ref, '')
        )";

        $trJoinRefExpr = "COALESCE(
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.bank_trx_id')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.trxID')), ''),
            NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.raw.trxID')), ''),
            NULLIF(pi.transaction_ref, ''),
            pi.gateway_payment_id
        )";

        $txSubquery = "SELECT tenant_id, transaction_ref,
                MAX(transaction_id) AS transaction_id,
                MAX(collector_user_id) AS collector_user_id,
                MAX(initiator_user_id) AS initiator_user_id
            FROM transactions
            WHERE tenant_id = " . (int)$tenantId . " AND transaction_type NOT IN ('REFUND', 'VOID', 'UNMATCHED_PAYMENT', 'IGNORED_PAYMENT')
            GROUP BY tenant_id, transaction_ref";

        // Count total matching (deduplicated per payment_intent row)
        $countStmt = $db->prepare("SELECT COUNT(*) FROM payment_intents pi
            LEFT JOIN customers c ON c.customer_id = pi.customer_id
            LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
            LEFT JOIN users u_meta ON u_meta.user_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.user_id')) AS UNSIGNED)
            LEFT JOIN ({$txSubquery}) tr ON tr.tenant_id = pi.tenant_id AND tr.transaction_ref = {$trJoinRefExpr}
            WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $matchedInvoiceNumberExpr = "CASE WHEN pi.invoice_id IS NULL AND pi.customer_id IS NOT NULL THEN (
                SELECT NULLIF(inv_m.invoice_number, '')
                FROM invoices inv_m
                WHERE inv_m.tenant_id = pi.tenant_id
                  AND inv_m.customer_id = pi.customer_id
                  AND (
                      (NULLIF({$originalTrxExpr}, '') IS NOT NULL AND inv_m.notes LIKE CONCAT('%', {$originalTrxExpr}, '%'))
                      OR (inv_m.status = 'paid' AND ABS(TIMESTAMPDIFF(SECOND, COALESCE(inv_m.paid_at, inv_m.updated_at, inv_m.created_at), pi.created_at)) <= 300)
                  )
                ORDER BY
                  (CASE WHEN NULLIF({$originalTrxExpr}, '') IS NOT NULL AND inv_m.notes LIKE CONCAT('%', {$originalTrxExpr}, '%') THEN 0 ELSE 1 END) ASC,
                  (CASE WHEN inv_m.paid_amount = pi.amount OR inv_m.total_amount = pi.amount THEN 0 ELSE 1 END) ASC,
                  inv_m.invoice_id DESC
                LIMIT 1
            ) ELSE NULL END";

        // Query paginated items
        $stmt = $db->prepare("SELECT 
            pi.id as paymentIntentId,
            COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.order_ref')), ''), pi.transaction_ref, pi.gateway_payment_id, CONCAT('PI-', pi.id)) as merchantInvoiceNumber,
            COALESCE(NULLIF(i.invoice_number, ''), {$matchedInvoiceNumberExpr}, CONCAT('#', pi.id)) as invoiceNumber,
            pi.invoice_id as invoiceId,
            pi.gateway as gateway,
            COALESCE({$originalTrxExpr}, pi.gateway_payment_id, pi.transaction_ref) as gatewayPaymentId,
            pi.amount,
            CASE 
                WHEN pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL) THEN 'PAID'
                WHEN pi.status IN ('failed', 'cancelled') THEN 'FAILED'
                WHEN pi.status = 'expired' THEN 'EXPIRED'
                ELSE 'PENDING'
            END as status,
            CASE 
                WHEN pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL) THEN 'Done'
                WHEN pi.status IN ('failed', 'cancelled', 'expired') THEN 'Failed'
                ELSE 'Pending'
            END as processed,
            COALESCE(
                NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.payment_method')), ''),
                NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.channel')), ''),
                CASE 
                    WHEN LOWER(pi.gateway) = 'bkash' THEN 'bKash'
                    WHEN LOWER(pi.gateway) = 'surjopay' OR LOWER(pi.gateway) = 'shurjopay' THEN 'Nagad'
                    WHEN LOWER(pi.gateway) = 'nagad' THEN 'Nagad'
                    WHEN LOWER(pi.gateway) = 'ssl' OR LOWER(pi.gateway) = 'sslcommerz' THEN 'Cards'
                    ELSE pi.gateway
                END
            ) as payType,
            0 as retry,
            COALESCE({$originalTrxExpr}, pi.gateway_payment_id) as bankTxn,
            pi.customer_id as customerId,
            COALESCE(
                NULLIF(c.full_name, ''),
                NULLIF(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.sender_name')), ''),
                NULLIF(TRIM(CONCAT(COALESCE(u_meta.first_name, ''), ' ', COALESCE(u_meta.last_name, ''))), ''),
                u_meta.username,
                'Subscriber / Topup'
            ) as payeeName,
            COALESCE(
                NULLIF(c.phone, ''),
                NULLIF(u_meta.phone, ''),
                '—'
            ) as payeeMobile,
            pi.created_at as createdAt,
            pi.created_at as reqTime,
            pi.created_at as updatedAt,
            CASE WHEN pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL) THEN pi.created_at ELSE NULL END as paidAt,
            CASE WHEN pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL) THEN pi.created_at ELSE NULL END as payTime
            FROM payment_intents pi
            LEFT JOIN customers c ON c.customer_id = pi.customer_id
            LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
            LEFT JOIN users u_meta ON u_meta.user_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.user_id')) AS UNSIGNED)
            LEFT JOIN invoices i ON i.invoice_id = pi.invoice_id
            LEFT JOIN ({$txSubquery}) tr ON tr.tenant_id = pi.tenant_id AND tr.transaction_ref = {$trJoinRefExpr}
            WHERE {$whereSql}
            ORDER BY pi.id DESC
            LIMIT :lim OFFSET :off");
        foreach ($params as $k => $v) {
            $stmt->bindValue(str_starts_with((string)$k, ':') ? $k : (':' . $k), $v);
        }
        $stmt->bindValue(':lim', (int)$limit, PDO::PARAM_INT);
        $stmt->bindValue(':off', (int)$offset, PDO::PARAM_INT);
        $stmt->execute();
        $items = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Overall Summary
        $stmtSum = $db->prepare("SELECT 
            SUM(CASE WHEN DATE(pi.created_at) = CURDATE() AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as today,
            SUM(CASE WHEN DATE(pi.created_at) = DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as yesterday,
            SUM(CASE WHEN pi.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as this_month,
            SUM(CASE WHEN pi.created_at >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01') AND pi.created_at < DATE_FORMAT(NOW(), '%Y-%m-01') AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as last_month,
            SUM(CASE WHEN pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL) THEN pi.amount ELSE 0 END) as filtered_total
            FROM payment_intents pi
            LEFT JOIN customers c ON c.customer_id = pi.customer_id
            LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
            LEFT JOIN users u_meta ON u_meta.user_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.user_id')) AS UNSIGNED)
            LEFT JOIN ({$txSubquery}) tr ON tr.tenant_id = pi.tenant_id AND tr.transaction_ref = {$trJoinRefExpr}
            WHERE {$whereSql}");
        $stmtSum->execute($params);
        $sum = $stmtSum->fetch(PDO::FETCH_ASSOC) ?: [];

        // Gateway-wise Summaries (grouped by gateway)
        $stmtSumByGw = $db->prepare("SELECT 
            LOWER(pi.gateway) as gateway,
            SUM(CASE WHEN DATE(pi.created_at) = CURDATE() AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as today,
            SUM(CASE WHEN DATE(pi.created_at) = DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as yesterday,
            SUM(CASE WHEN pi.created_at >= DATE_FORMAT(NOW(), '%Y-%m-01') AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as this_month,
            SUM(CASE WHEN pi.created_at >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01') AND pi.created_at < DATE_FORMAT(NOW(), '%Y-%m-01') AND (pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL)) THEN pi.amount ELSE 0 END) as last_month,
            SUM(CASE WHEN pi.status = 'completed' OR (pi.status != 'cancelled' AND tr.transaction_id IS NOT NULL) THEN pi.amount ELSE 0 END) as filtered_total
            FROM payment_intents pi
            LEFT JOIN customers c ON c.customer_id = pi.customer_id
            LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
            LEFT JOIN users u_meta ON u_meta.user_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(pi.metadata, '$.user_id')) AS UNSIGNED)
            LEFT JOIN ({$txSubquery}) tr ON tr.tenant_id = pi.tenant_id AND tr.transaction_ref = {$trJoinRefExpr}
            WHERE {$whereSql}
            GROUP BY LOWER(pi.gateway)");
        $stmtSumByGw->execute($params);
        $gwSums = $stmtSumByGw->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $gwSumMap = [];
        foreach ($gwSums as $row) {
            $gwSumMap[strtolower($row['gateway'])] = $row;
        }

        // Active/Configured gateways in payment_gateway_settings for tenant
        $stmtPg = $db->prepare("SELECT gateway, is_active FROM payment_gateway_settings WHERE tenant_id = :tid ORDER BY id ASC");
        $stmtPg->execute(['tid' => $tenantId]);
        $pgSettings = $stmtPg->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $gatewaysToShow = [];
        foreach ($pgSettings as $pg) {
            $gw = strtolower(trim($pg['gateway']));
            if (!empty($pg['is_active'])) {
                $gatewaysToShow[$gw] = true;
            }
        }

        // Also check if any gateways have transaction totals in payment_intents
        foreach ($gwSumMap as $gw => $row) {
            if ((float)($row['filtered_total'] ?? 0) > 0 || (float)($row['this_month'] ?? 0) > 0) {
                $gatewaysToShow[$gw] = true;
            }
        }

        // Fallback default if none active
        if (empty($gatewaysToShow)) {
            $gatewaysToShow['bkash'] = true;
        }

        $gatewaySummaries = [];
        foreach (array_keys($gatewaysToShow) as $gwCode) {
            $stats = $gwSumMap[$gwCode] ?? [];
            $gatewaySummaries[] = [
                'gateway' => $gwCode,
                'label' => ($gwCode === 'bkash' ? 'bKash' : ($gwCode === 'surjopay' || $gwCode === 'shurjopay' ? 'shurjopay' : ($gwCode === 'nagad' ? 'Nagad' : ($gwCode === 'ssl' || $gwCode === 'sslcommerz' ? 'SSLCommerz' : ucfirst($gwCode))))),
                'today' => (float)($stats['today'] ?? 0),
                'yesterday' => (float)($stats['yesterday'] ?? 0),
                'thisMonth' => (float)($stats['this_month'] ?? 0),
                'lastMonth' => (float)($stats['last_month'] ?? 0),
                'filteredTotal' => (float)($stats['filtered_total'] ?? 0),
            ];
        }

        // POP In Charge list for filter dropdown (Admin only)
        $popList = [];
        if ($isLevel0) {
            $stmtPops = $db->prepare("SELECT user_id, username, first_name, last_name, role FROM users WHERE tenant_id = :tid AND role IN ('staff', 'pop_in_charge', 'admin', 'isp_admin', 'manager', 'tenant_admin') ORDER BY username ASC");
            $stmtPops->execute(['tid' => $tenantId]);
            $popList = $stmtPops->fetchAll(PDO::FETCH_ASSOC) ?: [];
        }

        Response::json([
            'success' => true,
            'data' => [
                'items' => $items ?: [],
                'total' => $total,
                'summary' => [
                    'today' => (float)($sum['today'] ?? 0),
                    'yesterday' => (float)($sum['yesterday'] ?? 0),
                    'thisMonth' => (float)($sum['this_month'] ?? 0),
                    'lastMonth' => (float)($sum['last_month'] ?? 0),
                    'filteredTotal' => (float)($sum['filtered_total'] ?? 0),
                ],
                'gatewaySummaries' => $gatewaySummaries,
                'popList' => $popList,
            ],
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
            ],
        ]);
    }

    public static function merchantPayments(): void {
        self::onlineTransactions();
    }

    public static function createMerchantPayment(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = (int)(AuthMiddleware::getTenantId() ?? 0);
        if ($tenantId <= 0) {
            Response::error('Invalid tenant context', 400);
        }

        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');
        if (!$isLevel0) {
            Response::error('Access denied: Administrator permissions required', 403);
        }
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_collect_payment');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $gateway = strtolower(trim((string)($data['gateway'] ?? '')));
        $allowedGateways = ['bkash', 'nagad', 'aamarpay', 'ssl', 'sslcommerz', 'shurjopay', 'surjopay', 'bank', 'card'];
        if (!in_array($gateway, $allowedGateways, true)) {
            Response::error('Valid payment method / gateway is required', 400);
        }

        $amount = round((float)($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            Response::error('Positive payment amount is required', 400);
        }

        $transactionRef = trim((string)($data['transactionRef'] ?? ($data['trxId'] ?? '')));
        if ($transactionRef === '') {
            Response::error('Transaction ID / Reference is required', 400);
        }

        $customerId = !empty($data['customerId']) ? (int)$data['customerId'] : null;
        $senderName = trim((string)($data['senderName'] ?? ''));
        $notes = trim((string)($data['notes'] ?? ''));

        $db = Database::getConnection();

        // Prevent duplicate transaction reference
        $dupIntent = $db->prepare("SELECT id FROM payment_intents WHERE tenant_id = :tid AND (transaction_ref = :ref OR gateway_payment_id = :ref2) AND status = 'completed' LIMIT 1");
        $dupIntent->execute(['tid' => $tenantId, 'ref' => $transactionRef, 'ref2' => $transactionRef]);
        if ($dupIntent->fetch()) {
            Response::error("A completed payment with Transaction ID '{$transactionRef}' already exists.", 409);
        }

        if ($customerId) {
            $stmtC = $db->prepare("SELECT customer_id, full_name, phone FROM customers WHERE customer_id = :cid AND tenant_id = :tid LIMIT 1");
            $stmtC->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $cust = $stmtC->fetch(PDO::FETCH_ASSOC);
            if (!$cust) {
                Response::error('Selected customer was not found in this tenant.', 404);
            }
            if ($senderName === '') {
                $senderName = (string)($cust['full_name'] ?? '');
            }
        } elseif ($senderName === '') {
            Response::error('Please select a customer or enter a sender name.', 400);
        }

        $meta = [
            'user_id' => (int)$user['user_id'],
            'role' => $user['role'] ?? 'admin',
            'sender_name' => $senderName,
            'notes' => $notes,
            'manual_entry' => true,
            'channel' => strtoupper($gateway),
        ];

        $insIntent = $db->prepare("INSERT INTO payment_intents
            (tenant_id, customer_id, amount, gateway, gateway_payment_id, transaction_ref, status, metadata, created_at)
            VALUES (:tid, :cid, :amt, :gw, :gpid, :ref, 'initiated', :meta, NOW())");
        $insIntent->execute([
            'tid' => $tenantId,
            'cid' => $customerId,
            'amt' => $amount,
            'gw' => $gateway,
            'gpid' => $transactionRef,
            'ref' => $transactionRef,
            'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
        ]);
        $intentId = (int)$db->lastInsertId();

        if ($customerId) {
            require_once __DIR__ . '/../lib/PaymentGatewayService.php';
            $settle = PaymentGatewayService::processPaymentSuccess(
                $db,
                $tenantId,
                $gateway,
                $transactionRef,
                $transactionRef,
                $amount,
                $customerId,
                null,
                ['manual_merchant_entry' => true, 'notes' => $notes]
            );
            if (empty($settle['success'])) {
                $db->prepare("DELETE FROM payment_intents WHERE id = :id")->execute(['id' => $intentId]);
                Response::error($settle['message'] ?? 'Failed to settle merchant payment', 500);
            }
            Response::json([
                'success' => true,
                'message' => 'Merchant payment recorded and settled for customer.',
                'data' => [
                    'paymentIntentId' => (string)$intentId,
                    'trxID' => $transactionRef,
                    'amount' => $amount,
                ],
            ], 201);
            return;
        }

        // Non-customer merchant entry: mark intent completed directly
        $db->prepare("UPDATE payment_intents SET status = 'completed' WHERE id = :id")->execute(['id' => $intentId]);

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $tenantId,
                'user_id' => (int)$user['user_id'],
                'log_type' => 'activity',
                'action' => 'merchant_payment_added',
                'module' => 'billing',
                'target_id' => (string)$intentId,
                'target_type' => 'payment_intent',
                'description' => "Recorded manual {$gateway} merchant payment ৳{$amount} from {$senderName} (Ref: {$transactionRef})",
                'metadata' => ['intent_id' => $intentId, 'amount' => $amount, 'gateway' => $gateway],
            ]);
        } catch (Throwable $ignored) {}

        Response::json([
            'success' => true,
            'message' => 'Merchant payment recorded successfully.',
            'data' => [
                'paymentIntentId' => (string)$intentId,
                'trxID' => $transactionRef,
                'amount' => $amount,
            ],
        ], 201);
    }

    public static function customerPayments(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100000, (int)($_GET['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $callerId = (int)$user['user_id'];
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        $userId = !empty($_GET['userId']) ? (int)$_GET['userId'] : null;
        $createdBy = !empty($_GET['createdBy']) ? (int)$_GET['createdBy'] : (!empty($_GET['pop_in_charge']) ? (int)$_GET['pop_in_charge'] : null);
        $dateFrom = !empty($_GET['dateFrom']) ? trim($_GET['dateFrom']) : null;
        $dateTo = !empty($_GET['dateTo']) ? trim($_GET['dateTo']) : null;
        $method = !empty($_GET['method']) ? trim($_GET['method']) : null;
        $search = !empty($_GET['search']) ? trim($_GET['search']) : null;

        $where = ["t.tenant_id = :tid", "t.transaction_type NOT IN ('UNMATCHED_PAYMENT', 'IGNORED_PAYMENT')"];
        $params = ['tid' => $tenantId];

        if (!$isLevel0) {
            $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
            $userPath = '/' . trim($rawPath, '/') . '/';
            $params['scope_uid'] = $callerId;
            $params['scope_path_wildcard'] = $userPath . '%';
            $where[] = "(
                t.initiator_user_id = :scope_uid
                OR t.collector_user_id = :scope_uid
                OR u_init.hierarchy_path LIKE :scope_path_wildcard
                OR u_coll.hierarchy_path LIKE :scope_path_wildcard
            )";
        }

        if ($userId) {
            $where[] = "t.initiator_user_id = :userId";
            $params['userId'] = $userId;
        }

        if ($createdBy) {
            $where[] = "(t.collector_user_id = :createdBy OR u_coll.user_id = :createdBy)";
            $params['createdBy'] = $createdBy;
        }

        if ($dateFrom) {
            $where[] = "DATE(t.created_at) >= :dateFrom";
            $params['dateFrom'] = $dateFrom;
        }

        if ($dateTo) {
            $where[] = "DATE(t.created_at) <= :dateTo";
            $params['dateTo'] = $dateTo;
        }

        if ($method) {
            $where[] = "LOWER(t.method) = :method";
            $params['method'] = strtolower($method);
        }

        if ($search) {
            $where[] = "(t.transaction_ref LIKE :search OR t.description LIKE :search OR c.full_name LIKE :search OR c.customer_code LIKE :search)";
            $params['search'] = "%{$search}%";
        }

        $whereSql = implode(' AND ', $where);

        // Count total matching
        $countStmt = $db->prepare("SELECT COUNT(*) FROM transactions t 
            LEFT JOIN customers c ON c.customer_id = t.customer_id
            LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
            LEFT JOIN users u_init ON u_init.user_id = t.initiator_user_id
            LEFT JOIN users u_coll ON u_coll.user_id = t.collector_user_id
            WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        // Fetch paginated rows with dynamic running balance calculation
        $dataStmt = $db->prepare("SELECT 
            t.transaction_id,
            t.transaction_ref,
            t.transaction_type,
            t.amount,
            t.method,
            COALESCE(
                t.running_balance_after_transaction,
                (
                    SELECT SUM(CASE WHEN t2.transaction_type IN ('RENEW_DEBIT', 'DEBIT') THEN -t2.amount ELSE t2.amount END)
                    FROM transactions t2
                    WHERE t2.tenant_id = t.tenant_id
                      AND t2.transaction_type NOT IN ('UNMATCHED_PAYMENT', 'IGNORED_PAYMENT')
                      AND (
                          (t.initiator_user_id IS NOT NULL AND t2.initiator_user_id = t.initiator_user_id)
                          OR (t.initiator_user_id IS NULL AND t2.customer_id = t.customer_id)
                      )
                      AND t2.transaction_id <= t.transaction_id
                ),
                0.00
            ) as running_balance_after_transaction,
            t.description,
            t.created_at,
            c.customer_id as cust_id,
            c.full_name as customer_name,
            c.customer_code,
            na.username as pppoe_username,
            TRIM(CONCAT(COALESCE(u_owner.first_name, ''), ' ', COALESCE(u_owner.last_name, ''))) as owner_name,
            u_owner.username as owner_username,
            u_owner.role as owner_role,
            TRIM(CONCAT(COALESCE(u_init.first_name, ''), ' ', COALESCE(u_init.last_name, ''))) as initiator_name,
            u_init.username as initiator_username,
            TRIM(CONCAT(COALESCE(u_coll.first_name, ''), ' ', COALESCE(u_coll.last_name, ''))) as collector_name,
            u_coll.username as collector_username
            FROM transactions t
            LEFT JOIN customers c ON c.customer_id = t.customer_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
            LEFT JOIN users u_init ON u_init.user_id = t.initiator_user_id
            LEFT JOIN users u_coll ON u_coll.user_id = t.collector_user_id
            WHERE {$whereSql}
            ORDER BY t.transaction_id DESC
            LIMIT :lim OFFSET :off");
        foreach ($params as $k => $v) {
            $dataStmt->bindValue(str_starts_with((string)$k, ':') ? $k : (':' . $k), $v);
        }
        $dataStmt->bindValue(':lim', (int)$limit, PDO::PARAM_INT);
        $dataStmt->bindValue(':off', (int)$offset, PDO::PARAM_INT);
        $dataStmt->execute();
        $rows = $dataStmt->fetchAll();

        $dataRows = [];
        foreach ($rows as $r) {
            $isDebit = ($r['transaction_type'] === 'RENEW_DEBIT');
            $amount = (float)$r['amount'];
            $debit = $isDebit ? $amount : 0.0;
            $credit = $isDebit ? null : $amount;

            $method = strtolower($r['method'] ?: '');
            if (empty($method)) {
                if (stripos($r['description'], 'bkash') !== false) $method = 'bkash';
                elseif (stripos($r['description'], 'nagad') !== false) $method = 'nagad';
                elseif (stripos($r['description'], 'paybill') !== false) $method = 'paybill';
                elseif (stripos($r['description'], 'cash') !== false) $method = 'cash';
            }

            // 1. INITIATOR: How it happened (e.g. bKash PayBill, bKash, Nagad, User name)
            $initUser = !empty($r['initiator_name']) ? $r['initiator_name'] : (!empty($r['initiator_username']) ? $r['initiator_username'] : '');
            if ($method === 'paybill' || stripos($method, 'paybill') !== false) {
                $initName = 'bKash PayBill';
            } elseif ($method === 'bkash') {
                $initName = (!empty($initUser) && !in_array(strtolower($initUser), ['admin', 'saasadmin', 'system'])) ? "{$initUser} (bKash)" : 'bKash';
            } elseif ($method === 'nagad') {
                $initName = (!empty($initUser) && !in_array(strtolower($initUser), ['admin', 'saasadmin', 'system'])) ? "{$initUser} (Nagad)" : 'Nagad';
            } elseif ($method === 'rocket') {
                $initName = 'Rocket';
            } elseif ($method === 'upay') {
                $initName = 'Upay';
            } elseif ($method === 'cash') {
                $initName = !empty($initUser) ? "{$initUser} (Cash)" : 'Cash';
            } elseif ($method === 'ssl' || $method === 'sslcommerz') {
                $initName = 'SSLCommerz';
            } elseif ($method === 'surjopay' || $method === 'shurjopay') {
                $initName = 'shurjopay';
            } elseif (!empty($initUser)) {
                $initName = $initUser;
            } else {
                $initName = !empty($method) ? ucfirst($method) : 'Online';
            }

            // 2. POP IN-CHARGE: Under whom is this customer?
            $owner = !empty($r['owner_name']) ? $r['owner_name'] : (!empty($r['owner_username']) ? $r['owner_username'] : '');
            if (!empty($owner)) {
                $popName = $owner;
            } elseif (!empty($r['customer_code']) && $r['customer_code'] !== '—') {
                $popName = 'Head Office';
            } else {
                $popName = !empty($r['collector_name']) ? $r['collector_name'] : (!empty($r['collector_username']) ? $r['collector_username'] : 'Head Office');
            }

            // 3. DESCRIPTION: Customer ID, username or reseller name
            $desc = $r['description'];
            if (!empty($r['customer_code']) && $r['customer_code'] !== '—') {
                $uStr = !empty($r['pppoe_username']) ? " (User: {$r['pppoe_username']})" : '';
                $mStr = !empty($method) ? " via " . ucfirst($method) : '';
                if ($r['transaction_type'] === 'RENEW_DEBIT') {
                    $desc = "Customer Renew Debit: #{$r['customer_code']}{$uStr}";
                } elseif ($r['transaction_type'] === 'GATEWAY_PAYMENT' || $r['transaction_type'] === 'ONLINE_GATEWAY') {
                    $desc = "Customer Bill Received: #{$r['customer_code']}{$uStr}{$mStr}";
                } elseif ($r['transaction_type'] === 'MANUAL_CASH') {
                    $desc = "Customer Cash Payment: #{$r['customer_code']}{$uStr}";
                } else {
                    $desc = "Customer Payment: #{$r['customer_code']}{$uStr}{$mStr}";
                }
            } elseif ($r['transaction_type'] === 'UNMATCHED_PAYMENT') {
                $desc = "Unmatched Payment: " . ucfirst($method ?: 'MFS') . " - Ref " . $r['transaction_ref'];
            }

            $rawRef = $r['transaction_ref'] ?: (string)$r['transaction_id'];
            if (preg_match('/^TXG-\d{8}-/i', $rawRef)) {
                $trxId = (string)$r['transaction_id'];
            } else {
                $clean = preg_replace('/^(TRX[-_]RENEW|TRX[-_]BKASH|TEST[-_]UNMATCHED|BKASH|TRX|RCH|TOPUP|WT|TXG|TX)[-_]/i', '', $rawRef);
                $trxId = !empty($clean) ? $clean : (string)$r['transaction_id'];
            }

            $isRealUnmatched = (
                $r['transaction_type'] === 'UNMATCHED_PAYMENT'
                || (empty($r['cust_id']) && stripos((string)($r['description'] ?? ''), 'Unmatched') !== false)
            );

            $dataRows[] = [
                'ref' => $trxId,
                'trx_id' => $trxId,
                'ref_no' => $trxId,
                'initiator_name' => $initName,
                'collector_name' => $popName,
                'pop_name' => $popName,
                'pop_in_charge_name' => $popName,
                'debit' => $debit,
                'credit' => $credit,
                'balance' => (float)($r['running_balance_after_transaction'] ?? 0),
                'balance_after' => (float)($r['running_balance_after_transaction'] ?? 0),
                'created_at' => $r['created_at'],
                'description' => $desc,
                'customer_name' => $r['customer_name'] ?: '—',
                'customer_code' => $r['customer_code'] ?: '—',
                'method' => $r['method'] ?: '—',
                'transaction_id' => (int)$r['transaction_id'],
                'transaction_type' => $r['transaction_type'],
                'is_unmatched' => $isRealUnmatched,
            ];
        }

        Response::json([
            'success' => true,
            'total' => $total,
            'current_page' => $page,
            'per_page' => $limit,
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
            ],
            'data' => $dataRows,
        ]);
    }

    public static function rechargeHistory(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100000, (int)($_GET['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $callerId = (int)$user['user_id'];
        $role = strtolower($user['role'] ?? '');
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');

        $userId = !empty($_GET['userId']) ? (int)$_GET['userId'] : (!empty($_GET['initiator']) ? (int)$_GET['initiator'] : null);
        $popInCharge = !empty($_GET['createdBy']) ? (int)$_GET['createdBy'] : (!empty($_GET['pop_in_charge']) ? (int)$_GET['pop_in_charge'] : null);
        $dateFrom = !empty($_GET['dateFrom']) ? trim($_GET['dateFrom']) : null;
        $dateTo = !empty($_GET['dateTo']) ? trim($_GET['dateTo']) : null;
        $method = !empty($_GET['method']) ? trim($_GET['method']) : null;
        $search = !empty($_GET['search']) ? trim($_GET['search']) : null;

        $where = ["wt.tenant_id = :tid"];
        $params = ['tid' => $tenantId];

        // Downward hierarchy security scoping:
        // Level 0 (Admin) can see all wallet transactions in the tenant.
        // Reseller/Sub-reseller/Agent can only see their own wallet transactions or downlines' wallet transactions!
        if (!$isLevel0) {
            $rawPath = $user['hierarchy_path'] ?? "/{$callerId}/";
            $userPath = '/' . trim($rawPath, '/') . '/';
            $params['scope_uid'] = $callerId;
            $params['scope_path_wildcard'] = $userPath . '%';
            $where[] = "(wt.user_id = :scope_uid OR u_pop.hierarchy_path LIKE :scope_path_wildcard OR wt.created_by = :scope_uid)";
        }

        // Filter by Initiator (who created/initiated the transaction)
        if ($userId) {
            $where[] = "wt.created_by = :userId";
            $params['userId'] = $userId;
        }

        // Filter by POP In-Charge (whose wallet is affected)
        if ($popInCharge) {
            $where[] = "wt.user_id = :popInCharge";
            $params['popInCharge'] = $popInCharge;
        }

        // Date Range
        if ($dateFrom) {
            $where[] = "DATE(wt.created_at) >= :dateFrom";
            $params['dateFrom'] = $dateFrom;
        }
        if ($dateTo) {
            $where[] = "DATE(wt.created_at) <= :dateTo";
            $params['dateTo'] = $dateTo;
        }

        // Method filter (e.g. cash, bkash, nagad, system)
        if ($method) {
            $m = strtolower($method);
            if ($m === 'system') {
                $where[] = "(wt.reference_type = 'CUSTOMER_RECHARGE' OR LOWER(wt.description) LIKE '%system%')";
            } else {
                $where[] = "(LOWER(wt.description) LIKE :method OR LOWER(wt.reference_type) LIKE :method OR LOWER(wt.reference_id) LIKE :method)";
                $params['method'] = "%{$m}%";
            }
        }

        // Search text
        if ($search) {
            $where[] = "(wt.reference_id LIKE :search OR wt.description LIKE :search OR u_pop.username LIKE :search OR u_pop.first_name LIKE :search OR u_pop.last_name LIKE :search OR u_init.username LIKE :search OR u_init.first_name LIKE :search)";
            $params['search'] = "%{$search}%";
        }

        $whereSql = implode(' AND ', $where);

        // Count total matching
        $countStmt = $db->prepare("SELECT COUNT(*) FROM wallet_transactions wt
            LEFT JOIN users u_pop ON u_pop.user_id = wt.user_id
            LEFT JOIN users u_init ON u_init.user_id = wt.created_by
            WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        // Fetch paginated rows from wallet_transactions with customer, owner, pppoe, and invoice payment method
        $stmt = $db->prepare("SELECT 
            wt.transaction_id,
            wt.wallet_id,
            wt.user_id as pop_user_id,
            wt.type,
            wt.amount,
            wt.balance_before,
            wt.balance_after,
            wt.reference_type,
            wt.reference_id,
            wt.description,
            wt.created_by as initiator_user_id,
            wt.created_at,
            TRIM(CONCAT(COALESCE(u_pop.first_name, ''), ' ', COALESCE(u_pop.last_name, ''))) as pop_name,
            u_pop.username as pop_username,
            u_pop.role as pop_role,
            TRIM(CONCAT(COALESCE(u_init.first_name, ''), ' ', COALESCE(u_init.last_name, ''))) as initiator_name,
            u_init.username as initiator_username,
            u_init.role as initiator_role,
            wl.source_customer_id,
            wl.invoice_id as wl_invoice_id,
            c_wl.customer_id as wl_cid,
            c_wl.customer_code as wl_cust_code,
            c_wl.full_name as wl_cust_name,
            na_wl.username as wl_pppoe_username,
            c_wl.owner_id as wl_owner_id,
            u_wl_owner.username as wl_owner_username,
            TRIM(CONCAT(COALESCE(u_wl_owner.first_name, ''), ' ', COALESCE(u_wl_owner.last_name, ''))) as wl_owner_name,
            u_wl_owner.role as wl_owner_role,
            inv.payment_method as inv_payment_method,
            inv.invoice_number
            FROM wallet_transactions wt
            LEFT JOIN users u_pop ON u_pop.user_id = wt.user_id
            LEFT JOIN users u_init ON u_init.user_id = wt.created_by
            LEFT JOIN wallet_ledger wl ON wl.txn_group_id = wt.reference_id AND wl.user_id = wt.user_id
            LEFT JOIN customers c_wl ON c_wl.customer_id = wl.source_customer_id
            LEFT JOIN customer_network_accounts na_wl ON na_wl.customer_id = c_wl.customer_id
            LEFT JOIN users u_wl_owner ON u_wl_owner.user_id = c_wl.owner_id
            LEFT JOIN invoices inv ON inv.invoice_id = wl.invoice_id
            WHERE {$whereSql}
            ORDER BY wt.transaction_id DESC
            LIMIT :lim OFFSET :off");
        foreach ($params as $k => $v) {
            $stmt->bindValue(str_starts_with((string)$k, ':') ? $k : (':' . $k), $v);
        }
        $stmt->bindValue(':lim', (int)$limit, PDO::PARAM_INT);
        $stmt->bindValue(':off', (int)$offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Fallback for customer IDs mentioned in description but not in wallet_ledger
        $custIdsToFetch = [];
        foreach ($rows as $r) {
            if (empty($r['wl_cust_code'])) {
                if (preg_match('/customer #?(\d+)/i', $r['description'], $m)) {
                    $custIdsToFetch[] = $m[1];
                } elseif (preg_match('/Customer:\s*(\d+)/i', $r['description'], $m)) {
                    $custIdsToFetch[] = $m[1];
                }
            }
        }

        $fallbackCustomers = [];
        if (!empty($custIdsToFetch)) {
            $inClause = implode(',', array_map('intval', array_unique($custIdsToFetch)));
            $stmtCust = $db->query("SELECT c.customer_id, c.customer_code, c.full_name, c.owner_id,
                na.username as pppoe_username,
                u_owner.username as owner_username,
                TRIM(CONCAT(COALESCE(u_owner.first_name, ''), ' ', COALESCE(u_owner.last_name, ''))) as owner_name,
                u_owner.role as owner_role
                FROM customers c
                LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                LEFT JOIN users u_owner ON u_owner.user_id = c.owner_id
                WHERE c.customer_id IN ({$inClause}) OR c.customer_code IN ({$inClause})");
            while ($c = $stmtCust->fetch(PDO::FETCH_ASSOC)) {
                $fallbackCustomers[$c['customer_id']] = $c;
                $fallbackCustomers[$c['customer_code']] = $c;
            }
        }

        $dataRows = [];
        $sl = $offset + 1;
        foreach ($rows as $r) {
            $isDebit = ($r['type'] === 'debit');
            $amount = (float)$r['amount'];
            $debit = $isDebit ? $amount : 0.0;
            $credit = $isDebit ? null : $amount;

            // Resolve Customer Info
            $custCode = $r['wl_cust_code'] ?? '';
            $custName = $r['wl_cust_name'] ?? '';
            $pppoeUser = $r['wl_pppoe_username'] ?? '';
            $ownerName = $r['wl_owner_name'] ?? '';
            $ownerUname = $r['wl_owner_username'] ?? '';
            $ownerRole = $r['wl_owner_role'] ?? '';

            if (empty($custCode)) {
                if (preg_match('/customer #?(\d+)/i', $r['description'], $m) && isset($fallbackCustomers[$m[1]])) {
                    $fc = $fallbackCustomers[$m[1]];
                    $custCode = $fc['customer_code'];
                    $custName = $fc['full_name'];
                    $pppoeUser = $fc['pppoe_username'];
                    $ownerName = $fc['owner_name'];
                    $ownerUname = $fc['owner_username'];
                    $ownerRole = $fc['owner_role'];
                } elseif (preg_match('/Customer:\s*(\d+)/i', $r['description'], $m) && isset($fallbackCustomers[$m[1]])) {
                    $fc = $fallbackCustomers[$m[1]];
                    $custCode = $fc['customer_code'];
                    $custName = $fc['full_name'];
                    $pppoeUser = $fc['pppoe_username'];
                    $ownerName = $fc['owner_name'];
                    $ownerUname = $fc['owner_username'];
                    $ownerRole = $fc['owner_role'];
                }
            }

            // Resolve Payment Method
            $method = strtolower($r['inv_payment_method'] ?? '');
            if (empty($method)) {
                if (preg_match('/\[cash\]/i', $r['description']) || stripos($r['description'], 'cash') !== false) {
                    $method = 'cash';
                } elseif (stripos($r['description'], 'bkash') !== false || stripos($r['reference_id'], 'bkash') !== false) {
                    $method = 'bkash';
                } elseif (stripos($r['description'], 'nagad') !== false) {
                    $method = 'nagad';
                } elseif (stripos($r['description'], 'paybill') !== false) {
                    $method = 'paybill';
                }
            }

            // 1. INITIATOR: How was it done? (e.g. bKash PayBill, bKash, Nagad, Cash, Mango, STAR NETWORK)
            $initUser = !empty($r['initiator_name']) ? $r['initiator_name'] : (!empty($r['initiator_username']) ? $r['initiator_username'] : '');
            if ($method === 'paybill' || stripos($method, 'paybill') !== false) {
                $initName = 'bKash PayBill';
            } elseif ($method === 'bkash') {
                $initName = (!empty($initUser) && !in_array(strtolower($initUser), ['admin', 'saasadmin', 'system'])) ? "{$initUser} (bKash)" : 'bKash';
            } elseif ($method === 'nagad') {
                $initName = (!empty($initUser) && !in_array(strtolower($initUser), ['admin', 'saasadmin', 'system'])) ? "{$initUser} (Nagad)" : 'Nagad';
            } elseif ($method === 'rocket') {
                $initName = 'Rocket';
            } elseif ($method === 'upay') {
                $initName = 'Upay';
            } elseif ($method === 'cash') {
                $initName = !empty($initUser) ? "{$initUser} (Cash)" : 'Cash';
            } elseif ($method === 'ssl' || $method === 'sslcommerz') {
                $initName = 'SSLCommerz';
            } elseif ($method === 'surjopay' || $method === 'shurjopay') {
                $initName = 'shurjopay';
            } elseif (!empty($initUser)) {
                $initName = $initUser;
            } else {
                $initName = !empty($method) ? ucfirst($method) : 'Online';
            }

            // 2. POP IN-CHARGE: Under whom is this customer?
            if (!empty($ownerName)) {
                $popName = $ownerName;
            } elseif (!empty($ownerUname)) {
                $popName = $ownerUname;
            } elseif (!empty($custCode)) {
                $popName = 'Head Office';
            } else {
                // Reseller balance topup / opening balance / wallet adjustment
                $popName = !empty($r['pop_name']) ? $r['pop_name'] : (!empty($r['pop_username']) ? $r['pop_username'] : 'Head Office');
            }

            // 3. DESCRIPTION: Customer ID & Username or Reseller/Agent Name
            $refType = strtoupper($r['reference_type'] ?? '');
            if (!empty($custCode)) {
                $uStr = !empty($pppoeUser) ? " (User: {$pppoeUser})" : (!empty($custName) ? " (Name: {$custName})" : '');
                if ($refType === 'CUSTOMER_RECHARGE' || $refType === 'RENEW') {
                    $pkgStr = '';
                    if (preg_match('/\[Package:\s*([^\]]+)\]/i', $r['description'], $pm)) {
                        $pkgStr = " [{$pm[1]}]";
                    } elseif (preg_match('/\(Package:\s*([^\)]+)\)/i', $r['description'], $pm)) {
                        $pkgStr = " [{$pm[1]}]";
                    }
                    $durStr = '';
                    if (preg_match('/\((\d+\s*(?:Month|Day)\(s\))\)/i', $r['description'], $dm)) {
                        $durStr = " - {$dm[1]}";
                    }
                    $desc = "Customer Renew: #{$custCode}{$uStr}{$durStr}{$pkgStr}";
                } elseif ($refType === 'COMMISSION_MARGIN') {
                    $roleLabel = !empty($r['pop_role']) ? ucfirst(str_replace('_', ' ', $r['pop_role'])) : 'Reseller';
                    $desc = "{$roleLabel} Commission: Customer #{$custCode}{$uStr} Bill Payment";
                } elseif ($refType === 'CUSTOMER_PAYMENT') {
                    $invStr = '';
                    if (preg_match('/Inv #([A-Za-z0-9\-]+)/i', $r['description'], $im)) {
                        $invStr = " [Inv #{$im[1]}]";
                    }
                    $mStr = !empty($method) ? " via " . ($method === 'bkash' ? 'bKash' : ($method === 'paybill' ? 'bKash PayBill' : ucfirst($method))) : '';
                    $desc = "Customer Bill Received: #{$custCode}{$uStr}{$mStr}{$invStr}";
                } else {
                    $desc = "Customer Transaction: #{$custCode}{$uStr}";
                }
            } else {
                // Reseller / Agent self recharge / topup / transfer
                $resellerName = !empty($r['pop_name']) ? $r['pop_name'] : (!empty($r['pop_username']) ? $r['pop_username'] : 'Reseller');
                $resellerUname = !empty($r['pop_username']) ? " (User: {$r['pop_username']})" : '';
                $initRoleRaw = strtolower(trim((string)($r['initiator_role'] ?? '')));
                if ($initRoleRaw === 'saas_admin' || $initRoleRaw === 'super_admin' || $initRoleRaw === 'superadmin') {
                    $initDisp = 'Mugdho';
                } else {
                    $initDisp = !empty($r['initiator_name']) ? $r['initiator_name'] : (!empty($r['initiator_username']) ? $r['initiator_username'] : '');
                }

                if ($refType === 'TRANSFER_IN') {
                    $desc = "Fund Transfer Received: {$resellerName}{$resellerUname}" . (!empty($initDisp) ? " from {$initDisp}" : '');
                } elseif ($refType === 'TRANSFER_OUT') {
                    $desc = "Fund Transfer Sent: By {$initDisp}" . (!empty($resellerName) ? " to {$resellerName}{$resellerUname}" : '');
                } elseif ($refType === 'TOPUP') {
                    if (!empty($r['initiator_user_id']) && (int)$r['initiator_user_id'] === (int)($r['pop_user_id'] ?? 0)) {
                        $desc = "Reseller Self Recharge: {$resellerName}{$resellerUname}";
                    } else {
                        $desc = "Reseller Balance Topup: {$resellerName}{$resellerUname}" . (!empty($initDisp) ? " by {$initDisp}" : '');
                    }
                } elseif ($refType === 'OPENING_BALANCE') {
                    $desc = "Opening Balance: {$resellerName}{$resellerUname}";
                } elseif ($refType === 'MANUAL_DEBIT') {
                    $rawRemark = trim((string)($r['description'] ?? ''));
                    $cleanRemark = trim((string)preg_replace('/^\[[^\]]+\]\s*/', '', $rawRemark));
                    if ($cleanRemark !== '' && strcasecmp($cleanRemark, 'Manual Balance Debit') !== 0) {
                        $desc = $cleanRemark . (!empty($initDisp) ? " by {$initDisp}" : '');
                    } else {
                        $desc = "Balance Debit: {$resellerName}{$resellerUname}" . (!empty($initDisp) ? " by {$initDisp}" : '');
                    }
                } else {
                    $desc = "Reseller Transaction: {$resellerName}{$resellerUname} - " . $r['description'];
                }
            }

            $rawRef = $r['reference_id'] ?: (string)$r['transaction_id'];
            if (preg_match('/^TXG-\d{8}-/i', $rawRef)) {
                $trxId = (string)$r['transaction_id'];
            } else {
                $clean = preg_replace('/^(TRX[-_]RENEW|TRX[-_]BKASH|TEST[-_]UNMATCHED|BKASH|TRX|RCH|TOPUP|WT|TXG|TX)[-_]/i', '', $rawRef);
                $trxId = !empty($clean) ? $clean : (string)$r['transaction_id'];
            }

            $dataRows[] = [
                'sl' => $sl++,
                'ref' => $trxId,
                'trx_id' => $trxId,
                'ref_no' => $trxId,
                'initiator_name' => $initName,
                'pop_in_charge_name' => $popName,
                'pop_name' => $popName,
                'collector_name' => $popName,
                'debit' => $debit,
                'credit' => $credit,
                'balance' => (float)$r['balance_after'],
                'balance_after' => (float)$r['balance_after'],
                'created_at' => $r['created_at'],
                'description' => $desc,
            ];
        }

        Response::json([
            'success' => true,
            'total' => $total,
            'current_page' => $page,
            'per_page' => $limit,
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
            ],
            'data' => $dataRows,
        ]);
    }

    public static function bkashCallback(): void {
        Response::error('Legacy bKash callback endpoint is disabled; use signed gateway callback.', 410);
    }

    /**
     * GET /payments/unmatched
     * List all unmatched / suspense payments in this tenant
     */
    public static function unmatchedPayments(): void {
        $user = AuthMiddleware::requireStaffAuth();
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        $db = Database::getConnection();
        MerchantMfsService::ensureTables($db);

        $role = strtolower(trim((string)($user['role'] ?? '')));
        $isSaasUser = in_array($role, ['saas_admin', 'super_admin'], true);
        if ($role === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            SaasPermissionService::requireAny(['saas_view_finance', 'saas_manage_finance', 'saas_view_tenants']);
            $isSaasUser = true;
        }
        if (!$isSaasUser && !MerchantMfsService::canUseMerchantApp($user)) {
            Response::error('Forbidden: Access denied', 403);
        }
        $tenantId = (int)AuthMiddleware::getTenantId();
        if (!$isSaasUser && $tenantId <= 0) {
            Response::error('No ISP tenant context selected.', 400);
        }
        $callerId = (int)$user['user_id'];
        $isLevel0 = HierarchySecurityService::isIspAdmin($user);

        $scopeSql = $isLevel0
            ? "LOWER(COALESCE(e.receiver_role, u.role, t.initiator_role, 'isp_admin')) NOT IN ('reseller', 'sub_reseller', 'dealer', 'agent')"
            : 'COALESCE(e.receiver_user_id, t.collector_user_id) = :cuid';
        $params = [];
        $tenantSql = '';
        if ($tenantId > 0) {
            $tenantSql = "t.tenant_id = :tid";
            $params['tid'] = $tenantId;
        } elseif ($isSaasUser) {
            $tenantSql = "1=1";
        }
        if (!$isLevel0) {
            $params['cuid'] = $callerId;
        }

        $stmt = $db->prepare("SELECT
            t.transaction_id,
            t.tenant_id,
            t.transaction_ref,
            t.transaction_type,
            t.amount,
            t.method,
            t.description,
            t.metadata,
            t.created_at,
            t.customer_id,
            e.id AS event_id,
            e.payment_channel,
            e.source_type,
            e.sender_phone,
            e.raw_reference AS mfs_reference,
            e.unmatched_reason,
            COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.username, 'ISP Admin') AS receiver_name
            FROM transactions t
            LEFT JOIN merchant_mfs_events e ON e.transaction_id = t.transaction_id
            LEFT JOIN users u ON u.user_id = COALESCE(e.receiver_user_id, t.collector_user_id)
            WHERE {$tenantSql}
              AND (t.transaction_type = 'UNMATCHED_PAYMENT' OR (t.customer_id IS NULL AND t.description LIKE '%Unmatched%'))
              AND {$scopeSql}
            ORDER BY t.transaction_id DESC
            LIMIT 100");
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $data = array_map(function($r) {
            $meta = !empty($r['metadata']) ? json_decode($r['metadata'], true) : [];
            $rawRef = $r['mfs_reference'] ?? ($meta['reference'] ?? ($meta['payerReference'] ?? ($meta['ref'] ?? ($meta['customer_code'] ?? ''))));
            return [
                'transaction_id' => (int)$r['transaction_id'],
                'event_id' => !empty($r['event_id']) ? (int)$r['event_id'] : null,
                'transaction_ref' => $r['transaction_ref'],
                'amount' => (float)$r['amount'],
                'method' => $r['method'],
                'payment_channel' => $r['payment_channel'] ?? ($meta['payment_channel'] ?? 'merchant_payment'),
                'sender_phone' => $r['sender_phone'] ?? ($meta['sender_phone'] ?? ''),
                'raw_reference' => $rawRef,
                'reason' => $r['unmatched_reason'] ?? ($meta['unmatched_reason'] ?? 'no_reference'),
                'receiver_name' => $r['receiver_name'] ?? 'ISP Admin',
                'description' => $r['description'],
                'created_at' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'count' => count($data),
            'data' => $data,
        ]);
    }

    /**
     * POST /payments/assign-unmatched
     * Assigns an unmatched payment to a customer, checks reseller balance if needed, splits commissions & reactivates MikroTik
     */
    public static function assignUnmatched(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        $db = Database::getConnection();
        $tenantId = (int)AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $res = MerchantMfsService::assignEventToCustomer($db, $user, $tenantId, $data);
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Failed to assign payment.', (int)($res['statusCode'] ?? 400));
            return;
        }
        Response::json($res);
    }

    /**
     * POST /payments/ignore-unmatched
     */
    public static function ignoreUnmatched(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        $db = Database::getConnection();
        $tenantId = (int)AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $res = MerchantMfsService::ignoreEvent($db, $user, $tenantId, $data);
        if (empty($res['success'])) {
            Response::error($res['message'] ?? 'Failed to update unmatched payment.', (int)($res['statusCode'] ?? 400));
            return;
        }
        Response::json($res);
    }

    private static function findLinkedInvoiceForIntent(PDO $db, array $pi): ?array {
        $tid = (int)$pi['tenant_id'];
        if (!empty($pi['invoice_id'])) {
            $st = $db->prepare("SELECT * FROM invoices WHERE invoice_id = :iid AND tenant_id = :tid LIMIT 1");
            $st->execute(['iid' => (int)$pi['invoice_id'], 'tid' => $tid]);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            if ($row) return $row;
        }
        $cid = !empty($pi['customer_id']) ? (int)$pi['customer_id'] : 0;
        if ($cid <= 0) return null;

        $ref = trim((string)($pi['transaction_ref'] ?: $pi['gateway_payment_id'] ?: ''));
        if ($ref !== '') {
            $st = $db->prepare("SELECT * FROM invoices
                WHERE tenant_id = :tid AND customer_id = :cid AND status = 'paid' AND notes LIKE :lk
                ORDER BY invoice_id DESC LIMIT 1");
            $st->execute(['tid' => $tid, 'cid' => $cid, 'lk' => '%' . $ref . '%']);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            if ($row) return $row;
        }

        $st2 = $db->prepare("SELECT * FROM invoices
            WHERE tenant_id = :tid AND customer_id = :cid AND status = 'paid'
              AND ABS(paid_amount - :amt) < 0.05
              AND ABS(TIMESTAMPDIFF(SECOND, COALESCE(paid_at, created_at), :ptime)) <= 600
            ORDER BY invoice_id DESC LIMIT 1");
        $st2->execute([
            'tid' => $tid,
            'cid' => $cid,
            'amt' => (float)($pi['amount'] ?? 0),
            'ptime' => $pi['created_at'],
        ]);
        $row2 = $st2->fetch(PDO::FETCH_ASSOC);
        return $row2 ?: null;
    }

    /**
     * POST /payments/online/{id}/transfer
     * ISP Admin action to transfer a Merchant/Online payment (and its service validity) to any customer.
     */
    public static function transferOnlinePayment(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = (int)(AuthMiddleware::getTenantId() ?? 0);
        $role = strtolower(trim($user['role'] ?? ''));
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');
        if (!$isLevel0) {
            Response::error('Access denied. Only ISP administrators can transfer online payments.', 403);
            return;
        }

        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $targetInput = trim((string)($input['targetCustomer'] ?? $input['targetCustomerId'] ?? $input['customerId'] ?? ''));
        if ($targetInput === '') {
            Response::error('Target customer ID, code, or username is required.', 400);
            return;
        }

        require_once __DIR__ . '/BillingController.php';
        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $db = Database::getConnection();

        $piStmt = $db->prepare("SELECT * FROM payment_intents WHERE id = :id AND (tenant_id = :tid OR :tid2 = 0) LIMIT 1");
        $piStmt->execute(['id' => (int)$id, 'tid' => $tenantId, 'tid2' => $tenantId]);
        $pi = $piStmt->fetch(PDO::FETCH_ASSOC);
        if (!$pi) {
            Response::error('Payment record not found.', 404);
            return;
        }
        if (strtolower((string)($pi['status'] ?? '')) === 'cancelled') {
            Response::error('Cancelled payments cannot be transferred.', 400);
            return;
        }

        $effectiveTid = (int)($pi['tenant_id'] ?? $tenantId);
        $sourceCid = !empty($pi['customer_id']) ? (int)$pi['customer_id'] : 0;

        $tStmt = $db->prepare("SELECT c.*, na.username
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.tenant_id = :tid AND (c.customer_id = :cid OR c.customer_code = :code OR na.username = :uname)
            LIMIT 1");
        $tStmt->execute([
            'tid' => $effectiveTid,
            'cid' => ctype_digit($targetInput) ? (int)$targetInput : 0,
            'code' => $targetInput,
            'uname' => $targetInput,
        ]);
        $targetCust = $tStmt->fetch(PDO::FETCH_ASSOC);
        if (!$targetCust) {
            Response::error("Target customer '{$targetInput}' not found.", 404);
            return;
        }
        $targetCid = (int)$targetCust['customer_id'];
        if ($sourceCid > 0 && $targetCid === $sourceCid) {
            Response::error('Source customer and target customer cannot be the same.', 400);
            return;
        }

        $sourceRevert = ['isExpired' => false];
        $newTargetExp = null;
        $sourceOwnerId = 0;
        if ($sourceCid > 0) {
            $stSrcO = $db->prepare("SELECT owner_id FROM customers WHERE customer_id = :cid LIMIT 1");
            $stSrcO->execute(['cid' => $sourceCid]);
            $sourceOwnerId = (int)$stSrcO->fetchColumn();
        }
        $targetOwnerId = (int)($targetCust['owner_id'] ?? 0);
        $ownerChanged = ($sourceOwnerId !== $targetOwnerId);

        $db->beginTransaction();
        try {
            $inv = self::findLinkedInvoiceForIntent($db, $pi);
            $hadSplitLedger = false;
            if ($inv && $ownerChanged) {
                $hadSplitLedger = BillingController::reverseSplitLedgerForInvoice(
                    $db,
                    $effectiveTid,
                    (int)$inv['invoice_id'],
                    "XFER-PI-{$pi['id']}",
                    "Reversal prior to online payment #{$pi['id']} ownership transfer",
                    (int)$user['user_id']
                );
            }
            if ($sourceCid > 0) {
                $sourceRevert = BillingController::revertCustomerAfterInvoiceRemoval(
                    $db,
                    $sourceCid,
                    $inv ?: ['invoice_id' => 0, 'notes' => '1 Month']
                );
            }

            $addDays = $inv ? BillingController::parseInvoiceDurationDays($inv) : 30;
            $csStmt = $db->prepare("SELECT * FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
            $csStmt->execute(['cid' => $targetCid]);
            $targetCs = $csStmt->fetch(PDO::FETCH_ASSOC);

            $now = time();
            $targetPrevExp = $targetCs['expires_at'] ?? null;
            if ($targetCs) {
                $curExp = !empty($targetCs['expires_at']) ? strtotime((string)$targetCs['expires_at']) : false;
                $base = ($curExp && $curExp > $now) ? $curExp : $now;
                $newTargetExp = date('Y-m-d H:i:s', strtotime("+{$addDays} days", $base));
                $db->prepare("UPDATE customer_services SET expires_at = :exp, status = 'active', updated_at = NOW() WHERE customer_service_id = :sid")
                   ->execute(['exp' => $newTargetExp, 'sid' => $targetCs['customer_service_id']]);
            } else {
                $newTargetExp = date('Y-m-d H:i:s', strtotime("+{$addDays} days", $now));
            }

            $db->prepare("UPDATE customers SET status = 'active', billing_status = 'Paid', updated_at = NOW() WHERE customer_id = :cid")
               ->execute(['cid' => $targetCid]);

            $targetDisplay = trim((string)($targetCust['full_name'] ?? '')) ?: ($targetCust['username'] ?? $targetCust['customer_code']);
            $transferNote = " [Payment transferred to {$targetDisplay} (#{$targetCust['customer_code']}) by {$user['username']} on " . date('Y-m-d H:i') . "]";

            if ($inv) {
                $db->prepare("UPDATE invoices SET customer_id = :tcid, previous_expire_date = :pexp, new_expire_date = :nexp, notes = CONCAT(COALESCE(notes, ''), :note), updated_at = NOW() WHERE invoice_id = :iid")
                   ->execute([
                       'tcid' => $targetCid,
                       'pexp' => $targetPrevExp,
                       'nexp' => $newTargetExp,
                       'note' => $transferNote,
                       'iid' => (int)$inv['invoice_id'],
                   ]);
            }

            $meta = !empty($pi['metadata']) ? json_decode((string)$pi['metadata'], true) : [];
            if (!is_array($meta)) $meta = [];
            $meta['sender_name'] = $targetDisplay;
            $meta['transferred_by'] = $user['username'] ?? 'admin';
            $meta['transferred_at'] = date('Y-m-d H:i:s');

            $db->prepare("UPDATE payment_intents SET customer_id = :tcid, metadata = :meta WHERE id = :pid")
               ->execute([
                   'tcid' => $targetCid,
                   'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
                   'pid' => (int)$pi['id'],
               ]);

            $ref = trim((string)($pi['transaction_ref'] ?: $pi['gateway_payment_id'] ?: ''));
            if ($ref !== '') {
                $txWhere = $sourceCid > 0 ? "customer_id = :scid" : "customer_id IS NULL";
                $txUp = $db->prepare("UPDATE transactions SET customer_id = :tcid, description = CONCAT(COALESCE(description, ''), :note)
                    WHERE tenant_id = :tid AND transaction_ref = :ref AND {$txWhere}
                    ORDER BY transaction_id DESC LIMIT 1");
                $txBind = ['tcid' => $targetCid, 'note' => $transferNote, 'tid' => $effectiveTid, 'ref' => $ref];
                if ($sourceCid > 0) $txBind['scid'] = $sourceCid;
                $txUp->execute($txBind);

                try {
                    $db->prepare("UPDATE merchant_mfs_events SET matched_customer_id = :tcid, sender_name = :sname WHERE tenant_id = :tid AND trx_id = :trx")
                       ->execute(['tcid' => $targetCid, 'sname' => $targetDisplay, 'tid' => $effectiveTid, 'trx' => $ref]);
                } catch (\Throwable $ignore) {}
            }

            if ($hadSplitLedger && $inv) {
                require_once __DIR__ . '/../services/PaymentSplitService.php';
                $splitEngine = new PaymentSplitService($db);
                $splitAmt = (float)($pi['amount'] ?? $inv['paid_amount'] ?? $inv['total_amount']);
                if ($splitAmt > 0) {
                    $splitEngine->processCustomerPayment((int)$inv['invoice_id'], $splitAmt, (string)($pi['gateway'] ?: 'online_gateway'), [
                        'trx_id' => 'XFER-PI-RESPLIT-' . $pi['id'] . '-' . time(),
                        'tenant_id' => $effectiveTid,
                    ]);
                }
            }

            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            error_log('transferOnlinePayment error: ' . $e->getMessage());
            Response::error('Failed to transfer payment. Please try again later.', 500);
            return;
        }

        if ($sourceCid > 0 && !empty($sourceRevert['isExpired'])) {
            try { MikrotikSyncService::disableCustomer($db, $sourceCid, $effectiveTid); } catch (\Throwable $e) {}
        }
        try { MikrotikSyncService::enableCustomer($db, $targetCid); } catch (\Throwable $e) {}
        try {
            require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
            SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade(
                $db,
                (int)$effectiveTid,
                isset($user['user_id']) ? (int)$user['user_id'] : null,
                'online_payment_transfer'
            );
        } catch (\Throwable $upgErr) {}

        Response::json([
            'success' => true,
            'message' => "Payment transferred cleanly to {$targetDisplay} ({$targetCust['customer_code']}).",
            'data' => [
                'paymentIntentId' => (string)$pi['id'],
                'targetCustomerId' => (string)$targetCid,
                'targetCustomerName' => $targetDisplay,
                'newTargetExpiry' => $newTargetExp,
            ],
        ]);
    }

    /**
     * POST /payments/online/{id}/cancel
     * ISP Admin action to reverse/cancel a duplicate or mistaken online payment and revert customer expiry.
     */
    public static function cancelOnlinePayment(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = (int)(AuthMiddleware::getTenantId() ?? 0);
        $role = strtolower(trim($user['role'] ?? ''));
        $isLevel0 = (HierarchySecurityService::getHierarchyLevel($role) === 0 || $role === 'saas_admin');
        if (!$isLevel0) {
            Response::error('Access denied. Only ISP administrators can reverse online payments.', 403);
            return;
        }

        require_once __DIR__ . '/BillingController.php';
        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $db = Database::getConnection();

        $piStmt = $db->prepare("SELECT * FROM payment_intents WHERE id = :id AND (tenant_id = :tid OR :tid2 = 0) LIMIT 1");
        $piStmt->execute(['id' => (int)$id, 'tid' => $tenantId, 'tid2' => $tenantId]);
        $pi = $piStmt->fetch(PDO::FETCH_ASSOC);
        if (!$pi) {
            Response::error('Payment record not found.', 404);
            return;
        }
        if (strtolower((string)($pi['status'] ?? '')) === 'cancelled') {
            Response::error('This payment is already cancelled.', 400);
            return;
        }

        $effectiveTid = (int)($pi['tenant_id'] ?? $tenantId);
        $sourceCid = !empty($pi['customer_id']) ? (int)$pi['customer_id'] : 0;
        $revertResult = ['isExpired' => false];

        $db->beginTransaction();
        try {
            $inv = self::findLinkedInvoiceForIntent($db, $pi);
            if ($sourceCid > 0) {
                $revertResult = BillingController::revertCustomerAfterInvoiceRemoval(
                    $db,
                    $sourceCid,
                    $inv ?: ['invoice_id' => 0, 'notes' => '1 Month']
                );
            }

            if ($inv) {
                BillingController::reverseSplitLedgerForInvoice(
                    $db,
                    $effectiveTid,
                    (int)$inv['invoice_id'],
                    "CANCEL-PI-{$pi['id']}",
                    "Reversal for cancelled online payment #{$pi['id']}",
                    (int)$user['user_id']
                );
                $db->prepare("UPDATE invoices SET status = 'cancelled', paid_amount = 0.00, balance_due = 0.00, notes = CONCAT(COALESCE(notes, ''), :note), updated_at = NOW() WHERE invoice_id = :iid")
                   ->execute([
                       'note' => " [Reversed via Payments by {$user['username']} on " . date('Y-m-d H:i') . "]",
                       'iid' => (int)$inv['invoice_id'],
                   ]);
            }

            $db->prepare("UPDATE payment_intents SET status = 'cancelled' WHERE id = :pid")->execute(['pid' => (int)$pi['id']]);

            $ref = trim((string)($pi['transaction_ref'] ?: $pi['gateway_payment_id'] ?: ''));
            if ($ref !== '') {
                try {
                    $db->prepare("UPDATE global_gateway_ledger SET settlement_status = 'refunded', updated_at = NOW()
                        WHERE tenant_id = :tid AND gateway_trx_id = :trx AND settlement_status = 'pending'")
                       ->execute(['tid' => $effectiveTid, 'trx' => $ref]);
                } catch (\Throwable $ignore) {}

                $txWhere = $sourceCid > 0 ? "customer_id = :scid" : "customer_id IS NULL";
                $txDel = $db->prepare("DELETE FROM transactions
                    WHERE tenant_id = :tid AND transaction_ref = :ref AND transaction_type = 'GATEWAY_PAYMENT' AND {$txWhere}
                    ORDER BY transaction_id DESC LIMIT 1");
                $txBind = ['tid' => $effectiveTid, 'ref' => $ref];
                if ($sourceCid > 0) $txBind['scid'] = $sourceCid;
                $txDel->execute($txBind);

                try {
                    $remStmt = $db->prepare("SELECT COUNT(*) FROM payment_intents WHERE tenant_id = :tid AND (transaction_ref = :r1 OR gateway_payment_id = :r2) AND status = 'completed' AND id != :pid");
                    $remStmt->execute(['tid' => $effectiveTid, 'r1' => $ref, 'r2' => $ref, 'pid' => (int)$pi['id']]);
                    if ((int)$remStmt->fetchColumn() === 0) {
                        $db->prepare("UPDATE merchant_mfs_events SET status = 'ignored', unmatched_reason = 'reversed_by_admin' WHERE tenant_id = :tid AND trx_id = :trx")
                           ->execute(['tid' => $effectiveTid, 'trx' => $ref]);
                    }
                } catch (\Throwable $ignore) {}
            }

            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            error_log('cancelOnlinePayment error: ' . $e->getMessage());
            Response::error('Failed to reverse payment. Please try again later.', 500);
            return;
        }

        if ($sourceCid > 0 && !empty($revertResult['isExpired'])) {
            try { MikrotikSyncService::disableCustomer($db, $sourceCid, $effectiveTid); } catch (\Throwable $e) {}
        }

        Response::json([
            'success' => true,
            'message' => 'Payment reversed and customer service validity adjusted.',
        ]);
    }
}

