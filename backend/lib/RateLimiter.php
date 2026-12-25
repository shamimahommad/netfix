<?php
require_once __DIR__ . '/RedisClient.php';
require_once __DIR__ . '/Response.php';

/**
 * Redis-backed Fixed-Window Rate Limiter (with local temp-file fallback).
 */
class RateLimiter {
    public static function getClientIp(): string {
        $remote = trim((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'));
        // Only trust forwarded headers when the direct TCP peer is an explicitly configured trusted proxy
        $trustedProxiesEnv = getenv('TRUSTED_PROXIES') ?: ($_ENV['TRUSTED_PROXIES'] ?? '127.0.0.1,::1');
        $trustedProxyList = array_values(array_filter(array_map('trim', explode(',', $trustedProxiesEnv))));
        $isTrustedProxy = $remote !== '' && in_array($remote, $trustedProxyList, true);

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
