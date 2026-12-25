import { useCallback, useEffect, useState } from 'react';
import {
  estimateNagpurDeliveryEta,
  formatArrivalClock,
  formatInr,
  pointAlongNagpurRoadPath,
  type FacMartApiClient,
  type Order,
  type OrderDeliveryTracking,
  type OrderInvoice,
  type OrderStatus,
  type UserRole,
} from '@facmart/shared';
import { InvoiceModal } from './InvoiceModal.tsx';
import { NagpurLiveMap } from './NagpurLiveMap.tsx';
import { triggerInvoicePdfDownload } from '../lib/invoiceDownload.ts';

interface OrdersViewProps {
  api: FacMartApiClient;
  role: UserRole | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  googleMapsApiKey?: string | null;
}

const TRACKING_STEPS: OrderStatus[] = ['confirmed', 'packed', 'shipped', 'delivered'];

export function OrdersView({
  api,
  role,
  isAuthenticated,
  onRequireAuth,
  googleMapsApiKey,
}: OrdersViewProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [deliveries, setDeliveries] = useState<OrderDeliveryTracking[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<OrderInvoice | null>(null);

  const load = useCallback(
    (showSpinner = false) => {
      if (!isAuthenticated) return;
      if (showSpinner) setLoading(true);
      Promise.all([api.listOrders({ limit: 30 }), api.listLiveDeliveryTracking()])
        .then(([ordersRes, trackingRes]) => {
          setOrders(ordersRes.items);
          setDeliveries(trackingRes.items);
          setSelectedOrderId((prev) => prev ?? trackingRes.items[0]?.orderId ?? null);
        })
        .catch((err) => setError((err as Error).message))
        .finally(() => {
          if (showSpinner) setLoading(false);
        });
    },
    [api, isAuthenticated]
  );

  useEffect(() => {
    load(true);
  }, [load]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = setInterval(() => load(false), 8000);
    return () => clearInterval(timer);
  }, [isAuthenticated, load]);

  if (!isAuthenticated) {
    return (
      <div className="card">
        <h2>Orders, Tracking &amp; Nagpur Live Delivery Map</h2>
        <p className="muted">
          Please sign in to track order progress, view GST invoices, and see delivery riders live on
          the Nagpur Mapbox map.
        </p>
        <button type="button" className="btn btn-primary" onClick={onRequireAuth}>
          Sign In to View Orders
        </button>
      </div>
    );
  }

  const updateStatus = async (order: Order, status: OrderStatus) => {
    if (status === 'cancelled') {
      const ok = window.confirm(
        `Cancel order ${order.orderNumber}? Reserved stock will be restored immediately.`
      );
      if (!ok) return;
    }
    setError(null);
    setInfo(null);
    try {
      await api.updateOrderStatus(order.id, status);
      setInfo(
        status === 'cancelled'
          ? `Order ${order.orderNumber} cancelled and stock restored.`
          : `Order ${order.orderNumber} marked as ${status}.`
      );
      load(false);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDownloadPdf = async (order: Order) => {
    setError(null);
    try {
      await triggerInvoicePdfDownload(api, order.id, `INV-${order.orderNumber}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const advanceRiderStep = async (tracking: OrderDeliveryTracking) => {
    setError(null);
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
      load(false);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openInvoice = async (orderId: string) => {
    setError(null);
    try {
      const res = await api.getOrderInvoice(orderId);
      setActiveInvoice(res.invoice);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const nextSellerStatus = (status: OrderStatus): OrderStatus | null => {
    if (status === 'confirmed') return 'packed';
    if (status === 'packed') return 'shipped';
    if (status === 'shipped') return 'delivered';
    return null;
  };

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Orders, Tracking &amp; Live Nagpur Delivery</h2>
        <button type="button" className="btn btn-sm" onClick={() => load(true)}>
          Refresh Live GPS
        </button>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      <NagpurLiveMap
        deliveries={deliveries}
        selectedOrderId={selectedOrderId}
        onSelectOrder={setSelectedOrderId}
        serverGoogleMapsKey={googleMapsApiKey}
      />

      {loading ? (
        <div className="card">Loading orders...</div>
      ) : orders.length === 0 ? (
        <div className="card muted">No orders yet. Add spare parts to cart to place an order.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {orders.map((order) => {
            const nextStatus = nextSellerStatus(order.status);
            const tracking = deliveries.find((d) => d.orderId === order.id);
            const currentStepIdx = TRACKING_STEPS.indexOf(order.status);
            return (
              <div
                key={order.id}
                className="card"
                style={{
                  borderColor: selectedOrderId === order.id ? '#ea580c' : undefined,
                }}
              >
                <div className="row-between">
                  <div>
                    <strong>{order.orderNumber}</strong>{' '}
                    <span className="badge">{order.status}</span>{' '}
                    <span className="badge">{order.paymentStatus}</span>
                    {order.rfqId && <span className="badge badge-warn">RFQ Order</span>}
                    <div className="muted">
                      Seller: {order.sellerName} • Buyer: {order.buyerName} • Ship to:{' '}
                      {order.shippingAddress}, {order.shippingCity} ({order.shippingPincode})
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="price">{formatInr(order.totalPaise)}</div>
                    <div className="muted">{new Date(order.createdAt).toLocaleString()}</div>
                  </div>
                </div>

                {order.status !== 'cancelled' && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    {TRACKING_STEPS.map((step, idx) => {
                      const done = currentStepIdx >= idx;
                      return (
                        <span
                          key={step}
                          className={`badge ${done ? 'badge-verified' : ''}`}
                          style={{ opacity: done ? 1 : 0.45 }}
                        >
                          {idx + 1}. {step}
                        </span>
                      );
                    })}
                  </div>
                )}

                {tracking && (
                  <div className="muted" style={{ marginTop: 6 }}>
                    Driver: <strong>{tracking.driverName}</strong> ({tracking.driverPhone}) •{' '}
                    {tracking.vehicleNumber} • Distance:{' '}
                    <strong>{tracking.distanceKm ?? '--'} km</strong> • Arriving{' '}
                    <strong>
                      {formatArrivalClock(tracking.estimatedArrivalAt, tracking.etaMinutes)}
                    </strong>{' '}
                    ({tracking.etaMinutes} min) • {tracking.currentLat.toFixed(4)}°N,{' '}
                    {tracking.currentLng.toFixed(4)}°E
                  </div>
                )}

                <ul className="muted" style={{ marginTop: 8, paddingLeft: 18 }}>
                  {order.items.map((item) => (
                    <li key={item.id}>
                      {item.productName} ({item.sku}) × {item.quantity} @{' '}
                      {formatInr(item.unitPricePaise)} = {formatInr(item.lineTotalPaise)}
                    </li>
                  ))}
                </ul>

                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {tracking && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSelectedOrderId(order.id)}
                    >
                      Track on Nagpur Map
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openInvoice(order.id)}
                  >
                    View Tax Invoice
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleDownloadPdf(order)}
                  >
                    Download PDF
                  </button>
                  {(role === 'seller' || role === 'admin') && nextStatus && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => updateStatus(order, nextStatus)}
                    >
                      Mark as {nextStatus}
                    </button>
                  )}
                  {(role === 'seller' || role === 'admin') && tracking && order.status !== 'delivered' && order.status !== 'cancelled' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => advanceRiderStep(tracking)}
                    >
                      Update Rider GPS
                    </button>
                  )}
                  {(order.status === 'pending_payment' || order.status === 'confirmed') && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => updateStatus(order, 'cancelled')}
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeInvoice && (
        <InvoiceModal api={api} invoice={activeInvoice} onClose={() => setActiveInvoice(null)} />
      )}
    </div>
  );
}
