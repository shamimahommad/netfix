-- Mugdho ISP SaaS - Multi-Tenant Performance Composite Index Migration
-- Idempotent index additions tailored for high-concurrency MySQL/InnoDB queries.
-- Note: Database::ensureTables() also checks information_schema.STATISTICS and applies these automatically.

ALTER TABLE `customers`
  ADD INDEX `idx_cust_tenant_status` (`tenant_id`, `status`),
  ADD INDEX `idx_cust_tenant_billing` (`tenant_id`, `billing_status`),
  ADD INDEX `idx_cust_tenant_phone` (`tenant_id`, `phone`),
  ADD INDEX `idx_cust_tenant_created` (`tenant_id`, `created_at`),
  ADD INDEX `idx_cust_login_user` (`login_user_id`);

ALTER TABLE `customer_network_accounts`
  ADD INDEX `idx_net_acct_tenant_online` (`tenant_id`, `is_online`),
  ADD INDEX `idx_net_acct_tenant_user` (`tenant_id`, `username`),
  ADD INDEX `idx_net_acct_tenant_cust` (`tenant_id`, `customer_id`),
  ADD INDEX `idx_net_acct_dev_online` (`tenant_id`, `network_device_id`, `is_online`),
  ADD INDEX `idx_net_acct_dev_user` (`network_device_id`, `username`);

ALTER TABLE `customer_services`
  ADD INDEX `idx_cs_tenant_expires` (`tenant_id`, `expires_at`),
  ADD INDEX `idx_cs_tenant_status_expires` (`tenant_id`, `status`, `expires_at`),
  ADD INDEX `idx_cs_tenant_cust_status` (`tenant_id`, `customer_id`, `status`),
  ADD INDEX `idx_cs_dev_profile` (`network_device_id`, `access_profile_id`);

ALTER TABLE `invoices`
  ADD INDEX `idx_inv_tenant_status_created` (`tenant_id`, `status`, `created_at`),
  ADD INDEX `idx_inv_tenant_cust_id` (`tenant_id`, `customer_id`, `invoice_id`),
  ADD INDEX `idx_inv_cust_status_inv` (`customer_id`, `status`, `invoice_id`),
  ADD INDEX `idx_inv_tenant_paid_at` (`tenant_id`, `paid_at`),
  ADD INDEX `idx_inv_tenant_due_status` (`tenant_id`, `due_date`, `status`);

ALTER TABLE `transactions`
  ADD INDEX `idx_trx_tenant_created` (`tenant_id`, `created_at`),
  ADD INDEX `idx_trx_tenant_cust_id` (`tenant_id`, `customer_id`, `transaction_id`),
  ADD INDEX `idx_trx_cust_amt_id` (`customer_id`, `amount`, `transaction_id`),
  ADD INDEX `idx_trx_ref` (`transaction_ref`);

ALTER TABLE `wallet_ledger`
  ADD INDEX `idx_wl_tenant_created` (`tenant_id`, `created_at`),
  ADD INDEX `idx_wl_tenant_user_created` (`tenant_id`, `user_id`, `created_at`);

ALTER TABLE `reseller_ledger`
  ADD INDEX `idx_rl_tenant_user_id` (`tenant_id`, `user_id`, `ledger_id`);

ALTER TABLE `olt_onus`
  ADD INDEX `idx_olt_tenant_status` (`tenant_id`, `status`),
  ADD INDEX `idx_olt_tenant_pppoe` (`tenant_id`, `pppoe_username`),
  ADD INDEX `idx_olt_dev_status` (`network_device_id`, `status`),
  ADD INDEX `idx_olt_router_mac` (`router_mac`);

ALTER TABLE `network_devices`
  ADD INDEX `idx_nd_tenant_type_status` (`tenant_id`, `device_type`, `status`);

ALTER TABLE `access_profiles`
  ADD INDEX `idx_ap_tenant_proto_status` (`tenant_id`, `protocol`, `status`);

ALTER TABLE `activity_logs`
  ADD INDEX `idx_act_tenant_user_id` (`tenant_id`, `user_id`, `id`);
