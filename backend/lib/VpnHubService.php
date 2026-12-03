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
        if (!isset($colSet['vpn_ip'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `vpn_ip` varchar(45) DEFAULT NULL AFTER `management_ip`");
        }
        if (!isset($colSet['vpn_username'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `vpn_username` varchar(100) DEFAULT NULL AFTER `vpn_ip`");
        }
        if (!isset($colSet['vpn_password'])) {
            $db->exec("ALTER TABLE `network_devices` ADD COLUMN `vpn_password` varchar(255) DEFAULT NULL AFTER `vpn_username`");
        }

        $idxExists = (bool)$db->query("SHOW INDEX FROM `network_devices` WHERE Key_name = 'uq_network_devices_vpn_ip'")->fetch();
        if (!$idxExists) {
            $db->exec("ALTER TABLE `network_devices` ADD UNIQUE KEY `uq_network_devices_vpn_ip` (`vpn_ip`)");
        }

        $checked = true;
    }

    private static function getCipherKey(): string {
        $raw = (string)(getenv('JWT_SECRET') ?: ($_ENV['JWT_SECRET'] ?? 'mugdho-vpn-hub-fallback-key'));
        return hash('sha256', $raw . '|mugdho-vpn-v1', true);
    }

    public static function encryptSecret(string $plain): string {
        if ($plain === '') return '';
        if (str_starts_with($plain, 'enc:') || !function_exists('openssl_encrypt')) {
            return $plain;
        }
        $iv = random_bytes(16);
        $cipher = openssl_encrypt($plain, 'aes-256-cbc', self::getCipherKey(), OPENSSL_RAW_DATA, $iv);
        if ($cipher === false) {
            return $plain;
        }
        return 'enc:' . base64_encode($iv . $cipher);
    }

    public static function decryptSecret(?string $stored): string {
        $val = (string)($stored ?? '');
        if ($val === '' || !str_starts_with($val, 'enc:') || !function_exists('openssl_decrypt')) {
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
     * Check whether a given IPv4 belongs to the configured VPN tunnel subnet or an assigned vpn_ip.
     */
    public static function isVpnTargetIp(PDO $db, string $ip): bool {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return false;
        }
        $cfg = self::getHubConfig($db, false);
        if (self::ipInCidr($ip, $cfg['vpnSubnetCidr'])) {
            return true;
        }
        self::ensureSchema($db);
        $stmt = $db->prepare("SELECT 1 FROM network_devices WHERE vpn_ip = :ip LIMIT 1");
        $stmt->execute(['ip' => $ip]);
        return (bool)$stmt->fetchColumn();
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
    public static function connectToHub(PDO $db, ?array $overrideInput = null): array {
        $cfg = self::getHubConfig($db, true);

        $host = trim((string)($overrideInput['hubHost'] ?? $cfg['hubHost']));
        $port = isset($overrideInput['hubPort']) ? (int)$overrideInput['hubPort'] : $cfg['hubPort'];
        $apiType = strtolower(trim((string)($overrideInput['hubApiType'] ?? $cfg['hubApiType'])));
        $username = trim((string)($overrideInput['hubUsername'] ?? $cfg['hubUsername']));
        $passwordInput = (string)($overrideInput['hubPassword'] ?? '');
        $password = ($passwordInput !== '') ? $passwordInput : $cfg['hubPassword'];

        if ($host === '' || $username === '') {
            return ['success' => false, 'message' => 'Main MikroTik Hub LAN IP and API username are required.'];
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

        $api = MikrotikSyncService::connect($pseudoRouter, 4, true);
        if (!$api) {
            return [
                'success' => false,
                'message' => "Unable to connect to Main MikroTik Hub at {$host}:{$port} ({$apiType}). Verify LAN IP, API service port, and credentials.",
            ];
        }

        return ['success' => true, 'client' => $api, 'config' => $cfg];
    }

    /**
     * Inspect live Main MikroTik Hub health, RouterOS version, DDNS status, and active SSTP tunnels.
     */
    public static function testHubConnection(PDO $db, ?array $overrideInput = null): array {
        $conn = self::connectToHub($db, $overrideInput);
        if (!$conn['success']) {
            return $conn;
        }

        $api = $conn['client'];
        try {
            $identityRes = $api->comm('/system/identity/print');
            $resourceRes = $api->comm('/system/resource/print');
            $sstpSrvRes = $api->comm('/interface/sstp-server/server/print');
            $activeRes = $api->comm('/ppp/active/print', ['?service' => 'sstp']);
            $cloudRes = $api->comm('/ip/cloud/print');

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
        $tenantId = (int)($router['tenant_id'] ?? 0);
        $deviceId = (int)($router['network_device_id'] ?? 0);
        $deviceName = preg_replace('/[^\w\s\-#.]/u', '', (string)($router['device_name'] ?? 'Router'));
        $comment = "Mugdho ISP #{$tenantId} | {$deviceName} (#{$deviceId})";

        try {
            // Ensure profile mugdho-vpn exists with only-one=yes so reconnects immediately clear ghost sessions
            $profiles = $api->comm('/ppp/profile/print', ['?name' => $profileName]);
            if (empty($profiles) || !isset($profiles[0]['.id'])) {
                $api->comm('/ppp/profile/add', [
                    '=name=' . $profileName,
                    '=local-address=' . $gatewayIp,
                    '=only-one=yes',
                    '=use-encryption=yes',
                    '=change-tcp-mss=yes',
                ]);
            }

            $existing = $api->comm('/ppp/secret/print', ['?name' => $vpnUser]);
            if (!empty($existing) && isset($existing[0]['.id'])) {
                $api->comm('/ppp/secret/set', [
                    '=.id=' . $existing[0]['.id'],
                    '=password=' . $vpnPass,
                    '=service=sstp',
                    '=profile=' . $profileName,
                    '=local-address=' . $gatewayIp,
                    '=remote-address=' . $vpnIp,
                    '=disabled=no',
                    '=comment=' . $comment,
                ]);
            } else {
                $api->comm('/ppp/secret/add', [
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
    public static function removeSecretFromHub(PDO $db, ?string $vpnUsername): void {
        $user = trim((string)$vpnUsername);
        if ($user === '') return;

        $cfg = self::getHubConfig($db, false);
        if (empty($cfg['enabled']) || empty($cfg['hubHost'])) return;

        $conn = self::connectToHub($db);
        if (!$conn['success']) return;

        $api = $conn['client'];
        try {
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
        } catch (\Throwable $e) {
            error_log('VpnHubService::removeSecretFromHub error: ' . $e->getMessage());
        } finally {
            if (method_exists($api, 'disconnect')) {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }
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
add chain=input protocol=tcp dst-port={$sstpPort} action=accept place-before=0 comment="Mugdho SSTP VPN Server Port"
add chain=forward in-interface=all-ppp out-interface=all-ppp action=drop place-before=0 comment="Mugdho Tenant Isolation: Block ISP-to-ISP tunnel traffic"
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
        $deviceName = (string)($router['device_name'] ?? 'ISP Router');
        $routerId = (int)($router['network_device_id'] ?? 0);
        $syslogToken = trim((string)($router['syslog_token'] ?? ''));
        if ($syslogToken === '') {
            $syslogToken = 'RTR_' . ($router['tenant_id'] ?? 1) . '_' . $routerId . '_' . substr(bin2hex(random_bytes(4)), 0, 6);
        }

        $safePass = str_replace(['\\', '"', '$'], ['\\\\', '\\"', '\\$'], $vpnPass);

        return <<<ROUTEROS
# =====================================================================
# Mugdho ISP SaaS - Remote MikroTik SSTP VPN Setup (ROS v6 & v7 Safe)
# Router: {$deviceName} (#{$routerId}) | Assigned Static VPN IP: {$vpnIp}
# =====================================================================

# 1. Remove any previous Mugdho VPN interface cleanly
:do { /interface sstp-client remove [find name="mugdho-vpn-uplink"] } on-error={}

# 2. Connect to Mugdho Hub via Domain ({$domain}) - auto-migrates if Hub Real IP changes
/interface sstp-client
add name="mugdho-vpn-uplink" connect-to="{$domain}" port={$sstpPort} user="{$vpnUser}" password="{$safePass}" profile=default-encryption authentication=mschap2 add-default-route=no verify-server-address-from-certificate=no disabled=no comment="Mugdho SaaS Management Tunnel ({$vpnIp})"

# 3. Allow API Access ({$apiPort}) ONLY from Mugdho Tunnel Gateway ({$gatewayIp})
/ip firewall filter
:do { remove [find comment="Mugdho VPN API Allow"] } on-error={}
add chain=input in-interface="mugdho-vpn-uplink" src-address={$gatewayIp} protocol=tcp dst-port={$apiPort} action=accept place-before=0 comment="Mugdho VPN API Allow"

# 4. Self-Healing DNS Refresh Watchdog (Auto-recovers in 60s if Hub Real IP changes on ROS v6/v7)
/system scheduler
:do { remove [find name="mugdho-vpn-watchdog"] } on-error={}
add name="mugdho-vpn-watchdog" interval=1m on-event=":if ([/interface sstp-client get [find name=\"mugdho-vpn-uplink\"] running] = false) do={ /ip dns cache flush; /interface sstp-client disable [find name=\"mugdho-vpn-uplink\"]; :delay 2s; /interface sstp-client enable [find name=\"mugdho-vpn-uplink\"] }"

# 5. Send PPPoE Syslog securely through VPN Tunnel to Mugdho ({$gatewayIp}:{$syslogPort})
/system logging action
:do { remove [find name=mugdhosyslog] } on-error={}
add name=mugdhosyslog target=remote remote={$gatewayIp} remote-port={$syslogPort} src-address={$vpnIp} bsd-syslog=yes
/system logging
:do { remove [find action=mugdhosyslog] } on-error={}
add topics=pppoe,account action=mugdhosyslog prefix="[{$syslogToken}]:"
add topics=pppoe,info action=mugdhosyslog prefix="[{$syslogToken}]:"
add topics=pppoe,error action=mugdhosyslog prefix="[{$syslogToken}]:"

# Verify connection status:
/interface sstp-client monitor "mugdho-vpn-uplink" once
ROUTEROS;
    }
}
