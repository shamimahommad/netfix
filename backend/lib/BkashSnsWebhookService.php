<?php
/**
 * Mugdho ISP SaaS - bKash Merchant Webhook (Instant Payment Notification / IPN via AWS SNS)
 *
 * Handles:
 * - AWS SNS SubscriptionConfirmation (auto-verifies & fetches SubscribeURL securely)
 * - AWS SNS Notification (verifies RSA certificate signature, parses bKash payload, settles payment)
 * - AWS SNS UnsubscribeConfirmation (logs event, NEVER calls UnsubscribeURL)
 * - Multi-tenant routing via URL tenant_code OR creditShortCode / merchant wallet mapping
 */

require_once __DIR__ . '/MerchantMfsService.php';
require_once __DIR__ . '/PaymentGatewayService.php';
require_once __DIR__ . '/HierarchySecurityService.php';

class BkashSnsWebhookService {
    private static bool $schemaEnsured = false;

    public static function ensureTables(PDO $db): void {
        if (self::$schemaEnsured) {
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `webhook_events_log` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL DEFAULT 0,
            `provider` varchar(32) NOT NULL DEFAULT 'bkash_sns',
            `message_type` varchar(50) NOT NULL,
            `message_id` varchar(120) DEFAULT NULL,
            `topic_arn` varchar(255) DEFAULT NULL,
            `trx_id` varchar(80) DEFAULT NULL,
            `amount` decimal(12,2) DEFAULT NULL,
            `debit_msisdn` varchar(32) DEFAULT NULL,
            `credit_short_code` varchar(32) DEFAULT NULL,
            `reference` varchar(160) DEFAULT NULL,
            `signature_verified` tinyint(1) NOT NULL DEFAULT 0,
            `processing_status` varchar(50) NOT NULL DEFAULT 'received',
            `subscribe_confirmed` tinyint(1) NOT NULL DEFAULT 0,
            `raw_payload` longtext DEFAULT NULL,
            `notes` varchar(255) DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_wel_tenant_created` (`tenant_id`, `created_at`),
            KEY `idx_wel_trx` (`trx_id`),
            KEY `idx_wel_msg_id` (`message_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        self::$schemaEnsured = true;
    }

    /**
     * Detect whether incoming request is an AWS SNS Webhook (bKash Merchant IPN).
     */
    public static function isSnsRequest(array $payload, array $server = []): bool {
        $snsHeader = trim((string)($server['HTTP_X_AMZ_SNS_MESSAGE_TYPE'] ?? ''));
        if ($snsHeader !== '') {
            return true;
        }
        $type = trim((string)($payload['Type'] ?? ''));
        return in_array($type, ['SubscriptionConfirmation', 'Notification', 'UnsubscribeConfirmation'], true)
            && !empty($payload['TopicArn'])
            && !empty($payload['SigningCertURL'])
            && !empty($payload['Signature']);
    }

    /**
     * Strictly validate AWS SNS URLs to prevent SSRF.
     * Allows only HTTPS on official sns.<region>.amazonaws.com hosts with no redirects/custom ports.
     */
    public static function isAllowedAwsSnsUrl(string $url, bool $requirePem = false): bool {
        $url = trim($url);
        if ($url === '' || strlen($url) > 2048) {
            return false;
        }
        $parts = parse_url($url);
        if (!is_array($parts)) {
            return false;
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        $host = strtolower((string)($parts['host'] ?? ''));
        $path = (string)($parts['path'] ?? '');

        if ($scheme !== 'https') {
            return false;
        }
        if (isset($parts['user']) || isset($parts['pass'])) {
            return false;
        }
        if (isset($parts['port']) && (int)$parts['port'] !== 443) {
            return false;
        }
        if (!preg_match('/^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/', $host)) {
            return false;
        }
        if (str_contains($path, '..')) {
            return false;
        }
        if ($requirePem && !preg_match('/^\/SimpleNotificationService-[a-zA-Z0-9._-]+\.pem$/', $path)) {
            return false;
        }
        return true;
    }

    /**
     * Build the exact canonical AWS SNS StringToSign according to AWS SNS Signature v1/v2 spec.
     */
    public static function buildStringToSign(array $data): string {
        $type = (string)($data['Type'] ?? '');
        if ($type === 'Notification') {
            $keys = ['Message', 'MessageId'];
            if (array_key_exists('Subject', $data) && $data['Subject'] !== null) {
                $keys[] = 'Subject';
            }
            $keys[] = 'Timestamp';
            $keys[] = 'TopicArn';
            $keys[] = 'Type';
        } elseif ($type === 'SubscriptionConfirmation' || $type === 'UnsubscribeConfirmation') {
            $keys = ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
        } else {
            return '';
        }

        $str = '';
        foreach ($keys as $key) {
            if (!array_key_exists($key, $data) || $data[$key] === null) {
                return '';
            }
            $str .= $key . "\n" . (string)$data[$key] . "\n";
        }
        return $str;
    }

    /**
     * Fetch AWS SNS PEM certificate securely with local temp caching.
     */
    private static function fetchSigningCertificate(string $certUrl): string {
        if (!self::isAllowedAwsSnsUrl($certUrl, true)) {
            return '';
        }

        $cacheDir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR);
        $cacheFile = $cacheDir . DIRECTORY_SEPARATOR . 'bkash_sns_cert_' . hash('sha256', $certUrl) . '.pem';
        if (is_file($cacheFile) && (time() - (int)filemtime($cacheFile)) < 3600) {
            $cached = @file_get_contents($cacheFile);
            if (is_string($cached) && str_contains($cached, 'BEGIN CERTIFICATE')) {
                return $cached;
            }
        }

        $ch = curl_init();
        curl_setopt($ch, CURLOPT_URL, $certUrl);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
        curl_setopt($ch, CURLOPT_PROTOCOLS, CURLPROTO_HTTPS);
        curl_setopt($ch, CURLOPT_TIMEOUT, 10);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
        $pem = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if (!is_string($pem) || $httpCode < 200 || $httpCode >= 300 || !str_contains($pem, 'BEGIN CERTIFICATE')) {
            return '';
        }

        @file_put_contents($cacheFile, $pem, LOCK_EX);
        return $pem;
    }

    /**
     * Cryptographically verify AWS SNS RSA signature using the official SNS SigningCertURL.
     */
    public static function verifySnsSignature(array $data): array {
        $type = (string)($data['Type'] ?? '');
        $sigVersion = (string)($data['SignatureVersion'] ?? '');
        $sigBase64 = (string)($data['Signature'] ?? '');
        $certUrl = (string)($data['SigningCertURL'] ?? '');

        if ($type === '' || $sigBase64 === '' || $certUrl === '') {
            return ['verified' => false, 'reason' => 'Missing required SNS signature metadata'];
        }

        if ($sigVersion === '1') {
            $algo = OPENSSL_ALGO_SHA1;
        } elseif ($sigVersion === '2') {
            $algo = OPENSSL_ALGO_SHA256;
        } else {
            return ['verified' => false, 'reason' => 'Unsupported SNS SignatureVersion'];
        }

        if (!self::isAllowedAwsSnsUrl($certUrl, true)) {
            return ['verified' => false, 'reason' => 'Invalid AWS SNS SigningCertURL'];
        }

        $sigBytes = base64_decode($sigBase64, true);
        if ($sigBytes === false || $sigBytes === '') {
            return ['verified' => false, 'reason' => 'Malformed SNS base64 signature'];
        }

        $stringToSign = self::buildStringToSign($data);
        if ($stringToSign === '') {
            return ['verified' => false, 'reason' => 'Unable to construct canonical SNS string-to-sign'];
        }

        $pem = self::fetchSigningCertificate($certUrl);
        if ($pem === '') {
            return ['verified' => false, 'reason' => 'Could not fetch AWS SNS signing certificate'];
        }

        $pubKey = @openssl_pkey_get_public($pem);
        if (!$pubKey) {
            return ['verified' => false, 'reason' => 'Invalid AWS SNS X.509 certificate'];
        }

        $ok = openssl_verify($stringToSign, $sigBytes, $pubKey, $algo);
        if ($ok !== 1) {
            return ['verified' => false, 'reason' => 'SNS RSA signature verification failed'];
        }

        return ['verified' => true, 'reason' => 'verified'];
    }

    /**
     * Confirm AWS SNS Topic Subscription by performing a safe HTTPS GET to SubscribeURL.
     */
    public static function confirmSubscription(string $subscribeUrl): array {
        if (!self::isAllowedAwsSnsUrl($subscribeUrl, false)) {
            return ['confirmed' => false, 'http_code' => 0, 'error' => 'Rejected unsafe SubscribeURL'];
        }

        $ch = curl_init();
        curl_setopt($ch, CURLOPT_URL, $subscribeUrl);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
        curl_setopt($ch, CURLOPT_PROTOCOLS, CURLPROTO_HTTPS);
        curl_setopt($ch, CURLOPT_TIMEOUT, 15);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
        $body = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        return [
            'confirmed' => ($httpCode >= 200 && $httpCode < 300),
            'http_code' => $httpCode,
            'error' => $err ?: ($httpCode >= 300 ? "HTTP {$httpCode}" : ''),
            'response_excerpt' => is_string($body) ? substr($body, 0, 200) : '',
        ];
    }

    /**
     * Decode inner bKash notification payload from AWS SNS Message field.
     */
    public static function parseNotificationMessage(array $snsPayload): array {
        $rawMsg = $snsPayload['Message'] ?? '';
        $decoded = null;
        if (is_array($rawMsg)) {
            $decoded = $rawMsg;
        } elseif (is_string($rawMsg) && trim($rawMsg) !== '') {
            $tryJson = json_decode($rawMsg, true);
            if (is_array($tryJson)) {
                $decoded = $tryJson;
            }
        }

        if (!is_array($decoded)) {
            // Handle plain text dummy message gracefully during S-3 test
            return [
                'is_json' => false,
                'raw_text' => is_string($rawMsg) ? $rawMsg : '',
                'trx_id' => '',
                'amount' => 0.0,
                'currency' => 'BDT',
                'status' => '',
                'transaction_type' => '',
                'debit_msisdn' => '',
                'credit_short_code' => '',
                'reference' => '',
                'date_time' => '',
                'inner_payload' => [],
            ];
        }

        $trxId = trim((string)($decoded['trxID']
            ?? $decoded['trxId']
            ?? $decoded['transactionId']
            ?? $decoded['transactionID']
            ?? ''));

        $amount = round((float)($decoded['amount'] ?? 0), 2);
        $status = strtolower(trim((string)($decoded['transactionStatus']
            ?? $decoded['status']
            ?? 'completed')));

        $debitMsisdn = trim((string)($decoded['debitMSISDN']
            ?? $decoded['debitMsisdn']
            ?? $decoded['sender']
            ?? $decoded['msisdn']
            ?? ''));

        $creditShortCode = trim((string)($decoded['creditShortCode']
            ?? $decoded['merchantShortCode']
            ?? $decoded['merchantNumber']
            ?? $decoded['receiver']
            ?? ''));

        $reference = trim((string)($decoded['transactionReference']
            ?? $decoded['merchantInvoiceNumber']
            ?? $decoded['payerReference']
            ?? $decoded['reference']
            ?? $decoded['customerCode']
            ?? ''));

        return [
            'is_json' => true,
            'raw_text' => is_string($rawMsg) ? $rawMsg : json_encode($decoded),
            'trx_id' => $trxId,
            'amount' => $amount,
            'currency' => (string)($decoded['currency'] ?? 'BDT'),
            'status' => $status,
            'transaction_type' => trim((string)($decoded['transactionType'] ?? '')),
            'debit_msisdn' => $debitMsisdn,
            'credit_short_code' => $creditShortCode,
            'reference' => $reference,
            'date_time' => trim((string)($decoded['dateTime'] ?? ($decoded['timestamp'] ?? ''))),
            'inner_payload' => $decoded,
        ];
    }

    /**
     * Resolve tenant_id from configured bKash Merchant Wallet Number(s) / Short Code(s) in tenant_settings.
     */
    public static function resolveTenantByShortCode(PDO $db, string $creditShortCode): ?int {
        $needleRaw = strtoupper(trim($creditShortCode));
        if ($needleRaw === '') {
            return null;
        }
        $needleNorm = MerchantMfsService::normalizePhone($needleRaw);

        $stmt = $db->query("SELECT tenant_id, setting_value FROM tenant_settings WHERE tenant_id > 0 AND setting_key IN ('bkash_merchant_number', 'bkash_short_code')");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $matchedTenants = [];
        foreach ($rows as $row) {
            $tid = (int)$row['tenant_id'];
            $vals = preg_split('/[\s,;]+/', (string)$row['setting_value']) ?: [];
            foreach ($vals as $v) {
                $candidateRaw = strtoupper(trim($v));
                if ($candidateRaw === '') {
                    continue;
                }
                if ($candidateRaw === $needleRaw) {
                    $matchedTenants[$tid] = true;
                    continue;
                }
                $candidateNorm = MerchantMfsService::normalizePhone($candidateRaw);
                if ($needleNorm !== '' && strlen($needleNorm) >= 9 && $candidateNorm === $needleNorm) {
                    $matchedTenants[$tid] = true;
                }
            }
        }

        // Only auto-route if uniquely mapped to a single tenant
        if (count($matchedTenants) === 1) {
            return (int)array_key_first($matchedTenants);
        }

        return null;
    }

    /**
     * Resolve tenant identifier string (tenant_code, tenant_id, tenant_slug) cleanly.
     */
    public static function resolveTenantByIdentifier(PDO $db, string $ispIdentifier): ?int {
        $ispIdentifier = trim($ispIdentifier);
        if ($ispIdentifier === '') {
            return null;
        }

        $stmt1 = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_code = :code LIMIT 1");
        $stmt1->execute(['code' => $ispIdentifier]);
        $tid = $stmt1->fetchColumn();
        if ($tid) {
            return (int)$tid;
        }

        $stmt2 = $db->prepare("SELECT tenant_id FROM tenants WHERE tenant_id = :tid OR tenant_slug = :slug LIMIT 1");
        $stmt2->execute([
            'tid' => is_numeric($ispIdentifier) ? (int)$ispIdentifier : 0,
            'slug' => $ispIdentifier,
        ]);
        $tid2 = $stmt2->fetchColumn();
        return $tid2 ? (int)$tid2 : null;
    }

    /**
     * Mask sensitive SNS confirmation tokens before persisting webhook log payloads.
     */
    private static function redactSnsPayload(array $data): array {
        $copy = $data;
        if (isset($copy['Token'])) {
            $copy['Token'] = '[REDACTED]';
        }
        if (isset($copy['SubscribeURL']) && is_string($copy['SubscribeURL'])) {
            $copy['SubscribeURL'] = preg_replace('/([?&]Token=)[^&]+/i', '$1[REDACTED]', $copy['SubscribeURL']);
        }
        if (isset($copy['UnsubscribeURL']) && is_string($copy['UnsubscribeURL'])) {
            $copy['UnsubscribeURL'] = preg_replace('/([?&]Token=)[^&]+/i', '$1[REDACTED]', $copy['UnsubscribeURL']);
        }
        return $copy;
    }

    private static function recordLog(PDO $db, array $fields): int {
        try {
            self::ensureTables($db);
            $stmt = $db->prepare("INSERT INTO `webhook_events_log`
                (`tenant_id`, `provider`, `message_type`, `message_id`, `topic_arn`, `trx_id`, `amount`, `debit_msisdn`, `credit_short_code`, `reference`, `signature_verified`, `processing_status`, `subscribe_confirmed`, `raw_payload`, `notes`, `created_at`)
                VALUES (:tid, 'bkash_sns', :mtype, :mid, :tarn, :trx, :amt, :dmsisdn, :cshort, :ref, :sigv, :pstatus, :subc, :raw, :notes, NOW())");
            $stmt->execute([
                'tid' => (int)($fields['tenant_id'] ?? 0),
                'mtype' => substr((string)($fields['message_type'] ?? 'Notification'), 0, 50),
                'mid' => isset($fields['message_id']) ? substr((string)$fields['message_id'], 0, 120) : null,
                'tarn' => isset($fields['topic_arn']) ? substr((string)$fields['topic_arn'], 0, 255) : null,
                'trx' => !empty($fields['trx_id']) ? substr((string)$fields['trx_id'], 0, 80) : null,
                'amt' => isset($fields['amount']) ? (float)$fields['amount'] : null,
                'dmsisdn' => !empty($fields['debit_msisdn']) ? substr((string)$fields['debit_msisdn'], 0, 32) : null,
                'cshort' => !empty($fields['credit_short_code']) ? substr((string)$fields['credit_short_code'], 0, 32) : null,
                'ref' => !empty($fields['reference']) ? substr((string)$fields['reference'], 0, 160) : null,
                'sigv' => !empty($fields['signature_verified']) ? 1 : 0,
                'pstatus' => substr((string)($fields['processing_status'] ?? 'received'), 0, 50),
                'subc' => !empty($fields['subscribe_confirmed']) ? 1 : 0,
                'raw' => isset($fields['raw_payload']) ? json_encode($fields['raw_payload'], JSON_UNESCAPED_UNICODE) : null,
                'notes' => isset($fields['notes']) ? substr((string)$fields['notes'], 0, 255) : null,
            ]);
            return (int)$db->lastInsertId();
        } catch (\Throwable $e) {
            error_log('BkashSnsWebhookService::recordLog note: ' . $e->getMessage());
            return 0;
        }
    }

    /**
     * Find an active ISP Admin user row for executing MerchantMfsService ingestion.
     */
    private static function getTenantAdminUser(PDO $db, int $tenantId): array {
        $stmt = $db->prepare("SELECT user_id, tenant_id, role, status
            FROM users
            WHERE tenant_id = :tid
              AND status = 'active'
              AND LOWER(role) IN ('isp_admin', 'admin', 'tenant_admin')
            ORDER BY FIELD(LOWER(role), 'isp_admin', 'admin', 'tenant_admin'), user_id ASC
            LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row) {
            return $row;
        }
        return [
            'user_id' => 0,
            'tenant_id' => $tenantId,
            'role' => 'isp_admin',
        ];
    }

    /**
     * Execute full bKash AWS SNS Webhook lifecycle and return [http_code, response_array].
     */
    public static function processSnsWebhook(PDO $db, array $snsPayload, ?int $urlTenantId = null): array {
        self::ensureTables($db);

        $headerType = trim((string)($_SERVER['HTTP_X_AMZ_SNS_MESSAGE_TYPE'] ?? ''));
        $msgType = trim((string)($snsPayload['Type'] ?? $headerType));
        $messageId = trim((string)($snsPayload['MessageId'] ?? ''));
        $topicArn = trim((string)($snsPayload['TopicArn'] ?? ''));
        $redacted = self::redactSnsPayload($snsPayload);

        // 1. Verify AWS SNS Cryptographic RSA Signature strictly
        $sigCheck = self::verifySnsSignature($snsPayload);
        if (empty($sigCheck['verified'])) {
            self::recordLog($db, [
                'tenant_id' => $urlTenantId ?? 0,
                'message_type' => $msgType ?: 'InvalidSNS',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'signature_verified' => false,
                'processing_status' => 'signature_rejected',
                'raw_payload' => $redacted,
                'notes' => $sigCheck['reason'] ?? 'SNS verification failed',
            ]);
            return [
                'http_code' => 401,
                'body' => [
                    'success' => false,
                    'message' => 'Webhook verification failed: invalid AWS SNS signature.',
                ],
            ];
        }

        // 2. Handle SubscriptionConfirmation (S-3a / S-6)
        if ($msgType === 'SubscriptionConfirmation') {
            $subscribeUrl = trim((string)($snsPayload['SubscribeURL'] ?? ''));
            $confirmRes = self::confirmSubscription($subscribeUrl);
            $confirmed = !empty($confirmRes['confirmed']);

            self::recordLog($db, [
                'tenant_id' => $urlTenantId ?? 0,
                'message_type' => 'SubscriptionConfirmation',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'signature_verified' => true,
                'subscribe_confirmed' => $confirmed,
                'processing_status' => $confirmed ? 'subscription_confirmed' : 'subscription_confirm_failed',
                'raw_payload' => $redacted,
                'notes' => $confirmed
                    ? 'AWS SNS Subscription confirmed via SubscribeURL (HTTP ' . ($confirmRes['http_code'] ?? 200) . ')'
                    : ('SubscribeURL request failed: ' . ($confirmRes['error'] ?? 'unknown')),
            ]);

            if (!$confirmed) {
                return [
                    'http_code' => 502,
                    'body' => [
                        'success' => false,
                        'message_type' => 'SubscriptionConfirmation',
                        'confirmed' => false,
                        'message' => 'Failed to confirm AWS SNS subscription URL.',
                    ],
                ];
            }

            return [
                'http_code' => 200,
                'body' => [
                    'success' => true,
                    'message_type' => 'SubscriptionConfirmation',
                    'confirmed' => true,
                    'tenant_id' => $urlTenantId ?? 0,
                    'message' => 'bKash AWS SNS webhook subscription confirmed successfully.',
                ],
            ];
        }

        // 3. Handle UnsubscribeConfirmation (CRITICAL: NEVER call UnsubscribeURL)
        if ($msgType === 'UnsubscribeConfirmation') {
            self::recordLog($db, [
                'tenant_id' => $urlTenantId ?? 0,
                'message_type' => 'UnsubscribeConfirmation',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'signature_verified' => true,
                'processing_status' => 'unsubscribe_ignored',
                'raw_payload' => $redacted,
                'notes' => 'UnsubscribeConfirmation received; UnsubscribeURL intentionally NOT invoked.',
            ]);

            return [
                'http_code' => 200,
                'body' => [
                    'success' => true,
                    'message_type' => 'UnsubscribeConfirmation',
                    'message' => 'Acknowledged without unsubscribing.',
                ],
            ];
        }

        if ($msgType !== 'Notification') {
            return [
                'http_code' => 400,
                'body' => [
                    'success' => false,
                    'message' => 'Unsupported AWS SNS message type.',
                ],
            ];
        }

        // 4. Parse Notification inner bKash Message
        $parsed = self::parseNotificationMessage($snsPayload);
        $trxId = $parsed['trx_id'];
        $amount = $parsed['amount'];
        $status = $parsed['status'];
        $debitMsisdn = $parsed['debit_msisdn'];
        $creditShortCode = $parsed['credit_short_code'];
        $reference = $parsed['reference'];

        // Explicit failed/cancelled/reversed status rejection
        $rejectedStatuses = ['failed', 'fail', 'cancelled', 'canceled', 'reversed', 'declined', 'rejected', 'expired', 'void', 'error', 'invalid'];
        if ($status !== '' && in_array($status, $rejectedStatuses, true)) {
            self::recordLog($db, [
                'tenant_id' => $urlTenantId ?? 0,
                'message_type' => 'Notification',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'trx_id' => $trxId,
                'amount' => $amount,
                'debit_msisdn' => $debitMsisdn,
                'credit_short_code' => $creditShortCode,
                'reference' => $reference,
                'signature_verified' => true,
                'processing_status' => 'ignored_status',
                'raw_payload' => $redacted,
                'notes' => "Transaction status '{$status}' ignored.",
            ]);
            return [
                'http_code' => 200,
                'body' => [
                    'success' => true,
                    'acknowledged' => true,
                    'status' => 'ignored',
                    'message' => "Notification acknowledged; status '{$status}' not settled.",
                ],
            ];
        }

        // Resolve Tenant (URL > existing payment_intent > creditShortCode > unique invoice reference)
        $tenantId = $urlTenantId;
        $matchedIntent = null;

        if ($trxId !== '' || $reference !== '') {
            $stmtIntent = $db->prepare("SELECT * FROM payment_intents
                WHERE ((:hasTrx1 = 1 AND gateway_payment_id = :gpid)
                    OR (:hasTrx2 = 1 AND transaction_ref = :ref)
                    OR (:hasRef = 1 AND transaction_ref = :ref3))
                ORDER BY id DESC LIMIT 1");
            $hasTrx = $trxId !== '' ? 1 : 0;
            $hasRef = $reference !== '' ? 1 : 0;
            $stmtIntent->execute([
                'hasTrx1' => $hasTrx,
                'gpid' => $trxId,
                'hasTrx2' => $hasTrx,
                'ref' => $trxId,
                'hasRef' => $hasRef,
                'ref3' => $reference,
            ]);
            $matchedIntent = $stmtIntent->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$tenantId && $matchedIntent) {
                $tenantId = (int)$matchedIntent['tenant_id'];
            }
        }

        if (!$tenantId && $creditShortCode !== '') {
            $tenantId = self::resolveTenantByShortCode($db, $creditShortCode);
        }

        if (!$tenantId && $reference !== '') {
            $stmtInv = $db->prepare("SELECT tenant_id FROM invoices WHERE invoice_number = :no1 OR invoice_no = :no2 LIMIT 2");
            $stmtInv->execute(['no1' => $reference, 'no2' => $reference]);
            $invTenants = $stmtInv->fetchAll(PDO::FETCH_COLUMN) ?: [];
            $uniqueTenants = array_values(array_unique(array_map('intval', $invTenants)));
            if (count($uniqueTenants) === 1) {
                $tenantId = $uniqueTenants[0];
            }
        }

        // If S-3c dummy notification / plain text ping or unmapped tenant: acknowledge 200 cleanly
        if (empty($parsed['is_json']) || $trxId === '' || $amount <= 0) {
            self::recordLog($db, [
                'tenant_id' => $tenantId ?? 0,
                'message_type' => 'Notification',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'trx_id' => $trxId,
                'amount' => $amount,
                'debit_msisdn' => $debitMsisdn,
                'credit_short_code' => $creditShortCode,
                'reference' => $reference,
                'signature_verified' => true,
                'processing_status' => 'dummy_acknowledged',
                'raw_payload' => $redacted,
                'notes' => 'Dummy/incomplete bKash SNS notification acknowledged.',
            ]);
            return [
                'http_code' => 200,
                'body' => [
                    'success' => true,
                    'acknowledged' => true,
                    'message_type' => 'Notification',
                    'status' => 'dummy_acknowledged',
                    'tenant_id' => $tenantId ?? 0,
                    'message' => 'bKash SNS notification payload received and acknowledged.',
                ],
            ];
        }

        if (!$tenantId) {
            self::recordLog($db, [
                'tenant_id' => 0,
                'message_type' => 'Notification',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'trx_id' => $trxId,
                'amount' => $amount,
                'debit_msisdn' => $debitMsisdn,
                'credit_short_code' => $creditShortCode,
                'reference' => $reference,
                'signature_verified' => true,
                'processing_status' => 'unmapped_tenant',
                'raw_payload' => $redacted,
                'notes' => "No ISP tenant mapped for creditShortCode '{$creditShortCode}'.",
            ]);
            return [
                'http_code' => 200,
                'body' => [
                    'success' => true,
                    'acknowledged' => true,
                    'status' => 'unmapped_tenant',
                    'trx_id' => $trxId,
                    'credit_short_code' => $creditShortCode,
                    'message' => 'Notification acknowledged, but no ISP tenant is configured for this merchant short code.',
                ],
            ];
        }

        // Security Gate A: Cross-Account AWS SNS Spoofing Protection (TopicArn / AWS Account Pinning)
        $topicTrust = self::evaluateTopicTrust($db, $tenantId, $topicArn);
        if (!$topicTrust['trusted']) {
            if (!empty($topicTrust['has_pinned'])) {
                self::recordLog($db, [
                    'tenant_id' => $tenantId,
                    'message_type' => 'Notification',
                    'message_id' => $messageId,
                    'topic_arn' => $topicArn,
                    'trx_id' => $trxId,
                    'amount' => $amount,
                    'debit_msisdn' => $debitMsisdn,
                    'credit_short_code' => $creditShortCode,
                    'reference' => $reference,
                    'signature_verified' => true,
                    'processing_status' => 'topic_rejected',
                    'raw_payload' => $redacted,
                    'notes' => 'Rejected untrusted AWS SNS TopicArn (does not match pinned bKash TopicArn).',
                ]);
                return [
                    'http_code' => 401,
                    'body' => [
                        'success' => false,
                        'status' => 'topic_rejected',
                        'message' => 'Unauthorized AWS SNS topic for this ISP tenant.',
                    ],
                ];
            }

            // No TopicArn trusted yet (initial S-3/S-6 onboarding): acknowledge 200 for bKash, but HOLD settlement cleanly!
            self::recordLog($db, [
                'tenant_id' => $tenantId,
                'message_type' => 'Notification',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'trx_id' => $trxId,
                'amount' => $amount,
                'debit_msisdn' => $debitMsisdn,
                'credit_short_code' => $creditShortCode,
                'reference' => $reference,
                'signature_verified' => true,
                'processing_status' => 'pending_topic_trust',
                'raw_payload' => $redacted,
                'notes' => 'Awaiting admin confirmation to trust this TopicArn before auto-renewing customers.',
            ]);
            return [
                'http_code' => 200,
                'body' => [
                    'success' => true,
                    'acknowledged' => true,
                    'status' => 'pending_topic_trust',
                    'trx_id' => $trxId,
                    'tenant_id' => $tenantId,
                    'topic_arn' => $topicArn,
                    'message' => 'Notification acknowledged and held safely pending TopicArn trust approval.',
                ],
            ];
        }

        // Security Gate B: Verify creditShortCode matches tenant's configured merchant wallet (if configured)
        if ($creditShortCode !== '' && !self::doesShortCodeMatchTenant($db, $tenantId, $creditShortCode)) {
            self::recordLog($db, [
                'tenant_id' => $tenantId,
                'message_type' => 'Notification',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'trx_id' => $trxId,
                'amount' => $amount,
                'debit_msisdn' => $debitMsisdn,
                'credit_short_code' => $creditShortCode,
                'reference' => $reference,
                'signature_verified' => true,
                'processing_status' => 'merchant_mismatch',
                'raw_payload' => $redacted,
                'notes' => "creditShortCode '{$creditShortCode}' does not match configured bKash merchant wallet.",
            ]);
            return [
                'http_code' => 403,
                'body' => [
                    'success' => false,
                    'status' => 'merchant_mismatch',
                    'message' => 'Merchant short code does not match tenant configuration.',
                ],
            ];
        }

        // 5a. If an explicit checkout payment_intent belongs to this tenant, settle idempotently via PaymentGatewayService
        if ($matchedIntent && (int)$matchedIntent['tenant_id'] === $tenantId) {
            $intentStatus = strtolower((string)($matchedIntent['status'] ?? ''));
            if ($intentStatus === 'completed') {
                self::recordLog($db, [
                    'tenant_id' => $tenantId,
                    'message_type' => 'Notification',
                    'message_id' => $messageId,
                    'topic_arn' => $topicArn,
                    'trx_id' => $trxId,
                    'amount' => $amount,
                    'debit_msisdn' => $debitMsisdn,
                    'credit_short_code' => $creditShortCode,
                    'reference' => $reference,
                    'signature_verified' => true,
                    'processing_status' => 'duplicate',
                    'raw_payload' => $redacted,
                    'notes' => 'Payment intent already settled prior to SNS notification.',
                ]);
                return [
                    'http_code' => 200,
                    'body' => [
                        'success' => true,
                        'duplicate' => true,
                        'trx_id' => $trxId,
                        'tenant_id' => $tenantId,
                        'message' => 'Transaction already settled.',
                    ],
                ];
            }

            $settleIntent = PaymentGatewayService::processPaymentSuccess(
                $db,
                $tenantId,
                'bkash',
                (string)($matchedIntent['gateway_payment_id'] ?: $trxId),
                $trxId,
                $amount,
                !empty($matchedIntent['customer_id']) ? (int)$matchedIntent['customer_id'] : null,
                !empty($matchedIntent['invoice_id']) ? (int)$matchedIntent['invoice_id'] : null,
                [
                    'source' => 'bkash_sns_webhook',
                    'debitMSISDN' => $debitMsisdn,
                    'creditShortCode' => $creditShortCode,
                    'transactionReference' => $reference,
                    'snsMessageId' => $messageId,
                ]
            );

            $procStatus = !empty($settleIntent['already_settled']) ? 'duplicate' : (!empty($settleIntent['success']) ? 'matched_intent' : 'failed');
            self::recordLog($db, [
                'tenant_id' => $tenantId,
                'message_type' => 'Notification',
                'message_id' => $messageId,
                'topic_arn' => $topicArn,
                'trx_id' => $trxId,
                'amount' => $amount,
                'debit_msisdn' => $debitMsisdn,
                'credit_short_code' => $creditShortCode,
                'reference' => $reference,
                'signature_verified' => true,
                'processing_status' => $procStatus,
                'raw_payload' => $redacted,
                'notes' => $settleIntent['message'] ?? '',
            ]);

            return [
                'http_code' => !empty($settleIntent['success']) ? 200 : 500,
                'body' => [
                    'success' => !empty($settleIntent['success']),
                    'status' => $procStatus,
                    'trx_id' => $trxId,
                    'tenant_id' => $tenantId,
                    'message' => $settleIntent['message'] ?? 'Payment processed.',
                ],
            ];
        }

        // 5b. Direct Merchant Wallet payment (Customer paid via bKash App / *247# Payment)
        // Resolve Invoice Number -> customer_code cleanly if reference is an invoice number
        $effectiveReference = $reference;
        if ($reference !== '') {
            $stmtInvCust = $db->prepare("SELECT c.customer_code
                FROM invoices i
                JOIN customers c ON c.customer_id = i.customer_id
                WHERE i.tenant_id = :tid AND (i.invoice_number = :no1 OR i.invoice_no = :no2)
                LIMIT 1");
            $stmtInvCust->execute(['tid' => $tenantId, 'no1' => $reference, 'no2' => $reference]);
            $custCode = $stmtInvCust->fetchColumn();
            if ($custCode) {
                $effectiveReference = (string)$custCode;
            }
        }

        $ispAdminUser = self::getTenantAdminUser($db, $tenantId);
        $allowPhoneMatch = ($debitMsisdn !== '' && !str_contains($debitMsisdn, '*'));

        $ingestRes = MerchantMfsService::ingestMfsPayment($db, $ispAdminUser, $tenantId, [
            'gateway' => 'bkash',
            'payment_channel' => 'merchant_payment',
            'source_type' => 'notification',
            'amount' => $amount,
            'trx_id' => $trxId,
            'sender_phone' => $debitMsisdn,
            'reference' => $effectiveReference,
            'allow_phone_match' => $allowPhoneMatch,
        ]);

        $finalStatus = !empty($ingestRes['duplicate'])
            ? 'duplicate'
            : ((string)($ingestRes['status'] ?? 'unmatched'));

        self::recordLog($db, [
            'tenant_id' => $tenantId,
            'message_type' => 'Notification',
            'message_id' => $messageId,
            'topic_arn' => $topicArn,
            'trx_id' => $trxId,
            'amount' => $amount,
            'debit_msisdn' => $debitMsisdn,
            'credit_short_code' => $creditShortCode,
            'reference' => $reference,
            'signature_verified' => true,
            'processing_status' => $finalStatus,
            'raw_payload' => $redacted,
            'notes' => $ingestRes['message'] ?? '',
        ]);

        return [
            'http_code' => !empty($ingestRes['success']) ? 200 : (int)($ingestRes['statusCode'] ?? 200),
            'body' => array_merge($ingestRes, [
                'tenant_id' => $tenantId,
                'trx_id' => $trxId,
                'message_type' => 'Notification',
            ]),
        ];
    }

    /**
     * Fetch tenant's bKash Merchant Wallet numbers and recent SNS webhook delivery logs.
     */
    public static function getTenantWebhookStatus(PDO $db, int $tenantId, bool $includeGlobalLogs = false): array {
        self::ensureTables($db);

        $stmtSetting = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = 'bkash_merchant_number' LIMIT 1");
        $stmtSetting->execute(['tid' => $tenantId]);
        $merchantNumber = (string)($stmtSetting->fetchColumn() ?: '');

        $stmtTopic = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = 'bkash_sns_topic_arn' LIMIT 1");
        $stmtTopic->execute(['tid' => $tenantId]);
        $trustedTopicArn = (string)($stmtTopic->fetchColumn() ?: '');

        $stmtCode = $db->prepare("SELECT tenant_code, tenant_name FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtCode->execute(['tid' => $tenantId]);
        $tenantRow = $stmtCode->fetch(PDO::FETCH_ASSOC) ?: [];

        if ($includeGlobalLogs) {
            $stmtLogs = $db->prepare("SELECT id, tenant_id, message_type, message_id, topic_arn, trx_id, amount, debit_msisdn, credit_short_code, reference, signature_verified, processing_status, subscribe_confirmed, notes, created_at
                FROM webhook_events_log
                WHERE tenant_id IN (:tid, 0)
                ORDER BY id DESC LIMIT 20");
            $stmtLogs->execute(['tid' => $tenantId]);
        } else {
            $stmtLogs = $db->prepare("SELECT id, tenant_id, message_type, message_id, topic_arn, trx_id, amount, debit_msisdn, credit_short_code, reference, signature_verified, processing_status, subscribe_confirmed, notes, created_at
                FROM webhook_events_log
                WHERE tenant_id = :tid
                ORDER BY id DESC LIMIT 20");
            $stmtLogs->execute(['tid' => $tenantId]);
        }
        $logs = $stmtLogs->fetchAll(PDO::FETCH_ASSOC) ?: [];

        return [
            'tenantId' => $tenantId,
            'tenantCode' => (string)($tenantRow['tenant_code'] ?? $tenantId),
            'tenantName' => (string)($tenantRow['tenant_name'] ?? ''),
            'bkashMerchantNumber' => $merchantNumber,
            'trustedTopicArn' => $trustedTopicArn,
            'logs' => $logs,
        ];
    }

    /**
     * Evaluate whether incoming AWS SNS TopicArn is trusted for this tenant.
     */
    public static function evaluateTopicTrust(PDO $db, int $tenantId, string $topicArn): array {
        $topicArn = trim($topicArn);
        if ($topicArn === '') {
            return ['trusted' => false, 'has_pinned' => true];
        }

        $allowedArns = [];
        $allowedAccounts = [];

        $envArns = trim((string)(getenv('BKASH_SNS_ALLOWED_TOPIC_ARNS') ?: ($_ENV['BKASH_SNS_ALLOWED_TOPIC_ARNS'] ?? '')));
        if ($envArns !== '') {
            foreach (preg_split('/[\s,;]+/', $envArns) ?: [] as $a) {
                $a = trim($a);
                if ($a !== '') $allowedArns[] = $a;
            }
        }

        $envAccounts = trim((string)(getenv('BKASH_SNS_ALLOWED_AWS_ACCOUNTS') ?: ($_ENV['BKASH_SNS_ALLOWED_AWS_ACCOUNTS'] ?? '')));
        if ($envAccounts !== '') {
            foreach (preg_split('/[\s,;]+/', $envAccounts) ?: [] as $acc) {
                $acc = trim($acc);
                if ($acc !== '') $allowedAccounts[] = $acc;
            }
        }

        $stmt = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id IN (:tid, 0) AND setting_key = 'bkash_sns_topic_arn'");
        $stmt->execute(['tid' => $tenantId]);
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) ?: [] as $val) {
            foreach (preg_split('/[\s,;]+/', (string)$val) ?: [] as $a) {
                $a = trim($a);
                if ($a !== '') $allowedArns[] = $a;
            }
        }

        $allowedArns = array_values(array_unique($allowedArns));
        $allowedAccounts = array_values(array_unique($allowedAccounts));
        $hasPinned = !empty($allowedArns) || !empty($allowedAccounts);

        if (!$hasPinned) {
            return ['trusted' => false, 'has_pinned' => false];
        }

        if (in_array($topicArn, $allowedArns, true)) {
            return ['trusted' => true, 'has_pinned' => true];
        }

        // Extract 12-digit AWS account ID from arn:aws:sns:<region>:<account>:<topic>
        $parts = explode(':', $topicArn);
        $awsAccount = $parts[4] ?? '';
        if ($awsAccount !== '' && in_array($awsAccount, $allowedAccounts, true)) {
            return ['trusted' => true, 'has_pinned' => true];
        }

        return ['trusted' => false, 'has_pinned' => true];
    }

    /**
     * If tenant configured merchant numbers, confirm incoming creditShortCode belongs to this tenant.
     */
    public static function doesShortCodeMatchTenant(PDO $db, int $tenantId, string $creditShortCode): bool {
        $stmt = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = 'bkash_merchant_number' LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $val = trim((string)($stmt->fetchColumn() ?: ''));
        if ($val === '') {
            return true; // Not configured yet
        }

        $needleRaw = strtoupper(trim($creditShortCode));
        $needleNorm = MerchantMfsService::normalizePhone($needleRaw);
        foreach (preg_split('/[\s,;]+/', $val) ?: [] as $c) {
            $cand = strtoupper(trim($c));
            if ($cand === '') continue;
            if ($cand === $needleRaw) return true;
            $candNorm = MerchantMfsService::normalizePhone($cand);
            if ($needleNorm !== '' && strlen($needleNorm) >= 9 && $candNorm === $needleNorm) {
                return true;
            }
        }
        return false;
    }

    /**
     * Save or pin allowed AWS SNS TopicArn(s) for a tenant.
     */
    public static function saveTenantTrustedTopicArn(PDO $db, int $tenantId, string $topicArns): string {
        $tokens = preg_split('/[\s,;]+/', trim($topicArns)) ?: [];
        $clean = [];
        foreach ($tokens as $t) {
            $v = trim($t);
            if ($v !== '' && preg_match('/^arn:aws(-cn)?:sns:[a-z0-9-]+:\d{12}:[a-zA-Z0-9._-]+$/', $v)) {
                $clean[] = $v;
            }
        }
        $stored = substr(implode(', ', array_values(array_unique($clean))), 0, 500);

        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, 'bkash_sns_topic_arn', :v, NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");
        $stmt->execute(['tid' => $tenantId, 'v' => $stored]);

        return $stored;
    }

    /**
     * Save bKash Merchant Wallet Number(s) / Short Code(s) for a tenant.
     */
    public static function saveTenantMerchantNumber(PDO $db, int $tenantId, string $merchantNumbers): string {
        // Sanitize: allow comma/space separated digits/+ /alphanumeric shortcodes up to 255 chars
        $tokens = preg_split('/[\s,;]+/', trim($merchantNumbers)) ?: [];
        $clean = [];
        foreach ($tokens as $t) {
            $v = preg_replace('/[^a-zA-Z0-9+_-]/', '', trim($t));
            if ($v !== '') {
                $clean[] = $v;
            }
        }
        $stored = substr(implode(', ', array_values(array_unique($clean))), 0, 255);

        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, 'bkash_merchant_number', :v, NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");
        $stmt->execute(['tid' => $tenantId, 'v' => $stored]);

        return $stored;
    }
}
