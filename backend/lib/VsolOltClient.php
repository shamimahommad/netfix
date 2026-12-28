<?php
/**
 * Mugdho ISP SaaS - VSOL OLT API Client
 * Compatible with VSOL V1600D / V1600G / V1601E EPON & GPON Web Management Engine
 * Handles session login cookies and scrapes live telemetry, PON ports, and ONUs.
 */

class VsolOltClient {
    private string $host;
    private int $port;
    private string $username;
    private string $password;
    private string $protocol;
    private int $timeout;
    private ?string $cookieFile = null;
    private bool $isLoggedIn = false;
    private bool $lastTimedOut = false;

    public function __construct(string $host, int $port = 80, string $username = 'admin', string $password = '', string $protocol = 'https', int $timeout = 20) {
        $this->host = trim($host);
        $this->port = $port > 0 ? $port : 80;
        $this->username = $username;
        $this->password = $password;
        $this->protocol = strtolower(trim($protocol ?: 'https'));
        $this->timeout = $timeout;

        $sessKey = hash('sha256', "{$this->host}:{$this->port}:{$this->username}:{$this->protocol}");
        $this->cookieFile = sys_get_temp_dir() . '/vsol_sess_' . substr($sessKey, 0, 24) . '.txt';
        if (is_file($this->cookieFile) && filesize($this->cookieFile) > 10 && (@filemtime($this->cookieFile) ?: 0) >= (time() - 900)) {
            $this->isLoggedIn = true;
        }
    }

    public function __destruct() {
        // Session cookie is intentionally persisted across short-lived requests (15 min TTL)
    }

    public function getPort(): int {
        return $this->port;
    }

    public function getProtocol(): string {
        return $this->protocol;
    }

    private function getBaseUrl(?string $proto = null): string {
        $p = $proto ?: $this->protocol;
        return "{$p}://{$this->host}:{$this->port}/action";
    }

    private function isLoginPageHtml(string $html): bool {
        $markers = [
            'mainLoginFailed',
            'Sorry, you do not have access',
            'login_first.html',
            "location.href='login.html'",
            'location.href="login.html"',
            'action="main.html"',
            "action='main.html'",
            'login_check()',
            'ChkStringLg("user"',
        ];
        foreach ($markers as $marker) {
            if (stripos($html, $marker) !== false) {
                return true;
            }
        }
        return (bool)preg_match('/<input[^>]+type\s*=\s*["\']?password["\']?/i', $html);
    }

    private function isAuthenticatedHtml(string $html): bool {
        if (trim($html) === '' || $this->isLoginPageHtml($html)) {
            return false;
        }
        $shellMarkers = ['menu.css', 'menu.html', 'frameset', '<frame', 'mainFrame', 'topFrame', 'systeminfo.html'];
        foreach ($shellMarkers as $marker) {
            if (stripos($html, $marker) !== false) {
                return true;
            }
        }
        return false;
    }

    /**
     * Authenticate with OLT web management interface
     */
    public function login(): bool {
        if ($this->isLoggedIn) {
            return true;
        }

        // Try protocols: specified protocol first, then fallback to other
        $protocols = [$this->protocol];
        if (!in_array('https', $protocols)) $protocols[] = 'https';
        if (!in_array('http', $protocols)) $protocols[] = 'http';

        foreach ($protocols as $proto) {
            $url = $this->getBaseUrl($proto) . '/main.html';
            $ch = curl_init($url);
            curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
            curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, $this->timeout);
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
            curl_setopt($ch, CURLOPT_COOKIEJAR, $this->cookieFile);
            curl_setopt($ch, CURLOPT_COOKIEFILE, $this->cookieFile);
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query([
                'user' => $this->username,
                'pass' => $this->password,
                'who'  => '100',
            ]));

            $res = curl_exec($ch);
            $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            if (PHP_VERSION_ID < 80000) { curl_close($ch); }
            unset($ch);

            // A successful login returns 200 with authenticated frameset/menu shell (never login/reject HTML)
            if ($code === 200 && $res && $this->isAuthenticatedHtml($res)) {
                $this->protocol = $proto;
                $this->isLoggedIn = true;
                return true;
            }
        }

        // Auto-fallback between standard web ports (80 <-> 443) if primary port failed to authenticate
        if (in_array($this->port, [80, 443], true)) {
            $altPort = ($this->port === 80) ? 443 : 80;
            $altProtos = ($altPort === 443) ? ['https', 'http'] : ['http', 'https'];
            foreach ($altProtos as $altProto) {
                $url = "{$altProto}://{$this->host}:{$altPort}/action/main.html";
                $ch = curl_init($url);
                curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
                curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
                curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                curl_setopt($ch, CURLOPT_TIMEOUT, $this->timeout);
                curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
                curl_setopt($ch, CURLOPT_COOKIEJAR, $this->cookieFile);
                curl_setopt($ch, CURLOPT_COOKIEFILE, $this->cookieFile);
                curl_setopt($ch, CURLOPT_POST, true);
                curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query([
                    'user' => $this->username,
                    'pass' => $this->password,
                    'who'  => '100',
                ]));

                $res = curl_exec($ch);
                $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
                if (PHP_VERSION_ID < 80000) { curl_close($ch); }
                unset($ch);

                if ($code === 200 && $res && $this->isAuthenticatedHtml($res)) {
                    $this->port = $altPort;
                    $this->protocol = $altProto;
                    $this->isLoggedIn = true;
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Perform an authenticated GET or POST request (auto-refreshes expired cached cookies once).
     */
    private function request(string $endpoint, array $postData = [], bool $isPost = false, ?int $customTimeout = null, bool $allowRelogin = true): ?string {
        if (!$this->isLoggedIn && !$this->login()) {
            return null;
        }

        $url = $this->getBaseUrl() . '/' . ltrim($endpoint, '/');
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        $timeout = $customTimeout !== null ? $customTimeout : $this->timeout;
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
        curl_setopt($ch, CURLOPT_COOKIEJAR, $this->cookieFile);
        curl_setopt($ch, CURLOPT_COOKIEFILE, $this->cookieFile);

        if ($isPost) {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($postData));
        }

        $res = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $this->lastTimedOut = (curl_errno($ch) === CURLE_OPERATION_TIMEDOUT);
        if (PHP_VERSION_ID < 80000) { curl_close($ch); }
        unset($ch);

        if ($res && $this->isLoginPageHtml($res)) {
            $this->isLoggedIn = false;
            if ($this->cookieFile && is_file($this->cookieFile)) {
                @unlink($this->cookieFile);
            }
            if ($allowRelogin && $this->login()) {
                return $this->request($endpoint, $postData, $isPost, $customTimeout, false);
            }
            return null;
        }

        return ($code >= 200 && $code < 400 && $res) ? $res : null;
    }

    /**
     * Execute multiple OLT HTTP requests concurrently using curl_multi.
     *
     * @param array<int|string, array{endpoint:string, post?:array, isPost?:bool, timeout?:int}> $items
     * @return array<int|string, ?string>
     */
    private function requestMulti(array $items): array {
        if (empty($items)) return [];
        if (!$this->isLoggedIn && !$this->login()) {
            return [];
        }

        $mh = curl_multi_init();
        $handles = [];
        foreach ($items as $key => $item) {
            $url = $this->getBaseUrl() . '/' . ltrim($item['endpoint'], '/');
            $ch = curl_init($url);
            curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
            curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, (int)($item['timeout'] ?? $this->timeout));
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
            curl_setopt($ch, CURLOPT_COOKIEJAR, $this->cookieFile);
            curl_setopt($ch, CURLOPT_COOKIEFILE, $this->cookieFile);
            if (!empty($item['isPost'])) {
                curl_setopt($ch, CURLOPT_POST, true);
                curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($item['post'] ?? []));
            }
            curl_multi_add_handle($mh, $ch);
            $handles[$key] = $ch;
        }

        $active = null;
        do {
            $mrc = curl_multi_exec($mh, $active);
            if ($active) {
                curl_multi_select($mh, 0.05);
            }
        } while ($active && $mrc === CURLM_OK);

        $results = [];
        $needsRelogin = false;
        foreach ($handles as $key => $ch) {
            $body = curl_multi_getcontent($ch);
            $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            if ($body && $this->isLoginPageHtml($body)) {
                $needsRelogin = true;
                $results[$key] = null;
            } elseif ($code >= 200 && $code < 400 && $body) {
                $results[$key] = $body;
            } else {
                $results[$key] = null;
            }
            curl_multi_remove_handle($mh, $ch);
            if (PHP_VERSION_ID < 80000) { curl_close($ch); }
        }
        curl_multi_close($mh);

        // If cached cookie expired mid-batch, re-authenticate once and retry sequentially/parallel
        if ($needsRelogin) {
            $this->isLoggedIn = false;
            if ($this->cookieFile && is_file($this->cookieFile)) {
                @unlink($this->cookieFile);
            }
            if ($this->login()) {
                foreach ($items as $key => $item) {
                    if ($results[$key] === null) {
                        $results[$key] = $this->request(
                            $item['endpoint'],
                            $item['post'] ?? [],
                            !empty($item['isPost']),
                            $item['timeout'] ?? null,
                            false
                        );
                    }
                }
            }
        }

        return $results;
    }

    /**
     * Retrieve system and hardware telemetry
     */
    public function getSystemInfo(int $totalConfiguredPorts = 8): ?array {
        $html = $this->request('systeminfo.html');
        if (!$html) return null;

        $cleanText = strip_tags(str_replace(['</td>', '</tr>', '<th>'], ["\t", "\n", "\t"], $html));

        $info = [
            'vendor' => 'VSOL',
            'model' => 'EPON/GPON OLT',
            'serial' => '',
            'mac' => '',
            'hardware' => '',
            'firmware' => '',
            'cpuTemp' => '',
            'uptime' => '',
            'cpuUsage' => '',
            'cpuUsagePercent' => 0,
            'memoryUsage' => '',
            'memoryUsagePercent' => 0,
            'totalPonPorts' => $totalConfiguredPorts,
            'totalGePorts' => 8,
        ];

        if (preg_match('/Serial\s+Number\s+([A-Za-z0-9_\-]+)/i', $cleanText, $m)) $info['serial'] = trim($m[1]);
        if (preg_match('/Device\s+Model\s+([A-Za-z0-9_\-]+)/i', $cleanText, $m)) $info['model'] = trim($m[1]);
        if (preg_match('/Firmware\s+Version\s+([A-Za-z0-9_\.\-]+)/i', $cleanText, $m)) $info['firmware'] = trim($m[1]);
        if (preg_match('/Hardware\s+Version\s+([A-Za-z0-9_\.\-]+)/i', $cleanText, $m)) $info['hardware'] = trim($m[1]);
        if (preg_match('/MAC\s+Address\s+([0-9A-Fa-f:]{17})/i', $cleanText, $m)) $info['mac'] = trim($m[1]);
        if (preg_match('/Running\s+Time\s+([^\t\n]+)/i', $cleanText, $m)) $info['uptime'] = trim($m[1]);

        if (preg_match('/CPU\s+Usage\s+(\d+)(?:&#37;|%)/i', $cleanText, $m)) {
            $info['cpuUsage'] = $m[1] . '%';
            $info['cpuUsagePercent'] = (int)$m[1];
        }

        if (preg_match('/Memory\s+Usage\s+(\d+)(?:&#37;|%)/i', $cleanText, $m)) {
            $info['memoryUsage'] = $m[1] . '%';
            $info['memoryUsagePercent'] = (int)$m[1];
        }

        // Try getting board temperature if available
        if (preg_match('/(?:Temperature|CPU\s+Temp)\s+([\d\.]+)/i', $cleanText, $m)) {
            $info['cpuTemp'] = trim($m[1]) . '°C';
        }

        // Reject empty/placeholder scrapes from unauthenticated or error pages
        if ($info['serial'] === '' && $info['firmware'] === '' && $info['hardware'] === '' && $info['mac'] === '' && $info['uptime'] === '' && $info['model'] === 'EPON/GPON OLT') {
            return null;
        }

        return $info;
    }

    /**
     * Retrieve PON port statistics and optical transceiver data (laser output power, temperature, voltage, bias current, SFP vendor)
     */
    public function getPonPorts(int $totalConfiguredPorts = 8, string $ponType = 'epon'): array {
        $html = $this->request('poninfo.html');
        if (!$html) return [];

        $opticalData = [];
        $trafficData = [];
        $detectedMaxPort = 0;

        // 1. Primary robust parser by table context:
        // Table 1: Optical Transceiver (Temperature, Voltage, Bias Current, Transmit Power, Vendor Name, S/N)
        // Table 2: Traffic Statistics (Link Status, Rx Bytes, Tx Bytes)
        if (preg_match_all('/<table[^>]*>(.*?)<\/table>/is', $html, $tableMatches)) {
            foreach ($tableMatches[1] as $tableHtml) {
                $isOpticalTable = (stripos($tableHtml, 'Temperature') !== false || stripos($tableHtml, 'Transmit Power') !== false || stripos($tableHtml, 'Vendor Name') !== false);
                $isTrafficTable = (stripos($tableHtml, 'Link Status') !== false || stripos($tableHtml, 'Rx Bytes') !== false);

                if (preg_match_all('/<tr[^>]*>(.*?)<\/tr>/is', $tableHtml, $rowMatches)) {
                    foreach ($rowMatches[1] as $rHtml) {
                        if (preg_match_all('/<(?:td|th)[^>]*>(.*?)<\/(?:td|th)>/is', $rHtml, $cellMatches)) {
                            $cells = array_map(function($c) {
                                return trim(strip_tags($c));
                            }, $cellMatches[1]);

                            if (empty($cells[0])) continue;

                            // Match PON identifier in first cell: "PON1", "PON 1", "EPON0/1", "EPON 0/1", etc.
                            if (preg_match('/^(?:E?PON|GPON)?\s*0?\/?:?\s*(\d+)$/i', $cells[0], $pm)) {
                                $pNum = (int)$pm[1];
                                if ($pNum > $detectedMaxPort) {
                                    $detectedMaxPort = $pNum;
                                }
                                $pKey = "PON{$pNum}";

                                if ($isOpticalTable && count($cells) >= 5) {
                                    // Optical Transceiver Table:
                                    // [0] Port ID (PON1)
                                    // [1] Temperature (32.92)
                                    // [2] Voltage (3.27)
                                    // [3] Bias Current (8.48)
                                    // [4] Transmit Power (8.03 or +8.03 or N/A)
                                    // [5] Vendor Name (ZIBBIX)
                                    // [6] Vendor Revision
                                    // [7] Vendor Serial Number
                                    $opt = [
                                        'temperature' => null,
                                        'voltage' => null,
                                        'biasCurrent' => null,
                                        'txPower' => null,
                                        'sfpVendor' => null,
                                        'sfpRevision' => null,
                                        'sfpSerial' => null,
                                    ];

                                    if (isset($cells[1]) && $cells[1] !== 'N/A' && $cells[1] !== '--' && is_numeric($cells[1])) {
                                        $opt['temperature'] = (float)$cells[1];
                                    }
                                    if (isset($cells[2]) && $cells[2] !== 'N/A' && $cells[2] !== '--' && is_numeric($cells[2])) {
                                        $opt['voltage'] = (float)$cells[2];
                                    }
                                    if (isset($cells[3]) && $cells[3] !== 'N/A' && $cells[3] !== '--' && is_numeric($cells[3])) {
                                        $opt['biasCurrent'] = (float)$cells[3];
                                    }
                                    if (isset($cells[4]) && $cells[4] !== 'N/A' && $cells[4] !== '--' && preg_match('/([+-]?\d+(?:\.\d+)?)/', $cells[4], $txM)) {
                                        $opt['txPower'] = (float)$txM[1];
                                    }
                                    if (isset($cells[5])) {
                                        $v = trim($cells[5]);
                                        if ($v !== '' && $v !== 'N/A' && $v !== '--') {
                                            $opt['sfpVendor'] = $v;
                                        }
                                    }
                                    if (isset($cells[6])) {
                                        $rev = trim($cells[6]);
                                        if ($rev !== '' && $rev !== 'N/A' && $rev !== '--') {
                                            $opt['sfpRevision'] = $rev;
                                        }
                                    }
                                    if (isset($cells[7])) {
                                        $sn = trim($cells[7]);
                                        if ($sn !== '' && $sn !== 'N/A' && $sn !== '--') {
                                            $opt['sfpSerial'] = $sn;
                                        }
                                    }

                                    $opticalData[$pKey] = $opt;
                                } elseif ($isTrafficTable && count($cells) >= 2) {
                                    $status = strtolower(trim($cells[1]));
                                    if ($status === 'up' || $status === 'down') {
                                        $trafficData[$pKey] = [
                                            'status' => $status,
                                        ];
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 2. Secondary fallback regex if table splitting missed
        if (empty($opticalData)) {
            if (preg_match_all('/<tr[^>]*>\s*<td[^>]*>\s*(?:E?PON|GPON)?\s*0?\/?:?\s*(\d+)\s*<\/td>\s*<td[^>]*>\s*([0-9\.\-+]+|N\/A)\s*<\/td>\s*<td[^>]*>\s*([0-9\.\-+]+|N\/A)\s*<\/td>\s*<td[^>]*>\s*([0-9\.\-+]+|N\/A)\s*<\/td>\s*<td[^>]*>\s*([0-9\.\-+]+|N\/A)\s*<\/td>(?:\s*<td[^>]*>\s*([^<]*)\s*<\/td>)?/i', $html, $matches, PREG_SET_ORDER)) {
                foreach ($matches as $m) {
                    $pNum = (int)$m[1];
                    if ($pNum > $detectedMaxPort) $detectedMaxPort = $pNum;
                    $pKey = "PON{$pNum}";
                    $opticalData[$pKey] = [
                        'temperature' => ($m[2] !== 'N/A' && is_numeric($m[2])) ? (float)$m[2] : null,
                        'voltage' => ($m[3] !== 'N/A' && is_numeric($m[3])) ? (float)$m[3] : null,
                        'biasCurrent' => ($m[4] !== 'N/A' && is_numeric($m[4])) ? (float)$m[4] : null,
                        'txPower' => ($m[5] !== 'N/A' && is_numeric($m[5])) ? (float)$m[5] : null,
                        'sfpVendor' => !empty($m[6]) && trim($m[6]) !== 'N/A' ? trim($m[6]) : null,
                        'sfpRevision' => null,
                        'sfpSerial' => null,
                    ];
                }
            }
        }

        $totalPorts = max($detectedMaxPort, $totalConfiguredPorts, 4);
        $prefix = (strtolower($ponType) === 'gpon') ? 'GPON 0/' : 'EPON 0/';

        $ports = [];
        for ($p = 1; $p <= $totalPorts; $p++) {
            $key = "PON$p";
            $opt = $opticalData[$key] ?? [];
            $traf = $trafficData[$key] ?? [];

            $tx = $opt['txPower'] ?? null;
            $temp = $opt['temperature'] ?? null;
            $voltage = $opt['voltage'] ?? null;
            $biasCurrent = $opt['biasCurrent'] ?? null;
            $sfpVendor = $opt['sfpVendor'] ?? null;
            $sfpRevision = $opt['sfpRevision'] ?? null;
            $sfpSerial = $opt['sfpSerial'] ?? null;

            $status = $traf['status'] ?? (($tx !== null && $tx > 0) ? 'up' : 'down');
            $isOnline = ($status === 'up' || ($tx !== null && $tx > 0));

            $ports[] = [
                'portNum' => $p,
                'port' => $key,
                'portName' => "{$prefix}{$p}",
                'status' => $isOnline ? 'online' : 'offline',
                'operStatus' => $isOnline ? 'up' : 'down',
                'txPowerDbm' => $tx,
                'txPower' => $tx,
                'temperature' => $temp,
                'temperatureC' => $temp,
                'voltage' => $voltage,
                'biasCurrent' => $biasCurrent,
                'sfpVendor' => $sfpVendor,
                'sfpRevision' => $sfpRevision,
                'sfpSerial' => $sfpSerial,
            ];
        }

        return $ports;
    }

    /**
     * Retrieve all ONUs from OLT optical diagnosis and status tables
     */
    public function getOnus(?int $targetPon = null, bool $forceRefresh = false): array {
        // STEP 1 & 2 FAST PATH for Single-PON target: fetch Status + Optical Diag concurrently!
        $preloadedDiagHtml = null;
        if ($targetPon !== null) {
            $batch = $this->requestMulti([
                'status' => ['endpoint' => 'onustatusinfo.html', 'post' => ['select' => (string)$targetPon, 'who' => '100'], 'isPost' => true, 'timeout' => 12],
                'diag' => ['endpoint' => 'onuopmdiag.html', 'post' => ['select' => (string)$targetPon, 'who' => '100'], 'isPost' => true, 'timeout' => 14],
            ]);
            $statusHtml = $batch['status'] ?? null;
            $preloadedDiagHtml = $batch['diag'] ?? null;
            if (!$statusHtml) {
                $statusHtml = $this->request('onustatusinfo.html', [], false, 12);
            }
        } else {
            $statusPost = ['select' => '255', 'who' => '100'];
            $statusHtml = $this->request('onustatusinfo.html', $statusPost, true, 20);
            if (!$statusHtml) {
                $statusHtml = $this->request('onustatusinfo.html', [], false, 15);
            }
        }

        $statusData = [];
        if ($statusHtml) {
            // Match rows with robust cell extractor
            if (preg_match_all('/<tr[^>]*>(.*?)<\/tr>/is', $statusHtml, $rowMatches)) {
                foreach ($rowMatches[1] as $rowHtml) {
                    if (preg_match_all('/<td[^>]*>(.*?)<\/td>/is', $rowHtml, $cellMatches)) {
                        $cells = array_map(function($c) {
                            return trim(strip_tags($c));
                        }, $cellMatches[1]);

                        if (count($cells) >= 3) {
                            if (preg_match('/^(?:E?PON|GPON)?\s*0?\/?:?\s*(\d+):(\d+)$/i', $cells[0], $pm)) {
                                $ponNum = (int)$pm[1];
                                $subId = (int)$pm[2];
                                $onuId = "EPON0/{$ponNum}:{$subId}";
                                $rawStatus = strtolower($cells[1] ?? '');
                                $isOnline = stripos($rawStatus, 'online') !== false;
                                $rawMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($cells[2] ?? '')));
                                if (preg_match('/^[0-9A-F]{12}$/', $rawMac)) {
                                    $rawMac = implode(':', str_split($rawMac, 2));
                                }
                                $mac = $rawMac;

                                if (preg_match('/^[0-9A-Fa-f:]{17}$/', $mac)) {
                                    $statusData[$onuId] = [
                                        'onuId' => $onuId,
                                        'ponPort' => $ponNum,
                                        'ponPortName' => "EPON 0/{$ponNum}",
                                        'macAddress' => $mac,
                                        'status' => $isOnline ? 'online' : 'offline',
                                        'description' => $cells[3] ?? '',
                                        'distanceM' => (isset($cells[4]) && is_numeric($cells[4])) ? (int)$cells[4] : null,
                                        'lastRegisterTime' => $cells[6] ?? null,
                                        'lastDeregisterTime' => $cells[7] ?? null,
                                        'deregisterReason' => $cells[8] ?? null,
                                        'aliveTime' => $cells[9] ?? null,
                                    ];
                                }
                            }
                        }
                    }
                }
            }

            // Fallback regex if cell parsing found nothing
            if (empty($statusData)) {
                if (preg_match_all('/<tr><td[^>]*>(EPON0\/(\d+):\d+|GPON0\/(\d+):\d+)<\/td>\s*<td>(.*?)<\/td>\s*<td>\s*([0-9A-Fa-f:]{17})\s*<\/td><td>(.*?)<\/td><td>([\d\.]+)<\/td><td>([\d\.]+)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td>/is', $statusHtml, $matches, PREG_SET_ORDER)) {
                    foreach ($matches as $m) {
                        $onuId = trim($m[1]);
                        $ponNum = (int)($m[2] ?: $m[3] ?: 1);
                        $rawStatus = strip_tags($m[4]);
                        $isOnline = stripos($rawStatus, 'Online') !== false;
                        $mac = strtoupper(trim($m[5]));

                        $statusData[$onuId] = [
                            'onuId' => $onuId,
                            'ponPort' => $ponNum,
                            'ponPortName' => "EPON 0/$ponNum",
                            'macAddress' => $mac,
                            'status' => $isOnline ? 'online' : 'offline',
                            'description' => trim(strip_tags($m[6])),
                            'distanceM' => (int)$m[7],
                            'lastRegisterTime' => trim(strip_tags($m[9])),
                            'lastDeregisterTime' => trim(strip_tags($m[10])),
                            'deregisterReason' => trim(strip_tags($m[11])),
                            'aliveTime' => trim(strip_tags($m[12])),
                        ];
                    }
                }
            }
        }

        // STEP 2: Query onuopmdiag.html for optical Rx/Tx powers & distance.
        // Without port_refresh => 'Refresh' to prevent overloading OLT CPU.
        // On 8-port / large OLTs (>4 PONs or >180 ONUs), query per PON port so single-core OLT CPUs don't time out on select=255.
        $diagData = [];
        $activePons = [];
        foreach ($statusData as $sItem) {
            if (!empty($sItem['ponPort'])) {
                $activePons[(int)$sItem['ponPort']] = (int)$sItem['ponPort'];
            }
        }
        ksort($activePons);
        $ponList = array_values($activePons);

        $parseNumber = static function ($raw): ?float {
            $val = trim((string)$raw);
            if ($val === '' || strcasecmp($val, 'N/A') === 0 || $val === '--' || $val === '-') {
                return null;
            }
            if (preg_match('/([+-]?\d+(?:\.\d+)?)/', $val, $m)) {
                return (float)$m[1];
            }
            return null;
        };

        $parseDiagHtml = static function (?string $diagHtml, array &$out) use ($parseNumber): void {
            if (!$diagHtml) return;
            if (preg_match_all('/<tr[^>]*>(.*?)<\/tr>/is', $diagHtml, $rowMatches)) {
                $colMap = [
                    'id' => 0, 'mac' => 1, 'desc' => 2, 'dist' => 3, 'temp' => 4, 'tx' => 7, 'rx' => 8,
                ];
                $headerDetected = false;
                foreach ($rowMatches[1] as $rowHtml) {
                    if (stripos($rowHtml, '<table') !== false || stripos($rowHtml, '<tr') !== false) {
                        continue;
                    }
                    if (!preg_match_all('/<(?:td|th)[^>]*>(.*?)<\/(?:td|th)>/is', $rowHtml, $cellMatches)) {
                        continue;
                    }
                    $cells = array_map(static fn($c) => trim(strip_tags($c)), $cellMatches[1]);
                    if (count($cells) < 6) continue;

                    if (!$headerDetected && (stripos(implode(' ', $cells), 'Rx') !== false || stripos(implode(' ', $cells), 'ONU') !== false)) {
                        $headerDetected = true;
                        foreach ($cells as $ci => $hdr) {
                            $h = strtolower($hdr);
                            if (str_contains($h, 'onu') || str_contains($h, 'port') || ($ci === 0 && str_contains($h, 'id'))) $colMap['id'] = $ci;
                            elseif (str_contains($h, 'mac')) $colMap['mac'] = $ci;
                            elseif (str_contains($h, 'desc') || str_contains($h, 'name')) $colMap['desc'] = $ci;
                            elseif (str_contains($h, 'dist')) $colMap['dist'] = $ci;
                            elseif (str_contains($h, 'temp')) $colMap['temp'] = $ci;
                            elseif (str_contains($h, 'tx')) $colMap['tx'] = $ci;
                            elseif (str_contains($h, 'rx')) $colMap['rx'] = $ci;
                        }
                        continue;
                    }

                    $idCell = $cells[$colMap['id']] ?? $cells[0];
                    if (preg_match('/^(?:E?PON|GPON)?\s*0?\/?:?\s*(\d+):(\d+)$/i', $idCell, $pm)) {
                        $ponNum = (int)$pm[1];
                        $subId = (int)$pm[2];
                        $onuId = "EPON0/{$ponNum}:{$subId}";
                        $mac = strtoupper(trim($cells[$colMap['mac']] ?? ''));

                        $txIdx = ($headerDetected || count($cells) > 8) ? $colMap['tx'] : (count($cells) - 2);
                        $rxIdx = ($headerDetected || count($cells) > 8) ? $colMap['rx'] : (count($cells) - 1);
                        $tx = isset($cells[$txIdx]) ? $parseNumber($cells[$txIdx]) : null;
                        $rx = isset($cells[$rxIdx]) ? $parseNumber($cells[$rxIdx]) : null;
                        $dist = isset($cells[$colMap['dist']]) ? $parseNumber($cells[$colMap['dist']]) : null;
                        $temp = isset($cells[$colMap['temp']]) ? $parseNumber($cells[$colMap['temp']]) : null;

                        $out[$onuId] = [
                            'onuId' => $onuId,
                            'ponPort' => $ponNum,
                            'ponPortName' => "EPON 0/{$ponNum}",
                            'macAddress' => $mac,
                            'description' => $cells[$colMap['desc']] ?? '',
                            'distanceM' => $dist !== null ? (int)$dist : null,
                            'temperatureC' => $temp,
                            'txPowerDbm' => $tx,
                            'rxPowerDbm' => $rx,
                        ];
                    }
                }
            }

            if (empty($out)) {
                if (preg_match_all('/<tr>\s*<td[^>]*>(EPON0\/(\d+):\d+|GPON0\/(\d+):\d+)<\/td>\s*<td[^>]*>\s*([0-9A-Fa-f:]{17})\s*<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>([\d\.]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([-\d\.]+)<\/td>\s*<\/tr>/is', $diagHtml, $matches, PREG_SET_ORDER)) {
                    foreach ($matches as $m) {
                        $onuId = trim($m[1]);
                        $ponNum = (int)($m[2] ?: $m[3] ?: 1);
                        $mac = strtoupper(trim($m[4]));
                        $out[$onuId] = [
                            'onuId' => $onuId,
                            'ponPort' => $ponNum,
                            'ponPortName' => "EPON 0/$ponNum",
                            'macAddress' => $mac,
                            'description' => trim(strip_tags($m[5])),
                            'distanceM' => (int)$m[6],
                            'temperatureC' => (float)$m[7],
                            'txPowerDbm' => (float)$m[10],
                            'rxPowerDbm' => (float)$m[11],
                        ];
                    }
                }
            }
        };

        if ($targetPon !== null) {
            $diagHtml = $preloadedDiagHtml ?: $this->request('onuopmdiag.html', ['select' => (string)$targetPon, 'who' => '100'], true, 14);
            if (!$diagHtml && !$this->lastTimedOut) {
                $diagHtml = $this->request('onuopmdiag.html', [], false, 10);
            }
            $parseDiagHtml($diagHtml, $diagData);
        } elseif (count($ponList) > 4 || count($statusData) > 180) {
            foreach (array_chunk($ponList, 4) as $chunk) {
                $batchItems = [];
                foreach ($chunk as $pNum) {
                    $batchItems[$pNum] = [
                        'endpoint' => 'onuopmdiag.html',
                        'post' => ['select' => (string)$pNum, 'who' => '100'],
                        'isPost' => true,
                        'timeout' => 12,
                    ];
                }
                foreach ($this->requestMulti($batchItems) as $pHtml) {
                    $parseDiagHtml($pHtml, $diagData);
                }
            }
            if (empty($diagData)) {
                $diagHtml = $this->request('onuopmdiag.html', ['select' => '255', 'who' => '100'], true, 22);
                $parseDiagHtml($diagHtml, $diagData);
            }
        } else {
            $diagHtml = $this->request('onuopmdiag.html', ['select' => '255', 'who' => '100'], true, 18);
            if ($diagHtml) {
                $parseDiagHtml($diagHtml, $diagData);
            }
            if (empty($diagData)) {
                if (!$this->lastTimedOut) {
                    $diagHtml = $this->request('onuopmdiag.html', [], false, 8);
                    $parseDiagHtml($diagHtml, $diagData);
                }
                if (empty($diagData) && !empty($ponList)) {
                    foreach (array_chunk($ponList, 4) as $chunk) {
                        $batchItems = [];
                        foreach ($chunk as $pNum) {
                            $batchItems[$pNum] = [
                                'endpoint' => 'onuopmdiag.html',
                                'post' => ['select' => (string)$pNum, 'who' => '100'],
                                'isPost' => true,
                                'timeout' => 12,
                            ];
                        }
                        foreach ($this->requestMulti($batchItems) as $pHtml) {
                            $parseDiagHtml($pHtml, $diagData);
                        }
                    }
                }
            }
        }

        // STEP 3: Combine statusData and diagData
        $allKeys = array_unique(array_merge(array_keys($statusData), array_keys($diagData)));
        $onus = [];

        foreach ($allKeys as $k) {
            $stat = $statusData[$k] ?? [];
            $diag = $diagData[$k] ?? [];

            $ponPort = $stat['ponPort'] ?? $diag['ponPort'] ?? 1;
            if ($targetPon !== null && $ponPort !== $targetPon) {
                continue;
            }

            $status = $stat['status'] ?? (!empty($diag) ? 'online' : 'offline');
            $isOnline = ($status === 'online');
            $rawRx = $diag['rxPowerDbm'] ?? null;
            // Never fabricate fake -20.0 or report 0.00 dBm for offline/unmeasured ONUs
            $rxPower = ($isOnline && $rawRx !== null && abs((float)$rawRx) >= 0.001)
                ? (float)$rawRx
                : null;

            $onus[] = [
                'ponPort' => $ponPort,
                'ponPortName' => $stat['ponPortName'] ?? $diag['ponPortName'] ?? "EPON 0/$ponPort",
                'onuId' => $k,
                'macAddress' => $stat['macAddress'] ?? $diag['macAddress'] ?? '',
                'rxPowerDbm' => $rxPower,
                'txPowerDbm' => $diag['txPowerDbm'] ?? null,
                'status' => $status,
                'distanceM' => $stat['distanceM'] ?? $diag['distanceM'] ?? null,
                'description' => !empty($stat['description']) ? $stat['description'] : ($diag['description'] ?? ''),
                'aliveTime' => $stat['aliveTime'] ?? null,
                'uptime' => $stat['aliveTime'] ?? null,
                'lastRegisterTime' => $stat['lastRegisterTime'] ?? null,
                'lastDeregisterTime' => $stat['lastDeregisterTime'] ?? null,
                'deregisterReason' => $stat['deregisterReason'] ?? null,
            ];
        }

        return $onus;
    }

    public function findOnuByMac(string $mac): ?array {
        $cleanMac = strtoupper(str_replace(['-', '.', ' '], ':', trim($mac)));
        $all = $this->getOnus();
        foreach ($all as $onu) {
            if ($onu['macAddress'] === $cleanMac) {
                return $onu;
            }
        }
        return null;
    }

    /**
     * Retrieve MAC Address Table (Option 2) from macinfo.html (per-PON to avoid cascaded GE uplink bloat)
     * with automatic fallback to per-ONU onumacinfo.html?gponid=...&gonuid=... for online ONUs.
     * Compatible with 4-Port, 8-Port, and 16-Port VSOL EPON & GPON OLTs.
     *
     * @param int|null $targetPon Optional specific PON port number
     * @param array $onus Optional ONU list from getOnus() used for per-ONU MAC fallback
     * @return array Map indexed by portId (e.g. 'EPON0/1:9' => ['vlanId' => 100, 'routerMac' => '50:0F:F5:D4:7E:58', 'type' => 'Dynamic'])
     */
    public function getMacTable(?int $targetPon = null, array $onus = []): array {
        $entries = [];

        $normalizeMac = static function (string $val): ?string {
            $s = strtoupper(trim($val));
            if (preg_match('/^[0-9A-F]{4}\.[0-9A-F]{4}\.[0-9A-F]{4}$/', $s)) {
                $hex = str_replace('.', '', $s);
                $colon = implode(':', str_split($hex, 2));
            } elseif (preg_match('/^[0-9A-F]{12}$/', $s)) {
                $colon = implode(':', str_split($s, 2));
            } else {
                $colon = str_replace(['-', ' '], ':', $s);
            }
            if (!preg_match('/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/', $colon)) {
                return null;
            }
            if ($colon === '00:00:00:00:00:00' || $colon === 'FF:FF:FF:FF:FF:FF') {
                return null;
            }
            return $colon;
        };

        $storeOnuEntry = static function (array &$out, string $prefix, int $pon, int $sub, array $entry): void {
            $out["{$prefix}0/{$pon}:{$sub}"] = $entry;
            $out["EPON0/{$pon}:{$sub}"] = $out["EPON0/{$pon}:{$sub}"] ?? $entry;
            $out["GPON0/{$pon}:{$sub}"] = $out["GPON0/{$pon}:{$sub}"] ?? $entry;
            $out["PON0/{$pon}:{$sub}"] = $out["PON0/{$pon}:{$sub}"] ?? $entry;
            $out["{$pon}:{$sub}"] = $out["{$pon}:{$sub}"] ?? $entry;
        };

        $parseMacHtml = static function (?string $html, array &$out, ?array $fallbackCoord = null) use ($normalizeMac, $storeOnuEntry): void {
            if (!$html) return;
            if (!preg_match_all('/<tr[^>]*>(.*?)<\/tr>/is', $html, $rowMatches)) {
                return;
            }
            foreach ($rowMatches[1] as $rowHtml) {
                if (!preg_match_all('/<td[^>]*>(.*?)<\/td>/is', $rowHtml, $cellMatches)) {
                    continue;
                }
                $cells = array_map(static fn($c) => trim(strip_tags($c)), $cellMatches[1]);
                if (count($cells) < 3) continue;

                $vlan = null;
                $cleanMac = null;
                $type = '';
                $portRaw = '';
                foreach ($cells as $c) {
                    if ($cleanMac === null && ($nm = $normalizeMac($c)) !== null) {
                        $cleanMac = $nm;
                    } elseif ($vlan === null && ctype_digit($c) && (int)$c >= 1 && (int)$c <= 4094) {
                        $vlan = (int)$c;
                    } elseif ($portRaw === '' && preg_match('/^(?:E?PON|GPON)?\s*0?\s*\/?\s*(\d+)\s*[:\/]\s*(\d+)$/i', $c)) {
                        $portRaw = $c;
                    } elseif ($type === '' && in_array(strtolower($c), ['dynamic', 'static', 'blackhole'], true)) {
                        $type = $c;
                    }
                }
                if ($cleanMac === null) continue;
                if ($portRaw === '' && count($cells) >= 4) {
                    $portRaw = trim($cells[3]);
                }

                $normPort = $portRaw;
                $matchedPon = null;
                $matchedSub = null;
                $matchedPrefix = 'EPON';
                if (preg_match('/^(E?PON|GPON)?\s*0?\s*\/?\s*(\d+)\s*[:\/]\s*(\d+)$/i', $portRaw, $pm)) {
                    $rawPref = strtoupper(trim((string)($pm[1] ?? '')));
                    $matchedPrefix = ($rawPref === 'GPON') ? 'GPON' : (($rawPref === 'PON') ? 'PON' : 'EPON');
                    $matchedPon = (int)$pm[2];
                    $matchedSub = (int)$pm[3];
                    $normPort = "{$matchedPrefix}0/{$matchedPon}:{$matchedSub}";
                } elseif ($fallbackCoord !== null) {
                    $matchedPon = (int)$fallbackCoord['pon'];
                    $matchedSub = (int)$fallbackCoord['onu'];
                    $normPort = "EPON0/{$matchedPon}:{$matchedSub}";
                }

                $entry = [
                    'vlanId' => $vlan ?? 0,
                    'routerMac' => $cleanMac,
                    'type' => $type ?: 'Dynamic',
                    'portId' => $normPort,
                ];

                if ($matchedPon !== null && $matchedSub !== null) {
                    $storeOnuEntry($out, $matchedPrefix, $matchedPon, $matchedSub, $entry);
                } elseif ($normPort !== '') {
                    $out[$normPort] = $entry;
                }
                if ($portRaw !== '' && !isset($out[$portRaw])) {
                    $out[$portRaw] = $entry;
                }
                $out[$cleanMac] = $entry;
            }
        };

        $hasOnuEntries = static function (array $out): bool {
            foreach ($out as $k => $_v) {
                if (is_string($k) && preg_match('/^(?:E?PON|GPON)0?\/\d+:\d+$/i', $k)) {
                    return true;
                }
            }
            return false;
        };

        $extractPonSelect = static function (?string $html): array {
            if (!$html) return ['macport', []];
            $fieldName = 'macport';
            $ponOptions = [];

            if (preg_match_all('/<select\b([^>]*)>(.*?)<\/select>/is', $html, $selMatches, PREG_SET_ORDER)) {
                foreach ($selMatches as $sm) {
                    $attrs = $sm[1];
                    $body = $sm[2];
                    $name = '';
                    if (preg_match('/name\s*=\s*["\']?([^"\'\s>]+)/i', $attrs, $nm)) {
                        $name = trim($nm[1]);
                    }
                    $foundPon = [];
                    if (preg_match_all('/<option[^>]*value\s*=\s*["\']?([^"\'\s>]+)["\']?[^>]*>(.*?)<\/option>/is', $body, $optM, PREG_SET_ORDER)) {
                        foreach ($optM as $om) {
                            $optVal = trim($om[1]);
                            $optLabel = trim(strip_tags($om[2]));
                            // Include ONLY PON/EPON/GPON ports (exclude ALL and GE/XGE/SFP cascaded uplinks)
                            if (preg_match('/^(?:E?PON|GPON)\s*(?:0\s*\/\s*)?(\d+)$/i', $optLabel, $pm)) {
                                $foundPon[(int)$pm[1]] = $optVal;
                            }
                        }
                    }
                    if (!empty($foundPon)) {
                        $fieldName = $name !== '' ? $name : 'macport';
                        $ponOptions = $foundPon;
                        break;
                    }
                }
            }
            return [$fieldName, $ponOptions];
        };

        // Step 1: Ultra-lightweight probe (macport=999 returns <select> options in ~0.08s without dumping cascaded GE uplinks)
        $probeHtml = $this->request('macinfo.html', ['macport' => '999', 'who' => '100'], true, 10);
        [$portField, $ponPortOptions] = $extractPonSelect($probeHtml);
        if ($probeHtml) {
            $parseMacHtml($probeHtml, $entries);
        }

        // Step 2: If lightweight probe didn't yield the PON <select> options, fall back to GET macinfo.html
        if (empty($ponPortOptions) && !$hasOnuEntries($entries)) {
            $getHtml = $this->request('macinfo.html', [], false, 20);
            [$portField, $ponPortOptions] = $extractPonSelect($getHtml);
            if ($getHtml) {
                $parseMacHtml($getHtml, $entries);
            }
        }

        // Step 3: Fetch ONLY PON ports concurrently (completely skips cascaded GE1..GE8 uplink MAC bloat!)
        if (!$hasOnuEntries($entries) && !empty($ponPortOptions)) {
            $targets = $ponPortOptions;
            if ($targetPon !== null) {
                $targets = isset($ponPortOptions[$targetPon]) ? [$targetPon => $ponPortOptions[$targetPon]] : [];
            }

            foreach (array_chunk($targets, 4, true) as $chunk) {
                $batchItems = [];
                foreach ($chunk as $ponNum => $optVal) {
                    $batchItems[$ponNum] = [
                        'endpoint' => 'macinfo.html',
                        'post' => [$portField => (string)$optVal, 'who' => '100'],
                        'isPost' => true,
                        'timeout' => 14,
                    ];
                }
                foreach ($this->requestMulti($batchItems) as $pHtml) {
                    $parseMacHtml($pHtml, $entries);
                }
            }
        }

        // Step 4: Explicit ALL fallback only if no PON options were discovered and nothing timed out
        if (!$hasOnuEntries($entries) && empty($ponPortOptions) && !$this->lastTimedOut) {
            $postHtml = $this->request('macinfo.html', [$portField => '0', 'who' => '100'], true, 22);
            if ($postHtml) {
                $parseMacHtml($postHtml, $entries);
            }
        }

        // Step 5: Per-ONU Action fallback (onumacinfo.html?gponid=X&gonuid=Y) for online ONUs
        // Immune to cascaded OLT uplink MAC tables on GE ports when macinfo.html fails or times out.
        if (!$hasOnuEntries($entries) && !empty($onus)) {
            $onuTargets = [];
            foreach ($onus as $onu) {
                if (strtolower((string)($onu['status'] ?? '')) !== 'online') {
                    continue;
                }
                $ponNum = (int)($onu['ponPort'] ?? 0);
                if ($targetPon !== null && $ponNum !== $targetPon) {
                    continue;
                }
                $subOnu = null;
                if (preg_match('/:(\d+)$/', (string)($onu['onuId'] ?? ''), $sm)) {
                    $subOnu = (int)$sm[1];
                }
                if ($ponNum > 0 && $subOnu !== null && $subOnu > 0) {
                    $onuTargets[] = ['pon' => $ponNum, 'onu' => $subOnu];
                }
            }

            foreach (array_chunk($onuTargets, 8) as $chunk) {
                $batchItems = [];
                foreach ($chunk as $idx => $coord) {
                    $batchItems[$idx] = [
                        'endpoint' => "onumacinfo.html?gponid={$coord['pon']}&gonuid={$coord['onu']}",
                        'isPost' => false,
                        'timeout' => 8,
                    ];
                }
                $responses = $this->requestMulti($batchItems);
                foreach ($chunk as $idx => $coord) {
                    if (!empty($responses[$idx])) {
                        $parseMacHtml($responses[$idx], $entries, $coord);
                    }
                }
            }
        }

        return $entries;
    }
}
