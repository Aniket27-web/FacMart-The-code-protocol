import { useState } from 'react';
import {
  formatInr,
  type Category,
  type FacMartApiClient,
  type PartFinderResult,
} from '@facmart/shared';
import { resolveWebAssetUrl } from '../lib/api.ts';

interface PartFinderViewProps {
  api: FacMartApiClient;
  categories: Category[];
  onOpenProduct: (productId: string) => void;
}

export function PartFinderView({ api, categories, onOpenProduct }: PartFinderViewProps) {
  const [machineModel, setMachineModel] = useState('');
  const [oemCode, setOemCode] = useState('');
  const [keyword, setKeyword] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [results, setResults] = useState<PartFinderResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await api.partFinder({
        machineModel: machineModel || undefined,
        oemCode: oemCode || undefined,
        keyword: keyword || undefined,
        categoryId: categoryId || undefined,
      });
      setResults(res.items);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>FacMart Part Finder</h2>
        <p className="muted">
          Works with incomplete paper or spreadsheet entries — missing hyphens, spaces, or partial
          dimensions, SKU codes, or keywords from your master catalog.
        </p>

        <form onSubmit={runSearch} className="grid-2">
          <div className="field">
            <label htmlFor="pf-machine">Machine / Equipment Model</label>
            <input
              id="pf-machine"
              placeholder="e.g. Ace Micromatic VMC-850, Kirloskar KDS-212"
              value={machineModel}
              onChange={(e) => setMachineModel(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="pf-oem">OEM / Part Code / SKU</label>
            <input
              id="pf-oem"
              placeholder="e.g. 6205 2rs, YUKEN DSG 01"
              value={oemCode}
              onChange={(e) => setOemCode(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="pf-kw">Dimensions / Spec Keywords</label>
            <input
              id="pf-kw"
              placeholder="e.g. 25x52x15, 24V DC, 5HP"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="pf-cat">Category</label>
            <select id="pf-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Any Category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Searching...' : 'Find Matching Parts'}
            </button>
          </div>
        </form>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {results && (
        <div>
          <h3>{results.length} Matching Part(s)</h3>
          {results.length === 0 ? (
            <div className="card muted">
              No exact matches found. Broadcast an Emergency Alert in Emergency &amp; RFQs.
            </div>
          ) : (
            <div className="grid-3">
              {results.map((r) => (
                <div key={r.product.id} className="card">
                  <img
                    className="part-thumb"
                    src={resolveWebAssetUrl(r.product.imageUrl)}
                    alt={r.product.name}
                  />
                  <div className="row-between">
                    <span className="badge badge-verified">Score: {r.matchScore}</span>
                    <span className="muted">{r.offerCount} sellers</span>
                  </div>
                  <h4 style={{ margin: '8px 0 4px' }}>{r.product.name}</h4>
                  <div className="muted">
                    SKU: {r.product.sku}
                    {r.product.location ? ` • ${r.product.location}` : ''}
                  </div>
                  <div className="row-between" style={{ marginTop: 12 }}>
                    <span className="price">
                      {r.lowestPricePaise ? formatInr(r.lowestPricePaise) : 'Check offers'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenProduct(r.product.id)}
                    >
                      View Sellers
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
