import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  estimateNagpurDeliveryEta,
  findNagpurRoadPath,
  formatArrivalClock,
  NAGPUR_HUBS,
  NAGPUR_MAP_BOUNDS,
  type OrderDeliveryTracking,
} from '@facmart/shared';

interface GoogleMapsLatLng {
  lat: number;
  lng: number;
}

interface GoogleMapsMarker {
  setMap(map: GoogleMapsMap | null): void;
  addListener(event: string, cb: () => void): void;
}

interface GoogleMapsPolyline {
  setMap(map: GoogleMapsMap | null): void;
}

interface GoogleMapsInfoWindow {
  open(opts: { anchor: GoogleMapsMarker; map: GoogleMapsMap }): void;
  close(): void;
}

interface GoogleMapsLatLngBounds {
  extend(pos: GoogleMapsLatLng): void;
}

interface GoogleMapsMap {
  panTo(pos: GoogleMapsLatLng): void;
  setZoom(zoom: number): void;
  fitBounds(bounds: GoogleMapsLatLngBounds, padding?: number): void;
}

interface GoogleDirectionsResult {
  routes: Array<{
    overview_path?: GoogleMapsLatLng[];
    legs?: Array<{
      distance?: { value: number; text: string };
      duration?: { value: number; text: string };
    }>;
  }>;
}

interface GoogleMapsNamespace {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapsMap;
    Marker: new (opts: Record<string, unknown>) => GoogleMapsMarker;
    Polyline: new (opts: Record<string, unknown>) => GoogleMapsPolyline;
    InfoWindow: new (opts: { content: string }) => GoogleMapsInfoWindow;
    LatLngBounds: new () => GoogleMapsLatLngBounds;
    DirectionsService: new () => {
      route(
        req: Record<string, unknown>,
        cb: (res: GoogleDirectionsResult | null, status: string) => void
      ): void;
    };
    SymbolPath: { CIRCLE: unknown; FORWARD_CLOSED_ARROW: unknown };
  };
}

declare global {
  interface Window {
    google?: GoogleMapsNamespace;
    gm_authFailure?: () => void;
  }
}

let googleMapsScriptPromise: Promise<GoogleMapsNamespace> | null = null;

function loadGoogleMapsJs(apiKey: string): Promise<GoogleMapsNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Maps requires browser DOM'));
  }
  if (window.google?.maps) return Promise.resolve(window.google);
  if (googleMapsScriptPromise) return googleMapsScriptPromise;

  googleMapsScriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('facmart-google-maps-js');
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.id = 'facmart-google-maps-js';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.maps) resolve(window.google);
      else reject(new Error('Google Maps JS SDK did not initialize'));
    };
    script.onerror = () => {
      googleMapsScriptPromise = null;
      reject(new Error('Failed to load Google Maps script (check internet/CSP/API key)'));
    };
    document.head.appendChild(script);
  });

  return googleMapsScriptPromise;
}

function projectNagpurPoint(lat: number, lng: number): { xPct: number; yPct: number } {
  const xPct =
    ((lng - NAGPUR_MAP_BOUNDS.minLng) /
      (NAGPUR_MAP_BOUNDS.maxLng - NAGPUR_MAP_BOUNDS.minLng)) *
    100;
  const yPct =
    ((NAGPUR_MAP_BOUNDS.maxLat - lat) /
      (NAGPUR_MAP_BOUNDS.maxLat - NAGPUR_MAP_BOUNDS.minLat)) *
    100;
  return {
    xPct: Math.min(96, Math.max(4, xPct)),
    yPct: Math.min(94, Math.max(6, yPct)),
  };
}

interface NagpurLiveMapProps {
  deliveries: OrderDeliveryTracking[];
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string) => void;
  serverGoogleMapsKey?: string | null;
}

export function NagpurLiveMap({
  deliveries,
  selectedOrderId,
  onSelectOrder,
  serverGoogleMapsKey,
}: NagpurLiveMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMapsMap | null>(null);
  const markersRef = useRef<GoogleMapsMarker[]>([]);
  const linesRef = useRef<GoogleMapsPolyline[]>([]);
  const activeInfoRef = useRef<GoogleMapsInfoWindow | null>(null);
  const selectedRiderMarkerRef = useRef<{
    marker: GoogleMapsMarker;
    info: GoogleMapsInfoWindow;
  } | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const [focusView, setFocusView] = useState<'driver' | 'nagpur'>('driver');
  const [liveRouteMetrics, setLiveRouteMetrics] = useState<{
    orderId: string;
    distanceKm: number;
    etaMinutes: number;
    estimatedArrivalAt: string;
    source: 'google_directions' | 'nagpur_road_graph';
  } | null>(null);

  const envKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
  const activeKey = envKey || (serverGoogleMapsKey ?? '').trim();

  const selectedDelivery = useMemo(
    () => deliveries.find((d) => d.orderId === selectedOrderId) ?? deliveries[0] ?? null,
    [deliveries, selectedOrderId]
  );

  const fallbackEstimate = useMemo(() => {
    if (!selectedDelivery) return null;
    return estimateNagpurDeliveryEta(
      { lat: selectedDelivery.currentLat, lng: selectedDelivery.currentLng },
      { lat: selectedDelivery.destLat, lng: selectedDelivery.destLng },
      selectedDelivery.status
    );
  }, [selectedDelivery]);

  const effectiveMetrics = useMemo(() => {
    if (!selectedDelivery) return null;
    if (liveRouteMetrics && liveRouteMetrics.orderId === selectedDelivery.orderId) {
      return liveRouteMetrics;
    }
    return {
      orderId: selectedDelivery.orderId,
      distanceKm: selectedDelivery.distanceKm ?? fallbackEstimate?.distanceKm ?? 0,
      etaMinutes: fallbackEstimate?.etaMinutes ?? selectedDelivery.etaMinutes,
      estimatedArrivalAt:
        selectedDelivery.estimatedArrivalAt ??
        fallbackEstimate?.estimatedArrivalAt ??
        new Date(Date.now() + selectedDelivery.etaMinutes * 60_000).toISOString(),
      source: 'nagpur_road_graph' as const,
    };
  }, [selectedDelivery, liveRouteMetrics, fallbackEstimate]);

  const recenterDriverLocation = useCallback(() => {
    setFocusView('driver');
    if (!selectedDelivery) {
      if (deliveries[0]) onSelectOrder(deliveries[0].orderId);
      return;
    }
    if (!mapRef.current) return;
    mapRef.current.panTo({
      lat: selectedDelivery.currentLat,
      lng: selectedDelivery.currentLng,
    });
    mapRef.current.setZoom(14);
    if (selectedRiderMarkerRef.current) {
      activeInfoRef.current?.close();
      activeInfoRef.current = selectedRiderMarkerRef.current.info;
      selectedRiderMarkerRef.current.info.open({
        anchor: selectedRiderMarkerRef.current.marker,
        map: mapRef.current,
      });
    }
  }, [selectedDelivery, deliveries, onSelectOrder]);

  const recenterNagpurView = useCallback(() => {
    setFocusView('nagpur');
    const map = mapRef.current;
    const g = window.google?.maps;
    if (!map || !g) return;
    if (selectedDelivery) {
      const bounds = new g.LatLngBounds();
      bounds.extend({ lat: selectedDelivery.originLat, lng: selectedDelivery.originLng });
      bounds.extend({ lat: selectedDelivery.currentLat, lng: selectedDelivery.currentLng });
      bounds.extend({ lat: selectedDelivery.destLat, lng: selectedDelivery.destLng });
      map.fitBounds(bounds, 48);
      return;
    }
    map.panTo({ lat: NAGPUR_MAP_BOUNDS.centerLat, lng: NAGPUR_MAP_BOUNDS.centerLng });
    map.setZoom(11);
  }, [selectedDelivery]);

  // Initialize Google Maps strictly restricted to Nagpur region
  useEffect(() => {
    if (!activeKey || !mapContainerRef.current) {
      setMapsReady(false);
      return;
    }

    let cancelled = false;
    setMapError(null);

    window.gm_authFailure = () => {
      if (!cancelled) {
        setMapError(
          'Google Maps authentication failed: verify your Google Maps JavaScript API key, billing, and HTTP referrer restrictions.'
        );
        setMapsReady(false);
      }
    };

    loadGoogleMapsJs(activeKey)
      .then((g) => {
        if (cancelled || !mapContainerRef.current) return;
        const map = new g.maps.Map(mapContainerRef.current, {
          center: { lat: NAGPUR_MAP_BOUNDS.centerLat, lng: NAGPUR_MAP_BOUNDS.centerLng },
          zoom: 11,
          minZoom: 10,
          maxZoom: 18,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
          restriction: {
            latLngBounds: {
              north: NAGPUR_MAP_BOUNDS.maxLat,
              south: NAGPUR_MAP_BOUNDS.minLat,
              east: NAGPUR_MAP_BOUNDS.maxLng,
              west: NAGPUR_MAP_BOUNDS.minLng,
            },
            strictBounds: true,
          },
        });
        mapRef.current = map;
        setMapsReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setMapError((err as Error).message);
          setMapsReady(false);
        }
      });

    return () => {
      cancelled = true;
      for (const m of markersRef.current) m.setMap(null);
      for (const l of linesRef.current) l.setMap(null);
      markersRef.current = [];
      linesRef.current = [];
      mapRef.current = null;
      setMapsReady(false);
    };
  }, [activeKey]);

  // Plot Nagpur shortest road route (Google Directions driving route -> Nagpur road graph fallback) + live driver pin
  useEffect(() => {
    const map = mapRef.current;
    const g = window.google?.maps;
    if (!map || !g || !mapsReady) return;

    let cancelled = false;
    for (const m of markersRef.current) m.setMap(null);
    for (const l of linesRef.current) l.setMap(null);
    markersRef.current = [];
    linesRef.current = [];
    activeInfoRef.current?.close();
    selectedRiderMarkerRef.current = null;

    const directions = new g.DirectionsService();

    const drawRoadSegments = (d: OrderDeliveryTracking, isSelected: boolean) => {
      const originPt = { lat: d.originLat, lng: d.originLng };
      const driverPt = { lat: d.currentLat, lng: d.currentLng };
      const destPt = { lat: d.destLat, lng: d.destLng };

      // Completed leg (origin -> driver) along Nagpur road graph
      const completedRoad = findNagpurRoadPath(originPt, driverPt);
      const completedLine = new g.Polyline({
        path: completedRoad,
        geodesic: false,
        strokeColor: '#64748b',
        strokeOpacity: 0.75,
        strokeWeight: 3,
        map,
      });
      linesRef.current.push(completedLine);

      // Draw fallback Nagpur road-graph path immediately so route appears without delay
      const fallbackRoad = findNagpurRoadPath(driverPt, destPt);
      const activeRoadLine = new g.Polyline({
        path: fallbackRoad,
        geodesic: false,
        strokeColor: '#ea580c',
        strokeOpacity: isSelected ? 0.95 : 0.45,
        strokeWeight: isSelected ? 5 : 2.5,
        map,
      });
      linesRef.current.push(activeRoadLine);

      if (isSelected && d.status !== 'delivered' && d.status !== 'cancelled') {
        directions.route(
          {
            origin: driverPt,
            destination: destPt,
            travelMode: 'DRIVING',
            optimizeWaypoints: true,
          },
          (res, status) => {
            if (cancelled || status !== 'OK' || !res?.routes[0]) return;
            const route = res.routes[0];
            if (route.overview_path && route.overview_path.length >= 2) {
              activeRoadLine.setMap(null);
              const googleRoadLine = new g.Polyline({
                path: route.overview_path,
                geodesic: false,
                strokeColor: '#ea580c',
                strokeOpacity: 0.95,
                strokeWeight: 5,
                map,
              });
              linesRef.current.push(googleRoadLine);
            }
            const leg = route.legs?.[0];
            if (leg?.distance?.value && leg?.duration?.value) {
              const distKm = Math.round((leg.distance.value / 1000) * 10) / 10;
              const prepBuffer =
                d.status === 'pending_payment'
                  ? 20
                  : d.status === 'confirmed'
                    ? 12
                    : d.status === 'packed'
                      ? 6
                      : 0;
              const etaMinutes = Math.max(1, Math.round(leg.duration.value / 60) + prepBuffer);
              setLiveRouteMetrics({
                orderId: d.orderId,
                distanceKm: distKm,
                etaMinutes,
                estimatedArrivalAt: new Date(Date.now() + etaMinutes * 60_000).toISOString(),
                source: 'google_directions',
              });
            }
          }
        );
      }
    };

    for (const d of deliveries) {
      const isSelected = selectedDelivery?.orderId === d.orderId;
      drawRoadSegments(d, isSelected);

      const originMarker = new g.Marker({
        position: { lat: d.originLat, lng: d.originLng },
        map,
        title: `Pickup Hub: ${d.sellerName}`,
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: 7,
          fillColor: '#111827',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2,
        },
      });

      const destMarker = new g.Marker({
        position: { lat: d.destLat, lng: d.destLng },
        map,
        title: `Delivery Gate: ${d.shippingAddress}`,
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: '#166534',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2,
        },
      });

      const est = estimateNagpurDeliveryEta(
        { lat: d.currentLat, lng: d.currentLng },
        { lat: d.destLat, lng: d.destLng },
        d.status
      );
      const distKm =
        isSelected && effectiveMetrics ? effectiveMetrics.distanceKm : (d.distanceKm ?? est.distanceKm);
      const etaMin =
        isSelected && effectiveMetrics ? effectiveMetrics.etaMinutes : est.etaMinutes;
      const arrivalClock = formatArrivalClock(
        isSelected && effectiveMetrics ? effectiveMetrics.estimatedArrivalAt : d.estimatedArrivalAt,
        etaMin
      );

      const riderMarker = new g.Marker({
        position: { lat: d.currentLat, lng: d.currentLng },
        map,
        title: `Driver ${d.driverName} (${d.vehicleNumber})`,
        label: {
          text: isSelected ? `DRIVER • ${d.vehicleNumber}` : d.vehicleNumber,
          color: '#ffffff',
          fontSize: '10px',
          fontWeight: 'bold',
        },
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: isSelected ? 14 : 10,
          fillColor: '#ea580c',
          fillOpacity: 1,
          strokeColor: '#111827',
          strokeWeight: 2.5,
        },
        zIndex: isSelected ? 999 : 100,
      });

      const info = new g.InfoWindow({
        content:
          `<div style="font-family:sans-serif;font-size:12px;line-height:1.45;">` +
          `<strong>Driver Live Location: ${d.driverName}</strong><br/>` +
          `Vehicle: ${d.vehicleNumber} • ${d.driverPhone}<br/>` +
          `Remaining Distance: <strong>${distKm} km</strong><br/>` +
          `Arriving: <strong>${arrivalClock}</strong> (${etaMin} min)<br/>` +
          `GPS: ${d.currentLat.toFixed(4)}°N, ${d.currentLng.toFixed(4)}°E` +
          `</div>`,
      });

      riderMarker.addListener('click', () => {
        activeInfoRef.current?.close();
        activeInfoRef.current = info;
        info.open({ anchor: riderMarker, map });
        onSelectOrder(d.orderId);
      });

      if (isSelected) {
        selectedRiderMarkerRef.current = { marker: riderMarker, info };
        activeInfoRef.current = info;
        info.open({ anchor: riderMarker, map });
      }

      markersRef.current.push(originMarker, destMarker, riderMarker);
    }

    if (selectedDelivery) {
      map.panTo({ lat: selectedDelivery.currentLat, lng: selectedDelivery.currentLng });
    }

    return () => {
      cancelled = true;
    };
  }, [deliveries, selectedDelivery, mapsReady, onSelectOrder]);

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong>Nagpur Live Delivery Map (Google Maps — Nagpur Shortest Road Path)</strong>
          <div className="muted">
            Bounded strictly to Nagpur MIDC &amp; City (20.85°–21.30°N, 78.80°–79.28°E)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, fontSize: '0.8rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span>● Pickup Hub</span>
          <span style={{ color: '#ea580c', fontWeight: 700 }}>● Live Driver</span>
          <span style={{ color: '#166534', fontWeight: 700 }}>● Buyer Gate</span>
          <button
            type="button"
            className={`btn btn-sm ${focusView === 'driver' ? 'btn-primary' : ''}`}
            disabled={deliveries.length === 0}
            onClick={recenterDriverLocation}
          >
            Recenter Driver
          </button>
          <button
            type="button"
            className={`btn btn-sm ${focusView === 'nagpur' ? 'btn-primary' : ''}`}
            onClick={recenterNagpurView}
          >
            Recenter Nagpur
          </button>
        </div>
      </div>

      {mapError && <div className="alert alert-error">{mapError}</div>}

      {activeKey && !mapError ? (
        <div style={{ position: 'relative' }}>
          <div
            ref={mapContainerRef}
            style={{
              width: '100%',
              height: 360,
              borderRadius: 4,
              border: '1px solid #d1d5db',
              overflow: 'hidden',
              background: '#e5e7eb',
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: 12,
              bottom: 12,
              display: 'flex',
              gap: 6,
              zIndex: 5,
            }}
          >
            {selectedDelivery && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={recenterDriverLocation}
                style={{ boxShadow: '0 2px 6px rgba(0,0,0,0.22)' }}
              >
                ⌖ Recenter Location
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={recenterNagpurView}
              style={{ boxShadow: '0 2px 6px rgba(0,0,0,0.22)' }}
            >
              Fit Route
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: 320,
            borderRadius: 4,
            border: '1px solid #cbd5e1',
            background:
              'linear-gradient(to right, rgba(148,163,184,0.12) 1px, transparent 1px) 0 0 / 40px 40px, linear-gradient(to bottom, rgba(148,163,184,0.12) 1px, transparent 1px) 0 0 / 40px 40px, #f8fafc',
            overflow: 'hidden',
          }}
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
          >
            {deliveries.map((d) => {
              const completedPts = findNagpurRoadPath(
                { lat: d.originLat, lng: d.originLng },
                { lat: d.currentLat, lng: d.currentLng }
              )
                .map((p) => {
                  const pt = projectNagpurPoint(p.lat, p.lng);
                  return `${pt.xPct},${pt.yPct}`;
                })
                .join(' ');
              const activePts = findNagpurRoadPath(
                { lat: d.currentLat, lng: d.currentLng },
                { lat: d.destLat, lng: d.destLng }
              )
                .map((p) => {
                  const pt = projectNagpurPoint(p.lat, p.lng);
                  return `${pt.xPct},${pt.yPct}`;
                })
                .join(' ');
              return (
                <g key={d.orderId}>
                  <polyline
                    points={completedPts}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="0.8"
                    strokeDasharray="1.5 1"
                  />
                  <polyline
                    points={activePts}
                    fill="none"
                    stroke="#ea580c"
                    strokeWidth="1.2"
                  />
                </g>
              );
            })}
          </svg>

          {NAGPUR_HUBS.map((hub) => {
            const pt = projectNagpurPoint(hub.lat, hub.lng);
            return (
              <div
                key={hub.name}
                style={{
                  position: 'absolute',
                  left: `${pt.xPct}%`,
                  top: `${pt.yPct}%`,
                  transform: 'translate(-50%, -50%)',
                  fontSize: '0.72rem',
                  color: '#475569',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                • {hub.name}
              </div>
            );
          })}

          {deliveries.map((d) => {
            const o = projectNagpurPoint(d.originLat, d.originLng);
            const c = projectNagpurPoint(d.currentLat, d.currentLng);
            const dest = projectNagpurPoint(d.destLat, d.destLng);
            const isSelected = selectedDelivery?.orderId === d.orderId;
            return (
              <div key={d.orderId}>
                <div
                  title={`Pickup: ${d.sellerName}`}
                  style={{
                    position: 'absolute',
                    left: `${o.xPct}%`,
                    top: `${o.yPct}%`,
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: '#111827',
                    transform: 'translate(-50%, -50%)',
                  }}
                />
                <div
                  title={`Destination: ${d.shippingAddress}`}
                  style={{
                    position: 'absolute',
                    left: `${dest.xPct}%`,
                    top: `${dest.yPct}%`,
                    width: 11,
                    height: 11,
                    borderRadius: '50%',
                    background: '#166534',
                    border: '2px solid #fff',
                    transform: 'translate(-50%, -50%)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => onSelectOrder(d.orderId)}
                  title={`Driver: ${d.driverName} (${d.vehicleNumber})`}
                  style={{
                    position: 'absolute',
                    left: `${c.xPct}%`,
                    top: `${c.yPct}%`,
                    transform: 'translate(-50%, -50%)',
                    background: '#ea580c',
                    color: '#fff',
                    border: isSelected ? '2px solid #111827' : '2px solid #fff',
                    borderRadius: 12,
                    padding: '2px 8px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  DRIVER • {d.vehicleNumber} ({d.etaMinutes}m)
                </button>
              </div>
            );
          })}
        </div>
      )}

      {selectedDelivery && effectiveMetrics && (
        <div
          style={{
            marginTop: 10,
            paddingTop: 8,
            borderTop: '1px solid #e5e7eb',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div>
            <strong>{selectedDelivery.orderNumber}</strong> • Driver:{' '}
            <strong>{selectedDelivery.driverName}</strong> ({selectedDelivery.driverPhone}) •{' '}
            {selectedDelivery.vehicleNumber}
          </div>
          <div className="muted">
            Distance: <strong>{effectiveMetrics.distanceKm} km</strong> • Arriving:{' '}
            <strong>
              {formatArrivalClock(effectiveMetrics.estimatedArrivalAt, effectiveMetrics.etaMinutes)}
            </strong>{' '}
            ({effectiveMetrics.etaMinutes} min) • Live GPS:{' '}
            {selectedDelivery.currentLat.toFixed(4)}°N, {selectedDelivery.currentLng.toFixed(4)}°E
          </div>
        </div>
      )}
    </div>
  );
}
