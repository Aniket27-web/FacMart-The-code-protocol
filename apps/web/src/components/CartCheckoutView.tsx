import { useEffect, useState } from 'react';
import {
  ApiClientError,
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
  demoMode?: boolean;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onRefreshCart: () => void;
  onOrderPlaced: () => void;
  onViewOrders: () => void;
}

export function CartCheckoutView({
  api,
  cart,
  demoMode = import.meta.env.DEV,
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
  const [newAddressLine, setNewAddressLine] = useState('');
  const [newCity, setNewCity] = useState('Nagpur');
  const [newPincode, setNewPincode] = useState('440016');
  const [newIsDefault, setNewIsDefault] = useState(true);
  const [savingAddress, setSavingAddress] = useState(false);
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
    setSuccess(null);
    setSavingAddress(true);
    try {
      const res = await api.createAddress({
        label: newLabel.trim() || 'Factory Gate',
        recipientName: newRecipient,
        phone: newPhone,
        addressLine: newAddressLine,
        city: newCity,
        pincode: newPincode,
        isDefault: newIsDefault,
      });
      setShowNewAddressForm(false);
      setNewLabel('');
      setNewRecipient('');
      setNewAddressLine('');
      setNewCity('Nagpur');
      setNewPincode('440016');
      setNewIsDefault(true);
      loadAddresses();
      selectSavedAddress(res.address);
      setSuccess(`Saved delivery address "${res.address.label}".`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (addressId: string) => {
    setError(null);
    setSuccess(null);
    try {
      await api.deleteAddress(addressId);
      if (selectedAddressId === addressId) {
        setSelectedAddressId('custom');
      }
      loadAddresses();
      setSuccess('Delivery address removed.');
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

      const orderNumbers = checkoutRes.orders.map((o) => o.orderNumber).join(', ');
      let finalOrders = checkoutRes.orders;
      let statusMessage = `Order ${orderNumbers} placed (Ref: ${checkoutRes.paymentIntent.reference}). Awaiting payment confirmation.`;

      if (demoMode) {
        try {
          const confirmed = await api.confirmDemoPayment({
            paymentReference: checkoutRes.paymentIntent.reference,
            status: 'paid',
          });
          finalOrders = confirmed.orders;
          statusMessage = `Payment confirmed for ${confirmed.orders.map((o) => o.orderNumber).join(', ')}.`;
        } catch (confirmErr) {
          if (!(confirmErr instanceof ApiClientError && confirmErr.code === 'DISABLED_IN_PRODUCTION')) {
            throw confirmErr;
          }
        }
      }

      setSuccess(statusMessage);
      onRefreshCart();
      if (finalOrders[0]) {
        const invRes = await api.getOrderInvoice(finalOrders[0].id);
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

      <div className="grid-2">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.length === 0 ? (
            <div className="card muted">
              Your cart is empty. Browse the catalog to add spare parts, or save your delivery addresses on the right.
            </div>
          ) : (
            items.map((item) => (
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
            ))
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong>1. Delivery Addresses</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowNewAddressForm(!showNewAddressForm)}
              >
                {showNewAddressForm ? 'Cancel' : '+ Add Address'}
              </button>
            </div>

            {addresses.length === 0 ? (
              <div className="muted" style={{ marginBottom: 8 }}>
                No saved addresses yet. Click "+ Add Address" to save your factory or shop address.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                {addresses.map((a) => (
                  <div
                    key={a.id}
                    className="row-between"
                    style={{
                      gap: 8,
                      padding: 8,
                      border: '1px solid',
                      borderColor: selectedAddressId === a.id ? '#ea580c' : '#e5e7eb',
                      borderRadius: 4,
                      alignItems: 'flex-start',
                    }}
                  >
                    <label style={{ display: 'flex', gap: 8, cursor: 'pointer', flex: 1 }}>
                      <input
                        type="radio"
                        name="saved-addr"
                        checked={selectedAddressId === a.id}
                        onChange={() => selectSavedAddress(a)}
                      />
                      <div>
                        <strong>{a.label}</strong>{' '}
                        {a.isDefault && <span className="badge badge-verified">Default</span>} ({a.recipientName}, {a.phone})
                        <div className="muted">
                          {a.addressLine}, {a.city} - {a.pincode}
                        </div>
                      </div>
                    </label>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDeleteAddress(a.id)}
                    >
                      Remove
                    </button>
                  </div>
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
                  <input
                    required
                    placeholder="e.g. Plot E-18, Hingna MIDC"
                    value={newAddressLine}
                    onChange={(e) => setNewAddressLine(e.target.value)}
                  />
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>City</label>
                    <input required value={newCity} onChange={(e) => setNewCity(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Pincode</label>
                    <input
                      required
                      value={newPincode}
                      onChange={(e) => setNewPincode(e.target.value)}
                    />
                  </div>
                </div>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                  <input
                    type="checkbox"
                    checked={newIsDefault}
                    onChange={(e) => setNewIsDefault(e.target.checked)}
                  />
                  <span>Set as default delivery address</span>
                </label>
                <button type="submit" className="btn btn-sm btn-primary" disabled={savingAddress}>
                  {savingAddress ? 'Saving...' : 'Save Address'}
                </button>
              </form>
            )}
          </div>

          {items.length > 0 && (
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
          )}
        </div>
      </div>

      {invoice && (
        <InvoiceModal
          api={api}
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
