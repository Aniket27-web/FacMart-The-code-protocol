import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatInr,
  type Category,
  type FacMartApiClient,
  type Order,
  type OrderStatus,
  type Product,
  type SellerListing,
  type SellerProfile,
  type SellerType,
} from '@facmart/shared';
import { resolveWebAssetUrl } from '../lib/api.ts';
import { uploadImageFile } from '../lib/imageUpload.ts';
import { triggerInvoicePdfDownload } from '../lib/invoiceDownload.ts';

interface SellerDashboardProps {
  api: FacMartApiClient;
  sellerProfile: SellerProfile | null | undefined;
  categories: Category[];
  onProfileUpdated?: (profile: SellerProfile) => void;
}

type SellerSection = 'overview' | 'add-item' | 'inventory' | 'store' | 'csv';

export function SellerDashboard({
  api,
  sellerProfile,
  categories,
  onProfileUpdated,
}: SellerDashboardProps) {
  const [section, setSection] = useState<SellerSection>('overview');
  const [listings, setListings] = useState<Array<SellerListing & { productName: string; sku: string }>>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [priceRs, setPriceRs] = useState('320');
  const [stockQty, setStockQty] = useState('50');
  const [dispatchHours, setDispatchHours] = useState('4');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Add new item + immediate listing form
  const [sku, setSku] = useState('');
  const [oemCode, setOemCode] = useState('');
  const [prodName, setProdName] = useState('');
  const [brand, setBrand] = useState('');
  const [catId, setCatId] = useState(categories[0]?.id ?? '');
  const [desc, setDesc] = useState('');
  const [prodLocation, setProdLocation] = useState('Hingna MIDC, Nagpur');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [newPriceRs, setNewPriceRs] = useState('450');
  const [newStockQty, setNewStockQty] = useState('25');
  const [newDispatchHours, setNewDispatchHours] = useState('4');
  const [uploadingProdImg, setUploadingProdImg] = useState(false);

  // Inline listing editor state
  const [invSearch, setInvSearch] = useState('');
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [editPriceRs, setEditPriceRs] = useState('');
  const [editStockQty, setEditStockQty] = useState('');
  const [editDispatchHours, setEditDispatchHours] = useState('');

  // Store settings form
  const [bizName, setBizName] = useState(sellerProfile?.businessName ?? '');
  const [storeType, setStoreType] = useState<SellerType>(
    sellerProfile?.sellerType ?? 'local_shop'
  );
  const [gstNumber, setGstNumber] = useState(sellerProfile?.gstNumber ?? '');
  const [storeAddress, setStoreAddress] = useState(sellerProfile?.address ?? '');
  const [storeCity, setStoreCity] = useState(sellerProfile?.city ?? 'Nagpur');
  const [storePincode, setStorePincode] = useState(sellerProfile?.pincode ?? '440016');
  const [supportsEmergency, setSupportsEmergency] = useState(
    Boolean(sellerProfile?.supportsEmergency)
  );

  // CSV bulk import
  const [csvText, setCsvText] = useState('');

  useEffect(() => {
    if (!sellerProfile) return;
    setBizName(sellerProfile.businessName);
    setStoreType(sellerProfile.sellerType);
    setGstNumber(sellerProfile.gstNumber ?? '');
    setStoreAddress(sellerProfile.address);
    setStoreCity(sellerProfile.city);
    setStorePincode(sellerProfile.pincode);
    setSupportsEmergency(Boolean(sellerProfile.supportsEmergency));
  }, [sellerProfile]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [lst, prods, ord] = await Promise.all([
        api.getMyListings(),
        api.searchProducts({ limit: 50 }),
        api.listOrders({ limit: 50 }),
      ]);
      setListings(lst.items);
      setProducts(prods.items);
      setOrders(ord.items);
      if (!selectedProductId && prods.items[0]) {
        setSelectedProductId(prods.items[0].id);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, selectedProductId]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const totalSalesPaise = activeOrders.reduce((acc, o) => acc + o.totalPaise, 0);
    const settledPaidPaise = activeOrders
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((acc, o) => acc + o.totalPaise, 0);
    const pendingDispatchCount = activeOrders.filter(
      (o) => o.status === 'confirmed' || o.status === 'packed'
    ).length;
    const totalUnits = listings.reduce((acc, l) => acc + l.stockQty, 0);
    const lowStockCount = listings.filter((l) => l.isActive && l.stockQty <= 5).length;
    return {
      totalSalesPaise,
      settledPaidPaise,
      orderCount: activeOrders.length,
      pendingDispatchCount,
      totalUnits,
      lowStockCount,
    };
  }, [orders, listings]);

  const filteredListings = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    if (!q) return listings;
    return listings.filter(
      (l) => l.productName.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q)
    );
  }, [listings, invSearch]);

  const handleSaveExistingOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      await api.upsertListing({
        productId: selectedProductId,
        unitPricePaise: Math.round(Number(priceRs) * 100),
        bulkTiers: [],
        stockQty: Number(stockQty),
        minOrderQty: 1,
        dispatchHours: Number(dispatchHours),
        warrantyMonths: 12,
        isActive: true,
      });
      setInfo('Offer published to your store inventory.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateProductAndPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      const { product } = await api.createProduct({
        sku,
        oemCode: oemCode || null,
        name: prodName,
        brand,
        categoryId: catId || categories[0]?.id || '',
        description: desc,
        unit: 'piece',
        gstRatePercent: 18,
        compatibleMachines: [],
        specs: {},
        imageUrl: prodImageUrl.trim() || null,
        location: prodLocation,
      });
      await api.upsertListing({
        productId: product.id,
        unitPricePaise: Math.round(Number(newPriceRs) * 100),
        bulkTiers: [],
        stockQty: Number(newStockQty),
        minOrderQty: 1,
        dispatchHours: Number(newDispatchHours),
        warrantyMonths: 12,
        isActive: true,
      });
      setSku('');
      setOemCode('');
      setProdName('');
      setBrand('');
      setDesc('');
      setProdImageUrl('');
      setSelectedProductId(product.id);
      setInfo(`Added & published "${product.name}" live in your store.`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveInlineListing = async (listing: SellerListing & { productName: string; sku: string }) => {
    setError(null);
    setInfo(null);
    try {
      await api.upsertListing({
        productId: listing.productId,
        unitPricePaise: Math.round(Number(editPriceRs) * 100),
        bulkTiers: listing.bulkTiers ?? [],
        stockQty: Number(editStockQty),
        minOrderQty: listing.minOrderQty,
        dispatchHours: Number(editDispatchHours),
        warrantyMonths: listing.warrantyMonths,
        isActive: listing.isActive,
      });
      setEditingListingId(null);
      setInfo(`Updated "${listing.productName}".`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleListingActive = async (listing: SellerListing & { productName: string; sku: string }) => {
    setError(null);
    setInfo(null);
    try {
      await api.upsertListing({
        productId: listing.productId,
        unitPricePaise: listing.unitPricePaise,
        bulkTiers: listing.bulkTiers ?? [],
        stockQty: listing.stockQty,
        minOrderQty: listing.minOrderQty,
        dispatchHours: listing.dispatchHours,
        warrantyMonths: listing.warrantyMonths,
        isActive: !listing.isActive,
      });
      setInfo(
        `${listing.productName} is now ${!listing.isActive ? 'ACTIVE in marketplace' : 'PAUSED'}.`
      );
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveStoreProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      const res = await api.updateSellerProfile({
        businessName: bizName,
        sellerType: storeType,
        gstNumber: gstNumber || null,
        address: storeAddress,
        city: storeCity,
        pincode: storePincode,
        supportsEmergency,
      });
      onProfileUpdated?.(res.sellerProfile);
      setInfo('Store details updated successfully.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleOrderStatus = async (orderId: string, nextStatus: OrderStatus) => {
    setError(null);
    setInfo(null);
    try {
      await api.updateOrderStatus(orderId, nextStatus);
      setInfo(`Order updated to "${nextStatus}".`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleProductImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setInfo(null);
    setUploadingProdImg(true);
    try {
      const urlPath = await uploadImageFile(api, file);
      setProdImageUrl(urlPath);
      setInfo('Product photo uploaded.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingProdImg(false);
    }
  };

  const handleCsvFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      setCsvText(text);
      setInfo(`Loaded CSV file "${file.name}". Review and click Import CSV.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      const res = await api.importInventoryCsv(csvText);
      setInfo(
        `Imported ${res.importedCount} items (${res.matchedCatalogCount} matched, ${res.createdCatalogCount} new entries, ${res.skippedRows.length} skipped).`
      );
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const nextStatusFor = (s: OrderStatus): OrderStatus | null => {
    if (s === 'confirmed') return 'packed';
    if (s === 'packed') return 'shipped';
    if (s === 'shipped') return 'delivered';
    return null;
  };

  return (
    <div>
      <div className="card row-between" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>
            Seller Store Hub — {sellerProfile?.businessName ?? 'Your Store'}
          </h2>
          <div className="muted" style={{ marginTop: 4 }}>
            {sellerProfile?.address}, {sellerProfile?.city} ({sellerProfile?.pincode}) • Verification:{' '}
            <span
              className={`badge ${
                sellerProfile?.verificationStatus === 'verified' ? 'badge-verified' : 'badge-warn'
              }`}
            >
              {sellerProfile?.verificationStatus ?? 'pending'}
            </span>{' '}
            • Rating {sellerProfile?.rating?.toFixed(1) ?? '4.5'}/5
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              ['overview', 'Sales Overview'],
              ['add-item', '+ Add Item'],
              ['inventory', `Inventory (${listings.length})`],
              ['store', 'Manage Store'],
              ['csv', 'Bulk CSV'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn btn-sm ${section === key ? 'btn-primary' : ''}`}
              onClick={() => setSection(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      {section === 'overview' && (
        <div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: 12,
              marginBottom: 16,
            }}
          >
            <div className="card">
              <div className="muted">Total Store Sales</div>
              <div className="price" style={{ fontSize: '1.3rem', marginTop: 4 }}>
                {formatInr(stats.totalSalesPaise)}
              </div>
              <div className="muted">Settled Paid: {formatInr(stats.settledPaidPaise)}</div>
            </div>
            <div className="card">
              <div className="muted">Total Orders</div>
              <div className="price" style={{ fontSize: '1.3rem', marginTop: 4 }}>
                {stats.orderCount}
              </div>
              <div className="muted">Pending Dispatch: {stats.pendingDispatchCount}</div>
            </div>
            <div className="card">
              <div className="muted">Listed Products &amp; Stock</div>
              <div className="price" style={{ fontSize: '1.3rem', marginTop: 4 }}>
                {listings.length} SKUs
              </div>
              <div className="muted">Total Stock: {stats.totalUnits} units</div>
            </div>
            <div className="card">
              <div className="muted">Low Stock Alerts (&le;5)</div>
              <div className="price" style={{ fontSize: '1.3rem', marginTop: 4 }}>
                {stats.lowStockCount}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginTop: 6 }}
                onClick={() => setSection('inventory')}
              >
                Manage Inventory
              </button>
            </div>
          </div>

          <div className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Recent Sales &amp; Orders</h3>
              <button type="button" className="btn btn-sm" disabled={loading} onClick={load}>
                {loading ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
            {orders.length === 0 ? (
              <div className="muted">No orders yet for your store.</div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Buyer &amp; Destination</th>
                    <th>Items</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 15).map((o) => {
                    const next = nextStatusFor(o.status);
                    return (
                      <tr key={o.id}>
                        <td>
                          <strong>{o.orderNumber}</strong>
                          <div className="muted">{new Date(o.createdAt).toLocaleDateString()}</div>
                        </td>
                        <td>
                          <div>{o.buyerName ?? 'Buyer'}</div>
                          <div className="muted">
                            {o.shippingAddress}, {o.shippingCity}
                          </div>
                        </td>
                        <td>{o.items.map((it) => `${it.productName} ×${it.quantity}`).join(', ')}</td>
                        <td>
                          <strong>{formatInr(o.totalPaise)}</strong>
                          <div className="muted">{o.paymentStatus}</div>
                        </td>
                        <td>
                          <span className="badge">{o.status}</span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {next && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleOrderStatus(o.id, next)}
                              >
                                Mark {next}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() =>
                                triggerInvoicePdfDownload(api, o.id, `INV-${o.orderNumber}`).catch(
                                  (err) => setError((err as Error).message)
                                )
                              }
                            >
                              PDF Invoice
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {section === 'add-item' && (
        <div className="grid-2">
          <form className="card" onSubmit={handleCreateProductAndPublish}>
            <h3 style={{ marginTop: 0 }}>Add New Item &amp; Publish to Store</h3>
            <div className="grid-2">
              <div className="field">
                <label>SKU</label>
                <input required value={sku} onChange={(e) => setSku(e.target.value)} />
              </div>
              <div className="field">
                <label>OEM Code</label>
                <input value={oemCode} onChange={(e) => setOemCode(e.target.value)} />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Product Name</label>
                <input required value={prodName} onChange={(e) => setProdName(e.target.value)} />
              </div>
              <div className="field">
                <label>Brand</label>
                <input required value={brand} onChange={(e) => setBrand(e.target.value)} />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Category</label>
                <select value={catId} onChange={(e) => setCatId(e.target.value)}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Store Location</label>
                <select value={prodLocation} onChange={(e) => setProdLocation(e.target.value)}>
                  <option value="Hingna MIDC, Nagpur">Hingna MIDC, Nagpur</option>
                  <option value="Butibori MIDC, Nagpur">Butibori MIDC, Nagpur</option>
                  <option value="MIHAN SEZ, Nagpur">MIHAN SEZ, Nagpur</option>
                  <option value="Kalmeshwar MIDC, Nagpur">Kalmeshwar MIDC, Nagpur</option>
                </select>
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Price (INR)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={newPriceRs}
                  onChange={(e) => setNewPriceRs(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Opening Stock</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={newStockQty}
                  onChange={(e) => setNewStockQty(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Dispatch (hrs)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={newDispatchHours}
                  onChange={(e) => setNewDispatchHours(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label>Description</label>
              <input required value={desc} onChange={(e) => setDesc(e.target.value)} />
            </div>
            <div className="field">
              <label>Product Photo (PNG / JPG / WebP or URL)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleProductImageSelect}
                disabled={uploadingProdImg}
              />
              <input
                style={{ marginTop: 6 }}
                placeholder="Or paste /parts/... or https://... image URL"
                value={prodImageUrl}
                onChange={(e) => setProdImageUrl(e.target.value)}
              />
              {prodImageUrl && (
                <img
                  src={resolveWebAssetUrl(prodImageUrl)}
                  alt="Product preview"
                  style={{
                    marginTop: 8,
                    width: 72,
                    height: 72,
                    objectFit: 'contain',
                    border: '1px solid var(--border)',
                    borderRadius: 4,
                    background: '#fff',
                  }}
                />
              )}
            </div>
            <button type="submit" className="btn btn-primary" disabled={uploadingProdImg}>
              {uploadingProdImg ? 'Uploading photo...' : 'Add Item & Publish Live'}
            </button>
          </form>

          <form className="card" onSubmit={handleSaveExistingOffer} style={{ alignSelf: 'start' }}>
            <h3 style={{ marginTop: 0 }}>List an Existing Catalog Part</h3>
            <div className="field">
              <label>Catalog Product</label>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                required
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Unit Price (INR)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={priceRs}
                  onChange={(e) => setPriceRs(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Stock Qty</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Dispatch (hrs)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={dispatchHours}
                  onChange={(e) => setDispatchHours(e.target.value)}
                />
              </div>
            </div>
            <button type="submit" className="btn btn-blue">
              Save Store Offer
            </button>
          </form>
        </div>
      )}

      {section === 'inventory' && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>Manage Store Inventory ({filteredListings.length})</h3>
            <input
              placeholder="Search your SKU or item name..."
              value={invSearch}
              onChange={(e) => setInvSearch(e.target.value)}
              style={{ width: 260, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 4 }}
            />
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Part &amp; SKU</th>
                <th>Unit Price</th>
                <th>Stock</th>
                <th>Dispatch</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredListings.map((l) => {
                const isEditing = editingListingId === l.id;
                return (
                  <tr key={l.id}>
                    <td>
                      <strong>{l.productName}</strong>
                      <div className="muted">{l.sku}</div>
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          type="number"
                          min={1}
                          value={editPriceRs}
                          onChange={(e) => setEditPriceRs(e.target.value)}
                          style={{ width: 84 }}
                        />
                      ) : (
                        formatInr(l.unitPricePaise)
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editStockQty}
                          onChange={(e) => setEditStockQty(e.target.value)}
                          style={{ width: 68 }}
                        />
                      ) : (
                        l.stockQty
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          type="number"
                          min={1}
                          value={editDispatchHours}
                          onChange={(e) => setEditDispatchHours(e.target.value)}
                          style={{ width: 60 }}
                        />
                      ) : (
                        `${l.dispatchHours}h`
                      )}
                    </td>
                    <td>
                      <span className={`badge ${l.isActive ? 'badge-verified' : 'badge-warn'}`}>
                        {l.isActive ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleSaveInlineListing(l)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setEditingListingId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setEditingListingId(l.id);
                                setEditPriceRs(String(Math.round(l.unitPricePaise / 100)));
                                setEditStockQty(String(l.stockQty));
                                setEditDispatchHours(String(l.dispatchHours));
                              }}
                            >
                              Edit Price/Stock
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleListingActive(l)}
                            >
                              {l.isActive ? 'Pause' : 'Activate'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {section === 'store' && (
        <form className="card" style={{ maxWidth: 680 }} onSubmit={handleSaveStoreProfile}>
          <h3 style={{ marginTop: 0 }}>Manage Store Profile</h3>
          <div className="grid-2">
            <div className="field">
              <label>Store / Business Name</label>
              <input required value={bizName} onChange={(e) => setBizName(e.target.value)} />
            </div>
            <div className="field">
              <label>Store Type</label>
              <select
                value={storeType}
                onChange={(e) => setStoreType(e.target.value as SellerType)}
              >
                <option value="repair_shop">Motor / Machine Repair Shop</option>
                <option value="local_shop">Local Hardware Dealer</option>
                <option value="industrial_supplier">Industrial Supplier</option>
                <option value="factory_store">Factory Surplus Store</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>GSTIN (Optional)</label>
            <input value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} />
          </div>
          <div className="field">
            <label>Store Street / MIDC Plot Address</label>
            <input required value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} />
          </div>
          <div className="grid-2">
            <div className="field">
              <label>City</label>
              <input required value={storeCity} onChange={(e) => setStoreCity(e.target.value)} />
            </div>
            <div className="field">
              <label>Pincode</label>
              <input required value={storePincode} onChange={(e) => setStorePincode(e.target.value)} />
            </div>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={supportsEmergency}
              onChange={(e) => setSupportsEmergency(e.target.checked)}
            />
            <span>Receive Urgent Spare-Part Breakdown Alerts (up to 150 km)</span>
          </label>
          <button type="submit" className="btn btn-primary">
            Save Store Settings
          </button>
        </form>
      )}

      {section === 'csv' && (
        <form className="card" onSubmit={handleImportCsv}>
          <h3 style={{ marginTop: 0 }}>Bulk Import Products &amp; Stock (CSV File)</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Upload a <code>.csv</code> file (supports <code>name, sku, oem_code, brand, category, qty, price, image_url</code> or simple <code>Part Name, Code, Qty, Price INR</code>) or paste rows below.
          </p>
          <div className="field">
            <label>Choose CSV File</label>
            <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={handleCsvFileSelect} />
          </div>
          <div className="field">
            <textarea
              rows={6}
              placeholder="Upload your .csv file above or paste CSV rows"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-blue">
            Import CSV into Catalog
          </button>
        </form>
      )}
    </div>
  );
}
