import { useEffect, useState } from 'react';
import {
  formatInr,
  type FacMartApiClient,
  type Order,
  type OrderInvoice,
  type OrderStatus,
  type UserRole,
} from '@facmart/shared';
import { InvoiceModal } from './InvoiceModal.tsx';

interface OrdersViewProps {
  api: FacMartApiClient;
  role: UserRole;
}

export function OrdersView({ api, role }: OrdersViewProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<OrderInvoice | null>(null);

  const load = () => {
    setLoading(true);
    api
      .listOrders({ limit: 30 })
      .then((res) => setOrders(res.items))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [api]);

  const updateStatus = async (orderId: string, status: OrderStatus) => {
    setError(null);
    try {
      await api.updateOrderStatus(orderId, status);
      load();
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
      <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Orders &amp; Tax Invoices</h2>
      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="card">Loading orders...</div>
      ) : orders.length === 0 ? (
        <div className="card muted">No orders yet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {orders.map((order) => {
            const nextStatus = nextSellerStatus(order.status);
            return (
              <div key={order.id} className="card">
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

                <ul className="muted" style={{ marginTop: 8, paddingLeft: 18 }}>
                  {order.items.map((item) => (
                    <li key={item.id}>
                      {item.productName} ({item.sku}) × {item.quantity} @{' '}
                      {formatInr(item.unitPricePaise)} = {formatInr(item.lineTotalPaise)}
                    </li>
                  ))}
                </ul>

                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openInvoice(order.id)}
                  >
                    View Tax Invoice
                  </button>
                  {(role === 'seller' || role === 'admin') && nextStatus && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => updateStatus(order.id, nextStatus)}
                    >
                      Mark as {nextStatus}
                    </button>
                  )}
                  {(order.status === 'pending_payment' || order.status === 'confirmed') && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => updateStatus(order.id, 'cancelled')}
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
        <InvoiceModal invoice={activeInvoice} onClose={() => setActiveInvoice(null)} />
      )}
    </div>
  );
}
