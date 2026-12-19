import { useEffect, useState } from 'react';
import {
  formatInr,
  type Category,
  type FacMartApiClient,
  type SellerProfile,
} from '@facmart/shared';

interface AdminDashboardProps {
  api: FacMartApiClient;
  onCategoriesChanged: () => void;
}

export function AdminDashboard({ api, onCategoriesChanged }: AdminDashboardProps) {
  const [data, setData] = useState<{
    metrics: {
      totalUsers: number;
      totalSellers: number;
      pendingSellers: number;
      totalFactories: number;
      totalProducts: number;
      totalOrders: number;
      openEmergencyAlerts: number;
      gmvPaise: number;
    };
    sellers: SellerProfile[];
    categories: Category[];
  } | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api
      .adminOverview()
      .then(setData)
      .catch((err) => setError((err as Error).message));
  };

  useEffect(() => {
    load();
  }, [api]);

  const verifySeller = async (sellerId: string, status: 'verified' | 'rejected' | 'suspended') => {
    setError(null);
    try {
      await api.adminVerifySeller(sellerId, status);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.adminCreateCategory({
        name: catName,
        slug: catName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description: catDesc,
      });
      setCatName('');
      setCatDesc('');
      load();
      onCategoriesChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!data) {
    return <div className="card">{error ? error : 'Loading admin metrics...'}</div>;
  }

  return (
    <div>
      <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Platform Admin Dashboard</h2>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-3" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="muted">Total GMV</div>
          <div className="price">{formatInr(data.metrics.gmvPaise)}</div>
        </div>
        <div className="card">
          <div className="muted">Users / Factories</div>
          <div className="price">
            {data.metrics.totalUsers} / {data.metrics.totalFactories}
          </div>
        </div>
        <div className="card">
          <div className="muted">Sellers (Pending)</div>
          <div className="price">
            {data.metrics.totalSellers} ({data.metrics.pendingSellers})
          </div>
        </div>
        <div className="card">
          <div className="muted">Catalog Products</div>
          <div className="price">{data.metrics.totalProducts}</div>
        </div>
        <div className="card">
          <div className="muted">Total Orders</div>
          <div className="price">{data.metrics.totalOrders}</div>
        </div>
        <div className="card">
          <div className="muted">Open Emergency Alerts</div>
          <div className="price">{data.metrics.openEmergencyAlerts}</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <h3 style={{ marginTop: 0 }}>Seller Verification Queue</h3>
        <table className="data-table">
          <thead>
            <tr>
              <th>Business</th>
              <th>Type</th>
              <th>City</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.sellers.map((s) => (
              <tr key={s.id}>
                <td>{s.businessName}</td>
                <td>{s.sellerType}</td>
                <td>{s.city}</td>
                <td>
                  <span
                    className={`badge ${
                      s.verificationStatus === 'verified' ? 'badge-verified' : 'badge-warn'
                    }`}
                  >
                    {s.verificationStatus}
                  </span>
                </td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-blue btn-sm"
                    onClick={() => verifySeller(s.id, 'verified')}
                  >
                    Verify
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => verifySeller(s.id, 'suspended')}
                  >
                    Suspend
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="card" onSubmit={addCategory}>
        <h3 style={{ marginTop: 0 }}>Create Marketplace Category</h3>
        <div className="grid-2">
          <div className="field">
            <label>Category Name</label>
            <input required value={catName} onChange={(e) => setCatName(e.target.value)} />
          </div>
          <div className="field">
            <label>Description</label>
            <input value={catDesc} onChange={(e) => setCatDesc(e.target.value)} />
          </div>
        </div>
        <button type="submit" className="btn btn-primary">
          Add Category
        </button>
      </form>
    </div>
  );
}
