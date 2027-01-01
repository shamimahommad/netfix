/*M!999999\- enable the sandbox mode */ 

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*M!100616 SET @OLD_NOTE_VERBOSITY=@@NOTE_VERBOSITY, NOTE_VERBOSITY=0 */;
DROP TABLE IF EXISTS `access_profiles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `access_profiles` (
  `access_profile_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL,
  `profile_code` varchar(50) NOT NULL,
  `profile_name` varchar(150) NOT NULL,
  `protocol` enum('pppoe','hotspot','static','ovpn','pptp') NOT NULL DEFAULT 'pppoe',
  `color_hex` varchar(20) NOT NULL DEFAULT '#2563EB',
  `download_speed_kbps` int(10) unsigned NOT NULL,
  `upload_speed_kbps` int(10) unsigned NOT NULL,
  `status` enum('enabled','disabled') NOT NULL DEFAULT 'enabled',
  `is_default` tinyint(1) NOT NULL DEFAULT 0,
  `price` decimal(10,2) NOT NULL DEFAULT 0.00,
  `validity_days` int(10) unsigned NOT NULL DEFAULT 30,
  `validity_hours` int(10) unsigned NOT NULL DEFAULT 0,
  `data_volume_type` enum('unlimited','gb') NOT NULL DEFAULT 'unlimited',
  `data_volume_gb` int(10) unsigned DEFAULT NULL,
  `privacy` enum('public','private') NOT NULL DEFAULT 'public',
  `mikrotik_profile_id` varchar(200) DEFAULT NULL,
  `mikrotik_profile_name` varchar(200) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `shared_users` int(10) unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`access_profile_id`),
  KEY `idx_profile_tenant` (`tenant_id`),
  KEY `idx_profile_device` (`network_device_id`),
  KEY `idx_profile_status` (`status`),
  KEY `idx_ap_tenant_proto_status` (`tenant_id`,`protocol`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `activity_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `activity_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `log_type` enum('activity','login','client_task','plan_update') NOT NULL DEFAULT 'activity',
  `action` varchar(100) NOT NULL,
  `module` varchar(100) DEFAULT NULL,
  `target_id` varchar(100) DEFAULT NULL,
  `target_type` varchar(50) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `metadata` longtext DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `user_agent` varchar(255) DEFAULT NULL,
  `browser` varchar(100) DEFAULT NULL,
  `platform` varchar(100) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_act_tenant_type_created` (`tenant_id`,`log_type`,`created_at` DESC),
  KEY `idx_act_tenant_user_created` (`tenant_id`,`user_id`,`created_at` DESC),
  KEY `idx_act_tenant_action` (`tenant_id`,`action`),
  KEY `idx_act_target` (`tenant_id`,`target_type`,`target_id`),
  KEY `idx_act_tenant_user_id` (`tenant_id`,`user_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `billing_cron_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `billing_cron_runs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned DEFAULT NULL,
  `trigger_type` enum('scheduled','manual','api') NOT NULL DEFAULT 'scheduled',
  `status` enum('running','completed','failed') NOT NULL DEFAULT 'running',
  `expired_processed` int(10) unsigned NOT NULL DEFAULT 0,
  `mikrotik_disabled` int(10) unsigned NOT NULL DEFAULT 0,
  `mikrotik_restored` int(10) unsigned NOT NULL DEFAULT 0,
  `invoices_generated` int(10) unsigned NOT NULL DEFAULT 0,
  `sms_sent` int(10) unsigned NOT NULL DEFAULT 0,
  `error_count` int(10) unsigned NOT NULL DEFAULT 0,
  `details` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`details`)),
  `duration_ms` int(10) unsigned NOT NULL DEFAULT 0,
  `started_at` datetime NOT NULL DEFAULT current_timestamp(),
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_tenant_started` (`tenant_id`,`started_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `billing_reminder_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `billing_reminder_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `milestone_days` int(11) NOT NULL,
  `target_expiry_date` date NOT NULL,
  `channel` varchar(30) NOT NULL DEFAULT 'sms',
  `recipient` varchar(100) DEFAULT NULL,
  `payment_url` varchar(512) DEFAULT NULL,
  `message` text DEFAULT NULL,
  `status` enum('sent','failed','queued','skipped') NOT NULL DEFAULT 'sent',
  `error_message` varchar(255) DEFAULT NULL,
  `sent_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_billing_reminder_cycle` (`tenant_id`,`customer_id`,`milestone_days`,`target_expiry_date`,`channel`),
  KEY `idx_brl_tenant_sent` (`tenant_id`,`sent_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `client_task_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `client_task_logs` (
  `task_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `action` varchar(100) NOT NULL,
  `description` text DEFAULT NULL,
  `status` varchar(50) NOT NULL DEFAULT 'completed',
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`task_id`),
  KEY `idx_task_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `commission_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `commission_logs` (
  `commission_log_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `invoice_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `base_price` decimal(15,2) NOT NULL,
  `commission_percent` decimal(5,2) NOT NULL,
  `commission_amount` decimal(15,2) NOT NULL,
  `reference_type` varchar(50) NOT NULL DEFAULT 'gateway_payment',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`commission_log_id`),
  KEY `idx_comm_invoice` (`invoice_id`),
  KEY `idx_comm_user` (`user_id`),
  KEY `idx_comm_tenant_user_created` (`tenant_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_app_notification_reads`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_app_notification_reads` (
  `notification_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `read_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`notification_id`,`customer_id`),
  KEY `idx_notif_read_cust` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_app_notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_app_notifications` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `sender_user_id` bigint(20) unsigned NOT NULL,
  `title` varchar(140) NOT NULL,
  `message` text NOT NULL,
  `notice_type` enum('info','billing','maintenance','offer') NOT NULL DEFAULT 'info',
  `severity` enum('outage','maintenance','info') NOT NULL DEFAULT 'info',
  `target_scope` enum('all','active','expired','area','sub_area','router','customer','filtered') NOT NULL DEFAULT 'all',
  `target_area_id` bigint(20) unsigned DEFAULT NULL,
  `target_sub_area_id` bigint(20) unsigned DEFAULT NULL,
  `target_device_id` bigint(20) unsigned DEFAULT NULL,
  `target_reseller_id` bigint(20) unsigned DEFAULT NULL,
  `target_customer_id` bigint(20) unsigned DEFAULT NULL,
  `target_customer_ids` longtext DEFAULT NULL,
  `show_banner` tinyint(1) NOT NULL DEFAULT 0,
  `eta_restore_at` datetime DEFAULT NULL,
  `resolved_at` datetime DEFAULT NULL,
  `recipients_count` int(11) NOT NULL DEFAULT 0,
  `sms_sent_count` int(11) NOT NULL DEFAULT 0,
  `wa_queued_count` int(11) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `expires_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_cust_notif_tenant` (`tenant_id`,`is_active`,`created_at`),
  KEY `idx_cust_notif_scope` (`tenant_id`,`target_scope`,`target_area_id`,`target_customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_id_reservations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_id_reservations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `reserved_code` varchar(20) NOT NULL,
  `admin_id` bigint(20) unsigned NOT NULL DEFAULT 0,
  `session_token` varchar(64) NOT NULL,
  `status` enum('reserved','used','released') NOT NULL DEFAULT 'reserved',
  `expires_at` datetime NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_reserved_code_status` (`reserved_code`,`status`),
  KEY `idx_tenant_status_expires` (`tenant_id`,`status`,`expires_at`),
  KEY `idx_session_token` (`session_token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_monthly_traffic`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_monthly_traffic` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `network_account_id` bigint(20) unsigned DEFAULT NULL,
  `usage_month` char(7) NOT NULL,
  `download_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
  `upload_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
  `total_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
  `last_seen_download` bigint(20) unsigned NOT NULL DEFAULT 0,
  `last_seen_upload` bigint(20) unsigned NOT NULL DEFAULT 0,
  `session_count` int(10) unsigned NOT NULL DEFAULT 1,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cmt_tenant_cust_month` (`tenant_id`,`customer_id`,`usage_month`),
  KEY `idx_cmt_month_total` (`tenant_id`,`usage_month`,`total_bytes`),
  KEY `idx_cmt_month_dl` (`tenant_id`,`usage_month`,`download_bytes`),
  KEY `idx_cmt_month_ul` (`tenant_id`,`usage_month`,`upload_bytes`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_network_accounts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_network_accounts` (
  `network_account_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL,
  `protocol` enum('pppoe','hotspot','static','ovpn','pptp') NOT NULL DEFAULT 'pppoe',
  `username` varchar(100) NOT NULL,
  `password` varchar(255) NOT NULL,
  `remote_address` varchar(45) DEFAULT NULL,
  `status` enum('active','disabled') NOT NULL DEFAULT 'active',
  `mikrotik_profile_id` varchar(200) DEFAULT NULL,
  `mikrotik_profile_name` varchar(200) DEFAULT NULL,
  `is_online` tinyint(1) NOT NULL DEFAULT 0,
  `current_ip` varchar(45) DEFAULT NULL,
  `mac_address` varchar(17) DEFAULT NULL,
  `device_vendor` varchar(255) DEFAULT NULL,
  `vendor_source` varchar(50) DEFAULT NULL,
  `uptime_seconds` int(11) DEFAULT 0,
  `last_online_at` datetime DEFAULT NULL,
  `last_offline_at` datetime DEFAULT NULL,
  `last_disconnect_reason` varchar(100) DEFAULT NULL,
  `upload_bytes` bigint(20) DEFAULT 0,
  `download_bytes` bigint(20) DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`network_account_id`),
  KEY `idx_net_account_customer` (`customer_id`),
  KEY `idx_net_account_user` (`username`),
  KEY `idx_net_acct_tenant_online` (`tenant_id`,`is_online`),
  KEY `idx_net_acct_tenant_user` (`tenant_id`,`username`),
  KEY `idx_net_acct_tenant_cust` (`tenant_id`,`customer_id`),
  KEY `idx_net_acct_dev_online` (`tenant_id`,`network_device_id`,`is_online`),
  KEY `idx_net_acct_dev_user` (`network_device_id`,`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_services`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_services` (
  `customer_service_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `access_profile_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL,
  `protocol` enum('pppoe','hotspot','static','ovpn','pptp') NOT NULL DEFAULT 'pppoe',
  `billing_cycle` enum('monthly','custom') NOT NULL DEFAULT 'monthly',
  `status` enum('active','inactive','suspended','cancelled') NOT NULL DEFAULT 'active',
  `starts_at` datetime NOT NULL,
  `expires_at` datetime NOT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`customer_service_id`),
  KEY `idx_service_customer` (`customer_id`),
  KEY `idx_service_profile` (`access_profile_id`),
  KEY `idx_cs_tenant_expires` (`tenant_id`,`expires_at`),
  KEY `idx_cs_tenant_status_expires` (`tenant_id`,`status`,`expires_at`),
  KEY `idx_cs_tenant_cust_status` (`tenant_id`,`customer_id`,`status`),
  KEY `idx_cs_dev_profile` (`network_device_id`,`access_profile_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_tickets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_tickets` (
  `ticket_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `title` varchar(255) NOT NULL,
  `description` text NOT NULL,
  `status` enum('open','in_progress','resolved','closed') NOT NULL DEFAULT 'open',
  `priority` enum('low','medium','high','critical') NOT NULL DEFAULT 'medium',
  `assigned_to` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`ticket_id`),
  KEY `idx_ticket_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customer_wallet_ledger`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_wallet_ledger` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `type` enum('credit','debit') NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `opening_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `closing_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `purpose` varchar(50) NOT NULL,
  `reference_id` varchar(100) DEFAULT NULL,
  `invoice_id` bigint(20) unsigned DEFAULT NULL,
  `description` varchar(255) DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_cwl_tenant_cust` (`tenant_id`,`customer_id`,`id`),
  KEY `idx_cwl_ref` (`reference_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `customers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customers` (
  `customer_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_code` varchar(50) NOT NULL,
  `customer_type` enum('individual','business') NOT NULL DEFAULT 'individual',
  `full_name` varchar(255) NOT NULL,
  `email` varchar(255) DEFAULT NULL,
  `phone` varchar(20) NOT NULL,
  `alternate_phone` varchar(20) DEFAULT NULL,
  `national_id` varchar(100) DEFAULT NULL,
  `tax_identifier` varchar(100) DEFAULT NULL,
  `billing_address` text DEFAULT NULL,
  `installation_address` text NOT NULL,
  `city` varchar(100) DEFAULT NULL,
  `state_province` varchar(100) DEFAULT NULL,
  `postal_code` varchar(20) DEFAULT NULL,
  `country_code` char(2) DEFAULT 'BD',
  `latitude` decimal(10,8) DEFAULT NULL,
  `longitude` decimal(11,8) DEFAULT NULL,
  `status` enum('pending_activation','active','suspended','terminated','cancelled') NOT NULL DEFAULT 'active',
  `billing_status` enum('Paid','Due','Expired','Left','Suspended','Pending') NOT NULL DEFAULT 'Paid',
  `connection_date` date DEFAULT NULL,
  `credit_limit` decimal(15,2) DEFAULT 0.00,
  `wallet_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `auto_renew` tinyint(1) NOT NULL DEFAULT 1,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `internal_notes` text DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `owner_id` bigint(20) unsigned DEFAULT NULL,
  `owner_role` varchar(50) DEFAULT NULL,
  `owner_role_level` int(11) DEFAULT NULL,
  `owner_path` varchar(255) NOT NULL DEFAULT '/',
  `login_user_id` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `btrc_category` enum('home','corporate','sme','cyber_cafe','institutional') NOT NULL DEFAULT 'home',
  `connectivity_type` enum('fiber','wireless','copper') NOT NULL DEFAULT 'fiber',
  `thana` varchar(100) DEFAULT NULL,
  `district` varchar(100) DEFAULT NULL,
  `division` varchar(100) DEFAULT NULL,
  `distribution_point` varchar(100) DEFAULT 'NOC',
  `connectivity_sharing` enum('Shared','Dedicated') NOT NULL DEFAULT 'Shared',
  `customer_category` enum('prepaid','postpaid','vip','free') NOT NULL DEFAULT 'prepaid',
  PRIMARY KEY (`customer_id`),
  UNIQUE KEY `uq_customer_code` (`customer_code`),
  KEY `idx_customer_tenant` (`tenant_id`),
  KEY `idx_customer_status` (`status`),
  KEY `idx_customer_owner` (`owner_id`),
  KEY `idx_customer_phone` (`phone`),
  KEY `idx_customers_owner_path` (`owner_path`),
  KEY `idx_cust_tenant_owner_path` (`tenant_id`,`owner_path`),
  KEY `idx_cust_tenant_owner` (`tenant_id`,`owner_id`),
  KEY `idx_cust_btrc_cat` (`tenant_id`,`btrc_category`),
  KEY `idx_cust_tenant_category` (`tenant_id`,`customer_category`),
  KEY `idx_cust_tenant_status` (`tenant_id`,`status`),
  KEY `idx_cust_tenant_billing` (`tenant_id`,`billing_status`),
  KEY `idx_cust_tenant_phone` (`tenant_id`,`phone`),
  KEY `idx_cust_tenant_created` (`tenant_id`,`created_at`),
  KEY `idx_cust_login_user` (`login_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `device_alert_states`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `device_alert_states` (
  `network_device_id` bigint(20) unsigned NOT NULL,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `consecutive_failures` int(11) NOT NULL DEFAULT 0,
  `alert_state` enum('up','down_alerted') NOT NULL DEFAULT 'up',
  `last_down_alert_at` datetime DEFAULT NULL,
  `last_recovery_alert_at` datetime DEFAULT NULL,
  `last_checked_at` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`network_device_id`),
  KEY `idx_dev_alert_tenant` (`tenant_id`,`alert_state`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ftth_box_ports`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `ftth_box_ports` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `box_id` bigint(20) unsigned NOT NULL,
  `port_number` int(10) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `onu_mac` varchar(30) DEFAULT NULL,
  `optical_rx_power` decimal(5,2) DEFAULT NULL,
  `status` enum('available','occupied','reserved','damaged') NOT NULL DEFAULT 'available',
  `cable_color` varchar(30) DEFAULT NULL,
  `core_number` int(10) unsigned DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_box_port` (`box_id`,`port_number`),
  KEY `idx_port_tenant` (`tenant_id`),
  KEY `idx_port_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ftth_boxes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `ftth_boxes` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `box_name` varchar(100) NOT NULL,
  `box_code` varchar(50) NOT NULL,
  `box_type` enum('splitter_box','tj_box','odf','pole_box') NOT NULL DEFAULT 'splitter_box',
  `latitude` decimal(10,8) NOT NULL,
  `longitude` decimal(11,8) NOT NULL,
  `address` varchar(255) DEFAULT NULL,
  `pole_number` varchar(50) DEFAULT NULL,
  `total_ports` int(10) unsigned NOT NULL DEFAULT 8,
  `splitter_ratio` varchar(20) NOT NULL DEFAULT '1:8',
  `olt_device_id` bigint(20) unsigned DEFAULT NULL,
  `pon_port` varchar(50) DEFAULT NULL,
  `upstream_box_id` bigint(20) unsigned DEFAULT NULL,
  `optical_input_power` decimal(5,2) DEFAULT NULL,
  `status` enum('active','full','maintenance','damaged') NOT NULL DEFAULT 'active',
  `notes` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tenant_box_code` (`tenant_id`,`box_code`),
  KEY `idx_ftth_box_tenant` (`tenant_id`),
  KEY `idx_ftth_box_location` (`latitude`,`longitude`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ftth_cables`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `ftth_cables` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `cable_name` varchar(100) NOT NULL,
  `core_count` int(10) unsigned NOT NULL DEFAULT 12,
  `from_type` enum('olt','box') NOT NULL DEFAULT 'olt',
  `from_id` bigint(20) unsigned DEFAULT NULL,
  `to_box_id` bigint(20) unsigned NOT NULL,
  `color` varchar(20) NOT NULL DEFAULT '#3b82f6',
  `length_meters` int(10) unsigned DEFAULT NULL,
  `status` enum('active','cut','high_loss','maintenance') NOT NULL DEFAULT 'active',
  `route_coords` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`route_coords`)),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `from_noc_id` bigint(20) unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_ftth_cable_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ftth_noc_stations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `ftth_noc_stations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `name` varchar(100) NOT NULL,
  `station_type` enum('main_office','sub_pop','server_room') NOT NULL DEFAULT 'main_office',
  `latitude` decimal(10,8) NOT NULL,
  `longitude` decimal(11,8) NOT NULL,
  `address` varchar(255) DEFAULT NULL,
  `contact_phone` varchar(50) DEFAULT NULL,
  `coverage_radius_km` decimal(5,2) DEFAULT 5.00,
  `notes` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_noc_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `global_gateway_ledger`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `global_gateway_ledger` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `payment_intent_id` bigint(20) unsigned DEFAULT NULL,
  `transaction_id` bigint(20) unsigned DEFAULT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `invoice_id` bigint(20) unsigned DEFAULT NULL,
  `gateway` varchar(50) NOT NULL,
  `gateway_trx_id` varchar(150) NOT NULL,
  `gross_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `gateway_fee_pct` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gateway_fee_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `platform_fee_pct` decimal(5,2) NOT NULL DEFAULT 0.00,
  `platform_fee_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `net_isp_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `settlement_status` enum('pending','settled','adjusted','refunded') NOT NULL DEFAULT 'pending',
  `payout_id` bigint(20) unsigned DEFAULT NULL,
  `billing_month` char(7) NOT NULL,
  `notes` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ggl_trx` (`gateway`,`gateway_trx_id`),
  UNIQUE KEY `uq_ggl_intent` (`payment_intent_id`),
  KEY `idx_ggl_tenant_month` (`tenant_id`,`billing_month`),
  KEY `idx_ggl_status` (`settlement_status`),
  KEY `idx_ggl_payout` (`payout_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `global_gateway_payouts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `global_gateway_payouts` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `payout_ref` varchar(80) NOT NULL,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `requested_by_user_id` bigint(20) unsigned DEFAULT NULL,
  `processed_by_user_id` bigint(20) unsigned DEFAULT NULL,
  `amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `payout_method` enum('bkash','nagad','bank','saas_invoice_adjust','sms_credit_adjust') NOT NULL DEFAULT 'bkash',
  `account_number` varchar(120) DEFAULT NULL,
  `account_details` varchar(255) DEFAULT NULL,
  `transaction_ref` varchar(150) DEFAULT NULL,
  `status` enum('requested','approved','paid','rejected') NOT NULL DEFAULT 'paid',
  `period_month` char(7) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `requested_at` datetime DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ggp_ref` (`payout_ref`),
  KEY `idx_ggp_tenant` (`tenant_id`),
  KEY `idx_ggp_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `hotspot_portal_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `hotspot_portal_orders` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL,
  `access_profile_id` bigint(20) unsigned NOT NULL,
  `order_ref` varchar(40) NOT NULL,
  `customer_phone` varchar(32) NOT NULL,
  `mac_address` varchar(32) DEFAULT NULL,
  `amount` decimal(10,2) NOT NULL,
  `payment_method` varchar(40) DEFAULT NULL,
  `payment_ref` varchar(100) DEFAULT NULL,
  `voucher_id` varchar(40) DEFAULT NULL,
  `voucher_code` varchar(100) DEFAULT NULL,
  `status` enum('pending','paid','failed','expired') NOT NULL DEFAULT 'pending',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `paid_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_hs_order_ref` (`order_ref`),
  KEY `idx_hs_order_lookup` (`tenant_id`,`status`,`customer_phone`),
  KEY `idx_hs_order_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `hotspot_vouchers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `hotspot_vouchers` (
  `id` varchar(40) NOT NULL,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned DEFAULT NULL,
  `access_profile_id` bigint(20) unsigned DEFAULT NULL,
  `created_by_user_id` bigint(20) unsigned DEFAULT NULL,
  `created_by_role` varchar(32) NOT NULL DEFAULT 'isp_admin',
  `batch_code` varchar(64) NOT NULL,
  `voucher_code` varchar(100) NOT NULL,
  `pin` varchar(100) DEFAULT NULL,
  `mikrotik_profile` varchar(150) DEFAULT NULL,
  `price` decimal(10,2) NOT NULL DEFAULT 0.00,
  `validity_days` int(10) unsigned NOT NULL DEFAULT 0,
  `validity_hours` int(10) unsigned NOT NULL DEFAULT 0,
  `data_limit_mb` int(10) unsigned NOT NULL DEFAULT 0,
  `status` enum('UNUSED','ACTIVE','EXPIRED','DISABLED') NOT NULL DEFAULT 'UNUSED',
  `first_login_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `customer_phone` varchar(32) DEFAULT NULL,
  `mac_address` varchar(32) DEFAULT NULL,
  `current_ip` varchar(45) DEFAULT NULL,
  `download_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
  `upload_bytes` bigint(20) unsigned NOT NULL DEFAULT 0,
  `uptime_seconds` int(10) unsigned NOT NULL DEFAULT 0,
  `payment_method` varchar(40) DEFAULT NULL,
  `payment_ref` varchar(100) DEFAULT NULL,
  `mikrotik_user_id` varchar(64) DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_hs_tenant_router_code` (`tenant_id`,`network_device_id`,`voucher_code`),
  KEY `idx_hs_tenant_status` (`tenant_id`,`status`,`created_at`),
  KEY `idx_hs_batch` (`tenant_id`,`batch_code`),
  KEY `idx_hs_phone` (`tenant_id`,`customer_phone`),
  KEY `idx_hs_status_exp` (`status`,`expires_at`),
  KEY `idx_hs_creator` (`tenant_id`,`created_by_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `invoices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoices` (
  `invoice_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `customer_service_id` bigint(20) unsigned DEFAULT NULL,
  `invoice_number` varchar(50) NOT NULL,
  `invoice_no` varchar(50) DEFAULT NULL,
  `invoice_date` date NOT NULL,
  `due_date` date NOT NULL,
  `status` enum('draft','pending','paid','overdue','cancelled','partially_paid') NOT NULL DEFAULT 'pending',
  `subtotal` decimal(15,2) NOT NULL DEFAULT 0.00,
  `tax_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `discount_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `paid_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `balance_due` decimal(15,2) NOT NULL DEFAULT 0.00,
  `payment_method` varchar(50) DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL,
  `base_price` decimal(15,2) DEFAULT NULL,
  `sell_price` decimal(15,2) DEFAULT NULL,
  `commission_percent` decimal(5,2) DEFAULT NULL,
  `commission_amount` decimal(15,2) DEFAULT NULL,
  `collected_by` bigint(20) unsigned DEFAULT NULL,
  `parent_user_id` bigint(20) unsigned DEFAULT NULL,
  `renew_mode` varchar(30) DEFAULT NULL,
  `charged_user_id` bigint(20) unsigned DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `previous_expire_date` datetime DEFAULT NULL,
  `new_expire_date` datetime DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `creator_id` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`invoice_id`),
  UNIQUE KEY `uq_invoice_number` (`invoice_number`),
  KEY `idx_invoice_tenant` (`tenant_id`),
  KEY `idx_invoice_customer` (`customer_id`),
  KEY `idx_invoice_status` (`status`),
  KEY `idx_invoices_invoice_no` (`invoice_no`),
  KEY `idx_invoices_creator_id` (`creator_id`),
  KEY `idx_invoices_payment_method` (`payment_method`),
  KEY `idx_inv_tenant_status_created` (`tenant_id`,`status`,`created_at`),
  KEY `idx_inv_tenant_cust_id` (`tenant_id`,`customer_id`,`invoice_id`),
  KEY `idx_inv_cust_status_inv` (`customer_id`,`status`,`invoice_id`),
  KEY `idx_inv_tenant_paid_at` (`tenant_id`,`paid_at`),
  KEY `idx_inv_tenant_due_status` (`tenant_id`,`due_date`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `login_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `login_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `ip` varchar(45) NOT NULL,
  `browser` varchar(100) DEFAULT NULL,
  `os` varchar(100) DEFAULT NULL,
  `method` varchar(50) NOT NULL DEFAULT 'web',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_login_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mac_vendor_cache`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `mac_vendor_cache` (
  `oui` varchar(20) NOT NULL,
  `vendor_name` varchar(191) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`oui`),
  KEY `idx_oui` (`oui`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `merchant_mfs_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `merchant_mfs_events` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `receiver_user_id` bigint(20) unsigned NOT NULL,
  `receiver_role` varchar(32) NOT NULL DEFAULT 'isp_admin',
  `gateway` varchar(32) NOT NULL,
  `payment_channel` enum('merchant_payment','send_money','cash_in','other') NOT NULL DEFAULT 'merchant_payment',
  `source_type` enum('sms','notification','manual') NOT NULL DEFAULT 'sms',
  `sender_phone` varchar(32) DEFAULT NULL,
  `sender_name` varchar(120) DEFAULT NULL,
  `amount` decimal(12,2) NOT NULL,
  `trx_id` varchar(80) NOT NULL,
  `raw_reference` varchar(160) DEFAULT NULL,
  `status` enum('matched','unmatched','ignored') NOT NULL DEFAULT 'unmatched',
  `unmatched_reason` varchar(120) DEFAULT NULL,
  `matched_customer_id` bigint(20) unsigned DEFAULT NULL,
  `transaction_id` bigint(20) unsigned DEFAULT NULL,
  `payment_intent_id` bigint(20) unsigned DEFAULT NULL,
  `received_at` datetime NOT NULL DEFAULT current_timestamp(),
  `reconciled_at` datetime DEFAULT NULL,
  `reconciled_by` bigint(20) unsigned DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mfs_tenant_gw_trx` (`tenant_id`,`gateway`,`trx_id`),
  KEY `idx_mfs_tenant_status` (`tenant_id`,`status`,`received_at`),
  KEY `idx_mfs_receiver` (`receiver_user_id`,`status`),
  KEY `idx_mfs_txn` (`transaction_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mobile_app_configs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `mobile_app_configs` (
  `app_key` varchar(40) NOT NULL,
  `app_name` varchar(100) NOT NULL,
  `package_id` varchar(120) NOT NULL,
  `lifecycle_status` enum('active','future','beta','disabled') NOT NULL DEFAULT 'future',
  `latest_version_name` varchar(32) NOT NULL DEFAULT '1.0.0',
  `latest_version_code` int(11) NOT NULL DEFAULT 1,
  `min_supported_version_code` int(11) NOT NULL DEFAULT 1,
  `force_update` tinyint(1) NOT NULL DEFAULT 0,
  `download_url` varchar(500) NOT NULL DEFAULT '',
  `update_title` varchar(160) NOT NULL DEFAULT 'Update Required',
  `update_message` text DEFAULT NULL,
  `maintenance_mode` tinyint(1) NOT NULL DEFAULT 0,
  `maintenance_message` varchar(500) DEFAULT NULL,
  `updated_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`app_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mobile_app_devices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `mobile_app_devices` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `app_key` varchar(40) NOT NULL,
  `device_id` varchar(128) NOT NULL,
  `tenant_id` bigint(20) unsigned DEFAULT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `user_type` varchar(32) DEFAULT NULL,
  `user_display` varchar(160) DEFAULT NULL,
  `version_name` varchar(32) NOT NULL DEFAULT '1.0.0',
  `version_code` int(11) NOT NULL DEFAULT 1,
  `platform` varchar(24) NOT NULL DEFAULT 'android',
  `device_model` varchar(120) DEFAULT NULL,
  `os_version` varchar(64) DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `first_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
  `last_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mobile_app_device` (`app_key`,`device_id`),
  KEY `idx_mobile_app_last_seen` (`app_key`,`last_seen_at`),
  KEY `idx_mobile_app_version` (`app_key`,`version_code`,`version_name`),
  KEY `idx_mobile_app_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mobile_app_notices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `mobile_app_notices` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `app_key` varchar(40) NOT NULL DEFAULT 'all',
  `title` varchar(160) NOT NULL DEFAULT 'Platform Announcement',
  `message` text NOT NULL,
  `severity` varchar(24) NOT NULL DEFAULT 'info',
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_mobile_app_notices_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mobile_app_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `mobile_app_settings` (
  `id` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `telemetry_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `active_window_minutes` int(11) NOT NULL DEFAULT 15,
  `stale_device_days` int(11) NOT NULL DEFAULT 90,
  `check_interval_minutes` int(11) NOT NULL DEFAULT 30,
  `default_download_base_url` varchar(255) NOT NULL DEFAULT 'https://app.mugdho.net/downloads',
  `global_notice` varchar(500) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `network_devices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `network_devices` (
  `network_device_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `device_code` varchar(50) NOT NULL,
  `device_name` varchar(150) NOT NULL,
  `device_type` enum('router','switch','olt','access_point','firewall','other') NOT NULL DEFAULT 'router',
  `vendor` varchar(50) NOT NULL DEFAULT 'other',
  `status` enum('active','inactive','maintenance','offline','decommissioned','auth_failed') NOT NULL DEFAULT 'active',
  `connection_mode` enum('direct','vpn_tunnel') NOT NULL DEFAULT 'direct',
  `parent_router_id` bigint(20) unsigned DEFAULT NULL,
  `target_lan_ip` varchar(45) DEFAULT NULL,
  `target_lan_port` int(11) DEFAULT NULL,
  `management_ip` varchar(45) DEFAULT NULL,
  `vpn_ip` varchar(45) DEFAULT NULL,
  `vpn_username` varchar(100) DEFAULT NULL,
  `vpn_password` varchar(255) DEFAULT NULL,
  `dns_name` varchar(255) DEFAULT NULL,
  `management_port` int(11) NOT NULL DEFAULT 8728,
  `winbox_port` int(11) DEFAULT 8291,
  `remote_winbox_port` int(11) DEFAULT NULL,
  `web_port` int(11) DEFAULT 80,
  `api_type` varchar(20) DEFAULT NULL,
  `api_username` varchar(100) DEFAULT NULL,
  `api_password` varchar(255) DEFAULT NULL,
  `snmp_community` varchar(100) DEFAULT 'public',
  `snmp_port` int(11) DEFAULT 161,
  `pon_type` enum('gpon','epon','xgs-pon') DEFAULT 'gpon',
  `total_pon_ports` int(11) DEFAULT 8,
  `is_production` tinyint(1) NOT NULL DEFAULT 1,
  `custom_ping_interval` int(11) DEFAULT 10,
  `last_sync_at` datetime DEFAULT NULL,
  `telemetry` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`telemetry`)),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `syslog_token` varchar(64) DEFAULT NULL,
  `noc_station_id` bigint(20) unsigned DEFAULT NULL,
  `latitude` decimal(10,8) DEFAULT NULL,
  `longitude` decimal(11,8) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `auto_mac_bind` tinyint(1) NOT NULL DEFAULT 0,
  `hotspot_configured` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`network_device_id`),
  UNIQUE KEY `uq_device_code` (`device_code`),
  UNIQUE KEY `syslog_token` (`syslog_token`),
  UNIQUE KEY `uq_network_devices_vpn_ip` (`vpn_ip`),
  KEY `idx_devices_tenant` (`tenant_id`),
  KEY `idx_devices_status` (`status`),
  KEY `idx_nd_tenant_type_status` (`tenant_id`,`device_type`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `olt_cron_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `olt_cron_runs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned DEFAULT NULL,
  `trigger_type` enum('scheduled','manual','api') NOT NULL DEFAULT 'scheduled',
  `status` enum('running','completed','failed') NOT NULL DEFAULT 'running',
  `total_olts` int(11) NOT NULL DEFAULT 0,
  `synced_olts` int(11) NOT NULL DEFAULT 0,
  `failed_olts` int(11) NOT NULL DEFAULT 0,
  `skipped_olts` int(11) NOT NULL DEFAULT 0,
  `total_onus` int(11) NOT NULL DEFAULT 0,
  `online_onus` int(11) NOT NULL DEFAULT 0,
  `offline_onus` int(11) NOT NULL DEFAULT 0,
  `duration_ms` int(11) NOT NULL DEFAULT 0,
  `error_summary` text DEFAULT NULL,
  `started_at` datetime NOT NULL,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_olt_cron_tenant` (`tenant_id`),
  KEY `idx_olt_cron_status` (`status`),
  KEY `idx_olt_cron_started` (`started_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `olt_onu_laser_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `olt_onu_laser_history` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL,
  `pon_port` int(11) NOT NULL DEFAULT 1,
  `mac_address` varchar(30) NOT NULL,
  `rx_power_dbm` decimal(5,2) DEFAULT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'online',
  `recorded_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_laser_hist_lookup` (`tenant_id`,`network_device_id`,`mac_address`,`recorded_at`),
  KEY `idx_laser_hist_mac_time` (`tenant_id`,`mac_address`,`recorded_at`),
  KEY `idx_laser_hist_recorded` (`recorded_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `olt_onus`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `olt_onus` (
  `onu_record_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL,
  `pon_port` int(11) NOT NULL DEFAULT 1,
  `pon_port_name` varchar(20) NOT NULL DEFAULT 'PON1',
  `onu_id` varchar(50) NOT NULL,
  `mac_address` varchar(30) NOT NULL,
  `router_mac` varchar(30) DEFAULT NULL,
  `vlan_id` int(11) DEFAULT NULL,
  `pppoe_username` varchar(100) DEFAULT NULL,
  `rx_power_dbm` decimal(5,2) DEFAULT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'online',
  `uptime` varchar(60) DEFAULT NULL,
  `last_sync_at` datetime NOT NULL DEFAULT current_timestamp(),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`onu_record_id`),
  UNIQUE KEY `uq_olt_onu` (`tenant_id`,`network_device_id`,`mac_address`),
  KEY `idx_olt_mac` (`mac_address`),
  KEY `idx_olt_device` (`network_device_id`),
  KEY `idx_olt_tenant_status` (`tenant_id`,`status`),
  KEY `idx_olt_tenant_pppoe` (`tenant_id`,`pppoe_username`),
  KEY `idx_olt_dev_status` (`network_device_id`,`status`),
  KEY `idx_olt_router_mac` (`router_mac`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `payment_gateway_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `payment_gateway_settings` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `gateway` varchar(50) NOT NULL,
  `app_key` varchar(255) DEFAULT NULL,
  `app_secret` varchar(255) DEFAULT NULL,
  `username` varchar(100) DEFAULT NULL,
  `password` varchar(255) DEFAULT NULL,
  `is_sandbox` tinyint(1) NOT NULL DEFAULT 1,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `api_context_root` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_tenant_gateway` (`tenant_id`,`gateway`),
  KEY `idx_pgw_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `payment_intents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `payment_intents` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `invoice_id` bigint(20) unsigned DEFAULT NULL,
  `amount` decimal(15,2) NOT NULL,
  `gateway` varchar(50) NOT NULL,
  `gateway_payment_id` varchar(150) DEFAULT NULL,
  `transaction_ref` varchar(100) DEFAULT NULL,
  `status` enum('initiated','completed','failed','cancelled') NOT NULL DEFAULT 'initiated',
  `metadata` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_pi_tenant` (`tenant_id`),
  KEY `idx_pi_gpid` (`gateway_payment_id`),
  KEY `idx_pi_ref` (`transaction_ref`),
  KEY `idx_pi_tenant_status_created` (`tenant_id`,`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `pending_pppoe_renames`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `pending_pppoe_renames` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `network_device_id` bigint(20) unsigned NOT NULL DEFAULT 0,
  `old_username` varchar(100) NOT NULL,
  `new_username` varchar(100) NOT NULL,
  `last_error` varchar(255) DEFAULT NULL,
  `attempts` int(10) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ppr_cust` (`customer_id`),
  KEY `idx_ppr_tenant_dev` (`tenant_id`,`network_device_id`),
  KEY `idx_ppr_tenant_old` (`tenant_id`,`old_username`),
  KEY `idx_ppr_tenant_new` (`tenant_id`,`new_username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `pending_router_cutoffs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `pending_router_cutoffs` (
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
  KEY `idx_prc_tenant_dev` (`tenant_id`,`network_device_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `permissions` (
  `permission_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `permission_code` varchar(50) NOT NULL,
  `name` varchar(100) NOT NULL,
  `category` varchar(50) NOT NULL DEFAULT 'general',
  `description` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`permission_id`),
  UNIQUE KEY `permission_code` (`permission_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `pppoe_connection_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `pppoe_connection_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `router_id` bigint(20) unsigned NOT NULL DEFAULT 0,
  `username` varchar(100) NOT NULL,
  `event_type` enum('connected','disconnected','auth_failed','info') NOT NULL,
  `assigned_ip` varchar(45) DEFAULT NULL,
  `caller_mac` varchar(20) DEFAULT NULL,
  `interface_name` varchar(100) DEFAULT NULL,
  `session_time_seconds` int(10) unsigned DEFAULT NULL,
  `bytes_uploaded` bigint(20) unsigned DEFAULT NULL,
  `bytes_downloaded` bigint(20) unsigned DEFAULT NULL,
  `disconnect_reason` varchar(255) DEFAULT NULL,
  `raw_message` varchar(500) DEFAULT NULL,
  `logged_at` datetime NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`,`logged_at`),
  KEY `idx_tenant_logged` (`tenant_id`,`logged_at`),
  KEY `idx_tenant_user_logged` (`tenant_id`,`username`,`logged_at`),
  KEY `idx_tenant_router_logged` (`tenant_id`,`router_id`,`logged_at`),
  KEY `idx_tenant_event_logged` (`tenant_id`,`event_type`,`logged_at`),
  KEY `idx_caller_mac` (`caller_mac`),
  KEY `idx_assigned_ip` (`assigned_ip`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `remote_router_sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `remote_router_sessions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `session_uid` varchar(64) NOT NULL,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `requested_by_user_id` bigint(20) unsigned NOT NULL,
  `requested_by_name` varchar(120) DEFAULT NULL,
  `requested_by_role` varchar(50) DEFAULT NULL,
  `status` enum('requested','approved','connected','verified','closed','expired') NOT NULL DEFAULT 'requested',
  `pairing_code_hash` varchar(128) DEFAULT NULL,
  `pairing_code_plain` varchar(12) DEFAULT NULL,
  `tunnel_token` varchar(96) NOT NULL,
  `relay_token` varchar(96) DEFAULT NULL,
  `router_ip` varchar(45) DEFAULT NULL,
  `router_port` smallint(5) unsigned NOT NULL DEFAULT 80,
  `router_scheme` varchar(10) NOT NULL DEFAULT 'http',
  `wifi_ssid` varchar(120) DEFAULT NULL,
  `device_name` varchar(120) DEFAULT NULL,
  `failed_attempts` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `bytes_in` bigint(20) unsigned NOT NULL DEFAULT 0,
  `bytes_out` bigint(20) unsigned NOT NULL DEFAULT 0,
  `requested_at` datetime NOT NULL DEFAULT current_timestamp(),
  `approved_at` datetime DEFAULT NULL,
  `verified_at` datetime DEFAULT NULL,
  `closed_at` datetime DEFAULT NULL,
  `expires_at` datetime NOT NULL,
  `last_seen_at` datetime DEFAULT NULL,
  `closed_reason` varchar(120) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rr_session_uid` (`session_uid`),
  UNIQUE KEY `uq_rr_relay_token` (`relay_token`),
  KEY `idx_rr_customer_status` (`tenant_id`,`customer_id`,`status`,`expires_at`),
  KEY `idx_rr_expires` (`status`,`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `reseller_ledger`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `reseller_ledger` (
  `ledger_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `debit` decimal(15,2) NOT NULL DEFAULT 0.00,
  `credit` decimal(15,2) NOT NULL DEFAULT 0.00,
  `reference_type` varchar(50) DEFAULT NULL,
  `reference_id` varchar(100) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`ledger_id`),
  KEY `idx_ledger_tenant_user` (`tenant_id`,`user_id`),
  KEY `idx_rl_tenant_user_id` (`tenant_id`,`user_id`,`ledger_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `reseller_plan_permission`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `reseller_plan_permission` (
  `tenant_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `access_profile_id` bigint(20) unsigned NOT NULL,
  `sell_price` decimal(10,2) NOT NULL DEFAULT 0.00,
  `pop_profit` decimal(10,2) NOT NULL DEFAULT 0.00,
  `pop_profit_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `is_allowed` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`tenant_id`,`user_id`,`access_profile_id`),
  KEY `idx_rpp_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `reseller_zone_permission`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `reseller_zone_permission` (
  `tenant_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `service_area_id` bigint(20) unsigned NOT NULL,
  `is_allowed` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`tenant_id`,`user_id`,`service_area_id`),
  KEY `idx_rzp_user` (`user_id`),
  KEY `idx_rzp_area` (`service_area_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `roles` (
  `role_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `role_code` varchar(50) NOT NULL,
  `role_name` varchar(100) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `role_level` int(11) NOT NULL DEFAULT 50,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`role_id`),
  UNIQUE KEY `role_code` (`role_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `router_tamper_alerts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `router_tamper_alerts` (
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
  KEY `idx_rta_tenant_status` (`tenant_id`,`status`,`last_detected_at`),
  KEY `idx_rta_cust` (`customer_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `router_user_audits`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `router_user_audits` (
  `network_device_id` bigint(20) unsigned NOT NULL,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `router_total_users` int(10) unsigned NOT NULL DEFAULT 0,
  `software_users` int(10) unsigned NOT NULL DEFAULT 0,
  `missing_users_count` int(10) unsigned NOT NULL DEFAULT 0,
  `audited_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`network_device_id`),
  KEY `idx_rua_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saas_expenses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `saas_expenses` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `title` varchar(200) NOT NULL,
  `category` enum('server','sms_vendor','gateway_fee','marketing','salary','other') NOT NULL DEFAULT 'other',
  `amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `expense_date` date NOT NULL,
  `reference` varchar(120) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_se_date` (`expense_date`),
  KEY `idx_se_cat` (`category`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saas_invoices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `saas_invoices` (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saas_package_upgrade_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `saas_package_upgrade_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `from_package_id` bigint(20) unsigned DEFAULT NULL,
  `from_package_name` varchar(150) NOT NULL,
  `from_max_customers` int(11) NOT NULL DEFAULT 0,
  `from_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `to_package_id` bigint(20) unsigned NOT NULL,
  `to_package_name` varchar(150) NOT NULL,
  `to_max_customers` int(11) NOT NULL DEFAULT 0,
  `to_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `active_customers_count` int(11) NOT NULL DEFAULT 0,
  `billing_cycle` varchar(20) NOT NULL DEFAULT 'monthly',
  `trigger_source` varchar(64) NOT NULL DEFAULT 'customer_activation',
  `triggered_by_user_id` bigint(20) unsigned DEFAULT NULL,
  `isp_notified_read` tinyint(1) NOT NULL DEFAULT 0,
  `saas_notified_read` tinyint(1) NOT NULL DEFAULT 0,
  `effective_note` varchar(255) NOT NULL DEFAULT 'New package price applies from your next billing cycle.',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_saas_upg_tenant` (`tenant_id`,`created_at`),
  KEY `idx_saas_upg_isp_read` (`tenant_id`,`isp_notified_read`),
  KEY `idx_saas_upg_saas_read` (`saas_notified_read`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saas_packages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `saas_packages` (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saas_whatsapp_config`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `saas_whatsapp_config` (
  `id` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `is_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `gateway_driver` enum('standard','extended') NOT NULL DEFAULT 'standard',
  `gateway_url_enc` text DEFAULT NULL,
  `gateway_api_key_enc` text DEFAULT NULL,
  `master_session_name` varchar(64) NOT NULL DEFAULT 'mugdho_master_noc',
  `master_status` enum('disconnected','pending_qr','connected') NOT NULL DEFAULT 'disconnected',
  `master_phone` varchar(32) DEFAULT NULL,
  `device_alerts_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `debounce_failures` tinyint(3) unsigned NOT NULL DEFAULT 2,
  `alert_cooldown_minutes` smallint(5) unsigned NOT NULL DEFAULT 15,
  `send_recovery_alert` tinyint(1) NOT NULL DEFAULT 1,
  `anti_ban_min_delay_sec` tinyint(3) unsigned NOT NULL DEFAULT 5,
  `anti_ban_max_delay_sec` tinyint(3) unsigned NOT NULL DEFAULT 12,
  `default_daily_limit` int(11) NOT NULL DEFAULT 250,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saas_whatsapp_tenant_groups`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `saas_whatsapp_tenant_groups` (
  `tenant_id` bigint(20) unsigned NOT NULL,
  `group_id` varchar(160) NOT NULL DEFAULT '',
  `group_name` varchar(191) NOT NULL DEFAULT '',
  `alerts_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `notify_router_down` tinyint(1) NOT NULL DEFAULT 1,
  `notify_olt_down` tinyint(1) NOT NULL DEFAULT 1,
  `notify_recovery` tinyint(1) NOT NULL DEFAULT 1,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `service_areas`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_areas` (
  `service_area_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`service_area_id`),
  KEY `idx_area_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sms_credit_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `sms_credit_transactions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `txn_type` enum('topup','sms_deduct','refund','admin_adjust') NOT NULL,
  `amount` decimal(12,4) NOT NULL DEFAULT 0.0000,
  `sms_count` int(11) NOT NULL DEFAULT 0,
  `rate_per_sms` decimal(8,4) NOT NULL DEFAULT 0.0000,
  `balance_before` decimal(12,2) NOT NULL DEFAULT 0.00,
  `balance_after` decimal(12,2) NOT NULL DEFAULT 0.00,
  `reference` varchar(150) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_sct_tenant` (`tenant_id`),
  KEY `idx_sct_type` (`txn_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sms_gateway_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `sms_gateway_settings` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `provider` varchar(50) NOT NULL DEFAULT 'mim_sms',
  `api_username` varchar(255) DEFAULT NULL,
  `api_key` varchar(255) DEFAULT NULL,
  `sender_id` varchar(100) DEFAULT NULL,
  `balance` decimal(10,2) NOT NULL DEFAULT 0.00,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_sms_gw_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sms_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `sms_log` (
  `sms_log_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `provider_name` varchar(100) NOT NULL,
  `to_number` varchar(20) NOT NULL,
  `message` text NOT NULL,
  `status` varchar(20) NOT NULL,
  `sms_type` varchar(50) DEFAULT NULL,
  `trxn_id` varchar(100) DEFAULT NULL,
  `error_message` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`sms_log_id`),
  KEY `idx_sms_log_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sms_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `sms_templates` (
  `sms_template_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `template_key` varchar(80) NOT NULL,
  `is_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `body` text NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`sms_template_id`),
  UNIQUE KEY `uk_tenant_tpl_key` (`tenant_id`,`template_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sub_areas`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `sub_areas` (
  `sub_area_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `service_area_id` bigint(20) unsigned NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`sub_area_id`),
  KEY `idx_subarea_tenant` (`tenant_id`),
  KEY `idx_subarea_area` (`service_area_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tenant_limits`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `tenant_limits` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `max_customers` int(11) NOT NULL DEFAULT 5000,
  `max_routers` int(11) NOT NULL DEFAULT 10,
  `max_olts` int(11) DEFAULT NULL,
  `max_resellers` int(11) NOT NULL DEFAULT 50,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `tenant_id` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tenant_sequences`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `tenant_sequences` (
  `tenant_id` bigint(20) unsigned NOT NULL,
  `sequence_type` varchar(50) NOT NULL DEFAULT 'customer',
  `current_value` bigint(20) unsigned NOT NULL DEFAULT 0,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`tenant_id`,`sequence_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tenant_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `tenant_settings` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tenant_setting` (`tenant_id`,`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tenant_whatsapp_configs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `tenant_whatsapp_configs` (
  `tenant_id` bigint(20) unsigned NOT NULL,
  `delivery_mode` enum('disabled','qr_own','cloud_api') NOT NULL DEFAULT 'disabled',
  `qr_session_key` varchar(80) NOT NULL DEFAULT '',
  `qr_status` enum('disconnected','pending_qr','connected') NOT NULL DEFAULT 'disconnected',
  `qr_phone` varchar(32) DEFAULT NULL,
  `cloud_phone_number_id` varchar(120) DEFAULT NULL,
  `cloud_business_account_id` varchar(120) DEFAULT NULL,
  `cloud_access_token_enc` text DEFAULT NULL,
  `auto_notify_billing_reminder` tinyint(1) NOT NULL DEFAULT 1,
  `auto_notify_payment_receipt` tinyint(1) NOT NULL DEFAULT 1,
  `auto_notify_expiry_cutoff` tinyint(1) NOT NULL DEFAULT 1,
  `daily_limit` int(11) NOT NULL DEFAULT 250,
  `sent_today` int(11) NOT NULL DEFAULT 0,
  `sent_today_date` date DEFAULT NULL,
  `tpl_billing_reminder` text DEFAULT NULL,
  `tpl_payment_receipt` text DEFAULT NULL,
  `tpl_expiry_cutoff` text DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tenants`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `tenants` (
  `tenant_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_code` varchar(50) NOT NULL,
  `tenant_name` varchar(255) NOT NULL,
  `tenant_slug` varchar(100) NOT NULL,
  `business_email` varchar(255) NOT NULL,
  `business_phone` varchar(20) DEFAULT NULL,
  `support_phone` varchar(50) DEFAULT NULL,
  `business_address` text DEFAULT NULL,
  `logo_url` varchar(255) DEFAULT NULL,
  `country_code` char(2) NOT NULL DEFAULT 'BD',
  `timezone` varchar(50) NOT NULL DEFAULT 'Asia/Dhaka',
  `currency_code` char(3) NOT NULL DEFAULT 'BDT',
  `tax_identifier` varchar(100) DEFAULT NULL,
  `business_registration_number` varchar(100) DEFAULT NULL,
  `status` enum('active','suspended','trial','expired','terminated') NOT NULL DEFAULT 'active',
  `saas_package_id` bigint(20) unsigned DEFAULT NULL,
  `gateway_mode` enum('own','global') NOT NULL DEFAULT 'own',
  `global_gateway_fee_pct` decimal(5,2) DEFAULT NULL,
  `sms_mode` enum('own','global') NOT NULL DEFAULT 'own',
  `sms_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `sms_rate_per_sms` decimal(8,4) DEFAULT NULL,
  `trial_ends_at` datetime DEFAULT NULL,
  `next_billing_date` date DEFAULT NULL,
  `grace_days` int(11) NOT NULL DEFAULT 5,
  `activated_at` datetime DEFAULT NULL,
  `suspended_at` datetime DEFAULT NULL,
  `terminated_at` datetime DEFAULT NULL,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `log_storage_mode` enum('short_term_redis','long_term_victoria','disabled') NOT NULL DEFAULT 'short_term_redis',
  `log_retention_days` int(10) unsigned NOT NULL DEFAULT 1,
  `max_live_logs` int(10) unsigned NOT NULL DEFAULT 1000,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `pppoe_sync_mode` enum('polling_5m','syslog_hybrid') NOT NULL DEFAULT 'polling_5m',
  `logo_dark_url` varchar(255) DEFAULT NULL,
  `logo_invoice_url` varchar(255) DEFAULT NULL,
  `logo_hotspot_url` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`tenant_id`),
  UNIQUE KEY `tenant_code` (`tenant_code`),
  UNIQUE KEY `tenant_slug` (`tenant_slug`),
  UNIQUE KEY `business_email` (`business_email`),
  KEY `idx_tenant_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tier_packages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `tier_packages` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `package_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `assigned_by` bigint(20) unsigned NOT NULL,
  `cost_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `commission_rate` decimal(5,2) NOT NULL DEFAULT 0.00,
  `retail_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `is_allowed` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_tier_pkg` (`tenant_id`,`user_id`,`package_id`),
  KEY `idx_tp_user` (`user_id`),
  KEY `idx_tp_pkg` (`package_id`),
  KEY `idx_tp_assigned_by` (`assigned_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `transactions` (
  `transaction_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `transaction_ref` varchar(120) NOT NULL,
  `transaction_type` varchar(50) NOT NULL DEFAULT 'GATEWAY_PAYMENT',
  `amount` decimal(15,2) NOT NULL,
  `method` varchar(30) DEFAULT 'cash',
  `initiator_user_id` bigint(20) unsigned DEFAULT NULL,
  `initiator_role` varchar(50) DEFAULT NULL,
  `collector_user_id` bigint(20) unsigned DEFAULT NULL,
  `running_balance_after_transaction` decimal(15,2) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`transaction_id`),
  KEY `idx_trx_tenant` (`tenant_id`),
  KEY `idx_trx_customer` (`customer_id`),
  KEY `idx_trx_tenant_created` (`tenant_id`,`created_at`),
  KEY `idx_trx_tenant_cust_id` (`tenant_id`,`customer_id`,`transaction_id`),
  KEY `idx_trx_cust_amt_id` (`customer_id`,`amount`,`transaction_id`),
  KEY `idx_trx_ref` (`transaction_ref`),
  KEY `idx_trx_tenant_ref_type` (`tenant_id`,`transaction_ref`,`transaction_type`),
  KEY `idx_trx_tenant_type_created` (`tenant_id`,`transaction_type`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_permissions` (
  `user_id` bigint(20) unsigned NOT NULL,
  `permission_id` bigint(20) unsigned NOT NULL,
  `granted` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`user_id`,`permission_id`),
  KEY `idx_up_perm` (`permission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `user_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned DEFAULT NULL,
  `email` varchar(255) NOT NULL,
  `username` varchar(100) DEFAULT NULL,
  `password_hash` varchar(255) NOT NULL,
  `password_changed_at` datetime DEFAULT NULL,
  `must_change_password` tinyint(1) NOT NULL DEFAULT 0,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `phone` varchar(20) DEFAULT NULL,
  `avatar_url` varchar(500) DEFAULT NULL,
  `status` enum('active','inactive','suspended','pending_verification','locked') NOT NULL DEFAULT 'active',
  `email_verified` tinyint(1) NOT NULL DEFAULT 1,
  `email_verified_at` datetime DEFAULT NULL,
  `email_verification_token` varchar(255) DEFAULT NULL,
  `email_verification_expires_at` datetime DEFAULT NULL,
  `password_reset_token` varchar(255) DEFAULT NULL,
  `password_reset_expires_at` datetime DEFAULT NULL,
  `two_factor_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `two_factor_secret` varchar(255) DEFAULT NULL,
  `failed_login_attempts` int(10) unsigned NOT NULL DEFAULT 0,
  `locked_until` datetime DEFAULT NULL,
  `last_login_at` datetime DEFAULT NULL,
  `last_login_ip` varchar(45) DEFAULT NULL,
  `concurrent_sessions_allowed` int(10) unsigned NOT NULL DEFAULT 5,
  `language_code` char(2) NOT NULL DEFAULT 'en',
  `timezone` varchar(50) NOT NULL DEFAULT 'Asia/Dhaka',
  `parent_id` bigint(20) unsigned DEFAULT NULL,
  `hierarchy_path` varchar(255) NOT NULL DEFAULT '/',
  `role` varchar(50) DEFAULT NULL,
  `role_level` int(11) DEFAULT 100,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `notes` text DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `deleted_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`user_id`),
  KEY `idx_users_tenant` (`tenant_id`),
  KEY `idx_users_email` (`email`),
  KEY `idx_users_parent` (`parent_id`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_hierarchy_path` (`hierarchy_path`),
  KEY `idx_users_tenant_hierarchy` (`tenant_id`,`hierarchy_path`),
  KEY `idx_users_tenant_role` (`tenant_id`,`role`),
  KEY `idx_users_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wallet_ledger`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallet_ledger` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `wallet_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `txn_group_id` varchar(64) NOT NULL,
  `type` enum('credit','debit') NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `opening_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `closing_balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `purpose` enum('customer_payment','commission_margin','wallet_recharge','package_deduction') NOT NULL,
  `source_customer_id` bigint(20) unsigned DEFAULT NULL,
  `invoice_id` bigint(20) unsigned DEFAULT NULL,
  `description` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_wl_user_created` (`user_id`,`created_at`),
  KEY `idx_wl_txn_group` (`txn_group_id`),
  KEY `idx_wl_wallet` (`wallet_id`),
  KEY `idx_wl_tenant` (`tenant_id`),
  KEY `idx_wl_purpose` (`purpose`),
  KEY `idx_wl_customer` (`source_customer_id`),
  KEY `idx_wl_invoice` (`invoice_id`),
  KEY `idx_wl_tenant_created` (`tenant_id`,`created_at`),
  KEY `idx_wl_tenant_user_created` (`tenant_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wallet_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallet_transactions` (
  `transaction_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `wallet_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `type` enum('credit','debit') NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `balance_before` decimal(15,2) NOT NULL DEFAULT 0.00,
  `balance_after` decimal(15,2) NOT NULL DEFAULT 0.00,
  `reference_type` varchar(50) NOT NULL,
  `reference_id` varchar(100) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`transaction_id`),
  KEY `idx_wt_wallet` (`wallet_id`),
  KEY `idx_wt_user` (`user_id`),
  KEY `idx_wt_ref` (`reference_type`,`reference_id`),
  KEY `idx_wt_created` (`created_at`),
  KEY `idx_wt_tenant_user_created` (`tenant_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wallets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallets` (
  `wallet_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `balance` decimal(15,2) NOT NULL DEFAULT 0.00,
  `currency` varchar(10) NOT NULL DEFAULT 'BDT',
  `status` enum('active','frozen','closed') NOT NULL DEFAULT 'active',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`wallet_id`),
  UNIQUE KEY `user_id` (`user_id`),
  KEY `idx_wallets_tenant` (`tenant_id`),
  KEY `idx_wallets_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `webhook_events_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `webhook_events_log` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL DEFAULT 0,
  `provider` varchar(32) NOT NULL DEFAULT 'bkash_sns',
  `message_type` varchar(50) NOT NULL,
  `message_id` varchar(120) DEFAULT NULL,
  `topic_arn` varchar(255) DEFAULT NULL,
  `trx_id` varchar(80) DEFAULT NULL,
  `amount` decimal(12,2) DEFAULT NULL,
  `debit_msisdn` varchar(32) DEFAULT NULL,
  `credit_short_code` varchar(32) DEFAULT NULL,
  `reference` varchar(160) DEFAULT NULL,
  `signature_verified` tinyint(1) NOT NULL DEFAULT 0,
  `processing_status` varchar(50) NOT NULL DEFAULT 'received',
  `subscribe_confirmed` tinyint(1) NOT NULL DEFAULT 0,
  `raw_payload` longtext DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_wel_tenant_created` (`tenant_id`,`created_at`),
  KEY `idx_wel_trx` (`trx_id`),
  KEY `idx_wel_msg_id` (`message_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `whatsapp_message_queue`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `whatsapp_message_queue` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint(20) unsigned NOT NULL DEFAULT 0,
  `channel_scope` enum('master_noc','tenant_customer') NOT NULL DEFAULT 'tenant_customer',
  `recipient` varchar(160) NOT NULL,
  `recipient_name` varchar(160) DEFAULT NULL,
  `message_type` varchar(40) NOT NULL DEFAULT 'manual',
  `message_body` text NOT NULL,
  `status` enum('queued','processing','sent','failed','skipped') NOT NULL DEFAULT 'queued',
  `attempts` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `error_reason` varchar(255) DEFAULT NULL,
  `scheduled_after` datetime NOT NULL DEFAULT current_timestamp(),
  `sent_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_wa_queue_poll` (`status`,`channel_scope`,`scheduled_after`),
  KEY `idx_wa_queue_tenant` (`tenant_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*M!100616 SET NOTE_VERBOSITY=@OLD_NOTE_VERBOSITY */;

