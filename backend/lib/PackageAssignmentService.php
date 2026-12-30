<?php
/**
 * Mugdho ISP SaaS - Package Assignment & Cascading Price Floor Validation Service
 * Strictly enforces: Child Cost Price >= Parent Cost Price (Never trust frontend input).
 * Inside atomic database transactions.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/HierarchySecurityService.php';
require_once __DIR__ . '/RedisClient.php';

class PackageAssignmentService {
    /**
     * Retrieve Parent's Cost Floor for a specific package
     */
    public static function getParentCostFloor(int $parentUserId, int $packageId, ?int $tenantId = null): array {
        $db = Database::getConnection();
        $parent = HierarchySecurityService::getUser($parentUserId);
        if (!$parent) {
            throw new InvalidArgumentException("Parent user #{$parentUserId} not found");
        }

        // Fetch package retail price (tenant-scoped)
        $effectiveTenantId = $tenantId ?? (!empty($parent['tenant_id']) ? (int)$parent['tenant_id'] : null);
        $sqlPkg = "SELECT access_profile_id, profile_name, price as retail_price FROM access_profiles WHERE access_profile_id = :pid";
        $paramsPkg = ['pid' => $packageId];
        if ($effectiveTenantId !== null) {
            $sqlPkg .= " AND tenant_id = :tid";
            $paramsPkg['tid'] = $effectiveTenantId;
        }
        $sqlPkg .= " LIMIT 1";
        $pkgStmt = $db->prepare($sqlPkg);
        $pkgStmt->execute($paramsPkg);
        $pkg = $pkgStmt->fetch(PDO::FETCH_ASSOC);
        $pkgStmt->closeCursor();

        if (!$pkg) {
            throw new InvalidArgumentException("Internet package #{$packageId} not found");
        }

        $retailPrice = (float)$pkg['retail_price'];
        $level = HierarchySecurityService::getHierarchyLevel($parent['role']);

        // Level 0: ISP Admin (Company) is the source of all packages.
        // Base cost floor = 0.00, maximum commission allowed = 100%
        if ($level === 0 || $parent['role'] === 'saas_admin') {
            return [
                'package_id' => $packageId,
                'package_name' => $pkg['profile_name'],
                'retail_price' => $retailPrice,
                'parent_cost_floor' => 0.00,
                'parent_commission_rate' => 100.00,
                'max_allowed_commission' => 100.00,
                'is_isp_root' => true,
            ];
        }

        // Tier Level 1, 2, 3: Must read parent's assigned buy cost
        $tpStmt = $db->prepare("SELECT cost_price, commission_rate, is_allowed 
            FROM tier_packages 
            WHERE user_id = :uid AND package_id = :pid LIMIT 1");
        $tpStmt->execute(['uid' => $parentUserId, 'pid' => $packageId]);
        $tp = $tpStmt->fetch(PDO::FETCH_ASSOC);
        $tpStmt->closeCursor();

        // Fallback to legacy reseller_plan_permission if not yet in tier_packages
        if (!$tp) {
            $rppStmt = $db->prepare("SELECT sell_price as cost_price, pop_profit_percent as commission_rate, is_allowed 
                FROM reseller_plan_permission 
                WHERE user_id = :uid AND access_profile_id = :pid LIMIT 1");
            $rppStmt->execute(['uid' => $parentUserId, 'pid' => $packageId]);
            $tp = $rppStmt->fetch(PDO::FETCH_ASSOC);
            $rppStmt->closeCursor();
        }

        if (!$tp || empty($tp['is_allowed'])) {
            throw new DomainException(
                "Parent {$parent['username']} (Level {$level}) is not authorized to sell package '{$pkg['profile_name']}'. Only assigned packages can be delegated."
            );
        } else {
            $parentCost = (float)$tp['cost_price'];
            $parentCommission = (float)$tp['commission_rate'];
        }

        // Maximum commission child can receive without violating parent cost floor
        $maxAllowedCommission = $retailPrice > 0 
            ? round((($retailPrice - $parentCost) / $retailPrice) * 100.0, 2)
            : 0.00;

        return [
            'package_id' => $packageId,
            'package_name' => $pkg['profile_name'],
            'retail_price' => $retailPrice,
            'parent_cost_floor' => $parentCost,
            'parent_commission_rate' => $parentCommission,
            'max_allowed_commission' => $maxAllowedCommission,
            'is_isp_root' => false,
        ];
    }

    /**
     * Set package pricing and commission for child tier with strict cascading floor validation
     */
    public static function assignPackageToChild(
        int $parentUserId,
        int $childUserId,
        int $packageId,
        float $commissionRate,
        ?float $overrideCostPrice = null,
        bool $isAllowed = true,
        ?int $tenantId = null
    ): array {
        $db = Database::getConnection();

        // 1. Authorization: Verify strict downward relationship (no self or peer-admin override)
        if ($parentUserId === $childUserId) {
            throw new DomainException("Access Denied: Cannot assign package floor to your own account.");
        }
        if (!HierarchySecurityService::canAccessUser($parentUserId, $childUserId)) {
            throw new DomainException("Access Denied: Child user #{$childUserId} is not in your downline hierarchy.");
        }

        $parentUser = HierarchySecurityService::getUser($parentUserId);
        $childUser = HierarchySecurityService::getUser($childUserId);

        if (!$parentUser || !$childUser) {
            throw new InvalidArgumentException("Invalid parent or child user identifier.");
        }
        if (HierarchySecurityService::getHierarchyLevel($childUser['role'] ?? '') === 0) {
            throw new DomainException("Access Denied: Cannot override package pricing for Level-0 administrator accounts.");
        }

        $effectiveTenantId = $tenantId ?: (int)($childUser['tenant_id'] ?: 1);

        // 2. Fetch parent cost floor & retail price
        $floorInfo = self::getParentCostFloor($parentUserId, $packageId, $effectiveTenantId);
        $retailPrice = (float)$floorInfo['retail_price'];
        $parentCostFloor = (float)$floorInfo['parent_cost_floor'];
        $maxAllowedCommission = (float)$floorInfo['max_allowed_commission'];

        // 3. Calculate child cost price
        if ($overrideCostPrice !== null && $overrideCostPrice > 0) {
            $childCost = round($overrideCostPrice, 2);
            $commissionRate = $retailPrice > 0 ? round((($retailPrice - $childCost) / $retailPrice) * 100.0, 2) : 0.00;
        } else {
            $commissionRate = round($commissionRate, 2);
            $childCost = round($retailPrice - ($retailPrice * ($commissionRate / 100.0)), 2);
        }

        // 4. Strict Financial Floor Validations
        if ($childCost < $parentCostFloor) {
            throw new DomainException(
                "Price Floor Violation: Child cost price (৳{$childCost}) cannot be lower than parent cost floor (৳{$parentCostFloor}). " .
                "Maximum commission allowed for this package is {$maxAllowedCommission}%."
            );
        }

        if ($commissionRate > $maxAllowedCommission) {
            throw new DomainException(
                "Commission Cap Violation: Commission rate of {$commissionRate}% exceeds maximum allowable cap of {$maxAllowedCommission}%."
            );
        }

        if ($childCost > $retailPrice) {
            throw new DomainException("Child cost price (৳{$childCost}) cannot exceed retail price (৳{$retailPrice}).");
        }

        if ($commissionRate < 0.00) {
            throw new DomainException("Commission rate cannot be negative.");
        }

        // 5. Database Transaction to atomic persist
        $db->beginTransaction();
        try {
            // Persist to tier_packages
            $tpStmt = $db->prepare("INSERT INTO tier_packages 
                (tenant_id, package_id, user_id, assigned_by, cost_price, commission_rate, retail_price, is_allowed)
                VALUES (:tid, :pid, :uid, :assigned_by, :cost, :comm, :retail, :allowed)
                ON DUPLICATE KEY UPDATE 
                    cost_price = VALUES(cost_price),
                    commission_rate = VALUES(commission_rate),
                    retail_price = VALUES(retail_price),
                    is_allowed = VALUES(is_allowed),
                    assigned_by = VALUES(assigned_by),
                    updated_at = NOW()");
            $tpStmt->execute([
                'tid' => $effectiveTenantId,
                'pid' => $packageId,
                'uid' => $childUserId,
                'assigned_by' => $parentUserId,
                'cost' => $childCost,
                'comm' => $commissionRate,
                'retail' => $retailPrice,
                'allowed' => $isAllowed ? 1 : 0,
            ]);
            $tpStmt->closeCursor();

            // Synchronize with legacy reseller_plan_permission
            $profit = round($retailPrice - $childCost, 2);
            $rppStmt = $db->prepare("INSERT INTO reseller_plan_permission 
                (tenant_id, user_id, access_profile_id, sell_price, pop_profit, pop_profit_percent, is_allowed)
                VALUES (:tid, :uid, :pid, :sell, :profit, :profit_pct, :allowed)
                ON DUPLICATE KEY UPDATE 
                    sell_price = VALUES(sell_price),
                    pop_profit = VALUES(pop_profit),
                    pop_profit_percent = VALUES(pop_profit_percent),
                    is_allowed = VALUES(is_allowed)");
            $rppStmt->execute([
                'tid' => $effectiveTenantId,
                'uid' => $childUserId,
                'pid' => $packageId,
                'sell' => $childCost,
                'profit' => $profit,
                'profit_pct' => $commissionRate,
                'allowed' => $isAllowed ? 1 : 0,
            ]);
            $rppStmt->closeCursor();

            self::cascadeDownlineFloorAndRevocation(
                $db,
                $childUser,
                $packageId,
                $effectiveTenantId,
                $childCost,
                $isAllowed,
                $retailPrice
            );

            $db->commit();

            if (class_exists('RedisClient')) {
                RedisClient::invalidateTenantScope($effectiveTenantId, ['packages', 'resellers']);
            }

            return [
                'success' => true,
                'package_id' => $packageId,
                'package_name' => $floorInfo['package_name'],
                'retail_price' => $retailPrice,
                'parent_cost_floor' => $parentCostFloor,
                'child_cost_price' => $childCost,
                'commission_rate' => $commissionRate,
                'margin_profit' => $profit,
                'is_allowed' => $isAllowed,
            ];
        } catch (Throwable $e) {
            $db->rollBack();
            throw $e;
        }
    }

    /**
     * Seed default 0%-commission (100% Retail MRP) packages for a newly created downline
     * when created under a Reseller / Sub-Reseller / Dealer (parentLevel > 0).
     * Never overwrites existing explicit package permissions.
     */
    public static function seedDefaultPackagesForDownline(PDO $db, int $parentUserId, int $childUserId, int $tenantId): int {
        $parent = HierarchySecurityService::getUser($parentUserId);
        if (!$parent) {
            return 0;
        }
        $parentLevel = HierarchySecurityService::getHierarchyLevel($parent['role'] ?? '');
        if ($parentLevel <= 0 || ($parent['role'] ?? '') === 'saas_admin') {
            return 0;
        }

        $effectiveTenantId = $tenantId > 0 ? $tenantId : (int)($parent['tenant_id'] ?: 1);

        $pkgStmt = $db->prepare("SELECT ap.access_profile_id, ap.price
            FROM access_profiles ap
            WHERE ap.tenant_id = :tid
              AND (
                ap.access_profile_id IN (SELECT package_id FROM tier_packages WHERE user_id = :p_tp AND is_allowed = 1)
                OR ap.access_profile_id IN (SELECT access_profile_id FROM reseller_plan_permission WHERE user_id = :p_rpp AND is_allowed = 1)
              )");
        $pkgStmt->execute([
            'tid' => $effectiveTenantId,
            'p_tp' => $parentUserId,
            'p_rpp' => $parentUserId,
        ]);
        $pkgs = $pkgStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $pkgStmt->closeCursor();

        if (empty($pkgs)) {
            return 0;
        }

        $insTp = $db->prepare("INSERT IGNORE INTO tier_packages
            (tenant_id, package_id, user_id, assigned_by, cost_price, commission_rate, retail_price, is_allowed)
            VALUES (:tid, :pid, :uid, :assigned_by, :cost, 0.00, :retail, 1)");
        $insRpp = $db->prepare("INSERT IGNORE INTO reseller_plan_permission
            (tenant_id, user_id, access_profile_id, sell_price, pop_profit, pop_profit_percent, is_allowed)
            VALUES (:tid, :uid, :pid, :sell, 0.00, 0.00, 1)");

        $seeded = 0;
        foreach ($pkgs as $pkg) {
            $pid = (int)$pkg['access_profile_id'];
            $retail = round((float)$pkg['price'], 2);
            $insTp->execute([
                'tid' => $effectiveTenantId,
                'pid' => $pid,
                'uid' => $childUserId,
                'assigned_by' => $parentUserId,
                'cost' => $retail,
                'retail' => $retail,
            ]);
            $insRpp->execute([
                'tid' => $effectiveTenantId,
                'uid' => $childUserId,
                'pid' => $pid,
                'sell' => $retail,
            ]);
            $seeded++;
        }

        return $seeded;
    }

    /**
     * Retrieve full pricing matrix for child with parent cost floors
     */
    public static function getPricingMatrix(int $parentUserId, int $childUserId, ?int $tenantId = null): array {
        $db = Database::getConnection();
        $parent = HierarchySecurityService::getUser($parentUserId);
        $child = HierarchySecurityService::getUser($childUserId);

        if (!$parent || !$child) {
            return [];
        }

        $effectiveTenantId = $tenantId ?: (int)($child['tenant_id'] ?: 1);

        // Fetch all active packages
        $pkgStmt = $db->prepare("SELECT access_profile_id as id, profile_name, price, download_speed_kbps, upload_speed_kbps 
            FROM access_profiles WHERE tenant_id = :tid AND status = 'enabled' ORDER BY price ASC");
        $pkgStmt->execute(['tid' => $effectiveTenantId]);
        $packages = $pkgStmt->fetchAll(PDO::FETCH_ASSOC);
        $pkgStmt->closeCursor();

        if (empty($packages)) {
            return [];
        }

        // Batch-fetch child tier_packages
        $childTpMap = [];
        $childTpStmt = $db->prepare("SELECT package_id, cost_price, commission_rate, is_allowed FROM tier_packages WHERE user_id = :uid");
        $childTpStmt->execute(['uid' => $childUserId]);
        while ($r = $childTpStmt->fetch(PDO::FETCH_ASSOC)) {
            $childTpMap[(int)$r['package_id']] = $r;
        }
        $childTpStmt->closeCursor();

        // Batch-fetch parent cost floor maps when parent is non-Level-0
        $parentLevel = HierarchySecurityService::getHierarchyLevel($parent['role']);
        $isParentRoot = ($parentLevel === 0 || $parent['role'] === 'saas_admin');
        $parentTpMap = [];
        $parentRppMap = [];
        if (!$isParentRoot) {
            $pTpStmt = $db->prepare("SELECT package_id, cost_price, commission_rate, is_allowed FROM tier_packages WHERE user_id = :uid");
            $pTpStmt->execute(['uid' => $parentUserId]);
            while ($r = $pTpStmt->fetch(PDO::FETCH_ASSOC)) {
                $parentTpMap[(int)$r['package_id']] = $r;
            }
            $pTpStmt->closeCursor();

            $pRppStmt = $db->prepare("SELECT access_profile_id as package_id, sell_price as cost_price, pop_profit_percent as commission_rate, is_allowed FROM reseller_plan_permission WHERE user_id = :uid");
            $pRppStmt->execute(['uid' => $parentUserId]);
            while ($r = $pRppStmt->fetch(PDO::FETCH_ASSOC)) {
                $parentRppMap[(int)$r['package_id']] = $r;
            }
            $pRppStmt->closeCursor();
        }

        $matrix = [];
        foreach ($packages as $pkg) {
            $pid = (int)$pkg['id'];
            $retailPrice = (float)$pkg['price'];

            if ($isParentRoot) {
                $parentCost = 0.00;
                $maxComm = 100.00;
            } else {
                $pTp = $parentTpMap[$pid] ?? ($parentRppMap[$pid] ?? null);
                if (!$pTp || empty($pTp['is_allowed'])) {
                    continue;
                }
                $parentCost = (float)$pTp['cost_price'];
                $maxComm = $retailPrice > 0
                    ? round((($retailPrice - $parentCost) / $retailPrice) * 100.0, 2)
                    : 0.00;
            }

            $childTp = $childTpMap[$pid] ?? null;
            $currentCost = $childTp ? (float)$childTp['cost_price'] : $retailPrice;
            $currentComm = $childTp ? (float)$childTp['commission_rate'] : 0.00;
            $isAllowed = $childTp ? (bool)$childTp['is_allowed'] : false;

            $matrix[] = [
                'package_id' => $pid,
                'package_name' => $pkg['profile_name'],
                'retail_price' => $retailPrice,
                'download_speed_kbps' => (int)$pkg['download_speed_kbps'],
                'upload_speed_kbps' => (int)$pkg['upload_speed_kbps'],
                'parent_cost_floor' => $parentCost,
                'max_allowed_commission' => $maxComm,
                'child_cost_price' => $currentCost,
                'commission_rate' => $currentComm,
                'is_allowed' => $isAllowed,
            ];
        }

        return $matrix;
    }

    /**
     * Recalculate cost_price and profit across all downline tiers when Admin updates package retail price.
     * Preserves each tier's commission_rate (%) while enforcing cascading parent cost floor top-down.
     */
    public static function recalculateDownlinePricing(PDO $db, int $packageId, int $tenantId, float $newRetailPrice): void {
        if ($packageId <= 0 || $tenantId <= 0) {
            return;
        }
        $newRetailPrice = max(0.00, round($newRetailPrice, 2));

        $tpStmt = $db->prepare("SELECT tp.id, tp.user_id, tp.commission_rate, tp.cost_price, u.parent_id, u.role_level
            FROM tier_packages tp
            LEFT JOIN users u ON u.user_id = tp.user_id
            WHERE tp.tenant_id = :tid AND tp.package_id = :pid
            ORDER BY COALESCE(u.role_level, 99) ASC, tp.id ASC");
        $tpStmt->execute(['tid' => $tenantId, 'pid' => $packageId]);
        $tpRows = $tpStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $tpStmt->closeCursor();

        $updTp = $db->prepare("UPDATE tier_packages
            SET cost_price = :cost, commission_rate = :comm, retail_price = :retail, updated_at = NOW()
            WHERE id = :id");
        $updRpp = $db->prepare("UPDATE reseller_plan_permission
            SET sell_price = :sell, pop_profit = :profit, pop_profit_percent = :comm
            WHERE tenant_id = :tid AND user_id = :uid AND access_profile_id = :pid");

        $updatedCostByUser = [];
        $handledUserIds = [];

        foreach ($tpRows as $row) {
            $uid = (int)$row['user_id'];
            $parentId = !empty($row['parent_id']) ? (int)$row['parent_id'] : 0;
            $comm = max(0.00, min(100.00, round((float)$row['commission_rate'], 2)));
            $newCost = round($newRetailPrice - ($newRetailPrice * ($comm / 100.0)), 2);

            if ($parentId > 0 && isset($updatedCostByUser[$parentId]) && $newCost < $updatedCostByUser[$parentId]) {
                $newCost = $updatedCostByUser[$parentId];
                $comm = $newRetailPrice > 0
                    ? max(0.00, min(100.00, round((($newRetailPrice - $newCost) / $newRetailPrice) * 100.0, 2)))
                    : 0.00;
            }

            $newCost = max(0.00, min($newRetailPrice, $newCost));
            $profit = round($newRetailPrice - $newCost, 2);

            $updTp->execute([
                'cost' => $newCost,
                'comm' => $comm,
                'retail' => $newRetailPrice,
                'id' => (int)$row['id'],
            ]);
            $updRpp->execute([
                'sell' => $newCost,
                'profit' => $profit,
                'comm' => $comm,
                'tid' => $tenantId,
                'uid' => $uid,
                'pid' => $packageId,
            ]);

            $updatedCostByUser[$uid] = $newCost;
            $handledUserIds[$uid] = true;
        }

        // Also recalculate any legacy reseller_plan_permission rows without a tier_packages entry
        $rppStmt = $db->prepare("SELECT rpp.user_id, rpp.pop_profit_percent, u.parent_id, u.role_level
            FROM reseller_plan_permission rpp
            LEFT JOIN users u ON u.user_id = rpp.user_id
            WHERE rpp.tenant_id = :tid AND rpp.access_profile_id = :pid
            ORDER BY COALESCE(u.role_level, 99) ASC");
        $rppStmt->execute(['tid' => $tenantId, 'pid' => $packageId]);
        $rppRows = $rppStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $rppStmt->closeCursor();

        foreach ($rppRows as $rRow) {
            $uid = (int)$rRow['user_id'];
            if (isset($handledUserIds[$uid])) {
                continue;
            }
            $parentId = !empty($rRow['parent_id']) ? (int)$rRow['parent_id'] : 0;
            $comm = max(0.00, min(100.00, round((float)$rRow['pop_profit_percent'], 2)));
            $newCost = round($newRetailPrice - ($newRetailPrice * ($comm / 100.0)), 2);

            if ($parentId > 0 && isset($updatedCostByUser[$parentId]) && $newCost < $updatedCostByUser[$parentId]) {
                $newCost = $updatedCostByUser[$parentId];
                $comm = $newRetailPrice > 0
                    ? max(0.00, min(100.00, round((($newRetailPrice - $newCost) / $newRetailPrice) * 100.0, 2)))
                    : 0.00;
            }

            $newCost = max(0.00, min($newRetailPrice, $newCost));
            $profit = round($newRetailPrice - $newCost, 2);

            $updRpp->execute([
                'sell' => $newCost,
                'profit' => $profit,
                'comm' => $comm,
                'tid' => $tenantId,
                'uid' => $uid,
                'pid' => $packageId,
            ]);
            $updatedCostByUser[$uid] = $newCost;
        }
    }

    /**
     * Cascade package revocation (is_allowed = 0) and tightened cost floor down to all strict descendants.
     */
    private static function cascadeDownlineFloorAndRevocation(
        PDO $db,
        array $childUser,
        int $packageId,
        int $tenantId,
        float $childCostFloor,
        bool $isAllowed,
        float $retailPrice
    ): void {
        $childUserId = (int)($childUser['user_id'] ?? 0);
        $rawPath = trim((string)($childUser['hierarchy_path'] ?? ''), '/');
        if ($childUserId <= 0 || $rawPath === '') {
            return;
        }

        $pathPrefix = '/' . $rawPath . '/%';
        $descStmt = $db->prepare("SELECT user_id FROM users
            WHERE tenant_id = :tid AND user_id != :uid AND hierarchy_path LIKE :prefix
            ORDER BY role_level ASC");
        $descStmt->execute([
            'tid' => $tenantId,
            'uid' => $childUserId,
            'prefix' => $pathPrefix,
        ]);
        $descIds = array_map('intval', $descStmt->fetchAll(PDO::FETCH_COLUMN) ?: []);
        $descStmt->closeCursor();

        if (empty($descIds)) {
            return;
        }

        $ph = implode(',', array_fill(0, count($descIds), '?'));

        if (!$isAllowed) {
            $revTp = $db->prepare("UPDATE tier_packages SET is_allowed = 0, updated_at = NOW()
                WHERE tenant_id = ? AND package_id = ? AND user_id IN ({$ph})");
            $revTp->execute(array_merge([$tenantId, $packageId], $descIds));

            $revRpp = $db->prepare("UPDATE reseller_plan_permission SET is_allowed = 0
                WHERE tenant_id = ? AND access_profile_id = ? AND user_id IN ({$ph})");
            $revRpp->execute(array_merge([$tenantId, $packageId], $descIds));
            return;
        }

        // If parent cost floor increased above a descendant's cost_price, lift descendant cost to parent floor
        $newComm = $retailPrice > 0
            ? max(0.00, min(100.00, round((($retailPrice - $childCostFloor) / $retailPrice) * 100.0, 2)))
            : 0.00;
        $newProfit = round(max(0.00, $retailPrice - $childCostFloor), 2);

        $liftTp = $db->prepare("UPDATE tier_packages
            SET cost_price = ?, commission_rate = ?, retail_price = ?, updated_at = NOW()
            WHERE tenant_id = ? AND package_id = ? AND user_id IN ({$ph}) AND cost_price < ?");
        $liftTp->execute(array_merge([$childCostFloor, $newComm, $retailPrice, $tenantId, $packageId], $descIds, [$childCostFloor]));

        $liftRpp = $db->prepare("UPDATE reseller_plan_permission
            SET sell_price = ?, pop_profit = ?, pop_profit_percent = ?
            WHERE tenant_id = ? AND access_profile_id = ? AND user_id IN ({$ph}) AND sell_price < ?");
        $liftRpp->execute(array_merge([$childCostFloor, $newProfit, $newComm, $tenantId, $packageId], $descIds, [$childCostFloor]));
    }

    /**
     * Remove all tier package assignments when Admin deletes a package.
     */
    public static function deletePackageAssignments(PDO $db, int $packageId, int $tenantId): void {
        if ($packageId <= 0 || $tenantId <= 0) {
            return;
        }
        $db->prepare("DELETE FROM tier_packages WHERE package_id = :pid AND tenant_id = :tid")
            ->execute(['pid' => $packageId, 'tid' => $tenantId]);
        $db->prepare("DELETE FROM reseller_plan_permission WHERE access_profile_id = :pid AND tenant_id = :tid")
            ->execute(['pid' => $packageId, 'tid' => $tenantId]);
    }
}

