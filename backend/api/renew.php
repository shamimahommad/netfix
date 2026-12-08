<?php
/**
 * Mugdho ISP SaaS - Standalone Renew / Topup API Endpoint
 * Delegates directly to BillingController::renew() so server-side pricing,
 * package permissions, IDOR guards, wallet cascade, and MikroTik sync remain unified.
 * Endpoint: POST /api/renew.php
 */

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Content-Type: application/json; charset=utf-8');
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

require_once __DIR__ . '/../controllers/BillingController.php';
BillingController::renew();


