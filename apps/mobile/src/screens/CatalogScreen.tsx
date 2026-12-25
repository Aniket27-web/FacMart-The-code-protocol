import { memo, useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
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
  type Category,
  type FacMartApiClient,
  type Product,
  type RankedSellerOffer,
} from '@facmart/shared';
import { resolveAssetUrl } from '../lib/api.ts';

interface CatalogScreenProps {
  api: FacMartApiClient;
  categories: Category[];
  city: { name: string; lat: number; lng: number };
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onCartChanged: () => void;
  onBuyNow: () => void;
}

export function CatalogScreen({
  api,
  categories,
  city,
  isAuthenticated,
  onRequireAuth,
  onCartChanged,
  onBuyNow,
}: CatalogScreenProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [products, setProducts] = useState<
    Array<
      Product & {
        lowestPricePaise: number | null;
        lowestListingId?: string | null;
        lowestMinOrderQty?: number | null;
        offerCount: number;
      }
    >
  >([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<{
    product: Product;
    offers: RankedSellerOffer[];
  } | null>(null);
  const [qty, setQty] = useState('1');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 220);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .searchProducts({
        q: debouncedQuery || undefined,
        categoryId: categoryId || undefined,
        limit: 25,
      })
      .then((res) => {
        if (active) setProducts(res.items);
      })
      .catch((err) => {
        if (active) setStatusMsg(`Error loading catalog: ${(err as Error).message}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, debouncedQuery, categoryId]);

  const openProduct = useCallback(
    async (productId: string) => {
      setStatusMsg(null);
      try {
        const res = await api.getProductDetail(productId, {
          qty: Math.max(1, Number(qty) || 1),
          lat: city.lat,
          lng: city.lng,
        });
        setSelected(res);
      } catch (err) {
        setStatusMsg(`Error loading offers: ${(err as Error).message}`);
      }
    },
    [api, qty, city]
  );

  const addToCart = useCallback(
    async (listingId: string, quantityOverride?: number) => {
      if (!isAuthenticated) {
        setSelected(null);
        onRequireAuth();
        return;
      }
      const quantity = quantityOverride ?? Math.max(1, Number(qty) || 1);
      try {
        await api.addToCart({ listingId, quantity });
        setStatusMsg(`Added ${quantity} unit(s) to cart.`);
        onCartChanged();
      } catch (err) {
        setStatusMsg((err as Error).message);
      }
    },
    [api, isAuthenticated, onCartChanged, onRequireAuth, qty]
  );

  const buyItem = useCallback(
    async (listingId: string, quantityOverride?: number) => {
      if (!isAuthenticated) {
        setSelected(null);
        onRequireAuth();
        return;
      }
      const quantity = quantityOverride ?? Math.max(1, Number(qty) || 1);
      try {
        await api.addToCart({ listingId, quantity });
        onCartChanged();
        setSelected(null);
        onBuyNow();
      } catch (err) {
        setStatusMsg((err as Error).message);
      }
    },
    [api, isAuthenticated, onBuyNow, onCartChanged, qty]
  );

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.searchInput}
        placeholder="Search bearings, sensors, belts, valves, OEM..."
        value={query}
        onChangeText={setQuery}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
        <Pressable
          style={[styles.chip, categoryId === '' && styles.chipActive]}
          onPress={() => setCategoryId('')}
        >
          <Text style={categoryId === '' ? styles.chipTextActive : styles.chipText}>All</Text>
        </Pressable>
        {categories.map((c) => (
          <Pressable
            key={c.id}
            style={[styles.chip, categoryId === c.id && styles.chipActive]}
            onPress={() => setCategoryId(c.id)}
          >
            <Text style={categoryId === c.id ? styles.chipTextActive : styles.chipText}>
              {c.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {statusMsg && <Text style={styles.status}>{statusMsg}</Text>}

      {loading ? (
        <ActivityIndicator size="large" color="#111827" style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={products}
          keyExtractor={(item) => item.id}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews
          contentContainerStyle={{ paddingBottom: 24 }}
          renderItem={({ item: p }) => (
            <CatalogCard
              item={p}
              onOpen={openProduct}
              onAdd={addToCart}
              onBuy={buyItem}
            />
          )}
        />
      )}

      <Modal visible={Boolean(selected)} animationType="slide">
        {selected && (
          <ScrollView style={styles.modalBody}>
            <Pressable style={styles.closeBtn} onPress={() => setSelected(null)}>
              <Text style={styles.closeText}>Back to Catalog</Text>
            </Pressable>
            <Image
              source={{ uri: resolveAssetUrl(selected.product.imageUrl) }}
              style={styles.detailImg}
              resizeMode="contain"
            />
            <Text style={styles.title}>{selected.product.name}</Text>
            <Text style={styles.muted}>
              SKU: {selected.product.sku}
              {selected.product.location ? ` • ${selected.product.location}` : ''}
            </Text>
            <Text style={{ marginVertical: 8 }}>{selected.product.description}</Text>

            <View style={styles.qtyRow}>
              <Text style={{ fontWeight: '600' }}>Qty:</Text>
              <TextInput
                style={styles.qtyInput}
                keyboardType="numeric"
                value={qty}
                onChangeText={setQty}
              />
            </View>

            {statusMsg && <Text style={styles.status}>{statusMsg}</Text>}

            <Text style={styles.sectionTitle}>Supplier Offers ({selected.offers.length})</Text>
            {selected.offers.map((o) => (
              <View key={o.id} style={styles.card}>
                <Text style={{ fontWeight: '700' }}>{o.sellerName}</Text>
                <Text style={styles.muted}>
                  {o.sellerCity}
                  {o.distanceKm !== null ? ` • ${o.distanceKm} km` : ''} • Dispatch {o.dispatchHours}h
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.price}>{formatInr(o.effectiveUnitPricePaise)}</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pressable style={styles.secBtn} onPress={() => addToCart(o.id)}>
                      <Text style={styles.secBtnText}>Add to Cart</Text>
                    </Pressable>
                    <Pressable style={styles.primaryBtn} onPress={() => buyItem(o.id)}>
                      <Text style={styles.primaryBtnText}>Buy Item</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}
          </ScrollView>
        )}
      </Modal>
    </View>
  );
}

type CatalogSummaryItem = Product & {
  lowestPricePaise: number | null;
  lowestListingId?: string | null;
  lowestMinOrderQty?: number | null;
  offerCount: number;
};

const CatalogCard = memo(function CatalogCard({
  item: p,
  onOpen,
  onAdd,
  onBuy,
}: {
  item: CatalogSummaryItem;
  onOpen: (id: string) => void;
  onAdd: (listingId: string, qty: number) => void;
  onBuy: (listingId: string, qty: number) => void;
}) {
  return (
    <Pressable style={styles.card} onPress={() => onOpen(p.id)}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Image
          source={{ uri: resolveAssetUrl(p.imageUrl) }}
          style={styles.thumb}
          resizeMode="contain"
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.badge}>
            {p.brand} • {p.sku}
          </Text>
          <Text style={styles.title}>{p.name}</Text>
          {p.location ? <Text style={styles.muted}>{p.location}</Text> : null}
          <View style={styles.rowBetween}>
            <View>
              <Text style={styles.price}>
                {p.lowestPricePaise ? formatInr(p.lowestPricePaise) : 'Check offers'}
              </Text>
              <Text style={styles.muted}>{p.offerCount} offer(s)</Text>
            </View>
            {p.lowestListingId && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  style={styles.secBtn}
                  onPress={() => onAdd(p.lowestListingId!, p.lowestMinOrderQty ?? 1)}
                >
                  <Text style={styles.secBtnText}>Add</Text>
                </Pressable>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => onBuy(p.lowestListingId!, p.lowestMinOrderQty ?? 1)}
                >
                  <Text style={styles.primaryBtnText}>Buy Item</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1, padding: 12 },
  searchInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 10,
    marginBottom: 8,
  },
  chipRow: { maxHeight: 42, marginBottom: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: '#e5e7eb',
    marginRight: 6,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: '#ea580c' },
  chipText: { fontSize: 12, color: '#1f2937', fontWeight: '600' },
  chipTextActive: { fontSize: 12, color: '#ffffff', fontWeight: '700' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  thumb: {
    width: 84,
    height: 66,
    backgroundColor: '#ffffff',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  detailImg: {
    width: '100%',
    height: 180,
    backgroundColor: '#fff',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#d1d5db',
    marginBottom: 12,
  },
  badge: { fontSize: 11, fontWeight: '600', color: '#475569', marginBottom: 2 },
  title: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginBottom: 6 },
  price: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  muted: { fontSize: 12, color: '#475569' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalBody: { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  closeBtn: { marginBottom: 10, paddingVertical: 6 },
  closeText: { color: '#111827', fontWeight: '700' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 8 },
  qtyInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    width: 72,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginVertical: 8 },
  primaryBtn: { backgroundColor: '#ea580c', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 4 },
  primaryBtnText: { fontWeight: '600', color: '#ffffff', fontSize: 12 },
  secBtn: { borderWidth: 1, borderColor: '#ea580c', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 4 },
  secBtnText: { fontWeight: '600', color: '#ea580c', fontSize: 12 },
  status: { color: '#166534', fontWeight: '700', marginVertical: 6 },
});
