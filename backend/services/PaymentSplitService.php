<?php
/**
 * Mugdho ISP SaaS - Multi-Tier Payment Split Engine & Double-Entry Ledger Worker
 * 
 * Enforces strict Double-Entry Conservation of Money:
 * Total Disbursed = Direct Seller Margin + All Intermediate Parent Margins + ISP Base Cost = Customer Payment
 * 
 * Concurrency & Integrity:
 * - Row-level locking on wallets (SELECT ... FOR UPDATE) ordered by user_id ASC to prevent deadlocks.
 * - Immutable financial audit trail in `wallet_ledger` with opening and closing balances.
 * - Complete ACID rollback on any failure.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/WalletLedgerService.php';

class PaymentSplitService {

    private PDO $db;

    public function __construct(?PDO $db = null) {
        $this->db = $db ?: Database::getConnection();
    }

    /**
     * Static convenience entrypoint
     */
    public static function split(
        int $invoiceId, 
        float $totalAmount = 0.0, 
        string $paymentMethod = 'online_gateway', 
        array $metadata = []
    ): array {
        $service = new self();
        return $service->processCustomerPayment($invoiceId, $totalAmount, $paymentMethod, $metadata);
    }

    /**
     * Process customer retail payment and disburse upstream margins concurrently
     * 
     * @param int|string $invoiceId Invoice ID, invoice_no, or invoice_number
     * @param float $totalAmount Total paid amount in BDT (0 = read from invoice)
     * @param string $paymentMethod Gateway/channel name (bkash, nagad, ssl, cash, etc.)
     * @param array $metadata Optional payload (trxId, gateway_payment_id, etc.)
     * @return array Result summary with txn_group_id, disbursements, and audit logs
     */
    public function processCustomerPayment(
        $invoiceId, 
        float $totalAmount = 0.0, 
        string $paymentMethod = 'online_gateway', 
        array $metadata = []
    ): array {
        $db = $this->db;
        $isNested = $db->inTransaction();

        if (!$isNested) {
            $db->beginTransaction();
        }

        try {
            // 1. Locate Invoice (strictly by primary key when integer invoice_id is provided so it never collides with another invoice's invoice_number)
            $tidGuard = !empty($metadata['tenant_id']) ? (int)$metadata['tenant_id'] : 0;
            if (is_int($invoiceId) || (ctype_digit((string)$invoiceId) && $tidGuard > 0)) {
                $sqlInv = "SELECT * FROM invoices WHERE invoice_id = :id"
                    . ($tidGuard > 0 ? " AND tenant_id = :tid" : "")
                    . " LIMIT 1 FOR UPDATE";
                $stmtInv = $db->prepare($sqlInv);
                $invExec = ['id' => (int)$invoiceId];
                if ($tidGuard > 0) {
                    $invExec['tid'] = $tidGuard;
                }
                $stmtInv->execute($invExec);
            } else {
                $stmtInv = $db->prepare("SELECT * FROM invoices 
                    WHERE (invoice_id = :id 
                       OR invoice_number = :no 
                       OR (invoice_no IS NOT NULL AND invoice_no = :no2))
                    " . ($tidGuard > 0 ? " AND tenant_id = :tid" : "") . "
                    ORDER BY (invoice_id = :id_prio) DESC
                    LIMIT 1 FOR UPDATE");
                $idInt = is_numeric($invoiceId) ? (int)$invoiceId : 0;
                $invExec = [
                    'id' => $idInt,
                    'no' => (string)$invoiceId,
                    'no2' => (string)$invoiceId,
                    'id_prio' => $idInt,
                ];
                if ($tidGuard > 0) {
                    $invExec['tid'] = $tidGuard;
                }
                $stmtInv->execute($invExec);
            }
            $invoice = $stmtInv->fetch(PDO::FETCH_ASSOC);
            $stmtInv->closeCursor();

            if (!$invoice) {
                throw new InvalidArgumentException("Invoice [{$invoiceId}] not found in billing records.");
            }

            $resolvedInvoiceId = (int)$invoice['invoice_id'];
            $tenantId = (int)$invoice['tenant_id'];
            if (!empty($metadata['tenant_id']) && (int)$metadata['tenant_id'] !== $tenantId) {
                throw new DomainException("Tenant mismatch for invoice #{$resolvedInvoiceId}.");
            }
            $customerId = (int)$invoice['customer_id'];
            $invoiceAmount = (float)$invoice['total_amount'];
            $invoiceBalanceDue = (float)($invoice['balance_due'] ?? 0);

            if ($totalAmount <= 0) {
                $totalAmount = $invoiceBalanceDue > 0 ? $invoiceBalanceDue : ($invoiceAmount > 0 ? $invoiceAmount : (float)$invoice['subtotal']);
            }
            if ($totalAmount <= 0) {
                throw new DomainException("Payment amount must be greater than zero.");
            }
            if ($invoiceBalanceDue > 0 && ($totalAmount + 0.01) < $invoiceBalanceDue) {
                throw new DomainException("Partial payment below balance due cannot settle invoice #{$resolvedInvoiceId} in full.");
            }

            // 2. Idempotency Check: Avoid double-splitting by invoice_id OR gateway trx_id
            $stmtCheck = $db->prepare("SELECT txn_group_id, COUNT(*) as cnt, SUM(amount) as total_split 
                FROM wallet_ledger 
                WHERE (invoice_id = :inv AND purpose IN ('customer_payment', 'commission_margin'))
                   OR (:tgid != '' AND txn_group_id = :tgid2 AND tenant_id = :tid_chk)
                GROUP BY txn_group_id LIMIT 1");
            $tgidCheck = trim((string)($metadata['trx_id'] ?? ''));
            $stmtCheck->execute([
                'inv' => $resolvedInvoiceId,
                'tgid' => $tgidCheck,
                'tgid2' => $tgidCheck,
                'tid_chk' => $tenantId,
            ]);
            $existingSplit = $stmtCheck->fetch(PDO::FETCH_ASSOC);
            $stmtCheck->closeCursor();

            if ($existingSplit && (int)$existingSplit['cnt'] > 0) {
                if (!$isNested) {
                    $db->commit();
                }
                return [
                    'success' => true,
                    'already_processed' => true,
                    'message' => "Invoice #{$resolvedInvoiceId} already split under Txn Group {$existingSplit['txn_group_id']}",
                    'txn_group_id' => $existingSplit['txn_group_id'],
                    'total_amount' => (float)$existingSplit['total_split'],
                ];
            }

            // 3. Locate Customer & Service Profile
            $stmtCust = $db->prepare("SELECT customer_id, tenant_id, full_name, customer_code, 
                owner_id, owner_role_level, owner_path 
                FROM customers WHERE customer_id = :cid AND tenant_id = :tid LIMIT 1");
            $stmtCust->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $customer = $stmtCust->fetch(PDO::FETCH_ASSOC);
            $stmtCust->closeCursor();

            if (!$customer) {
                throw new DomainException("Customer record [{$customerId}] not found for invoice.");
            }
            $customerIdent = !empty($customer['customer_code']) ? $customer['customer_code'] : ($customer['full_name'] ?: "CID-{$customerId}");

            // Identify Package / Access Profile ID
            $packageId = 0;
            if (!empty($invoice['customer_service_id'])) {
                $stmtCs = $db->prepare("SELECT access_profile_id FROM customer_services WHERE customer_service_id = :csid LIMIT 1");
                $stmtCs->execute(['csid' => $invoice['customer_service_id']]);
                $csRow = $stmtCs->fetch(PDO::FETCH_ASSOC);
                $stmtCs->closeCursor();
                if ($csRow && !empty($csRow['access_profile_id'])) {
                    $packageId = (int)$csRow['access_profile_id'];
                }
            }

            if ($packageId <= 0) {
                $stmtPkg = $db->prepare("SELECT access_profile_id FROM customer_services 
                    WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
                $stmtPkg->execute(['cid' => $customerId]);
                $pkgRow = $stmtPkg->fetch(PDO::FETCH_ASSOC);
                $stmtPkg->closeCursor();

                if ($pkgRow && !empty($pkgRow['access_profile_id'])) {
                    $packageId = (int)$pkgRow['access_profile_id'];
                }
            }

            if ($packageId <= 0 && !empty($metadata['package_id'])) {
                $packageId = (int)$metadata['package_id'];
            }

            // Fallback package check from access_profiles price
            $packageRetailPrice = $totalAmount;
            if ($packageId > 0) {
                $stmtAp = $db->prepare("SELECT price FROM access_profiles WHERE access_profile_id = :pid LIMIT 1");
                $stmtAp->execute(['pid' => $packageId]);
                $apRow = $stmtAp->fetch(PDO::FETCH_ASSOC);
                $stmtAp->closeCursor();
                if ($apRow && (float)$apRow['price'] > 0) {
                    $packageRetailPrice = (float)$apRow['price'];
                }
            }

            // 4. Resolve Ancestor Chain (ISP -> Reseller -> Sub-Reseller -> Dealer -> Agent)
            $ancestors = $this->resolveHierarchyAncestors($tenantId, $customer);

            // 5. Calculate Split Distribution
            $splits = $this->calculateMargins($tenantId, $packageId, $ancestors, $totalAmount, $packageRetailPrice);

            // 6. Ensure all beneficiary wallets exist
            $beneficiaryUserIds = array_keys($splits);
            foreach ($beneficiaryUserIds as $bUid) {
                WalletLedgerService::ensureWallet((int)$bUid, $tenantId);
            }

            // 7. Deadlock-Free Concurrency Lock: Lock all beneficiary wallets ordered by user_id ASC
            sort($beneficiaryUserIds, SORT_NUMERIC);
            $lockedWallets = [];
            foreach ($beneficiaryUserIds as $bUid) {
                $stmtLock = $db->prepare("SELECT wallet_id, user_id, balance, status 
                    FROM wallets WHERE user_id = :uid AND tenant_id = :tid FOR UPDATE");
                $stmtLock->execute(['uid' => $bUid, 'tid' => $tenantId]);
                $wRow = $stmtLock->fetch(PDO::FETCH_ASSOC);
                $stmtLock->closeCursor();

                if (!$wRow) {
                    throw new RuntimeException("Failed to lock wallet for beneficiary User #{$bUid}");
                }
                if ($wRow['status'] !== 'active') {
                    throw new DomainException("Beneficiary User #{$bUid} wallet is {$wRow['status']}. Cannot disburse funds.");
                }
                $lockedWallets[$bUid] = $wRow;
            }

            // 8. Generate Unique Transaction Group Identifier (Prefer actual gateway TrxID if available)
            $txnGroupId = !empty($metadata['trx_id']) ? (string)$metadata['trx_id'] : ('TRX-' . strtoupper(bin2hex(random_bytes(4))));

            // 9. Execute Double-Entry Disbursement & Immutable Ledger Trail
            $auditTrail = [];
            $totalDisbursed = 0.0;

            $stmtLedger = $db->prepare("INSERT INTO wallet_ledger (
                tenant_id, wallet_id, user_id, txn_group_id, type, amount, 
                opening_balance, closing_balance, purpose, source_customer_id, 
                invoice_id, description, created_at
            ) VALUES (
                :tid, :wid, :uid, :tgid, 'credit', :amt,
                :open_bal, :close_bal, :purpose, :cid,
                :invid, :descr, NOW()
            )");

            $stmtWalletUpdate = $db->prepare("UPDATE wallets 
                SET balance = :new_bal, updated_at = NOW() 
                WHERE wallet_id = :wid");

            $stmtLegacyTxn = $db->prepare("INSERT INTO wallet_transactions (
                tenant_id, wallet_id, user_id, type, amount, 
                balance_before, balance_after, reference_type, reference_id, description, created_at
            ) VALUES (
                :tid, :wid, :uid, 'credit', :amt,
                :open_bal, :close_bal, :ref_type, :ref_id, :descr, NOW()
            )");

            foreach ($splits as $bUid => $item) {
                $disburseAmt = round($item['amount'], 2);
                if ($disburseAmt <= 0) {
                    continue;
                }

                $w = $lockedWallets[$bUid];
                $walletId = (int)$w['wallet_id'];
                $openingBal = (float)$w['balance'];
                $closingBal = round($openingBal + $disburseAmt, 2);

                // Update Wallet
                $stmtWalletUpdate->execute([
                    'new_bal' => $closingBal,
                    'wid' => $walletId,
                ]);
                $stmtWalletUpdate->closeCursor();

                // Purpose
                $purpose = $item['is_isp'] ? 'customer_payment' : 'commission_margin';
                $roleLabel = ucfirst(str_replace('_', ' ', $item['role']));
                $descr = $item['is_isp']
                    ? "ISP Base Net Received for Customer bill (Inv #{$invoice['invoice_number']}, Customer: {$customerIdent})"
                    : "{$roleLabel} bill margin ({$item['description']}) for Inv #{$invoice['invoice_number']} (Customer: {$customerIdent})";

                // Immutable Ledger Insert
                $stmtLedger->execute([
                    'tid' => $tenantId,
                    'wid' => $walletId,
                    'uid' => $bUid,
                    'tgid' => $txnGroupId,
                    'amt' => $disburseAmt,
                    'open_bal' => $openingBal,
                    'close_bal' => $closingBal,
                    'purpose' => $purpose,
                    'cid' => $customerId,
                    'invid' => $resolvedInvoiceId,
                    'descr' => $descr,
                ]);
                $stmtLedger->closeCursor();

                // Compatibility log in wallet_transactions
                $stmtLegacyTxn->execute([
                    'tid' => $tenantId,
                    'wid' => $walletId,
                    'uid' => $bUid,
                    'amt' => $disburseAmt,
                    'open_bal' => $openingBal,
                    'close_bal' => $closingBal,
                    'ref_type' => $purpose,
                    'ref_id' => $txnGroupId,
                    'descr' => $descr,
                ]);
                $stmtLegacyTxn->closeCursor();

                // Keep reseller_ledger in sync for reseller/agent margin credits
                if (!$item['is_isp']) {
                    $db->prepare("INSERT INTO reseller_ledger
                        (tenant_id, user_id, credit, debit, reference_type, reference_id, notes, created_by)
                        VALUES (:tid, :uid, :amt, 0.00, :ref_type, :ref_id, :notes, :cb)")
                        ->execute([
                            'tid' => $tenantId,
                            'uid' => $bUid,
                            'amt' => $disburseAmt,
                            'ref_type' => strtoupper($purpose),
                            'ref_id' => $txnGroupId,
                            'notes' => $descr,
                            'cb' => $bUid,
                        ]);
                }

                $totalDisbursed += $disburseAmt;

                $auditTrail[] = [
                    'user_id' => $bUid,
                    'username' => $item['username'],
                    'role' => $item['role'],
                    'tier_level' => $item['tier_level'],
                    'disbursed_amount' => $disburseAmt,
                    'opening_balance' => $openingBal,
                    'closing_balance' => $closingBal,
                    'purpose' => $purpose,
                    'description' => $descr,
                ];
            }

            // 10. Mark Invoice as Paid & Log Payment Method
            $stmtUpdateInv = $db->prepare("UPDATE invoices SET 
                status = 'paid',
                paid_amount = :amt,
                balance_due = 0.00,
                payment_method = :pm,
                paid_at = NOW(),
                updated_at = NOW()
                WHERE invoice_id = :id AND tenant_id = :tid");
            $stmtUpdateInv->execute([
                'amt' => $totalAmount,
                'pm' => $paymentMethod,
                'id' => $resolvedInvoiceId,
                'tid' => $tenantId,
            ]);
            $stmtUpdateInv->closeCursor();

            if (!$isNested) {
                $db->commit();
            }

            return [
                'success' => true,
                'invoice_id' => $resolvedInvoiceId,
                'invoice_number' => $invoice['invoice_number'],
                'txn_group_id' => $txnGroupId,
                'customer_id' => $customerId,
                'customer_username' => $customerIdent,
                'total_paid' => $totalAmount,
                'total_disbursed' => round($totalDisbursed, 2),
                'disbursements' => $auditTrail,
                'metadata' => $metadata,
            ];
        } catch (Throwable $e) {
            if (!$isNested && $db->inTransaction()) {
                $db->rollBack();
            }
            error_log("PaymentSplitService Exception on Invoice [{$invoiceId}]: " . $e->getMessage());
            throw $e;
        }
    }

    /**
     * Resolves the full ancestor chain from ISP Root down to Direct Customer Owner
     *
     * @return array Array of user associative arrays ordered from ISP (index 0) to Direct Owner (last index)
     */
    private function resolveHierarchyAncestors(int $tenantId, array $customer): array {
        $ownerId = (int)($customer['owner_id'] ?? 0);
        $ownerPath = trim((string)($customer['owner_path'] ?? ''));

        // Identify tenant's ISP Admin user (prioritize isp_admin/admin/tenant_admin over manager, never saas_admin)
        $stmtIsp = $this->db->prepare("SELECT user_id, username, role, hierarchy_path, parent_id 
            FROM users 
            WHERE tenant_id = :tid AND role IN ('isp_admin', 'admin', 'tenant_admin', 'manager')
            ORDER BY FIELD(role, 'isp_admin', 'admin', 'tenant_admin', 'manager') ASC, user_id ASC LIMIT 1");
        $stmtIsp->execute(['tid' => $tenantId]);
        $ispUser = $stmtIsp->fetch(PDO::FETCH_ASSOC);
        $stmtIsp->closeCursor();

        if (!$ispUser) {
            // Fallback: select user 1 or first user of tenant
            $stmtFirst = $this->db->prepare("SELECT user_id, username, role, hierarchy_path, parent_id 
                FROM users WHERE tenant_id = :tid ORDER BY user_id ASC LIMIT 1");
            $stmtFirst->execute(['tid' => $tenantId]);
            $ispUser = $stmtFirst->fetch(PDO::FETCH_ASSOC) ?: [
                'user_id' => 1,
                'username' => 'admin',
                'role' => 'isp_admin',
                'hierarchy_path' => '/1/',
                'parent_id' => 0,
            ];
            $stmtFirst->closeCursor();
        }

        // If customer is owned directly by ISP or has no downline owner
        if ($ownerId <= 0 || $ownerId === (int)$ispUser['user_id']) {
            $ispUser['tier_level'] = 0;
            return [$ispUser];
        }

        // Extract IDs along the materialized path
        $pathIds = [];
        if (!empty($ownerPath) && $ownerPath !== '/') {
            $parts = array_filter(explode('/', $ownerPath));
            foreach ($parts as $p) {
                if (is_numeric($p)) {
                    $pathIds[] = (int)$p;
                }
            }
        }

        if (!in_array($ownerId, $pathIds, true)) {
            $pathIds[] = $ownerId;
        }
        if (!in_array((int)$ispUser['user_id'], $pathIds, true)) {
            array_unshift($pathIds, (int)$ispUser['user_id']);
        }

        // Query users in path
        $placeholders = implode(',', array_fill(0, count($pathIds), '?'));
        $stmtUsers = $this->db->prepare("SELECT user_id, username, role, hierarchy_path, parent_id 
            FROM users 
            WHERE tenant_id = ? AND user_id IN ({$placeholders})");
        $stmtUsers->execute(array_merge([$tenantId], $pathIds));
        $usersMap = [];
        while ($u = $stmtUsers->fetch(PDO::FETCH_ASSOC)) {
            $usersMap[(int)$u['user_id']] = $u;
        }
        $stmtUsers->closeCursor();

        // Build sorted chain from top (level 0) down to direct owner
        $chain = [];
        foreach ($pathIds as $uid) {
            if (isset($usersMap[$uid])) {
                $u = $usersMap[$uid];
                $u['tier_level'] = HierarchySecurityService::getHierarchyLevel($u['role']);
                $chain[] = $u;
            }
        }

        // Sort chain by tier level ascending (0 = ISP, 1 = Reseller, 2 = Sub-Reseller, 3 = Dealer, 4 = Agent)
        usort($chain, function($a, $b) {
            return $a['tier_level'] <=> $b['tier_level'];
        });

        return !empty($chain) ? $chain : [$ispUser];
    }

    /**
     * Calculates step-by-step margins using cascading cost prices
     * 
     * Rule:
     * - Direct Seller: Retail - Direct Cost
     * - Intermediate Parents: Child Cost - Parent Cost
     * - ISP Admin: Reseller Cost (or Retail if direct)
     */
    private function calculateMargins(
        int $tenantId, 
        int $packageId, 
        array $ancestors, 
        float $totalPaid, 
        float $retailPrice
    ): array {
        $splits = [];
        $chainCount = count($ancestors);

        // Case 1: ISP is the sole owner (no downline)
        if ($chainCount === 1) {
            $isp = $ancestors[0];
            $splits[(int)$isp['user_id']] = [
                'user_id' => (int)$isp['user_id'],
                'username' => $isp['username'],
                'role' => $isp['role'],
                'tier_level' => 0,
                'is_isp' => true,
                'amount' => $totalPaid,
                'cost_price' => 0.00,
                'description' => "Direct customer retail bill payment (100% ISP Net)",
            ];
            return $splits;
        }

        // Scale tier costs/margins proportionally when payment spans multiple months or discounted amount
        $scaleFactor = ($retailPrice > 0 && abs($totalPaid - $retailPrice) > 0.01) ? ($totalPaid / $retailPrice) : 1.0;

        // Fetch cost prices for each tier member (scaled to paid period)
        $tierCosts = [];
        foreach ($ancestors as $member) {
            $uid = (int)$member['user_id'];
            $baseCost = $this->getTierPackageCost($tenantId, $uid, $packageId, $retailPrice, $member['tier_level']);
            $tierCosts[$uid] = round($baseCost * $scaleFactor, 2);
        }
        $effectiveRetail = round($retailPrice * $scaleFactor, 2);

        // Iterate through chain:
        // Index 0 is ISP Root
        // Index N-1 is Direct Seller (e.g., Agent)
        $ispUser = $ancestors[0];
        $directSeller = $ancestors[$chainCount - 1];

        // 1. Direct Seller Profit: Effective Retail - Direct Seller Cost Price
        $directSellerUid = (int)$directSeller['user_id'];
        $directSellerCost = $tierCosts[$directSellerUid];
        $directSellerMargin = max(0.00, round($effectiveRetail - $directSellerCost, 2));

        $splits[$directSellerUid] = [
            'user_id' => $directSellerUid,
            'username' => $directSeller['username'],
            'role' => $directSeller['role'],
            'tier_level' => $directSeller['tier_level'],
            'is_isp' => false,
            'amount' => $directSellerMargin,
            'cost_price' => $directSellerCost,
            'description' => "Retail ৳{$effectiveRetail} - Cost ৳{$directSellerCost} = Margin ৳{$directSellerMargin}",
        ];

        // 2. Intermediate Parents: Child Cost - Current Tier Cost
        for ($i = $chainCount - 1; $i >= 1; $i--) {
            $child = $ancestors[$i];
            $parent = $ancestors[$i - 1];

            $childUid = (int)$child['user_id'];
            $parentUid = (int)$parent['user_id'];

            if ($parentUid === (int)$ispUser['user_id']) {
                // We reached the ISP level; ISP base net is handled below
                continue;
            }

            $childCost = $tierCosts[$childUid];
            $parentCost = $tierCosts[$parentUid];
            $intermediateMargin = max(0.00, round($childCost - $parentCost, 2));

            $splits[$parentUid] = [
                'user_id' => $parentUid,
                'username' => $parent['username'],
                'role' => $parent['role'],
                'tier_level' => $parent['tier_level'],
                'is_isp' => false,
                'amount' => $intermediateMargin,
                'cost_price' => $parentCost,
                'description' => "Child Cost ৳{$childCost} - Cost ৳{$parentCost} = Margin ৳{$intermediateMargin}",
            ];
        }

        // 3. ISP Base Net Received: Cost price of the first child right below ISP
        $level1Child = $ancestors[1]; // First downline tier under ISP
        $level1Uid = (int)$level1Child['user_id'];
        $ispNetReceived = max(0.00, round($tierCosts[$level1Uid], 2));

        $ispUid = (int)$ispUser['user_id'];
        $splits[$ispUid] = [
            'user_id' => $ispUid,
            'username' => $ispUser['username'],
            'role' => $ispUser['role'],
            'tier_level' => 0,
            'is_isp' => true,
            'amount' => $ispNetReceived,
            'cost_price' => $ispNetReceived,
            'description' => "Base net collection from downline #{$level1Child['username']}",
        ];

        // 4. Strict Double-Entry Reconciliation: Verify total disbursed matches customer payment
        $sumDisbursed = 0.0;
        foreach ($splits as $item) {
            $sumDisbursed += $item['amount'];
        }
        $sumDisbursed = round($sumDisbursed, 2);

        // If there is any fractional rounding discrepancy between retail price and total paid:
        $diff = round($totalPaid - $sumDisbursed, 2);
        if (abs($diff) > 0.0001) {
            $adjustedIsp = round($splits[$ispUid]['amount'] + $diff, 2);
            if ($adjustedIsp < 0) {
                throw new DomainException("Payment amount ({$totalPaid}) is insufficient to cover downline margin splits ({$sumDisbursed}).");
            }
            $splits[$ispUid]['amount'] = $adjustedIsp;
        }

        return $splits;
    }

    /**
     * Retrieves the agreed cost price for a user and package
     */
    private function getTierPackageCost(
        int $tenantId, 
        int $userId, 
        int $packageId, 
        float $retailPrice, 
        int $tierLevel
    ): float {
        // Check tier_packages first
        if ($packageId > 0) {
            $stmt = $this->db->prepare("SELECT cost_price, commission_rate FROM tier_packages 
                WHERE tenant_id = :tid AND user_id = :uid AND package_id = :pid LIMIT 1");
            $stmt->execute(['tid' => $tenantId, 'uid' => $userId, 'pid' => $packageId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            $stmt->closeCursor();

            if ($row && (float)$row['cost_price'] > 0) {
                return (float)$row['cost_price'];
            }
            if ($row && (float)$row['commission_rate'] > 0) {
                $comm = (float)$row['commission_rate'];
                return round($retailPrice - ($retailPrice * ($comm / 100)), 2);
            }

            // Check legacy reseller_plan_permission
            $stmtLegacy = $this->db->prepare("SELECT sell_price, pop_profit_percent FROM reseller_plan_permission 
                WHERE user_id = :uid AND access_profile_id = :pid LIMIT 1");
            $stmtLegacy->execute(['uid' => $userId, 'pid' => $packageId]);
            $legRow = $stmtLegacy->fetch(PDO::FETCH_ASSOC);
            $stmtLegacy->closeCursor();

            if ($legRow && (float)$legRow['sell_price'] > 0) {
                return (float)$legRow['sell_price'];
            }
            if ($legRow && (float)$legRow['pop_profit_percent'] > 0) {
                $comm = (float)$legRow['pop_profit_percent'];
                return round($retailPrice - ($retailPrice * ($comm / 100)), 2);
            }
        }

        // Default MRP fallback when no custom price/commission is configured for downline tiers
        return ($tierLevel === 0) ? 0.00 : $retailPrice;
    }
}
