<?php
/**
 * Mugdho ISP SaaS - Network Controller
 * Handles MikroTik routers, OLT devices, Live Traffic, RouterOS API & Ping
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/RouterosAPI.php';
require_once __DIR__ . '/../lib/TenantSequenceService.php';
require_once __DIR__ . '/../lib/ActivityLogger.php';
require_once __DIR__ . '/../lib/VpnHubService.php';
require_once __DIR__ . '/../lib/RedisClient.php';

class NetworkController {
    private static function isSaasOperator(array $user): bool {
        $role = strtolower(trim((string)($user['role'] ?? '')));
        return in_array($role, ['saas_admin', 'super_admin'], true) || ($role === 'saas_staff' && empty($user['tenant_id']));
    }

    public static function requireAdminOrCompanyRole(array $user, bool $requireWrite = true): void {
        $role = strtolower(trim($user['role'] ?? ''));
        if ($role === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            $perms = $requireWrite
                ? ['saas_manage_network', 'saas_impersonate_tenant']
                : ['saas_view_network', 'saas_manage_network', 'saas_impersonate_tenant'];
            if (!SaasPermissionService::hasAny(Database::getConnection(), $user, $perms)) {
                Response::error('Forbidden: Network & OLT permission required.', 403);
                exit;
            }
            return;
        }
        $allowed = ['saas_admin', 'super_admin', 'admin', 'manager', 'isp_admin', 'tenant_admin'];
        if (!in_array($role, $allowed, true)) {
            Response::error('Access denied. Network and system management is restricted to ISP administrators only.', 403);
            exit;
        }
    }

    /**
     * Block SSRF targeting loopback, link-local/metadata, Hub infrastructure, cross-tenant VPN IPs,
     * or internal service hostnames, while allowing the caller's own configured VPN tunnel IPs.
     */
    private static function assertSafeTargetHost(
        string $hostOrIp,
        ?PDO $db = null,
        ?array $user = null,
        ?string $tenantId = null,
        bool $allowLanIps = false
    ): void {
        $host = trim(preg_replace('/:[0-9]+$/', '', $hostOrIp), " \t\n\r\0\x0B[]");
        $lower = strtolower($host);
        if ($host === '' || in_array($lower, ['localhost', 'localhost.localdomain', 'redis', 'db', 'victorialogs', 'metadata.google.internal'], true)) {
            Response::error('Target host is not permitted.', 400);
            exit;
        }
        $isSaasAdmin = ($user !== null && strtolower(trim((string)($user['role'] ?? ''))) === 'saas_admin');
        $scopeTenantId = (!$isSaasAdmin || ($tenantId !== null && (int)$tenantId > 0)) ? (int)$tenantId : null;

        if ($db !== null && !$isSaasAdmin && VpnHubService::isHubInfrastructureTarget($db, $host)) {
            Response::error('Target host is not permitted.', 400);
            exit;
        }

        if ($db !== null && filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && VpnHubService::isVpnTargetIp($db, $host, $scopeTenantId)) {
            return;
        }
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);
        if (empty($ips)) {
            Response::error('Unable to resolve target host.', 400);
            exit;
        }
        foreach ($ips as $ip) {
            if ($db !== null && !$isSaasAdmin && VpnHubService::isHubInfrastructureTarget($db, $ip)) {
                Response::error('Target host is not permitted.', 400);
                exit;
            }
            // Normalize IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1) to IPv4 before range checks
            $normIp = $ip;
            $packed = @inet_pton($ip);
            if ($packed !== false && strlen($packed) === 16 && substr($packed, 0, 12) === "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff") {
                $v4 = @inet_ntop(substr($packed, 12, 4));
                if ($v4 !== false) {
                    $normIp = $v4;
                }
            }
            if (filter_var($normIp, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
                if ($db !== null && VpnHubService::isVpnTargetIp($db, $normIp, $scopeTenantId)) {
                    continue;
                }
                $isLoopbackOrMetadata = (
                    $normIp === '0.0.0.0'
                    || $normIp === '::'
                    || $normIp === '::1'
                    || strpos($normIp, '127.') === 0
                    || strpos($normIp, '169.254.') === 0
                    || stripos($normIp, 'fe80:') === 0
                );
                if ($allowLanIps && !$isLoopbackOrMetadata) {
                    $serverAddr = (string)($_SERVER['SERVER_ADDR'] ?? '');
                    $hostLanIp = @gethostbyname(@gethostname() ?: '') ?: '';
                    if (($serverAddr !== '' && $normIp === $serverAddr) || ($hostLanIp !== '' && $normIp === $hostLanIp) || strpos($normIp, '172.17.') === 0) {
                        Response::error('Internal host or container bridge IP addresses are not permitted.', 400);
                        exit;
                    }
                    if ($db !== null && !$isSaasAdmin && filter_var($normIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                        $hubCfg = VpnHubService::getHubConfig($db, false);
                        $vpnSubnet = trim((string)($hubCfg['vpnSubnetCidr'] ?? ''));
                        if ($vpnSubnet !== '' && VpnHubService::ipInCidr($normIp, $vpnSubnet) && !VpnHubService::isVpnTargetIp($db, $normIp, $scopeTenantId)) {
                            Response::error('Cross-tenant VPN subnet IP addresses are not permitted.', 400);
                            exit;
                        }
                    }
                    continue;
                }
                Response::error('Private, loopback, or reserved IP addresses are not permitted.', 400);
                exit;
            }
        }
    }

    public static function index(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);

        $where = [];
        $params = [];

        // Support explicit tenant_id query parameter (even for saas_admin)
        if (isset($_GET['tenant_id'])) {
            if ($_GET['tenant_id'] === 'all') {
                $tenantId = null;
            } elseif (!empty($_GET['tenant_id'])) {
                $tenantId = (string)$_GET['tenant_id'];
            }
        }

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            if ($tenantId === null) {
                Response::json(['success' => true, 'data' => []]);
                return;
            }
            $where[] = "nd.tenant_id = :tid";
            $params['tid'] = $tenantId;
        }

        if (!empty($_GET['type'])) {
            $type = $_GET['type'];
            if ($type === 'mikrotik') {
                $where[] = "(nd.vendor = 'mikrotik' OR nd.device_type = 'router')";
            } elseif ($type === 'olt') {
                $where[] = "(nd.device_type = 'olt' OR nd.vendor = 'olt' OR nd.vendor IN ('vsol', 'bdcom', 'huawei', 'zte', 'cdata', 'itlink', 'it-link', 'itcom', 'syrotech', 'focuscom', 'btpon', 'tbs', 'ip-com', 'atop'))";
            }
        }

        $whereSql = !empty($where) ? "WHERE " . implode(' AND ', $where) : "";
        $typeKey = !empty($_GET['type']) ? strtolower(trim((string)$_GET['type'])) : 'all';
        $cacheNs = 'network:' . (int)($tenantId ?: 0);

        $devices = RedisClient::rememberJson($cacheNs, "list:{$typeKey}", 30, static function () use ($db, $whereSql, $params) {
            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            MikrotikSyncService::ensureRouterUserAuditTable($db);
            $stmt = $db->prepare("SELECT
                nd.network_device_id, nd.tenant_id, nd.device_code, nd.device_name,
                nd.device_type, nd.vendor, nd.status, nd.connection_mode,
                nd.parent_router_id, pr.device_name AS parent_router_name,
                nd.target_lan_ip, nd.target_lan_port,
                nd.management_ip, nd.vpn_ip, nd.vpn_username, nd.dns_name,
                nd.management_port, nd.winbox_port, nd.remote_winbox_port, nd.web_port,
                nd.api_type, nd.api_username, nd.is_production, nd.custom_ping_interval, nd.auto_mac_bind,
                nd.snmp_community, nd.snmp_port, nd.pon_type, nd.total_pon_ports,
                nd.last_sync_at, nd.created_at, t.tenant_name, t.tenant_code,
                rua.router_total_users, rua.software_users, rua.missing_users_count, rua.audited_at
                FROM network_devices nd
                LEFT JOIN network_devices pr ON pr.network_device_id = nd.parent_router_id
                LEFT JOIN tenants t ON t.tenant_id = nd.tenant_id
                LEFT JOIN router_user_audits rua ON rua.network_device_id = nd.network_device_id
                {$whereSql}
                ORDER BY nd.network_device_id DESC");
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            return array_map(function($r) {
                $devId = (string)$r['network_device_id'];
                return [
                    'networkDeviceId' => $devId,
                    'deviceId' => $devId,
                    'device_id' => $devId,
                    'id' => $devId,
                    'deviceCode' => $r['device_code'],
                    'deviceName' => $r['device_name'],
                    'deviceType' => $r['device_type'],
                    'vendor' => $r['vendor'],
                    'status' => $r['status'],
                    'connectionMode' => $r['connection_mode'] ?? 'direct',
                    'parentRouterId' => !empty($r['parent_router_id']) ? (string)$r['parent_router_id'] : null,
                    'parentRouterName' => $r['parent_router_name'] ?? null,
                    'targetLanIp' => $r['target_lan_ip'] ?? null,
                    'targetLanPort' => !empty($r['target_lan_port']) ? (int)$r['target_lan_port'] : null,
                    'managementIp' => $r['management_ip'],
                    'vpnIp' => $r['vpn_ip'] ?? null,
                    'vpnUsername' => $r['vpn_username'] ?? null,
                    'dnsName' => $r['dns_name'] ?? null,
                    'managementPort' => (int)$r['management_port'],
                    'winboxPort' => $r['winbox_port'] ? (int)$r['winbox_port'] : null,
                    'remoteWinboxPort' => !empty($r['remote_winbox_port']) ? (int)$r['remote_winbox_port'] : null,
                    'webPort' => $r['web_port'] ? (int)$r['web_port'] : null,
                    'apiType' => $r['api_type'] ?? null,
                    'useSsl' => (($r['api_type'] ?? '') === 'api-ssl' || (int)$r['management_port'] === 8729),
                    'apiUsername' => $r['api_username'],
                    'isProduction' => (bool)$r['is_production'],
                    'autoMacBind' => !empty($r['auto_mac_bind']),
                    'customPingInterval' => $r['custom_ping_interval'],
                    'snmpCommunity' => $r['snmp_community'] ?? 'public',
                    'snmpPort' => (int)($r['snmp_port'] ?? 161),
                    'ponType' => $r['pon_type'] ?? 'gpon',
                    'totalPonPorts' => (int)($r['total_pon_ports'] ?? 8),
                    'lastSyncAt' => $r['last_sync_at'],
                    'createdAt' => $r['created_at'],
                    'tenantId' => (string)$r['tenant_id'],
                    'tenantName' => $r['tenant_name'] ?? null,
                    'tenantCode' => $r['tenant_code'] ?? null,
                    // Real-time calculated status
                    'pingStatus' => ($r['status'] === 'active' || $r['status'] === 'online') ? 'online' : ($r['status'] === 'auth_failed' ? 'auth_failed' : 'offline'),
                    'latencyMs' => ($r['status'] === 'active' || $r['status'] === 'online') ? 12 : null,
                    'offlineSince' => ($r['status'] === 'offline' && !empty($r['last_sync_at'])) ? date('c', strtotime($r['last_sync_at']) ?: time()) : null,
                    'userAudit' => !empty($r['audited_at']) ? [
                        'routerTotal' => (int)($r['router_total_users'] ?? 0),
                        'inSoftware' => (int)($r['software_users'] ?? 0),
                        'missingCount' => (int)($r['missing_users_count'] ?? 0),
                        'auditedAt' => $r['audited_at'],
                    ] : null,
                ];
            }, $rows);
        });

        Response::json([
            'success' => true,
            'data' => $devices,
            'devices' => $devices,
        ]);
    }

    public static function show(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id, 'tid' => $tenantId]);
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id]);
        }
        $r = $stmt->fetch();

        if (!$r) {
            Response::error('Device not found', 404);
        }

        $devId = (string)$r['network_device_id'];
        $device = [
            'networkDeviceId' => $devId,
            'deviceId' => $devId,
            'device_id' => $devId,
            'id' => $devId,
            'deviceCode' => $r['device_code'],
            'deviceName' => $r['device_name'],
            'deviceType' => $r['device_type'],
            'vendor' => $r['vendor'],
            'status' => $r['status'],
            'connectionMode' => $r['connection_mode'] ?? 'direct',
            'parentRouterId' => !empty($r['parent_router_id']) ? (string)$r['parent_router_id'] : null,
            'targetLanIp' => $r['target_lan_ip'] ?? null,
            'targetLanPort' => !empty($r['target_lan_port']) ? (int)$r['target_lan_port'] : null,
            'managementIp' => $r['management_ip'],
            'vpnIp' => $r['vpn_ip'] ?? null,
            'vpnUsername' => $r['vpn_username'] ?? null,
            'dnsName' => $r['dns_name'] ?? null,
            'managementPort' => (int)$r['management_port'],
            'winboxPort' => $r['winbox_port'] ? (int)$r['winbox_port'] : null,
            'remoteWinboxPort' => !empty($r['remote_winbox_port']) ? (int)$r['remote_winbox_port'] : null,
            'webPort' => $r['web_port'] ? (int)$r['web_port'] : null,
            'apiType' => $r['api_type'] ?? null,
            'useSsl' => (($r['api_type'] ?? '') === 'api-ssl' || (int)$r['management_port'] === 8729),
            'apiUsername' => $r['api_username'],
            'isProduction' => (bool)$r['is_production'],
            'autoMacBind' => !empty($r['auto_mac_bind']),
            'customPingInterval' => $r['custom_ping_interval'],
            'snmpCommunity' => $r['snmp_community'] ?? 'public',
            'snmpPort' => (int)($r['snmp_port'] ?? 161),
            'ponType' => $r['pon_type'] ?? 'gpon',
            'totalPonPorts' => (int)($r['total_pon_ports'] ?? 8),
            'lastSyncAt' => $r['last_sync_at'],
            'telemetry' => json_decode($r['telemetry'] ?? '{}', true) ?: [],
            'createdAt' => $r['created_at'],
            'pingStatus' => ($r['status'] === 'active' || $r['status'] === 'online') ? 'online' : ($r['status'] === 'auth_failed' ? 'auth_failed' : 'offline'),
            'latencyMs' => ($r['status'] === 'active' || $r['status'] === 'online') ? 12 : null,
        ];

        Response::json([
            'success' => true,
            'data' => $device,
        ]);
    }

    public static function dropdown(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Access denied.', 403);
            return;
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $where = [];
        $params = [];

        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            if ($tenantId === null) {
                Response::json(['success' => true, 'data' => []]);
                return;
            }
            $where[] = "tenant_id = :tid";
            $params['tid'] = $tenantId;
        }

        $type = !empty($_GET['type']) ? strtolower(trim($_GET['type'])) : 'router';

        if ($type === 'router' || $type === 'mikrotik') {
            $where[] = "(device_type = 'router' OR vendor = 'mikrotik') AND device_type != 'olt'";
        } elseif ($type === 'olt') {
            $where[] = "(device_type = 'olt' OR vendor IN ('olt', 'vsol', 'bdcom', 'huawei', 'zte', 'cdata', 'itlink', 'it-link', 'itcom', 'syrotech', 'focuscom', 'btpon', 'tbs', 'ip-com', 'atop'))";
        } elseif ($type !== 'all') {
            $where[] = "device_type = :dtype";
            $params['dtype'] = $type;
        }

        // Strict Server Isolation: Resellers, Sub-Resellers & Agents can ONLY see their assigned server
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
        if ($callerLevel > 0 && ($type === 'router' || $type === 'mikrotik' || $type === 'all')) {
            $assignedServerId = HierarchySecurityService::getAssignedServerId((int)$user['user_id']);
            if ($assignedServerId) {
                $where[] = "network_device_id = :assigned_did";
                $params['assigned_did'] = $assignedServerId;
            } else {
                $where[] = "1 = 0";
            }
        }

        $whereSql = !empty($where) ? "WHERE " . implode(' AND ', $where) : "";
        $sql = "SELECT network_device_id as id, device_name as name, device_type as type, vendor, status 
            FROM network_devices {$whereSql} ORDER BY device_name ASC";
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $data = array_map(function($r) {
            $id = (string)$r['id'];
            return [
                'id' => $id,
                'networkDeviceId' => $id,
                'deviceId' => $id,
                'name' => $r['name'],
                'type' => $r['type'],
                'vendor' => $r['vendor'],
                'status' => $r['status'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $data,
        ]);
    }

    public static function nextCode(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        if (self::isSaasOperator($user) && !empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all') {
            $tenantId = (string)$_GET['tenant_id'];
        }
        $db = Database::getConnection();

        $code = TenantSequenceService::peekNextCode($db, (string)($tenantId ?? 1), 'device', 6);
        Response::json(['deviceCode' => $code]);
    }

    public static function create(?array $overrideData = null): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $data = $overrideData ?? (json_decode(file_get_contents('php://input'), true) ?: []);

        if (self::isSaasOperator($user)) {
            if (!empty($data['tenantId'])) {
                $tenantId = (string)$data['tenantId'];
            } elseif (!empty($data['tenant_id'])) {
                $tenantId = (string)$data['tenant_id'];
            }
        }

        if (empty($tenantId)) {
            Response::error('Please select an ISP for this device', 400);
            return;
        }

        $deviceName = trim($data['deviceName'] ?? $data['name'] ?? '');
        $connectionMode = strtolower(trim((string)($data['connectionMode'] ?? 'direct')));
        if (!in_array($connectionMode, ['direct', 'vpn_tunnel'], true)) {
            $connectionMode = 'direct';
        }
        $ip = trim($data['managementIp'] ?? $data['ipAddress'] ?? '');

        if (empty($deviceName)) {
            Response::error('Device name is required', 400);
            return;
        }

        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);

        // Strictly pure numeric globally unique device ID (Base 300000 -> 300001...)
        // System-enforced: cannot be cut, modified, or manually overridden
        $code = TenantSequenceService::generateNextCode($db, (string)$tenantId, 'device', 6);

        $deviceType = $data['deviceType'] ?? 'router';
        $parentRouterId = !empty($data['parentRouterId']) ? (int)$data['parentRouterId'] : null;
        $targetLanIp = isset($data['targetLanIp']) ? trim((string)$data['targetLanIp']) : null;
        $targetLanPort = isset($data['targetLanPort']) && $data['targetLanPort'] !== '' ? (int)$data['targetLanPort'] : null;
        $parentRouter = null;

        if ($connectionMode === 'vpn_tunnel' && !in_array($deviceType, ['router', 'olt'], true)) {
            $connectionMode = 'direct';
        }
        if ($connectionMode === 'direct' && $ip === '') {
            $ip = '192.168.88.1';
        } elseif ($connectionMode === 'direct' && $ip !== '') {
            self::assertSafeTargetHost($ip, $db, $user, $tenantId ? (string)$tenantId : null, true);
        }

        $vpnIp = null;
        $vpnUsername = null;
        $vpnPasswordEnc = null;
        $dnsName = !empty($data['dnsName']) ? trim((string)$data['dnsName']) : null;
        $hubCfg = null;
        $autoApiUsername = null;
        $autoApiPassword = null;
        $vendor = $data['vendor'] ?? ($deviceType === 'olt' ? 'olt' : ($deviceType === 'router' ? 'mikrotik' : 'other'));
        $defaultPort = $deviceType === 'olt' ? 23 : ($deviceType === 'router' ? 8728 : 80);
        $webPort = isset($data['webPort']) ? (int)$data['webPort'] : 80;
        $port = isset($data['managementPort']) ? (int)$data['managementPort'] : $defaultPort;
        $isOltViaRouter = ($deviceType === 'olt' && $connectionMode === 'vpn_tunnel');

        if ($deviceType === 'router' && $connectionMode === 'vpn_tunnel') {
            $hubCfg = VpnHubService::getHubConfig($db, false);
            $vpnIp = VpnHubService::allocateStaticVpnIp($db);
            $creds = VpnHubService::generateRouterVpnCredentials((int)$tenantId, $code);
            $vpnUsername = $creds['username'];
            $vpnPasswordEnc = VpnHubService::encryptSecret($creds['password']);
            $ip = $vpnIp;
            if (!$dnsName) {
                $dnsName = $hubCfg['vpnPublicDomain'];
            }
            $autoApiUsername = VpnHubService::generateAutoApiUsername();
            $autoApiPassword = substr(str_replace(['+', '/', '='], ['A', '9', 'x'], base64_encode(random_bytes(15))), 0, 16);
            $port = VpnHubService::allocateUniquePort($db, 18000, 34999);
        } elseif ($isOltViaRouter) {
            if (empty($parentRouterId)) {
                Response::error('Please select the ISP MikroTik router for this OLT.', 400);
                return;
            }
            $prStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid AND tenant_id = :tid AND (device_type = 'router' OR vendor = 'mikrotik') LIMIT 1");
            $prStmt->execute(['rid' => $parentRouterId, 'tid' => (int)$tenantId]);
            $parentRouter = $prStmt->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$parentRouter) {
                Response::error('Selected ISP router was not found in this organization.', 404);
                return;
            }
            if (empty($targetLanIp)) {
                $targetLanIp = $ip;
            }
            if (!filter_var($targetLanIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                Response::error('Valid OLT private IPv4 address is required.', 400);
                return;
            }
            self::assertSafeTargetHost($targetLanIp, $db, $user, $tenantId ? (string)$tenantId : null, true);

            $isTelnetOnlyOlt = ($webPort === 0 && $port > 0);
            if (empty($targetLanPort)) {
                $targetLanPort = $isTelnetOnlyOlt ? ($port ?: 23) : ($webPort ?: 80);
            }
            if ($targetLanPort < 1 || $targetLanPort > 65535) {
                Response::error('OLT LAN port must be between 1 and 65535.', 400);
                return;
            }

            $routerMode = strtolower(trim((string)($parentRouter['connection_mode'] ?? 'direct')));
            $routerReachableIp = ($routerMode === 'vpn_tunnel' && !empty($parentRouter['vpn_ip']))
                ? trim((string)$parentRouter['vpn_ip'])
                : trim((string)$parentRouter['management_ip']);
            if ($routerReachableIp === '') {
                Response::error('Selected ISP router has no reachable IP address.', 400);
                return;
            }

            $forwardedPort = VpnHubService::allocateUniquePort($db, 20000, 34999);
            $ip = $routerReachableIp;
            if ($isTelnetOnlyOlt) {
                $port = $forwardedPort;
                $webPort = 0;
            } else {
                $webPort = $forwardedPort;
                $port = 0;
            }
        }
        $rawWinbox = isset($data['winboxPort']) && $data['winboxPort'] !== '' ? (int)$data['winboxPort'] : null;
        $winbox = ($rawWinbox !== null && $rawWinbox >= 1 && $rawWinbox <= 65535)
            ? $rawWinbox
            : ($deviceType === 'router' ? 8291 : null);
        $rawApiType = strtolower(trim((string)($data['apiType'] ?? '')));
        if ($deviceType === 'router' && $connectionMode === 'vpn_tunnel') {
            $apiType = 'api';
        } elseif (in_array($rawApiType, ['api', 'api-ssl', 'rest'], true)) {
            $apiType = $rawApiType;
        } elseif ($deviceType === 'router' || $vendor === 'mikrotik') {
            if ($port === 8729 || !empty($data['useSsl'])) {
                $apiType = 'api-ssl';
            } elseif (in_array($port, [80, 443, 8080, 50000], true)) {
                $apiType = 'rest';
            } else {
                $apiType = 'api';
            }
        } else {
            $apiType = null;
        }
        if ($deviceType === 'router' && $connectionMode === 'vpn_tunnel') {
            $effectiveApiUsername = $autoApiUsername;
            $effectiveApiPassword = $autoApiPassword;
        } else {
            $effectiveApiUsername = trim((string)($data['apiUsername'] ?? ''));
            if ($effectiveApiUsername === '') {
                $effectiveApiUsername = 'admin';
            }
            $effectiveApiPassword = (string)($data['apiPassword'] ?? '');
        }
        $snmpCommunity = $data['snmpCommunity'] ?? 'public';
        $snmpPort = isset($data['snmpPort']) ? (int)$data['snmpPort'] : 161;
        $ponType = $data['ponType'] ?? 'gpon';
        $totalPonPorts = isset($data['totalPonPorts']) ? (int)$data['totalPonPorts'] : 8;
        $autoMacBind = !empty($data['autoMacBind']) ? 1 : 0;

        try {
            $stmt = $db->prepare("INSERT INTO network_devices 
                (tenant_id, device_code, device_name, device_type, vendor, status, connection_mode, parent_router_id, target_lan_ip, target_lan_port, management_ip, vpn_ip, vpn_username, vpn_password, dns_name, management_port, winbox_port, web_port, api_type, api_username, api_password, snmp_community, snmp_port, pon_type, total_pon_ports, auto_mac_bind)
                VALUES (:tid, :code, :name, :type, :vendor, 'active', :conn_mode, :parent_rid, :target_lan_ip, :target_lan_port, :ip, :vpn_ip, :vpn_user, :vpn_pass, :dns_name, :port, :winbox, :web, :api_type, :user, :pwd, :snmp_comm, :snmp_port, :pon_type, :pon_ports, :auto_mac_bind)");
            $stmt->execute([
                'tid' => $tenantId,
                'code' => $code,
                'name' => $deviceName,
                'type' => $deviceType,
                'vendor' => $vendor,
                'conn_mode' => $connectionMode,
                'parent_rid' => $isOltViaRouter ? $parentRouterId : null,
                'target_lan_ip' => $isOltViaRouter ? $targetLanIp : null,
                'target_lan_port' => $isOltViaRouter ? $targetLanPort : null,
                'ip' => $ip,
                'vpn_ip' => $vpnIp,
                'vpn_user' => $vpnUsername,
                'vpn_pass' => $vpnPasswordEnc,
                'dns_name' => $dnsName,
                'port' => $port,
                'winbox' => $winbox,
                'web' => $webPort,
                'api_type' => $apiType,
                'user' => $effectiveApiUsername,
                'pwd' => $effectiveApiPassword,
                'snmp_comm' => $snmpCommunity,
                'snmp_port' => $snmpPort,
                'pon_type' => $ponType,
                'pon_ports' => $totalPonPorts,
                'auto_mac_bind' => $autoMacBind,
            ]);

            $id = $db->lastInsertId();
            $vpnResult = null;
            $vpnScript = null;
            $oltNatResult = null;
            $savedRow = null;
            $isRouterDevice = ($deviceType === 'router' || strtolower($vendor) === 'mikrotik');
            if ($id && ($connectionMode === 'vpn_tunnel' || $isRouterDevice)) {
                $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id LIMIT 1");
                $rStmt->execute(['id' => $id]);
                $savedRow = $rStmt->fetch(PDO::FETCH_ASSOC) ?: null;
            }
            if ($deviceType === 'router' && $connectionMode === 'vpn_tunnel' && $savedRow) {
                $vpnResult = VpnHubService::provisionSecretOnHub($db, $savedRow);
                $vpnScript = VpnHubService::generateRemoteRouterVpnScript($db, $savedRow);
            } elseif ($isOltViaRouter && $savedRow) {
                $oltNatResult = VpnHubService::provisionOltRouterForward($db, $savedRow, $parentRouter);
            } elseif ($isRouterDevice && $connectionMode === 'direct' && $savedRow && !empty($savedRow['management_ip']) && !empty($savedRow['api_username'])) {
                try {
                    require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                    $api = MikrotikSyncService::connect($savedRow, 2, true);
                    if ($api) {
                        $api->disconnect();
                        $rStmt = $db->prepare("SELECT winbox_port FROM network_devices WHERE network_device_id = :id LIMIT 1");
                        $rStmt->execute(['id' => $id]);
                        $refreshedWp = $rStmt->fetchColumn();
                        if ($refreshedWp) {
                            $winbox = (int)$refreshedWp;
                        }
                    }
                } catch (\Throwable $e) {}
            }

            $isOlt = ($deviceType === 'olt') || in_array(strtolower($vendor), [
                'olt', 'vsol', 'bdcom', 'huawei', 'zte', 'cdata', 'itlink', 'it-link', 'itcom', 'syrotech', 'focuscom', 'btpon', 'tbs', 'ip-com', 'atop'
            ], true);
            $syncStatus = null;
            if ($isOlt && $id && (!$isOltViaRouter || !empty($oltNatResult['provisioned']))) {
                $syncStatus = self::launchBackgroundOltSync((int)$id, $deviceName, $ip);
            }
            RedisClient::invalidateTenantScope($tenantId, ['network', 'packages']);
            RedisClient::bumpNamespaceVersion('network:0');

            Response::json([
                'success' => true,
                'message' => $isOlt
                    ? ($isOltViaRouter && empty($oltNatResult['provisioned'])
                        ? ($oltNatResult['message'] ?? 'OLT saved, but router NAT setup failed.')
                        : 'OLT device added and background sync started')
                    : 'Network device added successfully',
                'syncStarted' => ($isOlt && (!$isOltViaRouter || !empty($oltNatResult['provisioned']))),
                'data' => [
                    'deviceId' => (string)$id,
                    'deviceCode' => $code,
                    'deviceName' => $deviceName,
                    'connectionMode' => $connectionMode,
                    'parentRouterId' => $isOltViaRouter ? (string)$parentRouterId : null,
                    'targetLanIp' => $isOltViaRouter ? $targetLanIp : null,
                    'targetLanPort' => $isOltViaRouter ? $targetLanPort : null,
                    'managementIp' => $ip,
                    'managementPort' => $port,
                    'webPort' => $webPort,
                    'winboxPort' => $winbox,
                    'vpnIp' => $vpnIp,
                    'vpnUsername' => $vpnUsername,
                    'vpnPublicDomain' => $hubCfg ? $hubCfg['vpnPublicDomain'] : null,
                    'vpnSstpPort' => $hubCfg ? $hubCfg['vpnSstpPort'] : null,
                    'vpnProvisioned' => $vpnResult ? (bool)$vpnResult['provisioned'] : null,
                    'vpnMessage' => $vpnResult['message'] ?? null,
                    'vpnScript' => $vpnScript,
                    'routerNatProvisioned' => $oltNatResult ? (bool)$oltNatResult['provisioned'] : null,
                    'routerNatMessage' => $oltNatResult['message'] ?? null,
                    'syncStatus' => $syncStatus,
                ],
            ], 201);
        } catch (Throwable $e) {
            if ($e instanceof PDOException && (int)($e->errorInfo[1] ?? 0) === 1062) {
                Response::error('Duplicate device ID detected. Device code must be globally unique across all networks.', 409);
            }
            error_log('Create network device error: ' . $e->getMessage());
            Response::error('Failed to create network device. Please try again later.', 500);
        }
    }

    public static function createOlt(): void {
        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true) ?: [];
        $data['deviceType'] = 'olt';
        if (empty($data['vendor']) || $data['vendor'] === 'mikrotik') {
            $data['vendor'] = 'vsol';
        }
        self::create($data);
    }

    public static function update(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);

        $curWhere = "network_device_id = :id";
        $curParams = ['id' => $id];
        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $curWhere .= " AND tenant_id = :tid";
            $curParams['tid'] = $tenantId;
        }
        $curStmt = $db->prepare("SELECT * FROM network_devices WHERE {$curWhere} LIMIT 1");
        $curStmt->execute($curParams);
        $existingDevice = $curStmt->fetch(PDO::FETCH_ASSOC);
        if (!$existingDevice) {
            Response::error('Device not found', 404);
            return;
        }

        $fields = [];
        $params = ['id' => $id];
        $devType = strtolower(trim((string)($existingDevice['device_type'] ?? 'router')));
        $oldMode = $existingDevice['connection_mode'] ?? 'direct';
        $targetMode = isset($data['connectionMode'])
            ? (strtolower(trim((string)$data['connectionMode'])) === 'vpn_tunnel' ? 'vpn_tunnel' : 'direct')
            : $oldMode;

        if (!in_array($devType, ['router', 'olt'], true)) {
            $targetMode = 'direct';
        }

        $vpnActionNeeded = null;
        $oltNatAction = null;
        $oltOldParentId = !empty($existingDevice['parent_router_id']) ? (int)$existingDevice['parent_router_id'] : 0;
        $oltParentRouter = null;

        if ($devType === 'olt') {
            if ($targetMode === 'vpn_tunnel') {
                $effVendor = strtolower(trim((string)($data['vendor'] ?? $existingDevice['vendor'] ?? 'vsol')));
                $nextParentRid = isset($data['parentRouterId'])
                    ? (int)$data['parentRouterId']
                    : (int)($existingDevice['parent_router_id'] ?? 0);
                $nextTargetLanIp = isset($data['targetLanIp'])
                    ? trim((string)$data['targetLanIp'])
                    : trim((string)($existingDevice['target_lan_ip'] ?? ''));
                $nextTargetLanPort = isset($data['targetLanPort']) && $data['targetLanPort'] !== ''
                    ? (int)$data['targetLanPort']
                    : (int)($existingDevice['target_lan_port'] ?? 0);

                if ($nextParentRid <= 0) {
                    Response::error('Please select the ISP MikroTik router for this OLT.', 400);
                    return;
                }
                $prStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid AND tenant_id = :tid AND (device_type = 'router' OR vendor = 'mikrotik') LIMIT 1");
                $prStmt->execute(['rid' => $nextParentRid, 'tid' => (int)$existingDevice['tenant_id']]);
                $oltParentRouter = $prStmt->fetch(PDO::FETCH_ASSOC) ?: null;
                if (!$oltParentRouter) {
                    Response::error('Selected ISP router was not found in this organization.', 404);
                    return;
                }
                if ($nextTargetLanIp === '' && isset($data['managementIp'])) {
                    $nextTargetLanIp = trim((string)$data['managementIp']);
                }
                if (!filter_var($nextTargetLanIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    Response::error('Valid OLT private IPv4 address is required.', 400);
                    return;
                }
                self::assertSafeTargetHost($nextTargetLanIp, $db, $user, (string)$existingDevice['tenant_id'], true);

                $isTelnetOnlyOlt = (
                    (isset($data['webPort']) && (int)$data['webPort'] === 0)
                    || (!isset($data['webPort']) && (int)($existingDevice['web_port'] ?? 0) === 0 && (int)($existingDevice['management_port'] ?? 0) > 0)
                );
                if ($nextTargetLanPort <= 0) {
                    $nextTargetLanPort = $isTelnetOnlyOlt
                        ? ((int)($data['managementPort'] ?? $existingDevice['management_port'] ?? 23) ?: 23)
                        : ((int)($data['webPort'] ?? $existingDevice['web_port'] ?? 80) ?: 80);
                }
                if ($nextTargetLanPort < 1 || $nextTargetLanPort > 65535) {
                    Response::error('OLT LAN port must be between 1 and 65535.', 400);
                    return;
                }

                $rMode = strtolower(trim((string)($oltParentRouter['connection_mode'] ?? 'direct')));
                $routerReachableIp = ($rMode === 'vpn_tunnel' && !empty($oltParentRouter['vpn_ip']))
                    ? trim((string)$oltParentRouter['vpn_ip'])
                    : trim((string)$oltParentRouter['management_ip']);
                if ($routerReachableIp === '') {
                    Response::error('Selected ISP router has no reachable IP address.', 400);
                    return;
                }

                $existingFwdPort = $isTelnetOnlyOlt
                    ? (int)($existingDevice['management_port'] ?? 0)
                    : (int)($existingDevice['web_port'] ?? 0);
                $forwardedPort = ($oldMode === 'vpn_tunnel' && $existingFwdPort >= 20000 && $existingFwdPort <= 34999)
                    ? $existingFwdPort
                    : VpnHubService::allocateUniquePort($db, 20000, 34999, (int)$id);

                $fields[] = "connection_mode = :conn_mode";
                $params['conn_mode'] = 'vpn_tunnel';
                $fields[] = "parent_router_id = :parent_rid";
                $params['parent_rid'] = $nextParentRid;
                $fields[] = "target_lan_ip = :target_lan_ip";
                $params['target_lan_ip'] = $nextTargetLanIp;
                $fields[] = "target_lan_port = :target_lan_port";
                $params['target_lan_port'] = $nextTargetLanPort;
                $fields[] = "management_ip = :olt_fwd_ip";
                $params['olt_fwd_ip'] = $routerReachableIp;
                if ($isTelnetOnlyOlt) {
                    $fields[] = "management_port = :olt_fwd_mport";
                    $fields[] = "web_port = 0";
                    $params['olt_fwd_mport'] = $forwardedPort;
                } else {
                    $fields[] = "web_port = :olt_fwd_wport";
                    $fields[] = "management_port = 0";
                    $params['olt_fwd_wport'] = $forwardedPort;
                }
                unset($data['managementIp'], $data['webPort'], $data['managementPort']);
                $oltNatAction = 'provision';
            } elseif ($oldMode === 'vpn_tunnel') {
                $fields[] = "connection_mode = :conn_mode";
                $params['conn_mode'] = 'direct';
                $fields[] = "parent_router_id = NULL";
                $fields[] = "target_lan_ip = NULL";
                $fields[] = "target_lan_port = NULL";
                $oltNatAction = 'remove';
            }
        } elseif ($targetMode !== $oldMode) {
            $fields[] = "connection_mode = :conn_mode";
            $params['conn_mode'] = $targetMode;

            if ($targetMode === 'vpn_tunnel') {
                $assignedIp = !empty($existingDevice['vpn_ip'])
                    ? $existingDevice['vpn_ip']
                    : VpnHubService::allocateStaticVpnIp($db, null, null, (int)$existingDevice['network_device_id']);
                $creds = !empty($existingDevice['vpn_username']) && !empty($existingDevice['vpn_password'])
                    ? ['username' => $existingDevice['vpn_username'], 'password' => VpnHubService::decryptSecret($existingDevice['vpn_password'])]
                    : VpnHubService::generateRouterVpnCredentials((int)$existingDevice['tenant_id'], (string)$existingDevice['device_code'], (int)$existingDevice['network_device_id']);

                $fields[] = "vpn_ip = :vpn_ip";
                $fields[] = "vpn_username = :vpn_user";
                $fields[] = "vpn_password = :vpn_pass";
                $fields[] = "management_ip = :vpn_mgmt_ip";
                $params['vpn_ip'] = $assignedIp;
                $params['vpn_user'] = $creds['username'];
                $params['vpn_pass'] = VpnHubService::encryptSecret($creds['password']);
                $params['vpn_mgmt_ip'] = $assignedIp;

                $hubCfg = VpnHubService::getHubConfig($db, false);
                if (!isset($data['dnsName']) || trim((string)$data['dnsName']) === '') {
                    $fields[] = "dns_name = :vpn_dns";
                    $params['vpn_dns'] = $hubCfg['vpnPublicDomain'];
                }
                $vpnActionNeeded = 'provision';
            } else {
                $fields[] = "vpn_ip = NULL";
                $fields[] = "vpn_username = NULL";
                $fields[] = "vpn_password = NULL";
                $vpnActionNeeded = 'remove';
            }
        } elseif ($targetMode === 'vpn_tunnel') {
            // Preserve static VPN IP when in vpn_tunnel mode (never change on edit/disconnect)
            if (isset($data['deviceName'])) {
                $vpnActionNeeded = 'provision';
            }
        }

        if (isset($data['deviceName'])) {
            $fields[] = "device_name = :name";
            $params['name'] = $data['deviceName'];
        }
        if (isset($data['vendor'])) {
            $fields[] = "vendor = :vendor";
            $params['vendor'] = $data['vendor'];
        }
        if (isset($data['managementIp']) && $targetMode === 'direct') {
            $nextIp = trim((string)$data['managementIp']);
            if ($nextIp !== '') {
                self::assertSafeTargetHost($nextIp, $db, $user, $tenantId ? (string)$tenantId : null, true);
            }
            $fields[] = "management_ip = :ip";
            $params['ip'] = $nextIp;
        }
        if (isset($data['dnsName'])) {
            $fields[] = "dns_name = :dns";
            $params['dns'] = $data['dnsName'] !== '' ? $data['dnsName'] : null;
        }
        if (isset($data['managementPort'])) {
            $fields[] = "management_port = :port";
            $params['port'] = (int)$data['managementPort'];
        }
        if (array_key_exists('winboxPort', $data)) {
            $wpVal = ($data['winboxPort'] !== null && $data['winboxPort'] !== '') ? (int)$data['winboxPort'] : 0;
            $fields[] = "winbox_port = :winbox";
            $params['winbox'] = ($wpVal >= 1 && $wpVal <= 65535) ? $wpVal : null;
        }
        if (isset($data['webPort'])) {
            $fields[] = "web_port = :web";
            $params['web'] = (int)$data['webPort'];
        }
        if (isset($data['apiType'])) {
            $rawApiType = strtolower(trim((string)$data['apiType']));
            if (in_array($rawApiType, ['api', 'api-ssl', 'rest'], true)) {
                $fields[] = "api_type = :api_type";
                $params['api_type'] = $rawApiType;
            }
        }
        if (isset($data['apiUsername'])) {
            $fields[] = "api_username = :user";
            $params['user'] = $data['apiUsername'];
        }
        if (isset($data['apiPassword'])) {
            $fields[] = "api_password = :pwd";
            $params['pwd'] = $data['apiPassword'];
        }
        if (isset($data['snmpCommunity'])) {
            $fields[] = "snmp_community = :snmp_comm";
            $params['snmp_comm'] = $data['snmpCommunity'];
        }
        if (isset($data['snmpPort'])) {
            $fields[] = "snmp_port = :snmp_port";
            $params['snmp_port'] = (int)$data['snmpPort'];
        }
        if (isset($data['ponType'])) {
            $fields[] = "pon_type = :pon_type";
            $params['pon_type'] = $data['ponType'];
        }
        if (isset($data['totalPonPorts'])) {
            $fields[] = "total_pon_ports = :pon_ports";
            $params['pon_ports'] = (int)$data['totalPonPorts'];
        }
        if (array_key_exists('autoMacBind', $data)) {
            $fields[] = "auto_mac_bind = :auto_mac_bind";
            $params['auto_mac_bind'] = !empty($data['autoMacBind']) ? 1 : 0;
        }

        if (!empty($fields)) {
            $where = "network_device_id = :id";
            if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
                $where .= " AND tenant_id = :tid";
                $params['tid'] = $tenantId;
            }
            $sql = "UPDATE network_devices SET " . implode(', ', $fields) . " WHERE {$where}";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            // Invalidate cached ping status and unreachable marker so updated port/protocol takes effect immediately
            require_once __DIR__ . '/../lib/RedisClient.php';
            $cacheDir = __DIR__ . '/../../cache';
            $devTenantId = $existingDevice['tenant_id'] ?? $tenantId ?? null;
            if ($devTenantId !== null) {
                RedisClient::cacheDel('ping:status:' . (int)$devTenantId, $cacheDir . '/ping_status_' . (int)$devTenantId . '.json');
                RedisClient::invalidateTenantScope($devTenantId, ['network', 'packages']);
            }
            RedisClient::bumpNamespaceVersion('network:0');
            RedisClient::cacheDel('ping:status:all', $cacheDir . '/ping_status_all.json');
            foreach (glob($cacheDir . '/ping_*.json') ?: [] as $cf) {
                @unlink($cf);
            }
            RedisClient::cacheDel('router:unreachable:' . (int)$id, __DIR__ . '/../cache/router_' . (int)$id . '_unreachable.txt');
            RedisClient::cacheDel('router:winbox_checked:' . (int)$id, __DIR__ . '/../cache/router_' . (int)$id . '_winbox_checked.txt');

            if ($vpnActionNeeded === 'remove' && !empty($existingDevice['vpn_username'])) {
                VpnHubService::removeSecretFromHub($db, $existingDevice['vpn_username'], (int)$id);
            } elseif ($vpnActionNeeded === 'provision') {
                $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id LIMIT 1");
                $rStmt->execute(['id' => $id]);
                $updatedDevice = $rStmt->fetch(PDO::FETCH_ASSOC);
                if ($updatedDevice) {
                    VpnHubService::provisionSecretOnHub($db, $updatedDevice);
                }
            }
        }

        $rStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id LIMIT 1");
        $rStmt->execute(['id' => $id]);
        $finalRow = $rStmt->fetch(PDO::FETCH_ASSOC);

        $oltNatResult = null;
        if ($oltNatAction === 'remove' && $oltOldParentId > 0) {
            VpnHubService::removeOltRouterForward($db, (int)$id, $oltOldParentId);
        } elseif ($oltNatAction === 'provision' && $finalRow) {
            if ($oltOldParentId > 0 && $oltOldParentId !== (int)($finalRow['parent_router_id'] ?? 0)) {
                VpnHubService::removeOltRouterForward($db, (int)$id, $oltOldParentId);
            }
            $oltNatResult = VpnHubService::provisionOltRouterForward($db, $finalRow, $oltParentRouter);
        }

        if ($finalRow && (strtolower((string)($finalRow['device_type'] ?? '')) === 'router' || strtolower((string)($finalRow['vendor'] ?? '')) === 'mikrotik')
            && !empty($finalRow['management_ip']) && !empty($finalRow['api_username'])) {
            try {
                require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                $api = MikrotikSyncService::connect($finalRow, 2, true);
                if ($api) {
                    $api->disconnect();
                    $rStmt->execute(['id' => $id]);
                    $finalRow = $rStmt->fetch(PDO::FETCH_ASSOC) ?: $finalRow;
                }
            } catch (\Throwable $e) {}
        }

        Response::json([
            'success' => true,
            'message' => ($oltNatResult && empty($oltNatResult['provisioned']))
                ? ($oltNatResult['message'] ?? 'OLT updated, but router NAT setup failed.')
                : 'Device updated successfully',
            'data' => [
                'deviceId' => $id,
                'connectionMode' => $finalRow['connection_mode'] ?? 'direct',
                'parentRouterId' => !empty($finalRow['parent_router_id']) ? (string)$finalRow['parent_router_id'] : null,
                'targetLanIp' => $finalRow['target_lan_ip'] ?? null,
                'targetLanPort' => !empty($finalRow['target_lan_port']) ? (int)$finalRow['target_lan_port'] : null,
                'managementIp' => $finalRow['management_ip'] ?? null,
                'managementPort' => isset($finalRow['management_port']) ? (int)$finalRow['management_port'] : null,
                'webPort' => isset($finalRow['web_port']) ? (int)$finalRow['web_port'] : null,
                'winboxPort' => !empty($finalRow['winbox_port']) ? (int)$finalRow['winbox_port'] : null,
                'vpnIp' => $finalRow['vpn_ip'] ?? null,
                'vpnUsername' => $finalRow['vpn_username'] ?? null,
                'routerNatProvisioned' => $oltNatResult ? (bool)$oltNatResult['provisioned'] : null,
                'routerNatMessage' => $oltNatResult['message'] ?? null,
            ],
        ]);
    }

    /**
     * Measure real-time reachability using direct TCP socket connection on IP:PORT.
     * Prevents false-positive ICMP replies when management IP is hosted on upstream gateway router.
     */
    public static function probeDevicePort(string $ip, array $portsToTry, float $timeout = 2.0): array {
        $ip = trim($ip);
        if (empty($ip)) {
            return [
                'online' => false,
                'status' => 'offline',
                'latencyMs' => null,
                'port' => null,
                'error' => 'No management IP configured',
                'method' => 'tcp_socket',
            ];
        }

        $lastError = 'Connection refused or timed out';
        foreach ($portsToTry as $port) {
            $port = (int)$port;
            if ($port <= 0 || $port > 65535) continue;

            $startTime = microtime(true);
            $errno = 0;
            $errstr = '';
            $fp = @fsockopen($ip, $port, $errno, $errstr, $timeout);
            $latency = round((microtime(true) - $startTime) * 1000, 1);

            if ($fp) {
                fclose($fp);
                return [
                    'online' => true,
                    'status' => 'online',
                    'latencyMs' => $latency,
                    'port' => $port,
                    'method' => 'tcp_socket',
                    'error' => null,
                ];
            }
            if ($errstr) $lastError = $errstr;
        }

        // If TCP port probe failed, test ICMP Ping to give actionable diagnostic
        $icmpAlive = false;
        $icmpLatency = null;
        if (function_exists('exec')) {
            $isWin = PHP_OS_FAMILY === 'Windows';
            $pingCmd = $isWin ? "ping -n 1 -w 1500 " . escapeshellarg($ip) : "ping -c 1 -W 2 " . escapeshellarg($ip) . " 2>&1";
            @exec($pingCmd, $pingOutput, $pingCode);
            if ($pingCode === 0) {
                $icmpAlive = true;
                $outputStr = implode(" ", $pingOutput ?? []);
                if (preg_match('/time[=<](\d+(?:\.\d+)?)\s*ms/i', $outputStr, $m)) {
                    $icmpLatency = (float)$m[1];
                }
            }
        }

        if ($icmpAlive) {
            $portsStr = implode(', ', array_filter($portsToTry));
            $lastError = "ICMP Ping replied ({$icmpLatency}ms), but TCP port [{$portsStr}] is unreachable/blocked. Check MikroTik /ip service or firewall rules.";
        }

        return [
            'online' => false,
            'status' => 'offline',
            'latencyMs' => null,
            'port' => $portsToTry[0] ?? null,
            'error' => $lastError,
            'method' => 'tcp_socket',
            'icmp_online' => $icmpAlive,
        ];
    }

    public static function getDeviceTargetPorts(array $device): array {
        $ports = [];
        $type = strtolower($device['device_type'] ?? 'router');

        if ($type === 'olt') {
            $vendor = strtolower(trim($device['vendor'] ?? ''));
            if ($vendor === 'bdcom') {
                // For BDCOM OLT: Check Web port (e.g. 2321 / 80) and Telnet CLI port (e.g. 23 / 1081)
                if (!empty($device['web_port'])) $ports[] = (int)$device['web_port'];
                if (!empty($device['management_port'])) $ports[] = (int)$device['management_port'];
                if (empty($ports)) $ports = [2321, 23, 1081, 80];
            } else {
                // For Web API OLTs (VSOL, BTPON, Focuscom): Web API port is priority
                if (!empty($device['web_port'])) $ports[] = (int)$device['web_port'];
                if (!empty($device['management_port'])) $ports[] = (int)$device['management_port'];
                if (empty($ports)) $ports = [80, 23];
            }
        } elseif (in_array($type, ['switch', 'access_point', 'firewall', 'other'], true)) {
            if (!empty($device['management_port'])) $ports[] = (int)$device['management_port'];
            if (!empty($device['web_port'])) $ports[] = (int)$device['web_port'];
            $ports = array_merge($ports, [80, 443, 23, 22]);
        } else {
            // For MikroTik / Router: Respect explicit api_type ('api', 'api-ssl', 'rest')
            $apiType = strtolower(trim((string)($device['api_type'] ?? '')));
            if ($apiType === 'rest') {
                $restPort = !empty($device['web_port']) ? (int)$device['web_port'] : (!empty($device['management_port']) ? (int)$device['management_port'] : 80);
                $ports[] = $restPort;
            } elseif ($apiType === 'api' || $apiType === 'api-ssl') {
                $apiPort = !empty($device['management_port']) ? (int)$device['management_port'] : ($apiType === 'api-ssl' ? 8729 : 8728);
                $ports[] = $apiPort;
                if (!empty($device['winbox_port'])) $ports[] = (int)$device['winbox_port'];
            } else {
                if (!empty($device['management_port'])) $ports[] = (int)$device['management_port'];
                if (!empty($device['winbox_port'])) $ports[] = (int)$device['winbox_port'];
                if (!empty($device['web_port'])) $ports[] = (int)$device['web_port'];
                if (empty($ports)) $ports = [8728, 8291];
            }
        }

        return array_values(array_unique(array_filter($ports)));
    }

    public static function pingNow(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
        }
        $device = $stmt->fetch();

        if (!$device) {
            Response::error('Device not found', 404);
        }

        $ip = trim($device['management_ip'] ?? '');
        if (empty($ip)) {
            Response::json([
                'success' => false,
                'action_status' => 'failed',
                'execution_time' => 0.01,
                'error_message' => 'No management IP configured for this device',
                'data' => [
                    'status' => 'offline',
                    'latencyMs' => null,
                    'method' => 'tcp_socket',
                ],
            ]);
            return;
        }

        $ports = self::getDeviceTargetPorts($device);
        $startTime = microtime(true);
        $probe = self::probeDevicePort($ip, $ports, 2.0);
        $execTime = round(microtime(true) - $startTime, 3);

        $status = $probe['status'];
        $latencyMs = $probe['latencyMs'];
        $errorMessage = $probe['error'];

        // If TCP port open on MikroTik router, verify credentials via RouterOS API or REST
        if ($probe['online'] && strtolower($device['device_type'] ?? '') === 'router' && !empty($device['api_username'])) {
            try {
                require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                $api = MikrotikSyncService::connect($device, 4, true);
                if (!$api) {
                    $status = 'auth_failed';
                    $errorMessage = 'TCP port connected, but authentication failed (invalid credentials or service disabled)';
                } else {
                    $api->disconnect();
                }
            } catch (\Throwable $e) {}
        }

        // Update real status in network_devices table
        $dbStatus = ($status === 'online') ? 'active' : (($status === 'auth_failed') ? 'auth_failed' : 'offline');
        $offlineSinceTs = null;
        if ($dbStatus === 'offline') {
            $offlineSinceTs = (($device['status'] ?? '') === 'offline' && !empty($device['last_sync_at']))
                ? (strtotime($device['last_sync_at']) ?: time())
                : time();
        }
        try {
            if ($dbStatus === 'offline' && ($device['status'] ?? '') === 'offline' && !empty($device['last_sync_at'])) {
                $upStmt = $db->prepare("UPDATE network_devices SET status = 'offline' WHERE network_device_id = :did");
                $upStmt->execute(['did' => $device['network_device_id']]);
            } else {
                $upStmt = $db->prepare("UPDATE network_devices SET status = :status, last_sync_at = NOW() WHERE network_device_id = :did");
                $upStmt->execute(['status' => $dbStatus, 'did' => $device['network_device_id']]);
            }
        } catch (\Throwable $e) {}

        Response::json([
            'success' => true,
            'action_status' => ($status === 'online') ? 'success' : 'failed',
            'execution_time' => $execTime,
            'error_message' => $errorMessage,
            'data' => [
                'status' => $status,
                'latencyMs' => $latencyMs,
                'offlineSince' => $offlineSinceTs ? date('c', $offlineSinceTs) : null,
                'portTested' => $probe['port'],
                'target' => "{$ip}:{$probe['port']}",
                'method' => 'tcp_socket',
            ],
        ]);
    }

    public static function updatePingInterval(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $customPingInterval = isset($data['customPingInterval']) && $data['customPingInterval'] !== null && $data['customPingInterval'] !== ''
            ? max(5, (int)$data['customPingInterval'])
            : null;

        $db = Database::getConnection();

        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
        }
        $device = $stmt->fetch();

        if (!$device) {
            Response::error('Device not found', 404);
            return;
        }

        $upStmt = $db->prepare("UPDATE network_devices SET custom_ping_interval = :interval, updated_at = NOW() WHERE network_device_id = :id");
        $upStmt->execute([
            'interval' => $customPingInterval,
            'id' => $device['network_device_id'],
        ]);

        Response::json([
            'success' => true,
            'message' => $customPingInterval 
                ? "Ping interval updated to {$customPingInterval} seconds" 
                : "Ping interval reset to default",
            'customPingInterval' => $customPingInterval,
        ]);
    }

    private static function inspectMikrotikSession(object $client): array {
        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $identity = 'MikroTik';
        try {
            $idRes = $client->comm('/system/identity/print');
            if (!empty($idRes[0]['name'])) {
                $identity = $idRes[0]['name'];
            }
        } catch (\Throwable $e) {}

        $version = '';
        $board = '';
        try {
            $res = $client->comm('/system/resource/print');
            if (!empty($res[0]['version'])) $version = $res[0]['version'];
            if (!empty($res[0]['board-name'])) $board = $res[0]['board-name'];
        } catch (\Throwable $e) {}

        $winboxPort = MikrotikSyncService::detectWinboxPort($client);

        $details = [];
        if ($version) $details[] = "v{$version}";
        if ($board) $details[] = $board;
        $detailStr = !empty($details) ? ' (' . implode(', ', $details) . ')' : '';

        return [
            'identity' => $identity,
            'version' => $version,
            'board' => $board,
            'winboxPort' => $winboxPort,
            'detailStr' => $detailStr,
        ];
    }

    private static function persistDetectedWinboxPort(PDO $db, ?int $winboxPort, array $input, array $user, string $ip): void {
        if ($winboxPort === null || $winboxPort < 1 || $winboxPort > 65535) {
            return;
        }
        try {
            $tenantId = AuthMiddleware::getTenantId();
            $deviceId = $input['deviceId'] ?? $input['networkDeviceId'] ?? null;
            if (!empty($deviceId)) {
                $sql = "UPDATE network_devices SET winbox_port = :wp WHERE network_device_id = :id";
                $params = ['wp' => $winboxPort, 'id' => $deviceId];
                if (($user['role'] ?? '') !== 'saas_admin' || $tenantId !== null) {
                    $sql .= " AND tenant_id = :tid";
                    $params['tid'] = $tenantId;
                }
                $db->prepare($sql)->execute($params);
            } elseif (!empty($ip) && $tenantId !== null) {
                $db->prepare("UPDATE network_devices SET winbox_port = :wp WHERE tenant_id = :tid AND management_ip = :ip AND (device_type = 'router' OR vendor = 'mikrotik')")
                   ->execute(['wp' => $winboxPort, 'tid' => $tenantId, 'ip' => $ip]);
            }
        } catch (\Throwable $e) {}
    }

    public static function testConnection(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $testType = strtolower(trim($input['testType'] ?? 'ping'));
        $deviceType = strtolower(trim($input['deviceType'] ?? 'router'));
        $vendor = strtolower(trim($input['vendor'] ?? ($deviceType === 'router' ? 'mikrotik' : 'vsol')));
        $connectionMode = strtolower(trim((string)($input['connectionMode'] ?? 'direct')));
        $parentRouterId = !empty($input['parentRouterId']) ? (int)$input['parentRouterId'] : 0;
        $targetLanIp = trim((string)($input['targetLanIp'] ?? ''));
        $targetLanPort = !empty($input['targetLanPort']) ? (int)$input['targetLanPort'] : 0;
        $rawIp = trim($input['managementIp'] ?? '');
        $username = trim($input['apiUsername'] ?? '');
        $password = (string)($input['apiPassword'] ?? '');
        $deviceId = !empty($input['deviceId']) ? (int)$input['deviceId'] : null;

        // Sanitize IP: strip http://, https://, and trailing slashes
        $ip = preg_replace('#^https?://#i', '', $rawIp);
        $ip = rtrim($ip, '/');

        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);
        $tenantId = AuthMiddleware::getTenantId();
        if (self::isSaasOperator($user)) {
            if (!empty($input['tenantId'])) {
                $tenantId = (string)$input['tenantId'];
            } elseif (!empty($input['tenant_id'])) {
                $tenantId = (string)$input['tenant_id'];
            }
        }

        // Support testing OLT behind an ISP router before saving (or reusing saved forward when editing)
        $savedOlt = null;
        if ($deviceId) {
            if ($user['role'] === 'saas_admin' && $tenantId === null) {
                $oStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did LIMIT 1");
                $oStmt->execute(['did' => $deviceId]);
            } else {
                $oStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
                $oStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
            }
            $savedOlt = $oStmt->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        if ($deviceType === 'olt' && $connectionMode === 'vpn_tunnel') {
            $checkLanIp = $targetLanIp !== '' ? $targetLanIp : $ip;
            if (!filter_var($checkLanIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                Response::error('Valid OLT private IPv4 address is required for testing', 400);
                return;
            }
            self::assertSafeTargetHost($checkLanIp, $db, $user, $tenantId ? (string)$tenantId : null, true);

            $sameSavedForward = $savedOlt
                && ($savedOlt['connection_mode'] ?? 'direct') === 'vpn_tunnel'
                && (int)($savedOlt['parent_router_id'] ?? 0) === $parentRouterId
                && trim((string)($savedOlt['target_lan_ip'] ?? '')) === $checkLanIp
                && ($targetLanPort <= 0 || (int)($savedOlt['target_lan_port'] ?? 0) === $targetLanPort)
                && !empty($savedOlt['management_ip'])
                && (!empty($savedOlt['web_port']) || !empty($savedOlt['management_port']));

            if ($sameSavedForward) {
                $ip = trim((string)$savedOlt['management_ip']);
                $input['webPort'] = (int)($savedOlt['web_port'] ?? 0);
                $input['managementPort'] = (int)($savedOlt['management_port'] ?? 0);
                $targetLanPort = (int)($savedOlt['target_lan_port'] ?? $targetLanPort);
            } else {
                if ($parentRouterId <= 0) {
                    Response::error('Please select the ISP MikroTik router first.', 400);
                    return;
                }
                if ($user['role'] === 'saas_admin' && $tenantId === null) {
                    $prStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid AND (device_type = 'router' OR vendor = 'mikrotik') LIMIT 1");
                    $prStmt->execute(['rid' => $parentRouterId]);
                } else {
                    $prStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :rid AND tenant_id = :tid AND (device_type = 'router' OR vendor = 'mikrotik') LIMIT 1");
                    $prStmt->execute(['rid' => $parentRouterId, 'tid' => (int)$tenantId]);
                }
                $parentRouter = $prStmt->fetch(PDO::FETCH_ASSOC) ?: null;
                if (!$parentRouter) {
                    Response::error('Selected ISP router was not found.', 404);
                    return;
                }
                if ($testType === 'ping') {
                    $lanPing = VpnHubService::testLanPingViaRouter($parentRouter, $checkLanIp);
                    Response::json($lanPing);
                    return;
                }
                Response::json([
                    'success' => false,
                    'status' => 'error',
                    'message' => 'Save the OLT first so port forwarding is auto-configured on the router, then run Login Test.',
                ]);
                return;
            }
        } else {
            if (empty($ip)) {
                Response::error('Management IP address is required for testing', 400);
                return;
            }
            self::assertSafeTargetHost($ip, $db, $user, $tenantId ? (string)$tenantId : null, true);
        }

        // On Edit OLT Login Test with blank password ("keep current"), reuse stored credential for authorized tenant
        if ($testType === 'login' && $password === '' && $savedOlt) {
            $savedPass = $savedOlt['api_password'] ?? '';
            if (is_string($savedPass) && $savedPass !== '') {
                $password = $savedPass;
            }
        }

        $managementPort = !empty($input['managementPort']) ? (int)$input['managementPort'] : null;
        $webPort = !empty($input['webPort']) ? (int)$input['webPort'] : null;
        $winboxPort = !empty($input['winboxPort']) ? (int)$input['winboxPort'] : null;
        $useSsl = !empty($input['useSsl']) || ($managementPort === 8729);
        if ($useSsl && empty($managementPort)) {
            $managementPort = 8729;
        }

        // ==========================================
        // 1. PING TEST
        // ==========================================
        if ($testType === 'ping') {
            $ports = [];
            $apiType = strtolower(trim((string)($input['apiType'] ?? '')));
            if ($deviceType === 'router' || $vendor === 'mikrotik') {
                if ($apiType === 'rest') {
                    $restPort = $webPort ?: ($managementPort && !in_array($managementPort, [8728, 8729], true) ? $managementPort : 80);
                    $ports = [$restPort];
                } elseif ($apiType === 'api' || $apiType === 'api-ssl') {
                    $apiPort = $managementPort ?: ($apiType === 'api-ssl' ? 8729 : 8728);
                    $ports[] = $apiPort;
                    if ($winboxPort) $ports[] = $winboxPort;
                } else {
                    if ($managementPort) $ports[] = $managementPort;
                    if ($webPort) $ports[] = $webPort;
                    if ($winboxPort) $ports[] = $winboxPort;
                    if (empty($ports)) $ports = $useSsl ? [8729, 8291, 443, 80] : [8728, 8729, 80, 8291];
                }
            } else {
                if ($vendor === 'bdcom') {
                    if ($webPort) $ports[] = $webPort;
                    if ($managementPort) $ports[] = $managementPort;
                    if (empty($ports)) $ports = [2321, 23, 1081, 80];
                } elseif (in_array($vendor, ['cdata', 'itlink', 'it-link', 'itcom', 'cortina'])) {
                    if ($webPort) $ports[] = $webPort;
                    if ($managementPort) $ports[] = $managementPort;
                    if (empty($ports)) $ports = [1014, 80, 8080, 23];
                } else {
                    if ($webPort) $ports[] = $webPort;
                    if ($managementPort) $ports[] = $managementPort;
                    if (empty($ports)) {
                        $def = ($vendor === 'btpon') ? 16148 : (($vendor === 'focuscom') ? 2322 : ($vendor === 'atop' ? 2000 : 80));
                        $ports = ($vendor === 'vsol') ? [443, 80, 23] : [$def, 80, 23];
                    }
                }
            }

            $probe = self::probeDevicePort($ip, $ports, 0.8);

            if ($probe['online']) {
                Response::json([
                    'success' => true,
                    'status' => 'online',
                    'latencyMs' => $probe['latencyMs'],
                    'port' => $probe['port'],
                    'message' => "PING Success! Device reached at {$ip}:{$probe['port']} in {$probe['latencyMs']} ms.",
                ]);
                return;
            } else {
                Response::json([
                    'success' => false,
                    'status' => 'offline',
                    'latencyMs' => null,
                    'message' => "PING Failed: Host at {$ip} is not responding on checked ports (" . implode(', ', $ports) . ").",
                    'error' => $probe['error'] ?? 'Connection timed out',
                ]);
                return;
            }
        }

        // ==========================================
        // 2. LOGIN TEST
        // ==========================================
        if ($testType === 'login') {
            if (empty($username)) {
                Response::error('Username is required for login test', 400);
                return;
            }

            try {
                if ($deviceType === 'router' || $vendor === 'mikrotik') {
                    $apiType = strtolower(trim($input['apiType'] ?? ''));
                    $isExplicitApi = ($apiType === 'api' || $apiType === 'api-ssl');
                    $isRest = ($apiType === 'rest') || (!$isExplicitApi && (
                        ($webPort > 0 && ($managementPort === $webPort || $managementPort === 0)) ||
                        in_array($managementPort, [80, 443, 8080, 50000], true)
                    ));

                    if ($isRest) {
                        require_once __DIR__ . '/../lib/MikrotikRestClient.php';
                        $targetPort = ($webPort > 0) ? $webPort : (($managementPort && $managementPort !== 8728 && $managementPort !== 8729) ? $managementPort : 80);
                        $restClient = new MikrotikRestClient();
                        $restClient->timeout = 5;
                        if ($restClient->connect($ip, $username, $password, $targetPort)) {
                            $info = self::inspectMikrotikSession($restClient);
                            $restClient->disconnect();
                            self::persistDetectedWinboxPort($db, $info['winboxPort'], $input, $user, $ip);

                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful via REST API (port {$targetPort})! Connected to '{$info['identity']}'{$info['detailStr']}.",
                                'data' => [
                                    'identity' => $info['identity'],
                                    'version' => $info['version'],
                                    'board' => $info['board'],
                                    'protocol' => 'REST / www',
                                    'winboxPort' => $info['winboxPort'],
                                ],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "REST API Login Failed on port {$targetPort}! " . ($restClient->error_str ?: 'Please verify username, password, or Web service.'),
                            ]);
                            return;
                        }
                    }

                    // Binary RouterOS API (API or API-SSL)
                    require_once __DIR__ . '/../lib/RouterosAPI.php';
                    $api = new RouterosAPI();
                    $api->port = $managementPort ?: (($apiType === 'api-ssl' || $useSsl) ? 8729 : 8728);
                    $api->ssl = ($apiType === 'api-ssl') || $useSsl || ($api->port === 8729);
                    $api->timeout = 4;

                    $connected = @$api->connect($ip, $username, $password);
                    if ($connected) {
                        $info = self::inspectMikrotikSession($api);
                        $api->disconnect();
                        self::persistDetectedWinboxPort($db, $info['winboxPort'], $input, $user, $ip);
                        $protoLabel = $api->ssl ? 'API-SSL' : 'RouterOS API';

                        Response::json([
                            'success' => true,
                            'status' => 'authenticated',
                            'message' => "Login Successful via {$protoLabel} (port {$api->port})! Connected to '{$info['identity']}'{$info['detailStr']}.",
                            'data' => [
                                'identity' => $info['identity'],
                                'version' => $info['version'],
                                'board' => $info['board'],
                                'protocol' => $protoLabel,
                                'winboxPort' => $info['winboxPort'],
                            ],
                        ]);
                        return;
                    }

                    // Only fall back to REST if apiType was NOT explicitly locked to 'api' / 'api-ssl'
                    if (!$isExplicitApi && $webPort > 0) {
                        require_once __DIR__ . '/../lib/MikrotikRestClient.php';
                        $restClient = new MikrotikRestClient();
                        $restClient->timeout = 5;
                        if ($restClient->connect($ip, $username, $password, $webPort)) {
                            $info = self::inspectMikrotikSession($restClient);
                            $restClient->disconnect();
                            self::persistDetectedWinboxPort($db, $info['winboxPort'], $input, $user, $ip);

                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful via REST API (port {$webPort})! Connected to '{$info['identity']}'{$info['detailStr']}.",
                                'data' => [
                                    'identity' => $info['identity'],
                                    'version' => $info['version'],
                                    'board' => $info['board'],
                                    'protocol' => 'REST / www',
                                    'winboxPort' => $info['winboxPort'],
                                ],
                            ]);
                            return;
                        }
                    }

                    $protoName = $api->ssl ? 'API-SSL' : 'RouterOS API';
                    $errHint = !empty($api->error_str)
                        ? "Socket error on port {$api->port}: {$api->error_str}"
                        : "Authentication failed or {$protoName} service is disabled on port {$api->port}.";
                    Response::json([
                        'success' => false,
                        'status' => 'auth_failed',
                        'message' => "{$protoName} Login Failed ({$ip}:{$api->port}): {$errHint}",
                    ]);
                    return;
                } else {
                    // OLT Login test
                    if ($vendor === 'bdcom') {
                        require_once __DIR__ . '/../lib/BdcomOltClient.php';
                        require_once __DIR__ . '/../lib/BdcomWebOltClient.php';

                        $webP = (int)($webPort ?: 0);
                        $cliP = (int)($managementPort ?: 0);

                        // If webPort is specified (e.g. 2321, 80, 8080) or if managementPort is a web port:
                        // Web mode testing:
                        if ($webP > 0 || $cliP === 2321 || $cliP === 80 || $cliP === 8080) {
                            $targetWebPort = $webP ?: ($cliP ?: 2321);
                            $protoPort = $targetLanPort > 0 ? $targetLanPort : $targetWebPort;
                            $proto = ($protoPort == 443) ? 'https' : 'http';
                            $webClient = new BdcomWebOltClient($ip, $targetWebPort, $username, $password, $proto, 8);
                            if ($webClient->login()) {
                                $sys = $webClient->getSystemInfo(4);
                                $model = $sys['model'] ?? 'BDCOM OLT';
                                Response::json([
                                    'success' => true,
                                    'status' => 'authenticated',
                                    'message' => "Login Successful! Connected to {$model} via BDCOM Web Management (port {$targetWebPort}).",
                                    'data' => [
                                        'model' => $model,
                                        'protocol' => 'BDCOM Web Management',
                                        'serial' => $sys['serial'] ?? '',
                                        'firmware' => $sys['firmware'] ?? '',
                                        'hardware' => $sys['hardware'] ?? '',
                                    ],
                                ]);
                                return;
                            } else {
                                Response::json([
                                    'success' => false,
                                    'status' => 'auth_failed',
                                    'message' => "Login Failed! Could not authenticate to BDCOM OLT Web Management on port {$targetWebPort}. Verify web username, password, or port.",
                                ]);
                                return;
                            }
                        }

                        // Telnet CLI mode testing:
                        $targetCliPort = ($cliP && $cliP !== 2321) ? $cliP : 23;
                        $cliClient = new BdcomOltClient($ip, $targetCliPort, $username, $password, 'telnet', 6);
                        $ok = @$cliClient->login();
                        if ($ok) {
                            $sys = $cliClient->getSystemInfo(4);
                            $cliClient->disconnect();
                            $model = $sys['model'] ?? 'BDCOM OLT';
                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful! Connected to {$model} via BDCOM Telnet CLI (port {$targetCliPort}).",
                                'data' => [
                                    'model' => $model,
                                    'protocol' => 'Telnet CLI',
                                    'serial' => $sys['serial'] ?? '',
                                    'firmware' => $sys['firmware'] ?? '',
                                ],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "Login Failed! Could not connect or authenticate to BDCOM OLT via Telnet on port {$targetCliPort}. Verify CLI credentials, or switch to Web mode if Telnet is disabled.",
                            ]);
                            return;
                        }
                    } elseif (in_array($vendor, ['btpon', 'tbs', 'ip-com', 'ipcom'])) {
                        require_once __DIR__ . '/../lib/BtponOltClient.php';
                        $port = $webPort ?: ($managementPort ?: 16148);
                        $client = new BtponOltClient($ip, $port, $username, $password, 'http', 6);
                        $ok = @$client->login();
                        if ($ok) {
                            $sys = $client->getSystemInfo(8);
                            $model = $sys['model'] ?? 'BTPON EPON-OLT';
                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful! Connected to {$model} via Web Engine.",
                                'data' => ['model' => $model],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "Login Failed! Could not authenticate with BTPON OLT Web API on port {$port}.",
                            ]);
                            return;
                        }
                    } elseif ($vendor === 'focuscom') {
                        require_once __DIR__ . '/../lib/FocuscomOltClient.php';
                        $port = $webPort ?: ($managementPort ?: 2322);
                        $client = new FocuscomOltClient($ip, $port, $username, $password, 'http', 6);
                        $ok = @$client->login();
                        if ($ok) {
                            $sys = $client->getSystemInfo(4);
                            $model = $sys['model'] ?? 'Focuscom EP5800-04';
                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful! Connected to {$model}.",
                                'data' => ['model' => $model],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "Login Failed! Could not authenticate with Focuscom OLT on port {$port}.",
                            ]);
                            return;
                        }
                    } elseif ($vendor === 'atop') {
                        require_once __DIR__ . '/../lib/AtopOltClient.php';
                        $port = $webPort ?: ($managementPort ?: 2000);
                        $client = new AtopOltClient($ip, $port, $username, $password, 'http', 6);
                        $ok = @$client->login();
                        if ($ok) {
                            $sys = $client->getSystemInfo(8);
                            $model = $sys['model'] ?? 'ATOP PPSL-10E08';
                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful! Connected to {$model} Web API.",
                                'data' => ['model' => $model],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "Login Failed! Could not authenticate with ATOP OLT on port {$port}. Verify credentials and Web port.",
                            ]);
                            return;
                        }
                    } elseif (in_array($vendor, ['cdata', 'itlink', 'it-link', 'itcom', 'cortina'])) {
                        require_once __DIR__ . '/../lib/CdataOltClient.php';
                        $port = $webPort ?: ($managementPort ?: 1014);
                        $protoPort = $targetLanPort > 0 ? $targetLanPort : $port;
                        $proto = ($protoPort == 443) ? 'https' : 'http';
                        $client = new CdataOltClient($ip, $port, $username, $password, $proto, 6);
                        $ok = @$client->login();
                        if ($ok) {
                            $sys = $client->getSystemInfo(4);
                            $model = $sys['model'] ?? 'C-Data / IT-Link EPON OLT';
                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful! Connected to {$model} Web Management Engine.",
                                'data' => ['model' => $model],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "Login Failed! Could not authenticate with C-Data / ITCOM OLT on port {$port}. Verify credentials and Web port.",
                            ]);
                            return;
                        }
                    } else {
                        // Default VSOL or others
                        @set_time_limit(60);
                        require_once __DIR__ . '/../lib/VsolOltClient.php';
                        $port = $webPort ?: ($managementPort ?: 80);
                        $protoPort = $targetLanPort > 0 ? $targetLanPort : $port;
                        $proto = ($protoPort == 443 || $protoPort != 80) ? 'https' : 'http';
                        $client = new VsolOltClient($ip, $port, $username, $password, $proto, 8);
                        $ok = @$client->login();
                        $sys = $ok ? $client->getSystemInfo(8) : null;
                        if ($ok && $sys) {
                            $model = $sys['model'] ?? 'VSOL OLT';
                            $actualPort = $client->getPort();
                            $portNote = ($actualPort !== $port) ? " (auto-detected port {$actualPort})" : "";
                            Response::json([
                                'success' => true,
                                'status' => 'authenticated',
                                'message' => "Login Successful! Connected to {$model} Web Management Interface{$portNote}.",
                                'data' => ['model' => $model, 'port' => $actualPort, 'protocol' => $client->getProtocol()],
                            ]);
                            return;
                        } else {
                            Response::json([
                                'success' => false,
                                'status' => 'auth_failed',
                                'message' => "Login Failed! Could not authenticate with VSOL OLT on port {$port}. Verify credentials and Web port.",
                            ]);
                            return;
                        }
                    }
                }
            } catch (\Throwable $e) {
                error_log('Router login test error: ' . $e->getMessage());
                Response::json([
                    'success' => false,
                    'status' => 'error',
                    'message' => 'Login test failed. Unable to authenticate with device.',
                ]);
                return;
            }
        }

        Response::error('Invalid test type specified', 400);
    }

    public static function getProfiles(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Access denied.', 403);
            return;
        }
        $tenantId = AuthMiddleware::getTenantId();
        $protocol = strtolower(trim($_GET['protocol'] ?? 'pppoe'));
        $db = Database::getConnection();
        if ($protocol === 'hotspot') {
            require_once __DIR__ . '/TenantsController.php';
            if (!TenantsController::isFeatureEnabled($db, (int)$tenantId, 'hotspot_enabled', false)) {
                Response::error('Hotspot module is disabled for this ISP. Please contact your SaaS Administrator.', 403);
            }
        }

        $profiles = [];

        // 1. Try to fetch live from MikroTik router if device exists
        $device = null;
        if (!empty($deviceId) && $deviceId !== '0') {
            $devStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND tenant_id = :tid LIMIT 1");
            $devStmt->execute(['did' => $deviceId, 'tid' => $tenantId]);
            $device = $devStmt->fetch();
        } else {
            // Pick first active router for tenant if not explicitly provided
            $devStmt = $db->prepare("SELECT * FROM network_devices WHERE tenant_id = :tid AND status = 'active' ORDER BY network_device_id ASC LIMIT 1");
            $devStmt->execute(['tid' => $tenantId]);
            $device = $devStmt->fetch();
        }

        if ($device && !empty($device['management_ip']) && !empty($device['api_username'])) {
                try {
                    require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                    $api = MikrotikSyncService::connect($device, 3);
                    if ($api) {
                        $cmd = ($protocol === 'hotspot') ? '/ip/hotspot/user/profile/print' : '/ppp/profile/print';
                        $results = $api->comm($cmd);
                        $api->disconnect();

                        if (is_array($results) && count($results) > 0) {
                            foreach ($results as $item) {
                                if (!empty($item['name'])) {
                                    $profiles[] = [
                                        'id' => (string)($item['.id'] ?? $item['name']),
                                        'name' => (string)$item['name'],
                                    ];
                                }
                            }
                        }
                    }
                } catch (\Throwable $e) {
                    // Silently fall back to DB / defaults on connection failure
                }
            }

        // 2. If no live profiles fetched, check access_profiles in DB
        if (empty($profiles)) {
            $stmt = $db->prepare("SELECT DISTINCT mikrotik_profile_name as name, mikrotik_profile_id as id 
                FROM access_profiles 
                WHERE tenant_id = :tid AND mikrotik_profile_name IS NOT NULL AND mikrotik_profile_name != ''");
            $stmt->execute(['tid' => $tenantId]);
            $dbProfiles = $stmt->fetchAll();

            foreach ($dbProfiles as $p) {
                if (!empty($p['name'])) {
                    $profiles[] = [
                        'id' => (string)($p['id'] ?: $p['name']),
                        'name' => (string)$p['name'],
                    ];
                }
            }
        }

        // 3. Fallback to standard MikroTik defaults
        if (empty($profiles)) {
            $profiles = [
                ['id' => 'default', 'name' => 'default'],
                ['id' => 'default-encryption', 'name' => 'default-encryption'],
                ['id' => 'standard', 'name' => 'standard'],
            ];
        }

        Response::json([
            'success' => true,
            'data' => $profiles,
        ]);
    }

    public static function pingStatus(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/RedisClient.php';
        $cacheDir = __DIR__ . '/../../cache';
        $tenantScope = (string)($tenantId ?? 'all');
        $pingCacheKey = 'ping:status:' . $tenantScope;
        $cacheFile = $cacheDir . '/ping_status_' . $tenantScope . '.json';

        // Fast path: Return cached status from Redis (or file fallback) if verified within last 4 seconds
        $cachedRaw = RedisClient::cacheGet($pingCacheKey, $cacheFile, 4);
        if ($cachedRaw !== null) {
            $cached = @json_decode($cachedRaw, true);
            if (!empty($cached) && is_array($cached)) {
                Response::json([
                    'success' => true,
                    'data' => $cached,
                ]);
                return;
            }
        }

        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            $stmt = $db->prepare("SELECT network_device_id, device_name, device_type, vendor, management_ip, management_port, winbox_port, web_port, api_type, status, last_sync_at FROM network_devices WHERE tenant_id = :tid");
            $stmt->execute(['tid' => $tenantId]);
        } else {
            $stmt = $db->query("SELECT network_device_id, device_name, device_type, vendor, management_ip, management_port, winbox_port, web_port, api_type, status, last_sync_at FROM network_devices");
        }
        $devices = $stmt->fetchAll();

        $pingStateKey = 'ping:state:' . $tenantScope;
        $stateFile = $cacheDir . '/ping_state_' . $tenantScope . '.json';
        $prevStates = [];
        $stateRaw = RedisClient::cacheGet($pingStateKey, $stateFile);
        if ($stateRaw !== null) {
            $decodedStates = @json_decode($stateRaw, true);
            if (is_array($decodedStates)) {
                $prevStates = $decodedStates;
            }
        }

        $items = [];
        $sockets = [];
        $startTimes = [];

        // Helper to resolve secondary non-ambiguous port (avoiding shared gateway port 23/80 fallback on shared NAT IPs)
        $ipCounts = [];
        foreach ($devices as $devRow) {
            $devIp = trim($devRow['management_ip'] ?? '');
            if ($devIp !== '') {
                $ipCounts[$devIp] = ($ipCounts[$devIp] ?? 0) + 1;
            }
        }

        $probeBatch = function (array $deviceTargets, float $timeoutSec) use ($ipCounts): array {
            $results = [];
            $sockets = [];
            $startTimes = [];

            foreach ($deviceTargets as $entry) {
                $d = $entry['device'];
                $did = (string)$d['network_device_id'];
                $ip = trim($d['management_ip'] ?? '');
                $port = (int)$entry['port'];
                if ($ip === '' || $port <= 0) {
                    $results[$did] = ['online' => false, 'latencyMs' => null, 'port' => $port ?: null];
                    continue;
                }

                $startTimes[$did] = microtime(true);
                $ctx = stream_context_create(['socket' => ['connect_timeout' => $timeoutSec]]);
                $errno = 0;
                $errstr = '';
                $s = @stream_socket_client('tcp://' . $ip . ':' . $port, $errno, $errstr, $timeoutSec, STREAM_CLIENT_ASYNC_CONNECT, $ctx);
                if ($s) {
                    stream_set_blocking($s, false);
                    $sockets[$did] = ['socket' => $s, 'port' => $port, 'device' => $d];
                } else {
                    $results[$did] = ['online' => false, 'latencyMs' => null, 'port' => $port];
                }
            }

            if (!empty($sockets)) {
                $deadline = microtime(true) + $timeoutSec;
                $pending = $sockets;

                while (!empty($pending) && microtime(true) < $deadline) {
                    $write = [];
                    $except = [];
                    foreach ($pending as $info) {
                        $write[] = $info['socket'];
                        $except[] = $info['socket'];
                    }
                    $read = null;
                    $timeLeft = max(0.02, $deadline - microtime(true));
                    $sec = (int)floor($timeLeft);
                    $usec = (int)(($timeLeft - $sec) * 1000000);

                    $num = @stream_select($read, $write, $except, $sec, $usec);
                    if ($num === false || $num === 0) {
                        break;
                    }

                    foreach ($pending as $did => $info) {
                        $s = $info['socket'];
                        if (in_array($s, $write, true) || in_array($s, $except, true)) {
                            $isOnline = false;
                            $lat = null;
                            if (in_array($s, $write, true)) {
                                $sockName = @stream_socket_get_name($s, true);
                                if ($sockName !== false) {
                                    $isOnline = true;
                                    $lat = round((microtime(true) - $startTimes[$did]) * 1000, 1);
                                }
                            }
                            @fclose($s);
                            $results[$did] = [
                                'online' => $isOnline,
                                'latencyMs' => $lat,
                                'port' => $info['port'],
                            ];
                            unset($pending[$did]);
                        }
                    }
                }

                foreach ($pending as $did => $info) {
                    @fclose($info['socket']);
                    $results[$did] = [
                        'online' => false,
                        'latencyMs' => null,
                        'port' => $info['port'],
                    ];
                }
            }

            return $results;
        };

        // Pass 1: Probe primary port for all devices concurrently (2.5s timeout)
        $pass1Targets = [];
        $deviceMap = [];
        foreach ($devices as $d) {
            $did = (string)$d['network_device_id'];
            $deviceMap[$did] = $d;
            $ip = trim($d['management_ip'] ?? '');
            if ($ip === '') {
                $noIpOfflineTs = !empty($d['last_sync_at']) ? (strtotime($d['last_sync_at']) ?: time()) : time();
                $items[$did] = [
                    'deviceId' => $did,
                    'pingStatus' => 'offline',
                    'latencyMs' => null,
                    'offlineSince' => date('c', $noIpOfflineTs),
                    'portTested' => null,
                    'lastCheckedAt' => date('c'),
                ];
                continue;
            }
            $ports = self::getDeviceTargetPorts($d);
            $pass1Targets[$did] = ['device' => $d, 'port' => (int)($ports[0] ?? 80), 'ports' => $ports];
        }

        $pass1Results = !empty($pass1Targets) ? $probeBatch($pass1Targets, 2.5) : [];

        // Pass 2: Immediate retry for failed devices (uses unique secondary port if available, otherwise retries primary port)
        $retryTargets = [];
        foreach ($pass1Results as $did => $res) {
            if (!empty($res['online'])) {
                continue;
            }
            $d = $deviceMap[$did];
            $ip = trim($d['management_ip'] ?? '');
            $ports = $pass1Targets[$did]['ports'] ?? [];
            $isSharedNatIp = (($ipCounts[$ip] ?? 1) > 1);
            $retryPort = (int)($ports[0] ?? 80);
            if (!empty($ports[1])) {
                $secPort = (int)$ports[1];
                if (!$isSharedNatIp || !in_array($secPort, [23, 80, 443], true)) {
                    $retryPort = $secPort;
                }
            }
            $retryTargets[$did] = ['device' => $d, 'port' => $retryPort];
        }

        $pass2Results = !empty($retryTargets) ? $probeBatch($retryTargets, 2.0) : [];

        // Pass 3: Probe third port (e.g. custom web_port like 50000 for REST) if Pass 1 & Pass 2 failed
        $pass3Targets = [];
        foreach ($pass1Results as $did => $res) {
            if (!empty($res['online']) || !empty($pass2Results[$did]['online'])) {
                continue;
            }
            $d = $deviceMap[$did];
            $ip = trim($d['management_ip'] ?? '');
            $ports = $pass1Targets[$did]['ports'] ?? [];
            $isSharedNatIp = (($ipCounts[$ip] ?? 1) > 1);
            if (!empty($ports[2])) {
                $thirdPort = (int)$ports[2];
                if (!$isSharedNatIp || !in_array($thirdPort, [23, 80, 443], true)) {
                    $pass3Targets[$did] = ['device' => $d, 'port' => $thirdPort];
                }
            }
        }

        $pass3Results = !empty($pass3Targets) ? $probeBatch($pass3Targets, 2.0) : [];

        $newStates = [];
        $nowTs = time();
        foreach ($pass1Targets as $did => $targetInfo) {
            $d = $targetInfo['device'];
            $res1 = $pass1Results[$did] ?? ['online' => false, 'latencyMs' => null, 'port' => $targetInfo['port']];
            $res2 = $pass2Results[$did] ?? null;
            $res3 = $pass3Results[$did] ?? null;

            $probeOnline = !empty($res1['online']) || !empty($res2['online']) || !empty($res3['online']);
            $lat = !empty($res1['online'])
                ? $res1['latencyMs']
                : (!empty($res2['online']) ? ($res2['latencyMs'] ?? null) : ($res3['latencyMs'] ?? null));
            $portTested = !empty($res1['online'])
                ? $res1['port']
                : (!empty($res2['online']) ? ($res2['port'] ?? $res1['port']) : ($res3['port'] ?? $res1['port']));

            $prev = $prevStates[$did] ?? null;
            $prevStatus = $prev['pingStatus'] ?? null;
            $prevCheckedAt = (int)($prev['checkedAt'] ?? 0);
            $prevFails = (int)($prev['failCount'] ?? 0);

            if ($probeOnline) {
                $status = ($d['status'] === 'auth_failed') ? 'auth_failed' : 'online';
                $offlineSinceTs = null;
                if ($d['status'] !== 'active' && $d['status'] !== 'auth_failed') {
                    try {
                        $u = $db->prepare("UPDATE network_devices SET status = 'active', last_sync_at = NOW() WHERE network_device_id = :did");
                        $u->execute(['did' => $d['network_device_id']]);
                    } catch (\Throwable $e) {}
                }
                $newStates[$did] = [
                    'pingStatus' => $status,
                    'latencyMs' => $lat,
                    'checkedAt' => $nowTs,
                    'failCount' => 0,
                    'offlineSince' => null,
                ];
            } else {
                $failCount = $prevFails + 1;
                $offlineSinceTs = null;
                // Anti-flap grace: require 2 consecutive failed poll cycles when previously online within 60s
                if ($prevStatus === 'online' && ($nowTs - $prevCheckedAt) <= 60 && $failCount < 2) {
                    $status = 'online';
                    $lat = $prev['latencyMs'] ?? null;
                } else {
                    $status = 'offline';
                    if ($prevStatus === 'offline' && !empty($prev['offlineSince'])) {
                        $offlineSinceTs = (int)$prev['offlineSince'];
                    } elseif (($d['status'] ?? '') === 'offline' && !empty($d['last_sync_at'])) {
                        $offlineSinceTs = strtotime($d['last_sync_at']) ?: $nowTs;
                    } else {
                        $offlineSinceTs = $nowTs;
                    }
                    if (($d['status'] ?? '') !== 'offline') {
                        try {
                            $u = $db->prepare("UPDATE network_devices SET status = 'offline', last_sync_at = NOW() WHERE network_device_id = :did");
                            $u->execute(['did' => $d['network_device_id']]);
                        } catch (\Throwable $e) {}
                    }
                }
                $newStates[$did] = [
                    'pingStatus' => $status,
                    'latencyMs' => $lat,
                    'checkedAt' => $nowTs,
                    'failCount' => $failCount,
                    'offlineSince' => $offlineSinceTs,
                ];
            }

            try {
                require_once __DIR__ . '/../lib/WhatsappService.php';
                WhatsappService::evaluateDeviceHealth($db, $d, $probeOnline);
            } catch (\Throwable $waEx) {}

            $items[$did] = [
                'deviceId' => $did,
                'pingStatus' => $status,
                'latencyMs' => $lat,
                'offlineSince' => $offlineSinceTs ? date('c', $offlineSinceTs) : null,
                'portTested' => $portTested,
                'lastCheckedAt' => date('c'),
            ];
        }

        RedisClient::cacheSet($pingStateKey, json_encode($newStates) ?: '{}', 86400 * 7, $stateFile);

        $data = array_values($items);
        RedisClient::cacheSet($pingCacheKey, json_encode($data) ?: '[]', 4, $cacheFile);

        Response::json([
            'success' => true,
            'data' => $data,
        ]);
    }

    public static function liveTraffic(): void {
        $user = AuthMiddleware::requireStaffAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $serverId = trim((string)($_GET['serverId'] ?? $_GET['router_id'] ?? ''));
        $serverName = trim((string)($_GET['serverName'] ?? ''));
        $username = trim((string)($_GET['username'] ?? ''));
        $interfaceName = trim((string)($_GET['interfaceName'] ?? ''));
        $effectiveTenantId = ($user['role'] !== 'saas_admin' || $tenantId !== null) ? $tenantId : null;

        $isLevel0 = HierarchySecurityService::isIspAdmin($user);
        if (!$isLevel0) {
            HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
            if ($username === '') {
                Response::error('Forbidden: Subscriber username is required for non-admin traffic checks.', 403);
            }
            $cStmt = $db->prepare("SELECT c.customer_id FROM customer_network_accounts na JOIN customers c ON c.customer_id = na.customer_id WHERE LOWER(TRIM(na.username)) = LOWER(:u) AND c.tenant_id = :tid LIMIT 1");
            $cStmt->execute(['u' => $username, 'tid' => (int)$effectiveTenantId]);
            $targetCid = $cStmt->fetchColumn();
            if (!$targetCid) {
                Response::error('Subscriber not found', 404);
            }
            HierarchySecurityService::canViewCustomer((int)$user['user_id'], (int)$targetCid, $effectiveTenantId !== null ? (int)$effectiveTenantId : null);
        }

        $res = self::measureLiveTraffic($db, $effectiveTenantId, $username, $serverId, $serverName, $interfaceName);
        if (!$res['ok']) {
            Response::error($res['message'] ?? 'Unable to read live traffic', $res['status'] ?? 503);
            return;
        }

        Response::json([
            'success' => true,
            'data' => $res['data'],
        ]);
    }

    /**
     * Measure live interface/queue/session throughput for a tenant user.
     * Shared by NetworkController::liveTraffic() and CustomerPortalController::liveTraffic().
     * When $useSharedBatchCache is true (Customer Portal), uses single-flight Redis router batch
     * caching so 1,000+ concurrent portal viewers trigger at most 1 MikroTik poll per 3s per router.
     */
    public static function measureLiveTraffic(
        PDO $db,
        ?int $effectiveTenantId,
        string $username,
        string $serverId = '',
        string $serverName = '',
        string $interfaceName = '',
        bool $useSharedBatchCache = false
    ): array {

        require_once __DIR__ . '/../lib/RedisClient.php';
        $cacheDir = __DIR__ . '/../cache';

        $fetchDevice = function (?int $tid, string $whereSql, array $params) use ($db): ?array {
            $sql = "SELECT * FROM network_devices WHERE {$whereSql}";
            if ($tid !== null) {
                $sql .= " AND tenant_id = :_tid";
                $params['_tid'] = $tid;
            }
            $sql .= " LIMIT 1";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row ?: null;
        };

        // 1. Check cached active router override for this user if previously resolved (Redis-first)
        $router = null;
        $userHash = !empty($username) ? md5(($effectiveTenantId ?? 'global') . '|' . strtolower($username)) : null;
        $userRouterRedisKey = $userHash ? "live_bw:user_router:{$userHash}" : null;
        $userRouterCacheFile = $userHash ? ($cacheDir . '/live_user_router_' . $userHash . '.json') : null;
        if ($userRouterRedisKey) {
            $rawOverride = RedisClient::cacheGet($userRouterRedisKey, $userRouterCacheFile, 60);
            $cached = $rawOverride ? @json_decode($rawOverride, true) : null;
            if (!empty($cached['router_id'])) {
                $router = $fetchDevice($effectiveTenantId, "network_device_id = :id", ['id' => $cached['router_id']]);
            }
        }

        // 2. Resolve Router device from query params or customer account
        if (!$router && $serverId !== '') {
            $router = $fetchDevice($effectiveTenantId, "(network_device_id = :id OR device_code = :code)", [
                'id' => $serverId,
                'code' => $serverId,
            ]);
        }

        if (!$router && $serverName !== '' && strcasecmp($serverName, 'Core Router') !== 0) {
            $router = $fetchDevice($effectiveTenantId, "device_name = :name", ['name' => $serverName]);
        }

        if (!$router && $username !== '') {
            $sqlAcct = "SELECT na.network_device_id FROM customer_network_accounts na WHERE LOWER(TRIM(na.username)) = LOWER(:user)";
            $acctParams = ['user' => $username];
            if ($effectiveTenantId !== null) {
                $sqlAcct .= " AND na.tenant_id = :tid";
                $acctParams['tid'] = $effectiveTenantId;
            }
            $sqlAcct .= " ORDER BY na.is_online DESC, na.network_account_id DESC LIMIT 1";
            $stmt = $db->prepare($sqlAcct);
            $stmt->execute($acctParams);
            $devId = $stmt->fetchColumn();
            if ($devId) {
                $router = $fetchDevice($effectiveTenantId, "network_device_id = :id", ['id' => $devId]);
            }
        }

        // Fallback to first active MikroTik router for this tenant
        if (!$router) {
            $router = $fetchDevice($effectiveTenantId, "(device_type = 'router' OR vendor = 'mikrotik') AND device_type != 'olt' AND status = 'active'", []);
        }

        if (!$router) {
            return [
                'ok' => false,
                'status' => 404,
                'message' => 'MikroTik router not found or not configured',
            ];
        }

        if ($useSharedBatchCache) {
            return self::measureLiveTrafficFromSharedCache($router, $username, $interfaceName, $cacheDir);
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $api = MikrotikSyncService::connect($router, 3, true);
        if (!$api) {
            return [
                'ok' => false,
                'status' => 503,
                'message' => "Could not connect to MikroTik router {$router['device_name']} at {$router['management_ip']}:{$router['management_port']}",
            ];
        }

        $findActiveSession = function ($client, string $targetUser): ?array {
            $actList = $client->comm('/ppp/active/print', ['?name' => $targetUser]);
            if (is_array($actList) && !empty($actList[0])) {
                return $actList[0];
            }
            // Case-insensitive fallback if RouterOS active username casing differs
            $allAct = $client->comm('/ppp/active/print');
            if (is_array($allAct)) {
                foreach ($allAct as $act) {
                    if (isset($act['name']) && strcasecmp(trim((string)$act['name']), $targetUser) === 0) {
                        return $act;
                    }
                }
            }
            return null;
        };

        // 3. Resolve active session on primary router (or fail over across active tenant routers if user dialed another NAS)
        $sessionInfo = null;
        if ($username !== '') {
            $sessionInfo = $findActiveSession($api, $username);

            if (!$sessionInfo) {
                $routerTenantId = $effectiveTenantId ?? (isset($router['tenant_id']) ? (int)$router['tenant_id'] : null);
                $altSql = "SELECT * FROM network_devices WHERE (device_type = 'router' OR vendor = 'mikrotik') AND device_type != 'olt' AND status = 'active' AND network_device_id != :curId";
                $altParams = ['curId' => $router['network_device_id']];
                if ($routerTenantId !== null) {
                    $altSql .= " AND tenant_id = :tid";
                    $altParams['tid'] = $routerTenantId;
                }
                $altSql .= " LIMIT 4";
                $altStmt = $db->prepare($altSql);
                $altStmt->execute($altParams);
                $altRouters = $altStmt->fetchAll(PDO::FETCH_ASSOC);

                foreach ($altRouters as $altRouter) {
                    $altApi = MikrotikSyncService::connect($altRouter, 2);
                    if (!$altApi) continue;
                    $altSession = $findActiveSession($altApi, $username);
                    if ($altSession) {
                        $api->disconnect();
                        $api = $altApi;
                        $router = $altRouter;
                        $sessionInfo = $altSession;
                        if ($userRouterRedisKey) {
                            RedisClient::cacheSet($userRouterRedisKey, json_encode(['router_id' => $router['network_device_id']]) ?: '{}', 60, $userRouterCacheFile);
                        }
                        break;
                    }
                    $altApi->disconnect();
                }
            } elseif ($userRouterRedisKey) {
                RedisClient::cacheSet($userRouterRedisKey, json_encode(['router_id' => $router['network_device_id']]) ?: '{}', 60, $userRouterCacheFile);
            }
        }

        $actualUsername = trim((string)($sessionInfo['name'] ?? $username));
        $candidateIfaces = [];
        if ($interfaceName !== '') {
            $candidateIfaces[] = $interfaceName;
        }
        if ($actualUsername !== '') {
            $candidateIfaces[] = "<pppoe-{$actualUsername}>";
            $candidateIfaces[] = "pppoe-{$actualUsername}";
            $svc = strtolower(trim((string)($sessionInfo['service'] ?? '')));
            if ($svc !== '' && $svc !== 'pppoe') {
                $candidateIfaces[] = "<{$svc}-{$actualUsername}>";
            }
        }
        $candidateIfaces = array_values(array_unique(array_filter($candidateIfaces)));

        $targetIface = $candidateIfaces[0] ?? '';
        $mon = [];
        $ifaceInfo = null;
        $clientDownloadBps = 0;
        $clientUploadBps = 0;
        $hasRateReading = false;

        try {
            // Tier 1: /interface/monitor-traffic
            foreach ($candidateIfaces as $cand) {
                $resMon = $api->comm('/interface/monitor-traffic', [
                    'interface' => $cand,
                    'once' => '',
                ]);
                if (!empty($resMon) && !empty($resMon[0]) && (isset($resMon[0]['tx-bits-per-second']) || isset($resMon[0]['rx-bits-per-second']))) {
                    $mon = $resMon;
                    $targetIface = $cand;
                    $clientDownloadBps = (int)($resMon[0]['tx-bits-per-second'] ?? 0);
                    $clientUploadBps = (int)($resMon[0]['rx-bits-per-second'] ?? 0);
                    $hasRateReading = true;
                    break;
                }
            }

            // Tier 1b: Discover exact interface name from /interface/print if monitor-traffic missed exact string
            if (!$hasRateReading && $actualUsername !== '') {
                $ifList = $api->comm('/interface/print');
                if (is_array($ifList)) {
                    $matchedIface = null;
                    foreach ($ifList as $ifRow) {
                        $ifName = trim((string)($ifRow['name'] ?? ''));
                        if ($ifName === '') continue;
                        foreach ($candidateIfaces as $cand) {
                            if (strcasecmp($ifName, $cand) === 0) {
                                $matchedIface = $ifRow;
                                break 2;
                            }
                        }
                        if (
                            ($ifRow['type'] ?? '') === 'pppoe-in' &&
                            (strcasecmp($ifName, "<pppoe-{$actualUsername}>") === 0 ||
                             stripos($ifName, "pppoe-{$actualUsername}") !== false)
                        ) {
                            $matchedIface = $ifRow;
                        }
                    }

                    if ($matchedIface) {
                        $ifaceInfo = $matchedIface;
                        $targetIface = $matchedIface['name'];
                        $resMon = $api->comm('/interface/monitor-traffic', [
                            'interface' => $targetIface,
                            'once' => '',
                        ]);
                        if (!empty($resMon) && !empty($resMon[0]) && (isset($resMon[0]['tx-bits-per-second']) || isset($resMon[0]['rx-bits-per-second']))) {
                            $mon = $resMon;
                            $clientDownloadBps = (int)($resMon[0]['tx-bits-per-second'] ?? 0);
                            $clientUploadBps = (int)($resMon[0]['rx-bits-per-second'] ?? 0);
                            $hasRateReading = true;
                        }
                    }
                }
            }

            // Tier 2: Fallback to /queue/simple/print rate ("upload_bps/download_bps") if monitor-traffic returned empty
            if (!$hasRateReading && ($sessionInfo !== null || $actualUsername !== '')) {
                $queues = $api->comm('/queue/simple/print');
                if (is_array($queues)) {
                    $sessionAddr = trim((string)($sessionInfo['address'] ?? ''));
                    foreach ($queues as $q) {
                        $qName = trim((string)($q['name'] ?? ''));
                        $qTarget = trim((string)($q['target'] ?? ''));
                        $nameMatch = $actualUsername !== '' && (
                            strcasecmp($qName, "<pppoe-{$actualUsername}>") === 0 ||
                            strcasecmp($qName, "pppoe-{$actualUsername}") === 0 ||
                            strcasecmp($qName, $actualUsername) === 0
                        );
                        $ipMatch = $sessionAddr !== '' && (
                            $qTarget === $sessionAddr ||
                            str_starts_with($qTarget, $sessionAddr . '/')
                        );
                        if (($nameMatch || $ipMatch) && !empty($q['rate']) && str_contains((string)$q['rate'], '/')) {
                            [$qUp, $qDown] = explode('/', (string)$q['rate'], 2);
                            $clientUploadBps = max(0, (int)$qUp);
                            $clientDownloadBps = max(0, (int)$qDown);
                            $hasRateReading = true;
                            break;
                        }
                    }
                }
            }

            // Tier 3: Fallback to /interface/print byte counter delta calculation
            if (!$hasRateReading && ($ifaceInfo !== null || $targetIface !== '')) {
                if (!$ifaceInfo && $targetIface !== '') {
                    $ifRes = $api->comm('/interface/print', ['?name' => $targetIface]);
                    if (!empty($ifRes[0])) {
                        $ifaceInfo = $ifRes[0];
                    }
                }
                if ($ifaceInfo) {
                    $nowTs = microtime(true);
                    $curTxBytes = (float)($ifaceInfo['tx-byte'] ?? 0);
                    $curRxBytes = (float)($ifaceInfo['rx-byte'] ?? 0);
                    $deltaKey = 'live_bw:delta:' . (int)$router['network_device_id'] . ':' . md5($targetIface);
                    $deltaFile = $cacheDir . '/live_traffic_delta_' . (int)$router['network_device_id'] . '_' . md5($targetIface) . '.json';
                    $prevRaw = RedisClient::cacheGet($deltaKey, $deltaFile, 20);
                    if ($prevRaw !== null) {
                        $prev = @json_decode($prevRaw, true);
                        if (!empty($prev['ts'])) {
                            $dt = $nowTs - (float)$prev['ts'];
                            if ($dt > 0.2 && $dt < 20) {
                                $dTx = max(0.0, $curTxBytes - (float)$prev['tx']);
                                $dRx = max(0.0, $curRxBytes - (float)$prev['rx']);
                                $clientDownloadBps = (int)round(($dTx * 8) / $dt);
                                $clientUploadBps = (int)round(($dRx * 8) / $dt);
                                $hasRateReading = true;
                            }
                        }
                    }
                    RedisClient::cacheSet($deltaKey, json_encode([
                        'ts' => $nowTs,
                        'tx' => $curTxBytes,
                        'rx' => $curRxBytes,
                    ]) ?: '{}', 20, $deltaFile);
                }
            }
        } finally {
            try {
                $api->disconnect();
            } catch (\Throwable $e) {}
        }

        $isIfaceRunning = $ifaceInfo && (($ifaceInfo['running'] ?? '') === 'true' || ($ifaceInfo['running'] ?? false) === true);
        $isOnline = ($sessionInfo !== null) || $hasRateReading || $isIfaceRunning;

        if (!$isOnline) {
            return [
                'ok' => true,
                'data' => [
                    'timestamp' => date('c'),
                    'download_bps' => 0,
                    'upload_bps' => 0,
                    'rx_bps' => 0,
                    'tx_bps' => 0,
                    'rx_mbps' => 0,
                    'tx_mbps' => 0,
                    'router_name' => $router['device_name'],
                    'router_id' => $router['network_device_id'],
                    'username' => $username,
                    'interface' => $targetIface,
                    'status' => 'offline',
                    'session' => null,
                ],
            ];
        }

        $row = $mon[0] ?? [];

        return [
            'ok' => true,
            'data' => [
                'timestamp' => date('c'),
                'download_bps' => $clientDownloadBps,
                'upload_bps' => $clientUploadBps,
                'tx_bps' => $clientUploadBps,
                'rx_bps' => $clientDownloadBps,
                'tx_mbps' => round($clientUploadBps / 1000000, 2),
                'rx_mbps' => round($clientDownloadBps / 1000000, 2),
                'tx_packets' => (int)($row['rx-packets-per-second'] ?? 0),
                'rx_packets' => (int)($row['tx-packets-per-second'] ?? 0),
                'router_name' => $router['device_name'],
                'router_id' => $router['network_device_id'],
                'username' => $actualUsername ?: $username,
                'interface' => $targetIface,
                'status' => 'online',
                'ip' => $sessionInfo['address'] ?? null,
                'mac' => $sessionInfo['caller-id'] ?? null,
                'uptime' => $sessionInfo['uptime'] ?? null,
                'session' => $sessionInfo,
            ],
        ];
    }

    /**
     * Serve customer portal live traffic from a single-flight per-router Redis snapshot.
     * At most 1 MikroTik batch poll runs every 3s per router regardless of how many customers view live monitor.
     */
    private static function measureLiveTrafficFromSharedCache(
        array $router,
        string $username,
        string $interfaceName,
        string $cacheDir
    ): array {
        $routerId = (int)($router['network_device_id'] ?? 0);
        $snap = self::getOrRefreshRouterTrafficSnapshot($router, $cacheDir);

        if (!$snap || empty($snap['ok'])) {
            return [
                'ok' => false,
                'status' => 503,
                'message' => "Router live monitor temporarily unavailable",
            ];
        }

        $unameLower = strtolower(trim($username));
        $usersMap = $snap['users'] ?? [];
        $entry = $usersMap[$unameLower] ?? null;

        if (!$entry && $interfaceName !== '') {
            $cleanIf = strtolower(trim($interfaceName, "<> \t\n\r"));
            $stripped = preg_replace('/^(?:pppoe|pptp|sstp|l2tp|ovpn)-/i', '', $cleanIf);
            if ($stripped !== '' && isset($usersMap[$stripped])) {
                $entry = $usersMap[$stripped];
            }
        }

        if (!$entry) {
            return [
                'ok' => true,
                'data' => [
                    'timestamp' => date('c'),
                    'download_bps' => 0,
                    'upload_bps' => 0,
                    'rx_bps' => 0,
                    'tx_bps' => 0,
                    'rx_mbps' => 0,
                    'tx_mbps' => 0,
                    'router_name' => $router['device_name'] ?? 'Router',
                    'router_id' => $routerId,
                    'username' => $username,
                    'interface' => $username !== '' ? "<pppoe-{$username}>" : '',
                    'status' => 'offline',
                    'session' => null,
                ],
            ];
        }

        $dlBps = max(0, (int)($entry['download_bps'] ?? 0));
        $ulBps = max(0, (int)($entry['upload_bps'] ?? 0));

        return [
            'ok' => true,
            'data' => [
                'timestamp' => date('c'),
                'download_bps' => $dlBps,
                'upload_bps' => $ulBps,
                'tx_bps' => $ulBps,
                'rx_bps' => $dlBps,
                'tx_mbps' => round($ulBps / 1000000, 2),
                'rx_mbps' => round($dlBps / 1000000, 2),
                'tx_packets' => 0,
                'rx_packets' => 0,
                'router_name' => $router['device_name'] ?? 'Router',
                'router_id' => $routerId,
                'username' => $entry['username'] ?? $username,
                'interface' => $entry['interface'] ?? "<pppoe-{$username}>",
                'status' => 'online',
                'ip' => $entry['ip'] ?? null,
                'mac' => $entry['mac'] ?? null,
                'uptime' => $entry['uptime'] ?? null,
                'session' => [
                    'name' => $entry['username'] ?? $username,
                    'address' => $entry['ip'] ?? null,
                    'caller-id' => $entry['mac'] ?? null,
                    'uptime' => $entry['uptime'] ?? null,
                ],
            ],
        ];
    }

    /**
     * Fetch or refresh the router-wide live bandwidth snapshot using Redis single-flight lock (3s fresh / 15s stale-while-revalidate).
     */
    private static function getOrRefreshRouterTrafficSnapshot(array $router, string $cacheDir): array {
        $routerId = (int)($router['network_device_id'] ?? 0);
        $freshSeconds = 3.0;
        $snapKey = "live_bw:router:{$routerId}";
        $lockKey = "live_bw:lock:{$routerId}";
        $prevKey = "live_bw:if_prev:{$routerId}";
        $snapFile = $cacheDir . "/live_bw_router_{$routerId}.json";
        $prevFile = $cacheDir . "/live_bw_if_prev_{$routerId}.json";

        $redis = null;
        try {
            require_once __DIR__ . '/../lib/RedisClient.php';
            $r = RedisClient::getInstance();
            if ($r && $r->isConnected()) {
                $redis = $r;
            }
        } catch (\Throwable $ignored) {}

        $readJson = static function (?RedisClient $r, string $rKey, string $fPath): ?array {
            $raw = $r ? $r->get($rKey) : (@is_file($fPath) && (time() - (int)@filemtime($fPath) <= 15) ? @file_get_contents($fPath) : null);
            if (!is_string($raw) || $raw === '') return null;
            $dec = @json_decode($raw, true);
            return is_array($dec) ? $dec : null;
        };

        $cachedSnap = $readJson($redis, $snapKey, $snapFile);
        $now = microtime(true);
        if ($cachedSnap && !empty($cachedSnap['ts']) && ($now - (float)$cachedSnap['ts']) < $freshSeconds) {
            return $cachedSnap;
        }

        // Single-flight lock so concurrent requests never stampede the MikroTik router
        $gotLock = false;
        $lockHandle = null;
        if ($redis) {
            $gotLock = $redis->setNx($lockKey, '1', 6);
        } else {
            $lockHandle = @fopen($cacheDir . "/live_bw_lock_{$routerId}.lock", 'c');
            if ($lockHandle) {
                $gotLock = @flock($lockHandle, LOCK_EX | LOCK_NB);
            }
        }

        if (!$gotLock) {
            if ($lockHandle) {
                @fclose($lockHandle);
            }
            // Return slightly stale snapshot immediately so zero PHP-FPM workers block waiting
            if ($cachedSnap) {
                return $cachedSnap;
            }
            // Cold cache: brief non-blocking backoff for the leader worker to finish
            for ($w = 0; $w < 4; $w++) {
                usleep(200000);
                $ready = $readJson($redis, $snapKey, $snapFile);
                if ($ready) {
                    return $ready;
                }
            }
            return ['ok' => false];
        }

        try {
            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            $api = MikrotikSyncService::connect($router, 3, true);
            if (!$api) {
                return $cachedSnap ?: ['ok' => false];
            }

            $sessions = [];
            $queues = [];
            $ifaces = [];
            try {
                $pppRows = $api->comm('/ppp/active/print');
                if (is_array($pppRows)) {
                    $sessions = $pppRows;
                }
                $ifaceRows = $api->comm('/interface/print');
                if (is_array($ifaceRows)) {
                    $ifaces = $ifaceRows;
                }
                $queueRows = $api->comm('/queue/simple/print');
                if (is_array($queueRows)) {
                    $queues = $queueRows;
                }
            } finally {
                try { $api->disconnect(); } catch (\Throwable $ignored) {}
            }

            $sampleTs = microtime(true);
            $prevRaw = $readJson($redis, $prevKey, $prevFile);
            $prevTs = (float)($prevRaw['ts'] ?? 0);
            $prevCounters = is_array($prevRaw['if'] ?? null) ? $prevRaw['if'] : [];
            $dt = ($prevTs > 0) ? ($sampleTs - $prevTs) : 0.0;
            $validDt = ($dt >= 0.5 && $dt <= 30.0);

            // Build interface byte-delta rates indexed by lowercase interface name & stripped username
            $ifaceRates = [];
            $ifaceNamesByUser = [];
            $newCounters = [];
            foreach ($ifaces as $ifRow) {
                if (!is_array($ifRow)) continue;
                $ifName = trim((string)($ifRow['name'] ?? ''));
                if ($ifName === '') continue;
                $ifLower = strtolower($ifName);
                $txB = (float)($ifRow['tx-byte'] ?? 0);
                $rxB = (float)($ifRow['rx-byte'] ?? 0);
                $newCounters[$ifLower] = ['tx' => $txB, 'rx' => $rxB];

                $dl = 0;
                $ul = 0;
                if ($validDt && isset($prevCounters[$ifLower])) {
                    $pTx = (float)$prevCounters[$ifLower]['tx'];
                    $pRx = (float)$prevCounters[$ifLower]['rx'];
                    if ($txB >= $pTx) {
                        $dl = (int)round((($txB - $pTx) * 8) / $dt);
                    }
                    if ($rxB >= $pRx) {
                        $ul = (int)round((($rxB - $pRx) * 8) / $dt);
                    }
                }
                $ifaceRates[$ifLower] = ['dl' => $dl, 'ul' => $ul, 'name' => $ifName];

                if (preg_match('/^<(?:pppoe|pptp|sstp|l2tp|ovpn)-([^>]+)>$/i', $ifName, $m) ||
                    preg_match('/^(?:pppoe|pptp|sstp|l2tp|ovpn)-(.+)$/i', $ifName, $m)) {
                    $uLower = strtolower(trim($m[1]));
                    $ifaceNamesByUser[$uLower] = $ifaceRates[$ifLower];
                }
            }

            // Build queue rate lookup by lowercase target username/IP
            $queueRatesByUser = [];
            $queueRatesByIp = [];
            foreach ($queues as $q) {
                if (!is_array($q) || empty($q['rate']) || !str_contains((string)$q['rate'], '/')) continue;
                [$qUp, $qDown] = explode('/', (string)$q['rate'], 2);
                $qUl = max(0, (int)$qUp);
                $qDl = max(0, (int)$qDown);
                $qName = trim((string)($q['name'] ?? ''));
                if ($qName !== '') {
                    $cleanQName = strtolower(trim($qName, "<> \t\n\r"));
                    $strippedQUser = preg_replace('/^(?:pppoe|pptp|sstp|l2tp|ovpn)-/i', '', $cleanQName);
                    $queueRatesByUser[$cleanQName] = ['dl' => $qDl, 'ul' => $qUl];
                    if ($strippedQUser !== '') {
                        $queueRatesByUser[$strippedQUser] = ['dl' => $qDl, 'ul' => $qUl];
                    }
                }
                $qTarget = trim((string)($q['target'] ?? ''));
                if ($qTarget !== '') {
                    $targetIp = explode('/', $qTarget, 2)[0];
                    if ($targetIp !== '') {
                        $queueRatesByIp[$targetIp] = ['dl' => $qDl, 'ul' => $qUl];
                    }
                }
            }

            $users = [];
            foreach ($sessions as $s) {
                if (!is_array($s) || empty($s['name'])) continue;
                $rawName = trim((string)$s['name']);
                $uLower = strtolower($rawName);
                $svc = strtolower(trim((string)($s['service'] ?? 'pppoe'))) ?: 'pppoe';
                $sessIp = trim((string)($s['address'] ?? ''));
                $candIf1 = "<{$svc}-{$uLower}>";
                $candIf2 = "<pppoe-{$uLower}>";

                $ifInfo = $ifaceRates[$candIf1] ?? $ifaceRates[$candIf2] ?? $ifaceNamesByUser[$uLower] ?? null;
                $qInfo = $queueRatesByUser[$uLower] ?? ($sessIp !== '' ? ($queueRatesByIp[$sessIp] ?? null) : null);

                // Prefer non-zero Simple Queue rate (immediate moving avg), else exact interface byte-delta
                $dlBps = ($qInfo && ($qInfo['dl'] > 0 || $qInfo['ul'] > 0))
                    ? $qInfo['dl']
                    : ($ifInfo['dl'] ?? 0);
                $ulBps = ($qInfo && ($qInfo['dl'] > 0 || $qInfo['ul'] > 0))
                    ? $qInfo['ul']
                    : ($ifInfo['ul'] ?? 0);

                $users[$uLower] = [
                    'username' => $rawName,
                    'interface' => $ifInfo['name'] ?? "<{$svc}-{$rawName}>",
                    'ip' => $sessIp ?: null,
                    'mac' => !empty($s['caller-id']) ? (string)$s['caller-id'] : null,
                    'uptime' => !empty($s['uptime']) ? (string)$s['uptime'] : null,
                    'download_bps' => $dlBps,
                    'upload_bps' => $ulBps,
                ];
            }

            // Include interface-only entries when /ppp/active omitted a tunnel or hotspot queue matched
            foreach ($ifaceNamesByUser as $uLower => $ifData) {
                if (!isset($users[$uLower])) {
                    $qInfo = $queueRatesByUser[$uLower] ?? null;
                    $dlBps = ($qInfo && ($qInfo['dl'] > 0 || $qInfo['ul'] > 0)) ? $qInfo['dl'] : $ifData['dl'];
                    $ulBps = ($qInfo && ($qInfo['dl'] > 0 || $qInfo['ul'] > 0)) ? $qInfo['ul'] : $ifData['ul'];
                    $users[$uLower] = [
                        'username' => $uLower,
                        'interface' => $ifData['name'],
                        'ip' => null,
                        'mac' => null,
                        'uptime' => null,
                        'download_bps' => $dlBps,
                        'upload_bps' => $ulBps,
                    ];
                }
            }

            $snapshot = [
                'ok' => true,
                'ts' => $sampleTs,
                'users' => $users,
            ];
            $prevPayload = json_encode(['ts' => $sampleTs, 'if' => $newCounters]);
            $snapPayload = json_encode($snapshot);

            if ($redis) {
                if ($prevPayload) $redis->set($prevKey, $prevPayload, 30);
                if ($snapPayload) $redis->set($snapKey, $snapPayload, 15);
            } else {
                if ($prevPayload) @file_put_contents($prevFile, $prevPayload);
                if ($snapPayload) @file_put_contents($snapFile, $snapPayload);
            }

            return $snapshot;
        } catch (\Throwable $e) {
            return $cachedSnap ?: ['ok' => false];
        } finally {
            if ($redis) {
                $redis->del($lockKey);
            } elseif ($lockHandle) {
                @flock($lockHandle, LOCK_UN);
                @fclose($lockHandle);
            }
        }
    }

    public static function activeSessions(?string $serverIdParam = null): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $isGlobalSaas = (($user['role'] ?? '') === 'saas_admin' && $tenantId === null);
        $serverId = $serverIdParam ?? $_GET['serverId'] ?? $_GET['router_id'] ?? null;
        $router = null;

        if (!empty($serverId)) {
            $sqlR = "SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code)";
            $pR = ['id' => $serverId, 'code' => $serverId];
            if (!$isGlobalSaas) {
                $sqlR .= " AND tenant_id = :tid";
                $pR['tid'] = $tenantId;
            }
            $stmt = $db->prepare($sqlR . " LIMIT 1");
            $stmt->execute($pR);
            $router = $stmt->fetch();
        }

        if (!$router && !empty($_GET['serverName'])) {
            $sqlR = "SELECT * FROM network_devices WHERE device_name = :name";
            $pR = ['name' => $_GET['serverName']];
            if (!$isGlobalSaas) {
                $sqlR .= " AND tenant_id = :tid";
                $pR['tid'] = $tenantId;
            }
            $stmt = $db->prepare($sqlR . " LIMIT 1");
            $stmt->execute($pR);
            $router = $stmt->fetch();
        }

        if (!$router && empty($serverId) && empty($_GET['serverName'])) {
            if ($isGlobalSaas) {
                $stmt = $db->query("SELECT * FROM network_devices WHERE vendor = 'mikrotik' AND status = 'active' LIMIT 1");
            } else {
                $stmt = $db->prepare("SELECT * FROM network_devices WHERE vendor = 'mikrotik' AND status = 'active' AND tenant_id = :tid LIMIT 1");
                $stmt->execute(['tid' => $tenantId]);
            }
            $router = $stmt->fetch();
        }

        if (!$router) {
            Response::json(['success' => true, 'data' => []]);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $api = MikrotikSyncService::connect($router, 3);
        if (!$api) {
            Response::json(['success' => true, 'data' => []]);
            return;
        }

        $active = $api->comm('/ppp/active/print');
        $sessions = [];
        if (is_array($active)) {
            foreach ($active as $act) {
                $u = $act['name'] ?? '';
                if (empty($u)) continue;
                $sessions[] = [
                    'name' => "<pppoe-{$u}>",
                    'type' => 'pppoe',
                    'username' => $u,
                    'ip' => $act['address'] ?? '',
                    'callerId' => $act['caller-id'] ?? '',
                    'uptime' => $act['uptime'] ?? '',
                ];
            }
        }

        Response::json([
            'success' => true,
            'data' => $sessions,
        ]);
    }

    public static function oltStatus(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
            $device = $stmt->fetch();
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
            $device = $stmt->fetch();
        }

        if (!$device) {
            Response::error('OLT device not found', 404);
        }

        require_once __DIR__ . '/../lib/OltSyncService.php';
        $force = !empty($_GET['refresh']) && $_GET['refresh'] === 'true';
        if ($force) {
            @set_time_limit(300);
            @ini_set('max_execution_time', '300');
            $data = OltSyncService::sync($db, $device, true);
        } else {
            $data = OltSyncService::getLocalData($db, (int)$device['tenant_id'], (int)$device['network_device_id'], $device);
        }

        Response::json([
            'success' => true,
            'data' => $data,
        ]);
    }

    public static function oltOnus(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
            $device = $stmt->fetch();
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
            $device = $stmt->fetch();
        }

        if (!$device) {
            Response::error('OLT device not found', 404);
        }

        $realDeviceId = (int)$device['network_device_id'];
        $pon = !empty($_GET['pon']) ? (int)$_GET['pon'] : null;

        // Fetch customer network accounts for this tenant to match by router MAC or username
        $custMap = ['mac' => [], 'user' => []];
        try {
            $cStmt = $db->prepare("SELECT c.customer_id, c.customer_code, c.full_name, na.username, na.mac_address 
                FROM customer_network_accounts na
                JOIN customers c ON c.customer_id = na.customer_id
                WHERE na.tenant_id = :tid");
            $cStmt->execute(['tid' => $device['tenant_id']]);
            $custRows = $cStmt->fetchAll();
            foreach ($custRows as $cr) {
                if (!empty($cr['mac_address'])) {
                    $m = strtoupper(str_replace(['-', '.', ' '], ':', trim($cr['mac_address'])));
                    $custMap['mac'][$m] = $cr;
                }
                if (!empty($cr['username'])) {
                    $u = strtolower(trim($cr['username']));
                    $custMap['user'][$u] = $cr;
                }
            }
        } catch (\Throwable $e) {}

        // Query fast local DB storage
        $sql = "SELECT * FROM olt_onus WHERE network_device_id = :did AND tenant_id = :tid";
        $params = ['did' => $realDeviceId, 'tid' => $device['tenant_id']];
        if ($pon) {
            $sql .= " AND pon_port = :pon";
            $params['pon'] = $pon;
        }
        $sql .= " ORDER BY pon_port ASC, onu_id ASC";

        $onuStmt = $db->prepare($sql);
        $onuStmt->execute($params);
        $rows = $onuStmt->fetchAll();

        $onus = [];
        foreach ($rows as $r) {
            $onuMac = strtoupper($r['mac_address']);
            $routerMac = !empty($r['router_mac']) ? strtoupper($r['router_mac']) : null;
            $pppoeUsername = !empty($r['pppoe_username']) ? trim($r['pppoe_username']) : null;

            // Match customer via router_mac or pppoe_username
            $matchedCustomer = null;
            if ($routerMac && isset($custMap['mac'][$routerMac])) {
                $cr = $custMap['mac'][$routerMac];
                $matchedCustomer = [
                    'customerId' => (string)$cr['customer_id'],
                    'customerCode' => (string)$cr['customer_code'],
                    'customerName' => (string)$cr['full_name'],
                    'username' => (string)$cr['username'],
                ];
                if (!$pppoeUsername) $pppoeUsername = $cr['username'];
            } elseif ($pppoeUsername && isset($custMap['user'][strtolower($pppoeUsername)])) {
                $cr = $custMap['user'][strtolower($pppoeUsername)];
                $matchedCustomer = [
                    'customerId' => (string)$cr['customer_id'],
                    'customerCode' => (string)$cr['customer_code'],
                    'customerName' => (string)$cr['full_name'],
                    'username' => (string)$cr['username'],
                ];
                if (!$routerMac && !empty($cr['mac_address'])) {
                    $routerMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($cr['mac_address'])));
                }
            }

            $onus[] = [
                'onuRecordId' => (string)$r['onu_record_id'],
                'ponPort' => (int)$r['pon_port'],
                'ponPortName' => $r['pon_port_name'],
                'onuId' => $r['onu_id'],
                'macAddress' => $onuMac,
                'routerMac' => $routerMac,
                'vlanId' => !empty($r['vlan_id']) ? (int)$r['vlan_id'] : null,
                'pppoe' => $pppoeUsername,
                'rxPowerDbm' => (float)$r['rx_power_dbm'],
                'status' => $r['status'],
                'uptime' => $r['uptime'] ?? null,
                'lastSyncAt' => $r['last_sync_at'],
                'customer' => $matchedCustomer,
            ];
        }

        $onlineCount = 0;
        $offlineCount = 0;
        foreach ($onus as $o) {
            if (strtolower($o['status'] ?? '') === 'online') {
                $onlineCount++;
            } else {
                $offlineCount++;
            }
        }

        Response::json([
            'success' => true,
            'data' => [
                'total' => count($onus),
                'online' => $onlineCount,
                'offline' => $offlineCount,
                'onus' => $onus,
            ],
        ]);
    }

    /**
     * Write initial running state and spawn non-blocking background OLT sync worker.
     */
    private static function launchBackgroundOltSync(int $realDeviceId, string $deviceName, string $ip): array {
        require_once __DIR__ . '/../lib/RedisClient.php';
        $cacheDir = __DIR__ . '/../cache';
        $statusKey = 'olt:sync_status:' . $realDeviceId;
        $statusFile = $cacheDir . '/olt_sync_status_' . $realDeviceId . '.json';

        $existingRaw = RedisClient::cacheGet($statusKey, $statusFile);
        if ($existingRaw !== null) {
            $existing = json_decode($existingRaw, true) ?: [];
            $startedAt = (int)($existing['startedAt'] ?? 0);
            $updatedAt = (int)($existing['updatedAt'] ?? $startedAt);
            if (($existing['status'] ?? '') === 'running' && (time() - $startedAt) < 180 && (time() - $updatedAt) < 45) {
                return $existing;
            }
        }

        $initialData = [
            'deviceId' => $realDeviceId,
            'status' => 'running',
            'step' => 'Starting background hardware telemetry sync...',
            'startedAt' => time(),
            'updatedAt' => time(),
            'durationSeconds' => 0,
            'deviceName' => $deviceName,
            'ip' => $ip,
        ];
        RedisClient::cacheSet($statusKey, json_encode($initialData) ?: '{}', 300, $statusFile);

        $workerScript = str_replace('\\', '/', realpath(__DIR__ . '/../cron/sync_single_device.php'));
        $phpBinary = Database::resolvePhpCliBinary();

        if (PHP_OS_FAMILY === 'Windows') {
            $cmd = 'cmd /c start /B "" ' . escapeshellarg($phpBinary) . ' ' . escapeshellarg($workerScript) . ' ' . $realDeviceId;
            pclose(popen($cmd, 'r'));
        } else {
            if (!is_dir($cacheDir)) {
                @mkdir($cacheDir, 0777, true);
            }
            $workerLog = $cacheDir . '/olt_sync_worker_' . $realDeviceId . '.log';
            $cmd = 'nohup ' . escapeshellcmd($phpBinary) . ' ' . escapeshellarg($workerScript) . ' ' . $realDeviceId . ' > ' . escapeshellarg($workerLog) . ' 2>&1 &';
            exec($cmd);
        }

        return $initialData;
    }

    public static function syncOlt(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
            $device = $stmt->fetch();
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
            $device = $stmt->fetch();
        }

        if (!$device) {
            Response::error('OLT device not found', 404);
        }

        $realDeviceId = (int)$device['network_device_id'];
        $initialData = self::launchBackgroundOltSync($realDeviceId, (string)$device['device_name'], (string)$device['management_ip']);

        Response::json([
            'success' => true,
            'status' => 'running',
            'isBackground' => true,
            'message' => 'OLT hardware synchronization started in background.',
            'data' => $initialData,
        ]);
    }

    /**
     * GET /network/devices/{deviceId}/sync-status
     * Ultra-fast (< 2ms) non-blocking check of background sync progress
     */
    public static function syncStatus(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT network_device_id, last_sync_at, telemetry FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
            $device = $stmt->fetch();
        } else {
            $stmt = $db->prepare("SELECT network_device_id, last_sync_at, telemetry FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
            $device = $stmt->fetch();
        }

        if (!$device) {
            Response::error('OLT device not found', 404);
        }

        require_once __DIR__ . '/../lib/RedisClient.php';
        $realDeviceId = (int)$device['network_device_id'];
        $statusKey = 'olt:sync_status:' . $realDeviceId;
        $statusFile = __DIR__ . '/../cache/olt_sync_status_' . $realDeviceId . '.json';

        $statusRaw = RedisClient::cacheGet($statusKey, $statusFile);
        if ($statusRaw !== null) {
            $statusData = json_decode($statusRaw, true) ?: [];
            $startedAt = (int)($statusData['startedAt'] ?? 0);
            $step = (string)($statusData['step'] ?? '');
            // Fail fast if worker never even entered phase 1 within 20s, or timed out after 240s
            $neverBooted = (($statusData['status'] ?? '') === 'running' && $step === 'Starting background hardware telemetry sync...' && (time() - $startedAt) > 20);
            if ($neverBooted || (($statusData['status'] ?? '') === 'running' && (time() - $startedAt) > 240)) {
                $statusData['status'] = 'failed';
                $statusData['error'] = $neverBooted ? 'Background sync worker failed to initialize.' : 'Hardware sync timed out.';
                RedisClient::cacheSet($statusKey, json_encode($statusData) ?: '{}', 300, $statusFile);
            }
            Response::json([
                'success' => true,
                'data' => $statusData,
            ]);
            return;
        }

        Response::json([
            'success' => true,
            'data' => [
                'deviceId' => $realDeviceId,
                'status' => 'idle',
                'lastSyncAt' => $device['last_sync_at'],
            ],
        ]);
    }

    /**
     * DELETE /network/devices/{deviceId}/onus/{onuRecordId}
     * or DELETE /network/onus/{onuRecordId}
     * Remove an ONU from server database (e.g. when removed/deleted from physical OLT)
     */
    public static function deleteOnu(string $onuIdOrMac): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $isSaas = (($user['role'] ?? '') === 'saas_admin' && $tenantId === null);
        $db = Database::getConnection();

        $stmt = null;
        if (is_numeric($onuIdOrMac)) {
            $sql = "SELECT * FROM olt_onus WHERE onu_record_id = :id" . ($isSaas ? "" : " AND tenant_id = :tid") . " LIMIT 1";
            $stmt = $db->prepare($sql);
            $params = $isSaas ? ['id' => (int)$onuIdOrMac] : ['id' => (int)$onuIdOrMac, 'tid' => $tenantId];
            $stmt->execute($params);
        } else {
            $sql = "SELECT * FROM olt_onus WHERE mac_address = :mac" . ($isSaas ? "" : " AND tenant_id = :tid") . " LIMIT 1";
            $stmt = $db->prepare($sql);
            $params = $isSaas ? ['mac' => $onuIdOrMac] : ['mac' => $onuIdOrMac, 'tid' => $tenantId];
            $stmt->execute($params);
        }
        $onu = $stmt ? $stmt->fetch() : null;

        if (!$onu) {
            Response::error('ONU record not found', 404);
        }

        $delSql = "DELETE FROM olt_onus WHERE onu_record_id = :id" . ($isSaas ? "" : " AND tenant_id = :tid");
        $delStmt = $db->prepare($delSql);
        $delParams = $isSaas ? ['id' => $onu['onu_record_id']] : ['id' => $onu['onu_record_id'], 'tid' => $tenantId];
        $delStmt->execute($delParams);

        // Update device telemetry count
        $devId = (int)$onu['network_device_id'];
        $cntStmt1 = $db->prepare("SELECT COUNT(*) FROM olt_onus WHERE network_device_id = :did");
        $cntStmt1->execute(['did' => $devId]);
        $remainingTotal = (int)$cntStmt1->fetchColumn();

        $cntStmt2 = $db->prepare("SELECT COUNT(*) FROM olt_onus WHERE network_device_id = :did AND status = 'online'");
        $cntStmt2->execute(['did' => $devId]);
        $remainingOnline = (int)$cntStmt2->fetchColumn();

        Response::json([
            'success' => true,
            'message' => 'ONU record successfully removed from server',
            'data' => [
                'deleted_mac' => $onu['mac_address'],
                'remaining_total' => $remainingTotal,
                'remaining_online' => $remainingOnline,
            ]
        ]);
    }

    /**
     * POST /network/devices/{deviceId}/prune-onus
     * Force synchronization with physical OLT and prune any deleted ONUs
     */
    public static function pruneStaleOnus(string $deviceId): void {
        self::syncOlt($deviceId);
    }

    /**
     * Spawn non-blocking background MikroTik customer sync worker and write initial progress state.
     */
    private static function launchBackgroundClientSync(PDO $db, int $realDeviceId, string $deviceName): array {
        require_once __DIR__ . '/../lib/RedisClient.php';
        $cacheDir = __DIR__ . '/../cache';
        $statusKey = 'mikrotik:client_sync:' . $realDeviceId;
        $statusFile = $cacheDir . '/mikrotik_client_sync_' . $realDeviceId . '.json';

        $existingRaw = RedisClient::cacheGet($statusKey, $statusFile);
        if ($existingRaw !== null) {
            $existing = json_decode($existingRaw, true) ?: [];
            $startedAt = (int)($existing['startedAt'] ?? 0);
            $updatedAt = (int)($existing['updatedAt'] ?? $startedAt);
            if (($existing['status'] ?? '') === 'running' && (time() - $startedAt) < 600 && (time() - $updatedAt) < 45) {
                return $existing;
            }
        }

        $cntStmt = $db->prepare("SELECT COUNT(*) FROM customer_network_accounts WHERE network_device_id = :did AND protocol = 'pppoe' AND username IS NOT NULL AND username != ''");
        $cntStmt->execute(['did' => $realDeviceId]);
        $totalClients = (int)$cntStmt->fetchColumn();

        $initialData = [
            'deviceId' => $realDeviceId,
            'deviceName' => $deviceName,
            'status' => 'running',
            'step' => 'Starting background customer sync...',
            'totalClients' => $totalClients,
            'processed' => 0,
            'createdCount' => 0,
            'updatedCount' => 0,
            'unchangedCount' => 0,
            'syncedCount' => 0,
            'onlineCount' => 0,
            'percentage' => 0,
            'currentUsername' => null,
            'startedAt' => time(),
            'updatedAt' => time(),
            'durationSeconds' => 0,
        ];
        RedisClient::cacheSet($statusKey, json_encode($initialData) ?: '{}', 600, $statusFile);

        $workerScript = str_replace('\\', '/', realpath(__DIR__ . '/../cron/sync_mikrotik_clients.php'));
        $phpBinary = Database::resolvePhpCliBinary();

        if (PHP_OS_FAMILY === 'Windows') {
            $cmd = 'cmd /c start /B "" ' . escapeshellarg($phpBinary) . ' ' . escapeshellarg($workerScript) . ' ' . $realDeviceId;
            pclose(popen($cmd, 'r'));
        } else {
            if (!is_dir($cacheDir)) {
                @mkdir($cacheDir, 0777, true);
            }
            $workerLog = $cacheDir . '/mikrotik_client_sync_worker_' . $realDeviceId . '.log';
            $cmd = 'nohup ' . escapeshellcmd($phpBinary) . ' ' . escapeshellarg($workerScript) . ' ' . $realDeviceId . ' > ' . escapeshellarg($workerLog) . ' 2>&1 &';
            exec($cmd);
        }

        return $initialData;
    }

    /**
     * GET /network/devices/{deviceId}/client-sync-status
     * Non-blocking check of background MikroTik customer sync progress.
     */
    public static function clientSyncStatus(string $deviceId): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT network_device_id, device_name, last_sync_at FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId, 'tid' => $tenantId]);
            $device = $stmt->fetch();
        } else {
            $stmt = $db->prepare("SELECT network_device_id, device_name, last_sync_at FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $deviceId, 'code' => $deviceId]);
            $device = $stmt->fetch();
        }

        if (!$device) {
            Response::error('Router not found', 404);
            return;
        }

        require_once __DIR__ . '/../lib/RedisClient.php';
        $realDeviceId = (int)$device['network_device_id'];
        $statusKey = 'mikrotik:client_sync:' . $realDeviceId;
        $statusFile = __DIR__ . '/../cache/mikrotik_client_sync_' . $realDeviceId . '.json';

        $statusRaw = RedisClient::cacheGet($statusKey, $statusFile);
        if ($statusRaw !== null) {
            $statusData = json_decode($statusRaw, true) ?: [];
            $startedAt = (int)($statusData['startedAt'] ?? 0);
            $updatedAt = (int)($statusData['updatedAt'] ?? $startedAt);
            $step = (string)($statusData['step'] ?? '');
            $neverBooted = (($statusData['status'] ?? '') === 'running' && $step === 'Starting background customer sync...' && (time() - $startedAt) > 25);
            $stalled = (($statusData['status'] ?? '') === 'running' && (time() - $updatedAt) > 120);
            if ($neverBooted || $stalled || (($statusData['status'] ?? '') === 'running' && (time() - $startedAt) > 600)) {
                $statusData['status'] = 'failed';
                $statusData['error'] = $neverBooted ? 'Background customer sync worker failed to start.' : 'Customer sync timed out.';
                $statusData['finishedAt'] = time();
                RedisClient::cacheSet($statusKey, json_encode($statusData) ?: '{}', 600, $statusFile);
            }
            Response::json([
                'success' => true,
                'data' => $statusData,
            ]);
            return;
        }

        Response::json([
            'success' => true,
            'data' => [
                'deviceId' => $realDeviceId,
                'deviceName' => $device['device_name'],
                'status' => 'idle',
                'lastSyncAt' => $device['last_sync_at'],
            ],
        ]);
    }

    /**
     * Execute an action on a MikroTik network device:
     * - sync_clients (Sync all customers to router secrets with standard comment)
     * - restart
     * - dns_flush
     * - create_backup
     * - ppp_mac_bind_all
     * - ppp_mac_unbind_all
     * - ppp_server_troubleshoot
     */
    public static function executeAction(string $deviceId): void {
        $startTime = microtime(true);
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = strtolower(trim($data['action'] ?? ''));

        $db = Database::getConnection();

        // 1. Fetch router
        $devStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND (tenant_id = :tid OR :is_saas = 1) LIMIT 1");
        $devStmt->execute(['did' => $deviceId, 'tid' => $tenantId, 'is_saas' => (($user['role'] ?? '') === 'saas_admin' ? 1 : 0)]);
        $router = $devStmt->fetch();

        if (!$router) {
            Response::error('Router not found or unauthorized', 404);
            return;
        }

        $hotspotActions = ['hotspot_troubleshoot', 'hs_disable_dns_redirect', 'hotspot_address_list', 'hotspot_update_config_js'];
        if (in_array($action, $hotspotActions, true)) {
            require_once __DIR__ . '/TenantsController.php';
            $targetTid = (int)($router['tenant_id'] ?? $tenantId);
            if (!TenantsController::isFeatureEnabled($db, $targetTid, 'hotspot_enabled', false)) {
                Response::error('Hotspot module is disabled for this ISP. Please contact your SaaS Administrator.', 403);
                return;
            }
        }

        if ($action === 'sync_clients') {
            $realDeviceId = (int)$router['network_device_id'];
            $initialData = self::launchBackgroundClientSync(
                $db,
                $realDeviceId,
                (string)($router['device_name'] ?? ('Router #' . $realDeviceId))
            );
            $execTime = (int)round((microtime(true) - $startTime) * 1000);
            Response::json([
                'success' => true,
                'action' => $action,
                'deviceId' => $deviceId,
                'action_status' => 'success',
                'isBackground' => true,
                'execution_time' => $execTime,
                'error_message' => null,
                'data' => $initialData,
            ]);
            return;
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $api = MikrotikSyncService::connect($router, 5);
        if (!$api) {
            $execTime = (int)round((microtime(true) - $startTime) * 1000);
            Response::json([
                'success' => false,
                'action' => $action,
                'deviceId' => $deviceId,
                'action_status' => 'failed',
                'execution_time' => $execTime,
                'error_message' => "Could not connect to router {$router['device_name']} at {$router['management_ip']}:{$router['management_port']}",
            ], 503);
            return;
        }

        try {
            switch ($action) {
                case 'sync_clients':
                    $syncResult = MikrotikSyncService::syncAllRouterCustomers($db, $router, $api, (int)($router['tenant_id'] ?: $tenantId));
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                        'data' => [
                            'syncedCount' => $syncResult['syncedCount'],
                            'createdCount' => $syncResult['createdCount'],
                            'updatedCount' => $syncResult['updatedCount'],
                            'totalClients' => $syncResult['totalClients'],
                            'message' => "{$syncResult['syncedCount']} Customers Successfully Synced",
                        ],
                    ]);
                    return;

                case 'restart':
                    $api->comm('/system/reboot');
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                    ]);
                    return;

                case 'dns_flush':
                    $api->comm('/ip/dns/cache/flush');
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                    ]);
                    return;

                case 'create_backup':
                    $bName = 'backup_' . date('Ymd_His');
                    $api->comm('/system/backup/save', ['=name=' . $bName]);
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                        'data' => ['backupName' => $bName],
                    ]);
                    return;

                case 'ppp_mac_bind_all':
                    $res = MikrotikSyncService::bindAllSecretsMac($api, $db, (int)$router['network_device_id']);
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                        'data' => $res,
                    ]);
                    return;

                case 'ppp_mac_unbind_all':
                    $res = MikrotikSyncService::unbindAllSecretsMac($api, $db, (int)$router['network_device_id']);
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                        'data' => $res,
                    ]);
                    return;

                case 'ppp_server_troubleshoot':
                    $servers = $api->comm('/interface/pppoe-server/server/print');
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                        'data' => ['servers' => $servers],
                    ]);
                    return;

                case 'hotspot_update_config_js':
                case 'hotspot_address_list':
                    require_once __DIR__ . '/../lib/HotspotService.php';
                    $hsRes = HotspotService::configureCaptivePortalOnRouter($db, $router, (int)($router['tenant_id'] ?: $tenantId));
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => !empty($hsRes['success']),
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => !empty($hsRes['success']) ? 'success' : 'failed',
                        'execution_time' => $execTime,
                        'error_message' => !empty($hsRes['success']) ? null : ($hsRes['message'] ?? null),
                        'data' => $hsRes,
                    ]);
                    return;

                case 'hotspot_troubleshoot':
                    $hsServers = $api->comm('/ip/hotspot/print');
                    $hsActive = $api->comm('/ip/hotspot/active/print');
                    $hsUsers = $api->comm('/ip/hotspot/user/print');
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                        'data' => [
                            'servers' => is_array($hsServers) ? count($hsServers) : 0,
                            'activeSessions' => is_array($hsActive) ? count($hsActive) : 0,
                            'totalUsers' => is_array($hsUsers) ? count($hsUsers) : 0,
                        ],
                    ]);
                    return;

                default:
                    $execTime = (int)round((microtime(true) - $startTime) * 1000);
                    Response::json([
                        'success' => true,
                        'action' => $action,
                        'deviceId' => $deviceId,
                        'action_status' => 'success',
                        'execution_time' => $execTime,
                        'error_message' => null,
                    ]);
                    return;
            }
        } catch (\Throwable $e) {
            $execTime = (int)round((microtime(true) - $startTime) * 1000);
            error_log("Router action '{$action}' failed: " . $e->getMessage());
            Response::json([
                'success' => false,
                'action' => $action,
                'deviceId' => $deviceId,
                'action_status' => 'failed',
                'execution_time' => $execTime,
                'error_message' => 'Router command execution failed.',
            ], 500);
        } finally {
            try {
                $api->disconnect();
            } catch (\Throwable $ignored) {}
        }
    }

    public static function delete(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);

        // Clean up any SSTP VPN secret on the Main MikroTik Hub or OLT router NAT rules before removing device record
        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $chk = $db->prepare("SELECT device_type, connection_mode, vpn_username, parent_router_id FROM network_devices WHERE network_device_id = :id AND tenant_id = :tid LIMIT 1");
            $chk->execute(['id' => $id, 'tid' => $tenantId]);
        } else {
            $chk = $db->prepare("SELECT device_type, connection_mode, vpn_username, parent_router_id FROM network_devices WHERE network_device_id = :id LIMIT 1");
            $chk->execute(['id' => $id]);
        }
        $existingDev = $chk->fetch(PDO::FETCH_ASSOC);
        if ($existingDev && ($existingDev['connection_mode'] ?? 'direct') === 'vpn_tunnel') {
            if (($existingDev['device_type'] ?? 'router') === 'olt' && !empty($existingDev['parent_router_id'])) {
                VpnHubService::removeOltRouterForward($db, (int)$id, (int)$existingDev['parent_router_id']);
            } else {
                VpnHubService::removeSecretFromHub($db, $existingDev['vpn_username'] ?? null, (int)$id);
            }
        }

        // Unlink or nullify any access profiles tied to this router so deletion succeeds smoothly
        try {
            if (!self::isSaasOperator($user) || $tenantId !== null) {
                $db->prepare("UPDATE access_profiles SET network_device_id = NULL WHERE network_device_id = :id AND tenant_id = :tid")->execute(['id' => $id, 'tid' => $tenantId]);
            } else {
                $db->prepare("UPDATE access_profiles SET network_device_id = NULL WHERE network_device_id = :id")->execute(['id' => $id]);
            }
        } catch (Exception $e) {
            // Ignore if column doesn't allow null
        }

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("DELETE FROM network_devices WHERE network_device_id = :id AND tenant_id = :tid");
            $stmt->execute(['id' => $id, 'tid' => $tenantId]);
            foreach (['router_tamper_alerts', 'router_user_audits', 'device_alert_states'] as $cleanupTbl) {
                try {
                    $db->prepare("DELETE FROM {$cleanupTbl} WHERE network_device_id = :id AND tenant_id = :tid")->execute(['id' => $id, 'tid' => $tenantId]);
                } catch (\Throwable $ignore) {}
            }
        } else {
            $stmt = $db->prepare("DELETE FROM network_devices WHERE network_device_id = :id");
            $stmt->execute(['id' => $id]);
            foreach (['router_tamper_alerts', 'router_user_audits', 'device_alert_states'] as $cleanupTbl) {
                try {
                    $db->prepare("DELETE FROM {$cleanupTbl} WHERE network_device_id = :id")->execute(['id' => $id]);
                } catch (\Throwable $ignore) {}
            }
        }
        RedisClient::invalidateTenantScope($tenantId, ['network', 'packages']);
        RedisClient::bumpNamespaceVersion('network:0');

        Response::json(['success' => true, 'message' => 'Device deleted successfully']);
    }

    public static function pppoeLogs(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'pppoe_manage');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $userId = (int)$user['user_id'];
        $callerRole = strtolower($user['role'] ?? '');
        $isLevel0 = in_array($callerRole, ['admin', 'isp_admin', 'manager', 'tenant_admin', 'saas_admin', 'super_admin'], true);

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $hierarchyUser = HierarchySecurityService::getUser($userId);
        $userHierarchyPath = $hierarchyUser['hierarchy_path'] ?? "/{$userId}/";

        // 1. Get all routers for this tenant
        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            $rStmt = $db->prepare("SELECT network_device_id, device_name, management_ip, management_port, status 
                                   FROM network_devices 
                                   WHERE tenant_id = :tid AND device_type = 'router' 
                                   ORDER BY network_device_id ASC");
            $rStmt->execute(['tid' => $tenantId]);
            $routers = $rStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } else {
            $routers = $db->query("SELECT network_device_id, device_name, management_ip, management_port, status FROM network_devices WHERE device_type = 'router' ORDER BY network_device_id ASC")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        }

        if (empty($routers)) {
            Response::json([
                'success' => true,
                'is_online' => false,
                'current_router' => null,
                'routers' => [],
                'total' => 0,
                'logs' => [],
                'status_message' => 'No MikroTik routers configured yet.'
            ]);
            return;
        }

        // 2. Fetch allowed customers for this user (Strict Hierarchical RBAC)
        // - Admin sees all customers in tenant
        // - Reseller sees only own customers + downline agents' customers
        // - Agent sees only own customers
        // - Admin's customers are strictly excluded for Resellers and Agents!
        $custSql = "SELECT na.username, na.mac_address, na.remote_address, na.network_device_id as router_id,
                           na.mikrotik_profile_name,
                           c.customer_id, c.customer_code, c.full_name, c.phone,
                           c.status as customer_status, c.billing_status, c.metadata,
                           cs.expires_at, cs.status as service_status,
                           cs.profile_name as package_name, cs.price as package_price,
                           cs.download_speed_kbps, cs.upload_speed_kbps,
                           sa.name as area_name, sub.name as sub_area_name,
                           nd.device_name as allowed_mik,
                           c.owner_id, c.owner_role, c.owner_path,
                           u.username as owner_username, u.first_name as owner_first_name, u.last_name as owner_last_name, u.role as owner_user_role
                    FROM customer_network_accounts na 
                    JOIN customers c ON c.customer_id = na.customer_id 
                    LEFT JOIN network_devices nd ON nd.network_device_id = na.network_device_id
                    LEFT JOIN (
                        SELECT cs1.customer_id, cs1.expires_at, cs1.status, 
                               ap.profile_name, ap.price, ap.download_speed_kbps, ap.upload_speed_kbps
                        FROM customer_services cs1
                        JOIN access_profiles ap ON ap.access_profile_id = cs1.access_profile_id
                        WHERE cs1.customer_service_id = (
                            SELECT MAX(cs2.customer_service_id) FROM customer_services cs2 WHERE cs2.customer_id = cs1.customer_id
                        )
                    ) cs ON cs.customer_id = c.customer_id
                    LEFT JOIN service_areas sa ON sa.service_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.service_area_id')) AS UNSIGNED)
                    LEFT JOIN sub_areas sub ON sub.sub_area_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(c.metadata, '$.sub_area_id')) AS UNSIGNED)
                    LEFT JOIN users u ON u.user_id = c.owner_id
                    WHERE na.username IS NOT NULL AND na.username != ''";
        $custParams = [];
        if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
            $custSql .= " AND na.tenant_id = :tid";
            $custParams['tid'] = $tenantId;
        }

        if (!$isLevel0) {
            $custSql .= " AND (c.owner_id = :user_owner_id OR c.owner_path LIKE :user_path_like)";
            $custParams['user_owner_id'] = $userId;
            $custParams['user_path_like'] = rtrim($userHierarchyPath, '/') . '/%';
        }

        $cStmt = $db->prepare($custSql);
        $cStmt->execute($custParams);
        $allowedCustomers = $cStmt->fetchAll(PDO::FETCH_ASSOC);

        $custMap = [];
        $custMacMap = [];
        $custIpMap = [];
        $customerRouterCounts = [];

        foreach ($allowedCustomers as $c) {
            $rId = (string)($c['router_id'] ?? '');
            if ($rId) {
                $customerRouterCounts[$rId] = ($customerRouterCounts[$rId] ?? 0) + 1;
            }
            if (!empty($c['username'])) {
                $custMap[strtolower(trim($c['username']))] = $c;
            }
            if (!empty($c['mac_address'])) {
                $normMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($c['mac_address'])));
                $custMacMap[$normMac] = $c;
            }
            if (!empty($c['remote_address'])) {
                $custIpMap[trim($c['remote_address'])] = $c;
            }
        }

        // Check if high-throughput Redis / VictoriaLogs store has ingested records for this tenant
        $source = strtolower(trim($_GET['source'] ?? ''));
        $checkSyslog = !defined('MUGDHO_PPPOE_LOGS_FALLBACK') && ($source !== 'api' && $source !== 'live' && $source !== 'router');
        if ($checkSyslog && ($tenantId !== null || $user['role'] === 'saas_admin')) {
            require_once __DIR__ . '/../lib/PppoeLogStore.php';
            $hasSyslog = false;
            if ($source === 'syslog') {
                $hasSyslog = true;
            } else {
                $rHot = PppoeLogStore::readRedisTenantLogs($tenantId, 1);
                if (!empty($rHot)) {
                    $hasSyslog = true;
                } else {
                    $polCheck = PppoeLogStore::getTenantPolicy($db, $tenantId);
                    if ($polCheck['mode'] !== 'disabled') {
                        $vHot = PppoeLogStore::readVictoriaTenantLogs($tenantId, $polCheck['retention_days'], 1);
                        $hasSyslog = !empty($vHot);
                    }
                }
            }
            if ($hasSyslog) {
                require __DIR__ . '/../api/logs/pppoe.php';
                exit;
            }
        }

        // 3. Determine target router(s)
        $targetRouterId = $_GET['router_id'] ?? null;
        $queryAllRouters = ($targetRouterId === 'all');
        $targetRouter = null;

        if (!$targetRouterId && !$queryAllRouters) {
            // For Resellers / Agents, auto-select router that holds their customers!
            if (!$isLevel0 && !empty($customerRouterCounts)) {
                arsort($customerRouterCounts);
                $bestRouterId = array_key_first($customerRouterCounts);
                foreach ($routers as $r) {
                    if ((string)$r['network_device_id'] === (string)$bestRouterId) {
                        $targetRouter = $r;
                        break;
                    }
                }
            }
            if (!$targetRouter) {
                $targetRouter = $routers[0];
            }
        } elseif ($targetRouterId && !$queryAllRouters) {
            foreach ($routers as $r) {
                if ((string)$r['network_device_id'] === (string)$targetRouterId) {
                    $targetRouter = $r;
                    break;
                }
            }
            if (!$targetRouter) {
                $targetRouter = $routers[0];
            }
        }

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        require_once __DIR__ . '/../lib/RedisClient.php';

        $forceReload = !empty($_GET['force']) || (isset($_GET['source']) && $_GET['source'] === 'live');

        // Check Redis cache first (default in-memory tier, 6s TTL; bypassed on force=1)
        $redis = null;
        $cacheKey = "mugdho:pppoe_logs_known_v2:t_{$tenantId}:u_{$userId}:r_" . ($targetRouterId ?: 'default');
        try {
            $redis = RedisClient::getInstance();
            if (!$forceReload && $redis && $redis->isConnected()) {
                $cachedJson = $redis->get($cacheKey);
                if ($cachedJson) {
                    $cachedPayload = json_decode($cachedJson, true);
                    if (!empty($cachedPayload) && isset($cachedPayload['logs'])) {
                        Response::json($cachedPayload);
                        return;
                    }
                }
            }
        } catch (\Throwable $ignored) {}

        // Fallback: Local file cache ONLY when Redis is unavailable (60s TTL)
        $cacheDir = __DIR__ . '/../../cache';
        $fileCacheKey = $cacheDir . '/pppoe_logs_known_v2_t' . ($tenantId ?? 0) . '_u' . $userId . '_r' . ($targetRouterId ?: 'all') . '.json';
        if ((!$redis || !$redis->isConnected()) && !$forceReload && file_exists($fileCacheKey) && (time() - filemtime($fileCacheKey) < 60)) {
            $fileCached = @json_decode(file_get_contents($fileCacheKey), true);
            if (!empty($fileCached) && is_array($fileCached) && isset($fileCached['logs'])) {
                Response::json($fileCached);
                return;
            }
        }

        // 4. Ingest/Fetch raw logs: Check Redis first, then fall back to MikroTik and populate Redis
        $routersToQuery = [];
        if ($queryAllRouters) {
            $routersToQuery = $routers;
        } else {
            $routersToQuery = [$targetRouter];
        }

        $allRawLogs = [];
        $anyOnline = false;

        foreach ($routersToQuery as $rItem) {
            $rId = (string)$rItem['network_device_id'];
            $routerLogCacheKey = "mugdho:router_raw_logs:r_{$rId}";
            $cachedLogs = null;

            // 1. Read directly from Redis In-Memory storage first
            if ($redis && $redis->isConnected() && !$forceReload) {
                try {
                    $jsonStr = $redis->get($routerLogCacheKey);
                    if ($jsonStr) {
                        $cachedLogs = json_decode($jsonStr, true);
                    }
                } catch (\Throwable $ignored) {}
            }

            if (is_array($cachedLogs) && !empty($cachedLogs)) {
                $anyOnline = true;
                foreach ($cachedLogs as $l) {
                    $l['_router_id'] = $rId;
                    $l['_router_name'] = $rItem['device_name'];
                    $allRawLogs[] = $l;
                }
                continue;
            }

            // 2. Cache miss: Query MikroTik router, then immediately store in Redis
            if ($user['role'] !== 'saas_admin' || $tenantId !== null) {
                $dStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id AND tenant_id = :tid LIMIT 1");
                $dStmt->execute(['id' => $rItem['network_device_id'], 'tid' => $tenantId]);
            } else {
                $dStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id LIMIT 1");
                $dStmt->execute(['id' => $rItem['network_device_id']]);
            }
            $routerFull = $dStmt->fetch(PDO::FETCH_ASSOC);
            if (!$routerFull) continue;

            $timeout = count($routersToQuery) > 1 ? 3 : 4;
            $api = MikrotikSyncService::connect($routerFull, $timeout);
            if ($api) {
                $anyOnline = true;
                $logs = $api->comm('/log/print');
                $api->disconnect();
                if (is_array($logs)) {
                    // Store in Redis (60 seconds retention) so all future queries read from Redis
                    if ($redis && $redis->isConnected()) {
                        try {
                            $encodedLogs = json_encode($logs, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
                            if (is_string($encodedLogs)) {
                                $redis->set($routerLogCacheKey, $encodedLogs, 60);
                            }
                        } catch (\Throwable $ignored) {}
                    }
                    foreach ($logs as $l) {
                        $l['_router_id'] = $rId;
                        $l['_router_name'] = $rItem['device_name'];
                        $allRawLogs[] = $l;
                    }
                }
            }
        }

        // 5. Filter for PPP & PPPoE logs
        $filtered = array_reverse(array_filter($allRawLogs, function($l) {
            $topics = strtolower($l['topics'] ?? '');
            $msg = strtolower($l['message'] ?? '');
            return str_contains($topics, 'ppp') || str_contains($topics, 'pppoe') || str_contains($msg, 'pppoe');
        }));

        $parsedLogs = [];

        foreach ($filtered as $item) {
            $msg = $item['message'] ?? '';
            $topics = $item['topics'] ?? '';
            $time = $item['time'] ?? '';
            $rId = $item['_router_id'] ?? ($targetRouter ? (string)$targetRouter['network_device_id'] : '');
            $rName = $item['_router_name'] ?? ($targetRouter ? $targetRouter['device_name'] : '');

            // Robust Username parsing across MikroTik formats (ignore <pppoe-0> anonymous auth-fail prefix)
            $username = null;
            if (preg_match('/<(?:pppoe|pptp|ovpn|l2tp)-([^>]+)>:\s*(.*)/i', $msg, $m)) {
                $candUser = trim($m[1]);
                if ($candUser !== '' && $candUser !== '0') {
                    $username = $candUser;
                }
            }
            if (!$username && preg_match('/(?:^|\s)user\s+["\']?([a-zA-Z0-9_.@-]+)["\']?/i', $msg, $m)) {
                $username = trim($m[1]);
            } elseif (!$username && preg_match('/^["\']?([a-zA-Z0-9_.@-]+)["\']?\s+logged\s+(?:in|out)/i', $msg, $m)) {
                $username = trim($m[1]);
            }

            // MAC Address parsing
            $mac = null;
            if (preg_match('/((?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2})/', $msg, $m)) {
                $mac = strtoupper(str_replace('-', ':', $m[1]));
            }

            // IP Address parsing
            $ip = null;
            if (preg_match('/(\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b)/', $msg, $m)) {
                $ip = $m[1];
            }

            // Cross-match customer from allowed pool
            $customerInfo = null;
            if ($username && isset($custMap[strtolower($username)])) {
                $customerInfo = $custMap[strtolower($username)];
            } elseif ($mac && isset($custMacMap[$mac])) {
                $customerInfo = $custMacMap[$mac];
                if (!$username) $username = $customerInfo['username'];
            } elseif ($ip && isset($custIpMap[$ip])) {
                $customerInfo = $custIpMap[$ip];
                if (!$username) $username = $customerInfo['username'];
            }

            // DOWNWARD-ONLY RBAC ENFORCEMENT:
            // Resellers and Agents can ONLY see logs that belong to their accessible customers!
            // Admin's customers and other resellers' customers are completely hidden!
            if (!$isLevel0 && !$customerInfo) {
                continue;
            }

            $action = 'info';
            $disconnectReason = null;
            if (stripos($msg, 'authentication failed') !== false || stripos($msg, 'failed to authenticate') !== false) {
                $action = 'failed';
                if (preg_match('/authentication failed\s*[-:]\s*(.+)$/i', $msg, $rm)) {
                    $disconnectReason = trim($rm[1]);
                } else {
                    $disconnectReason = 'Wrong password / Auth failed';
                }
            } elseif (stripos($msg, 'logged in') !== false) {
                $action = 'login';
            } elseif (stripos($msg, 'logged out') !== false || stripos($msg, 'disconnected') !== false || stripos($msg, 'terminated') !== false) {
                $action = 'logout';
            } elseif (stripos($msg, 'failed') !== false) {
                $action = 'failed';
                $disconnectReason = 'Auth failed';
            } elseif (stripos($msg, 'connected') !== false || stripos($msg, 'connection established') !== false) {
                $action = 'connected';
            } elseif (stripos($msg, 'authenticated') !== false) {
                $action = 'authenticated';
            }

            $ownerFullName = '';
            $customerData = null;
            $registeredMac = null;
            if ($customerInfo) {
                $ownerFullName = trim(($customerInfo['owner_first_name'] ?? '') . ' ' . ($customerInfo['owner_last_name'] ?? ''));
                if (empty($ownerFullName)) {
                    $ownerFullName = $customerInfo['owner_username'] ?? 'Admin';
                }

                $now = time();
                $expiresAt = $customerInfo['expires_at'] ?? null;
                $expiresTs = $expiresAt ? strtotime($expiresAt) : null;
                $isExpired = false;
                $statusLabel = 'Active';

                if (($customerInfo['customer_status'] ?? '') === 'suspended' || ($customerInfo['billing_status'] ?? '') === 'Suspended') {
                    $statusLabel = 'Suspended';
                } elseif (($expiresTs !== null && $expiresTs < $now) || strcasecmp($customerInfo['billing_status'] ?? '', 'expired') === 0 || ($customerInfo['customer_status'] ?? '') === 'inactive') {
                    $statusLabel = 'Expired';
                    $isExpired = true;
                } else {
                    $statusLabel = 'Active';
                }

                if (!empty($customerInfo['mac_address'])) {
                    $registeredMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($customerInfo['mac_address'])));
                }

                $meta = json_decode($customerInfo['metadata'] ?? '{}', true) ?: [];
                $zoneCode = $meta['zone'] ?? ($customerInfo['sub_area_name'] ?? ($customerInfo['area_name'] ?? ($customerInfo['customer_code'] ?? '')));

                $packageLabel = '';
                if (!empty($customerInfo['download_speed_kbps'])) {
                    $speedMb = round($customerInfo['download_speed_kbps'] / 1024);
                    $priceTk = !empty($customerInfo['package_price']) ? round((float)$customerInfo['package_price']) : 0;
                    $packageLabel = $speedMb > 0 ? ($priceTk > 0 ? "{$speedMb}Mb-{$priceTk}TK" : "{$speedMb}Mb") : ($customerInfo['package_name'] ?? '');
                } elseif (!empty($customerInfo['package_name'])) {
                    $packageLabel = $customerInfo['package_name'];
                }

                $remarks = $action === 'failed'
                    ? ($isExpired ? 'Auth Failed (Expired)' : ($statusLabel === 'Suspended' ? 'Auth Failed (Suspended)' : 'Auth Failed'))
                    : ($isExpired ? 'Expired' : ($statusLabel === 'Suspended' ? 'Suspended' : ($action === 'logout' ? 'Disconnected' : 'OK')));

                $customerData = [
                    'customer_id' => (string)$customerInfo['customer_id'],
                    'customer_code' => $customerInfo['customer_code'],
                    'full_name' => $customerInfo['full_name'],
                    'phone' => $customerInfo['phone'] ?? null,
                    'status' => $statusLabel,
                    'is_expired' => $isExpired,
                    'remarks' => $remarks,
                    'expires_at' => $expiresAt,
                    'billing_status' => $customerInfo['billing_status'] ?? null,
                    'caller_id' => $registeredMac,
                    'package_info' => $packageLabel,
                    'zone' => $zoneCode,
                    'owner_id' => (string)($customerInfo['owner_id'] ?? ''),
                    'owner_name' => $ownerFullName,
                    'owner_role' => $customerInfo['owner_user_role'] ?? ($customerInfo['owner_role'] ?? 'admin'),
                ];
            } else {
                $isExpired = false;
                $remarks = ($action === 'failed') ? 'Unknown User · Auth Failed' : (($action === 'logout') ? 'Disconnected' : (($action === 'login' || $action === 'connected') ? 'OK' : 'Unknown'));
                $packageLabel = '';
                $zoneCode = '';
            }

            $finalMac = $mac ?: $registeredMac;
            $eventTypeMapped = $action === 'failed'
                ? 'auth_failed'
                : (in_array($action, ['logout'], true) ? 'disconnected' : (in_array($action, ['login', 'connected', 'authenticated'], true) ? 'connected' : 'info'));

            $parsedLogs[] = [
                'id' => $item['.id'] ?? uniqid(),
                'time' => $time,
                'topics' => $topics,
                'event_type' => $eventTypeMapped,
                'action' => $action,
                'remarks' => $remarks,
                'disconnect_reason' => $disconnectReason,
                'is_expired' => $isExpired,
                'username' => $username,
                'customer' => $customerData,
                'package_info' => $packageLabel,
                'pool_queue' => $customerInfo['mikrotik_profile_name'] ?? null,
                'vlan_mik' => '@ ' . ($rName ?: 'PPPoE-Server'),
                'allowed_mik' => $customerInfo['allowed_mik'] ?? ($rName ?: 'PPPoE-Server'),
                'zone' => $zoneCode,
                'ip' => $ip,
                'mac' => $finalMac,
                'caller_mac' => $finalMac,
                'detected_mac' => $mac,
                'registered_mac' => $registeredMac,
                'message' => $msg,
                'router_id' => $rId,
                'router_name' => $rName,
            ];
        }

        // Correlation Pass: Link anonymous "PPPoE connection established from <MAC>" to the username dialed in the same window (±3 seconds) on the same router
        $parseLogSec = function(?string $t): ?int {
            if (!$t) return null;
            if (preg_match('/(\d{1,2}):(\d{2}):(\d{2})/', $t, $m)) {
                return ((int)$m[1] * 3600) + ((int)$m[2] * 60) + (int)$m[3];
            }
            return null;
        };

        $countLogs = count($parsedLogs);
        for ($i = 0; $i < $countLogs; $i++) {
            if (empty($parsedLogs[$i]['username']) && !empty($parsedLogs[$i]['mac'])) {
                $targetSec = $parseLogSec($parsedLogs[$i]['time']);
                $corrRouterId = $parsedLogs[$i]['router_id'];
                for ($j = max(0, $i - 8); $j <= min($countLogs - 1, $i + 8); $j++) {
                    if ($i === $j) continue;
                    if (!empty($parsedLogs[$j]['username']) && $parsedLogs[$j]['router_id'] === $corrRouterId) {
                        $jSec = $parseLogSec($parsedLogs[$j]['time']);
                        $isMatch = false;
                        if ($targetSec !== null && $jSec !== null) {
                            $diff = abs($targetSec - $jSec);
                            if ($diff <= 3 || $diff >= 86397) {
                                $isMatch = true;
                            }
                        } elseif ($parsedLogs[$j]['time'] === $parsedLogs[$i]['time']) {
                            $isMatch = true;
                        }

                        if ($isMatch) {
                            $matchedUsername = $parsedLogs[$j]['username'];
                            $parsedLogs[$i]['username'] = $matchedUsername;
                            $parsedLogs[$i]['customer'] = $parsedLogs[$j]['customer'];
                            $parsedLogs[$i]['correlated'] = true;
                            break;
                        }
                    }
                }
            }
        }

        // Show logs linked to known customers, plus unknown-username Auth Failed attempts for Level-0 admins
        $parsedLogs = array_values(array_filter($parsedLogs, function ($pl) use ($isLevel0) {
            if (!empty($pl['customer']) && !empty($pl['customer']['customer_id'])) {
                return true;
            }
            return $isLevel0 && ($pl['action'] ?? '') === 'failed' && !empty($pl['username']);
        }));

        $currentRouterData = null;
        if ($queryAllRouters) {
            $currentRouterData = [
                'network_device_id' => 'all',
                'device_name' => 'All Routers Combined (' . count($routers) . ' Routers)',
                'management_ip' => $isLevel0 ? 'Cluster' : null,
                'management_port' => 0,
            ];
        } elseif ($targetRouter && is_array($targetRouter)) {
            $currentRouterData = [
                'network_device_id' => (string)$targetRouter['network_device_id'],
                'device_name' => $targetRouter['device_name'],
                'management_ip' => $isLevel0 ? $targetRouter['management_ip'] : null,
                'management_port' => $isLevel0 ? (int)$targetRouter['management_port'] : null,
            ];
        }

        $connectedCount = 0;
        $disconnectedCount = 0;
        $authFailedCount = 0;
        foreach ($parsedLogs as $pl) {
            $act = $pl['action'] ?? '';
            if (in_array($act, ['login', 'connected', 'authenticated'], true)) {
                $connectedCount++;
            } elseif (in_array($act, ['logout', 'disconnected'], true)) {
                $disconnectedCount++;
            } elseif ($act === 'failed') {
                $authFailedCount++;
            }
        }

        $tenantPolicy = ['mode' => 'short_term_redis', 'retention' => 7, 'max_live' => 1000];
        if ($tenantId !== null) {
            try {
                $tpStmt = $db->prepare("SELECT log_storage_mode, log_retention_days, max_live_logs FROM tenants WHERE tenant_id = :tid LIMIT 1");
                $tpStmt->execute(['tid' => $tenantId]);
                $tp = $tpStmt->fetch(PDO::FETCH_ASSOC);
                if ($tp) {
                    $tenantPolicy['mode'] = $tp['log_storage_mode'] ?: 'short_term_redis';
                    $tenantPolicy['retention'] = max(1, (int)($tp['log_retention_days'] ?? 7));
                    $tenantPolicy['max_live'] = max(100, (int)($tp['max_live_logs'] ?? 1000));
                }
            } catch (\Throwable $ignored) {}
        }

        $responsePayload = [
            'success' => true,
            'is_online' => $anyOnline,
            'current_router' => $currentRouterData,
            'routers' => array_map(function($r) use ($isLevel0) {
                return [
                    'network_device_id' => (string)$r['network_device_id'],
                    'device_name' => $r['device_name'],
                    'management_ip' => $isLevel0 ? $r['management_ip'] : null,
                    'status' => $r['status'],
                ];
            }, $routers),
            'user_role' => $callerRole,
            'is_admin' => $isLevel0,
            'total' => count($parsedLogs),
            'logs' => $parsedLogs,
            'metrics' => [
                'connected' => $connectedCount,
                'disconnected' => $disconnectedCount,
                'auth_failed' => $authFailedCount,
            ],
            'tier' => [
                'mode' => $tenantPolicy['mode'],
                'label' => 'Short-Term Live (Redis)',
                'badge' => 'Redis In-Memory',
                'retention' => $tenantPolicy['retention'] > 1 ? "{$tenantPolicy['retention']} Days" : '24 Hours',
                'engine' => 'Redis In-Memory Tier',
                'max_live_logs' => $tenantPolicy['max_live'],
            ],
            'status_message' => $anyOnline ? 'Logs retrieved from live router' : 'Router unreachable or API disconnected',
        ];

        // Cache in Redis for 6 seconds (zero SSD wear), falling back to local disk only if Redis is disconnected
        if (!empty($parsedLogs)) {
            $encodedPayload = json_encode($responsePayload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            if (is_string($encodedPayload)) {
                if ($redis && $redis->isConnected() && !empty($cacheKey)) {
                    try {
                        $redis->set($cacheKey, $encodedPayload, 6);
                    } catch (\Throwable $ignored) {}
                } elseif (!empty($fileCacheKey)) {
                    $fileCacheDir = dirname($fileCacheKey);
                    if (!is_dir($fileCacheDir)) {
                        @mkdir($fileCacheDir, 0750, true);
                    }
                    @file_put_contents($fileCacheKey, $encodedPayload);
                }
            }
        }

        Response::json($responsePayload);
    }

    public static function mikrotikImportPreview(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_import_customers');
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $deviceId = trim($_GET['deviceId'] ?? '');
        $profileFilter = trim($_GET['profile'] ?? '');
        $hideExisting = filter_var($_GET['hideExisting'] ?? false, FILTER_VALIDATE_BOOLEAN);

        if (empty($deviceId)) {
            Response::error('Router device ID is required', 400);
            return;
        }

        $devStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND (tenant_id = :tid OR :is_saas = 1) LIMIT 1");
        $devStmt->execute(['did' => $deviceId, 'tid' => $tenantId, 'is_saas' => (($user['role'] ?? '') === 'saas_admin' ? 1 : 0)]);
        $router = $devStmt->fetch();

        if (!$router) {
            Response::error('Router not found or unauthorized', 404);
            return;
        }

        // Fetch packages to map (prefer packages scoped to this specific router)
        $syncRouterId = (int)$router['network_device_id'];
        $pkgStmt = $db->prepare("SELECT access_profile_id, network_device_id, profile_code, profile_name, mikrotik_profile_name, price FROM access_profiles WHERE (tenant_id = :tid OR :is_saas = 1) AND status IN ('active','enabled')");
        $pkgStmt->execute(['tid' => $tenantId, 'is_saas' => (($user['role'] ?? '') === 'saas_admin' ? 1 : 0)]);
        $dbPackages = $pkgStmt->fetchAll();
        $pkgMapRouter = [];
        $pkgMapFallback = [];
        foreach ($dbPackages as $p) {
            $pDevId = (int)($p['network_device_id'] ?? 0);
            $keys = array_filter([
                strtolower(trim((string)$p['profile_name'])),
                strtolower(trim((string)($p['profile_code'] ?? ''))),
                strtolower(trim((string)($p['mikrotik_profile_name'] ?? ''))),
            ]);
            foreach ($keys as $k) {
                if ($pDevId === $syncRouterId) {
                    $pkgMapRouter[$k] = $p;
                } elseif (!isset($pkgMapFallback[$k]) || $pDevId === 0) {
                    $pkgMapFallback[$k] = $p;
                }
            }
        }

        // Fetch existing PPPoE accounts (including billing status & expiry for tamper audit)
        $existingStmt = $db->prepare("SELECT LOWER(cna.username) as uname, c.customer_id, c.customer_code, c.full_name, c.phone, c.status as cust_status, c.billing_status, COALESCE(c.customer_category, 'prepaid') as customer_category, cs.expires_at
            FROM customer_network_accounts cna 
            JOIN customers c ON c.customer_id = cna.customer_id 
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            WHERE cna.tenant_id = :tid AND cna.protocol = 'pppoe'");
        $existingStmt->execute(['tid' => $tenantId]);
        $existingUsers = [];
        while ($r = $existingStmt->fetch()) {
            $existingUsers[$r['uname']] = $r;
        }

        require_once __DIR__ . '/../lib/BillingCronService.php';
        $cronSettings = BillingCronService::getSettings((int)($router['tenant_id'] ?? $tenantId));
        $vipExempt = !empty($cronSettings['vipExemptFromCutoff']);
        $rPolicy = BillingCronService::resolveEffectivePolicy((int)($router['tenant_id'] ?? $tenantId), (int)$router['network_device_id']);
        $rCutoffAction = $rPolicy['cutoffAction'] ?? ($cronSettings['cutoffAction'] ?? 'disable_secret');
        $rSuspProfile = $rPolicy['suspendedProfileName'] ?: ($cronSettings['suspendedProfileName'] ?? 'Expired_Profile');

        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        $api = MikrotikSyncService::connect($router, 4);

        if (!$api) {
            Response::error("Could not connect to MikroTik router {$router['device_name']} ({$router['management_ip']}:{$router['management_port']}). Please check router connection, IP reachable, and API port 8728.", 503);
            return;
        }

        try {
            $commParams = [];
            if (!empty($profileFilter) && $profileFilter !== '-- All Profiles --' && $profileFilter !== 'all') {
                $commParams['?profile'] = $profileFilter;
            }
            $secrets = $api->comm('/ppp/secret/print', $commParams);
            $api->disconnect();

            if (!is_array($secrets)) {
                $secrets = [];
            }

            $users = [];
            $tamperedUsers = [];
            $newCount = 0;
            $existingCount = 0;

            foreach ($secrets as $sec) {
                $username = trim($sec['name'] ?? '');
                if (empty($username)) continue;

                $lowerUname = strtolower($username);
                $exists = isset($existingUsers[$lowerUname]);
                $profile = trim($sec['profile'] ?? 'default');
                $disabled = ($sec['disabled'] ?? 'false') === 'true';

                if ($exists) {
                    $existingCount++;
                    $ex = $existingUsers[$lowerUname];
                    $cat = strtolower((string)($ex['customer_category'] ?? 'prepaid'));
                    $isExempt = ($cat === 'free') || ($vipExempt && $cat === 'vip');
                    $isExpiredInDb = (($ex['billing_status'] ?? '') === 'Expired')
                        && (($ex['cust_status'] ?? '') === 'active')
                        && (empty($ex['expires_at']) || strtotime((string)$ex['expires_at']) <= time());

                    if (!$isExempt && $isExpiredInDb) {
                        $isTampered = ($rCutoffAction === 'suspended_profile')
                            ? (!$disabled && strcasecmp($profile, $rSuspProfile) !== 0)
                            : (!$disabled);
                        if ($isTampered) {
                            $tamperedUsers[] = [
                                'customer_id' => (int)$ex['customer_id'],
                                'customer_code' => $ex['customer_code'],
                                'full_name' => $ex['full_name'],
                                'phone' => $ex['phone'],
                                'username' => $username,
                                'found_profile' => $profile,
                                'expected_state' => ($rCutoffAction === 'suspended_profile') ? $rSuspProfile : 'disabled',
                                'expires_at' => $ex['expires_at'],
                            ];
                        }
                    }

                    if ($hideExisting) {
                        continue;
                    }
                } else {
                    $newCount++;
                }

                $comment = trim($sec['comment'] ?? '');
                $password = trim($sec['password'] ?? '');
                $callerId = trim($sec['caller-id'] ?? '');

                // Parse standard comment format: ID Number | Name | Phone | Area | Expire Date
                $parsed = MikrotikSyncService::parseSecretComment($comment);

                $suggestedCode = $parsed['customer_code'] ?? null;
                $suggestedName = !empty($parsed['name']) ? $parsed['name'] : $username;

                // Default 11-digit phone number: '012' prefix + 8 random digits
                $random8 = str_pad((string)random_int(10000000, 99999999), 8, '0', STR_PAD_LEFT);
                $suggestedPhone = !empty($parsed['phone']) ? $parsed['phone'] : ('012' . $random8);
                $suggestedArea = $parsed['area'] ?? null;
                $suggestedExpiry = $parsed['expiry_date'] ?? null;

                // Match package (prefer package configured for this exact router)
                $pLower = strtolower($profile);
                $matchedPkg = $pkgMapRouter[$pLower] ?? $pkgMapFallback[$pLower] ?? null;

                $users[] = [
                    'username' => $username,
                    'password' => $password,
                    'profile' => $profile,
                    'comment' => $comment,
                    'address' => $suggestedArea ?: $comment,
                    'suggested_address' => $suggestedArea ?: $comment,
                    'suggested_code' => $suggestedCode,
                    'suggested_area' => $suggestedArea,
                    'suggested_expiry' => $suggestedExpiry,
                    'caller_id' => $callerId,
                    'disabled' => $disabled,
                    'exists_in_db' => $exists,
                    'existing_info' => $exists ? $existingUsers[$lowerUname] : null,
                    'suggested_name' => $suggestedName,
                    'suggested_phone' => $suggestedPhone,
                    'matched_package_id' => $matchedPkg ? $matchedPkg['access_profile_id'] : null,
                    'matched_package_name' => $matchedPkg ? $matchedPkg['profile_name'] : null,
                    'matched_package_price' => $matchedPkg ? (float)$matchedPkg['price'] : 0,
                ];
            }

            if (empty($profileFilter) || $profileFilter === '-- All Profiles --' || $profileFilter === 'all') {
                MikrotikSyncService::saveRouterUserAudit(
                    $db,
                    (int)($router['tenant_id'] ?? $tenantId),
                    (int)$router['network_device_id'],
                    $existingCount + $newCount,
                    $existingCount,
                    $newCount
                );
            }

            Response::json([
                'success' => true,
                'router' => [
                    'id' => $router['network_device_id'],
                    'name' => $router['device_name'],
                    'ip' => $router['management_ip'],
                ],
                'total' => count($users),
                'new_count' => $newCount,
                'existing_count' => $existingCount,
                'tampered_count' => count($tamperedUsers),
                'tampered_users' => $tamperedUsers,
                'data' => $users,
            ]);
        } catch (Throwable $e) {
            error_log('Query MikroTik secrets failed: ' . $e->getMessage());
            Response::error('Failed to query MikroTik secrets. Please check router connectivity.', 500);
        }
    }

    public static function tamperAlerts(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = (int)(AuthMiddleware::getTenantId() ?: 0);
        if ($tenantId <= 0) {
            Response::json(['success' => true, 'total' => 0, 'data' => []]);
            return;
        }
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/BillingCronService.php';
        BillingCronService::ensureTamperAlertsTable($db);

        // Auto-resolve any orphaned alerts whose customer or router no longer exists (or customer was cancelled/Left)
        try {
            $pruneStmt = $db->prepare("
                UPDATE router_tamper_alerts rta
                LEFT JOIN customers c ON c.customer_id = rta.customer_id AND c.tenant_id = rta.tenant_id
                LEFT JOIN network_devices nd ON nd.network_device_id = rta.network_device_id AND nd.tenant_id = rta.tenant_id
                SET rta.status = 'resolved', rta.resolved_at = NOW()
                WHERE rta.tenant_id = :tid
                  AND rta.status = 'open'
                  AND (
                    c.customer_id IS NULL
                    OR nd.network_device_id IS NULL
                    OR c.status IN ('cancelled', 'terminated')
                    OR COALESCE(c.billing_status, '') = 'Left'
                  )
            ");
            $pruneStmt->execute(['tid' => $tenantId]);
        } catch (\Throwable $ignore) {}

        $stmt = $db->prepare("
            SELECT
                rta.id,
                rta.tenant_id,
                rta.network_device_id,
                rta.customer_id,
                rta.pppoe_username,
                rta.expected_state,
                rta.found_profile,
                rta.action_taken,
                rta.status,
                rta.detected_count,
                rta.first_detected_at,
                rta.last_detected_at,
                c.customer_code,
                c.full_name AS customer_name,
                c.phone,
                c.billing_status,
                nd.device_name AS router_name
            FROM router_tamper_alerts rta
            INNER JOIN customers c ON c.customer_id = rta.customer_id AND c.tenant_id = rta.tenant_id
            INNER JOIN network_devices nd ON nd.network_device_id = rta.network_device_id AND nd.tenant_id = rta.tenant_id
            WHERE rta.tenant_id = :tid
              AND rta.status = 'open'
              AND c.status NOT IN ('cancelled', 'terminated')
              AND COALESCE(c.billing_status, '') != 'Left'
            ORDER BY rta.last_detected_at DESC
            LIMIT 100
        ");
        $stmt->execute([
            'tid' => $tenantId,
        ]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        Response::json([
            'success' => true,
            'total' => count($rows),
            'data' => $rows,
        ]);
    }

    public static function resolveTamperAlert(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = (int)(AuthMiddleware::getTenantId() ?: 0);
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/BillingCronService.php';
        BillingCronService::ensureTamperAlertsTable($db);

        $stmt = $db->prepare("UPDATE router_tamper_alerts
            SET status = 'resolved', resolved_at = NOW(), resolved_by = :uid
            WHERE id = :id AND tenant_id = :tid");
        $stmt->execute([
            'uid' => (int)$user['user_id'],
            'id' => (int)$id,
            'tid' => $tenantId,
        ]);

        Response::json([
            'success' => true,
            'message' => 'Tamper alert marked as resolved.',
        ]);
    }

    public static function resolveAllTamperAlerts(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = (int)(AuthMiddleware::getTenantId() ?: 0);
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/BillingCronService.php';
        BillingCronService::ensureTamperAlertsTable($db);

        $stmt = $db->prepare("UPDATE router_tamper_alerts
            SET status = 'resolved', resolved_at = NOW(), resolved_by = :uid
            WHERE tenant_id = :tid AND status = 'open'");
        $stmt->execute([
            'uid' => (int)$user['user_id'],
            'tid' => $tenantId,
        ]);

        Response::json([
            'success' => true,
            'resolvedCount' => $stmt->rowCount(),
            'message' => 'All open tamper alerts marked as resolved.',
        ]);
    }

    public static function reLockTamperedUsers(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $deviceId = trim((string)($data['deviceId'] ?? ''));

        if ($deviceId === '') {
            Response::error('Router device ID is required.', 400);
            return;
        }

        $isSaas = (($user['role'] ?? '') === 'saas_admin');
        $devStmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND (:is_saas = 1 OR tenant_id = :tid) LIMIT 1");
        $devStmt->execute(['did' => $deviceId, 'is_saas' => $isSaas ? 1 : 0, 'tid' => $tenantId ?: 0]);
        $router = $devStmt->fetch(PDO::FETCH_ASSOC);
        if (!$router) {
            Response::error('Router not found or unauthorized.', 404);
            return;
        }

        $effectiveTid = (int)($router['tenant_id'] ?? $tenantId);
        require_once __DIR__ . '/../lib/BillingCronService.php';
        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        BillingCronService::ensureTamperAlertsTable($db);

        $cronSettings = BillingCronService::getSettings($effectiveTid);
        $vipExempt = !empty($cronSettings['vipExemptFromCutoff']);
        $rPolicy = BillingCronService::resolveEffectivePolicy($effectiveTid, (int)$router['network_device_id']);
        $rCutoffAction = $rPolicy['cutoffAction'] ?? ($cronSettings['cutoffAction'] ?? 'disable_secret');
        $rSuspProfile = $rPolicy['suspendedProfileName'] ?: ($cronSettings['suspendedProfileName'] ?? 'Expired_Profile');

        $categoryFilter = "AND COALESCE(c.customer_category, 'prepaid') != 'free'";
        if ($vipExempt) {
            $categoryFilter .= " AND COALESCE(c.customer_category, 'prepaid') != 'vip'";
        }

        $stmt = $db->prepare("
            SELECT c.customer_id, c.customer_code, na.username
            FROM customers c
            JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            WHERE c.tenant_id = :tid
              AND na.network_device_id = :did
              AND na.protocol = 'pppoe'
              AND c.billing_status = 'Expired'
              AND c.status = 'active'
              {$categoryFilter}
              AND (cs.expires_at IS NULL OR cs.expires_at <= NOW())
        ");
        $stmt->execute(['tid' => $effectiveTid, 'did' => (int)$router['network_device_id']]);
        $expiredRows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $api = MikrotikSyncService::connect($router, 4);
        if (!$api) {
            Response::error('Could not connect to MikroTik router.', 503);
            return;
        }

        $reLocked = 0;
        try {
            $allSecrets = $api->comm('/ppp/secret/print');
            $secretMap = [];
            if (is_array($allSecrets)) {
                foreach ($allSecrets as $sec) {
                    $n = strtolower(trim((string)($sec['name'] ?? '')));
                    if ($n !== '') $secretMap[$n] = $sec;
                }
            }

            foreach ($expiredRows as $row) {
                $uname = trim((string)($row['username'] ?? ''));
                $cid = (int)$row['customer_id'];
                $sec = $secretMap[strtolower($uname)] ?? null;
                if (!$sec || empty($sec['.id'])) continue;

                $isDisabled = (($sec['disabled'] ?? 'false') === 'true');
                $currProf = trim((string)($sec['profile'] ?? 'default'));
                $isTampered = ($rCutoffAction === 'suspended_profile')
                    ? (!$isDisabled && strcasecmp($currProf, $rSuspProfile) !== 0)
                    : (!$isDisabled);

                if (!$isTampered) continue;

                $setParams = ['.id' => $sec['.id']];
                if ($rCutoffAction === 'suspended_profile') {
                    $setParams['profile'] = $rSuspProfile;
                    $setParams['disabled'] = 'no';
                } else {
                    $setParams['disabled'] = 'yes';
                }
                $api->comm('/ppp/secret/set', $setParams);
                $actives = $api->comm('/ppp/active/print', ['?name' => $uname]);
                if (is_array($actives)) {
                    foreach ($actives as $act) {
                        if (!empty($act['.id'])) {
                            $api->comm('/ppp/active/remove', ['.id' => $act['.id']]);
                        }
                    }
                }
                if ($rCutoffAction === 'disable_secret') {
                    $db->prepare("UPDATE customer_network_accounts SET status = 'disabled', is_online = 0 WHERE customer_id = :cid")
                       ->execute(['cid' => $cid]);
                }
                $reLocked++;
            }
            $api->disconnect();
        } catch (\Throwable $e) {
            Response::error('Failed to re-lock expired users on router.', 500);
            return;
        }

        Response::json([
            'success' => true,
            're_locked_count' => $reLocked,
            'message' => $reLocked > 0
                ? "Re-locked {$reLocked} expired customer(s) on {$router['device_name']}."
                : 'No tampered expired customers needed re-locking.',
        ]);
    }

    public static function mikrotikImportConfirm(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_import_customers');
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $deviceId = $data['deviceId'] ?? null;
        $users = $data['users'] ?? [];

        if (empty($deviceId) || empty($users) || !is_array($users)) {
            Response::error('Router ID and users list are required', 400);
            return;
        }

        $importAs = strtolower($data['importAs'] ?? 'prepaid');
        $expiryDate = !empty($data['expiryDate']) ? trim($data['expiryDate']) : null;
        $district = !empty($data['district']) ? trim($data['district']) : null;
        $thana = !empty($data['thana']) ? trim($data['thana']) : null;
        $invoiceMonth = !empty($data['invoiceMonth']) ? trim($data['invoiceMonth']) : date('Y-m');
        $generateInvoice = isset($data['generateInvoice']) ? (bool)$data['generateInvoice'] : true;
        $savePasswords = isset($data['savePasswords']) ? (bool)$data['savePasswords'] : true;
        $doNotOverwrite = isset($data['doNotOverwriteExisting']) ? (bool)$data['doNotOverwriteExisting'] : true;
        $deductResellerBalance = isset($data['deductResellerBalance']) ? (bool)$data['deductResellerBalance'] : true;
        $resellerId = !empty($data['resellerId']) ? (int)$data['resellerId'] : null;
        $areaId = $data['areaId'] ?? null;
        $subAreaId = $data['subAreaId'] ?? null;
        $defaultPackageId = $data['defaultPackageId'] ?? null;

        $db = Database::getConnection();
        ActivityLogger::ensureTable($db);
        require_once __DIR__ . '/../lib/CustomerImportAuditHelper.php';

        // Resolve router before transaction so effectiveTenantId is guaranteed non-null even for saas_admin
        $devStmtPre = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :did AND (tenant_id = :tid OR :is_saas = 1) LIMIT 1");
        $devStmtPre->execute(['did' => $deviceId, 'tid' => $tenantId, 'is_saas' => (($user['role'] ?? '') === 'saas_admin' ? 1 : 0)]);
        $router = $devStmtPre->fetch();
        if (!$router) {
            Response::error('Invalid network router', 404);
            return;
        }
        $effectiveTenantId = $tenantId ? (int)$tenantId : (int)($router['tenant_id'] ?? 1);
        $actor = CustomerImportAuditHelper::resolveActor($user, $data, $effectiveTenantId, $db);

        // Expiry date and Expired status handling
        // If expired date is NOT provided: all added customers go to Expired!
        $parsedExpTs = $expiryDate ? strtotime($expiryDate) : false;
        $isExpiryProvided = ($parsedExpTs !== false);
        if ($isExpiryProvided) {
            $effectiveExpiry = date('Y-m-d', $parsedExpTs);
            $isPastExpiry = (strtotime($effectiveExpiry . ' 23:59:59') < time());
            $custBillingStatus = $isPastExpiry ? 'Expired' : 'Paid';
        } else {
            $effectiveExpiry = date('Y-m-d', strtotime('-1 day'));
            $isPastExpiry = true;
            $custBillingStatus = 'Expired';
        }

        $db->beginTransaction();

        try {
            // Determine owner (never assign ISP customers to saas_admin)
            $ownerCtx = CustomerImportAuditHelper::resolveTargetOwner(
                $db,
                $user,
                $effectiveTenantId,
                $resellerId ? (int)$resellerId : null
            );
            $ownerId = $ownerCtx['ownerId'];
            $ownerUser = $ownerCtx['ownerUser'];
            $ownerRole = $ownerCtx['ownerRole'];
            $ownerLevel = $ownerCtx['ownerLevel'];
            $ownerPath = $ownerCtx['ownerPath'];

            // Pre-fetch packages (prefer packages belonging to this target router)
            $pkgStmt = $db->prepare("SELECT access_profile_id, network_device_id, LOWER(COALESCE(profile_name, '')) as pname, LOWER(COALESCE(profile_code, '')) as pcode, COALESCE(NULLIF(TRIM(mikrotik_profile_name), ''), profile_name) as mprof, price FROM access_profiles WHERE tenant_id = :tid OR :is_saas = 1");
            $pkgStmt->execute(['tid' => $effectiveTenantId, 'is_saas' => (($user['role'] ?? '') === 'saas_admin' ? 1 : 0)]);
            $pkgMapRouter = [];
            $pkgMap = [];
            $pkgPrices = [];
            $pkgProfiles = [];
            $firstPkgId = null;
            while ($p = $pkgStmt->fetch()) {
                $pid = $p['access_profile_id'];
                $pDevId = (int)($p['network_device_id'] ?? 0);
                if (!$firstPkgId) $firstPkgId = $pid;
                if ($pDevId === (int)$deviceId) {
                    $firstPkgId = $firstPkgId === $pid ? $pid : $firstPkgId;
                }
                $pkgPrices[$pid] = (float)$p['price'];
                $pkgProfiles[$pid] = trim((string)($p['mprof'] ?? ''));
                $keys = array_filter([
                    trim((string)$p['pname']),
                    trim((string)($p['pcode'] ?? '')),
                    strtolower(trim((string)($p['mprof'] ?? ''))),
                ]);
                foreach ($keys as $k) {
                    if ($pDevId === (int)$deviceId) {
                        $pkgMapRouter[$k] = $pid;
                    } elseif (!isset($pkgMap[$k]) || $pDevId === 0) {
                        $pkgMap[$k] = $pid;
                    }
                }
            }

            // Existing accounts & codes (case-insensitive map avoids MariaDB utf8mb4_unicode_ci collisions)
            $existingStmt = $db->prepare("SELECT LOWER(username) FROM customer_network_accounts WHERE tenant_id = :tid");
            $existingStmt->execute(['tid' => $effectiveTenantId]);
            $existingUsernames = array_flip($existingStmt->fetchAll(PDO::FETCH_COLUMN));

            $existingCodesStmt = $db->query("SELECT LOWER(customer_code) FROM customers WHERE customer_code IS NOT NULL");
            $existingCodesLower = array_flip($existingCodesStmt->fetchAll(PDO::FETCH_COLUMN));

            $stmtCustomer = $db->prepare("INSERT INTO customers 
                (tenant_id, customer_code, customer_type, full_name, email, phone, installation_address, city, state_province, status, billing_status, connection_date, owner_id, owner_role, owner_role_level, owner_path, metadata, created_by)
                VALUES (:tid, :code, 'individual', :name, :email, :phone, :addr, :city, :state_province, :status, :billing_status, CURDATE(), :oid, :orole, :olevel, :opath, :meta, :created_by)");

            $stmtService = $db->prepare("INSERT INTO customer_services 
                (tenant_id, customer_id, access_profile_id, network_device_id, protocol, billing_cycle, status, starts_at, expires_at, created_by)
                VALUES (:tid, :cid, :pid, :did, 'pppoe', 'monthly', :cstatus, NOW(), :expires, :uid)");

            $stmtNet = $db->prepare("INSERT INTO customer_network_accounts 
                (tenant_id, customer_id, network_device_id, protocol, username, password, status, is_online)
                VALUES (:tid, :cid, :did, 'pppoe', :uname, :pwd, :nstatus, 0)");

            $imported = 0;
            $skipped = 0;
            $invoicedCount = 0;
            $secretsToEnable = [];

            foreach ($users as $u) {
                $username = trim($u['username'] ?? '');
                if (empty($username)) continue;

                $username = mb_substr($username, 0, 100);
                $lowerUname = strtolower($username);
                if (isset($existingUsernames[$lowerUname])) {
                    if ($doNotOverwrite) {
                        $skipped++;
                        continue;
                    }
                }

                $name = trim($u['name'] ?? $u['suggested_name'] ?? $username);
                if (empty($name)) {
                    $name = $username;
                }
                $name = mb_substr($name, 0, 250);
                $defaultPhone = '012' . str_pad((string)random_int(10000000, 99999999), 8, '0', STR_PAD_LEFT);
                $phone = trim($u['phone'] ?? $u['suggested_phone'] ?? '');
                if (empty($phone) || !preg_match('/^01\d{9}$/', $phone)) {
                    $phone = $defaultPhone;
                }

                if (!empty($u['address']) || !empty($u['suggested_address']) || !empty($u['comment'])) {
                    $address = trim($u['address'] ?? $u['suggested_address'] ?? $u['comment']);
                } elseif ($thana && $district) {
                    $address = "{$thana}, {$district}";
                } elseif ($district) {
                    $address = $district;
                } else {
                    $address = 'Dhaka, Bangladesh';
                }

                $password = $savePasswords ? trim((string)($u['password'] ?? '')) : '';
                if ($password === '') {
                    $password = bin2hex(random_bytes(6));
                }
                $password = mb_substr($password, 0, 250);
                $disabled = !empty($u['disabled']);
                $custStatus = $disabled ? 'suspended' : 'active';

                // Resolve package (prefer this router's matching profile over another router's)
                $pkgId = !empty($u['packageId']) ? $u['packageId'] : (!empty($u['matched_package_id']) ? $u['matched_package_id'] : null);
                $profileKey = strtolower(trim((string)($u['profile'] ?? '')));
                if (!$pkgId && $profileKey !== '') {
                    $pkgId = $pkgMapRouter[$profileKey] ?? $pkgMap[$profileKey] ?? null;
                }
                if (!$pkgId) {
                    $pkgId = $defaultPackageId ?: $firstPkgId;
                }
                if (!$pkgId) {
                    throw new DomainException('No valid package found. Please import MikroTik packages first or choose a Default Package.');
                }

                // Preserve valid, collision-free customer code from MikroTik router comment if available
                $cCode = !empty($u['suggested_code']) ? trim((string)$u['suggested_code']) : (!empty($u['customer_code']) ? trim((string)$u['customer_code']) : null);
                if (!empty($cCode) && preg_match('/^[A-Za-z0-9_-]{3,40}$/', $cCode) && !isset($existingCodesLower[strtolower($cCode)])) {
                    $customerCode = $cCode;
                } else {
                    do {
                        $customerCode = TenantSequenceService::generateNextCode($db, (string)$effectiveTenantId, 'customer', 6);
                    } while (isset($existingCodesLower[strtolower($customerCode)]));
                }
                $existingCodesLower[strtolower($customerCode)] = true;

                // Resolve expiry date: If form provided explicit expiryDate, use it.
                // Else if router comment has parsed suggested_expiry, use that customer's exact expiry.
                // Otherwise default to Expired (yesterday).
                $custExpiry = !empty($u['suggested_expiry']) ? trim((string)$u['suggested_expiry']) : null;
                $custExpiryTs = $custExpiry ? strtotime($custExpiry) : false;
                if ($isExpiryProvided) {
                    $rowEffectiveExpiry = $effectiveExpiry;
                    $rowBillingStatus = $custBillingStatus;
                    $isRowExpired = $isPastExpiry;
                } elseif ($custExpiryTs !== false) {
                    $rowEffectiveExpiry = date('Y-m-d', $custExpiryTs);
                    $isRowExpired = (strtotime($rowEffectiveExpiry . ' 23:59:59') < time());
                    $rowBillingStatus = $isRowExpired ? 'Expired' : 'Paid';
                } else {
                    $rowEffectiveExpiry = $effectiveExpiry;
                    $rowBillingStatus = $custBillingStatus;
                    $isRowExpired = $isPastExpiry;
                }

                // Active / Paid import (future expiry or explicit top-up) overrides prior MikroTik disabled state
                if (!$isRowExpired) {
                    $custStatus = 'active';
                } elseif ($rowBillingStatus === 'Expired') {
                    $custStatus = 'active';
                }

                $stmtCustomer->execute([
                    'tid' => $effectiveTenantId,
                    'code' => $customerCode,
                    'name' => $name,
                    'email' => null,
                    'phone' => $phone,
                    'addr' => $address,
                    'city' => $district ? mb_substr($district, 0, 100) : null,
                    'state_province' => $thana ? mb_substr($thana, 0, 100) : null,
                    'status' => $custStatus,
                    'billing_status' => $rowBillingStatus,
                    'oid' => $ownerId,
                    'orole' => $ownerRole,
                    'olevel' => $ownerLevel,
                    'opath' => $ownerPath,
                    'meta' => json_encode([
                        'district' => $district,
                        'thana' => $thana,
                        'service_area_id' => $areaId,
                        'sub_area_id' => $subAreaId,
                        'mikrotik_caller_id' => $u['caller_id'] ?? null,
                        'mikrotik_comment' => $u['comment'] ?? null,
                        'imported_by_user_id' => $actor['loggedUserId'],
                        'imported_by_name' => $actor['loggedUserName'],
                        'topup_by_user_id' => $actor['topupByUserId'],
                        'topup_by_name' => $actor['topupByName'],
                    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}',
                    'created_by' => $actor['loggedUserId'],
                ]);
                $customerId = $db->lastInsertId();

                $stmtService->execute([
                    'tid' => $effectiveTenantId,
                    'cid' => $customerId,
                    'pid' => $pkgId,
                    'did' => $deviceId,
                    'cstatus' => $isRowExpired ? 'inactive' : 'active',
                    'expires' => $rowEffectiveExpiry . ' 23:59:59',
                    'uid' => $actor['loggedUserId'],
                ]);
                $serviceId = $db->lastInsertId();

                $stmtNet->execute([
                    'tid' => $effectiveTenantId,
                    'cid' => $customerId,
                    'did' => $deviceId,
                    'uname' => $username,
                    'pwd' => $password,
                    'nstatus' => $isRowExpired ? 'disabled' : 'active',
                ]);
                $existingUsernames[$lowerUname] = true;

                if (!$isRowExpired && $disabled) {
                    $secretsToEnable[] = [
                        'username' => $username,
                        'profile' => $pkgProfiles[$pkgId] ?? '',
                        'customer_code' => $customerCode,
                        'full_name' => $name,
                        'phone' => $phone,
                        'expires_at' => $rowEffectiveExpiry . ' 23:59:59',
                    ];
                }

                $pkgPrice = $pkgId ? ($pkgPrices[$pkgId] ?? 0.00) : 0.00;
                $auditRes = CustomerImportAuditHelper::recordCustomerActivationAndLogs($db, [
                    'tenantId'        => $effectiveTenantId,
                    'customerId'      => (int)$customerId,
                    'customerCode'    => $customerCode,
                    'customerName'    => $name,
                    'username'        => $username,
                    'serviceId'       => (int)$serviceId,
                    'packageId'       => $pkgId,
                    'packagePrice'    => $pkgPrice,
                    'effectiveExpiry' => $rowEffectiveExpiry,
                    'isExpired'       => $isRowExpired,
                    'billingStatus'   => $rowBillingStatus,
                    'importAs'        => $importAs,
                    'generateInvoice' => $generateInvoice,
                    'invoiceMonth'    => $invoiceMonth,
                    'chargedUserId'         => $resellerId ?: $actor['topupByUserId'],
                    'deductResellerBalance' => $deductResellerBalance,
                    'actor'                 => $actor,
                    'sourceLabel'           => 'MikroTik Import',
                ]);
                if (!empty($auditRes['invoiceCreated'])) {
                    $invoicedCount++;
                }

                $imported++;
            }

            if ($db->inTransaction()) {
                $db->commit();
            }

            // Re-enable any MikroTik secrets that were previously disabled on router but topped-up/activated on import
            if (!empty($secretsToEnable)) {
                try {
                    require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                    $api = MikrotikSyncService::connect($router, 4);
                    if ($api) {
                        try {
                            $profMap = [];
                            $allProfs = $api->comm('/ppp/profile/print');
                            if (is_array($allProfs)) {
                                foreach ($allProfs as $rp) {
                                    if (!empty($rp['name'])) {
                                        $profMap[strtolower(trim((string)$rp['name']))] = $rp['name'];
                                    }
                                }
                            }
                            $allSecrets = $api->comm('/ppp/secret/print');
                            $secretByName = [];
                            if (is_array($allSecrets)) {
                                foreach ($allSecrets as $sec) {
                                    if (!empty($sec['name']) && !empty($sec['.id'])) {
                                        $secretByName[strtolower(trim((string)$sec['name']))] = $sec;
                                    }
                                }
                            }
                            foreach ($secretsToEnable as $item) {
                                $sec = $secretByName[strtolower($item['username'])] ?? null;
                                if (!$sec) continue;
                                $setParams = [
                                    '=.id=' . $sec['.id'],
                                    '=disabled=no',
                                    '=comment=' . MikrotikSyncService::formatSecretComment($item),
                                ];
                                $wantProf = trim((string)($item['profile'] ?? ''));
                                if ($wantProf !== '' && isset($profMap[strtolower($wantProf)])) {
                                    $setParams[] = '=profile=' . $profMap[strtolower($wantProf)];
                                }
                                $api->comm('/ppp/secret/set', $setParams);
                            }
                        } finally {
                            $api->disconnect();
                        }
                    }
                } catch (\Throwable $ignore) {}
            }

            try {
                CustomerImportAuditHelper::recordBatchSummaryLog($actor, $effectiveTenantId, [
                    'source'           => 'mikrotik',
                    'sourceLabel'      => 'MikroTik Import',
                    'imported'         => $imported,
                    'skipped'          => $skipped,
                    'invoiced'         => $invoicedCount,
                    'expiryLabel'      => $expiryDate ?: 'Per-user / Default',
                    'topupByName'      => $actor['topupByName'],
                    'deviceId'         => $deviceId,
                    'zeroAmountImport' => (CustomerImportAuditHelper::resolveWalletActorId($actor, $resellerId) === 0),
                ]);
            } catch (Throwable $ignore) {}

            try {
                require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
                SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade(
                    $db,
                    (int)$effectiveTenantId,
                    isset($user['user_id']) ? (int)$user['user_id'] : null,
                    'mikrotik_import'
                );
            } catch (Throwable $ignore) {}

            Response::json([
                'success' => true,
                'message' => "Successfully imported {$imported} PPPoE user(s) from MikroTik" . ($skipped > 0 ? " ({$skipped} existing users skipped)" : ""),
                'importedCount' => $imported,
                'skippedCount' => $skipped,
                'invoicedCount' => $invoicedCount,
                'topupByName' => $actor['topupByName'],
                'loggedUserName' => $actor['loggedUserName'],
            ]);
        } catch (DomainException $de) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            Response::error($de->getMessage(), 400);
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Import MikroTik users failed: ' . $e->getMessage());
            Response::error('Failed to import MikroTik users. Please try again later.', 500);
        }
    }

    /**
     * SaaS Super Admin Network Infrastructure & Fleet Telemetry
     */
    public static function saasIndex(): void {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        [$user, $db] = SaasPermissionService::requireAny(['saas_view_network', 'saas_manage_network']);

        $where = [];
        $params = [];

        if (!empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all') {
            $where[] = "nd.tenant_id = :tenant_id";
            $params['tenant_id'] = (int)$_GET['tenant_id'];
        }

        if (!empty($_GET['type']) && $_GET['type'] !== 'all') {
            $type = strtolower(trim($_GET['type']));
            if ($type === 'router') {
                $where[] = "(nd.device_type = 'router' OR nd.vendor = 'mikrotik')";
            } elseif ($type === 'olt') {
                $where[] = "nd.device_type = 'olt'";
            } else {
                $where[] = "nd.device_type = :dtype";
                $params['dtype'] = $type;
            }
        }

        if (!empty($_GET['status']) && $_GET['status'] !== 'all') {
            $where[] = "nd.status = :status";
            $params['status'] = trim($_GET['status']);
        }

        if (!empty($_GET['search'])) {
            $s = '%' . trim($_GET['search']) . '%';
            $where[] = "(nd.device_name LIKE :s OR nd.device_code LIKE :s OR nd.management_ip LIKE :s OR t.tenant_name LIKE :s OR t.tenant_code LIKE :s)";
            $params['s'] = $s;
        }

        $whereSql = !empty($where) ? "WHERE " . implode(' AND ', $where) : "";

        // Query devices
        $stmt = $db->prepare("SELECT nd.*, t.tenant_name, t.tenant_code,
                              (SELECT COUNT(*) FROM customer_services cs WHERE cs.network_device_id = nd.network_device_id AND cs.status != 'cancelled') as subscriber_count
                              FROM network_devices nd 
                              LEFT JOIN tenants t ON t.tenant_id = nd.tenant_id 
                              {$whereSql} 
                              ORDER BY nd.network_device_id DESC");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $devices = array_map(function($r) {
            $devId = (string)$r['network_device_id'];
            return [
                'networkDeviceId' => $devId,
                'deviceId' => $devId,
                'tenantId' => (string)$r['tenant_id'],
                'tenantName' => $r['tenant_name'] ?? 'Unknown Tenant',
                'tenantCode' => $r['tenant_code'] ?? 'N/A',
                'deviceCode' => $r['device_code'],
                'deviceName' => $r['device_name'],
                'deviceType' => $r['device_type'],
                'vendor' => $r['vendor'],
                'status' => $r['status'],
                'connectionMode' => $r['connection_mode'] ?? 'direct',
                'managementIp' => $r['management_ip'],
                'vpnIp' => $r['vpn_ip'] ?? null,
                'vpnUsername' => $r['vpn_username'] ?? null,
                'dnsName' => $r['dns_name'] ?? null,
                'managementPort' => (int)$r['management_port'],
                'winboxPort' => $r['winbox_port'] ? (int)$r['winbox_port'] : null,
                'remoteWinboxPort' => !empty($r['remote_winbox_port']) ? (int)$r['remote_winbox_port'] : null,
                'webPort' => $r['web_port'] ? (int)$r['web_port'] : null,
                'apiType' => $r['api_type'] ?? null,
                'useSsl' => (($r['api_type'] ?? '') === 'api-ssl' || (int)$r['management_port'] === 8729),
                'apiUsername' => $r['api_username'],
                'isProduction' => (bool)$r['is_production'],
                'customPingInterval' => (int)($r['custom_ping_interval'] ?? 10),
                'snmpCommunity' => $r['snmp_community'] ?? 'public',
                'snmpPort' => (int)($r['snmp_port'] ?? 161),
                'ponType' => $r['pon_type'] ?? 'gpon',
                'totalPonPorts' => (int)($r['total_pon_ports'] ?? 8),
                'subscriberCount' => (int)($r['subscriber_count'] ?? 0),
                'lastSyncAt' => $r['last_sync_at'],
                'createdAt' => $r['created_at'],
            ];
        }, $rows);

        // Platform-wide Metrics
        $filterTid = (!empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all') ? (int)$_GET['tenant_id'] : null;
        if ($filterTid !== null) {
            $mStmt = $db->prepare("SELECT 
                COUNT(*) as total_devices,
                SUM(CASE WHEN device_type = 'router' OR vendor = 'mikrotik' THEN 1 ELSE 0 END) as total_routers,
                SUM(CASE WHEN device_type = 'olt' THEN 1 ELSE 0 END) as total_olts,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_devices,
                SUM(CASE WHEN status = 'offline' OR status = 'inactive' THEN 1 ELSE 0 END) as offline_devices
                FROM network_devices WHERE tenant_id = :tid");
            $mStmt->execute(['tid' => $filterTid]);
        } else {
            $mStmt = $db->query("SELECT 
                COUNT(*) as total_devices,
                SUM(CASE WHEN device_type = 'router' OR vendor = 'mikrotik' THEN 1 ELSE 0 END) as total_routers,
                SUM(CASE WHEN device_type = 'olt' THEN 1 ELSE 0 END) as total_olts,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_devices,
                SUM(CASE WHEN status = 'offline' OR status = 'inactive' THEN 1 ELSE 0 END) as offline_devices
                FROM network_devices");
        }
        $m = $mStmt->fetch() ?: [];

        // Server Diagnostics Telemetry
        require_once __DIR__ . '/HealthController.php';
        $diagnostics = HealthController::getDetailedDiagnostics();

        Response::json([
            'success' => true,
            'devices' => $devices,
            'metrics' => [
                'totalDevices' => (int)($m['total_devices'] ?? 0),
                'totalRouters' => (int)($m['total_routers'] ?? 0),
                'totalOlts' => (int)($m['total_olts'] ?? 0),
                'activeDevices' => (int)($m['active_devices'] ?? 0),
                'offlineDevices' => (int)($m['offline_devices'] ?? 0),
            ],
            'diagnostics' => $diagnostics,
        ]);
    }

    /**
     * GET /network/vpn-hub-meta
     * Exposes non-sensitive VPN gateway availability to ISP routers UI (zero hub IP/credentials leak).
     */
    public static function getPublicVpnMeta(): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);
        $cfg = VpnHubService::getHubConfig($db, false);

        Response::json([
            'success' => true,
            'data' => [
                'enabled' => (bool)$cfg['enabled'],
                'vpnPublicDomain' => $cfg['vpnPublicDomain'],
                'vpnSstpPort' => (int)$cfg['vpnSstpPort'],
                'vpnGatewayIp' => $cfg['vpnGatewayIp'],
            ],
        ]);
    }

    private static function fetchAuthorizedRouter(PDO $db, array $user, ?string $tenantId, string $id): ?array {
        VpnHubService::ensureSchema($db);
        $isSaasRole = in_array(strtolower(trim((string)($user['role'] ?? ''))), ['saas_admin', 'super_admin', 'saas_staff'], true);
        if (!$isSaasRole || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id, 'tid' => $tenantId]);
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id]);
        }
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    }

    /**
     * GET /network/devices/{id}/vpn-script
     */
    public static function getVpnScript(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $router = self::fetchAuthorizedRouter($db, $user, $tenantId ? (string)$tenantId : null, $id);
        if (!$router) {
            Response::error('Router not found', 404);
            return;
        }
        if (($router['connection_mode'] ?? 'direct') !== 'vpn_tunnel' || empty($router['vpn_ip'])) {
            Response::error('This router is set to Direct IP mode. Edit the router and switch to SSTP VPN mode first.', 400);
            return;
        }

        $cfg = VpnHubService::getHubConfig($db, false);
        $script = VpnHubService::generateRemoteRouterVpnScript($db, $router);
        $status = VpnHubService::getTunnelStatus($db, $router['vpn_username'] ?? null);

        Response::json([
            'success' => true,
            'data' => [
                'deviceId' => (string)$router['network_device_id'],
                'deviceName' => $router['device_name'],
                'vpnIp' => $router['vpn_ip'],
                'vpnUsername' => $router['vpn_username'],
                'apiPort' => (int)($router['management_port'] ?: 8728),
                'apiUsername' => $router['api_username'] ?? 'mugdho_api',
                'vpnPublicDomain' => $cfg['vpnPublicDomain'],
                'vpnSstpPort' => (int)$cfg['vpnSstpPort'],
                'vpnGatewayIp' => $cfg['vpnGatewayIp'],
                'hubEnabled' => (bool)$cfg['enabled'],
                'script' => $script,
                'tunnel' => $status,
            ],
        ]);
    }

    /**
     * POST /network/devices/{id}/winbox-access
     */
    public static function winboxAccess(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $body = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = strtolower(trim((string)($body['action'] ?? 'open')));

        $db = Database::getConnection();
        $router = self::fetchAuthorizedRouter($db, $user, $tenantId ? (string)$tenantId : null, $id);
        if (!$router) {
            Response::error('Router not found', 404);
            return;
        }
        if (($router['device_type'] ?? 'router') !== 'router') {
            Response::error('Winbox access is only available for MikroTik routers.', 400);
            return;
        }

        if ($action === 'close') {
            $res = VpnHubService::closeRemoteWinbox($db, $router);
            Response::json($res);
            return;
        }

        $forceSync = ($action === 'sync');
        $res = VpnHubService::openRemoteWinbox($db, $router, $forceSync);
        if (!empty($res['success'])) {
            Response::json($res);
        } else {
            Response::json($res, 400);
        }
    }

    /**
     * POST /network/devices/{id}/vpn-sync
     */
    public static function syncVpnTunnel(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $router = self::fetchAuthorizedRouter($db, $user, $tenantId ? (string)$tenantId : null, $id);
        if (!$router) {
            Response::error('Router not found', 404);
            return;
        }
        if (($router['connection_mode'] ?? 'direct') !== 'vpn_tunnel') {
            Response::error('Router is not using VPN tunnel mode.', 400);
            return;
        }

        $res = VpnHubService::provisionSecretOnHub($db, $router);
        $status = VpnHubService::getTunnelStatus($db, $router['vpn_username'] ?? null);

        if (!empty($res['provisioned'])) {
            Response::json([
                'success' => true,
                'message' => $res['message'],
                'tunnel' => $status,
            ]);
        } else {
            Response::json([
                'success' => false,
                'message' => $res['message'] ?? 'Unable to sync secret to Main MikroTik Hub',
                'tunnel' => $status,
            ], 400);
        }
    }

    /**
     * GET /network/devices/{id}/vpn-status
     */
    public static function getVpnTunnelStatus(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user, false);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $router = self::fetchAuthorizedRouter($db, $user, $tenantId ? (string)$tenantId : null, $id);
        if (!$router) {
            Response::error('Router not found', 404);
            return;
        }
        if (($router['connection_mode'] ?? 'direct') !== 'vpn_tunnel') {
            Response::json(['success' => true, 'connected' => false, 'message' => 'Direct IP mode']);
            return;
        }

        $status = VpnHubService::getTunnelStatus($db, $router['vpn_username'] ?? null);
        Response::json($status);
    }

    /**
     * POST /network/devices/{id}/olt-nat-sync
     * Re-provisions dst-nat, src-nat, and firewall forward rules on the parent ISP MikroTik router for a private-IP OLT.
     */
    public static function syncOltRouterNat(string $id): void {
        $user = AuthMiddleware::requireAuth();
        self::requireAdminOrCompanyRole($user);
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        VpnHubService::ensureSchema($db);

        if (!self::isSaasOperator($user) || $tenantId !== null) {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE (network_device_id = :id OR device_code = :code) AND tenant_id = :tid LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id, 'tid' => $tenantId]);
        } else {
            $stmt = $db->prepare("SELECT * FROM network_devices WHERE network_device_id = :id OR device_code = :code LIMIT 1");
            $stmt->execute(['id' => $id, 'code' => $id]);
        }
        $olt = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$olt || ($olt['device_type'] ?? '') !== 'olt') {
            Response::error('OLT device not found', 404);
            return;
        }
        if (($olt['connection_mode'] ?? 'direct') !== 'vpn_tunnel' || empty($olt['parent_router_id'])) {
            Response::error('This OLT is configured in Direct IP mode.', 400);
            return;
        }

        $res = VpnHubService::provisionOltRouterForward($db, $olt);
        Response::json([
            'success' => !empty($res['provisioned']),
            'message' => $res['message'] ?? 'NAT sync completed',
            'data' => $res,
        ], !empty($res['provisioned']) ? 200 : 400);
    }
}

