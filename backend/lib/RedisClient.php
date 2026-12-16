<?php
/**
 * Mugdho ISP SaaS - High-Throughput Native Redis Client
 * Lightweight, zero-dependency client with auto-detection for phpredis extension
 * or native RESP TCP socket fallback.
 */

class RedisClient {
    private static ?RedisClient $instance = null;
    private $nativeRedis = null;
    private $socket = null;
    private string $host;
    private int $port;
    private ?string $password;
    private float $timeout;
    private bool $isConnected = false;

    public function __construct(?string $host = null, ?int $port = null, ?string $password = null, ?float $timeout = null) {
        $this->host = $host ?? getenv('REDIS_HOST') ?: '127.0.0.1';
        $this->port = $port ?? (int)(getenv('REDIS_PORT') ?: 6379);
        $this->password = $password ?? getenv('REDIS_PASSWORD') ?: null;
        $isLoopback = in_array($this->host, ['127.0.0.1', 'localhost', '::1'], true);
        $this->timeout = $timeout ?? ($isLoopback ? 0.15 : 1.0);
        $this->connect();
    }

    public static function getInstance(): self {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    public function isConnected(): bool {
        return $this->isConnected;
    }

    private function getDownMarkerPath(): string {
        return sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_redis_down_' . md5($this->host . ':' . $this->port) . '.flag';
    }

    private function connect(): bool {
        $this->isConnected = false;

        $enabled = strtolower((string)(getenv('REDIS_ENABLED') ?: ''));
        if ($enabled === 'false' || $enabled === '0' || $enabled === 'off') {
            return false;
        }

        // Fast-fail during short cooldown when Redis was recently unreachable
        $marker = $this->getDownMarkerPath();
        if (@file_exists($marker) && (time() - (int)@filemtime($marker)) < 30) {
            return false;
        }

        // 1. Try phpredis C extension if loaded
        if (class_exists('Redis', false)) {
            try {
                $r = new \Redis();
                if ($r->connect($this->host, $this->port, $this->timeout)) {
                    if ($this->password) {
                        $r->auth($this->password);
                    }
                    $this->nativeRedis = $r;
                    $this->isConnected = true;
                    @unlink($marker);
                    return true;
                }
            } catch (\Throwable $e) {
                $this->nativeRedis = null;
            }
        }

        // 2. Fallback to Native PHP TCP Socket (RESP Protocol)
        $remote = "tcp://{$this->host}:{$this->port}";
        $errno = 0;
        $errstr = '';
        $this->socket = @stream_socket_client($remote, $errno, $errstr, $this->timeout);

        if (!$this->socket) {
            $this->isConnected = false;
            @file_put_contents($marker, (string)time());
            return false;
        }

        stream_set_timeout($this->socket, (int)$this->timeout, (int)(($this->timeout - (int)$this->timeout) * 1000000));

        if ($this->password) {
            $authRes = $this->sendCommand(['AUTH', $this->password]);
            if ($authRes === false || strpos((string)$authRes, 'ERR') !== false) {
                @fclose($this->socket);
                $this->socket = null;
                @file_put_contents($marker, (string)time());
                return false;
            }
        }

        $this->isConnected = true;
        @unlink($marker);
        return true;
    }

    /**
     * Send command via RESP (REdis Serialization Protocol)
     */
    private function sendCommand(array $args) {
        if (!$this->socket) {
            if (!$this->connect()) {
                return false;
            }
        }

        // Build RESP Array: *<num_args>\r\n$<len>\r\n<arg>\r\n...
        $buf = '*' . count($args) . "\r\n";
        foreach ($args as $arg) {
            $str = (string)$arg;
            $buf .= '$' . strlen($str) . "\r\n" . $str . "\r\n";
        }

        $written = @fwrite($this->socket, $buf);
        if ($written === false || $written < strlen($buf)) {
            $this->closeSocket();
            return false;
        }

        return $this->readReply();
    }

    private function readReply() {
        if (!$this->socket) return false;

        $line = fgets($this->socket);
        if ($line === false) {
            $this->closeSocket();
            return false;
        }

        $type = $line[0];
        $payload = substr($line, 1, -2); // strip type and \r\n

        switch ($type) {
            case '+': // Simple string
                return $payload;
            case '-': // Error
                return false;
            case ':': // Integer
                return (int)$payload;
            case '$': // Bulk string
                $len = (int)$payload;
                if ($len === -1) return null;
                $data = '';
                $remaining = $len;
                while ($remaining > 0 && !feof($this->socket)) {
                    $chunk = fread($this->socket, min($remaining, 8192));
                    if ($chunk === false) {
                        $this->closeSocket();
                        return false;
                    }
                    $data .= $chunk;
                    $remaining -= strlen($chunk);
                }
                fread($this->socket, 2); // Read trailing \r\n
                return $data;
            case '*': // Array
                $count = (int)$payload;
                if ($count === -1) return null;
                $res = [];
                for ($i = 0; $i < $count; $i++) {
                    $res[] = $this->readReply();
                }
                return $res;
            default:
                return false;
        }
    }

    private function closeSocket(): void {
        if ($this->socket) {
            @fclose($this->socket);
            $this->socket = null;
        }
        $this->isConnected = false;
    }

    // ==========================================
    // Public Redis Commands
    // ==========================================

    public function ping(): bool {
        if ($this->nativeRedis) {
            try {
                return $this->nativeRedis->ping() !== false;
            } catch (\Throwable $e) {
                return false;
            }
        }
        $res = $this->sendCommand(['PING']);
        return ($res === 'PONG' || $res === '+PONG');
    }

    public function lpush(string $key, ...$values): int|false {
        if (empty($values)) return 0;
        if ($this->nativeRedis) {
            try {
                return (int)$this->nativeRedis->lPush($key, ...$values);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $args = array_merge(['LPUSH', $key], $values);
        $res = $this->sendCommand($args);
        return is_numeric($res) ? (int)$res : false;
    }

    public function rpush(string $key, ...$values): int|false {
        if (empty($values)) return 0;
        if ($this->nativeRedis) {
            try {
                return (int)$this->nativeRedis->rPush($key, ...$values);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $args = array_merge(['RPUSH', $key], $values);
        $res = $this->sendCommand($args);
        return is_numeric($res) ? (int)$res : false;
    }

    public function ltrim(string $key, int $start, int $stop): bool {
        if ($this->nativeRedis) {
            try {
                return (bool)$this->nativeRedis->lTrim($key, $start, $stop);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $res = $this->sendCommand(['LTRIM', $key, $start, $stop]);
        return ($res === 'OK' || $res === true);
    }

    public function lrange(string $key, int $start, int $stop): array {
        if ($this->nativeRedis) {
            try {
                $r = $this->nativeRedis->lRange($key, $start, $stop);
                return is_array($r) ? $r : [];
            } catch (\Throwable $e) {
                return [];
            }
        }
        $res = $this->sendCommand(['LRANGE', $key, $start, $stop]);
        return is_array($res) ? $res : [];
    }

    public function llen(string $key): int {
        if ($this->nativeRedis) {
            try {
                return (int)$this->nativeRedis->lLen($key);
            } catch (\Throwable $e) {
                return 0;
            }
        }
        $res = $this->sendCommand(['LLEN', $key]);
        return is_numeric($res) ? (int)$res : 0;
    }

    public function get(string $key): ?string {
        if ($this->nativeRedis) {
            try {
                $val = $this->nativeRedis->get($key);
                return ($val !== false && $val !== null) ? (string)$val : null;
            } catch (\Throwable $e) {
                return null;
            }
        }
        $res = $this->sendCommand(['GET', $key]);
        return is_string($res) ? $res : null;
    }

    /**
     * Atomically get and delete a key (Redis 6.2+ GETDEL with Lua fallback).
     */
    public function getDel(string $key): ?string {
        if ($this->nativeRedis) {
            try {
                if (method_exists($this->nativeRedis, 'getDel')) {
                    $val = $this->nativeRedis->getDel($key);
                } else {
                    $val = $this->nativeRedis->eval("local v=redis.call('GET',KEYS[1]); if v then redis.call('DEL',KEYS[1]); end; return v", [$key], 1);
                }
                return ($val !== false && $val !== null) ? (string)$val : null;
            } catch (\Throwable $e) {
                return null;
            }
        }
        $res = $this->sendCommand(['GETDEL', $key]);
        if (is_string($res)) {
            return $res;
        }
        if ($res === null) {
            return null;
        }
        $lua = "local v=redis.call('GET',KEYS[1]); if v then redis.call('DEL',KEYS[1]); end; return v";
        $evalRes = $this->sendCommand(['EVAL', $lua, '1', $key]);
        return is_string($evalRes) ? $evalRes : null;
    }

    public function set(string $key, string $value, ?int $ttlSeconds = null): bool {
        if ($this->nativeRedis) {
            try {
                if ($ttlSeconds && $ttlSeconds > 0) {
                    return (bool)$this->nativeRedis->setex($key, $ttlSeconds, $value);
                }
                return (bool)$this->nativeRedis->set($key, $value);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $args = ['SET', $key, $value];
        if ($ttlSeconds && $ttlSeconds > 0) {
            $args[] = 'EX';
            $args[] = (string)$ttlSeconds;
        }
        $res = $this->sendCommand($args);
        return ($res === 'OK' || $res === true);
    }

    /**
     * Atomically set key with TTL only if it does not already exist (for distributed locks / single-flight).
     */
    public function setNx(string $key, string $value, int $ttlSeconds): bool {
        $ttl = max(1, $ttlSeconds);
        if ($this->nativeRedis) {
            try {
                return (bool)$this->nativeRedis->set($key, $value, ['nx', 'ex' => $ttl]);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $res = $this->sendCommand(['SET', $key, $value, 'EX', (string)$ttl, 'NX']);
        return ($res === 'OK' || $res === true);
    }

    public function incr(string $key): int|false {
        if ($this->nativeRedis) {
            try {
                return (int)$this->nativeRedis->incr($key);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $res = $this->sendCommand(['INCR', $key]);
        return is_numeric($res) ? (int)$res : false;
    }

    public function expire(string $key, int $seconds): bool {
        if ($this->nativeRedis) {
            try {
                return (bool)$this->nativeRedis->expire($key, $seconds);
            } catch (\Throwable $e) {
                return false;
            }
        }
        $res = $this->sendCommand(['EXPIRE', $key, $seconds]);
        return ($res === 1 || $res === true);
    }

    public function del(string ...$keys): int {
        if (empty($keys)) return 0;
        if ($this->nativeRedis) {
            try {
                return (int)$this->nativeRedis->del(...$keys);
            } catch (\Throwable $e) {
                return 0;
            }
        }
        $args = array_merge(['DEL'], $keys);
        $res = $this->sendCommand($args);
        return is_numeric($res) ? (int)$res : 0;
    }

    /**
     * Read ephemeral cache from Redis first, falling back to a local file only when Redis is unavailable.
     */
    public static function cacheGet(string $key, ?string $fallbackFile = null, int $fallbackMaxAgeSeconds = 0): ?string {
        try {
            $r = self::getInstance();
            if ($r && $r->isConnected()) {
                return $r->get($key);
            }
        } catch (\Throwable $ignored) {}

        if ($fallbackFile !== null && @is_file($fallbackFile)) {
            if ($fallbackMaxAgeSeconds > 0 && (time() - (int)@filemtime($fallbackFile)) >= $fallbackMaxAgeSeconds) {
                return null;
            }
            $raw = @file_get_contents($fallbackFile);
            return is_string($raw) ? $raw : null;
        }
        return null;
    }

    /**
     * Write ephemeral cache to Redis RAM (zero SSD wear), touching disk only if Redis is unavailable.
     */
    public static function cacheSet(string $key, string $value, int $ttlSeconds, ?string $fallbackFile = null): bool {
        try {
            $r = self::getInstance();
            if ($r && $r->isConnected()) {
                return $r->set($key, $value, max(1, $ttlSeconds));
            }
        } catch (\Throwable $ignored) {}

        if ($fallbackFile !== null) {
            $dir = dirname($fallbackFile);
            if (!is_dir($dir)) {
                @mkdir($dir, 0750, true);
            }
            return @file_put_contents($fallbackFile, $value) !== false;
        }
        return false;
    }

    /**
     * Delete ephemeral cache key from Redis and any legacy fallback file.
     */
    public static function cacheDel(string $key, ?string $fallbackFile = null): void {
        try {
            $r = self::getInstance();
            if ($r && $r->isConnected()) {
                $r->del($key);
            }
        } catch (\Throwable $ignored) {}

        if ($fallbackFile !== null && @is_file($fallbackFile)) {
            @unlink($fallbackFile);
        }
    }

    private static array $namespaceVersionMemo = [];

    /**
     * Get the current monotonic epoch version for a tenant-scoped cache namespace.
     */
    public static function getNamespaceVersion(string $namespace): int {
        if (isset(self::$namespaceVersionMemo[$namespace])) {
            return self::$namespaceVersionMemo[$namespace];
        }
        $ver = 1;
        try {
            $r = self::getInstance();
            if ($r && $r->isConnected()) {
                $raw = $r->get("v:{$namespace}");
                if ($raw !== null && is_numeric($raw) && (int)$raw > 0) {
                    $ver = (int)$raw;
                }
            }
        } catch (\Throwable $ignored) {}
        self::$namespaceVersionMemo[$namespace] = $ver;
        return $ver;
    }

    /**
     * O(1) instant invalidation for an entire tenant/module cache namespace without KEYS/SCAN.
     */
    public static function bumpNamespaceVersion(string $namespace): void {
        unset(self::$namespaceVersionMemo[$namespace]);
        try {
            $r = self::getInstance();
            if ($r && $r->isConnected()) {
                $next = $r->incr("v:{$namespace}");
                if ($next !== false) {
                    self::$namespaceVersionMemo[$namespace] = (int)$next;
                    $r->expire("v:{$namespace}", 604800); // 7 days
                }
            }
        } catch (\Throwable $ignored) {}
    }

    /**
     * Tenant-scoped JSON read-through cache backed by Redis RAM.
     * Transparently falls back to $loader() whenever Redis is disabled or unreachable.
     */
    public static function rememberJson(string $namespace, string $subKey, int $ttlSeconds, callable $loader) {
        try {
            $r = self::getInstance();
            if ($r && $r->isConnected()) {
                $ver = self::getNamespaceVersion($namespace);
                $fullKey = "c:{$namespace}:v{$ver}:{$subKey}";
                $cached = $r->get($fullKey);
                if ($cached !== null && $cached !== '') {
                    $decoded = json_decode($cached, true);
                    if (is_array($decoded)) {
                        return $decoded;
                    }
                }
                $fresh = $loader();
                if (is_array($fresh)) {
                    $encoded = json_encode($fresh, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    if (is_string($encoded)) {
                        $r->set($fullKey, $encoded, max(1, $ttlSeconds));
                    }
                }
                return $fresh;
            }
        } catch (\Throwable $ignored) {}

        return $loader();
    }

    /**
     * Invalidate all common read-heavy caches belonging to a tenant after writes.
     */
    public static function invalidateTenantScope(int|string|null $tenantId, array $namespaces = ['dash', 'packages', 'areas', 'network', 'settings']): void {
        if ($tenantId === null || $tenantId === '' || (int)$tenantId <= 0) {
            return;
        }
        $tid = (int)$tenantId;
        foreach ($namespaces as $ns) {
            self::bumpNamespaceVersion("{$ns}:{$tid}");
        }
    }
}

