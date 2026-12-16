<?php
/**
 * Authentication and Tenant Isolation Middleware
 */

require_once __DIR__ . '/JWT.php';
require_once __DIR__ . '/Response.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/TokenRevocationService.php';

class AuthMiddleware {
    private static ?array $currentUser = null;

    public static function getCachedUser(): ?array {
        return self::$currentUser;
    }

    public static function getUser(): ?array {
        if (self::$currentUser !== null) {
            return self::$currentUser;
        }

        $token = self::getBearerToken();
        if (!$token) {
            return null;
        }

        $payload = JWT::decode($token);
        if (!$payload || empty($payload['user_id'])) {
            return null;
        }

        if (!empty($payload['jti']) && TokenRevocationService::isJtiRevoked((string)$payload['jti'])) {
            return null;
        }

        $db = Database::getConnection();

        // Check if customer portal subscriber token
        if ((!empty($payload['role_code']) && $payload['role_code'] === 'customer') || (!empty($payload['user_type']) && $payload['user_type'] === 'customer')) {
            $cid = $payload['customer_id'] ?? $payload['user_id'];
            $stmtCust = $db->prepare("SELECT customer_id, tenant_id, customer_code, full_name, email, phone, status FROM customers WHERE customer_id = :id AND status != 'cancelled' LIMIT 1");
            $stmtCust->execute(['id' => $cid]);
            $cust = $stmtCust->fetch();
            if (!$cust) {
                return null;
            }
            $user = [
                'user_id' => (string)$cust['customer_id'],
                'customer_id' => (string)$cust['customer_id'],
                'tenant_id' => (string)$cust['tenant_id'],
                'email' => $cust['email'] ?? ($cust['customer_code'] . '@portal.local'),
                'username' => $cust['customer_code'],
                'first_name' => $cust['full_name'],
                'last_name' => '',
                'phone' => $cust['phone'],
                'status' => $cust['status'],
                'role' => 'customer',
                'role_code' => 'customer',
                'user_type' => 'customer',
                'role_level' => 999,
                'parent_id' => null,
            ];
            self::$currentUser = $user;
            return self::$currentUser;
        }

        $stmt = $db->prepare("SELECT user_id, tenant_id, email, username, first_name, last_name, phone, status, role, role_level, parent_id, hierarchy_path, metadata, password_changed_at, UNIX_TIMESTAMP(password_changed_at) AS password_changed_epoch FROM users WHERE user_id = :id AND status = 'active' LIMIT 1");
        $stmt->execute(['id' => $payload['user_id']]);
        $user = $stmt->fetch();

        if (!$user) {
            return null;
        }

        // Invalidate tokens issued prior to a password change/reset using DB-epoch comparison to avoid PHP/MySQL timezone skew
        if (!empty($user['password_changed_epoch']) && !empty($payload['iat'])) {
            if ((int)$payload['iat'] < (int)$user['password_changed_epoch']) {
                return null;
            }
        }

        if (empty($user['hierarchy_path']) || $user['hierarchy_path'] === '/') {
            $user['hierarchy_path'] = "/{$user['user_id']}/";
        }

        $roleLower = strtolower(trim((string)($user['role'] ?? '')));
        if (in_array($roleLower, ['saas_admin', 'super_admin'], true) || ($roleLower === 'saas_staff' && empty($user['tenant_id']))) {
            $user['user_type'] = 'saas';
        } elseif ($roleLower === 'customer') {
            $user['user_type'] = 'customer';
        } else {
            $user['user_type'] = 'isp';
        }

        // Attach impersonation data if present
        if (!empty($payload['impersonated'])) {
            $user['impersonated'] = true;
            $user['impersonated_by'] = $payload['impersonated_by'] ?? null;
            $user['impersonated_by_role'] = $payload['impersonated_by_role'] ?? null;
            $user['impersonated_by_email'] = $payload['impersonated_by_email'] ?? null;
        }

        self::$currentUser = $user;
        return self::$currentUser;
    }

    public static function requireAuth(): array {
        $user = self::getUser();
        if (!$user) {
            Response::json([
                'success' => false,
                'statusCode' => 401,
                'message' => 'Unauthorized: Invalid or expired token',
            ], 401);
        }

        // Enforce Tenant Subscription Expiry across all authenticated endpoints (without affecting MikroTik PPPoE)
        $isSaasImpersonating = !empty($user['impersonated']) && in_array(
            strtolower(trim((string)($user['impersonated_by_role'] ?? ''))),
            ['saas_admin', 'super_admin', 'saas_staff'],
            true
        );
        if (!$isSaasImpersonating && ($user['user_type'] ?? '') !== 'saas' && !empty($user['tenant_id'])) {
            require_once __DIR__ . '/TenantBillingGuardService.php';
            $db = Database::getConnection();
            $tenantState = TenantBillingGuardService::syncTenantExpiryState($db, (int)$user['tenant_id']);

            if (!empty($tenantState['isSuspended'])) {
                if (($user['user_type'] ?? '') === 'customer') {
                    Response::json([
                        'success' => false,
                        'statusCode' => 403,
                        'code' => 'TENANT_SUBSCRIPTION_EXPIRED',
                        'message' => "Your ISP's customer portal is temporarily unavailable. Please contact your internet service provider.",
                    ], 403);
                }

                if (!TenantBillingGuardService::isIspAdminRole($user['role'] ?? '')) {
                    Response::json([
                        'success' => false,
                        'statusCode' => 403,
                        'code' => 'TENANT_SUBSCRIPTION_EXPIRED',
                        'message' => "Your organization's subscription has expired. Access is temporarily suspended until your administrator completes billing payment.",
                    ], 403);
                }

                // ISP Admin: allow ONLY auth/me/logout/refresh and subscription billing payment endpoints
                $rawUri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
                $uri = preg_replace('#^/backend#', '', $rawUri);
                $uri = preg_replace('#^/api/v1#', '', $uri);
                $uri = preg_replace('#^/api#', '', $uri);
                $uri = rtrim($uri, '/') ?: '/';

                $allowedWhenExpired = in_array($uri, [
                    '/auth/me',
                    '/auth/logout',
                    '/auth/refresh',
                    '/tenant/saas-billing/summary',
                    '/tenant/saas-billing/pay-invoice',
                    '/tenant/saas-billing/pay-invoice-from-global',
                    '/payments/simulator/confirm',
                ], true) || preg_match('#^/payments/callback/#', $uri) === 1;

                if (!$allowedWhenExpired) {
                    Response::json([
                        'success' => false,
                        'statusCode' => 403,
                        'code' => 'TENANT_SUBSCRIPTION_EXPIRED',
                        'message' => 'Your subscription has expired. Please complete your billing payment to restore full access.',
                        'redirect_url' => '/dashboard/subscription',
                    ], 403);
                }
            }
        }

        return $user;
    }

    /**
     * Require an authenticated staff/admin/reseller/SaaS session (rejects customer portal tokens).
     */
    public static function requireStaffAuth(): array {
        $user = self::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden: Staff access required', 403);
        }
        return $user;
    }

    public static function getTenantId(): ?string {
        $user = self::getUser();
        $roleLower = $user ? strtolower(trim((string)($user['role'] ?? ''))) : '';
        $isSaasOwner = in_array($roleLower, ['saas_admin', 'super_admin'], true);
        $isSaasStaff = ($roleLower === 'saas_staff' && empty($user['tenant_id']));

        // 1. Strict Tenant User Isolation:
        // If an authenticated user belongs to an ISP/tenant (NOT saas_admin / authorized saas_staff),
        // their tenant_id is STRICTLY derived from their database record.
        if ($user && !$isSaasOwner && !$isSaasStaff) {
            if (!empty($user['tenant_id'])) {
                return (string)$user['tenant_id'];
            }
            return null;
        }

        // 2. SaaS Owner / Authorized SaaS Support context switching:
        if ($user && ($isSaasOwner || $isSaasStaff)) {
            $canSwitch = $isSaasOwner;
            if ($isSaasStaff) {
                require_once __DIR__ . '/SaasPermissionService.php';
                $canSwitch = SaasPermissionService::hasPermission(Database::getConnection(), $user, 'saas_impersonate_tenant');
            }
            if ($canSwitch) {
                if (isset($_GET['tenant_id']) && !empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all') {
                    return (string)$_GET['tenant_id'];
                }
                $headers = function_exists('getallheaders') ? getallheaders() : [];
                $headerTid = $headers['X-Tenant-Id'] ?? $headers['x-tenant-id'] ?? $_SERVER['HTTP_X_TENANT_ID'] ?? null;
                if (!empty($headerTid) && $headerTid !== 'all') {
                    return (string)$headerTid;
                }
            }
            return null; // Global / all tenants in SaaS view
        }

        // 3. Unauthenticated public requests (e.g. public topup / balance lookup):
        // Allow explicit tenant_id from query ONLY if provided
        if (isset($_GET['tenant_id']) && !empty($_GET['tenant_id']) && $_GET['tenant_id'] !== 'all') {
            return (string)$_GET['tenant_id'];
        }

        return null;
    }

    public static function getRequestToken(): ?string {
        return self::getBearerToken();
    }

    private static function getBearerToken(): ?string {
        $headers = function_exists('getallheaders') ? getallheaders() : [];
        if (empty($headers) && function_exists('apache_request_headers')) {
            $headers = apache_request_headers();
        }

        $authHeader = $headers['Authorization'] 
            ?? $headers['authorization'] 
            ?? $_SERVER['HTTP_AUTHORIZATION'] 
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] 
            ?? $_SERVER['AUTHORIZATION'] 
            ?? '';

        if (!empty($authHeader) && preg_match('/Bearer\s+(\S+)/i', $authHeader, $matches)) {
            return $matches[1];
        }

        if (!empty($_COOKIE['access_token'])) {
            return $_COOKIE['access_token'];
        }

        return null;
    }
}

