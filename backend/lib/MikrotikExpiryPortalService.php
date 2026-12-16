<?php
/**
 * Mugdho ISP SaaS - MikroTik Suspended Pool & Expiry Captive Portal Auto-Setup
 *
 * Automatically provisions/updates across ROS v6, v7.0-7.17, and v7.18+:
 * - IP Pool (/ip/pool)
 * - PPP Profile (/ppp/profile) with address-list=MUGDHO_EXPIRED
 *   - rate-limit=1k/1k when Expiry Page Redirect is OFF (safe internet block)
 *   - rate-limit cleared when Expiry Page Redirect is ON (fast payment page load + firewall drop)
 * - Firewall Address List (MUGDHO_PAY_ALLOW) + Filter + NAT Redirect + Web Proxy (/ip/proxy)
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/MikrotikSyncService.php';
require_once __DIR__ . '/BillingCronService.php';

class MikrotikExpiryPortalService {
    public const COMMENT_PREFIX = 'Mugdho Expiry Setup';
    public const EXPIRED_PROFILE_NAME = 'MUGDHO_EXPIRED';
    public const EXPIRED_ADDR_LIST = 'MUGDHO_EXPIRED';
    public const PAY_ALLOW_LIST = 'MUGDHO_PAY_ALLOW';

    /**
     * Parse either CIDR (e.g. 172.30.0.0/24) or range (e.g. 172.30.0.2-172.30.0.254).
     */
    public static function parsePoolSpec(string $raw): array {
        $input = trim($raw);
        if ($input === '') {
            throw new \InvalidArgumentException('Suspended IP Pool is required (e.g. 172.30.0.2-172.30.0.254 or 172.30.0.0/24).');
        }

        // CIDR format: a.b.c.d/prefix
        if (str_contains($input, '/')) {
            $parts = explode('/', $input, 2);
            $baseIp = trim($parts[0]);
            $prefix = (int)trim($parts[1]);
            if (!filter_var($baseIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) || $prefix < 16 || $prefix > 30) {
                throw new \InvalidArgumentException('Invalid CIDR IP pool. Use IPv4 CIDR between /16 and /30 (e.g. 172.30.0.0/24).');
            }
            $ipLong = ip2long($baseIp);
            $mask = (-1 << (32 - $prefix)) & 0xFFFFFFFF;
            $network = $ipLong & $mask;
            $broadcast = $network | (~$mask & 0xFFFFFFFF);
            $totalHosts = $broadcast - $network;
            if ($totalHosts < 3) {
                throw new \InvalidArgumentException('IP pool CIDR is too small for gateway + clients.');
            }
            $localAddress = long2ip($network + 1);
            $rangeStart = long2ip($network + 2);
            $rangeEnd = long2ip($broadcast - 1);
            return [
                'ranges' => "{$rangeStart}-{$rangeEnd}",
                'localAddress' => $localAddress,
                'proxySrcSpec' => long2ip($network) . "/{$prefix}",
            ];
        }

        // Range format: start-end
        if (str_contains($input, '-')) {
            $parts = explode('-', $input, 2);
            $startIp = trim($parts[0]);
            $endIp = trim($parts[1]);
            if (
                !filter_var($startIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)
                || !filter_var($endIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)
            ) {
                throw new \InvalidArgumentException('Invalid IP range. Example: 172.30.0.2-172.30.0.254');
            }
            $startLong = (float)sprintf('%u', ip2long($startIp));
            $endLong = (float)sprintf('%u', ip2long($endIp));
            if ($endLong < $startLong) {
                throw new \InvalidArgumentException('IP pool end address must be greater than or equal to start address.');
            }
            $startInt = ip2long($startIp);
            $net24 = $startInt & ~0xFF;
            $gwCandidate = $net24 | 1;
            $gwFloat = (float)sprintf('%u', $gwCandidate);
            if ($gwFloat < $startLong || $gwFloat > $endLong) {
                $localAddress = long2ip($gwCandidate);
            } elseif ($startLong > (float)sprintf('%u', $net24 + 1)) {
                $localAddress = long2ip($startInt - 1);
            } else {
                $localAddress = $startIp;
            }
            $ranges = "{$startIp}-{$endIp}";
            return [
                'ranges' => $ranges,
                'localAddress' => $localAddress,
                'proxySrcSpec' => $ranges,
            ];
        }

        // Single IP fallback
        if (filter_var($input, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            $intVal = ip2long($input);
            $net24 = $intVal & ~0xFF;
            $gw = ($intVal !== ($net24 | 1)) ? long2ip($net24 | 1) : $input;
            return [
                'ranges' => $input,
                'localAddress' => $gw,
                'proxySrcSpec' => $input . '/32',
            ];
        }

        throw new \InvalidArgumentException('Invalid IP pool format. Use range (172.30.0.2-172.30.0.254) or CIDR (172.30.0.0/24).');
    }

    /**
     * Check if an IPv4 address belongs to a MikroTik IP pool ranges string (comma-separated IPs or start-end).
     */
    private static function isIpInPoolRanges(string $ip, string $ranges): bool {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return false;
        }
        $ipFloat = (float)sprintf('%u', ip2long($ip));
        foreach (explode(',', $ranges) as $seg) {
            $seg = trim($seg);
            if ($seg === '') continue;
            if (str_contains($seg, '-')) {
                [$s, $e] = explode('-', $seg, 2);
                $s = trim($s);
                $e = trim($e);
                if (filter_var($s, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && filter_var($e, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    $sFloat = (float)sprintf('%u', ip2long($s));
                    $eFloat = (float)sprintf('%u', ip2long($e));
                    if ($ipFloat >= $sFloat && $ipFloat <= $eFloat) {
                        return true;
                    }
                }
            } elseif (filter_var($seg, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && $seg === $ip) {
                return true;
            }
        }
        return false;
    }

    /**
     * Resolve payment portal & API hostnames for MikroTik Walled Garden / Proxy redirect.
     */
    private static function resolvePortalHosts(int $tenantId): array {
        $payUrl = BillingCronService::buildPublicPaymentUrl($tenantId, 'CHECK');
        $payHost = strtolower((string)(parse_url($payUrl, PHP_URL_HOST) ?: 'pay.mugdho.net'));

        $appHost = '';
        $isTrustedProxy = in_array(trim((string)($_SERVER['REMOTE_ADDR'] ?? '')), ['127.0.0.1', '::1', '172.17.0.1'], true);
        $reqHost = ($isTrustedProxy && !empty($_SERVER['HTTP_X_FORWARDED_HOST']))
            ? trim((string)$_SERVER['HTTP_X_FORWARDED_HOST'])
            : trim((string)($_SERVER['HTTP_HOST'] ?? ''));
        if (str_contains($reqHost, ',')) {
            $reqHost = trim(explode(',', $reqHost)[0]);
        }
        $reqHost = preg_replace('/:[0-9]+$/', '', strtolower($reqHost));
        if ($reqHost !== '' && !in_array($reqHost, ['localhost', '127.0.0.1'], true) && !filter_var($reqHost, FILTER_VALIDATE_IP)) {
            $appHost = $reqHost;
        }
        if ($appHost === '') {
            $envFront = trim((string)(getenv('FRONTEND_URL') ?: ($_ENV['FRONTEND_URL'] ?? '')));
            $fbHost = strtolower((string)(parse_url($envFront, PHP_URL_HOST) ?: ''));
            if ($fbHost !== '' && !in_array($fbHost, ['localhost', '127.0.0.1'], true) && !filter_var($fbHost, FILTER_VALIDATE_IP)) {
                $appHost = $fbHost;
            }
        }
        if ($appHost === '') {
            $appHost = 'app.mugdho.net';
        }

        require_once __DIR__ . '/../controllers/PlatformSettingsController.php';
        $globalWhitelist = [];
        try {
            foreach (PlatformSettingsController::getExpiryWhitelistItems() as $wlItem) {
                if (empty($wlItem['enabled'])) continue;
                $addr = trim((string)($wlItem['address'] ?? ''));
                if ($addr !== '') {
                    $globalWhitelist[] = $addr;
                }
            }
        } catch (\Throwable $ignored) {}

        $dynamicHostIps = [];
        $hostsToResolve = array_unique(array_merge([$payHost, $appHost], $globalWhitelist));
        foreach ($hostsToResolve as $dynHost) {
            $dynHost = trim((string)$dynHost);
            if ($dynHost === '' || filter_var($dynHost, FILTER_VALIDATE_IP) || str_contains($dynHost, '/')) continue;
            $resolvedList = @gethostbynamel($dynHost) ?: [];
            foreach ($resolvedList as $rip) {
                if (filter_var($rip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && !str_starts_with($rip, '127.')) {
                    $dynamicHostIps[] = $rip;
                }
            }
        }

        $allowHosts = array_values(array_unique(array_filter(array_merge(
            [$payHost, $appHost],
            $dynamicHostIps,
            $globalWhitelist
        ))));

        return [
            'payHost' => $payHost,
            'appHost' => $appHost,
            'allowHosts' => $allowHosts,
        ];
    }

    /**
     * Execute RouterOS Binary/REST command and throw on error or !trap.
     */
    private static function execCmd(object $api, string $command, array $params = []): array {
        $res = $api->comm($command, $params);
        if (!empty($api->error_str)) {
            $errText = (string)$api->error_str;
            if (is_array($res) && (isset($res['error']) || empty($res))) {
                throw new \RuntimeException($errText);
            }
        }
        if (is_array($res)) {
            if (isset($res['error']) && (is_numeric($res['error']) || !empty($res['detail']) || !empty($res['message']))) {
                $detail = trim((string)($res['detail'] ?? $res['message'] ?? 'RouterOS command error'));
                throw new \RuntimeException($detail !== '' ? $detail : 'RouterOS command failed');
            }
            if (isset($res[0]) && is_array($res[0]) && isset($res[0]['error'])) {
                $detail = trim((string)($res[0]['detail'] ?? $res[0]['message'] ?? 'RouterOS command error'));
                throw new \RuntimeException($detail !== '' ? $detail : 'RouterOS command failed');
            }
            if (!empty($res['!trap'][0]['message'])) {
                throw new \RuntimeException((string)$res['!trap'][0]['message']);
            }
        }
        return is_array($res) ? $res : [];
    }

    private static function getFirstStaticRowId(object $api, string $tablePath): ?string {
        $rows = $api->comm("{$tablePath}/print");
        if (!is_array($rows)) {
            return null;
        }
        foreach ($rows as $row) {
            if (!is_array($row) || empty($row['.id'])) continue;
            if (($row['dynamic'] ?? 'false') === 'true') continue;
            return (string)$row['.id'];
        }
        return null;
    }

    private static function moveRuleBefore(object $api, string $tablePath, string $comment, ?string $beforeId): void {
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
                    $api->comm("{$tablePath}/move", [
                        '=.id=' . $foundId,
                        '=destination=' . $beforeId,
                    ]);
                }
            }
        } catch (\Throwable $ignored) {}
    }

    private static function addRuleBefore(object $api, string $tablePath, array $params, ?string $beforeId, string $comment): void {
        if ($beforeId !== null && $beforeId !== '') {
            try {
                self::execCmd($api, "{$tablePath}/add", array_merge($params, ['=place-before=' . $beforeId]));
                return;
            } catch (\Throwable $ignored) {}
        }
        self::execCmd($api, "{$tablePath}/add", $params);
        self::moveRuleBefore($api, $tablePath, $comment, $beforeId);
    }

    private static function removeManagedRows(object $api, string $tablePath, ?string $requiredListName = null): int {
        $removed = 0;
        $rows = $api->comm("{$tablePath}/print");
        if (!is_array($rows)) {
            return 0;
        }
        foreach ($rows as $row) {
            if (!is_array($row) || empty($row['.id'])) continue;
            if (($row['dynamic'] ?? 'false') === 'true') continue;
            if ($requiredListName !== null && (string)($row['list'] ?? '') !== $requiredListName) continue;
            $comment = (string)($row['comment'] ?? '');
            if (str_starts_with($comment, self::COMMENT_PREFIX) || str_starts_with($comment, 'mugdho-u-')) {
                try {
                    self::execCmd($api, "{$tablePath}/remove", ['=.id=' . $row['.id']]);
                    $removed++;
                } catch (\Throwable $ignored) {}
            }
        }
        return $removed;
    }

    /**
     * Provision or update Suspended Pool, PPP Profile, Rate Limit, and Expiry Portal Redirect on one router.
     */
    public static function provisionSingleRouter(
        array $router,
        int $tenantId,
        string $profileName,
        string $ipPoolInput,
        bool $expiryPageEnabled
    ): array {
        $routerId = (int)($router['network_device_id'] ?? 0);
        $routerName = (string)($router['device_name'] ?? "Router #{$routerId}");
        $profileName = trim($profileName) !== '' ? trim($profileName) : self::EXPIRED_PROFILE_NAME;

        $parsedInputPool = null;
        if (trim($ipPoolInput) !== '') {
            $parsedInputPool = self::parsePoolSpec($ipPoolInput);
        }

        $api = null;
        try {
            $api = MikrotikSyncService::connect($router, 5, true);
            if (!$api) {
                return [
                    'routerId' => $routerId,
                    'routerName' => $routerName,
                    'success' => false,
                    'rosVersion' => null,
                    'poolName' => null,
                    'profileName' => $profileName,
                    'rateLimit' => $expiryPageEnabled ? 'Lifted' : '1k/1k',
                    'expiryRedirect' => $expiryPageEnabled,
                    'message' => 'Router offline or API unreachable',
                ];
            }

            // 1. Detect RouterOS version (v6 vs v7+)
            $resRows = $api->comm('/system/resource/print');
            $rosVersion = is_array($resRows) && isset($resRows[0]['version']) ? (string)$resRows[0]['version'] : '7.0';
            $rosMajor = 7;
            if (preg_match('/^(\d+)\./', $rosVersion, $vm)) {
                $rosMajor = (int)$vm[1];
            }
            $isRos6 = ($rosMajor === 6);

            // 2. Inspect existing PPP profiles & IP pools
            $profiles = $api->comm('/ppp/profile/print');
            if (!is_array($profiles)) $profiles = [];
            $existingProfile = null;
            foreach ($profiles as $p) {
                if (is_array($p) && trim((string)($p['name'] ?? '')) === $profileName) {
                    $existingProfile = $p;
                    break;
                }
            }

            $pools = $api->comm('/ip/pool/print');
            if (!is_array($pools)) $pools = [];

            $poolName = null;
            $effectivePoolSpec = $parsedInputPool;

            if ($effectivePoolSpec !== null) {
                $desiredPoolName = strtoupper((string)preg_replace('/[^a-zA-Z0-9_-]/', '_', $profileName)) . '_POOL';
                $byName = null;
                $byRanges = null;
                foreach ($pools as $pl) {
                    if (!is_array($pl)) continue;
                    $plName = (string)($pl['name'] ?? '');
                    $plRanges = trim((string)($pl['ranges'] ?? ''));
                    if ($plName === $desiredPoolName) {
                        $byName = $pl;
                    }
                    if ($plRanges === $effectivePoolSpec['ranges']) {
                        $byRanges = $pl;
                    }
                }
                if ($byName !== null) {
                    $poolName = (string)$byName['name'];
                    if (trim((string)($byName['ranges'] ?? '')) !== $effectivePoolSpec['ranges']) {
                        self::execCmd($api, '/ip/pool/set', [
                            '=.id=' . $byName['.id'],
                            '=ranges=' . $effectivePoolSpec['ranges'],
                        ]);
                    }
                } elseif ($byRanges !== null) {
                    $poolName = (string)$byRanges['name'];
                } else {
                    self::execCmd($api, '/ip/pool/add', [
                        '=name=' . $desiredPoolName,
                        '=ranges=' . $effectivePoolSpec['ranges'],
                        '=comment=' . self::COMMENT_PREFIX,
                    ]);
                    $poolName = $desiredPoolName;
                }
            } elseif ($existingProfile !== null && !empty($existingProfile['remote-address'])) {
                $existingRemote = trim((string)$existingProfile['remote-address']);
                $poolName = $existingRemote;
                foreach ($pools as $pl) {
                    if (is_array($pl) && (string)($pl['name'] ?? '') === $existingRemote && !empty($pl['ranges'])) {
                        $firstRange = trim(explode(',', (string)$pl['ranges'])[0]);
                        $effectivePoolSpec = self::parsePoolSpec($firstRange);
                        break;
                    }
                }
                if ($effectivePoolSpec === null && filter_var($existingRemote, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    $effectivePoolSpec = self::parsePoolSpec($existingRemote);
                }
            }

            if ($effectivePoolSpec === null || $poolName === null) {
                return [
                    'routerId' => $routerId,
                    'routerName' => $routerName,
                    'success' => false,
                    'rosVersion' => $rosVersion,
                    'poolName' => null,
                    'profileName' => $profileName,
                    'rateLimit' => $expiryPageEnabled ? 'Lifted' : '1k/1k',
                    'expiryRedirect' => $expiryPageEnabled,
                    'message' => 'Provide Suspended IP Pool (e.g. 172.30.0.2-172.30.0.254) to auto-create pool & profile.',
                ];
            }

            $hosts = self::resolvePortalHosts($tenantId);
            $payHost = $hosts['payHost'];
            $onDownScript = ':do { /ip proxy access remove [find comment=("mugdho-u-" . $user)] } on-error={}; :do { /ip proxy access remove [find src-address=$"remote-address" comment~"^mugdho-u-"] } on-error={}';
            if ($isRos6) {
                $onUpScript = ':do { /ip proxy access remove [find comment=("mugdho-u-" . $user)] } on-error={}; :do { /ip proxy access remove [find src-address=$"remote-address" comment~"^mugdho-u-"] } on-error={}; :local u ("' . $payHost . '/p/' . $tenantId . '/" . $user); :local f [/ip proxy access find]; /ip proxy access add src-address=$"remote-address" action=deny redirect-to=$u comment=("mugdho-u-" . $user); :if ([:len $f] > 0) do={ :do { /ip proxy access move [find comment=("mugdho-u-" . $user)] destination=($f->0) } on-error={ :do { /ip proxy access move [find comment=("mugdho-u-" . $user)] ($f->0) } on-error={} } }';
            } else {
                $onUpScript = ':do { /ip proxy access remove [find comment=("mugdho-u-" . $user)] } on-error={}; :do { /ip proxy access remove [find src-address=$"remote-address" comment~"^mugdho-u-"] } on-error={}; :local u ("http://' . $payHost . '/p/' . $tenantId . '/" . $user); :local f [/ip proxy access find]; :do { /ip proxy access add src-address=$"remote-address" action=redirect action-data=$u comment=("mugdho-u-" . $user) } on-error={ :do { /ip proxy access add src-address=$"remote-address" action=deny redirect-to=("' . $payHost . '/p/' . $tenantId . '/" . $user) comment=("mugdho-u-" . $user) } on-error={} }; :if ([:len $f] > 0) do={ :do { /ip proxy access move [find comment=("mugdho-u-" . $user)] destination=($f->0) } on-error={ :do { /ip proxy access move [find comment=("mugdho-u-" . $user)] ($f->0) } on-error={} } }';
            }

            // 3. Create or update PPP profile (auto toggle rate-limit & on-up/on-down dynamic ID redirect)
            if ($existingProfile === null) {
                $profAddParams = [
                    '=name=' . $profileName,
                    '=local-address=' . $effectivePoolSpec['localAddress'],
                    '=remote-address=' . $poolName,
                    '=only-one=yes',
                    '=address-list=' . self::EXPIRED_ADDR_LIST,
                    '=comment=' . self::COMMENT_PREFIX,
                ];
                if (!$expiryPageEnabled) {
                    $profAddParams[] = '=rate-limit=1k/1k';
                } else {
                    $profAddParams[] = '=on-up=' . $onUpScript;
                    $profAddParams[] = '=on-down=' . $onDownScript;
                }
                self::execCmd($api, '/ppp/profile/add', $profAddParams);
            } else {
                $profSetParams = [
                    '=.id=' . $existingProfile['.id'],
                    '=remote-address=' . $poolName,
                    '=address-list=' . self::EXPIRED_ADDR_LIST,
                ];
                if (empty($existingProfile['local-address'])) {
                    $profSetParams[] = '=local-address=' . $effectivePoolSpec['localAddress'];
                }
                if (!$expiryPageEnabled) {
                    $profSetParams[] = '=rate-limit=1k/1k';
                    if (!empty($existingProfile['on-up'])) {
                        $profSetParams[] = '=on-up=';
                    }
                    if (!empty($existingProfile['on-down'])) {
                        $profSetParams[] = '=on-down=';
                    }
                } else {
                    if (!empty($existingProfile['rate-limit'])) {
                        $profSetParams[] = '=rate-limit=';
                    }
                    $profSetParams[] = '=on-up=' . $onUpScript;
                    $profSetParams[] = '=on-down=' . $onDownScript;
                }
                self::execCmd($api, '/ppp/profile/set', $profSetParams);
            }

            // 4. Clean previous Mugdho Expiry Setup firewall/proxy rules (idempotent re-apply / disable)
            self::removeManagedRows($api, '/ip/firewall/filter');
            self::removeManagedRows($api, '/ip/firewall/nat');
            self::removeManagedRows($api, '/ip/proxy/access');
            self::removeManagedRows($api, '/ip/firewall/address-list', self::PAY_ALLOW_LIST);

            // 5. If Expiry Page Open is enabled, configure Walled Garden + Firewall + Web Proxy Redirect
            $proxyPort = 8080;
            if ($expiryPageEnabled) {
                // 5a. Address list MUGDHO_PAY_ALLOW
                $existingListRows = $api->comm('/ip/firewall/address-list/print');
                $existingAllowSet = [];
                if (is_array($existingListRows)) {
                    foreach ($existingListRows as $al) {
                        if (!is_array($al) || ($al['dynamic'] ?? 'false') === 'true') continue;
                        if ((string)($al['list'] ?? '') === self::PAY_ALLOW_LIST && !empty($al['address'])) {
                            $existingAllowSet[strtolower((string)$al['address'])] = true;
                        }
                    }
                }
                foreach ($hosts['allowHosts'] as $host) {
                    if (isset($existingAllowSet[strtolower($host)])) continue;
                    try {
                        self::execCmd($api, '/ip/firewall/address-list/add', [
                            '=list=' . self::PAY_ALLOW_LIST,
                            '=address=' . $host,
                            '=comment=' . self::COMMENT_PREFIX . ' - Allow Host',
                        ]);
                    } catch (\Throwable $hostErr) {
                        // Fallback for very old RouterOS (<6.36) that rejects domain names in address-list
                        $resolved = @gethostbyname($host);
                        if ($resolved && $resolved !== $host && filter_var($resolved, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                            self::execCmd($api, '/ip/firewall/address-list/add', [
                                '=list=' . self::PAY_ALLOW_LIST,
                                '=address=' . $resolved,
                                '=comment=' . self::COMMENT_PREFIX . ' - Allow Host',
                            ]);
                        }
                    }
                }

                // 5b. Enable Web Proxy cleanly with cache disabled (0 RAM/disk waste for 5k-7k user routers)
                $proxyRows = $api->comm('/ip/proxy/print');
                $curProxy = (is_array($proxyRows) && isset($proxyRows[0]) && is_array($proxyRows[0])) ? $proxyRows[0] : [];
                $alreadyEnabled = (($curProxy['enabled'] ?? 'false') === 'true');
                $curPort = (int)($curProxy['port'] ?? 0);
                $proxyPort = ($alreadyEnabled && $curPort > 0) ? $curPort : ($curPort > 0 ? $curPort : 8080);
                $cacheSize = strtolower(trim((string)($curProxy['max-cache-size'] ?? '')));
                $cacheDisk = strtolower(trim((string)($curProxy['cache-on-disk'] ?? '')));
                if (!$alreadyEnabled || $cacheSize !== 'none' || !in_array($cacheDisk, ['false', 'no', '0'], true)) {
                    self::execCmd($api, '/ip/proxy/set', [
                        '=enabled=yes',
                        '=port=' . $proxyPort,
                        '=max-cache-size=none',
                        '=cache-on-disk=no',
                    ]);
                }

                // 5c. Web Proxy access rules (ROS v6 vs ROS v7/v7.18+ compatible)
                $firstProxyId = self::getFirstStaticRowId($api, '/ip/proxy/access');
                self::addRuleBefore(
                    $api,
                    '/ip/proxy/access',
                    [
                        '=src-address=!' . $effectivePoolSpec['proxySrcSpec'],
                        '=action=deny',
                        '=comment=' . self::COMMENT_PREFIX . ' - Block Non-Expired',
                    ],
                    $firstProxyId,
                    self::COMMENT_PREFIX . ' - Block Non-Expired'
                );

                $redirectComment = self::COMMENT_PREFIX . ' - Redirect Expired';
                $redirectUrlV7 = 'http://' . $hosts['payHost'] . '/expired/' . $tenantId;
                $redirectUrlV6 = $hosts['payHost'] . '/expired/' . $tenantId;
                if ($isRos6) {
                    self::addRuleBefore(
                        $api,
                        '/ip/proxy/access',
                        [
                            '=src-address=' . $effectivePoolSpec['proxySrcSpec'],
                            '=action=deny',
                            '=redirect-to=' . $redirectUrlV6,
                            '=comment=' . $redirectComment,
                        ],
                        $firstProxyId,
                        $redirectComment
                    );
                } else {
                    try {
                        self::addRuleBefore(
                            $api,
                            '/ip/proxy/access',
                            [
                                '=src-address=' . $effectivePoolSpec['proxySrcSpec'],
                                '=action=redirect',
                                '=action-data=' . $redirectUrlV7,
                                '=comment=' . $redirectComment,
                            ],
                            $firstProxyId,
                            $redirectComment
                        );
                    } catch (\Throwable $v7FallbackErr) {
                        self::addRuleBefore(
                            $api,
                            '/ip/proxy/access',
                            [
                                '=src-address=' . $effectivePoolSpec['proxySrcSpec'],
                                '=action=deny',
                                '=redirect-to=' . $redirectUrlV6,
                                '=comment=' . $redirectComment,
                            ],
                            $firstProxyId,
                            $redirectComment
                        );
                    }
                }

                // 5d. Minimal NAT dstnat + srcnat masquerade rules (ensures suspended pools without custom WAN NAT can still reach allowed payment portals)
                $firstNatId = self::getFirstStaticRowId($api, '/ip/firewall/nat');
                $natComment = self::COMMENT_PREFIX . ' - HTTP Redirect';
                self::addRuleBefore(
                    $api,
                    '/ip/firewall/nat',
                    [
                        '=chain=dstnat',
                        '=protocol=tcp',
                        '=dst-port=80',
                        '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                        '=dst-address-list=!' . self::PAY_ALLOW_LIST,
                        '=action=redirect',
                        '=to-ports=' . $proxyPort,
                        '=comment=' . $natComment,
                    ],
                    $firstNatId,
                    $natComment
                );

                // Ensure expired pool traffic to allowed payment hosts/gateways is masqueraded on WAN even if ISP only NATs normal subnets
                $paySrcNatComment = self::COMMENT_PREFIX . ' - NAT Allow Payment';
                self::addRuleBefore(
                    $api,
                    '/ip/firewall/nat',
                    [
                        '=chain=srcnat',
                        '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                        '=dst-address-list=' . self::PAY_ALLOW_LIST,
                        '=action=masquerade',
                        '=comment=' . $paySrcNatComment,
                    ],
                    $firstNatId,
                    $paySrcNatComment
                );

                // Redirect expired UDP DNS to local MikroTik cache when allow-remote-requests=yes
                $routerDnsEnabled = false;
                try {
                    $dnsRows = $api->comm('/ip/dns/print');
                    if (is_array($dnsRows) && isset($dnsRows[0]['allow-remote-requests'])) {
                        $routerDnsEnabled = in_array(strtolower((string)$dnsRows[0]['allow-remote-requests']), ['true', 'yes', '1'], true);
                    }
                } catch (\Throwable $ignored) {}
                if ($routerDnsEnabled) {
                    $dnsNatComment = self::COMMENT_PREFIX . ' - DNS Cache';
                    self::addRuleBefore(
                        $api,
                        '/ip/firewall/nat',
                        [
                            '=chain=dstnat',
                            '=protocol=udp',
                            '=dst-port=53',
                            '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                            '=action=redirect',
                            '=to-ports=53',
                            '=comment=' . $dnsNatComment,
                        ],
                        $firstNatId,
                        $dnsNatComment
                    );
                } else {
                    // When router DNS cache is disabled, expired users query external DNS via forward UDP 53; masquerade it too
                    $dnsSrcNatComment = self::COMMENT_PREFIX . ' - NAT Allow DNS';
                    self::addRuleBefore(
                        $api,
                        '/ip/firewall/nat',
                        [
                            '=chain=srcnat',
                            '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                            '=protocol=udp',
                            '=dst-port=53',
                            '=action=masquerade',
                            '=comment=' . $dnsSrcNatComment,
                        ],
                        $firstNatId,
                        $dnsSrcNatComment
                    );
                }

                // 5e. Lean Filter rules (3-4 forward rules total; skips input rules if no input drop exists;
                // places forward rules AFTER established/fasttrack rule when present so 5k-7k active users pay 0% extra CPU)
                $existingFilters = $api->comm('/ip/firewall/filter/print');
                if (!is_array($existingFilters)) $existingFilters = [];
                $firstFilterId = null;
                $firstInputDropId = null;
                $forwardInsertBeforeId = null;
                $hasForwardEstablished = false;
                $afterEstablished = false;

                foreach ($existingFilters as $fRow) {
                    if (!is_array($fRow) || empty($fRow['.id'])) continue;
                    if (($fRow['dynamic'] ?? 'false') === 'true') continue;
                    $fid = (string)$fRow['.id'];
                    if ($firstFilterId === null) {
                        $firstFilterId = $fid;
                    }
                    if (($fRow['disabled'] ?? 'false') === 'true') continue;
                    $fChain = strtolower(trim((string)($fRow['chain'] ?? '')));
                    $fAction = strtolower(trim((string)($fRow['action'] ?? '')));
                    $fConnState = strtolower(trim((string)($fRow['connection-state'] ?? '')));

                    if ($fChain === 'input' && $firstInputDropId === null && in_array($fAction, ['drop', 'reject'], true)) {
                        $firstInputDropId = $fid;
                    }
                    if ($fChain === 'forward') {
                        $isFastPathRule = str_contains($fConnState, 'established')
                            && in_array($fAction, ['accept', 'fasttrack-connection'], true)
                            && empty($fRow['src-address'])
                            && empty($fRow['src-address-list']);
                        if ($isFastPathRule) {
                            $hasForwardEstablished = true;
                            $afterEstablished = true;
                            $forwardInsertBeforeId = null; // keep advancing past consecutive established rules
                        } elseif ($afterEstablished && $forwardInsertBeforeId === null) {
                            $forwardInsertBeforeId = $fid;
                        }
                    }
                }
                if (!$hasForwardEstablished) {
                    $forwardInsertBeforeId = $firstFilterId;
                }

                // Only add input accept rules if router actually has an input drop/reject rule
                if ($firstInputDropId !== null) {
                    $inputRules = [
                        [
                            '=chain=input',
                            '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                            '=protocol=tcp',
                            '=dst-port=53,' . $proxyPort,
                            '=action=accept',
                            '=comment=' . self::COMMENT_PREFIX . ' - Proxy & DNS Input',
                        ],
                    ];
                    if ($routerDnsEnabled) {
                        $inputRules[] = [
                            '=chain=input',
                            '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                            '=protocol=udp',
                            '=dst-port=53',
                            '=action=accept',
                            '=comment=' . self::COMMENT_PREFIX . ' - Router DNS Input',
                        ];
                    }
                    foreach ($inputRules as $ruleParams) {
                        $c = '';
                        foreach ($ruleParams as $rp) {
                            if (str_starts_with($rp, '=comment=')) {
                                $c = substr($rp, 9);
                                break;
                            }
                        }
                        self::addRuleBefore($api, '/ip/firewall/filter', $ruleParams, $firstInputDropId, $c);
                    }
                }

                // Lean forward rules (only 3 rules when router DNS is active; 4 otherwise)
                $forwardRules = [];
                if (!$routerDnsEnabled) {
                    $forwardRules[] = [
                        '=chain=forward',
                        '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                        '=protocol=udp',
                        '=dst-port=53',
                        '=action=accept',
                        '=comment=' . self::COMMENT_PREFIX . ' - Allow DNS',
                    ];
                }
                $forwardRules[] = [
                    '=chain=forward',
                    '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                    '=protocol=tcp',
                    '=dst-address-list=' . self::PAY_ALLOW_LIST,
                    '=action=accept',
                    '=comment=' . self::COMMENT_PREFIX . ' - Allow Payment',
                ];
                $forwardRules[] = [
                    '=chain=forward',
                    '=connection-state=new',
                    '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                    '=protocol=tcp',
                    '=action=reject',
                    '=reject-with=tcp-reset',
                    '=comment=' . self::COMMENT_PREFIX . ' - Fast Reject TCP',
                ];
                $forwardRules[] = [
                    '=chain=forward',
                    '=src-address-list=' . self::EXPIRED_ADDR_LIST,
                    '=action=drop',
                    '=comment=' . self::COMMENT_PREFIX . ' - Drop Other',
                ];
                foreach ($forwardRules as $ruleParams) {
                    $c = '';
                    foreach ($ruleParams as $rp) {
                        if (str_starts_with($rp, '=comment=')) {
                            $c = substr($rp, 9);
                            break;
                        }
                    }
                    self::addRuleBefore($api, '/ip/firewall/filter', $ruleParams, $forwardInsertBeforeId, $c);
                }
            }

            // 6. Reconnect currently active sessions on this suspended pool/profile so new rate-limit/address-list/on-up applies immediately
            $refreshedSessions = 0;
            try {
                $suspNames = [];
                try {
                    $suspSecrets = $api->comm('/ppp/secret/print', ['?profile' => $profileName]);
                    if (is_array($suspSecrets)) {
                        foreach ($suspSecrets as $sec) {
                            if (is_array($sec) && !empty($sec['name'])) {
                                $suspNames[strtolower(trim((string)$sec['name']))] = true;
                            }
                        }
                    }
                } catch (\Throwable $ignored) {}

                $activeSessions = $api->comm('/ppp/active/print');
                if (is_array($activeSessions)) {
                    $poolRangesStr = (string)($effectivePoolSpec['ranges'] ?? '');
                    foreach ($activeSessions as $act) {
                        if (!is_array($act) || empty($act['.id'])) continue;
                        $actName = strtolower(trim((string)($act['name'] ?? '')));
                        $actAddr = trim((string)($act['address'] ?? ''));
                        $inPool = ($poolRangesStr !== '' && $actAddr !== '' && self::isIpInPoolRanges($actAddr, $poolRangesStr));
                        $inSecretList = ($actName !== '' && isset($suspNames[$actName]));
                        if ($inPool || $inSecretList) {
                            $api->comm('/ppp/active/remove', ['=.id=' . $act['.id']]);
                            $refreshedSessions++;
                        }
                    }
                }
            } catch (\Throwable $ignored) {}

            $modeLabel = $expiryPageEnabled
                ? "Pool {$poolName}, rate-limit lifted, Expiry Page redirect -> {$hosts['payHost']} (proxy:{$proxyPort})"
                : "Pool {$poolName}, rate-limit 1k/1k active, Expiry Page redirect disabled";
            if ($refreshedSessions > 0) {
                $modeLabel .= " ({$refreshedSessions} active suspended session refreshed)";
            }

            return [
                'routerId' => $routerId,
                'routerName' => $routerName,
                'success' => true,
                'rosVersion' => $rosVersion,
                'poolName' => $poolName,
                'poolRange' => $effectivePoolSpec['ranges'],
                'profileName' => $profileName,
                'rateLimit' => $expiryPageEnabled ? 'Lifted' : '1k/1k',
                'expiryRedirect' => $expiryPageEnabled,
                'message' => $modeLabel,
            ];
        } catch (\Throwable $e) {
            return [
                'routerId' => $routerId,
                'routerName' => $routerName,
                'success' => false,
                'rosVersion' => $rosVersion ?? null,
                'poolName' => $poolName ?? null,
                'profileName' => $profileName,
                'rateLimit' => $expiryPageEnabled ? 'Lifted' : '1k/1k',
                'expiryRedirect' => $expiryPageEnabled,
                'message' => $e->getMessage(),
            ];
        } finally {
            if ($api) {
                try {
                    $api->disconnect();
                } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Clean managed Mugdho Expiry Setup firewall/proxy rules from a router switched to Disable Secret mode.
     */
    public static function cleanupSingleRouter(array $router): array {
        $routerId = (int)($router['network_device_id'] ?? 0);
        $routerName = (string)($router['device_name'] ?? "Router #{$routerId}");
        $api = null;
        try {
            $api = MikrotikSyncService::connect($router, 5, true);
            if (!$api) {
                return [
                    'routerId' => $routerId,
                    'routerName' => $routerName,
                    'success' => false,
                    'rosVersion' => null,
                    'poolName' => null,
                    'profileName' => 'Disable Secret',
                    'rateLimit' => 'Secret Disabled',
                    'expiryRedirect' => false,
                    'message' => 'Router offline or API unreachable',
                ];
            }

            $resRows = $api->comm('/system/resource/print');
            $rosVersion = is_array($resRows) && isset($resRows[0]['version']) ? (string)$resRows[0]['version'] : '7.0';

            self::removeManagedRows($api, '/ip/firewall/filter');
            self::removeManagedRows($api, '/ip/firewall/nat');
            self::removeManagedRows($api, '/ip/proxy/access');
            self::removeManagedRows($api, '/ip/firewall/address-list', self::PAY_ALLOW_LIST);

            return [
                'routerId' => $routerId,
                'routerName' => $routerName,
                'success' => true,
                'rosVersion' => $rosVersion,
                'poolName' => null,
                'profileName' => 'Disable Secret',
                'rateLimit' => 'Secret Disabled',
                'expiryRedirect' => false,
                'message' => 'Disable Secret mode active (expiry portal redirect rules cleaned)',
            ];
        } catch (\Throwable $e) {
            return [
                'routerId' => $routerId,
                'routerName' => $routerName,
                'success' => false,
                'rosVersion' => $rosVersion ?? null,
                'poolName' => null,
                'profileName' => 'Disable Secret',
                'rateLimit' => 'Secret Disabled',
                'expiryRedirect' => false,
                'message' => $e->getMessage(),
            ];
        } finally {
            if ($api) {
                try {
                    $api->disconnect();
                } catch (\Throwable $ignored) {}
            }
        }
    }

    /**
     * Provision all (or one target) MikroTik routers for a tenant.
     * When $targetRouterId is null, respects each router's resolved policy override when present.
     */
    public static function provisionTenantRouters(
        int $tenantId,
        string $profileName,
        string $ipPoolInput,
        bool $expiryPageEnabled,
        ?int $targetRouterId = null,
        bool $useRouterPolicies = false
    ): array {
        $db = Database::getConnection();
        $sql = "SELECT network_device_id, tenant_id, device_name, device_type, vendor, status,
                       connection_mode, management_ip, vpn_ip, management_port, api_type, web_port,
                       api_username, api_password
                FROM network_devices
                WHERE tenant_id = :tid
                  AND (device_type = 'router' OR LOWER(COALESCE(vendor, '')) = 'mikrotik')
                  AND status != 'inactive'
                  AND COALESCE(management_ip, '') != ''
                  AND COALESCE(api_username, '') != ''";
        $params = ['tid' => $tenantId];
        if ($targetRouterId !== null && $targetRouterId > 0) {
            $sql .= " AND network_device_id = :rid";
            $params['rid'] = $targetRouterId;
        }
        $sql .= " ORDER BY network_device_id ASC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $routers = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        if (empty($routers)) {
            return [
                'success' => false,
                'totalRouters' => 0,
                'succeeded' => 0,
                'failed' => 0,
                'results' => [],
                'message' => 'No active MikroTik router with API credentials found.',
            ];
        }

        // Validate input pool format upfront if provided
        if (trim($ipPoolInput) !== '') {
            self::parsePoolSpec($ipPoolInput);
        }

        $results = [];
        $succeeded = 0;
        $failed = 0;
        foreach ($routers as $r) {
            $rid = (int)$r['network_device_id'];
            if ($useRouterPolicies) {
                $rp = BillingCronService::resolveEffectivePolicy($tenantId, $rid);
                if (($rp['cutoffAction'] ?? 'disable_secret') === 'disable_secret') {
                    $res = self::cleanupSingleRouter($r);
                } else {
                    $rPool = trim((string)($rp['suspendedIpPool'] ?? '')) ?: $ipPoolInput;
                    $rProf = trim((string)($rp['suspendedProfileName'] ?? '')) ?: $profileName;
                    $rExpPage = !empty($rp['expiryPageEnabled']);
                    $res = self::provisionSingleRouter($r, $tenantId, $rProf, $rPool, $rExpPage);
                }
            } else {
                $res = self::provisionSingleRouter($r, $tenantId, $profileName, $ipPoolInput, $expiryPageEnabled);
            }
            $results[] = $res;
            if (!empty($res['success'])) {
                $succeeded++;
            } else {
                $failed++;
            }
        }

        return [
            'success' => $failed === 0 && $succeeded > 0,
            'totalRouters' => count($routers),
            'succeeded' => $succeeded,
            'failed' => $failed,
            'results' => $results,
            'message' => "Provisioned {$succeeded}/" . count($routers) . " router(s)" . ($failed > 0 ? " ({$failed} failed)" : '.'),
        ];
    }
}
