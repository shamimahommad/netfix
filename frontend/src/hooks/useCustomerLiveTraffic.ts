import { useEffect, useState } from 'react';
import { customerPortalService } from '@/services/customer-portal.service';

export interface CustomerLiveTrafficState {
  download_bps: number;
  upload_bps: number;
  status?: 'online' | 'offline';
  timestamp?: string;
  router_name?: string;
}

/**
 * Poll customer portal live bandwidth safely:
 * - Pauses automatically when the browser tab is hidden
 * - Prevents overlapping in-flight requests
 * - Staggers interval with jitter (4s + 0..500ms) so thousands of clients never align in spikes
 */
export function useCustomerLiveTraffic(fallbackOfflineOnError = false): CustomerLiveTrafficState | null {
  const [liveTraffic, setLiveTraffic] = useState<CustomerLiveTrafficState | null>(null);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (!active || document.hidden) return;
      const delayMs = 4000 + Math.floor(Math.random() * 500);
      timerId = setTimeout(poll, delayMs);
    };

    const poll = () => {
      if (!active || document.hidden || inFlight) {
        return;
      }
      inFlight = true;
      customerPortalService
        .getLiveTraffic()
        .then((res) => {
          if (active) setLiveTraffic(res.data);
        })
        .catch(() => {
          if (active && fallbackOfflineOnError) {
            setLiveTraffic({ download_bps: 0, upload_bps: 0, status: 'offline' });
          }
        })
        .finally(() => {
          inFlight = false;
          scheduleNext();
        });
    };

    const handleVisibility = () => {
      if (!active) return;
      if (document.hidden) {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
      } else if (!inFlight) {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
        poll();
      }
    };

    poll();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      if (timerId) clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fallbackOfflineOnError]);

  return liveTraffic;
}
