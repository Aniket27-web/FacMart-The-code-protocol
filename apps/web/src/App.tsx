import { Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AuthSession,
  CartSummary,
  Category,
  NotificationItem,
} from '@facmart/shared';
import { AuthModal } from './components/AuthModal.tsx';
import { CatalogView } from './components/CatalogView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Navbar, type ActiveTab } from './components/Navbar.tsx';
import {
  CITY_PRESETS,
  createWebApiClient,
  loadStoredSession,
  saveStoredSession,
} from './lib/api.ts';

const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard.tsx').then((m) => ({ default: m.AdminDashboard }))
);
const B2BView = lazy(() =>
  import('./components/B2BView.tsx').then((m) => ({ default: m.B2BView }))
);
const CartCheckoutView = lazy(() =>
  import('./components/CartCheckoutView.tsx').then((m) => ({ default: m.CartCheckoutView }))
);
const OrdersView = lazy(() =>
  import('./components/OrdersView.tsx').then((m) => ({ default: m.OrdersView }))
);
const PartFinderView = lazy(() =>
  import('./components/PartFinderView.tsx').then((m) => ({ default: m.PartFinderView }))
);
const SellerDashboard = lazy(() =>
  import('./components/SellerDashboard.tsx').then((m) => ({ default: m.SellerDashboard }))
);
const SuppliersView = lazy(() =>
  import('./components/SuppliersView.tsx').then((m) => ({ default: m.SuppliersView }))
);

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    const initial = loadStoredSession();
    return initial?.user.role === 'seller' ? 'seller' : 'catalog';
  });
  const [searchText, setSearchText] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [city, setCity] = useState(CITY_PRESETS[0]!);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [notifications, setNotifications] = useState<{
    items: NotificationItem[];
    unreadCount: number;
  }>({ items: [], unreadCount: 0 });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPortalRole, setAuthPortalRole] = useState<'customer' | 'seller'>('customer');
  const [demoMode, setDemoMode] = useState<boolean>(import.meta.env.DEV);
  const [googleMapsApiKey, setGoogleMapsApiKey] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  const handleLogout = useCallback(() => {
    saveStoredSession(null);
    setSession(null);
    setCart(null);
    setNotifications({ items: [], unreadCount: 0 });
    setActiveTab('catalog');
  }, []);

  const api = useMemo(() => createWebApiClient(handleLogout), [handleLogout]);

  const loadCategories = useCallback(() => {
    api.getCategories().then((r) => setCategories(r.items)).catch(() => {});
  }, [api]);

  useEffect(() => {
    api
      .health()
      .then((h) => {
        if (typeof h.demoMode === 'boolean') setDemoMode(h.demoMode);
        if (h.googleMapsApiKey) setGoogleMapsApiKey(h.googleMapsApiKey);
      })
      .catch((err) => {
        setRuntimeError(`API connection error: ${(err as Error).message}`);
      });
  }, [api]);

  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      setRuntimeError(event.error?.message || event.message || 'Unhandled runtime error');
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const msg =
        event.reason instanceof Error
          ? `${event.reason.name}: ${event.reason.message}`
          : String(event.reason ?? 'Unhandled promise rejection');
      setRuntimeError(msg);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  const refreshCart = useCallback(() => {
    if (!session) return;
    api.getCart().then(setCart).catch(() => {});
  }, [api, session]);

  const refreshNotifications = useCallback(() => {
    if (!session) return;
    api.listNotifications().then(setNotifications).catch(() => {});
  }, [api, session]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    refreshCart();
    refreshNotifications();
  }, [refreshCart, refreshNotifications]);

  const handleAuthSuccess = (nextSession: AuthSession) => {
    saveStoredSession(nextSession);
    setSession(nextSession);
    setAuthModalOpen(false);
    setActiveTab(nextSession.user.role === 'seller' ? 'seller' : 'catalog');
  };

  const handleTabChange = useCallback((t: ActiveTab) => {
    startTransition(() => {
      setActiveTab(t);
      if (t !== 'catalog') setSelectedProductId(null);
    });
  }, []);

  return (
    <div className="app-shell">
      <Navbar
        session={session}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        onSearchSubmit={() => {
          setSubmittedSearch(searchText);
          setSelectedProductId(null);
          setActiveTab('catalog');
        }}
        cartCount={cart?.items.reduce((acc, i) => acc + i.quantity, 0) ?? 0}
        unreadNotifications={notifications.unreadCount}
        city={city}
        onCityChange={setCity}
        onOpenAuth={(role) => {
          setAuthPortalRole(role);
          setAuthModalOpen(true);
        }}
        onLogout={handleLogout}
      />

      <main className="main-container">
        {runtimeError && (
          <div className="alert alert-error row-between" style={{ marginBottom: 12 }}>
            <span>
              <strong>Runtime Error:</strong> {runtimeError}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setRuntimeError(null)}
            >
              Dismiss
            </button>
          </div>
        )}
        <ErrorBoundary key={activeTab} fallbackTitle={`Error in ${activeTab} view`}>
          <Suspense fallback={<div className="card muted">Loading view...</div>}>
          {activeTab === 'catalog' && (
            <CatalogView
              api={api}
              categories={categories}
              searchText={submittedSearch}
              city={city}
              selectedProductId={selectedProductId}
              onSelectProduct={setSelectedProductId}
              onNavigate={handleTabChange}
              onCartChanged={refreshCart}
              onRequireAuth={() => setAuthModalOpen(true)}
              isAuthenticated={Boolean(session)}
            />
          )}

        {activeTab === 'part-finder' && (
          <PartFinderView
            api={api}
            categories={categories}
            onOpenProduct={(id) => {
              setSelectedProductId(id);
              setActiveTab('catalog');
            }}
          />
        )}

        {activeTab === 'suppliers' && <SuppliersView api={api} city={city} />}

        {activeTab === 'b2b' && (
          <B2BView
            api={api}
            role={session?.user.role ?? null}
            categories={categories}
            city={city}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'cart' && (
          <CartCheckoutView
            api={api}
            cart={cart}
            demoMode={demoMode}
            isAuthenticated={Boolean(session)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onRefreshCart={refreshCart}
            onOrderPlaced={refreshNotifications}
            onViewOrders={() => setActiveTab('orders')}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersView
            api={api}
            role={session?.user.role ?? null}
            isAuthenticated={Boolean(session)}
            onRequireAuth={() => setAuthModalOpen(true)}
            googleMapsApiKey={googleMapsApiKey}
          />
        )}

        {activeTab === 'seller' && session?.user.role === 'seller' && (
          <SellerDashboard
            api={api}
            sellerProfile={session.sellerProfile}
            categories={categories}
            onProfileUpdated={(updatedProfile) => {
              setSession((prev) => {
                if (!prev) return prev;
                const next = { ...prev, sellerProfile: updatedProfile };
                saveStoredSession(next);
                return next;
              });
            }}
          />
        )}

        {activeTab === 'admin' && session?.user.role === 'admin' && (
          <AdminDashboard api={api} onCategoriesChanged={loadCategories} />
        )}

        {activeTab === 'notifications' && session && (
          <div>
            <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Alerts &amp; Notifications</h2>
            {notifications.items.length === 0 ? (
              <div className="card muted">No notifications yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {notifications.items.map((n) => (
                  <div key={n.id} className="card row-between">
                    <div>
                      <span className="badge badge-blue">{n.type}</span>{' '}
                      <strong>{n.title}</strong>
                      <div className="muted">{n.body}</div>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          api.markNotificationRead(n.id).then(refreshNotifications)
                        }
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        </Suspense>
        </ErrorBoundary>
      </main>

      {authModalOpen && (
        <AuthModal
          key={authPortalRole}
          api={api}
          portalRole={authPortalRole}
          demoMode={demoMode}
          onSuccess={handleAuthSuccess}
          onClose={() => setAuthModalOpen(false)}
        />
      )}
    </div>
  );
}
