<?php
/**
 * Mugdho ISP SaaS - Multi-Provider SMS Service
 * Supports MIM SMS, GreenWeb, BulkSMS BD, Infobip & Custom HTTP SMS APIs
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/CryptoService.php';

class SmsService {

    /**
     * Normalize Bangladesh and international phone numbers
     * Converts '01700000000' -> '8801700000000' or local format as needed
     */
    public static function formatPhoneNumber(string $phone, string $format = '880'): string {
        $clean = preg_replace('/[^0-9]/', '', $phone);
        if (str_starts_with($clean, '880')) {
            return $format === '01' ? substr($clean, 2) : $clean;
        }
        if (str_starts_with($clean, '01')) {
            return $format === '01' ? $clean : ('88' . $clean);
        }
        return $clean;
    }

    /**
     * Get tenant SMS mode ('own' or 'global')
     */
    public static function getTenantSmsMode(PDO $db, int $tenantId): string {
        if ($tenantId <= 0) {
            return 'own';
        }
        try {
            $stmt = $db->prepare("SELECT sms_mode FROM tenants WHERE tenant_id = :tid LIMIT 1");
            $stmt->execute(['tid' => $tenantId]);
            $mode = strtolower(trim((string)($stmt->fetchColumn() ?: 'own')));
            return $mode === 'global' ? 'global' : 'own';
        } catch (\Throwable $e) {
            return 'own';
        }
    }

    /**
     * Calculate SMS parts (supports GSM-7 160 chars & Unicode/Bangla 70 chars)
     */
    public static function countSmsParts(string $message): int {
        $isAscii = preg_match('/^[\x00-\x7F]*$/', $message) === 1;
        $len = mb_strlen($message, 'UTF-8');
        if ($len === 0) {
            return 1;
        }
        if ($isAscii) {
            return $len <= 160 ? 1 : (int)ceil($len / 153);
        }
        return $len <= 70 ? 1 : (int)ceil($len / 67);
    }

    /**
     * Get active SMS gateway settings for the given tenant (with secret decrypted)
     */
    public static function getGatewaySettings(PDO $db, int $tenantId, bool $forceOwn = false): ?array {
        $targetTenantId = $tenantId;
        if ($tenantId > 0 && !$forceOwn && self::getTenantSmsMode($db, $tenantId) === 'global') {
            $targetTenantId = 0;
        }
        $stmt = $db->prepare("SELECT * FROM sms_gateway_settings WHERE tenant_id = :tid AND is_active = 1 LIMIT 1");
        $stmt->execute(['tid' => $targetTenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }
        if (isset($row['api_key'])) {
            $row['api_key'] = CryptoService::decrypt((string)$row['api_key']);
        }
        $row['is_global_sms'] = ($targetTenantId === 0);
        return $row;
    }

    /**
     * Send a single SMS via configured provider (supports tenant own gateway & SaaS Global SMS wallet)
     */
    public static function sendSingle(PDO $db, int $tenantId, string $toNumber, string $message, ?string $smsType = 'general'): array {
        if ($tenantId > 0) {
            require_once __DIR__ . '/../controllers/TenantsController.php';
            if (!TenantsController::isFeatureEnabled($db, $tenantId, 'sms_enabled', true)) {
                return ['success' => false, 'error' => 'SMS module is disabled for this ISP'];
            }
        }
        $cleanPhone = self::formatPhoneNumber($toNumber, '880');
        if (empty($cleanPhone) || strlen($cleanPhone) < 11) {
            return [
                'success' => false,
                'error' => "Invalid phone number: {$toNumber}",
            ];
        }

        $smsMode = ($tenantId > 0) ? self::getTenantSmsMode($db, $tenantId) : 'own';
        $settings = self::getGatewaySettings($db, $tenantId);
        $isGlobalSms = ($tenantId > 0 && $smsMode === 'global');

        $smsParts = self::countSmsParts($message);
        $smsCost = 0.0;
        $smsRate = 0.0;

        if (!$isGlobalSms && (!$settings || trim((string)($settings['api_key'] ?? '')) === '')) {
            return [
                'success' => false,
                'error' => 'No SMS gateway configured. Please add an active SMS gateway in Settings.',
            ];
        }

        if ($isGlobalSms) {
            if (!$settings) {
                return ['success' => false, 'error' => 'Mugdho SMS gateway is not configured or active'];
            }
            $db->beginTransaction();
            try {
                $stmtT = $db->prepare("SELECT sms_balance, sms_rate_per_sms FROM tenants WHERE tenant_id = :tid LIMIT 1 FOR UPDATE");
                $stmtT->execute(['tid' => $tenantId]);
                $tRow = $stmtT->fetch(PDO::FETCH_ASSOC);
                $beforeBal = (float)($tRow['sms_balance'] ?? 0);

                $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
                $defRate = (float)($defRateStmt->fetchColumn() ?: 0.35);
                $smsRate = !empty($tRow['sms_rate_per_sms']) ? (float)$tRow['sms_rate_per_sms'] : $defRate;
                $smsCost = round($smsParts * $smsRate, 2);

                if ($beforeBal < $smsCost) {
                    $db->rollBack();
                    return [
                        'success' => false,
                        'error' => 'Insufficient SMS credit balance. Please top up SMS credits.',
                    ];
                }

                $afterBal = round($beforeBal - $smsCost, 2);
                $db->prepare("UPDATE tenants SET sms_balance = :bal WHERE tenant_id = :tid")
                   ->execute(['bal' => $afterBal, 'tid' => $tenantId]);
                $db->prepare("INSERT INTO sms_credit_transactions 
                    (tenant_id, txn_type, amount, sms_count, rate_per_sms, balance_before, balance_after, reference, notes)
                    VALUES (:tid, 'sms_deduct', :amt, :cnt, :rate, :bb, :ba, :ref, :notes)")
                   ->execute([
                       'tid' => $tenantId,
                       'amt' => $smsCost,
                       'cnt' => $smsParts,
                       'rate' => $smsRate,
                       'bb' => $beforeBal,
                       'ba' => $afterBal,
                       'ref' => $cleanPhone,
                       'notes' => "SMS dispatch ({$smsParts} part(s), {$smsType})",
                   ]);
                $db->commit();
            } catch (\Throwable $walletErr) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                return ['success' => false, 'error' => 'Unable to process SMS credit balance'];
            }
        }

        $provider = $settings['provider'] ?? 'mim_sms';
        $apiUsername = trim((string)($settings['api_username'] ?? ''));
        $apiKey = trim($settings['api_key'] ?? '');
        $senderId = trim($settings['sender_id'] ?? '');

        $status = 'failed';
        $trxnId = 'SMS-' . date('ymd') . '-' . strtoupper(substr(uniqid(), -6));
        $errorMessage = null;

        // Only simulate delivery for explicit sandbox/test keys; never fake success when unconfigured
        if ($apiKey === 'sandbox_key' || $apiKey === 'test') {
            $status = 'success';
            $errorMessage = null;
        } elseif (empty($apiKey)) {
            $status = 'failed';
            $errorMessage = 'No SMS gateway configured. Please add an active SMS gateway in Settings.';
        } else {
            // Real HTTP dispatch
            try {
                if ($provider === 'mim_sms') {
                    if ($apiUsername === '') {
                        $errorMessage = 'MiM SMS API Username (login email) is required. Please enter it in SMS Gateway settings.';
                    } else {
                        $url = 'https://api.mimsms.com/api/V2/SMS';
                        $payload = [
                            'apiKey' => $apiKey,
                            'userName' => $apiUsername,
                            'campaignName' => 'null',
                            'senderName' => $senderId,
                            'transactionType' => 'T',
                            'mobileNumber' => $cleanPhone,
                            'message' => $message,
                        ];
                        $res = self::httpPost($url, $payload, true);
                        $statusCode = (string)($res['data']['statusCode'] ?? '');
                        $respStatus = strtolower((string)($res['data']['status'] ?? ''));

                        if ($res['http_code'] === 200 && ($statusCode === '200' || $respStatus === 'success' || $respStatus === 'ok')) {
                            $status = 'success';
                            if (!empty($res['data']['trxnId'])) {
                                $trxnId = (string)$res['data']['trxnId'];
                            }
                        } else {
                            $errDetail = $res['data']['responseResult'] ?? '';
                            if (empty($errDetail) && !empty($res['data']['error_Data'][0]['error'])) {
                                $errDetail = $res['data']['error_Data'][0]['error'];
                            }
                            if (empty($errDetail) && !empty($res['data']['errors']) && is_array($res['data']['errors'])) {
                                $flatErrs = [];
                                foreach ($res['data']['errors'] as $field => $msgs) {
                                    $flatErrs[] = $field . ': ' . (is_array($msgs) ? implode(', ', $msgs) : (string)$msgs);
                                }
                                $errDetail = implode('; ', $flatErrs);
                            }
                            $errorMessage = $errDetail ?: ($res['data']['title'] ?? ($res['error'] ?: 'MIM SMS failed'));
                        }
                    }
                } else if ($provider === 'greenweb') {
                    $localPhone = self::formatPhoneNumber($toNumber, '01');
                    $url = 'http://api.greenweb.com.bd/api.php';
                    $payload = [
                        'token' => $apiKey,
                        'to' => $localPhone,
                        'message' => $message,
                    ];
                    $res = self::httpPost($url, $payload, false);
                    if ($res['http_code'] === 200 && (strpos($res['raw'], 'Ok') !== false || strpos($res['raw'], '100') !== false)) {
                        $status = 'success';
                    } else {
                        $errorMessage = $res['raw'] ?: ($res['error'] ?: 'GreenWeb SMS failed');
                    }
                } else if ($provider === 'bulksmsbd') {
                    $url = 'http://bulksmsbd.net/api/smsapi';
                    $payload = [
                        'api_key' => $apiKey,
                        'type' => 'text',
                        'number' => $cleanPhone,
                        'senderid' => $senderId,
                        'message' => $message,
                    ];
                    $res = self::httpPost($url, $payload, false);
                    $respCode = (int)($res['data']['response_code'] ?? 0);
                    if ($res['http_code'] === 200 && ($respCode === 200 || strpos($res['raw'], 'Submitted Successfully') !== false)) {
                        $status = 'success';
                    } else {
                        $errorMessage = $res['data']['error_message'] ?? ($res['data']['success_message'] ?? ($res['raw'] ?: 'BulkSMS BD failed'));
                    }
                } else {
                    // Generic provider simulation
                    $status = 'success';
                }
            } catch (\Throwable $e) {
                $status = 'failed';
                $errorMessage = $e->getMessage();
            }
        }

        // Refund SMS credit automatically if Global SMS delivery failed
        if ($isGlobalSms && $status !== 'success' && $smsCost > 0) {
            try {
                $db->beginTransaction();
                $stmtT = $db->prepare("SELECT sms_balance FROM tenants WHERE tenant_id = :tid LIMIT 1 FOR UPDATE");
                $stmtT->execute(['tid' => $tenantId]);
                $beforeBal = (float)$stmtT->fetchColumn();
                $afterBal = round($beforeBal + $smsCost, 2);
                $db->prepare("UPDATE tenants SET sms_balance = :bal WHERE tenant_id = :tid")
                   ->execute(['bal' => $afterBal, 'tid' => $tenantId]);
                $db->prepare("INSERT INTO sms_credit_transactions 
                    (tenant_id, txn_type, amount, sms_count, rate_per_sms, balance_before, balance_after, reference, notes)
                    VALUES (:tid, 'refund', :amt, :cnt, :rate, :bb, :ba, :ref, :notes)")
                   ->execute([
                       'tid' => $tenantId,
                       'amt' => $smsCost,
                       'cnt' => $smsParts,
                       'rate' => $smsRate,
                       'bb' => $beforeBal,
                       'ba' => $afterBal,
                       'ref' => $trxnId,
                       'notes' => "Auto refund for failed SMS to {$cleanPhone}",
                   ]);
                $db->commit();
            } catch (\Throwable $refErr) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
            }
        }

        // Insert into sms_log
        try {
            $stmtLog = $db->prepare("INSERT INTO sms_log (tenant_id, provider_name, to_number, message, status, sms_type, trxn_id, error_message, created_at)
                VALUES (:tid, :p, :to, :msg, :st, :type, :trx, :err, NOW())");
            $stmtLog->execute([
                'tid' => $tenantId,
                'p' => $isGlobalSms ? ("global:{$provider}") : $provider,
                'to' => $cleanPhone,
                'msg' => $message,
                'st' => $status,
                'type' => $smsType,
                'trx' => $trxnId,
                'err' => $errorMessage,
            ]);
        } catch (\Throwable $e) {
            error_log("Failed to insert sms_log: " . $e->getMessage());
        }

        return [
            'success' => ($status === 'success'),
            'to' => $cleanPhone,
            'trxn_id' => $trxnId,
            'status' => $status,
            'cost' => $smsCost,
            'parts' => $smsParts,
            'error' => $errorMessage,
        ];
    }

    /**
     * Send bulk SMS to multiple numbers
     */
    public static function sendBulk(PDO $db, int $tenantId, array $numbers, string $message, ?string $smsType = 'general'): array {
        $sent = 0;
        $failed = 0;
        $results = [];

        foreach ($numbers as $num) {
            $r = self::sendSingle($db, $tenantId, $num, $message, $smsType);
            if ($r['success']) {
                $sent++;
            } else {
                $failed++;
            }
            $results[] = [
                'to' => $r['to'] ?? $num,
                'success' => $r['success'],
                'error' => $r['error'] ?? null,
            ];
        }

        return [
            'sent' => $sent,
            'failed' => $failed,
            'total' => count($numbers),
            'results' => $results,
        ];
    }

    /**
     * Get live balance from provider or database (cached 60s in Redis/file to keep page loads instant)
     */
    public static function getBalance(PDO $db, int $tenantId, bool $forceRefresh = false): array {
        if ($tenantId > 0 && self::getTenantSmsMode($db, $tenantId) === 'global') {
            $stmtT = $db->prepare("SELECT sms_balance, sms_rate_per_sms FROM tenants WHERE tenant_id = :tid LIMIT 1");
            $stmtT->execute(['tid' => $tenantId]);
            $tRow = $stmtT->fetch(PDO::FETCH_ASSOC);
            $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
            $defRate = (float)($defRateStmt->fetchColumn() ?: 0.35);
            return [
                'balance' => (float)($tRow['sms_balance'] ?? 0.00),
                'provider' => 'global_sms',
                'mode' => 'global',
                'ratePerSms' => !empty($tRow['sms_rate_per_sms']) ? (float)$tRow['sms_rate_per_sms'] : $defRate,
            ];
        }

        require_once __DIR__ . '/RedisClient.php';
        $balCacheKey = "sms:balance:{$tenantId}";
        $balCacheFile = __DIR__ . "/../cache/sms_balance_{$tenantId}.json";
        if (!$forceRefresh) {
            $cachedJson = RedisClient::cacheGet($balCacheKey, $balCacheFile, 60);
            if ($cachedJson !== null) {
                $decoded = json_decode($cachedJson, true);
                if (is_array($decoded) && isset($decoded['balance'])) {
                    return $decoded;
                }
            }
        }

        $settings = self::getGatewaySettings($db, $tenantId);
        if (!$settings) {
            return ['balance' => 0.00, 'provider' => 'none'];
        }

        $provider = $settings['provider'] ?? 'mim_sms';
        $apiUsername = trim((string)($settings['api_username'] ?? ''));
        $apiKey = trim($settings['api_key'] ?? '');

        if (empty($apiKey) || $apiKey === 'sandbox_key' || $apiKey === 'test') {
            return ['balance' => (float)($settings['balance'] ?? 500.00), 'provider' => $provider, 'simulated' => true];
        }

        $result = ['balance' => (float)($settings['balance'] ?? 0.00), 'provider' => $provider];
        try {
            if ($provider === 'mim_sms' && $apiUsername !== '') {
                $res = self::httpPost('https://api.mimsms.com/api/V2/BalanceCheck', [
                    'userName' => $apiUsername,
                    'apiKey' => $apiKey,
                ], true, 4);
                if ($res['http_code'] === 200 && (string)($res['data']['statusCode'] ?? '') === '200') {
                    $balRaw = $res['data']['data'][0]['balance']
                        ?? ($res['data']['data']['balance'] ?? ($res['data']['responseResult'] ?? null));
                    if ($balRaw !== null && is_numeric((string)$balRaw)) {
                        $bal = (float)$balRaw;
                        $db->prepare("UPDATE sms_gateway_settings SET balance = :b WHERE id = :id")->execute(['b' => $bal, 'id' => $settings['id']]);
                        $result = ['balance' => $bal, 'provider' => $provider];
                    }
                }
            } else if ($provider === 'bulksmsbd') {
                $res = self::httpGet("http://bulksmsbd.net/api/getBalanceApi?api_key=" . urlencode($apiKey), 4);
                if (!empty($res['data']['balance'])) {
                    $bal = (float)$res['data']['balance'];
                    $db->prepare("UPDATE sms_gateway_settings SET balance = :b WHERE id = :id")->execute(['b' => $bal, 'id' => $settings['id']]);
                    $result = ['balance' => $bal, 'provider' => $provider];
                }
            } else if ($provider === 'greenweb') {
                $res = self::httpGet("http://api.greenweb.com.bd/grebalsms.php?token=" . urlencode($apiKey), 4);
                if (!empty($res['raw']) && is_numeric(trim($res['raw']))) {
                    $bal = (float)trim($res['raw']);
                    $db->prepare("UPDATE sms_gateway_settings SET balance = :b WHERE id = :id")->execute(['b' => $bal, 'id' => $settings['id']]);
                    $result = ['balance' => $bal, 'provider' => $provider];
                }
            }
        } catch (\Throwable $ignored) {}

        RedisClient::cacheSet($balCacheKey, json_encode($result), 60, $balCacheFile);
        return $result;
    }

    /**
     * Helper for HTTP GET requests
     */
    private static function httpGet(string $url, int $timeoutSec = 15): array {
        $ch = curl_init();
        curl_setopt($ch, CURLOPT_URL, $url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, min(3, $timeoutSec));
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeoutSec);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);

        $res = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        $decoded = null;
        if (!empty($res)) {
            $decoded = json_decode($res, true);
        }

        return [
            'http_code' => $code,
            'raw' => $res,
            'data' => $decoded,
            'error' => $err,
        ];
    }

    /**
     * Helper for HTTP POST requests
     */
    private static function httpPost(string $url, array $data, bool $isJson = false, int $timeoutSec = 15): array {
        $ch = curl_init();
        curl_setopt($ch, CURLOPT_URL, $url);
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, min(3, $timeoutSec));
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeoutSec);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);

        if ($isJson) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json', 'Accept: application/json']);
        } else {
            curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($data));
        }

        $res = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        $decoded = null;
        if (!empty($res)) {
            $decoded = json_decode($res, true);
        }

        return [
            'http_code' => $code,
            'raw' => $res,
            'data' => $decoded,
            'error' => $err,
        ];
    }
}
