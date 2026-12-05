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

    public function __construct(string $host, int $port = 80, string $username = 'admin', string $password = '', string $protocol = 'https', int $timeout = 20) {
        $this->host = trim($host);
        $this->port = $port > 0 ? $port : 80;
        $this->username = $username;
        $this->password = $password;
        $this->protocol = strtolower(trim($protocol ?: 'https'));
        $this->timeout = $timeout;
        $this->cookieFile = tempnam(sys_get_temp_dir(), 'vsol_ck_');
    }

    public function __destruct() {
        if ($this->cookieFile && file_exists($this->cookieFile)) {
            @unlink($this->cookieFile);
        }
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
     * Perform an authenticated GET or POST request
     */
    private function request(string $endpoint, array $postData = [], bool $isPost = false, ?int $customTimeout = null): ?string {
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
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 6);
        curl_setopt($ch, CURLOPT_COOKIEJAR, $this->cookieFile);
        curl_setopt($ch, CURLOPT_COOKIEFILE, $this->cookieFile);

        if ($isPost) {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($postData));
        }

        $res = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if (PHP_VERSION_ID < 80000) { curl_close($ch); }
        unset($ch);

        return ($code >= 200 && $code < 400 && $res && !$this->isLoginPageHtml($res)) ? $res : null;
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
        // STEP 1: Query onustatusinfo.html FIRST!
        // Fast, in-memory table with online/offline status, alive time, distance, and deregister reason.
        // Takes ~200ms and NEVER times out even with 500+ ONUs.
        // DO NOT send port_refresh => 'Refresh' as that triggers a slow synchronous hardware laser poll.
        $statusPost = ['select' => '255', 'who' => '100'];
        if ($targetPon !== null) {
            $statusPost['select'] = (string)$targetPon;
        }

        $statusHtml = $this->request('onustatusinfo.html', $statusPost, true, 20);
        if (!$statusHtml) {
            $statusHtml = $this->request('onustatusinfo.html', [], false, 15);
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
                                $mac = strtoupper(trim($cells[2] ?? ''));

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

        // STEP 2: Query onuopmdiag.html for optical Rx/Tx powers & distance
        // Without port_refresh => 'Refresh' to prevent overloading OLT CPU
        $diagPost = ['select' => '255', 'who' => '100'];
        if ($targetPon !== null) {
            $diagPost['select'] = (string)$targetPon;
        }

        // Optimized timeout: 18s for POST, with rapid 8s fallback if needed
        // Ensures VSOL OLT sync never blocks for 65+ seconds if optical laser diag is slow
        $diagHtml = $this->request('onuopmdiag.html', $diagPost, true, 18);
        if (!$diagHtml) {
            $diagHtml = $this->request('onuopmdiag.html', [], false, 8);
        }

        $diagData = [];
        if ($diagHtml) {
            if (preg_match_all('/<tr[^>]*>(.*?)<\/tr>/is', $diagHtml, $rowMatches)) {
                foreach ($rowMatches[1] as $rowHtml) {
                    if (preg_match_all('/<td[^>]*>(.*?)<\/td>/is', $rowHtml, $cellMatches)) {
                        $cells = array_map(function($c) {
                            return trim(strip_tags($c));
                        }, $cellMatches[1]);

                        if (count($cells) >= 8) {
                            if (preg_match('/^(?:E?PON|GPON)?\s*0?\/?:?\s*(\d+):(\d+)$/i', $cells[0], $pm)) {
                                $ponNum = (int)$pm[1];
                                $subId = (int)$pm[2];
                                $onuId = "EPON0/{$ponNum}:{$subId}";
                                $mac = strtoupper(trim($cells[1] ?? ''));

                                $tx = (isset($cells[7]) && is_numeric($cells[7])) ? (float)$cells[7] : null;
                                $rx = (isset($cells[8]) && is_numeric($cells[8])) ? (float)$cells[8] : null;

                                $diagData[$onuId] = [
                                    'onuId' => $onuId,
                                    'ponPort' => $ponNum,
                                    'ponPortName' => "EPON 0/{$ponNum}",
                                    'macAddress' => $mac,
                                    'description' => $cells[2] ?? '',
                                    'distanceM' => (isset($cells[3]) && is_numeric($cells[3])) ? (int)$cells[3] : null,
                                    'temperatureC' => (isset($cells[4]) && is_numeric($cells[4])) ? (float)$cells[4] : null,
                                    'txPowerDbm' => $tx,
                                    'rxPowerDbm' => $rx,
                                ];
                            }
                        }
                    }
                }
            }

            // Fallback regex
            if (empty($diagData)) {
                if (preg_match_all('/<tr>\s*<td[^>]*>(EPON0\/(\d+):\d+|GPON0\/(\d+):\d+)<\/td>\s*<td[^>]*>\s*([0-9A-Fa-f:]{17})\s*<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>([\d\.]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([\d\.\-]+)<\/td>\s*<td[^>]*>([-\d\.]+)<\/td>\s*<\/tr>/is', $diagHtml, $matches, PREG_SET_ORDER)) {
                    foreach ($matches as $m) {
                        $onuId = trim($m[1]);
                        $ponNum = (int)($m[2] ?: $m[3] ?: 1);
                        $mac = strtoupper(trim($m[4]));
                        $diagData[$onuId] = [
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

            $isOnline = ($stat['status'] ?? 'online') === 'online';
            // Use real optical Rx power if measured, otherwise default to -20.0 for online or null for offline
            $rxPower = $diag['rxPowerDbm'] ?? ($isOnline ? -20.0 : null);

            $onus[] = [
                'ponPort' => $ponPort,
                'ponPortName' => $stat['ponPortName'] ?? $diag['ponPortName'] ?? "EPON 0/$ponPort",
                'onuId' => $k,
                'macAddress' => $stat['macAddress'] ?? $diag['macAddress'] ?? '',
                'rxPowerDbm' => $rxPower,
                'txPowerDbm' => $diag['txPowerDbm'] ?? null,
                'status' => $stat['status'] ?? (!empty($diag) ? 'online' : 'offline'),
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
     * Retrieve MAC Address Table (Option 2) from macinfo.html
     * Extracts Router MAC, VLAN ID, and Port ID (e.g. EPON0/1:9 or EPON0/8:19)
     * Compatible with 4-Port, 8-Port, and 16-Port OLTs
     * 
     * @return array Map indexed by portId (e.g. 'EPON0/1:9' => ['vlanId' => 100, 'routerMac' => '50:0F:F5:D4:7E:58', 'type' => 'Dynamic'])
     */
    public function getMacTable(?int $targetPon = null): array {
        // Fast GET to macinfo.html (defaults to macport=0 / ALL ports across the entire OLT in < 400ms)
        $html = $this->request('macinfo.html', [], false, 8);
        if (!$html) {
            $html = $this->request('macinfo.html', ['macport' => '0', 'who' => '100'], true, 8);
        }
        if (!$html) {
            return [];
        }

        $entries = [];

        if (preg_match_all('/<tr>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<\/tr>/is', $html, $rows, PREG_SET_ORDER)) {
            foreach ($rows as $r) {
                $vlan = trim(strip_tags($r[1]));
                $mac = trim(strip_tags($r[2]));
                $type = trim(strip_tags($r[3]));
                $port = trim(strip_tags($r[4]));

                if (is_numeric($vlan) && preg_match('/^[0-9A-Fa-f:]{17}$/', $mac)) {
                    $cleanMac = strtoupper(str_replace(['-', '.', ' '], ':', $mac));
                    $entry = [
                        'vlanId' => (int)$vlan,
                        'routerMac' => $cleanMac,
                        'type' => $type,
                        'portId' => $port,
                    ];

                    // Index by exact port (e.g. EPON0/1:9, EPON0/8:19)
                    $entries[$port] = $entry;
                    // Also index by Router MAC for fast lookup
                    $entries[$cleanMac] = $entry;
                }
            }
        }

        return $entries;
    }
}
