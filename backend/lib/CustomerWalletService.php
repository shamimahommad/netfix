<?php
/**
 * Mugdho ISP SaaS - Customer Prepaid Wallet & Auto-Renew Service
 *
 * Manages advance customer wallet deposits (3-4+ months prepay) and automated
 * expiry-time plan renewal:
 *   - Commission splitting occurs strictly at renewal/consumption time via
 *     PaymentSplitService::split(), NEVER at advance deposit time.
 *   - Non-admin staff/resellers adding advance balance to a customer wallet are
 *     debited the exact amount from their own wallet atomically.
 *   - Uses SELECT ... FOR UPDATE row locking and recent-entry idempotency checks
 *     to guarantee zero double-deductions across concurrent cron runs.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/HierarchySecurityService.php';
require_once __DIR__ . '/WalletLedgerService.php';

class CustomerWalletService {

    private static bool $schemaEnsured = false;

    public static function ensureSchema(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }
        $markerFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_wallet_schema_v1.ok';
        if (@file_exists($markerFile)) {
            self::$schemaEnsured = true;
            return;
        }
        try {
            $colCheck = $db->query("SHOW COLUMNS FROM customers LIKE 'wallet_balance'")->fetch();
            if (!$colCheck) {
                $db->exec("ALTER TABLE customers ADD COLUMN wallet_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER credit_limit");
            }
            $arCheck = $db->query("SHOW COLUMNS FROM customers LIKE 'auto_renew'")->fetch();
            if (!$arCheck) {
                $db->exec("ALTER TABLE customers ADD COLUMN auto_renew TINYINT(1) NOT NULL DEFAULT 1 AFTER wallet_balance");
            }

            $db->exec("
                CREATE TABLE IF NOT EXISTS `customer_wallet_ledger` (
                    `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
                    `tenant_id` int(11) NOT NULL,
                    `customer_id` bigint(20) unsigned NOT NULL,
                    `type` enum('credit','debit') NOT NULL,
                    `amount` decimal(12,2) NOT NULL,
                    `opening_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
                    `closing_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
                    `purpose` varchar(50) NOT NULL,
                    `reference_id` varchar(100) DEFAULT NULL,
                    `invoice_id` bigint(20) unsigned DEFAULT NULL,
                    `description` varchar(255) DEFAULT NULL,
                    `created_by` bigint(20) unsigned DEFAULT NULL,
                    `created_at` datetime NOT NULL DEFAULT current_timestamp(),
                    PRIMARY KEY (`id`),
                    KEY `idx_cwl_tenant_cust` (`tenant_id`, `customer_id`, `id`),
                    KEY `idx_cwl_ref` (`reference_id`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            ");
            self::$schemaEnsured = true;
            @file_put_contents($markerFile, (string)time());
        } catch (Throwable $e) {
            error_log('CustomerWalletService schema notice: ' . $e->getMessage());
        }
    }

    /**
     * Credit advance balance to a customer's prepaid wallet.
     *
     * Rules:
     * - If initiated by a non-admin reseller/downline ($actorUserId > 0 and level > 0),
     *   exact $amount is atomically debited from the reseller's wallet first.
     * - If the customer service is currently expired/expiring and auto_renew = 1 with
     *   wallet_balance >= package_price, immediately auto-renews & splits commissions.
     */
    public static function topupCustomerWallet(
        PDO $db,
        int $tenantId,
        int $customerId,
        float $amount,
        string $purpose = 'online_topup',
        int $actorUserId = 0,
        ?string $referenceId = null,
        ?string $description = null,
        bool $syncMikrotikOnAutoRenew = true
    ): array {
        self::ensureSchema($db);
        $amount = round($amount, 2);
        if ($amount <= 0) {
            throw new InvalidArgumentException('Wallet top-up amount must be greater than zero');
        }

        $ref = $referenceId ?: ('CWT-' . strtoupper(bin2hex(random_bytes(4))));
        $isNested = $db->inTransaction();
        if (!$isNested) {
            $db->beginTransaction();
        }

        $actorWalletDeduction = 0.00;
        $autoRenewResult = ['renewed' => false];

        try {
            // 1. Lock customer row inside tenant boundary
            $stmtCust = $db->prepare("
                SELECT customer_id, tenant_id, full_name, customer_code, status, billing_status,
                       COALESCE(customer_category, 'prepaid') AS customer_category,
                       COALESCE(wallet_balance, 0.00) AS wallet_balance,
                       COALESCE(auto_renew, 1) AS auto_renew
                FROM customers
                WHERE customer_id = :cid AND tenant_id = :tid
                LIMIT 1 FOR UPDATE
            ");
            $stmtCust->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $customer = $stmtCust->fetch(PDO::FETCH_ASSOC);
            $stmtCust->closeCursor();

            if (!$customer) {
                throw new DomainException('Customer not found in this tenant');
            }
            if (in_array(strtolower((string)$customer['status']), ['cancelled', 'terminated'], true)) {
                throw new DomainException('Cannot top up wallet for a terminated/left customer');
            }

            // 1b. Check any pending RESELLER_CREDIT_DUE invoices that need debt settlement first
            $stmtPendCred = $db->prepare("
                SELECT invoice_id, invoice_number, total_amount, paid_amount, balance_due, charged_user_id, renew_mode
                FROM invoices
                WHERE customer_id = :cid AND tenant_id = :tid
                  AND renew_mode = 'RESELLER_CREDIT_DUE'
                  AND status IN ('pending', 'partially_paid', 'overdue')
                  AND balance_due > 0
                ORDER BY invoice_id ASC
                FOR UPDATE
            ");
            $stmtPendCred->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $pendingCreditInvs = $stmtPendCred->fetchAll(PDO::FETCH_ASSOC) ?: [];
            $stmtPendCred->closeCursor();

            $remainingToApply = $amount;
            $totalDebtSettled = 0.00;
            $selfCollectorDebtSettled = 0.00;
            $actorUser = $actorUserId > 0 ? HierarchySecurityService::getUser($actorUserId) : null;
            $actorLevel = $actorUser ? HierarchySecurityService::getHierarchyLevel((string)($actorUser['role'] ?? '')) : 0;

            foreach ($pendingCreditInvs as $pci) {
                if ($remainingToApply <= 0.009) {
                    break;
                }
                $invDue = round((float)$pci['balance_due'], 2);
                if ($invDue <= 0) {
                    continue;
                }
                $take = min($remainingToApply, $invDue);
                $newPaid = round((float)$pci['paid_amount'] + $take, 2);
                $newDue = max(0.00, round((float)$pci['total_amount'] - $newPaid, 2));
                $newStatus = $newDue <= 0.009 ? 'paid' : 'partially_paid';

                $db->prepare("
                    UPDATE invoices
                    SET paid_amount = :paid,
                        balance_due = :due,
                        status = :st,
                        paid_at = IF(:st2 = 'paid', COALESCE(paid_at, NOW()), paid_at),
                        updated_at = NOW()
                    WHERE invoice_id = :iid AND tenant_id = :tid
                ")->execute([
                    'paid' => $newPaid,
                    'due'  => $newDue,
                    'st'   => $newStatus,
                    'st2'  => $newStatus,
                    'iid'  => (int)$pci['invoice_id'],
                    'tid'  => $tenantId,
                ]);

                $chargedUid = !empty($pci['charged_user_id']) ? (int)$pci['charged_user_id'] : 0;
                $isGatewayOrAdminCollect = ($actorUserId === 0 || ($actorLevel === 0 && $chargedUid !== $actorUserId));
                if ($chargedUid > 0 && $isGatewayOrAdminCollect) {
                    // Online gateway or direct Admin collection: reimburse the reseller who already fronted admin cost
                    WalletLedgerService::topup(
                        $chargedUid,
                        $chargedUid,
                        $take,
                        "Credit auto-renew customer #{$customerId} invoice #{$pci['invoice_number']} settled (Ref: {$ref})",
                        $tenantId
                    );
                } elseif ($actorUserId > 0 && $actorLevel > 0) {
                    // Reseller/downline collected cash from customer for their own credit-due invoice:
                    // Do not double-debit reseller wallet for this debt portion.
                    $selfCollectorDebtSettled = round($selfCollectorDebtSettled + $take, 2);
                }

                $totalDebtSettled = round($totalDebtSettled + $take, 2);
                $remainingToApply = round($remainingToApply - $take, 2);
            }

            if ($totalDebtSettled > 0) {
                $stmtRemDues = $db->prepare("
                    SELECT COUNT(*) FROM invoices
                    WHERE customer_id = :cid AND tenant_id = :tid
                      AND status IN ('pending', 'partially_paid', 'overdue') AND balance_due > 0
                ");
                $stmtRemDues->execute(['cid' => $customerId, 'tid' => $tenantId]);
                if ((int)$stmtRemDues->fetchColumn() === 0) {
                    $db->prepare("UPDATE customers SET billing_status = 'Paid', status = 'active', updated_at = NOW() WHERE customer_id = :cid AND tenant_id = :tid")
                       ->execute(['cid' => $customerId, 'tid' => $tenantId]);
                }
            }

            // 2. Security rule: Non-admin staff/reseller adding ADVANCE balance (above settled reseller debt)
            //    MUST fund the advance portion 1:1 from their own wallet so free funds cannot be minted.
            $walletDebitAmount = round(max(0.00, $amount - $selfCollectorDebtSettled), 2);
            if ($actorUserId > 0 && $actorLevel > 0 && $walletDebitAmount > 0) {
                $custCode = $customer['customer_code'] ?: "CID-{$customerId}";
                WalletLedgerService::debit(
                    $actorUserId,
                    $actorUserId,
                    $walletDebitAmount,
                    "Customer prepaid wallet top-up for {$custCode} (Ref: {$ref})",
                    $tenantId
                );
                $actorWalletDeduction = $walletDebitAmount;
            }

            $openingBal = (float)$customer['wallet_balance'];
            $closingBal = round($openingBal + $amount, 2);

            $db->prepare("UPDATE customers SET wallet_balance = :bal, updated_at = NOW() WHERE customer_id = :cid AND tenant_id = :tid")
               ->execute(['bal' => $closingBal, 'cid' => $customerId, 'tid' => $tenantId]);

            $defaultPurposeDesc = $totalDebtSettled > 0
                ? "Credit due settlement & wallet adjustment (" . str_replace('_', ' ', $purpose) . ")"
                : "Advance prepaid wallet top-up (" . str_replace('_', ' ', $purpose) . ")";
            $desc = $description ?: $defaultPurposeDesc;
            $db->prepare("
                INSERT INTO customer_wallet_ledger
                    (tenant_id, customer_id, type, amount, opening_balance, closing_balance, purpose, reference_id, description, created_by, created_at)
                VALUES
                    (:tid, :cid, 'credit', :amt, :ob, :cb, :purpose, :ref, :descr, :actor, NOW())
            ")->execute([
                'tid'     => $tenantId,
                'cid'     => $customerId,
                'amt'     => $amount,
                'ob'      => $openingBal,
                'cb'      => $closingBal,
                'purpose' => $purpose,
                'ref'     => $ref,
                'descr'   => $desc,
                'actor'   => $actorUserId > 0 ? $actorUserId : null,
            ]);

            // Record transaction for audit when manually added by staff (online payments insert their own GATEWAY_PAYMENT)
            if ($actorUserId > 0 && $purpose !== 'online_topup') {
                $actorUser = HierarchySecurityService::getUser($actorUserId);
                $db->prepare("
                    INSERT INTO transactions
                        (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description)
                    VALUES
                        (:tid, :cid, :ref, 'CUSTOMER_WALLET_TOPUP', :amt, 'cash', :uid, :role, :uid2, :descr)
                ")->execute([
                    'tid'   => $tenantId,
                    'cid'   => $customerId,
                    'ref'   => $ref,
                    'amt'   => $amount,
                    'uid'   => $actorUserId,
                    'role'  => $actorUser['role'] ?? 'staff',
                    'uid2'  => $actorUserId,
                    'descr' => $desc,
                ]);
            }

            // 3. If customer is currently expired and auto_renew = 1 with enough balance, trigger immediate auto-renew
            //    (deferring MikroTik network sync until after DB commit when not nested).
            $autoRenewResult = self::tryAutoRenewFromWallet($db, $tenantId, $customerId, false, true);

            if (!$isNested) {
                $db->commit();
            }

            if (!$isNested && $syncMikrotikOnAutoRenew && !empty($autoRenewResult['renewed'])) {
                try {
                    require_once __DIR__ . '/MikrotikSyncService.php';
                    $autoRenewResult['mikrotik'] = MikrotikSyncService::renewCustomer($db, $customerId);
                } catch (Throwable $mkErr) {
                    $autoRenewResult['mikrotik'] = ['success' => false, 'message' => $mkErr->getMessage()];
                }
            }

            $finalBal = isset($autoRenewResult['wallet_balance'])
                ? (float)$autoRenewResult['wallet_balance']
                : $closingBal;

            return [
                'success'                => true,
                'customer_id'            => $customerId,
                'credited_amount'        => $amount,
                'debt_settled'           => $totalDebtSettled,
                'opening_balance'        => $openingBal,
                'wallet_balance'         => $finalBal,
                'reference_id'           => $ref,
                'actor_wallet_deducted'  => $actorWalletDeduction,
                'auto_renew'             => $autoRenewResult,
            ];
        } catch (Throwable $e) {
            if (!$isNested && $db->inTransaction()) {
                $db->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Attempt to auto-renew a customer's package from their prepaid wallet balance.
     * Deducts retail package price from customer wallet, issues paid invoice, extends
     * expires_at, activates customer, and runs PaymentSplitService for multi-tier commissions.
     */
    public static function tryAutoRenewFromWallet(
        PDO $db,
        int $tenantId,
        int $customerId,
        bool $syncMikrotik = true,
        bool $onlyIfExpiredOrExpiring = true
    ): array {
        self::ensureSchema($db);
        $isNested = $db->inTransaction();
        if (!$isNested) {
            $db->beginTransaction();
        }

        try {
            $stmtCust = $db->prepare("
                SELECT customer_id, tenant_id, customer_code, full_name, phone, status, billing_status,
                       COALESCE(customer_category, 'prepaid') AS customer_category,
                       COALESCE(wallet_balance, 0.00) AS wallet_balance,
                       COALESCE(auto_renew, 1) AS auto_renew,
                       owner_id
                FROM customers
                WHERE customer_id = :cid AND tenant_id = :tid
                LIMIT 1 FOR UPDATE
            ");
            $stmtCust->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $cust = $stmtCust->fetch(PDO::FETCH_ASSOC);
            $stmtCust->closeCursor();

            if (!$cust) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'customer_not_found'];
            }

            $custStatus = strtolower((string)$cust['status']);
            if (in_array($custStatus, ['suspended', 'cancelled', 'terminated', 'inactive'], true)) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'customer_status_' . $custStatus];
            }
            if (strtolower((string)$cust['customer_category']) === 'free') {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'free_category'];
            }
            if ((int)$cust['auto_renew'] !== 1) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'auto_renew_disabled', 'wallet_balance' => (float)$cust['wallet_balance']];
            }

            // Lock latest service row
            $stmtCs = $db->prepare("
                SELECT cs.customer_service_id, cs.access_profile_id, cs.expires_at, cs.billing_cycle, cs.status,
                       ap.profile_name, ap.price AS retail_price, COALESCE(ap.validity_days, 30) AS validity_days
                FROM customer_services cs
                JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                WHERE cs.customer_id = :cid AND cs.tenant_id = :tid
                ORDER BY cs.customer_service_id DESC
                LIMIT 1 FOR UPDATE
            ");
            $stmtCs->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $service = $stmtCs->fetch(PDO::FETCH_ASSOC);
            $stmtCs->closeCursor();

            if (!$service) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'no_active_service_plan'];
            }

            $packagePrice = round((float)$service['retail_price'], 2);
            if ($packagePrice <= 0) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'zero_price_plan'];
            }

            $expiresTs = !empty($service['expires_at']) ? strtotime($service['expires_at']) : null;
            if ($onlyIfExpiredOrExpiring && $expiresTs !== null && $expiresTs > time() && strcasecmp((string)$cust['billing_status'], 'Expired') !== 0) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'not_expired_yet', 'wallet_balance' => (float)$cust['wallet_balance']];
            }

            $walletBal = round((float)$cust['wallet_balance'], 2);
            if ($walletBal + 0.0001 < $packagePrice) {
                if (!$isNested) $db->rollBack();
                return [
                    'renewed'        => false,
                    'reason'         => 'insufficient_balance',
                    'wallet_balance' => $walletBal,
                    'package_price'  => $packagePrice,
                ];
            }

            // Idempotency guard: prevent duplicate auto-renew within 5 minutes
            $stmtDup = $db->prepare("
                SELECT id FROM customer_wallet_ledger
                WHERE tenant_id = :tid AND customer_id = :cid AND purpose = 'auto_renew'
                  AND created_at >= DATE_SUB(NOW(), INTERVAL 5 MINUTE)
                LIMIT 1
            ");
            $stmtDup->execute(['tid' => $tenantId, 'cid' => $customerId]);
            if ($stmtDup->fetchColumn()) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'duplicate_guard', 'wallet_balance' => $walletBal];
            }

            // Compute validity extension
            $days = max(1, (int)$service['validity_days']);
            if ($days === 30) {
                $cycle = strtolower((string)($service['billing_cycle'] ?? 'monthly'));
                $days = match ($cycle) {
                    'weekly'     => 7,
                    'quarterly'  => 90,
                    'yearly', 'annual' => 365,
                    default      => 30,
                };
            }
            $baseTs = ($expiresTs !== null && $expiresTs > time()) ? $expiresTs : time();
            $newExpireDate = date('Y-m-d H:i:s', strtotime("+{$days} days", $baseTs));
            $prevExpireDate = $service['expires_at'] ?: null;

            $newWalletBal = round($walletBal - $packagePrice, 2);

            // Deduct customer prepaid wallet
            $db->prepare("
                UPDATE customers
                SET wallet_balance = :wbal, status = 'active', billing_status = 'Paid', updated_at = NOW()
                WHERE customer_id = :cid AND tenant_id = :tid
            ")->execute(['wbal' => $newWalletBal, 'cid' => $customerId, 'tid' => $tenantId]);

            // Extend subscription
            $db->prepare("
                UPDATE customer_services
                SET expires_at = :exp, status = 'active', updated_at = NOW()
                WHERE customer_service_id = :csid
            ")->execute(['exp' => $newExpireDate, 'csid' => $service['customer_service_id']]);

            // Generate paid invoice & split multi-tier commissions
            require_once __DIR__ . '/TenantSequenceService.php';
            $invNumber = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'invoice', 4);
            $invNotes = "Auto-Renew from Customer Prepaid Wallet ({$service['profile_name']} / {$days} days)";

            $stmtInv = $db->prepare("
                INSERT INTO invoices
                    (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date,
                     status, subtotal, total_amount, paid_amount, balance_due, base_price, sell_price,
                     renew_mode, notes, previous_expire_date, new_expire_date, paid_at)
                VALUES
                    (:tid, :cid, :csid, :inv_num, :inv_no, CURDATE(), CURDATE(),
                     'paid', :sub, :tot, :paid, 0.00, :base, :sell,
                     'CUSTOMER_WALLET_AUTO', :notes, :prev_exp, :new_exp, NOW())
            ");
            $stmtInv->execute([
                'tid'      => $tenantId,
                'cid'      => $customerId,
                'csid'     => $service['customer_service_id'],
                'inv_num'  => $invNumber,
                'inv_no'   => $invNumber,
                'sub'      => $packagePrice,
                'tot'      => $packagePrice,
                'paid'     => $packagePrice,
                'base'     => $packagePrice,
                'sell'     => $packagePrice,
                'notes'    => $invNotes,
                'prev_exp' => $prevExpireDate,
                'new_exp'  => $newExpireDate,
            ]);
            $newInvId = (int)$db->lastInsertId();

            $db->prepare("
                INSERT INTO customer_wallet_ledger
                    (tenant_id, customer_id, type, amount, opening_balance, closing_balance, purpose, reference_id, invoice_id, description, created_at)
                VALUES
                    (:tid, :cid, 'debit', :amt, :ob, :cb, 'auto_renew', :ref, :inv_id, :descr, NOW())
            ")->execute([
                'tid'    => $tenantId,
                'cid'    => $customerId,
                'amt'    => $packagePrice,
                'ob'     => $walletBal,
                'cb'     => $newWalletBal,
                'ref'    => $invNumber,
                'inv_id' => $newInvId,
                'descr'  => $invNotes,
            ]);

            $trxRef = 'CWAR-' . strtoupper(bin2hex(random_bytes(4)));
            $db->prepare("
                INSERT INTO transactions
                    (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description)
                VALUES
                    (:tid, :cid, :ref, 'WALLET_AUTO_RENEW', :amt, 'customer_wallet', 0, 'system', :descr)
            ")->execute([
                'tid'   => $tenantId,
                'cid'   => $customerId,
                'ref'   => $trxRef,
                'amt'   => $packagePrice,
                'descr' => "{$invNotes} • Inv #{$invNumber}",
            ]);

            // Multi-tier commission split at consumption time (ISP + Reseller + Sub-Reseller + Dealer + Agent)
            require_once __DIR__ . '/../services/PaymentSplitService.php';
            $splitResult = PaymentSplitService::split($newInvId, $packagePrice, 'customer_wallet', [
                'tenant_id' => $tenantId,
                'trx_id'    => $trxRef,
            ]);

            if (!$isNested) {
                $db->commit();
            }

            if (!$isNested && $syncMikrotik) {
                try {
                    require_once __DIR__ . '/MikrotikSyncService.php';
                    MikrotikSyncService::renewCustomer($db, $customerId);
                } catch (Throwable $mkErr) {
                    error_log("CustomerWalletService auto-renew MikroTik notice (#{$customerId}): " . $mkErr->getMessage());
                }
            }

            return [
                'renewed'         => true,
                'customer_id'     => $customerId,
                'invoice_id'      => $newInvId,
                'invoice_number'  => $invNumber,
                'amount_deducted' => $packagePrice,
                'opening_balance' => $walletBal,
                'wallet_balance'  => $newWalletBal,
                'new_expiry_date' => $newExpireDate,
                'package_name'    => $service['profile_name'],
                'split'           => $splitResult,
            ];
        } catch (Throwable $e) {
            if (!$isNested && $db->inTransaction()) {
                $db->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Reconcile negative customer wallet_balance back toward zero when a RESELLER_CREDIT_DUE
     * invoice is paid directly (via online payment gateway or manual staff receipt).
     */
    public static function settleNegativeCreditBalanceOnPayment(
        PDO $db,
        int $tenantId,
        int $customerId,
        float $paymentAmount,
        string $referenceId,
        ?string $description = null
    ): float {
        self::ensureSchema($db);
        $paymentAmount = round($paymentAmount, 2);
        if ($paymentAmount <= 0) {
            return 0.00;
        }

        $stmt = $db->prepare("
            SELECT COALESCE(wallet_balance, 0.00)
            FROM customers
            WHERE customer_id = :cid AND tenant_id = :tid
            LIMIT 1 FOR UPDATE
        ");
        $stmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
        $rawBal = $stmt->fetchColumn();
        $stmt->closeCursor();
        if ($rawBal === false) {
            return 0.00;
        }

        $openingBal = round((float)$rawBal, 2);
        if ($openingBal >= -0.009) {
            return 0.00;
        }

        $creditApplied = min($paymentAmount, abs($openingBal));
        $closingBal = round($openingBal + $creditApplied, 2);
        if (abs($closingBal) < 0.01) {
            $closingBal = 0.00;
        }

        $db->prepare("UPDATE customers SET wallet_balance = :bal, updated_at = NOW() WHERE customer_id = :cid AND tenant_id = :tid")
           ->execute(['bal' => $closingBal, 'cid' => $customerId, 'tid' => $tenantId]);

        $desc = $description ?: "Credit due settled (Ref: {$referenceId})";
        $db->prepare("
            INSERT INTO customer_wallet_ledger
                (tenant_id, customer_id, type, amount, opening_balance, closing_balance, purpose, reference_id, description, created_at)
            VALUES
                (:tid, :cid, 'credit', :amt, :ob, :cb, 'credit_due_settlement', :ref, :descr, NOW())
        ")->execute([
            'tid'   => $tenantId,
            'cid'   => $customerId,
            'amt'   => $creditApplied,
            'ob'    => $openingBal,
            'cb'    => $closingBal,
            'ref'   => $referenceId,
            'descr' => $desc,
        ]);

        return $creditApplied;
    }

    /**
     * Resolve owning non-admin reseller/downline user ID for a customer (Level > 0).
     * Returns null for ISP Admin direct customers.
     */
    private static function resolveResellerOwnerId(PDO $db, array $custRow): ?int {
        $ownerId = !empty($custRow['owner_id']) ? (int)$custRow['owner_id'] : 0;
        if ($ownerId > 0) {
            $ownerUser = HierarchySecurityService::getUser($ownerId);
            if ($ownerUser && HierarchySecurityService::getHierarchyLevel((string)($ownerUser['role'] ?? '')) > 0) {
                return $ownerId;
            }
            if ($ownerUser && HierarchySecurityService::getHierarchyLevel((string)($ownerUser['role'] ?? '')) === 0) {
                return null;
            }
        }

        $pathIds = !empty($custRow['owner_path'])
            ? array_filter(array_map('intval', explode('/', trim((string)$custRow['owner_path'], '/'))))
            : [];
        foreach (array_reverse($pathIds) as $pUid) {
            if ($pUid <= 0) continue;
            $u = HierarchySecurityService::getUser($pUid);
            if ($u && HierarchySecurityService::getHierarchyLevel((string)($u['role'] ?? '')) > 0) {
                return $pUid;
            }
        }

        return null;
    }

    /**
     * Reseller-backed Credit Auto-Renew for VIP & Postpaid customers owned by non-admin resellers/agents.
     * On expiry:
     *   1. Checks reseller wallet (>= commission/plan-adjusted cost) & deducts via rechargeWithMarginCascade
     *      so ISP Admin & upstream uplines are paid immediately.
     *   2. Extends customer subscription 1 billing cycle & keeps line active.
     *   3. Records negative customer wallet_balance (-packagePrice) + pending RESELLER_CREDIT_DUE invoice
     *      so when customer later pays, reseller is reimbursed/adjusted and Admin is not paid twice.
     */
    public static function tryResellerCreditAutoRenew(
        PDO $db,
        int $tenantId,
        int $customerId,
        bool $syncMikrotik = true,
        bool $onlyIfExpired = true
    ): array {
        self::ensureSchema($db);
        $isNested = $db->inTransaction();
        if (!$isNested) {
            $db->beginTransaction();
        }

        try {
            $stmtCust = $db->prepare("
                SELECT customer_id, tenant_id, customer_code, full_name, phone, status, billing_status,
                       COALESCE(customer_category, 'prepaid') AS customer_category,
                       COALESCE(wallet_balance, 0.00) AS wallet_balance,
                       COALESCE(auto_renew, 1) AS auto_renew,
                       owner_id, owner_role_level, owner_path
                FROM customers
                WHERE customer_id = :cid AND tenant_id = :tid
                LIMIT 1 FOR UPDATE
            ");
            $stmtCust->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $cust = $stmtCust->fetch(PDO::FETCH_ASSOC);
            $stmtCust->closeCursor();

            if (!$cust) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'customer_not_found'];
            }

            $custStatus = strtolower((string)$cust['status']);
            if (in_array($custStatus, ['suspended', 'cancelled', 'terminated', 'inactive'], true)) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'customer_status_' . $custStatus];
            }

            $custCat = strtolower(trim((string)($cust['customer_category'] ?? 'prepaid')));
            if (!in_array($custCat, ['vip', 'postpaid'], true)) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'not_vip_or_postpaid'];
            }

            $resellerId = self::resolveResellerOwnerId($db, $cust);
            if (!$resellerId) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'admin_owned_customer'];
            }

            $stmtCs = $db->prepare("
                SELECT cs.customer_service_id, cs.access_profile_id, cs.expires_at, cs.billing_cycle, cs.status,
                       ap.profile_name, ap.price AS retail_price, COALESCE(ap.validity_days, 30) AS validity_days
                FROM customer_services cs
                JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                WHERE cs.customer_id = :cid AND cs.tenant_id = :tid
                ORDER BY cs.customer_service_id DESC
                LIMIT 1 FOR UPDATE
            ");
            $stmtCs->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $service = $stmtCs->fetch(PDO::FETCH_ASSOC);
            $stmtCs->closeCursor();

            if (!$service || empty($service['expires_at'])) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'no_active_service_plan'];
            }

            $expiresTs = strtotime((string)$service['expires_at']);
            if ($onlyIfExpired && ($expiresTs === false || $expiresTs > time())) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'not_expired_yet'];
            }

            $packagePrice = round((float)$service['retail_price'], 2);
            if ($packagePrice <= 0) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'zero_price_plan'];
            }

            // Idempotency guard: prevent duplicate credit auto-renew within 10 minutes
            $stmtDup = $db->prepare("
                SELECT id FROM customer_wallet_ledger
                WHERE tenant_id = :tid AND customer_id = :cid AND purpose = 'credit_auto_renew'
                  AND created_at >= DATE_SUB(NOW(), INTERVAL 10 MINUTE)
                LIMIT 1
            ");
            $stmtDup->execute(['tid' => $tenantId, 'cid' => $customerId]);
            if ($stmtDup->fetchColumn()) {
                if (!$isNested) $db->rollBack();
                return ['renewed' => false, 'reason' => 'duplicate_guard'];
            }

            require_once __DIR__ . '/BillingCronService.php';
            require_once __DIR__ . '/TenantSequenceService.php';

            $baseTs = ($expiresTs !== false && $expiresTs > time()) ? $expiresTs : time();
            $calcPricing = BillingCronService::calculateExpiryAndPricing(
                $tenantId,
                $baseTs,
                false,
                1,
                30,
                $packagePrice
            );
            $newExpireDate = $calcPricing['newExpireDate'];
            $daysInMonth = max(1, (int)($calcPricing['daysInMonth'] ?? 30));
            $prevExpireDate = $service['expires_at'];

            $invNumber = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'invoice', 4);

            // Deduct reseller's package rate (commission/plan-adjusted cost) & cascade margins to Admin
            try {
                $cascadeRes = WalletLedgerService::rechargeWithMarginCascade(
                    $resellerId,
                    $customerId,
                    (int)$service['access_profile_id'],
                    $invNumber,
                    $tenantId,
                    1,
                    null,
                    $daysInMonth
                );
            } catch (DomainException $insufficientEx) {
                if (!$isNested && $db->inTransaction()) {
                    $db->rollBack();
                }
                return [
                    'renewed' => false,
                    'reason'  => 'reseller_insufficient_balance',
                    'message' => $insufficientEx->getMessage(),
                ];
            }

            $actorDeduction = round((float)($cascadeRes['actor_deduction'] ?? $packagePrice), 2);
            $rechargeRef = $cascadeRes['recharge_ref'] ?? null;

            $openingBal = round((float)$cust['wallet_balance'], 2);
            $newWalletBal = round($openingBal - $packagePrice, 2);

            // Record negative customer wallet balance & Due status while keeping service active
            $db->prepare("
                UPDATE customers
                SET wallet_balance = :wbal, status = 'active', billing_status = 'Due', updated_at = NOW()
                WHERE customer_id = :cid AND tenant_id = :tid
            ")->execute(['wbal' => $newWalletBal, 'cid' => $customerId, 'tid' => $tenantId]);

            $db->prepare("
                UPDATE customer_services
                SET expires_at = :exp, status = 'active', updated_at = NOW()
                WHERE customer_service_id = :csid
            ")->execute(['exp' => $newExpireDate, 'csid' => $service['customer_service_id']]);

            $catLabel = strtoupper($custCat);
            $invNotes = "[Credit Due] {$catLabel} Auto-Renewed via Reseller Credit ({$service['profile_name']})" . ($rechargeRef ? " • Ref: {$rechargeRef}" : '');

            $stmtInv = $db->prepare("
                INSERT INTO invoices
                    (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date,
                     status, subtotal, total_amount, paid_amount, balance_due, base_price, sell_price,
                     charged_user_id, renew_mode, notes, previous_expire_date, new_expire_date, created_by)
                VALUES
                    (:tid, :cid, :csid, :inv_num, :inv_no, CURDATE(), CURDATE(),
                     'pending', :sub, :tot, 0.00, :due, :base, :sell,
                     :chg, 'RESELLER_CREDIT_DUE', :notes, :prev_exp, :new_exp, :cby)
            ");
            $stmtInv->execute([
                'tid'      => $tenantId,
                'cid'      => $customerId,
                'csid'     => $service['customer_service_id'],
                'inv_num'  => $invNumber,
                'inv_no'   => $invNumber,
                'sub'      => $packagePrice,
                'tot'      => $packagePrice,
                'due'      => $packagePrice,
                'base'     => $actorDeduction,
                'sell'     => $packagePrice,
                'chg'      => $resellerId,
                'notes'    => $invNotes,
                'prev_exp' => $prevExpireDate,
                'new_exp'  => $newExpireDate,
                'cby'      => $resellerId,
            ]);
            $newInvId = (int)$db->lastInsertId();

            $db->prepare("
                INSERT INTO customer_wallet_ledger
                    (tenant_id, customer_id, type, amount, opening_balance, closing_balance, purpose, reference_id, invoice_id, description, created_by, created_at)
                VALUES
                    (:tid, :cid, 'debit', :amt, :ob, :cb, 'credit_auto_renew', :ref, :inv_id, :descr, :cby, NOW())
            ")->execute([
                'tid'    => $tenantId,
                'cid'    => $customerId,
                'amt'    => $packagePrice,
                'ob'     => $openingBal,
                'cb'     => $newWalletBal,
                'ref'    => $invNumber,
                'inv_id' => $newInvId,
                'descr'  => $invNotes,
                'cby'    => $resellerId,
            ]);

            $trxRef = 'VPAR-' . strtoupper(bin2hex(random_bytes(4)));
            $resellerUser = HierarchySecurityService::getUser($resellerId);
            $db->prepare("
                INSERT INTO transactions
                    (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description, metadata)
                VALUES
                    (:tid, :cid, :ref, 'RENEW_DEBIT', :amt, 'reseller_wallet', :uid, :role, :coll, :descr, :meta)
            ")->execute([
                'tid'   => $tenantId,
                'cid'   => $customerId,
                'ref'   => $trxRef,
                'amt'   => $actorDeduction,
                'uid'   => $resellerId,
                'role'  => $resellerUser['role'] ?? 'reseller',
                'coll'  => $resellerId,
                'descr' => "[Credit Due] {$catLabel} Auto-Renew debited from {$resellerUser['username']} (#{$resellerId})",
                'meta'  => json_encode([
                    'invoice_id'      => $newInvId,
                    'invoice_number'  => $invNumber,
                    'retail_amount'   => $packagePrice,
                    'actor_deduction' => $actorDeduction,
                    'customer_category' => $custCat,
                ]),
            ]);

            if (!$isNested) {
                $db->commit();
            }

            if (!$isNested && $syncMikrotik) {
                try {
                    require_once __DIR__ . '/MikrotikSyncService.php';
                    MikrotikSyncService::renewCustomer($db, $customerId);
                } catch (Throwable $mkErr) {
                    error_log("CustomerWalletService credit auto-renew MikroTik notice (#{$customerId}): " . $mkErr->getMessage());
                }
            }

            return [
                'renewed'          => true,
                'customer_id'      => $customerId,
                'reseller_id'      => $resellerId,
                'invoice_id'       => $newInvId,
                'invoice_number'   => $invNumber,
                'amount_debited'   => $actorDeduction,
                'package_price'    => $packagePrice,
                'opening_balance'  => $openingBal,
                'wallet_balance'   => $newWalletBal,
                'new_expiry_date'  => $newExpireDate,
                'package_name'     => $service['profile_name'],
                'customer_category'=> $custCat,
            ];
        } catch (Throwable $e) {
            if (!$isNested && $db->inTransaction()) {
                $db->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Batch process reseller-backed auto-renewals for all expired VIP & Postpaid customers
     * owned by resellers/agents (or prepaid wallet auto-renewals first if positive balance exists).
     */
    public static function processResellerCreditAutoRenewals(PDO $db, int $tenantId): array {
        self::ensureSchema($db);
        $stmt = $db->prepare("
            SELECT c.customer_id, c.customer_code, c.full_name, c.phone,
                   COALESCE(c.customer_category, 'prepaid') AS customer_category
            FROM customer_services cs
            JOIN customers c ON c.customer_id = cs.customer_id
            LEFT JOIN users ow ON ow.user_id = c.owner_id
            WHERE c.tenant_id = :tid
              AND c.status = 'active'
              AND COALESCE(c.customer_category, 'prepaid') IN ('vip', 'postpaid')
              AND LOWER(COALESCE(NULLIF(ow.role, ''), NULLIF(c.owner_role, ''), 'admin')) IN ('reseller', 'sub_reseller', 'dealer', 'agent')
              AND cs.expires_at IS NOT NULL
              AND cs.expires_at <= NOW()
            ORDER BY c.customer_id ASC
        ");
        $stmt->execute(['tid' => $tenantId]);
        $candidates = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $stmt->closeCursor();

        $renewedCount = 0;
        $renewedItems = [];

        foreach ($candidates as $cand) {
            $cid = (int)$cand['customer_id'];
            try {
                // 1. Prefer customer's own prepaid wallet first if sufficient
                $selfAr = self::tryAutoRenewFromWallet($db, $tenantId, $cid, true, true);
                if (!empty($selfAr['renewed'])) {
                    $renewedCount++;
                    $renewedItems[] = ['customer_id' => $cid, 'mode' => 'customer_wallet', 'result' => $selfAr];
                    continue;
                }

                // 2. Otherwise try Reseller/Agent Credit Auto-Renew
                $creditAr = self::tryResellerCreditAutoRenew($db, $tenantId, $cid, true, true);
                if (!empty($creditAr['renewed'])) {
                    $renewedCount++;
                    $renewedItems[] = ['customer_id' => $cid, 'mode' => 'reseller_credit', 'result' => $creditAr];
                }
            } catch (Throwable $e) {
                error_log("Reseller credit auto-renew notice (tenant #{$tenantId}, customer #{$cid}): " . $e->getMessage());
            }
        }

        return ['renewedCount' => $renewedCount, 'items' => $renewedItems];
    }

    public static function setAutoRenew(PDO $db, int $tenantId, int $customerId, bool $enabled): bool {
        self::ensureSchema($db);
        $stmt = $db->prepare("UPDATE customers SET auto_renew = :ar, updated_at = NOW() WHERE customer_id = :cid AND tenant_id = :tid");
        $stmt->execute([
            'ar'  => $enabled ? 1 : 0,
            'cid' => $customerId,
            'tid' => $tenantId,
        ]);
        return $stmt->rowCount() > 0;
    }

    public static function getLedger(PDO $db, int $tenantId, int $customerId, int $limit = 30): array {
        self::ensureSchema($db);
        $limit = max(1, min(200, $limit));
        $stmt = $db->prepare("
            SELECT l.id, l.type, l.amount, l.opening_balance, l.closing_balance,
                   l.purpose, l.reference_id, l.invoice_id, l.description, l.created_at,
                   u.username AS created_by_username
            FROM customer_wallet_ledger l
            LEFT JOIN users u ON u.user_id = l.created_by
            WHERE l.tenant_id = :tid AND l.customer_id = :cid
            ORDER BY l.id DESC
            LIMIT {$limit}
        ");
        $stmt->execute(['tid' => $tenantId, 'cid' => $customerId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }
}
