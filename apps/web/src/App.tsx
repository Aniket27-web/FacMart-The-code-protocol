import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AuthSession,
  CartSummary,
  Category,
  NotificationItem,
} from '@facmart/shared';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { B2BView } from './components/B2BView.tsx';
import { CartCheckoutView } from './components/CartCheckoutView.tsx';
import { CatalogView } from './components/CatalogView.tsx';
import { Navbar, type ActiveTab } from './components/Navbar.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { PartFinderView } from './components/PartFinderView.tsx';
import { SellerDashboard } from './components/SellerDashboard.tsx';
import { SuppliersView } from './components/SuppliersView.tsx';
import {
  CITY_PRESETS,
  createWebApiClient,
  loadStoredSession,
  saveStoredSession,
} from './lib/api.ts';

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [activeTab, setActiveTab] = useState<ActiveTab>('catalog');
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
  };

  return (
    <div className="app-shell">
      <Navbar
        session={session}
        activeTab={activeTab}
        onTabChange={(t) => {
          setActiveTab(t);
          if (t !== 'catalog') setSelectedProductId(null);
        }}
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
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      />

      <main className="main-container">
        {activeTab === 'catalog' && (
          <CatalogView
            api={api}
            categories={categories}
            searchText={submittedSearch}
            city={city}
            selectedProductId={selectedProductId}
            onSelectProduct={setSelectedProductId}
            onNavigate={setActiveTab}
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
            isAuthenticated={Boolean(session)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onRefreshCart={refreshCart}
            onOrderPlaced={refreshNotifications}
            onViewOrders={() => setActiveTab('orders')}
          />
        )}

        {activeTab === 'orders' && session && (
          <OrdersView api={api} role={session.user.role} />
        )}

        {activeTab === 'seller' && session?.user.role === 'seller' && (
          <SellerDashboard
            api={api}
            sellerProfile={session.sellerProfile}
            categories={categories}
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
      </main>

      {authModalOpen && (
        <AuthModal
          api={api}
          onSuccess={handleAuthSuccess}
          onClose={() => setAuthModalOpen(false)}
        />
      )}
    </div>
  );
}
