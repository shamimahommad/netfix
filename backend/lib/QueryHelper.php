<?php
/**
 * Mugdho ISP SaaS - Shared High-Performance Query & Batch Enrichment Helpers
 */

class QueryHelper {
    /**
     * SQL predicate matching customers exempt from billing expiry ("Free" category).
     * Always evaluates to strict TRUE/FALSE (never SQL NULL) so `NOT ...` works safely.
     */
    public static function freeCategorySql(string $alias = 'c'): string {
        return "(COALESCE({$alias}.customer_category, 'prepaid') = 'free' OR COALESCE(LOWER(JSON_UNQUOTE(JSON_EXTRACT({$alias}.metadata, '$.clientCategory'))), '') = 'free' OR COALESCE(LOWER(JSON_UNQUOTE(JSON_EXTRACT({$alias}.metadata, '$.is_free'))), '') = 'true')";
    }

    /**
     * Check whether a fetched customer row belongs to the Free (Lifetime) category.
     */
    public static function isFreeCustomerRow(array $row): bool {
        $cat = strtolower(trim((string)($row['customer_category'] ?? '')));
        if ($cat === 'free') {
            return true;
        }
        $meta = json_decode((string)($row['metadata'] ?? '{}'), true);
        if (!is_array($meta)) {
            return false;
        }
        $metaCat = strtolower(trim((string)($meta['clientCategory'] ?? $meta['customer_category'] ?? $meta['customer_type'] ?? '')));
        if ($metaCat === 'free') {
            return true;
        }
        return !empty($meta['is_free']) && filter_var($meta['is_free'], FILTER_VALIDATE_BOOLEAN);
    }

    /**
     * Fetch multiple users by ID in a single batched IN (...) query to avoid N+1 loops.
     * Returns an associative map keyed by integer user_id.
     */
    public static function batchFetchUsersById(PDO $db, array $userIds, ?string $columns = null): array {
        $ids = array_values(array_unique(array_filter(array_map('intval', $userIds), fn($v) => $v > 0)));
        if (empty($ids)) {
            return [];
        }

        $cols = $columns ?: 'user_id, tenant_id, first_name, last_name, username, role, hierarchy_path, status';
        $map = [];
        foreach (array_chunk($ids, 500) as $chunk) {
            $placeholders = implode(',', array_fill(0, count($chunk), '?'));
            $stmt = $db->prepare("SELECT {$cols} FROM users WHERE user_id IN ({$placeholders})");
            $stmt->execute($chunk);
            while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                $map[(int)$row['user_id']] = $row;
            }
        }
        return $map;
    }

    /**
     * Batch-enrich paginated customer rows with pending dues, latest paid invoice,
     * and latest positive transaction using scoped IN (...) lookups instead of
     * full-table derived GROUP BY subqueries across all tenants.
     */
    public static function enrichCustomerBillingMeta(PDO $db, array &$rows): void {
        if (empty($rows)) {
            return;
        }

        $cids = array_values(array_unique(array_filter(
            array_map(fn($r) => (int)($r['customer_id'] ?? 0), $rows),
            fn($v) => $v > 0
        )));
        if (empty($cids)) {
            return;
        }

        $dueMap = [];
        $lastPayMap = [];
        $lastTxMap = [];

        foreach (array_chunk($cids, 500) as $chunk) {
            $ph = implode(',', array_fill(0, count($chunk), '?'));

            // 1. Pending balance_due per customer in batch
            $stmtDue = $db->prepare("
                SELECT customer_id, COALESCE(SUM(balance_due), 0) AS total_balance_due
                FROM invoices
                WHERE customer_id IN ({$ph}) AND status = 'pending'
                GROUP BY customer_id
            ");
            $stmtDue->execute($chunk);
            while ($d = $stmtDue->fetch(PDO::FETCH_ASSOC)) {
                $dueMap[(int)$d['customer_id']] = (float)$d['total_balance_due'];
            }

            // 2. Latest paid invoice per customer in batch
            $stmtPay = $db->prepare("
                SELECT
                    i1.customer_id,
                    COALESCE(i1.paid_at, i1.invoice_date, i1.created_at) AS last_payment_date,
                    u.username AS collector_username,
                    u.first_name AS collector_first_name,
                    u.last_name AS collector_last_name,
                    u.role AS collector_role
                FROM invoices i1
                INNER JOIN (
                    SELECT customer_id, MAX(invoice_id) AS max_inv_id
                    FROM invoices
                    WHERE customer_id IN ({$ph}) AND status = 'paid'
                    GROUP BY customer_id
                ) latest_inv ON i1.invoice_id = latest_inv.max_inv_id
                LEFT JOIN users u ON u.user_id = COALESCE(i1.collected_by, i1.created_by, i1.creator_id)
            ");
            $stmtPay->execute($chunk);
            while ($p = $stmtPay->fetch(PDO::FETCH_ASSOC)) {
                $lastPayMap[(int)$p['customer_id']] = $p;
            }

            // 3. Latest positive transaction per customer in batch
            $stmtTx = $db->prepare("
                SELECT
                    t1.customer_id,
                    t1.created_at AS tx_date,
                    t1.method AS tx_method,
                    utx.username AS tx_username,
                    utx.first_name AS tx_first_name,
                    utx.last_name AS tx_last_name,
                    utx.role AS tx_role
                FROM transactions t1
                INNER JOIN (
                    SELECT customer_id, MAX(transaction_id) AS max_tx_id
                    FROM transactions
                    WHERE customer_id IN ({$ph}) AND amount > 0 AND transaction_type NOT IN ('REFUND', 'UNMATCHED_PAYMENT', 'IGNORED_PAYMENT')
                    GROUP BY customer_id
                ) latest_tx ON t1.transaction_id = latest_tx.max_tx_id
                LEFT JOIN users utx ON utx.user_id = COALESCE(t1.collector_user_id, t1.initiator_user_id)
            ");
            $stmtTx->execute($chunk);
            while ($tx = $stmtTx->fetch(PDO::FETCH_ASSOC)) {
                $lastTxMap[(int)$tx['customer_id']] = $tx;
            }
        }

        foreach ($rows as &$r) {
            $cid = (int)($r['customer_id'] ?? 0);
            $lp = $lastPayMap[$cid] ?? null;
            $lt = $lastTxMap[$cid] ?? null;

            $r['balance_due'] = $dueMap[$cid] ?? 0.0;
            $r['last_payment_date'] = $lp['last_payment_date'] ?? ($lt['tx_date'] ?? null);
            $r['last_collector_username'] = $lp['collector_username'] ?? ($lt['tx_username'] ?? null);
            $r['last_collector_first_name'] = $lp['collector_first_name'] ?? ($lt['tx_first_name'] ?? null);
            $r['last_collector_last_name'] = $lp['collector_last_name'] ?? ($lt['tx_last_name'] ?? null);
            $r['last_collector_role'] = $lp['collector_role'] ?? ($lt['tx_role'] ?? null);
            $r['tx_method'] = $lt['tx_method'] ?? null;
        }
        unset($r);
    }
}
