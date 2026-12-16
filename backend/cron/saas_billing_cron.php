<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
/**
 * Mugdho ISP SaaS - Automated Subscription Billing, Reminders & Suspension Cron
 * Run daily via cron: php backend/cron/saas_billing_cron.php
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../controllers/SaaSPlatformBillingController.php';

try {
    $db = Database::getConnection();
    $summary = SaaSPlatformBillingController::executeAutoBillingCycle($db);
    echo json_encode(['success' => true, 'summary' => $summary], JSON_PRETTY_PRINT) . PHP_EOL;
} catch (Throwable $e) {
    error_log('saas_billing_cron error: ' . $e->getMessage());
    fwrite(STDERR, 'Error: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
