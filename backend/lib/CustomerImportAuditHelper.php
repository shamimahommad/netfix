<?php
/**
 * Mugdho ISP SaaS - Customer Import Top-up, Invoice & Audit Log Helper
 * Shared across MikroTik PPPoE Import and Batch CSV/XLSX Import.
 */

require_once __DIR__ . '/HierarchySecurityService.php';
require_once __DIR__ . '/TenantSequenceService.php';
require_once __DIR__ . '/ActivityLogger.php';
require_once __DIR__ . '/WalletLedgerService.php';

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
    /**
     * Resolve the default active ISP admin user for a given tenant.
     * Never returns a saas_admin user so tenant customers/collections never belong to saas_admin.
     */
    public static function resolveTenantDefaultAdmin(PDO $db, int $tenantId): ?array {
        if ($tenantId <= 0) {
            return null;
        }
        $stmt = $db->prepare("
            SELECT user_id, tenant_id, role, role_level, hierarchy_path, first_name, last_name, username, email, status
            FROM users
            WHERE tenant_id = :tid
              AND status = 'active'
              AND LOWER(COALESCE(role, '')) <> 'saas_admin'
            ORDER BY
              CASE LOWER(COALESCE(role, ''))
                WHEN 'admin' THEN 1
                WHEN 'isp_admin' THEN 2
                WHEN 'tenant_admin' THEN 3
                WHEN 'super_admin' THEN 4
                WHEN 'manager' THEN 5
                ELSE 10
              END ASC,
              user_id ASC
            LIMIT 1
        ");
        $stmt->execute(['tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    }

    /**
     * Resolve the target owner for an imported or created ISP customer.
     * When saas_admin creates/imports on behalf of an ISP without choosing a reseller,
     * ownership falls back to the target ISP tenant's primary admin, never saas_admin.
     */
    public static function resolveTargetOwner(PDO $db, array $loggedUser, ?int $tenantId, ?int $requestedOwnerId = null): array {
        $loggedUserId = (int)($loggedUser['user_id'] ?? 0);
        $loggedRow = HierarchySecurityService::getUser($loggedUserId) ?: $loggedUser;
        $loggedRole = strtolower((string)($loggedRow['role'] ?? $loggedUser['role'] ?? 'admin'));

        $ownerRow = null;
        if ($requestedOwnerId !== null && $requestedOwnerId > 0) {
            $cand = HierarchySecurityService::getUser($requestedOwnerId);
            if ($cand && ($tenantId === null || (int)($cand['tenant_id'] ?? 0) === $tenantId)) {
                if (strtolower((string)($cand['role'] ?? '')) !== 'saas_admin') {
                    $ownerRow = $cand;
                }
            }
        }

        if (!$ownerRow && ($loggedRole === 'saas_admin' || ($requestedOwnerId !== null && $requestedOwnerId > 0)) && $tenantId !== null && $tenantId > 0) {
            $ownerRow = self::resolveTenantDefaultAdmin($db, $tenantId);
        }

        if (!$ownerRow) {
            $ownerRow = $loggedRow;
        }

        $ownerId = (int)($ownerRow['user_id'] ?? $loggedUserId);
        return [
            'ownerId'    => $ownerId,
            'ownerUser'  => $ownerRow,
            'ownerRole'  => (string)($ownerRow['role'] ?? 'admin'),
            'ownerLevel' => (int)($ownerRow['role_level'] ?? 100),
            'ownerPath'  => (string)($ownerRow['hierarchy_path'] ?? "/{$ownerId}/"),
        ];
    }

    /**
     * Resolve whether a non-admin / hierarchy wallet user is charged for import.
     * Wallet deduction happens ONLY when "Top-up / Activated By" is a non-admin user (Level > 0).
     * When Admin is selected as "Top-up / Activated By", Admin activates/tops up without deducting reseller wallet.
     */
    public static function resolveWalletActorId(array $actor, ?int $chargedUserId = null): int {
        $topupRole = (string)($actor['topupByRole'] ?? 'admin');
        if (HierarchySecurityService::getHierarchyLevel($topupRole) > 0 && !empty($actor['topupByUserId'])) {
            return (int)$actor['topupByUserId'];
        }
        return 0;
    }

    public static function resolveActor(array $loggedUser, array $data, ?int $tenantId, ?PDO $db = null): array {
        $loggedUserId = (int)($loggedUser['user_id'] ?? 0);
        $loggedRow = HierarchySecurityService::getUser($loggedUserId) ?: $loggedUser;
        $loggedUserName = self::formatUserDisplayName($loggedRow, "User #{$loggedUserId}");
        $loggedUserRole = (string)($loggedRow['role'] ?? $loggedUser['role'] ?? 'admin');
        $isSaasAdmin = strtolower($loggedUserRole) === 'saas_admin';

        $requestedTopupId = !empty($data['topupByUserId'])
            ? (int)$data['topupByUserId']
            : (!empty($data['collectedBy']) ? (int)$data['collectedBy'] : 0);

        $topupByUserId = $loggedUserId;
        $topupRow = $loggedRow;

        // If saas_admin is importing for an ISP tenant, default top-up actor to the ISP's primary admin.
        if ($isSaasAdmin && $db !== null && $tenantId !== null && $tenantId > 0) {
            $tenantAdmin = self::resolveTenantDefaultAdmin($db, $tenantId);
            if ($tenantAdmin) {
                $topupByUserId = (int)$tenantAdmin['user_id'];
                $topupRow = $tenantAdmin;
            }
        }

        if ($requestedTopupId > 0 && $requestedTopupId !== $loggedUserId) {
            $cand = HierarchySecurityService::getUser($requestedTopupId);
            if ($cand && ($tenantId === null || (int)($cand['tenant_id'] ?? 0) === $tenantId)) {
                if (strtolower((string)($cand['role'] ?? '')) !== 'saas_admin') {
                    $topupByUserId = $requestedTopupId;
                    $topupRow = $cand;
                }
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

        // Resolve if a non-admin / hierarchy wallet user (reseller, sub-reseller, dealer, agent)
        // is responsible via "Top-up / Activated By" or "Import To Reseller".
        $walletActorId = self::resolveWalletActorId($actor, $chargedUserId);
        $deductResellerBalance = !array_key_exists('deductResellerBalance', $ctx) || !empty($ctx['deductResellerBalance']);
        $zeroAmountImport = array_key_exists('zeroAmountImport', $ctx)
            ? (bool)$ctx['zeroAmountImport']
            : ($walletActorId === 0);

        $rechargeDays = 0;
        $daysParam = null;
        $monthsParam = 1;
        $invAmount = 0.00;
        $invBase = 0.00;
        $rechargeRef = null;
        $importDaysInMonth = 30;

        if (!$zeroAmountImport) {
            if (!$isExpired && $effectiveExpiry !== '') {
                $todayTs = strtotime(date('Y-m-d') . ' 00:00:00');
                $expTs   = strtotime(date('Y-m-d', strtotime($effectiveExpiry)) . ' 00:00:00');
                $diffDays = (int)round(($expTs - $todayTs) / 86400);
                $rechargeDays = max(1, $diffDays);
                require_once __DIR__ . '/BillingCronService.php';
                $importExpiryMode = BillingCronService::getExpiryMode($tenantId);
                $importDaysInMonth = ($importExpiryMode === 'calendar_month') ? (int)date('t', $todayTs) : 30;
                if ($rechargeDays >= ($importDaysInMonth - 1) && $rechargeDays <= ($importDaysInMonth + 1)) {
                    $daysParam = null;
                    $monthsParam = 1;
                    $invAmount = round($packagePrice, 2);
                } else {
                    $daysParam = $rechargeDays;
                    $monthsParam = 1;
                    $invAmount = round(($packagePrice / $importDaysInMonth) * $rechargeDays, 2);
                }
            } elseif ($importAs === 'postpaid') {
                $invAmount = round($packagePrice, 2);
            }
            $invBase = $invAmount;
        }

        $shouldCreateInvoice = $generateInvoice && $packageId && ($zeroAmountImport || $importAs === 'postpaid' || !$isExpired);
        if ($shouldCreateInvoice) {
            $invNumber = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'invoice', 4);
        }

        // Deduct pro-rated balance from the selected non-admin / reseller wallet when active
        if (!$zeroAmountImport && $walletActorId > 0 && $packageId && !$isExpired && ($importAs === 'prepaid' || $deductResellerBalance)) {
            $rechargeRes = WalletLedgerService::rechargeWithMarginCascade(
                $walletActorId,
                $customerId,
                $packageId,
                $invNumber,
                $tenantId,
                $monthsParam,
                $daysParam,
                $importDaysInMonth
            );
            $rechargeRef = $rechargeRes['recharge_ref'] ?? null;
            if (isset($rechargeRes['actor_deduction'])) {
                $invBase = (float)$rechargeRes['actor_deduction'];
            }
        }

        if ($shouldCreateInvoice) {
            $invDate = ($importAs === 'postpaid' && $invoiceMonth !== '')
                ? date('Y-m-d', strtotime($invoiceMonth . '-01'))
                : date('Y-m-d');

            if ($zeroAmountImport) {
                $invStatus = 'paid';
                $paidAmt   = 0.00;
                $balDue    = 0.00;
                $paidAt    = date('Y-m-d H:i:s');
                $payMethod = 'Buffer';
                $renewMode = 'IMPORT_ZERO';
                $notes = "{$actor['topupByName']} import activation via {$sourceLabel} (Expiry: {$effectiveExpiry}, ৳0.00 — Buffer) — Logged User: {$actor['loggedUserName']}";
            } else {
                $invStatus = ($importAs === 'postpaid' && $isExpired) ? 'pending' : 'paid';
                $paidAmt   = ($invStatus === 'paid') ? $invAmount : 0.00;
                $balDue    = ($invStatus === 'paid') ? 0.00 : $invAmount;
                $paidAt    = ($invStatus === 'paid') ? date('Y-m-d H:i:s') : null;
                $payMethod = ($invStatus === 'paid') ? ($walletActorId > 0 ? 'wallet' : 'cash') : null;
                $renewMode = ($walletActorId > 0 && $invStatus === 'paid')
                    ? ($daysParam !== null ? 'IMPORT_DAY_RESELLER' : 'IMPORT_RESELLER')
                    : ($invStatus === 'paid' ? 'IMPORT_TOPUP' : 'IMPORT_POSTPAID');
                $periodLabel = $daysParam !== null ? "{$daysParam} Day(s)" : ($isExpired ? 'Expired' : '1 Month');
                $refSuffix = $rechargeRef ? " • Ref: {$rechargeRef}" : '';
                $notes = "Import activation/top-up via {$sourceLabel} ({$periodLabel}, Expiry: {$effectiveExpiry}){$refSuffix} — Top-up By: {$actor['topupByName']}, Logged User: {$actor['loggedUserName']}";
            }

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
                'sub'           => $invAmount,
                'tot'           => $invAmount,
                'paid'          => $paidAmt,
                'bal'           => $balDue,
                'pmethod'       => $payMethod,
                'paid_at'       => $paidAt,
                'base'          => $invBase,
                'sell'          => $invAmount,
                'coll'          => $actor['topupByUserId'],
                'chg'           => $walletActorId > 0 ? $walletActorId : ($chargedUserId ?: $actor['topupByUserId']),
                'rmode'         => $renewMode,
                'notes'         => $notes,
                'uid'           => $actor['loggedUserId'],
                'creator'       => $actor['loggedUserId'],
            ]);
            $invCreated = true;

            if (!$zeroAmountImport && $invStatus === 'paid' && $invAmount > 0) {
                try {
                    $trxRef = 'TRX-IMP-' . strtoupper(bin2hex(random_bytes(4)));
                    $stmtTrx = $db->prepare("INSERT INTO transactions 
                        (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description, metadata)
                        VALUES (:tid, :cid, :ref, 'IMPORT_TOPUP', :amt, :method, :uid, :role, :coll, :descr, :meta)");
                    $stmtTrx->execute([
                        'tid'    => $tenantId,
                        'cid'    => $customerId,
                        'ref'    => $trxRef,
                        'amt'    => $invAmount,
                        'method' => $walletActorId > 0 ? 'wallet' : 'cash',
                        'uid'    => $actor['loggedUserId'],
                        'role'   => $actor['loggedUserRole'],
                        'coll'   => $actor['topupByUserId'],
                        'descr'  => $notes,
                        'meta'   => json_encode([
                            'invoice_number'   => $invNumber,
                            'expiry_date'      => $effectiveExpiry,
                            'recharge_days'    => $rechargeDays,
                            'recharge_ref'     => $rechargeRef,
                            'actor_deduction'  => $invBase,
                            'topup_by_user_id' => $actor['topupByUserId'],
                            'topup_by_name'    => $actor['topupByName'],
                            'logged_user_id'   => $actor['loggedUserId'],
                            'logged_user_name' => $actor['loggedUserName'],
                        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}',
                    ]);
                } catch (Throwable $ignore) {}
            }
        }

        $logDescr = "Imported #{$customerCode} ({$customerName} / {$username}) via {$sourceLabel} [Status: {$billingStatus}, Expiry: {$effectiveExpiry}] — Top-up By: {$actor['topupByName']} | Logged User: {$actor['loggedUserName']}";
        if ($invCreated && $invNumber) {
            $logDescr .= " | Invoice #{$invNumber} (৳" . number_format($invAmount, 2) . ")";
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
                'customer_id'        => $customerId,
                'customer_code'      => $customerCode,
                'username'           => $username,
                'expiry_date'        => $effectiveExpiry,
                'billing_status'     => $billingStatus,
                'import_as'          => $importAs,
                'invoice_number'     => $invNumber,
                'invoice_status'     => $invStatus,
                'amount'             => $invCreated ? $invAmount : 0,
                'zero_amount_import' => $zeroAmountImport,
                'topup_by_user_id'   => $actor['topupByUserId'],
                'topup_by_name'      => $actor['topupByName'],
                'logged_user_id'     => $actor['loggedUserId'],
                'logged_user_name'   => $actor['loggedUserName'],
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
        $zeroAmountImport = !empty($summary['zeroAmountImport']);

        $invNote = $zeroAmountImport
            ? "{$invoiced} zero-amount activation invoice(s) @ ৳0.00 in {$actor['topupByName']}'s name"
            : "{$invoiced} activation/top-up invoice(s) in {$actor['topupByName']}'s name";
        $descr = "Bulk imported {$imported} customer(s) via {$sourceLabel} ({$invNote}" . ($skipped > 0 ? ", {$skipped} skipped" : "") . ") — Logged User: {$actor['loggedUserName']}";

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
                'expiry_label'       => $expiryLabel,
                'zero_amount_import' => $zeroAmountImport,
                'topup_by_user_id'   => $actor['topupByUserId'],
                'topup_by_name'      => $actor['topupByName'],
                'logged_user_id'     => $actor['loggedUserId'],
                'logged_user_name'   => $actor['loggedUserName'],
            ]),
        ]);
    }
}
