import { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ApiClientError,
  formatInr,
  type BuyerAddress,
  type CartSummary,
  type FacMartApiClient,
  type Order,
  type OrderInvoice,
} from '@facmart/shared';
import { resolveAssetUrl } from '../lib/api.ts';
import { openInvoicePdf } from '../lib/openInvoicePdf.ts';

interface CartOrdersScreenProps {
  api: FacMartApiClient;
  cart: CartSummary | null;
  demoMode?: boolean;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onRefreshCart: () => void;
}

export function CartOrdersScreen({
  api,
  cart,
  demoMode = false,
  isAuthenticated,
  onRequireAuth,
  onRefreshCart,
}: CartOrdersScreenProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<BuyerAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [shippingAddress, setShippingAddress] = useState('Plot E-18, Hingna MIDC');
  const [shippingCity, setShippingCity] = useState('Nagpur');
  const [shippingPincode, setShippingPincode] = useState('440016');
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newRecipient, setNewRecipient] = useState('');
  const [newPhone, setNewPhone] = useState('+919800000000');
  const [newAddressLine, setNewAddressLine] = useState('');
  const [newCity, setNewCity] = useState('Nagpur');
  const [newPincode, setNewPincode] = useState('440016');
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'netbanking' | 'credit_terms'>('upi');
  const [invoice, setInvoice] = useState<OrderInvoice | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = () => {
    if (!isAuthenticated) return;
    api.listOrders({ limit: 20 }).then((r) => setOrders(r.items)).catch(() => {});
    api
      .listAddresses()
      .then((r) => {
        setAddresses(r.items);
        const def = r.items.find((a) => a.isDefault) ?? r.items[0];
        if (def) {
          setSelectedAddressId(def.id);
          setShippingAddress(def.addressLine);
          setShippingCity(def.city);
          setShippingPincode(def.pincode);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>Sign in to select delivery address, pay, and view invoices.</Text>
        <Pressable style={styles.btn} onPress={onRequireAuth}>
          <Text style={styles.btnText}>Sign In</Text>
        </Pressable>
      </View>
    );
  }

  const checkoutNow = async () => {
    setMsg(null);
    try {
      const res = await api.checkout({
        shippingAddress,
        shippingCity,
        shippingPincode,
        paymentMethod,
      });
      const orderNumbers = res.orders.map((o) => o.orderNumber).join(', ');
      let finalOrders = res.orders;
      let statusMessage = `Order ${orderNumbers} placed (Ref: ${res.paymentIntent.reference}). Awaiting payment confirmation.`;

      if (demoMode) {
        try {
          const confirmed = await api.confirmDemoPayment({
            paymentReference: res.paymentIntent.reference,
            status: 'paid',
          });
          finalOrders = confirmed.orders;
          statusMessage = 'Payment confirmed and tax invoice generated.';
        } catch (confirmErr) {
          if (!(confirmErr instanceof ApiClientError && confirmErr.code === 'DISABLED_IN_PRODUCTION')) {
            throw confirmErr;
          }
        }
      }

      setMsg(statusMessage);
      onRefreshCart();
      loadData();
      if (finalOrders[0]) {
        const inv = await api.getOrderInvoice(finalOrders[0].id);
        setInvoice(inv.invoice);
      }
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const updateQty = async (itemId: string, qty: number) => {
    setMsg(null);
    try {
      await api.updateCartItem(itemId, qty);
      onRefreshCart();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const removeItem = async (itemId: string) => {
    setMsg(null);
    try {
      await api.removeCartItem(itemId);
      onRefreshCart();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const saveNewAddress = async () => {
    setMsg(null);
    try {
      const res = await api.createAddress({
        label: newLabel.trim() || 'Factory Gate',
        recipientName: newRecipient,
        phone: newPhone,
        addressLine: newAddressLine,
        city: newCity,
        pincode: newPincode,
        isDefault: true,
      });
      setShowAddAddress(false);
      setNewLabel('');
      setNewRecipient('');
      setNewAddressLine('');
      setNewCity('Nagpur');
      setNewPincode('440016');
      setSelectedAddressId(res.address.id);
      setShippingAddress(res.address.addressLine);
      setShippingCity(res.address.city);
      setShippingPincode(res.address.pincode);
      setMsg(`Saved address "${res.address.label}".`);
      loadData();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const deleteAddress = async (addressId: string) => {
    setMsg(null);
    try {
      await api.deleteAddress(addressId);
      if (selectedAddressId === addressId) {
        setSelectedAddressId('');
      }
      setMsg('Address removed.');
      loadData();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const openInvoice = async (orderId: string) => {
    try {
      const inv = await api.getOrderInvoice(orderId);
      setInvoice(inv.invoice);
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.heading}>Cart ({cart?.items.length ?? 0})</Text>
      {msg && <Text style={styles.msg}>{msg}</Text>}

      {cart && cart.items.length > 0 ? (
        <View style={styles.card}>
          {cart.items.map((item) => (
            <View
              key={item.id}
              style={{
                flexDirection: 'row',
                gap: 8,
                marginBottom: 10,
                paddingBottom: 8,
                borderBottomWidth: 1,
                borderBottomColor: '#f1f5f9',
                alignItems: 'center',
              }}
            >
              <Image
                source={{ uri: resolveAssetUrl(item.productImageUrl) }}
                style={styles.thumb}
                resizeMode="contain"
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600' }}>{item.productName}</Text>
                <Text style={styles.muted}>
                  {formatInr(item.effectiveUnitPricePaise)} • Line {formatInr(item.lineTotalPaise)}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <Pressable
                    style={styles.qtyBtn}
                    disabled={item.quantity <= item.minOrderQty}
                    onPress={() => updateQty(item.id, item.quantity - 1)}
                  >
                    <Text style={styles.qtyBtnText}>-</Text>
                  </Pressable>
                  <Text style={{ fontWeight: '700', minWidth: 20, textAlign: 'center' }}>
                    {item.quantity}
                  </Text>
                  <Pressable
                    style={styles.qtyBtn}
                    disabled={item.quantity >= item.stockQty}
                    onPress={() => updateQty(item.id, item.quantity + 1)}
                  >
                    <Text style={styles.qtyBtnText}>+</Text>
                  </Pressable>
                  <Pressable style={styles.removeBtn} onPress={() => removeItem(item.id)}>
                    <Text style={styles.removeBtnText}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}

          <Text style={styles.muted}>Subtotal: {formatInr(cart.subtotalPaise)}</Text>
          <Text style={styles.muted}>GST: {formatInr(cart.gstPaise)}</Text>
          <Text style={styles.muted}>Delivery Fee: {formatInr(cart.deliveryFeePaise)}</Text>
          <Text style={styles.total}>Total Payable: {formatInr(cart.totalPaise)}</Text>

          <Text style={styles.subHead}>Checkout Address</Text>
          <TextInput
            style={styles.input}
            placeholder="Delivery Address"
            value={shippingAddress}
            onChangeText={(v) => {
              setSelectedAddressId('');
              setShippingAddress(v);
            }}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="City"
              value={shippingCity}
              onChangeText={setShippingCity}
            />
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Pincode"
              value={shippingPincode}
              onChangeText={setShippingPincode}
            />
          </View>

          <Text style={styles.subHead}>Payment Method</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {(['upi', 'card', 'netbanking', 'credit_terms'] as const).map((m) => (
              <Pressable
                key={m}
                style={[styles.chip, paymentMethod === m && styles.chipActive]}
                onPress={() => setPaymentMethod(m)}
              >
                <Text style={paymentMethod === m ? styles.chipTextActive : styles.chipText}>
                  {m.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable style={styles.btn} onPress={checkoutNow}>
            <Text style={styles.btnText}>Pay &amp; Generate Tax Invoice</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={[styles.muted, { marginBottom: 10 }]}>
          Cart is empty. Add spare parts from Shop to check out.
        </Text>
      )}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={styles.heading}>Delivery Addresses ({addresses.length})</Text>
        <Pressable style={styles.secBtn} onPress={() => setShowAddAddress((prev) => !prev)}>
          <Text style={styles.secBtnText}>{showAddAddress ? 'Cancel' : '+ Add Address'}</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        {addresses.length === 0 ? (
          <Text style={styles.muted}>No saved addresses yet. Tap "+ Add Address" to save one.</Text>
        ) : (
          addresses.map((a) => (
            <View
              key={a.id}
              style={[
                styles.addrCard,
                selectedAddressId === a.id && { borderColor: '#ea580c', backgroundColor: '#fff7ed' },
              ]}
            >
              <Pressable
                onPress={() => {
                  setSelectedAddressId(a.id);
                  setShippingAddress(a.addressLine);
                  setShippingCity(a.city);
                  setShippingPincode(a.pincode);
                }}
              >
                <Text style={{ fontWeight: '700', fontSize: 12 }}>
                  {a.label} {a.isDefault ? '(Default)' : ''} • {a.recipientName}
                </Text>
                <Text style={styles.muted}>
                  {a.addressLine}, {a.city} - {a.pincode} ({a.phone})
                </Text>
              </Pressable>
              <Pressable
                style={[styles.removeBtn, { alignSelf: 'flex-end', marginTop: 4 }]}
                onPress={() => deleteAddress(a.id)}
              >
                <Text style={styles.removeBtnText}>Remove</Text>
              </Pressable>
            </View>
          ))
        )}

        {showAddAddress && (
          <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#e5e7eb' }}>
            <Text style={styles.subHead}>New Delivery Address</Text>
            <TextInput
              style={styles.input}
              placeholder="Label (e.g. Plant 2 Main Gate)"
              value={newLabel}
              onChangeText={setNewLabel}
            />
            <TextInput
              style={styles.input}
              placeholder="Recipient Name"
              value={newRecipient}
              onChangeText={setNewRecipient}
            />
            <TextInput
              style={styles.input}
              placeholder="Phone (+91...)"
              keyboardType="phone-pad"
              value={newPhone}
              onChangeText={setNewPhone}
            />
            <TextInput
              style={styles.input}
              placeholder="Plot / Street Address"
              value={newAddressLine}
              onChangeText={setNewAddressLine}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="City"
                value={newCity}
                onChangeText={setNewCity}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Pincode"
                value={newPincode}
                onChangeText={setNewPincode}
              />
            </View>
            <Pressable style={styles.btn} onPress={saveNewAddress}>
              <Text style={styles.btnText}>Save Address</Text>
            </Pressable>
          </View>
        )}
      </View>

      <Text style={styles.heading}>Orders &amp; Invoices ({orders.length})</Text>
      {orders.map((o) => (
        <View key={o.id} style={styles.card}>
          <Text style={{ fontWeight: '700' }}>
            {o.orderNumber} • {o.status}
          </Text>
          <Text style={styles.muted}>Seller: {o.sellerName}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, flexWrap: 'wrap', gap: 6 }}>
            <Text style={styles.total}>{formatInr(o.totalPaise)}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Pressable style={styles.secBtn} onPress={() => openInvoice(o.id)}>
                <Text style={styles.secBtnText}>Invoice</Text>
              </Pressable>
              <Pressable
                style={styles.secBtn}
                onPress={() =>
                  openInvoicePdf(api, o.id, `INV-${o.orderNumber}`).catch((err) =>
                    setMsg((err as Error).message)
                  )
                }
              >
                <Text style={styles.secBtnText}>PDF</Text>
              </Pressable>
              {(o.status === 'pending_payment' || o.status === 'confirmed') && (
                <Pressable
                  style={styles.removeBtn}
                  onPress={() => {
                    const cancelNow = () =>
                      api
                        .updateOrderStatus(o.id, 'cancelled')
                        .then(() => {
                          setMsg(`Order ${o.orderNumber} cancelled.`);
                          loadData();
                        })
                        .catch((err) => setMsg((err as Error).message));
                    if (Platform.OS === 'web') {
                      if (typeof window === 'undefined' || window.confirm(`Cancel order ${o.orderNumber}?`)) {
                        cancelNow();
                      }
                    } else {
                      Alert.alert('Cancel Order', `Cancel ${o.orderNumber}?`, [
                        { text: 'Keep', style: 'cancel' },
                        { text: 'Cancel Order', style: 'destructive', onPress: cancelNow },
                      ]);
                    }
                  }}
                >
                  <Text style={styles.removeBtnText}>Cancel</Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      ))}

      <Modal visible={Boolean(invoice)} animationType="slide">
        {invoice && (
          <ScrollView style={{ flex: 1, padding: 16, backgroundColor: '#fff' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Pressable onPress={() => setInvoice(null)}>
                <Text style={{ fontWeight: '700', color: '#111827' }}>Close Invoice</Text>
              </Pressable>
              <Pressable
                style={styles.secBtn}
                onPress={() =>
                  openInvoicePdf(api, invoice.orderId, invoice.invoiceNumber).catch((err) =>
                    setMsg((err as Error).message)
                  )
                }
              >
                <Text style={styles.secBtnText}>Download PDF</Text>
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
              <Text style={styles.muted}>GSTIN: {invoice.sellerGstNumber ?? 'N/A'}</Text>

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

              <Text style={styles.subHead}>Totals</Text>
              <Text style={styles.muted}>Subtotal: {formatInr(invoice.subtotalPaise)}</Text>
              <Text style={styles.muted}>CGST (9%): {formatInr(invoice.cgstPaise)}</Text>
              <Text style={styles.muted}>SGST (9%): {formatInr(invoice.sgstPaise)}</Text>
              <Text style={styles.muted}>Delivery: {formatInr(invoice.deliveryFeePaise)}</Text>
              <Text style={styles.total}>Grand Total: {formatInr(invoice.totalPaise)}</Text>
              <Text style={styles.muted}>Payment: {invoice.paymentStatus.toUpperCase()}</Text>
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
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  thumb: {
    width: 56,
    height: 44,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 4,
  },
  addrCard: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 8,
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 8,
    marginBottom: 8,
  },
  chip: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipActive: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  chipText: { fontSize: 11, fontWeight: '600', color: '#1f2937' },
  chipTextActive: { fontSize: 11, fontWeight: '700', color: '#fff' },
  total: { fontWeight: '700', fontSize: 15, marginVertical: 6 },
  btn: { backgroundColor: '#ea580c', padding: 10, borderRadius: 4, alignItems: 'center', marginTop: 6 },
  btnText: { fontWeight: '600', color: '#ffffff' },
  secBtn: { borderWidth: 1, borderColor: '#ea580c', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4 },
  secBtnText: { fontSize: 12, fontWeight: '600', color: '#ea580c' },
  qtyBtn: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    backgroundColor: '#f8fafc',
  },
  qtyBtnText: { fontWeight: '700', color: '#0f172a' },
  removeBtn: {
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  removeBtnText: { fontSize: 11, fontWeight: '600', color: '#b91c1c' },
  muted: { fontSize: 12, color: '#475569' },
  msg: { color: '#166534', fontWeight: '700', marginBottom: 6 },
});
