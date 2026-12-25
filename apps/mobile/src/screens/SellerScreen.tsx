import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  formatInr,
  type Category,
  type FacMartApiClient,
  type Order,
  type OrderStatus,
  type SellerListing,
  type SellerProfile,
  type SellerType,
} from '@facmart/shared';
import { openInvoicePdf } from '../lib/openInvoicePdf.ts';

interface SellerScreenProps {
  api: FacMartApiClient;
  sellerProfile: SellerProfile | null | undefined;
  categories: Category[];
  onProfileUpdated: (profile: SellerProfile) => void;
}

type SellerTab = 'sales' | 'add' | 'inventory' | 'store';

const NAGPUR_ZONES = [
  'Hingna MIDC, Nagpur',
  'Butibori MIDC, Nagpur',
  'MIHAN SEZ, Nagpur',
  'Kalmeshwar MIDC, Nagpur',
];

export function SellerScreen({
  api,
  sellerProfile,
  categories,
  onProfileUpdated,
}: SellerScreenProps) {
  const [subTab, setSubTab] = useState<SellerTab>('sales');
  const [listings, setListings] = useState<Array<SellerListing & { productName: string; sku: string }>>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Add item + publish state
  const [sku, setSku] = useState('');
  const [oemCode, setOemCode] = useState('');
  const [prodName, setProdName] = useState('');
  const [brand, setBrand] = useState('');
  const [catId, setCatId] = useState(categories[0]?.id ?? '');
  const [location, setLocation] = useState(NAGPUR_ZONES[0]!);
  const [desc, setDesc] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [priceRs, setPriceRs] = useState('450');
  const [stockQty, setStockQty] = useState('25');
  const [dispatchHours, setDispatchHours] = useState('4');

  // Inventory search & inline price editor
  const [invSearch, setInvSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPriceRs, setEditPriceRs] = useState('');
  const [editStock, setEditStock] = useState('');

  // Store settings
  const [bizName, setBizName] = useState(sellerProfile?.businessName ?? '');
  const [storeType, setStoreType] = useState<SellerType>(
    sellerProfile?.sellerType ?? 'local_shop'
  );
  const [gstNumber, setGstNumber] = useState(sellerProfile?.gstNumber ?? '');
  const [address, setAddress] = useState(sellerProfile?.address ?? '');
  const [city, setCity] = useState(sellerProfile?.city ?? 'Nagpur');
  const [pincode, setPincode] = useState(sellerProfile?.pincode ?? '440016');
  const [supportsEmergency, setSupportsEmergency] = useState(
    Boolean(sellerProfile?.supportsEmergency)
  );

  useEffect(() => {
    if (!sellerProfile) return;
    setBizName(sellerProfile.businessName);
    setStoreType(sellerProfile.sellerType);
    setGstNumber(sellerProfile.gstNumber ?? '');
    setAddress(sellerProfile.address);
    setCity(sellerProfile.city);
    setPincode(sellerProfile.pincode);
    setSupportsEmergency(Boolean(sellerProfile.supportsEmergency));
  }, [sellerProfile]);

  const load = useCallback(async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const [lst, ord] = await Promise.all([
        api.getMyListings(),
        api.listOrders({ limit: 50 }),
      ]);
      setListings(lst.items);
      setOrders(ord.items);
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const active = orders.filter((o) => o.status !== 'cancelled');
    const totalSalesPaise = active.reduce((s, o) => s + o.totalPaise, 0);
    const paidPaise = active
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((s, o) => s + o.totalPaise, 0);
    const pendingDispatch = active.filter(
      (o) => o.status === 'confirmed' || o.status === 'packed'
    ).length;
    const lowStock = listings.filter((l) => l.isActive && l.stockQty <= 5).length;
    return {
      totalSalesPaise,
      paidPaise,
      orderCount: active.length,
      pendingDispatch,
      lowStock,
    };
  }, [orders, listings]);

  const filteredListings = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    if (!q) return listings;
    return listings.filter(
      (l) => l.productName.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q)
    );
  }, [listings, invSearch]);

  const handleAddItem = async () => {
    setErrMsg(null);
    setMsg(null);
    setBusy(true);
    try {
      const { product } = await api.createProduct({
        sku,
        oemCode: oemCode || null,
        name: prodName,
        brand: brand || 'Industrial Standard',
        categoryId: catId || categories[0]?.id || '',
        description: desc || prodName,
        unit: 'piece',
        gstRatePercent: 18,
        compatibleMachines: [],
        specs: {},
        imageUrl: imageUrl.trim() || null,
        location,
      });
      await api.upsertListing({
        productId: product.id,
        unitPricePaise: Math.max(100, Math.round(Number(priceRs) * 100)),
        bulkTiers: [],
        stockQty: Math.max(0, Number(stockQty) || 0),
        minOrderQty: 1,
        dispatchHours: Math.max(1, Number(dispatchHours) || 4),
        warrantyMonths: 12,
        isActive: true,
      });
      setSku('');
      setOemCode('');
      setProdName('');
      setBrand('');
      setDesc('');
      setImageUrl('');
      setMsg(`Added "${product.name}" live in your store.`);
      load();
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const updateListing = async (
    item: SellerListing & { productName: string; sku: string },
    patch: { unitPricePaise?: number; stockQty?: number; isActive?: boolean }
  ) => {
    setErrMsg(null);
    setMsg(null);
    try {
      await api.upsertListing({
        productId: item.productId,
        unitPricePaise: patch.unitPricePaise ?? item.unitPricePaise,
        bulkTiers: item.bulkTiers ?? [],
        stockQty: patch.stockQty ?? item.stockQty,
        minOrderQty: item.minOrderQty,
        dispatchHours: item.dispatchHours,
        warrantyMonths: item.warrantyMonths,
        isActive: patch.isActive ?? item.isActive,
      });
      setEditingId(null);
      setMsg(`Updated ${item.productName}.`);
      load();
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  const handleSaveStore = async () => {
    setErrMsg(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await api.updateSellerProfile({
        businessName: bizName,
        sellerType: storeType,
        gstNumber: gstNumber || null,
        address,
        city,
        pincode,
        supportsEmergency,
      });
      onProfileUpdated(res.sellerProfile);
      setMsg('Store settings saved.');
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const nextStatusFor = (s: OrderStatus): OrderStatus | null => {
    if (s === 'confirmed') return 'packed';
    if (s === 'packed') return 'shipped';
    if (s === 'shipped') return 'delivered';
    return null;
  };

  const advanceOrder = async (orderId: string, nextStatus: OrderStatus) => {
    setErrMsg(null);
    try {
      await api.updateOrderStatus(orderId, nextStatus);
      setMsg(`Order marked as ${nextStatus}.`);
      load();
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.storeTitle}>
          {sellerProfile?.businessName ?? 'Seller Storefront'}
        </Text>
        <Text style={styles.muted}>
          {sellerProfile?.address}, {sellerProfile?.city} • Status:{' '}
          {(sellerProfile?.verificationStatus ?? 'pending').toUpperCase()} • Rating{' '}
          {sellerProfile?.rating?.toFixed(1) ?? '4.5'}/5
        </Text>
        <View style={styles.tabRow}>
          {(
            [
              ['sales', 'See Sales'],
              ['add', '+ Add Item'],
              ['inventory', `Stock (${listings.length})`],
              ['store', 'Manage Store'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              style={[styles.pill, subTab === key && styles.pillActive]}
              onPress={() => setSubTab(key)}
            >
              <Text style={subTab === key ? styles.pillTextActive : styles.pillText}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {errMsg && <Text style={styles.err}>{errMsg}</Text>}
      {msg && <Text style={styles.ok}>{msg}</Text>}

      {subTab === 'sales' && (
        <View>
          <View style={styles.kpiRow}>
            <View style={[styles.card, styles.kpiCard]}>
              <Text style={styles.muted}>Total Sales</Text>
              <Text style={styles.kpiVal}>{formatInr(stats.totalSalesPaise)}</Text>
              <Text style={styles.muted}>Paid: {formatInr(stats.paidPaise)}</Text>
            </View>
            <View style={[styles.card, styles.kpiCard]}>
              <Text style={styles.muted}>Orders</Text>
              <Text style={styles.kpiVal}>{stats.orderCount}</Text>
              <Text style={styles.muted}>
                Dispatch Pending: {stats.pendingDispatch} • Low Stock: {stats.lowStock}
              </Text>
            </View>
          </View>

          <View style={styles.rowBetween}>
            <Text style={styles.heading}>Incoming Store Orders ({orders.length})</Text>
            <Pressable style={styles.secBtn} onPress={load}>
              <Text style={styles.secBtnText}>{busy ? 'Loading...' : 'Refresh'}</Text>
            </Pressable>
          </View>

          {orders.length === 0 ? (
            <Text style={styles.muted}>No store orders yet.</Text>
          ) : (
            orders.map((o) => {
              const next = nextStatusFor(o.status);
              return (
                <View key={o.id} style={styles.card}>
                  <Text style={{ fontWeight: '700' }}>
                    {o.orderNumber} • {o.status.toUpperCase()} ({o.paymentStatus})
                  </Text>
                  <Text style={styles.muted}>
                    Buyer: {o.buyerName ?? 'Buyer'} • {o.shippingAddress}, {o.shippingCity}
                  </Text>
                  {o.items.map((it) => (
                    <Text key={it.id} style={styles.muted}>
                      • {it.productName} × {it.quantity} = {formatInr(it.lineTotalPaise)}
                    </Text>
                  ))}
                  <View style={[styles.rowBetween, { marginTop: 8, flexWrap: 'wrap', gap: 6 }]}>
                    <Text style={styles.kpiVal}>{formatInr(o.totalPaise)}</Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {next && (
                        <Pressable
                          style={styles.btnSm}
                          onPress={() => advanceOrder(o.id, next)}
                        >
                          <Text style={styles.btnText}>Mark {next}</Text>
                        </Pressable>
                      )}
                      <Pressable
                        style={styles.secBtn}
                        onPress={() =>
                          openInvoicePdf(api, o.id, `INV-${o.orderNumber}`).catch((err) =>
                            setErrMsg((err as Error).message)
                          )
                        }
                      >
                        <Text style={styles.secBtnText}>PDF Invoice</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {subTab === 'add' && (
        <View style={styles.card}>
          <Text style={styles.heading}>Add New Item &amp; Publish Stock</Text>
          <TextInput style={styles.input} placeholder="SKU (e.g. FM-BRG-6205)" value={sku} onChangeText={setSku} />
          <TextInput style={styles.input} placeholder="OEM Code (optional)" value={oemCode} onChangeText={setOemCode} />
          <TextInput style={styles.input} placeholder="Item Name" value={prodName} onChangeText={setProdName} />
          <TextInput style={styles.input} placeholder="Brand (e.g. SKF, Bosch)" value={brand} onChangeText={setBrand} />

          <Text style={styles.label}>Category</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            {categories.map((c) => (
              <Pressable
                key={c.id}
                style={[styles.pill, catId === c.id && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setCatId(c.id)}
              >
                <Text style={catId === c.id ? styles.pillTextActive : styles.pillText}>
                  {c.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <Text style={styles.label}>Nagpur MIDC Zone</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            {NAGPUR_ZONES.map((z) => (
              <Pressable
                key={z}
                style={[styles.pill, location === z && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setLocation(z)}
              >
                <Text style={location === z ? styles.pillTextActive : styles.pillText}>{z}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Price INR"
              keyboardType="numeric"
              value={priceRs}
              onChangeText={setPriceRs}
            />
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Opening Stock"
              keyboardType="numeric"
              value={stockQty}
              onChangeText={setStockQty}
            />
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Dispatch hrs"
              keyboardType="numeric"
              value={dispatchHours}
              onChangeText={setDispatchHours}
            />
          </View>
          <TextInput
            style={styles.input}
            placeholder="Part Description & Specs"
            value={desc}
            onChangeText={setDesc}
          />
          <TextInput
            style={styles.input}
            placeholder="Image URL (optional, e.g. /parts/c04-bearings.jpg)"
            value={imageUrl}
            onChangeText={setImageUrl}
          />
          <Pressable style={styles.btn} disabled={busy} onPress={handleAddItem}>
            <Text style={styles.btnText}>{busy ? 'Publishing...' : 'Add Item & Go Live'}</Text>
          </Pressable>
        </View>
      )}

      {subTab === 'inventory' && (
        <View>
          <TextInput
            style={styles.input}
            placeholder="Search your SKU or item name..."
            value={invSearch}
            onChangeText={setInvSearch}
          />
          {filteredListings.map((l) => {
            const editing = editingId === l.id;
            return (
              <View key={l.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700' }}>{l.productName}</Text>
                    <Text style={styles.muted}>
                      SKU: {l.sku} • {formatInr(l.unitPricePaise)} • Stock: {l.stockQty} •{' '}
                      {l.isActive ? 'ACTIVE' : 'PAUSED'}
                    </Text>
                  </View>
                </View>

                {editing ? (
                  <View style={{ marginTop: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        keyboardType="numeric"
                        placeholder="Price INR"
                        value={editPriceRs}
                        onChangeText={setEditPriceRs}
                      />
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        keyboardType="numeric"
                        placeholder="Stock Qty"
                        value={editStock}
                        onChangeText={setEditStock}
                      />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Pressable
                        style={styles.btnSm}
                        onPress={() =>
                          updateListing(l, {
                            unitPricePaise: Math.max(100, Math.round(Number(editPriceRs) * 100)),
                            stockQty: Math.max(0, Number(editStock) || 0),
                          })
                        }
                      >
                        <Text style={styles.btnText}>Save</Text>
                      </Pressable>
                      <Pressable style={styles.secBtn} onPress={() => setEditingId(null)}>
                        <Text style={styles.secBtnText}>Cancel</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    <Pressable
                      style={styles.secBtn}
                      onPress={() => {
                        setEditingId(l.id);
                        setEditPriceRs(String(Math.round(l.unitPricePaise / 100)));
                        setEditStock(String(l.stockQty));
                      }}
                    >
                      <Text style={styles.secBtnText}>Edit Price/Stock</Text>
                    </Pressable>
                    <Pressable
                      style={styles.secBtn}
                      onPress={() => updateListing(l, { stockQty: l.stockQty + 5 })}
                    >
                      <Text style={styles.secBtnText}>+5 Stock</Text>
                    </Pressable>
                    <Pressable
                      style={styles.secBtn}
                      onPress={() => updateListing(l, { isActive: !l.isActive })}
                    >
                      <Text style={styles.secBtnText}>{l.isActive ? 'Pause' : 'Activate'}</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {subTab === 'store' && (
        <View style={styles.card}>
          <Text style={styles.heading}>Manage Store Settings</Text>
          <Text style={styles.label}>Store / Business Name</Text>
          <TextInput style={styles.input} value={bizName} onChangeText={setBizName} />
          <Text style={styles.label}>Store Type</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {(
              [
                ['repair_shop', 'Repair Shop'],
                ['local_shop', 'Local Dealer'],
                ['industrial_supplier', 'Supplier'],
                ['factory_store', 'Factory Store'],
              ] as const
            ).map(([val, lbl]) => (
              <Pressable
                key={val}
                style={[styles.pill, storeType === val && styles.pillActive]}
                onPress={() => setStoreType(val)}
              >
                <Text style={storeType === val ? styles.pillTextActive : styles.pillText}>
                  {lbl}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>GSTIN</Text>
          <TextInput style={styles.input} placeholder="Optional GSTIN" value={gstNumber} onChangeText={setGstNumber} />
          <Text style={styles.label}>Store Street / MIDC Address</Text>
          <TextInput style={styles.input} value={address} onChangeText={setAddress} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput style={[styles.input, { flex: 1 }]} placeholder="City" value={city} onChangeText={setCity} />
            <TextInput style={[styles.input, { flex: 1 }]} placeholder="Pincode" value={pincode} onChangeText={setPincode} />
          </View>
          <Pressable
            style={[styles.pill, supportsEmergency && styles.pillActive, { alignSelf: 'flex-start', marginBottom: 10 }]}
            onPress={() => setSupportsEmergency((v) => !v)}
          >
            <Text style={supportsEmergency ? styles.pillTextActive : styles.pillText}>
              {supportsEmergency ? '✓ Urgent Alerts Enabled (150 km)' : 'Enable Urgent Alerts (150 km)'}
            </Text>
          </Pressable>
          <Pressable style={styles.btn} disabled={busy} onPress={handleSaveStore}>
            <Text style={styles.btnText}>{busy ? 'Saving...' : 'Save Store Profile'}</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 12 },
  storeTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 2 },
  heading: { fontSize: 15, fontWeight: '700', marginVertical: 8 },
  label: { fontSize: 12, fontWeight: '600', color: '#334155', marginBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  pill: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#fff',
  },
  pillActive: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  pillText: { fontSize: 12, fontWeight: '600', color: '#1f2937' },
  pillTextActive: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: { flex: 1 },
  kpiVal: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginVertical: 2 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 8,
    marginBottom: 8,
  },
  btn: { backgroundColor: '#ea580c', padding: 10, borderRadius: 4, alignItems: 'center' },
  btnSm: { backgroundColor: '#ea580c', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4 },
  btnText: { fontWeight: '600', color: '#ffffff', fontSize: 12 },
  secBtn: { borderWidth: 1, borderColor: '#ea580c', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4 },
  secBtnText: { fontSize: 12, fontWeight: '600', color: '#ea580c' },
  muted: { fontSize: 12, color: '#475569' },
  ok: { color: '#166534', fontWeight: '700', marginBottom: 8 },
  err: { color: '#b91c1c', fontWeight: '700', marginBottom: 8 },
});
