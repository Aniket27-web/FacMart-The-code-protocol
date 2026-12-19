import { useEffect, useState } from 'react';
import {
  formatInr,
  type Category,
  type FacMartApiClient,
  type Product,
  type SellerListing,
  type SellerProfile,
} from '@facmart/shared';
import { resolveWebAssetUrl } from '../lib/api.ts';
import { uploadImageFile } from '../lib/imageUpload.ts';

interface SellerDashboardProps {
  api: FacMartApiClient;
  sellerProfile: SellerProfile | null | undefined;
  categories: Category[];
}

export function SellerDashboard({ api, sellerProfile, categories }: SellerDashboardProps) {
  const [listings, setListings] = useState<Array<SellerListing & { productName: string; sku: string }>>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [priceRs, setPriceRs] = useState('320');
  const [stockQty, setStockQty] = useState('50');
  const [dispatchHours, setDispatchHours] = useState('6');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // New catalog product form
  const [sku, setSku] = useState('');
  const [oemCode, setOemCode] = useState('');
  const [prodName, setProdName] = useState('');
  const [brand, setBrand] = useState('');
  const [catId, setCatId] = useState(categories[0]?.id ?? '');
  const [desc, setDesc] = useState('');
  const [prodLocation, setProdLocation] = useState('Hingna MIDC, Nagpur');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [uploadingProdImg, setUploadingProdImg] = useState(false);
  const [csvText, setCsvText] = useState('');

  const load = async () => {
    try {
      const [lst, prods] = await Promise.all([
        api.getMyListings(),
        api.searchProducts({ limit: 50 }),
      ]);
      setListings(lst.items);
      setProducts(prods.items);
      if (!selectedProductId && prods.items[0]) {
        setSelectedProductId(prods.items[0].id);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    load();
  }, [api]);

  const handleSaveListing = async (e: React.FormEvent) => {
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
      setInfo('Inventory listing saved.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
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
      setSku('');
      setOemCode('');
      setProdName('');
      setBrand('');
      setDesc('');
      setProdImageUrl('');
      setSelectedProductId(product.id);
      setInfo(`Added catalog product ${product.name}.`);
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
        `Imported ${res.importedCount} items (${res.matchedCatalogCount} matched to catalog, ${res.createdCatalogCount} new entries, ${res.skippedRows.length} skipped).`
      );
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Seller Inventory Dashboard</h2>
          <div className="muted">
            {sellerProfile?.businessName} • Status:{' '}
            <span
              className={`badge ${
                sellerProfile?.verificationStatus === 'verified' ? 'badge-verified' : 'badge-warn'
              }`}
            >
              {sellerProfile?.verificationStatus}
            </span>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <form className="card" onSubmit={handleSaveListing}>
          <h3 style={{ marginTop: 0 }}>Publish / Update Stock Offer</h3>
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
          <button type="submit" className="btn btn-primary">
            Save Listing
          </button>
        </form>

        <form className="card" onSubmit={handleCreateProduct}>
          <h3 style={{ marginTop: 0 }}>Add New Master Catalog Part</h3>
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
            <label>Description</label>
            <input required value={desc} onChange={(e) => setDesc(e.target.value)} />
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
          <button type="submit" className="btn btn-blue" disabled={uploadingProdImg}>
            {uploadingProdImg ? 'Uploading photo...' : 'Create Catalog Part'}
          </button>
        </form>
      </div>

      <form className="card" style={{ marginBottom: 18 }} onSubmit={handleImportCsv}>
        <h3 style={{ marginTop: 0 }}>Import Products &amp; Stock (CSV File)</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Upload a <code>.csv</code> file (supports columns like{' '}
          <code>name, sku, oem_code, brand, category, qty, price, image_url</code> or simple{' '}
          <code>Part Name, Code, Qty, Price INR</code>) or paste rows below.
        </p>
        <div className="field">
          <label>Choose CSV File</label>
          <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={handleCsvFileSelect} />
        </div>
        <div className="field">
          <textarea
            rows={5}
            placeholder="Upload your .csv file above or paste CSV rows (product_id, product_name, category, price_inr, qty, location, image_url)"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            required
          />
        </div>
        <button type="submit" className="btn btn-blue">
          Import CSV into Catalog
        </button>
      </form>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Your Active Inventory ({listings.length})</h3>
        <table className="data-table">
          <thead>
            <tr>
              <th>Part</th>
              <th>SKU</th>
              <th>Unit Price</th>
              <th>Stock</th>
              <th>Dispatch</th>
            </tr>
          </thead>
          <tbody>
            {listings.map((l) => (
              <tr key={l.id}>
                <td>{l.productName}</td>
                <td>{l.sku}</td>
                <td>{formatInr(l.unitPricePaise)}</td>
                <td>{l.stockQty}</td>
                <td>{l.dispatchHours}h</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
