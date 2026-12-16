<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';

class SaaSPlatformBillingController {
    private static function checkSaasAdmin(array|string $perms = 'saas_manage_billing'): array {
        require_once __DIR__ . '/../lib/SaasPermissionService.php';
        require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
        [$user, $db] = SaasPermissionService::requireAny($perms);
        SaaSSchemaHelper::ensureTables($db);
        return $user;
    }

    /**
     * GET /saas/billing/overview
     * Complete platform subscription billing telemetry:
     * - Paid ISPs
     * - Due / Overdue ISPs
     * - Free Trial ISPs
     * - Invoices list
     * - Metrics (MRR, Total Paid, Total Due, Trial count)
     */
    public static function overview(): void {
        self::checkSaasAdmin(['saas_view_billing', 'saas_manage_billing']);
        $db = Database::getConnection();

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        TenantBillingGuardService::ensureDefaultTenantExpiries($db);

        require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
        $activeCustomersSub = SaaSPackageAutoUpgradeService::activeCustomersSubquery('t.tenant_id');

        // 1. Fetch all tenants with package and invoice aggregates
        $stmt = $db->query("SELECT 
            t.tenant_id,
            t.tenant_code,
            t.tenant_name,
            t.business_email,
            t.business_phone,
            t.status as tenant_status,
            t.trial_ends_at,
            t.next_billing_date,
            t.created_at,
            p.id as package_id,
            p.code as package_code,
            p.name as package_name,
            p.price as package_price,
            p.billing_cycle,
            p.max_customers,
            p.max_routers,
            p.max_olts,
            p.max_users,
            p.map_enabled,
            p.monitoring_enabled,
            p.sms_enabled,
            p.customer_portal_enabled,
            p.reseller_enabled,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.tenant_id) as total_customers,
            {$activeCustomersSub} as active_customers,
            (SELECT COUNT(*) FROM network_devices nd WHERE nd.tenant_id = t.tenant_id AND nd.device_type = 'router') as total_routers,
            (SELECT COALESCE(SUM(amount), 0) FROM saas_invoices si WHERE si.tenant_id = t.tenant_id) as total_invoiced,
            (SELECT COALESCE(SUM(paid_amount), 0) FROM saas_invoices si WHERE si.tenant_id = t.tenant_id) as total_paid,
            (SELECT COALESCE(SUM(balance_due), 0) FROM saas_invoices si WHERE si.tenant_id = t.tenant_id AND si.status IN ('due', 'overdue')) as total_due,
            (SELECT MAX(paid_at) FROM saas_invoices si WHERE si.tenant_id = t.tenant_id AND si.status = 'paid') as last_payment_date,
            (SELECT MIN(due_date) FROM saas_invoices si WHERE si.tenant_id = t.tenant_id AND si.status IN ('due', 'overdue')) as next_due_date
            FROM tenants t
            LEFT JOIN saas_packages p ON p.id = t.saas_package_id
            ORDER BY total_due DESC, t.tenant_id ASC");
        
        $tenantsRaw = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $now = new DateTime();
        $totalMrr = 0.0;
        $totalPaidGlobal = 0.0;
        $totalDueGlobal = 0.0;
        $trialCount = 0;
        $paidCount = 0;
        $dueCount = 0;

        $ispSubscriptions = [];

        foreach ($tenantsRaw as $r) {
            $status = $r['tenant_status'];
            $trialEnds = $r['trial_ends_at'] ? new DateTime($r['trial_ends_at']) : null;
            $isTrial = ($status === 'trial') || ($trialEnds && $trialEnds > $now);
            $trialDaysLeft = 0;

            if ($isTrial && $trialEnds) {
                $diff = $now->diff($trialEnds);
                $trialDaysLeft = $trialEnds > $now ? (int)$diff->days : 0;
            }

            $totalDue = (float)$r['total_due'];
            $totalPaid = (float)$r['total_paid'];
            $pkgPrice = (float)($r['package_price'] ?? 0);

            // Determine specific billing status
            $billingStatus = 'paid';
            if ($isTrial) {
                $billingStatus = 'trial';
                $trialCount++;
            } elseif ($status === 'suspended') {
                $billingStatus = 'suspended';
                if ($totalDue > 0) $dueCount++;
            } elseif ($totalDue > 0) {
                $billingStatus = 'due';
                $dueCount++;
            } else {
                $billingStatus = 'paid';
                $paidCount++;
            }

            $totalMrr += $pkgPrice;
            $totalPaidGlobal += $totalPaid;
            $totalDueGlobal += $totalDue;

            $ispSubscriptions[] = [
                'tenantId' => (string)$r['tenant_id'],
                'tenantCode' => $r['tenant_code'],
                'tenantName' => $r['tenant_name'],
                'businessEmail' => $r['business_email'],
                'businessPhone' => $r['business_phone'],
                'tenantStatus' => $status,
                'billingStatus' => $billingStatus,
                'isTrial' => $isTrial,
                'trialEndsAt' => $r['trial_ends_at'],
                'trialDaysLeft' => $trialDaysLeft,
                'package' => $r['package_id'] ? [
                    'id' => (int)$r['package_id'],
                    'code' => $r['package_code'],
                    'name' => $r['package_name'],
                    'price' => $pkgPrice,
                    'billingCycle' => $r['billing_cycle'],
                    'limits' => [
                        'maxCustomers' => (int)$r['max_customers'],
                        'maxRouters' => (int)$r['max_routers'],
                        'maxOlts' => (int)$r['max_olts'],
                        'maxUsers' => (int)$r['max_users'],
                    ],
                    'permissions' => [
                        'mapEnabled' => (bool)$r['map_enabled'],
                        'monitoringEnabled' => (bool)$r['monitoring_enabled'],
                        'smsEnabled' => (bool)$r['sms_enabled'],
                        'customerPortalEnabled' => (bool)$r['customer_portal_enabled'],
                        'resellerEnabled' => (bool)$r['reseller_enabled'],
                    ]
                ] : null,
                'totalCustomers' => (int)$r['total_customers'],
                'activeCustomers' => (int)($r['active_customers'] ?? 0),
                'totalRouters' => (int)$r['total_routers'],
                'totalInvoiced' => (float)$r['total_invoiced'],
                'totalPaid' => $totalPaid,
                'balanceDue' => $totalDue,
                'lastPaymentDate' => $r['last_payment_date'],
                'nextDueDate' => $r['next_due_date'] ?? ($r['next_billing_date'] ?? TenantBillingGuardService::getNextMonthTenthDate()),
                'createdAt' => $r['created_at'],
            ];
        }

        // 2. Fetch all subscription invoices
        $invStmt = $db->query("SELECT 
            si.id,
            si.invoice_no,
            si.tenant_id,
            t.tenant_name,
            t.tenant_code,
            si.package_name,
            si.amount,
            si.paid_amount,
            si.balance_due,
            si.status,
            si.billing_period_start,
            si.billing_period_end,
            si.due_date,
            si.paid_at,
            si.payment_method,
            si.transaction_ref,
            si.notes,
            si.created_at
            FROM saas_invoices si
            JOIN tenants t ON t.tenant_id = si.tenant_id
            ORDER BY si.id DESC");
        $invoices = array_map(function($inv) {
            return [
                'id' => (int)$inv['id'],
                'invoiceNo' => $inv['invoice_no'],
                'tenantId' => (string)$inv['tenant_id'],
                'tenantName' => $inv['tenant_name'],
                'tenantCode' => $inv['tenant_code'],
                'packageName' => $inv['package_name'],
                'amount' => (float)$inv['amount'],
                'paidAmount' => (float)$inv['paid_amount'],
                'balanceDue' => (float)$inv['balance_due'],
                'status' => $inv['status'],
                'billingPeriodStart' => $inv['billing_period_start'],
                'billingPeriodEnd' => $inv['billing_period_end'],
                'dueDate' => $inv['due_date'],
                'paidAt' => $inv['paid_at'],
                'paymentMethod' => $inv['payment_method'],
                'transactionRef' => $inv['transaction_ref'],
                'notes' => $inv['notes'],
                'createdAt' => $inv['created_at']
            ];
        }, $invStmt->fetchAll(PDO::FETCH_ASSOC) ?: []);

        Response::json([
            'success' => true,
            'metrics' => [
                'mrr' => $totalMrr,
                'totalCollected' => $totalPaidGlobal,
                'totalDue' => $totalDueGlobal,
                'totalTenants' => count($tenantsRaw),
                'paidCount' => $paidCount,
                'dueCount' => $dueCount,
                'trialCount' => $trialCount,
            ],
            'ispSubscriptions' => $ispSubscriptions,
            'invoices' => $invoices,
            'autoUpgradeLogs' => SaaSPackageAutoUpgradeService::getRecentUpgradeLogs($db, null, 20, false, true),
        ]);
    }

    /**
     * POST /saas/billing/record-payment
     * Record payment from an ISP tenant for their SaaS subscription
     */
    public static function recordPayment(): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $tenantId = (int)($input['tenantId'] ?? 0);
        $amount = (float)($input['amount'] ?? 0);
        $invoiceId = isset($input['invoiceId']) ? (int)$input['invoiceId'] : null;
        $method = trim($input['paymentMethod'] ?? 'bkash');
        $ref = trim($input['transactionRef'] ?? ('TXN-' . strtoupper(substr(md5(uniqid()), 0, 10))));
        $notes = trim($input['notes'] ?? 'Subscription fee payment recorded by SaaS admin');

        if (!$tenantId || $amount <= 0) {
            Response::json(['success' => false, 'message' => 'tenantId and positive amount are required'], 400);
            return;
        }

        // If specific invoice is targeted
        if ($invoiceId) {
            $stmt = $db->prepare("SELECT * FROM saas_invoices WHERE id = :id AND tenant_id = :tid");
            $stmt->execute(['id' => $invoiceId, 'tid' => $tenantId]);
            $inv = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($inv) {
                $newPaid = (float)$inv['paid_amount'] + $amount;
                $newDue = max(0.0, (float)$inv['amount'] - $newPaid);
                $newStatus = $newDue <= 0 ? 'paid' : 'due';

                $db->prepare("UPDATE saas_invoices SET 
                    paid_amount = :paid,
                    balance_due = :due,
                    status = :status,
                    paid_at = NOW(),
                    payment_method = :method,
                    transaction_ref = :ref,
                    notes = :notes
                    WHERE id = :id")->execute([
                        'paid' => $newPaid,
                        'due' => $newDue,
                        'status' => $newStatus,
                        'method' => $method,
                        'ref' => $ref,
                        'notes' => $notes,
                        'id' => $invoiceId
                    ]);
            }
        } else {
            // Find any outstanding due invoice for this tenant
            $dueStmt = $db->prepare("SELECT * FROM saas_invoices WHERE tenant_id = :tid AND status IN ('due', 'overdue') ORDER BY id ASC LIMIT 1");
            $dueStmt->execute(['tid' => $tenantId]);
            $inv = $dueStmt->fetch(PDO::FETCH_ASSOC);

            if ($inv) {
                $newPaid = (float)$inv['paid_amount'] + $amount;
                $newDue = max(0.0, (float)$inv['amount'] - $newPaid);
                $newStatus = $newDue <= 0 ? 'paid' : 'due';

                $db->prepare("UPDATE saas_invoices SET 
                    paid_amount = :paid,
                    balance_due = :due,
                    status = :status,
                    paid_at = NOW(),
                    payment_method = :method,
                    transaction_ref = :ref,
                    notes = :notes
                    WHERE id = :id")->execute([
                        'paid' => $newPaid,
                        'due' => $newDue,
                        'status' => $newStatus,
                        'method' => $method,
                        'ref' => $ref,
                        'notes' => $notes,
                        'id' => $inv['id']
                    ]);
            } else {
                // Create a newly settled invoice
                $tQuery = $db->prepare("SELECT t.*, p.name as pkg_name FROM tenants t LEFT JOIN saas_packages p ON p.id = t.saas_package_id WHERE t.tenant_id = :tid");
                $tQuery->execute(['tid' => $tenantId]);
                $tData = $tQuery->fetch(PDO::FETCH_ASSOC);

                $invNo = 'INV-SAAS-' . date('Ym') . '-' . str_pad($tenantId, 3, '0', STR_PAD_LEFT);
                $pkgName = $tData['pkg_name'] ?? 'SaaS Standard Subscription';

                $db->prepare("INSERT INTO saas_invoices 
                    (invoice_no, tenant_id, package_id, package_name, amount, paid_amount, balance_due, status, due_date, paid_at, payment_method, transaction_ref, notes)
                    VALUES (:no, :tid, :pid, :pname, :amt, :paid, 0.00, 'paid', CURDATE(), NOW(), :method, :ref, :notes)")->execute([
                        'no' => $invNo,
                        'tid' => $tenantId,
                        'pid' => $tData['saas_package_id'] ?? null,
                        'pname' => $pkgName,
                        'amt' => $amount,
                        'paid' => $amount,
                        'method' => $method,
                        'ref' => $ref,
                        'notes' => $notes
                    ]);
            }
        }

        // If tenant was suspended/expired/trial and invoice is paid, reactivate tenant + downlines and extend to 10th of next month
        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $remStmt = $db->prepare("SELECT COUNT(*) FROM saas_invoices WHERE tenant_id = :tid AND status IN ('due', 'overdue') AND balance_due > 0");
        $remStmt->execute(['tid' => $tenantId]);
        if ((int)$remStmt->fetchColumn() === 0) {
            TenantBillingGuardService::reactivateTenantAndDownlines($db, $tenantId, true);
        }

        Response::json([
            'success' => true,
            'message' => 'Payment recorded successfully and tenant account refreshed to Active status'
        ]);
    }

    /**
     * POST /saas/billing/extend-trial
     * Grant or extend free trial period for an ISP
     */
    public static function extendTrial(): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $tenantId = (int)($input['tenantId'] ?? 0);
        $days = (int)($input['days'] ?? 14);

        if (!$tenantId || $days <= 0) {
            Response::json(['success' => false, 'message' => 'tenantId and valid days are required'], 400);
            return;
        }

        $stmt = $db->prepare("UPDATE tenants SET 
            status = 'trial',
            suspended_at = NULL,
            trial_ends_at = DATE_ADD(NOW(), INTERVAL :days DAY),
            next_billing_date = DATE(DATE_ADD(NOW(), INTERVAL :days2 DAY))
            WHERE tenant_id = :tid");
        $stmt->execute(['days' => $days, 'days2' => $days, 'tid' => $tenantId]);

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        TenantBillingGuardService::reactivateTenantAndDownlines($db, $tenantId, false);
        // Keep status as 'trial' after restoring downlines
        $db->prepare("UPDATE tenants SET status = 'trial' WHERE tenant_id = :tid")->execute(['tid' => $tenantId]);

        Response::json([
            'success' => true,
            'message' => "Free trial successfully granted/extended by {$days} days"
        ]);
    }

    /**
     * POST /saas/billing/generate-invoice
     * Generate a new monthly invoice for an ISP
     */
    public static function generateInvoice(): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $tenantId = (int)($input['tenantId'] ?? 0);
        if (!$tenantId) {
            Response::json(['success' => false, 'message' => 'tenantId is required'], 400);
            return;
        }

        $tStmt = $db->prepare("SELECT t.*, p.name as pkg_name, p.price as pkg_price FROM tenants t LEFT JOIN saas_packages p ON p.id = t.saas_package_id WHERE t.tenant_id = :tid");
        $tStmt->execute(['tid' => $tenantId]);
        $t = $tStmt->fetch(PDO::FETCH_ASSOC);

        if (!$t) {
            Response::json(['success' => false, 'message' => 'Tenant not found'], 404);
            return;
        }

        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        $amount = isset($input['amount']) && (float)$input['amount'] > 0 ? (float)$input['amount'] : (float)($t['pkg_price'] ?? 3500.00);
        $dueDate = !empty($input['dueDate'])
            ? $input['dueDate']
            : (!empty($t['next_billing_date']) ? $t['next_billing_date'] : TenantBillingGuardService::getNextMonthTenthDate());
        $periodEnd = TenantBillingGuardService::getNextMonthTenthDate($dueDate > date('Y-m-d') ? $dueDate : date('Y-m-d'));
        $pkgName = $t['pkg_name'] ?? 'SaaS Standard Subscription';
        $invNo = 'INV-SAAS-' . date('Ymd') . '-' . rand(100, 999);
        $notes = trim($input['notes'] ?? 'Monthly platform license and BRAS quota fee');

        $db->prepare("INSERT INTO saas_invoices 
            (invoice_no, tenant_id, package_id, package_name, amount, paid_amount, balance_due, status, billing_period_start, billing_period_end, due_date, notes)
            VALUES (:no, :tid, :pid, :pname, :amt, 0.00, :due, 'due', CURDATE(), :pend, :due_date, :notes)")->execute([
                'no' => $invNo,
                'tid' => $tenantId,
                'pid' => $t['saas_package_id'] ?? null,
                'pname' => $pkgName,
                'amt' => $amount,
                'due' => $amount,
                'pend' => $periodEnd,
                'due_date' => $dueDate,
                'notes' => $notes
            ]);

        Response::json([
            'success' => true,
            'message' => 'Subscription invoice generated successfully',
            'invoiceNo' => $invNo
        ], 201);
    }

    /**
     * POST /saas/billing/run-auto
     * Trigger SaaS Auto-Billing, Overdue Check, Reminders & Auto-Suspension
     */
    public static function runAutoBilling(): void {
        self::checkSaasAdmin();
        $db = Database::getConnection();
        $summary = self::executeAutoBillingCycle($db);
        Response::json([
            'success' => true,
            'message' => 'SaaS billing cycle executed successfully',
            'summary' => $summary,
        ]);
    }

    /**
     * Core SaaS Auto-Billing & Suspension Engine (safe for cron and manual execution)
     */
    public static function executeAutoBillingCycle(PDO $db): array {
        require_once __DIR__ . '/../lib/SaaSSchemaHelper.php';
        require_once __DIR__ . '/../lib/SmsService.php';
        require_once __DIR__ . '/../lib/EmailService.php';
        require_once __DIR__ . '/../lib/TenantBillingGuardService.php';
        SaaSSchemaHelper::ensureTables($db);
        TenantBillingGuardService::ensureDefaultTenantExpiries($db);

        $generated = 0;
        $markedOverdue = 0;
        $reminded = 0;
        $suspended = 0;
        $trialsExpired = 0;
        $currentMonth = date('Y-m');

        // 1. Expire finished trials on/past their expiry date (10th of next month by default)
        $stmtTrials = $db->query("SELECT tenant_id FROM tenants
            WHERE status = 'trial'
              AND ((trial_ends_at IS NOT NULL AND trial_ends_at <= NOW())
                OR (trial_ends_at IS NULL AND next_billing_date IS NOT NULL AND next_billing_date <= CURDATE()))");
        $expiredTrialIds = $stmtTrials->fetchAll(PDO::FETCH_COLUMN) ?: [];
        foreach ($expiredTrialIds as $etid) {
            TenantBillingGuardService::suspendTenantAndDownlines($db, (int)$etid, 'expired');
            TenantBillingGuardService::ensurePendingInvoiceForTenant($db, (int)$etid);
            $trialsExpired++;
        }

        // 2. Auto-generate invoices & enforce 10th-of-month expiry for active tenants reaching next_billing_date
        $stmtTenants = $db->query("SELECT t.*, p.name as pkg_name, p.price as pkg_price, p.billing_cycle
            FROM tenants t
            LEFT JOIN saas_packages p ON p.id = t.saas_package_id
            WHERE t.status = 'active'
              AND (t.next_billing_date IS NULL OR t.next_billing_date <= CURDATE())");
        $dueTenants = $stmtTenants->fetchAll(PDO::FETCH_ASSOC) ?: [];

        foreach ($dueTenants as $t) {
            $tid = (int)$t['tenant_id'];
            $amt = (float)($t['pkg_price'] ?? 0);

            if ($amt > 0) {
                // Avoid duplicate auto-invoice in same billing month
                $chk = $db->prepare("SELECT COUNT(*) FROM saas_invoices WHERE tenant_id = :tid AND DATE_FORMAT(billing_period_start, '%Y-%m') = :ym");
                $chk->execute(['tid' => $tid, 'ym' => $currentMonth]);
                if ((int)$chk->fetchColumn() === 0) {
                    $invNo = 'INV-SAAS-' . date('Ymd') . '-' . $tid . rand(10, 99);
                    $dueDate = !empty($t['next_billing_date']) ? (string)$t['next_billing_date'] : date('Y-m-d');
                    $periodEnd = TenantBillingGuardService::getNextMonthTenthDate($dueDate > date('Y-m-d') ? $dueDate : date('Y-m-d'));

                    $db->prepare("INSERT INTO saas_invoices
                        (invoice_no, tenant_id, package_id, package_name, amount, paid_amount, balance_due, status, billing_period_start, billing_period_end, due_date, notes)
                        VALUES (:no, :tid, :pid, :pname, :amt, 0.00, :due, 'overdue', CURDATE(), :pend, :dd, 'Monthly SaaS subscription invoice (due 10th)')")
                       ->execute([
                           'no' => $invNo,
                           'tid' => $tid,
                           'pid' => $t['saas_package_id'],
                           'pname' => $t['pkg_name'] ?: 'SaaS Subscription Plan',
                           'amt' => $amt,
                           'due' => $amt,
                           'pend' => $periodEnd,
                           'dd' => $dueDate,
                       ]);
                    $generated++;
                }
            }

            // Suspend tenant & downline staff/resellers/customer portal immediately on expiry date (MikroTik PPPoE untouched)
            TenantBillingGuardService::suspendTenantAndDownlines($db, $tid, 'expired');
            $suspended++;
        }

        // 3. Mark past-due invoices as overdue
        $markedOverdue = (int)$db->exec("UPDATE saas_invoices 
            SET status = 'overdue', updated_at = NOW()
            WHERE status = 'due' AND balance_due > 0 AND due_date IS NOT NULL AND due_date < CURDATE()");

        // 4. Send billing reminders for due/overdue invoices (max once per day via tenant_settings marker)
        $stmtDueInvs = $db->query("SELECT si.*, t.tenant_name, t.business_email, t.business_phone
            FROM saas_invoices si
            INNER JOIN tenants t ON t.tenant_id = si.tenant_id
            WHERE si.status IN ('due', 'overdue') AND si.balance_due > 0
              AND si.due_date IS NOT NULL AND si.due_date <= DATE_ADD(CURDATE(), INTERVAL 3 DAY)");
        $dueInvs = $stmtDueInvs->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $today = date('Y-m-d');

        foreach ($dueInvs as $inv) {
            $tid = (int)$inv['tenant_id'];
            $remKey = 'saas_billing_reminded_' . $inv['id'];
            $chkR = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = :k LIMIT 1");
            $chkR->execute(['tid' => $tid, 'k' => $remKey]);
            if ($chkR->fetchColumn() === $today) {
                continue;
            }

            $sentAny = false;
            if (!empty($inv['business_email'])) {
                $mailRes = EmailService::send(
                    $db,
                    $inv['business_email'],
                    "SaaS Subscription Invoice {$inv['invoice_no']} Reminder",
                    "<p>Hello <strong>{$inv['tenant_name']}</strong>,</p><p>Your subscription invoice <strong>{$inv['invoice_no']}</strong> for <strong>BDT " . number_format((float)$inv['balance_due'], 2) . "</strong> is due on <strong>{$inv['due_date']}</strong>. Please pay online from your ISP portal to avoid service interruption.</p>"
                );
                if (!empty($mailRes['success'])) $sentAny = true;
            }
            if (!empty($inv['business_phone'])) {
                $smsRes = SmsService::sendSingle(
                    $db,
                    0,
                    $inv['business_phone'],
                    "Mugdho SaaS Alert: Invoice {$inv['invoice_no']} (BDT {$inv['balance_due']}) due on {$inv['due_date']}. Pay via portal to stay active.",
                    'saas_billing_reminder'
                );
                if (!empty($smsRes['success'])) $sentAny = true;
            }

            if ($sentAny) {
                $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
                    VALUES (:tid, :k, :v, NOW(), NOW()) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()")
                   ->execute(['tid' => $tid, 'k' => $remKey, 'v' => $today]);
                $reminded++;
            }
        }

        // 5. Auto-suspend any active tenants with past-due invoices
        $stmtSusp = $db->query("SELECT DISTINCT t.tenant_id
            FROM tenants t
            INNER JOIN saas_invoices si ON si.tenant_id = t.tenant_id
            WHERE t.status = 'active'
              AND si.status = 'overdue'
              AND si.balance_due > 0
              AND si.due_date IS NOT NULL
              AND si.due_date <= CURDATE()");
        $toSuspend = $stmtSusp->fetchAll(PDO::FETCH_COLUMN) ?: [];
        foreach ($toSuspend as $sTid) {
            TenantBillingGuardService::suspendTenantAndDownlines($db, (int)$sTid, 'suspended');
            $suspended++;
        }

        return [
            'generatedInvoices' => $generated,
            'markedOverdue' => $markedOverdue,
            'remindersSent' => $reminded,
            'tenantsSuspended' => $suspended,
            'trialsExpired' => $trialsExpired,
            'executedAt' => date('Y-m-d H:i:s'),
        ];
    }
}

