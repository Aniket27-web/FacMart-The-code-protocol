import type { AuthSession } from '@facmart/shared';
import { CITY_PRESETS, type CityPreset } from '../lib/api.ts';

export type ActiveTab =
  | 'catalog'
  | 'part-finder'
  | 'suppliers'
  | 'b2b'
  | 'orders'
  | 'cart'
  | 'seller'
  | 'admin'
  | 'notifications';

interface NavbarProps {
  session: AuthSession | null;
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  searchText: string;
  onSearchTextChange: (val: string) => void;
  onSearchSubmit: () => void;
  cartCount: number;
  unreadNotifications: number;
  city: CityPreset;
  onCityChange: (city: CityPreset) => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export function Navbar({
  session,
  activeTab,
  onTabChange,
  searchText,
  onSearchTextChange,
  onSearchSubmit,
  cartCount,
  unreadNotifications,
  city,
  onCityChange,
  onOpenAuth,
  onLogout,
}: NavbarProps) {
  const role = session?.user.role;

  return (
    <header className="no-print">
      <div className="top-nav">
        <button className="brand-btn" onClick={() => onTabChange('catalog')} type="button">
          <img
            src="/facmart-icon.png"
            alt="FacMart"
            width="30"
            height="30"
            style={{
              background: '#ffffff',
              borderRadius: 4,
              padding: 2,
              objectFit: 'contain',
              display: 'block',
            }}
          />
          <span className="brand-logo">FACMART</span>
          <span className="brand-tag">MIDC Nagpur</span>
        </button>

        <select
          aria-label="Industrial Zone"
          value={city.name}
          onChange={(e) => {
            const next = CITY_PRESETS.find((c) => c.name === e.target.value);
            if (next) onCityChange(next);
          }}
          style={{
            padding: '6px 8px',
            borderRadius: 4,
            border: '1px solid #4b5563',
            background: '#1f2937',
            color: '#fff',
          }}
        >
          {CITY_PRESETS.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        <form
          className="search-bar"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
        >
          <input
            aria-label="Search spare parts, SKU, brand, or OEM code"
            placeholder="Search bearings, sensors, belts, valves, OEM code..."
            value={searchText}
            onChange={(e) => onSearchTextChange(e.target.value)}
          />
          <button type="submit">Search</button>
        </form>

        <div className="nav-actions">
          {session ? (
            <>
              <button
                type="button"
                className="nav-btn"
                onClick={() => onTabChange('notifications')}
              >
                Alerts {unreadNotifications > 0 ? `(${unreadNotifications})` : ''}
              </button>
              <span className="muted" style={{ color: '#d1d5db' }}>
                {session.user.name} ({session.user.role === 'customer' ? 'buyer' : session.user.role})
              </span>
              <button type="button" className="nav-btn" onClick={onLogout}>
                Sign out
              </button>
            </>
          ) : (
            <button type="button" className="nav-btn" onClick={onOpenAuth}>
              Sign In / Register
            </button>
          )}

          <button type="button" className="nav-btn" onClick={() => onTabChange('cart')}>
            Cart ({cartCount})
          </button>
        </div>
      </div>

      <nav className="sub-nav" aria-label="Main marketplace sections">
        <button
          type="button"
          className={`sub-link ${activeTab === 'catalog' ? 'active' : ''}`}
          onClick={() => onTabChange('catalog')}
        >
          Catalog
        </button>
        <button
          type="button"
          className={`sub-link ${activeTab === 'part-finder' ? 'active' : ''}`}
          onClick={() => onTabChange('part-finder')}
        >
          Part Finder
        </button>
        <button
          type="button"
          className={`sub-link ${activeTab === 'suppliers' ? 'active' : ''}`}
          onClick={() => onTabChange('suppliers')}
        >
          Nearby Stores
        </button>
        <button
          type="button"
          className={`sub-link ${activeTab === 'b2b' ? 'active' : ''}`}
          onClick={() => onTabChange('b2b')}
        >
          Requirement Alerts &amp; RFQs
        </button>
        {session && (
          <button
            type="button"
            className={`sub-link ${activeTab === 'orders' ? 'active' : ''}`}
            onClick={() => onTabChange('orders')}
          >
            Orders &amp; Invoices
          </button>
        )}
        {role === 'seller' && (
          <button
            type="button"
            className={`sub-link ${activeTab === 'seller' ? 'active' : ''}`}
            onClick={() => onTabChange('seller')}
          >
            Seller Inventory
          </button>
        )}
        {role === 'admin' && (
          <button
            type="button"
            className={`sub-link ${activeTab === 'admin' ? 'active' : ''}`}
            onClick={() => onTabChange('admin')}
          >
            Admin
          </button>
        )}
      </nav>
    </header>
  );
}
