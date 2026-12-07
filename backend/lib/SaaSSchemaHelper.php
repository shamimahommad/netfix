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
            `highlights` text DEFAULT NULL,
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
            `show_on_landing` tinyint(1) NOT NULL DEFAULT 1,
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

        $didAddLandingColumns = false;
        $hasHighlights = (bool)$db->query("SHOW COLUMNS FROM `saas_packages` LIKE 'highlights'")->fetchColumn();
        if (!$hasHighlights) {
            $db->exec("ALTER TABLE `saas_packages` ADD COLUMN `highlights` text DEFAULT NULL AFTER `tagline`");
            $didAddLandingColumns = true;
        }

        $hasShowOnLanding = (bool)$db->query("SHOW COLUMNS FROM `saas_packages` LIKE 'show_on_landing'")->fetchColumn();
        if (!$hasShowOnLanding) {
            $db->exec("ALTER TABLE `saas_packages` ADD COLUMN `show_on_landing` tinyint(1) NOT NULL DEFAULT 1 AFTER `is_popular`");
        }

        $pkgCount = (int)$db->query("SELECT COUNT(*) FROM `saas_packages`")->fetchColumn();
        if ($pkgCount === 0 || $didAddLandingColumns) {
            self::seedLandingPackages($db);
        }

        require_once __DIR__ . '/MobileAppsService.php';
        MobileAppsService::ensureTables($db);

        require_once __DIR__ . '/SaaSPackageAutoUpgradeService.php';
        SaaSPackageAutoUpgradeService::ensureTable($db);
    }

    /**
     * Seed the default Landing Page packages into saas_packages cleanly without overwriting edits.
     */
    private static function seedLandingPackages(PDO $db): void {
        $defaults = [
            [
                'code' => 'micro-starter',
                'name' => 'Micro Starter',
                'tagline' => 'Up to 150 Users · 1 Router / OLT',
                'highlights' => json_encode([
                    'MikroTik Auto-Cutoff & Reconnect',
                    '3d / 1d SMS + Personal Pay Link',
                    '৳0 Setup & Migration Fee',
                ], JSON_UNESCAPED_UNICODE),
                'price' => 499,
                'billing_cycle' => 'monthly',
                'max_customers' => 150,
                'max_routers' => 1,
                'max_olts' => 1,
                'max_users' => 3,
                'map_enabled' => 0,
                'monitoring_enabled' => 1,
                'sms_enabled' => 1,
                'customer_portal_enabled' => 1,
                'reseller_enabled' => 0,
                'is_popular' => 0,
                'show_on_landing' => 1,
            ],
            [
                'code' => 'starter-isp',
                'name' => 'Starter ISP',
                'tagline' => 'Up to 350 Users · 2 Routers / OLTs',
                'highlights' => json_encode([
                    'Real-Time PPPoE Session Logs',
                    'bKash / Nagad Auto-Renew Gateway',
                    'VIP & Free Cutoff Safeguards',
                ], JSON_UNESCAPED_UNICODE),
                'price' => 899,
                'billing_cycle' => 'monthly',
                'max_customers' => 350,
                'max_routers' => 2,
                'max_olts' => 2,
                'max_users' => 5,
                'map_enabled' => 0,
                'monitoring_enabled' => 1,
                'sms_enabled' => 1,
                'customer_portal_enabled' => 1,
                'reseller_enabled' => 0,
                'is_popular' => 0,
                'show_on_landing' => 1,
            ],
            [
                'code' => 'growth-isp',
                'name' => 'Growth ISP',
                'tagline' => 'Up to 700 Users · 4 Routers / OLTs',
                'highlights' => json_encode([
                    'Multi-Tier Reseller Margin Engine',
                    'FTTH Fiber Mapping & OLT Sync',
                    '365-Day Cloud Log Archive',
                ], JSON_UNESCAPED_UNICODE),
                'price' => 1499,
                'billing_cycle' => 'monthly',
                'max_customers' => 700,
                'max_routers' => 4,
                'max_olts' => 4,
                'max_users' => 10,
                'map_enabled' => 1,
                'monitoring_enabled' => 1,
                'sms_enabled' => 1,
                'customer_portal_enabled' => 1,
                'reseller_enabled' => 1,
                'is_popular' => 1,
                'show_on_landing' => 1,
            ],
            [
                'code' => 'business-pro',
                'name' => 'Business Pro',
                'tagline' => 'Up to 1,500 Users · Unlimited Infra',
                'highlights' => json_encode([
                    'Unlimited MikroTik & 6-Brand OLTs',
                    'Financial Ledger & Reconciliation',
                    'Collector & Zone RBAC Controls',
                ], JSON_UNESCAPED_UNICODE),
                'price' => 2499,
                'billing_cycle' => 'monthly',
                'max_customers' => 1500,
                'max_routers' => 99,
                'max_olts' => 99,
                'max_users' => 20,
                'map_enabled' => 1,
                'monitoring_enabled' => 1,
                'sms_enabled' => 1,
                'customer_portal_enabled' => 1,
                'reseller_enabled' => 1,
                'is_popular' => 0,
                'show_on_landing' => 1,
            ],
            [
                'code' => 'scale-isp',
                'name' => 'Scale ISP',
                'tagline' => 'Up to 3,000 Users · Unlimited Infra',
                'highlights' => json_encode([
                    'High-Volume Speed & Log Engine',
                    'Custom Payment & SMS Gateways',
                    'Dedicated Migration Support',
                ], JSON_UNESCAPED_UNICODE),
                'price' => 3999,
                'billing_cycle' => 'monthly',
                'max_customers' => 3000,
                'max_routers' => 999,
                'max_olts' => 999,
                'max_users' => 50,
                'map_enabled' => 1,
                'monitoring_enabled' => 1,
                'sms_enabled' => 1,
                'customer_portal_enabled' => 1,
                'reseller_enabled' => 1,
                'is_popular' => 0,
                'show_on_landing' => 1,
            ],
            [
                'code' => 'enterprise-cloud',
                'name' => 'Enterprise Cloud',
                'tagline' => '3,001 – 6,000+ Users · Dedicated Pool',
                'highlights' => json_encode([
                    'Dedicated Worker Pool Allocation',
                    'BTRC Reports & Full REST API',
                    'Direct Engineering Onboarding',
                ], JSON_UNESCAPED_UNICODE),
                'price' => 6499,
                'billing_cycle' => 'monthly',
                'max_customers' => 6000,
                'max_routers' => 999,
                'max_olts' => 999,
                'max_users' => 100,
                'map_enabled' => 1,
                'monitoring_enabled' => 1,
                'sms_enabled' => 1,
                'customer_portal_enabled' => 1,
                'reseller_enabled' => 1,
                'is_popular' => 0,
                'show_on_landing' => 1,
            ],
        ];

        $stmt = $db->prepare("INSERT IGNORE INTO `saas_packages`
            (`code`, `name`, `tagline`, `highlights`, `price`, `billing_cycle`, `max_customers`, `max_routers`, `max_olts`, `max_users`, `map_enabled`, `monitoring_enabled`, `sms_enabled`, `customer_portal_enabled`, `reseller_enabled`, `is_popular`, `show_on_landing`, `status`)
            VALUES
            (:code, :name, :tagline, :highlights, :price, :billing_cycle, :max_customers, :max_routers, :max_olts, :max_users, :map_enabled, :monitoring_enabled, :sms_enabled, :customer_portal_enabled, :reseller_enabled, :is_popular, :show_on_landing, 'active')");

        foreach ($defaults as $pkg) {
            $stmt->execute($pkg);
        }
    }
}
