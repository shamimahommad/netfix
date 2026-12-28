<?php
/**
 * Mugdho ISP SaaS - Billing & Invoices Controller
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';
require_once __DIR__ . '/../lib/TenantSequenceService.php';
require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
require_once __DIR__ . '/../lib/RedisClient.php';

class BillingController {
    /**
     * Returns true when the authenticated caller is a SaaS Platform operator
     * (either directly logged in as SaaS Admin/Staff or impersonating a tenant).
     */
    private static function isSaasPlatformCaller(array $user): bool {
        $role = strtolower(trim((string)($user['role'] ?? '')));
        if (in_array($role, ['saas_admin', 'super_admin'], true)) {
            return true;
        }
        if ($role === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            $db = Database::getConnection();
            return SaasPermissionService::hasPermission($db, $user, 'saas_manage_tenants')
                || SaasPermissionService::hasPermission($db, $user, 'saas_impersonate_tenant');
        }
        if (!empty($user['impersonated'])) {
            $impRole = strtolower(trim((string)($user['impersonated_by_role'] ?? '')));
            if (in_array($impRole, ['saas_admin', 'super_admin', 'saas_staff'], true)) {
                return true;
            }
        }
        return false;
    }

    public static function accounts(string $filterType = 'all'): void {
        $user = AuthMiddleware::requireStaffAuth();
        if (strtolower((string)($user['role'] ?? '')) === 'saas_staff' && empty($user['tenant_id'])) {
            require_once __DIR__ . '/../lib/SaasPermissionService.php';
            SaasPermissionService::requireAny(['saas_view_tenants', 'saas_manage_tenants', 'saas_view_billing']);
        }
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
        $limit = isset($_GET['limit']) ? max(1, min(100000, (int)$_GET['limit'])) : 20;
        $offset = ($page - 1) * $limit;

        $scope = HierarchySecurityService::getDownwardScopeClause((int)$user['user_id'], $tenantId ? (int)$tenantId : null, 'c', 'owner_u');
        $where = [];
        $params = $scope['params'];
        if (!empty($scope['whereSql'])) {
            $where[] = $scope['whereSql'];
        }

        $isFreeSql = QueryHelper::freeCategorySql('c');

        // Apply filterType
        switch ($filterType) {
            case 'active':
                $where[] = "c.status = 'active' AND ({$isFreeSql} OR ((c.billing_status IS NULL OR c.billing_status != 'Expired') AND (cs.expires_at IS NULL OR cs.expires_at >= NOW())))";
                break;
            case 'new-customers':
                $where[] = "c.status NOT IN ('cancelled', 'terminated')";
                $newCustDateExpr = "LEAST(COALESCE(NULLIF(c.connection_date, '0000-00-00'), DATE(c.created_at)), DATE(c.created_at))";
                $dateRange = strtolower(trim($_GET['dateRange'] ?? 'today'));
                $startDate = trim($_GET['startDate'] ?? '');
                $endDate = trim($_GET['endDate'] ?? '');

                switch ($dateRange) {
                    case 'yesterday':
                        $where[] = "{$newCustDateExpr} = DATE_SUB(CURDATE(), INTERVAL 1 DAY)";
                        break;
                    case 'last_7_days':
                        $where[] = "{$newCustDateExpr} BETWEEN DATE_SUB(CURDATE(), INTERVAL 6 DAY) AND CURDATE()";
                        break;
                    case 'last_30_days':
                        $where[] = "{$newCustDateExpr} BETWEEN DATE_SUB(CURDATE(), INTERVAL 29 DAY) AND CURDATE()";
                        break;
                    case 'custom':
                        $validStart = (bool)preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate);
                        $validEnd = (bool)preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate);
                        if ($validStart && $validEnd) {
                            $where[] = "{$newCustDateExpr} BETWEEN :nc_start AND :nc_end";
                            $params['nc_start'] = $startDate;
                            $params['nc_end'] = $endDate;
                        } elseif ($validStart) {
                            $where[] = "{$newCustDateExpr} >= :nc_start";
                            $params['nc_start'] = $startDate;
                        } elseif ($validEnd) {
                            $where[] = "{$newCustDateExpr} <= :nc_end";
                            $params['nc_end'] = $endDate;
                        } else {
                            $where[] = "{$newCustDateExpr} = CURDATE()";
                        }
                        break;
                    case 'today':
                    default:
                        $where[] = "{$newCustDateExpr} = CURDATE()";
                        break;
                }
                break;
            case 'expire-3-days':
                $where[] = "NOT {$isFreeSql} AND cs.expires_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 3 DAY)";
                break;
            case 'expire-7-days':
                $where[] = "NOT {$isFreeSql} AND cs.expires_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 7 DAY)";
                break;
            case 'expired':
                $where[] = "NOT {$isFreeSql} AND (cs.expires_at < NOW() OR c.billing_status = 'Expired') AND c.status != 'cancelled' AND c.status != 'terminated'";
                break;
            case 'suspended':
                $where[] = "c.status = 'suspended' AND (cs.expires_at IS NULL OR cs.expires_at >= NOW()) AND c.billing_status != 'Expired'";
                break;
            case 'left':
                $where[] = "(c.status IN ('cancelled', 'terminated') OR c.billing_status = 'Left')";
                break;
            case 'all':
            default:
                if (trim((string)($_GET['search'] ?? '')) === '') {
                    $where[] = "c.status NOT IN ('cancelled', 'terminated') AND COALESCE(c.billing_status, '') != 'Left'";
                }
                break;
        }

        // Search
        if (!empty($_GET['search'])) {
            $search = '%' . trim($_GET['search']) . '%';
            $where[] = "(c.full_name LIKE :s1 OR c.phone LIKE :s2 OR c.customer_code LIKE :s3 OR na.username LIKE :s4)";
            $params['s1'] = $search;
            $params['s2'] = $search;
            $params['s3'] = $search;
            $params['s4'] = $search;
        }

        $whereSql = implode(' AND ', $where);

        $countStmt = $db->prepare("SELECT COUNT(DISTINCT c.customer_id) FROM customers c 
            LEFT JOIN users owner_u ON owner_u.user_id = c.owner_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id 
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id 
            WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $orderBySql = "ORDER BY c.customer_id DESC";
        if (in_array($filterType, ['expire-3-days', 'expire-7-days'], true)) {
            $orderBySql = "ORDER BY cs.expires_at ASC, c.customer_id DESC";
        } elseif ($filterType === 'expired') {
            $orderBySql = "ORDER BY cs.expires_at DESC, c.customer_id DESC";
        }

        $query = "SELECT 
            c.customer_id,
            c.customer_code,
            c.full_name,
            c.phone,
            c.status,
            c.billing_status as raw_billing_status,
            c.customer_category,
            c.metadata,
            c.connection_date,
            c.created_at,
            na.username,
            na.password,
            COALESCE(cs.protocol, na.protocol, ap.protocol, 'pppoe') as protocol,
            COALESCE(ap.profile_name, '30Mbps') as package_name,
            COALESCE(ap.price, 500.00) as package_price,
            cs.expires_at as expiry_date,
            cs.billing_cycle
            FROM customers c
            LEFT JOIN users owner_u ON owner_u.user_id = c.owner_id
            LEFT JOIN customer_services cs ON cs.customer_id = c.customer_id AND cs.status != 'cancelled'
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE {$whereSql}
            {$orderBySql}
            LIMIT {$limit} OFFSET {$offset}";

        $stmt = $db->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        QueryHelper::enrichCustomerBillingMeta($db, $rows);

        $hidePassword = HierarchySecurityService::hasPermission((int)$user['user_id'], 'hide_customer_password');
        $now = time();
        $data = array_map(function($r) use ($now, $hidePassword) {
            $isFree = QueryHelper::isFreeCustomerRow($r);
            $expiresAtTs = !empty($r['expiry_date']) ? strtotime($r['expiry_date']) : null;
            $dueAmount = (float)($r['balance_due'] ?? 0);

            $isExpired = !$isFree && (($expiresAtTs !== null && $expiresAtTs < $now) || strcasecmp($r['raw_billing_status'] ?? '', 'expired') === 0);

            if ($r['status'] === 'cancelled' || $r['status'] === 'terminated') {
                $billingStatus = 'Left';
            } elseif ($isExpired) {
                // Subscription validity ended -> Always Expired!
                $billingStatus = 'Expired';
            } elseif ($r['status'] === 'suspended') {
                // Manually suspended while still within validity
                $billingStatus = 'Suspended';
            } elseif ($dueAmount > 0) {
                $billingStatus = 'Pending';
            } else {
                $billingStatus = 'Paid';
            }

            $collectorName = trim(($r['last_collector_first_name'] ?? '') . ' ' . ($r['last_collector_last_name'] ?? ''));
            $rechargedBy = null;
            if ($collectorName || !empty($r['last_collector_username'])) {
                $label = $collectorName ?: $r['last_collector_username'];
                $role = !empty($r['last_collector_role']) ? " ({$r['last_collector_role']})" : '';
                $rechargedBy = "Recharged by: {$label}{$role}";
            } elseif (!empty($r['tx_method'])) {
                $rechargedBy = "Paid via " . ucfirst($r['tx_method']);
            }

            $balance = $dueAmount > 0 ? -$dueAmount : 0.0;

            return [
                'customerId' => (string)$r['customer_id'],
                'customer_id' => (string)$r['customer_id'],
                'customerCode' => $r['customer_code'],
                'customer_code' => $r['customer_code'],
                'fullName' => $r['full_name'],
                'full_name' => $r['full_name'],
                'phone' => $r['phone'],
                'mobile' => $r['phone'],
                'username' => $r['username'],
                'password' => $hidePassword ? '••••••••' : ($r['password'] ?? ''),
                'isPasswordHidden' => $hidePassword,
                'packageName' => $r['package_name'],
                'package_name' => $r['package_name'],
                'protocol' => strtoupper($r['protocol'] ?: 'PPPoE'),
                'packagePrice' => (float)$r['package_price'],
                'package_price' => (float)$r['package_price'],
                'billAmount' => (float)$r['package_price'],
                'bill_amount' => (float)$r['package_price'],
                'balance' => $balance,
                'balanceDue' => $dueAmount,
                'balance_due' => $dueAmount,
                'isFree' => $isFree,
                'is_free' => $isFree,
                'customerCategory' => $isFree ? 'free' : ($r['customer_category'] ?? 'prepaid'),
                'expiryDate' => $isFree ? null : $r['expiry_date'],
                'expiry_date' => $isFree ? null : $r['expiry_date'],
                'billingCycle' => $r['billing_cycle'] ?: 'monthly',
                'billing_cycle' => $r['billing_cycle'] ?: 'monthly',
                'status' => $isExpired ? 'expired' : $r['status'],
                'billingStatus' => $billingStatus,
                'billing_status' => $billingStatus,
                'lastPaymentDate' => $r['last_payment_date'],
                'last_payment_date' => $r['last_payment_date'],
                'lastPaymentBy' => $rechargedBy,
                'last_payment_by' => $rechargedBy,
                'connectionDate' => $r['connection_date'],
                'connection_date' => $r['connection_date'],
                'createdAt' => $r['created_at'],
                'created_at' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $data,
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'totalPages' => (int)ceil($total / $limit),
            ],
        ]);
    }

    /**
     * Internal Core Renewal Engine
     * Executes the DB state changes, invoice creation, wallet margin splits, and returns renewal payload.
     */
    public static function executeRenewalProcess(PDO $db, array $user, ?string $tenantId, array $data): array {
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            throw new DomainException('Customer accounts cannot perform staff renewals');
        }
        $customerId = $data['customer_id'] ?? null;
        if (!$customerId) {
            throw new InvalidArgumentException('Customer ID is required');
        }

        // Verify customer exists and resolve effective tenant ID
        $stmtCustTenant = $db->prepare("SELECT tenant_id FROM customers WHERE customer_id = :cid LIMIT 1");
        $stmtCustTenant->execute(['cid' => (int)$customerId]);
        $custTenantRow = $stmtCustTenant->fetchColumn();
        if ($custTenantRow === false) {
            throw new DomainException('Customer not found');
        }
        $effectiveTenantId = $tenantId !== null ? (string)$tenantId : (string)$custTenantRow;
        if ($tenantId !== null && (int)$tenantId !== (int)$custTenantRow) {
            throw new DomainException('Access denied: Customer belongs to another tenant');
        }

        $billingCycle = $data['billing_cycle'] ?? (isset($data['selected_days']) && (int)$data['selected_days'] < 30 ? 'Day-based' : 'Monthly');
        $isDayBased = ($billingCycle === 'Day-based' || (isset($data['selected_days']) && (int)$data['selected_days'] > 0 && empty($data['no_of_month'])));

        $callerUserId = (int)($user['user_id'] ?? 0);
        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/QueryHelper.php';

        // Permission check 1: General recharge permission
        if (!HierarchySecurityService::hasPermission($callerUserId, 'can_recharge')) {
            throw new DomainException('You do not have permission to recharge or renew customer services');
        }

        // Permission check 2: Partial renewal (Day-based) & per-day duration restriction
        if ($isDayBased) {
            $allowedPartialDays = HierarchySecurityService::getAllowedPartialDays($callerUserId, $db);
            if (empty($allowedPartialDays)) {
                throw new DomainException('Partial (day-based) renewal is not permitted for your account. You can only renew full month(s).');
            }
            $requestedPartialDays = isset($data['selected_days']) ? (int)$data['selected_days'] : 0;
            if ($requestedPartialDays <= 0 || !in_array($requestedPartialDays, $allowedPartialDays, true)) {
                $allowedListLabel = implode(', ', array_map(fn($d) => $d . ($d === 1 ? ' Day' : ' Days'), $allowedPartialDays));
                throw new DomainException("Day-based renewal of {$requestedPartialDays} day(s) is not permitted for your account. Allowed options: {$allowedListLabel}.");
            }
        }

        HierarchySecurityService::canViewCustomer($callerUserId, (int)$customerId, (int)$effectiveTenantId);

        $months = max(1, min(60, (int)($data['billing_cycle_months'] ?? $data['no_of_month'] ?? 1)));
        $days = isset($data['selected_days']) && (int)$data['selected_days'] > 0
            ? max(1, min(365, (int)$data['selected_days']))
            : ($months * 30);

        // Fetch current customer service to get plan if not explicitly supplied
        $stmtCs = $db->prepare("SELECT * FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
        $stmtCs->execute(['cid' => $customerId]);
        $currentService = $stmtCs->fetch();

        $planId = $data['package_id'] ?? $data['plan_id'] ?? ($currentService['access_profile_id'] ?? 1);

        // Fetch plan price strictly from tenant-scoped package configuration
        $stmtPkg = $db->prepare("SELECT * FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid LIMIT 1");
        $stmtPkg->execute(['pid' => $planId, 'tid' => $effectiveTenantId]);
        $package = $stmtPkg->fetch();
        if (!$package) {
            throw new DomainException("Package #{$planId} not found");
        }

        $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
        if ($callerLevel > 0) {
            $stmtAllowPkg = $db->prepare("SELECT (
                (SELECT COUNT(*) FROM tier_packages WHERE user_id = :uid1 AND package_id = :pid1 AND is_allowed = 1) +
                (SELECT COUNT(*) FROM reseller_plan_permission WHERE user_id = :uid2 AND access_profile_id = :pid2 AND is_allowed = 1)
            )");
            $stmtAllowPkg->execute([
                'uid1' => (int)$user['user_id'],
                'pid1' => (int)$planId,
                'uid2' => (int)$user['user_id'],
                'pid2' => (int)$planId,
            ]);
            $allowedPkg = (int)$stmtAllowPkg->fetchColumn();
            if ($allowedPkg <= 0) {
                throw new DomainException('Access Denied: The selected package has not been assigned to your account.');
            }
        }
        // Strictly derive price from server-side package configuration (never trust client plan_price or bill_amount)
        $monthlyPrice = (float)($package['price'] ?? 0);
        if ($monthlyPrice <= 0) {
            throw new DomainException('Selected package has invalid server price configuration');
        }

        // Calculate base time and new expiry date using tenant's expiry_mode ('30_days' or 'calendar_month')
        require_once __DIR__ . '/../lib/BillingCronService.php';
        $baseTime = time();
        if ($currentService && !empty($currentService['expires_at']) && strtotime($currentService['expires_at']) > time()) {
            $baseTime = strtotime($currentService['expires_at']);
        }
        $calcPricing = BillingCronService::calculateExpiryAndPricing(
            (int)$effectiveTenantId,
            $baseTime,
            $isDayBased,
            $months,
            $days,
            $monthlyPrice
        );
        $daysInMonth = (int)$calcPricing['daysInMonth'];
        $newExpireDate = $calcPricing['newExpireDate'];

        if ($isDayBased) {
            $calc = ($monthlyPrice / $daysInMonth) * $days;
            $totalAmount = (float)round($calc);
            if ($totalAmount < 1) {
                $totalAmount = max(1.0, round($calc, 2));
            }
            $renewDaysParam = $days;
            $renewMonthsParam = 1;
            $renewNotes = "Day-based Renewal: {$days} Day(s) (Package: " . ($package['profile_name'] ?? 'Plan') . ")";
            $renewMode = 'DAY_RENEW';
            $bCycleDb = 'custom';
        } else {
            $totalAmount = round($monthlyPrice * $months, 2);
            $renewDaysParam = null;
            $renewMonthsParam = $months;
            $renewNotes = "Monthly Renewal: {$months} Month(s) (Package: " . ($package['profile_name'] ?? 'Plan') . ")";
            $renewMode = 'RENEW';
            $bCycleDb = 'monthly';
        }

        $isCreditDue = !empty($data['is_credit_due']) || !empty($data['credit_due']);

        // Update or insert customer service
        if ($currentService) {
            $stmtUpdate = $db->prepare("UPDATE customer_services SET expires_at = :exp, status = 'active', access_profile_id = :pid, billing_cycle = :bc WHERE customer_service_id = :sid");
            $stmtUpdate->execute([
                'exp' => $newExpireDate,
                'pid' => $planId,
                'bc' => $bCycleDb,
                'sid' => $currentService['customer_service_id'],
            ]);
        }

        // Update customer status (Mark 'Due' if renewed on credit, otherwise 'Paid')
        $custBillingStatus = $isCreditDue ? 'Due' : 'Paid';
        $stmtCust = $db->prepare("UPDATE customers SET status = 'active', billing_status = :bstatus WHERE customer_id = :cid");
        $stmtCust->execute([
            'bstatus' => $custBillingStatus,
            'cid' => $customerId,
        ]);

        // Create invoice with pure numeric globally unique sequence starting from 1000
        $invNumber = TenantSequenceService::generateNextCode($db, (string)$effectiveTenantId, 'invoice', 4);

        require_once __DIR__ . '/../lib/WalletLedgerService.php';

        $callerRole = strtolower($user['role'] ?? '');
        $renewAsReseller = !empty($data['renew_as_reseller']);

        $targetChargedUserId = (int)$user['user_id'];
        $targetResellerUser = null;

        if ($callerLevel > 0) {
            $targetChargedUserId = (int)$user['user_id'];
            $targetResellerUser = $user;
        } elseif ($renewAsReseller) {
            $stmtCustOwner = $db->prepare("SELECT customer_id, owner_id, owner_role, owner_path, created_by FROM customers WHERE customer_id = :cid LIMIT 1");
            $stmtCustOwner->execute(['cid' => $customerId]);
            $cOwner = $stmtCustOwner->fetch(PDO::FETCH_ASSOC);

            $resellerId = null;
            $cOwnerId = !empty($cOwner['owner_id']) ? (int)$cOwner['owner_id'] : null;
            $pathIds = !empty($cOwner['owner_path'])
                ? array_filter(array_map('intval', explode('/', trim($cOwner['owner_path'], '/'))))
                : [];
            $createdById = !empty($cOwner['created_by']) ? (int)$cOwner['created_by'] : null;

            $userMap = QueryHelper::batchFetchUsersById(
                $db,
                array_merge($cOwnerId ? [$cOwnerId] : [], $pathIds, $createdById ? [$createdById] : [])
            );
            $resellerRoles = ['agent', 'dealer', 'sub_reseller', 'reseller'];

            if ($cOwnerId && isset($userMap[$cOwnerId]) && in_array(strtolower($userMap[$cOwnerId]['role'] ?? ''), $resellerRoles, true)) {
                $resellerId = $cOwnerId;
                $targetResellerUser = $userMap[$cOwnerId];
            }

            if (!$resellerId && !empty($pathIds)) {
                foreach (array_reverse($pathIds) as $pUid) {
                    if (isset($userMap[$pUid]) && in_array(strtolower($userMap[$pUid]['role'] ?? ''), $resellerRoles, true)) {
                        $resellerId = $pUid;
                        $targetResellerUser = $userMap[$pUid];
                        break;
                    }
                }
            }

            if (!$resellerId && $createdById && isset($userMap[$createdById]) && in_array(strtolower($userMap[$createdById]['role'] ?? ''), $resellerRoles, true)) {
                $resellerId = $createdById;
                $targetResellerUser = $userMap[$createdById];
            }

            if (!$resellerId || !$targetResellerUser) {
                throw new DomainException('This customer does not belong to any reseller panel. Cannot renew as reseller.');
            }

            $targetChargedUserId = $resellerId;
        }

        $rechargeRef = null;
        $actorDeduction = $totalAmount;
        if ($targetResellerUser && HierarchySecurityService::getHierarchyLevel($targetResellerUser['role'] ?? '') > 0) {
            $rechargeResult = WalletLedgerService::rechargeWithMarginCascade(
                (int)$targetChargedUserId,
                (int)$customerId,
                (int)$planId,
                $invNumber,
                (int)$effectiveTenantId,
                $renewMonthsParam,
                $renewDaysParam,
                $daysInMonth
            );
            $rechargeRef = $rechargeResult['recharge_ref'] ?? null;
            $actorDeduction = (float)($rechargeResult['actor_deduction'] ?? $totalAmount);
            $renewMode = 'RESELLER';
        }

        $finalNotes = $rechargeRef ? "{$renewNotes} • Ref: {$rechargeRef}" : $renewNotes;
        if ($renewAsReseller && $targetResellerUser && $callerLevel === 0) {
            $resellerLabel = !empty($targetResellerUser['username']) ? $targetResellerUser['username'] : "Reseller #{$targetChargedUserId}";
            $finalNotes .= " (Renewed as Reseller: {$resellerLabel})";
        }
        if ($isCreditDue) {
            $finalNotes .= " [Credit Due]";
        }

        $invStatus = $isCreditDue ? 'pending' : 'paid';
        $invPaid = $isCreditDue ? 0.00 : $totalAmount;
        $invDue = $isCreditDue ? $totalAmount : 0.00;
        $invRenewMode = $isCreditDue
            ? ($targetResellerUser ? 'RESELLER_CREDIT_DUE' : 'CREDIT_DUE')
            : $renewMode;

        $stmtInv = $db->prepare("INSERT INTO invoices 
            (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date, status, subtotal, total_amount, paid_amount, balance_due, base_price, sell_price, collected_by, charged_user_id, renew_mode, notes, previous_expire_date, new_expire_date, created_by)
            VALUES (:tid, :cid, :sid, :inv_num, :inv_no, CURDATE(), CURDATE(), :status, :sub, :tot, :paid, :due, :base, :sell, :coll, :chg, :renew_mode, :notes, :prev_exp, :new_exp, :uid)");
        $stmtInv->execute([
            'tid' => $effectiveTenantId,
            'cid' => $customerId,
            'sid' => $currentService['customer_service_id'] ?? null,
            'inv_num' => $invNumber,
            'inv_no' => $invNumber,
            'status' => $invStatus,
            'sub' => $totalAmount,
            'tot' => $totalAmount,
            'paid' => $invPaid,
            'due' => $invDue,
            'base' => $actorDeduction,
            'sell' => $totalAmount,
            'coll' => $user['user_id'],
            'chg' => $targetChargedUserId,
            'renew_mode' => $invRenewMode,
            'notes' => $finalNotes,
            'prev_exp' => $currentService['expires_at'] ?? null,
            'new_exp' => $newExpireDate,
            'uid' => $user['user_id'],
        ]);

        $invId = (int)$db->lastInsertId();

        $trxRef = 'TRX-RENEW-' . strtoupper(bin2hex(random_bytes(4)));
        $trxDescr = ($isCreditDue ? "[Credit Due] " : "") . (($renewAsReseller && $targetResellerUser && $callerLevel === 0)
            ? "Customer renewal debited from reseller {$targetResellerUser['username']} (#{$targetChargedUserId})"
            : ($isDayBased ? "Customer subscription renewal ({$days} Days)" : "Customer subscription renewal ({$months} Months)"));

        $stmtTrx = $db->prepare("INSERT INTO transactions 
            (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description, metadata)
            VALUES (:tid, :cid, :ref, 'RENEW_DEBIT', :amt, 'cash', :uid, :role, :coll, :descr, :meta)");
        $stmtTrx->execute([
            'tid' => $effectiveTenantId,
            'cid' => $customerId,
            'ref' => $trxRef,
            'amt' => $actorDeduction,
            'uid' => $targetChargedUserId,
            'role' => $targetResellerUser ? ($targetResellerUser['role'] ?? 'reseller') : $user['role'],
            'coll' => $user['user_id'],
            'descr' => $trxDescr,
            'meta' => json_encode([
                'invoice_id' => $invId,
                'invoice_number' => $invNumber,
                'retail_amount' => $totalAmount,
                'actor_deduction' => $actorDeduction,
            ]),
        ]);

        return [
            'customerId' => $customerId,
            'planId' => $planId,
            'totalAmount' => $totalAmount,
            'actorDeduction' => $actorDeduction,
            'newExpireDate' => $newExpireDate,
            'renewNotes' => $renewNotes,
            'targetChargedUserId' => $targetChargedUserId,
            'targetResellerUser' => $targetResellerUser,
            'renewMode' => $invRenewMode,
            'renewAsReseller' => $renewAsReseller,
            'isCreditDue' => $isCreditDue,
            'balanceDue' => $invDue,
        ];
    }

    public static function renew(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $customerId = $data['customer_id'] ?? null;
        if (!$customerId) {
            Response::error('Customer ID is required', 400);
            return;
        }

        $db = Database::getConnection();
        $db->beginTransaction();

        try {
            $res = self::executeRenewalProcess($db, $user, $tenantId, $data);
            $db->commit();

            // Real-time synchronization with MikroTik Router
            $mtMsg = '';
            try {
                require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                $mtRes = MikrotikSyncService::renewCustomer($db, $customerId, (int)$res['planId']);
                if (!empty($mtRes['message'])) {
                    $mtMsg = ' • ' . $mtRes['message'];
                }
            } catch (\Throwable $mtErr) {
                error_log("Mikrotik renew sync notice: " . $mtErr->getMessage());
            }

            try {
                require_once __DIR__ . '/../lib/ActivityLogger.php';
                $logDescr = "Renewed customer subscription #{$customerId}: {$res['renewNotes']} (৳{$res['totalAmount']})";
                if ($res['renewAsReseller'] && $res['targetResellerUser']) {
                    $logDescr .= " [Debited from Reseller #{$res['targetChargedUserId']} ({$res['targetResellerUser']['username']})]";
                }
                ActivityLogger::log([
                    'tenant_id' => $tenantId,
                    'user_id' => $user['user_id'] ?? null,
                    'log_type' => 'client_task',
                    'action' => 'client_renew',
                    'module' => 'billing',
                    'target_id' => (string)$customerId,
                    'target_type' => 'customer',
                    'description' => $logDescr,
                    'metadata' => [
                        'customer_id' => $customerId,
                        'new_expire_date' => $res['newExpireDate'],
                        'amount' => $res['totalAmount'],
                        'charged_user_id' => $res['targetChargedUserId'],
                        'deducted_amount' => $res['actorDeduction'],
                        'mode' => $res['renewMode'],
                    ],
                ]);
            } catch (\Throwable $actErr) {}

            try {
                require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
                SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade(
                    $db,
                    (int)$tenantId,
                    isset($user['user_id']) ? (int)$user['user_id'] : null,
                    'billing_renew'
                );
            } catch (\Throwable $upgErr) {}

            $successMsg = !empty($res['isCreditDue'])
                ? 'Service renewed on credit (Due recorded). Line activated and synchronized.'
                : 'Service renewed and secret synchronized';
            if ($res['renewAsReseller'] && $res['targetResellerUser']) {
                $prefix = !empty($res['isCreditDue']) ? '[Credit Due] ' : '';
                $successMsg = "{$prefix}Service renewed successfully. Debited ৳" . number_format($res['actorDeduction'], 2) . " from Reseller '{$res['targetResellerUser']['username']}' account.";
            }
            $successMsg .= $mtMsg;

            RedisClient::invalidateTenantScope($tenantId, ['dash', 'areas']);

            Response::json([
                'success' => true,
                'message' => $successMsg,
                'expire_at' => $res['newExpireDate'],
                'data' => [
                    'new_expire_date' => $res['newExpireDate'],
                    'expire_at' => $res['newExpireDate'],
                    'bill_amount' => $res['totalAmount'],
                    'is_credit_due' => !empty($res['isCreditDue']),
                    'balance_due' => (float)($res['balanceDue'] ?? 0),
                    'charged_user_id' => $res['targetChargedUserId'],
                    'charged_username' => $res['targetResellerUser']['username'] ?? null,
                    'deducted_amount' => $res['actorDeduction'],
                ],
            ]);
        } catch (DomainException $de) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            Response::error($de->getMessage(), 400);
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('BillingController renew error: ' . $e->getMessage());
            Response::error('Failed to renew service. Please try again later.', 500);
        }
    }

    /**
     * Batch / Bulk Renewal for multiple customers in one transaction-safe batch
     */
    public static function bulkRenew(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $customerIds = $data['customer_ids'] ?? [];
        if (!is_array($customerIds) || empty($customerIds)) {
            Response::error('customer_ids must be a non-empty array', 400);
            return;
        }

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
require_once __DIR__ . '/../lib/QueryHelper.php';
        $callerUserId = (int)($user['user_id'] ?? 0);
        if (!HierarchySecurityService::hasPermission($callerUserId, 'can_recharge')) {
            Response::error('You do not have permission to recharge or renew customer services', 403);
            return;
        }

        $db = Database::getConnection();
        $results = [];
        $successCount = 0;
        $failCount = 0;

        foreach ($customerIds as $cId) {
            $db->beginTransaction();
            try {
                $singleData = $data;
                $singleData['customer_id'] = $cId;
                $res = self::executeRenewalProcess($db, $user, $tenantId, $singleData);
                $db->commit();

                // MikroTik sync
                try {
                    require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                    MikrotikSyncService::renewCustomer($db, $cId, (int)$res['planId']);
                } catch (\Throwable $mtErr) {}

                // Activity Log
                try {
                    require_once __DIR__ . '/../lib/ActivityLogger.php';
                    ActivityLogger::log([
                        'tenant_id' => $tenantId,
                        'user_id' => $user['user_id'] ?? null,
                        'log_type' => 'client_task',
                        'action' => 'client_renew',
                        'module' => 'billing',
                        'target_id' => (string)$cId,
                        'target_type' => 'customer',
                        'description' => "Bulk renewed customer subscription #{$cId} (৳{$res['totalAmount']})",
                        'metadata' => [
                            'customer_id' => $cId,
                            'new_expire_date' => $res['newExpireDate'],
                            'amount' => $res['totalAmount'],
                        ],
                    ]);
                } catch (\Throwable $actErr) {}

                $results[] = [
                    'customerId' => $cId,
                    'success' => true,
                    'message' => 'Renewed successfully',
                    'expiryDate' => $res['newExpireDate'],
                    'amount' => $res['totalAmount'],
                ];
                $successCount++;
            } catch (\Throwable $e) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                $safeMsg = ($e instanceof DomainException || $e instanceof InvalidArgumentException)
                    ? $e->getMessage()
                    : 'Renewal failed for this customer.';
                if (!($e instanceof DomainException || $e instanceof InvalidArgumentException)) {
                    error_log("Bulk renew error for customer #{$cId}: " . $e->getMessage());
                }
                $results[] = [
                    'customerId' => $cId,
                    'success' => false,
                    'message' => $safeMsg,
                ];
                $failCount++;
            }
        }

        if ($successCount > 0 && $tenantId) {
            RedisClient::invalidateTenantScope($tenantId, ['dash', 'areas']);
            try {
                require_once __DIR__ . '/../lib/SaaSPackageAutoUpgradeService.php';
                SaaSPackageAutoUpgradeService::evaluateAndAutoUpgrade(
                    $db,
                    (int)$tenantId,
                    isset($user['user_id']) ? (int)$user['user_id'] : null,
                    'billing_bulk_renew'
                );
            } catch (\Throwable $upgErr) {}
        }

        Response::json([
            'success' => $successCount > 0,
            'total' => count($customerIds),
            'successful' => $successCount,
            'failed' => $failCount,
            'message' => "Successfully renewed {$successCount} customer(s)" . ($failCount > 0 ? " ({$failCount} failed)" : ""),
            'results' => $results,
        ]);
    }

    /**
     * Shared package migration / upgrade helper with mid-cycle prorated billing and MikroTik profile sync.
     */
    public static function executePackageChange(PDO $db, array $user, ?int $tenantId, int $customerId, int $planId): array {
        $callerUid = (int)$user['user_id'];

        $sqlCust = "SELECT customer_id, tenant_id, billing_status, status, customer_category FROM customers WHERE customer_id = :cid";
        $paramsCust = ['cid' => $customerId];
        if ($tenantId !== null) {
            $sqlCust .= " AND tenant_id = :tid";
            $paramsCust['tid'] = $tenantId;
        }
        $sqlCust .= " LIMIT 1";
        $stmtCust = $db->prepare($sqlCust);
        $stmtCust->execute($paramsCust);
        $custRow = $stmtCust->fetch(PDO::FETCH_ASSOC);
        if (!$custRow) {
            throw new InvalidArgumentException('Customer not found');
        }
        $effectiveTenantId = (int)$custRow['tenant_id'];

        HierarchySecurityService::canViewCustomer($callerUid, $customerId, $effectiveTenantId);

        // Verify target plan belongs to the same tenant
        $stmtPkg = $db->prepare("SELECT access_profile_id, profile_name, price FROM access_profiles WHERE access_profile_id = :pid AND tenant_id = :tid LIMIT 1");
        $stmtPkg->execute(['pid' => $planId, 'tid' => $effectiveTenantId]);
        $newPkg = $stmtPkg->fetch(PDO::FETCH_ASSOC);
        if (!$newPkg) {
            throw new InvalidArgumentException('Selected package does not belong to this tenant');
        }

        // Verify reseller has package permission when caller is below Level 0
        $callerRole = strtolower($user['role'] ?? '');
        $callerLevel = HierarchySecurityService::getHierarchyLevel($callerRole);
        if ($callerRole !== 'saas_admin' && $callerLevel > 0) {
            $stmtAllow = $db->prepare("SELECT ((SELECT COUNT(*) FROM tier_packages WHERE user_id = :u1 AND package_id = :p1 AND is_allowed = 1) + (SELECT COUNT(*) FROM reseller_plan_permission WHERE user_id = :u2 AND access_profile_id = :p2 AND is_allowed = 1))");
            $stmtAllow->execute(['u1' => $callerUid, 'p1' => $planId, 'u2' => $callerUid, 'p2' => $planId]);
            if ((int)$stmtAllow->fetchColumn() <= 0) {
                throw new DomainException('Selected package has not been assigned to your account');
            }
        }

        // Fetch current service & current package
        $stmtSvc = $db->prepare("SELECT customer_service_id, access_profile_id, expires_at, status FROM customer_services WHERE customer_id = :cid AND tenant_id = :tid ORDER BY (status != 'cancelled') DESC, customer_service_id DESC LIMIT 1");
        $stmtSvc->execute(['cid' => $customerId, 'tid' => $effectiveTenantId]);
        $curSvc = $stmtSvc->fetch(PDO::FETCH_ASSOC);

        $oldPlanId = !empty($curSvc['access_profile_id']) ? (int)$curSvc['access_profile_id'] : 0;
        if ($oldPlanId === $planId) {
            throw new InvalidArgumentException('Customer is already on the selected package');
        }

        $oldPkg = null;
        if ($oldPlanId > 0) {
            $stmtOldPkg = $db->prepare("SELECT access_profile_id, profile_name, price FROM access_profiles WHERE access_profile_id = :pid LIMIT 1");
            $stmtOldPkg->execute(['pid' => $oldPlanId]);
            $oldPkg = $stmtOldPkg->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        $oldPrice = (float)($oldPkg['price'] ?? 0);
        $newPrice = (float)($newPkg['price'] ?? 0);
        $oldName = $oldPkg['profile_name'] ?? 'Previous Plan';
        $newName = $newPkg['profile_name'] ?? "Plan #{$planId}";

        // Determine active cycle remaining days & prorated upgrade charge (only when upgrading to a higher-priced plan mid-cycle)
        require_once __DIR__ . '/../lib/BillingCronService.php';
        $pricingMeta = BillingCronService::calculateExpiryAndPricing($effectiveTenantId, time(), true, 1, 1, $newPrice);
        $daysInMonth = max(1, (int)($pricingMeta['daysInMonth'] ?? 30));

        $nowTs = time();
        $expiresAt = $curSvc['expires_at'] ?? null;
        $expiresTs = !empty($expiresAt) ? strtotime((string)$expiresAt) : 0;
        $isFreeClient = strtolower(trim((string)($custRow['customer_category'] ?? 'prepaid'))) === 'free';
        $isActiveCycle = ($expiresTs > $nowTs) && (($custRow['billing_status'] ?? '') !== 'Left');
        $remainingDays = $isActiveCycle ? max(1, min($daysInMonth, (int)ceil(($expiresTs - $nowTs) / 86400))) : 0;

        $proratedCharge = 0.0;
        if ($isActiveCycle && !$isFreeClient && $remainingDays > 0 && $newPrice > $oldPrice) {
            $rawDiff = (($newPrice - $oldPrice) / (float)$daysInMonth) * $remainingDays;
            $proratedCharge = ($rawDiff < 1) ? max(1.0, round($rawDiff, 2)) : (float)round($rawDiff);
        }

        $actorDeduction = $proratedCharge;
        $upgradeRef = null;
        $invNumber = null;

        $db->beginTransaction();
        try {
            if ($curSvc) {
                $db->prepare("UPDATE customer_services SET access_profile_id = :pid, updated_at = NOW() WHERE customer_service_id = :sid")
                   ->execute(['pid' => $planId, 'sid' => $curSvc['customer_service_id']]);
            } else {
                $db->prepare("INSERT INTO customer_services (tenant_id, customer_id, access_profile_id, network_device_id, protocol, billing_cycle, status, starts_at, created_by)
                    VALUES (:tid, :cid, :pid, 1, 'pppoe', 'monthly', 'active', NOW(), :uid)")
                   ->execute(['tid' => $effectiveTenantId, 'cid' => $customerId, 'pid' => $planId, 'uid' => $callerUid]);
            }

            if ($proratedCharge > 0) {
                require_once __DIR__ . '/../lib/WalletLedgerService.php';
                $invNumber = TenantSequenceService::generateNextCode($db, (string)$effectiveTenantId, 'invoice', 4);

                if ($callerLevel > 0) {
                    $upgRes = WalletLedgerService::upgradeMarginCascade(
                        $callerUid,
                        $customerId,
                        $oldPlanId,
                        $planId,
                        $remainingDays,
                        $daysInMonth,
                        $invNumber,
                        $effectiveTenantId
                    );
                    $upgradeRef = $upgRes['recharge_ref'] ?? null;
                    $actorDeduction = (float)($upgRes['actor_deduction'] ?? $proratedCharge);
                } else {
                    $actorDeduction = $proratedCharge;
                }

                $notes = "Package Upgrade: {$oldName} -> {$newName} ({$remainingDays} Day(s) remaining)" . ($upgradeRef ? " • Ref: {$upgradeRef}" : '');
                $renewMode = $callerLevel > 0 ? 'RESELLER' : 'UPGRADE';

                $stmtInv = $db->prepare("INSERT INTO invoices 
                    (tenant_id, customer_id, customer_service_id, invoice_number, invoice_no, invoice_date, due_date, status, subtotal, total_amount, paid_amount, balance_due, base_price, sell_price, collected_by, charged_user_id, renew_mode, notes, previous_expire_date, new_expire_date, paid_at, created_by)
                    VALUES (:tid, :cid, :sid, :inv_num, :inv_no, CURDATE(), CURDATE(), 'paid', :sub, :tot, :paid, 0.00, :base, :sell, :coll, :chg, :rmode, :notes, :prev_exp, :new_exp, NOW(), :uid)");
                $stmtInv->execute([
                    'tid' => $effectiveTenantId,
                    'cid' => $customerId,
                    'sid' => $curSvc['customer_service_id'] ?? null,
                    'inv_num' => $invNumber,
                    'inv_no' => $invNumber,
                    'sub' => $proratedCharge,
                    'tot' => $proratedCharge,
                    'paid' => $proratedCharge,
                    'base' => $actorDeduction,
                    'sell' => $proratedCharge,
                    'coll' => $callerUid,
                    'chg' => $callerUid,
                    'rmode' => $renewMode,
                    'notes' => $notes,
                    'prev_exp' => $expiresAt,
                    'new_exp' => $expiresAt,
                    'uid' => $callerUid,
                ]);
                $invId = (int)$db->lastInsertId();

                $trxRef = 'TRX-UPG-' . strtoupper(bin2hex(random_bytes(4)));
                $db->prepare("INSERT INTO transactions 
                    (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description, metadata)
                    VALUES (:tid, :cid, :ref, 'RENEW_DEBIT', :amt, 'cash', :uid, :role, :coll, :descr, :meta)")
                   ->execute([
                       'tid' => $effectiveTenantId,
                       'cid' => $customerId,
                       'ref' => $trxRef,
                       'amt' => $actorDeduction,
                       'uid' => $callerUid,
                       'role' => $user['role'] ?? 'admin',
                       'coll' => $callerUid,
                       'descr' => "Package upgrade ({$oldName} -> {$newName}, {$remainingDays} Days remaining)",
                       'meta' => json_encode([
                           'invoice_id' => $invId,
                           'invoice_number' => $invNumber,
                           'retail_amount' => $proratedCharge,
                           'actor_deduction' => $actorDeduction,
                           'remaining_days' => $remainingDays,
                       ]),
                   ]);
            }

            $db->commit();
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $e;
        }

        // Sync MikroTik outside transaction so router latency never holds DB locks
        $mtMsg = '';
        try {
            require_once __DIR__ . '/../lib/MikrotikSyncService.php';
            if ($isActiveCycle) {
                $mtRes = MikrotikSyncService::renewCustomer($db, $customerId, $planId);
                if (!empty($mtRes['message'])) {
                    $mtMsg = ' • ' . $mtRes['message'];
                }
            } else {
                MikrotikSyncService::syncCustomer($db, $customerId, $effectiveTenantId);
            }
        } catch (\Throwable $mke) {
            error_log("MikroTik changePackage sync notice: " . $mke->getMessage());
        }

        try {
            require_once __DIR__ . '/../lib/ActivityLogger.php';
            ActivityLogger::log([
                'tenant_id' => $effectiveTenantId,
                'user_id' => $user['user_id'] ?? null,
                'log_type' => 'client_task',
                'action' => 'change_package',
                'module' => 'billing',
                'target_id' => (string)$customerId,
                'target_type' => 'customer',
                'description' => "Migrated customer #{$customerId} from {$oldName} (৳{$oldPrice}) to {$newName} (৳{$newPrice})" .
                    ($proratedCharge > 0 ? " [Prorated {$remainingDays} days: ৳{$proratedCharge}]" : ''),
                'metadata' => [
                    'customer_id' => $customerId,
                    'old_plan_id' => $oldPlanId,
                    'plan_id' => $planId,
                    'remaining_days' => $remainingDays,
                    'prorated_charge' => $proratedCharge,
                    'actor_deduction' => $actorDeduction,
                ],
            ]);
        } catch (\Throwable $actErr) {}

        RedisClient::invalidateTenantScope($effectiveTenantId, ['dash', 'areas']);

        return [
            'effectiveTenantId' => $effectiveTenantId,
            'oldPlanName' => $oldName,
            'newPlanName' => $newName,
            'remainingDays' => $remainingDays,
            'proratedCharge' => $proratedCharge,
            'actorDeduction' => $actorDeduction,
            'expiresAt' => $expiresAt,
            'invoiceNumber' => $invNumber,
            'mikrotikMessage' => $mtMsg,
        ];
    }

    public static function changePackage(): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        $tenantId = AuthMiddleware::getTenantId();

        require_once __DIR__ . '/../lib/HierarchySecurityService.php';
        $callerUid = (int)$user['user_id'];
        HierarchySecurityService::requirePermission($callerUid, 'can_change_package');

        $data = json_decode(file_get_contents('php://input'), true) ?: [];

        $customerId = isset($data['customer_id']) ? (int)$data['customer_id'] : 0;
        $planId = isset($data['plan_id']) ? (int)$data['plan_id'] : 0;

        if ($customerId <= 0 || $planId <= 0) {
            Response::error('Customer ID and Plan ID are required', 400);
        }

        $db = Database::getConnection();
        try {
            $res = self::executePackageChange($db, $user, $tenantId ? (int)$tenantId : null, $customerId, $planId);
        } catch (DomainException | InvalidArgumentException $de) {
            $code = str_contains($de->getMessage(), 'not found') ? 404 : (str_contains($de->getMessage(), 'assigned to your account') ? 403 : 400);
            Response::error($de->getMessage(), $code);
            return;
        } catch (\Throwable $e) {
            error_log('Package change failed: ' . $e->getMessage());
            Response::error('Failed to change package. Please try again later.', 500);
            return;
        }

        $msg = "Package changed to {$res['newPlanName']}";
        if ($res['proratedCharge'] > 0) {
            $msg .= " (Prorated {$res['remainingDays']} days upgrade charge: ৳" . number_format((float)$res['proratedCharge'], 2) . ")";
        }
        $msg .= $res['mikrotikMessage'];

        Response::json([
            'success' => true,
            'message' => $msg,
            'data' => $res,
        ]);
    }

    public static function invoices(): void {
        $user = AuthMiddleware::requireAuth();
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
        $limit = isset($_GET['limit']) ? max(1, min(100000, (int)$_GET['limit'])) : 20;
        $offset = ($page - 1) * $limit;

        $callerId = (int)$user['user_id'];
        HierarchySecurityService::requirePermission($callerId, 'can_view_invoice');

        $callerLevel = HierarchySecurityService::getHierarchyLevel($user['role'] ?? '');
        $isLevel0 = ($callerLevel === 0 || strtolower($user['role'] ?? '') === 'saas_admin');
        $where = ["i.tenant_id = :tid"];
        $params = ['tid' => $tenantId];

        if (!$isLevel0) {
            $callerUser = HierarchySecurityService::getUser($callerId) ?: $user;
            $rawPath = $callerUser['hierarchy_path'] ?? "/{$callerId}/";
            $userPath = '/' . trim($rawPath, '/') . '/';
            $params['scope_uid'] = $callerId;
            $params['scope_path_wildcard'] = $userPath . '%';
            $where[] = "(
                i.charged_user_id = :scope_uid
                OR i.collected_by = :scope_uid
                OR i.created_by = :scope_uid
                OR u_chg.hierarchy_path LIKE :scope_path_wildcard
                OR u_coll.hierarchy_path LIKE :scope_path_wildcard
            )";
        }

        // Hide downline invoices if caller has hide_downline_invoices granted
        if (HierarchySecurityService::hasPermission($callerId, 'hide_downline_invoices')) {
            $where[] = "(i.charged_user_id = :direct_caller_id OR i.collected_by = :direct_caller_id2 OR i.created_by = :direct_caller_id3)";
            $params['direct_caller_id'] = $callerId;
            $params['direct_caller_id2'] = $callerId;
            $params['direct_caller_id3'] = $callerId;
        }

        if (!empty($_GET['status']) && $_GET['status'] !== 'all') {
            $where[] = "i.status = :status";
            $params['status'] = $_GET['status'];
        }

        if (!empty($_GET['dateFrom'])) {
            $where[] = "i.created_at >= :date_from";
            $params['date_from'] = substr((string)$_GET['dateFrom'], 0, 10) . ' 00:00:00';
        }

        if (!empty($_GET['dateTo'])) {
            $where[] = "i.created_at <= :date_to";
            $params['date_to'] = substr((string)$_GET['dateTo'], 0, 10) . ' 23:59:59';
        }

        if (!empty($_GET['ownerId'])) {
            $targetOwnerId = (int)$_GET['ownerId'];
            if (!HierarchySecurityService::canAccessUser($callerId, $targetOwnerId)) {
                Response::error("Access Denied: You do not have permission to filter by user #{$targetOwnerId}", 403);
            }
            $where[] = "(c.owner_id = :target_owner_id OR i.created_by = :target_owner_id2)";
            $params['target_owner_id'] = $targetOwnerId;
            $params['target_owner_id2'] = $targetOwnerId;
        }

        if (!empty($_GET['search'])) {
            $rawSearch = trim($_GET['search']);
            $search = '%' . $rawSearch . '%';
            $where[] = "(i.invoice_number = :exact_inv OR i.invoice_number LIKE :s1 OR c.customer_code = :exact_cust OR c.phone = :exact_phone OR c.full_name LIKE :s2 OR c.phone LIKE :s3)";
            $params['exact_inv'] = $rawSearch;
            $params['exact_cust'] = $rawSearch;
            $params['exact_phone'] = $rawSearch;
            $params['s1'] = $search;
            $params['s2'] = $search;
            $params['s3'] = $search;
        }

        $whereSql = implode(' AND ', $where);

        $countStmt = $db->prepare("SELECT COUNT(*) FROM invoices i 
            LEFT JOIN customers c ON c.customer_id = i.customer_id 
            LEFT JOIN users u ON u.user_id = c.owner_id
            LEFT JOIN users u_chg ON u_chg.user_id = i.charged_user_id
            LEFT JOIN users u_coll ON u_coll.user_id = COALESCE(i.collected_by, i.created_by, i.creator_id)
            WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $query = "SELECT 
            i.invoice_id,
            i.invoice_number,
            i.customer_id,
            i.invoice_date,
            i.due_date,
            i.status,
            i.subtotal,
            i.total_amount,
            i.paid_amount,
            i.balance_due,
            i.sell_price,
            i.commission_amount,
            i.previous_expire_date,
            i.new_expire_date,
            i.created_at,
            c.customer_code,
            c.full_name as customer_name,
            c.phone as customer_phone,
            COALESCE(na.username, c.customer_code, c.full_name) as username,
            ap.profile_name as package_name,
            u_coll.first_name as collected_by_first_name,
            u_coll.last_name as collected_by_last_name,
            u_coll.username as collected_by_username
            FROM invoices i
            LEFT JOIN customers c ON c.customer_id = i.customer_id
            LEFT JOIN users u ON u.user_id = c.owner_id
            LEFT JOIN customer_network_accounts na ON na.customer_id = i.customer_id
            LEFT JOIN customer_services cs ON cs.customer_service_id = i.customer_service_id
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN users u_chg ON u_chg.user_id = i.charged_user_id
            LEFT JOIN users u_coll ON u_coll.user_id = COALESCE(i.collected_by, i.created_by, i.creator_id)
            WHERE {$whereSql}
            ORDER BY COALESCE(i.invoice_date, i.created_at) DESC, i.invoice_id DESC
            LIMIT {$limit} OFFSET {$offset}";

        $stmt = $db->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $items = array_map(function($r) {
            $userVal = !empty($r['username']) ? $r['username'] : (!empty($r['customer_name']) ? $r['customer_name'] : ($r['customer_code'] ?? '—'));
            $collectorFull = trim(($r['collected_by_first_name'] ?? '') . ' ' . ($r['collected_by_last_name'] ?? ''));
            $collectorDisplay = $collectorFull !== '' ? $collectorFull : (!empty($r['collected_by_username']) ? $r['collected_by_username'] : 'System');
            return [
                'invoiceId' => (string)$r['invoice_id'],
                'invoice_id' => (string)$r['invoice_id'],
                'invoiceNumber' => $r['invoice_number'],
                'invoice_number' => $r['invoice_number'],
                'customerId' => (string)$r['customer_id'],
                'customerCode' => $r['customer_code'],
                'customerName' => $r['customer_name'],
                'customerPhone' => $r['customer_phone'],
                'username' => $userVal,
                'mobile' => $r['customer_phone'] ?? null,
                'packageName' => $r['package_name'],
                'invoiceDate' => $r['invoice_date'],
                'dueDate' => $r['due_date'],
                'previousExpireDate' => $r['previous_expire_date'] ?? null,
                'newExpireDate' => $r['new_expire_date'] ?? null,
                'status' => $r['status'],
                'subtotal' => (float)$r['subtotal'],
                'totalAmount' => (float)$r['total_amount'],
                'paidAmount' => (float)$r['paid_amount'],
                'balanceDue' => (float)$r['balance_due'],
                'sellPrice' => (float)($r['sell_price'] ?? $r['total_amount']),
                'commissionAmount' => (float)($r['commission_amount'] ?? 0),
                'collectedByName' => $collectorDisplay,
                'doneBy' => $collectorDisplay,
                'createdAt' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'data' => $items,
            'meta' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'totalPages' => (int)ceil($total / $limit),
            ],
        ]);
    }

    public static function invoiceDetail(string $id): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_view_invoice');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        $stmt = $db->prepare("SELECT i.*, c.customer_code, c.full_name as customer_name, c.phone as customer_phone, c.installation_address, COALESCE(na.username, c.customer_code) as username 
            FROM invoices i 
            LEFT JOIN customers c ON c.customer_id = i.customer_id 
            LEFT JOIN customer_network_accounts na ON na.customer_id = i.customer_id
            WHERE i.invoice_id = :id AND i.tenant_id = :tid LIMIT 1");
        $stmt->execute(['id' => $id, 'tid' => $tenantId]);
        $inv = $stmt->fetch();

        if (!$inv) {
            Response::error('Invoice not found', 404);
        }

        if (!empty($inv['customer_id'])) {
            HierarchySecurityService::canViewCustomer((int)$user['user_id'], (int)$inv['customer_id'], $tenantId ? (int)$tenantId : null);
        }

        Response::json([
            'success' => true,
            'data' => [
                'invoiceId' => (string)$inv['invoice_id'],
                'invoiceNumber' => $inv['invoice_number'],
                'customerId' => (string)$inv['customer_id'],
                'customerCode' => $inv['customer_code'],
                'customerName' => $inv['customer_name'],
                'username' => $inv['username'] ?? ($inv['customer_name'] ?? '—'),
                'customerPhone' => $inv['customer_phone'],
                'address' => $inv['installation_address'],
                'invoiceDate' => $inv['invoice_date'],
                'dueDate' => $inv['due_date'],
                'previousExpireDate' => $inv['previous_expire_date'] ?? null,
                'newExpireDate' => $inv['new_expire_date'] ?? null,
                'status' => $inv['status'],
                'totalAmount' => (float)$inv['total_amount'],
                'paidAmount' => (float)$inv['paid_amount'],
                'balanceDue' => (float)$inv['balance_due'],
            ],
        ]);
    }

    /**
     * GET /billing/customers/{customerId}/invoices
     * GET /customers/{customerId}/invoices
     */
    public static function customerInvoices(string $customerId): void {
        $user = AuthMiddleware::requireAuth();
        if (($user['role'] ?? '') === 'customer' || ($user['user_type'] ?? '') === 'customer') {
            Response::error('Forbidden', 403);
        }
        HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_view_invoice');
        $tenantId = AuthMiddleware::getTenantId();
        $db = Database::getConnection();

        // 1. Resolve Customer & Check IDOR (tenant-scoped)
        $sqlCust = "SELECT customer_id, customer_code, full_name, phone, tenant_id FROM customers WHERE (customer_id = :cid OR customer_code = :ccode)";
        $paramsCust = ['cid' => is_numeric($customerId) ? (int)$customerId : 0, 'ccode' => $customerId];
        if ($tenantId !== null) {
            $sqlCust .= " AND tenant_id = :tid";
            $paramsCust['tid'] = $tenantId;
        }
        $sqlCust .= " LIMIT 1";
        $stmtCust = $db->prepare($sqlCust);
        $stmtCust->execute($paramsCust);
        $customer = $stmtCust->fetch();

        if (!$customer) {
            Response::error('Customer not found', 404);
            return;
        }

        // Strict Downward-Only Access Control IDOR Guard
        HierarchySecurityService::canViewCustomer((int)$user['user_id'], (int)$customer['customer_id'], $tenantId !== null ? (int)$tenantId : (int)$customer['tenant_id']);
        $resolvedCid = (int)$customer['customer_id'];

        // 2. Query invoices (strictly tenant-scoped to resolved customer)
        $where = ["i.customer_id = :cid", "i.tenant_id = :tid"];
        $params = [
            'cid' => $resolvedCid,
            'tid' => $tenantId !== null ? (int)$tenantId : (int)$customer['tenant_id'],
        ];

        if (!empty($_GET['status']) && $_GET['status'] !== 'all') {
            $where[] = "i.status = :status";
            $params['status'] = strtolower(trim($_GET['status']));
        }

        $whereSql = implode(' AND ', $where);

        $stmtCurrCs = $db->prepare("SELECT expires_at FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
        $stmtCurrCs->execute(['cid' => $resolvedCid]);
        $currentCustomerExpiry = $stmtCurrCs->fetchColumn() ?: null;

        $query = "SELECT 
            i.invoice_id,
            i.invoice_number,
            i.customer_id,
            i.invoice_date,
            i.due_date,
            i.status,
            i.subtotal,
            i.total_amount,
            i.paid_amount,
            i.balance_due,
            i.payment_method,
            i.sell_price,
            i.commission_amount,
            i.renew_mode,
            i.notes,
            i.previous_expire_date,
            i.new_expire_date,
            i.created_at,
            c.customer_code,
            c.full_name as customer_name,
            c.phone as customer_phone,
            ap.profile_name as package_name,
            u.first_name as collected_by_name,
            u.last_name as collected_by_last_name,
            u.username as collected_by_username,
            t.tenant_name
            FROM invoices i
            LEFT JOIN customers c ON c.customer_id = i.customer_id
            LEFT JOIN tenants t ON t.tenant_id = i.tenant_id
            LEFT JOIN customer_services cs ON cs.customer_service_id = i.customer_service_id
            LEFT JOIN access_profiles ap ON ap.access_profile_id = cs.access_profile_id
            LEFT JOIN users u ON u.user_id = COALESCE(i.collected_by, i.created_by, i.creator_id, i.charged_user_id)
            WHERE {$whereSql}
            ORDER BY i.invoice_id DESC";

        $stmt = $db->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        // Determine last paid invoice for cancel/return action permission
        $lastPaidInvoiceId = null;
        foreach ($rows as $r) {
            if (strtolower($r['status'] ?? '') === 'paid') {
                $lastPaidInvoiceId = (string)$r['invoice_id'];
                break;
            }
        }

        $items = array_map(function($r) use ($lastPaidInvoiceId, $currentCustomerExpiry) {
            $collector = trim(($r['collected_by_name'] ?? '') . ' ' . ($r['collected_by_last_name'] ?? ''));
            if ($collector === '' && !empty($r['collected_by_username'])) {
                $collector = $r['collected_by_username'];
            }
            $pmRaw = $r['payment_method'] ?? 'Cash';
            $renewModeRaw = strtoupper((string)($r['renew_mode'] ?? ''));
            $fallbackCompany = trim((string)($r['tenant_name'] ?? ''));
            if (!empty($collector)) {
                $doneByName = $collector;
            } elseif ($renewModeRaw === 'CUSTOMER_WALLET_AUTO') {
                $doneByName = 'Customer (Auto-Renew)';
            } elseif (in_array(strtolower((string)$pmRaw), ['bkash', 'nagad', 'rocket', 'sslcommerz', 'shurjopay', 'aamarpay', 'online'], true)) {
                $doneByName = 'Customer (Online Pay)';
            } else {
                $doneByName = $fallbackCompany !== '' ? $fallbackCompany : 'System';
            }
            $invId = (string)$r['invoice_id'];
            $pmDisplay = (strcasecmp((string)$pmRaw, 'import_zero') === 0 || strcasecmp((string)$pmRaw, 'buffer') === 0)
                ? 'Buffer'
                : $pmRaw;

            $prevExp = !empty($r['previous_expire_date']) ? $r['previous_expire_date'] : null;
            $newExp = !empty($r['new_expire_date']) ? $r['new_expire_date'] : null;
            $statusLower = strtolower((string)($r['status'] ?? ''));
            $isCreditDueRow = in_array(strtoupper((string)($r['renew_mode'] ?? '')), ['CREDIT_DUE', 'RESELLER_CREDIT_DUE'], true);
            if ($newExp === null && ($statusLower === 'paid' || $isCreditDueRow)) {
                if ($invId === $lastPaidInvoiceId && !empty($currentCustomerExpiry)) {
                    $newExp = $currentCustomerExpiry;
                } elseif ($prevExp !== null) {
                    $durDays = self::parseInvoiceDurationDays($r);
                    $baseTs = max((int)strtotime($prevExp), (int)strtotime((string)($r['created_at'] ?? 'now')));
                    $newExp = date('Y-m-d H:i:s', strtotime("+{$durDays} days", $baseTs));
                }
            }

            return [
                'invoiceId' => $invId,
                'invoice_id' => $invId,
                'invoiceNumber' => $r['invoice_number'],
                'invoice_number' => $r['invoice_number'],
                'customerId' => (string)$r['customer_id'],
                'customer_id' => (string)$r['customer_id'],
                'customerName' => $r['customer_name'] ?? '',
                'customer_name' => $r['customer_name'] ?? '',
                'customerCode' => $r['customer_code'] ?? '',
                'customer_code' => $r['customer_code'] ?? '',
                'customerPhone' => $r['customer_phone'] ?? '',
                'packageName' => $r['package_name'] ?? '',
                'totalAmount' => (float)$r['total_amount'],
                'total_amount' => (float)$r['total_amount'],
                'paidAmount' => (float)$r['paid_amount'],
                'paid_amount' => (float)$r['paid_amount'],
                'balanceDue' => (float)($r['balance_due'] ?? ($r['total_amount'] - $r['paid_amount'])),
                'balance_due' => (float)($r['balance_due'] ?? ($r['total_amount'] - $r['paid_amount'])),
                'status' => $r['status'],
                'paymentMethod' => $pmDisplay,
                'payment_method' => $pmDisplay,
                'invoiceDate' => $r['invoice_date'] ?? $r['created_at'],
                'invoice_date' => $r['invoice_date'] ?? $r['created_at'],
                'dueDate' => $r['due_date'] ?? null,
                'due_date' => $r['due_date'] ?? null,
                'previousExpireDate' => $prevExp,
                'previous_expire_date' => $prevExp,
                'newExpireDate' => $newExp,
                'new_expire_date' => $newExp,
                'notes' => $r['notes'] ?? '',
                'renewMode' => $r['renew_mode'] ?? 'REGULAR',
                'renew_mode' => $r['renew_mode'] ?? 'REGULAR',
                'doneBy' => $doneByName,
                'collectedByName' => $doneByName,
                'isLastPaidInvoice' => ($invId === $lastPaidInvoiceId),
                'createdAt' => $r['created_at'],
                'created_at' => $r['created_at'],
            ];
        }, $rows);

        Response::json([
            'success' => true,
            'customer' => $customer ? [
                'customer_id' => (string)$customer['customer_id'],
                'customer_code' => $customer['customer_code'],
                'full_name' => $customer['full_name'],
                'phone' => $customer['phone'],
            ] : null,
            'data' => $items,
        ]);
    }

    /**
     * POST /billing/invoices/{id}/cancel
     */
    public static function cancelInvoice(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $isSaas = self::isSaasPlatformCaller($user);
        if (!$isSaas) {
            HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_edit_invoice');
            $role = strtolower(trim($user['role'] ?? ''));
            $allowedRoles = ['admin', 'saas_admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin'];
            if (!in_array($role, $allowedRoles, true)) {
                Response::error('Access denied. Only ISP administrators and managers can cancel invoices.', 403);
                return;
            }
        }

        self::returnInvoice($id);
    }

    /**
     * POST /billing/invoices/{id}/return
     * Atomically reverses invoice, refunds the reseller wallet, claws back upstream margins,
     * and reverts customer service expiry.
     * Allowed for ISP Admin/Manager (under Admin rules) and unconditionally for SaaS Platform on valid invoices.
     */
    public static function returnInvoice(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $isSaas = self::isSaasPlatformCaller($user);
        $tenantId = AuthMiddleware::getTenantId();

        if (!$isSaas) {
            HierarchySecurityService::requirePermission((int)$user['user_id'], 'can_edit_invoice');
            $role = strtolower(trim($user['role'] ?? ''));
            $allowedRoles = ['admin', 'saas_admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin'];
            if (!in_array($role, $allowedRoles, true)) {
                Response::error('Access denied. Only ISP administrators and managers can process invoice returns.', 403);
                return;
            }
        }

        $db = Database::getConnection();

        $stmt = $db->prepare("SELECT * FROM invoices WHERE invoice_id = :id AND (tenant_id = :tid OR :tid2 IS NULL) LIMIT 1");
        $stmt->execute(['id' => $id, 'tid' => $tenantId, 'tid2' => $tenantId]);
        $inv = $stmt->fetch();

        if (!$inv) {
            Response::error('Invoice not found', 404);
        }

        if (in_array(strtolower($inv['status'] ?? ''), ['cancelled', 'returned'], true)) {
            Response::error('Invoice has already been cancelled or returned.', 400);
            return;
        }

        $invId = (int)$inv['invoice_id'];
        $invNum = $inv['invoice_number'];
        $customerId = (int)$inv['customer_id'];
        $collectedBy = !empty($inv['charged_user_id']) 
            ? (int)$inv['charged_user_id'] 
            : (!empty($inv['collected_by']) ? (int)$inv['collected_by'] : (!empty($inv['created_by']) ? (int)$inv['created_by'] : (int)$user['user_id']));
        $totalAmount = (float)$inv['total_amount'];
        $paidAmount = (float)$inv['paid_amount'];
        $effectiveTenantId = (int)($inv['tenant_id'] ?? $tenantId);

        $db->beginTransaction();
        try {
            require_once __DIR__ . '/../lib/WalletLedgerService.php';

            // Extract recharge reference if stored in notes (matches both "Ref: ..." and "Recharge Ref: ...")
            $rechargeRef = null;
            if (!empty($inv['notes']) && preg_match('/(?:Recharge\s+)?Ref:\s*([A-Za-z0-9\-_]+)/i', $inv['notes'], $rm)) {
                $rechargeRef = trim($rm[1]);
            }

            // Find actor deduction from wallet_transactions
            if ($rechargeRef) {
                $stmtWt = $db->prepare("SELECT * FROM wallet_transactions 
                    WHERE tenant_id = :tid AND reference_type = 'CUSTOMER_RECHARGE' AND reference_id = :ref LIMIT 1");
                $stmtWt->execute(['tid' => $effectiveTenantId, 'ref' => $rechargeRef]);
                $actorWt = $stmtWt->fetch(PDO::FETCH_ASSOC);
            } else {
                $stmtWt = $db->prepare("SELECT * FROM wallet_transactions 
                    WHERE tenant_id = :tid 
                      AND reference_type = 'CUSTOMER_RECHARGE' 
                      AND user_id = :uid 
                      AND (description LIKE :custDesc OR created_at BETWEEN DATE_SUB(:invTime, INTERVAL 5 MINUTE) AND DATE_ADD(:invTime, INTERVAL 5 MINUTE))
                    ORDER BY transaction_id DESC LIMIT 1");
                $stmtWt->execute([
                    'tid' => $effectiveTenantId,
                    'uid' => $collectedBy,
                    'custDesc' => "%customer #{$customerId}%",
                    'invTime' => $inv['created_at'],
                ]);
                $actorWt = $stmtWt->fetch(PDO::FETCH_ASSOC);
                if ($actorWt) {
                    $rechargeRef = $actorWt['reference_id'];
                }
            }

            $refundAmount = 0.00;
            if ($actorWt) {
                $refundAmount = (float)$actorWt['amount'];

                // a) Refund actor wallet
                $wStmt = $db->prepare("SELECT wallet_id, balance FROM wallets WHERE user_id = :uid FOR UPDATE");
                $wStmt->execute(['uid' => $collectedBy]);
                $actorWallet = $wStmt->fetch(PDO::FETCH_ASSOC);

                if ($actorWallet) {
                    $balBefore = (float)$actorWallet['balance'];
                    $balAfter = round($balBefore + $refundAmount, 2);

                    $db->prepare("UPDATE wallets SET balance = :bal, updated_at = NOW() WHERE wallet_id = :wid")
                       ->execute(['bal' => $balAfter, 'wid' => $actorWallet['wallet_id']]);

                    // Audit in wallet_transactions
                    $db->prepare("INSERT INTO wallet_transactions 
                        (tenant_id, wallet_id, user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description, created_by)
                        VALUES (:tid, :wid, :uid, 'credit', :amt, :bb, :ba, 'INVOICE_RETURN', :ref, :desc, :cb)")
                       ->execute([
                           'tid' => $effectiveTenantId,
                           'wid' => $actorWallet['wallet_id'],
                           'uid' => $collectedBy,
                           'amt' => $refundAmount,
                           'bb' => $balBefore,
                           'ba' => $balAfter,
                           'ref' => "RET-{$invNum}",
                           'desc' => "Refund for returned invoice #{$invNum} (Customer #{$customerId})",
                           'cb' => $user['user_id'],
                       ]);

                    // Keep reseller_ledger in sync
                    $db->prepare("INSERT INTO reseller_ledger 
                        (tenant_id, user_id, credit, debit, reference_type, reference_id, notes, created_by)
                        VALUES (:tid, :uid, :amt, 0.00, 'INVOICE_RETURN', :ref, :notes, :cb)")
                       ->execute([
                           'tid' => $effectiveTenantId,
                           'uid' => $collectedBy,
                           'amt' => $refundAmount,
                           'ref' => "RET-{$invNum}",
                           'notes' => "Refund for returned invoice #{$invNum} (Customer #{$customerId})",
                           'cb' => $user['user_id'],
                       ]);
                }

                // b) Clawback upstream commissions
                if ($rechargeRef) {
                    $stmtComm = $db->prepare("SELECT * FROM wallet_transactions 
                        WHERE tenant_id = :tid AND reference_type = 'UPSTREAM_COMMISSION' AND reference_id = :ref");
                    $stmtComm->execute(['tid' => $effectiveTenantId, 'ref' => $rechargeRef]);
                    $commissions = $stmtComm->fetchAll(PDO::FETCH_ASSOC);

                    foreach ($commissions as $comm) {
                        $pUid = (int)$comm['user_id'];
                        $commAmt = (float)$comm['amount'];

                        $pWStmt = $db->prepare("SELECT wallet_id, balance FROM wallets WHERE user_id = :uid FOR UPDATE");
                        $pWStmt->execute(['uid' => $pUid]);
                        $pWallet = $pWStmt->fetch(PDO::FETCH_ASSOC);

                        if ($pWallet) {
                            $pBalBefore = (float)$pWallet['balance'];
                            $pBalAfter = round($pBalBefore - $commAmt, 2);

                            $db->prepare("UPDATE wallets SET balance = :bal, updated_at = NOW() WHERE wallet_id = :wid")
                               ->execute(['bal' => $pBalAfter, 'wid' => $pWallet['wallet_id']]);

                            $db->prepare("INSERT INTO wallet_transactions 
                                (tenant_id, wallet_id, user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description, created_by)
                                VALUES (:tid, :wid, :uid, 'debit', :amt, :bb, :ba, 'COMMISSION_REVERSAL', :ref, :desc, :cb)")
                               ->execute([
                                   'tid' => $effectiveTenantId,
                                   'wid' => $pWallet['wallet_id'],
                                   'uid' => $pUid,
                                   'amt' => $commAmt,
                                   'bb' => $pBalBefore,
                                   'ba' => $pBalAfter,
                                   'ref' => "RET-{$invNum}",
                                   'desc' => "Reversal of margin commission on returned invoice #{$invNum}",
                                   'cb' => $user['user_id'],
                               ]);

                            try {
                                $db->prepare("INSERT INTO wallet_ledger
                                    (tenant_id, wallet_id, user_id, txn_group_id, type, amount, opening_balance, closing_balance, purpose, invoice_id, description, created_at)
                                    VALUES (:tid, :wid, :uid, :tgid, 'debit', :amt, :bb, :ba, 'refund', :inv, :desc, NOW())")
                                   ->execute([
                                       'tid' => $effectiveTenantId,
                                       'wid' => $pWallet['wallet_id'],
                                       'uid' => $pUid,
                                       'tgid' => "RET-{$invNum}",
                                       'amt' => $commAmt,
                                       'bb' => $pBalBefore,
                                       'ba' => $pBalAfter,
                                       'inv' => $invId,
                                       'desc' => "Reversal of margin commission on returned invoice #{$invNum}",
                                   ]);
                            } catch (\Throwable $ignore) {}

                            $db->prepare("INSERT INTO reseller_ledger 
                                (tenant_id, user_id, debit, credit, reference_type, reference_id, notes, created_by)
                                VALUES (:tid, :uid, :amt, 0.00, 'COMMISSION_REVERSAL', :ref, :notes, :cb)")
                               ->execute([
                                   'tid' => $effectiveTenantId,
                                   'uid' => $pUid,
                                   'amt' => $commAmt,
                                   'ref' => "RET-{$invNum}",
                                   'notes' => "Reversal of margin commission on returned invoice #{$invNum}",
                                   'cb' => $user['user_id'],
                               ]);
                        }
                    }
                }
            }
            // Also reverse any PaymentSplitService credits (wallet_ledger + global_gateway_ledger) linked to this invoice
            self::reverseSplitLedgerForInvoice(
                $db,
                $effectiveTenantId,
                $invId,
                "RET-{$invNum}",
                "Reversal of payment split for returned invoice #{$invNum}",
                (int)$user['user_id']
            );
            // If no CUSTOMER_RECHARGE wallet debit existed (e.g. Admin normal recharge), never credit any wallet on cancel.

            // 2. Record in transactions table (as REFUND)
            if ($refundAmount > 0) {
                $db->prepare("INSERT INTO transactions 
                    (tenant_id, customer_id, transaction_ref, transaction_type, amount, method, initiator_user_id, initiator_role, collector_user_id, description)
                    VALUES (:tid, :cid, :ref, 'REFUND', :amt, 'system', :uid, 'reseller', :coll, :desc)")
                   ->execute([
                       'tid' => $effectiveTenantId,
                       'cid' => $customerId,
                       'ref' => "RET-{$invNum}",
                       'amt' => $refundAmount,
                       'uid' => $collectedBy,
                       'coll' => $user['user_id'],
                       'desc' => "Refund for returned invoice #{$invNum} (Customer #{$customerId})",
                   ]);
            }

            // 3. Revert Customer Service Expiry Date & Enforce Expired / Pool / Disabled Policy
            $revertResult = self::revertCustomerAfterInvoiceRemoval($db, $customerId, $inv);

            // 4. Update Invoice status to 'cancelled' with return/cancel notes
            $noteMsg = $refundAmount > 0
                ? " [Returned & Refunded ৳{$refundAmount} on " . date('Y-m-d H:i') . "]"
                : " [Cancelled on " . date('Y-m-d H:i') . "]";
            $db->prepare("UPDATE invoices 
                SET status = 'cancelled', paid_amount = 0.00, balance_due = 0.00, notes = CONCAT(COALESCE(notes, ''), :note) 
                WHERE invoice_id = :id")
               ->execute([
                   'note' => $noteMsg,
                   'id' => $invId,
               ]);

            $db->commit();
        } catch (\Throwable $e) {
            $db->rollBack();
            error_log('Invoice return error: ' . $e->getMessage());
            Response::error('Failed to process invoice return. Please try again later.', 500);
        }

        // Sync MikroTik outside transaction so router latency never holds DB locks
        if (!empty($revertResult['isExpired'])) {
            try {
                require_once __DIR__ . '/../lib/MikrotikSyncService.php';
                MikrotikSyncService::disableCustomer($db, $customerId, $effectiveTenantId);
            } catch (\Throwable $mke) {
                error_log("MikroTik disable notice on invoice return: " . $mke->getMessage());
            }
        }

        $actorNewBal = WalletLedgerService::getBalance($collectedBy);
        $respMsg = $refundAmount > 0
            ? "Invoice return processed. ৳" . number_format($refundAmount, 2) . " has been refunded to wallet."
            : "Invoice cancelled and customer service reverted (no wallet deduction existed).";

        Response::json([
            'success' => true,
            'message' => $respMsg,
            'returnAmount' => $refundAmount,
            'balance' => $actorNewBal,
            'data' => [
                'invoiceId' => (string)$inv['invoice_id'],
                'status' => 'cancelled',
                'returnAmount' => $refundAmount,
                'balance' => $actorNewBal,
            ],
        ]);
    }

    /**
     * POST /billing/invoices/{id}/transfer
     * Transfers an invoice and its renewed service period from one customer to another customer.
     * Allowed only for ISP admin and Manager roles.
     */
    public static function transferInvoice(string $id): void {
        $user = AuthMiddleware::requireAuth();
        $isSaas = self::isSaasPlatformCaller($user);
        $tenantId = AuthMiddleware::getTenantId();

        if (!$isSaas) {
            $role = strtolower(trim($user['role'] ?? ''));
            $allowedRoles = ['admin', 'saas_admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin'];
            if (!in_array($role, $allowedRoles, true)) {
                Response::error('Access denied. Only ISP administrators and managers can transfer invoices.', 403);
                return;
            }
        }

        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $targetCustomerInput = trim((string)($input['targetCustomer'] ?? $input['targetCustomerId'] ?? $input['targetCustomerUsername'] ?? ''));

        if (empty($targetCustomerInput)) {
            Response::error('Target customer ID, username, or code is required.', 400);
            return;
        }

        $db = Database::getConnection();

        // 1. Fetch current invoice
        $stmt = $db->prepare("SELECT * FROM invoices WHERE invoice_id = :id AND (tenant_id = :tid OR :tid2 IS NULL) LIMIT 1");
        $stmt->execute(['id' => $id, 'tid' => $tenantId, 'tid2' => $tenantId]);
        $inv = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$inv) {
            Response::error('Invoice not found.', 404);
            return;
        }

        if (in_array(strtolower($inv['status'] ?? ''), ['cancelled', 'returned'], true)) {
            Response::error('Cancelled or returned invoices cannot be transferred.', 400);
            return;
        }

        $invId = (int)$inv['invoice_id'];
        $invNum = $inv['invoice_number'];
        $sourceCustomerId = (int)$inv['customer_id'];
        $effectiveTenantId = (int)($inv['tenant_id'] ?? $tenantId);

        // 2. Fetch source customer
        $stmtSource = $db->prepare("SELECT c.*, na.username
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE c.customer_id = :cid AND (c.tenant_id = :tid OR :tid2 IS NULL)
            LIMIT 1");
        $stmtSource->execute(['cid' => $sourceCustomerId, 'tid' => $effectiveTenantId, 'tid2' => $effectiveTenantId]);
        $sourceCust = $stmtSource->fetch(PDO::FETCH_ASSOC);

        // 3. Fetch target customer (by customer_id, customer_code, or PPPoE username)
        $stmtTarget = $db->prepare("SELECT c.*, na.username
            FROM customers c
            LEFT JOIN customer_network_accounts na ON na.customer_id = c.customer_id
            WHERE (c.tenant_id = :tid OR :tid2 IS NULL)
              AND (c.customer_id = :cid OR c.customer_code = :ccode OR na.username = :uname)
            LIMIT 1");
        $stmtTarget->execute([
            'tid' => $effectiveTenantId,
            'tid2' => $effectiveTenantId,
            'cid' => is_numeric($targetCustomerInput) ? (int)$targetCustomerInput : 0,
            'ccode' => $targetCustomerInput,
            'uname' => $targetCustomerInput,
        ]);
        $targetCust = $stmtTarget->fetch(PDO::FETCH_ASSOC);

        if (!$targetCust) {
            Response::error("Target customer '{$targetCustomerInput}' not found.", 404);
            return;
        }

        $targetCustomerId = (int)$targetCust['customer_id'];
        if ($targetCustomerId === $sourceCustomerId) {
            Response::error('Source customer and target customer cannot be the same.', 400);
            return;
        }

        $sourceRevertResult = ['isExpired' => false];
        $sourceOwnerId = (int)($sourceCust['owner_id'] ?? 0);
        $targetOwnerId = (int)($targetCust['owner_id'] ?? 0);
        $ownerChanged = ($sourceOwnerId !== $targetOwnerId);

        $db->beginTransaction();
        try {
            $isInvPaid = strtolower((string)($inv['status'] ?? '')) === 'paid' && (float)($inv['balance_due'] ?? 0) <= 0;
            $hadSplitLedger = false;
            if ($ownerChanged && $isInvPaid) {
                $hadSplitLedger = self::reverseSplitLedgerForInvoice(
                    $db,
                    $effectiveTenantId,
                    $invId,
                    "XFER-{$invNum}",
                    "Reversal prior to invoice #{$invNum} ownership transfer",
                    (int)$user['user_id']
                );
            }

            // A. Revert Source Customer Service Expiry & Enforce Expired / Pool / Disabled Policy
            $sourceRevertResult = self::revertCustomerAfterInvoiceRemoval($db, $sourceCustomerId, $inv);

            // B. Extend Target Customer Service Expiry
            $addDays = self::parseInvoiceDurationDays($inv);
            $stmtTargetCs = $db->prepare("SELECT * FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
            $stmtTargetCs->execute(['cid' => $targetCustomerId]);
            $targetCs = $stmtTargetCs->fetch(PDO::FETCH_ASSOC);

            $now = time();
            $targetPrevExp = $targetCs['expires_at'] ?? null;
            if ($targetCs) {
                $targetCurrentExp = strtotime($targetCs['expires_at']);
                $baseTime = ($targetCurrentExp && $targetCurrentExp > $now) ? $targetCurrentExp : $now;
                $newTargetExp = date('Y-m-d H:i:s', strtotime("+{$addDays} days", $baseTime));

                $db->prepare("UPDATE customer_services SET expires_at = :exp, status = 'active', updated_at = NOW() WHERE customer_service_id = :sid")
                   ->execute(['exp' => $newTargetExp, 'sid' => $targetCs['customer_service_id']]);
            } else {
                $newTargetExp = date('Y-m-d H:i:s', strtotime("+{$addDays} days", $now));
            }

            // Activate Target Customer (Due if transferred invoice is pending/unpaid, else Paid)
            $isInvPaid = strtolower((string)($inv['status'] ?? '')) === 'paid' && (float)($inv['balance_due'] ?? 0) <= 0;
            $targetBillingStatus = $isInvPaid ? 'Paid' : 'Due';
            $db->prepare("UPDATE customers SET status = 'active', billing_status = :bs, updated_at = NOW() WHERE customer_id = :cid")
               ->execute(['bs' => $targetBillingStatus, 'cid' => $targetCustomerId]);

            // C. Update Invoice Record
            $sourceIdentifier = $sourceCust ? ($sourceCust['customer_code'] ?: $sourceCust['username'] ?: (string)$sourceCustomerId) : (string)$sourceCustomerId;
            $targetIdentifier = $targetCust['customer_code'] ?: $targetCust['username'] ?: (string)$targetCustomerId;
            $transferNote = " [Transferred from Customer #{$sourceIdentifier} to #{$targetIdentifier} by {$user['username']} on " . date('Y-m-d H:i') . "]";

            $db->prepare("UPDATE invoices 
                SET customer_id = :targetCid, previous_expire_date = :prevExp, new_expire_date = :newExp, notes = CONCAT(COALESCE(notes, ''), :note), updated_at = NOW() 
                WHERE invoice_id = :id")
               ->execute([
                   'targetCid' => $targetCustomerId,
                   'prevExp' => $targetPrevExp,
                   'newExp' => $newTargetExp,
                   'note' => $transferNote,
                   'id' => $invId,
               ]);

            // D. Update Transactions Record if any
            $db->prepare("UPDATE transactions 
                SET customer_id = :targetCid, description = CONCAT(COALESCE(description, ''), :note) 
                WHERE tenant_id = :tid AND (transaction_ref = :ref OR (customer_id = :srcCid AND created_at BETWEEN DATE_SUB(:invTime, INTERVAL 5 MINUTE) AND DATE_ADD(:invTime, INTERVAL 5 MINUTE)))")
               ->execute([
                   'targetCid' => $targetCustomerId,
                   'note' => $transferNote,
                   'tid' => $effectiveTenantId,
                   'ref' => "INV-{$invNum}",
                   'srcCid' => $sourceCustomerId,
                   'invTime' => $inv['created_at'],
               ]);

            if ($hadSplitLedger && $isInvPaid) {
                require_once __DIR__ . '/../services/PaymentSplitService.php';
                $splitEngine = new PaymentSplitService($db);
                $splitAmt = (float)($inv['paid_amount'] > 0 ? $inv['paid_amount'] : $inv['total_amount']);
                if ($splitAmt > 0) {
                    $splitEngine->processCustomerPayment($invId, $splitAmt, (string)($inv['payment_method'] ?: 'transfer'), [
                        'trx_id' => 'XFER-RESPLIT-' . $invId . '-' . time(),
                        'tenant_id' => $effectiveTenantId,
                    ]);
                }
            }

            $db->commit();
        } catch (\Throwable $e) {
            $db->rollBack();
            error_log('Transfer invoice failed: ' . $e->getMessage());
            Response::error('Failed to transfer invoice. Please try again later.', 500);
            return;
        }

        // Sync both source and target customers with MikroTik outside DB transaction
        require_once __DIR__ . '/../lib/MikrotikSyncService.php';
        if (!empty($sourceRevertResult['isExpired'])) {
            try {
                MikrotikSyncService::disableCustomer($db, $sourceCustomerId, $effectiveTenantId);
            } catch (\Throwable $mke) {
                error_log("MikroTik disable notice on invoice transfer: " . $mke->getMessage());
            }
        }
        try {
            MikrotikSyncService::enableCustomer($db, $targetCustomerId);
        } catch (\Throwable $mke) {
            error_log("MikroTik enable notice on invoice transfer: " . $mke->getMessage());
        }

        $targetDisplay = $targetCust['full_name'] ?? $targetCust['name'] ?? $targetCust['username'] ?? $targetIdentifier;
        Response::json([
            'success' => true,
            'message' => "Invoice #{$invNum} transferred successfully to customer {$targetDisplay}.",
            'data' => [
                'invoiceId' => (string)$invId,
                'targetCustomerId' => (string)$targetCustomerId,
                'targetCustomerName' => $targetDisplay,
                'newTargetExpiry' => $newTargetExp,
            ],
        ]);
    }

    public static function reverseSplitLedgerForInvoice(
        PDO $db,
        int $tenantId,
        int $invoiceId,
        string $refLabel,
        string $reason,
        int $actorUserId
    ): bool {
        if ($invoiceId <= 0 || $tenantId <= 0) {
            return false;
        }
        $stmtChk = $db->prepare("SELECT COUNT(*) FROM wallet_ledger WHERE invoice_id = :inv AND tenant_id = :tid AND purpose = 'refund' AND txn_group_id LIKE 'REV-%'");
        $stmtChk->execute(['inv' => $invoiceId, 'tid' => $tenantId]);
        if ((int)$stmtChk->fetchColumn() > 0) {
            return false;
        }

        $stmtLed = $db->prepare("SELECT * FROM wallet_ledger
            WHERE invoice_id = :inv AND tenant_id = :tid AND purpose IN ('customer_payment', 'commission_margin') AND type = 'credit'
            ORDER BY wallet_id ASC FOR UPDATE");
        $stmtLed->execute(['inv' => $invoiceId, 'tid' => $tenantId]);
        $rows = $stmtLed->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $reversedAny = false;
        $revGroupId = 'REV-' . $refLabel . '-' . substr(bin2hex(random_bytes(3)), 0, 6);
        foreach ($rows as $row) {
            $wid = (int)$row['wallet_id'];
            $uid = (int)$row['user_id'];
            $amt = round((float)$row['amount'], 2);
            if ($amt <= 0) continue;

            $wStmt = $db->prepare("SELECT wallet_id, balance FROM wallets WHERE wallet_id = :wid FOR UPDATE");
            $wStmt->execute(['wid' => $wid]);
            $w = $wStmt->fetch(PDO::FETCH_ASSOC);
            if (!$w) continue;

            $balBefore = round((float)$w['balance'], 2);
            $balAfter = round($balBefore - $amt, 2);

            $db->prepare("UPDATE wallets SET balance = :bal, updated_at = NOW() WHERE wallet_id = :wid")
               ->execute(['bal' => $balAfter, 'wid' => $wid]);

            $db->prepare("INSERT INTO wallet_ledger
                (tenant_id, wallet_id, user_id, txn_group_id, type, amount, opening_balance, closing_balance, purpose, invoice_id, description, created_at)
                VALUES (:tid, :wid, :uid, :tgid, 'debit', :amt, :bb, :ba, 'refund', :inv, :desc, NOW())")
               ->execute([
                   'tid' => $tenantId,
                   'wid' => $wid,
                   'uid' => $uid,
                   'tgid' => $revGroupId,
                   'amt' => $amt,
                   'bb' => $balBefore,
                   'ba' => $balAfter,
                   'inv' => $invoiceId,
                   'desc' => $reason,
               ]);

            $db->prepare("INSERT INTO wallet_transactions
                (tenant_id, wallet_id, user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description, created_by)
                VALUES (:tid, :wid, :uid, 'debit', :amt, :bb, :ba, 'SPLIT_REVERSAL', :ref, :desc, :cb)")
               ->execute([
                   'tid' => $tenantId,
                   'wid' => $wid,
                   'uid' => $uid,
                   'amt' => $amt,
                   'bb' => $balBefore,
                   'ba' => $balAfter,
                   'ref' => $refLabel,
                   'desc' => $reason,
                   'cb' => $actorUserId,
               ]);

            $db->prepare("INSERT INTO reseller_ledger
                (tenant_id, user_id, debit, credit, reference_type, reference_id, notes, created_by)
                VALUES (:tid, :uid, :amt, 0.00, 'SPLIT_REVERSAL', :ref, :notes, :cb)")
               ->execute([
                   'tid' => $tenantId,
                   'uid' => $uid,
                   'amt' => $amt,
                   'ref' => $refLabel,
                   'notes' => $reason,
                   'cb' => $actorUserId,
               ]);

            $reversedAny = true;
        }

        try {
            $db->prepare("UPDATE global_gateway_ledger SET settlement_status = 'refunded', updated_at = NOW()
                WHERE invoice_id = :inv AND tenant_id = :tid AND settlement_status = 'pending'")
               ->execute(['inv' => $invoiceId, 'tid' => $tenantId]);
        } catch (\Throwable $ignore) {}

        return $reversedAny;
    }

    public static function parseInvoiceDurationDays(array $inv): int {
        $notes = (string)($inv['notes'] ?? '');
        if (preg_match('/(\d+)\s*Day/i', $notes, $dm)) {
            return max(1, (int)$dm[1]);
        }
        if (preg_match('/(\d+)\s*Month/i', $notes, $mm)) {
            return max(1, (int)$mm[1]) * 30;
        }
        return 30;
    }

    public static function revertCustomerAfterInvoiceRemoval(PDO $db, int $customerId, array $inv): array {
        $invId = (int)($inv['invoice_id'] ?? 0);
        $revertDays = self::parseInvoiceDurationDays($inv);
        $invStatus = strtolower((string)($inv['status'] ?? ''));
        $invRenewMode = strtoupper((string)($inv['renew_mode'] ?? ''));
        $didExtendExpiry = ($invStatus === 'paid')
            || in_array($invRenewMode, ['CREDIT_DUE', 'RESELLER_CREDIT_DUE'], true)
            || !empty($inv['new_expire_date'])
            || !empty($inv['previous_expire_date']);

        $stmtCs = $db->prepare("SELECT * FROM customer_services WHERE customer_id = :cid ORDER BY customer_service_id DESC LIMIT 1");
        $stmtCs->execute(['cid' => $customerId]);
        $cs = $stmtCs->fetch(PDO::FETCH_ASSOC);

        $isUpgradeInvoice = ($invRenewMode === 'UPGRADE')
            || (!empty($inv['previous_expire_date']) && !empty($inv['new_expire_date']) && $inv['previous_expire_date'] === $inv['new_expire_date'])
            || stripos((string)($inv['notes'] ?? ''), 'Package Upgrade:') !== false;

        // If this unpaid/pending invoice never extended expiry, OR it is a mid-cycle upgrade invoice that preserved expiry, do not remove days
        if (!$didExtendExpiry || $isUpgradeInvoice) {
            $stmtDue = $db->prepare("SELECT COUNT(*) FROM invoices WHERE customer_id = :cid AND invoice_id != :id AND status IN ('pending', 'partially_paid', 'overdue') AND balance_due > 0");
            $stmtDue->execute(['cid' => $customerId, 'id' => $invId]);
            $hasDue = ((int)$stmtDue->fetchColumn() > 0);
            $curExp = $cs['expires_at'] ?? null;
            $isCurExpired = empty($curExp) || strtotime((string)$curExp) <= time();
            if ($isCurExpired) {
                $db->prepare("UPDATE customers SET billing_status = 'Expired', updated_at = NOW() WHERE customer_id = :cid AND status NOT IN ('cancelled', 'terminated')")
                   ->execute(['cid' => $customerId]);
            } else {
                $db->prepare("UPDATE customers SET billing_status = :bs, updated_at = NOW() WHERE customer_id = :cid AND status NOT IN ('cancelled', 'terminated', 'suspended')")
                   ->execute(['bs' => ($hasDue ? 'Due' : 'Paid'), 'cid' => $customerId]);
            }
            return [
                'isExpired' => $isCurExpired,
                'newExpiry' => $curExp,
            ];
        }

        // Check if customer still has any other valid paid or active credit-due invoice
        $stmtOtherActiveInv = $db->prepare("SELECT COUNT(*) FROM invoices
            WHERE customer_id = :cid
              AND invoice_id != :id
              AND (status = 'paid' OR (status = 'pending' AND renew_mode IN ('CREDIT_DUE', 'RESELLER_CREDIT_DUE')))");
        $stmtOtherActiveInv->execute(['cid' => $customerId, 'id' => $invId]);
        $hasOtherActiveInv = ((int)$stmtOtherActiveInv->fetchColumn() > 0);

        // Check if a NEWER paid/credit-due invoice exists after this one (e.g. SaaS Platform removing an older invoice)
        $stmtNewerActiveInv = $db->prepare("SELECT COUNT(*) FROM invoices
            WHERE customer_id = :cid
              AND invoice_id > :id
              AND (status = 'paid' OR (status = 'pending' AND renew_mode IN ('CREDIT_DUE', 'RESELLER_CREDIT_DUE')))");
        $stmtNewerActiveInv->execute(['cid' => $customerId, 'id' => $invId]);
        $hasNewerActiveInv = ((int)$stmtNewerActiveInv->fetchColumn() > 0);

        $now = time();
        $expiredTimestampStr = date('Y-m-d H:i:s', $now - 1);

        if ($cs) {
            if (!$hasNewerActiveInv && !empty($inv['previous_expire_date'])) {
                $newExp = $inv['previous_expire_date'];
            } elseif (!empty($cs['expires_at'])) {
                $newExp = date('Y-m-d H:i:s', strtotime("-{$revertDays} days", strtotime($cs['expires_at'])));
            } else {
                $newExp = $expiredTimestampStr;
            }

            $isPastExpiry = (strtotime($newExp) <= $now) || !$hasOtherActiveInv;
            if ($isPastExpiry && strtotime($newExp) > $now) {
                $newExp = $expiredTimestampStr;
            }

            $newCsStatus = $isPastExpiry ? 'inactive' : ($cs['status'] === 'active' ? 'active' : 'inactive');
            $db->prepare("UPDATE customer_services SET expires_at = :exp, status = :st, updated_at = NOW() WHERE customer_service_id = :sid")
               ->execute([
                   'exp' => $newExp,
                   'st' => $newCsStatus,
                   'sid' => $cs['customer_service_id'],
               ]);
        } else {
            $newExp = $expiredTimestampStr;
            $isPastExpiry = true;
        }

        if ($isPastExpiry) {
            $db->prepare("UPDATE customers SET billing_status = 'Expired', updated_at = NOW() WHERE customer_id = :cid AND status NOT IN ('cancelled', 'terminated')")
               ->execute(['cid' => $customerId]);
        } else {
            $stmtDue = $db->prepare("SELECT COUNT(*) FROM invoices WHERE customer_id = :cid AND invoice_id != :id AND status = 'pending' AND balance_due > 0");
            $stmtDue->execute(['cid' => $customerId, 'id' => $invId]);
            $hasDue = ((int)$stmtDue->fetchColumn() > 0);
            $db->prepare("UPDATE customers SET billing_status = :bs, updated_at = NOW() WHERE customer_id = :cid AND status NOT IN ('cancelled', 'terminated', 'suspended')")
               ->execute(['bs' => ($hasDue ? 'Due' : 'Paid'), 'cid' => $customerId]);
        }

        return [
            'isExpired' => $isPastExpiry,
            'newExpiry' => $newExp,
        ];
    }
}
