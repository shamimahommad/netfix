<?php
/**
 * Mugdho ISP SaaS - Auto-Cutoff, VIP/Free Policy & Pre-Expiry Reminder Engine
 * Handles automated subscriber expiry cutoff, VIP grace/exemption, Free category protection,
 * pre-expiry SMS reminders with 1-click Public Topup links, and run telemetry.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/ActivityLogger.php';
require_once __DIR__ . '/MikrotikService.php';
require_once __DIR__ . '/SmsService.php';

class BillingCronService {

    public const DEFAULT_REMINDER_TEMPLATE = 'Dear {{name}}, your {{package}} internet bill of BDT {{amount}} expires on {{expiry_date}} ({{days_left}} day left). Pay now: {{payment_link}}';

    /**
     * Normalize comma-separated reminder days (e.g. "3,1")
     */
    private static function normalizeReminderDays(?string $raw): string {
        $parts = preg_split('/[\s,;]+/', trim((string)$raw)) ?: [];
        $days = [];
        foreach ($parts as $p) {
            if (ctype_digit($p)) {
                $val = (int)$p;
                if ($val >= 1 && $val <= 30) {
                    $days[$val] = $val;
                }
            }
        }
        if (empty($days)) {
            return '3,1';
        }
        rsort($days, SORT_NUMERIC);
        return implode(',', $days);
    }

    /**
     * Strictly normalize cutoff time to HH:MM (prevent SQL injection via setting_value)
     */
    private static function normalizeCutoffTime(?string $raw): string {
        $val = trim((string)$raw);
        if (preg_match('/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/', $val, $m)) {
            return sprintf('%02d:%02d', (int)$m[1], (int)$m[2]);
        }
        return '10:00';
    }

    /**
     * Build direct 1-click Public Topup payment URL automatically from active host or FRONTEND_URL root domain.
     */
    public static function buildPublicPaymentUrl(int $tenantId, string $customerCode): string {
        $remoteAddr = (string)($_SERVER['REMOTE_ADDR'] ?? '');
        $isTrustedProxy = $remoteAddr !== '' && (
            in_array($remoteAddr, ['127.0.0.1', '::1'], true) ||
            filter_var($remoteAddr, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false
        );
        $reqHost = $isTrustedProxy
            ? trim((string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? ''))
            : trim((string)($_SERVER['HTTP_HOST'] ?? ''));
        if (strpos($reqHost, ',') !== false) {
            $reqHost = trim(explode(',', $reqHost)[0]);
        }
        if (!preg_match('/^[a-zA-Z0-9.\-]+(:[0-9]{1,5})?$/', $reqHost)) {
            $reqHost = '';
        }
        $reqHostClean = preg_replace('/:[0-9]+$/', '', strtolower($reqHost));
        $isLocalReq = ($reqHostClean === '' || $reqHostClean === 'localhost' || $reqHostClean === '127.0.0.1' || filter_var($reqHostClean, FILTER_VALIDATE_IP));

        if (!$isLocalReq) {
            $scheme = ($isTrustedProxy && !empty($_SERVER['HTTP_X_FORWARDED_PROTO']))
                ? (strtolower(trim(explode(',', (string)$_SERVER['HTTP_X_FORWARDED_PROTO'])[0])) === 'http' ? 'http' : 'https')
                : ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http');
            $rootHost = preg_replace('/^(www|app|pay|portal)\./i', '', $reqHostClean);
            return "{$scheme}://pay.{$rootHost}/?q=" . rawurlencode($customerCode) . '&tenant_id=' . $tenantId;
        }

        $fallback = trim((string)(getenv('FRONTEND_URL') ?: ($_ENV['FRONTEND_URL'] ?? '')));
        $parsed = $fallback !== '' ? parse_url(strtolower($fallback)) : [];
        $fbHost = (string)($parsed['host'] ?? '');
        if ($fbHost !== '' && !in_array($fbHost, ['localhost', '127.0.0.1'], true) && !filter_var($fbHost, FILTER_VALIDATE_IP)) {
            $scheme = strtolower((string)($parsed['scheme'] ?? 'https'));
            $port = !empty($parsed['port']) ? (':' . $parsed['port']) : '';
            $rootHost = preg_replace('/^(www|app|pay|portal)\./i', '', $fbHost);
            return "{$scheme}://pay.{$rootHost}{$port}/?q=" . rawurlencode($customerCode) . '&tenant_id=' . $tenantId;
        }
        if ($fallback !== '') {
            return rtrim($fallback, '/') . '/topup?q=' . rawurlencode($customerCode) . '&tenant_id=' . $tenantId;
        }
        return 'https://pay.mugdho.net/?q=' . rawurlencode($customerCode) . '&tenant_id=' . $tenantId;
    }

    /**
     * Get settings for a tenant with sensible defaults
     */
    public static function getSettings(int $tenantId): array {
        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = :tid");
        $stmt->execute(['tid' => $tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        $template = trim((string)($rows['reminder_template'] ?? ''));

        return [
            'autoCutoffEnabled'    => ($rows['auto_cutoff_enabled'] ?? '1') === '1',
            'gracePeriodDays'      => (int)($rows['grace_period_days'] ?? 0),
            'cutoffTime'           => self::normalizeCutoffTime($rows['cutoff_time'] ?? '10:00'),
            'cutoffAction'         => in_array(($rows['cutoff_action'] ?? ''), ['disable_secret', 'suspended_profile'], true) ? $rows['cutoff_action'] : 'disable_secret',
            'suspendedProfileName' => trim((string)($rows['suspended_profile_name'] ?? '')) ?: 'MUGDHO_EXPIRED',
            'suspendedIpPool'      => trim((string)($rows['suspended_ip_pool'] ?? '')),
            'expiryPageEnabled'    => ($rows['expiry_page_enabled'] ?? '0') === '1',
            'sendCutoffSms'        => ($rows['send_cutoff_sms'] ?? '0') === '1',
            'autoInvoiceEnabled'   => ($rows['auto_invoice_enabled'] ?? '1') === '1',
            'invoiceDueDays'       => (int)($rows['invoice_due_days'] ?? 5),
            'vipExemptFromCutoff'  => ($rows['vip_exempt_from_cutoff'] ?? '1') === '1',
            'vipExtraGraceDays'    => max(0, min(60, (int)($rows['vip_extra_grace_days'] ?? 7))),
            'autoReminderEnabled'  => ($rows['auto_reminder_enabled'] ?? '1') === '1',
            'reminderDaysBefore'   => self::normalizeReminderDays($rows['reminder_days_before'] ?? '3,1'),
            'reminderTemplate'     => $template !== '' ? $template : self::DEFAULT_REMINDER_TEMPLATE,
            'expiryMode'           => (($rows['expiry_mode'] ?? '') === 'calendar_month') ? 'calendar_month' : '30_days',
        ];
    }

    /**
     * Get tenant's configured expiry calculation mode ('30_days' or 'calendar_month').
     */
    public static function getExpiryMode(int $tenantId): string {
        if ($tenantId <= 0) {
            return '30_days';
        }
        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = 'expiry_mode' LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $val = $stmt->fetchColumn();
        return ($val === 'calendar_month') ? 'calendar_month' : '30_days';
    }

    /**
     * Add calendar months while clamping end-of-month dates (e.g., Jan 31 + 1 month -> Feb 28/29).
     */
    public static function addCalendarMonths(int $baseTimestamp, int $months): int {
        $months = max(1, $months);
        $dt = (new DateTimeImmutable('@' . $baseTimestamp))->setTimezone(new DateTimeZone(date_default_timezone_get()));
        $origDay = (int)$dt->format('j');
        $targetFirst = $dt->modify('first day of this month')->modify("+{$months} months");
        $maxDay = (int)$targetFirst->format('t');
        $day = min($origDay, $maxDay);
        return $targetFirst->setDate((int)$targetFirst->format('Y'), (int)$targetFirst->format('n'), $day)
            ->setTime((int)$dt->format('H'), (int)$dt->format('i'), (int)$dt->format('s'))
            ->getTimestamp();
    }

    /**
     * Calculate new expiry timestamp, days-in-month divisor, and pro-rated amount for a tenant.
     */
    public static function calculateExpiryAndPricing(
        int $tenantId,
        int $baseTimestamp,
        bool $isDayBased,
        int $months,
        int $days,
        float $unitPrice
    ): array {
        $mode = self::getExpiryMode($tenantId);
        $daysInMonth = ($mode === 'calendar_month') ? (int)date('t', $baseTimestamp) : 30;

        if ($isDayBased) {
            $newExpireTimestamp = strtotime("+{$days} days", $baseTimestamp);
            $amount = round(($unitPrice / $daysInMonth) * $days, 2);
        } else {
            $months = max(1, $months);
            $newExpireTimestamp = ($mode === 'calendar_month')
                ? self::addCalendarMonths($baseTimestamp, $months)
                : strtotime('+' . ($months * 30) . ' days', $baseTimestamp);
            $amount = round($unitPrice * $months, 2);
        }

        return [
            'expiryMode'         => $mode,
            'daysInMonth'        => $daysInMonth,
            'newExpireTimestamp' => $newExpireTimestamp,
            'newExpireDate'      => date('Y-m-d H:i:s', $newExpireTimestamp),
            'amount'             => $amount,
        ];
    }

    /**
     * Save/update settings for a tenant
     */
    public static function saveSettings(int $tenantId, array $settings): bool {
        $db = Database::getConnection();

        $cutoffAction = !empty($settings['cutoffAction']) ? trim((string)$settings['cutoffAction']) : null;
        if ($cutoffAction !== null && !in_array($cutoffAction, ['disable_secret', 'suspended_profile'], true)) {
            $cutoffAction = 'disable_secret';
        }

        $expiryMode = isset($settings['expiryMode']) ? trim((string)$settings['expiryMode']) : null;
        if ($expiryMode !== null && !in_array($expiryMode, ['30_days', 'calendar_month'], true)) {
            $expiryMode = '30_days';
        }

        $map = [
            'auto_cutoff_enabled'    => isset($settings['autoCutoffEnabled']) ? ($settings['autoCutoffEnabled'] ? '1' : '0') : null,
            'grace_period_days'      => isset($settings['gracePeriodDays']) ? (string)max(0, (int)$settings['gracePeriodDays']) : null,
            'cutoff_time'            => !empty($settings['cutoffTime']) ? self::normalizeCutoffTime((string)$settings['cutoffTime']) : null,
            'cutoff_action'          => $cutoffAction,
            'suspended_profile_name' => !empty($settings['suspendedProfileName']) ? trim($settings['suspendedProfileName']) : null,
            'suspended_ip_pool'      => array_key_exists('suspendedIpPool', $settings) ? trim((string)$settings['suspendedIpPool']) : null,
            'expiry_page_enabled'    => isset($settings['expiryPageEnabled']) ? ($settings['expiryPageEnabled'] ? '1' : '0') : null,
            'send_cutoff_sms'        => isset($settings['sendCutoffSms']) ? ($settings['sendCutoffSms'] ? '1' : '0') : null,
            'auto_invoice_enabled'   => isset($settings['autoInvoiceEnabled']) ? ($settings['autoInvoiceEnabled'] ? '1' : '0') : null,
            'invoice_due_days'       => isset($settings['invoiceDueDays']) ? (string)max(1, (int)$settings['invoiceDueDays']) : null,
            'vip_exempt_from_cutoff' => isset($settings['vipExemptFromCutoff']) ? ($settings['vipExemptFromCutoff'] ? '1' : '0') : null,
            'vip_extra_grace_days'   => isset($settings['vipExtraGraceDays']) ? (string)max(0, min(60, (int)$settings['vipExtraGraceDays'])) : null,
            'auto_reminder_enabled'  => isset($settings['autoReminderEnabled']) ? ($settings['autoReminderEnabled'] ? '1' : '0') : null,
            'reminder_days_before'   => isset($settings['reminderDaysBefore']) ? self::normalizeReminderDays((string)$settings['reminderDaysBefore']) : null,
            'reminder_template'      => isset($settings['reminderTemplate']) ? trim((string)$settings['reminderTemplate']) : null,
            'expiry_mode'            => $expiryMode,
        ];

        $stmt = $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value) 
            VALUES (:tid, :k, :v) 
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()");

        foreach ($map as $k => $v) {
            if ($v !== null) {
                $stmt->execute(['tid' => $tenantId, 'k' => $k, 'v' => $v]);
            }
        }
        return true;
    }

    /**
     * Load raw per-router cutoff policy overrides keyed by router (network_device_id) string.
     */
    public static function getRouterPolicies(int $tenantId): array {
        if ($tenantId <= 0) return [];
        $db = Database::getConnection();
        $stmt = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = 'router_cutoff_policies' LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $raw = $stmt->fetchColumn();
        if (!$raw) return [];
        $decoded = json_decode((string)$raw, true);
        return is_array($decoded) ? $decoded : [];
    }

    /**
     * Save (or clear if mode === 'inherit') per-router cutoff policy override for a single router.
     */
    public static function saveRouterPolicy(int $tenantId, int $routerId, array $policy): array {
        if ($tenantId <= 0 || $routerId <= 0) {
            throw new \InvalidArgumentException('Valid tenantId and routerId are required.');
        }

        $mode = strtolower(trim((string)($policy['mode'] ?? 'inherit')));
        if (!in_array($mode, ['inherit', 'disable_secret', 'suspended_pool_1k', 'expiry_page'], true)) {
            $mode = 'inherit';
        }

        $all = self::getRouterPolicies($tenantId);
        $key = (string)$routerId;

        if ($mode === 'inherit') {
            unset($all[$key]);
        } else {
            $profileName = trim((string)($policy['suspendedProfileName'] ?? ''));
            if ($profileName === '') {
                $profileName = 'MUGDHO_EXPIRED';
            }
            $all[$key] = [
                'mode' => $mode,
                'suspendedProfileName' => $profileName,
                'suspendedIpPool' => trim((string)($policy['suspendedIpPool'] ?? '')),
                'expiryPageEnabled' => ($mode === 'expiry_page'),
                'updatedAt' => date('c'),
            ];
        }

        $db = Database::getConnection();
        $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value)
            VALUES (:tid, 'router_cutoff_policies', :v)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()")
           ->execute(['tid' => $tenantId, 'v' => json_encode($all)]);

        return self::resolveEffectivePolicy($tenantId, $routerId);
    }

    /**
     * Resolve effective cutoff policy for a tenant or a specific router (falls back to tenant default).
     */
    public static function resolveEffectivePolicy(int $tenantId, ?int $routerId = null): array {
        $global = self::getSettings($tenantId);
        $globalMode = (($global['cutoffAction'] ?? 'disable_secret') === 'suspended_profile')
            ? (!empty($global['expiryPageEnabled']) ? 'expiry_page' : 'suspended_pool_1k')
            : 'disable_secret';

        if ($routerId !== null && $routerId > 0) {
            $overrides = self::getRouterPolicies($tenantId);
            $ov = $overrides[(string)$routerId] ?? null;
            if (is_array($ov) && !empty($ov['mode']) && $ov['mode'] !== 'inherit') {
                $mode = (string)$ov['mode'];
                $isPoolMode = in_array($mode, ['suspended_pool_1k', 'expiry_page'], true);
                $poolInput = trim((string)($ov['suspendedIpPool'] ?? ''));
                if ($poolInput === '' && $isPoolMode) {
                    $poolInput = trim((string)($global['suspendedIpPool'] ?? ''));
                }
                $profName = trim((string)($ov['suspendedProfileName'] ?? ''));
                if ($profName === '') {
                    $profName = trim((string)($global['suspendedProfileName'] ?? '')) ?: 'MUGDHO_EXPIRED';
                }
                return [
                    'mode' => $mode,
                    'rawMode' => $mode,
                    'isOverride' => true,
                    'cutoffAction' => $isPoolMode ? 'suspended_profile' : 'disable_secret',
                    'suspendedProfileName' => $profName,
                    'suspendedIpPool' => $poolInput,
                    'expiryPageEnabled' => ($mode === 'expiry_page'),
                ];
            }
        }

        return [
            'mode' => $globalMode,
            'rawMode' => 'inherit',
            'isOverride' => false,
            'cutoffAction' => $global['cutoffAction'] ?? 'disable_secret',
            'suspendedProfileName' => $global['suspendedProfileName'] ?? 'MUGDHO_EXPIRED',
            'suspendedIpPool' => $global['suspendedIpPool'] ?? '',
            'expiryPageEnabled' => !empty($global['expiryPageEnabled']),
        ];
    }

    /**
     * Dispatch Pre-Expiry SMS Reminders (e.g. 3 days & 1 day before expiry) with direct Topup link.
     * Idempotent per tenant/customer/milestone/expiry_date via billing_reminder_logs.
     */
    public static function runPreExpiryReminders(?int $tenantId = null, bool $forceManual = false): array {
        $startTime = microtime(true);
        $db = Database::getConnection();

        $tenants = [];
        if ($tenantId !== null && $tenantId > 0) {
            $tenants[] = $tenantId;
        } else {
            $tenants = $db->query("SELECT tenant_id FROM tenants WHERE status = 'active' ORDER BY tenant_id ASC")
                          ->fetchAll(PDO::FETCH_COLUMN) ?: [1];
        }

        $totalSent = 0;
        $totalFailed = 0;
        $totalSkipped = 0;
        $dispatched = [];

        require_once __DIR__ . '/../controllers/TenantsController.php';
        require_once __DIR__ . '/CustomerWalletService.php';
        CustomerWalletService::ensureSchema($db);

        foreach ($tenants as $tid) {
            $tid = (int)$tid;
            $settings = self::getSettings($tid);
            if (!$forceManual && !$settings['autoReminderEnabled']) {
                continue;
            }
            if (!TenantsController::isFeatureEnabled($db, $tid, 'sms_enabled', true)) {
                continue;
            }

            $daysCsv = self::normalizeReminderDays($settings['reminderDaysBefore'] ?? '3,1');
            $dayNums = array_map('intval', explode(',', $daysCsv));
            $placeholders = implode(',', $dayNums); // Safe: integers 1..30 only

            $sql = "
                SELECT
                    c.customer_id,
                    c.customer_code,
                    c.full_name,
                    c.phone,
                    c.tenant_id,
                    COALESCE(c.customer_category, 'prepaid') AS customer_category,
                    COALESCE(c.wallet_balance, 0.00) AS wallet_balance,
                    COALESCE(c.auto_renew, 1) AS auto_renew,
                    cs.expires_at,
                    DATE(cs.expires_at) AS expiry_date_only,
                    DATEDIFF(DATE(cs.expires_at), CURDATE()) AS days_left,
                    COALESCE(ap.profile_name, 'Broadband') AS package_name,
                    COALESCE(ap.price, 0) AS package_price,
                    na.username AS pppoe_username,
                    t.tenant_name
                FROM customer_services cs
                JOIN customers c ON c.customer_id = cs.customer_id
                LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
                LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                LEFT JOIN tenants t ON t.tenant_id = c.tenant_id
                LEFT JOIN billing_reminder_logs brl
                    ON brl.tenant_id = c.tenant_id
                   AND brl.customer_id = c.customer_id
                   AND brl.milestone_days = DATEDIFF(DATE(cs.expires_at), CURDATE())
                   AND brl.target_expiry_date = DATE(cs.expires_at)
                   AND brl.channel = 'sms'
                WHERE c.tenant_id = :tid
                  AND c.status = 'active'
                  AND COALESCE(c.customer_category, 'prepaid') != 'free'
                  AND cs.status = 'active'
                  AND cs.expires_at IS NOT NULL
                  AND DATEDIFF(DATE(cs.expires_at), CURDATE()) IN ({$placeholders})
                  AND brl.id IS NULL
                ORDER BY cs.expires_at ASC
                LIMIT 500
            ";

            $stmt = $db->prepare($sql);
            $stmt->execute(['tid' => $tid]);
            $candidates = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

            if (empty($candidates)) {
                continue;
            }

            $template = trim((string)($settings['reminderTemplate'] ?? self::DEFAULT_REMINDER_TEMPLATE));
            if ($template === '') {
                $template = self::DEFAULT_REMINDER_TEMPLATE;
            }

            $logStmt = $db->prepare("
                INSERT IGNORE INTO billing_reminder_logs
                (tenant_id, customer_id, milestone_days, target_expiry_date, channel, recipient, payment_url, message, status, error_message, sent_at)
                VALUES (:tid, :cid, :mdays, :tdate, 'sms', :recip, :purl, :msg, :st, :err, NOW())
            ");

            foreach ($candidates as $cand) {
                $cid = (int)$cand['customer_id'];
                $code = $cand['customer_code'] ?: (string)$cid;
                $phone = trim((string)($cand['phone'] ?? ''));
                $daysLeft = (int)$cand['days_left'];
                $expiryDateOnly = (string)$cand['expiry_date_only'];
                $paymentUrl = self::buildPublicPaymentUrl($tid, $code);

                if ($phone === '') {
                    $totalSkipped++;
                    continue;
                }

                // Compute payable amount (pending due if exists, else package price)
                $dueStmt = $db->prepare("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE customer_id = :cid AND status IN ('pending', 'partially_paid')");
                $dueStmt->execute(['cid' => $cid]);
                $dueAmt = (float)$dueStmt->fetchColumn();
                $billAmt = $dueAmt > 0 ? $dueAmt : (float)$cand['package_price'];

                // Skip disconnect warning SMS if customer has auto-renew ON with sufficient prepaid wallet balance
                if ($dueAmt <= 0 && (int)($cand['auto_renew'] ?? 1) === 1 && (float)$cand['package_price'] > 0 && (float)($cand['wallet_balance'] ?? 0) >= (float)$cand['package_price']) {
                    $totalSkipped++;
                    continue;
                }

                $replacements = [
                    '{{name}}' => (string)($cand['full_name'] ?: 'Customer'),
                    '{{customer_id}}' => $code,
                    '{{username}}' => (string)($cand['pppoe_username'] ?: $code),
                    '{{package}}' => (string)$cand['package_name'],
                    '{{amount}}' => number_format($billAmt, 0, '.', ''),
                    '{{expiry_date}}' => date('d M Y', strtotime($cand['expires_at'])),
                    '{{days_left}}' => (string)$daysLeft,
                    '{{payment_link}}' => $paymentUrl,
                    '{{isp_name}}' => (string)($cand['tenant_name'] ?: 'ISP'),
                ];
                $message = strtr($template, $replacements);
                if (!str_contains($message, $paymentUrl)) {
                    $message .= ' Pay: ' . $paymentUrl;
                }

                $smsRes = SmsService::sendSingle($db, $tid, $phone, $message, 'billing_reminder');
                $ok = !empty($smsRes['success']);

                try {
                    require_once __DIR__ . '/WhatsappService.php';
                    $waCfg = WhatsappService::getTenantConfig($db, $tid, false);
                    $waBody = WhatsappService::renderTemplate($waCfg['tplBillingReminder'], $replacements);
                    WhatsappService::enqueueCustomerNotification($db, $tid, $phone, (string)($cand['full_name'] ?: 'Customer'), $waBody, 'billing_reminder', false);
                } catch (\Throwable $waEx) {}

                $logStmt->execute([
                    'tid' => $tid,
                    'cid' => $cid,
                    'mdays' => $daysLeft,
                    'tdate' => $expiryDateOnly,
                    'recip' => $phone,
                    'purl' => $paymentUrl,
                    'msg' => $message,
                    'st' => $ok ? 'sent' : 'failed',
                    'err' => $ok ? null : substr((string)($smsRes['error'] ?? 'SMS failed'), 0, 250),
                ]);

                if ($ok) {
                    $totalSent++;
                } else {
                    $totalFailed++;
                }

                $dispatched[] = [
                    'customerId' => $cid,
                    'customerCode' => $code,
                    'name' => $cand['full_name'],
                    'phone' => $phone,
                    'daysLeft' => $daysLeft,
                    'expiryDate' => $expiryDateOnly,
                    'paymentUrl' => $paymentUrl,
                    'status' => $ok ? 'sent' : 'failed',
                ];
            }
        }

        return [
            'success' => true,
            'sentCount' => $totalSent,
            'failedCount' => $totalFailed,
            'skippedCount' => $totalSkipped,
            'durationMs' => (int)round((microtime(true) - $startTime) * 1000),
            'dispatched' => array_slice($dispatched, 0, 50),
            'timestamp' => date('c'),
        ];
    }

    /**
     * Run Auto-Cutoff & Pre-Expiry Reminder Routine
     */
    public static function runAutoCutoff(?int $tenantId = null, string $triggerType = 'scheduled'): array {
        $startTime = microtime(true);
        $db = Database::getConnection();

        // Acquire non-blocking MySQL advisory lock to prevent overlapping cron executions
        $lockName = $tenantId !== null ? ('mugdho_auto_cutoff_' . (int)$tenantId) : 'mugdho_auto_cutoff_all';
        $lockStmt = $db->prepare("SELECT GET_LOCK(:lname, 0)");
        $lockStmt->execute(['lname' => $lockName]);
        $acquired = (int)$lockStmt->fetchColumn();
        if ($acquired !== 1) {
            return [
                'success' => true,
                'status' => 'already_running',
                'message' => 'Auto-cutoff worker is already running in another process.',
                'expiredProcessed' => 0,
                'mikrotikDisabled' => 0,
                'remindersSent' => 0,
                'errorCount' => 0,
            ];
        }

        // 1. Initialize run record in billing_cron_runs
        $runStmt = $db->prepare("INSERT INTO billing_cron_runs (tenant_id, trigger_type, status, started_at) 
            VALUES (:tid, :trigger, 'running', NOW())");
        $runStmt->execute([
            'tid' => $tenantId,
            'trigger' => $triggerType,
        ]);
        $runId = (int)$db->lastInsertId();

        $processedCount = 0;
        $mikrotikDisabledCount = 0;
        $errorCount = 0;
        $remindersSent = 0;
        $affectedSubscribers = [];

        try {
            require_once __DIR__ . '/MikrotikSyncService.php';
            require_once __DIR__ . '/CustomerWalletService.php';
            CustomerWalletService::ensureSchema($db);
            // 2. Dispatch Pre-Expiry Reminders first so customers get 3-day & 1-day alerts on every cycle
            try {
                $remRes = self::runPreExpiryReminders($tenantId, false);
                $remindersSent = (int)($remRes['sentCount'] ?? 0);
            } catch (\Throwable $remEx) {
                error_log('Pre-Expiry Reminder Notice: ' . $remEx->getMessage());
            }

            // 3. Fetch list of tenants to process for Auto-Cutoff
            $tenants = [];
            if ($tenantId !== null && $tenantId > 0) {
                $tenants[] = $tenantId;
            } else {
                $tenants = $db->query("SELECT tenant_id FROM tenants WHERE status = 'active' ORDER BY tenant_id ASC")
                              ->fetchAll(PDO::FETCH_COLUMN) ?: [1];
            }

            self::ensurePendingCutoffTable($db);
            self::ensureTamperAlertsTable($db);

            foreach ($tenants as $tid) {
                $tid = (int)$tid;

                // Always sync Hotspot Voucher First-Login transitions & Time/Data Expiry regardless of PPPoE Auto-Cutoff toggle
                try {
                    require_once __DIR__ . '/../controllers/TenantsController.php';
                    if (TenantsController::isFeatureEnabled($db, $tid, 'hotspot_enabled', false)) {
                        require_once __DIR__ . '/HotspotService.php';
                        HotspotService::syncRouterVouchersUsageAndExpiry($db, $tid);
                    }
                } catch (\Throwable $hsCronErr) {
                    error_log("Hotspot voucher cron sync notice (tenant #{$tid}): " . $hsCronErr->getMessage());
                }

                $settings = self::getSettings($tid);

                // If scheduled and PPPoE auto-cutoff is turned off by tenant, skip PPPoE cutoff below
                if ($triggerType === 'scheduled' && !$settings['autoCutoffEnabled']) {
                    continue;
                }

                $graceDays = (int)$settings['gracePeriodDays'];
                $vipExempt = !empty($settings['vipExemptFromCutoff']);
                $vipTotalGrace = $graceDays + (int)($settings['vipExtraGraceDays'] ?? 7);
                $cutoffAction = $settings['cutoffAction'];
                $suspProfile = $settings['suspendedProfileName'];
                $cutoffTime = self::normalizeCutoffTime($settings['cutoffTime'] ?? '10:00') . ':00';

                // 3a. Reseller-backed VIP & Postpaid Credit Auto-Renew (before cutoff evaluation)
                // If reseller/agent has wallet balance, renew 1 cycle, deduct reseller cost & set customer -balance.
                try {
                    $creditPass = CustomerWalletService::processResellerCreditAutoRenewals($db, $tid);
                    foreach ($creditPass['items'] ?? [] as $cItem) {
                        $cRes = $cItem['result'] ?? [];
                        $cIdItem = (int)($cItem['customer_id'] ?? 0);
                        if ($cItem['mode'] === 'reseller_credit' && $cIdItem > 0) {
                            try {
                                ActivityLogger::log([
                                    'tenant_id'   => $tid,
                                    'user_id'     => $cRes['reseller_id'] ?? null,
                                    'log_type'    => 'client_task',
                                    'action'      => 'auto_renew_reseller_credit',
                                    'module'      => 'billing',
                                    'target_id'   => (string)$cIdItem,
                                    'target_type' => 'customer',
                                    'description' => "Auto-Renewed " . strtoupper((string)($cRes['customer_category'] ?? 'VIP')) . " customer #{$cIdItem} on Reseller Credit (Deducted ৳{$cRes['amount_debited']} from reseller #{$cRes['reseller_id']}, Inv #{$cRes['invoice_number']}, Customer Balance: ৳{$cRes['wallet_balance']})",
                                    'metadata'    => [
                                        'customer_id'    => $cIdItem,
                                        'reseller_id'    => $cRes['reseller_id'] ?? null,
                                        'invoice_id'     => $cRes['invoice_id'] ?? null,
                                        'amount_debited' => $cRes['amount_debited'] ?? 0,
                                        'wallet_balance' => $cRes['wallet_balance'] ?? 0,
                                        'run_id'         => $runId,
                                    ],
                                ]);
                            } catch (\Throwable $cActErr) {}
                        }
                    }
                } catch (\Throwable $creditPassErr) {
                    error_log("Reseller credit auto-renew pass notice (tenant #{$tid}): " . $creditPassErr->getMessage());
                }

                // 4. Find expired customers respecting Free exemption + Admin-only VIP exemption/extra-grace policy
                // Note: Reseller/Agent-owned VIP & Postpaid share identical rules (no permanent free VIP bypass).
                $categoryFilter = "AND COALESCE(c.customer_category, 'prepaid') != 'free'";
                if ($vipExempt) {
                    $categoryFilter .= " AND NOT (COALESCE(c.customer_category, 'prepaid') = 'vip' AND LOWER(COALESCE(NULLIF(c.owner_role, ''), 'admin')) NOT IN ('reseller', 'sub_reseller', 'dealer', 'agent'))";
                }

                // 3b. Retry any pending router cutoffs (from earlier offline routers) + expired-but-active accounts
                self::retryPendingCutoffs($db, $tid, $categoryFilter, $settings, $mikrotikDisabledCount, $errorCount);

                // 3c. Audit all routers for expired customers manually reactivated on MikroTik (profile/secret tamper)
                self::auditRouterExpiredTampering($db, $tid, $categoryFilter, $settings, $mikrotikDisabledCount, $errorCount);

                $graceExpr = $vipExempt
                    ? "DATE_ADD(DATE(cs.expires_at), INTERVAL :grace DAY)"
                    : "DATE_ADD(DATE(cs.expires_at), INTERVAL (CASE WHEN COALESCE(c.customer_category, 'prepaid') = 'vip' AND LOWER(COALESCE(NULLIF(c.owner_role, ''), 'admin')) NOT IN ('reseller', 'sub_reseller', 'dealer', 'agent') THEN :vip_grace ELSE :grace END) DAY)";

                $query = "
                    SELECT 
                        c.customer_id,
                        c.customer_code,
                        c.full_name,
                        c.phone,
                        c.tenant_id,
                        COALESCE(c.customer_category, 'prepaid') AS customer_category,
                        cs.customer_service_id,
                        COALESCE(c.wallet_balance, 0.00) AS wallet_balance,
                    COALESCE(c.auto_renew, 1) AS auto_renew,
                    cs.expires_at,
                        cs.access_profile_id,
                        na.username as pppoe_username,
                        COALESCE(na.protocol, cs.protocol, 'pppoe') AS protocol,
                        nd.network_device_id,
                        nd.device_name,
                        nd.management_ip,
                        nd.management_port,
                        nd.api_type,
                        nd.web_port,
                        nd.api_username,
                        nd.api_password
                    FROM customer_services cs
                    JOIN customers c ON c.customer_id = cs.customer_id
                    LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                    LEFT JOIN network_devices nd ON nd.network_device_id = COALESCE(na.network_device_id, cs.network_device_id)
                    WHERE c.tenant_id = :tid
                      AND (cs.status = 'active' OR c.status = 'active')
                      AND COALESCE(c.billing_status, '') != 'Expired'
                      {$categoryFilter}
                      AND cs.expires_at IS NOT NULL
                      AND TIMESTAMP({$graceExpr}, :cutoff_time) <= NOW()
                    ORDER BY nd.network_device_id ASC
                ";

                $execParams = ['tid' => $tid, 'grace' => $graceDays, 'cutoff_time' => $cutoffTime];
                if (!$vipExempt) {
                    $execParams['vip_grace'] = $vipTotalGrace;
                }

                $stmtCust = $db->prepare($query);
                $stmtCust->execute($execParams);
                $expiredSubscribers = $stmtCust->fetchAll(PDO::FETCH_ASSOC);

                if (empty($expiredSubscribers)) {
                    continue;
                }

                // Pre-load WhatsApp tenant config once per tenant instead of per-customer inside loop
                $waCfg = null;
                try {
                    require_once __DIR__ . '/WhatsappService.php';
                    $waCfg = WhatsappService::getTenantConfig($db, $tid, false);
                } catch (\Throwable $waCfgErr) {
                    $waCfg = null;
                }

                // Group by Router
                $routerGroups = [];
                foreach ($expiredSubscribers as $s) {
                    $rId = (int)($s['network_device_id'] ?: 0);
                    $routerGroups[$rId][] = $s;
                }
                unset($expiredSubscribers);

                foreach ($routerGroups as $rId => $users) {
                    $apiClient = null;
                    $routerConfig = null;
                    $rPolicy = self::resolveEffectivePolicy($tid, $rId > 0 ? (int)$rId : null);
                    $rCutoffAction = $rPolicy['cutoffAction'] ?? $cutoffAction;
                    $rSuspProfile = $rPolicy['suspendedProfileName'] ?: $suspProfile;

                    if ($rId > 0 && !empty($users[0]['management_ip'])) {
                        $sample = $users[0];
                        $routerConfig = [
                            'network_device_id' => $rId,
                            'management_ip'   => $sample['management_ip'],
                            'management_port' => $sample['management_port'] ?: 8728,
                            'api_type'        => $sample['api_type'] ?? null,
                            'web_port'        => $sample['web_port'] ?? null,
                            'api_username'    => $sample['api_username'],
                            'api_password'    => $sample['api_password'],
                        ];
                        try {
                            $apiClient = MikrotikSyncService::connect($routerConfig, 3);
                            if ($apiClient) {
                                MikrotikSyncService::processPendingPppoeRenamesForRouter($db, $apiClient, (int)$rId);
                            }
                        } catch (\Throwable $e) {
                            $apiClient = null;
                        }
                    }

                    foreach ($users as $u) {
                        $cid = (int)$u['customer_id'];
                        $csid = (int)$u['customer_service_id'];
                        $uname = trim($u['pppoe_username'] ?? '');
                        $code = $u['customer_code'] ?: "CUST-{$cid}";
                        $routerActionStatus = 'db_only';

                        // 0. Check Customer Prepaid Wallet Auto-Renew BEFORE cutting off
                        try {
                            $arRes = CustomerWalletService::tryAutoRenewFromWallet($db, $tid, $cid, true, true);
                            if (!empty($arRes['renewed'])) {
                                if (!empty($u['phone'])) {
                                    try {
                                        $arMsg = "Dear {$u['full_name']}, your {$arRes['package_name']} plan (BDT " . number_format((float)$arRes['amount_deducted'], 0) . ") was auto-renewed from your wallet. Remaining wallet balance: BDT " . number_format((float)$arRes['wallet_balance'], 2) . ". Valid until " . date('d M Y', strtotime($arRes['new_expiry_date'])) . ".";
                                        SmsService::sendSingle($db, $tid, (string)$u['phone'], $arMsg, 'auto_renew');
                                    } catch (\Throwable $arSmsErr) {}
                                }
                                try {
                                    ActivityLogger::log([
                                        'tenant_id'   => $tid,
                                        'user_id'     => null,
                                        'log_type'    => 'client_task',
                                        'action'      => 'auto_renew_wallet',
                                        'module'      => 'billing',
                                        'target_id'   => (string)$cid,
                                        'target_type' => 'customer',
                                        'description' => "Auto-Renewed customer #{$code} ({$u['full_name']}) from Prepaid Wallet (৳{$arRes['amount_deducted']}, Inv #{$arRes['invoice_number']}, Remaining: ৳{$arRes['wallet_balance']})",
                                        'metadata'    => [
                                            'customer_id'     => $cid,
                                            'invoice_id'      => $arRes['invoice_id'],
                                            'amount_deducted' => $arRes['amount_deducted'],
                                            'wallet_balance'  => $arRes['wallet_balance'],
                                            'run_id'          => $runId,
                                        ],
                                    ]);
                                } catch (\Throwable $arActErr) {}
                                continue;
                            }
                        } catch (\Throwable $arErr) {
                            error_log("Customer wallet auto-renew notice (#{$cid}): " . $arErr->getMessage());
                        }

                        // 1. MikroTik Operation (supports PPPoE & Hotspot, RouterOS binary API and REST API v7)
                        $uProtocol = strtolower(trim((string)($u['protocol'] ?? 'pppoe')));
                        if ($apiClient && !empty($uname)) {
                            try {
                                if ($uProtocol === 'hotspot') {
                                    require_once __DIR__ . '/HotspotService.php';
                                    HotspotService::kickAndUpdateHotspotUser($apiClient, $uname, 'disable');
                                    $routerActionStatus = 'hotspot_disabled';
                                } else {
                                    $secrets = $apiClient->comm('/ppp/secret/print', ['?name' => $uname]);
                                    if (!empty($secrets[0]['.id'])) {
                                        $setParams = ['.id' => $secrets[0]['.id']];
                                        if ($rCutoffAction === 'suspended_profile') {
                                            $setParams['profile'] = $rSuspProfile;
                                            $setParams['disabled'] = 'no';
                                            $routerActionStatus = 'profile_suspended';
                                        } else {
                                            $setParams['disabled'] = 'yes';
                                            $routerActionStatus = 'secret_disabled';
                                        }
                                        $apiClient->comm('/ppp/secret/set', $setParams);

                                        $actives = $apiClient->comm('/ppp/active/print', ['?name' => $uname]);
                                        if (is_array($actives)) {
                                            foreach ($actives as $act) {
                                                if (!empty($act['.id'])) {
                                                    $apiClient->comm('/ppp/active/remove', ['.id' => $act['.id']]);
                                                }
                                            }
                                        }
                                    } else {
                                        $routerActionStatus = 'not_found';
                                    }
                                }
                                $mikrotikDisabledCount++;
                                self::clearPendingCutoff($db, $cid);
                                if ($routerActionStatus === 'secret_disabled' || $routerActionStatus === 'hotspot_disabled') {
                                    $db->prepare("UPDATE customer_network_accounts SET status = 'disabled', is_online = 0 WHERE customer_id = :cid")
                                       ->execute(['cid' => $cid]);
                                }
                            } catch (\Throwable $mEx) {
                                $errorCount++;
                                $routerActionStatus = 'router_error: ' . $mEx->getMessage();
                                self::recordPendingCutoff($db, $tid, $cid, $rId, $uname, $rCutoffAction, $rSuspProfile, $routerActionStatus);
                            }
                        } elseif (!empty($uname) && $rId > 0) {
                            $routerActionStatus = 'router_offline_queued';
                            self::recordPendingCutoff($db, $tid, $cid, $rId, $uname, $rCutoffAction, $rSuspProfile, 'Router offline during auto-cutoff');
                        }

                        // 2. Update Database Record
                        self::markCustomerExpiredInDb($db, $cid, $csid);
                        $processedCount++;

                        // 3. Send Cutoff SMS Alert (with instant Public Topup link) if enabled
                        if (!empty($settings['sendCutoffSms']) && !empty($u['phone'])) {
                            try {
                                $payLink = self::buildPublicPaymentUrl($tid, $code);
                                $cutoffMsg = "Dear {$u['full_name']}, your internet connection ({$code}) has been disconnected due to expiry. Pay now to reconnect instantly: {$payLink}";
                                SmsService::sendSingle($db, $tid, (string)$u['phone'], $cutoffMsg, 'expiry_cutoff');
                            } catch (\Throwable $smsEx) {}
                        }
                        if (!empty($u['phone']) && $waCfg !== null) {
                            try {
                                $payLink = $payLink ?? self::buildPublicPaymentUrl($tid, $code);
                                $waCutoffMsg = WhatsappService::renderTemplate($waCfg['tplExpiryCutoff'], [
                                    'name' => (string)($u['full_name'] ?: 'Customer'),
                                    'customer_id' => $code,
                                    'amount' => (string)($u['package_price'] ?? ''),
                                    'payment_link' => $payLink,
                                ]);
                                WhatsappService::enqueueCustomerNotification($db, $tid, (string)$u['phone'], (string)($u['full_name'] ?: 'Customer'), $waCutoffMsg, 'expiry_cutoff', false);
                            } catch (\Throwable $waEx) {}
                        }

                        // 4. Log Audit Activity
                        try {
                            ActivityLogger::log([
                                'tenant_id' => $tid,
                                'user_id' => null,
                                'log_type' => 'client_task',
                                'action' => 'auto_cutoff',
                                'module' => 'billing',
                                'target_id' => (string)$cid,
                                'target_type' => 'customer',
                                'description' => "Auto-Cutoff: Suspended customer #{$code} ({$u['full_name']}) due to subscription expiry ({$u['expires_at']}) [MikroTik: {$routerActionStatus}]",
                                'metadata' => [
                                    'customer_id' => $cid,
                                    'customer_code' => $code,
                                    'customer_category' => $u['customer_category'] ?? 'prepaid',
                                    'expires_at' => $u['expires_at'],
                                    'router_action' => $routerActionStatus,
                                    'run_id' => $runId,
                                ],
                            ]);
                        } catch (\Throwable $actEx) {}

                        if (count($affectedSubscribers) < 200) {
                            $affectedSubscribers[] = [
                                'customerId' => $cid,
                                'customerCode' => $code,
                                'name' => $u['full_name'],
                                'pppoeUsername' => $uname,
                                'expiresAt' => $u['expires_at'],
                                'routerStatus' => $routerActionStatus,
                            ];
                        }
                        unset($payLink);
                    }

                    if ($apiClient) {
                        try {
                            $apiClient->disconnect();
                        } catch (\Throwable $e) {}
                    }
                }
                unset($routerGroups);
                try {
                    require_once __DIR__ . '/RedisClient.php';
                    RedisClient::invalidateTenantScope($tid, ['dash', 'areas']);
                } catch (\Throwable $ignored) {}
            }

            $durationMs = (int)round((microtime(true) - $startTime) * 1000);

            $updateRun = $db->prepare("UPDATE billing_cron_runs SET 
                status = 'completed',
                expired_processed = :exp,
                mikrotik_disabled = :mt,
                error_count = :err,
                details = :det,
                duration_ms = :dur,
                completed_at = NOW()
                WHERE id = :rid");

            $updateRun->execute([
                'exp' => $processedCount,
                'mt' => $mikrotikDisabledCount,
                'err' => $errorCount,
                'det' => json_encode(array_slice($affectedSubscribers, 0, 50), JSON_UNESCAPED_UNICODE),
                'dur' => $durationMs,
                'rid' => $runId,
            ]);

            return [
                'success' => true,
                'runId' => $runId,
                'triggerType' => $triggerType,
                'status' => 'completed',
                'expiredProcessed' => $processedCount,
                'mikrotikDisabled' => $mikrotikDisabledCount,
                'remindersSent' => $remindersSent,
                'errorCount' => $errorCount,
                'durationMs' => $durationMs,
                'affectedSubscribers' => $affectedSubscribers,
                'timestamp' => date('c'),
            ];

        } catch (\Throwable $e) {
            $durationMs = (int)round((microtime(true) - $startTime) * 1000);
            $db->prepare("UPDATE billing_cron_runs SET status = 'failed', error_count = 1, duration_ms = :dur, completed_at = NOW() WHERE id = :rid")
               ->execute(['dur' => $durationMs, 'rid' => $runId]);

            error_log("AutoCutoff Fatal Exception: " . $e->getMessage());
            return [
                'success' => false,
                'runId' => $runId,
                'error' => 'Auto-cutoff execution encountered an unexpected error.',
                'durationMs' => $durationMs,
            ];
        } finally {
            try {
                $relStmt = $db->prepare("SELECT RELEASE_LOCK(:lname)");
                $relStmt->execute(['lname' => $lockName]);
            } catch (\Throwable $ignored) {}
        }
    }

    private static function ensurePendingCutoffTable(PDO $db): void {
        try {
            $db->exec("CREATE TABLE IF NOT EXISTS `pending_router_cutoffs` (
                `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
                `tenant_id` bigint(20) unsigned NOT NULL,
                `customer_id` bigint(20) unsigned NOT NULL,
                `network_device_id` bigint(20) unsigned NOT NULL DEFAULT 0,
                `pppoe_username` varchar(100) NOT NULL,
                `cutoff_action` varchar(32) NOT NULL DEFAULT 'disable_secret',
                `suspended_profile` varchar(100) NOT NULL DEFAULT 'Expired_Profile',
                `last_error` varchar(255) DEFAULT NULL,
                `attempts` int(10) unsigned NOT NULL DEFAULT 1,
                `created_at` datetime NOT NULL DEFAULT current_timestamp(),
                `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (`id`),
                UNIQUE KEY `uq_prc_cust` (`customer_id`),
                KEY `idx_prc_tenant_dev` (`tenant_id`, `network_device_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (\Throwable $e) {
            error_log('ensurePendingCutoffTable error: ' . $e->getMessage());
        }
    }

    private static function recordPendingCutoff(
        PDO $db,
        int $tenantId,
        int $customerId,
        int $deviceId,
        string $username,
        string $cutoffAction,
        string $suspProfile,
        string $errorMsg
    ): void {
        try {
            $db->prepare("INSERT INTO pending_router_cutoffs
                (tenant_id, customer_id, network_device_id, pppoe_username, cutoff_action, suspended_profile, last_error, attempts)
                VALUES (:tid, :cid, :did, :uname, :act, :prof, :err, 1)
                ON DUPLICATE KEY UPDATE
                    network_device_id = VALUES(network_device_id),
                    pppoe_username = VALUES(pppoe_username),
                    cutoff_action = VALUES(cutoff_action),
                    suspended_profile = VALUES(suspended_profile),
                    last_error = VALUES(last_error),
                    attempts = attempts + 1,
                    updated_at = NOW()")
               ->execute([
                   'tid' => $tenantId,
                   'cid' => $customerId,
                   'did' => $deviceId,
                   'uname' => $username,
                   'act' => $cutoffAction,
                   'prof' => $suspProfile,
                   'err' => substr($errorMsg, 0, 255),
               ]);
        } catch (\Throwable $e) {
            error_log("recordPendingCutoff error (#{$customerId}): " . $e->getMessage());
        }
    }

    private static function clearPendingCutoff(PDO $db, int $customerId): void {
        try {
            $db->prepare("DELETE FROM pending_router_cutoffs WHERE customer_id = :cid")
               ->execute(['cid' => $customerId]);
        } catch (\Throwable $e) {}
    }

    /**
     * Retry queued router cutoffs (from previously offline routers) and also catch any
     * expired customer still marked active in disable_secret mode.
     */
    private static function retryPendingCutoffs(
        PDO $db,
        int $tid,
        string $categoryFilter,
        array $settings,
        int &$mikrotikDisabledCount,
        int &$errorCount
    ): void {
        try {
            // 1. Clean up pending rows for customers who were renewed or cancelled in the meantime
            $db->prepare("DELETE prc FROM pending_router_cutoffs prc
                JOIN customers c ON c.customer_id = prc.customer_id
                LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                WHERE prc.tenant_id = :tid
                  AND (c.billing_status != 'Expired' OR c.status IN ('cancelled', 'terminated') OR (cs.expires_at IS NOT NULL AND cs.expires_at > NOW()))")
               ->execute(['tid' => $tid]);

            // 2. Fetch pending queue + expired accounts still marked active on MikroTik
            $stmt = $db->prepare("
                SELECT
                    c.customer_id,
                    c.billing_status,
                    COALESCE(na.network_device_id, prc.network_device_id, 0) AS network_device_id,
                    COALESCE(na.username, prc.pppoe_username) AS pppoe_username,
                    nd.management_ip,
                    nd.management_port,
                    nd.api_type,
                    nd.web_port,
                    nd.api_username,
                    nd.api_password,
                    (prc.id IS NOT NULL) AS is_queued
                FROM customers c
                JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                LEFT JOIN pending_router_cutoffs prc ON prc.customer_id = c.customer_id
                LEFT JOIN network_devices nd ON nd.network_device_id = COALESCE(na.network_device_id, prc.network_device_id)
                WHERE c.tenant_id = :tid
                  AND c.billing_status = 'Expired'
                  AND c.status = 'active'
                  {$categoryFilter}
                  AND na.username IS NOT NULL AND na.username != ''
                  AND (
                    (prc.id IS NOT NULL AND prc.attempts < 36 AND prc.updated_at <= DATE_SUB(NOW(), INTERVAL LEAST(60, prc.attempts * 2) MINUTE))
                    OR (prc.id IS NULL AND na.status = 'active')
                  )
                ORDER BY network_device_id ASC
            ");
            $stmt->execute(['tid' => $tid]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($rows)) {
                return;
            }

            $grouped = [];
            foreach ($rows as $row) {
                $rId = (int)($row['network_device_id'] ?: 0);
                if ($rId <= 0 || empty($row['management_ip'])) {
                    continue;
                }
                $grouped[$rId][] = $row;
            }

            foreach ($grouped as $rId => $users) {
                $rPolicy = self::resolveEffectivePolicy($tid, (int)$rId);
                $rCutoffAction = $rPolicy['cutoffAction'] ?? ($settings['cutoffAction'] ?? 'disable_secret');
                $rSuspProfile = $rPolicy['suspendedProfileName'] ?: ($settings['suspendedProfileName'] ?? 'Expired_Profile');

                // In suspended_profile mode, na.status stays 'active' intentionally; only process queued retries
                $toProcess = array_filter($users, static function ($u) use ($rCutoffAction) {
                    return !empty($u['is_queued']) || $rCutoffAction === 'disable_secret';
                });
                if (empty($toProcess)) {
                    continue;
                }

                $sample = reset($toProcess);
                $routerConfig = [
                    'network_device_id' => $rId,
                    'management_ip'   => $sample['management_ip'],
                    'management_port' => $sample['management_port'] ?: 8728,
                    'api_type'        => $sample['api_type'] ?? null,
                    'web_port'        => $sample['web_port'] ?? null,
                    'api_username'    => $sample['api_username'],
                    'api_password'    => $sample['api_password'],
                ];

                $apiClient = null;
                try {
                    $apiClient = MikrotikSyncService::connect($routerConfig, 3);
                } catch (\Throwable $e) {
                    $apiClient = null;
                }

                if (!$apiClient) {
                    foreach ($toProcess as $u) {
                        self::recordPendingCutoff($db, $tid, (int)$u['customer_id'], $rId, trim((string)$u['pppoe_username']), $rCutoffAction, $rSuspProfile, 'Router still offline');
                    }
                    continue;
                }

                try {
                    MikrotikSyncService::processPendingPppoeRenamesForRouter($db, $apiClient, (int)$rId);
                    foreach ($toProcess as $u) {
                        $cid = (int)$u['customer_id'];
                        $uname = trim((string)$u['pppoe_username']);
                        try {
                            $secrets = $apiClient->comm('/ppp/secret/print', ['?name' => $uname]);
                            if (!empty($secrets[0]['.id'])) {
                                $setParams = ['.id' => $secrets[0]['.id']];
                                if ($rCutoffAction === 'suspended_profile') {
                                    $setParams['profile'] = $rSuspProfile;
                                    $setParams['disabled'] = 'no';
                                } else {
                                    $setParams['disabled'] = 'yes';
                                }
                                $apiClient->comm('/ppp/secret/set', $setParams);

                                $actives = $apiClient->comm('/ppp/active/print', ['?name' => $uname]);
                                if (is_array($actives)) {
                                    foreach ($actives as $act) {
                                        if (!empty($act['.id'])) {
                                            $apiClient->comm('/ppp/active/remove', ['.id' => $act['.id']]);
                                        }
                                    }
                                }
                            }
                            self::clearPendingCutoff($db, $cid);
                            if ($rCutoffAction === 'disable_secret') {
                                $db->prepare("UPDATE customer_network_accounts SET status = 'disabled', is_online = 0 WHERE customer_id = :cid")
                                   ->execute(['cid' => $cid]);
                            }
                            $mikrotikDisabledCount++;
                        } catch (\Throwable $mEx) {
                            $errorCount++;
                            self::recordPendingCutoff($db, $tid, $cid, $rId, $uname, $rCutoffAction, $rSuspProfile, 'Retry error: ' . $mEx->getMessage());
                        }
                    }
                } finally {
                    $apiClient->disconnect();
                }
            }
        } catch (\Throwable $e) {
            error_log("retryPendingCutoffs error (tenant #{$tid}): " . $e->getMessage());
        }
    }

    public static function ensureTamperAlertsTable(PDO $db): void {
        try {
            $db->exec("CREATE TABLE IF NOT EXISTS `router_tamper_alerts` (
                `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
                `tenant_id` bigint(20) unsigned NOT NULL,
                `network_device_id` bigint(20) unsigned NOT NULL DEFAULT 0,
                `customer_id` bigint(20) unsigned NOT NULL,
                `pppoe_username` varchar(100) NOT NULL,
                `expected_state` varchar(100) NOT NULL,
                `found_profile` varchar(100) DEFAULT NULL,
                `action_taken` varchar(50) NOT NULL DEFAULT 're_locked',
                `status` enum('open','resolved') NOT NULL DEFAULT 'open',
                `detected_count` int(10) unsigned NOT NULL DEFAULT 1,
                `first_detected_at` datetime NOT NULL DEFAULT current_timestamp(),
                `last_detected_at` datetime NOT NULL DEFAULT current_timestamp(),
                `resolved_at` datetime DEFAULT NULL,
                `resolved_by` bigint(20) unsigned DEFAULT NULL,
                PRIMARY KEY (`id`),
                KEY `idx_rta_tenant_status` (`tenant_id`, `status`, `last_detected_at`),
                KEY `idx_rta_cust` (`customer_id`, `status`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (\Throwable $e) {
            error_log('ensureTamperAlertsTable error: ' . $e->getMessage());
        }
    }

    private static function recordTamperAlert(
        PDO $db,
        int $tid,
        int $deviceId,
        int $customerId,
        string $username,
        string $expectedState,
        string $foundProfile,
        string $actionTaken
    ): void {
        try {
            $st = $db->prepare("SELECT id FROM router_tamper_alerts WHERE tenant_id = :tid AND customer_id = :cid AND status = 'open' LIMIT 1");
            $st->execute(['tid' => $tid, 'cid' => $customerId]);
            $existingId = $st->fetchColumn();

            if ($existingId) {
                $db->prepare("UPDATE router_tamper_alerts
                    SET network_device_id = :did,
                        pppoe_username = :uname,
                        expected_state = :exp,
                        found_profile = :fprof,
                        action_taken = :act,
                        detected_count = detected_count + 1,
                        last_detected_at = NOW()
                    WHERE id = :id")
                   ->execute([
                       'did' => $deviceId,
                       'uname' => $username,
                       'exp' => $expectedState,
                       'fprof' => $foundProfile,
                       'act' => $actionTaken,
                       'id' => (int)$existingId,
                   ]);
            } else {
                $db->prepare("INSERT INTO router_tamper_alerts
                    (tenant_id, network_device_id, customer_id, pppoe_username, expected_state, found_profile, action_taken, status, detected_count, first_detected_at, last_detected_at)
                    VALUES (:tid, :did, :cid, :uname, :exp, :fprof, :act, 'open', 1, NOW(), NOW())")
                   ->execute([
                       'tid' => $tid,
                       'did' => $deviceId,
                       'cid' => $customerId,
                       'uname' => $username,
                       'exp' => $expectedState,
                       'fprof' => $foundProfile,
                       'act' => $actionTaken,
                   ]);
            }
        } catch (\Throwable $e) {
            error_log("recordTamperAlert error (#{$customerId}): " . $e->getMessage());
        }
    }

    /**
     * Bulk-audit each router's /ppp/secret/print against DB Expired customers to catch
     * unauthorized manual profile changes or re-enabling on MikroTik, then re-lock them.
     */
    private static function auditRouterExpiredTampering(
        PDO $db,
        int $tid,
        string $categoryFilter,
        array $settings,
        int &$mikrotikDisabledCount,
        int &$errorCount
    ): void {
        try {
            // Auto-resolve open alerts for customers who were renewed or cancelled
            $db->prepare("UPDATE router_tamper_alerts rta
                JOIN customers c ON c.customer_id = rta.customer_id
                LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                SET rta.status = 'resolved', rta.resolved_at = NOW()
                WHERE rta.tenant_id = :tid
                  AND rta.status = 'open'
                  AND (c.billing_status != 'Expired' OR c.status IN ('cancelled', 'terminated') OR (cs.expires_at IS NOT NULL AND cs.expires_at > NOW()))")
               ->execute(['tid' => $tid]);

            $stmt = $db->prepare("
                SELECT
                    c.customer_id,
                    c.customer_code,
                    c.full_name,
                    na.network_device_id,
                    na.username AS pppoe_username,
                    nd.device_name,
                    nd.management_ip,
                    nd.management_port,
                    nd.api_type,
                    nd.web_port,
                    nd.api_username,
                    nd.api_password
                FROM customers c
                JOIN customer_network_accounts na ON na.customer_id = c.customer_id
                JOIN network_devices nd ON nd.network_device_id = na.network_device_id
                LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
                WHERE c.tenant_id = :tid
                  AND c.billing_status = 'Expired'
                  AND c.status = 'active'
                  {$categoryFilter}
                  AND (cs.expires_at IS NULL OR cs.expires_at <= NOW())
                  AND na.protocol = 'pppoe'
                  AND na.username IS NOT NULL AND na.username != ''
                  AND nd.management_ip IS NOT NULL AND nd.management_ip != ''
                ORDER BY na.network_device_id ASC
            ");
            $stmt->execute(['tid' => $tid]);
            $expiredRows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($expiredRows)) {
                return;
            }

            $grouped = [];
            foreach ($expiredRows as $row) {
                $rId = (int)$row['network_device_id'];
                if ($rId > 0) {
                    $grouped[$rId][] = $row;
                }
            }

            foreach ($grouped as $rId => $users) {
                $rPolicy = self::resolveEffectivePolicy($tid, (int)$rId);
                $rCutoffAction = $rPolicy['cutoffAction'] ?? ($settings['cutoffAction'] ?? 'disable_secret');
                $rSuspProfile = $rPolicy['suspendedProfileName'] ?: ($settings['suspendedProfileName'] ?? 'Expired_Profile');

                $sample = $users[0];
                $routerConfig = [
                    'network_device_id' => $rId,
                    'management_ip'   => $sample['management_ip'],
                    'management_port' => $sample['management_port'] ?: 8728,
                    'api_type'        => $sample['api_type'] ?? null,
                    'web_port'        => $sample['web_port'] ?? null,
                    'api_username'    => $sample['api_username'],
                    'api_password'    => $sample['api_password'],
                ];

                $apiClient = null;
                try {
                    $apiClient = MikrotikSyncService::connect($routerConfig, 3);
                    if (!$apiClient) {
                        continue;
                    }
                    $allSecrets = $apiClient->comm('/ppp/secret/print');
                    if (!is_array($allSecrets)) {
                        $apiClient->disconnect();
                        continue;
                    }

                    $secretMap = [];
                    foreach ($allSecrets as $sec) {
                        $n = strtolower(trim((string)($sec['name'] ?? '')));
                        if ($n !== '') {
                            $secretMap[$n] = $sec;
                        }
                    }

                    foreach ($users as $u) {
                        $cid = (int)$u['customer_id'];
                        $uname = trim((string)$u['pppoe_username']);
                        $sec = $secretMap[strtolower($uname)] ?? null;
                        if (!$sec || empty($sec['.id'])) {
                            continue;
                        }

                        $isDisabled = (($sec['disabled'] ?? 'false') === 'true');
                        $currentProfile = trim((string)($sec['profile'] ?? 'default'));

                        $isTampered = ($rCutoffAction === 'suspended_profile')
                            ? (!$isDisabled && strcasecmp($currentProfile, $rSuspProfile) !== 0)
                            : (!$isDisabled);

                        if (!$isTampered) {
                            continue;
                        }

                        $expectedState = ($rCutoffAction === 'suspended_profile') ? $rSuspProfile : 'disabled';
                        $actionTaken = 're_locked';
                        try {
                            $setParams = ['.id' => $sec['.id']];
                            if ($rCutoffAction === 'suspended_profile') {
                                $setParams['profile'] = $rSuspProfile;
                                $setParams['disabled'] = 'no';
                            } else {
                                $setParams['disabled'] = 'yes';
                            }
                            $apiClient->comm('/ppp/secret/set', $setParams);

                            $actives = $apiClient->comm('/ppp/active/print', ['?name' => $uname]);
                            if (is_array($actives)) {
                                foreach ($actives as $act) {
                                    if (!empty($act['.id'])) {
                                        $apiClient->comm('/ppp/active/remove', ['.id' => $act['.id']]);
                                    }
                                }
                            }

                            if ($rCutoffAction === 'disable_secret') {
                                $db->prepare("UPDATE customer_network_accounts SET status = 'disabled', is_online = 0 WHERE customer_id = :cid")
                                   ->execute(['cid' => $cid]);
                            }
                            $mikrotikDisabledCount++;
                        } catch (\Throwable $reLockErr) {
                            $errorCount++;
                            $actionTaken = 'detected';
                        }

                        self::recordTamperAlert($db, $tid, $rId, $cid, $uname, $expectedState, $currentProfile, $actionTaken);

                        try {
                            $code = $u['customer_code'] ?: "CUST-{$cid}";
                            ActivityLogger::log([
                                'tenant_id'   => $tid,
                                'user_id'     => null,
                                'log_type'    => 'security',
                                'action'      => 'router_tamper_detected',
                                'module'      => 'billing',
                                'target_id'   => (string)$cid,
                                'target_type' => 'customer',
                                'description' => "Tamper Alert: Expired customer #{$code} ({$uname}) was active on router '{$sample['device_name']}' with profile '{$currentProfile}' (expected '{$expectedState}'). Action: {$actionTaken}.",
                                'metadata'    => [
                                    'customer_id'    => $cid,
                                    'pppoe_username' => $uname,
                                    'found_profile'  => $currentProfile,
                                    'expected_state' => $expectedState,
                                    'action_taken'   => $actionTaken,
                                ],
                            ]);
                        } catch (\Throwable $actErr) {}
                    }

                    $apiClient->disconnect();
                } catch (\Throwable $rErr) {
                    // Router unreachable during audit; skip silently
                }
            }
        } catch (\Throwable $e) {
            error_log("auditRouterExpiredTampering error (tenant #{$tid}): " . $e->getMessage());
        }
    }

    /**
     * Mark customer, service, and network account as inactive/expired in DB
     * Note: Expired customers keep status = 'active' (with billing_status = 'Expired')
     * so they are NOT confused with manually suspended accounts.
     */
    private static function markCustomerExpiredInDb(PDO $db, int $customerId, ?int $customerServiceId): void {
        try {
            $db->prepare("UPDATE customers SET billing_status = 'Expired', updated_at = NOW() WHERE customer_id = :cid AND status != 'suspended'")
               ->execute(['cid' => $customerId]);

            if ($customerServiceId) {
                $db->prepare("UPDATE customer_services SET status = 'inactive', updated_at = NOW() WHERE customer_service_id = :sid")
                   ->execute(['sid' => $customerServiceId]);
            }

            $db->prepare("UPDATE customers SET status = 'active' WHERE customer_id = :cid AND status = 'pending_activation'")
               ->execute(['cid' => $customerId]);

            $stTid = $db->prepare("SELECT tenant_id FROM customers WHERE customer_id = :cid LIMIT 1");
            $stTid->execute(['cid' => $customerId]);
            $cTid = (int)($stTid->fetchColumn() ?: 1);
            require_once __DIR__ . '/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $cTid,
                'user_id' => null,
                'log_type' => 'activity',
                'action' => 'auto_expire',
                'module' => 'billing',
                'target_id' => (string)$customerId,
                'target_type' => 'customer',
                'description' => 'Customer subscription expired by auto-cutoff engine',
            ]);
        } catch (\Throwable $e) {
            error_log("Failed to mark customer #{$customerId} expired: " . $e->getMessage());
        }
    }

    /**
     * Get Live Status & Telemetry
     */
    public static function getStatus(?int $tenantId = null): array {
        $db = Database::getConnection();

        $lastRunStmt = $db->prepare("SELECT * FROM billing_cron_runs 
            WHERE (:tid IS NULL OR tenant_id = :tid OR tenant_id IS NULL) 
            ORDER BY id DESC LIMIT 1");
        $lastRunStmt->execute(['tid' => $tenantId]);
        $lastRun = $lastRunStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        if ($lastRun && !empty($lastRun['details'])) {
            $lastRun['details'] = json_decode($lastRun['details'], true);
        }

        $settings = $tenantId ? self::getSettings($tenantId) : self::getSettings(1);
        $graceDays = (int)($settings['gracePeriodDays'] ?? 0);
        $vipExempt = !empty($settings['vipExemptFromCutoff']);
        $vipTotalGrace = $graceDays + (int)($settings['vipExtraGraceDays'] ?? 7);
        $cutoffTime = self::normalizeCutoffTime($settings['cutoffTime'] ?? '10:00') . ':00';
        $cutoffExpr = $vipExempt
            ? "TIMESTAMP(DATE_ADD(DATE(cs.expires_at), INTERVAL {$graceDays} DAY), :ct)"
            : "TIMESTAMP(DATE_ADD(DATE(cs.expires_at), INTERVAL (CASE WHEN COALESCE(c.customer_category, 'prepaid') = 'vip' THEN {$vipTotalGrace} ELSE {$graceDays} END) DAY), :ct)";

        $tidVal = ($tenantId !== null && $tenantId > 0) ? (int)$tenantId : null;
        $whereTid = $tidVal !== null ? "AND c.tenant_id = :tid" : "";
        $tidParams = $tidVal !== null ? ['tid' => $tidVal] : [];
        $ctParams = array_merge($tidParams, ['ct' => $cutoffTime]);

        $catFilter = "AND COALESCE(c.customer_category, 'prepaid') != 'free'";
        if ($vipExempt) {
            $catFilter .= " AND COALESCE(c.customer_category, 'prepaid') != 'vip'";
        }

        $st1 = $db->prepare("SELECT COUNT(*) FROM customer_services cs JOIN customers c ON c.customer_id = cs.customer_id WHERE (cs.status = 'active' OR c.status = 'active') {$whereTid}");
        $st1->execute($tidParams);
        $activeCount = (int)$st1->fetchColumn();

        $st2 = $db->prepare("SELECT COUNT(*) FROM customer_services cs JOIN customers c ON c.customer_id = cs.customer_id WHERE (cs.status = 'active' OR c.status = 'active') AND COALESCE(c.customer_category, 'prepaid') != 'free' AND cs.expires_at IS NOT NULL AND {$cutoffExpr} > NOW() AND {$cutoffExpr} <= DATE_ADD(NOW(), INTERVAL 3 DAY) {$whereTid}");
        $st2->execute(array_merge($tidParams, ['ct' => $cutoffTime]));
        $expiringIn3Days = (int)$st2->fetchColumn();

        $st3 = $db->prepare("SELECT COUNT(*) FROM customer_services cs JOIN customers c ON c.customer_id = cs.customer_id WHERE (cs.status = 'active' OR c.status = 'active') {$catFilter} AND cs.expires_at IS NOT NULL AND {$cutoffExpr} <= NOW() {$whereTid}");
        $st3->execute($ctParams);
        $expiredReadyForCutoff = (int)$st3->fetchColumn();

        $st4 = $db->prepare("SELECT COUNT(*) FROM customer_services cs JOIN customers c ON c.customer_id = cs.customer_id WHERE (cs.status = 'suspended' OR c.status = 'inactive') {$whereTid}");
        $st4->execute($tidParams);
        $suspendedCount = (int)$st4->fetchColumn();

        $st5 = $db->prepare("SELECT COUNT(*) FROM customers c WHERE c.customer_category = 'vip' AND c.status NOT IN ('cancelled', 'terminated') {$whereTid}");
        $st5->execute($tidParams);
        $vipCount = (int)$st5->fetchColumn();

        $st6 = $db->prepare("SELECT COUNT(*) FROM customers c WHERE c.customer_category = 'free' AND c.status NOT IN ('cancelled', 'terminated') {$whereTid}");
        $st6->execute($tidParams);
        $freeCount = (int)$st6->fetchColumn();

        $remindersSentToday = 0;
        $recentReminders = [];
        try {
            $stRemToday = $db->prepare("SELECT COUNT(*) FROM billing_reminder_logs brl WHERE DATE(brl.sent_at) = CURDATE() AND brl.status = 'sent' " . ($tidVal !== null ? "AND brl.tenant_id = :tid" : ""));
            $stRemToday->execute($tidParams);
            $remindersSentToday = (int)$stRemToday->fetchColumn();
            $remStmt = $db->prepare("
                SELECT brl.id, brl.customer_id, c.customer_code, c.full_name, brl.milestone_days, brl.target_expiry_date, brl.channel, brl.recipient, brl.payment_url, brl.status, brl.sent_at
                FROM billing_reminder_logs brl
                LEFT JOIN customers c ON c.customer_id = brl.customer_id
                WHERE (:tid IS NULL OR brl.tenant_id = :tid)
                ORDER BY brl.id DESC LIMIT 15
            ");
            $remStmt->execute(['tid' => $tenantId]);
            $recentReminders = $remStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $ignored) {}

        $historyStmt = $db->prepare("SELECT id, tenant_id, trigger_type, status, expired_processed, mikrotik_disabled, error_count, duration_ms, started_at, completed_at 
            FROM billing_cron_runs 
            WHERE (:tid IS NULL OR tenant_id = :tid OR tenant_id IS NULL) 
            ORDER BY id DESC LIMIT 10");
        $historyStmt->execute(['tid' => $tenantId]);
        $history = $historyStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $routers = [];
        try {
            $rStmt = $db->prepare("SELECT network_device_id, device_name, management_ip, connection_mode, status
                FROM network_devices
                WHERE (:tid IS NULL OR tenant_id = :tid)
                  AND (device_type = 'router' OR LOWER(COALESCE(vendor, '')) = 'mikrotik')
                  AND status != 'inactive'
                  AND COALESCE(management_ip, '') != ''
                ORDER BY device_name ASC");
            $rStmt->execute(['tid' => $tidVal]);
            $rawRouters = $rStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
            $policyTid = $tidVal ?: 1;
            foreach ($rawRouters as $rr) {
                $rPolicy = self::resolveEffectivePolicy($policyTid, (int)$rr['network_device_id']);
                $rr['policy'] = $rPolicy;
                $routers[] = $rr;
            }
        } catch (\Throwable $ignored) {}

        return [
            'engineStatus' => 'ready',
            'serverTime' => date('c'),
            'settings' => $settings,
            'routers' => $routers,
            'metrics' => [
                'totalActive' => $activeCount,
                'expiringIn3Days' => $expiringIn3Days,
                'expiredReadyForCutoff' => $expiredReadyForCutoff,
                'totalSuspended' => $suspendedCount,
                'vipCount' => $vipCount,
                'freeCount' => $freeCount,
                'remindersSentToday' => $remindersSentToday,
            ],
            'lastRun' => $lastRun ? [
                'id' => (int)$lastRun['id'],
                'triggerType' => $lastRun['trigger_type'],
                'status' => $lastRun['status'],
                'expiredProcessed' => (int)$lastRun['expired_processed'],
                'mikrotikDisabled' => (int)$lastRun['mikrotik_disabled'],
                'errorCount' => (int)$lastRun['error_count'],
                'durationMs' => (int)$lastRun['duration_ms'],
                'startedAt' => $lastRun['started_at'],
                'completedAt' => $lastRun['completed_at'],
            ] : null,
            'history' => $history,
            'recentReminders' => $recentReminders,
        ];
    }
}
