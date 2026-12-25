<?php
/**
 * Mugdho ISP SaaS - Company Profile Controller
 * Manages ISP Company Setup: Name, Email, Owner Phone, Support Phone, Address & Logo Upload
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/AuthMiddleware.php';

class CompanyProfileController {
    private const LOGO_SLOTS = [
        'logo'         => 'logo_url',
        'logo_dark'    => 'logo_dark_url',
        'logo_invoice' => 'logo_invoice_url',
        'logo_hotspot' => 'logo_hotspot_url',
    ];

    /**
     * Guarantee all multi-variant logo columns exist on tenants table (self-healing).
     */
    public static function ensureLogoColumns(PDO $db): void {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        foreach (array_values(self::LOGO_SLOTS) as $col) {
            try {
                Database::ensureColumn($db, 'tenants', $col, 'VARCHAR(255) DEFAULT NULL');
            } catch (\Throwable $ignore) {}
        }
    }

    private static function formatProfileResponse(array $tenant, bool $canEditName): array {
        return [
            'tenant_id' => (string)$tenant['tenant_id'],
            'tenant_code' => $tenant['tenant_code'],
            'company_name' => $tenant['tenant_name'] ?? '',
            'company_email' => $tenant['business_email'] ?? '',
            'owner_phone' => $tenant['business_phone'] ?? '',
            'support_phone' => $tenant['support_phone'] ?? '',
            'address' => $tenant['business_address'] ?? '',
            'logo_url' => $tenant['logo_url'] ?? null,
            'logo_dark_url' => $tenant['logo_dark_url'] ?? null,
            'logo_invoice_url' => $tenant['logo_invoice_url'] ?? null,
            'logo_hotspot_url' => $tenant['logo_hotspot_url'] ?? null,
            'can_edit_name' => $canEditName,
        ];
    }

    private static function removeLogoFileIfLocal(?string $url, string $uploadDir): void {
        $clean = trim((string)$url);
        if ($clean !== '' && str_contains($clean, '/uploads/logos/')) {
            $oldPath = $uploadDir . '/' . basename($clean);
            if (is_file($oldPath)) {
                @unlink($oldPath);
            }
        }
    }

    private static function storeImageBytes(int $tenantId, string $slotKey, string $bytes, string $uploadDir, array $allowedMimes, int $maxBytes): string {
        if (strlen($bytes) === 0 || strlen($bytes) > $maxBytes) {
            Response::error('Logo size exceeds limit! Maximum allowed is 300 KB.', 400);
        }
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $detectedMime = $finfo->buffer($bytes);
        if (!isset($allowedMimes[$detectedMime]) || @getimagesizefromstring($bytes) === false) {
            Response::error('Invalid image type. Allowed: PNG, JPG, WEBP, GIF.', 400);
        }
        $ext = $allowedMimes[$detectedMime];
        $filename = $slotKey . '_tenant_' . $tenantId . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
        if (file_put_contents($uploadDir . '/' . $filename, $bytes, LOCK_EX) === false) {
            Response::error('Failed to store uploaded logo.', 500);
        }
        return '/api/v1/uploads/logos/' . $filename;
    }

    /**
     * GET /company/profile
     * Fetch current tenant company setup details
     */
    public static function show(): void {
        $user = AuthMiddleware::requireStaffAuth();
        $db = Database::getConnection();
        self::ensureLogoColumns($db);

        $tenantId = AuthMiddleware::getTenantId();
        if (!$tenantId || (int)$tenantId <= 0) {
            Response::error('No ISP tenant context selected.', 400);
            return;
        }

        $stmt = $db->prepare("SELECT 
            tenant_id, tenant_code, tenant_name, business_email, 
            business_phone, support_phone, business_address,
            logo_url, logo_dark_url, logo_invoice_url, logo_hotspot_url
            FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $stmt->execute(['tid' => $tenantId]);
        $tenant = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$tenant) {
            Response::error('Company profile not found for tenant: ' . $tenantId, 404);
        }

        $isSuperAdmin = ($user['role'] === 'saas_admin' || ($user['user_type'] ?? '') === 'saas');

        Response::json([
            'success' => true,
            'data' => self::formatProfileResponse($tenant, $isSuperAdmin),
        ]);
    }

    /**
     * POST /company/profile or PUT /company/profile
     * Update company profile details and handle multi-variant logo uploads (max 300KB each)
     */
    public static function update(): void {
        $user = AuthMiddleware::requireAuth();
        $callerRole = strtolower(trim($user['role'] ?? ''));
        if (!in_array($callerRole, ['saas_admin', 'admin', 'isp_admin', 'tenant_admin', 'manager', 'super_admin'], true)) {
            Response::error('Access denied. Only administrators can update company profile.', 403);
            return;
        }
        $db = Database::getConnection();
        self::ensureLogoColumns($db);

        $tenantId = AuthMiddleware::getTenantId();
        if (!$tenantId || (int)$tenantId <= 0) {
            Response::error('No ISP tenant context selected.', 400);
            return;
        }

        $isSuperAdmin = ($user['role'] === 'saas_admin' || ($user['user_type'] ?? '') === 'saas');
        $input = !empty($_POST) ? $_POST : (json_decode(file_get_contents('php://input'), true) ?: []);

        $companyName = trim($input['company_name'] ?? $input['companyName'] ?? '');
        $companyEmail = trim($input['company_email'] ?? $input['companyEmail'] ?? '');
        $ownerPhone = trim($input['owner_phone'] ?? $input['ownerPhone'] ?? '');
        $supportPhone = trim($input['support_phone'] ?? $input['supportPhone'] ?? '');
        $address = trim($input['address'] ?? $input['business_address'] ?? $input['businessAddress'] ?? '');

        $currStmt = $db->prepare("SELECT * FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $currStmt->execute(['tid' => $tenantId]);
        $currTenant = $currStmt->fetch(PDO::FETCH_ASSOC);

        if (!$currTenant) {
            Response::error('Tenant not found', 404);
        }

        $uploadDir = __DIR__ . '/../uploads/logos';
        if (!is_dir($uploadDir)) {
            @mkdir($uploadDir, 0755, true);
        }

        $allowedMimes = [
            'image/png'  => 'png',
            'image/jpeg' => 'jpg',
            'image/webp' => 'webp',
            'image/gif'  => 'gif',
        ];
        $maxBytes = 300 * 1024; // 300 KB

        $updates = [];
        $params = ['tid' => $tenantId];

        foreach (self::LOGO_SLOTS as $slotKey => $column) {
            $removeFlag = !empty($input['remove_' . $slotKey]);
            $b64Key = $slotKey . '_data';
            $newUrl = null;
            $shouldClear = false;

            if (isset($_FILES[$slotKey]) && $_FILES[$slotKey]['error'] !== UPLOAD_ERR_NO_FILE) {
                if ($_FILES[$slotKey]['error'] !== UPLOAD_ERR_OK) {
                    Response::error('File upload failed.', 400);
                }
                $tmpName = $_FILES[$slotKey]['tmp_name'];
                if (!is_uploaded_file($tmpName)) {
                    Response::error('Invalid uploaded file.', 400);
                }
                $rawBytes = @file_get_contents($tmpName);
                if ($rawBytes === false) {
                    Response::error('Invalid image file.', 400);
                }
                $newUrl = self::storeImageBytes((int)$tenantId, $slotKey, $rawBytes, $uploadDir, $allowedMimes, $maxBytes);
            } elseif (!empty($input[$b64Key]) && str_starts_with((string)$input[$b64Key], 'data:image/')) {
                if (preg_match('#^data:image/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$#i', (string)$input[$b64Key], $matches)) {
                    $decoded = base64_decode($matches[2], true);
                    if ($decoded === false) {
                        Response::error('Invalid base64 image payload.', 400);
                    }
                    $newUrl = self::storeImageBytes((int)$tenantId, $slotKey, $decoded, $uploadDir, $allowedMimes, $maxBytes);
                } else {
                    Response::error('Invalid image format. Allowed: PNG, JPG, WEBP, GIF.', 400);
                }
            } elseif ($removeFlag) {
                $shouldClear = true;
            }

            if ($newUrl !== null) {
                self::removeLogoFileIfLocal($currTenant[$column] ?? null, $uploadDir);
                $updates[] = "{$column} = :{$column}";
                $params[$column] = $newUrl;
            } elseif ($shouldClear) {
                self::removeLogoFileIfLocal($currTenant[$column] ?? null, $uploadDir);
                $updates[] = "{$column} = NULL";
            }
        }

        if ($isSuperAdmin && $companyName !== '') {
            $updates[] = "tenant_name = :tname";
            $params['tname'] = $companyName;
        }
        if ($companyEmail !== '') {
            $updates[] = "business_email = :email";
            $params['email'] = $companyEmail;
        }
        if ($ownerPhone !== '') {
            $updates[] = "business_phone = :phone";
            $params['phone'] = $ownerPhone;
        }
        if ($supportPhone !== '') {
            $updates[] = "support_phone = :support";
            $params['support'] = $supportPhone;
        }
        if ($address !== '') {
            $updates[] = "business_address = :addr";
            $params['addr'] = $address;
        }

        if (!empty($updates)) {
            $sql = "UPDATE tenants SET " . implode(', ', $updates) . ", updated_at = NOW() WHERE tenant_id = :tid";
            $uStmt = $db->prepare($sql);
            $uStmt->execute($params);
        }

        $refStmt = $db->prepare("SELECT 
            tenant_id, tenant_code, tenant_name, business_email, 
            business_phone, support_phone, business_address,
            logo_url, logo_dark_url, logo_invoice_url, logo_hotspot_url
            FROM tenants WHERE tenant_id = :tid LIMIT 1");
        $refStmt->execute(['tid' => $tenantId]);
        $updated = $refStmt->fetch(PDO::FETCH_ASSOC);

        Response::json([
            'success' => true,
            'message' => 'Company profile updated successfully',
            'data' => self::formatProfileResponse($updated, $isSuperAdmin),
        ]);
    }
}

