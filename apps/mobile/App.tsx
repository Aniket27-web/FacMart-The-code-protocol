import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { AuthSession, CartSummary, Category } from '@facmart/shared';
import { MobileErrorBoundary } from './src/components/MobileErrorBoundary.tsx';
import { createMobileApiClient, MOBILE_CITY_PRESETS } from './src/lib/api.ts';
import { AccountScreen } from './src/screens/AccountScreen.tsx';
import { AlertsRfqScreen } from './src/screens/AlertsRfqScreen.tsx';
import { CartOrdersScreen } from './src/screens/CartOrdersScreen.tsx';
import { CatalogScreen } from './src/screens/CatalogScreen.tsx';
import { OrdersScreen } from './src/screens/OrdersScreen.tsx';
import { PartFinderScreen } from './src/screens/PartFinderScreen.tsx';
import { SellerScreen } from './src/screens/SellerScreen.tsx';
import { SuppliersScreen } from './src/screens/SuppliersScreen.tsx';

type MobileTab = 'catalog' | 'finder' | 'nearby' | 'alerts' | 'orders' | 'cart' | 'seller' | 'account';

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = session?.accessToken ?? null;

  const [tab, setTab] = useState<MobileTab>('catalog');
  const [categories, setCategories] = useState<Category[]>([]);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(
    typeof __DEV__ !== 'undefined' ? __DEV__ : false
  );
  const [googleMapsApiKey, setGoogleMapsApiKey] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const city = MOBILE_CITY_PRESETS[0]!;

  const logout = useCallback(() => {
    setSession(null);
    setCart(null);
    setTab('catalog');
  }, []);

  const api = useMemo(
    () => createMobileApiClient(() => tokenRef.current, logout),
    [logout]
  );

  const refreshCart = useCallback(() => {
    if (!tokenRef.current) return;
    api.getCart().then(setCart).catch(() => {});
  }, [api]);

  useEffect(() => {
    api
      .getCategories()
      .then((r) => setCategories(r.items))
      .catch((err) => setRuntimeError(`Catalog load failed: ${(err as Error).message}`));
    api
      .health()
      .then((h) => {
        if (typeof h.demoMode === 'boolean') setDemoMode(h.demoMode);
        if (h.googleMapsApiKey) setGoogleMapsApiKey(h.googleMapsApiKey);
      })
      .catch((err) => setRuntimeError(`API connection failed: ${(err as Error).message}`));
  }, [api]);

  useEffect(() => {
    refreshCart();
  }, [session, refreshCart]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Image
              source={require('./assets/facmart-icon.png')}
              style={styles.headerLogo}
              resizeMode="contain"
            />
            <Text style={styles.logo}>FACMART</Text>
          </View>
          <Text style={styles.cityTag}>
            {session?.user.role === 'seller' ? 'SELLER PORTAL' : city.name}
          </Text>
        </View>

        <View style={styles.content}>
          {runtimeError && (
            <Pressable
              onPress={() => setRuntimeError(null)}
              style={{
                backgroundColor: '#fef2f2',
                borderBottomWidth: 1,
                borderBottomColor: '#fecaca',
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <Text style={{ color: '#991b1b', fontSize: 12, fontWeight: '700' }}>
                Error: {runtimeError} (tap to dismiss)
              </Text>
            </Pressable>
          )}
          <MobileErrorBoundary key={tab}>
          {tab === 'catalog' && (
            <CatalogScreen
              api={api}
              categories={categories}
              city={city}
              isAuthenticated={Boolean(session)}
              onRequireAuth={() => setTab('account')}
              onCartChanged={refreshCart}
              onBuyNow={() => setTab('cart')}
            />
          )}
          {tab === 'finder' && <PartFinderScreen api={api} />}
          {tab === 'nearby' && <SuppliersScreen api={api} city={city} />}
          {tab === 'alerts' && (
            <AlertsRfqScreen
              api={api}
              role={session?.user.role ?? null}
              city={city}
              onRequireAuth={() => setTab('account')}
            />
          )}
          {tab === 'orders' && (
            <OrdersScreen
              api={api}
              role={session?.user.role ?? null}
              isAuthenticated={Boolean(session)}
              onRequireAuth={() => setTab('account')}
              googleMapsApiKey={googleMapsApiKey}
            />
          )}
          {tab === 'cart' && (
            <CartOrdersScreen
              api={api}
              cart={cart}
              demoMode={demoMode}
              isAuthenticated={Boolean(session)}
              onRequireAuth={() => setTab('account')}
              onRefreshCart={refreshCart}
            />
          )}
          {tab === 'seller' && session?.user.role === 'seller' && (
            <SellerScreen
              api={api}
              sellerProfile={session.sellerProfile}
              categories={categories}
              onProfileUpdated={(updatedProfile) =>
                setSession((prev) => (prev ? { ...prev, sellerProfile: updatedProfile } : prev))
              }
            />
          )}
          {tab === 'account' && (
            <AccountScreen
              api={api}
              demoMode={demoMode}
              session={session}
              onLogin={(s) => {
                setSession(s);
                setTab(s.user.role === 'seller' ? 'seller' : 'catalog');
              }}
              onLogout={logout}
            />
          )}
          </MobileErrorBoundary>
        </View>

        <View style={styles.tabBar}>
          {(session?.user.role === 'seller'
            ? ([
                ['seller', 'My Store'],
                ['orders', 'Orders'],
                ['alerts', 'Alerts'],
                ['catalog', 'Market'],
                ['account', 'Account'],
              ] as const)
            : ([
                ['catalog', 'Shop'],
                ['finder', 'Parts'],
                ['nearby', 'Stores'],
                ['alerts', 'Alerts'],
                ['orders', 'Orders'],
                ['cart', `Cart(${cart?.items.length ?? 0})`],
                ['account', session ? 'Account' : 'Login'],
              ] as const)
          ).map(([key, label]) => (
            <Pressable key={key} style={styles.tabBtn} onPress={() => setTab(key)}>
              <Text style={[styles.tabLabel, tab === key && styles.tabLabelActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    backgroundColor: '#111827',
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#374151',
  },
  headerLogo: {
    width: 26,
    height: 26,
    backgroundColor: '#ffffff',
    borderRadius: 4,
  },
  logo: { color: '#f97316', fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  cityTag: { color: '#9ca3af', fontSize: 12 },
  content: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#111827',
    borderTopWidth: 1,
    borderTopColor: '#374151',
  },
  tabBtn: { flex: 1, paddingVertical: 11, alignItems: 'center' },
  tabLabel: { color: '#9ca3af', fontSize: 11, fontWeight: '600' },
  tabLabelActive: { color: '#f97316', fontWeight: '700' },
});
