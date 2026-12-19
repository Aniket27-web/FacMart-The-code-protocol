import { useEffect, useState } from 'react';
import type { FacMartApiClient, SellerProfile, SellerType } from '@facmart/shared';
import type { CityPreset } from '../lib/api.ts';

interface SuppliersViewProps {
  api: FacMartApiClient;
  city: CityPreset;
}

function supplierBadge(type: SellerType): string {
  if (type === 'repair_shop') return 'Repair Shop';
  if (type === 'factory_store') return 'Factory Surplus Store';
  if (type === 'local_shop') return 'Local Dealer';
  return 'Industrial Supplier';
}

export function SuppliersView({ api, city }: SuppliersViewProps) {
  const [radiusKm, setRadiusKm] = useState(50);
  const [sellerType, setSellerType] = useState('');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [suppliers, setSuppliers] = useState<
    Array<SellerProfile & { distanceKm: number; activeListingCount: number }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .discoverSuppliers({
        lat: city.lat,
        lng: city.lng,
        radiusKm,
        sellerType: sellerType || undefined,
        supportsEmergency: emergencyOnly || undefined,
      })
      .then((res) => {
        if (active) setSuppliers(res.items);
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      });
    return () => {
      active = false;
    };
  }, [api, city, radiusKm, sellerType, emergencyOnly]);

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>MIDC Nagpur &amp; MIHAN Supplier Discovery</h2>
        <p className="muted">
          Discover nearby factory surplus stores, repair shops, and verified dealers near{' '}
          <strong>{city.name}</strong>.
        </p>
        <div className="grid-3">
          <div className="field">
            <label>Search Radius (km)</label>
            <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))}>
              <option value={10}>10 km (Same MIDC Block)</option>
              <option value={25}>25 km (Hingna + MIHAN + Wadi)</option>
              <option value={50}>50 km (All Nagpur MIDC &amp; Butibori)</option>
              <option value={150}>150 km (Vidarbha Regional)</option>
            </select>
          </div>
          <div className="field">
            <label>Ecosystem Source</label>
            <select value={sellerType} onChange={(e) => setSellerType(e.target.value)}>
              <option value="">All Sources (Factories, Repair Shops, Dealers)</option>
              <option value="factory_store">Nearby Factory Surplus Stores</option>
              <option value="repair_shop">Motor &amp; Machine Repair Shops</option>
              <option value="local_shop">Local Hardware Dealers</option>
              <option value="industrial_supplier">Industrial Suppliers</option>
            </select>
          </div>
          <div className="field" style={{ justifyContent: 'center' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={emergencyOnly}
                onChange={(e) => setEmergencyOnly(e.target.checked)}
              />
              Emergency Line-Down Dispatch Ready
            </label>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, background: '#f8fafc' }}>
        <strong>Cluster Growth Model (Nagpur MIDC → Vidarbha):</strong>{' '}
        <span className="muted">
          Phase 1: 10–15 anchor SMEs, repair shops &amp; dealers in Hingna MIDC share high-stoppage
          spares (bearings, sensors, belts, valves) via CSV/WhatsApp-ready stock sheets → Phase 2:
          expand into Butibori MIDC, MIHAN SEZ &amp; Kalmeshwar → Phase 3: cross-city industrial
          corridor fulfillment.
        </span>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-2">
        {suppliers.map((s) => (
          <div key={s.id} className="card">
            <div className="row-between">
              <h3 style={{ margin: 0 }}>{s.businessName}</h3>
              <span className="badge badge-verified">{s.distanceKm} km away</span>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              <span className="badge">{supplierBadge(s.sellerType)}</span>
              {s.supportsEmergency && <span className="badge badge-critical">Express Dispatch</span>}
              <span className="badge">Rating {s.rating.toFixed(1)}/5 ({s.reviewCount})</span>
            </div>
            <p className="muted" style={{ marginBottom: 4 }}>
              {s.address}, {s.city}, {s.state} - {s.pincode}
            </p>
            <div className="muted">
              Visible Stocked Parts: <strong>{s.activeListingCount}</strong> • GST:{' '}
              {s.gstNumber ?? 'N/A'}
            </div>
          </div>
        ))}
        {suppliers.length === 0 && (
          <div className="card muted">No verified suppliers found within {radiusKm} km.</div>
        )}
      </div>
    </div>
  );
}
