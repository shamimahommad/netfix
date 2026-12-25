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

            // 2. Security rule: Non-admin staff/reseller adding balance to a customer wallet
            //    MUST fund it 1:1 from their own wallet so free funds cannot be minted.
            if ($actorUserId > 0) {
                $actorUser = HierarchySecurityService::getUser($actorUserId);
                if ($actorUser && HierarchySecurityService::getHierarchyLevel((string)($actorUser['role'] ?? '')) > 0) {
                    $custCode = $customer['customer_code'] ?: "CID-{$customerId}";
                    WalletLedgerService::debit(
                        $actorUserId,
                        $actorUserId,
                        $amount,
                        "Customer prepaid wallet top-up for {$custCode} (Ref: {$ref})",
                        $tenantId
                    );
                    $actorWalletDeduction = $amount;
                }
            }

            $openingBal = (float)$customer['wallet_balance'];
            $closingBal = round($openingBal + $amount, 2);

            $db->prepare("UPDATE customers SET wallet_balance = :bal, updated_at = NOW() WHERE customer_id = :cid AND tenant_id = :tid")
               ->execute(['bal' => $closingBal, 'cid' => $customerId, 'tid' => $tenantId]);

            $desc = $description ?: ("Advance prepaid wallet top-up (" . str_replace('_', ' ', $purpose) . ")");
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
