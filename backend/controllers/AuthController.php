<?php
/**
 * Mugdho ISP SaaS - Authentication Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/JWT.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/RateLimiter.php';
require_once __DIR__ . '/../lib/TokenRevocationService.php';

class AuthController {
    private const ACCESS_TOKEN_TTL = 900;     // 15 minutes
    private const REFRESH_TOKEN_TTL = 604800; // 7 days

    private static function isHttpsRequest(): bool {
        return (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https')
            || (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (!empty($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);
    }

    private static function isMobileTokenClient(array $data = []): bool {
        if (!empty($data['return_tokens']) || !empty($data['returnTokens'])) {
            return true;
        }
        $clientType = strtolower((string)($_SERVER['HTTP_X_CLIENT_TYPE'] ?? ''));
        return $clientType === 'mobile' || $clientType === 'android' || $clientType === 'ios';
    }

    private static function issueSessionCookies(array $payload, bool $isCustomer = false): array {
        $accessToken = JWT::encode($payload, self::ACCESS_TOKEN_TTL);
        $refreshToken = bin2hex(random_bytes(32));
        TokenRevocationService::storeRefreshToken($refreshToken, [
            'payload' => $payload,
            'is_customer' => $isCustomer,
            'issued_at' => time(),
        ], self::REFRESH_TOKEN_TTL);

        $secure = self::isHttpsRequest();
        setcookie('access_token', $accessToken, [
            'expires' => time() + self::ACCESS_TOKEN_TTL,
            'path' => '/',
            'httponly' => true,
            'secure' => $secure,
            'samesite' => 'Lax',
        ]);
        setcookie('refresh_token', $refreshToken, [
            'expires' => time() + self::REFRESH_TOKEN_TTL,
            'path' => '/',
            'httponly' => true,
            'secure' => $secure,
            'samesite' => 'Lax',
        ]);

        return [
            'access_token' => $accessToken,
            'refresh_token' => $refreshToken,
            'expires_in' => self::ACCESS_TOKEN_TTL,
        ];
    }

    private static function clearSessionCookies(): void {
        $secure = self::isHttpsRequest();
        setcookie('access_token', '', [
            'expires' => time() - 3600,
            'path' => '/',
            'httponly' => true,
            'secure' => $secure,
            'samesite' => 'Lax',
        ]);
        setcookie('refresh_token', '', [
            'expires' => time() - 3600,
            'path' => '/',
            'httponly' => true,
            'secure' => $secure,
            'samesite' => 'Lax',
        ]);
    }

    public static function refresh(): void {
        RateLimiter::enforce('auth_refresh_v2', RateLimiter::getClientIp(), 120, 300);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $cookieToken = trim((string)($_COOKIE['refresh_token'] ?? ''));
        $bodyToken = trim((string)($data['refresh_token'] ?? $data['refreshToken'] ?? ($_SERVER['HTTP_X_REFRESH_TOKEN'] ?? '')));
        $refreshToken = $cookieToken !== '' ? $cookieToken : $bodyToken;

        if ($refreshToken === '') {
            self::clearSessionCookies();
            Response::error('Refresh token missing', 401);
        }

        $record = TokenRevocationService::consumeRefreshToken($refreshToken);
        if (!$record || empty($record['payload']) || empty($record['payload']['user_id'])) {
            self::clearSessionCookies();
            Response::error('Invalid or expired refresh token', 401);
        }

        $payload = $record['payload'];
        $isCustomer = !empty($record['is_customer']) || (($payload['user_type'] ?? '') === 'customer');
        $db = Database::getConnection();

        if ($isCustomer) {
            $cid = $payload['customer_id'] ?? $payload['user_id'];
            $stmt = $db->prepare("SELECT customer_id, tenant_id FROM customers WHERE customer_id = :id AND status != 'cancelled' LIMIT 1");
            $stmt->execute(['id' => $cid]);
            $custRow = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$custRow) {
                self::clearSessionCookies();
                Response::error('Account inactive', 401);
            }
            if (!empty($custRow['tenant_id'])) {
                require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
                $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$custRow['tenant_id']);
                if (!empty($ts['isSuspended'])) {
                    self::clearSessionCookies();
                    Response::error("Your ISP's customer portal is temporarily unavailable.", 403);
                }
            }
        } else {
            $refreshIssuedAt = (int)($record['issued_at'] ?? ($payload['iat'] ?? 0));
            $stmt = $db->prepare("SELECT user_id, tenant_id, role, email, username, first_name, last_name, role_level, hierarchy_path, UNIX_TIMESTAMP(password_changed_at) AS password_changed_epoch FROM users WHERE user_id = :id AND status = 'active' LIMIT 1");
            $stmt->execute(['id' => $payload['user_id']]);
            $uRow = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$uRow) {
                self::clearSessionCookies();
                Response::error('Account inactive', 401);
            }
            if (!empty($uRow['password_changed_epoch']) && $refreshIssuedAt < (int)$uRow['password_changed_epoch']) {
                self::clearSessionCookies();
                Response::error('Session expired due to password change. Please log in again.', 401);
            }
            $uRole = strtolower(trim((string)($uRow['role'] ?? '')));
            if (!empty($uRow['tenant_id']) && !in_array($uRole, ['saas_admin', 'super_admin', 'saas_staff'], true)) {
                require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
                $ts = TenantBillingGuardService::syncTenantExpiryState($db, (int)$uRow['tenant_id']);
                if (!empty($ts['isSuspended']) && !TenantBillingGuardService::isIspAdminRole($uRole)) {
                    self::clearSessionCookies();
                    Response::error("Your ISP organization's subscription has expired. Please contact your ISP Administrator.", 403);
                }
            }
            if (empty($payload['impersonated'])) {
                $payload['tenant_id'] = $uRow['tenant_id'] !== null ? (string)$uRow['tenant_id'] : null;
                $payload['role'] = $uRow['role'];
                $payload['role_code'] = $uRow['role'];
                $payload['email'] = $uRow['email'];
                $payload['username'] = $uRow['username'];
                $payload['user_type'] = (in_array($uRole, ['saas_admin', 'super_admin'], true) || ($uRole === 'saas_staff' && empty($uRow['tenant_id']))) ? 'saas' : 'isp';
            }
        }

        // Rotate refresh & access tokens cleanly
        $tokens = self::issueSessionCookies($payload, $isCustomer);

        $resp = [
            'success' => true,
            'authenticated' => true,
        ];
        if (self::isMobileTokenClient($data) || $bodyToken !== '') {
            $resp['access_token'] = $tokens['access_token'];
            $resp['refresh_token'] = $tokens['refresh_token'];
            $resp['expires_in'] = $tokens['expires_in'];
        }
        Response::json($resp);
    }

    public static function logout(): void {
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $accessToken = AuthMiddleware::getRequestToken();
        if ($accessToken) {
            $payload = JWT::decode($accessToken);
            if ($payload && !empty($payload['jti']) && !empty($payload['exp'])) {
                $ttl = max(1, (int)$payload['exp'] - time());
                TokenRevocationService::revokeJti((string)$payload['jti'], $ttl);
            }
        }

        $refreshToken = trim((string)($_COOKIE['refresh_token'] ?? ($data['refresh_token'] ?? $data['refreshToken'] ?? '')));
        if ($refreshToken !== '') {
            TokenRevocationService::revokeRefreshToken($refreshToken);
        }

        self::clearSessionCookies();

        Response::json([
            'success' => true,
            'message' => 'Logged out successfully',
        ]);
    }

    public static function login(): void {
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $login = trim($data['login'] ?? $data['email'] ?? $data['username'] ?? '');
        $password = (string)($data['password'] ?? '');

        if (empty($login) || empty($password)) {
            Response::error('Email/username and password are required', 400);
        }

        $clientIp = RateLimiter::getClientIp();
        $acctKey = $clientIp . ':' . strtolower($login);
        RateLimiter::enforce('auth_login_flood_v2', $clientIp, 120, 300);
        RateLimiter::checkOnly('auth_login_fail_ip_v2', $clientIp, 30, 300);
        RateLimiter::checkOnly('auth_login_fail_acct_v2', $acctKey, 10, 300);

        try {
            $db = Database::getConnection();
            $stmt = $db->prepare("SELECT * FROM users WHERE (email = :login1 OR username = :login2) LIMIT 1");
            $stmt->execute(['login1' => $login, 'login2' => $login]);
            $user = $stmt->fetch();
        } catch (Throwable $e) {
            error_log("AuthController error: " . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }

        if (!$user) {
            RateLimiter::hit('auth_login_fail_ip_v2', $clientIp, 300);
            RateLimiter::hit('auth_login_fail_acct_v2', $acctKey, 300);
            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => 1,
                    'user_id' => null,
                    'log_type' => 'security',
                    'action' => 'failed_login',
                    'module' => 'auth',
                    'description' => "Failed login attempt for unknown identifier '{$login}'",
                    'metadata' => ['portal' => 'web', 'login' => $login],
                ]);
            } catch (Throwable $ignored) {}
            Response::error('Invalid login credentials', 401);
        }

        // Check account active status
        if (($user['status'] ?? 'active') !== 'active') {
            Response::error('This account is ' . htmlspecialchars($user['status']) . '. Please contact your administrator.', 403);
        }

        // Verify password strictly against bcrypt/argon2 hash (no plaintext or demo fallbacks)
        if (empty($user['password_hash']) || !password_verify($password, (string)$user['password_hash'])) {
            RateLimiter::hit('auth_login_fail_ip_v2', $clientIp, 300);
            RateLimiter::hit('auth_login_fail_acct_v2', $acctKey, 300);
            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $user['tenant_id'] ? (int)$user['tenant_id'] : 1,
                    'user_id' => (int)$user['user_id'],
                    'log_type' => 'security',
                    'action' => 'failed_login',
                    'module' => 'auth',
                    'description' => "Failed login attempt (wrong password) for user {$user['username']}",
                    'metadata' => ['portal' => 'web', 'login' => $login],
                ]);
            } catch (Throwable $ignored) {}
            Response::error('Invalid login credentials', 401);
        }

        // Determine user_type
        $userType = 'isp';
        if ($user['role'] === 'saas_admin' || empty($user['tenant_id'])) {
            $userType = 'saas';
        }

        // Enforce Tenant Subscription Expiry (10th of next month rule)
        $tenantState = ['isSuspended' => false, 'status' => 'active', 'expiresAt' => null];
        if ($userType !== 'saas' && !empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            $tenantState = TenantBillingGuardService::syncTenantExpiryState($db, (int)$user['tenant_id']);
            if (!empty($tenantState['isSuspended']) && !TenantBillingGuardService::isIspAdminRole($user['role'] ?? '')) {
                Response::error("Your organization's subscription has expired. Access is temporarily suspended until your administrator completes billing payment.", 403);
            }
        }

        $payload = [
            'user_id' => (string)$user['user_id'],
            'email' => $user['email'],
            'role_code' => $user['role'],
            'tenant_id' => $user['tenant_id'] ? (string)$user['tenant_id'] : null,
            'user_type' => $userType,
        ];

        $tokens = self::issueSessionCookies($payload, false);
        RateLimiter::reset('auth_login_fail_acct_v2', $acctKey);

        // Update last login
        try {
            $ip = $clientIp ?: ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
            $update = $db->prepare("UPDATE users SET last_login_at = NOW(), last_login_ip = :ip WHERE user_id = :id");
            $update->execute([
                'ip' => $ip,
                'id' => $user['user_id'],
            ]);

            // Record in login_logs
            $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
            $browser = 'Chrome';
            if (str_contains($ua, 'Edg')) $browser = 'Edge';
            elseif (str_contains($ua, 'Firefox')) $browser = 'Firefox';
            elseif (str_contains($ua, 'Safari') && !str_contains($ua, 'Chrome')) $browser = 'Safari';
            elseif (str_contains($ua, 'Opera') || str_contains($ua, 'OPR')) $browser = 'Opera';

            $os = 'Windows';
            if (str_contains($ua, 'Macintosh') || str_contains($ua, 'Mac OS')) $os = 'macOS';
            elseif (str_contains($ua, 'Android')) $os = 'Android';
            elseif (str_contains($ua, 'iPhone') || str_contains($ua, 'iPad')) $os = 'iOS';
            elseif (str_contains($ua, 'Linux')) $os = 'Linux';

            $stmtLog = $db->prepare("INSERT INTO login_logs (user_id, ip, browser, os, method, created_at) VALUES (:uid, :ip, :browser, :os, 'web', NOW())");
            $stmtLog->execute([
                'uid' => $user['user_id'],
                'ip' => $ip,
                'browser' => $browser,
                'os' => $os,
            ]);

            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $user['tenant_id'] ?? 1,
                'user_id' => $user['user_id'],
                'log_type' => 'login',
                'action' => 'user_login',
                'module' => 'auth',
                'description' => "User {$user['username']} logged in via web portal",
                'ip_address' => $ip,
                'browser' => $browser,
                'platform' => $os,
            ]);
        } catch (Throwable $e) {}

        // Resolve assigned server and permissions for user
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        HierarchySecurityService::ensureTenantPermissionsSeeded($db);
        MerchantMfsService::ensureTables($db);
        SaasPermissionService::ensureSchema($db);
        $assignedServer = null;
        if ($userType !== 'saas' && !in_array(strtolower($user['role'] ?? ''), ['admin', 'isp_admin', 'manager', 'saas_admin'], true)) {
            $assignedServer = HierarchySecurityService::getAssignedServer((int)$user['user_id']);
        }

        $permQuery = $userType === 'saas'
            ? "SELECT permission_code FROM permissions"
            : "SELECT permission_code FROM permissions WHERE COALESCE(category, '') != 'saas' AND permission_code NOT LIKE 'saas_%'";
        $permCodesStmt = $db->query($permQuery);
        $allPermCodes = $permCodesStmt ? $permCodesStmt->fetchAll(PDO::FETCH_COLUMN) : [];
        $permissions = [];
        foreach ($allPermCodes as $pCode) {
            $permissions[$pCode] = HierarchySecurityService::hasPermission((int)$user['user_id'], $pCode);
        }

        require_once __DIR__ . '/TenantsController.php';
        $featureFlags = !empty($user['tenant_id'])
            ? TenantsController::getTenantFeatureFlags($db, (int)$user['tenant_id'])
            : null;
        $hotspotEnabled = $featureFlags ? (bool)$featureFlags['hotspotEnabled'] : false;

        require_once __DIR__ . '/../lib/MobileAppsService.php';
        MobileAppsService::recordFromHeaders($db, $user);

        $resp = [
            'authenticated' => true,
            'user' => [
                'user_id' => (string)$user['user_id'],
                'email' => $user['email'],
                'first_name' => $user['first_name'],
                'last_name' => $user['last_name'],
                'tenant_id' => $user['tenant_id'] ? (string)$user['tenant_id'] : null,
                'user_type' => $userType,
                'role_code' => $user['role'],
                'assigned_server_id' => $assignedServer ? $assignedServer['id'] : null,
                'assigned_server_name' => $assignedServer ? $assignedServer['name'] : null,
                'permissions' => $permissions,
                'hotspot_enabled' => $hotspotEnabled,
                'feature_flags' => $featureFlags,
                'tenant_suspended' => !empty($tenantState['isSuspended']),
                'tenant_status' => $tenantState['status'] ?? 'active',
                'tenant_expires_at' => $tenantState['expiresAt'] ?? null,
            ],
            'redirect_url' => $userType === 'saas'
                ? '/saas/dashboard'
                : (!empty($tenantState['isSuspended']) ? '/dashboard/subscription' : '/dashboard'),
        ];
        if (self::isMobileTokenClient($data)) {
            $resp['access_token'] = $tokens['access_token'];
            $resp['refresh_token'] = $tokens['refresh_token'];
            $resp['expires_in'] = $tokens['expires_in'];
        }
        Response::json($resp);
    }

    public static function customerLogin(): void {
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $login = trim($data['login'] ?? '');
        $phone = trim($data['phone'] ?? $data['password'] ?? '');

        if (empty($login) || empty($phone)) {
            Response::error('Customer ID/email and mobile number or password are required', 400);
        }

        $clientIp = RateLimiter::getClientIp();
        $acctKey = $clientIp . ':' . strtolower($login);
        RateLimiter::enforce('cust_login_flood_v2', $clientIp, 120, 300);
        RateLimiter::checkOnly('cust_login_fail_ip_v2', $clientIp, 30, 300);
        RateLimiter::checkOnly('cust_login_fail_acct_v2', $acctKey, 10, 300);

        $db = Database::getConnection();
        $tenantIdHint = !empty($data['tenant_id']) ? (int)$data['tenant_id'] : (!empty($data['tenantId']) ? (int)$data['tenantId'] : 0);

        // Support login by customer_code, email, phone, OR PPPoE username; prevent cross-tenant collisions
        $sql = "
            SELECT c.*, na.username as pppoe_username, na.password as pppoe_password 
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE (c.customer_code = :l1 OR c.email = :l2 OR c.phone = :l3 OR na.username = :l4) 
              AND c.status != 'cancelled'";
        $params = [
            'l1' => $login,
            'l2' => $login,
            'l3' => $login,
            'l4' => $login,
        ];
        if ($tenantIdHint > 0) {
            $sql .= " AND c.tenant_id = :tid";
            $params['tid'] = $tenantIdHint;
        }
        $sql .= " LIMIT 5";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $candidates = $stmt->fetchAll();

        if (empty($candidates)) {
            RateLimiter::hit('cust_login_fail_ip_v2', $clientIp, 300);
            RateLimiter::hit('cust_login_fail_acct_v2', $acctKey, 300);
            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => $tenantIdHint > 0 ? $tenantIdHint : 1,
                    'user_id' => null,
                    'log_type' => 'security',
                    'action' => 'failed_login',
                    'module' => 'auth',
                    'description' => "Failed customer portal login for unknown identifier '{$login}'",
                    'metadata' => ['portal' => 'customer', 'login' => $login],
                ]);
            } catch (Throwable $ignored) {}
            Response::error('Invalid mobile number or password', 401);
        }

        // Verify credentials across candidate rows to detect cross-tenant ambiguity safely
        $cleanInputPhone = preg_replace('/[^\d]/', '', $phone);
        $matchedCustomers = [];
        foreach ($candidates as $cand) {
            $cleanDbPhone = preg_replace('/[^\d]/', '', $cand['phone'] ?? '');
            $isPhoneMatch = strlen($cleanInputPhone) >= 10 && strlen($cleanDbPhone) >= 10 && hash_equals(substr($cleanDbPhone, -10), substr($cleanInputPhone, -10));
            $pppoePass = (string)($cand['pppoe_password'] ?? '');
            $isPppoePasswordMatch = $pppoePass !== '' && hash_equals($pppoePass, $phone);
            if ($isPhoneMatch || $isPppoePasswordMatch) {
                $matchedCustomers[] = $cand;
            }
        }

        if (count($matchedCustomers) > 1) {
            $distinctTenants = array_unique(array_map(fn($c) => (int)($c['tenant_id'] ?? 0), $matchedCustomers));
            if (count($distinctTenants) > 1) {
                Response::error('Multiple accounts match this identifier. Please sign in using your unique Customer ID.', 409);
            }
        }

        $customer = $matchedCustomers[0] ?? null;

        if (!$customer) {
            $firstCandidate = $candidates[0];
            RateLimiter::hit('cust_login_fail_ip_v2', $clientIp, 300);
            RateLimiter::hit('cust_login_fail_acct_v2', $acctKey, 300);
            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                ActivityLogger::log([
                    'tenant_id' => (int)($firstCandidate['tenant_id'] ?? 1),
                    'user_id' => null,
                    'log_type' => 'security',
                    'action' => 'failed_login',
                    'module' => 'auth',
                    'target_id' => (string)$firstCandidate['customer_id'],
                    'target_type' => 'customer',
                    'description' => "Failed customer portal login (wrong credential) for {$firstCandidate['customer_code']}",
                    'metadata' => ['portal' => 'customer', 'login' => $login],
                ]);
            } catch (Throwable $ignored) {}
            Response::error('Invalid mobile number or password', 401);
        }

        if (!empty($customer['tenant_id'])) {
            require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
            $custTenantState = TenantBillingGuardService::syncTenantExpiryState($db, (int)$customer['tenant_id']);
            if (!empty($custTenantState['isSuspended'])) {
                Response::error("Your ISP's customer portal is temporarily unavailable. Please contact your internet service provider.", 403);
            }
            require_once __DIR__ . '/TenantsController.php';
            TenantsController::requireFeature($db, (int)$customer['tenant_id'], 'customer_portal_enabled', true, 'Customer Portal');
        }

        $payload = [
            'user_id' => (string)$customer['customer_id'],
            'customer_id' => (string)$customer['customer_id'],
            'email' => $customer['email'] ?? ($customer['customer_code'] . '@portal.local'),
            'role_code' => 'customer',
            'tenant_id' => (string)$customer['tenant_id'],
            'user_type' => 'customer',
        ];

        $tokens = self::issueSessionCookies($payload, true);
        RateLimiter::reset('cust_login_fail_acct_v2', $acctKey);

        // Fetch company / tenant profile for customer branding
        require_once __DIR__ . '/CompanyProfileController.php';
        CompanyProfileController::ensureLogoColumns($db);
        $tenantId = (int)$customer['tenant_id'];
        $stmtTenant = $db->prepare("SELECT tenant_id, tenant_code, tenant_name, business_email, business_phone, support_phone, business_address, logo_url, logo_dark_url FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmtTenant->execute(['tid' => $tenantId]);
        $tenant = $stmtTenant->fetch();

        $companyInfo = [
            'tenantId' => (string)($tenant['tenant_id'] ?? $tenantId),
            'name' => $tenant['tenant_name'] ?: 'Broadband ISP',
            'logoUrl' => !empty($tenant['logo_url']) ? $tenant['logo_url'] : null,
            'logoDarkUrl' => !empty($tenant['logo_dark_url']) ? $tenant['logo_dark_url'] : null,
            'supportPhone' => $tenant['support_phone'] ?: ($tenant['business_phone'] ?: null),
            'email' => $tenant['business_email'] ?: null,
        ];

        $resp = [
            'authenticated' => true,
            'user' => [
                'user_id' => (string)$customer['customer_id'],
                'email' => $customer['email'] ?? ($customer['customer_code'] . '@customer.local'),
                'first_name' => $customer['full_name'],
                'last_name' => '',
                'tenant_id' => (string)$customer['tenant_id'],
                'user_type' => 'customer',
                'role_code' => 'customer',
                'company' => $companyInfo,
            ],
            'company' => $companyInfo,
            'redirect_url' => '/customer/dashboard',
        ];
        if (self::isMobileTokenClient($data)) {
            $resp['access_token'] = $tokens['access_token'];
            $resp['refresh_token'] = $tokens['refresh_token'];
            $resp['expires_in'] = $tokens['expires_in'];
        }
        require_once __DIR__ . '/../lib/MobileAppsService.php';
        MobileAppsService::recordFromHeaders($db, null, [
            'user_id' => $customer['customer_id'],
            'tenant_id' => $customer['tenant_id'],
            'user_type' => 'customer',
            'user_display' => $customer['full_name'] ?: ($customer['customer_code'] ?? ''),
        ]);
        Response::json($resp);
    }

    public static function me(): void {
        $user = AuthMiddleware::requireAuth();
        $db = Database::getConnection();

        $userType = 'isp';
        if ($user['role'] === 'saas_admin' || empty($user['tenant_id'])) {
            $userType = 'saas';
        } elseif ($user['role'] === 'customer') {
            $userType = 'customer';
        }

        $tenantId = !empty($user['tenant_id']) ? (string)$user['tenant_id'] : null;
        $tenantName = null;
        $tenantLogo = null;
        $tenantLogoDark = null;
        $tenantLogoInvoice = null;
        $tenantLogoHotspot = null;
        $tenantState = ['isSuspended' => false, 'status' => 'active', 'expiresAt' => null];
        $isSaasImpersonating = !empty($user['impersonated']) && in_array(
            strtolower(trim((string)($user['impersonated_by_role'] ?? ''))),
            ['saas_admin', 'super_admin', 'saas_staff'],
            true
        );
        if ($tenantId) {
            if ($userType !== 'saas' && !$isSaasImpersonating) {
                require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
                $tenantState = TenantBillingGuardService::syncTenantExpiryState($db, (int)$tenantId);
            }
            require_once __DIR__ . '/CompanyProfileController.php';
            CompanyProfileController::ensureLogoColumns($db);
            $tStmt = $db->prepare("SELECT tenant_name, logo_url, logo_dark_url, logo_invoice_url, logo_hotspot_url, status FROM tenants WHERE tenant_id = :tid LIMIT 1");
            $tStmt->execute(['tid' => $tenantId]);
            $tRow = $tStmt->fetch(PDO::FETCH_ASSOC);
            if ($tRow) {
                $tenantName = $tRow['tenant_name'];
                $tenantLogo = $tRow['logo_url'];
                $tenantLogoDark = $tRow['logo_dark_url'] ?? null;
                $tenantLogoInvoice = $tRow['logo_invoice_url'] ?? null;
                $tenantLogoHotspot = $tRow['logo_hotspot_url'] ?? null;
                if (!$isSaasImpersonating && in_array(strtolower((string)$tRow['status']), ['suspended', 'expired', 'terminated'], true)) {
                    $tenantState['isSuspended'] = true;
                    $tenantState['status'] = strtolower((string)$tRow['status']);
                }
            }
        }

        require_once __DIR__ . '/TenantsController.php';
        $effectiveTid = AuthMiddleware::getTenantId() ?? ($tenantId ? (int)$tenantId : null);
        $featureFlags = $effectiveTid
            ? TenantsController::getTenantFeatureFlags($db, (int)$effectiveTid)
            : null;
        $hotspotEnabled = $featureFlags ? (bool)$featureFlags['hotspotEnabled'] : false;

        // Customer portal tokens map user_id to customer_id, so never look up staff users/wallets/permissions!
        if ($userType === 'customer') {
            Response::json([
                'user_id' => (string)$user['user_id'],
                'customer_id' => (string)($user['customer_id'] ?? $user['user_id']),
                'tenant_id' => $tenantId,
                'tenant_name' => $tenantName,
                'tenant_logo' => $tenantLogo,
                'tenant_logo_dark' => $tenantLogoDark,
                'tenant_logo_invoice' => $tenantLogoInvoice,
                'tenant_logo_hotspot' => $tenantLogoHotspot,
                'user_type' => 'customer',
                'role_code' => 'customer',
                'role' => 'customer',
                'role_level' => 0,
                'hierarchy_level' => 0,
                'hierarchy_path' => null,
                'parent_id' => null,
                'balance' => 0.00,
                'first_name' => $user['first_name'],
                'last_name' => $user['last_name'] ?? '',
                'email' => $user['email'],
                'username' => $user['username'] ?? '',
                'assigned_server_id' => null,
                'assigned_server_name' => null,
                'permissions' => (object)[],
                'hotspot_enabled' => $hotspotEnabled,
                'feature_flags' => $featureFlags,
                'impersonated' => false,
                'impersonated_by' => null,
                'impersonated_by_role' => null,
                'impersonated_by_email' => null,
            ]);
            return;
        }

        // Calculate balance from wallets table (primary) or reseller_ledger with auto self-healing
        $balance = 0.00;
        $balanceUserId = (!empty($user['user_id']) && !empty($user['tenant_id'])) ? (int)$user['user_id'] : 0;
        $balanceTenantId = !empty($user['tenant_id']) ? (int)$user['tenant_id'] : 0;
        if ($balanceUserId <= 0 && $userType === 'saas' && !empty($effectiveTid)) {
            $admStmt = $db->prepare("SELECT user_id FROM users WHERE tenant_id = :tid AND LOWER(role) IN ('admin', 'isp_admin', 'tenant_admin') AND status = 'active' ORDER BY user_id ASC LIMIT 1");
            $admStmt->execute(['tid' => (int)$effectiveTid]);
            $admUid = $admStmt->fetchColumn();
            $admStmt->closeCursor();
            if ($admUid !== false) {
                $balanceUserId = (int)$admUid;
                $balanceTenantId = (int)$effectiveTid;
            }
        }
        if ($balanceUserId > 0 && $balanceTenantId > 0) {
            $uid = $balanceUserId;
            $stmt = $db->prepare("SELECT balance FROM wallets WHERE user_id = :uid LIMIT 1");
            $stmt->execute(['uid' => $uid]);
            $wBal = $stmt->fetchColumn();
            $stmt->closeCursor();

            $stmtLedger = $db->prepare("SELECT COALESCE(SUM(credit - debit), 0) as balance FROM reseller_ledger WHERE user_id = :uid");
            $stmtLedger->execute(['uid' => $uid]);
            $lBal = (float)($stmtLedger->fetchColumn() ?: 0.00);

            if ($wBal !== false) {
                $walletBal = (float)$wBal;
                // If wallet is at 0.00 but ledger has credit, heal wallet to match
                if ($walletBal == 0.00 && $lBal != 0.00) {
                    $balance = $lBal;
                    $db->prepare("UPDATE wallets SET balance = :bal, updated_at = NOW() WHERE user_id = :uid")
                       ->execute(['bal' => $balance, 'uid' => $uid]);
                } else {
                    $balance = $walletBal;
                }
            } else {
                $balance = $lBal;
                require_once __DIR__ . '/../lib/WalletLedgerService.php';
                WalletLedgerService::ensureWallet($uid, $balanceTenantId);
                $db->prepare("UPDATE wallets SET balance = :bal, updated_at = NOW() WHERE user_id = :uid")
                   ->execute(['bal' => $balance, 'uid' => $uid]);
            }
        }

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        require_once __DIR__ . '/../lib/MerchantMfsService.php';
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        HierarchySecurityService::ensureTenantPermissionsSeeded($db);
        MerchantMfsService::ensureTables($db);
        SaasPermissionService::ensureSchema($db);
        $uid = (int)$user['user_id'];
        $role = $user['role'] ?? '';
        $level = HierarchySecurityService::getHierarchyLevel($role);

        // Fetch all granular action permissions from permissions table
        $permQuery = $userType === 'saas'
            ? "SELECT permission_code FROM permissions"
            : "SELECT permission_code FROM permissions WHERE COALESCE(category, '') != 'saas' AND permission_code NOT LIKE 'saas_%'";
        $permCodesStmt = $db->query($permQuery);
        $allPermCodes = $permCodesStmt ? $permCodesStmt->fetchAll(PDO::FETCH_COLUMN) : [];
        if (empty($allPermCodes)) {
            $allPermCodes = [
                'can_create_customer',
                'can_edit_customer',
                'can_delete_customer',
                'can_view_invoice',
                'can_recharge',
                'can_partial_renew',
                'can_manage_sub_tier',
                'can_assign_package',
                'can_transfer_balance'
            ];
        }
        $permissions = [];
        foreach ($allPermCodes as $pCode) {
            $permissions[$pCode] = HierarchySecurityService::hasPermission($uid, $pCode);
        }

        // Fetch hierarchy_path and parent_id
        $hStmt = $db->prepare("SELECT hierarchy_path, parent_id FROM users WHERE user_id = :uid LIMIT 1");
        $hStmt->execute(['uid' => $uid]);
        $hRow = $hStmt->fetch(PDO::FETCH_ASSOC);
        $hStmt->closeCursor();

        // Resolve assigned server for non-admin downlines
        $assignedServer = null;
        if ($level > 0) {
            $assignedServer = HierarchySecurityService::getAssignedServer($uid);
        }

        $isImpersonated = !empty($user['impersonated']);
        $isBalanceHidden = !empty($permissions['hide_dashboard_balance']) && !$isImpersonated;

        Response::json([
            'user_id' => (string)$user['user_id'],
            'tenant_id' => $tenantId,
            'tenant_name' => $tenantName,
            'tenant_logo' => $tenantLogo,
            'tenant_logo_dark' => $tenantLogoDark,
            'tenant_logo_invoice' => $tenantLogoInvoice,
            'tenant_logo_hotspot' => $tenantLogoHotspot,
            'user_type' => $userType,
            'role_code' => $user['role'],
            'role' => $user['role'],
            'role_level' => (int)($user['role_level'] ?? 100),
            'hierarchy_level' => $level,
            'hierarchy_path' => $hRow['hierarchy_path'] ?? "/{$uid}/",
            'parent_id' => $hRow['parent_id'] ?? null,
            'balance' => $isBalanceHidden ? 0.0 : $balance,
            'balance_hidden' => $isBalanceHidden,
            'first_name' => $user['first_name'],
            'last_name' => $user['last_name'],
            'email' => $user['email'],
            'username' => $user['username'] ?? '',
            'assigned_server_id' => $assignedServer ? $assignedServer['id'] : null,
            'assigned_server_name' => $assignedServer ? $assignedServer['name'] : null,
            'permissions' => $permissions,
            'hotspot_enabled' => $hotspotEnabled,
            'feature_flags' => $featureFlags,
            'tenant_suspended' => !empty($tenantState['isSuspended']),
            'tenant_status' => $tenantState['status'] ?? 'active',
            'tenant_expires_at' => $tenantState['expiresAt'] ?? null,
            'impersonated' => !empty($user['impersonated']),
            'impersonated_by' => $user['impersonated_by'] ?? null,
            'impersonated_by_role' => $user['impersonated_by_role'] ?? null,
            'impersonated_by_email' => $user['impersonated_by_email'] ?? null,
        ]);
    }

    public static function updateProfile(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Customer accounts cannot modify staff profile', 403);
        }
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $db = Database::getConnection();

        $userId = (int)$user['user_id'];
        $firstName = trim($data['first_name'] ?? $data['firstName'] ?? '');
        $lastName = trim($data['last_name'] ?? $data['lastName'] ?? '');
        $fullName = trim($data['full_name'] ?? $data['fullName'] ?? $data['name'] ?? '');

        if (!empty($fullName) && empty($firstName) && empty($lastName)) {
            $parts = explode(' ', $fullName, 2);
            $firstName = $parts[0];
            $lastName = $parts[1] ?? '';
        }

        if (empty($firstName)) {
            Response::error('First name or full name is required', 400);
        }

        $email = isset($data['email']) ? trim($data['email']) : null;
        $phone = isset($data['phone']) ? trim($data['phone']) : null;

        if ($email !== null && $email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Invalid email address format', 400);
        }

        // If email is changing, ensure uniqueness
        if (!empty($email) && $email !== $user['email']) {
            $checkStmt = $db->prepare("SELECT user_id FROM users WHERE email = :email AND user_id != :uid LIMIT 1");
            $checkStmt->execute(['email' => $email, 'uid' => $userId]);
            if ($checkStmt->fetch()) {
                Response::error('Email is already registered by another user', 409);
            }
        }

        $fields = ["first_name = :fn", "last_name = :ln"];
        $params = [
            'fn' => $firstName,
            'ln' => $lastName,
            'uid' => $userId,
        ];

        if ($email !== null && $email !== '') {
            $fields[] = "email = :email";
            $params['email'] = $email;
        }
        if ($phone !== null) {
            $fields[] = "phone = :phone";
            $params['phone'] = $phone;
        }

        $sql = "UPDATE users SET " . implode(', ', $fields) . ", updated_at = NOW() WHERE user_id = :uid";
        $stmt = $db->prepare($sql);
        $stmt->execute($params);

        // Fetch refreshed user
        $fetchStmt = $db->prepare("SELECT user_id, tenant_id, email, username, first_name, last_name, phone, role FROM users WHERE user_id = :uid LIMIT 1");
        $fetchStmt->execute(['uid' => $userId]);
        $updatedUser = $fetchStmt->fetch();

        Response::json([
            'success' => true,
            'message' => 'Profile updated successfully',
            'user' => [
                'user_id' => (string)$updatedUser['user_id'],
                'tenant_id' => $updatedUser['tenant_id'] ? (string)$updatedUser['tenant_id'] : null,
                'email' => $updatedUser['email'],
                'username' => $updatedUser['username'],
                'first_name' => $updatedUser['first_name'],
                'last_name' => $updatedUser['last_name'],
                'phone' => $updatedUser['phone'],
                'role_code' => $updatedUser['role'],
            ]
        ]);
    }

    public static function changePassword(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Customer accounts cannot change staff password', 403);
        }
        RateLimiter::enforce('auth_change_pw', (string)$user['user_id'], 5, 300);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $currentPassword = (string)($data['current_password'] ?? '');
        $newPassword = (string)($data['new_password'] ?? '');

        if (empty($newPassword) || strlen($newPassword) < 8) {
            Response::error('New password must be at least 8 characters long', 400);
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT user_id, tenant_id, email, role, password_hash FROM users WHERE user_id = :id LIMIT 1");
        $stmt->execute(['id' => $user['user_id']]);
        $row = $stmt->fetch();

        if (!$row) {
            Response::error('User not found', 404);
        }

        if (empty($row['password_hash']) || !password_verify($currentPassword, (string)$row['password_hash'])) {
            Response::error('Current password is incorrect', 400);
        }

        $hash = password_hash($newPassword, PASSWORD_BCRYPT);
        $update = $db->prepare("UPDATE users SET password_hash = :hash, password_changed_at = NOW(), updated_at = NOW() WHERE user_id = :id");
        $update->execute(['hash' => $hash, 'id' => $user['user_id']]);

        // Revoke current token JTI and re-issue fresh session cookies so only this session remains valid
        $curToken = AuthMiddleware::getRequestToken();
        if ($curToken) {
            $curPayload = JWT::decode($curToken);
            if ($curPayload && !empty($curPayload['jti'])) {
                TokenRevocationService::revokeJti((string)$curPayload['jti'], (int)($curPayload['exp'] ?? (time() + 3600)));
            }
        }
        if (!empty($_COOKIE['refresh_token'])) {
            TokenRevocationService::revokeRefreshToken((string)$_COOKIE['refresh_token']);
        }

        $userType = !empty($row['tenant_id']) ? 'isp' : 'saas';
        self::issueSessionCookies([
            'user_id' => (string)$row['user_id'],
            'email' => $row['email'],
            'role_code' => $row['role'],
            'tenant_id' => $row['tenant_id'] ? (string)$row['tenant_id'] : null,
            'user_type' => $userType,
        ], false);

        Response::json([
            'success' => true,
            'message' => 'Password updated successfully',
        ]);
    }

    public static function canImpersonate(string $targetUserId): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $allowed = HierarchySecurityService::canImpersonateUser($user, (int)$targetUserId);
        Response::json(['allowed' => $allowed]);
    }

    public static function canImpersonateBatch(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';

        $rawIds = $_GET['ids'] ?? '';
        if (empty($rawIds)) {
            Response::json(['allowed' => (object)[]]);
            return;
        }

        $idList = array_filter(array_map('trim', explode(',', (string)$rawIds)));
        $allowedMap = [];

        foreach ($idList as $idStr) {
            $tId = (int)$idStr;
            if ($tId > 0) {
                $allowedMap[(string)$tId] = HierarchySecurityService::canImpersonateUser($user, $tId);
            }
        }

        Response::json(['allowed' => (object)$allowedMap]);
    }

    private static function buildSwitchUserResponse(array $userRow, ?array $impersonator = null): array {
        $userType = !empty($userRow['tenant_id']) ? 'isp' : 'saas';
        return [
            'user_id' => (string)$userRow['user_id'],
            'email' => $userRow['email'] ?? '',
            'username' => $userRow['username'] ?? '',
            'first_name' => $userRow['first_name'] ?? '',
            'last_name' => $userRow['last_name'] ?? '',
            'tenant_id' => !empty($userRow['tenant_id']) ? (string)$userRow['tenant_id'] : null,
            'user_type' => $userType,
            'role_code' => $userRow['role'],
            'role' => $userRow['role'],
            'impersonated' => $impersonator !== null,
            'impersonated_by' => $impersonator ? (string)$impersonator['user_id'] : null,
            'impersonated_by_role' => $impersonator['role'] ?? null,
            'impersonated_by_email' => $impersonator['email'] ?? null,
        ];
    }

    public static function impersonate(string $targetUserId): void {
        $currentUser = AuthMiddleware::requireAuth();
        $targetId = (int)$targetUserId;

        if (!empty($currentUser['impersonated'])) {
            Response::error('Cannot switch accounts while currently impersonating. Please exit impersonation first.', 400);
        }

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        if (!HierarchySecurityService::canImpersonateUser($currentUser, $targetId)) {
            Response::error('Permission denied to impersonate this user', 403);
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT * FROM users WHERE user_id = :id AND status = 'active' LIMIT 1");
        $stmt->execute(['id' => $targetId]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            Response::error('Target user not found or is inactive', 404);
        }

        $userType = $targetUser['tenant_id'] ? 'isp' : 'saas';
        $payload = [
            'user_id' => (string)$targetUser['user_id'],
            'email' => $targetUser['email'],
            'role_code' => $targetUser['role'],
            'tenant_id' => $targetUser['tenant_id'] ? (string)$targetUser['tenant_id'] : null,
            'user_type' => $userType,
            'impersonated' => true,
            'impersonated_by' => (string)$currentUser['user_id'],
            'impersonated_by_role' => $currentUser['role'],
            'impersonated_by_email' => $currentUser['email'],
        ];

        self::issueSessionCookies($payload, false);

        Response::json([
            'authenticated' => true,
            'redirect_url' => $userType === 'saas' ? '/saas/dashboard' : '/dashboard',
            'user' => self::buildSwitchUserResponse($targetUser, $currentUser),
        ]);
    }

    public static function exitImpersonate(): void {
        $currentUser = AuthMiddleware::requireAuth();
        if (empty($currentUser['impersonated']) || empty($currentUser['impersonated_by'])) {
            Response::error('Not currently impersonating', 400);
        }

        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT * FROM users WHERE user_id = :id LIMIT 1");
        $stmt->execute(['id' => $currentUser['impersonated_by']]);
        $originalUser = $stmt->fetch();

        if (!$originalUser) {
            Response::error('Original user not found', 404);
        }

        $userType = $originalUser['tenant_id'] ? 'isp' : 'saas';
        $payload = [
            'user_id' => (string)$originalUser['user_id'],
            'email' => $originalUser['email'],
            'role_code' => $originalUser['role'],
            'tenant_id' => $originalUser['tenant_id'] ? (string)$originalUser['tenant_id'] : null,
            'user_type' => $userType,
        ];

        self::issueSessionCookies($payload, false);

        Response::json([
            'authenticated' => true,
            'redirect_url' => $userType === 'saas' ? '/saas/dashboard' : '/dashboard',
            'user' => self::buildSwitchUserResponse($originalUser),
        ]);
    }
}
