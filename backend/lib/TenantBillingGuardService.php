<?php
/**
 * Mugdho ISP SaaS - Tenant Subscription Expiry & Panel Suspension Guard
 *
 * Business Rules:
 * - Every tenant's default expiry date is the 10th of the next calendar month (Y-m-10),
 *   even if no explicit expiry date was configured.
 * - When a tenant expires or is suspended:
 *   1. Staff / Manager / Reseller / Sub-reseller / Dealer / Agent panel logins are suspended.
 *   2. Customer Portal logins & API access for that tenant are closed.
 *   3. MikroTik PPPoE connections & subscribers on the router remain untouched.
 *   4. ISP Admin (admin / isp_admin / tenant_admin) can access ONLY the SaaS Billing & Payment page.
 * - Upon SaaS payment completion, the tenant and all users/resellers suspended by expiry
 *   are automatically reactivated and extended to the 10th of the next month.
 */

class TenantBillingGuardService {
    private static bool $defaultsEnsuredThisRequest = false;
    private static array $syncedTenantsThisRequest = [];

    /**
     * Compute the 10th day of the next calendar month from a given date (or today).
     * Example: 2026-12-16 -> 2027-01-10, 2026-01-05 -> 2026-02-10.
     */
    public static function getNextMonthTenthDate(?string $fromDate = null): string {
        try {
            $base = new DateTimeImmutable($fromDate ?: 'today');
        } catch (\Throwable $e) {
            $base = new DateTimeImmutable('today');
        }
        return $base->modify('first day of next month')->format('Y-m-10');
    }

    public static function getNextMonthTenthDateTime(?string $fromDate = null): string {
        return self::getNextMonthTenthDate($fromDate) . ' 00:00:00';
    }

    /**
     * True only for top-level ISP Administrator roles that may access /dashboard/saas-billing when suspended.
     */
    public static function isIspAdminRole(?string $role): bool {
        $r = strtolower(trim((string)$role));
        return in_array($r, ['admin', 'isp_admin', 'tenant_admin'], true);
    }

    /**
     * Ensure all active/trial tenants without an explicit expiry date default to next month's 10th.
     */
    public static function ensureDefaultTenantExpiries(PDO $db): void {
        if (self::$defaultsEnsuredThisRequest) {
            return;
        }
        self::$defaultsEnsuredThisRequest = true;

        try {
            $defaultDate = self::getNextMonthTenthDate();
            $defaultDateTime = $defaultDate . ' 00:00:00';

            $stmtActive = $db->prepare("UPDATE tenants
                SET next_billing_date = :nbd, updated_at = NOW()
                WHERE status = 'active' AND next_billing_date IS NULL AND trial_ends_at IS NULL");
            $stmtActive->execute(['nbd' => $defaultDate]);

            $stmtTrial = $db->prepare("UPDATE tenants
                SET trial_ends_at = :tea, next_billing_date = COALESCE(next_billing_date, :nbd), updated_at = NOW()
                WHERE status = 'trial' AND trial_ends_at IS NULL AND next_billing_date IS NULL");
            $stmtTrial->execute(['tea' => $defaultDateTime, 'nbd' => $defaultDate]);
        } catch (\Throwable $e) {
            error_log('TenantBillingGuardService::ensureDefaultTenantExpiries warning: ' . $e->getMessage());
        }
    }

    /**
     * Determine whether a tenant row has reached/passed its expiry date.
     */
    public static function isTenantExpiredByDates(array $tenantRow): bool {
        $status = strtolower(trim((string)($tenantRow['status'] ?? 'active')));
        if (in_array($status, ['suspended', 'expired', 'terminated'], true)) {
            return true;
        }

        $today = date('Y-m-d');
        $nowTs = time();

        if ($status === 'trial') {
            $trialEnds = !empty($tenantRow['trial_ends_at']) ? (string)$tenantRow['trial_ends_at'] : null;
            if ($trialEnds !== null) {
                $ts = strtotime($trialEnds);
                return $ts !== false && $ts <= $nowTs;
            }
            $nextBilling = !empty($tenantRow['next_billing_date']) ? (string)$tenantRow['next_billing_date'] : null;
            return $nextBilling !== null && $nextBilling <= $today;
        }

        $nextBilling = !empty($tenantRow['next_billing_date']) ? (string)$tenantRow['next_billing_date'] : null;
        if ($nextBilling !== null && $nextBilling <= $today) {
            return true;
        }

        $trialEnds = !empty($tenantRow['trial_ends_at']) ? (string)$tenantRow['trial_ends_at'] : null;
        if ($nextBilling === null && $trialEnds !== null) {
            $ts = strtotime($trialEnds);
            return $ts !== false && $ts <= $nowTs;
        }

        return false;
    }

    /**
     * Synchronize a tenant's expiry state in real time.
     * - Sets default 10th-of-next-month expiry if missing.
     * - If expired, marks tenant expired/suspended, suspends downline users/resellers,
     *   and ensures a payable SaaS invoice exists (without touching MikroTik PPPoE).
     */
    public static function syncTenantExpiryState(PDO $db, int $tenantId, bool $forceFresh = false): array {
        if ($tenantId <= 0) {
            return ['isSuspended' => false, 'status' => 'active', 'expiresAt' => null];
        }

        if (!$forceFresh && isset(self::$syncedTenantsThisRequest[$tenantId])) {
            return self::$syncedTenantsThisRequest[$tenantId];
        }

        self::ensureDefaultTenantExpiries($db);

        $stmt = $db->prepare("SELECT tenant_id, status, trial_ends_at, next_billing_date, saas_package_id
            FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return ['isSuspended' => false, 'status' => 'active', 'expiresAt' => null];
        }

        $status = strtolower(trim((string)($row['status'] ?? 'active')));

        // Backfill missing expiry date on single tenant if somehow still null
        if (in_array($status, ['active', 'trial'], true) && empty($row['next_billing_date']) && empty($row['trial_ends_at'])) {
            $defaultDate = self::getNextMonthTenthDate();
            if ($status === 'trial') {
                $db->prepare("UPDATE tenants SET trial_ends_at = :tea, next_billing_date = :nbd, updated_at = NOW() WHERE tenant_id = :tid")
                   ->execute(['tea' => $defaultDate . ' 00:00:00', 'nbd' => $defaultDate, 'tid' => $tenantId]);
                $row['trial_ends_at'] = $defaultDate . ' 00:00:00';
            } else {
                $db->prepare("UPDATE tenants SET next_billing_date = :nbd, updated_at = NOW() WHERE tenant_id = :tid")
                   ->execute(['nbd' => $defaultDate, 'tid' => $tenantId]);
            }
            $row['next_billing_date'] = $defaultDate;
        }

        $expiredByDate = self::isTenantExpiredByDates($row);
        $isSuspended = in_array($status, ['suspended', 'expired', 'terminated'], true) || $expiredByDate;

        if ($isSuspended) {
            $targetStatus = in_array($status, ['suspended', 'expired', 'terminated'], true) ? $status : 'expired';
            self::suspendTenantAndDownlines($db, $tenantId, $targetStatus);
            self::ensurePendingInvoiceForTenant($db, $tenantId);
            $status = $targetStatus;
        }

        $expiresAt = $row['next_billing_date'] ?: $row['trial_ends_at'] ?: null;
        $result = [
            'isSuspended' => $isSuspended,
            'status' => $status,
            'expiresAt' => $expiresAt,
        ];
        self::$syncedTenantsThisRequest[$tenantId] = $result;
        return $result;
    }

    /**
     * Suspend a tenant and all non-admin staff/resellers under it.
     * Preserves previously manually-suspended users by recording only the newly-suspended IDs.
     * NEVER touches customers table or MikroTik PPPoE routers.
     */
    public static function suspendTenantAndDownlines(PDO $db, int $tenantId, string $tenantStatus = 'expired'): void {
        if ($tenantId <= 0) {
            return;
        }
        $normalizedStatus = in_array($tenantStatus, ['suspended', 'expired', 'terminated'], true)
            ? $tenantStatus
            : 'expired';

        $db->prepare("UPDATE tenants
            SET status = CASE WHEN status = 'terminated' THEN 'terminated' ELSE :st END,
                suspended_at = COALESCE(suspended_at, NOW()),
                updated_at = NOW()
            WHERE tenant_id = :tid")
           ->execute(['st' => $normalizedStatus, 'tid' => $tenantId]);

        try {
            // Find active non-admin users (staff, managers, resellers, sub_resellers, dealers, agents)
            $stmtUsers = $db->prepare("SELECT user_id FROM users
                WHERE tenant_id = :tid
                  AND status = 'active'
                  AND LOWER(COALESCE(role, '')) NOT IN ('admin', 'isp_admin', 'tenant_admin', 'saas_admin', 'super_admin', 'saas_staff')");
            $stmtUsers->execute(['tid' => $tenantId]);
            $activeDownlineIds = array_map('intval', $stmtUsers->fetchAll(PDO::FETCH_COLUMN) ?: []);

            if (!empty($activeDownlineIds)) {
                $existingIds = self::getRecordedSuspendedUserIds($db, $tenantId);
                $mergedIds = array_values(array_unique(array_merge($existingIds, $activeDownlineIds)));

                $placeholders = implode(',', array_fill(0, count($activeDownlineIds), '?'));
                $upd = $db->prepare("UPDATE users SET status = 'suspended', updated_at = NOW()
                    WHERE tenant_id = ? AND user_id IN ({$placeholders})");
                $upd->execute(array_merge([$tenantId], $activeDownlineIds));

                self::saveRecordedSuspendedUserIds($db, $tenantId, $mergedIds);
            }
        } catch (\Throwable $e) {
            error_log('TenantBillingGuardService::suspendTenantAndDownlines users update warning: ' . $e->getMessage());
        }

        unset(self::$syncedTenantsThisRequest[$tenantId]);
    }

    /**
     * Reactivate a tenant and all users/resellers that were suspended due to tenant expiry,
     * and optionally extend the tenant's expiry date to the 10th of the next month.
     */
    public static function reactivateTenantAndDownlines(PDO $db, int $tenantId, bool $extendToNextMonthTenth = true): void {
        if ($tenantId <= 0) {
            return;
        }

        if ($extendToNextMonthTenth) {
            $stmtT = $db->prepare("SELECT next_billing_date FROM tenants WHERE tenant_id = :tid LIMIT 1");
            $stmtT->execute(['tid' => $tenantId]);
            $curNext = $stmtT->fetchColumn();
            $today = date('Y-m-d');
            $baseDate = ($curNext && $curNext > $today) ? (string)$curNext : $today;
            $newNextBilling = self::getNextMonthTenthDate($baseDate);

            $db->prepare("UPDATE tenants
                SET status = 'active',
                    activated_at = COALESCE(activated_at, NOW()),
                    suspended_at = NULL,
                    trial_ends_at = NULL,
                    next_billing_date = :nbd,
                    updated_at = NOW()
                WHERE tenant_id = :tid")
               ->execute(['nbd' => $newNextBilling, 'tid' => $tenantId]);
        } else {
            // If activating manually and current expiry is missing or already past, move to next month's 10th
            $stmtT = $db->prepare("SELECT next_billing_date, trial_ends_at FROM tenants WHERE tenant_id = :tid LIMIT 1");
            $stmtT->execute(['tid' => $tenantId]);
            $tRow = $stmtT->fetch(PDO::FETCH_ASSOC) ?: [];
            $curNext = !empty($tRow['next_billing_date']) ? (string)$tRow['next_billing_date'] : null;
            $today = date('Y-m-d');

            if ($curNext === null || $curNext <= $today) {
                $newNextBilling = self::getNextMonthTenthDate($today);
                $db->prepare("UPDATE tenants
                    SET status = 'active',
                        activated_at = COALESCE(activated_at, NOW()),
                        suspended_at = NULL,
                        trial_ends_at = NULL,
                        next_billing_date = :nbd,
                        updated_at = NOW()
                    WHERE tenant_id = :tid")
                   ->execute(['nbd' => $newNextBilling, 'tid' => $tenantId]);
            } else {
                $db->prepare("UPDATE tenants
                    SET status = 'active',
                        activated_at = COALESCE(activated_at, NOW()),
                        suspended_at = NULL,
                        updated_at = NOW()
                    WHERE tenant_id = :tid")
                   ->execute(['tid' => $tenantId]);
            }
        }

        // Restore users/resellers suspended due to tenant expiry
        try {
            $recordedIds = self::getRecordedSuspendedUserIds($db, $tenantId);
            if (!empty($recordedIds)) {
                $placeholders = implode(',', array_fill(0, count($recordedIds), '?'));
                $upd = $db->prepare("UPDATE users SET status = 'active', updated_at = NOW()
                    WHERE tenant_id = ? AND status = 'suspended' AND user_id IN ({$placeholders})");
                $upd->execute(array_merge([$tenantId], $recordedIds));
                self::saveRecordedSuspendedUserIds($db, $tenantId, []);
            }
        } catch (\Throwable $e) {
            error_log('TenantBillingGuardService::reactivateTenantAndDownlines warning: ' . $e->getMessage());
        }

        unset(self::$syncedTenantsThisRequest[$tenantId]);
    }

    /**
     * Ensure an expired/due tenant has a payable due/overdue SaaS invoice so the ISP Admin
     * always sees an actionable "Pay Now" invoice on /dashboard/saas-billing.
     */
    public static function ensurePendingInvoiceForTenant(PDO $db, int $tenantId): void {
        if ($tenantId <= 0) {
            return;
        }
        $lockKey = 'saas_inv_t' . $tenantId;
        $gotLock = false;
        try {
            $lkStmt = $db->prepare("SELECT GET_LOCK(:lk, 5)");
            $lkStmt->execute(['lk' => $lockKey]);
            $gotLock = (int)$lkStmt->fetchColumn() === 1;
            if (!$gotLock) {
                return;
            }
            require_once __DIR__ . '/SaaSSchemaHelper.php';
            SaaSSchemaHelper::ensureTables($db);

            $chk = $db->prepare("SELECT COUNT(*) FROM saas_invoices WHERE tenant_id = :tid AND status IN ('due', 'overdue') AND balance_due > 0");
            $chk->execute(['tid' => $tenantId]);
            if ((int)$chk->fetchColumn() > 0) {
                return;
            }

            $stmtT = $db->prepare("SELECT t.tenant_id, t.saas_package_id, t.next_billing_date, p.name AS pkg_name, p.price AS pkg_price
                FROM tenants t
                LEFT JOIN saas_packages p ON p.id = t.saas_package_id
                WHERE t.tenant_id = :tid LIMIT 1");
            $stmtT->execute(['tid' => $tenantId]);
            $t = $stmtT->fetch(PDO::FETCH_ASSOC);
            if (!$t) {
                return;
            }

            $pkgId = $t['saas_package_id'] ? (int)$t['saas_package_id'] : null;
            $pkgName = $t['pkg_name'] ?? null;
            $amount = (float)($t['pkg_price'] ?? 0);

            // If tenant wasn't assigned a priced package yet, fall back to lowest active paid package if available
            if ($amount <= 0) {
                $fallbackPkg = $db->query("SELECT id, name, price FROM saas_packages WHERE status = 'active' AND price > 0 ORDER BY price ASC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
                if ($fallbackPkg) {
                    $pkgId = $pkgId ?: (int)$fallbackPkg['id'];
                    $pkgName = $pkgName ?: (string)$fallbackPkg['name'];
                    $amount = (float)$fallbackPkg['price'];
                }
            }

            if ($amount <= 0) {
                return;
            }

            $dueDate = !empty($t['next_billing_date']) ? (string)$t['next_billing_date'] : self::getNextMonthTenthDate();
            $periodEnd = self::getNextMonthTenthDate($dueDate > date('Y-m-d') ? $dueDate : date('Y-m-d'));
            $invNo = 'INV-SAAS-' . date('Ymd') . '-' . $tenantId . rand(10, 99);
            $invStatus = $dueDate < date('Y-m-d') ? 'overdue' : 'due';

            $db->prepare("INSERT INTO saas_invoices
                (invoice_no, tenant_id, package_id, package_name, amount, paid_amount, balance_due, status, billing_period_start, billing_period_end, due_date, notes)
                VALUES (:no, :tid, :pid, :pname, :amt, 0.00, :due, :st, CURDATE(), :pend, :dd, 'Monthly subscription renewal')")
               ->execute([
                   'no' => $invNo,
                   'tid' => $tenantId,
                   'pid' => $pkgId,
                   'pname' => $pkgName ?: 'Monthly Subscription Plan',
                   'amt' => $amount,
                   'due' => $amount,
                   'st' => $invStatus,
                   'pend' => $periodEnd,
                   'dd' => $dueDate,
               ]);
        } catch (\Throwable $e) {
            error_log('TenantBillingGuardService::ensurePendingInvoiceForTenant warning: ' . $e->getMessage());
        } finally {
            if ($gotLock) {
                try {
                    $db->prepare("SELECT RELEASE_LOCK(:lk)")->execute(['lk' => $lockKey]);
                } catch (\Throwable $ignore) {}
            }
        }
    }

    private static function getRecordedSuspendedUserIds(PDO $db, int $tenantId): array {
        $stmt = $db->prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = :tid AND setting_key = 'tenant_expiry_suspended_user_ids' LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $raw = $stmt->fetchColumn();
        if (!$raw) return [];
        $decoded = json_decode((string)$raw, true);
        if (!is_array($decoded)) return [];
        return array_values(array_filter(array_map('intval', $decoded), static fn(int $id): bool => $id > 0));
    }

    private static function saveRecordedSuspendedUserIds(PDO $db, int $tenantId, array $ids): void {
        $encoded = json_encode(array_values(array_unique(array_map('intval', $ids))));
        $db->prepare("INSERT INTO tenant_settings (tenant_id, setting_key, setting_value, created_at, updated_at)
            VALUES (:tid, 'tenant_expiry_suspended_user_ids', :val, NOW(), NOW())
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()")
           ->execute(['tid' => $tenantId, 'val' => $encoded]);
    }
}
