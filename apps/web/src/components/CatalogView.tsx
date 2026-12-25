import { useEffect, useState } from 'react';
import {
  formatInr,
  type Category,
  type FacMartApiClient,
  type Product,
  type RankedSellerOffer,
  type SellerType,
} from '@facmart/shared';
import { resolveWebAssetUrl, type CityPreset } from '../lib/api.ts';
import type { ActiveTab } from './Navbar.tsx';

function sellerTypeLabel(type?: SellerType): string {
  if (type === 'repair_shop') return 'Repair Shop';
  if (type === 'factory_store') return 'Factory Surplus Store';
  if (type === 'local_shop') return 'Local Dealer';
  return 'Industrial Supplier';
}

interface CatalogViewProps {
  api: FacMartApiClient;
  categories: Category[];
  searchText: string;
  city: CityPreset;
  selectedProductId: string | null;
  onSelectProduct: (id: string | null) => void;
  onNavigate: (tab: ActiveTab) => void;
  onCartChanged: () => void;
  onRequireAuth: () => void;
  isAuthenticated: boolean;
}

export function CatalogView({
  api,
  categories,
  searchText,
  city,
  selectedProductId,
  onSelectProduct,
  onNavigate,
  onCartChanged,
  onRequireAuth,
  isAuthenticated,
}: CatalogViewProps) {
  const [categoryId, setCategoryId] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [nearbyOnly, setNearbyOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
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
  const [error, setError] = useState<string | null>(null);

  const pageSize = 24;

  const [detail, setDetail] = useState<{
    product: Product;
    offers: RankedSellerOffer[];
  } | null>(null);
  const [compareQty, setCompareQty] = useState(1);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    setPage(0);
  }, [searchText, categoryId, locationFilter, nearbyOnly, city]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .searchProducts({
        q: searchText || undefined,
        categoryId: categoryId || undefined,
        location: locationFilter || undefined,
        lat: nearbyOnly ? city.lat : undefined,
        lng: nearbyOnly ? city.lng : undefined,
        radiusKm: nearbyOnly ? 50 : undefined,
        limit: pageSize,
        offset: page * pageSize,
      })
      .then((res) => {
        if (active) {
          setProducts(res.items);
          setTotal(res.total);
        }
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, searchText, categoryId, locationFilter, nearbyOnly, city, page]);

  useEffect(() => {
    if (!selectedProductId) {
      setDetail(null);
      return;
    }
    let active = true;
    api
      .getProductDetail(selectedProductId, {
        qty: compareQty,
        lat: city.lat,
        lng: city.lng,
      })
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      });
    return () => {
      active = false;
    };
  }, [api, selectedProductId, compareQty, city]);

  const handleAdd = async (listingId: string, qtyOverride?: number) => {
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const quantity = qtyOverride ?? compareQty;
    setActionMessage(null);
    setError(null);
    try {
      await api.addToCart({ listingId, quantity });
      setActionMessage(`Added ${quantity} unit(s) to cart.`);
      onCartChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBuyNow = async (listingId: string, qtyOverride?: number) => {
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const quantity = qtyOverride ?? compareQty;
    setActionMessage(null);
    setError(null);
    try {
      await api.addToCart({ listingId, quantity });
      onCartChanged();
      onNavigate('cart');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (detail) {
    return (
      <div>
        <button
          type="button"
          className="btn btn-sm"
          style={{ marginBottom: 12 }}
          onClick={() => onSelectProduct(null)}
        >
          Back to Catalog
        </button>

        {error && <div className="alert alert-error">{error}</div>}
        {actionMessage && <div className="alert alert-success">{actionMessage}</div>}

        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <img
              src={resolveWebAssetUrl(detail.product.imageUrl)}
              alt={detail.product.name}
              onError={(e) => {
                e.currentTarget.src = resolveWebAssetUrl('/parts/generic-part.png');
              }}
              style={{
                width: 240,
                height: 165,
                objectFit: 'contain',
                background: '#ffffff',
                border: '1px solid #e5e7eb',
                borderRadius: 4,
                padding: 8,
              }}
            />

            <div style={{ flex: 1, minWidth: 260 }}>
              <div className="row-between">
                <div>
                  <span className="badge">{detail.product.categoryName}</span>{' '}
                  <span className="badge">SKU: {detail.product.sku}</span>{' '}
                  {detail.product.oemCode && (
                    <span className="badge">OEM: {detail.product.oemCode}</span>
                  )}
                  <h2 style={{ margin: '8px 0 4px' }}>{detail.product.name}</h2>
                  <p className="muted" style={{ margin: 0 }}>
                    Brand: <strong>{detail.product.brand}</strong> • Unit: {detail.product.unit} •
                    GST {detail.product.gstRatePercent}%
                    {detail.product.location ? ` • Location: ${detail.product.location}` : ''}
                  </p>
                </div>
                <div className="field" style={{ minWidth: 140 }}>
                  <label htmlFor="compare-qty">Quantity</label>
                  <input
                    id="compare-qty"
                    type="number"
                    min={1}
                    value={compareQty}
                    onChange={(e) => setCompareQty(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              </div>

              <p style={{ marginTop: 10 }}>{detail.product.description}</p>

              <div className="grid-2" style={{ marginTop: 10 }}>
                <div>
                  <strong>Specifications</strong>
                  <ul className="muted" style={{ marginTop: 4, paddingLeft: 18 }}>
                    {Object.entries(detail.product.specs).map(([k, v]) => (
                      <li key={k}>
                        {k}: <strong>{String(v)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong>Compatible Equipment</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                    {detail.product.compatibleMachines.map((m) => (
                      <span key={m} className="badge">
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <h3>Supplier Offers ({detail.offers.length})</h3>
        {detail.offers.length === 0 ? (
          <div className="card muted">No verified seller offers currently available.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {detail.offers.map((offer, idx) => (
              <div key={offer.id} className="card row-between">
                <div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {idx === 0 && <span className="badge badge-verified">Recommended</span>}
                    <strong>{offer.sellerName}</strong>
                    <span className="badge">{sellerTypeLabel(offer.sellerType)}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 4 }}>
                    {offer.sellerCity}
                    {offer.distanceKm !== null ? ` (${offer.distanceKm} km)` : ''} • Rating{' '}
                    {offer.sellerRating?.toFixed(1)}/5 • Dispatch {offer.dispatchHours}h •
                    Warranty {offer.warrantyMonths}m
                  </div>
                  <div className="muted">
                    Stock: <strong>{offer.stockQty}</strong> • MOQ: {offer.minOrderQty}
                    {offer.bulkTiers.length > 0 && (
                      <>
                        {' '}
                        • Bulk:{' '}
                        {offer.bulkTiers
                          .map((t) => `${t.minQty}+ @ ${formatInr(t.unitPricePaise)}`)
                          .join(', ')}
                      </>
                    )}
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div className="price">{formatInr(offer.effectiveUnitPricePaise)}</div>
                  <div className="muted">per {detail.product.unit} (+GST)</div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={offer.stockQty < Math.max(compareQty, offer.minOrderQty)}
                      onClick={() => handleAdd(offer.id)}
                    >
                      {offer.stockQty < offer.minOrderQty ? 'Out of Stock' : 'Add to Cart'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={offer.stockQty < Math.max(compareQty, offer.minOrderQty)}
                      onClick={() => handleBuyNow(offer.id)}
                    >
                      Buy Item
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="catalog-layout">
      <aside className="card" style={{ alignSelf: 'start' }}>
        <h3 style={{ marginTop: 0 }}>Filters</h3>
        <div className="field">
          <label>Category</label>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Location</label>
          <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
            <option value="">All Nagpur MIDC Locations</option>
            <option value="Hingna MIDC">Hingna MIDC, Nagpur</option>
            <option value="Butibori MIDC">Butibori MIDC, Nagpur</option>
            <option value="MIHAN SEZ">MIHAN SEZ, Nagpur</option>
            <option value="Kalmeshwar MIDC">Kalmeshwar MIDC, Nagpur</option>
          </select>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={nearbyOnly}
            onChange={(e) => setNearbyOnly(e.target.checked)}
          />
          <span>Within 50 km of {city.name.split(',')[0]}</span>
        </label>
      </aside>

      <section>
        {error && <div className="alert alert-error">{error}</div>}
        {actionMessage && (
          <div className="alert alert-success row-between">
            <span>{actionMessage}</span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onNavigate('cart')}
            >
              Go to Cart
            </button>
          </div>
        )}

        <div className="card row-between" style={{ marginBottom: 14, background: '#fff' }}>
          <div>
            <strong>MIDC &amp; MIHAN Nagpur — Spare Parts Stock</strong>
            <div className="muted">
              Check local dealers, repair shops, and nearby factory surplus stores near {city.name}.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onNavigate('b2b')}
            >
              Start Requirement Alert
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onNavigate('part-finder')}
            >
              Part Finder
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onNavigate('suppliers')}
            >
              Nearby Stores
            </button>
          </div>
        </div>

        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Spare Parts Catalog</h2>
          <span className="muted">
            Showing {products.length} of {total} items
          </span>
        </div>

        {loading ? (
          <div className="card">Loading catalog...</div>
        ) : products.length === 0 ? (
          <div className="card muted">No matching parts found. Try Part Finder.</div>
        ) : (
          <>
            <div className="grid-3">
              {products.map((p) => (
                <article
                  key={p.id}
                  className="card"
                  style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                >
                  <div>
                    <img
                      className="part-thumb"
                      src={resolveWebAssetUrl(p.imageUrl)}
                      alt={p.name}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.src = resolveWebAssetUrl('/parts/generic-part.png');
                      }}
                    />
                    <div className="row-between">
                      <span className="badge">{p.categoryName}</span>
                      <span className="muted">{p.brand}</span>
                    </div>
                    <h3 style={{ margin: '8px 0 4px', fontSize: '0.95rem' }}>{p.name}</h3>
                    <div className="muted">
                      SKU: {p.sku}
                      {p.location ? ` • ${p.location}` : ''}
                    </div>
                  </div>

                  <div>
                    <div className="row-between" style={{ marginTop: 10 }}>
                      <div>
                        {p.lowestPricePaise ? (
                          <span className="price">{formatInr(p.lowestPricePaise)}</span>
                        ) : (
                          <span className="muted">No active stock</span>
                        )}
                        <div className="muted">
                          per {p.unit} • {p.offerCount} offer(s)
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {p.lowestListingId && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleAdd(p.lowestListingId!, p.lowestMinOrderQty ?? 1)}
                            >
                              Add to Cart
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleBuyNow(p.lowestListingId!, p.lowestMinOrderQty ?? 1)}
                            >
                              Buy Item
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className={p.lowestListingId ? 'btn btn-sm' : 'btn btn-primary btn-sm'}
                          onClick={() => onSelectProduct(p.id)}
                        >
                          View Offers
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {total > pageSize && (
              <div className="row-between" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </button>
                <span className="muted">
                  Page {page + 1} of {Math.ceil(total / pageSize)}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={(page + 1) * pageSize >= total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
