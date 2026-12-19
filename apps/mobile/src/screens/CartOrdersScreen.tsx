import { useEffect, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  formatInr,
  type BuyerAddress,
  type CartSummary,
  type FacMartApiClient,
  type Order,
  type OrderInvoice,
} from '@facmart/shared';
import { resolveAssetUrl } from '../lib/api.ts';

interface CartOrdersScreenProps {
  api: FacMartApiClient;
  cart: CartSummary | null;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onRefreshCart: () => void;
}

export function CartOrdersScreen({
  api,
  cart,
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
      const confirmed = await api.confirmDemoPayment({
        paymentReference: res.paymentIntent.reference,
        status: 'paid',
      });
      setMsg('Payment confirmed and tax invoice generated.');
      onRefreshCart();
      loadData();
      if (confirmed.orders[0]) {
        const inv = await api.getOrderInvoice(confirmed.orders[0].id);
        setInvoice(inv.invoice);
      }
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
            <View key={item.id} style={{ flexDirection: 'row', gap: 8, marginBottom: 8, alignItems: 'center' }}>
              <Image
                source={{ uri: resolveAssetUrl(item.productImageUrl) }}
                style={styles.thumb}
                resizeMode="contain"
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600' }}>{item.productName}</Text>
                <Text style={styles.muted}>
                  Qty {item.quantity} • {formatInr(item.lineTotalPaise)}
                </Text>
              </View>
            </View>
          ))}

          <Text style={styles.subHead}>Delivery Address</Text>
          {addresses.map((a) => (
            <Pressable
              key={a.id}
              style={[
                styles.addrCard,
                selectedAddressId === a.id && { borderColor: '#111827', backgroundColor: '#f8fafc' },
              ]}
              onPress={() => {
                setSelectedAddressId(a.id);
                setShippingAddress(a.addressLine);
                setShippingCity(a.city);
                setShippingPincode(a.pincode);
              }}
            >
              <Text style={{ fontWeight: '700', fontSize: 12 }}>{a.label}</Text>
              <Text style={styles.muted}>
                {a.addressLine}, {a.city} - {a.pincode}
              </Text>
            </Pressable>
          ))}
          <TextInput
            style={styles.input}
            placeholder="Delivery Address"
            value={shippingAddress}
            onChangeText={setShippingAddress}
          />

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

          <Text style={styles.total}>Total (incl. GST &amp; delivery): {formatInr(cart.totalPaise)}</Text>
          <Pressable style={styles.btn} onPress={checkoutNow}>
            <Text style={styles.btnText}>Pay &amp; Generate Tax Invoice</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.muted}>Cart is empty.</Text>
      )}

      <Text style={styles.heading}>Orders &amp; Invoices ({orders.length})</Text>
      {orders.map((o) => (
        <View key={o.id} style={styles.card}>
          <Text style={{ fontWeight: '700' }}>
            {o.orderNumber} • {o.status}
          </Text>
          <Text style={styles.muted}>Seller: {o.sellerName}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
            <Text style={styles.total}>{formatInr(o.totalPaise)}</Text>
            <Pressable style={styles.secBtn} onPress={() => openInvoice(o.id)}>
              <Text style={styles.secBtnText}>View Invoice</Text>
            </Pressable>
          </View>
        </View>
      ))}

      <Modal visible={Boolean(invoice)} animationType="slide">
        {invoice && (
          <ScrollView style={{ flex: 1, padding: 16, backgroundColor: '#fff' }}>
            <Pressable onPress={() => setInvoice(null)} style={{ marginBottom: 12 }}>
              <Text style={{ fontWeight: '700', color: '#111827' }}>Close Invoice</Text>
            </Pressable>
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
  muted: { fontSize: 12, color: '#475569' },
  msg: { color: '#166534', fontWeight: '700', marginBottom: 6 },
});
