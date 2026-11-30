<?php
/**
 * Clean JSON Response Helper
 */

class Response {
    public static function sanitizeMessage(string $message): string {
        $pattern = '/\b(database|sql|sqlstate|pdo|pdoexception|mysql|mariadb|table|column|syntax error|connection refused|actively refused|access denied for user)\b/i';
        if (preg_match($pattern, $message)) {
            return 'Service temporarily unavailable. Please try again later.';
        }
        return $message;
    }

    public static function json(array $data, int $statusCode = 200): void {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        header('Pragma: no-cache');
        header('Expires: 0');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
        header('X-XSS-Protection: 1; mode=block');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        http_response_code($statusCode);

        if (isset($data['message']) && is_string($data['message'])) {
            $data['message'] = self::sanitizeMessage($data['message']);
        }
        if (isset($data['error']) && is_string($data['error'])) {
            $data['error'] = self::sanitizeMessage($data['error']);
        }

        // Automatically record A-to-Z mutating operations for authenticated dashboard users
        if ($statusCode < 400 && ($data['success'] ?? false) === true) {
            try {
                if (!class_exists('ActivityLogger')) {
                    $loggerFile = __DIR__ . '/ActivityLogger.php';
                    if (file_exists($loggerFile)) {
                        require_once $loggerFile;
                    }
                }
                if (class_exists('ActivityLogger')) {
                    ActivityLogger::autoLogHttpOperation($data, $statusCode);
                }
            } catch (Throwable $ignore) {}
        }

        echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
        exit;
    }

    public static function success(string $message, array $extra = [], int $statusCode = 200): void {
        self::json(array_merge([
            'success' => true,
            'message' => self::sanitizeMessage($message)
        ], $extra), $statusCode);
    }

    public static function error(string $message, int $statusCode = 400, array $extra = []): void {
        self::json(array_merge([
            'success' => false,
            'message' => self::sanitizeMessage($message)
        ], $extra), $statusCode);
    }
}
