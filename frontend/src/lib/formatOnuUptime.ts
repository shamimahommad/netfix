/**
 * Format raw OLT ONU uptime strings (e.g. "0d7h18m5s", "13 02:14:19", "18:59:22")
 * into a concise human-readable duration ("13d 2h 14m", "18h 59m"), or null if offline/empty.
 */
export function formatOnuUptimeText(
  uptime: string | null | undefined,
  status?: string | null
): string | null {
  if (
    !uptime ||
    uptime === '—' ||
    uptime === '-' ||
    uptime === '00:00:00' ||
    uptime === '--' ||
    (status && status.toLowerCase() === 'offline') ||
    uptime.toLowerCase().includes('not register')
  ) {
    return null;
  }

  const raw = uptime.trim();

  // Match ATOP / compact format "0d7h18m5s" or "2d 4h 10m"
  const compactMatch = raw.match(/^(\d+)d\s*(\d+)h\s*(\d+)m(?:\s*(\d+)s)?$/i);
  if (compactMatch) {
    const days = parseInt(compactMatch[1], 10);
    const hours = parseInt(compactMatch[2], 10);
    const mins = parseInt(compactMatch[3], 10);
    const secs = compactMatch[4] ? parseInt(compactMatch[4], 10) : 0;
    return days > 0
      ? `${days}d ${hours}h ${mins}m`
      : hours > 0
        ? `${hours}h ${mins}m`
        : `${mins}m ${secs}s`;
  }

  // Match "D HH:MM:SS" or "DD HH:MM:SS" (e.g. "11 11:43:17", "2 04:53:34")
  const dayMatch = raw.match(/^(\d+)\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (dayMatch) {
    const days = parseInt(dayMatch[1], 10);
    const hours = parseInt(dayMatch[2], 10);
    const mins = parseInt(dayMatch[3], 10);
    return `${days}d ${hours}h ${mins}m`;
  }

  // Match "HH:MM:SS" (e.g. "07:15:44")
  const timeMatch = raw.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (timeMatch) {
    const hours = parseInt(timeMatch[1], 10);
    const mins = parseInt(timeMatch[2], 10);
    const secs = parseInt(timeMatch[3], 10);
    return hours > 0
      ? `${hours}h ${mins}m`
      : mins > 0
        ? `${mins}m ${secs}s`
        : `${secs}s`;
  }

  return raw;
}
