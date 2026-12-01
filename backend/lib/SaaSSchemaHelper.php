<?php
/**
 * Mugdho ISP SaaS - Ensures SaaS platform billing & package tables exist cleanly.
 */

class SaaSSchemaHelper {
    public static function ensureTables(PDO $db): void {
        $db->exec("CREATE TABLE IF NOT EXISTS `saas_packages` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `code` varchar(64) NOT NULL,
            `name` varchar(150) NOT NULL,
            `tagline` varchar(255) DEFAULT NULL,
            `price` decimal(12,2) NOT NULL DEFAULT 0.00,
            `billing_cycle` enum('monthly','yearly') NOT NULL DEFAULT 'monthly',
            `max_customers` int(11) NOT NULL DEFAULT 1000,
            `max_routers` int(11) NOT NULL DEFAULT 5,
            `max_olts` int(11) NOT NULL DEFAULT 2,
            `max_users` int(11) NOT NULL DEFAULT 10,
            `map_enabled` tinyint(1) NOT NULL DEFAULT 0,
            `monitoring_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `sms_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `customer_portal_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `reseller_enabled` tinyint(1) NOT NULL DEFAULT 1,
            `is_popular` tinyint(1) NOT NULL DEFAULT 0,
            `status` enum('active','inactive') NOT NULL DEFAULT 'active',
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`id`),
            UNIQUE KEY `uk_saas_pkg_code` (`code`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS `saas_invoices` (
            `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            `invoice_no` varchar(64) NOT NULL,
            `tenant_id` bigint(20) unsigned NOT NULL,
            `package_id` bigint(20) unsigned DEFAULT NULL,
            `package_name` varchar(150) DEFAULT NULL,
            `amount` decimal(12,2) NOT NULL DEFAULT 0.00,
            `paid_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
            `balance_due` decimal(12,2) NOT NULL DEFAULT 0.00,
            `status` enum('due','overdue','paid','cancelled') NOT NULL DEFAULT 'due',
            `billing_period_start` date DEFAULT NULL,
            `billing_period_end` date DEFAULT NULL,
            `due_date` date DEFAULT NULL,
            `paid_at` datetime DEFAULT NULL,
            `payment_method` varchar(50) DEFAULT NULL,
            `transaction_ref` varchar(120) DEFAULT NULL,
            `notes` text DEFAULT NULL,
            `created_at` datetime NOT NULL DEFAULT current_timestamp(),
            `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (`id`),
            UNIQUE KEY `uk_saas_inv_no` (`invoice_no`),
            KEY `idx_saas_inv_tenant` (`tenant_id`),
            KEY `idx_saas_inv_status` (`status`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $hasCol = (bool)$db->query("SHOW COLUMNS FROM `tenants` LIKE 'saas_package_id'")->fetchColumn();
        if (!$hasCol) {
            $db->exec("ALTER TABLE `tenants` ADD COLUMN `saas_package_id` bigint(20) unsigned DEFAULT NULL AFTER `status`");
        }
    }
}
