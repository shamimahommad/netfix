<?php
/**
 * Mugdho ISP SaaS - Customer Import Top-up, Invoice & Audit Log Helper
 * Shared across MikroTik PPPoE Import and Batch CSV/XLSX Import.
 */

require_once __DIR__ . '/HierarchySecurityService.php';
require_once __DIR__ . '/TenantSequenceService.php';
require_once __DIR__ . '/ActivityLogger.php';

class CustomerImportAuditHelper {
    /**
     * Format full display name for a user row.
     */
    public static function formatUserDisplayName(?array $u, string $fallback = 'Admin'): string {
        if (!$u) {
            return $fallback;
        }
        $full = trim((string)($u['first_name'] ?? '') . ' ' . (string)($u['last_name'] ?? ''));
        if ($full !== '') {
            return $full;
        }
        if (!empty($u['username'])) {
            return (string)$u['username'];
        }
        if (!empty($u['email'])) {
            return (string)$u['email'];
        }
        return $fallback;
    }

    /**
     * Resolve logged-in actor and top-up / collector user for the import operation.
     */
    public static function resolveActor(array $loggedUser, array $data, ?int $tenantId): array {
        $loggedUserId = (int)($loggedUser['user_id'] ?? 0);
        $loggedRow = HierarchySecurityService::getUser($loggedUserId) ?: $loggedUser;
        $loggedUserName = self::formatUserDisplayName($loggedRow, "User #{$loggedUserId}");
        $loggedUserRole = (string)($loggedRow['role'] ?? $loggedUser['role'] ?? 'admin');

        $requestedTopupId = !empty($data['topupByUserId'])
            ? (int)$data['topupByUserId']
            : (!empty($data['collectedBy']) ? (int)$data['collectedBy'] : $loggedUserId);

        $topupByUserId = $loggedUserId;
        $topupRow = $loggedRow;

        if ($requestedTopupId > 0 && $requestedTopupId !== $loggedUserId) {
            $cand = HierarchySecurityService::getUser($requestedTopupId);
            if ($cand && ($tenantId === null || (int)($cand['tenant_id'] ?? 0) === $tenantId)) {
                $topupByUserId = $requestedTopupId;
                $topupRow = $cand;
            }
        }

        return [
            'loggedUserId'   => $loggedUserId,
            'loggedUserName' => $loggedUserName,
            'loggedUserRole' => $loggedUserRole,
            'topupByUserId'  => $topupByUserId,
            'topupByName'    => self::formatUserDisplayName($topupRow, $loggedUserName),
            'topupByRole'    => (string)($topupRow['role'] ?? $loggedUserRole),
        ];
    }

    /**
     * Record initial invoice (when applicable), transaction, client task log, and activity log for one imported user.
     */
    public static function recordCustomerActivationAndLogs(PDO $db, array $ctx): array {
        $tenantId        = (int)$ctx['tenantId'];
        $customerId      = (int)$ctx['customerId'];
        $customerCode    = (string)($ctx['customerCode'] ?? '');
        $customerName    = (string)($ctx['customerName'] ?? '');
        $username        = (string)($ctx['username'] ?? '');
        $serviceId       = (int)($ctx['serviceId'] ?? 0);
        $packageId       = !empty($ctx['packageId']) ? (int)$ctx['packageId'] : null;
        $packagePrice    = (float)($ctx['packagePrice'] ?? 0.0);
        $effectiveExpiry = (string)($ctx['effectiveExpiry'] ?? '');
        $isExpired       = !empty($ctx['isExpired']);
        $billingStatus   = (string)($ctx['billingStatus'] ?? ($isExpired ? 'Expired' : 'Paid'));
        $importAs        = strtolower((string)($ctx['importAs'] ?? 'prepaid'));
        $generateInvoice = !empty($ctx['generateInvoice']);
        $invoiceMonth    = !empty($ctx['invoiceMonth']) ? (string)$ctx['invoiceMonth'] : date('Y-m');
        $chargedUserId   = !empty($ctx['chargedUserId']) ? (int)$ctx['chargedUserId'] : null;
        $actor           = $ctx['actor'];
        $sourceLabel     = (string)($ctx['sourceLabel'] ?? 'Import');

        $invNumber = null;
        $invCreated = false;
        $invStatus = null;

        // Create activation/top-up invoice when requested:
        // - For prepaid: only when the customer is NOT expired (active/topped-up up to expiry date)
        // - For postpaid: create paid invoice if active, pending if expired
        $shouldCreateInvoice = $generateInvoice && $packageId && ($importAs === 'postpaid' || !$isExpired);

        if ($shouldCreateInvoice) {
            $invNumber = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'invoice', 4);
            $invDate = ($importAs === 'postpaid' && $invoiceMonth !== '')
                ? date('Y-m-d', strtotime($invoiceMonth . '-01'))
                : date('Y-m-d');
            $invStatus = ($importAs === 'postpaid' && $isExpired) ? 'pending' : 'paid';
            $paidAmt = ($invStatus === 'paid') ? $packagePrice : 0.00;
            $balDue = ($invStatus === 'paid') ? 0.00 : $packagePrice;
            $paidAt = ($invStatus === 'paid') ? date('Y-m-d H:i:s') : null;
            $payMethod = ($invStatus === 'paid') ? 'cash' : null;
            $renewMode = ($invStatus === 'paid') ? 'IMPORT_TOPUP' : 'IMPORT_POSTPAID';

            $notes = "Import activation/top-up via {$sourceLabel} (Expiry: {$effectiveExpiry}) — Top-up By: {$actor['topupByName']}, Logged User: {$actor['loggedUserName']}";

            $stmtInv = $db->prepare("INSERT INTO invoices 
                (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date, status, subtotal, total_amount, paid_amount, balance_due, payment_method, paid_at, base_price, sell_price, collected_by, charged_user_id, renew_mode, notes, created_by, creator_id)
                VALUES (:tid, :cid, :sid, :inv_num, :inv_no, :inv_date, DATE_ADD(:inv_date_calc, INTERVAL 10 DAY), :status, :sub, :tot, :paid, :bal, :pmethod, :paid_at, :base, :sell, :coll, :chg, :rmode, :notes, :uid, :creator)");
            $stmtInv->execute([
                'tid'           => $tenantId,
                'cid'           => $customerId,
                'sid'           => $serviceId ?: null,
                'inv_num'       => $invNumber,
                'inv_no'        => $invNumber,
                'inv_date'      => $invDate,
                'inv_date_calc' => $invDate,
                'status'        => $invStatus,
                'sub'           => $packagePrice,
                'tot'           => $packagePrice,
                'paid'          => $paidAmt,
                'bal'           => $balDue,
                'pmethod'       => $payMethod,
                'paid_at'       => $paidAt,
                'base'          => $packagePrice,
                'sell'          => $packagePrice,
                'coll'          => $actor['topupByUserId'],
                'chg'           => $chargedUserId ?: $actor['topupByUserId'],
                'rmode'         => $renewMode,
                'notes'         => $notes,
                'uid'           => $actor['loggedUserId'],
                'creator'       => $actor['loggedUserId'],
            ]);
            $invCreated = true;

            if ($invStatus === 'paid' && $packagePrice > 0) {
                try {
                    $trxRef = 'TRX-IMP-' . strtoupper(bin2hex(random_bytes(4)));
                    $stmtTrx = $db->prepare("INSERT INTO transactions 
                        (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description, metadata)
                        VALUES (:tid, :cid, :ref, 'IMPORT_TOPUP', :amt, 'cash', :uid, :role, :coll, :descr, :meta)");
                    $stmtTrx->execute([
                        'tid'   => $tenantId,
                        'cid'   => $customerId,
                        'ref'   => $trxRef,
                        'amt'   => $packagePrice,
                        'uid'   => $actor['loggedUserId'],
                        'role'  => $actor['loggedUserRole'],
                        'coll'  => $actor['topupByUserId'],
                        'descr' => $notes,
                        'meta'  => json_encode([
                            'invoice_number'   => $invNumber,
                            'expiry_date'      => $effectiveExpiry,
                            'topup_by_user_id' => $actor['topupByUserId'],
                            'topup_by_name'    => $actor['topupByName'],
                            'logged_user_id'   => $actor['loggedUserId'],
                            'logged_user_name' => $actor['loggedUserName'],
                        ], JSON_UNESCAPED_UNICODE),
                    ]);
                } catch (Throwable $ignore) {}
            }
        }

        $logDescr = "Imported #{$customerCode} ({$customerName} / {$username}) via {$sourceLabel} [Status: {$billingStatus}, Expiry: {$effectiveExpiry}] — Top-up By: {$actor['topupByName']} | Logged User: {$actor['loggedUserName']}";
        if ($invCreated && $invNumber) {
            $logDescr .= " | Invoice #{$invNumber} (৳" . number_format($packagePrice, 2) . ")";
        }

        // Per-customer task log
        try {
            $stmtCtl = $db->prepare("INSERT INTO client_task_logs 
                (tenant_id, customer_id, action, description, status, created_by)
                VALUES (:tid, :cid, :act, :descr, 'completed', :uid)");
            $stmtCtl->execute([
                'tid'   => $tenantId,
                'cid'   => $customerId,
                'act'   => $isExpired ? 'customer_import' : 'customer_import_topup',
                'descr' => $logDescr,
                'uid'   => $actor['loggedUserId'],
            ]);
        } catch (Throwable $ignore) {}

        // Activity log entry attributed to the logged-in user
        ActivityLogger::log([
            'tenant_id'   => $tenantId,
            'user_id'     => $actor['loggedUserId'],
            'log_type'    => 'client_task',
            'action'      => $isExpired ? 'customer_import' : 'customer_import_topup',
            'module'      => 'customers',
            'target_id'   => (string)$customerId,
            'target_type' => 'customer',
            'description' => $logDescr,
            'metadata'    => [
                'customer_id'      => $customerId,
                'customer_code'    => $customerCode,
                'username'         => $username,
                'expiry_date'      => $effectiveExpiry,
                'billing_status'   => $billingStatus,
                'import_as'        => $importAs,
                'invoice_number'   => $invNumber,
                'invoice_status'   => $invStatus,
                'amount'           => $invCreated ? $packagePrice : 0,
                'topup_by_user_id' => $actor['topupByUserId'],
                'topup_by_name'    => $actor['topupByName'],
                'logged_user_id'   => $actor['loggedUserId'],
                'logged_user_name' => $actor['loggedUserName'],
            ],
        ]);

        return [
            'invoiceCreated' => $invCreated,
            'invoiceNumber'  => $invNumber,
        ];
    }

    /**
     * Record overall batch import summary log for the logged-in user.
     */
    public static function recordBatchSummaryLog(array $actor, int $tenantId, array $summary): void {
        $imported = (int)($summary['imported'] ?? 0);
        if ($imported <= 0) {
            return;
        }
        $invoiced = (int)($summary['invoiced'] ?? 0);
        $skipped = (int)($summary['skipped'] ?? 0);
        $sourceLabel = (string)($summary['sourceLabel'] ?? 'Import');
        $expiryLabel = !empty($summary['expiryLabel']) ? (string)$summary['expiryLabel'] : 'Per-row / Default';

        $descr = "Bulk imported {$imported} customer(s) via {$sourceLabel} ({$invoiced} activation/top-up invoice(s) in {$actor['topupByName']}'s name" . ($skipped > 0 ? ", {$skipped} skipped" : "") . ") — Logged User: {$actor['loggedUserName']}";

        ActivityLogger::log([
            'tenant_id'   => $tenantId,
            'user_id'     => $actor['loggedUserId'],
            'log_type'    => 'activity',
            'action'      => 'bulk_customer_import',
            'module'      => 'customers',
            'target_id'   => null,
            'target_type' => 'import_batch',
            'description' => $descr,
            'metadata'    => array_merge($summary, [
                'expiry_label'     => $expiryLabel,
                'topup_by_user_id' => $actor['topupByUserId'],
                'topup_by_name'    => $actor['topupByName'],
                'logged_user_id'   => $actor['loggedUserId'],
                'logged_user_name' => $actor['loggedUserName'],
            ]),
        ]);
    }
}
