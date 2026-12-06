<?php
/**
 * Mugdho ISP SaaS - Tenant Admin WhatsApp Notifications Controller
 * Strictly isolated per tenant_id: ISP Admin connects ONLY their own WhatsApp (QR)
 * or Official Cloud Messaging credentials. Zero SaaS gateway URLs, keys, or other
 * ISPs' data are ever exposed.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/WhatsappService.php';

class TenantWhatsappController {
    private static function requireIspAdmin(): array {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $isLevel0 = HierarchySecurityService::isIspAdmin($user) || (($user['role'] ?? '') === 'saas_admin');
        if (!$isLevel0) {
            Response::error('Access denied: Administrator permissions required', 403);
        }
        $tenantId = (int)(AuthMiddleware::getTenantId() ?? ($user['tenant_id'] ?? 0));
        if ($tenantId <= 0) {
            Response::error('Please select an ISP workspace first.', 400);
        }
        return [$user, $tenantId, Database::getConnection()];
    }

    public static function overview(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        WhatsappService::ensureTables($db);

        try {
            $cfg = WhatsappService::getTenantConfig($db, $tenantId, true);

            // Sync live QR status cleanly if QR mode is selected & gateway ready
            if ($cfg['qrServiceReady'] && ($cfg['deliveryMode'] === 'qr_own' || $cfg['qrStatus'] === 'pending_qr')) {
                $live = WhatsappService::getSessionLiveStatus($db, $cfg['_qrSessionKey']);
                $liveSt = $live['status'] ?? 'disconnected';
                $livePh = $live['phone'] ?? null;
                if ($liveSt !== $cfg['qrStatus'] || ($livePh && $livePh !== $cfg['qrPhone'])) {
                    $db->prepare("UPDATE `tenant_whatsapp_configs` SET `qr_status` = :st, `qr_phone` = COALESCE(:ph, `qr_phone`) WHERE `tenant_id` = :tid")
                       ->execute(['st' => $liveSt, 'ph' => $livePh, 'tid' => $tenantId]);
                    $cfg['qrStatus'] = $liveSt;
                    if ($livePh) $cfg['qrPhone'] = $livePh;
                }
            }

            // Strip internal keys before returning to frontend
            unset($cfg['_qrSessionKey'], $cfg['_rawCloudToken']);

            $lStmt = $db->prepare("
                SELECT
                    `id`, `recipient`, `recipient_name`, `message_type`, `message_body`,
                    `status`, `error_reason`, `sent_at`, `created_at`
                FROM `whatsapp_message_queue`
                WHERE `tenant_id` = :tid AND `channel_scope` = 'tenant_customer'
                ORDER BY `id` DESC
                LIMIT 50
            ");
            $lStmt->execute(['tid' => $tenantId]);
            $rows = $lStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $logs = array_map(function ($r) {
                return [
                    'id' => (int)$r['id'],
                    'recipient' => (string)$r['recipient'],
                    'recipientName' => $r['recipient_name'] ?: null,
                    'messageType' => (string)$r['message_type'],
                    'messageBody' => (string)$r['message_body'],
                    'status' => (string)$r['status'],
                    'errorReason' => $r['error_reason'] ?: null,
                    'sentAt' => $r['sent_at'],
                    'createdAt' => (string)$r['created_at'],
                ];
            }, $rows);

            Response::json([
                'success' => true,
                'data' => [
                    'config' => $cfg,
                    'logs' => $logs,
                ],
            ]);
        } catch (Throwable $e) {
            error_log('TenantWhatsappController::overview error: ' . $e->getMessage());
            Response::error('Service temporarily unavailable. Please try again later.', 500);
        }
    }

    public static function saveConfig(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        WhatsappService::ensureTables($db);
        WhatsappService::getTenantConfig($db, $tenantId, false); // ensure row exists

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $mode = (string)($data['deliveryMode'] ?? 'disabled');
        if (!in_array($mode, ['disabled', 'qr_own', 'cloud_api'], true)) {
            $mode = 'disabled';
        }

        $cloudPhoneId = substr(trim((string)($data['cloudPhoneNumberId'] ?? '')), 0, 115);
        $cloudBizId = substr(trim((string)($data['cloudBusinessAccountId'] ?? '')), 0, 115);

        $autoBilling = isset($data['autoNotifyBillingReminder']) ? (!empty($data['autoNotifyBillingReminder']) ? 1 : 0) : 1;
        $autoReceipt = isset($data['autoNotifyPaymentReceipt']) ? (!empty($data['autoNotifyPaymentReceipt']) ? 1 : 0) : 1;
        $autoExpiry = isset($data['autoNotifyExpiryCutoff']) ? (!empty($data['autoNotifyExpiryCutoff']) ? 1 : 0) : 1;

        $tplBilling = trim((string)($data['tplBillingReminder'] ?? '')) ?: WhatsappService::DEFAULT_TPL_BILLING;
        $tplReceipt = trim((string)($data['tplPaymentReceipt'] ?? '')) ?: WhatsappService::DEFAULT_TPL_RECEIPT;
        $tplExpiry = trim((string)($data['tplExpiryCutoff'] ?? '')) ?: WhatsappService::DEFAULT_TPL_EXPIRY;

        $sets = [
            '`delivery_mode` = :dmode',
            '`cloud_phone_number_id` = :cpid',
            '`cloud_business_account_id` = :cbid',
            '`auto_notify_billing_reminder` = :ab',
            '`auto_notify_payment_receipt` = :ar',
            '`auto_notify_expiry_cutoff` = :ae',
            '`tpl_billing_reminder` = :tb',
            '`tpl_payment_receipt` = :tr',
            '`tpl_expiry_cutoff` = :te',
        ];
        $params = [
            'dmode' => $mode,
            'cpid' => $cloudPhoneId,
            'cbid' => $cloudBizId,
            'ab' => $autoBilling,
            'ar' => $autoReceipt,
            'ae' => $autoExpiry,
            'tb' => $tplBilling,
            'tr' => $tplReceipt,
            'te' => $tplExpiry,
            'tid' => $tenantId,
        ];

        $newToken = trim((string)($data['cloudAccessToken'] ?? ''));
        if ($newToken !== '') {
            $sets[] = '`cloud_access_token_enc` = :ctok';
            $params['ctok'] = WhatsappService::encryptSecret($newToken);
        } elseif (!empty($data['clearCloudToken'])) {
            $sets[] = '`cloud_access_token_enc` = NULL';
        }

        $sql = 'UPDATE `tenant_whatsapp_configs` SET ' . implode(', ', $sets) . ' WHERE `tenant_id` = :tid';
        $db->prepare($sql)->execute($params);

        Response::json([
            'success' => true,
            'message' => 'WhatsApp notification settings saved.',
        ]);
    }

    public static function connectQr(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        $cfg = WhatsappService::getTenantConfig($db, $tenantId, true);

        if (!$cfg['qrServiceReady']) {
            Response::error('WhatsApp pairing service is not enabled yet. Contact platform support or use Official Cloud Messaging.', 400);
            return;
        }

        $res = WhatsappService::ensureSessionStarted($db, $cfg['_qrSessionKey']);
        $st = $res['status'] ?? 'disconnected';
        $phone = $res['phone'] ?? null;

        $db->prepare("UPDATE `tenant_whatsapp_configs`
            SET `delivery_mode` = CASE WHEN `delivery_mode` = 'disabled' THEN 'qr_own' ELSE `delivery_mode` END,
                `qr_status` = :st,
                `qr_phone` = COALESCE(:ph, `qr_phone`)
            WHERE `tenant_id` = :tid")
           ->execute(['st' => $st, 'ph' => $phone, 'tid' => $tenantId]);

        Response::json([
            'success' => !empty($res['ok']),
            'status' => $st,
            'phone' => $phone,
            'qrDataUri' => $res['qrDataUri'] ?? null,
            'message' => $res['message'] ?? ($st === 'connected' ? 'Your WhatsApp number is connected.' : 'Scan this QR code using WhatsApp Linked Devices.'),
        ]);
    }

    public static function qrStatus(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        $cfg = WhatsappService::getTenantConfig($db, $tenantId, true);
        if (!$cfg['qrServiceReady']) {
            Response::json(['success' => true, 'status' => 'disconnected', 'phone' => null]);
            return;
        }
        $live = WhatsappService::getSessionLiveStatus($db, $cfg['_qrSessionKey']);
        $st = $live['status'] ?? 'disconnected';
        $ph = $live['phone'] ?? null;

        $db->prepare("UPDATE `tenant_whatsapp_configs` SET `qr_status` = :st, `qr_phone` = COALESCE(:ph, `qr_phone`) WHERE `tenant_id` = :tid")
           ->execute(['st' => $st, 'ph' => $ph, 'tid' => $tenantId]);

        Response::json([
            'success' => true,
            'status' => $st,
            'phone' => $ph ?: $cfg['qrPhone'],
        ]);
    }

    public static function disconnectQr(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        $cfg = WhatsappService::getTenantConfig($db, $tenantId, true);

        WhatsappService::disconnectSession($db, $cfg['_qrSessionKey']);
        $db->prepare("UPDATE `tenant_whatsapp_configs` SET `qr_status` = 'disconnected', `qr_phone` = NULL WHERE `tenant_id` = :tid")
           ->execute(['tid' => $tenantId]);

        Response::json([
            'success' => true,
            'message' => 'Your WhatsApp session has been disconnected.',
        ]);
    }

    public static function sendMessage(): void {
        [$user, $tenantId, $db] = self::requireIspAdmin();
        WhatsappService::ensureTables($db);

        $data = json_decode(file_get_contents('php://input'), true) ?: [];
        $phone = trim((string)($data['phone'] ?? ''));
        $recipientName = trim((string)($data['recipientName'] ?? ''));
        $message = trim((string)($data['message'] ?? ''));
        $immediate = !empty($data['immediate']);

        if (!empty($data['customerId'])) {
            $cid = (int)$data['customerId'];
            $cStmt = $db->prepare("SELECT `full_name`, `phone` FROM `customers` WHERE `customer_id` = :cid AND `tenant_id` = :tid LIMIT 1");
            $cStmt->execute(['cid' => $cid, 'tid' => $tenantId]);
            $cust = $cStmt->fetch(PDO::FETCH_ASSOC);
            if (!$cust) {
                Response::error('Selected subscriber was not found in your ISP.', 404);
                return;
            }
            $phone = (string)($cust['phone'] ?? '');
            $recipientName = (string)($cust['full_name'] ?? $recipientName);
        }

        if ($phone === '' || $message === '') {
            Response::error('Recipient phone number and message text are required.', 400);
            return;
        }

        $res = WhatsappService::enqueueCustomerNotification(
            $db,
            $tenantId,
            $phone,
            $recipientName ?: 'Subscriber',
            $message,
            $immediate ? 'test' : 'manual',
            $immediate
        );

        if (!empty($res['success'])) {
            Response::json([
                'success' => true,
                'message' => !empty($res['queued'])
                    ? 'Message queued for safe background delivery.'
                    : 'WhatsApp message sent successfully.',
            ]);
            return;
        }

        Response::error($res['error'] ?? 'Unable to send WhatsApp message.', 400);
    }
}
