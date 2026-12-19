import { useEffect, useState } from 'react';
import {
  formatInr,
  type BuyerAddress,
  type CartSummary,
  type FacMartApiClient,
  type OrderInvoice,
} from '@facmart/shared';
import { resolveWebAssetUrl } from '../lib/api.ts';
import { InvoiceModal } from './InvoiceModal.tsx';

interface CartCheckoutViewProps {
  api: FacMartApiClient;
  cart: CartSummary | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onRefreshCart: () => void;
  onOrderPlaced: () => void;
  onViewOrders: () => void;
}

export function CartCheckoutView({
  api,
  cart,
  isAuthenticated,
  onRequireAuth,
  onRefreshCart,
  onOrderPlaced,
  onViewOrders,
}: CartCheckoutViewProps) {
  const [addresses, setAddresses] = useState<BuyerAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('custom');
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);

  const [newLabel, setNewLabel] = useState('');
  const [newRecipient, setNewRecipient] = useState('');
  const [newPhone, setNewPhone] = useState('+919800000000');
  const [address, setAddress] = useState('Plot E-18, Hingna MIDC');
  const [city, setCity] = useState('Nagpur');
  const [pincode, setPincode] = useState('440016');

  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'netbanking' | 'credit_terms'>('upi');
  const [paymentNote, setPaymentNote] = useState('stores@okicici');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<OrderInvoice | null>(null);

  const loadAddresses = () => {
    if (!isAuthenticated) return;
    api
      .listAddresses()
      .then((res) => {
        setAddresses(res.items);
        const def = res.items.find((a) => a.isDefault) ?? res.items[0];
        if (def) {
          setSelectedAddressId(def.id);
          setAddress(def.addressLine);
          setCity(def.city);
          setPincode(def.pincode);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadAddresses();
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    return (
      <div className="card">
        <h2>Cart &amp; Checkout</h2>
        <p className="muted">Please sign in to select a delivery address, pay, and generate an invoice.</p>
        <button type="button" className="btn btn-primary" onClick={onRequireAuth}>
          Sign In to Continue
        </button>
      </div>
    );
  }

  const selectSavedAddress = (addr: BuyerAddress) => {
    setSelectedAddressId(addr.id);
    setAddress(addr.addressLine);
    setCity(addr.city);
    setPincode(addr.pincode);
  };

  const handleSaveNewAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.createAddress({
        label: newLabel || 'Factory Gate',
        recipientName: newRecipient,
        phone: newPhone,
        addressLine: address,
        city,
        pincode,
        isDefault: true,
      });
      setShowNewAddressForm(false);
      setNewLabel('');
      setNewRecipient('');
      loadAddresses();
      selectSavedAddress(res.address);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const updateQty = async (itemId: string, qty: number) => {
    setError(null);
    try {
      await api.updateCartItem(itemId, qty);
      onRefreshCart();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const removeItem = async (itemId: string) => {
    setError(null);
    try {
      await api.removeCartItem(itemId);
      onRefreshCart();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const checkoutRes = await api.checkout({
        shippingAddress: address,
        shippingCity: city,
        shippingPincode: pincode,
        paymentMethod,
      });

      const confirmed = await api.confirmDemoPayment({
        paymentReference: checkoutRes.paymentIntent.reference,
        status: 'paid',
      });

      setSuccess(
        `Payment confirmed for ${confirmed.orders.map((o) => o.orderNumber).join(', ')}.`
      );
      onRefreshCart();
      if (confirmed.orders[0]) {
        const invRes = await api.getOrderInvoice(confirmed.orders[0].id);
        setInvoice(invRes.invoice);
      }
      onOrderPlaced();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const items = cart?.items ?? [];

  return (
    <div>
      <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Cart, Delivery Address &amp; Payment</h2>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      {items.length === 0 ? (
        <div className="card muted">Your cart is empty. Browse the catalog to add spare parts.</div>
      ) : (
        <div className="grid-2">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.map((item) => (
              <div key={item.id} className="card">
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <img
                    className="part-thumb-sm"
                    src={resolveWebAssetUrl(item.productImageUrl)}
                    alt={item.productName}
                  />
                  <div style={{ flex: 1 }}>
                    <strong>{item.productName}</strong>
                    <div className="muted">
                      Seller: {item.sellerName} • SKU: {item.sku}
                    </div>
                    <div className="muted">
                      Unit: {formatInr(item.effectiveUnitPricePaise)} + {item.gstRatePercent}% GST
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="price">{formatInr(item.lineTotalPaise)}</div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={item.quantity <= item.minOrderQty}
                        onClick={() => updateQty(item.id, item.quantity - 1)}
                      >
                        -
                      </button>
                      <span style={{ padding: '4px 6px' }}>{item.quantity}</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={item.quantity >= item.stockQty}
                        onClick={() => updateQty(item.id, item.quantity + 1)}
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => removeItem(item.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card">
              <div className="row-between" style={{ marginBottom: 8 }}>
                <strong>1. Select Delivery Address</strong>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowNewAddressForm(!showNewAddressForm)}
                >
                  {showNewAddressForm ? 'Cancel' : '+ Add Address'}
                </button>
              </div>

              {addresses.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                  {addresses.map((a) => (
                    <label
                      key={a.id}
                      style={{
                        display: 'flex',
                        gap: 8,
                        padding: 8,
                        border: '1px solid',
                        borderColor: selectedAddressId === a.id ? '#111827' : '#e5e7eb',
                        borderRadius: 4,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="saved-addr"
                        checked={selectedAddressId === a.id}
                        onChange={() => selectSavedAddress(a)}
                      />
                      <div>
                        <strong>{a.label}</strong> ({a.recipientName}, {a.phone})
                        <div className="muted">
                          {a.addressLine}, {a.city} - {a.pincode}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {showNewAddressForm && (
                <form
                  onSubmit={handleSaveNewAddress}
                  style={{ borderTop: '1px solid #e5e7eb', paddingTop: 10 }}
                >
                  <div className="grid-2">
                    <div className="field">
                      <label>Address Label</label>
                      <input
                        placeholder="e.g. Plant 2 Main Gate"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Recipient Name</label>
                      <input
                        required
                        value={newRecipient}
                        onChange={(e) => setNewRecipient(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>Phone</label>
                    <input required value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Plot / Street Address</label>
                    <input required value={address} onChange={(e) => setAddress(e.target.value)} />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>City</label>
                      <input required value={city} onChange={(e) => setCity(e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Pincode</label>
                      <input required value={pincode} onChange={(e) => setPincode(e.target.value)} />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-sm btn-primary">
                    Save Address
                  </button>
                </form>
              )}
            </div>

            <form className="card" onSubmit={handleCheckout}>
              <strong>2. Payment &amp; Tax Invoice</strong>
              <div style={{ marginTop: 10 }}>
                <div className="row-between">
                  <span className="muted">Subtotal ({cart?.sellerCount} shipment)</span>
                  <span>{formatInr(cart?.subtotalPaise ?? 0)}</span>
                </div>
                <div className="row-between">
                  <span className="muted">GST (CGST + SGST)</span>
                  <span>{formatInr(cart?.gstPaise ?? 0)}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Delivery Fee</span>
                  <span>{formatInr(cart?.deliveryFeePaise ?? 0)}</span>
                </div>
                <hr />
                <div className="row-between" style={{ marginBottom: 12 }}>
                  <strong>Total Payable</strong>
                  <span className="price">{formatInr(cart?.totalPaise ?? 0)}</span>
                </div>
              </div>

              <div className="field">
                <label>Delivery Address</label>
                <input
                  value={address}
                  onChange={(e) => {
                    setSelectedAddressId('custom');
                    setAddress(e.target.value);
                  }}
                  required
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>City</label>
                  <input value={city} onChange={(e) => setCity(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Pincode</label>
                  <input value={pincode} onChange={(e) => setPincode(e.target.value)} required />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                  >
                    <option value="upi">UPI</option>
                    <option value="card">Corporate / Debit Card</option>
                    <option value="netbanking">NetBanking</option>
                    <option value="credit_terms">B2B Credit Terms</option>
                  </select>
                </div>
                <div className="field">
                  <label>
                    {paymentMethod === 'upi'
                      ? 'UPI ID'
                      : paymentMethod === 'credit_terms'
                      ? 'PO Reference'
                      : 'Reference / Last 4'}
                  </label>
                  <input
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    required
                  />
                </div>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={busy}
              >
                {busy ? 'Processing Payment...' : 'Pay & Generate Tax Invoice'}
              </button>
            </form>
          </div>
        </div>
      )}

      {invoice && (
        <InvoiceModal
          invoice={invoice}
          onClose={() => {
            setInvoice(null);
            onViewOrders();
          }}
        />
      )}
    </div>
  );
}
