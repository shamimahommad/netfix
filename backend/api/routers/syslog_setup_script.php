<?php
/**
 * Mugdho ISP SaaS - MikroTik Syslog Setup & 1-Click Auto Configuration Engine
 * Endpoints:
 *  - GET  /routers/syslog-script?router_id={id}&server_host={host}
 *  - POST /routers/syslog-auto-setup (or POST /routers/syslog-script)
 *
 * Features:
 *  1. Smart Server Public IP / Host Auto-Detection (zero manual placeholders)
 *  2. Ready-to-use RouterOS CLI Script Generator
 *  3. 1-Click Direct MikroTik Router API Provisioning
 */

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../lib/AuthMiddleware.php';
require_once __DIR__ . '/../../lib/Response.php';
require_once __DIR__ . '/../../lib/MikrotikSyncService.php';
require_once __DIR__ . '/../../controllers/NetworkController.php';
require_once __DIR__ . '/../../controllers/PlatformSettingsController.php';

try {
    $user = AuthMiddleware::requireAuth();
    $tenantId = AuthMiddleware::getTenantId();
} catch (\Throwable $e) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Unauthorized']);
    exit;
}

NetworkController::requireAdminOrCompanyRole($user);

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$rawInput = file_get_contents('php://input');
$body = json_decode($rawInput, true) ?: [];

$routerId = (int)($body['router_id'] ?? $_GET['router_id'] ?? $_GET['id'] ?? 0);
if ($routerId <= 0) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Valid router_id is required']);
    exit;
}

$db = Database::getConnection();

// Fetch router with strict tenant isolation
if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
    $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id AND tenant_id = :tid LIMIT 1");
    $stmt->execute(['id' => $routerId, 'tid' => $tenantId]);
} else {
    $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id LIMIT 1");
    $stmt->execute(['id' => $routerId]);
}

$router = $stmt->fetch(PDO::FETCH_ASSOC);
if (!$router) {
    http_response_code(404);
    echo json_encode(['success' => false, 'message' => 'Router not found or does not belong to your account']);
    exit;
}

// Generate or retrieve unique syslog token for multi-tenant and NAT resolution
$syslogToken = trim($router['syslog_token'] ?? '');
if ($syslogToken === '') {
    $syslogToken = 'RTR_' . ($router['tenant_id'] ?? 1) . '_' . $router['network_device_id'] . '_' . substr(bin2hex(random_bytes(4)), 0, 6);
    $upStmt = $db->prepare("UPDATE network_devices SET syslog_token = :token WHERE network_device_id = :id");
    $upStmt->execute(['token' => $syslogToken, 'id' => $router['network_device_id']]);
    $router['syslog_token'] = $syslogToken;
}

/**
 * Smart Server IP / Host Auto-Detection Helper
 */
function resolveServerHost(?string $customHost = null, ?string $saasFixedIp = null): array {
    // Helper: RouterOS /system logging action remote= only accepts IPv4/IPv6 addresses, never domain names
    $resolveToIp = static function (string $host): ?string {
        $host = trim($host);
        if ($host === '') return null;
        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return $host;
        }
        $resolved = @gethostbyname($host);
        if ($resolved && $resolved !== $host && filter_var($resolved, FILTER_VALIDATE_IP)) {
            return $resolved;
        }
        return null;
    };

    // 1. Explicit override passed by user in modal
    if (!empty($customHost)) {
        $cleanCustom = preg_replace('/:[0-9]+$/', '', trim((string)$customHost));
        $isValidHostname = (bool)preg_match('/^[a-zA-Z0-9.-]{1,253}$/', $cleanCustom) && !str_starts_with($cleanCustom, '-');
        if (!filter_var($cleanCustom, FILTER_VALIDATE_IP) && !$isValidHostname) {
            Response::error('Invalid server_host parameter.', 400);
        }
        $ip = $resolveToIp($cleanCustom);
        $finalHost = $ip ?: $cleanCustom;
        return [
            'host' => $finalHost,
            'original_host' => $cleanCustom,
            'is_valid_ip' => (bool)$ip,
            'source' => $ip && $ip !== $cleanCustom ? 'custom_dns_resolved' : 'custom',
        ];
    }

    // 2. Fixed IP configured by SaaS Admin in SaaS Settings (tenant_settings tenant_id = 0)
    if (!empty($saasFixedIp) && filter_var(trim($saasFixedIp), FILTER_VALIDATE_IP)) {
        $cleanFixed = trim($saasFixedIp);
        return [
            'host' => $cleanFixed,
            'original_host' => $cleanFixed,
            'is_valid_ip' => true,
            'source' => 'saas_setting',
        ];
    }

    // 3. Explicit Environment Variables
    $envIp = getenv('SYSLOG_PUBLIC_IP') ?: getenv('SERVER_PUBLIC_IP') ?: ($_ENV['SYSLOG_PUBLIC_IP'] ?? $_ENV['SERVER_PUBLIC_IP'] ?? '');
    if (!empty($envIp) && $envIp !== '127.0.0.1' && $envIp !== 'YOUR_SERVER_PUBLIC_IP') {
        $cleanEnv = preg_replace('/:[0-9]+$/', '', trim($envIp));
        $ip = $resolveToIp($cleanEnv);
        return [
            'host' => $ip ?: $cleanEnv,
            'original_host' => $cleanEnv,
            'is_valid_ip' => (bool)$ip,
            'source' => 'env',
        ];
    }

    // 3. Browser Host Header (domain -> resolved IPv4 or public IP for RouterOS remote= compatibility)
    $remoteAddr = $_SERVER['REMOTE_ADDR'] ?? '';
    $isTrustedProxy = $remoteAddr !== '' && filter_var($remoteAddr, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    $httpHost = ($isTrustedProxy && !empty($_SERVER['HTTP_X_FORWARDED_HOST']))
        ? $_SERVER['HTTP_X_FORWARDED_HOST']
        : ($_SERVER['HTTP_HOST'] ?? '');
    if (!empty($httpHost)) {
        $cleanHost = preg_replace('/:[0-9]+$/', '', trim($httpHost));
        $isLocal = ($cleanHost === 'localhost' || $cleanHost === '127.0.0.1' || $cleanHost === '::1');
        if (!$isLocal) {
            if (filter_var($cleanHost, FILTER_VALIDATE_IP)) {
                $isPrivate = filter_var($cleanHost, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
                if (!$isPrivate) {
                    return ['host' => $cleanHost, 'original_host' => $cleanHost, 'is_valid_ip' => true, 'source' => 'http_host'];
                }
            } else {
                $resolvedIp = $resolveToIp($cleanHost);
                if ($resolvedIp) {
                    return ['host' => $resolvedIp, 'original_host' => $cleanHost, 'is_valid_ip' => true, 'source' => 'dns_resolved'];
                }
            }
        }
    }

    // 4. Try discovering server's real public IP via fast WAN lookup (cached 1 hour)
    $cacheFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_public_ip.cache';
    if (file_exists($cacheFile) && (time() - filemtime($cacheFile) < 3600)) {
        $cached = trim((string)@file_get_contents($cacheFile));
        if (filter_var($cached, FILTER_VALIDATE_IP)) {
            return ['host' => $cached, 'original_host' => $cached, 'is_valid_ip' => true, 'source' => 'wan_cache'];
        }
    }

    $ctx = stream_context_create([
        'http' => ['timeout' => 1.5, 'ignore_errors' => true],
        'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
    ]);
    $wanIp = @file_get_contents('https://api.ipify.org', false, $ctx);
    if (!$wanIp || !filter_var(trim($wanIp), FILTER_VALIDATE_IP)) {
        $wanIp = @file_get_contents('https://ifconfig.me/ip', false, $ctx);
    }
    if ($wanIp && filter_var(trim($wanIp), FILTER_VALIDATE_IP)) {
        $cleanWan = trim($wanIp);
        @file_put_contents($cacheFile, $cleanWan);
        return ['host' => $cleanWan, 'original_host' => $cleanWan, 'is_valid_ip' => true, 'source' => 'wan_detected'];
    }

    // 5. Fallback to SERVER_ADDR or local host
    $serverAddr = $_SERVER['SERVER_ADDR'] ?? '';
    if (!empty($serverAddr) && $serverAddr !== '127.0.0.1' && $serverAddr !== '::1') {
        return ['host' => $serverAddr, 'original_host' => $serverAddr, 'is_valid_ip' => (bool)filter_var($serverAddr, FILTER_VALIDATE_IP), 'source' => 'server_addr'];
    }

    $fallback = !empty($httpHost) ? preg_replace('/:[0-9]+$/', '', $httpHost) : '127.0.0.1';
    return ['host' => $fallback, 'original_host' => $fallback, 'is_valid_ip' => (bool)filter_var($fallback, FILTER_VALIDATE_IP), 'source' => 'local_fallback'];
}

$platformSyslog = PlatformSettingsController::getSyslogConfig($db);
$userHostInput = $body['server_host'] ?? $_GET['server_host'] ?? null;
$isVpnTunnel = ($router['connection_mode'] ?? 'direct') === 'vpn_tunnel' && !empty($router['vpn_ip']);
if (empty($userHostInput) && $isVpnTunnel) {
    require_once __DIR__ . '/../../lib/VpnHubService.php';
    $hubCfg = VpnHubService::getHubConfig($db, false);
    $vpnGw = $hubCfg['vpnGatewayIp'] ?: '10.99.0.1';
    $hostResolution = [
        'host' => $vpnGw,
        'original_host' => $vpnGw,
        'is_valid_ip' => true,
        'source' => 'vpn_tunnel_gateway',
    ];
} else {
    $hostResolution = resolveServerHost($userHostInput, $platformSyslog['syslogServerIp'] ?? null);
}
$serverHost = $hostResolution['host'];
if (!filter_var($serverHost, FILTER_VALIDATE_IP) && !preg_match('/^[a-zA-Z0-9.-]{1,253}$/', (string)$serverHost)) {
    Response::error('Invalid syslog server host.', 400);
}
$syslogSrcAddress = $isVpnTunnel ? trim((string)$router['vpn_ip']) : '0.0.0.0';
$syslogPort = (int)($body['server_port'] ?? $_GET['server_port'] ?? ($platformSyslog['syslogServerPort'] ?? (getenv('SYSLOG_PORT') ?: 514)));
if ($syslogPort < 1 || $syslogPort > 65535) {
    Response::error('Invalid syslog server_port (must be 1-65535).', 400);
}

// Generate RouterOS CLI Script
$cliScript = <<<ROUTEROS
# ==============================================================
# Mugdho ISP SaaS - MikroTik PPPoE Syslog Streaming Configuration
# Target Router: {$router['device_name']} (ID: #{$router['network_device_id']})
# Tenant Token: [{$syslogToken}]
# ==============================================================

# 1. Create or update Remote Syslog Action pointing to Mugdho
/system logging action add name=mugdhosyslog target=remote remote={$serverHost} remote-port={$syslogPort} src-address={$syslogSrcAddress} bsd-syslog=yes

# 2. Forward PPPoE Connection, Disconnection, and Auth Logs with Tenant Identifier
/system logging add topics=pppoe,account action=mugdhosyslog prefix="[{$syslogToken}]:"
/system logging add topics=pppoe,info action=mugdhosyslog prefix="[{$syslogToken}]:"
/system logging add topics=pppoe,error action=mugdhosyslog prefix="[{$syslogToken}]:"

# Verification: View active logs
/log print where topics~"pppoe"
ROUTEROS;

// -----------------------------------------------------------------------------------
// POST ACTION: 1-Click Automatic Remote Provisioning via MikroTik RouterOS API
// -----------------------------------------------------------------------------------
if ($method === 'POST') {
    if (!filter_var($serverHost, FILTER_VALIDATE_IP)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => "Invalid Syslog Server IP '{$serverHost}'. RouterOS remote logging requires a valid IPv4/IPv6 address.",
            'script' => $cliScript,
        ]);
        exit;
    }

    $targetIp = trim($router['management_ip'] ?? '');
    if (empty($targetIp)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => "Router has no management IP configured. Please configure router IP and API port."
        ]);
        exit;
    }

    // Connect to router via binary API or REST
    $api = MikrotikSyncService::connect($router, 6);
    if (!$api) {
        http_response_code(502);
        echo json_encode([
            'success' => false,
            'message' => "Could not connect to MikroTik router '{$router['device_name']}' at {$targetIp}:{$router['management_port']}. Please check router power, IP reachability, and API port 8728 (or Winbox credentials).",
            'script' => $cliScript,
        ]);
        exit;
    }

    try {
        $actionName = 'mugdhosyslog';

        // Step 1: Check if /system/logging/action with name 'mugdhosyslog' exists
        $existingActions = $api->comm('/system/logging/action/print', ['?name' => $actionName]);
        if (!empty($existingActions) && isset($existingActions[0]['.id'])) {
            $actionId = $existingActions[0]['.id'];
            $api->comm('/system/logging/action/set', [
                '=.id' => $actionId,
                '=target' => 'remote',
                '=remote' => $serverHost,
                '=remote-port' => (string)$syslogPort,
                '=src-address' => $syslogSrcAddress,
                '=bsd-syslog' => 'yes',
            ]);
        } else {
            $api->comm('/system/logging/action/add', [
                '=name' => $actionName,
                '=target' => 'remote',
                '=remote' => $serverHost,
                '=remote-port' => (string)$syslogPort,
                '=src-address' => $syslogSrcAddress,
                '=bsd-syslog' => 'yes',
            ]);
        }
        $actionTrapError = property_exists($api, 'lastError') ? trim((string)$api->lastError) : '';

        // Step 2: Configure logging rules for pppoe,account, pppoe,info, and pppoe,error
        $targetTopics = ['pppoe,account', 'pppoe,info', 'pppoe,error'];
        $existingRules = $api->comm('/system/logging/print', ['?action' => $actionName]);
        if (!is_array($existingRules)) {
            $existingRules = [];
        }

        // Map existing rules by topics
        $rulesByTopics = [];
        foreach ($existingRules as $r) {
            $t = trim($r['topics'] ?? '');
            if ($t !== '') {
                $rulesByTopics[$t] = $r;
            }
        }

        $ruleTrapErrors = [];
        foreach ($targetTopics as $topic) {
            if (isset($rulesByTopics[$topic])) {
                // Update prefix
                $ruleId = $rulesByTopics[$topic]['.id'];
                $api->comm('/system/logging/set', [
                    '=.id' => $ruleId,
                    '=action' => $actionName,
                    '=prefix' => "[{$syslogToken}]:",
                    '=disabled' => 'no',
                ]);
            } else {
                // Add new rule
                $api->comm('/system/logging/add', [
                    '=topics' => $topic,
                    '=action' => $actionName,
                    '=prefix' => "[{$syslogToken}]:",
                    '=disabled' => 'no',
                ]);
            }
            $rErr = property_exists($api, 'lastError') ? trim((string)$api->lastError) : '';
            if ($rErr !== '') {
                $ruleTrapErrors[] = "{$topic}: {$rErr}";
            }
        }

        // Step 3: Verify action & rules were actually accepted by RouterOS
        $verifiedActions = $api->comm('/system/logging/action/print', ['?name' => $actionName]);
        $verifiedAction = (is_array($verifiedActions) && !empty($verifiedActions)) ? $verifiedActions[0] : null;

        $verifiedRules = $api->comm('/system/logging/print', ['?action' => $actionName]);
        $verifiedTopics = [];
        if (is_array($verifiedRules)) {
            foreach ($verifiedRules as $vr) {
                $isDisabled = in_array(strtolower((string)($vr['disabled'] ?? 'false')), ['true', 'yes'], true);
                if (!$isDisabled && !empty($vr['topics'])) {
                    $verifiedTopics[trim((string)$vr['topics'])] = true;
                }
            }
        }

        $missingTopics = array_values(array_filter($targetTopics, fn($t) => empty($verifiedTopics[$t])));
        $remoteMatched = $verifiedAction && trim((string)($verifiedAction['remote'] ?? '')) === $serverHost;

        $api->disconnect();

        if (!$verifiedAction || !$remoteMatched || !empty($missingTopics)) {
            http_response_code(422);
            $trapDetail = $actionTrapError ?: implode('; ', $ruleTrapErrors);
            $reason = !$verifiedAction
                ? ("RouterOS did not create remote action '{$actionName}'" . ($trapDetail ? ": {$trapDetail}" : " (check API user permissions)."))
                : (!$remoteMatched
                    ? ("RouterOS rejected remote target '{$serverHost}:{$syslogPort}'" . ($trapDetail ? ": {$trapDetail}" : '.'))
                    : ("RouterOS created '{$actionName}' but failed rules [" . implode(', ', $missingTopics) . "]" . ($trapDetail ? ": {$trapDetail}" : '.')));
            echo json_encode([
                'success' => false,
                'message' => $reason,
                'script' => $cliScript,
            ]);
            exit;
        }

        // Update last synced in DB
        $db->prepare("UPDATE network_devices SET status = 'active', last_sync_at = NOW() WHERE network_device_id = :id")
           ->execute(['id' => $router['network_device_id']]);

        echo json_encode([
            'success' => true,
            'message' => "Syslog server successfully configured in MikroTik router '{$router['device_name']}'! Remote stream is active to {$serverHost}:{$syslogPort}.",
            'details' => [
                'router_id' => (string)$router['network_device_id'],
                'router_name' => $router['device_name'],
                'router_ip' => $router['management_ip'],
                'server_host' => $serverHost,
                'server_port' => $syslogPort,
                'prefix' => "[{$syslogToken}]:",
            ],
            'script' => $cliScript,
        ]);
        exit;
    } catch (\Throwable $e) {
        if ($api) {
            $api->disconnect();
        }
        http_response_code(500);
        error_log("Syslog setup script error: " . $e->getMessage());
        echo json_encode([
            'success' => false,
            'message' => 'Error executing RouterOS configuration.',
            'script' => $cliScript,
        ]);
        exit;
    }
}

// -----------------------------------------------------------------------------------
// GET: Return Script with Auto-Detected IP, Token Info & Live Router Setup Status
// -----------------------------------------------------------------------------------
$routerStatus = [
    'checked' => false,
    'reachable' => false,
    'is_configured' => false,
    'action_exists' => false,
    'configured_remote' => null,
    'configured_port' => null,
    'active_topics' => [],
    'missing_topics' => ['pppoe,account', 'pppoe,info', 'pppoe,error'],
    'prefix_matched' => false,
];

$skipCheck = !empty($_GET['skip_check']);
if (!$skipCheck && !empty($router['management_ip'])) {
    try {
        $api = MikrotikSyncService::connect($router, 3);
        $routerStatus['checked'] = true;
        if ($api) {
            $routerStatus['reachable'] = true;
            $actions = $api->comm('/system/logging/action/print', ['?name' => 'mugdhosyslog']);
            $act = (is_array($actions) && !empty($actions)) ? $actions[0] : null;

            $targetTopics = ['pppoe,account', 'pppoe,info', 'pppoe,error'];
            $rules = $api->comm('/system/logging/print', ['?action' => 'mugdhosyslog']);
            $api->disconnect();

            $activeTopics = [];
            $prefixMatchedCount = 0;
            $expectedPrefix = "[{$syslogToken}]:";
            if (is_array($rules)) {
                foreach ($rules as $r) {
                    $isDisabled = in_array(strtolower((string)($r['disabled'] ?? 'false')), ['true', 'yes'], true);
                    $topic = trim((string)($r['topics'] ?? ''));
                    if (!$isDisabled && $topic !== '') {
                        $activeTopics[] = $topic;
                        if (in_array($topic, $targetTopics, true) && trim((string)($r['prefix'] ?? '')) === $expectedPrefix) {
                            $prefixMatchedCount++;
                        }
                    }
                }
            }

            $missingTopics = array_values(array_diff($targetTopics, $activeTopics));
            $actionExists = (bool)$act;
            $configuredRemote = $act ? trim((string)($act['remote'] ?? '')) : null;
            $configuredPort = ($act && isset($act['remote-port'])) ? (int)$act['remote-port'] : null;
            $prefixMatched = ($prefixMatchedCount === count($targetTopics));

            $routerStatus['action_exists'] = $actionExists;
            $routerStatus['configured_remote'] = $configuredRemote ?: null;
            $routerStatus['configured_port'] = $configuredPort;
            $routerStatus['active_topics'] = array_values(array_intersect($targetTopics, $activeTopics));
            $routerStatus['missing_topics'] = $missingTopics;
            $routerStatus['prefix_matched'] = $prefixMatched;
            $routerStatus['is_configured'] = $actionExists && !empty($configuredRemote) && empty($missingTopics) && $prefixMatched;

            // Preserve already-configured router target IP when neither SaaS Settings nor SYSLOG_PUBLIC_IP env fixes it
            if ($routerStatus['is_configured'] && empty($userHostInput) && !in_array($hostResolution['source'], ['env', 'saas_setting'], true) && filter_var($configuredRemote, FILTER_VALIDATE_IP)) {
                $serverHost = $configuredRemote;
                $hostResolution['source'] = 'router_configured';
            }
        }
    } catch (\Throwable $ignored) {}
}

$cliScript = <<<ROUTEROS
# ==============================================================
# Mugdho ISP SaaS - MikroTik PPPoE Syslog Streaming Configuration
# Target Router: {$router['device_name']} (ID: #{$router['network_device_id']})
# Tenant Token: [{$syslogToken}]
# ==============================================================

# 1. Create or update Remote Syslog Action pointing to Mugdho
/system logging action add name=mugdhosyslog target=remote remote={$serverHost} remote-port={$syslogPort} src-address=0.0.0.0 bsd-syslog=yes

# 2. Forward PPPoE Connection, Disconnection, and Auth Logs with Tenant Identifier
/system logging add topics=pppoe,account action=mugdhosyslog prefix="[{$syslogToken}]:"
/system logging add topics=pppoe,info action=mugdhosyslog prefix="[{$syslogToken}]:"
/system logging add topics=pppoe,error action=mugdhosyslog prefix="[{$syslogToken}]:"

# Verification: View active logs
/log print where topics~"pppoe"
ROUTEROS;

echo json_encode([
    'success' => true,
    'router' => [
        'id' => (string)$router['network_device_id'],
        'name' => $router['device_name'],
        'ip' => $router['management_ip'],
        'syslog_token' => $syslogToken,
    ],
    'server_host' => $serverHost,
    'server_port' => $syslogPort,
    'host_source' => $hostResolution['source'],
    'prefix' => "[{$syslogToken}]:",
    'router_status' => $routerStatus,
    'script' => $cliScript,
]);
