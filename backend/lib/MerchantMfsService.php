<?php
/**
 * Mugdho ISP SaaS - Merchant MFS Auto-Capture, Matching & Reconciliation Engine
 *
 * Security invariants:
 * - Strict tenant & downward hierarchy isolation (no cross-tenant or sibling access).
 * - Explicit RBAC permission `can_use_merchant_app` required for non-admin tiers.
 * - Idempotent `(tenant_id, gateway, trx_id)` lock prevents duplicate top-ups.
 * - Reseller-received payments enforce reseller wallet balance deduction before renewal.
 * - ISP-Admin-received payments settle via PaymentGatewayService + automatic reseller commission split.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/HierarchySecurityService.php';
require_once __DIR__ . '/WalletLedgerService.php';
require_once __DIR__ . '/PaymentGatewayService.php';
require_once __DIR__ . '/MikrotikSyncService.php';
require_once __DIR__ . '/TenantSequenceService.php';
require_once __DIR__ . '/ActivityLogger.php';
require_once __DIR__ . '/RedisClient.php';
require_once __DIR__ . '/JWT.php';

class MerchantMfsService {
    private static bool $schemaEnsured = false;

    public const VALID_GATEWAYS = ['bkash', 'nagad', 'rocket', 'upay', 'bank'];

    public static function ensureTables(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `merchant_mfs_events` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `receiver_user_id` bigint(20) unsigned NOT NULL,
            `receiver_role` varchar(32) NOT NULL DEFAULT 'isp_admin',
            `gateway` varchar(32) NOT NULL,
            `payment_channel` enum('merchant_payment','send_money','cash_in','other') NOT NULL DEFAULT 'merchant_payment',
            `source_type` enum('sms','notification','manual') NOT NULL DEFAULT 'sms',
            `sender_phone` varchar(32) DEFAULT NULL,
            `sender_name` varchar(120) DEFAULT NULL,
            `amount` decimal(12,2) NOT NULL,
            `trx_id` varchar(80) NOT NULL,
            `raw_reference` varchar(160) DEFAULT NULL,
            `status` enum('matched','unmatched','ignored') NOT NULL DEFAULT 'unmatched',
            `unmatched_reason` varchar(120) DEFAULT NULL,
            `matched_customer_id` bigint(20) unsigned DEFAULT NULL,
            `transaction_id` bigint(20) unsigned DEFAULT NULL,
            `payment_intent_id` bigint(20) unsigned DEFAULT NULL,
            `received_at` datetime NOT NULL DEFAULT current_timestamp(),
            `reconciled_at` datetime DEFAULT NULL,
            `reconciled_by` bigint(20) unsigned DEFAULT NULL,
            `notes` varchar(255) DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `uk_mfs_tenant_gw_trx` (`tenant_id`, `gateway`, `trx_id`),
            KEY `idx_mfs_tenant_status` (`tenant_id`, `status`, `received_at`),
            KEY `idx_mfs_receiver` (`receiver_user_id`, `status`),
            KEY `idx_mfs_txn` (`transaction_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        // Ensure permission checkbox exists for Resellers / Sub-Resellers / Agents
        $db->exec("INSERT IGNORE INTO `permissions` (`permission_code`, `name`, `category`, `description`)
            VALUES (
                'can_use_merchant_app',
                'Use Merchant App (MFS Auto-Topup)',
                'billing',
                'Allow user to log in to the Merchant App and auto-topup downline customers from received MFS payments (requires wallet balance).'
            )");

        self::$schemaEnsured = true;
    }

    public static function canUseMerchantApp(array $user): bool {
        $role = strtolower((string)($user['role'] ?? ''));
        if ($role === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            return false;
        }
        if (HierarchySecurityService::isIspAdmin($user)) {
            return true;
        }
        return HierarchySecurityService::hasPermission((int)$user['user_id'], 'can_use_merchant_app');
    }

    /**
     * Normalize BD phone to last 11 digits (01XXXXXXXXX).
     */
    public static function normalizePhone(?string $phone): string {
        $digits = preg_replace('/\D+/', '', (string)$phone);
        if (strlen($digits) >= 11 && str_starts_with(substr($digits, -11), '01')) {
            return substr($digits, -11);
        }
        if (strlen($digits) === 10 && str_starts_with($digits, '1')) {
            return '0' . $digits;
        }
        return $digits;
    }

    /**
     * Parse incoming MFS SMS / Notification safely.
     * Rejects outgoing transactions & non-financial messages (OTPs).
     */
    public static function parseMfsMessage(string $rawText, ?string $gatewayHint = null): ?array {
        $text = trim(preg_replace('/\s+/', ' ', $rawText));
        if ($text === '') {
            return null;
        }

        // Security filter: never process OTPs or outgoing debits
        if (preg_match('/\b(otp|one[\s-]?time|verification\s+code|pin\s+is|you\s+have\s+sent|cash\s+out|payment\s+of\s+(?:tk|bdt)[\s.,0-9]+\s+to)\b/i', $text)) {
            if (!preg_match('/(you\s+(?:have\s+)?received|received\s+(?:payment|tk|bdt|৳|money|from)|payment\s+received|money\s+received|payment\s+(?:of\s+)?(?:tk|bdt|৳)[\s.,0-9]+\s+received|credited)/i', $text)) {
                return null;
            }
        }

        $lower = strtolower($text);
        $hint = strtolower(trim((string)$gatewayHint));

        $gateway = in_array($hint, self::VALID_GATEWAYS, true) ? $hint : '';
        if ($gateway === '') {
            if (str_contains($lower, 'bkash')) $gateway = 'bkash';
            elseif (str_contains($lower, 'nagad')) $gateway = 'nagad';
            elseif (str_contains($lower, 'rocket') || str_contains($lower, 'dbbl')) $gateway = 'rocket';
            elseif (str_contains($lower, 'upay')) $gateway = 'upay';
        }
        if ($gateway === '') {
            return null;
        }

        // Determine channel: Merchant Payment vs Personal Send Money
        $channel = 'other';
        if (preg_match('/(received\s+payment|payment\s+received|customer\s+payment|merchant|payment\s+(?:of\s+)?(?:tk|bdt|৳)[\s.,0-9]+\s+received)/i', $text)) {
            $channel = 'merchant_payment';
        } elseif (preg_match('/(cash\s*in)/i', $text)) {
            $channel = 'cash_in';
        } elseif (preg_match('/(have\s+received\s+tk|you\s+received|money\s+received|received\s+(?:tk|bdt|৳)|sent\s+you|credited)/i', $text)) {
            $channel = 'send_money';
        }
        if ($channel === 'other') {
            return null;
        }

        // Amount: e.g. Tk 500.00, BDT 1,200.50, or 500.00 Tk
        $amount = 0.0;
        if (preg_match('/(?:amount[:\s]*)?(?:tk|bdt|৳)\.?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i', $text, $mAmt)) {
            $amount = (float)str_replace(',', '', $mAmt[1]);
        } elseif (preg_match('/(?:amount[:\s]*)?([0-9][0-9,]*(?:\.\d{1,2})?)\s*(?:tk|bdt|৳)\b/i', $text, $mAmt2)) {
            $amount = (float)str_replace(',', '', $mAmt2[1]);
        }
        if ($amount <= 0) {
            return null;
        }

        // TrxID / TxnID / Transaction ID
        $trxId = '';
        if (preg_match('/(?:trx\s*id|txn\s*id|txnid|trxid|trans(?:action)?\s*id)\s*[:.#-]?\s*([A-Z0-9]{6,32})/i', $text, $mTrx)) {
            $trxId = strtoupper(trim($mTrx[1]));
        }
        if ($trxId === '') {
            return null;
        }

        // Sender phone
        $senderPhone = '';
        if (preg_match('/(?:from|sender|a\/c)\s*[:#]?\s*(\+?88)?(01[3-9]\d{8})/i', $text, $mPh)) {
            $senderPhone = $mPh[2];
        } elseif (preg_match('/\b(\+?88)?(01[3-9]\d{8})\b/', $text, $mPh2)) {
            $senderPhone = $mPh2[2];
        }

        // Reference (optional)
        $reference = '';
        if (preg_match('/(?:ref(?:erence)?)\s*[:.#-]?\s*([A-Za-z0-9_.\-@]{1,64})/i', $text, $mRef)) {
            $candidate = trim($mRef[1], " \t\n\r\0\x0B.,;");
            if (!in_array(strtolower($candidate), ['na', 'n/a', 'none', 'fee', 'balance'], true)) {
                $reference = $candidate;
            }
        }

        return [
            'gateway' => $gateway,
            'paymentChannel' => $channel,
            'amount' => round($amount, 2),
            'trxId' => $trxId,
            'senderPhone' => $senderPhone,
            'rawReference' => $reference,
        ];
    }

    /**
     * Find a matching customer within tenant (and receiver downline if non-admin).
     */
    private static function findMatchingCustomer(
        PDO $db,
        int $tenantId,
        array $receiverUser,
        string $rawReference,
        string $senderPhone,
        bool $allowSenderPhoneMatch
    ): ?array {
        $isLevel0 = HierarchySecurityService::isIspAdmin($receiverUser);
        $receiverUid = (int)$receiverUser['user_id'];

        $findBySql = function (string $whereExtra, array $bind) use ($db, $tenantId, $isLevel0, $receiverUid) {
            $stmt = $db->prepare("
                SELECT c.customer_id, c.tenant_id, c.customer_code, c.full_name, c.phone, c.owner_id,
                       cs.customer_service_id, cs.access_profile_id, cs.expires_at,
                       ap.profile_name, ap.price as package_price
                FROM customers c
                LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                LEFT JOIN customer_network_accounts cna ON cna.customer_id = c.customer_id
                WHERE c.tenant_id = :tid AND ({$whereExtra})
                ORDER BY cs.customer_service_id DESC
                LIMIT 5
            ");
            $bind['tid'] = $tenantId;
            $stmt->execute($bind);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
            if (empty($rows)) {
                return null;
            }

            // Filter by downline access for non-admin receivers
            $scoped = [];
            $seenIds = [];
            foreach ($rows as $r) {
                $cid = (int)$r['customer_id'];
                if (isset($seenIds[$cid])) continue;
                $seenIds[$cid] = true;
                if ($isLevel0 || HierarchySecurityService::canAccessCustomer($receiverUid, $cid, $tenantId)) {
                    $scoped[] = $r;
                }
            }
            return count($scoped) === 1 ? $scoped[0] : null;
        };

        $refTrim = trim($rawReference);
        if ($refTrim !== '') {
            $refClean = ltrim($refTrim, '#');
            $refNoCid = preg_replace('/^cid[-_]?/i', '', $refClean);
            $matched = $findBySql(
                'LOWER(c.customer_code) = LOWER(:r1) OR LOWER(c.customer_code) = LOWER(:r2) OR LOWER(cna.username) = LOWER(:r3) OR c.customer_id = :rid',
                [
                    'r1' => $refClean,
                    'r2' => $refNoCid,
                    'r3' => $refClean,
                    'rid' => ctype_digit($refNoCid) ? (int)$refNoCid : -1,
                ]
            );
            if ($matched) {
                return $matched;
            }

            // Fallback: allow customer phone number in the payment Reference field (e.g. 017..., 88017..., +88017...)
            $refNormPhone = self::normalizePhone($refClean);
            if (strlen($refNormPhone) === 11) {
                $matchedByRefPhone = $findBySql(
                    "REPLACE(REPLACE(REPLACE(c.phone, '+88', ''), '-', ''), ' ', '') LIKE :ph",
                    ['ph' => '%' . $refNormPhone]
                );
                if ($matchedByRefPhone) {
                    return $matchedByRefPhone;
                }
            }
        }

        if ($allowSenderPhoneMatch) {
            $normPhone = self::normalizePhone($senderPhone);
            if (strlen($normPhone) === 11) {
                $matchedByPhone = $findBySql(
                    "REPLACE(REPLACE(REPLACE(c.phone, '+88', ''), '-', ''), ' ', '') LIKE :ph",
                    ['ph' => '%' . $normPhone]
                );
                if ($matchedByPhone) {
                    return $matchedByPhone;
                }
            }
        }

        return null;
    }

    /**
     * Ingest MFS transaction from Merchant App, run auto-matching & settlement,
     * or store cleanly in Unmatched Queue.
     */
    public static function ingestMfsPayment(PDO $db, array $receiverUser, int $tenantId, array $input): array {
        self::ensureTables($db);

        if (!self::canUseMerchantApp($receiverUser)) {
            return ['success' => false, 'statusCode' => 403, 'message' => 'Permission denied to use Merchant App.'];
        }

        // Parse either raw text or pre-parsed structured fields
        $rawText = trim((string)($input['raw_text'] ?? $input['message'] ?? ''));
        $gatewayHint = strtolower(trim((string)($input['gateway'] ?? '')));
        $parsedFromText = $rawText !== '' ? self::parseMfsMessage($rawText, $gatewayHint) : null;

        $gateway = strtolower(trim((string)($parsedFromText['gateway'] ?? $input['gateway'] ?? '')));
        if (!in_array($gateway, self::VALID_GATEWAYS, true)) {
            return ['success' => false, 'statusCode' => 400, 'message' => 'Unsupported or unknown payment provider.'];
        }

        $channel = strtolower(trim((string)($parsedFromText['paymentChannel'] ?? $input['payment_channel'] ?? 'merchant_payment')));
        if (!in_array($channel, ['merchant_payment', 'send_money', 'cash_in', 'other'], true)) {
            $channel = 'other';
        }

        $sourceType = strtolower(trim((string)($input['source_type'] ?? 'sms')));
        if (!in_array($sourceType, ['sms', 'notification', 'manual'], true)) {
            $sourceType = 'sms';
        }

        $amount = round((float)($parsedFromText['amount'] ?? $input['amount'] ?? 0), 2);
        $trxId = strtoupper(substr(trim((string)($parsedFromText['trxId'] ?? $input['trx_id'] ?? '')), 0, 80));
        $senderPhone = self::normalizePhone((string)($parsedFromText['senderPhone'] ?? $input['sender_phone'] ?? ''));
        $rawReference = substr(trim((string)($parsedFromText['rawReference'] ?? $input['reference'] ?? '')), 0, 160);
        $allowPhoneMatch = !empty($input['allow_phone_match']) || self::isTenantPhoneMatchEnabled($db, $tenantId);

        if ($amount <= 0 || $trxId === '') {
            return ['success' => false, 'statusCode' => 400, 'message' => 'Valid positive amount and Transaction ID are required.'];
        }

        // Distributed advisory lock prevents concurrent HTTP calls (e.g. SMS + Notification + Inbox scan)
        // from ever settling the same TrxID in parallel before merchant_mfs_events is written.
        $lockKey = substr('mfs_' . $tenantId . '_' . preg_replace('/[^a-z0-9_]/i', '_', $gateway . '_' . $trxId), 0, 64);
        $gotLock = false;
        try {
            $lkStmt = $db->prepare('SELECT GET_LOCK(:lk, 10)');
            $lkStmt->execute(['lk' => $lockKey]);
            $gotLock = ((int)$lkStmt->fetchColumn()) === 1;
        } catch (\Throwable $e) {
            $gotLock = false;
        }

        if (!$gotLock) {
            return [
                'success' => true,
                'duplicate' => true,
                'status' => 'processing',
                'message' => 'Transaction already being processed.',
            ];
        }

        try {
            // Strict idempotency check across MFS events, payment_intents, and transactions
            $dupStmt = $db->prepare("SELECT * FROM `merchant_mfs_events` WHERE `tenant_id` = :tid AND `gateway` = :gw AND `trx_id` = :trx LIMIT 1");
            $dupStmt->execute(['tid' => $tenantId, 'gw' => $gateway, 'trx' => $trxId]);
            $existing = $dupStmt->fetch(PDO::FETCH_ASSOC);
            if ($existing) {
                return [
                    'success' => true,
                    'duplicate' => true,
                    'status' => $existing['status'],
                    'eventId' => (int)$existing['id'],
                    'message' => 'Transaction already recorded.',
                ];
            }

            $dupPi = $db->prepare("SELECT id FROM `payment_intents` WHERE `tenant_id` = :tid AND (`transaction_ref` = :r1 OR `gateway_payment_id` = :r2) AND `status` IN ('completed', 'initiated') LIMIT 1");
            $dupPi->execute(['tid' => $tenantId, 'r1' => $trxId, 'r2' => $trxId]);
            if ($dupPi->fetch()) {
                return [
                    'success' => true,
                    'duplicate' => true,
                    'status' => 'matched',
                    'message' => 'Transaction already settled.',
                ];
            }

            $dupTxn = $db->prepare("SELECT transaction_id FROM `transactions` WHERE `tenant_id` = :tid AND `transaction_ref` = :ref AND `transaction_type` IN ('GATEWAY_PAYMENT', 'UNMATCHED_PAYMENT', 'RESELLER_RECHARGE', 'INVOICE_PAYMENT') LIMIT 1");
            $dupTxn->execute(['tid' => $tenantId, 'ref' => $trxId]);
            if ($dupTxn->fetch()) {
                return [
                    'success' => true,
                    'duplicate' => true,
                    'status' => 'matched',
                    'message' => 'Transaction already recorded on ledger.',
                ];
            }

            $receiverUid = (int)$receiverUser['user_id'];
            $receiverRole = (string)($receiverUser['role'] ?? 'isp_admin');

            // Atomically CLAIM the unique (tenant_id, gateway, trx_id) row BEFORE renewing/settling!
            try {
                $claimStmt = $db->prepare("INSERT INTO `merchant_mfs_events` (
                        `tenant_id`, `receiver_user_id`, `receiver_role`, `gateway`, `payment_channel`, `source_type`,
                        `sender_phone`, `amount`, `trx_id`, `raw_reference`,
                        `status`, `unmatched_reason`, `received_at`
                    ) VALUES (
                        :tid, :ruid, :rrole, :gw, :chan, :src,
                        :sph, :amt, :trx, :ref,
                        'unmatched', 'processing', NOW()
                    )");
                $claimStmt->execute([
                    'tid' => $tenantId,
                    'ruid' => $receiverUid,
                    'rrole' => $receiverRole,
                    'gw' => $gateway,
                    'chan' => $channel,
                    'src' => $sourceType,
                    'sph' => $senderPhone !== '' ? $senderPhone : null,
                    'amt' => $amount,
                    'trx' => $trxId,
                    'ref' => $rawReference !== '' ? $rawReference : null,
                ]);
                $claimedEventId = (int)$db->lastInsertId();
            } catch (\PDOException $dupEx) {
                return [
                    'success' => true,
                    'duplicate' => true,
                    'status' => 'matched',
                    'message' => 'Transaction already recorded.',
                ];
            }

            $customer = self::findMatchingCustomer($db, $tenantId, $receiverUser, $rawReference, $senderPhone, $allowPhoneMatch);

            if ($customer) {
                $settle = self::settleMatchedCustomer(
                    $db,
                    $receiverUser,
                    $tenantId,
                    $customer,
                    $gateway,
                    $trxId,
                    $amount,
                    $rawReference,
                    $senderPhone,
                    $channel,
                    $sourceType
                );

                if (!empty($settle['success'])) {
                    $upEv = $db->prepare("UPDATE `merchant_mfs_events`
                        SET `sender_name` = :sname,
                            `status` = 'matched',
                            `unmatched_reason` = NULL,
                            `matched_customer_id` = :cid,
                            `transaction_id` = :txnid,
                            `payment_intent_id` = :piid,
                            `reconciled_at` = NOW(),
                            `reconciled_by` = :ruid2
                        WHERE `id` = :evid LIMIT 1");
                    $upEv->execute([
                        'sname' => $customer['full_name'] ?? null,
                        'cid' => (int)$customer['customer_id'],
                        'txnid' => $settle['transaction_id'] ?? null,
                        'piid' => $settle['payment_intent_id'] ?? null,
                        'ruid2' => $receiverUid,
                        'evid' => $claimedEventId,
                    ]);

                    return [
                        'success' => true,
                        'duplicate' => false,
                        'status' => 'matched',
                        'eventId' => $claimedEventId,
                        'customerName' => $customer['full_name'],
                        'customerCode' => $customer['customer_code'],
                        'amount' => $amount,
                        'trxId' => $trxId,
                        'message' => "Auto-topped up {$customer['full_name']} ({$customer['customer_code']}) ৳" . number_format($amount, 0),
                    ];
                }

                // Reseller insufficient balance -> keep safely in Unmatched Queue
                $unmatchedReason = $settle['reason'] ?? 'settlement_pending';
            } else {
                // Fallback: Check pending Captive Portal Hotspot Self-Buy orders
                require_once __DIR__ . '/HotspotService.php';
                $hsOrderMatch = HotspotService::tryMatchMfsOrder($db, $tenantId, $rawReference, $senderPhone, $amount, $gateway, $trxId);
                if (!empty($hsOrderMatch['success'])) {
                    try {
                        $db->prepare("INSERT INTO transactions 
                            (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description, metadata)
                            VALUES (:tid, NULL, :ref, 'GATEWAY_PAYMENT', :amt, :gw, :uid, 'mfs_hotspot', :desc, :meta)")
                           ->execute([
                               'tid' => $tenantId,
                               'ref' => $trxId,
                               'amt' => $amount,
                               'gw' => $gateway,
                               'uid' => $receiverUid,
                               'desc' => strtoupper($gateway) . " MFS Hotspot Order ({$hsOrderMatch['order_ref']})",
                               'meta' => json_encode(['flow' => 'hotspot_purchase', 'order_ref' => $hsOrderMatch['order_ref'], 'voucher_code' => $hsOrderMatch['voucher_code']]),
                           ]);
                        $txnIdHs = (int)$db->lastInsertId();
                    } catch (\Throwable $ignore) {
                        $txnIdHs = null;
                    }
                    $db->prepare("UPDATE `merchant_mfs_events`
                        SET `status` = 'matched',
                            `unmatched_reason` = NULL,
                            `transaction_id` = :txnid,
                            `reconciled_at` = NOW(),
                            `reconciled_by` = :ruid2,
                            `notes` = :notes
                        WHERE `id` = :evid LIMIT 1")
                       ->execute([
                           'txnid' => $txnIdHs,
                           'ruid2' => $receiverUid,
                           'notes' => "Hotspot portal order {$hsOrderMatch['order_ref']} activated ({$hsOrderMatch['voucher_code']})",
                           'evid' => $claimedEventId,
                       ]);

                    return [
                        'success' => true,
                        'duplicate' => false,
                        'status' => 'matched',
                        'eventId' => $claimedEventId,
                        'customerName' => $hsOrderMatch['voucher_code'],
                        'customerCode' => $hsOrderMatch['order_ref'],
                        'amount' => $amount,
                        'trxId' => $trxId,
                        'message' => "Activated Hotspot user {$hsOrderMatch['voucher_code']} (Order {$hsOrderMatch['order_ref']}) ৳" . number_format($amount, 0),
                    ];
                }
                $unmatchedReason = $rawReference === '' ? 'no_reference' : 'customer_not_found';
            }

            return self::storeUnmatchedEvent(
                $db,
                $receiverUser,
                $tenantId,
                $gateway,
                $channel,
                $sourceType,
                $senderPhone,
                $amount,
                $trxId,
                $rawReference,
                $unmatchedReason,
                $customer ? (int)$customer['customer_id'] : null,
                $claimedEventId
            );
        } finally {
            try {
                $relStmt = $db->prepare('DO RELEASE_LOCK(:lk)');
                $relStmt->execute(['lk' => $lockKey]);
            } catch (\Throwable $e) {}
        }
    }

    /**
     * Store unmatched MFS payment atomically into BOTH `transactions` (UNMATCHED_PAYMENT) and `merchant_mfs_events`.
     */
    private static function storeUnmatchedEvent(
        PDO $db,
        array $receiverUser,
        int $tenantId,
        string $gateway,
        string $channel,
        string $sourceType,
        string $senderPhone,
        float $amount,
        string $trxId,
        string $rawReference,
        string $reason,
        ?int $suggestedCustomerId = null,
        ?int $existingEventId = null
    ): array {
        $receiverUid = (int)$receiverUser['user_id'];
        $receiverRole = (string)($receiverUser['role'] ?? 'isp_admin');

        $meta = [
            'source' => 'merchant_app',
            'source_type' => $sourceType,
            'payment_channel' => $channel,
            'reference' => $rawReference,
            'sender_phone' => $senderPhone,
            'receiver_user_id' => $receiverUid,
            'receiver_role' => $receiverRole,
            'unmatched_reason' => $reason,
            'suggested_customer_id' => $suggestedCustomerId,
        ];

        $chanLabel = $channel === 'send_money' ? 'Send Money' : 'Merchant Payment';
        $refNote = $rawReference !== '' ? "Ref: {$rawReference}" : 'No Reference';
        $desc = "Unmatched MFS ({$chanLabel}) via " . strtoupper($gateway) . " - {$refNote}";

        $db->beginTransaction();
        try {
            $insTxn = $db->prepare("INSERT INTO `transactions`
                (`tenant_id`, `customer_id`, `transaction_ref`, `transaction_type`, `amount`, `method`, `collector_user_id`, `initiator_user_id`, `initiator_role`, `description`, `metadata`, `created_at`)
                VALUES (:tid, NULL, :ref, 'UNMATCHED_PAYMENT', :amt, :method, :cuid, :iuid, :irole, :desc, :meta, NOW())");
            $insTxn->execute([
                'tid' => $tenantId,
                'ref' => $trxId,
                'amt' => $amount,
                'method' => $gateway,
                'cuid' => $receiverUid,
                'iuid' => $receiverUid,
                'irole' => $receiverRole,
                'desc' => $desc,
                'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
            ]);
            $txnId = (int)$db->lastInsertId();

            if ($existingEventId !== null && $existingEventId > 0) {
                $upEv = $db->prepare("UPDATE `merchant_mfs_events`
                    SET `status` = 'unmatched',
                        `unmatched_reason` = :reason,
                        `matched_customer_id` = :scid,
                        `transaction_id` = :txnid
                    WHERE `id` = :evid LIMIT 1");
                $upEv->execute([
                    'reason' => $reason,
                    'scid' => $suggestedCustomerId,
                    'txnid' => $txnId,
                    'evid' => $existingEventId,
                ]);
                $evId = $existingEventId;
            } else {
                $insEv = $db->prepare("INSERT INTO `merchant_mfs_events` (
                        `tenant_id`, `receiver_user_id`, `receiver_role`, `gateway`, `payment_channel`, `source_type`,
                        `sender_phone`, `amount`, `trx_id`, `raw_reference`,
                        `status`, `unmatched_reason`, `matched_customer_id`, `transaction_id`, `received_at`
                    ) VALUES (
                        :tid, :ruid, :rrole, :gw, :chan, :src,
                        :sph, :amt, :trx, :ref,
                        'unmatched', :reason, :scid, :txnid, NOW()
                    )");
                $insEv->execute([
                    'tid' => $tenantId,
                    'ruid' => $receiverUid,
                    'rrole' => $receiverRole,
                    'gw' => $gateway,
                    'chan' => $channel,
                    'src' => $sourceType,
                    'sph' => $senderPhone !== '' ? $senderPhone : null,
                    'amt' => $amount,
                    'trx' => $trxId,
                    'ref' => $rawReference !== '' ? $rawReference : null,
                    'reason' => $reason,
                    'scid' => $suggestedCustomerId,
                    'txnid' => $txnId,
                ]);
                $evId = (int)$db->lastInsertId();
            }

            $db->commit();

            $msg = $reason === 'insufficient_reseller_balance'
                ? 'Insufficient reseller wallet balance for auto-renewal. Saved to Unmatched Queue.'
                : 'Reference missing or did not match a customer. Saved to Unmatched Queue.';

            return [
                'success' => true,
                'duplicate' => false,
                'status' => 'unmatched',
                'reason' => $reason,
                'eventId' => $evId,
                'transactionId' => $txnId,
                'amount' => $amount,
                'trxId' => $trxId,
                'message' => $msg,
            ];
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('MerchantMfsService::storeUnmatchedEvent error: ' . $e->getMessage());
            return [
                'success' => false,
                'statusCode' => 500,
                'message' => 'Service temporarily unavailable. Please try again later.',
            ];
        }
    }

    /**
     * Settle a matched customer payment according to receiver role:
     * - ISP Admin (Level 0): settles + runs PaymentSplitService reseller/agent commission split + MikroTik renew.
     * - Reseller/Agent (Level > 0): requires reseller wallet balance deduction via WalletLedgerService + MikroTik renew.
     */
    private static function settleMatchedCustomer(
        PDO $db,
        array $receiverUser,
        int $tenantId,
        array $customer,
        string $gateway,
        string $trxId,
        float $amount,
        string $rawReference,
        string $senderPhone,
        string $channel,
        string $sourceType,
        int $months = 1,
        ?int $existingTxnId = null
    ): array {
        $customerId = (int)$customer['customer_id'];
        $receiverUid = (int)$receiverUser['user_id'];
        $receiverRole = (string)($receiverUser['role'] ?? 'isp_admin');
        $isLevel0 = HierarchySecurityService::isIspAdmin($receiverUser);

        if ($isLevel0) {
            // If reconciling an existing UNMATCHED transaction, remove placeholder intent/handle cleanly inside TXN
            $meta = [
                'user_id' => $receiverUid,
                'role' => $receiverRole,
                'source' => 'merchant_app',
                'source_type' => $sourceType,
                'payment_channel' => $channel,
                'sender_phone' => $senderPhone,
                'sender_name' => $customer['full_name'] ?? '',
                'raw_reference' => $rawReference,
                'channel' => strtoupper($gateway),
                'months' => $months,
                'bank_trx_id' => $trxId,
            ];

            $insPi = $db->prepare("INSERT INTO `payment_intents`
                (`tenant_id`, `customer_id`, `amount`, `gateway`, `gateway_payment_id`, `transaction_ref`, `status`, `metadata`, `created_at`)
                VALUES (:tid, :cid, :amt, :gw, :gpid, :ref, 'initiated', :meta, NOW())");
            $insPi->execute([
                'tid' => $tenantId,
                'cid' => $customerId,
                'amt' => $amount,
                'gw' => $gateway,
                'gpid' => $trxId,
                'ref' => $trxId,
                'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
            ]);
            $piId = (int)$db->lastInsertId();

            if ($existingTxnId !== null) {
                $db->prepare("UPDATE `transactions` SET `transaction_ref` = :oldref WHERE `transaction_id` = :txid AND `transaction_type` = 'UNMATCHED_PAYMENT'")
                   ->execute(['oldref' => 'UNM-' . $existingTxnId . '-' . $trxId, 'txid' => $existingTxnId]);
            }

            $res = PaymentGatewayService::processPaymentSuccess(
                $db,
                $tenantId,
                $gateway,
                $trxId,
                $trxId,
                $amount,
                $customerId,
                null,
                $meta
            );

            if (empty($res['success'])) {
                $db->prepare("DELETE FROM `payment_intents` WHERE `id` = :id")->execute(['id' => $piId]);
                return [
                    'success' => false,
                    'reason' => 'settlement_failed',
                    'message' => $res['message'] ?? 'Unable to settle payment.',
                ];
            }

            if ($existingTxnId !== null) {
                $db->prepare("DELETE FROM `transactions` WHERE `transaction_id` = :txid AND `transaction_type` = 'UNMATCHED_PAYMENT'")
                   ->execute(['txid' => $existingTxnId]);
            }

            return [
                'success' => true,
                'transaction_id' => !empty($res['transaction_id']) ? (int)$res['transaction_id'] : null,
                'payment_intent_id' => $piId,
                'mikrotik' => $res['mikrotik'] ?? null,
            ];
        }

        // Level > 0 (Reseller / Sub-Reseller / Dealer / Agent): MUST have wallet balance
        $packageId = !empty($customer['access_profile_id']) ? (int)$customer['access_profile_id'] : 0;
        if ($packageId <= 0) {
            $pkgStmt = $db->prepare("SELECT access_profile_id FROM access_profiles WHERE tenant_id = :tid AND status IN ('active', 'enabled') ORDER BY price ASC LIMIT 1");
            $pkgStmt->execute(['tid' => $tenantId]);
            $packageId = (int)($pkgStmt->fetchColumn() ?: 0);
        }
        if ($packageId <= 0) {
            return [
                'success' => false,
                'reason' => 'no_package_assigned',
                'message' => 'Customer has no active package configured.',
            ];
        }

        $db->beginTransaction();
        try {
            $recharge = WalletLedgerService::rechargeWithMarginCascade(
                $receiverUid,
                $customerId,
                $packageId,
                "MFS-{$trxId}",
                $tenantId,
                $months,
                null
            );

            require_once __DIR__ . '/BillingCronService.php';
            $prevOnlineExpireDate = !empty($customer['expires_at']) ? $customer['expires_at'] : null;
            $baseExpTs = (!empty($customer['expires_at']) && strtotime($customer['expires_at']) > time())
                ? strtotime($customer['expires_at'])
                : time();
            $calcOnline = BillingCronService::calculateExpiryAndPricing(
                (int)$tenantId,
                $baseExpTs,
                false,
                $months,
                0,
                (float)$amount
            );
            $newOnlineExpireDate = $calcOnline['newExpireDate'];

            // Settle unpaid invoices + extend service expiry + activate customer
            $stmtInv = $db->prepare("SELECT invoice_id FROM invoices WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue') ORDER BY invoice_id ASC LIMIT 1");
            $stmtInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $invId = $stmtInv->fetchColumn();
            if ($invId) {
                $db->prepare("UPDATE invoices SET status = 'paid', paid_amount = :amt, balance_due = 0.00, payment_method = :pm, paid_at = NOW(), collected_by = COALESCE(collected_by, :coll), charged_user_id = COALESCE(charged_user_id, :chg), previous_expire_date = COALESCE(previous_expire_date, :prev_exp), new_expire_date = :new_exp, updated_at = NOW() WHERE invoice_id = :id")
                   ->execute(['amt' => $amount, 'pm' => $gateway, 'coll' => $receiverUid, 'chg' => $receiverUid, 'prev_exp' => $prevOnlineExpireDate, 'new_exp' => $newOnlineExpireDate, 'id' => $invId]);
            } else {
                $invNo = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'invoice', 4);
                $db->prepare("INSERT INTO invoices (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date, subtotal, total_amount, paid_amount, balance_due, status, payment_method, paid_at, collected_by, charged_user_id, notes, previous_expire_date, new_expire_date, created_at, updated_at)
                    VALUES (:tid, :cid, :csid, :num, :num2, CURDATE(), DATE_ADD(CURDATE(), INTERVAL :days DAY), :sub, :tot, :paid, 0.00, 'paid', :pm, NOW(), :coll, :chg, :notes, :prev_exp, :new_exp, NOW(), NOW())")
                   ->execute([
                       'tid' => $tenantId,
                       'cid' => $customerId,
                       'csid' => !empty($customer['customer_service_id']) ? (int)$customer['customer_service_id'] : null,
                       'num' => $invNo,
                       'num2' => $invNo,
                       'days' => $months * 30,
                       'sub' => $amount,
                       'tot' => $amount,
                       'paid' => $amount,
                       'pm' => $gateway,
                       'coll' => $receiverUid,
                       'chg' => $receiverUid,
                       'notes' => "Merchant App {$gateway} (Txn: {$trxId})",
                       'prev_exp' => $prevOnlineExpireDate,
                       'new_exp' => $newOnlineExpireDate,
                   ]);
                $invId = (int)$db->lastInsertId();
            }

            $db->prepare("UPDATE customer_services
                SET expires_at = :exp,
                    status = 'active',
                    updated_at = NOW()
                WHERE customer_id = :cid AND tenant_id = :tid")
               ->execute(['exp' => $newOnlineExpireDate, 'cid' => $customerId, 'tid' => $tenantId]);

            $db->prepare("UPDATE customers SET status = 'active', billing_status = 'Paid', updated_at = NOW() WHERE customer_id = :cid AND tenant_id = :tid")
               ->execute(['cid' => $customerId, 'tid' => $tenantId]);

            $meta = [
                'user_id' => $receiverUid,
                'role' => $receiverRole,
                'source' => 'merchant_app',
                'source_type' => $sourceType,
                'payment_channel' => $channel,
                'sender_phone' => $senderPhone,
                'sender_name' => $customer['full_name'] ?? '',
                'raw_reference' => $rawReference,
                'channel' => strtoupper($gateway),
                'months' => $months,
                'bank_trx_id' => $trxId,
                'reseller_cost_deducted' => $recharge['actor_cost'] ?? 0,
            ];

            $insPi = $db->prepare("INSERT INTO `payment_intents`
                (`tenant_id`, `customer_id`, `invoice_id`, `amount`, `gateway`, `gateway_payment_id`, `transaction_ref`, `status`, `metadata`, `created_at`)
                VALUES (:tid, :cid, :iid, :amt, :gw, :gpid, :ref, 'completed', :meta, NOW())");
            $insPi->execute([
                'tid' => $tenantId,
                'cid' => $customerId,
                'iid' => $invId ?: null,
                'amt' => $amount,
                'gw' => $gateway,
                'gpid' => $trxId,
                'ref' => $trxId,
                'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
            ]);
            $piId = (int)$db->lastInsertId();

            if ($existingTxnId !== null) {
                $db->prepare("UPDATE `transactions`
                    SET `customer_id` = :cid,
                        `transaction_type` = 'GATEWAY_PAYMENT',
                        `collector_user_id` = :cuid,
                        `description` = :desc,
                        `metadata` = :meta
                    WHERE `transaction_id` = :txid")
                   ->execute([
                       'cid' => $customerId,
                       'cuid' => $receiverUid,
                       'desc' => strtoupper($gateway) . " Merchant App Payment (Ref: {$trxId})",
                       'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
                       'txid' => $existingTxnId,
                   ]);
                $txnId = $existingTxnId;
            } else {
                $insTrx = $db->prepare("INSERT INTO `transactions`
                    (`tenant_id`, `customer_id`, `transaction_ref`, `transaction_type`, `amount`, `method`, `collector_user_id`, `initiator_user_id`, `initiator_role`, `description`, `metadata`, `created_at`)
                    VALUES (:tid, :cid, :ref, 'GATEWAY_PAYMENT', :amt, :gw, :cuid, :iuid, :irole, :desc, :meta, NOW())");
                $insTrx->execute([
                    'tid' => $tenantId,
                    'cid' => $customerId,
                    'ref' => $trxId,
                    'amt' => $amount,
                    'gw' => $gateway,
                    'cuid' => $receiverUid,
                    'iuid' => $receiverUid,
                    'irole' => $receiverRole,
                    'desc' => strtoupper($gateway) . " Merchant App Payment (Ref: {$trxId})",
                    'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
                ]);
                $txnId = (int)$db->lastInsertId();
            }

            $db->commit();

            $mtRes = null;
            try {
                $mtRes = MikrotikSyncService::renewCustomer($db, $customerId);
            } catch (Throwable $mke) {
                $mtRes = ['success' => false];
            }

            try {
                require_once __DIR__ . '/WhatsappService.php';
                WhatsappService::notifyCustomerPaymentReceipt($db, $tenantId, $customerId, (float)$amount);
            } catch (Throwable $waEx) {}

            try {
                require_once __DIR__ . '/SaaSPackageAutoUpgradeService.php';
                SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade($db, (int)$tenantId, $receiverUid > 0 ? $receiverUid : null, 'merchant_mfs_renew');
            } catch (Throwable $upgEx) {}

            return [
                'success' => true,
                'transaction_id' => $txnId,
                'payment_intent_id' => $piId,
                'mikrotik' => $mtRes,
            ];
        } catch (DomainException $de) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            return [
                'success' => false,
                'reason' => 'insufficient_reseller_balance',
                'message' => $de->getMessage(),
            ];
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('MerchantMfsService::settleMatchedCustomer error: ' . $e->getMessage());
            return [
                'success' => false,
                'reason' => 'settlement_failed',
                'message' => 'Service temporarily unavailable. Please try again later.',
            ];
        }
    }

    /**
     * Reconcile an unmatched MFS event/transaction to a customer (used by both Web & Merchant App).
     */
    public static function assignEventToCustomer(
        PDO $db,
        array $actorUser,
        int $tenantId,
        array $params
    ): array {
        self::ensureTables($db);

        if (!self::canUseMerchantApp($actorUser)) {
            return ['success' => false, 'statusCode' => 403, 'message' => 'Permission denied to reconcile payments.'];
        }

        $eventId = !empty($params['event_id']) ? (int)$params['event_id'] : 0;
        $txnIdentifier = trim((string)($params['transaction_id'] ?? $params['transaction_ref'] ?? $params['trx_id'] ?? ''));
        $targetCustomer = trim((string)($params['customer_id'] ?? $params['customer_code'] ?? $params['username'] ?? ''));
        $months = max(1, min(24, (int)($params['months'] ?? 1)));

        if (($eventId <= 0 && $txnIdentifier === '') || $targetCustomer === '') {
            return ['success' => false, 'statusCode' => 400, 'message' => 'Transaction and target customer are required.'];
        }

        // Resolve MFS event and/or transaction
        $event = null;
        if ($eventId > 0) {
            $stEv = $db->prepare("SELECT * FROM `merchant_mfs_events` WHERE `id` = :id AND (`tenant_id` = :tid OR :tid2 = 0) LIMIT 1");
            $stEv->execute(['id' => $eventId, 'tid' => $tenantId, 'tid2' => $tenantId]);
            $event = $stEv->fetch(PDO::FETCH_ASSOC) ?: null;
        } elseif ($txnIdentifier !== '') {
            $stEv = $db->prepare("SELECT * FROM `merchant_mfs_events` WHERE (`transaction_id` = :tidnum OR `trx_id` = :tref) AND (`tenant_id` = :tid OR :tid2 = 0) LIMIT 1");
            $stEv->execute([
                'tidnum' => ctype_digit($txnIdentifier) ? (int)$txnIdentifier : 0,
                'tref' => $txnIdentifier,
                'tid' => $tenantId,
                'tid2' => $tenantId,
            ]);
            $event = $stEv->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        $trx = null;
        $lookupTxnId = $event && !empty($event['transaction_id']) ? (int)$event['transaction_id'] : (ctype_digit($txnIdentifier) ? (int)$txnIdentifier : 0);
        if ($lookupTxnId > 0 || $txnIdentifier !== '') {
            $stTrx = $db->prepare("SELECT * FROM `transactions` WHERE (`transaction_id` = :id OR `transaction_ref` = :ref) AND (`tenant_id` = :tid OR :tid2 = 0) LIMIT 1");
            $stTrx->execute([
                'id' => $lookupTxnId,
                'ref' => $event ? $event['trx_id'] : $txnIdentifier,
                'tid' => $tenantId,
                'tid2' => $tenantId,
            ]);
            $trx = $stTrx->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        if (!$event && !$trx) {
            return ['success' => false, 'statusCode' => 404, 'message' => 'Unmatched payment was not found.'];
        }

        if ($event && $event['status'] === 'matched') {
            return ['success' => false, 'statusCode' => 400, 'message' => 'This payment has already been matched.'];
        }
        if ($trx && !empty($trx['customer_id']) && $trx['transaction_type'] !== 'UNMATCHED_PAYMENT') {
            return ['success' => false, 'statusCode' => 400, 'message' => 'This transaction is already assigned.'];
        }

        $effectiveTenantId = (int)($event['tenant_id'] ?? $trx['tenant_id']);
        $actorUid = (int)$actorUser['user_id'];
        $actorIsAdmin = HierarchySecurityService::isIspAdmin($actorUser);

        $receiverUid = !empty($event['receiver_user_id'])
            ? (int)$event['receiver_user_id']
            : (!empty($trx['collector_user_id']) ? (int)$trx['collector_user_id'] : $actorUid);
        $receiverUser = HierarchySecurityService::getUser($receiverUid) ?: $actorUser;

        if (!$actorIsAdmin && $receiverUid !== $actorUid) {
            return ['success' => false, 'statusCode' => 403, 'message' => 'Access denied for this payment.'];
        }
        if ($actorIsAdmin && !HierarchySecurityService::isIspAdmin($receiverUser)) {
            return ['success' => false, 'statusCode' => 403, 'message' => 'This payment belongs to a reseller account. Use Login As on that account to manage it.'];
        }

        // Locate target customer cleanly
        $stCust = $db->prepare("SELECT c.*, cs.customer_service_id, cs.access_profile_id, cs.expires_at
            FROM customers c
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN customer_network_accounts cna ON cna.customer_id = c.customer_id
            WHERE c.tenant_id = :tid AND (c.customer_id = :cid OR LOWER(c.customer_code) = LOWER(:code) OR LOWER(cna.username) = LOWER(:uname) OR c.phone = :ph)
            ORDER BY cs.customer_service_id DESC LIMIT 1");
        $stCust->execute([
            'tid' => $effectiveTenantId,
            'cid' => ctype_digit($targetCustomer) ? (int)$targetCustomer : 0,
            'code' => $targetCustomer,
            'uname' => $targetCustomer,
            'ph' => $targetCustomer,
        ]);
        $cust = $stCust->fetch(PDO::FETCH_ASSOC);
        if (!$cust) {
            return ['success' => false, 'statusCode' => 404, 'message' => 'Target customer was not found.'];
        }

        $customerId = (int)$cust['customer_id'];
        if (!$actorIsAdmin && !HierarchySecurityService::canAccessCustomer($actorUid, $customerId, $effectiveTenantId)) {
            return ['success' => false, 'statusCode' => 403, 'message' => 'You cannot assign payments to this customer.'];
        }

        $amount = (float)($event['amount'] ?? $trx['amount']);
        $gateway = strtolower((string)($event['gateway'] ?? $trx['method'] ?: 'bkash'));
        $trxRef = (string)($event['trx_id'] ?? $trx['transaction_ref']);
        $senderPhone = (string)($event['sender_phone'] ?? '');
        $rawReference = (string)($event['raw_reference'] ?? '');
        $channel = (string)($event['payment_channel'] ?? 'merchant_payment');
        $sourceType = (string)($event['source_type'] ?? 'manual');

        $settle = self::settleMatchedCustomer(
            $db,
            $receiverUser,
            $effectiveTenantId,
            $cust,
            $gateway,
            $trxRef,
            $amount,
            $rawReference,
            $senderPhone,
            $channel,
            $sourceType,
            $months,
            $trx ? (int)$trx['transaction_id'] : null
        );

        if (empty($settle['success'])) {
            $errMsg = ($settle['reason'] ?? '') === 'insufficient_reseller_balance'
                ? 'Insufficient reseller wallet balance to renew this customer. Please top up wallet first.'
                : ($settle['message'] ?? 'Unable to assign payment.');
            return ['success' => false, 'statusCode' => 400, 'message' => $errMsg];
        }

        if ($event) {
            $db->prepare("UPDATE `merchant_mfs_events`
                SET `status` = 'matched',
                    `unmatched_reason` = NULL,
                    `matched_customer_id` = :cid,
                    `transaction_id` = COALESCE(:txnid, `transaction_id`),
                    `payment_intent_id` = COALESCE(:piid, `payment_intent_id`),
                    `reconciled_at` = NOW(),
                    `reconciled_by` = :actor
                WHERE `id` = :evid")
               ->execute([
                   'cid' => $customerId,
                   'txnid' => $settle['transaction_id'] ?? null,
                   'piid' => $settle['payment_intent_id'] ?? null,
                   'actor' => $actorUid,
                   'evid' => (int)$event['id'],
               ]);
        }

        try {
            ActivityLogger::log([
                'tenant_id' => $effectiveTenantId,
                'user_id' => $actorUid,
                'log_type' => 'financial',
                'action' => 'assign_unmatched_payment',
                'module' => 'payment',
                'target_id' => (string)$customerId,
                'target_type' => 'customer',
                'description' => "Assigned MFS payment {$trxRef} (৳{$amount} via {$gateway}) to {$cust['full_name']} ({$cust['customer_code']})",
                'metadata' => [
                    'trx_id' => $trxRef,
                    'customer_id' => $customerId,
                    'amount' => $amount,
                    'months' => $months,
                ],
            ]);
        } catch (Throwable $ignored) {}

        $stmtExp = $db->prepare("SELECT expires_at FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
        $stmtExp->execute(['cid' => $customerId]);
        $newExpires = $stmtExp->fetchColumn() ?: null;

        RedisClient::invalidateTenantScope($effectiveTenantId, ['dash']);

        return [
            'success' => true,
            'message' => "Payment of ৳" . number_format($amount, 0) . " assigned to {$cust['full_name']} ({$cust['customer_code']}).",
            'data' => [
                'transaction_id' => $settle['transaction_id'] ?? null,
                'transaction_ref' => $trxRef,
                'amount' => $amount,
                'customer_id' => $customerId,
                'customer_code' => $cust['customer_code'],
                'customer_name' => $cust['full_name'],
                'new_expiry' => $newExpires,
            ],
        ];
    }

    /**
     * Dismiss a personal/non-ISP unmatched payment cleanly.
     */
    public static function ignoreEvent(PDO $db, array $actorUser, int $tenantId, array $params): array {
        self::ensureTables($db);
        if (!self::canUseMerchantApp($actorUser)) {
            return ['success' => false, 'statusCode' => 403, 'message' => 'Permission denied.'];
        }

        $eventId = !empty($params['event_id']) ? (int)$params['event_id'] : 0;
        $txnId = !empty($params['transaction_id']) ? (int)$params['transaction_id'] : 0;
        $actorUid = (int)$actorUser['user_id'];
        $actorIsAdmin = HierarchySecurityService::isIspAdmin($actorUser);

        $ev = null;
        if ($eventId > 0) {
            $st = $db->prepare("SELECT * FROM `merchant_mfs_events` WHERE `id` = :id AND `tenant_id` = :tid LIMIT 1");
            $st->execute(['id' => $eventId, 'tid' => $tenantId]);
            $ev = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        } elseif ($txnId > 0) {
            $st = $db->prepare("SELECT * FROM `merchant_mfs_events` WHERE `transaction_id` = :txid AND `tenant_id` = :tid LIMIT 1");
            $st->execute(['txid' => $txnId, 'tid' => $tenantId]);
            $ev = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        if ($ev) {
            $evReceiverId = (int)$ev['receiver_user_id'];
            $evReceiverUser = HierarchySecurityService::getUser($evReceiverId);
            if (!$actorIsAdmin && $evReceiverId !== $actorUid) {
                return ['success' => false, 'statusCode' => 403, 'message' => 'Access denied.'];
            }
            if ($actorIsAdmin && $evReceiverUser && !HierarchySecurityService::isIspAdmin($evReceiverUser)) {
                return ['success' => false, 'statusCode' => 403, 'message' => 'This payment belongs to a reseller account. Use Login As on that account to manage it.'];
            }
            $db->prepare("UPDATE `merchant_mfs_events` SET `status` = 'ignored', `unmatched_reason` = 'ignored_personal', `reconciled_at` = NOW(), `reconciled_by` = :uid WHERE `id` = :id")
               ->execute(['uid' => $actorUid, 'id' => (int)$ev['id']]);
            if (!empty($ev['transaction_id'])) {
                $txnId = (int)$ev['transaction_id'];
            }
        }

        if ($txnId > 0) {
            $db->prepare("UPDATE `transactions` SET `transaction_type` = 'IGNORED_PAYMENT' WHERE `transaction_id` = :id AND `tenant_id` = :tid AND `transaction_type` = 'UNMATCHED_PAYMENT'")
               ->execute(['id' => $txnId, 'tid' => $tenantId]);
        }

        RedisClient::invalidateTenantScope($tenantId, ['dash']);

        return ['success' => true, 'message' => 'Marked as ignored.'];
    }

    public static function isTenantPhoneMatchEnabled(PDO $db, int $tenantId): bool {
        if ($tenantId <= 0) {
            return false;
        }
        try {
            $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings
                WHERE tenant_id = :tid AND setting_key IN ('mfs_portal_enabled', 'mfs_allow_phone_match')");
            $stmt->execute(['tid' => $tenantId]);
            $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
            if (isset($rows['mfs_allow_phone_match'])) {
                return filter_var($rows['mfs_allow_phone_match'], FILTER_VALIDATE_BOOLEAN);
            }
            return !empty($rows['mfs_portal_enabled']) && filter_var($rows['mfs_portal_enabled'], FILTER_VALIDATE_BOOLEAN);
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * Load ISP-configured Merchant App MFS wallet numbers & portal toggle.
     */
    public static function getPortalMfsConfig(PDO $db, int $tenantId): array {
        $defaults = [
            'enabled' => false,
            'allowPhoneMatch' => true,
            'wallets' => [
                'bkash' => ['number' => '', 'channel' => 'send_money'],
                'nagad' => ['number' => '', 'channel' => 'send_money'],
                'rocket' => ['number' => '', 'channel' => 'send_money'],
                'upay' => ['number' => '', 'channel' => 'send_money'],
            ],
            'activeWallets' => [],
        ];
        if ($tenantId <= 0) {
            return $defaults;
        }

        $keys = [
            'mfs_portal_enabled',
            'mfs_allow_phone_match',
            'personal_bkash',
            'bkash_merchant_number',
            'bkash_mfs_channel',
            'personal_nagad',
            'nagad_merchant_number',
            'nagad_mfs_channel',
            'personal_rocket',
            'rocket_mfs_channel',
            'personal_upay',
            'upay_mfs_channel',
        ];
        $ph = implode(',', array_fill(0, count($keys), '?'));
        $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = ? AND setting_key IN ({$ph})");
        $stmt->execute(array_merge([$tenantId], $keys));
        $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $normChan = static fn(?string $c): string =>
            strtolower(trim((string)$c)) === 'merchant_payment' ? 'merchant_payment' : 'send_money';

        $pickFirstNum = static function (string $raw): string {
            $first = trim(explode(',', $raw)[0] ?? '');
            return preg_replace('/[^0-9+\-\s]/', '', $first);
        };

        $wallets = [
            'bkash' => [
                'number' => $pickFirstNum((string)($rows['personal_bkash'] ?? $rows['bkash_merchant_number'] ?? '')),
                'channel' => $normChan($rows['bkash_mfs_channel'] ?? (!empty($rows['bkash_merchant_number']) && empty($rows['personal_bkash']) ? 'merchant_payment' : 'send_money')),
            ],
            'nagad' => [
                'number' => $pickFirstNum((string)($rows['personal_nagad'] ?? $rows['nagad_merchant_number'] ?? '')),
                'channel' => $normChan($rows['nagad_mfs_channel'] ?? (!empty($rows['nagad_merchant_number']) && empty($rows['personal_nagad']) ? 'merchant_payment' : 'send_money')),
            ],
            'rocket' => [
                'number' => $pickFirstNum((string)($rows['personal_rocket'] ?? '')),
                'channel' => $normChan($rows['rocket_mfs_channel'] ?? 'send_money'),
            ],
            'upay' => [
                'number' => $pickFirstNum((string)($rows['personal_upay'] ?? '')),
                'channel' => $normChan($rows['upay_mfs_channel'] ?? 'send_money'),
            ],
        ];

        $labels = [
            'bkash' => 'bKash',
            'nagad' => 'Nagad',
            'rocket' => 'Rocket',
            'upay' => 'Upay',
        ];
        $activeWallets = [];
        foreach ($wallets as $gw => $w) {
            if ($w['number'] !== '') {
                $activeWallets[] = [
                    'gateway' => 'mfs_' . $gw,
                    'provider' => $gw,
                    'type' => 'mfs_manual',
                    'channel' => $w['channel'],
                    'number' => $w['number'],
                    'label' => $labels[$gw],
                    'description' => ($w['channel'] === 'merchant_payment' ? 'Merchant Payment' : 'Send Money') . ' · Auto-Verify',
                ];
            }
        }

        $enabled = isset($rows['mfs_portal_enabled']) && filter_var($rows['mfs_portal_enabled'], FILTER_VALIDATE_BOOLEAN);
        $allowPhone = isset($rows['mfs_allow_phone_match'])
            ? filter_var($rows['mfs_allow_phone_match'], FILTER_VALIDATE_BOOLEAN)
            : true;

        return [
            'enabled' => $enabled,
            'allowPhoneMatch' => $allowPhone,
            'wallets' => $wallets,
            'activeWallets' => $activeWallets,
        ];
    }

    /**
     * Save ISP Merchant App MFS wallet numbers & portal settings.
     */
    public static function savePortalMfsConfig(PDO $db, int $tenantId, array $input): array {
        $enabled = !empty($input['enabled']);
        $allowPhoneMatch = array_key_exists('allowPhoneMatch', $input) ? !empty($input['allowPhoneMatch']) : true;
        $walletsIn = is_array($input['wallets'] ?? null) ? $input['wallets'] : [];

        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, :k, :v, NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");

        $cleanNum = static fn($v): string => substr(preg_replace('/[^0-9+\-\s]/', '', trim((string)$v)), 0, 24);
        $cleanChan = static fn($v): string => strtolower(trim((string)$v)) === 'merchant_payment' ? 'merchant_payment' : 'send_money';

        $pairs = [
            'mfs_portal_enabled' => $enabled ? '1' : '0',
            'mfs_send_money_enabled' => $enabled ? '1' : '0',
            'mfs_allow_phone_match' => $allowPhoneMatch ? '1' : '0',
        ];

        foreach (['bkash', 'nagad', 'rocket', 'upay'] as $gw) {
            $w = is_array($walletsIn[$gw] ?? null) ? $walletsIn[$gw] : [];
            $num = $cleanNum($w['number'] ?? '');
            $chan = $cleanChan($w['channel'] ?? 'send_money');
            $pairs["personal_{$gw}"] = $num;
            $pairs["{$gw}_mfs_channel"] = $chan;
        }

        foreach ($pairs as $k => $v) {
            $stmt->execute(['tid' => $tenantId, 'k' => $k, 'v' => $v]);
        }

        return self::getPortalMfsConfig($db, $tenantId);
    }

    /**
     * Create short-lived signed watch token for Zero-TrxID Public Topup polling.
     */
    public static function createPortalWatchSession(int $tenantId, int $customerId, float $amount): string {
        return JWT::encode([
            'typ' => 'mfs_watch',
            'tid' => $tenantId,
            'cid' => $customerId,
            'amt' => round($amount, 2),
            'since' => time() - 180,
        ], 3600);
    }

    /**
     * Poll Zero-TrxID auto-verification status using signed watch token (plus optional TrxID claim).
     */
    public static function checkPortalWatchStatus(PDO $db, string $token, ?string $trxId = null): array {
        $payload = JWT::decode($token);
        if (!$payload || ($payload['typ'] ?? '') !== 'mfs_watch') {
            return ['success' => false, 'matched' => false, 'message' => 'Invalid or expired verification session.'];
        }
        $tenantId = (int)($payload['tid'] ?? 0);
        $customerId = (int)($payload['cid'] ?? 0);
        $expectedAmt = (float)($payload['amt'] ?? 0);
        $sinceTs = (int)($payload['since'] ?? (time() - 180));
        if ($tenantId <= 0 || $customerId <= 0) {
            return ['success' => false, 'matched' => false, 'message' => 'Invalid verification target.'];
        }

        return self::checkCustomerMfsStatus($db, $tenantId, $customerId, $sinceTs, $trxId, $expectedAmt);
    }

    /**
     * Check whether Merchant App already matched a payment for this customer (or claim unmatched by TrxID).
     */
    public static function checkCustomerMfsStatus(
        PDO $db,
        int $tenantId,
        int $customerId,
        int $sinceTs,
        ?string $trxId = null,
        float $expectedAmt = 0.0
    ): array {
        self::ensureTables($db);

        // 1. Check already-matched event for this customer since watch started (relative age avoids TZ skew)
        $ageSeconds = max(180, min(86400, time() - max(0, $sinceTs)));
        $stmt = $db->prepare("SELECT id, gateway, amount, trx_id, received_at
            FROM `merchant_mfs_events`
            WHERE `tenant_id` = :tid
              AND `matched_customer_id` = :cid
              AND `status` = 'matched'
              AND `received_at` >= DATE_SUB(NOW(), INTERVAL :ageSec SECOND)
            ORDER BY `id` DESC
            LIMIT 1");
        $stmt->execute(['tid' => $tenantId, 'cid' => $customerId, 'ageSec' => $ageSeconds]);
        $matchedRow = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($matchedRow) {
            return [
                'success' => true,
                'matched' => true,
                'trx_id' => (string)$matchedRow['trx_id'],
                'amount' => (float)$matchedRow['amount'],
                'gateway' => (string)$matchedRow['gateway'],
                'received_at' => (string)$matchedRow['received_at'],
            ];
        }

        // 2. Optional TrxID claim fallback (if customer used another phone and forgot Reference)
        $cleanTrx = strtoupper(substr(trim((string)$trxId), 0, 80));
        if ($cleanTrx !== '') {
            $evStmt = $db->prepare("SELECT * FROM `merchant_mfs_events` WHERE `tenant_id` = :tid AND `trx_id` = :trx LIMIT 1");
            $evStmt->execute(['tid' => $tenantId, 'trx' => $cleanTrx]);
            $ev = $evStmt->fetch(PDO::FETCH_ASSOC);
            if ($ev) {
                if ($ev['status'] === 'matched' && (int)$ev['matched_customer_id'] === $customerId) {
                    return [
                        'success' => true,
                        'matched' => true,
                        'trx_id' => (string)$ev['trx_id'],
                        'amount' => (float)$ev['amount'],
                        'gateway' => (string)$ev['gateway'],
                        'received_at' => (string)$ev['received_at'],
                    ];
                }
                if ($ev['status'] === 'matched') {
                    return ['success' => true, 'matched' => false, 'message' => 'This transaction ID is already linked to another account.'];
                }
                if ($ev['status'] === 'unmatched') {
                    $evAmount = (float)$ev['amount'];
                    if ($expectedAmt > 0 && ($evAmount + 0.01) < $expectedAmt) {
                        return ['success' => true, 'matched' => false, 'message' => 'Received amount is less than payable bill.'];
                    }
                    $receiverUser = HierarchySecurityService::getUser((int)$ev['receiver_user_id']);
                    if (!$receiverUser || !HierarchySecurityService::isIspAdmin($receiverUser)) {
                        return ['success' => true, 'matched' => false, 'message' => 'Please contact support to assign this transaction.'];
                    }
                    $cStmt = $db->prepare("SELECT c.customer_id, c.tenant_id, c.customer_code, c.full_name, c.phone, c.owner_id,
                            cs.customer_service_id, cs.access_profile_id, cs.expires_at
                        FROM customers c
                        LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                        WHERE c.customer_id = :cid AND c.tenant_id = :tid
                        ORDER BY cs.customer_service_id DESC LIMIT 1");
                    $cStmt->execute(['cid' => $customerId, 'tid' => $tenantId]);
                    $cust = $cStmt->fetch(PDO::FETCH_ASSOC);
                    if ($cust) {
                        $settle = self::settleMatchedCustomer(
                            $db,
                            $receiverUser,
                            $tenantId,
                            $cust,
                            strtolower((string)$ev['gateway']),
                            (string)$ev['trx_id'],
                            $evAmount,
                            (string)($ev['raw_reference'] ?? ''),
                            (string)($ev['sender_phone'] ?? ''),
                            (string)($ev['payment_channel'] ?? 'send_money'),
                            (string)($ev['source_type'] ?? 'sms'),
                            1,
                            !empty($ev['transaction_id']) ? (int)$ev['transaction_id'] : null
                        );
                        if (!empty($settle['success'])) {
                            $db->prepare("UPDATE `merchant_mfs_events`
                                SET `status` = 'matched',
                                    `unmatched_reason` = NULL,
                                    `matched_customer_id` = :cid,
                                    `transaction_id` = COALESCE(:txnid, `transaction_id`),
                                    `payment_intent_id` = COALESCE(:piid, `payment_intent_id`),
                                    `reconciled_at` = NOW(),
                                    `reconciled_by` = :ruid
                                WHERE `id` = :evid")
                               ->execute([
                                   'cid' => $customerId,
                                   'txnid' => $settle['transaction_id'] ?? null,
                                   'piid' => $settle['payment_intent_id'] ?? null,
                                   'ruid' => (int)$ev['receiver_user_id'],
                                   'evid' => (int)$ev['id'],
                               ]);
                            return [
                                'success' => true,
                                'matched' => true,
                                'trx_id' => (string)$ev['trx_id'],
                                'amount' => $evAmount,
                                'gateway' => (string)$ev['gateway'],
                                'received_at' => (string)$ev['received_at'],
                            ];
                        }
                    }
                }
            }
            return ['success' => true, 'matched' => false, 'message' => 'Transaction not found yet. Please wait a few seconds after sending money.'];
        }

        return ['success' => true, 'matched' => false];
    }
}
