<?php
/**
 * Mugdho ISP SaaS - SMS Gateway, Templates & Log Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/SmsService.php';

class SmsController {
    private static function requireSmsModule(?string $tenantId, ?PDO $db = null): void {
        if (!empty($tenantId)) {
            require_once __DIR__ . '/TenantsController.php';
            TenantsController::requireFeature($db ?? Database::getConnection(), (int)$tenantId, 'sms_enabled', true, 'SMS');
        }
    }

    public static function getTemplates(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireSmsModule($tenantId ? (string)$tenantId : null, $db);

        $stmt = $db->prepare("SELECT template_key, is_enabled, body FROM sms_templates WHERE tenant_id = :tid");
        $stmt->execute(['tid' => $tenantId]);
        $rows = $stmt->fetchAll();

        $templates = [];
        foreach ($rows as $r) {
            $templates[$r['template_key']] = [
                'enabled' => (bool)$r['is_enabled'],
                'body' => $r['body'],
            ];
        }

        // Defaults if empty
        if (empty($templates)) {
            $templates['CUSTOMER_WELCOME'] = ['enabled' => true, 'body' => 'Welcome to Mugdho. User: {{username}}, Pass: {{password}}'];
            $templates['BILL_GENERATED'] = ['enabled' => true, 'body' => 'Bill of BDT {{amount}} is due on {{due_date}}.'];
            $templates['PAYMENT_CONFIRMATION'] = ['enabled' => true, 'body' => 'Payment of BDT {{amount}} received for invoice {{invoice_number}}.'];
            $templates['EXPIRY_ALERT'] = ['enabled' => true, 'body' => 'Your subscription expires on {{expiry_date}}. Please renew.'];
        }

        Response::json($templates);
    }

    public static function saveTemplates(): void {
        $user = AuthMiddleware::requireAuth();
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $role = strtolower((string)($user['role'] ?? ''));
        if ($role === 'customer' || (!HierarchySecurityService::isIspAdmin($role) && !HierarchySecurityService::hasPermission((int)$user['user_id'], 'can_send_sms'))) {
            Response::error('Forbidden: Insufficient permissions to update SMS templates', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        self::requireSmsModule($tenantId ? (string)$tenantId : null);
        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $templates = $data['templates'] ?? [];

        $db = Database::getConnection();
        $stmt = $db->prepare("INSERT INTO sms_templates (tenant_id, template_key, is_enabled, body)
            VALUES (:tid, :key, :en, :body)
            ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), body = VALUES(body)");

        foreach ($templates as $key => $val) {
            $stmt->execute([
                'tid' => $tenantId,
                'key' => $key,
                'en' => !empty($val['enabled']) ? 1 : 0,
                'body' => $val['body'] ?? '',
            ]);
        }

        Response::json(['success' => true]);
    }

    public static function getLog(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireSmsModule($tenantId ? (string)$tenantId : null, $db);

        $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
        $limit = isset($_GET['limit']) ? max(1, (int)$_GET['limit']) : 20;
        $offset = ($page - 1) * $limit;

        $where = ["tenant_id = :tid"];
        $params = ['tid' => $tenantId];

        if (!empty($_GET['status'])) {
            $where[] = "status = :status";
            $params['status'] = $_GET['status'];
        }

        if (!empty($_GET['search'])) {
            $where[] = "(to_number LIKE :s1 OR message LIKE :s2)";
            $searchPattern = '%' . trim($_GET['search']) . '%';
            $params['s1'] = $searchPattern;
            $params['s2'] = $searchPattern;
        }

        $whereSql = implode(' AND ', $where);

        $countStmt = $db->prepare("SELECT COUNT(*) FROM sms_log WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $stmt = $db->prepare("SELECT * FROM sms_log WHERE {$whereSql} ORDER BY sms_log_id DESC LIMIT :lim OFFSET :off");
        foreach ($params as $k => $v) {
            $stmt->bindValue(':' . $k, $v);
        }
        $stmt->bindValue(':lim', (int)$limit, PDO::PARAM_INT);
        $stmt->bindValue(':off', (int)$offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();

        $data = array_map(function($r) {
            return [
                'smsLogId' => (string)$r['sms_log_id'],
                'tenantId' => (string)$r['tenant_id'],
                'providerName' => $r['provider_name'],
                'toNumber' => $r['to_number'],
                'message' => $r['message'],
                'status' => $r['status'],
                'trxnId' => $r['trxn_id'],
                'errorMessage' => $r['error_message'],
                'createdAt' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'data' => $data,
            'total' => $total,
        ]);
    }

    public static function send(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        self::requireSmsModule($tenantId ? (string)$tenantId : null);

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_send_sms');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $toNumbers = $data['toNumbers'] ?? [];
        if (empty($toNumbers)) {
            $single = $data['recipient'] ?? $data['phone'] ?? $data['toNumber'] ?? null;
            if ($single) {
                $toNumbers = [$single];
            }
        } elseif (is_string($toNumbers)) {
            $toNumbers = [$toNumbers];
        }
        $message = trim($data['message'] ?? '');

        if (empty($toNumbers) || empty($message)) {
            Response::error('Recipients and message body are required', 400);
            return;
        }

        $db = Database::getConnection();
        $smsMode = ($tenantId > 0) ? SmsService::getTenantSmsMode($db, (int)$tenantId) : 'own';
        $gatewaySettings = SmsService::getGatewaySettings($db, (int)$tenantId);
        if (!$gatewaySettings || trim((string)($gatewaySettings['api_key'] ?? '')) === '') {
            $msg = $smsMode === 'global'
                ? 'Mugdho SMS gateway is not configured or active.'
                : 'No SMS gateway configured. Please add an SMS gateway first.';
            Response::error($msg, 400);
            return;
        }

        $smsType = $data['smsType'] ?? 'general';
        $res = SmsService::sendBulk($db, $tenantId, $toNumbers, $message, $smsType);

        Response::json($res);
    }

    public static function getBalance(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();
        self::requireSmsModule($tenantId ? (string)$tenantId : null, $db);

        $balInfo = SmsService::getBalance($db, $tenantId);

        Response::json([
            'balance' => $balInfo['balance'] ?? 0.00,
            'provider' => $balInfo['provider'] ?? 'none',
        ]);
    }
}

