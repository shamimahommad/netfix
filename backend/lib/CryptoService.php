<?php
/**
 * Mugdho ISP SaaS - Symmetric Credential Encryption Helper (AES-256-GCM)
 * Encrypts sensitive payment gateway and SMS API credentials at rest.
 * Backward-compatible with legacy unencrypted values.
 */

class CryptoService {
    private const PREFIX = 'enc:v1:';
    private const CIPHER = 'aes-256-gcm';

    private static function getKey(): string {
        $raw = trim((string)(getenv('APP_ENCRYPTION_KEY')
            ?: ($_ENV['APP_ENCRYPTION_KEY'] ?? '')
            ?: getenv('JWT_SECRET')
            ?: ($_ENV['JWT_SECRET'] ?? '')));
        if ($raw === '') {
            throw new RuntimeException('Encryption key is not configured (APP_ENCRYPTION_KEY or JWT_SECRET required).');
        }
        return hash('sha256', $raw, true);
    }

    public static function isEncrypted(?string $value): bool {
        return $value !== null && str_starts_with($value, self::PREFIX);
    }

    public static function encrypt(?string $plaintext): ?string {
        if ($plaintext === null) {
            return null;
        }
        $trimmed = trim($plaintext);
        if ($trimmed === '') {
            return '';
        }
        if (self::isEncrypted($trimmed)) {
            return $trimmed;
        }
        if (!function_exists('openssl_encrypt')) {
            throw new RuntimeException('OpenSSL extension is required for credential encryption.');
        }

        $ivLen = openssl_cipher_iv_length(self::CIPHER) ?: 12;
        $iv = random_bytes($ivLen);
        $tag = '';
        $ciphertext = openssl_encrypt(
            $trimmed,
            self::CIPHER,
            self::getKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            '',
            16
        );
        if ($ciphertext === false) {
            throw new RuntimeException('Credential encryption failed.');
        }
        return self::PREFIX . base64_encode($iv . $tag . $ciphertext);
    }

    public static function decrypt(?string $value): ?string {
        if ($value === null) {
            return null;
        }
        if (!self::isEncrypted($value)) {
            return $value;
        }
        if (!function_exists('openssl_decrypt')) {
            return '';
        }

        $payload = base64_decode(substr($value, strlen(self::PREFIX)), true);
        $ivLen = openssl_cipher_iv_length(self::CIPHER) ?: 12;
        if ($payload === false || strlen($payload) <= ($ivLen + 16)) {
            return '';
        }

        $iv = substr($payload, 0, $ivLen);
        $tag = substr($payload, $ivLen, 16);
        $ciphertext = substr($payload, $ivLen + 16);

        $decrypted = openssl_decrypt(
            $ciphertext,
            self::CIPHER,
            self::getKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );
        return $decrypted === false ? '' : $decrypted;
    }
}
