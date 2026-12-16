<?php
/**
 * Mugdho ISP SaaS - Platform SMTP Email Service (tenant_id = 0)
 * Pure-PHP SMTP client supporting TLS/STARTTLS/SSL without external dependencies.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/CryptoService.php';

class EmailService {

    public static function getSmtpConfig(PDO $db): array {
        $keys = [
            'smtp_enabled',
            'smtp_host',
            'smtp_port',
            'smtp_encryption',
            'smtp_username',
            'smtp_password',
            'smtp_from_email',
            'smtp_from_name',
        ];
        $placeholders = implode(',', array_fill(0, count($keys), '?'));
        $stmt = $db->prepare("SELECT setting_key, setting_value FROM tenant_settings WHERE tenant_id = 0 AND setting_key IN ({$placeholders})");
        $stmt->execute($keys);
        $rows = $stmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

        return [
            'enabled' => filter_var($rows['smtp_enabled'] ?? '0', FILTER_VALIDATE_BOOLEAN),
            'host' => trim((string)($rows['smtp_host'] ?? '')),
            'port' => (int)($rows['smtp_port'] ?? 587) ?: 587,
            'encryption' => strtolower(trim((string)($rows['smtp_encryption'] ?? 'tls'))),
            'username' => trim((string)($rows['smtp_username'] ?? '')),
            'password' => CryptoService::decrypt((string)($rows['smtp_password'] ?? '')),
            'fromEmail' => trim((string)($rows['smtp_from_email'] ?? '')),
            'fromName' => trim((string)($rows['smtp_from_name'] ?? 'Mugdho ISP SaaS')),
        ];
    }

    public static function send(PDO $db, string $toEmail, string $subject, string $htmlBody): array {
        $to = trim($toEmail);
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            return ['success' => false, 'message' => 'Invalid recipient email address'];
        }

        $cfg = self::getSmtpConfig($db);
        if (!$cfg['enabled'] || $cfg['host'] === '') {
            return ['success' => false, 'message' => 'Platform SMTP email is disabled or not configured'];
        }

        $fromEmail = str_replace(["\r", "\n", "\0"], '', filter_var($cfg['fromEmail'], FILTER_VALIDATE_EMAIL)
            ? $cfg['fromEmail']
            : ($cfg['username'] ?: 'no-reply@mugdho.net'));
        $fromName = str_replace(["\r", "\n", "\0", '"'], '', $cfg['fromName'] !== '' ? $cfg['fromName'] : 'Mugdho ISP SaaS');
        $to = str_replace(["\r", "\n", "\0"], '', $to);
        $subject = str_replace(["\r", "\n", "\0"], '', $subject);
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            return ['success' => false, 'message' => 'Invalid recipient email address'];
        }

        try {
            $host = $cfg['host'];
            $port = $cfg['port'];
            $enc = $cfg['encryption'];
            $remote = ($enc === 'ssl' ? 'ssl://' : '') . $host . ':' . $port;

            $ctx = stream_context_create([
                'ssl' => [
                    'verify_peer' => true,
                    'verify_peer_name' => true,
                    'allow_self_signed' => false,
                ],
            ]);

            $fp = @stream_socket_client($remote, $errno, $errstr, 12, STREAM_CLIENT_CONNECT, $ctx);
            if (!$fp) {
                return ['success' => false, 'message' => "SMTP connection failed: {$errstr}"];
            }
            stream_set_timeout($fp, 12);

            $read = function() use ($fp): string {
                $out = '';
                while (($line = fgets($fp, 515)) !== false) {
                    $out .= $line;
                    if (isset($line[3]) && $line[3] === ' ') {
                        break;
                    }
                }
                return $out;
            };

            $cmd = function(string $command, array $expectCodes) use ($fp, $read): array {
                fwrite($fp, $command . "\r\n");
                $resp = $read();
                $code = (int)substr(trim($resp), 0, 3);
                return ['ok' => in_array($code, $expectCodes, true), 'resp' => trim($resp), 'code' => $code];
            };

            $banner = $read();
            if ((int)substr(trim($banner), 0, 3) !== 220) {
                fclose($fp);
                return ['success' => false, 'message' => 'Unexpected SMTP greeting'];
            }

            $ehlo = $cmd('EHLO ' . gethostname(), [250]);
            if (!$ehlo['ok']) {
                fclose($fp);
                return ['success' => false, 'message' => 'SMTP EHLO failed'];
            }

            if ($enc === 'tls') {
                $tls = $cmd('STARTTLS', [220]);
                if (!$tls['ok']) {
                    fclose($fp);
                    return ['success' => false, 'message' => 'SMTP STARTTLS failed'];
                }
                if (!@stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                    fclose($fp);
                    return ['success' => false, 'message' => 'TLS negotiation failed'];
                }
                $cmd('EHLO ' . gethostname(), [250]);
            }

            if ($cfg['username'] !== '' && $cfg['password'] !== '') {
                $auth = $cmd('AUTH LOGIN', [334]);
                if (!$auth['ok']) {
                    fclose($fp);
                    return ['success' => false, 'message' => 'SMTP AUTH LOGIN rejected'];
                }
                $uRes = $cmd(base64_encode($cfg['username']), [334]);
                $pRes = $cmd(base64_encode((string)$cfg['password']), [235]);
                if (!$uRes['ok'] || !$pRes['ok']) {
                    fclose($fp);
                    return ['success' => false, 'message' => 'SMTP authentication failed'];
                }
            }

            $mailFrom = $cmd("MAIL FROM:<{$fromEmail}>", [250]);
            $rcptTo = $cmd("RCPT TO:<{$to}>", [250, 251]);
            $dataInit = $cmd('DATA', [354]);
            if (!$mailFrom['ok'] || !$rcptTo['ok'] || !$dataInit['ok']) {
                fclose($fp);
                return ['success' => false, 'message' => 'SMTP recipient or DATA command failed'];
            }

            $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
            $headers = [
                "From: \"{$fromName}\" <{$fromEmail}>",
                "To: <{$to}>",
                "Subject: {$encodedSubject}",
                'MIME-Version: 1.0',
                'Content-Type: text/html; charset=UTF-8',
                'Date: ' . date('r'),
            ];
            $safeBody = str_replace(["\r\n.", "\n."], ["\r\n..", "\n.."], $htmlBody);
            $rawMessage = implode("\r\n", $headers) . "\r\n\r\n" . $safeBody . "\r\n.";
            $sendRes = $cmd($rawMessage, [250]);
            $cmd('QUIT', [221, 250]);
            fclose($fp);

            if (!$sendRes['ok']) {
                return ['success' => false, 'message' => 'SMTP message delivery failed'];
            }
            return ['success' => true, 'message' => 'Email sent successfully'];
        } catch (\Throwable $e) {
            error_log('EmailService error: ' . $e->getMessage());
            return ['success' => false, 'message' => 'Unable to send email at this moment'];
        }
    }
}
