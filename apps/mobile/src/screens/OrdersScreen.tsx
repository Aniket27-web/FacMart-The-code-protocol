import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import {
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { openInvoicePdf } from '../lib/openInvoicePdf.ts';

interface WebViewHandle {
  injectJavaScript(script: string): void;
}

interface MapWebViewProps {
  ref?: Ref<WebViewHandle>;
  originWhitelist?: string[];
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  source: { html: string; baseUrl?: string };
  onLoadEnd?: () => void;
  onMessage?: (event: { nativeEvent: { data: string } }) => void;
  onError?: (event: { nativeEvent: { description?: string } }) => void;
  style?: Record<string, unknown>;
}

const MapWebView = WebView as unknown as ComponentType<MapWebViewProps>;
import {
  estimateNagpurDeliveryEta,
  findNagpurRoadPath,
  formatArrivalClock,
  formatInr,
  NAGPUR_HUBS,
  NAGPUR_MAP_BOUNDS,
  pointAlongNagpurRoadPath,
  type FacMartApiClient,
  type Order,
  type OrderDeliveryTracking,
  type OrderInvoice,
  type OrderStatus,
  type UserRole,
} from '@facmart/shared';

// Static top-level reference so Expo/Metro inlines EXPO_PUBLIC_* cleanly at bundle time
const ENV_GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '';

interface OrdersScreenProps {
  api: FacMartApiClient;
  role: UserRole | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  googleMapsApiKey?: string | null;
}

const TRACKING_STEPS: OrderStatus[] = ['confirmed', 'packed', 'shipped', 'delivered'];

function projectPoint(lat: number, lng: number): { left: `${number}%`; top: `${number}%` } {
  const x = Math.min(
    94,
    Math.max(
      6,
      ((lng - NAGPUR_MAP_BOUNDS.minLng) /
        (NAGPUR_MAP_BOUNDS.maxLng - NAGPUR_MAP_BOUNDS.minLng)) *
        100
    )
  );
  const y = Math.min(
    92,
    Math.max(
      8,
      ((NAGPUR_MAP_BOUNDS.maxLat - lat) /
        (NAGPUR_MAP_BOUNDS.maxLat - NAGPUR_MAP_BOUNDS.minLat)) *
        100
    )
  );
  return { left: `${x}%`, top: `${y}%` };
}

function buildNagpurGoogleStaticMapUrl(
  apiKey: string,
  delivery: OrderDeliveryTracking,
  focusMode: 'route' | 'driver'
): string {
  const originPt = { lat: delivery.originLat, lng: delivery.originLng };
  const driverPt = { lat: delivery.currentLat, lng: delivery.currentLng };
  const destPt = { lat: delivery.destLat, lng: delivery.destLng };

  const completedCoords = findNagpurRoadPath(originPt, driverPt)
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join('|');
  const activeRoadCoords = findNagpurRoadPath(driverPt, destPt)
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join('|');

  const origin = `${delivery.originLat.toFixed(5)},${delivery.originLng.toFixed(5)}`;
  const current = `${delivery.currentLat.toFixed(5)},${delivery.currentLng.toFixed(5)}`;
  const dest = `${delivery.destLat.toFixed(5)},${delivery.destLng.toFixed(5)}`;
  const center =
    focusMode === 'driver'
      ? `${delivery.currentLat.toFixed(5)},${delivery.currentLng.toFixed(5)}`
      : `${NAGPUR_MAP_BOUNDS.centerLat},${NAGPUR_MAP_BOUNDS.centerLng}`;
  const params = new URLSearchParams({
    center,
    zoom: focusMode === 'driver' ? '14' : '11',
    size: '640x320',
    scale: '2',
    maptype: 'roadmap',
    key: apiKey,
  });
  return (
    `https://maps.googleapis.com/maps/api/staticmap?${params.toString()}` +
    `&path=${encodeURIComponent(`color:0x64748bcc|weight:3|${completedCoords}`)}` +
    `&path=${encodeURIComponent(`color:0xea580cff|weight:5|${activeRoadCoords}`)}` +
    `&markers=color:black|label:S|${encodeURIComponent(origin)}` +
    `&markers=color:orange|label:D|${encodeURIComponent(current)}` +
    `&markers=color:green|label:B|${encodeURIComponent(dest)}`
  );
}

function buildInteractiveGoogleMapHtml(apiKey: string): string {
  const safeKey = encodeURIComponent(apiKey);
  const boundsJson = JSON.stringify({
    north: NAGPUR_MAP_BOUNDS.maxLat,
    south: NAGPUR_MAP_BOUNDS.minLat,
    east: NAGPUR_MAP_BOUNDS.maxLng,
    west: NAGPUR_MAP_BOUNDS.minLng,
  });
  return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#e5e7eb;font-family:sans-serif;}</style>
</head>
<body>
<div id="map"></div>
<script>
(function(){
  var postErr = function(msg){
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: msg }));
    }
  };
  window.gm_authFailure = function(){
    postErr('Google Maps authentication failed: enable Maps JavaScript API, Directions API & billing, and check key restrictions (for Mobile WebView add http/https referrer or remove website-only restriction).');
  };
  var map = null, markers = [], lines = [], infoWin = null, latestState = null;

  function clearLayers(){
    for (var i = 0; i < markers.length; i++) markers[i].setMap(null);
    for (var j = 0; j < lines.length; j++) lines[j].setMap(null);
    markers = [];
    lines = [];
    if (infoWin) infoWin.close();
  }

  function renderState(){
    if (!map || !latestState || !window.google || !window.google.maps) return;
    var g = window.google.maps;
    clearLayers();
    var d = latestState.delivery;
    if (!d) return;

    var origin = { lat: d.originLat, lng: d.originLng };
    var driver = { lat: d.currentLat, lng: d.currentLng };
    var dest = { lat: d.destLat, lng: d.destLng };

    if (latestState.completedPath && latestState.completedPath.length >= 2) {
      lines.push(new g.Polyline({
        path: latestState.completedPath,
        strokeColor: '#64748b',
        strokeOpacity: 0.75,
        strokeWeight: 3,
        map: map
      }));
    }

    var fallbackLine = null;
    if (latestState.activePath && latestState.activePath.length >= 2) {
      fallbackLine = new g.Polyline({
        path: latestState.activePath,
        strokeColor: '#ea580c',
        strokeOpacity: 0.95,
        strokeWeight: 5,
        map: map
      });
      lines.push(fallbackLine);
    }

    var directions = new g.DirectionsService();
    if (d.status !== 'delivered' && d.status !== 'cancelled') {
      directions.route({
        origin: driver,
        destination: dest,
        travelMode: 'DRIVING'
      }, function(res, status){
        if (status === 'OK' && res && res.routes && res.routes[0] && res.routes[0].overview_path) {
          if (fallbackLine) fallbackLine.setMap(null);
          lines.push(new g.Polyline({
            path: res.routes[0].overview_path,
            strokeColor: '#ea580c',
            strokeOpacity: 0.95,
            strokeWeight: 5,
            map: map
          }));
        }
      });
    }

    markers.push(new g.Marker({
      position: origin, map: map, title: 'Pickup Hub: ' + d.sellerName,
      icon: { path: g.SymbolPath.CIRCLE, scale: 7, fillColor: '#111827', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 }
    }));
    markers.push(new g.Marker({
      position: dest, map: map, title: 'Buyer Gate: ' + d.shippingAddress,
      icon: { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: '#166534', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 }
    }));

    var driverMarker = new g.Marker({
      position: driver, map: map, zIndex: 999,
      label: { text: d.vehicleNumber, color: '#ffffff', fontSize: '10px', fontWeight: 'bold' },
      icon: { path: g.SymbolPath.CIRCLE, scale: 12, fillColor: '#ea580c', fillOpacity: 1, strokeColor: '#111827', strokeWeight: 2.5 }
    });
    infoWin = new g.InfoWindow({
      content: '<div style="font-size:12px;"><b>Driver: ' + d.driverName + '</b><br/>' + d.vehicleNumber + ' • ' + (d.distanceKm || '--') + ' km • ETA ' + d.etaMinutes + 'm</div>'
    });
    infoWin.open({ anchor: driverMarker, map: map });
    markers.push(driverMarker);

    if (latestState.focusMode === 'driver') {
      map.panTo(driver);
      map.setZoom(14);
    } else {
      var b = new g.LatLngBounds();
      b.extend(origin); b.extend(driver); b.extend(dest);
      map.fitBounds(b, 36);
    }
  }

  window.__facmartUpdate = function(nextState){
    latestState = nextState;
    renderState();
  };

  window.__initFacMartMap = function(){
    try {
      var g = window.google.maps;
      map = new g.Map(document.getElementById('map'), {
        center: { lat: ${NAGPUR_MAP_BOUNDS.centerLat}, lng: ${NAGPUR_MAP_BOUNDS.centerLng} },
        zoom: 11,
        minZoom: 10,
        maxZoom: 18,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
        restriction: { latLngBounds: ${boundsJson}, strictBounds: true }
      });
      renderState();
    } catch (e) {
      postErr('Map init error: ' + (e && e.message ? e.message : String(e)));
    }
  };

  var s = document.createElement('script');
  s.src = 'https://maps.googleapis.com/maps/api/js?key=${safeKey}&v=weekly&callback=__initFacMartMap';
  s.async = true;
  s.onerror = function(){ postErr('Failed to load Google Maps JS SDK (check mobile network or API key).'); };
  document.head.appendChild(s);
})();
</script>
</body>
</html>`;
}

export function OrdersScreen({
  api,
  role,
  isAuthenticated,
  onRequireAuth,
  googleMapsApiKey,
}: OrdersScreenProps) {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [deliveries, setDeliveries] = useState<OrderDeliveryTracking[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<OrderInvoice | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [mapLoadError, setMapLoadError] = useState(false);
  const [focusMode, setFocusMode] = useState<'route' | 'driver'>('route');

  const activeKey = (ENV_GOOGLE_MAPS_API_KEY || googleMapsApiKey || '').trim();

  const load = useCallback(() => {
    if (!isAuthenticated) return;
    Promise.all([api.listOrders({ limit: 30 }), api.listLiveDeliveryTracking()])
      .then(([ordRes, trkRes]) => {
        setOrders(ordRes.items);
        setDeliveries(trkRes.items);
        setSelectedOrderId((prev) => prev ?? trkRes.items[0]?.orderId ?? null);
      })
      .catch((err) => setMsg((err as Error).message));
  }, [api, isAuthenticated]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const hasActive = deliveries.some(
      (d) => d.status !== 'delivered' && d.status !== 'cancelled'
    );
    if (!hasActive) return;
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [isAuthenticated, deliveries, load]);

  if (!isAuthenticated) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>
          Sign in to track orders, view GST invoices, and see live Nagpur delivery locations.
        </Text>
        <Pressable style={styles.btn} onPress={onRequireAuth}>
          <Text style={styles.btnText}>Sign In</Text>
        </Pressable>
      </View>
    );
  }

  const selectedDelivery =
    deliveries.find((d) => d.orderId === selectedOrderId) ?? deliveries[0] ?? null;

  const mapHtml = useMemo(
    () => (activeKey ? buildInteractiveGoogleMapHtml(activeKey) : ''),
    [activeKey]
  );

  const pushMapState = useCallback(() => {
    if (!webViewRef.current || !selectedDelivery || Platform.OS === 'web') return;
    const completedPath = findNagpurRoadPath(
      { lat: selectedDelivery.originLat, lng: selectedDelivery.originLng },
      { lat: selectedDelivery.currentLat, lng: selectedDelivery.currentLng }
    );
    const activePath = findNagpurRoadPath(
      { lat: selectedDelivery.currentLat, lng: selectedDelivery.currentLng },
      { lat: selectedDelivery.destLat, lng: selectedDelivery.destLng }
    );
    const payload = JSON.stringify({
      delivery: selectedDelivery,
      completedPath,
      activePath,
      focusMode,
    });
    webViewRef.current.injectJavaScript(
      `window.__facmartUpdate && window.__facmartUpdate(${payload}); true;`
    );
  }, [selectedDelivery, focusMode]);

  useEffect(() => {
    pushMapState();
  }, [pushMapState]);

  const openInExternalGoogleMaps = useCallback((d: OrderDeliveryTracking) => {
    const url =
      `https://www.google.com/maps/dir/?api=1` +
      `&origin=${d.currentLat.toFixed(5)},${d.currentLng.toFixed(5)}` +
      `&destination=${d.destLat.toFixed(5)},${d.destLng.toFixed(5)}` +
      `&travelmode=driving`;
    Linking.openURL(url).catch((err) =>
      setMsg(`Unable to open Google Maps app: ${(err as Error).message}`)
    );
  }, []);

  const openInvoice = async (orderId: string) => {
    try {
      const res = await api.getOrderInvoice(orderId);
      setInvoice(res.invoice);
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const advanceRider = async (tracking: OrderDeliveryTracking) => {
    setMsg(null);
    const nextPos = pointAlongNagpurRoadPath(
      { lat: tracking.currentLat, lng: tracking.currentLng },
      { lat: tracking.destLat, lng: tracking.destLng },
      0.35
    );
    const nextEta = estimateNagpurDeliveryEta(
      nextPos,
      { lat: tracking.destLat, lng: tracking.destLng },
      tracking.status
    );
    try {
      await api.updateOrderTracking(tracking.orderId, {
        currentLat: nextPos.lat,
        currentLng: nextPos.lng,
        etaMinutes: nextEta.etaMinutes,
        trackingNote: `${nextEta.distanceKm} km remaining on Nagpur road toward ${tracking.shippingAddress}`,
      });
      setSelectedOrderId(tracking.orderId);
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const updateStatus = async (order: Order, status: OrderStatus) => {
    if (status === 'cancelled') {
      const doCancel = async () => {
        try {
          await api.updateOrderStatus(order.id, 'cancelled');
          setMsg(`Order ${order.orderNumber} cancelled and stock restored.`);
          load();
        } catch (err) {
          setMsg((err as Error).message);
        }
      };
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && !window.confirm(`Cancel order ${order.orderNumber}?`)) {
          return;
        }
        await doCancel();
      } else {
        Alert.alert(
          'Cancel Order',
          `Cancel order ${order.orderNumber}? Reserved stock will be released.`,
          [
            { text: 'Keep Order', style: 'cancel' },
            { text: 'Yes, Cancel Order', style: 'destructive', onPress: () => void doCancel() },
          ]
        );
      }
      return;
    }

    try {
      await api.updateOrderStatus(order.id, status);
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const handleDownloadPdf = async (orderId: string, invoiceNumber?: string) => {
    try {
      await openInvoicePdf(api, orderId, invoiceNumber);
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const nextSellerStatus = (status: OrderStatus): OrderStatus | null => {
    if (status === 'confirmed') return 'packed';
    if (status === 'packed') return 'shipped';
    if (status === 'shipped') return 'delivered';
    return null;
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.rowBetween}>
        <Text style={styles.heading}>Orders &amp; Live Nagpur Map ({orders.length})</Text>
        <Pressable style={styles.secBtn} onPress={load}>
          <Text style={styles.secBtnText}>Refresh GPS</Text>
        </Pressable>
      </View>

      {msg && <Text style={styles.msg}>{msg}</Text>}

      <View style={styles.card}>
        <View style={[styles.rowBetween, { marginBottom: 6, flexWrap: 'wrap', gap: 6 }]}>
          <Text style={{ fontWeight: '700' }}>
            Nagpur Live Delivery Map (Google Maps)
          </Text>
          {selectedDelivery && (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Pressable
                style={focusMode === 'driver' ? styles.btnSm : styles.secBtn}
                onPress={() => {
                  setFocusMode('driver');
                  setSelectedOrderId(selectedDelivery.orderId);
                }}
              >
                <Text style={focusMode === 'driver' ? styles.btnText : styles.secBtnText}>
                  Recenter Driver
                </Text>
              </Pressable>
              <Pressable
                style={focusMode === 'route' ? styles.btnSm : styles.secBtn}
                onPress={() => setFocusMode('route')}
              >
                <Text style={focusMode === 'route' ? styles.btnText : styles.secBtnText}>
                  Nagpur Route
                </Text>
              </Pressable>
            </View>
          )}
        </View>
        {selectedDelivery && activeKey && !mapLoadError ? (
          Platform.OS === 'web' ? (
            <Image
              source={{ uri: buildNagpurGoogleStaticMapUrl(activeKey, selectedDelivery, focusMode) }}
              style={styles.mapBoxImg}
              resizeMode="cover"
              onError={() => {
                setMapLoadError(true);
                setMsg(
                  'Google Maps Static API failed to load (enable Maps Static API & check HTTP referrer restrictions).'
                );
              }}
            />
          ) : (
            <View style={styles.mapBoxImg}>
              <MapWebView
                ref={webViewRef}
                originWhitelist={['*']}
                javaScriptEnabled
                domStorageEnabled
                source={{
                  html: mapHtml,
                  baseUrl: 'https://fac-mart-the-code-protocol-1-iizo.vercel.app',
                }}
                onLoadEnd={pushMapState}
                onMessage={(event) => {
                  try {
                    const parsed = JSON.parse(event.nativeEvent.data) as {
                      type?: string;
                      message?: string;
                    };
                    if (parsed.type === 'error' && parsed.message) {
                      setMapLoadError(true);
                      setMsg(parsed.message);
                    }
                  } catch {
                    // ignore non-JSON messages
                  }
                }}
                onError={(syntheticEvent) => {
                  setMapLoadError(true);
                  setMsg(
                    `WebView error: ${syntheticEvent.nativeEvent.description || 'Unable to load map'}`
                  );
                }}
                style={{ flex: 1, backgroundColor: '#e5e7eb' }}
              />
            </View>
          )
        ) : (
          <View style={styles.nagpurCanvas}>
            {NAGPUR_HUBS.map((hub) => (
              <Text key={hub.name} style={[styles.hubDot, projectPoint(hub.lat, hub.lng)]}>
                • {hub.name}
              </Text>
            ))}
            {deliveries.map((d) => {
              const cur = projectPoint(d.currentLat, d.currentLng);
              const dest = projectPoint(d.destLat, d.destLng);
              const roadNodes = findNagpurRoadPath(
                { lat: d.currentLat, lng: d.currentLng },
                { lat: d.destLat, lng: d.destLng }
              );
              return (
                <View key={d.orderId}>
                  {roadNodes.map((pt, idx) => (
                    <View
                      key={`${d.orderId}-road-${idx}`}
                      style={[styles.roadNode, projectPoint(pt.lat, pt.lng)]}
                    />
                  ))}
                  <View style={[styles.destPin, dest]} />
                  <Pressable
                    style={[
                      styles.riderPin,
                      cur,
                      selectedDelivery?.orderId === d.orderId && styles.riderPinSelected,
                    ]}
                    onPress={() => setSelectedOrderId(d.orderId)}
                  >
                    <Text style={styles.riderPinText}>
                      DRIVER • {d.vehicleNumber} ({d.etaMinutes}m)
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}

        {selectedDelivery ? (
          <View style={{ marginTop: 8 }}>
            <Text style={{ fontWeight: '700' }}>
              {selectedDelivery.orderNumber} • Driver: {selectedDelivery.driverName} (
              {selectedDelivery.vehicleNumber})
            </Text>
            <Text style={styles.muted}>
              Distance: {selectedDelivery.distanceKm ?? '--'} km • Arriving:{' '}
              {formatArrivalClock(
                selectedDelivery.estimatedArrivalAt,
                selectedDelivery.etaMinutes
              )}{' '}
              ({selectedDelivery.etaMinutes} min)
            </Text>
            <Text style={styles.muted}>
              {selectedDelivery.driverPhone} • Live GPS:{' '}
              {selectedDelivery.currentLat.toFixed(4)}°N, {selectedDelivery.currentLng.toFixed(4)}°E
            </Text>
            <Text style={styles.muted}>{selectedDelivery.trackingNote}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <Pressable
                style={styles.secBtn}
                onPress={() => openInExternalGoogleMaps(selectedDelivery)}
              >
                <Text style={styles.secBtnText}>Open Route in Google Maps</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Text style={styles.muted}>Place an order to track your delivery guy live in Nagpur.</Text>
        )}
      </View>

      {orders.length === 0 ? (
        <Text style={styles.muted}>No orders yet.</Text>
      ) : (
        orders.map((o) => {
          const tracking = deliveries.find((d) => d.orderId === o.id);
          const stepIdx = TRACKING_STEPS.indexOf(o.status);
          const nextStatus = nextSellerStatus(o.status);
          return (
            <View
              key={o.id}
              style={[
                styles.card,
                selectedOrderId === o.id && { borderColor: '#ea580c', borderWidth: 1.5 },
              ]}
            >
              <Text style={{ fontWeight: '700' }}>
                {o.orderNumber} • {o.status.toUpperCase()} ({o.paymentStatus})
              </Text>
              <Text style={styles.muted}>Seller: {o.sellerName}</Text>
              <Text style={styles.muted}>
                Ship to: {o.shippingAddress}, {o.shippingCity} ({o.shippingPincode})
              </Text>

              {o.status !== 'cancelled' && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                  {TRACKING_STEPS.map((st, idx) => (
                    <Text
                      key={st}
                      style={[
                        styles.stepPill,
                        stepIdx >= idx && styles.stepPillDone,
                      ]}
                    >
                      {idx + 1}.{st}
                    </Text>
                  ))}
                </View>
              )}

              <View style={[styles.rowBetween, { marginTop: 8, flexWrap: 'wrap', gap: 6 }]}>
                <Text style={styles.total}>{formatInr(o.totalPaise)}</Text>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {tracking && (
                    <Pressable style={styles.secBtn} onPress={() => setSelectedOrderId(o.id)}>
                      <Text style={styles.secBtnText}>Track Map</Text>
                    </Pressable>
                  )}
                  <Pressable style={styles.secBtn} onPress={() => openInvoice(o.id)}>
                    <Text style={styles.secBtnText}>Invoice</Text>
                  </Pressable>
                  <Pressable
                    style={styles.secBtn}
                    onPress={() => handleDownloadPdf(o.id, `INV-${o.orderNumber}`)}
                  >
                    <Text style={styles.secBtnText}>PDF</Text>
                  </Pressable>
                  {(role === 'seller' || role === 'admin') && nextStatus && (
                    <Pressable style={styles.btnSm} onPress={() => updateStatus(o, nextStatus)}>
                      <Text style={styles.btnText}>{nextStatus}</Text>
                    </Pressable>
                  )}
                  {(role === 'seller' || role === 'admin') &&
                    tracking &&
                    o.status !== 'delivered' &&
                    o.status !== 'cancelled' && (
                      <Pressable style={styles.btnSm} onPress={() => advanceRider(tracking)}>
                        <Text style={styles.btnText}>Move GPS</Text>
                      </Pressable>
                    )}
                  {(o.status === 'pending_payment' || o.status === 'confirmed') && (
                    <Pressable style={styles.cancelBtn} onPress={() => updateStatus(o, 'cancelled')}>
                      <Text style={styles.cancelBtnText}>Cancel</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          );
        })
      )}

      <Modal visible={Boolean(invoice)} animationType="slide">
        {invoice && (
          <ScrollView style={{ flex: 1, padding: 16, backgroundColor: '#fff' }}>
            <View style={[styles.rowBetween, { marginBottom: 12 }]}>
              <Pressable onPress={() => setInvoice(null)}>
                <Text style={{ fontWeight: '700', color: '#111827' }}>Close Invoice</Text>
              </Pressable>
              <Pressable
                style={styles.btnSm}
                onPress={() => handleDownloadPdf(invoice.orderId, invoice.invoiceNumber)}
              >
                <Text style={styles.btnText}>Download PDF</Text>
              </Pressable>
            </View>
            <View style={{ borderWidth: 1, borderColor: '#d1d5db', padding: 14, borderRadius: 4 }}>
              <Text style={{ fontSize: 17, fontWeight: '700' }}>TAX INVOICE</Text>
              <Text style={styles.muted}>Invoice No: {invoice.invoiceNumber}</Text>
              <Text style={styles.muted}>Order: {invoice.orderNumber}</Text>
              <Text style={styles.subHead}>Seller</Text>
              <Text>{invoice.sellerName}</Text>
              <Text style={styles.muted}>
                {invoice.sellerAddress}, {invoice.sellerCity} - {invoice.sellerPincode}
              </Text>
              <Text style={styles.subHead}>Buyer &amp; Shipping</Text>
              <Text>{invoice.buyerName}</Text>
              <Text style={styles.muted}>
                {invoice.shippingAddress}, {invoice.shippingCity} - {invoice.shippingPincode}
              </Text>
              <Text style={styles.subHead}>Items</Text>
              {invoice.items.map((it) => (
                <Text key={it.id} style={{ marginBottom: 4 }}>
                  {it.productName} ({it.sku}) × {it.quantity} = {formatInr(it.lineTotalPaise)}
                </Text>
              ))}
              <Text style={styles.total}>Grand Total: {formatInr(invoice.totalPaise)}</Text>
            </View>
          </ScrollView>
        )}
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 12 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  heading: { fontSize: 16, fontWeight: '700', marginVertical: 8 },
  subHead: { fontSize: 13, fontWeight: '700', marginTop: 10, marginBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  mapBoxImg: {
    width: '100%',
    height: 250,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    overflow: 'hidden',
  },
  nagpurCanvas: {
    height: 210,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  hubDot: { position: 'absolute', fontSize: 10, color: '#64748b' },
  roadNode: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fb923c',
  },
  destPin: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#166534',
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  riderPin: {
    position: 'absolute',
    backgroundColor: '#ea580c',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  riderPinSelected: { borderColor: '#111827', borderWidth: 2 },
  riderPinText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  stepPill: {
    fontSize: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 3,
    backgroundColor: '#e5e7eb',
    color: '#475569',
  },
  stepPillDone: { backgroundColor: '#dcfce7', color: '#166534', fontWeight: '700' },
  total: { fontWeight: '700', fontSize: 15 },
  btn: { backgroundColor: '#ea580c', padding: 10, borderRadius: 4, alignItems: 'center', marginTop: 8 },
  btnSm: { backgroundColor: '#ea580c', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4 },
  btnText: { fontWeight: '600', color: '#ffffff', fontSize: 12 },
  secBtn: { borderWidth: 1, borderColor: '#ea580c', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4 },
  secBtnText: { fontSize: 12, fontWeight: '600', color: '#ea580c' },
  cancelBtn: {
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  cancelBtnText: { fontSize: 12, fontWeight: '600', color: '#b91c1c' },
  muted: { fontSize: 12, color: '#475569' },
  msg: { color: '#b91c1c', fontWeight: '700', marginBottom: 6 },
});
