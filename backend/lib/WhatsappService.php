<?php
/**
 * Mugdho ISP SaaS - Hybrid WhatsApp Platform Service
 *
 * Dual-Channel Architecture:
 *   1. Master NOC Channel (SaaS Admin Only): Sends device down / recovery alerts
 *      strictly to SaaS-mapped ISP support groups with anti-flap debounce.
 *   2. Tenant Customer Channel (ISP Admin Isolated): Delivers subscriber billing,
 *      payment receipt, expiry cutoff, and manual notifications via each ISP's own
 *      paired WhatsApp QR session or Official Cloud Messaging credentials.
 */

require_once __DIR__ . '/../config/database.php';

class WhatsappService {
    private static bool $tablesEnsured = false;

    public const DEFAULT_TPL_BILLING = "Hello {{name}}, your internet bill of {{amount}} BDT (ID: {{customer_id}}) is due soon ({{expiry_date}}). Pay easily: {{payment_link}}";
    public const DEFAULT_TPL_RECEIPT = "Thank you {{name}}! Your payment of {{amount}} BDT for {{package}} has been received. Your connection is active. - {{isp_name}}";
    public const DEFAULT_TPL_EXPIRY = "Dear {{name}}, your internet connection ({{customer_id}}) has expired and is temporarily paused. Pay {{amount}} BDT to reconnect instantly: {{payment_link}}";

    private static function getCipherKey(): string {
        $raw = trim((string)(getenv('JWT_SECRET') ?: ($_ENV['JWT_SECRET'] ?? '')));
        if ($raw === '') {
            throw new RuntimeException('JWT_SECRET must be configured for WhatsApp encryption.');
        }
        return hash('sha256', $raw . '|mugdho-whatsapp-v1', true);
    }

    public static function encryptSecret(string $plain): string {
        $plain = trim($plain);
        if ($plain === '') return '';
        if (str_starts_with($plain, 'enc:v2:') || str_starts_with($plain, 'enc:')) {
            return $plain;
        }
        if (!function_exists('openssl_encrypt')) {
            throw new RuntimeException('OpenSSL extension is required for WhatsApp secret encryption.');
        }
        $ivLen = openssl_cipher_iv_length('aes-256-gcm') ?: 12;
        $iv = random_bytes($ivLen);
        $tag = '';
        $cipher = openssl_encrypt($plain, 'aes-256-gcm', self::getCipherKey(), OPENSSL_RAW_DATA, $iv, $tag, '', 16);
        if ($cipher === false) {
            throw new RuntimeException('Failed to encrypt WhatsApp secret.');
        }
        return 'enc:v2:' . base64_encode($iv . $tag . $cipher);
    }

    public static function decryptSecret(?string $stored): string {
        $val = (string)($stored ?? '');
        if ($val === '' || !function_exists('openssl_decrypt')) {
            return $val;
        }
        if (str_starts_with($val, 'enc:v2:')) {
            $raw = base64_decode(substr($val, 7), true);
            $ivLen = openssl_cipher_iv_length('aes-256-gcm') ?: 12;
            if ($raw === false || strlen($raw) <= ($ivLen + 16)) {
                return '';
            }
            $iv = substr($raw, 0, $ivLen);
            $tag = substr($raw, $ivLen, 16);
            $cipher = substr($raw, $ivLen + 16);
            $plain = openssl_decrypt($cipher, 'aes-256-gcm', self::getCipherKey(), OPENSSL_RAW_DATA, $iv, $tag);
            return $plain === false ? '' : $plain;
        }
        if (!str_starts_with($val, 'enc:')) {
            return $val;
        }
        $raw = base64_decode(substr($val, 4), true);
        if ($raw === false || strlen($raw) <= 16) {
            return '';
        }
        $iv = substr($raw, 0, 16);
        $cipher = substr($raw, 16);
        $plain = openssl_decrypt($cipher, 'aes-256-cbc', self::getCipherKey(), OPENSSL_RAW_DATA, $iv);
        return $plain === false ? '' : $plain;
    }

    public static function maskSecretHint(?string $stored): string {
        $plain = self::decryptSecret($stored);
        if ($plain === '') return '';
        if (strlen($plain) <= 4) return '••••';
        return '••••••••' . substr($plain, -4);
    }

    public static function formatPhone(?string $phone): string {
        $digits = preg_replace('/\D+/', '', (string)$phone);
        if ($digits === '') return '';
        if (str_starts_with($digits, '880') && strlen($digits) >= 13) {
            return $digits;
        }
        if (str_starts_with($digits, '01') && strlen($digits) === 11) {
            return '88' . $digits;
        }
        if (str_starts_with($digits, '1') && strlen($digits) === 10) {
            return '880' . $digits;
        }
        return $digits;
    }

    public static function toChatJid(string $recipient): string {
        $r = trim($recipient);
        if (str_contains($r, '@g.us') || str_contains($r, '@s.whatsapp.net') || str_contains($r, '@c.us')) {
            return $r;
        }
        $digits = self::formatPhone($r);
        return $digits !== '' ? ($digits . '@s.whatsapp.net') : '';
    }

    public static function validateGatewayUrl(string $url): ?string {
        $url = trim(rtrim($url, '/'));
        if ($url === '') return '';
        $parts = parse_url($url);
        if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
            return null;
        }
        $scheme = strtolower($parts['scheme']);
        if (!in_array($scheme, ['http', 'https'], true)) {
            return null;
        }
        if (!empty($parts['user']) || !empty($parts['pass'])) {
            return null;
        }
        $host = strtolower(trim((string)$parts['host'], '[]'));
        if ($host === '' || in_array($host, ['localhost', 'localhost.localdomain', 'metadata.google.internal', 'redis', 'db', 'victorialogs'], true)) {
            return null;
        }
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);
        if (empty($ips)) {
            return null;
        }
        foreach ($ips as $ip) {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
                return null;
            }
        }
        return $url;
    }

    public static function buildTenantSessionKey(int $tenantId): string {
        $sig = substr(hash_hmac('sha256', 'wa_tenant_sess|' . $tenantId, self::getCipherKey()), 0, 10);
        return 't' . $tenantId . '_' . $sig;
    }

    public static function sanitizeGatewayError(?string $raw): string {
        $msg = strtolower(trim((string)$raw));
        if ($msg === '') return 'Messaging service is currently unavailable.';
        if (str_contains($msg, 'timeout') || str_contains($msg, 'timed out') || str_contains($msg, 'could not connect')) {
            return 'Messaging service did not respond in time.';
        }
        if (str_contains($msg, 'unauthorized') || str_contains($msg, '401') || str_contains($msg, '403') || str_contains($msg, 'invalid token')) {
            return 'Messaging credentials could not be verified.';
        }
        if (str_contains($msg, 'qr') || str_contains($msg, 'scan') || str_contains($msg, 'not ready') || str_contains($msg, 'disconnected') || str_contains($msg, 'closed')) {
            return 'WhatsApp session is not connected. Please scan the QR code first.';
        }
        if (str_contains($msg, 'not registered') || str_contains($msg, 'no lid') || str_contains($msg, 'not found')) {
            return 'Recipient WhatsApp account could not be reached.';
        }
        return 'Unable to deliver message right now. Please try again shortly.';
    }

    public static function ensureTables(PDO $db): void {
        if (self::$tablesEnsured) {
            return;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS `saas_whatsapp_config` (
            `id` tinyint(3) unsigned NOT NULL DEFAULT 1,
            `is_enabled` tinyint(1) NOT NULL DEFAULT 0,
            `gateway_driver` enum('standard','extended') NOT NULL DEFAULT 'standard',
            `gateway_url_enc` text DEFAULT NULL,
            `gateway_api_key_enc` text DEFAULT NULL,
            `master_session_name` varchar(64) NOT NULL DEFAULT 'mugdho_master_noc',
            `master_status` enum('disconnected','pending_qr','connected') NOT NULL DEFAULT 'disconnected',
            `master_phone` varchar(32) DEFAULT NULL,
            `device_alerts_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `debounce_failures` tinyint(3) unsigned NOT NULL DEFAULT 2,
            `alert_cooldown_minutes` smallint(5) unsigned NOT NULL DEFAULT 15,
            `send_recovery_alert` tinyint(1) NOT NULL DEFAULT 1,
            `anti_ban_min_delay_sec` tinyint(3) unsigned NOT NULL DEFAULT 5,
            `anti_ban_max_delay_sec` tinyint(3) unsigned NOT NULL DEFAULT 12,
            `default_daily_limit` int(11) NOT NULL DEFAULT 250,
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("INSERT IGNORE INTO `saas_whatsapp_config` (`id`, `is_enabled`, `gateway_driver`, `master_session_name`) VALUES (1, 1, 'standard', 'mugdho_master_noc')");

        $db->exec("CREATE TABLE IF NOT EXISTS `saas_whatsapp_tenant_groups` (
            `tenant_id` bigint(20) unsigned NOT NULL,
            `group_id` varchar(160) NOT NULL DEFAULT '',
            `group_name` varchar(191) NOT NULL DEFAULT '',
            `alerts_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `notify_router_down` tinyint(1) NOT NULL DEFAULT 1,
            `notify_olt_down` tinyint(1) NOT NULL DEFAULT 1,
            `notify_recovery` tinyint(1) NOT NULL DEFAULT 1,
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `device_alert_states` (
            `network_device_id` bigint(20) unsigned NOT NULL,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `consecutive_failures` int(11) NOT NULL DEFAULT 0,
            `alert_state` enum('up','down_alerted') NOT NULL DEFAULT 'up',
            `last_down_alert_at` datetime DEFAULT NULL,
            `last_recovery_alert_at` datetime DEFAULT NULL,
            `last_checked_at` datetime DEFAULT NULL,
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`network_device_id`),
            KEY `idx_dev_alert_tenant` (`tenant_id`, `alert_state`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `tenant_whatsapp_configs` (
            `tenant_id` bigint(20) unsigned NOT NULL,
            `delivery_mode` enum('disabled','qr_own','cloud_api') NOT NULL DEFAULT 'disabled',
            `qr_session_key` varchar(80) NOT NULL DEFAULT '',
            `qr_status` enum('disconnected','pending_qr','connected') NOT NULL DEFAULT 'disconnected',
            `qr_phone` varchar(32) DEFAULT NULL,
            `cloud_phone_number_id` varchar(120) DEFAULT NULL,
            `cloud_business_account_id` varchar(120) DEFAULT NULL,
            `cloud_access_token_enc` text DEFAULT NULL,
            `auto_notify_billing_reminder` tinyint(1) NOT NULL DEFAULT 1,
            `auto_notify_payment_receipt` tinyint(1) NOT NULL DEFAULT 1,
            `auto_notify_expiry_cutoff` tinyint(1) NOT NULL DEFAULT 1,
            `daily_limit` int(11) NOT NULL DEFAULT 250,
            `sent_today` int(11) NOT NULL DEFAULT 0,
            `sent_today_date` date DEFAULT NULL,
            `tpl_billing_reminder` text DEFAULT NULL,
            `tpl_payment_receipt` text DEFAULT NULL,
            `tpl_expiry_cutoff` text DEFAULT NULL,
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `whatsapp_message_queue` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint(20) unsigned NOT NULL DEFAULT 0,
            `channel_scope` enum('master_noc','tenant_customer') NOT NULL DEFAULT 'tenant_customer',
            `recipient` varchar(160) NOT NULL,
            `recipient_name` varchar(160) DEFAULT NULL,
            `message_type` varchar(40) NOT NULL DEFAULT 'manual',
            `message_body` text NOT NULL,
            `status` enum('queued','processing','sent','failed','skipped') NOT NULL DEFAULT 'queued',
            `attempts` tinyint(3) unsigned NOT NULL DEFAULT 0,
            `error_reason` varchar(255) DEFAULT NULL,
            `scheduled_after` datetime NOT NULL DEFAULT current_timestamp(),
            `sent_at` datetime DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            PRIMARY KEY (`id`),
            KEY `idx_wa_queue_poll` (`status`, `channel_scope`, `scheduled_after`),
            KEY `idx_wa_queue_tenant` (`tenant_id`, `id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        self::$tablesEnsured = true;
    }

    private static function getInternalDaemonSecret(): string {
        $raw = trim((string)(getenv('JWT_SECRET') ?: ($_ENV['JWT_SECRET'] ?? '')));
        if ($raw === '') {
            throw new RuntimeException('JWT_SECRET must be configured for WhatsApp daemon authentication.');
        }
        return hash('sha256', $raw . '|mugdho-wa-daemon-v1');
    }

    public static function getSaasConfig(PDO $db, bool $includeSecrets = false): array {
        self::ensureTables($db);
        $row = $db->query("SELECT * FROM `saas_whatsapp_config` WHERE `id` = 1 LIMIT 1")->fetch(PDO::FETCH_ASSOC) ?: [];

        $storedUrl = self::decryptSecret($row['gateway_url_enc'] ?? '');
        $envUrl = trim((string)(getenv('WHATSAPP_GATEWAY_URL') ?: ''));
        $usingBuiltIn = ($storedUrl === '' && $envUrl === '');
        $builtInPort = (int)(getenv('WA_DAEMON_PORT') ?: 3100);
        $effectiveUrl = $usingBuiltIn ? ('http://127.0.0.1:' . $builtInPort) : ($storedUrl !== '' ? $storedUrl : $envUrl);

        $storedKey = self::decryptSecret($row['gateway_api_key_enc'] ?? '');
        $envKey = trim((string)(getenv('WHATSAPP_GATEWAY_KEY') ?: ''));
        $effectiveKey = $usingBuiltIn
            ? self::getInternalDaemonSecret()
            : ($storedKey !== '' ? $storedKey : $envKey);

        $out = [
            'isEnabled' => !empty($row['is_enabled']),
            'gatewayDriver' => $usingBuiltIn ? 'standard' : (($row['gateway_driver'] ?? 'standard') === 'extended' ? 'extended' : 'standard'),
            'usingBuiltInGateway' => $usingBuiltIn,
            'gatewayConfigured' => $effectiveUrl !== '',
            'gatewayUrl' => $usingBuiltIn ? '' : $effectiveUrl,
            'hasApiKey' => !$usingBuiltIn && $effectiveKey !== '',
            'apiKeyHint' => (!$usingBuiltIn && $effectiveKey !== '') ? self::maskSecretHint($effectiveKey) : '',
            'masterSessionName' => (string)($row['master_session_name'] ?? 'mugdho_master_noc'),
            'masterStatus' => (string)($row['master_status'] ?? 'disconnected'),
            'masterPhone' => $row['master_phone'] ?: null,
            'deviceAlertsEnabled' => !isset($row['device_alerts_enabled']) || !empty($row['device_alerts_enabled']),
            'debounceFailures' => max(1, min(10, (int)($row['debounce_failures'] ?? 2))),
            'alertCooldownMinutes' => max(1, min(1440, (int)($row['alert_cooldown_minutes'] ?? 15))),
            'sendRecoveryAlert' => !isset($row['send_recovery_alert']) || !empty($row['send_recovery_alert']),
            'antiBanMinDelaySec' => max(2, min(60, (int)($row['anti_ban_min_delay_sec'] ?? 5))),
            'antiBanMaxDelaySec' => max(4, min(120, (int)($row['anti_ban_max_delay_sec'] ?? 12))),
            'defaultDailyLimit' => max(20, min(5000, (int)($row['default_daily_limit'] ?? 250))),
        ];

        if ($includeSecrets) {
            $out['_rawUrl'] = $effectiveUrl;
            $out['_rawApiKey'] = $effectiveKey;
        }
        return $out;
    }

    public static function getTenantConfig(PDO $db, int $tenantId, bool $includeSecrets = false): array {
        self::ensureTables($db);
        $saas = self::getSaasConfig($db, false);

        $stmt = $db->prepare("SELECT * FROM `tenant_whatsapp_configs` WHERE `tenant_id` = :tid LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            $sessKey = self::buildTenantSessionKey($tenantId);
            $ins = $db->prepare("INSERT IGNORE INTO `tenant_whatsapp_configs` (`tenant_id`, `qr_session_key`, `daily_limit`, `tpl_billing_reminder`, `tpl_payment_receipt`, `tpl_expiry_cutoff`) VALUES (:tid, :skey, :dlim, :t1, :t2, :t3)");
            $ins->execute([
                'tid' => $tenantId,
                'skey' => $sessKey,
                'dlim' => $saas['defaultDailyLimit'],
                't1' => self::DEFAULT_TPL_BILLING,
                't2' => self::DEFAULT_TPL_RECEIPT,
                't3' => self::DEFAULT_TPL_EXPIRY,
            ]);
            $stmt->execute(['tid' => $tenantId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
        }

        $sessKey = (string)($row['qr_session_key'] ?: self::buildTenantSessionKey($tenantId));
        $today = date('Y-m-d');
        $sentToday = (($row['sent_today_date'] ?? '') === $today) ? (int)$row['sent_today'] : 0;
        $rawCloudToken = self::decryptSecret($row['cloud_access_token_enc'] ?? '');

        $out = [
            'deliveryMode' => (string)($row['delivery_mode'] ?? 'disabled'),
            'qrServiceReady' => (bool)$saas['gatewayConfigured'],
            'qrStatus' => (string)($row['qr_status'] ?? 'disconnected'),
            'qrPhone' => $row['qr_phone'] ?: null,
            'cloudPhoneNumberId' => (string)($row['cloud_phone_number_id'] ?? ''),
            'cloudBusinessAccountId' => (string)($row['cloud_business_account_id'] ?? ''),
            'hasCloudToken' => $rawCloudToken !== '',
            'cloudTokenHint' => $rawCloudToken !== '' ? self::maskSecretHint($rawCloudToken) : '',
            'autoNotifyBillingReminder' => !isset($row['auto_notify_billing_reminder']) || !empty($row['auto_notify_billing_reminder']),
            'autoNotifyPaymentReceipt' => !isset($row['auto_notify_payment_receipt']) || !empty($row['auto_notify_payment_receipt']),
            'autoNotifyExpiryCutoff' => !isset($row['auto_notify_expiry_cutoff']) || !empty($row['auto_notify_expiry_cutoff']),
            'dailyLimit' => max(10, (int)($row['daily_limit'] ?: $saas['defaultDailyLimit'])),
            'sentToday' => $sentToday,
            'tplBillingReminder' => (string)($row['tpl_billing_reminder'] ?: self::DEFAULT_TPL_BILLING),
            'tplPaymentReceipt' => (string)($row['tpl_payment_receipt'] ?: self::DEFAULT_TPL_RECEIPT),
            'tplExpiryCutoff' => (string)($row['tpl_expiry_cutoff'] ?: self::DEFAULT_TPL_EXPIRY),
        ];

        if ($includeSecrets) {
            $out['_qrSessionKey'] = $sessKey;
            $out['_rawCloudToken'] = $rawCloudToken;
        }
        return $out;
    }

    // -----------------------------------------------------------------
    // Low-Level Gateway HTTP Adapter (Never exposed to UI)
    // -----------------------------------------------------------------
    private static function gatewayRequest(array $saas, string $method, string $path, ?array $body = null, bool $binary = false): array {
        $baseUrl = rtrim((string)($saas['_rawUrl'] ?? ''), '/');
        if ($baseUrl === '') {
            return ['ok' => false, 'code' => 0, 'error' => 'Messaging gateway is not configured'];
        }
        $apiKey = (string)($saas['_rawApiKey'] ?? '');
        $url = $baseUrl . '/' . ltrim($path, '/');

        $ch = curl_init($url);
        $headers = ['Accept: ' . ($binary ? '*/*' : 'application/json')];
        if ($apiKey !== '') {
            $headers[] = 'X-Api-Key: ' . $apiKey;
            $headers[] = 'apikey: ' . $apiKey;
        }

        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
        curl_setopt($ch, CURLOPT_TIMEOUT, 12);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($method));

        if ($body !== null) {
            $json = json_encode($body);
            $headers[] = 'Content-Type: application/json';
            curl_setopt($ch, CURLOPT_POSTFIELDS, $json);
        }
        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);

        $resp = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $contentType = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if ($resp === false) {
            return ['ok' => false, 'code' => 0, 'error' => $curlErr ?: 'could not connect'];
        }

        if ($binary && str_contains(strtolower($contentType), 'image/')) {
            return [
                'ok' => $code >= 200 && $code < 300,
                'code' => $code,
                'binary' => $resp,
                'contentType' => $contentType,
            ];
        }

        $decoded = json_decode($resp, true);
        $ok = $code >= 200 && $code < 300;
        $errText = '';
        if (!$ok) {
            if (is_array($decoded)) {
                $errText = (string)($decoded['message'] ?? $decoded['error'] ?? $decoded['response']['message'][0] ?? '');
            }
            if ($errText === '') $errText = "HTTP {$code}";
        }
        return [
            'ok' => $ok,
            'code' => $code,
            'data' => is_array($decoded) ? $decoded : null,
            'raw' => $resp,
            'error' => $errText,
        ];
    }

    public static function ensureSessionStarted(PDO $db, string $sessionName): array {
        $saas = self::getSaasConfig($db, true);
        if (empty($saas['_rawUrl'])) {
            return ['ok' => false, 'status' => 'disconnected', 'message' => 'Messaging hub is not configured by the platform administrator yet.'];
        }
        $driver = $saas['gatewayDriver'];

        if ($driver === 'extended') {
            $info = self::gatewayRequest($saas, 'GET', '/instance/connectionState/' . rawurlencode($sessionName));
            if (!$info['ok']) {
                self::gatewayRequest($saas, 'POST', '/instance/create', [
                    'instanceName' => $sessionName,
                    'qrcode' => true,
                    'integration' => 'WHATSAPP-BAILEYS',
                ]);
            }
            $qrRes = self::gatewayRequest($saas, 'GET', '/instance/connect/' . rawurlencode($sessionName));
            $state = strtolower((string)($info['data']['instance']['state'] ?? $qrRes['data']['instance']['state'] ?? ''));
            if ($state === 'open' || $state === 'connected') {
                return ['ok' => true, 'status' => 'connected', 'qrDataUri' => null];
            }
            $base64 = $qrRes['data']['base64'] ?? $qrRes['data']['qrcode']['base64'] ?? null;
            if (is_string($base64) && $base64 !== '') {
                $uri = str_starts_with($base64, 'data:image') ? $base64 : ('data:image/png;base64,' . $base64);
                return ['ok' => true, 'status' => 'pending_qr', 'qrDataUri' => $uri];
            }
            return ['ok' => $qrRes['ok'], 'status' => 'pending_qr', 'qrDataUri' => null, 'message' => $qrRes['ok'] ? 'QR initialization in progress' : self::sanitizeGatewayError($qrRes['error'] ?? '')];
        }

        // Standard session driver
        $info = self::gatewayRequest($saas, 'GET', '/api/sessions/' . rawurlencode($sessionName));
        if (!$info['ok'] && ($info['code'] === 404 || $info['code'] === 422)) {
            $info = self::gatewayRequest($saas, 'POST', '/api/sessions', ['name' => $sessionName, 'start' => true]);
        }
        $st = strtoupper((string)($info['data']['status'] ?? ''));
        if ($st === 'STOPPED' || $st === 'FAILED') {
            self::gatewayRequest($saas, 'POST', '/api/sessions/' . rawurlencode($sessionName) . '/start');
            usleep(400000);
            $info = self::gatewayRequest($saas, 'GET', '/api/sessions/' . rawurlencode($sessionName));
            $st = strtoupper((string)($info['data']['status'] ?? ''));
        }
        if ($st === 'WORKING') {
            $phone = (string)($info['data']['me']['id'] ?? '');
            $phone = preg_replace('/[:@].*$/', '', $phone);
            return ['ok' => true, 'status' => 'connected', 'phone' => $phone ?: null, 'qrDataUri' => null];
        }

        // Try fetching QR code PNG or JSON base64
        $qrRes = self::gatewayRequest($saas, 'GET', '/api/' . rawurlencode($sessionName) . '/auth/qr?format=image', null, true);
        if (!empty($qrRes['binary'])) {
            $ct = $qrRes['contentType'] ?: 'image/png';
            return [
                'ok' => true,
                'status' => 'pending_qr',
                'qrDataUri' => 'data:' . $ct . ';base64,' . base64_encode($qrRes['binary']),
            ];
        }
        if (!empty($qrRes['data']['data'])) {
            $b64 = (string)$qrRes['data']['data'];
            $uri = str_starts_with($b64, 'data:image') ? $b64 : ('data:image/png;base64,' . $b64);
            return ['ok' => true, 'status' => 'pending_qr', 'qrDataUri' => $uri];
        }
        return [
            'ok' => false,
            'status' => ($st === 'SCAN_QR_CODE' || $st === 'STARTING') ? 'pending_qr' : 'disconnected',
            'qrDataUri' => null,
            'message' => self::sanitizeGatewayError($qrRes['error'] ?? $info['error'] ?? ''),
        ];
    }

    public static function getSessionLiveStatus(PDO $db, string $sessionName): array {
        $saas = self::getSaasConfig($db, true);
        if (empty($saas['_rawUrl'])) {
            return ['status' => 'disconnected', 'phone' => null];
        }
        $driver = $saas['gatewayDriver'];
        if ($driver === 'extended') {
            $info = self::gatewayRequest($saas, 'GET', '/instance/connectionState/' . rawurlencode($sessionName));
            $st = strtolower((string)($info['data']['instance']['state'] ?? ''));
            if ($st === 'open' || $st === 'connected') {
                return ['status' => 'connected', 'phone' => null];
            }
            if ($st === 'connecting') {
                return ['status' => 'pending_qr', 'phone' => null];
            }
            return ['status' => 'disconnected', 'phone' => null];
        }

        $info = self::gatewayRequest($saas, 'GET', '/api/sessions/' . rawurlencode($sessionName));
        $st = strtoupper((string)($info['data']['status'] ?? ''));
        if ($st === 'WORKING') {
            $phone = preg_replace('/[:@].*$/', '', (string)($info['data']['me']['id'] ?? ''));
            return ['status' => 'connected', 'phone' => $phone ?: null];
        }
        if ($st === 'SCAN_QR_CODE' || $st === 'STARTING') {
            return ['status' => 'pending_qr', 'phone' => null];
        }
        return ['status' => 'disconnected', 'phone' => null];
    }

    public static function disconnectSession(PDO $db, string $sessionName): void {
        $saas = self::getSaasConfig($db, true);
        if (empty($saas['_rawUrl'])) return;
        if ($saas['gatewayDriver'] === 'extended') {
            self::gatewayRequest($saas, 'DELETE', '/instance/logout/' . rawurlencode($sessionName));
            return;
        }
        self::gatewayRequest($saas, 'POST', '/api/sessions/' . rawurlencode($sessionName) . '/logout');
    }

    public static function fetchMasterGroups(PDO $db): array {
        $saas = self::getSaasConfig($db, true);
        if (empty($saas['_rawUrl'])) {
            return [];
        }
        $sess = $saas['masterSessionName'];
        if ($saas['gatewayDriver'] === 'extended') {
            $res = self::gatewayRequest($saas, 'GET', '/group/fetchAllGroups/' . rawurlencode($sess) . '?getParticipants=false');
            $rows = (!empty($res['data']) && is_array($res['data'])) ? $res['data'] : [];
            $groups = [];
            foreach ($rows as $g) {
                $id = (string)($g['id'] ?? '');
                $name = trim((string)($g['subject'] ?? $g['name'] ?? ''));
                if ($id !== '' && str_contains($id, '@g.us')) {
                    $groups[] = ['groupId' => $id, 'groupName' => $name ?: $id];
                }
            }
            return $groups;
        }

        $res = self::gatewayRequest($saas, 'GET', '/api/' . rawurlencode($sess) . '/groups');
        $rows = (!empty($res['data']) && is_array($res['data'])) ? $res['data'] : [];
        $groups = [];
        foreach ($rows as $g) {
            $id = (string)($g['id']['_serialized'] ?? $g['id'] ?? '');
            $name = trim((string)($g['subject'] ?? $g['name'] ?? ''));
            if ($id !== '' && str_contains($id, '@g.us')) {
                $groups[] = ['groupId' => $id, 'groupName' => $name ?: $id];
            }
        }
        return $groups;
    }

    private static function sendViaQrGateway(array $saas, string $sessionName, string $recipient, string $message): array {
        $jid = self::toChatJid($recipient);
        if ($jid === '') {
            return ['success' => false, 'error' => 'Invalid recipient number or group.'];
        }
        if ($saas['gatewayDriver'] === 'extended') {
            $res = self::gatewayRequest($saas, 'POST', '/message/sendText/' . rawurlencode($sessionName), [
                'number' => str_ends_with($jid, '@g.us') ? $jid : preg_replace('/@.*$/', '', $jid),
                'text' => $message,
            ]);
            if ($res['ok']) return ['success' => true];
            return ['success' => false, 'error' => self::sanitizeGatewayError($res['error'] ?? '')];
        }

        $res = self::gatewayRequest($saas, 'POST', '/api/sendText', [
            'session' => $sessionName,
            'chatId' => str_ends_with($jid, '@g.us') ? $jid : (preg_replace('/@.*$/', '', $jid) . '@c.us'),
            'text' => $message,
        ]);
        if ($res['ok']) return ['success' => true];
        return ['success' => false, 'error' => self::sanitizeGatewayError($res['error'] ?? '')];
    }

    private static function sendViaCloudApi(string $phoneNumberId, string $accessToken, string $recipientPhone, string $message): array {
        $to = self::formatPhone($recipientPhone);
        if ($to === '' || $phoneNumberId === '' || $accessToken === '') {
            return ['success' => false, 'error' => 'Official cloud messaging configuration is incomplete.'];
        }

        $url = 'https://graph.facebook.com/v20.0/' . rawurlencode(trim($phoneNumberId)) . '/messages';
        $payload = json_encode([
            'messaging_product' => 'whatsapp',
            'recipient_type' => 'individual',
            'to' => $to,
            'type' => 'text',
            'text' => ['preview_url' => false, 'body' => $message],
        ]);

        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
        curl_setopt($ch, CURLOPT_TIMEOUT, 12);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
        curl_setopt($ch, CURLOPT_HTTPHEADER, [
            'Content-Type: application/json',
            'Authorization: Bearer ' . trim($accessToken),
        ]);
        $resp = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        if ($resp === false) {
            return ['success' => false, 'error' => self::sanitizeGatewayError($err)];
        }
        $decoded = json_decode($resp, true);
        if ($code >= 200 && $code < 300 && !empty($decoded['messages'][0]['id'])) {
            return ['success' => true];
        }
        $apiErr = (string)($decoded['error']['message'] ?? "HTTP {$code}");
        error_log('WhatsappService::sendViaCloudApi error: ' . $apiErr);
        return ['success' => false, 'error' => self::sanitizeGatewayError($apiErr)];
    }

    // -----------------------------------------------------------------
    // High-Level Queueing & Automated Hooks
    // -----------------------------------------------------------------
    public static function renderTemplate(string $template, array $vars): string {
        return strtr($template, [
            '{{name}}' => (string)($vars['name'] ?? 'Customer'),
            '{{customer_id}}' => (string)($vars['customer_id'] ?? ''),
            '{{username}}' => (string)($vars['username'] ?? ''),
            '{{package}}' => (string)($vars['package'] ?? ''),
            '{{amount}}' => (string)($vars['amount'] ?? ''),
            '{{expiry_date}}' => (string)($vars['expiry_date'] ?? ''),
            '{{days_left}}' => (string)($vars['days_left'] ?? ''),
            '{{payment_link}}' => (string)($vars['payment_link'] ?? ''),
            '{{isp_name}}' => (string)($vars['isp_name'] ?? 'ISP'),
        ]);
    }

    public static function enqueueCustomerNotification(
        PDO $db,
        int $tenantId,
        string $phone,
        string $recipientName,
        string $message,
        string $messageType = 'manual',
        bool $sendImmediately = false
    ): array {
        self::ensureTables($db);
        $cleanPhone = self::formatPhone($phone);
        if ($cleanPhone === '' || strlen($cleanPhone) < 10 || trim($message) === '') {
            return ['success' => false, 'error' => 'Valid phone number and message are required.'];
        }

        $cfg = self::getTenantConfig($db, $tenantId, true);
        if ($cfg['deliveryMode'] === 'disabled') {
            return ['success' => false, 'skipped' => true, 'error' => 'WhatsApp notifications are currently turned off.'];
        }

        // Honor automatic trigger toggles
        if ($messageType === 'billing_reminder' && !$cfg['autoNotifyBillingReminder']) {
            return ['success' => false, 'skipped' => true];
        }
        if ($messageType === 'payment_receipt' && !$cfg['autoNotifyPaymentReceipt']) {
            return ['success' => false, 'skipped' => true];
        }
        if ($messageType === 'expiry_cutoff' && !$cfg['autoNotifyExpiryCutoff']) {
            return ['success' => false, 'skipped' => true];
        }

        if ($cfg['sentToday'] >= $cfg['dailyLimit']) {
            return ['success' => false, 'error' => 'Daily safe messaging limit reached for today.'];
        }

        $ins = $db->prepare("INSERT INTO `whatsapp_message_queue` (
                `tenant_id`, `channel_scope`, `recipient`, `recipient_name`, `message_type`, `message_body`, `status`, `scheduled_after`
            ) VALUES (
                :tid, 'tenant_customer', :rec, :rname, :mtype, :body, 'queued', NOW()
            )");
        $ins->execute([
            'tid' => $tenantId,
            'rec' => $cleanPhone,
            'rname' => substr(trim($recipientName), 0, 150) ?: null,
            'mtype' => substr($messageType, 0, 40),
            'body' => trim($message),
        ]);
        $qid = (int)$db->lastInsertId();

        if ($sendImmediately) {
            return self::dispatchQueueRowById($db, $qid);
        }
        return ['success' => true, 'queued' => true, 'id' => $qid];
    }

    public static function notifyCustomerPaymentReceipt(PDO $db, int $tenantId, int $customerId, float $amount): void {
        try {
            self::ensureTables($db);
            $cfg = self::getTenantConfig($db, $tenantId, false);
            if ($cfg['deliveryMode'] === 'disabled' || !$cfg['autoNotifyPaymentReceipt']) {
                return;
            }
            $st = $db->prepare("
                SELECT c.`full_name`, c.`customer_code`, c.`phone`, t.`tenant_name`,
                       (SELECT ap.`name` FROM `customer_services` cs LEFT JOIN `access_profiles` ap ON ap.`access_profile_id` = cs.`access_profile_id` WHERE cs.`customer_id` = c.`customer_id` ORDER BY cs.`customer_service_id` DESC LIMIT 1) AS package_name
                FROM `customers` c
                LEFT JOIN `tenants` t ON t.`tenant_id` = c.`tenant_id`
                WHERE c.`customer_id` = :cid AND c.`tenant_id` = :tid LIMIT 1
            ");
            $st->execute(['cid' => $customerId, 'tid' => $tenantId]);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            if (!$row || empty($row['phone'])) return;

            $msg = self::renderTemplate($cfg['tplPaymentReceipt'], [
                'name' => (string)($row['full_name'] ?: 'Customer'),
                'customer_id' => (string)($row['customer_code'] ?? ''),
                'package' => (string)($row['package_name'] ?: 'Internet'),
                'amount' => number_format($amount, 0, '.', ''),
                'isp_name' => (string)($row['tenant_name'] ?: 'ISP'),
            ]);
            self::enqueueCustomerNotification($db, $tenantId, (string)$row['phone'], (string)($row['full_name'] ?: 'Customer'), $msg, 'payment_receipt', false);
        } catch (Throwable $e) {
            // Non-fatal notification hook
        }
    }

    public static function sendMasterGroupAlert(PDO $db, int $tenantId, string $groupId, string $message, string $messageType = 'device_down', bool $immediate = false): array {
        self::ensureTables($db);
        $gid = trim($groupId);
        if ($gid === '' || trim($message) === '') {
            return ['success' => false, 'error' => 'Target group is not assigned.'];
        }
        $ins = $db->prepare("INSERT INTO `whatsapp_message_queue` (
                `tenant_id`, `channel_scope`, `recipient`, `recipient_name`, `message_type`, `message_body`, `status`, `scheduled_after`
            ) VALUES (
                :tid, 'master_noc', :rec, :rname, :mtype, :body, 'queued', NOW()
            )");
        $ins->execute([
            'tid' => $tenantId,
            'rec' => $gid,
            'rname' => 'NOC Group',
            'mtype' => substr($messageType, 0, 40),
            'body' => trim($message),
        ]);
        $qid = (int)$db->lastInsertId();
        if ($immediate) {
            return self::dispatchQueueRowById($db, $qid);
        }
        return ['success' => true, 'queued' => true, 'id' => $qid];
    }

    /**
     * Evaluate device up/down state with anti-flap debounce and send NOC group alert on state transition.
     */
    public static function evaluateDeviceHealth(PDO $db, array $device, bool $isOnline): void {
        $did = (int)($device['network_device_id'] ?? 0);
        $tid = (int)($device['tenant_id'] ?? 0);
        if ($did <= 0 || $tid <= 0) return;

        self::ensureTables($db);
        $saas = self::getSaasConfig($db, false);
        if (!$saas['isEnabled'] || !$saas['deviceAlertsEnabled']) {
            return;
        }

        // Load mapped NOC group for this tenant
        $gStmt = $db->prepare("
            SELECT g.*, t.`tenant_name`
            FROM `saas_whatsapp_tenant_groups` g
            INNER JOIN `tenants` t ON t.`tenant_id` = g.`tenant_id`
            WHERE g.`tenant_id` = :tid
            LIMIT 1
        ");
        $gStmt->execute(['tid' => $tid]);
        $grp = $gStmt->fetch(PDO::FETCH_ASSOC);
        if (!$grp || empty($grp['alerts_enabled']) || trim((string)$grp['group_id']) === '') {
            return;
        }

        $dtype = strtolower((string)($device['device_type'] ?? 'router'));
        if ($dtype === 'olt' && empty($grp['notify_olt_down'])) return;
        if ($dtype !== 'olt' && empty($grp['notify_router_down'])) return;

        // Read existing anti-flap state
        $sStmt = $db->prepare("SELECT * FROM `device_alert_states` WHERE `network_device_id` = :did LIMIT 1");
        $sStmt->execute(['did' => $did]);
        $state = $sStmt->fetch(PDO::FETCH_ASSOC);

        if (!$state) {
            $db->prepare("INSERT IGNORE INTO `device_alert_states` (`network_device_id`, `tenant_id`, `consecutive_failures`, `alert_state`, `last_checked_at`) VALUES (:did, :tid, 0, 'up', NOW())")
               ->execute(['did' => $did, 'tid' => $tid]);
            $state = ['consecutive_failures' => 0, 'alert_state' => 'up', 'last_down_alert_at' => null, 'last_recovery_alert_at' => null];
        }

        $devName = trim((string)($device['device_name'] ?? 'Network Device'));
        $devKind = $dtype === 'olt' ? 'OLT' : ucfirst($dtype);
        $tenantName = trim((string)($grp['tenant_name'] ?? 'ISP'));
        $debounce = $saas['debounceFailures'];
        $cooldownMins = $saas['alertCooldownMinutes'];
        $now = date('Y-m-d H:i:s');

        if ($isOnline) {
            $wasDownAlerted = (($state['alert_state'] ?? 'up') === 'down_alerted');
            $db->prepare("UPDATE `device_alert_states` SET `consecutive_failures` = 0, `alert_state` = 'up', `last_checked_at` = NOW()" . ($wasDownAlerted ? ", `last_recovery_alert_at` = NOW()" : "") . " WHERE `network_device_id` = :did")
               ->execute(['did' => $did]);

            if ($wasDownAlerted && $saas['sendRecoveryAlert'] && !empty($grp['notify_recovery'])) {
                $msg = "✅ *DEVICE RECOVERED*\nISP: {$tenantName}\nDevice: {$devName} ({$devKind})\nTime: {$now}";
                self::sendMasterGroupAlert($db, $tid, (string)$grp['group_id'], $msg, 'device_recovery', false);
            }
            return;
        }

        // Offline probe
        $fails = ((int)($state['consecutive_failures'] ?? 0)) + 1;
        $alreadyAlerted = (($state['alert_state'] ?? 'up') === 'down_alerted');
        $lastDownTs = !empty($state['last_down_alert_at']) ? strtotime((string)$state['last_down_alert_at']) : 0;
        $pastCooldown = ($lastDownTs === 0) || ((time() - $lastDownTs) >= ($cooldownMins * 60));

        $shouldAlert = !$alreadyAlerted && $fails >= $debounce && $pastCooldown;
        if ($shouldAlert) {
            $db->prepare("UPDATE `device_alert_states` SET `consecutive_failures` = :f, `alert_state` = 'down_alerted', `last_down_alert_at` = NOW(), `last_checked_at` = NOW() WHERE `network_device_id` = :did")
               ->execute(['f' => $fails, 'did' => $did]);
            $msg = "🚨 *DEVICE DOWN ALERT*\nISP: {$tenantName}\nDevice: {$devName} ({$devKind})\nStatus: Offline / Unreachable\nTime: {$now}";
            self::sendMasterGroupAlert($db, $tid, (string)$grp['group_id'], $msg, 'device_down', false);
        } else {
            $db->prepare("UPDATE `device_alert_states` SET `consecutive_failures` = :f, `last_checked_at` = NOW() WHERE `network_device_id` = :did")
               ->execute(['f' => $fails, 'did' => $did]);
        }
    }

    public static function dispatchQueueRowById(PDO $db, int $queueId): array {
        $stmt = $db->prepare("SELECT * FROM `whatsapp_message_queue` WHERE `id` = :id LIMIT 1");
        $stmt->execute(['id' => $queueId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return ['success' => false, 'error' => 'Queued item not found.'];
        }
        return self::dispatchRow($db, $row, false);
    }

    private static function dispatchRow(PDO $db, array $row, bool $alreadyClaimed = true): array {
        $id = (int)$row['id'];
        $tid = (int)$row['tenant_id'];
        $scope = (string)$row['channel_scope'];

        if (!$alreadyClaimed) {
            $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'processing', `attempts` = `attempts` + 1 WHERE `id` = :id")
               ->execute(['id' => $id]);
        }

        $saas = self::getSaasConfig($db, true);

        if ($scope === 'master_noc') {
            if (!$saas['isEnabled'] || empty($saas['_rawUrl'])) {
                $err = 'Master WhatsApp NOC channel is not enabled.';
                $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'failed', `error_reason` = :e WHERE `id` = :id")
                   ->execute(['e' => $err, 'id' => $id]);
                return ['success' => false, 'error' => $err];
            }
            $res = self::sendViaQrGateway($saas, $saas['masterSessionName'], (string)$row['recipient'], (string)$row['message_body']);
            if ($res['success']) {
                $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'sent', `sent_at` = NOW(), `error_reason` = NULL WHERE `id` = :id")
                   ->execute(['id' => $id]);
                return ['success' => true];
            }
            $err = self::sanitizeGatewayError($res['error'] ?? '');
            $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'failed', `error_reason` = :e WHERE `id` = :id")
               ->execute(['e' => $err, 'id' => $id]);
            return ['success' => false, 'error' => $err];
        }

        // Tenant customer dispatch
        $tCfg = self::getTenantConfig($db, $tid, true);
        if ($tCfg['deliveryMode'] === 'disabled') {
            $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'skipped', `error_reason` = 'Notifications turned off' WHERE `id` = :id")
               ->execute(['id' => $id]);
            return ['success' => false, 'error' => 'Notifications turned off'];
        }
        if ($tCfg['sentToday'] >= $tCfg['dailyLimit']) {
            $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'skipped', `error_reason` = 'Daily safety limit reached' WHERE `id` = :id")
               ->execute(['id' => $id]);
            return ['success' => false, 'error' => 'Daily safety limit reached'];
        }

        if ($tCfg['deliveryMode'] === 'cloud_api') {
            $res = self::sendViaCloudApi(
                $tCfg['cloudPhoneNumberId'],
                $tCfg['_rawCloudToken'],
                (string)$row['recipient'],
                (string)$row['message_body']
            );
        } else {
            if (empty($saas['_rawUrl'])) {
                $res = ['success' => false, 'error' => 'Messaging hub unavailable'];
            } else {
                $res = self::sendViaQrGateway($saas, $tCfg['_qrSessionKey'], (string)$row['recipient'], (string)$row['message_body']);
            }
        }

        if (!empty($res['success'])) {
            $today = date('Y-m-d');
            $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'sent', `sent_at` = NOW(), `error_reason` = NULL WHERE `id` = :id")
               ->execute(['id' => $id]);
            $db->prepare("UPDATE `tenant_whatsapp_configs`
                SET `sent_today` = CASE WHEN `sent_today_date` = :d1 THEN `sent_today` + 1 ELSE 1 END,
                    `sent_today_date` = :d2
                WHERE `tenant_id` = :tid")
               ->execute(['d1' => $today, 'd2' => $today, 'tid' => $tid]);
            return ['success' => true];
        }

        $err = self::sanitizeGatewayError($res['error'] ?? '');
        $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'failed', `error_reason` = :e WHERE `id` = :id")
           ->execute(['e' => $err, 'id' => $id]);
        return ['success' => false, 'error' => $err];
    }

    /**
     * Background Cron Queue Processor with Anti-Ban Random Spacing.
     */
    public static function processQueue(PDO $db, int $maxItems = 20): array {
        self::ensureTables($db);
        $saas = self::getSaasConfig($db, true);

        // Reclaim stale 'processing' rows left behind by crashed workers (older than 10 minutes, up to 3 attempts)
        try {
            $db->exec("UPDATE `whatsapp_message_queue`
                SET `status` = 'queued'
                WHERE `status` = 'processing' AND `attempts` < 3 AND `created_at` < DATE_SUB(NOW(), INTERVAL 10 MINUTE)");
        } catch (\Throwable $ignore) {}

        // Priority 1: Master NOC Group Alerts (fast dispatch)
        $nocStmt = $db->query("SELECT * FROM `whatsapp_message_queue`
            WHERE `status` = 'queued' AND `channel_scope` = 'master_noc' AND `scheduled_after` <= NOW()
            ORDER BY `id` ASC LIMIT 15");
        $nocRows = $nocStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $sent = 0;
        $failed = 0;
        $claimStmt = $db->prepare("UPDATE `whatsapp_message_queue` SET `status` = 'processing', `attempts` = `attempts` + 1 WHERE `id` = :id AND `status` = 'queued'");
        foreach ($nocRows as $idx => $row) {
            $claimStmt->execute(['id' => (int)$row['id']]);
            if ($claimStmt->rowCount() !== 1) {
                continue;
            }
            if ($idx > 0) usleep(1200000); // 1.2s safe spacing
            $r = self::dispatchRow($db, $row);
            if (!empty($r['success'])) $sent++; else $failed++;
        }

        // Priority 2: Tenant Customer Messages (strict anti-ban delay between sends)
        $custStmt = $db->prepare("SELECT * FROM `whatsapp_message_queue`
            WHERE `status` = 'queued' AND `channel_scope` = 'tenant_customer' AND `scheduled_after` <= NOW()
            ORDER BY `id` ASC LIMIT :lim");
        $custStmt->bindValue(':lim', $maxItems, PDO::PARAM_INT);
        $custStmt->execute();
        $custRows = $custStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $minD = max(2, (int)$saas['antiBanMinDelaySec']);
        $maxD = max($minD, (int)$saas['antiBanMaxDelaySec']);

        foreach ($custRows as $idx => $row) {
            $claimStmt->execute(['id' => (int)$row['id']]);
            if ($claimStmt->rowCount() !== 1) {
                continue;
            }
            if ($idx > 0) {
                sleep(random_int($minD, $maxD));
            }
            $r = self::dispatchRow($db, $row);
            if (!empty($r['success'])) $sent++; else $failed++;
        }

        return ['sent' => $sent, 'failed' => $failed, 'nocCount' => count($nocRows), 'customerCount' => count($custRows)];
    }
}
