/**
 * Parse a logout timestamp string and format the elapsed duration since then.
 * - < 60 mins: "59 Min Ago"
 * - < 24 hours: "1 hr 1 min Ago" / "4 hrs 25 min Ago"
 * - >= 24 hours: "211 days 4 hrs 25 min Ago"
 */
export function formatOfflineAgo(dateString: string | null | undefined): string | null {
  if (!dateString) return null;
  const cleanStr = String(dateString).trim();
  if (
    !cleanStr ||
    cleanStr.startsWith('1970') ||
    cleanStr.startsWith('jan/01/1970') ||
    cleanStr.startsWith('0000') ||
    cleanStr === '—' ||
    cleanStr.toLowerCase() === 'never'
  ) {
    return null;
  }

  let date = new Date(cleanStr.replace(' ', 'T'));
  if (isNaN(date.getTime())) {
    // Handle RouterOS date format like 'nov/06/2026 18:38:50'
    date = new Date(cleanStr.replace(/\//g, ' '));
  }
  if (isNaN(date.getTime()) || date.getTime() <= 0) {
    return null;
  }

  const diffMs = Math.max(0, Date.now() - date.getTime());
  const totalMinutes = Math.floor(diffMs / 60000);

  if (totalMinutes < 60) {
    return `${totalMinutes} Min Ago`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  if (totalHours < 24) {
    return `${totalHours} ${totalHours === 1 ? 'hr' : 'hrs'} ${mins} min Ago`;
  }

  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return `${days} ${days === 1 ? 'day' : 'days'} ${hours} ${hours === 1 ? 'hr' : 'hrs'} ${mins} min Ago`;
}
