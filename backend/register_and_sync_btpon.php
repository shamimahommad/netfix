<?php
/**
 * Deprecated one-off OLT provisioning helper (disabled for security).
 * Configure OLTs through the authenticated Network Management dashboard or API.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
fwrite(STDERR, "This one-off script has been disabled for security. Use the dashboard to configure OLT devices.\n");
exit(1);
