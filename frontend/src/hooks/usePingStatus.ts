import { useEffect, useRef } from 'react';
import { networkService } from '@/services/network.service';
import { usePingStatusStore } from '@/stores/pingStatusStore';

export function usePingStatus(
  deviceIds: string[], 
  enabled: boolean = true,
  intervalSeconds: number = 10
) {
  const { setPingStatuses } = usePingStatusStore();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const deviceIdsKey = deviceIds.join(',');

  useEffect(() => {
    if (!enabled || deviceIds.length === 0) {
      return;
    }

    let isMounted = true;
    const pollMs = Math.max(5000, (intervalSeconds || 10) * 1000);

    const fetchPingStatuses = async (forceWhenVisible = false) => {
      if (!isMounted || inFlightRef.current) return;
      if (typeof document !== 'undefined' && document.hidden && !forceWhenVisible) {
        return;
      }
      inFlightRef.current = true;
      try {
        const response = await networkService.getPingStatuses();
        if (isMounted && response.success && response.data) {
          setPingStatuses(response.data);
        }
      } catch (error) {
        // Silently handle errors during background refresh
        console.debug('Failed to fetch ping statuses:', error);
      } finally {
        inFlightRef.current = false;
      }
    };

    fetchPingStatuses();

    intervalRef.current = setInterval(() => {
      fetchPingStatuses();
    }, pollMs);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        fetchPingStatuses(true);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isMounted = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [deviceIdsKey, enabled, intervalSeconds, setPingStatuses]);
}
