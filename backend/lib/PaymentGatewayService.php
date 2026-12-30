<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/MikrotikSyncService.php';
require_once __DIR__ . '/CryptoService.php';

class PaymentGatewayService {

    /**
     * Resolve tenant gateway mode ('own' or 'global')
     */
    public static function getTenantGatewayMode(PDO $db, int $tenantId): string {
        if ($tenantId <= 0) {
            return 'own';
        }
        try {
            $stmt = $db->prepare("SELECT gateway_mode FROM tenants WHERE tenant_id = :tid LIMIT 1");
            $stmt->execute(['tid' => $tenantId]);
            $mode = strtolower(trim((string)($stmt->fetchColumn() ?: 'own')));
            return $mode === 'global' ? 'global' : 'own';
        } catch (\Throwable $e) {
            return 'own';
        }
    }

    /**
     * Decrypt sensitive fields in a gateway settings row
     */
    private static function decryptGatewayRow(?array $row, bool $isGlobal = false): ?array {
        if (!$row) {
            return null;
        }
        if (isset($row['app_secret'])) {
            $row['app_secret'] = CryptoService::decrypt((string)$row['app_secret']);
        }
        if (isset($row['password'])) {
            $row['password'] = CryptoService::decrypt((string)$row['password']);
        }
        $row['is_global_gateway'] = $isGlobal;
        return $row;
    }

    /**
     * Fetch settings for a specific gateway & tenant (automatically falls back to tenant_id=0 when tenant uses Global Gateway)
     */
    public static function getGatewaySettings(PDO $db, int $tenantId, string $gateway, bool $forceOwn = false): ?array {
        $gw = strtolower($gateway);
        if ($gw === 'sslcommerz') {
            $gw = 'ssl';
        }

        if ($tenantId > 0 && !$forceOwn && self::getTenantGatewayMode($db, $tenantId) === 'global') {
            $stmtG = $db->prepare("SELECT * FROM payment_gateway_settings WHERE tenant_id = 0 AND gateway = :gw AND is_active = 1 LIMIT 1");
            $stmtG->execute(['gw' => $gw]);
            $rowG = $stmtG->fetch(PDO::FETCH_ASSOC);
            if ($rowG) {
                return self::decryptGatewayRow($rowG, true);
            }
        }

        $stmt = $db->prepare("SELECT * FROM payment_gateway_settings WHERE tenant_id = :tid AND gateway = :gw LIMIT 1");
        $stmt->execute(['tid' => $tenantId, 'gw' => $gw]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return self::decryptGatewayRow($row ?: null, $tenantId === 0);
    }

    /**
     * Fetch all active gateways configured for a tenant (or platform Global Gateways if gateway_mode = 'global')
     */
    public static function getActiveGateways(PDO $db, int $tenantId, bool $forceOwn = false): array {
        $isGlobal = false;
        $targetTenantId = $tenantId;

        if ($tenantId > 0 && !$forceOwn && self::getTenantGatewayMode($db, $tenantId) === 'global') {
            $targetTenantId = 0;
            $isGlobal = true;
        } elseif ($tenantId === 0) {
            $isGlobal = true;
        }

        $stmt = $db->prepare("SELECT * FROM payment_gateway_settings WHERE tenant_id = :tid AND is_active = 1");
        $stmt->execute(['tid' => $targetTenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        return array_map(fn($r) => self::decryptGatewayRow($r, $isGlobal), $rows);
    }

    /**
     * Execute a cURL request
     */
    public static function httpRequest(string $url, string $method = 'GET', $data = null, array $headers = [], int $timeout = 15): array {
        $ch = curl_init();
        curl_setopt($ch, CURLOPT_URL, $url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);

        $isJson = false;
        foreach ($headers as $h) {
            if (stripos($h, 'application/json') !== false) {
                $isJson = true;
                break;
            }
        }

        if (strtoupper($method) === 'POST') {
            curl_setopt($ch, CURLOPT_POST, true);
            if ($data !== null) {
                if (is_array($data) && !$isJson) {
                    curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($data));
                } else {
                    curl_setopt($ch, CURLOPT_POSTFIELDS, is_string($data) ? $data : json_encode($data));
                }
            }
        } else if (strtoupper($method) !== 'GET') {
            curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($method));
            if ($data !== null) {
                curl_setopt($ch, CURLOPT_POSTFIELDS, is_string($data) ? $data : json_encode($data));
            }
        }

        if (!empty($headers)) {
            curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        }

        $response = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        $decoded = null;
        if ($response !== false && !empty($response)) {
            $decoded = json_decode($response, true);
        }

        return [
            'http_code' => $httpCode,
            'raw' => $response,
            'data' => $decoded,
            'error' => $curlError,
        ];
    }

    public static function isSandboxMode(array $settings): bool {
        if (!isset($settings['is_sandbox'])) {
            return false;
        }
        $val = $settings['is_sandbox'];
        if ($val === 0 || $val === '0' || $val === false || $val === 'false') {
            return false;
        }
        return true;
    }

    // ==========================================
    // 1. bKash Tokenized Checkout v1.2.0-beta
    // ==========================================

    private static function isAllowedGatewayContextRoot(string $root, array $allowedSuffixes): bool {
        $parsed = parse_url($root);
        if (!$parsed || strtolower((string)($parsed['scheme'] ?? '')) !== 'https') {
            return false;
        }
        $host = strtolower((string)($parsed['host'] ?? ''));
        if ($host === '') {
            return false;
        }
        foreach ($allowedSuffixes as $suffix) {
            if ($host === $suffix || str_ends_with($host, '.' . $suffix)) {
                return true;
            }
        }
        return false;
    }

    public static function bkashBaseUrl(bool $isSandbox, ?string $customContextRoot = null): string {
        if (!empty($customContextRoot)) {
            $root = rtrim(trim($customContextRoot), '/');
            if (self::isAllowedGatewayContextRoot($root, ['bka.sh'])) {
                if (strpos($root, '/tokenized/checkout') !== false) {
                    return $root;
                }
                if (strpos($root, '/v1.2.0-beta') !== false) {
                    return $root . '/tokenized/checkout';
                }
                return $root . '/v1.2.0-beta/tokenized/checkout';
            }
        }
        return $isSandbox 
            ? 'https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout' 
            : 'https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized/checkout';
    }

    public static function bkashGrantToken(array $settings): array {
        $isSandbox = self::isSandboxMode($settings);
        $customContextRoot = $settings['api_context_root'] ?? ($settings['credentials']['apiContextRoot'] ?? null);
        $baseUrl = self::bkashBaseUrl($isSandbox, $customContextRoot);
        $url = $baseUrl . '/token/grant';

        $appKey = trim($settings['app_key'] ?? '');
        $appSecret = trim($settings['app_secret'] ?? '');
        $username = trim($settings['username'] ?? '');
        $password = trim($settings['password'] ?? '');

        if (empty($appKey) || empty($appSecret) || empty($username) || empty($password)) {
            return [
                'success' => false,
                'message' => 'bKash credentials missing: Please provide PGW Username, Password, App Key, and App Secret in Gateway settings.',
            ];
        }

        // Token Caching: bKash id_token is valid for 1 hour (3600s).
        // Reuse cached token from Redis to prevent duplicate API requests and rate limits.
        $cacheKey = "mugdho:bkash_id_token:" . md5($appKey . $username . ($isSandbox ? 'sb' : 'live'));
        try {
            if (class_exists('RedisClient')) {
                $redis = RedisClient::getInstance();
                if ($redis && $redis->isConnected()) {
                    $cached = $redis->get($cacheKey);
                    if (!empty($cached)) {
                        return [
                            'success' => true,
                            'token' => $cached,
                            'cached' => true,
                        ];
                    }
                }
            }
        } catch (\Throwable $ignored) {}

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
            'username: ' . $username,
            'password: ' . $password,
        ];

        $postData = [
            'app_key' => $appKey,
            'app_secret' => $appSecret,
        ];

        $res = self::httpRequest($url, 'POST', $postData, $headers);
        if ($res['data'] && isset($res['data']['id_token'])) {
            $idToken = $res['data']['id_token'];
            try {
                if (isset($redis) && $redis && $redis->isConnected()) {
                    $redis->set($cacheKey, $idToken, 3000);
                }
            } catch (\Throwable $ignored) {}

            return [
                'success' => true,
                'token' => $idToken,
                'refreshToken' => $res['data']['refresh_token'] ?? '',
                'data' => $res['data'],
            ];
        }

        $httpCode = (int)($res['http_code'] ?? 0);
        $statusMsg = $res['data']['statusMessage'] ?? ($res['data']['message'] ?? ($res['data']['errorMessage'] ?? ''));
        $statusCode = $res['data']['statusCode'] ?? '';

        if ($httpCode === 401) {
            $errorMessage = "bKash Auth Failed (HTTP 401): Invalid App Key, App Secret, Username, or Password." . ($statusMsg ? " ({$statusMsg})" : "");
        } else if ($httpCode === 403) {
            $errorMessage = "bKash Access Forbidden (HTTP 403): Your server IP is likely not whitelisted in bKash Merchant Portal firewall. Please request bKash support to whitelist your live server IP.";
        } else if ($httpCode === 503) {
            $rawDetail = $statusMsg ?: (!empty($res['raw']) ? trim(substr(strip_tags($res['raw']), 0, 200)) : 'bKash service is temporarily unavailable or undergoing maintenance');
            $errorMessage = "bKash Live Service Unavailable (HTTP 503): {$rawDetail}";
        } else if ($httpCode === 0 && !empty($res['error'])) {
            $errorMessage = "bKash Connection Failed: " . $res['error'];
        } else {
            $errorMessage = $statusMsg ?: ($res['error'] ?: 'bKash token grant failed');
            if ($statusCode && $statusCode !== '0000') {
                $errorMessage = "[{$statusCode}] " . $errorMessage;
            }
        }

        return [
            'success' => false,
            'message' => $errorMessage,
            'raw' => $res,
        ];
    }

    public static function bkashCreatePayment(array $settings, float $amount, string $invoiceNumber, string $callbackUrl, ?string $payerRef = null): array {
        $tokenRes = self::bkashGrantToken($settings);
        if (!$tokenRes['success']) {
            return $tokenRes;
        }

        $idToken = $tokenRes['token'];
        $isSandbox = self::isSandboxMode($settings);
        $customContextRoot = $settings['api_context_root'] ?? ($settings['credentials']['apiContextRoot'] ?? null);
        $baseUrl = self::bkashBaseUrl($isSandbox, $customContextRoot);
        $url = $baseUrl . '/create';

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
            'authorization: ' . $idToken,
            'x-app-key: ' . trim($settings['app_key'] ?? ''),
        ];

        $payload = [
            'mode' => '0011',
            'payerReference' => $payerRef ?: ('CUST-' . rand(1000, 9999)),
            'callbackURL' => $callbackUrl,
            'amount' => number_format($amount, 2, '.', ''),
            'currency' => 'BDT',
            'intent' => 'sale',
            'merchantInvoiceNumber' => $invoiceNumber,
        ];

        $res = self::httpRequest($url, 'POST', $payload, $headers);
        if ($res['data'] && !empty($res['data']['bkashURL'])) {
            return [
                'success' => true,
                'paymentID' => $res['data']['paymentID'],
                'bkashURL' => $res['data']['bkashURL'],
                'data' => $res['data'],
            ];
        }

        $statusMsg = $res['data']['statusMessage'] ?? ($res['data']['message'] ?? ($res['data']['errorMessage'] ?? ''));
        $statusCode = $res['data']['statusCode'] ?? '';
        $errorMessage = $statusMsg ?: ($res['error'] ?: 'bKash create payment failed');
        if ($statusCode && $statusCode !== '0000') {
            $errorMessage = "[{$statusCode}] " . $errorMessage;
        }

        return [
            'success' => false,
            'message' => $errorMessage,
            'raw' => $res,
        ];
    }

    public static function bkashExecutePayment(array $settings, string $paymentId): array {
        $tokenRes = self::bkashGrantToken($settings);
        if (!$tokenRes['success']) {
            return $tokenRes;
        }

        $idToken = $tokenRes['token'];
        $isSandbox = self::isSandboxMode($settings);
        $customContextRoot = $settings['api_context_root'] ?? ($settings['credentials']['apiContextRoot'] ?? null);
        $baseUrl = self::bkashBaseUrl($isSandbox, $customContextRoot);
        $url = $baseUrl . '/execute';

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
            'authorization: ' . $idToken,
            'x-app-key: ' . trim($settings['app_key'] ?? ''),
        ];

        $payload = ['paymentID' => $paymentId];
        $res = self::httpRequest($url, 'POST', $payload, $headers);

        $status = $res['data']['transactionStatus'] ?? '';
        $statusCode = $res['data']['statusCode'] ?? '';

        if (($statusCode === '0000' || $status === 'Completed') && !empty($res['data']['trxID'])) {
            return [
                'success' => true,
                'trxID' => $res['data']['trxID'],
                'paymentID' => $paymentId,
                'amount' => (float)($res['data']['amount'] ?? 0),
                'customerMsisdn' => $res['data']['customerMsisdn'] ?? '',
                'data' => $res['data'],
            ];
        }

        $statusMsg = $res['data']['statusMessage'] ?? ($res['data']['message'] ?? ($res['data']['errorMessage'] ?? ''));
        $errorMessage = $statusMsg ?: ($res['error'] ?: 'bKash payment execution failed');
        if ($statusCode && $statusCode !== '0000') {
            $errorMessage = "[{$statusCode}] " . $errorMessage;
        }

        return [
            'success' => false,
            'message' => $errorMessage,
            'data' => $res['data'],
        ];
    }

    // ==========================================
    // 2. SSLCommerz PGW v4
    // ==========================================

    public static function sslBaseUrl(bool $isSandbox): string {
        return $isSandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';
    }

    public static function sslInitPayment(
        array $settings,
        float $amount,
        string $tranId,
        array $customerInfo,
        string $successUrl,
        string $failUrl,
        string $cancelUrl,
        string $ipnUrl
    ): array {
        $isSandbox = (bool)($settings['is_sandbox'] ?? true);
        $baseUrl = self::sslBaseUrl($isSandbox);
        $url = $baseUrl . '/gwprocess/v4/api.php';

        $storeId = $settings['app_key'] ?? ($settings['username'] ?? '');
        $storePasswd = $settings['app_secret'] ?? ($settings['password'] ?? '');

        $postData = [
            'store_id' => $storeId,
            'store_passwd' => $storePasswd,
            'total_amount' => number_format($amount, 2, '.', ''),
            'currency' => 'BDT',
            'tran_id' => $tranId,
            'success_url' => $successUrl,
            'fail_url' => $failUrl,
            'cancel_url' => $cancelUrl,
            'ipn_url' => $ipnUrl,
            'cus_name' => $customerInfo['name'] ?? 'Customer',
            'cus_email' => $customerInfo['email'] ?? 'customer@mugdho.local',
            'cus_add1' => $customerInfo['address'] ?? 'Dhaka, Bangladesh',
            'cus_city' => 'Dhaka',
            'cus_country' => 'Bangladesh',
            'cus_phone' => $customerInfo['phone'] ?? '01700000000',
            'shipping_method' => 'NO',
            'product_name' => 'ISP Broadband Internet',
            'product_category' => 'Internet',
            'product_profile' => 'non-physical-goods',
        ];

        $res = self::httpRequest($url, 'POST', $postData, ['Content-Type: application/x-www-form-urlencoded']);

        if ($res['data'] && ($res['data']['status'] ?? '') === 'SUCCESS' && !empty($res['data']['GatewayPageURL'])) {
            return [
                'success' => true,
                'redirectURL' => $res['data']['GatewayPageURL'],
                'sessionkey' => $res['data']['sessionkey'] ?? '',
                'data' => $res['data'],
            ];
        }

        return [
            'success' => false,
            'message' => $res['data']['failedreason'] ?? ($res['error'] ?: 'SSLCommerz session initialization failed'),
            'raw' => $res,
        ];
    }

    public static function sslValidatePayment(array $settings, string $valId, string $tranId, float $amount): array {
        $isSandbox = (bool)($settings['is_sandbox'] ?? true);
        $baseUrl = self::sslBaseUrl($isSandbox);

        $storeId = $settings['app_key'] ?? ($settings['username'] ?? '');
        $storePasswd = $settings['app_secret'] ?? ($settings['password'] ?? '');

        $url = $baseUrl . "/validator/api/validationserverAPI.php?val_id=" . urlencode($valId) .
               "&store_id=" . urlencode($storeId) .
               "&store_passwd=" . urlencode($storePasswd) .
               "&v=1&format=json";

        $res = self::httpRequest($url, 'GET');
        $status = $res['data']['status'] ?? '';

        if ($status === 'VALID' || $status === 'VALIDATED') {
            $respTranId = trim((string)($res['data']['tran_id'] ?? ''));
            $respCurrency = strtoupper(trim((string)($res['data']['currency'] ?? 'BDT')));
            if ($tranId !== '' && $respTranId !== '' && !hash_equals($tranId, $respTranId)) {
                return [
                    'success' => false,
                    'message' => 'SSLCommerz transaction ID mismatch',
                    'data' => $res['data'],
                ];
            }
            if ($respCurrency !== 'BDT') {
                return [
                    'success' => false,
                    'message' => 'Invalid SSLCommerz currency',
                    'data' => $res['data'],
                ];
            }
            $bankTranId = trim((string)($res['data']['bank_tran_id'] ?? ''));
            return [
                'success' => true,
                'trxID' => $bankTranId !== '' ? $bankTranId : $tranId,
                'val_id' => $valId,
                'tran_id' => $respTranId !== '' ? $respTranId : $tranId,
                'amount' => (float)($res['data']['amount'] ?? $amount),
                'card_type' => $res['data']['card_type'] ?? 'ONLINE',
                'data' => $res['data'],
            ];
        }

        return [
            'success' => false,
            'message' => $res['data']['error'] ?? 'SSLCommerz payment validation failed',
            'data' => $res['data'],
        ];
    }

    // ==========================================
    // 3. SurjoPay (Shurjopay PGW v2)
    // ==========================================

    public static function surjopayBaseUrl(bool $isSandbox, ?string $customContextRoot = null): string {
        if (!empty($customContextRoot)) {
            $root = rtrim(trim($customContextRoot), '/');
            if (self::isAllowedGatewayContextRoot($root, ['shurjopayment.com'])) {
                if (strpos($root, '/api') !== false) {
                    return $root;
                }
                return $root . '/api';
            }
        }
        return $isSandbox ? 'https://sandbox.shurjopayment.com/api' : 'https://engine.shurjopayment.com/api';
    }

    public static function surjopayGetToken(array $settings): array {
        $isSandbox = self::isSandboxMode($settings);
        $customContextRoot = $settings['api_context_root'] ?? ($settings['credentials']['apiContextRoot'] ?? null);
        $baseUrl = self::surjopayBaseUrl($isSandbox, $customContextRoot);
        $url = $baseUrl . '/get_token';

        $username = trim($settings['username'] ?? '');
        $password = trim($settings['password'] ?? '');

        if (empty($username) || empty($password)) {
            return [
                'success' => false,
                'message' => 'SurjoPay credentials missing: Please provide SP Username and Password in Gateway settings.',
            ];
        }

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
        ];

        $postData = [
            'username' => $username,
            'password' => $password,
        ];

        $res = self::httpRequest($url, 'POST', $postData, $headers);
        if ($res['data'] && !empty($res['data']['token'])) {
            return [
                'success' => true,
                'token' => $res['data']['token'],
                'store_id' => $res['data']['store_id'] ?? null,
                'execute_url' => $res['data']['execute_url'] ?? null,
                'data' => $res['data'],
            ];
        }

        $errMsg = $res['data']['message'] ?? ($res['error'] ?: 'SurjoPay token request failed');
        $httpCode = (int)($res['http_code'] ?? 0);
        if ($httpCode === 401) {
            $errMsg = "SurjoPay Auth Failed (HTTP 401): Invalid SP Username or Password. ({$errMsg})";
        } else if ($httpCode === 0 && !empty($res['error'])) {
            $errMsg = "SurjoPay Connection Failed: " . $res['error'];
        }

        return [
            'success' => false,
            'message' => $errMsg,
            'raw' => $res,
        ];
    }

    public static function surjopayCreatePayment(
        array $settings,
        float $amount,
        string $orderId,
        array $customerInfo,
        string $returnUrl,
        string $cancelUrl
    ): array {
        $tokenRes = self::surjopayGetToken($settings);
        if (!$tokenRes['success']) {
            return $tokenRes;
        }

        $token = $tokenRes['token'];
        $storeId = $tokenRes['store_id'] ?? ($tokenRes['data']['store_id'] ?? null);
        $isSandbox = self::isSandboxMode($settings);
        $customContextRoot = $settings['api_context_root'] ?? ($settings['credentials']['apiContextRoot'] ?? null);
        $baseUrl = self::surjopayBaseUrl($isSandbox, $customContextRoot);
        $url = !empty($tokenRes['execute_url']) ? $tokenRes['execute_url'] : ($baseUrl . '/secret-pay');

        $prefix = !empty($settings['app_key']) ? trim($settings['app_key']) : 'NOK';

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
            'Authorization: Bearer ' . $token,
        ];

        $payload = [
            'token' => $token,
            'app_name' => $prefix,
            'prefix' => $prefix,
            'amount' => $amount,
            'order_id' => $orderId,
            'currency' => 'BDT',
            'customer_name' => $customerInfo['name'] ?? 'Customer',
            'customer_address' => $customerInfo['address'] ?? 'Dhaka, Bangladesh',
            'customer_phone' => $customerInfo['phone'] ?? '01700000000',
            'customer_city' => 'Dhaka',
            'customer_post_code' => '1000',
            'return_url' => $returnUrl,
            'cancel_url' => $cancelUrl,
            'client_ip' => $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1',
        ];

        if (!empty($storeId)) {
            $payload['store_id'] = $storeId;
        }

        $res = self::httpRequest($url, 'POST', $payload, $headers);
        if ($res['data'] && !empty($res['data']['checkout_url'])) {
            return [
                'success' => true,
                'redirectURL' => $res['data']['checkout_url'],
                'order_id' => $res['data']['sp_order_id'] ?? $orderId,
                'data' => $res['data'],
            ];
        }

        $errMsg = $res['data']['message'] ?? '';
        if (is_array($res['data'])) {
            foreach ($res['data'] as $k => $v) {
                if (is_array($v) && !empty($v[0]) && is_string($v[0])) {
                    $errMsg = $v[0];
                    break;
                }
            }
        }
        if (empty($errMsg)) {
            $errMsg = $res['error'] ?: 'SurjoPay checkout generation failed';
        }

        return [
            'success' => false,
            'message' => $errMsg,
            'raw' => $res,
        ];
    }

    public static function surjopayVerifyOrder(array $settings, string $orderId): array {
        $tokenRes = self::surjopayGetToken($settings);
        if (!$tokenRes['success']) {
            return $tokenRes;
        }

        $token = $tokenRes['token'];
        $isSandbox = self::isSandboxMode($settings);
        $customContextRoot = $settings['api_context_root'] ?? ($settings['credentials']['apiContextRoot'] ?? null);
        $baseUrl = self::surjopayBaseUrl($isSandbox, $customContextRoot);
        $url = $baseUrl . '/verification';

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
            'Authorization: Bearer ' . $token,
        ];

        $payload = ['order_id' => $orderId];
        $res = self::httpRequest($url, 'POST', $payload, $headers);

        $data = $res['data'];
        $item = is_array($data) && isset($data[0]) ? $data[0] : (is_array($data) ? $data : []);

        $spCode = (string)($item['sp_code'] ?? '');
        $statusMsg = strtolower($item['sp_massage'] ?? ($item['bank_status'] ?? ''));

        if ($spCode === '1000' || $spCode === '200' || strpos($statusMsg, 'success') !== false) {
            return [
                'success' => true,
                'trxID' => $item['bank_trx_id'] ?? ($item['sp_trx_id'] ?? $orderId),
                'order_id' => $orderId,
                'amount' => (float)($item['amount'] ?? 0),
                'data' => $item,
            ];
        }

        return [
            'success' => false,
            'message' => $item['sp_massage'] ?? ($res['error'] ?: 'SurjoPay order verification failed'),
            'data' => $item,
        ];
    }

    // ==========================================
    // 4. Unified Flow & Settlement
    // ==========================================

    /**
     * Initiate payment across any gateway with smart sandbox fallback
     */
    public static function initiatePayment(
        PDO $db,
        int $tenantId,
        string $gateway,
        float $amount,
        ?int $customerId,
        ?int $invoiceId,
        string $callbackUrl,
        array $extra = []
    ): array {
        $gw = strtolower(trim($gateway));
        if ($gw === 'sslcommerz') $gw = 'ssl';

        $forceGlobal = !empty($extra['force_global_gateway']);
        $settings = $forceGlobal
            ? self::getGatewaySettings($db, 0, $gw, true)
            : self::getGatewaySettings($db, $tenantId, $gw);
        if (!$settings) {
            // Auto seed or check default
            $settings = [
                'tenant_id' => $forceGlobal ? 0 : $tenantId,
                'gateway' => $gw,
                'app_key' => 'sandbox_key',
                'app_secret' => 'sandbox_secret',
                'username' => 'sandbox_user',
                'password' => 'sandbox_pass',
                'is_sandbox' => 1,
                'is_active' => 1,
                'is_global_gateway' => $forceGlobal,
            ];
        }

        $usedGlobalGateway = !empty($settings['is_global_gateway']) || $forceGlobal;
        $extra['used_global_gateway'] = $usedGlobalGateway ? 1 : 0;

        $isSandbox = self::isSandboxMode($settings);
        $orderRef = 'TXN-' . strtoupper($gw) . '-' . strtoupper(substr(uniqid(), -6)) . date('His');

        // Fetch customer details if present
        $custInfo = [
            'name' => 'Broadband Subscriber',
            'email' => 'subscriber@mugdho.local',
            'phone' => '01700000000',
            'address' => 'Dhaka, Bangladesh',
        ];
        if ($customerId) {
            $stmtC = $db->prepare("SELECT full_name, email, phone, billing_address FROM customers WHERE customer_id = :cid LIMIT 1");
            $stmtC->execute(['cid' => $customerId]);
            if ($rowC = $stmtC->fetch()) {
                $custInfo['name'] = $rowC['full_name'] ?: $custInfo['name'];
                $custInfo['email'] = $rowC['email'] ?: $custInfo['email'];
                $custInfo['phone'] = $rowC['phone'] ?: $custInfo['phone'];
                $custInfo['address'] = $rowC['billing_address'] ?: $custInfo['address'];
            }
        }

        // Insert initiated intent
        $intentId = 0;
        try {
            $stmtIntent = $db->prepare("INSERT INTO payment_intents 
                (tenant_id, customer_id, invoice_id, amount, gateway, gateway_payment_id, transaction_ref, status, metadata)
                VALUES (:tid, :cid, :inv, :amt, :gw, :gpid, :ref, 'initiated', :meta)");
            $stmtIntent->execute([
                'tid' => $tenantId,
                'cid' => $customerId ?: null,
                'inv' => $invoiceId ?: null,
                'amt' => $amount,
                'gw' => $gw,
                'gpid' => $orderRef,
                'ref' => $orderRef,
                'meta' => json_encode($extra),
            ]);
            $intentId = (int)$db->lastInsertId();
        } catch (\Throwable $e) {
            error_log("Failed to insert payment_intent record: " . $e->getMessage());
        }

        $redirectUrl = null;
        $paymentId = $orderRef;
        $gatewayError = null;

        $appEnv = strtolower(getenv('APP_ENV') ?: 'development');
        $isLiveEnvironment = ($appEnv === 'production' || $appEnv === 'live');
        $isAdminTest = (($extra['flow'] ?? '') === 'saas_admin_test');
        $appKeyVal = trim((string)($settings['app_key'] ?? ''));
        $isPlaceholderSandbox = $isSandbox && (
            $appKeyVal === '' ||
            (bool)preg_match('/^(sandbox|test|demo|your_|sample)/i', $appKeyVal)
        );

        // Skip slow unreachable external sandbox call in local dev when sandbox uses placeholder credentials
        $skipRemoteForFastSim = $isSandbox && !$isLiveEnvironment && $isPlaceholderSandbox;

        // Attempt real gateway API
        if (!$skipRemoteForFastSim && $gw === 'bkash') {
            $bkRes = self::bkashCreatePayment($settings, $amount, $orderRef, $callbackUrl, $custInfo['phone']);
            if ($bkRes['success']) {
                $redirectUrl = $bkRes['bkashURL'];
                $paymentId = $bkRes['paymentID'];
            } else {
                $gatewayError = $bkRes['message'] ?? 'bKash API request failed';
            }
        } else if (!$skipRemoteForFastSim && $gw === 'ssl') {
            $sslRes = self::sslInitPayment(
                $settings,
                $amount,
                $orderRef,
                $custInfo,
                $callbackUrl . '?status=success&paymentID=' . $orderRef,
                $callbackUrl . '?status=failed&paymentID=' . $orderRef,
                $callbackUrl . '?status=cancel&paymentID=' . $orderRef,
                $callbackUrl . '?status=ipn&paymentID=' . $orderRef
            );
            if ($sslRes['success']) {
                $redirectUrl = $sslRes['redirectURL'];
            } else {
                $gatewayError = $sslRes['message'] ?? 'SSLCommerz payment initialization failed';
            }
        } else if (!$skipRemoteForFastSim && $gw === 'surjopay') {
            $prefix = !empty($settings['app_key']) ? trim($settings['app_key']) : 'NOK';
            $spOrderId = $prefix . date('ymdHis') . rand(10, 99);
            $delim = strpos($callbackUrl, '?') !== false ? '&' : '?';
            $spRes = self::surjopayCreatePayment(
                $settings,
                $amount,
                $spOrderId,
                $custInfo,
                $callbackUrl . $delim . 'status=success&paymentID=' . $spOrderId,
                $callbackUrl . $delim . 'status=cancel&paymentID=' . $spOrderId
            );
            if ($spRes['success']) {
                $redirectUrl = $spRes['redirectURL'];
                $paymentId = $spRes['order_id'] ?? $spOrderId;
            } else {
                $gatewayError = $spRes['message'] ?? 'Shurjopay order creation failed';
            }
        }

        // Update payment ID in intent if changed
        if ($paymentId !== $orderRef && $intentId > 0) {
            try {
                $db->prepare("UPDATE payment_intents SET gateway_payment_id = :gpid WHERE id = :id")
                   ->execute(['gpid' => $paymentId, 'id' => $intentId]);
            } catch (\Throwable $e) {
                error_log("Failed to update payment_intent record: " . $e->getMessage());
            }
        }

        // If gateway returned valid URL, return it
        if (!empty($redirectUrl)) {
            return [
                'success' => true,
                'payment_url' => $redirectUrl,
                'redirectURL' => $redirectUrl,
                'bkashURL' => $redirectUrl,
                'paymentID' => $paymentId,
                'transaction_ref' => $orderRef,
                'intent_id' => $intentId,
                'mode' => 'gateway',
            ];
        }

        // STRICT SANDBOX VS LIVE ENVIRONMENT POLICY:
        // The interactive simulator is strictly restricted to Sandbox mode.
        // For SaaS Admin testing in sandbox mode, fallback to simulator allows end-to-end testing.
        // In Live mode (is_sandbox = 0), simulator is NEVER shown.
        if ($isSandbox && (!$isLiveEnvironment || $isAdminTest)) {
            $simulatorUrl = "/payments/simulator?intent_id={$intentId}&tenant_id={$tenantId}&gateway={$gw}&amount={$amount}&ref={$orderRef}&paymentID={$paymentId}&callback=" . urlencode($callbackUrl);

            return [
                'success' => true,
                'payment_url' => $simulatorUrl,
                'redirectURL' => $simulatorUrl,
                'bkashURL' => $simulatorUrl,
                'paymentID' => $paymentId,
                'transaction_ref' => $orderRef,
                'intent_id' => $intentId,
                'mode' => 'sandbox_simulator',
            ];
        }

        // LIVE MODE OR PRODUCTION: Strictly return real gateway error
        return [
            'success' => false,
            'message' => $gatewayError ?: "Payment gateway ({$gw}) connection failed. Please verify API credentials and ensure your server IP is whitelisted by {$gw}.",
            'gateway' => $gw,
            'is_sandbox' => false,
        ];
    }

    /**
     * Process payment success: Mark invoices paid, insert transaction, extend subscription, and unblock on MikroTik
     */
    public static function processPaymentSuccess(
        PDO $db,
        int $tenantId,
        string $gateway,
        string $gatewayPaymentId,
        string $trxId,
        float $amount,
        ?int $customerId = null,
        ?int $invoiceId = null,
        array $rawResponse = [],
        bool $runMikrotikSync = true
    ): array {
        $trxLockKey = $trxId !== '' ? ('pgw_trx_' . md5($tenantId . '|' . $trxId)) : '';
        if ($trxLockKey !== '') {
            $lkStmt = $db->prepare("SELECT GET_LOCK(:lk, 8)");
            $lkStmt->execute(['lk' => $trxLockKey]);
        }
        $db->beginTransaction();

        try {
            // 1. Find and lock intent row to guarantee single-settlement under concurrent callbacks
            $stmtIntent = $db->prepare("SELECT * FROM payment_intents 
                WHERE (gateway_payment_id = :gpid OR transaction_ref = :ref) 
                AND tenant_id = :tid LIMIT 1 FOR UPDATE");
            $stmtIntent->execute([
                'gpid' => $gatewayPaymentId,
                'ref' => $trxId,
                'tid' => $tenantId,
            ]);
            $intent = $stmtIntent->fetch();

            if ($intent && ($intent['status'] ?? '') === 'completed') {
                $db->rollBack();
                return [
                    'success' => true,
                    'already_settled' => true,
                    'message' => 'Payment already settled.',
                ];
            }

            if ($trxId !== '') {
                $dupTrxCheck = $db->prepare("SELECT transaction_id FROM transactions WHERE tenant_id = :tid AND transaction_ref = :ref AND transaction_type = 'GATEWAY_PAYMENT' LIMIT 1 FOR UPDATE");
                $dupTrxCheck->execute(['tid' => $tenantId, 'ref' => $trxId]);
                if ($dupTrxCheck->fetch()) {
                    if ($intent) {
                        $db->prepare("UPDATE payment_intents SET status = 'completed' WHERE id = :id")->execute(['id' => $intent['id']]);
                    }
                    $db->commit();
                    return [
                        'success' => true,
                        'already_settled' => true,
                        'message' => 'Transaction already recorded.',
                    ];
                }
            }

            $transRef = $trxId ?: ('TRX-' . strtoupper($gateway) . '-' . substr(uniqid(), -6));
            $resolvedBankTrx = trim((string)(
                $trxId
                ?: ($rawResponse['trxID'] ?? '')
                ?: ($rawResponse['bank_trx_id'] ?? '')
                ?: ($rawResponse['bank_tran_id'] ?? '')
                ?: ($rawResponse['sp_trx_id'] ?? '')
                ?: $transRef
            ));

            $intentMeta = !empty($intent['metadata']) ? json_decode($intent['metadata'], true) : [];
            if (!is_array($intentMeta)) $intentMeta = [];
            $existingOrderRef = $intentMeta['order_ref'] ?? ($intent['transaction_ref'] ?? '');
            $mergedMeta = array_merge($intentMeta, [
                'settled' => true,
                'trxID' => $resolvedBankTrx,
                'bank_trx_id' => $resolvedBankTrx,
                'order_ref' => $existingOrderRef,
                'raw' => $rawResponse,
            ]);

            if ($intent) {
                $customerId = $customerId ?: ($intent['customer_id'] ? (int)$intent['customer_id'] : null);
                $invoiceId = $invoiceId ?: ($intent['invoice_id'] ? (int)$intent['invoice_id'] : null);
                $amount = $amount > 0 ? $amount : (float)$intent['amount'];
                $newPiRef = ($trxId !== '') ? $resolvedBankTrx : (string)($intent['transaction_ref'] ?? $transRef);

                $db->prepare("UPDATE payment_intents SET status = 'completed', transaction_ref = :tref, metadata = :meta WHERE id = :id")
                   ->execute([
                       'tref' => $newPiRef,
                       'meta' => json_encode($mergedMeta),
                       'id' => $intent['id'],
                   ]);
            }

            // 2. Insert into transactions table
            $flow = $intentMeta['flow'] ?? '';
            $topupUserId = !empty($intentMeta['user_id']) ? (int)$intentMeta['user_id'] : null;
            $isBalanceTopup = ($flow === 'balance_topup' || ($flow === 'public_topup' && ($intentMeta['type'] ?? '') === 'reseller'));
            $isCustomerWalletTopup = ($flow === 'customer_wallet_topup' || ($flow === 'public_topup' && ($intentMeta['type'] ?? '') === 'customer_wallet'));
            $isSaasSubscription = ($flow === 'saas_subscription');
            $isSmsCreditTopup = ($flow === 'sms_credit_topup');
            $isHotspotPurchase = ($flow === 'hotspot_purchase');

            // 2a. Handle SaaS Subscription Invoice Online Payment (ISP -> SaaS Platform)
            if ($isSaasSubscription) {
                require_once __DIR__ . '/SaaSSchemaHelper.php';
                SaaSSchemaHelper::ensureTables($db);
                $saasInvoiceId = !empty($intentMeta['saas_invoice_id']) ? (int)$intentMeta['saas_invoice_id'] : 0;
                if ($saasInvoiceId > 0) {
                    $stmtSi = $db->prepare("SELECT * FROM saas_invoices WHERE id = :id AND tenant_id = :tid LIMIT 1 FOR UPDATE");
                    $stmtSi->execute(['id' => $saasInvoiceId, 'tid' => $tenantId]);
                    $siRow = $stmtSi->fetch(PDO::FETCH_ASSOC);
                    if ($siRow && ($siRow['status'] ?? '') !== 'paid') {
                        $newPaid = (float)$siRow['paid_amount'] + $amount;
                        $totalInv = (float)$siRow['amount'];
                        $newDue = max(0.0, $totalInv - $newPaid);
                        $newStatus = $newDue <= 0.01 ? 'paid' : 'due';
                        $db->prepare("UPDATE saas_invoices 
                            SET paid_amount = :pa, balance_due = :bd, status = :st,
                                paid_at = IF(:st2 = 'paid', NOW(), paid_at),
                                payment_method = :pm, transaction_ref = :ref, updated_at = NOW()
                            WHERE id = :id")
                           ->execute([
                               'pa' => $newPaid,
                               'bd' => $newDue,
                               'st' => $newStatus,
                               'st2' => $newStatus,
                               'pm' => $gateway,
                               'ref' => $transRef,
                               'id' => $saasInvoiceId,
                           ]);
                    }
                }

                // Auto-reactivate ISP if suspended/expired/trial and no remaining overdue invoices
                $stmtRem = $db->prepare("SELECT COUNT(*) FROM saas_invoices WHERE tenant_id = :tid AND status IN ('due', 'overdue') AND balance_due > 0");
                $stmtRem->execute(['tid' => $tenantId]);
                $remainingDue = (int)$stmtRem->fetchColumn();

                if ($remainingDue === 0) {
                    require_once __DIR__ . '/TenantBillingGuardService.php';
                    TenantBillingGuardService::reactivateTenantAndDownlines($db, $tenantId, true);
                }

                $db->commit();

                return [
                    'success' => true,
                    'message' => 'SaaS subscription invoice paid and account updated',
                    'trxID' => $transRef,
                    'amount' => $amount,
                    'flow' => 'saas_subscription',
                ];
            }

            // 2b. Handle ISP SMS Credit Topup Online Payment
            if ($isSmsCreditTopup) {
                require_once __DIR__ . '/SaaSSchemaHelper.php';
                SaaSSchemaHelper::ensureTables($db);
                $stmtT = $db->prepare("SELECT sms_balance, sms_rate_per_sms FROM tenants WHERE tenant_id = :tid LIMIT 1 FOR UPDATE");
                $stmtT->execute(['tid' => $tenantId]);
                $tRow = $stmtT->fetch(PDO::FETCH_ASSOC);
                $beforeBal = (float)($tRow['sms_balance'] ?? 0);
                $afterBal = round($beforeBal + $amount, 2);

                $defRateStmt = $db->query("SELECT setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key = 'global_sms_rate' LIMIT 1");
                $defRate = (float)($defRateStmt->fetchColumn() ?: 0.35);
                $effRate = !empty($tRow['sms_rate_per_sms']) ? (float)$tRow['sms_rate_per_sms'] : $defRate;
                $estCount = $effRate > 0 ? (int)floor($amount / $effRate) : 0;

                $db->prepare("UPDATE tenants SET sms_balance = :bal, sms_mode = 'global', updated_at = NOW() WHERE tenant_id = :tid")
                   ->execute(['bal' => $afterBal, 'tid' => $tenantId]);
                $db->prepare("INSERT INTO sms_credit_transactions 
                    (tenant_id, txn_type, amount, sms_count, rate_per_sms, balance_before, balance_after, reference, notes, created_by)
                    VALUES (:tid, 'topup', :amt, :cnt, :rate, :bb, :ba, :ref, :notes, :uid)")
                   ->execute([
                       'tid' => $tenantId,
                       'amt' => $amount,
                       'cnt' => $estCount,
                       'rate' => $effRate,
                       'bb' => $beforeBal,
                       'ba' => $afterBal,
                       'ref' => $transRef,
                       'notes' => "Online SMS credit purchase via {$gateway}",
                       'uid' => $topupUserId,
                   ]);

                $db->commit();

                return [
                    'success' => true,
                    'message' => 'SMS wallet credited successfully',
                    'trxID' => $transRef,
                    'amount' => $amount,
                    'sms_balance' => $afterBal,
                    'flow' => 'sms_credit_topup',
                ];
            }

            // 2b-2. Handle Captive Portal Hotspot Voucher / Package Purchase
            if ($isHotspotPurchase) {
                require_once __DIR__ . '/HotspotService.php';
                $orderRef = trim((string)($intentMeta['order_ref'] ?? $existingOrderRef ?? $transRef));
                $stmtTrxHs = $db->prepare("INSERT INTO transactions 
                    (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description, metadata)
                    VALUES (:tid, NULL, :ref, 'GATEWAY_PAYMENT', :amt, :method, 0, 'hotspot_portal', :desc, :meta)");
                $stmtTrxHs->execute([
                    'tid' => $tenantId,
                    'ref' => $transRef,
                    'amt' => $amount,
                    'method' => $gateway,
                    'desc' => strtoupper($gateway) . " Hotspot Package Purchase (Order: {$orderRef})",
                    'meta' => json_encode($mergedMeta),
                ]);
                $hsFulfill = HotspotService::fulfillPortalOrder($db, $tenantId, $orderRef, $gateway, $transRef, $amount, false);
                $db->commit();

                if ($runMikrotikSync && !empty($hsFulfill['success']) && empty($hsFulfill['already_settled'])) {
                    try {
                        $hsDeviceId = (int)($intentMeta['network_device_id'] ?? 0);
                        $hsPkgId = (int)($intentMeta['access_profile_id'] ?? 0);
                        if ($hsDeviceId > 0 && !empty($hsFulfill['voucher_code'])) {
                            $rSt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
                            $rSt->execute(['did' => $hsDeviceId, 'tid' => $tenantId]);
                            $rRow = $rSt->fetch(PDO::FETCH_ASSOC);
                            $pSt = $db->prepare("SELECT * FROM access_profiles WHERE access_profile_id = :pid LIMIT 1");
                            $pSt->execute(['pid' => $hsPkgId]);
                            $pRow = $pSt->fetch(PDO::FETCH_ASSOC) ?: [];
                            if ($rRow) {
                                $hsApi = MikrotikSyncService::connect($rRow, 4);
                                if ($hsApi) {
                                    try {
                                        $profName = HotspotService::ensureHotspotProfileOnRouter($hsApi, $pRow);
                                        $vDays = (int)($pRow['validity_days'] ?? 1);
                                        $vHours = (int)($pRow['validity_hours'] ?? 0);
                                        $dMb = (($pRow['data_volume_type'] ?? 'unlimited') === 'gb' && !empty($pRow['data_volume_gb']))
                                            ? (int)$pRow['data_volume_gb'] * 1024
                                            : 0;
                                        HotspotService::upsertHotspotUserOnRouter(
                                            $hsApi,
                                            (string)$hsFulfill['voucher_code'],
                                            (string)$hsFulfill['voucher_code'],
                                            $profName,
                                            HotspotService::formatLimitUptime($vDays, $vHours),
                                            HotspotService::formatLimitBytes($dMb),
                                            false,
                                            "MUGDHO-HS Portal | {$orderRef}"
                                        );
                                    } finally {
                                        $hsApi->disconnect();
                                    }
                                }
                            }
                        }
                    } catch (\Throwable $hsSyncErr) {
                        error_log('Hotspot portal router push notice: ' . $hsSyncErr->getMessage());
                    }
                }

                return [
                    'success' => true,
                    'message' => 'Hotspot package activated',
                    'trxID' => $transRef,
                    'amount' => $amount,
                    'flow' => 'hotspot_purchase',
                    'voucher_code' => $hsFulfill['voucher_code'] ?? null,
                ];
            }

            $initiatorUid = $topupUserId ?: 0;
            $initiatorRole = $intentMeta['role'] ?? ($topupUserId ? 'reseller' : 'pgw');
            $desc = $isBalanceTopup
                ? strtoupper($gateway) . " Online Balance Topup (Ref: {$transRef})"
                : ($isCustomerWalletTopup
                    ? strtoupper($gateway) . " Customer Prepaid Wallet Topup (Ref: {$transRef})"
                    : strtoupper($gateway) . " Online Payment (Ref: {$transRef})");

            $stmtTrx = $db->prepare("INSERT INTO transactions 
                (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, description, metadata)
                VALUES (:tid, :cid, :ref, 'GATEWAY_PAYMENT', :amt, :method, :uid, :role, :desc, :meta)");
            $stmtTrx->execute([
                'tid' => $tenantId,
                'cid' => $customerId ?: null,
                'ref' => $transRef,
                'amt' => $amount,
                'method' => $gateway,
                'uid' => $initiatorUid,
                'role' => $initiatorRole,
                'desc' => $desc,
                'meta' => json_encode($mergedMeta),
            ]);
            $transactionId = $db->lastInsertId();

            // 2b. If Balance Topup: Credit Wallet & Reseller Ledger atomically
            if ($isBalanceTopup && $topupUserId) {
                require_once __DIR__ . '/WalletLedgerService.php';
                try {
                    WalletLedgerService::topup(
                        $topupUserId,
                        $topupUserId,
                        $amount,
                        "Online balance topup via {$gateway} (Ref: {$transRef})",
                        $tenantId
                    );
                } catch (\Throwable $wle) {
                    $w = WalletLedgerService::ensureWallet($topupUserId, $tenantId);
                    $newBal = (float)($w['balance'] ?? 0) + $amount;
                    $db->prepare("UPDATE wallets SET balance = :bal, updated_at = NOW() WHERE user_id = :uid")
                       ->execute(['bal' => $newBal, 'uid' => $topupUserId]);
                    $db->prepare("INSERT INTO reseller_ledger (tenant_id, user_id, credit, debit, reference_type, reference_id, notes, created_by)
                        VALUES (:tid, :uid, :amt, 0, 'ONLINE_TOPUP', :ref, :desc, :uid)")
                       ->execute([
                           'tid' => $tenantId,
                           'uid' => $topupUserId,
                           'amt' => $amount,
                           'ref' => $transRef,
                           'desc' => "Online balance topup via {$gateway} (Ref: {$transRef})",
                       ]);
                }
            }

            $mikrotikResult = null;
            $customerWalletTopupResult = null;

            // 2c. If Customer Prepaid Wallet Topup: Credit advance wallet (and auto-renew if currently expired)
            if ($isCustomerWalletTopup && $customerId) {
                require_once __DIR__ . '/CustomerWalletService.php';
                $customerWalletTopupResult = CustomerWalletService::topupCustomerWallet(
                    $db,
                    $tenantId,
                    (int)$customerId,
                    $amount,
                    'online_topup',
                    0,
                    $transRef,
                    strtoupper($gateway) . " Advance Wallet Top-Up (Ref: {$transRef})",
                    false
                );
            } elseif ($customerId) {
            // 3. If Customer Direct Bill/Renew Payment: Settle invoices, extend service, mark active & unblock on MikroTik
                // Find settling invoices to check for credit due reimbursement
                $invQuery = $invoiceId
                    ? "SELECT * FROM invoices WHERE invoice_id = :inv AND tenant_id = :tid"
                    : "SELECT * FROM invoices WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue')";
                $invParams = $invoiceId ? ['inv' => $invoiceId, 'tid' => $tenantId] : ['cid' => $customerId, 'tid' => $tenantId];
                $stmtFindInvs = $db->prepare($invQuery);
                $stmtFindInvs->execute($invParams);
                $settlingInvoices = $stmtFindInvs->fetchAll(PDO::FETCH_ASSOC) ?: [];

                $isCreditDueSettlement = false;
                $resellerCreditSettledAmount = 0.0;
                $skipSplitInvoiceIds = [];
                require_once __DIR__ . '/WalletLedgerService.php';
                require_once __DIR__ . '/HierarchySecurityService.php';

                foreach ($settlingInvoices as $sInv) {
                    $renewMode = strtoupper((string)($sInv['renew_mode'] ?? ''));
                    $isCred = in_array($renewMode, ['CREDIT_DUE', 'RESELLER_CREDIT_DUE'], true)
                        || str_contains($sInv['notes'] ?? '', 'Credit Due');
                    if ($isCred) {
                        $isCreditDueSettlement = true;
                        $chargedUid = !empty($sInv['charged_user_id']) ? (int)$sInv['charged_user_id'] : 0;
                        $chargedUser = $chargedUid > 0 ? HierarchySecurityService::getUser($chargedUid) : null;
                        $isResellerCred = ($renewMode === 'RESELLER_CREDIT_DUE')
                            || ($chargedUser && HierarchySecurityService::getHierarchyLevel($chargedUser['role'] ?? '') > 0);

                        // Only reimburse resellers who already fronted wallet cost & split margins on activation.
                        // Level 0 CREDIT_DUE invoices have no prepaid deduction and will be credited ONCE by PaymentSplitService.
                        if ($isResellerCred && $chargedUid > 0) {
                            $reimburseAmount = (float)($sInv['balance_due'] > 0 ? $sInv['balance_due'] : ($sInv['total_amount'] ?? $amount));
                            $reimburseAmount = min($amount, $reimburseAmount);
                            if ($reimburseAmount > 0) {
                                try {
                                    WalletLedgerService::topup(
                                        $chargedUid,
                                        $chargedUid,
                                        $reimburseAmount,
                                        "Credit due customer #{$customerId} invoice #{$sInv['invoice_number']} settled online via {$gateway} (Ref: {$transRef})",
                                        $tenantId
                                    );
                                    $resellerCreditSettledAmount += $reimburseAmount;
                                    $skipSplitInvoiceIds[(int)$sInv['invoice_id']] = true;
                                } catch (\Throwable $rErr) {
                                    error_log("Failed to reimburse reseller #{$chargedUid}: " . $rErr->getMessage());
                                }
                            }
                        }
                    }
                }

                if ($resellerCreditSettledAmount > 0) {
                    require_once __DIR__ . '/CustomerWalletService.php';
                    CustomerWalletService::settleNegativeCreditBalanceOnPayment(
                        $db,
                        $tenantId,
                        (int)$customerId,
                        $resellerCreditSettledAmount,
                        $transRef,
                        strtoupper($gateway) . " Credit Due Settlement (Ref: {$transRef})"
                    );
                }

                // Validate paid amount against settling invoice(s) or active package price to prevent partial-amount full renewal
                $expectedDue = 0.0;
                foreach ($settlingInvoices as $sInv) {
                    $invBal = (float)($sInv['balance_due'] > 0 ? $sInv['balance_due'] : ($sInv['total_amount'] ?? 0));
                    $expectedDue += $invBal;
                }
                if ($expectedDue <= 0.0) {
                    $stmtPkgPrice = $db->prepare("SELECT ap.price FROM customer_services cs LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id WHERE cs.customer_id = :cid AND cs.tenant_id = :tid ORDER BY cs.customer_service_id DESC LIMIT 1");
                    $stmtPkgPrice->execute(['cid' => $customerId, 'tid' => $tenantId]);
                    $expectedDue = (float)($stmtPkgPrice->fetchColumn() ?: 0.0);
                }

                if ($expectedDue > 0 && ($amount + 0.01) < $expectedDue) {
                    // Underpayment: safely credit customer prepaid wallet instead of clearing invoices or extending 30 days
                    require_once __DIR__ . '/CustomerWalletService.php';
                    $customerWalletTopupResult = CustomerWalletService::topupCustomerWallet(
                        $db,
                        $tenantId,
                        (int)$customerId,
                        $amount,
                        'online_topup',
                        0,
                        $transRef,
                        strtoupper($gateway) . " Partial Payment Credited to Wallet (Ref: {$transRef})",
                        false
                    );
                    $isCustomerWalletTopup = true;
                } else {
                // Clear pending/overdue invoices
                if ($invoiceId) {
                    $stmtInv = $db->prepare("UPDATE invoices 
                        SET paid_amount = total_amount, balance_due = 0, status = 'paid', updated_at = NOW() 
                        WHERE invoice_id = :inv AND tenant_id = :tid");
                    $stmtInv->execute(['inv' => $invoiceId, 'tid' => $tenantId]);
                } else {
                    $stmtInv = $db->prepare("UPDATE invoices 
                        SET paid_amount = total_amount, balance_due = 0, status = 'paid', updated_at = NOW() 
                        WHERE customer_id = :cid AND tenant_id = :tid AND status IN ('pending', 'partially_paid', 'overdue')");
                    $stmtInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
                }

                // Resolve extension days from intent metadata
                $flowMonths = max(1, (int)($intentMeta['months'] ?? 1));
                $flowValidityDays = max(1, (int)($intentMeta['validity_days'] ?? 30));
                $extensionDays = $flowValidityDays * $flowMonths;

                // Check existing service
                $stmtCheckCs = $db->prepare("SELECT customer_service_id, access_profile_id, expires_at FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
                $stmtCheckCs->execute(['cid' => $customerId]);
                $existingCs = $stmtCheckCs->fetch(PDO::FETCH_ASSOC);
                $prevExpBeforePayment = !empty($existingCs['expires_at']) ? $existingCs['expires_at'] : null;

                if ($existingCs) {
                    $isServiceValid = (!empty($existingCs['expires_at']) && strtotime($existingCs['expires_at']) > time());
                    // If paying an active credit-due service that has valid future expiration, do not double-extend days
                    if (!$isCreditDueSettlement || !$isServiceValid) {
                        $stmtCs = $db->prepare("UPDATE customer_services 
                            SET expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL :days DAY),
                                status = 'active',
                                updated_at = NOW()
                            WHERE customer_id = :cid");
                        $stmtCs->execute(['days' => $extensionDays, 'cid' => $customerId]);
                    } else {
                        $db->prepare("UPDATE customer_services SET status = 'active', updated_at = NOW() WHERE customer_id = :cid")
                           ->execute(['cid' => $customerId]);
                    }
                } else {
                    $stmtDefPlan = $db->prepare("SELECT access_profile_id FROM access_profiles WHERE tenant_id = :tid ORDER BY price ASC LIMIT 1");
                    $stmtDefPlan->execute(['tid' => $tenantId]);
                    $defPlanId = $stmtDefPlan->fetchColumn() ?: 1;

                    $stmtInsCs = $db->prepare("INSERT INTO customer_services 
                        (tenant_id, customer_id, access_profile_id, network_device_id, protocol, billing_cycle, status, starts_at, expires_at)
                        VALUES (:tid, :cid, :pid, 1, 'pppoe', 'monthly', 'active', NOW(), DATE_ADD(NOW(), INTERVAL :days DAY))");
                    $stmtInsCs->execute([
                        'tid' => $tenantId,
                        'cid' => $customerId,
                        'pid' => $defPlanId,
                        'days' => $extensionDays,
                    ]);
                }

                // Read actual new expiry timestamp after service update
                $stmtAfterCs = $db->prepare("SELECT expires_at FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
                $stmtAfterCs->execute(['cid' => $customerId]);
                $newExpAfterPayment = $stmtAfterCs->fetchColumn() ?: null;

                // Update customer table
                $stmtCust = $db->prepare("UPDATE customers 
                    SET status = 'active', billing_status = 'Paid', updated_at = NOW() 
                    WHERE customer_id = :cid");
                $stmtCust->execute(['cid' => $customerId]);

                // Instant MikroTik unblock & profile restoration
                if ($runMikrotikSync) {
                    try {
                        $mikrotikResult = MikrotikSyncService::renewCustomer($db, $customerId);
                    } catch (\Throwable $mke) {
                        $mikrotikResult = ['success' => false, 'message' => $mke->getMessage()];
                    }
                }

                // 4. Double-Entry Multi-Tier Margin Split Disbursement
                $splitResult = null;
                $splitTargetInvId = $invoiceId;

                // If an invoice wasn't explicitly given, check for recently settled pending invoice
                if (!$splitTargetInvId) {
                    $sInv = $db->prepare("SELECT invoice_id FROM invoices 
                        WHERE customer_id = :cid AND tenant_id = :tid AND status = 'paid' 
                          AND updated_at >= DATE_SUB(NOW(), INTERVAL 2 MINUTE) 
                        ORDER BY invoice_id DESC LIMIT 1");
                    $sInv->execute(['cid' => $customerId, 'tid' => $tenantId]);
                    $splitTargetInvId = $sInv->fetchColumn() ?: null;
                }

                // If still no invoice or if the selected invoice was already split in wallet_ledger, create a new paid invoice
                $needsNewInvoice = false;
                if (!$splitTargetInvId) {
                    $needsNewInvoice = true;
                } else {
                    $stmtCheckSplit = $db->prepare("SELECT 1 FROM wallet_ledger WHERE invoice_id = :inv LIMIT 1");
                    $stmtCheckSplit->execute(['inv' => $splitTargetInvId]);
                    if ($stmtCheckSplit->fetchColumn()) {
                        $needsNewInvoice = true;
                    }
                }

                if ($needsNewInvoice) {
                    $stmtCs = $db->prepare("SELECT cs.customer_service_id, cs.access_profile_id 
                        FROM customer_services cs 
                        WHERE cs.customer_id = :cid AND cs.tenant_id = :tid 
                        ORDER BY cs.customer_service_id DESC LIMIT 1");
                    $stmtCs->execute(['cid' => $customerId, 'tid' => $tenantId]);
                    $csRow = $stmtCs->fetch(PDO::FETCH_ASSOC);

                    require_once __DIR__ . '/TenantSequenceService.php';
                    $invNum = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'invoice', 4);
                    $stmtNewInv = $db->prepare("INSERT INTO invoices 
                        (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date, subtotal, total_amount, paid_amount, balance_due, status, payment_method, paid_at, notes, previous_expire_date, new_expire_date, created_at, updated_at)
                        VALUES 
                        (:tid, :cid, :csid, :invnum, :invno, CURDATE(), CURDATE(), :subtotal, :total, :paid, 0.00, 'paid', :pm, NOW(), :notes, :prev_exp, :new_exp, NOW(), NOW())");
                    $stmtNewInv->execute([
                        'tid' => $tenantId,
                        'cid' => $customerId,
                        'csid' => $csRow['customer_service_id'] ?? null,
                        'invnum' => $invNum,
                        'invno' => $invNum,
                        'subtotal' => $amount,
                        'total' => $amount,
                        'paid' => $amount,
                        'pm' => $gateway,
                        'notes' => "Online payment via {$gateway} (Txn: {$transRef})",
                        'prev_exp' => $prevExpBeforePayment,
                        'new_exp' => $newExpAfterPayment,
                    ]);
                    $splitTargetInvId = (int)$db->lastInsertId();
                } elseif ($splitTargetInvId && $newExpAfterPayment) {
                    $db->prepare("UPDATE invoices 
                        SET previous_expire_date = COALESCE(previous_expire_date, :prev_exp),
                            new_expire_date = COALESCE(new_expire_date, :new_exp),
                            paid_at = COALESCE(paid_at, NOW())
                        WHERE invoice_id = :iid")
                       ->execute([
                           'prev_exp' => $prevExpBeforePayment,
                           'new_exp' => $newExpAfterPayment,
                           'iid' => $splitTargetInvId,
                       ]);
                }

                if ($intent && empty($intent['invoice_id']) && !empty($splitTargetInvId) && (int)$splitTargetInvId > 0) {
                    $db->prepare("UPDATE payment_intents SET invoice_id = :iid WHERE id = :id AND invoice_id IS NULL")
                       ->execute(['iid' => (int)$splitTargetInvId, 'id' => $intent['id']]);
                }

                if ($splitTargetInvId && empty($skipSplitInvoiceIds[(int)$splitTargetInvId])) {
                    require_once __DIR__ . '/../services/PaymentSplitService.php';
                    $splitEngine = new PaymentSplitService($db);
                    $splitResult = $splitEngine->processCustomerPayment($splitTargetInvId, $amount, $gateway, [
                        'trx_id' => $transRef,
                        'gateway' => $gateway,
                        'payment_id' => $gatewayPaymentId,
                    ]);
                }
                }
            }

            $db->commit();

            if ($isCustomerWalletTopup && !empty($customerWalletTopupResult['auto_renew']['renewed']) && $runMikrotikSync) {
                try {
                    $mikrotikResult = MikrotikSyncService::renewCustomer($db, (int)$customerId);
                } catch (\Throwable $mke) {
                    $mikrotikResult = ['success' => false, 'message' => $mke->getMessage()];
                }
            }

            // 5. Record Global Gateway Ledger entry if processed via SaaS Platform Gateway
            if (!empty($intentMeta['used_global_gateway']) && $flow !== 'saas_admin_test' && $tenantId > 0) {
                try {
                    self::recordGlobalGatewayLedger(
                        $db,
                        $tenantId,
                        $intent ? (int)$intent['id'] : null,
                        $transactionId ? (int)$transactionId : null,
                        $customerId,
                        $invoiceId,
                        $gateway,
                        $transRef,
                        $amount
                    );
                } catch (\Throwable $ggEx) {
                    error_log("Global gateway ledger recording failed: " . $ggEx->getMessage());
                }
            }

            try {
                require_once __DIR__ . '/WhatsappService.php';
                WhatsappService::notifyCustomerPaymentReceipt($db, (int)$tenantId, (int)$customerId, (float)$amount);
            } catch (\Throwable $waEx) {}

            try {
                require_once __DIR__ . '/SaaSPackageAutoUpgradeService.php';
                SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade($db, (int)$tenantId, null, 'gateway_payment_renew');
            } catch (\Throwable $upgEx) {}

            return [
                'success' => true,
                'message' => 'Payment settled and verified successfully',
                'trxID' => $transRef,
                'amount' => $amount,
                'transaction_id' => $transactionId,
                'mikrotik' => $mikrotikResult,
                'payment_split' => $splitResult,
            ];
        } catch (\Throwable $e) {
            $db->rollBack();
            error_log("Payment settlement failed: " . $e->getMessage());
            return [
                'success' => false,
                'message' => 'Payment settlement failed. Please try again later.',
            ];
        } finally {
            if ($trxLockKey !== '') {
                try {
                    $db->prepare("SELECT RELEASE_LOCK(:lk)")->execute(['lk' => $trxLockKey]);
                } catch (\Throwable $ignore) {}
            }
        }
    }

    /**
     * Atomically record collected funds in global_gateway_ledger with transparent fee & net ISP payout math
     */
    public static function recordGlobalGatewayLedger(
        PDO $db,
        int $tenantId,
        ?int $intentId,
        ?int $transactionId,
        ?int $customerId,
        ?int $invoiceId,
        string $gateway,
        string $trxId,
        float $grossAmount
    ): void {
        if ($grossAmount <= 0 || $tenantId <= 0) {
            return;
        }
        require_once __DIR__ . '/SaaSSchemaHelper.php';
        SaaSSchemaHelper::ensureTables($db);

        $gw = strtolower(trim($gateway));
        if ($gw === 'sslcommerz') {
            $gw = 'ssl';
        }

        // Load global fee settings from tenant_id = 0
        $stmtSet = $db->query("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key IN ('global_gw_charge_bkash','global_gw_charge_ssl','global_gw_charge_surjopay','global_platform_fee_pct')");
        $settings = $stmtSet->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $gwChargeKey = "global_gw_charge_{$gw}";
        $gwFeePct = isset($settings[$gwChargeKey]) ? max(0.0, (float)$settings[$gwChargeKey]) : ($gw === 'bkash' ? 1.50 : ($gw === 'ssl' ? 2.50 : 2.00));

        // Tenant override for platform fee, else platform default
        $stmtT = $db->prepare("SELECT global_gateway_fee_pct FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtT->execute(['tid' => $tenantId]);
        $tOverride = $stmtT->fetchColumn();
        $platformFeePct = ($tOverride !== false && $tOverride !== null && $tOverride !== '')
            ? max(0.0, (float)$tOverride)
            : (isset($settings['global_platform_fee_pct']) ? max(0.0, (float)$settings['global_platform_fee_pct']) : 0.00);

        $gwFeeAmt = round($grossAmount * $gwFeePct / 100, 2);
        $platformFeeAmt = round($grossAmount * $platformFeePct / 100, 2);
        $netIspAmt = round(max(0.0, $grossAmount - $gwFeeAmt - $platformFeeAmt), 2);

        $stmtIns = $db->prepare("INSERT IGNORE INTO global_gateway_ledger
            (tenant_id, payment_intent_id, transaction_id, customer_id, invoice_id, gateway, gateway_trx_id, gross_amount, gateway_fee_pct, gateway_fee_amount, platform_fee_pct, platform_fee_amount, net_isp_amount, settlement_status, billing_month, notes)
            VALUES
            (:tid, :pi, :tx, :cid, :inv, :gw, :trx, :gross, :gw_pct, :gw_amt, :pf_pct, :pf_amt, :net, 'pending', :month, :notes)");
        $stmtIns->execute([
            'tid' => $tenantId,
            'pi' => $intentId ?: null,
            'tx' => $transactionId ?: null,
            'cid' => $customerId ?: null,
            'inv' => $invoiceId ?: null,
            'gw' => $gw,
            'trx' => $trxId,
            'gross' => $grossAmount,
            'gw_pct' => $gwFeePct,
            'gw_amt' => $gwFeeAmt,
            'pf_pct' => $platformFeePct,
            'pf_amt' => $platformFeeAmt,
            'net' => $netIspAmt,
            'month' => date('Y-m'),
            'notes' => "Collected via SaaS Global Gateway ({$gw})",
        ]);
    }
}

