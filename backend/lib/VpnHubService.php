<?php
/**
 * Mugdho ISP SaaS - Main MikroTik SSTP VPN Concentrator & Tunnel Auto-Provisioning Service
 *
 * Allows remote ISP routers behind CGNAT / private IPs (without Real IP) to dial an SSTP
 * tunnel into the SaaS operator's Main MikroTik Hub using a DNS hostname (e.g. vpn.mugdho.net)
 * so real-IP changes only require a single DNS/DDNS update instead of touching ISP routers.
 *
 * Security guarantees:
 *  - Every router gets a globally unique static /32 VPN IP across all tenants (zero port/IP collisions).
 *  - Only SaaS Super Admin configures the Main MikroTik Hub.
 *  - Inter-tenant PPP forwarding is blocked via firewall isolation rules in the hub setup script.
 */

require_once __DIR__ . '/MikrotikSyncService.php';
require_once __DIR__ . '/../controllers/PlatformSettingsController.php';

class VpnHubService {
    private const DEFAULT_VPN_DOMAIN = 'vpn.mugdho.net';
    private const DEFAULT_SSTP_PORT = 8443;
    private const DEFAULT_GATEWAY_IP = '10.99.0.1';
    private const DEFAULT_SUBNET_CIDR = '10.99.0.0/16';
    private const DEFAULT_PPP_PROFILE = 'mugdho-vpn';
    private const HUB_SETTING_KEYS = [
        'vpn_hub_enabled',
        'vpn_hub_host',
        'vpn_hub_port',
        'vpn_hub_api_type',
        'vpn_hub_username',
        'vpn_hub_password',
        'vpn_public_domain',
        'vpn_sstp_port',
        'vpn_gateway_ip',
        'vpn_subnet_cidr',
        'vpn_server_lan_ip',
    ];

    /**
     * Ensure network_devices table has VPN tunnel columns + unique static VPN IP index.
     */
    public static function ensureSchema(PDO $db): void {
        static $checked = false;
        if ($checked) return;

        $cols = $db->query("SHOW COLUMNS FROM `network_devices`")->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $colSet = array_flip($cols);

        if (!isset($colSet['connection_mode'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `connection_mode` enum('direct','vpn_tunnel') NOT NULL DEFAULT 'direct' AFTER `status`");
        }
        if (!isset($colSet['parent_router_id'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `parent_router_id` bigint(20) unsigned DEFAULT NULL AFTER `connection_mode`");
        }
        if (!isset($colSet['target_lan_ip'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `target_lan_ip` varchar(45) DEFAULT NULL AFTER `parent_router_id`");
        }
        if (!isset($colSet['target_lan_port'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `target_lan_port` int(11) DEFAULT NULL AFTER `target_lan_ip`");
        }
        if (!isset($colSet['vpn_ip'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `vpn_ip` varchar(45) DEFAULT NULL AFTER `management_ip`");
        }
        if (!isset($colSet['vpn_username'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `vpn_username` varchar(100) DEFAULT NULL AFTER `vpn_ip`");
        }
        if (!isset($colSet['vpn_password'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `vpn_password` varchar(255) DEFAULT NULL AFTER `vpn_username`");
        }
        if (!isset($colSet['remote_winbox_port'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `remote_winbox_port` int(11) DEFAULT NULL AFTER `winbox_port`");
        }

        $idxExists = (bool)$db->query("SHOW INDEX FROM `network_devices` WHERE Key_name = 'uq_network_devices_vpn_ip'")->fetch();
        if (!$idxExists) {
            $db->exec("ALTER TABLE `network_devices` ADD UNIQUE KEY `uq_network_devices_vpn_ip` (`vpn_ip`)");
        }

        $checked = true;
    }

    private static function getCipherKey(): string {
        $raw = trim((string)(getenv('APP_ENCRYPTION_KEY')
            ?: ($_ENV['APP_ENCRYPTION_KEY'] ?? '')
            ?: getenv('JWT_SECRET')
            ?: ($_ENV['JWT_SECRET'] ?? '')));
        if ($raw === '') {
            throw new RuntimeException('VPN encryption key is not configured.');
        }
        return hash('sha256', $raw . '|mugdho-vpn-v1', true);
    }

    public static function encryptSecret(string $plain): string {
        if ($plain === '') return '';
        if (str_starts_with($plain, 'enc:v2:') || str_starts_with($plain, 'enc:')) {
            return $plain;
        }
        if (!function_exists('openssl_encrypt')) {
            throw new RuntimeException('OpenSSL extension is required for VPN secret encryption.');
        }
        $ivLen = openssl_cipher_iv_length('aes-256-gcm') ?: 12;
        $iv = random_bytes($ivLen);
        $tag = '';
        $cipher = openssl_encrypt($plain, 'aes-256-gcm', self::getCipherKey(), OPENSSL_RAW_DATA, $iv, $tag, '', 16);
        if ($cipher === false) {
            throw new RuntimeException('Failed to encrypt VPN secret.');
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

    /**
     * Read Main MikroTik VPN Hub settings from tenant_settings (tenant_id = 0).
     */
    public static function getHubConfig(PDO $db, bool $includeSecrets = false): array {
        $placeholders = implode(',', array_fill(0, count(self::HUB_SETTING_KEYS), '?'));
        $stmt = $db->prepare(
            "SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key IN ({$placeholders})"
        );
        $stmt->execute(self::HUB_SETTING_KEYS);
        $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $apiPort = (int)($rows['vpn_hub_port'] ?? 8728);
        if ($apiPort < 1 || $apiPort > 65535) $apiPort = 8728;

        $sstpPort = (int)($rows['vpn_sstp_port'] ?? self::DEFAULT_SSTP_PORT);
        if ($sstpPort < 1 || $sstpPort > 65535) $sstpPort = self::DEFAULT_SSTP_PORT;

        $apiType = strtolower(trim((string)($rows['vpn_hub_api_type'] ?? 'api')));
        if (!in_array($apiType, ['api', 'api-ssl', 'rest'], true)) {
            $apiType = $apiPort === 8729 ? 'api-ssl' : ($apiPort === 80 || $apiPort === 443 ? 'rest' : 'api');
        }

        $rawPassword = self::decryptSecret($rows['vpn_hub_password'] ?? '');
        $gatewayIp = trim((string)($rows['vpn_gateway_ip'] ?? self::DEFAULT_GATEWAY_IP));
        if (!filter_var($gatewayIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            $gatewayIp = self::DEFAULT_GATEWAY_IP;
        }

        $subnetCidr = trim((string)($rows['vpn_subnet_cidr'] ?? self::DEFAULT_SUBNET_CIDR));
        if (!preg_match('/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/', $subnetCidr)) {
            $subnetCidr = self::DEFAULT_SUBNET_CIDR;
        }

        $serverLanIp = trim((string)($rows['vpn_server_lan_ip'] ?? ''));
        if ($serverLanIp === '') {
            $detected = trim((string)($_SERVER['SERVER_ADDR'] ?? ''));
            if ($detected !== '' && $detected !== '127.0.0.1' && filter_var($detected, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                $serverLanIp = $detected;
            }
        }

        $domain = trim((string)($rows['vpn_public_domain'] ?? self::DEFAULT_VPN_DOMAIN));
        if ($domain === '') {
            $domain = self::DEFAULT_VPN_DOMAIN;
        }

        return [
            'enabled' => ($rows['vpn_hub_enabled'] ?? '0') === '1',
            'hubHost' => trim((string)($rows['vpn_hub_host'] ?? '')),
            'hubPort' => $apiPort,
            'hubApiType' => $apiType,
            'hubUsername' => trim((string)($rows['vpn_hub_username'] ?? '')),
            'hasPassword' => $rawPassword !== '',
            'hubPassword' => $includeSecrets ? $rawPassword : '',
            'vpnPublicDomain' => $domain,
            'vpnSstpPort' => $sstpPort,
            'vpnGatewayIp' => $gatewayIp,
            'vpnSubnetCidr' => $subnetCidr,
            'serverLanIp' => $serverLanIp,
        ];
    }

    /**
     * Save Main MikroTik VPN Hub settings cleanly (preserves existing password if blank).
     */
    public static function saveHubConfig(PDO $db, array $input): array {
        $existing = self::getHubConfig($db, true);

        $enabled = !empty($input['enabled']) ? '1' : '0';
        $hubHost = trim((string)($input['hubHost'] ?? ''));
        $hubPort = isset($input['hubPort']) ? (int)$input['hubPort'] : 8728;
        $hubApiType = strtolower(trim((string)($input['hubApiType'] ?? 'api')));
        $hubUsername = trim((string)($input['hubUsername'] ?? ''));
        $hubPasswordInput = (string)($input['hubPassword'] ?? '');

        $vpnDomain = trim((string)($input['vpnPublicDomain'] ?? self::DEFAULT_VPN_DOMAIN));
        $vpnDomain = preg_replace('#^https?://#i', '', $vpnDomain);
        $vpnDomain = rtrim($vpnDomain, '/');
        if ($vpnDomain === '') $vpnDomain = self::DEFAULT_VPN_DOMAIN;

        $sstpPort = isset($input['vpnSstpPort']) ? (int)$input['vpnSstpPort'] : self::DEFAULT_SSTP_PORT;
        $gatewayIp = trim((string)($input['vpnGatewayIp'] ?? self::DEFAULT_GATEWAY_IP));
        $subnetCidr = trim((string)($input['vpnSubnetCidr'] ?? self::DEFAULT_SUBNET_CIDR));
        $serverLanIp = trim((string)($input['serverLanIp'] ?? ''));

        if ($hubHost !== '' && !filter_var($hubHost, FILTER_VALIDATE_IP) && !preg_match('/^[a-zA-Z0-9.-]+$/', $hubHost)) {
            return ['success' => false, 'message' => 'Main Hub Host / LAN IP must be a valid IP address or hostname.'];
        }
        if ($hubPort < 1 || $hubPort > 65535) {
            return ['success' => false, 'message' => 'Hub API Port must be between 1 and 65535.'];
        }
        if (!in_array($hubApiType, ['api', 'api-ssl', 'rest'], true)) {
            $hubApiType = 'api';
        }
        if ($sstpPort < 1 || $sstpPort > 65535) {
            return ['success' => false, 'message' => 'SSTP Port must be between 1 and 65535.'];
        }
        if (!filter_var($vpnDomain, FILTER_VALIDATE_IP) && !preg_match('/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/', $vpnDomain)) {
            return ['success' => false, 'message' => 'Public VPN Domain must be a valid hostname (e.g. vpn.mugdho.net).'];
        }
        if (!filter_var($gatewayIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return ['success' => false, 'message' => 'VPN Gateway IP must be a valid IPv4 address (e.g. 10.99.0.1).'];
        }
        if (!preg_match('/^(\d{1,3}\.){3}\d{1,3}\/(\d{1,2})$/', $subnetCidr, $cm) || (int)$cm[2] < 16 || (int)$cm[2] > 28) {
            return ['success' => false, 'message' => 'VPN Subnet CIDR must be a valid IPv4 subnet between /16 and /28 (e.g. 10.99.0.0/16).'];
        }
        if ($serverLanIp !== '' && !filter_var($serverLanIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return ['success' => false, 'message' => 'Server Static LAN IP must be a valid IPv4 address (e.g. 192.168.88.10).'];
        }

        $effectivePass = ($hubPasswordInput !== '') ? $hubPasswordInput : $existing['hubPassword'];

        $pairs = [
            'vpn_hub_enabled' => $enabled,
            'vpn_hub_host' => $hubHost,
            'vpn_hub_port' => (string)$hubPort,
            'vpn_hub_api_type' => $hubApiType,
            'vpn_hub_username' => $hubUsername,
            'vpn_hub_password' => self::encryptSecret($effectivePass),
            'vpn_public_domain' => $vpnDomain,
            'vpn_sstp_port' => (string)$sstpPort,
            'vpn_gateway_ip' => $gatewayIp,
            'vpn_subnet_cidr' => $subnetCidr,
            'vpn_server_lan_ip' => $serverLanIp,
        ];

        $stmt = $db->prepare(
            "INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
             VALUES (0, :k, :v, NOW(), NOW())
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()"
        );
        foreach ($pairs as $k => $v) {
            $stmt->execute(['k' => $k, 'v' => $v]);
        }

        return [
            'success' => true,
            'data' => self::getHubConfig($db, false),
        ];
    }

    /**
     * Check whether a given IPv4 belongs to an authorized device's assigned vpn_ip (never the Hub gateway or another tenant).
     */
    public static function isVpnTargetIp(PDO $db, string $ip, ?int $tenantId = null): bool {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return false;
        }
        $cfg = self::getHubConfig($db, false);
        if (strcasecmp($ip, trim((string)($cfg['vpnGatewayIp'] ?? self::DEFAULT_GATEWAY_IP))) === 0) {
            return false;
        }
        self::ensureSchema($db);
        if ($tenantId !== null && $tenantId > 0) {
            $stmt = $db->prepare("SELECT 1 FROM network_devices WHERE vpn_ip = :ip AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['ip' => $ip, 'tid' => $tenantId]);
        } else {
            $stmt = $db->prepare("SELECT 1 FROM network_devices WHERE vpn_ip = :ip LIMIT 1");
            $stmt->execute(['ip' => $ip]);
        }
        return (bool)$stmt->fetchColumn();
    }

    /**
     * Check whether a target host/IP points to the SaaS Main MikroTik Hub infrastructure itself.
     */
    public static function isHubInfrastructureTarget(PDO $db, string $hostOrIp): bool {
        $host = strtolower(trim(preg_replace('/:[0-9]+$/', '', $hostOrIp)));
        if ($host === '') return false;

        $cfg = self::getHubConfig($db, false);
        $blocked = array_filter([
            strtolower(trim((string)($cfg['hubHost'] ?? ''))),
            strtolower(trim((string)($cfg['vpnPublicDomain'] ?? ''))),
            strtolower(trim((string)($cfg['vpnGatewayIp'] ?? ''))),
            strtolower(trim((string)($cfg['serverLanIp'] ?? ''))),
        ]);
        if (in_array($host, $blocked, true)) {
            return true;
        }
        if (!empty($cfg['vpnPublicDomain']) && filter_var($host, FILTER_VALIDATE_IP)) {
            $domainIps = @gethostbynamel((string)$cfg['vpnPublicDomain']) ?: [];
            if (in_array($host, $domainIps, true)) {
                return true;
            }
        }
        if (!empty($cfg['hubHost']) && !filter_var($cfg['hubHost'], FILTER_VALIDATE_IP) && filter_var($host, FILTER_VALIDATE_IP)) {
            $hubIps = @gethostbynamel((string)$cfg['hubHost']) ?: [];
            if (in_array($host, $hubIps, true)) {
                return true;
            }
        }
        return false;
    }

    public static function ipInCidr(string $ip, string $cidr): bool {
        if (!str_contains($cidr, '/')) return false;
        [$net, $mask] = explode('/', $cidr, 2);
        $ipLong = ip2long($ip);
        $netLong = ip2long($net);
        $bits = (int)$mask;
        if ($ipLong === false || $netLong === false || $bits < 0 || $bits > 32) {
            return false;
        }
        $maskLong = $bits === 0 ? 0 : (~((1 << (32 - $bits)) - 1));
        return ($ipLong & $maskLong) === ($netLong & $maskLong);
    }

    /**
     * Connect to Main MikroTik Hub using existing MikrotikSyncService client adapters.
     */
    public static function connectToHub(PDO $db, ?array $overrideInput = null, int $timeout = 4, bool $exposeHostDetails = false): array {
        $cfg = self::getHubConfig($db, true);

        $host = trim((string)($overrideInput['hubHost'] ?? $cfg['hubHost']));
        $port = isset($overrideInput['hubPort']) ? (int)$overrideInput['hubPort'] : $cfg['hubPort'];
        $apiType = strtolower(trim((string)($overrideInput['hubApiType'] ?? $cfg['hubApiType'])));
        $username = trim((string)($overrideInput['hubUsername'] ?? $cfg['hubUsername']));
        $passwordInput = (string)($overrideInput['hubPassword'] ?? '');
        $password = ($passwordInput !== '') ? $passwordInput : $cfg['hubPassword'];

        if ($host === '' || $username === '') {
            return [
                'success' => false,
                'message' => $exposeHostDetails
                    ? 'Main MikroTik Hub LAN IP and API username are required.'
                    : 'VPN Hub service is not configured. Please contact support.',
            ];
        }

        $pseudoRouter = [
            'network_device_id' => 0,
            'management_ip' => $host,
            'management_port' => $port,
            'web_port' => $apiType === 'rest' ? $port : 80,
            'api_type' => $apiType,
            'use_ssl' => ($apiType === 'api-ssl' || $port === 8729),
            'api_username' => $username,
            'api_password' => $password,
        ];

        $api = MikrotikSyncService::connect($pseudoRouter, $timeout, true);
        if (!$api) {
            error_log("VpnHubService::connectToHub failed for {$host}:{$port} ({$apiType})");
            return [
                'success' => false,
                'message' => $exposeHostDetails
                    ? "Unable to connect to Main MikroTik Hub at {$host}:{$port} ({$apiType}). Verify LAN IP, API service port, and credentials."
                    : 'Main VPN Hub is temporarily unreachable. Please try again later.',
            ];
        }

        return ['success' => true, 'client' => $api, 'config' => $cfg];
    }

    /**
     * Check live Hub readiness across SSTP, Certificate, PPP Profile, Gateway IP, Firewall, and all DB VPN router secrets.
     */
    private static function inspectHubReadiness(PDO $db, object $api, array $cfg): array {
        $missing = [];
        $gatewayIp = trim((string)($cfg['vpnGatewayIp'] ?? self::DEFAULT_GATEWAY_IP));
        $sstpPort = (int)($cfg['vpnSstpPort'] ?? self::DEFAULT_SSTP_PORT);

        $sstpRows = $api->comm('/interface/sstp-server/server/print');
        $sstpRow = is_array($sstpRows) ? ($sstpRows[0] ?? []) : [];
        if (($sstpRow['enabled'] ?? 'false') !== 'true' || (int)($sstpRow['port'] ?? 0) !== $sstpPort) {
            $missing[] = 'SSTP Server';
        }

        $srvCert = self::findNamedRow($api, '/certificate/print', 'mugdho-vpn-srv');
        if (!$srvCert || empty($srvCert['fingerprint'])) {
            $missing[] = 'SSTP Certificate';
        }

        $profile = self::findNamedRow($api, '/ppp/profile/print', self::DEFAULT_PPP_PROFILE);
        if (!$profile) {
            $missing[] = 'PPP Profile';
        }

        $addrs = $api->comm('/ip/address/print');
        $hasGwIp = false;
        foreach (is_array($addrs) ? $addrs : [] as $ar) {
            if (is_array($ar) && ($ar['address'] ?? '') === ($gatewayIp . '/32')) {
                $hasGwIp = true;
                break;
            }
        }
        if (!$hasGwIp) {
            $missing[] = 'VPN Gateway IP';
        }

        $filters = $api->comm('/ip/firewall/filter/print');
        $hasIsolation = false;
        foreach (is_array($filters) ? $filters : [] as $fr) {
            if (is_array($fr) && stripos((string)($fr['comment'] ?? ''), 'Mugdho Tenant Isolation') === 0) {
                $hasIsolation = true;
                break;
            }
        }
        if (!$hasIsolation) {
            $missing[] = 'Firewall Rules';
        }

        // Check if any DB VPN tunnel routers are missing from Hub /ppp/secret (e.g. after router reset/replacement)
        try {
            self::ensureSchema($db);
            $rStmt = $db->query("SELECT vpn_username FROM network_devices WHERE connection_mode = 'vpn_tunnel' AND vpn_username IS NOT NULL AND vpn_username != ''");
            $expectedUsers = $rStmt ? $rStmt->fetchAll(PDO::FETCH_COLUMN) : [];
            if (!empty($expectedUsers)) {
                $hubSecrets = $api->comm('/ppp/secret/print');
                $hubNames = [];
                foreach (is_array($hubSecrets) ? $hubSecrets : [] as $sec) {
                    if (is_array($sec) && !empty($sec['name'])) {
                        $hubNames[(string)$sec['name']] = true;
                    }
                }
                foreach ($expectedUsers as $u) {
                    if (!isset($hubNames[(string)$u])) {
                        $missing[] = 'ISP VPN Secrets';
                        break;
                    }
                }
            }
        } catch (\Throwable $ignored) {}

        return [
            'isFullyConfigured' => empty($missing),
            'missing' => $missing,
        ];
    }

    /**
     * Inspect live Main MikroTik Hub health, RouterOS version, DDNS status, readiness, and active SSTP tunnels.
     */
    public static function testHubConnection(PDO $db, ?array $overrideInput = null): array {
        $conn = self::connectToHub($db, $overrideInput, 4, true);
        if (!$conn['success']) {
            return $conn;
        }

        $api = $conn['client'];
        $cfg = $conn['config'] ?? self::getHubConfig($db, false);
        try {
            $identityRes = $api->comm('/system/identity/print');
            $resourceRes = $api->comm('/system/resource/print');
            $sstpSrvRes = $api->comm('/interface/sstp-server/server/print');
            $activeRes = $api->comm('/ppp/active/print', ['?service' => 'sstp']);
            $cloudRes = $api->comm('/ip/cloud/print');
            $readiness = self::inspectHubReadiness($db, $api, $cfg);

            $identity = $identityRes[0]['name'] ?? 'MikroTik Hub';
            $version = $resourceRes[0]['version'] ?? 'Unknown';
            $board = $resourceRes[0]['board-name'] ?? '';
            $sstpRow = $sstpSrvRes[0] ?? [];
            $sstpEnabled = ($sstpRow['enabled'] ?? 'false') === 'true';
            $sstpPort = (int)($sstpRow['port'] ?? 443);
            $cloudDns = $cloudRes[0]['dns-name'] ?? '';
            $activeTunnels = is_array($activeRes) ? count($activeRes) : 0;

            return [
                'success' => true,
                'message' => "Connected to {$identity} (RouterOS {$version})",
                'data' => [
                    'identity' => $identity,
                    'version' => $version,
                    'board' => $board,
                    'sstpEnabled' => $sstpEnabled,
                    'sstpPort' => $sstpPort,
                    'cloudDnsName' => $cloudDns,
                    'activeTunnels' => $activeTunnels,
                    'isFullyConfigured' => $readiness['isFullyConfigured'],
                    'missingComponents' => $readiness['missing'],
                ],
            ];
        } catch (\Throwable $e) {
            error_log('VpnHubService::testHubConnection error: ' . $e->getMessage());
            return ['success' => false, 'message' => 'Connected to Main MikroTik, but failed reading status. Verify full/write API permissions.'];
        } finally {
            if (method_exists($api, 'disconnect')) {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Remove previously tagged Mugdho rules from a firewall table (filter or nat) cleanly.
     */
    private static function removeMugdhoFirewallRules(object $api, string $tablePath, array $prefixes, bool $exactMatch = false): ?string {
        $rows = $api->comm("{$tablePath}/print");
        if (!is_array($rows)) {
            return null;
        }
        $firstRemainingId = null;
        foreach ($rows as $row) {
            if (!is_array($row) || empty($row['.id'])) continue;
            $comment = (string)($row['comment'] ?? '');
            $matched = false;
            foreach ($prefixes as $prefix) {
                if ($exactMatch ? (strcasecmp($comment, $prefix) === 0) : (stripos($comment, $prefix) === 0)) {
                    $matched = true;
                    break;
                }
            }
            if ($matched) {
                try {
                    $api->comm("{$tablePath}/remove", ['=.id=' . $row['.id']]);
                } catch (\Throwable $ignored) {}
            } elseif ($firstRemainingId === null && ($row['dynamic'] ?? 'false') !== 'true') {
                $firstRemainingId = (string)$row['.id'];
            }
        }
        return $firstRemainingId;
    }

    /**
     * Move a newly added firewall rule by exact comment above $beforeId (skipping dynamic rules).
     */
    private static function moveRuleToTopByComment(object $api, string $tablePath, string $comment, ?string $beforeId): void {
        if ($beforeId === null || $beforeId === '') return;
        try {
            $rows = $api->comm("{$tablePath}/print");
            if (!is_array($rows)) return;
            $foundId = null;
            foreach ($rows as $row) {
                if (!is_array($row) || empty($row['.id'])) continue;
                if (($row['dynamic'] ?? 'false') === 'true') continue;
                if (trim((string)($row['comment'] ?? '')) === trim($comment)) {
                    $foundId = (string)$row['.id'];
                    break;
                }
            }
            if ($foundId !== null && $foundId !== $beforeId) {
                $res = $api->comm("{$tablePath}/move", [
                    '=numbers=' . $foundId,
                    '=destination=' . $beforeId,
                ]);
                if (is_array($res) && (isset($res['error']) || !empty($res['!trap']))) {
                    // Fallback payload for RouterOS REST builds expecting .id instead of numbers
                    $api->comm("{$tablePath}/move", [
                        '=.id=' . $foundId,
                        '=destination=' . $beforeId,
                    ]);
                }
            }
        } catch (\Throwable $ignored) {}
    }

    /**
     * Add a firewall rule directly before $beforeId (with fallback to add + move if place-before is rejected).
     */
    private static function execAddRuleBefore(object $api, string $tablePath, array $params, ?string $beforeId, string $comment): void {
        if ($beforeId !== null && $beforeId !== '') {
            try {
                self::execRouterCmd($api, "{$tablePath}/add", array_merge($params, ['=place-before=' . $beforeId]));
                return;
            } catch (\Throwable $ignored) {}
        }
        self::execRouterCmd($api, "{$tablePath}/add", $params);
        self::moveRuleToTopByComment($api, $tablePath, $comment, $beforeId);
    }

    /**
     * Execute a RouterOS API / REST command and throw cleanly if RouterOS returns an error or !trap.
     */
    private static function execRouterCmd(object $api, string $command, array $params = []): array {
        $res = $api->comm($command, $params);
        if (!empty($api->error_str)) {
            $errText = (string)$api->error_str;
            // Ignore empty read on connect-less /print calls only when comm returned rows
            if (is_array($res) && (isset($res['error']) || empty($res))) {
                throw new \RuntimeException($errText);
            }
        }
        if (is_array($res)) {
            if (isset($res['error']) && (is_numeric($res['error']) || !empty($res['detail']) || !empty($res['message']))) {
                $detail = trim((string)($res['detail'] ?? $res['message'] ?? 'RouterOS REST error'));
                throw new \RuntimeException($detail !== '' ? $detail : 'RouterOS command failed');
            }
            if (isset($res[0]) && is_array($res[0]) && isset($res[0]['error'])) {
                $detail = trim((string)($res[0]['detail'] ?? $res[0]['message'] ?? 'RouterOS REST error'));
                throw new \RuntimeException($detail !== '' ? $detail : 'RouterOS command failed');
            }
            if (!empty($res['!trap'][0]['message'])) {
                throw new \RuntimeException((string)$res['!trap'][0]['message']);
            }
        }
        return is_array($res) ? $res : [];
    }

    /**
     * Find an item row by exact name from a full /print list (works reliably across ROS v6/v7 API and REST).
     */
    private static function findNamedRow(object $api, string $printPath, string $targetName): ?array {
        $rows = $api->comm($printPath);
        if (!is_array($rows)) {
            return null;
        }
        foreach ($rows as $row) {
            if (is_array($row) && isset($row['name']) && (string)$row['name'] === $targetName) {
                return $row;
            }
        }
        return null;
    }

    /**
     * Try signing an existing certificate by .id or name across RouterOS v6/v7 parameter variants.
     */
    private static function signCertItem(object $api, string $certId, string $certName, ?string $caName = null): void {
        $caArgs = $caName ? ['=ca=' . $caName] : [];
        $signAttempts = [
            array_merge(['=numbers=' . $certId], $caArgs),
            array_merge(['=numbers=' . $certName], $caArgs),
            array_merge(['=number=' . $certId], $caArgs),
            array_merge(['=number=' . $certName], $caArgs),
        ];

        $lastErr = null;
        foreach ($signAttempts as $attemptParams) {
            try {
                self::execRouterCmd($api, '/certificate/sign', $attemptParams);
                $lastErr = null;
                break;
            } catch (\Throwable $e) {
                $lastErr = $e;
            }
        }
        if ($lastErr !== null) {
            throw $lastErr;
        }

        for ($i = 0; $i < 16; $i++) {
            usleep(500000);
            $chk = self::findNamedRow($api, '/certificate/print', $certName);
            if ($chk && (!empty($chk['fingerprint']) || ($chk['trusted'] ?? '') === 'true')) {
                return;
            }
        }
    }

    /**
     * Ensure a RouterOS certificate exists AND is signed (recovers unsigned leftover certs cleanly).
     */
    private static function ensureSignedCertificate(object $api, string $certName, string $commonName, ?string $keyUsage, ?string $caName = null): void {
        $existing = self::findNamedRow($api, '/certificate/print', $certName);
        if ($existing && !empty($existing['fingerprint'])) {
            return;
        }

        if ($existing && !empty($existing['.id'])) {
            // Try signing existing unsigned certificate in-place first
            try {
                self::signCertItem($api, (string)$existing['.id'], $certName, $caName);
                $afterSign = self::findNamedRow($api, '/certificate/print', $certName);
                if ($afterSign && !empty($afterSign['fingerprint'])) {
                    return;
                }
            } catch (\Throwable $ignored) {}

            // Remove unrecoverable unsigned certificate before creating fresh
            self::execRouterCmd($api, '/certificate/remove', ['=.id=' . $existing['.id']]);
        }

        $addParams = [
            '=name=' . $certName,
            '=common-name=' . $commonName,
            '=days-valid=3650',
        ];
        if ($keyUsage !== null && $keyUsage !== '') {
            $addParams[] = '=key-usage=' . $keyUsage;
        }

        try {
            self::execRouterCmd($api, '/certificate/add', $addParams);
        } catch (\Throwable $e) {
            if ($keyUsage !== null) {
                self::execRouterCmd($api, '/certificate/add', [
                    '=name=' . $certName,
                    '=common-name=' . $commonName,
                    '=days-valid=3650',
                ]);
            } else {
                throw $e;
            }
        }

        $created = self::findNamedRow($api, '/certificate/print', $certName);
        $certId = (string)($created['.id'] ?? $certName);
        self::signCertItem($api, $certId, $certName, $caName);
    }

    /**
     * 1-Click Auto-Setup on Main MikroTik Hub via RouterOS API/REST.
     * Saves Hub settings (enabling VPN Hub) and pushes Cloud DDNS, Certificates,
     * Gateway Loopback IP, PPP Profile, SSTP Server, Tenant Isolation Firewall, and NAT rules.
     */
    public static function autoConfigureHub(PDO $db, array $input = []): array {
        self::ensureSchema($db);
        if (!empty($input)) {
            $saveRes = self::saveHubConfig($db, array_merge($input, ['enabled' => true]));
            if (empty($saveRes['success'])) {
                return $saveRes;
            }
        }

        $cfg = self::getHubConfig($db, true);
        $syslogCfg = PlatformSettingsController::getSyslogConfig($db);

        $domain = trim((string)($cfg['vpnPublicDomain'] ?: self::DEFAULT_VPN_DOMAIN));
        $sstpPort = (int)($cfg['vpnSstpPort'] ?: self::DEFAULT_SSTP_PORT);
        $gatewayIp = trim((string)($cfg['vpnGatewayIp'] ?: self::DEFAULT_GATEWAY_IP));
        $subnetCidr = trim((string)($cfg['vpnSubnetCidr'] ?: self::DEFAULT_SUBNET_CIDR));
        $serverLanIp = trim((string)($cfg['serverLanIp'] ?? ''));
        $hasServerLanIp = ($serverLanIp !== '' && filter_var($serverLanIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false);
        $syslogPort = (int)($syslogCfg['syslogServerPort'] ?? 514) ?: 514;
        $profileName = self::DEFAULT_PPP_PROFILE;

        $conn = self::connectToHub($db, $input, 10, true);
        if (empty($conn['success'])) {
            return $conn;
        }

        $api = $conn['client'];
        $steps = [];
        try {
            // 1. Enable MikroTik Cloud DDNS
            $cloudDns = '';
            try {
                self::execRouterCmd($api, '/ip/cloud/set', ['=ddns-enabled=yes', '=update-time=yes']);
                $cloudRes = $api->comm('/ip/cloud/print');
                $cloudDns = trim((string)($cloudRes[0]['dns-name'] ?? ''));
                $steps[] = [
                    'key' => 'ddns',
                    'label' => 'MikroTik Cloud DDNS Enabled',
                    'ok' => true,
                    'detail' => $cloudDns !== '' ? $cloudDns : 'DDNS active (DNS propagation in progress)',
                ];
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'ddns', 'label' => 'MikroTik Cloud DDNS', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // 2. Certificates (mugdho-vpn-ca + mugdho-vpn-srv)
            try {
                self::ensureSignedCertificate($api, 'mugdho-vpn-ca', $domain, 'key-cert-sign,crl-sign', null);
                self::ensureSignedCertificate($api, 'mugdho-vpn-srv', $domain, 'tls-server', 'mugdho-vpn-ca');
                $steps[] = ['key' => 'certificates', 'label' => 'SSTP TLS Certificates (CA + Server)', 'ok' => true, 'detail' => $domain];
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'certificates', 'label' => 'SSTP TLS Certificates', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // 3. Dedicated VPN Gateway Loopback Bridge + IP (/32 avoids breaking PPP /32 routes)
            try {
                $bridgeName = 'mugdho-vpn-lo';
                $existingBridge = self::findNamedRow($api, '/interface/bridge/print', $bridgeName);
                if (!$existingBridge) {
                    self::execRouterCmd($api, '/interface/bridge/add', [
                        '=name=' . $bridgeName,
                        '=comment=Mugdho VPN Gateway Loopback',
                    ]);
                }
                self::removeMugdhoFirewallRules($api, '/ip/address', ['Mugdho VPN Gateway IP']);
                $addrRows = $api->comm('/ip/address/print');
                $addrExists = false;
                foreach (is_array($addrRows) ? $addrRows : [] as $ar) {
                    if (is_array($ar) && ($ar['address'] ?? '') === ($gatewayIp . '/32')) {
                        $addrExists = true;
                        break;
                    }
                }
                if (!$addrExists) {
                    self::execRouterCmd($api, '/ip/address/add', [
                        '=address=' . $gatewayIp . '/32',
                        '=interface=' . $bridgeName,
                        '=comment=Mugdho VPN Gateway IP',
                    ]);
                }
                $steps[] = ['key' => 'gateway_ip', 'label' => "VPN Gateway IP ({$gatewayIp}/32)", 'ok' => true, 'detail' => "Assigned on {$bridgeName}"];
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'gateway_ip', 'label' => 'VPN Gateway IP', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // 4. PPP Profile (mugdho-vpn)
            try {
                $existingProfile = self::findNamedRow($api, '/ppp/profile/print', $profileName);
                $profileFields = [
                    '=local-address=' . $gatewayIp,
                    '=only-one=yes',
                    '=use-encryption=yes',
                    '=change-tcp-mss=yes',
                ];
                if ($existingProfile && !empty($existingProfile['.id'])) {
                    try {
                        self::execRouterCmd($api, '/ppp/profile/set', array_merge(['=.id=' . $existingProfile['.id']], $profileFields));
                    } catch (\Throwable $inner) {
                        self::execRouterCmd($api, '/ppp/profile/set', [
                            '=.id=' . $existingProfile['.id'],
                            '=local-address=' . $gatewayIp,
                            '=only-one=yes',
                        ]);
                    }
                } else {
                    try {
                        self::execRouterCmd($api, '/ppp/profile/add', array_merge(['=name=' . $profileName], $profileFields));
                    } catch (\Throwable $inner) {
                        self::execRouterCmd($api, '/ppp/profile/add', [
                            '=name=' . $profileName,
                            '=local-address=' . $gatewayIp,
                            '=only-one=yes',
                        ]);
                    }
                }
                $steps[] = ['key' => 'profile', 'label' => "PPP Profile ({$profileName})", 'ok' => true, 'detail' => "Gateway {$gatewayIp}"];
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'profile', 'label' => 'PPP Profile', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // 5. SSTP Server
            $sstpOk = false;
            try {
                try {
                    self::execRouterCmd($api, '/interface/sstp-server/server/set', [
                        '=enabled=yes',
                        '=port=' . $sstpPort,
                        '=certificate=mugdho-vpn-srv',
                        '=tls-version=any',
                        '=authentication=mschap2',
                        '=default-profile=' . $profileName,
                        '=pfs=yes',
                        '=keepalive-timeout=15',
                    ]);
                } catch (\Throwable $inner) {
                    self::execRouterCmd($api, '/interface/sstp-server/server/set', [
                        '=enabled=yes',
                        '=port=' . $sstpPort,
                        '=certificate=mugdho-vpn-srv',
                        '=authentication=mschap2',
                        '=default-profile=' . $profileName,
                    ]);
                }
                $chkSstp = $api->comm('/interface/sstp-server/server/print');
                $sstpOk = (($chkSstp[0]['enabled'] ?? 'false') === 'true');
                $steps[] = ['key' => 'sstp', 'label' => "SSTP Server Enabled (:{$sstpPort})", 'ok' => $sstpOk, 'detail' => $sstpOk ? "Port {$sstpPort} active" : 'Verify certificate/permissions'];
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'sstp', 'label' => 'SSTP Server', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // 5. Firewall Filter Rules (SSTP WAN + Tenant Isolation + Optional Server <-> VPN)
            try {
                $firstFilterId = self::removeMugdhoFirewallRules($api, '/ip/firewall/filter', [
                    'Mugdho SSTP VPN',
                    'Mugdho Tenant Isolation',
                    'Mugdho Server to VPN',
                    'Mugdho VPN Routers',
                    'Mugdho Block remote ISP',
                ]);

                $cIsolation = 'Mugdho Tenant Isolation: Block ISP-to-ISP tunnel traffic';
                $cSstpPort = 'Mugdho SSTP VPN Server Port';
                self::execAddRuleBefore($api, '/ip/firewall/filter', [
                    '=chain=input',
                    '=protocol=tcp',
                    '=dst-port=' . $sstpPort,
                    '=action=accept',
                    '=comment=' . $cSstpPort,
                ], $firstFilterId, $cSstpPort);
                self::execAddRuleBefore($api, '/ip/firewall/filter', [
                    '=chain=forward',
                    '=in-interface=all-ppp',
                    '=out-interface=all-ppp',
                    '=action=drop',
                    '=comment=' . $cIsolation,
                ], $firstFilterId, $cIsolation);

                $ruleCount = 2;
                if ($hasServerLanIp) {
                    self::execRouterCmd($api, '/ip/firewall/filter/add', [
                        '=chain=forward',
                        '=src-address=' . $serverLanIp,
                        '=dst-address=' . $subnetCidr,
                        '=action=accept',
                        '=comment=Mugdho Server to VPN Routers',
                    ]);
                    self::execRouterCmd($api, '/ip/firewall/filter/add', [
                        '=chain=forward',
                        '=src-address=' . $subnetCidr,
                        '=dst-address=' . $serverLanIp,
                        '=action=accept',
                        '=comment=Mugdho VPN Routers Syslog/Reply to Server',
                    ]);
                    self::execRouterCmd($api, '/ip/firewall/filter/add', [
                        '=chain=forward',
                        '=in-interface=all-ppp',
                        '=connection-state=established,related',
                        '=action=accept',
                        '=comment=Mugdho Allow Established VPN Reply',
                    ]);
                    self::execRouterCmd($api, '/ip/firewall/filter/add', [
                        '=chain=forward',
                        '=in-interface=all-ppp',
                        '=dst-address=!' . $serverLanIp,
                        '=action=drop',
                        '=comment=Mugdho Block remote ISP tunnels from accessing Hub LAN',
                    ]);
                    $ruleCount = 6;
                }
                $steps[] = ['key' => 'firewall', 'label' => 'Firewall Isolation & SSTP Rules', 'ok' => true, 'detail' => "{$ruleCount} filter rules applied"];
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'firewall', 'label' => 'Firewall Rules', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // 6. NAT Rules (Anti-Conflict API src-nat + Tunnel Syslog dst-nat — requires Server LAN/Tunnel IP)
            if ($hasServerLanIp) {
                try {
                    self::removeMugdhoFirewallRules($api, '/ip/firewall/nat', [
                        'Mugdho API NAT',
                        'Mugdho Tunnel Syslog',
                    ]);
                    self::execRouterCmd($api, '/ip/firewall/nat/add', [
                        '=chain=srcnat',
                        '=src-address=' . $serverLanIp,
                        '=dst-address=' . $subnetCidr,
                        '=action=src-nat',
                        '=to-addresses=' . $gatewayIp,
                        '=comment=Mugdho API NAT: Avoids ISP LAN subnet collisions',
                    ]);
                    self::execRouterCmd($api, '/ip/firewall/nat/add', [
                        '=chain=dstnat',
                        '=protocol=udp',
                        '=dst-address=' . $gatewayIp,
                        '=dst-port=' . $syslogPort,
                        '=action=dst-nat',
                        '=to-addresses=' . $serverLanIp,
                        '=to-ports=' . $syslogPort,
                        '=comment=Mugdho Tunnel Syslog -> Server',
                    ]);
                    $steps[] = ['key' => 'nat', 'label' => 'Anti-Conflict NAT & Syslog Forwarding', 'ok' => true, 'detail' => "{$gatewayIp}:{$syslogPort} -> {$serverLanIp}"];
                } catch (\Throwable $e) {
                    $steps[] = ['key' => 'nat', 'label' => 'NAT & Syslog Rules', 'ok' => false, 'detail' => $e->getMessage()];
                }
            } else {
                $steps[] = [
                    'key' => 'nat',
                    'label' => 'Server LAN / Tunnel NAT Rules',
                    'ok' => true,
                    'detail' => 'Skipped (add Mugdho Server Static IP if using LAN/Tunnel IP)',
                ];
            }

            // 7. Disaster-Recovery Sync: Restore ALL existing VPN Tunnel ISP router secrets onto Hub
            try {
                $rStmt = $db->query("SELECT * FROM network_devices WHERE connection_mode = 'vpn_tunnel' AND vpn_ip IS NOT NULL AND vpn_username IS NOT NULL AND vpn_username != ''");
                $vpnRouters = $rStmt ? $rStmt->fetchAll(PDO::FETCH_ASSOC) : [];
                $totalVpn = count($vpnRouters);
                if ($totalVpn > 0) {
                    $syncedVpn = 0;
                    foreach ($vpnRouters as $vr) {
                        if (self::upsertRouterSecretOnClient($api, $vr, $gatewayIp)) {
                            $syncedVpn++;
                        }
                    }
                    $steps[] = [
                        'key' => 'secrets',
                        'label' => "ISP VPN Tunnel Secrets Synced ({$syncedVpn}/{$totalVpn})",
                        'ok' => ($syncedVpn === $totalVpn),
                        'detail' => $syncedVpn === $totalVpn
                            ? "All {$totalVpn} ISP router tunnel(s) restored"
                            : "Some router secrets failed to push",
                    ];
                } else {
                    $steps[] = [
                        'key' => 'secrets',
                        'label' => 'ISP VPN Tunnel Secrets Ready',
                        'ok' => true,
                        'detail' => 'Ready to auto-provision new ISP VPN tunnels',
                    ];
                }
            } catch (\Throwable $e) {
                $steps[] = ['key' => 'secrets', 'label' => 'ISP VPN Tunnel Secrets Sync', 'ok' => false, 'detail' => $e->getMessage()];
            }

            // Final status inspection
            $identityRes = $api->comm('/system/identity/print');
            $resourceRes = $api->comm('/system/resource/print');
            $sstpSrvRes = $api->comm('/interface/sstp-server/server/print');
            $activeRes = $api->comm('/ppp/active/print', ['?service' => 'sstp']);
            $readiness = self::inspectHubReadiness($db, $api, $cfg);

            $allOk = !in_array(false, array_column($steps, 'ok'), true);
            $identity = $identityRes[0]['name'] ?? 'MikroTik Hub';
            $version = $resourceRes[0]['version'] ?? 'Unknown';
            $sstpRow = $sstpSrvRes[0] ?? [];

            return [
                'success' => $allOk,
                'message' => $allOk
                    ? "Main MikroTik Hub '{$identity}' auto-configured successfully!"
                    : "Hub partially configured on '{$identity}'. Check failed steps below.",
                'steps' => $steps,
                'setupScript' => self::generateMainHubSetupScript($db),
                'config' => self::getHubConfig($db, false),
                'data' => [
                    'identity' => $identity,
                    'version' => $version,
                    'board' => $resourceRes[0]['board-name'] ?? '',
                    'sstpEnabled' => ($sstpRow['enabled'] ?? 'false') === 'true',
                    'sstpPort' => (int)($sstpRow['port'] ?? $sstpPort),
                    'cloudDnsName' => $cloudDns,
                    'activeTunnels' => is_array($activeRes) ? count($activeRes) : 0,
                    'isFullyConfigured' => $allOk && $readiness['isFullyConfigured'],
                    'missingComponents' => $readiness['missing'],
                ],
            ];
        } catch (\Throwable $e) {
            error_log('VpnHubService::autoConfigureHub error: ' . $e->getMessage());
            return [
                'success' => false,
                'message' => 'Failed to auto-configure Main MikroTik Hub. Ensure API user has full write permissions.',
                'steps' => $steps,
            ];
        } finally {
            if (method_exists($api, 'disconnect')) {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Globally allocate a unique static /32 VPN IP inside the configured subnet across ALL tenants.
     */
    public static function allocateStaticVpnIp(PDO $db, ?string $subnetCidr = null, ?string $gatewayIp = null, ?int $excludeDeviceId = null): string {
        self::ensureSchema($db);
        $cfg = self::getHubConfig($db, false);
        $cidr = $subnetCidr ?: $cfg['vpnSubnetCidr'];
        $gw = $gatewayIp ?: $cfg['vpnGatewayIp'];

        [$netAddr, $bitsStr] = explode('/', $cidr, 2);
        $bits = max(16, min(28, (int)$bitsStr));
        $mask = ~((1 << (32 - $bits)) - 1);
        $networkLong = ip2long($netAddr) & $mask;
        $broadcastLong = $networkLong | (~$mask & 0xFFFFFFFF);
        $gwLong = ip2long($gw);

        $used = [];
        $sql = "SELECT vpn_ip, management_ip FROM network_devices WHERE vpn_ip IS NOT NULL OR connection_mode = 'vpn_tunnel'";
        $stmt = $db->query($sql);
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            foreach ([$row['vpn_ip'] ?? null, $row['management_ip'] ?? null] as $candidate) {
                if (!empty($candidate)) {
                    $used[trim((string)$candidate)] = true;
                }
            }
        }
        if ($excludeDeviceId) {
            $curStmt = $db->prepare("SELECT vpn_ip FROM network_devices WHERE network_device_id = :id LIMIT 1");
            $curStmt->execute(['id' => $excludeDeviceId]);
            $curIp = trim((string)($curStmt->fetchColumn() ?: ''));
            if ($curIp !== '' && self::ipInCidr($curIp, $cidr)) {
                return $curIp;
            }
        }

        for ($ipLong = $networkLong + 2; $ipLong < $broadcastLong; $ipLong++) {
            if ($ipLong === $gwLong) continue;
            $lastOctet = $ipLong & 0xFF;
            // Skip .0 and .255 inside /16-/22 pools for cleaner point-to-point readability
            if ($lastOctet === 0 || $lastOctet === 255) continue;
            $ipStr = long2ip($ipLong);
            if (!isset($used[$ipStr])) {
                return $ipStr;
            }
        }

        throw new \RuntimeException('VPN IP address pool exhausted. Expand the VPN subnet CIDR in SaaS Settings.');
    }

    /**
     * Allocate a unique, non-default TCP port across network_devices (used for random API & Remote Winbox ports).
     */
    public static function allocateUniquePort(PDO $db, int $min = 18000, int $max = 34999, ?int $excludeDeviceId = null): int {
        self::ensureSchema($db);
        $reserved = [
            80 => true, 443 => true, 22 => true, 23 => true, 21 => true,
            8291 => true, 8728 => true, 8729 => true, 8443 => true, 60000 => true, 8000 => true,
        ];
        $stmt = $db->query("SELECT network_device_id, management_port, winbox_port, remote_winbox_port FROM network_devices");
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $did = (int)($row['network_device_id'] ?? 0);
            foreach (['management_port', 'winbox_port'] as $col) {
                if (!empty($row[$col])) {
                    $reserved[(int)$row[$col]] = true;
                }
            }
            if (!empty($row['remote_winbox_port']) && $did !== (int)$excludeDeviceId) {
                $reserved[(int)$row['remote_winbox_port']] = true;
            }
        }

        for ($attempt = 0; $attempt < 250; $attempt++) {
            $candidate = random_int($min, $max);
            if (!isset($reserved[$candidate])) {
                return $candidate;
            }
        }
        for ($candidate = $min; $candidate <= $max; $candidate++) {
            if (!isset($reserved[$candidate])) {
                return $candidate;
            }
        }
        throw new \RuntimeException("No available port in range {$min}-{$max}");
    }

    /**
     * Generate a clean deterministic-but-unique VPN username & strong secret per router.
     */
    public static function generateRouterVpnCredentials(int $tenantId, string $deviceCode, int $deviceId = 0): array {
        $suffix = $deviceId > 0 ? (string)$deviceId : substr(bin2hex(random_bytes(3)), 0, 5);
        $safeCode = preg_replace('/[^a-zA-Z0-9]/', '', $deviceCode);
        $username = strtolower("mugdho_t{$tenantId}_" . ($safeCode !== '' ? $safeCode : $suffix));
        $password = bin2hex(random_bytes(10));
        return [
            'username' => substr($username, 0, 48),
            'password' => $password,
        ];
    }

    /**
     * Generate an unpredictable MikroTik API username: mugdho_ + 6-12 random letters & digits.
     */
    public static function generateAutoApiUsername(): string {
        $letters = 'abcdefghijklmnopqrstuvwxyz';
        $digits = '0123456789';
        $all = $letters . $digits;
        $length = random_int(8, 10);
        $chars = [
            $letters[random_int(0, strlen($letters) - 1)],
            $digits[random_int(0, strlen($digits) - 1)],
        ];
        for ($i = 2; $i < $length; $i++) {
            $chars[] = $all[random_int(0, strlen($all) - 1)];
        }
        shuffle($chars);
        return 'mugdho_' . implode('', $chars);
    }

    /**
     * Push or update a single ISP router's PPP secret onto an active Main Hub client connection.
     */
    private static function upsertRouterSecretOnClient(object $api, array $router, string $gatewayIp): bool {
        $vpnIp = trim((string)($router['vpn_ip'] ?? ''));
        $vpnUser = trim((string)($router['vpn_username'] ?? ''));
        $vpnPass = self::decryptSecret($router['vpn_password'] ?? '');
        if ($vpnIp === '' || $vpnUser === '' || $vpnPass === '') {
            return false;
        }

        $profileName = self::DEFAULT_PPP_PROFILE;
        $tenantId = (int)($router['tenant_id'] ?? 0);
        $deviceId = (int)($router['network_device_id'] ?? 0);
        $deviceName = preg_replace('/[^\w\s\-#.]/u', '', (string)($router['device_name'] ?? 'Router'));
        $comment = "Mugdho ISP #{$tenantId} | {$deviceName} (#{$deviceId})";

        $existing = self::findNamedRow($api, '/ppp/secret/print', $vpnUser);
        if ($existing && !empty($existing['.id'])) {
            self::execRouterCmd($api, '/ppp/secret/set', [
                '=.id=' . $existing['.id'],
                '=password=' . $vpnPass,
                '=service=sstp',
                '=profile=' . $profileName,
                '=local-address=' . $gatewayIp,
                '=remote-address=' . $vpnIp,
                '=disabled=no',
                '=comment=' . $comment,
            ]);
        } else {
            self::execRouterCmd($api, '/ppp/secret/add', [
                '=name=' . $vpnUser,
                '=password=' . $vpnPass,
                '=service=sstp',
                '=profile=' . $profileName,
                '=local-address=' . $gatewayIp,
                '=remote-address=' . $vpnIp,
                '=disabled=no',
                '=comment=' . $comment,
            ]);
        }
        return true;
    }

    /**
     * Create or update a /ppp/secret entry with static remote-address on the Main MikroTik Hub.
     */
    public static function provisionSecretOnHub(PDO $db, array $router): array {
        $cfg = self::getHubConfig($db, true);
        if (empty($cfg['enabled']) || empty($cfg['hubHost']) || empty($cfg['hubUsername'])) {
            return [
                'provisioned' => false,
                'reason' => 'hub_not_configured',
                'message' => 'Static VPN IP reserved locally. Configure and enable Main MikroTik VPN Hub in SaaS Settings to auto-push PPP secrets.',
            ];
        }

        $vpnIp = trim((string)($router['vpn_ip'] ?? ''));
        $vpnUser = trim((string)($router['vpn_username'] ?? ''));
        $vpnPass = self::decryptSecret($router['vpn_password'] ?? '');
        if ($vpnIp === '' || $vpnUser === '' || $vpnPass === '') {
            return ['provisioned' => false, 'reason' => 'missing_credentials', 'message' => 'Router VPN credentials are incomplete.'];
        }

        $conn = self::connectToHub($db);
        if (!$conn['success']) {
            return ['provisioned' => false, 'reason' => 'hub_unreachable', 'message' => $conn['message']];
        }

        $api = $conn['client'];
        $gatewayIp = $cfg['vpnGatewayIp'];
        $profileName = self::DEFAULT_PPP_PROFILE;

        try {
            $existingProfile = self::findNamedRow($api, '/ppp/profile/print', $profileName);
            if (!$existingProfile) {
                self::execRouterCmd($api, '/ppp/profile/add', [
                    '=name=' . $profileName,
                    '=local-address=' . $gatewayIp,
                    '=only-one=yes',
                    '=use-encryption=yes',
                    '=change-tcp-mss=yes',
                ]);
            }

            self::upsertRouterSecretOnClient($api, $router, $gatewayIp);

            return [
                'provisioned' => true,
                'message' => "SSTP secret '{$vpnUser}' ({$vpnIp}) synced to Main MikroTik Hub.",
            ];
        } catch (\Throwable $e) {
            error_log('VpnHubService::provisionSecretOnHub error: ' . $e->getMessage());
            return ['provisioned' => false, 'reason' => 'api_error', 'message' => 'Failed to push VPN secret to Main MikroTik Hub.'];
        } finally {
            if (method_exists($api, 'disconnect')) {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Remove a router's PPP secret & kick any live SSTP session when deleted or moved back to Direct IP.
     */
    public static function removeSecretFromHub(PDO $db, ?string $vpnUsername, ?int $deviceId = null): void {
        $user = trim((string)$vpnUsername);
        if ($user === '' && !$deviceId) return;

        $cfg = self::getHubConfig($db, false);
        if (empty($cfg['enabled']) || empty($cfg['hubHost'])) return;

        $conn = self::connectToHub($db);
        if (!$conn['success']) return;

        $api = $conn['client'];
        try {
            if ($user !== '') {
                $active = $api->comm('/ppp/active/print', ['?name' => $user]);
                foreach ($active ?: [] as $row) {
                    if (!empty($row['.id'])) {
                        $api->comm('/ppp/active/remove', ['=.id=' . $row['.id']]);
                    }
                }
                $secrets = $api->comm('/ppp/secret/print', ['?name' => $user]);
                foreach ($secrets ?: [] as $row) {
                    if (!empty($row['.id'])) {
                        $api->comm('/ppp/secret/remove', ['=.id=' . $row['.id']]);
                    }
                }
            }
            if ($deviceId) {
                self::removeMugdhoFirewallRules($api, '/ip/firewall/nat', [
                    "Mugdho Winbox FWD #{$deviceId}",
                    "Mugdho Winbox SNAT #{$deviceId}",
                ], true);
                self::removeMugdhoFirewallRules($api, '/ip/firewall/filter', [
                    "Mugdho Winbox Allow #{$deviceId}",
                ], true);
                try {
                    $db->prepare("UPDATE network_devices SET remote_winbox_port = NULL WHERE network_device_id = :id")
                       ->execute(['id' => $deviceId]);
                } catch (\Throwable $ignored) {}
            }
        } catch (\Throwable $e) {
            error_log('VpnHubService::removeSecretFromHub error: ' . $e->getMessage());
        } finally {
            if (method_exists($api, 'disconnect')) {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Get or provision Remote Winbox access for a router.
     * When $forceSync is false and a port is already assigned in DB, returns immediately from DB without
     * logging into the remote router or Main MikroTik Hub. Pass $forceSync = true to re-sync firewall/NAT rules.
     */
    public static function openRemoteWinbox(PDO $db, array $router, bool $forceSync = false): array {
        self::ensureSchema($db);
        $routerId = (int)($router['network_device_id'] ?? 0);
        $mode = strtolower(trim((string)($router['connection_mode'] ?? 'direct')));
        $apiUser = trim((string)($router['api_username'] ?? '')) ?: 'admin';
        $apiPass = (string)($router['api_password'] ?? '');

        if ($mode !== 'vpn_tunnel') {
            $storedPort = !empty($router['winbox_port']) ? (int)$router['winbox_port'] : 0;
            $winboxPort = $storedPort > 0 ? $storedPort : 8291;
            $syncedNow = false;
            if ($forceSync || $storedPort <= 0) {
                $rApi = MikrotikSyncService::connect($router, 3, true);
                if ($rApi) {
                    $detected = MikrotikSyncService::syncWinboxPort($rApi, $router, true);
                    if ($detected) {
                        $winboxPort = $detected;
                    }
                    $syncedNow = true;
                    try { $rApi->disconnect(); } catch (\Throwable $ignored) {}
                }
            }
            $host = trim((string)($router['dns_name'] ?: $router['management_ip']));
            return [
                'success' => true,
                'mode' => 'direct',
                'connectAddress' => "{$host}:{$winboxPort}",
                'fallbackAddress' => trim((string)$router['management_ip']) . ":{$winboxPort}",
                'host' => $host,
                'hubIp' => trim((string)$router['management_ip']),
                'publicPort' => $winboxPort,
                'routerWinboxPort' => $winboxPort,
                'username' => $apiUser,
                'password' => $apiPass,
                'isOpen' => true,
                'cachedFromDb' => !$syncedNow,
                'message' => $forceSync
                    ? "Direct Winbox port synced at {$host}:{$winboxPort}"
                    : "Direct Winbox address ready at {$host}:{$winboxPort}",
            ];
        }

        $cfg = self::getHubConfig($db, false);
        if (empty($cfg['enabled']) || empty($cfg['hubHost'])) {
            return ['success' => false, 'message' => 'Main MikroTik VPN Hub is not enabled in SaaS Settings.'];
        }
        $vpnIp = trim((string)($router['vpn_ip'] ?? $router['management_ip'] ?? ''));
        if ($vpnIp === '') {
            return ['success' => false, 'message' => 'Router has no assigned VPN tunnel IP.'];
        }

        $gatewayIp = $cfg['vpnGatewayIp'];
        $domain = $cfg['vpnPublicDomain'];
        $winboxPort = (int)($router['winbox_port'] ?: 8291);
        $assignedPublicPort = !empty($router['remote_winbox_port']) ? (int)$router['remote_winbox_port'] : 0;

        // Return assigned port directly from database unless first-time setup or explicit Sync was requested
        if (!$forceSync && $assignedPublicPort >= 1 && $assignedPublicPort <= 65535) {
            return [
                'success' => true,
                'mode' => 'vpn_tunnel',
                'connectAddress' => "{$domain}:{$assignedPublicPort}",
                'host' => $domain,
                'publicPort' => $assignedPublicPort,
                'routerWinboxPort' => $winboxPort,
                'username' => $apiUser,
                'password' => $apiPass,
                'isOpen' => true,
                'cachedFromDb' => true,
                'message' => "Assigned Winbox address: {$domain}:{$assignedPublicPort}",
            ];
        }

        // 1. Connect to remote ISP router via SSTP VPN to ensure Winbox service + firewall allow + detect exact Winbox port
        $rApi = MikrotikSyncService::connect($router, 4, true);
        if ($rApi) {
            try {
                $winboxSvc = self::findNamedRow($rApi, '/ip/service/print', 'winbox');
                if ($winboxSvc) {
                    if (!empty($winboxSvc['port'])) {
                        $winboxPort = (int)$winboxSvc['port'];
                    }
                    $setParams = ['=.id=' . $winboxSvc['.id']];
                    $needsUpdate = false;
                    if (($winboxSvc['disabled'] ?? 'false') === 'true') {
                        $setParams[] = '=disabled=no';
                        $needsUpdate = true;
                    }
                    // If ISP restricted /ip/service winbox addresses, ensure Hub gateway IP is allowed without clearing existing IPs
                    $allowedAddr = trim((string)($winboxSvc['address'] ?? ''));
                    if ($allowedAddr !== '') {
                        $addrParts = array_values(array_filter(array_map('trim', explode(',', $allowedAddr))));
                        if (!in_array($gatewayIp, $addrParts, true) && !in_array($gatewayIp . '/32', $addrParts, true)) {
                            $addrParts[] = $gatewayIp . '/32';
                            $setParams[] = '=address=' . implode(',', $addrParts);
                            $needsUpdate = true;
                        }
                    }
                    if ($needsUpdate) {
                        try {
                            self::execRouterCmd($rApi, '/ip/service/set', $setParams);
                        } catch (\Throwable $ignored) {}
                    }
                }
                $db->prepare("UPDATE network_devices SET winbox_port = :wp WHERE network_device_id = :id")
                   ->execute(['wp' => $winboxPort, 'id' => $routerId]);

                // Ensure Mugdho VPN Winbox Allow firewall rule exists at top static position on the remote router
                $firstId = self::removeMugdhoFirewallRules($rApi, '/ip/firewall/filter', ['Mugdho VPN Winbox Allow'], true);
                $namedTunnel = self::findNamedRow($rApi, '/interface/sstp-client/print', 'mugdho-vpn-uplink');
                $hasNamedTunnel = is_array($namedTunnel) && (($namedTunnel['disabled'] ?? 'false') !== 'true');
                $wbComment = 'Mugdho VPN Winbox Allow';
                $wbRule = [
                    '=chain=input',
                    '=src-address=' . $gatewayIp,
                    '=protocol=tcp',
                    '=dst-port=' . $winboxPort,
                    '=action=accept',
                    '=comment=' . $wbComment,
                ];
                if ($hasNamedTunnel) {
                    $wbRule[] = '=in-interface=mugdho-vpn-uplink';
                }
                self::execAddRuleBefore($rApi, '/ip/firewall/filter', $wbRule, $firstId, $wbComment);
            } catch (\Throwable $e) {
                error_log("openRemoteWinbox remote check non-fatal: " . $e->getMessage());
            } finally {
                try { $rApi->disconnect(); } catch (\Throwable $ignored) {}
            }
        }

        // 2. Allocate/reuse unique public Hub port and open NAT + established reply rule on Main MikroTik Hub
        $publicPort = !empty($router['remote_winbox_port'])
            ? (int)$router['remote_winbox_port']
            : self::allocateUniquePort($db, 35000, 54999, $routerId);

        $conn = self::connectToHub($db, null, 6);
        if (!$conn['success']) {
            return $conn;
        }
        $hubApi = $conn['client'];
        try {
            // Ensure established VPN return traffic & incoming Winbox dstnat forward traffic are placed above all Hub drop rules
            $winboxFilterComment = "Mugdho Winbox Allow #{$routerId}";
            $estComment = 'Mugdho Allow Established VPN Reply';
            $firstFilterId = self::removeMugdhoFirewallRules($hubApi, '/ip/firewall/filter', [$winboxFilterComment, $estComment], true);

            $estParams = [
                '=chain=forward',
                '=in-interface=all-ppp',
                '=connection-state=established,related',
                '=action=accept',
                '=comment=' . $estComment,
            ];
            self::execAddRuleBefore($hubApi, '/ip/firewall/filter', $estParams, $firstFilterId, $estComment);

            $winboxFilterParams = [
                '=chain=forward',
                '=protocol=tcp',
                '=dst-address=' . $vpnIp,
                '=dst-port=' . $winboxPort,
                '=connection-nat-state=dstnat',
                '=action=accept',
                '=comment=' . $winboxFilterComment,
            ];
            try {
                self::execAddRuleBefore($hubApi, '/ip/firewall/filter', $winboxFilterParams, $firstFilterId, $winboxFilterComment);
            } catch (\Throwable $fallbackErr) {
                self::execAddRuleBefore($hubApi, '/ip/firewall/filter', [
                    '=chain=forward',
                    '=in-interface=!all-ppp',
                    '=protocol=tcp',
                    '=dst-address=' . $vpnIp,
                    '=dst-port=' . $winboxPort,
                    '=action=accept',
                    '=comment=' . $winboxFilterComment,
                ], $firstFilterId, $winboxFilterComment);
            }

            $fwdComment = "Mugdho Winbox FWD #{$routerId}";
            $snatComment = "Mugdho Winbox SNAT #{$routerId}";
            $firstNatId = self::removeMugdhoFirewallRules($hubApi, '/ip/firewall/nat', [$fwdComment, $snatComment], true);

            self::execAddRuleBefore($hubApi, '/ip/firewall/nat', [
                '=chain=dstnat',
                '=protocol=tcp',
                '=dst-address-type=local',
                '=dst-address=!' . $gatewayIp,
                '=dst-port=' . $publicPort,
                '=action=dst-nat',
                '=to-addresses=' . $vpnIp,
                '=to-ports=' . $winboxPort,
                '=comment=' . $fwdComment,
            ], $firstNatId, $fwdComment);
            self::execAddRuleBefore($hubApi, '/ip/firewall/nat', [
                '=chain=srcnat',
                '=protocol=tcp',
                '=dst-address=' . $vpnIp,
                '=dst-port=' . $winboxPort,
                '=action=src-nat',
                '=to-addresses=' . $gatewayIp,
                '=comment=' . $snatComment,
            ], $firstNatId, $snatComment);

            $db->prepare("UPDATE network_devices SET remote_winbox_port = :rwp WHERE network_device_id = :id")
               ->execute(['rwp' => $publicPort, 'id' => $routerId]);

            return [
                'success' => true,
                'mode' => 'vpn_tunnel',
                'connectAddress' => "{$domain}:{$publicPort}",
                'host' => $domain,
                'publicPort' => $publicPort,
                'routerWinboxPort' => $winboxPort,
                'username' => $apiUser,
                'password' => $apiPass,
                'isOpen' => true,
                'cachedFromDb' => false,
                'routerReachable' => (bool)$rApi,
                'message' => $rApi
                    ? ($forceSync
                        ? "Winbox rules synced! Connect using {$domain}:{$publicPort}"
                        : "Remote Winbox opened! Connect using {$domain}:{$publicPort}")
                    : "Hub port {$publicPort} mapped. Ensure router VPN tunnel is online.",
            ];
        } catch (\Throwable $e) {
            error_log('VpnHubService::openRemoteWinbox error: ' . $e->getMessage());
            return ['success' => false, 'message' => 'Failed to open Remote Winbox port cleanly. Please verify VPN Hub status and try again.'];
        } finally {
            if (method_exists($hubApi, 'disconnect')) {
                try { $hubApi->disconnect(); } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Close Remote Winbox port-forward NAT rules for a router cleanly on the Main MikroTik Hub.
     */
    public static function closeRemoteWinbox(PDO $db, array $router): array {
        self::ensureSchema($db);
        $routerId = (int)($router['network_device_id'] ?? 0);
        if (($router['connection_mode'] ?? 'direct') === 'vpn_tunnel' && $routerId > 0) {
            $conn = self::connectToHub($db, null, 5);
            if (!empty($conn['success'])) {
                $hubApi = $conn['client'];
                try {
                    self::removeMugdhoFirewallRules($hubApi, '/ip/firewall/nat', [
                        "Mugdho Winbox FWD #{$routerId}",
                        "Mugdho Winbox SNAT #{$routerId}",
                    ], true);
                    self::removeMugdhoFirewallRules($hubApi, '/ip/firewall/filter', [
                        "Mugdho Winbox Allow #{$routerId}",
                    ], true);
                } catch (\Throwable $ignored) {
                } finally {
                    if (method_exists($hubApi, 'disconnect')) {
                        try { $hubApi->disconnect(); } catch (\Throwable $ignored) {}
                    }
                }
            }
            $db->prepare("UPDATE network_devices SET remote_winbox_port = NULL WHERE network_device_id = :id")
               ->execute(['id' => $routerId]);
        }
        return ['success' => true, 'isOpen' => false, 'message' => 'Remote Winbox port closed on Main Hub.'];
    }

    /**
     * Automatically configure dst-nat, masquerade return-NAT, and forward firewall rules on an ISP's
     * MikroTik router so the SaaS server can reach a private-IP OLT through the router's VPN tunnel / IP.
     */
    public static function provisionOltRouterForward(PDO $db, array $oltRow, ?array $parentRouter = null): array {
        self::ensureSchema($db);
        $oltId = (int)($oltRow['network_device_id'] ?? 0);
        $parentRouterId = (int)($oltRow['parent_router_id'] ?? 0);
        $targetLanIp = trim((string)($oltRow['target_lan_ip'] ?? ''));
        $targetLanPort = (int)($oltRow['target_lan_port'] ?? 0);
        $forwardedPort = (int)(!empty($oltRow['web_port']) ? $oltRow['web_port'] : ($oltRow['management_port'] ?? 0));

        if ($oltId <= 0 || $parentRouterId <= 0 || $targetLanIp === '' || $targetLanPort <= 0 || $forwardedPort <= 0) {
            return ['provisioned' => false, 'message' => 'Incomplete OLT router forwarding parameters.'];
        }

        if ($parentRouter === null) {
            $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid AND tenant_id = :tid LIMIT 1");
            $rStmt->execute(['rid' => $parentRouterId, 'tid' => (int)$oltRow['tenant_id']]);
            $parentRouter = $rStmt->fetch(PDO::FETCH_ASSOC) ?: null;
        }
        if (!$parentRouter) {
            return ['provisioned' => false, 'message' => 'Parent ISP router not found.'];
        }

        $rApi = MikrotikSyncService::connect($parentRouter, 5, true);
        if (!$rApi) {
            return [
                'provisioned' => false,
                'message' => "Saved OLT, but ISP router '{$parentRouter['device_name']}' is currently unreachable via API. Re-sync router NAT once the router is online.",
            ];
        }

        try {
            $routerMode = strtolower(trim((string)($parentRouter['connection_mode'] ?? 'direct')));
            $routerReachableIp = ($routerMode === 'vpn_tunnel' && !empty($parentRouter['vpn_ip']))
                ? trim((string)$parentRouter['vpn_ip'])
                : trim((string)$parentRouter['management_ip']);

            $cfg = self::getHubConfig($db, false);
            $gatewayIp = trim((string)($cfg['vpnGatewayIp'] ?? self::DEFAULT_GATEWAY_IP));

            $namedTunnel = ($routerMode === 'vpn_tunnel')
                ? self::findNamedRow($rApi, '/interface/sstp-client/print', 'mugdho-vpn-uplink')
                : null;
            $hasNamedTunnel = is_array($namedTunnel) && (($namedTunnel['disabled'] ?? 'false') !== 'true');

            $fwdComment = "Mugdho OLT FWD #{$oltId}";
            $snatComment = "Mugdho OLT SNAT #{$oltId}";
            $filterComment = "Mugdho OLT Allow #{$oltId}";

            $firstNatId = self::removeMugdhoFirewallRules($rApi, '/ip/firewall/nat', [$fwdComment, $snatComment], true);
            $dstNatParams = [
                '=chain=dstnat',
                '=protocol=tcp',
                '=dst-port=' . $forwardedPort,
                '=action=dst-nat',
                '=to-addresses=' . $targetLanIp,
                '=to-ports=' . $targetLanPort,
                '=comment=' . $fwdComment,
            ];
            if ($hasNamedTunnel) {
                $dstNatParams[] = '=in-interface=mugdho-vpn-uplink';
            } elseif ($routerReachableIp !== '') {
                $dstNatParams[] = '=dst-address=' . $routerReachableIp;
            }
            self::execAddRuleBefore($rApi, '/ip/firewall/nat', $dstNatParams, $firstNatId, $fwdComment);

            $srcNatParams = [
                '=chain=srcnat',
                '=protocol=tcp',
                '=dst-address=' . $targetLanIp,
                '=dst-port=' . $targetLanPort,
                '=action=masquerade',
                '=comment=' . $snatComment,
            ];
            if ($routerMode === 'vpn_tunnel' && $gatewayIp !== '') {
                $srcNatParams[] = '=src-address=' . $gatewayIp;
            }
            self::execAddRuleBefore($rApi, '/ip/firewall/nat', $srcNatParams, $firstNatId, $snatComment);

            // Ensure router forward firewall does not drop dst-natted OLT packets
            $firstFilterId = self::removeMugdhoFirewallRules($rApi, '/ip/firewall/filter', [$filterComment], true);
            $filterParams = [
                '=chain=forward',
                '=protocol=tcp',
                '=dst-address=' . $targetLanIp,
                '=dst-port=' . $targetLanPort,
                '=connection-nat-state=dstnat',
                '=action=accept',
                '=comment=' . $filterComment,
            ];
            if ($hasNamedTunnel) {
                $filterParams[] = '=in-interface=mugdho-vpn-uplink';
            }
            try {
                self::execAddRuleBefore($rApi, '/ip/firewall/filter', $filterParams, $firstFilterId, $filterComment);
            } catch (\Throwable $fallbackErr) {
                $basicFilter = [
                    '=chain=forward',
                    '=protocol=tcp',
                    '=dst-address=' . $targetLanIp,
                    '=dst-port=' . $targetLanPort,
                    '=action=accept',
                    '=comment=' . $filterComment,
                ];
                if ($hasNamedTunnel) {
                    $basicFilter[] = '=in-interface=mugdho-vpn-uplink';
                }
                self::execAddRuleBefore($rApi, '/ip/firewall/filter', $basicFilter, $firstFilterId, $filterComment);
            }

            return [
                'provisioned' => true,
                'forwardedIp' => $routerReachableIp,
                'forwardedPort' => $forwardedPort,
                'message' => "Auto-configured port forward on '{$parentRouter['device_name']}' ({$routerReachableIp}:{$forwardedPort} -> {$targetLanIp}:{$targetLanPort}).",
            ];
        } catch (\Throwable $e) {
            error_log("VpnHubService::provisionOltRouterForward error for OLT #{$oltId}: " . $e->getMessage());
            return [
                'provisioned' => false,
                'message' => 'Failed to write port-forward rules to ISP router. Please check router API permissions and try Sync Router NAT.',
            ];
        } finally {
            try { $rApi->disconnect(); } catch (\Throwable $ignored) {}
        }
    }

    /**
     * Remove auto-provisioned OLT NAT & firewall rules from the parent ISP MikroTik router.
     */
    public static function removeOltRouterForward(PDO $db, int $oltId, int $parentRouterId): void {
        if ($oltId <= 0 || $parentRouterId <= 0) return;
        $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid LIMIT 1");
        $stmt->execute(['rid' => $parentRouterId]);
        $parentRouter = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$parentRouter) return;

        $rApi = MikrotikSyncService::connect($parentRouter, 4, true);
        if (!$rApi) return;

        try {
            self::removeMugdhoFirewallRules($rApi, '/ip/firewall/nat', [
                "Mugdho OLT FWD #{$oltId}",
                "Mugdho OLT SNAT #{$oltId}",
            ], true);
            self::removeMugdhoFirewallRules($rApi, '/ip/firewall/filter', [
                "Mugdho OLT Allow #{$oltId}",
            ], true);
        } catch (\Throwable $ignored) {
        } finally {
            try { $rApi->disconnect(); } catch (\Throwable $ignored) {}
        }
    }

    /**
     * Test whether a parent ISP MikroTik router can reach a LAN OLT IP via RouterOS /ping.
     */
    public static function testLanPingViaRouter(array $parentRouter, string $targetLanIp): array {
        $rApi = MikrotikSyncService::connect($parentRouter, 4, true);
        if (!$rApi) {
            return [
                'success' => false,
                'status' => 'offline',
                'message' => "ISP router '{$parentRouter['device_name']}' is currently unreachable via VPN/API.",
            ];
        }
        try {
            $res = self::execRouterCmd($rApi, '/ping', [
                '=address=' . $targetLanIp,
                '=count=2',
            ]);
            $received = 0;
            $avgRtt = null;
            if (is_array($res)) {
                foreach ($res as $row) {
                    if (!is_array($row)) continue;
                    if (isset($row['received']) && (int)$row['received'] > $received) {
                        $received = (int)$row['received'];
                    }
                    if (!empty($row['time']) && preg_match('/(\d+(?:\.\d+)?)\s*ms/i', (string)$row['time'], $m)) {
                        $avgRtt = (float)$m[1];
                    }
                    if (!empty($row['avg-rtt']) && preg_match('/(\d+(?:\.\d+)?)\s*ms/i', (string)$row['avg-rtt'], $m)) {
                        $avgRtt = (float)$m[1];
                    }
                }
            }
            if ($received > 0) {
                $rttText = $avgRtt !== null ? " ({$avgRtt} ms)" : '';
                return [
                    'success' => true,
                    'status' => 'online',
                    'latencyMs' => $avgRtt,
                    'message' => "Router '{$parentRouter['device_name']}' reached OLT {$targetLanIp} on LAN{$rttText}! Save to auto-configure port forwarding.",
                ];
            }
            return [
                'success' => false,
                'status' => 'offline',
                'message' => "Router '{$parentRouter['device_name']}' is online, but OLT at {$targetLanIp} did not reply to LAN ping.",
            ];
        } catch (\Throwable $e) {
            return [
                'success' => false,
                'status' => 'error',
                'message' => "Connected to router '{$parentRouter['device_name']}', but LAN ping failed.",
            ];
        } finally {
            try { $rApi->disconnect(); } catch (\Throwable $ignored) {}
        }
    }

    /**
     * Check live SSTP tunnel connection status for a specific router on the Main MikroTik Hub.
     */
    public static function getTunnelStatus(PDO $db, ?string $vpnUsername): array {
        $user = trim((string)$vpnUsername);
        if ($user === '') {
            return ['success' => false, 'connected' => false, 'message' => 'No VPN tunnel configured for this router.'];
        }

        $conn = self::connectToHub($db);
        if (!$conn['success']) {
            return ['success' => false, 'connected' => false, 'message' => $conn['message']];
        }

        $api = $conn['client'];
        try {
            $active = $api->comm('/ppp/active/print', ['?name' => $user]);
            if (!empty($active) && isset($active[0])) {
                $sess = $active[0];
                return [
                    'success' => true,
                    'connected' => true,
                    'data' => [
                        'address' => $sess['address'] ?? null,
                        'callerId' => $sess['caller-id'] ?? null,
                        'uptime' => $sess['uptime'] ?? null,
                        'encoding' => $sess['encoding'] ?? null,
                        'service' => $sess['service'] ?? 'sstp',
                    ],
                ];
            }
            return [
                'success' => true,
                'connected' => false,
                'message' => 'Tunnel is currently offline. Run the SSTP setup script on the remote ISP MikroTik.',
            ];
        } catch (\Throwable $e) {
            error_log('VpnHubService::getTunnelStatus error: ' . $e->getMessage());
            return ['success' => false, 'connected' => false, 'message' => 'Failed to query Main MikroTik tunnel status.'];
        } finally {
            if (method_exists($api, 'disconnect')) {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * RouterOS v7 Terminal setup script for the SaaS operator's Main MikroTik Hub.
     */
    public static function generateMainHubSetupScript(PDO $db, ?array $override = null): string {
        $cfg = self::getHubConfig($db, false);
        $syslogCfg = PlatformSettingsController::getSyslogConfig($db);

        $domain = trim((string)($override['vpnPublicDomain'] ?? $cfg['vpnPublicDomain'])) ?: self::DEFAULT_VPN_DOMAIN;
        $sstpPort = (int)($override['vpnSstpPort'] ?? $cfg['vpnSstpPort']) ?: self::DEFAULT_SSTP_PORT;
        $gatewayIp = trim((string)($override['vpnGatewayIp'] ?? $cfg['vpnGatewayIp'])) ?: self::DEFAULT_GATEWAY_IP;
        $subnetCidr = trim((string)($override['vpnSubnetCidr'] ?? $cfg['vpnSubnetCidr'])) ?: self::DEFAULT_SUBNET_CIDR;
        $serverLanIp = trim((string)($override['serverLanIp'] ?? $cfg['serverLanIp'])) ?: '192.168.88.10';
        $syslogPort = (int)($syslogCfg['syslogServerPort'] ?? 514) ?: 514;
        $profileName = self::DEFAULT_PPP_PROFILE;

        return <<<ROUTEROS
# =====================================================================
# Mugdho ISP SaaS - Main MikroTik Hub Setup Script (RouterOS v7 Stable)
# Role: Central SSTP Concentrator + Anti-Conflict NAT + Tenant Isolation
# =====================================================================

# 1. Enable MikroTik Cloud DDNS (Point Cloudflare CNAME {$domain} -> your xxxxx.sn.mynetname.net [DNS Only])
/ip cloud set ddns-enabled=yes update-time=yes

# 2. Generate Self-Signed TLS Certificate for SSTP Server (idempotent)
/certificate
:if ([:len [find name="mugdho-vpn-ca"]] = 0) do={
  add name=mugdho-vpn-ca common-name="{$domain}" key-usage=key-cert-sign,crl-sign days-valid=3650
  sign mugdho-vpn-ca
  :delay 3s
}
:if ([:len [find name="mugdho-vpn-srv"]] = 0) do={
  add name=mugdho-vpn-srv common-name="{$domain}" days-valid=3650 key-usage=tls-server
  sign mugdho-vpn-srv ca=mugdho-vpn-ca
  :delay 3s
}

# 3. Create Static-IP PPP Profile (only-one=yes clears ghost sessions cleanly)
/ppp profile
:if ([:len [find name="{$profileName}"]] = 0) do={
  add name={$profileName} local-address={$gatewayIp} only-one=yes use-encryption=yes change-tcp-mss=yes
} else={
  set [find name="{$profileName}"] local-address={$gatewayIp} only-one=yes use-encryption=yes change-tcp-mss=yes
}

# 4. Enable SSTP Server on custom port {$sstpPort} (avoids conflict with 80/443 web forward)
# tls-version=any ensures BOTH RouterOS v6 & v7 remote ISP routers connect cleanly
/interface sstp-server server
set enabled=yes port={$sstpPort} certificate=mugdho-vpn-srv tls-version=any authentication=mschap2 default-profile={$profileName} pfs=yes keepalive-timeout=15

# 5. Firewall Security: Allow SSTP WAN Input + Block ISP-to-ISP Cross-Access
/ip firewall filter
:do { remove [find comment~"Mugdho (SSTP VPN|Tenant Isolation|Server to VPN|VPN Routers|Block remote ISP)"] } on-error={}
:if ([:len [/ip firewall filter find]] > 0) do={ /ip firewall filter add chain=input protocol=tcp dst-port={$sstpPort} action=accept place-before=([/ip firewall filter find]->0) comment="Mugdho SSTP VPN Server Port"; /ip firewall filter add chain=forward in-interface=all-ppp out-interface=all-ppp action=drop place-before=([/ip firewall filter find]->0) comment="Mugdho Tenant Isolation: Block ISP-to-ISP tunnel traffic" } else={ /ip firewall filter add chain=input protocol=tcp dst-port={$sstpPort} action=accept comment="Mugdho SSTP VPN Server Port"; /ip firewall filter add chain=forward in-interface=all-ppp out-interface=all-ppp action=drop comment="Mugdho Tenant Isolation: Block ISP-to-ISP tunnel traffic" }
add chain=forward src-address={$serverLanIp} dst-address={$subnetCidr} action=accept comment="Mugdho Server to VPN Routers"
add chain=forward src-address={$subnetCidr} dst-address={$serverLanIp} action=accept comment="Mugdho VPN Routers Syslog/Reply to Server"
add chain=forward in-interface=all-ppp dst-address=!{$serverLanIp} action=drop comment="Mugdho Block remote ISP tunnels from accessing Hub LAN"

# 6. Zero IP-Conflict NAT & Tunnel Syslog Forwarding (Replace {$serverLanIp} if Server LAN IP differs)
/ip firewall nat
:do { remove [find comment~"Mugdho (API NAT|Tunnel Syslog)"] } on-error={}
add chain=srcnat src-address={$serverLanIp} dst-address={$subnetCidr} action=src-nat to-addresses={$gatewayIp} comment="Mugdho API NAT: Avoids ISP LAN subnet collisions"
add chain=dstnat protocol=udp dst-address={$gatewayIp} dst-port={$syslogPort} action=dst-nat to-addresses={$serverLanIp} to-ports={$syslogPort} comment="Mugdho Tunnel Syslog -> Server"

# Reminder: Set Mugdho Server DHCP Lease to "Make Static" at {$serverLanIp}
# Reminder: Keep existing WAN Port Forward rules (TCP 80 & 443 -> {$serverLanIp}) intact.
ROUTEROS;
    }

    /**
     * RouterOS v6/v7 Terminal setup script for an ISP's Remote Router (Behind NAT).
     */
    public static function generateRemoteRouterVpnScript(PDO $db, array $router): string {
        $cfg = self::getHubConfig($db, false);
        $syslogCfg = PlatformSettingsController::getSyslogConfig($db);

        $domain = $cfg['vpnPublicDomain'] ?: self::DEFAULT_VPN_DOMAIN;
        $sstpPort = (int)($cfg['vpnSstpPort'] ?: self::DEFAULT_SSTP_PORT);
        $gatewayIp = $cfg['vpnGatewayIp'] ?: self::DEFAULT_GATEWAY_IP;
        $syslogPort = (int)($syslogCfg['syslogServerPort'] ?: 514) ?: 514;

        $vpnUser = trim((string)($router['vpn_username'] ?? ''));
        $vpnPass = self::decryptSecret($router['vpn_password'] ?? '');
        $vpnIp = trim((string)($router['vpn_ip'] ?? ''));
        $apiPort = (int)($router['management_port'] ?: 8728);
        $winboxPort = (int)($router['winbox_port'] ?: 8291);
        $apiUser = trim((string)($router['api_username'] ?? '')) ?: 'mugdho_api';
        $apiPass = (string)($router['api_password'] ?? '');
        $deviceName = (string)($router['device_name'] ?? 'ISP Router');
        $routerId = (int)($router['network_device_id'] ?? 0);
        $routerSerial = trim((string)($router['device_code'] ?? ''));
        if ($routerSerial === '' && $routerId > 0) {
            $routerSerial = (string)$routerId;
        }
        $syslogToken = trim((string)($router['syslog_token'] ?? ''));
        if ($syslogToken === '') {
            $syslogToken = 'RTR_' . ($router['tenant_id'] ?? 1) . '_' . $routerId . '_' . substr(bin2hex(random_bytes(4)), 0, 6);
        }

        $escRosStr = static function (string $val): string {
            return str_replace(['\\', '"', '$'], ['\\\\', '\\"', '\\$'], $val);
        };
        $safePass = $escRosStr($vpnPass);
        $safeApiUser = $escRosStr($apiUser);
        $safeApiPass = $escRosStr($apiPass);
        $safeApiComment = $escRosStr($routerSerial !== '' ? "Mugdho Auto API {$routerSerial}" : 'Mugdho Auto API');

        $sstpBaseV7 = "/interface sstp-client add name=\"mugdho-vpn-uplink\" connect-to=\"{$domain}\" port={$sstpPort} user=\"{$vpnUser}\" password=\"{$safePass}\" profile=default-encryption authentication=mschap2 add-default-route=no verify-server-address-from-certificate=no disabled=no comment=\"Mugdho Tunnel ({$vpnIp})\"";
        $sstpBaseV6Domain = "/interface sstp-client add name=\"mugdho-vpn-uplink\" connect-to=\"{$domain}:{$sstpPort}\" user=\"{$vpnUser}\" password=\"{$safePass}\" profile=default-encryption authentication=mschap2 add-default-route=no verify-server-address-from-certificate=no disabled=no comment=\"Mugdho Tunnel ({$vpnIp})\"";
        $sstpBaseV6Pre = "/interface sstp-client add name=\"mugdho-vpn-uplink\" connect-to=\"";
        $sstpBaseV6Post = "\" user=\"{$vpnUser}\" password=\"{$safePass}\" profile=default-encryption authentication=mschap2 add-default-route=no disabled=no comment=\"Mugdho Tunnel ({$vpnIp})\"";

        if ($sstpPort === 443) {
            $sstpAddLine = "/interface sstp-client add name=\"mugdho-vpn-uplink\" connect-to=\"{$domain}\" user=\"{$vpnUser}\" password=\"{$safePass}\" profile=default-encryption authentication=mschap2 add-default-route=no verify-server-address-from-certificate=no disabled=no comment=\"Mugdho Tunnel ({$vpnIp})\"";
        } else {
            $sstpAddLine = ":if ([:pick [/system resource get version] 0 1] = \"6\") do={ :do { [[:parse \"" . $escRosStr($sstpBaseV6Domain) . "\"]] } on-error={ :local h ([:resolve \"{$domain}\"] . \":{$sstpPort}\"); [[:parse (\"" . $escRosStr($sstpBaseV6Pre) . "\" . \$h . \"" . $escRosStr($sstpBaseV6Post) . "\")]] } } else={ [[:parse \"" . $escRosStr($sstpBaseV7) . "\"]] }";
        }

        $apiUserLine = ($apiPass !== '')
            ? ":if ([:len [/user find name=\"{$safeApiUser}\"]] > 0) do={ /user set [find name=\"{$safeApiUser}\"] password=\"{$safeApiPass}\" group=full disabled=no comment=\"{$safeApiComment}\" } else={ /user add name=\"{$safeApiUser}\" password=\"{$safeApiPass}\" group=full disabled=no comment=\"{$safeApiComment}\" }"
            : '';

        $lines = [
            ':do { /interface sstp-client remove [find name="mugdho-vpn-uplink"] } on-error={}',
            $sstpAddLine,
        ];
        if ($apiUserLine !== '') {
            $lines[] = $apiUserLine;
        }
        $lines[] = "/ip service set api disabled=no port={$apiPort}";
        foreach (['api', 'winbox'] as $svc) {
            $svcNew = ":local v [/ip service get {$svc} available-from]; :if ([:len \$v] > 0) do={ /ip service set {$svc} available-from=(\$v,{$gatewayIp}/32) }";
            $svcOld = ":local v [/ip service get {$svc} address]; :if ([:len \$v] > 0) do={ /ip service set {$svc} address=(\$v,{$gatewayIp}/32) }";
            $svcNewEsc = $escRosStr($svcNew);
            $svcOldEsc = $escRosStr($svcOld);
            $lines[] = ":if ([:pick [/system resource get version] 0 1] = \"6\") do={ :do { [[:parse \"{$svcOldEsc}\"]] } on-error={} } else={ :do { [[:parse \"{$svcNewEsc}\"]] } on-error={ :do { [[:parse \"{$svcOldEsc}\"]] } on-error={} } }";
        }
        $lines[] = ':do { /ip firewall filter remove [find comment="Mugdho VPN API Allow"] } on-error={}';
        $lines[] = ':do { /ip firewall filter remove [find comment="Mugdho VPN Winbox Allow"] } on-error={}';
        $lines[] = ":if ([:len [/ip firewall filter find]] > 0) do={ /ip firewall filter add chain=input in-interface=\"mugdho-vpn-uplink\" src-address={$gatewayIp} protocol=tcp dst-port={$apiPort} action=accept place-before=([/ip firewall filter find]->0) comment=\"Mugdho VPN API Allow\"; /ip firewall filter add chain=input in-interface=\"mugdho-vpn-uplink\" src-address={$gatewayIp} protocol=tcp dst-port={$winboxPort} action=accept place-before=([/ip firewall filter find]->0) comment=\"Mugdho VPN Winbox Allow\" } else={ /ip firewall filter add chain=input in-interface=\"mugdho-vpn-uplink\" src-address={$gatewayIp} protocol=tcp dst-port={$apiPort} action=accept comment=\"Mugdho VPN API Allow\"; /ip firewall filter add chain=input in-interface=\"mugdho-vpn-uplink\" src-address={$gatewayIp} protocol=tcp dst-port={$winboxPort} action=accept comment=\"Mugdho VPN Winbox Allow\" }";
        $lines[] = ':do { /system scheduler remove [find name="mugdho-vpn-watchdog"] } on-error={}';
        $lines[] = "/system scheduler add name=\"mugdho-vpn-watchdog\" interval=1m on-event=\":if ([/interface sstp-client get [find name=\\\"mugdho-vpn-uplink\\\"] running] = false) do={ /ip dns cache flush; /interface sstp-client disable [find name=\\\"mugdho-vpn-uplink\\\"]; :delay 2s; /interface sstp-client enable [find name=\\\"mugdho-vpn-uplink\\\"] }\"";
        $syslogCmdBase = "/system logging action add name=mugdhosyslog target=remote remote={$gatewayIp} remote-port={$syslogPort} src-address={$vpnIp}";
        $syslogV6Cmd = $escRosStr("{$syslogCmdBase} bsd-syslog=yes");
        $syslogV7Cmd = $escRosStr("{$syslogCmdBase} remote-log-format=syslog");
        $lines[] = ':do { /system logging remove [find action=mugdhosyslog] } on-error={}';
        $lines[] = ':do { /system logging action remove [find name=mugdhosyslog] } on-error={}';
        $lines[] = ":if ([:pick [/system resource get version] 0 1] = \"6\") do={ :do { [[:parse \"{$syslogV6Cmd}\"]] } on-error={ {$syslogCmdBase} } } else={ :do { [[:parse \"{$syslogV7Cmd}\"]] } on-error={ :do { [[:parse \"{$syslogV6Cmd}\"]] } on-error={ {$syslogCmdBase} } } }";
        $lines[] = "/system logging add topics=pppoe,account action=mugdhosyslog prefix=\"[{$syslogToken}]:\"";
        $lines[] = "/system logging add topics=pppoe,info action=mugdhosyslog prefix=\"[{$syslogToken}]:\"";
        $lines[] = "/system logging add topics=pppoe,error action=mugdhosyslog prefix=\"[{$syslogToken}]:\"";

        return implode("\n", $lines) . "\n";
    }
}
