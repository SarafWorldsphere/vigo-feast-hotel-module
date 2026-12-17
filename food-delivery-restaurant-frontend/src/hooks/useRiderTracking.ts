'use client';

import { useEffect, useState } from 'react';
import { apiGetRiderTracking } from '@/services/api';
import type { RiderTrackingResponse } from '@/types/riderTracking';

const POLLING_INTERVAL = 5000;
const REALTIME_EVENT = 'restaurant:rider_location_updated';
const REALTIME_READY_EVENT = 'restaurant:realtime_ready';

const TERMINAL_STATUSES = new Set([
  'PICKED_UP',
  'REACHED_CUSTOMER',
  'ARRIVED_AT_CUSTOMER',
  'IN_TRANSIT',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'FAILED',
  'REFUNDED',
]);

export function useRiderTracking(
  orderId: string | number | null,
  enabled: boolean = true
) {
  const [data, setData] =
    useState<RiderTrackingResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    setLoading(false);

    if (!enabled || orderId === null) {
      return;
    }

    const currentOrderId = String(orderId);

    let cancelled = false;
    let stopped = false;
    let inFlight = false;
    let pendingRefresh = false;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const clearTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };

    const fetchTracking = async () => {
      if (cancelled || stopped) return;

      if (inFlight) {
        pendingRefresh = true;
        return;
      }

      clearTimer();
      inFlight = true;

      try {
        const response = await apiGetRiderTracking(
          currentOrderId
        );

        if (cancelled || stopped) return;

        if (
          String(response.order_id) !== currentOrderId
        ) {
          throw new Error('Tracking order mismatch');
        }

        setError(null);

        // Permanently stop tracking for this hook
        // instance after pickup or terminal status.
        if (
          TERMINAL_STATUSES.has(
            response.order_status.toUpperCase()
          ) ||
          response.tracking_status === 'TRACKING_STOPPED'
        ) {
          stopped = true;
          pendingRefresh = false;

          setData(null);
          clearTimer();

          window.removeEventListener(
            REALTIME_EVENT,
            handleRealtimeUpdate
          );
          window.removeEventListener(
            REALTIME_READY_EVENT,
            handleRealtimeReady
          );

          return;
        }

        setData(response);

      } catch (err) {
        if (cancelled || stopped) return;

        setData(null);

        setError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch rider location'
        );

      } finally {
        inFlight = false;

        if (!cancelled) {
          setLoading(false);

          if (!stopped) {
            if (pendingRefresh) {
              pendingRefresh = false;
              void fetchTracking();
            } else {
              timer = setTimeout(
                fetchTracking,
                POLLING_INTERVAL
              );
            }
          }
        }
      }
    };

    const handleRealtimeUpdate = (event: Event) => {
      if (cancelled || stopped) return;

      const detail = (
        event as CustomEvent<{ order_id?: string }>
      ).detail;

      if (
        !detail?.order_id ||
        String(detail.order_id) !== currentOrderId
      ) {
        return;
      }

      // Immediately refresh authorized GPS coordinates.
      void fetchTracking();
    };

    const handleRealtimeReady = () => {
      if (cancelled || stopped) return;

      void fetchTracking();
    };

    window.addEventListener(
      REALTIME_EVENT,
      handleRealtimeUpdate
    );
    window.addEventListener(
      REALTIME_READY_EVENT,
      handleRealtimeReady
    );

    // Initial location fetch.
    setLoading(true);
    void fetchTracking();

    return () => {
      cancelled = true;
      stopped = true;
      pendingRefresh = false;

      clearTimer();

      window.removeEventListener(
        REALTIME_EVENT,
        handleRealtimeUpdate
      );
      window.removeEventListener(
        REALTIME_READY_EVENT,
        handleRealtimeReady
      );
    };
  }, [orderId, enabled]);

  const activeData =
    enabled &&
    orderId !== null &&
    data?.order_id === String(orderId)
      ? data
      : null;

  return {
    data: activeData,
    loading: enabled && loading,
    error: enabled ? error : null,
  };
}
