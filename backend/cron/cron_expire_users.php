<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}
/**
 * Cron Expire Users - Wrapper for expire_worker.php
 */
require_once __DIR__ . '/expire_worker.php';

