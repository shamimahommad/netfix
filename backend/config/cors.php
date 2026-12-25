<?php
/**
 * Cross-Origin Resource Sharing (CORS) Configuration
 */

require_once __DIR__ . '/database.php';

function handleCors(): void {
    // Security Hardening Headers
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header("Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; base-uri 'self'");

    $appEnv = strtolower(getenv('APP_ENV') ?: ($_ENV['APP_ENV'] ?? 'production'));
    $isProd = in_array($appEnv, ['production', 'live', 'prod'], true);
    if ($isProd) {
        header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    }

    // Strict CORS allowlist (automatically allows root, www, app, and pay subdomains of active host or FRONTEND_URL)
    $allowedOriginsRaw = getenv('CORS_ALLOWED_ORIGINS') ?: ($_ENV['CORS_ALLOWED_ORIGINS'] ?? '');
    $frontendUrl = getenv('FRONTEND_URL') ?: ($_ENV['FRONTEND_URL'] ?? '');

    // Only trust X-Forwarded-* headers when REMOTE_ADDR is an explicitly configured trusted proxy (or loopback)
    $remoteAddr = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    $trustedProxiesEnv = getenv('TRUSTED_PROXIES') ?: ($_ENV['TRUSTED_PROXIES'] ?? '127.0.0.1,::1');
    $trustedProxyList = array_values(array_filter(array_map('trim', explode(',', $trustedProxiesEnv))));
    $isTrustedProxy = $remoteAddr !== '' && in_array($remoteAddr, $trustedProxyList, true);

    $reqHost = $isTrustedProxy && !empty($_SERVER['HTTP_X_FORWARDED_HOST'])
        ? trim((string)$_SERVER['HTTP_X_FORWARDED_HOST'])
        : trim((string)($_SERVER['HTTP_HOST'] ?? ''));
    // Reject malformed/multi-value host headers
    if (strpos($reqHost, ',') !== false) {
        $reqHost = trim(explode(',', $reqHost)[0]);
    }
    if (!preg_match('/^[a-zA-Z0-9.\-]+(:[0-9]{1,5})?$/', $reqHost)) {
        $reqHost = '';
    }
    $reqHostClean = preg_replace('/:[0-9]+$/', '', strtolower($reqHost));
    $reqProto = ($isTrustedProxy && !empty($_SERVER['HTTP_X_FORWARDED_PROTO']))
        ? strtolower(trim(explode(',', (string)$_SERVER['HTTP_X_FORWARDED_PROTO'])[0]))
        : ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http');
    if (!in_array($reqProto, ['http', 'https'], true)) {
        $reqProto = 'https';
    }
    $reqBaseUrl = ($reqHostClean !== '' && (!$isProd || ($frontendUrl === '' && $allowedOriginsRaw === ''))) ? "{$reqProto}://{$reqHost}" : '';

    $allowedOrigins = [];
    foreach (array_merge([$reqBaseUrl, $frontendUrl], explode(',', $allowedOriginsRaw)) as $item) {
        $item = rtrim(trim($item), '/');
        if ($item !== '' && $item !== '*') {
            $lowerItem = strtolower($item);
            $allowedOrigins[] = $lowerItem;
            $parsed = parse_url($lowerItem);
            if (!empty($parsed['scheme']) && !empty($parsed['host']) && !in_array($parsed['host'], ['localhost', '127.0.0.1'], true) && !filter_var($parsed['host'], FILTER_VALIDATE_IP)) {
                $rootHost = preg_replace('/^(www|app|pay|portal)\./i', '', $parsed['host']);
                $port = !empty($parsed['port']) ? (':' . $parsed['port']) : '';
                foreach ([$rootHost, "www.{$rootHost}", "app.{$rootHost}", "pay.{$rootHost}", "portal.{$rootHost}"] as $subHost) {
                    $allowedOrigins[] = "{$parsed['scheme']}://{$subHost}{$port}";
                    if ($parsed['scheme'] === 'http' && $port === '') {
                        $allowedOrigins[] = "https://{$subHost}";
                    }
                }
            }
        }
    }
    if ($appEnv !== 'production') {
        $allowedOrigins = array_merge($allowedOrigins, ['http://localhost:4001', 'http://127.0.0.1:4001', 'http://localhost:5173']);
    }
    $allowedOrigins = array_values(array_unique($allowedOrigins));

    $origin = rtrim(trim($_SERVER['HTTP_ORIGIN'] ?? ''), '/');
    if ($origin !== '' && in_array(strtolower($origin), $allowedOrigins, true)) {
        header("Access-Control-Allow-Origin: {$origin}");
        header('Vary: Origin');
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Max-Age: 86400');
    }

    // Access-Control headers are received during OPTIONS requests
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, Accept, Origin, X-Tenant-Id');
        exit(0);
    }
}
