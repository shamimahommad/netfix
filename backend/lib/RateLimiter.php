<?php
require_once __DIR__ . '/RedisClient.php';
require_once __DIR__ . '/Response.php';

/**
 * Redis-backed Fixed-Window Rate Limiter (with local temp-file fallback).
 */
class RateLimiter {
    /**
     * Returns true when the direct TCP peer ($remoteAddr) is a trusted reverse proxy.
     * Supports explicit TRUSTED_PROXIES (IP or CIDR); when unset or legacy default,
     * trusts loopback & private RFC1918/ULA proxy networks (e.g. Docker/Traefik/Nginx 10.x, 172.16-31.x, 192.168.x)
     * while never trusting public internet IPs to spoof forwarded headers.
     */
    public static function isTrustedProxy(string $remoteAddr): bool {
        $remote = trim($remoteAddr);
        if ($remote === '' || filter_var($remote, FILTER_VALIDATE_IP) === false) {
            return false;
        }

        $envVal = getenv('TRUSTED_PROXIES');
        $rawEnv = trim((string)($envVal !== false ? $envVal : ($_ENV['TRUSTED_PROXIES'] ?? '')));

        if ($rawEnv !== '' && $rawEnv !== '127.0.0.1,::1') {
            foreach (explode(',', $rawEnv) as $rule) {
                $rule = trim($rule);
                if ($rule === '') continue;
                if ($rule === $remote) return true;
                if (strpos($rule, '/') !== false && self::ipInCidr($remote, $rule)) return true;
            }
            return false;
        }

        return filter_var($remote, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    }

    private static function ipInCidr(string $ip, string $cidr): bool {
        $parts = explode('/', $cidr, 2);
        if (count($parts) !== 2) return false;
        [$subnet, $prefixStr] = $parts;
        if (!is_numeric($prefixStr)) return false;

        $ipBin = @inet_pton($ip);
        $subBin = @inet_pton(trim($subnet));
        if ($ipBin === false || $subBin === false || strlen($ipBin) !== strlen($subBin)) {
            return false;
        }

        $prefix = (int)$prefixStr;
        $maxBits = strlen($ipBin) * 8;
        if ($prefix < 0 || $prefix > $maxBits) return false;

        $fullBytes = intdiv($prefix, 8);
        $remBits = $prefix % 8;

        if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($subBin, 0, $fullBytes)) {
            return false;
        }
        if ($remBits > 0) {
            $mask = (0xFF << (8 - $remBits)) & 0xFF;
            if ((ord($ipBin[$fullBytes]) & $mask) !== (ord($subBin[$fullBytes]) & $mask)) {
                return false;
            }
        }
        return true;
    }

    public static function getClientIp(): string {
        $remote = trim((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'));
        $isTrustedProxy = self::isTrustedProxy($remote);

        if ($isTrustedProxy) {
            // 1. Prefer Cloudflare / CDN real client IP headers when present
            foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_TRUE_CLIENT_IP'] as $hdr) {
                $val = trim((string)($_SERVER[$hdr] ?? ''));
                if ($val !== '' && filter_var($val, FILTER_VALIDATE_IP) !== false) {
                    return $val;
                }
            }

            // 2. Parse X-Forwarded-For left-to-right (prefer first public non-private IP)
            $xff = trim((string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''));
            if ($xff !== '') {
                $firstValid = null;
                foreach (explode(',', $xff) as $part) {
                    $candidate = trim($part);
                    if ($candidate === '' || filter_var($candidate, FILTER_VALIDATE_IP) === false) {
                        continue;
                    }
                    if ($firstValid === null) {
                        $firstValid = $candidate;
                    }
                    if (filter_var($candidate, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false) {
                        return $candidate;
                    }
                }
                if ($firstValid !== null) {
                    return $firstValid;
                }
            }

            // 3. Fallback to X-Real-IP
            $realIp = trim((string)($_SERVER['HTTP_X_REAL_IP'] ?? ''));
            if ($realIp !== '' && filter_var($realIp, FILTER_VALIDATE_IP) !== false) {
                return $realIp;
            }
        }
        return $remote !== '' ? $remote : '0.0.0.0';
    }

    private static function buildKey(string $bucket, string $identifier): string {
        $safeId = preg_replace('/[^a-zA-Z0-9_.:-]/', '_', $identifier);
        return "rl:{$bucket}:{$safeId}";
    }

    /**
     * Check current counter without incrementing; terminates with HTTP 429 if limit exceeded.
     */
    public static function checkOnly(string $bucket, string $identifier, int $maxAttempts, int $windowSeconds): void {
        $key = self::buildKey($bucket, $identifier);
        $count = 0;

        try {
            $redis = RedisClient::getInstance();
            if ($redis->isConnected()) {
                $val = $redis->get($key);
                if ($val !== null) {
                    $count = (int)$val;
                }
            } else {
                $count = self::readFileCounter($key);
            }
        } catch (\Throwable $e) {
            $count = self::readFileCounter($key);
        }

        if ($count >= $maxAttempts) {
            header("Retry-After: {$windowSeconds}");
            Response::error('Too many requests. Please try again later.', 429);
        }
    }

    /**
     * Increment attempt counter by 1 without terminating (returns new count).
     */
    public static function hit(string $bucket, string $identifier, int $windowSeconds): int {
        $key = self::buildKey($bucket, $identifier);
        $count = null;

        try {
            $redis = RedisClient::getInstance();
            if ($redis->isConnected()) {
                $val = $redis->incr($key);
                if ($val !== false) {
                    if ($val === 1) {
                        $redis->expire($key, $windowSeconds);
                    }
                    $count = (int)$val;
                }
            }
        } catch (\Throwable $e) {
            $count = null;
        }

        if ($count === null) {
            $count = self::incrementFileCounter($key, $windowSeconds);
        }

        return $count;
    }

    /**
     * Clear a rate-limit bucket (e.g. after successful authentication).
     */
    public static function reset(string $bucket, string $identifier): void {
        $key = self::buildKey($bucket, $identifier);
        try {
            $redis = RedisClient::getInstance();
            if ($redis->isConnected()) {
                $redis->del($key);
            }
        } catch (\Throwable $ignored) {}

        $file = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_ratelimit' . DIRECTORY_SEPARATOR . hash('sha256', $key) . '.json';
        if (file_exists($file)) {
            @unlink($file);
        }
    }

    /**
     * Enforce rate limit for a bucket + identifier; terminates with HTTP 429 on breach.
     */
    public static function enforce(string $bucket, string $identifier, int $maxAttempts, int $windowSeconds): void {
        $count = self::hit($bucket, $identifier, $windowSeconds);
        if ($count > $maxAttempts) {
            header("Retry-After: {$windowSeconds}");
            Response::error('Too many requests. Please try again later.', 429);
        }
    }

    private static function readFileCounter(string $key): int {
        $file = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_ratelimit' . DIRECTORY_SEPARATOR . hash('sha256', $key) . '.json';
        if (!file_exists($file)) {
            return 0;
        }
        $raw = @file_get_contents($file);
        $data = $raw ? json_decode($raw, true) : null;
        if (is_array($data) && isset($data['expires_at'], $data['count']) && (int)$data['expires_at'] > time()) {
            return (int)$data['count'];
        }
        return 0;
    }

    private static function incrementFileCounter(string $key, int $windowSeconds): int {
        $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mugdho_ratelimit';
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        $file = $dir . DIRECTORY_SEPARATOR . hash('sha256', $key) . '.json';
        $fh = @fopen($file, 'c+');
        if (!$fh) {
            return 1;
        }

        $count = 1;
        if (@flock($fh, LOCK_EX)) {
            $raw = stream_get_contents($fh);
            $now = time();
            $data = $raw ? json_decode($raw, true) : null;
            if (is_array($data) && isset($data['expires_at'], $data['count']) && (int)$data['expires_at'] > $now) {
                $count = (int)$data['count'] + 1;
                $expiresAt = (int)$data['expires_at'];
            } else {
                $count = 1;
                $expiresAt = $now + $windowSeconds;
            }
            ftruncate($fh, 0);
            rewind($fh);
            fwrite($fh, json_encode(['count' => $count, 'expires_at' => $expiresAt]));
            fflush($fh);
            @flock($fh, LOCK_UN);
        }
        @fclose($fh);
        return $count;
    }
}
