'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map,
  Marker,
  useMap,
} from '@vis.gl/react-google-maps';

import { useRiderTracking } from '@/hooks/useRiderTracking';

interface RiderTrackingMapProps {
  orderId: string | number;
  enabled?: boolean;
}

interface Coordinates {
  lat: number;
  lng: number;
}

const MAX_AUTO_ZOOM = 17;
const RESTAURANT_ONLY_ZOOM = 15;
const MIN_CONTAINER_DIMENSION = 120;

function isValidLocation(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

function getResponsivePadding(
  width: number,
  height: number
): google.maps.Padding | null {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < MIN_CONTAINER_DIMENSION ||
    height < MIN_CONTAINER_DIMENSION
  ) {
    return null;
  }

  const maxHorizontal = Math.max(16, Math.floor((width - 40) / 2));
  const maxVertical = Math.max(16, Math.floor((height - 40) / 2));

  const horizontal = Math.min(
    maxHorizontal,
    Math.max(24, Math.min(56, Math.round(width * 0.14)))
  );
  const vertical = Math.min(
    maxVertical,
    Math.max(24, Math.min(56, Math.round(height * 0.16)))
  );

  return {
    top: vertical,
    right: horizontal,
    bottom: vertical,
    left: horizontal,
  };
}

function MapBounds({
  restaurant,
  rider,
  containerRef,
  fitTrigger,
}: {
  restaurant: Coordinates;
  rider: Coordinates | null;
  containerRef: React.RefObject<HTMLDivElement>;
  fitTrigger: number;
}) {
  const map = useMap();

  const latestCoordsRef = useRef<{
    restaurant: Coordinates;
    rider: Coordinates | null;
    signature: string;
  }>({
    restaurant,
    rider,
    signature: '',
  });

  const coordSignature = `${restaurant.lat},${restaurant.lng}|${
    rider ? `${rider.lat},${rider.lng}` : 'none'
  }`;

  latestCoordsRef.current = {
    restaurant,
    rider,
    signature: coordSignature,
  };

  const lastFittedSignatureRef = useRef<string | null>(null);
  const lastSizeRef = useRef<{ width: number; height: number } | null>(null);
  const idleListenerRef = useRef<google.maps.MapsEventListener | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const clearPendingWork = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (idleListenerRef.current !== null) {
      google.maps.event.removeListener(idleListenerRef.current);
      idleListenerRef.current = null;
    }
  }, []);

  const applyViewportFit = useCallback(() => {
    if (!map) return;

    const targetEl = containerRef.current ?? map.getDiv();
    if (!targetEl) return;

    const rect = targetEl.getBoundingClientRect();
    const width = rect.width || targetEl.clientWidth;
    const height = rect.height || targetEl.clientHeight;
    const padding = getResponsivePadding(width, height);

    if (!padding) {
      return;
    }

    lastSizeRef.current = { width, height };

    if (idleListenerRef.current !== null) {
      google.maps.event.removeListener(idleListenerRef.current);
      idleListenerRef.current = null;
    }

    const {
      restaurant: currentRestaurant,
      rider: currentRider,
      signature,
    } = latestCoordsRef.current;

    if (!currentRider) {
      map.setCenter(currentRestaurant);
      map.setZoom(RESTAURANT_ONLY_ZOOM);
      lastFittedSignatureRef.current = signature;
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    bounds.extend(currentRestaurant);
    bounds.extend(currentRider);

    idleListenerRef.current = google.maps.event.addListenerOnce(
      map,
      'idle',
      () => {
        idleListenerRef.current = null;
        const currentZoom = map.getZoom();
        if (typeof currentZoom === 'number' && currentZoom > MAX_AUTO_ZOOM) {
          map.setZoom(MAX_AUTO_ZOOM);
        }
      }
    );

    map.fitBounds(bounds, padding);
    lastFittedSignatureRef.current = signature;
  }, [map, containerRef]);

  const scheduleViewportFit = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      applyViewportFit();
    });
  }, [applyViewportFit]);

  // Fit initially and only when coordinates actually change
  useEffect(() => {
    if (!map) return;

    if (lastFittedSignatureRef.current === coordSignature) {
      return;
    }

    scheduleViewportFit();
  }, [map, coordSignature, scheduleViewportFit]);

  // Explicit recenter action from "Fit markers" button
  useEffect(() => {
    if (!map || fitTrigger === 0) return;

    scheduleViewportFit();
  }, [map, fitTrigger, scheduleViewportFit]);

  // Re-fit cleanly when map container dimensions change (e.g. mobile/desktop resize or drawer layout settle)
  useEffect(() => {
    if (!map) return;
    const targetEl = containerRef.current ?? map.getDiv();
    if (!targetEl || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;

      const { width, height } = entry.contentRect;
      if (width < MIN_CONTAINER_DIMENSION || height < MIN_CONTAINER_DIMENSION) {
        return;
      }

      const prevSize = lastSizeRef.current;
      const hasNeverFittedCurrent =
        lastFittedSignatureRef.current !== latestCoordsRef.current.signature;
      const sizeChangedSignificantly =
        !prevSize ||
        Math.abs(width - prevSize.width) > 2 ||
        Math.abs(height - prevSize.height) > 2;

      if (hasNeverFittedCurrent || sizeChangedSignificantly) {
        scheduleViewportFit();
      }
    });

    observer.observe(targetEl);

    return () => {
      observer.disconnect();
    };
  }, [map, containerRef, scheduleViewportFit]);

  // Clean up animation frames and temporary map listeners on unmount
  useEffect(() => {
    return () => {
      clearPendingWork();
    };
  }, [clearPendingWork]);

  return null;
}

export function RiderTrackingMap({
  orderId,
  enabled = true,
}: RiderTrackingMapProps) {
  const apiKey =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  const containerRef = useRef<HTMLDivElement>(null);
  const [fitTrigger, setFitTrigger] = useState(0);

  const { data, loading, error } = useRiderTracking(
    orderId,
    enabled && Boolean(apiKey)
  );

  if (!enabled) return null;

  if (!apiKey) {
    return (
      <div className="card p-4 text-sm text-red-500">
        Google Maps API key is not configured.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="card p-4 text-sm text-gray-500">
        Loading rider location...
      </div>
    );
  }

  if (error) {
    return (
      <div className="card p-4 text-sm text-red-500">
        Unable to load rider tracking. Retrying...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card p-4 text-sm text-gray-500">
        Rider tracking is currently unavailable.
      </div>
    );
  }

  const status = data.tracking_status.toUpperCase();

  const statusStyles: Record<string, string> = {
    LIVE: 'bg-green-100 text-green-700',
    DELAYED: 'bg-yellow-100 text-yellow-700',
    STALE: 'bg-orange-100 text-orange-700',
    UNAVAILABLE: 'bg-gray-100 text-gray-600',
    DISABLED: 'bg-gray-100 text-gray-600',
  };

  const restaurant = isValidLocation(
    data.restaurant.latitude,
    data.restaurant.longitude
  )
    ? {
        lat: data.restaurant.latitude!,
        lng: data.restaurant.longitude!,
      }
    : null;

  const rider =
    data.tracking_enabled &&
    data.rider &&
    isValidLocation(
      data.rider.latitude,
      data.rider.longitude
    )
      ? {
          lat: data.rider.latitude,
          lng: data.rider.longitude,
        }
      : null;

  if (!restaurant) {
    return (
      <div className="card p-4 text-sm text-gray-500">
        Restaurant location is unavailable.
      </div>
    );
  }

  return (
    <div className="card p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400">
          RIDER LOCATION
        </h3>

        <span
          className={`px-2 py-1 rounded-full text-[10px] font-semibold ${
            statusStyles[status] ||
            'bg-gray-100 text-gray-600'
          }`}
        >
          {status}
        </span>
      </div>

      {/* Google Map */}
      <div
        ref={containerRef}
        className="relative rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800"
      >
        <button
          type="button"
          onClick={() => setFitTrigger((prev) => prev + 1)}
          aria-label="Fit markers"
          className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 rounded-lg bg-white/95 dark:bg-gray-900/95 px-2.5 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 shadow-sm hover:bg-gray-50 dark:hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
        >
          Fit markers
        </button>

        <APIProvider apiKey={apiKey}>
          <Map
            style={{
              width: '100%',
              height: '300px',
            }}
            defaultCenter={restaurant}
            defaultZoom={RESTAURANT_ONLY_ZOOM}
            gestureHandling="greedy"
            disableDefaultUI={true}
            zoomControl={true}
          >
            {/* Restaurant marker */}
            <Marker
              position={restaurant}
              title={data.restaurant.name}
              label="R"
            />

            {/* Rider marker */}
            {rider && (
              <Marker
                position={rider}
                title={
                  data.is_live
                    ? 'Delivery Partner'
                    : 'Last known rider location'
                }
                label="D"
                icon={{
                  path: 'M 0,-10 A 10,10 0 1,1 0,10 A 10,10 0 1,1 0,-10',
                  fillColor: data.is_live
                    ? '#2563eb'
                    : '#64748b',
                  fillOpacity: 1,
                  strokeColor: '#ffffff',
                  strokeWeight: 2,
                  scale: 1.4,
                  labelOrigin: { x: 0, y: 0 } as google.maps.Point,
                }}
              />
            )}

            <MapBounds
              restaurant={restaurant}
              rider={rider}
              containerRef={containerRef}
              fitTrigger={fitTrigger}
            />
          </Map>
        </APIProvider>
      </div>

      {/* Map legend */}
      <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
          Restaurant
        </div>

        {rider && (
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                data.is_live
                  ? 'bg-blue-600'
                  : 'bg-gray-500'
              }`}
            />
            {data.is_live ? 'Rider' : 'Last known location'}
          </div>
        )}
      </div>

      {/* GPS update timestamp */}
      {rider && data.rider && (
        <div className="text-[11px] text-gray-500 dark:text-gray-400">
          Last GPS update:{' '}
          {new Date(
            data.rider.recorded_at
          ).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
          })}
        </div>
      )}

      {/* Backend tracking message */}
      {data.message && (
        <div className="text-xs text-gray-500 dark:text-gray-400">
          {data.message}
        </div>
      )}
    </div>
  );
}
