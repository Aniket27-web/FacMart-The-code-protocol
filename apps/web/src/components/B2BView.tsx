import { useEffect, useState } from 'react';
import {
  formatInr,
  type Category,
  type EmergencyAlert,
  type EmergencyResponse,
  type FacMartApiClient,
  type RfqQuote,
  type RfqRequest,
  type UserRole,
} from '@facmart/shared';
import { resolveWebAssetUrl, type CityPreset } from '../lib/api.ts';
import { uploadImageFile } from '../lib/imageUpload.ts';

interface B2BViewProps {
  api: FacMartApiClient;
  role: UserRole | null;
  categories: Category[];
  city: CityPreset;
  onRequireAuth: () => void;
}

export function B2BView({ api, role, categories, city, onRequireAuth }: B2BViewProps) {
  const [rfqs, setRfqs] = useState<RfqRequest[]>([]);
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [quotesByRfq, setQuotesByRfq] = useState<Record<string, RfqQuote[]>>({});
  const [responsesByAlert, setResponsesByAlert] = useState<Record<string, EmergencyResponse[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // RFQ creation form
  const [rfqTitle, setRfqTitle] = useState('');
  const [rfqSpecs, setRfqSpecs] = useState('');
  const [rfqQty, setRfqQty] = useState(50);
  const [rfqCategory, setRfqCategory] = useState('');
  const [rfqDate, setRfqDate] = useState('2027-02-15');

  // Emergency creation form
  const [emTitle, setEmTitle] = useState('');
  const [emMachine, setEmMachine] = useState('');
  const [emPartCode, setEmPartCode] = useState('');
  const [emDesc, setEmDesc] = useState('');
  const [emUrgency, setEmUrgency] = useState<'high' | 'critical'>('critical');
  const [emPriority, setEmPriority] = useState<'critical' | 'high' | 'medium'>('critical');
  const [emQty, setEmQty] = useState('1');
  const [emManufacturer, setEmManufacturer] = useState('');
  const [emSpecs, setEmSpecs] = useState('');
  const [emFactory, setEmFactory] = useState('');
  const [emAddress, setEmAddress] = useState('');
  const [emRequiredBy, setEmRequiredBy] = useState('');
  const [emImageUrl, setEmImageUrl] = useState('');
  const [uploadingEmImg, setUploadingEmImg] = useState(false);

  // Inline seller quote / emergency response form state (replaces window.prompt)
  const [activeQuoteRfqId, setActiveQuoteRfqId] = useState<string | null>(null);
  const [quoteUnitRs, setQuoteUnitRs] = useState('1250');
  const [quoteLeadDays, setQuoteLeadDays] = useState('3');
  const [quoteNotes, setQuoteNotes] = useState('Ready stock with GST invoice');

  const [activeRespondAlertId, setActiveRespondAlertId] = useState<string | null>(null);
  const [emPriceRs, setEmPriceRs] = useState('1500');
  const [emEtaMins, setEmEtaMins] = useState('35');
  const [emRespMsg, setEmRespMsg] = useState('Part in stock, rider ready for immediate dispatch');
  const [emVerifiedQty, setEmVerifiedQty] = useState('');
  const [emStockCondition, setEmStockCondition] = useState<'new' | 'surplus' | 'refurbished' | 'used'>('new');
  const [emAfterHours, setEmAfterHours] = useState(false);
  const [emPickup, setEmPickup] = useState(false);
  const [surplusCsv, setSurplusCsv] = useState('');

  const loadAll = async () => {
    if (!role) return;
    setError(null);
    try {
      const [rfqRes, alertRes] = await Promise.all([
        api.listRfqs(),
        api.listEmergencyAlerts({ lat: city.lat, lng: city.lng }),
      ]);
      setRfqs(rfqRes.items);
      setAlerts(alertRes.items);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadAll();
    if (!role) return;
    const timer = setInterval(() => {
      loadAll();
    }, 10000);
    return () => clearInterval(timer);
  }, [role, city]);

  if (!role) {
    return (
      <div className="card">
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>
          Buyer Requirement Alerts &amp; Seller Reactions
        </h2>
        <p className="muted">
          Sign in as a Buyer to broadcast a spare-part requirement alert, or as a Seller to react
          with price and dispatch ETA.
        </p>
        <button type="button" className="btn btn-primary" onClick={onRequireAuth}>
          Sign In as Buyer or Seller
        </button>
      </div>
    );
  }

  const createRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      await api.createRfq({
        title: rfqTitle,
        categoryId: rfqCategory || null,
        productId: null,
        partSpecs: rfqSpecs,
        quantity: rfqQty,
        targetPricePaise: null,
        deliveryCity: 'Nagpur',
        neededByDate: rfqDate,
      });
      setRfqTitle('');
      setRfqSpecs('');
      setInfo('RFQ published to verified suppliers.');
      loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAlertImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setInfo(null);
    setUploadingEmImg(true);
    try {
      const urlPath = await uploadImageFile(api, file);
      setEmImageUrl(urlPath);
      setInfo('Part photo uploaded for alert.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingEmImg(false);
    }
  };

  const createEmergency = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      await api.createEmergencyAlert({
        title: emTitle,
        machineModel: emMachine,
        partCode: emPartCode,
        description: emDesc,
        imageUrl: emImageUrl.trim() || null,
        urgency: emUrgency,
        priority: emPriority,
        requiredQuantity: Number(emQty),
        manufacturer: emManufacturer,
        technicalSpecs: emSpecs,
        factoryName: emFactory,
        deliveryAddress: emAddress,
        requiredBy: emRequiredBy || null,
        lat: city.lat,
        lng: city.lng,
        radiusKm: 60,
        city: 'Nagpur',
      });
      setEmTitle('');
      setEmMachine('');
      setEmPartCode('');
      setEmDesc('');
      setEmQty('1');
      setEmManufacturer('');
      setEmSpecs('');
      setEmFactory('');
      setEmAddress('');
      setEmRequiredBy('');
      setEmImageUrl('');
      setInfo('Emergency alert broadcasted to nearby suppliers!');
      loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const loadQuotes = async (rfqId: string) => {
    const res = await api.listRfqQuotes(rfqId);
    setQuotesByRfq((prev) => ({ ...prev, [rfqId]: res.items }));
  };

  const submitQuote = async (e: React.FormEvent, rfqId: string) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      await api.submitRfqQuote(rfqId, {
        unitPricePaise: Math.round(Number(quoteUnitRs) * 100),
        leadTimeDays: Number(quoteLeadDays),
        notes: quoteNotes,
      });
      setActiveQuoteRfqId(null);
      setInfo('Quote submitted.');
      loadAll();
      loadQuotes(rfqId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const acceptQuote = async (rfqId: string, quoteId: string) => {
    setError(null);
    try {
      const res = await api.acceptRfqQuote(rfqId, quoteId, {
        shippingAddress: 'Plot E-24, Hingna MIDC Industrial Estate',
        shippingCity: 'Nagpur',
        shippingPincode: '440016',
      });
      setInfo(`Quote accepted! Created bulk order ${res.order.orderNumber}.`);
      loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const cancelRfq = async (rfqId: string) => {
    setError(null);
    try {
      await api.cancelRfq(rfqId);
      setInfo('RFQ cancelled.');
      loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const loadResponses = async (alertId: string) => {
    const res = await api.listEmergencyResponses(alertId);
    setResponsesByAlert((prev) => ({ ...prev, [alertId]: res.items }));
  };

  const respondEmergency = async (e: React.FormEvent, alertId: string) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      await api.respondEmergencyAlert(alertId, {
        quotedPricePaise: Math.round(Number(emPriceRs) * 100),
        etaMinutes: Number(emEtaMins),
        message: emRespMsg,
        verifiedQuantity: emVerifiedQty === '' ? null : Number(emVerifiedQty),
        stockCondition: emStockCondition,
        afterHoursAvailable: emAfterHours,
        pickupAvailable: emPickup,
      });
      setActiveRespondAlertId(null);
      setInfo('Emergency response sent.');
      loadAll();
      loadResponses(alertId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const acceptEmergency = async (alertId: string, responseId: string) => {
    setError(null);
    try {
      await api.acceptEmergencyResponse(alertId, responseId);
      setInfo('Emergency dispatch confirmed!');
      loadAll();
      loadResponses(alertId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const updateAlertStatus = async (alertId: string, status: 'resolved' | 'cancelled') => {
    setError(null);
    try {
      await api.updateEmergencyAlertStatus(alertId, status);
      setInfo(`Emergency alert marked ${status}.`);
      loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const shareFactorySurplus = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      const res = await api.importFactorySurplusCsv(surplusCsv);
      setInfo(
        `Shared ${res.importedCount} unused factory store items with nearby MIDC Nagpur plants!`
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const canRequest = role === 'factory' || role === 'customer';

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <section>
          <div className="row-between" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Buyer Requirement Alerts</h2>
            <button type="button" className="btn btn-sm" onClick={loadAll}>
              Refresh
            </button>
          </div>
          {(canRequest || role === 'admin') && (
            <form className="card" style={{ marginBottom: 14 }} onSubmit={createEmergency}>
              <h3 style={{ marginTop: 0 }}>Start Requirement Alert</h3>
              <div className="field">
                <label>Required Part / Issue</label>
                <input
                  required
                  placeholder="e.g. Need SKF 6205-2RS1 bearing or Yuken 24V solenoid valve"
                  value={emTitle}
                  onChange={(e) => setEmTitle(e.target.value)}
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Machine / Equipment</label>
                  <input
                    required
                    placeholder="e.g. Ace VMC-850"
                    value={emMachine}
                    onChange={(e) => setEmMachine(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>OEM / Part Code</label>
                  <input
                    placeholder="e.g. YUKEN-DSG-01"
                    value={emPartCode}
                    onChange={(e) => setEmPartCode(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Manufacturer</label>
                  <input value={emManufacturer} onChange={(e) => setEmManufacturer(e.target.value)} />
                </div>
                <div className="field">
                  <label>Required quantity</label>
                  <input type="number" min={1} max={100000} required value={emQty} onChange={(e) => setEmQty(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label>Priority</label>
                <select
                  value={emPriority}
                  onChange={(e) => {
                    const value = e.target.value as 'critical' | 'high' | 'medium';
                    setEmPriority(value);
                    setEmUrgency(value === 'medium' ? 'high' : value);
                  }}
                >
                  <option value="critical">CRITICAL — Production completely stopped</option>
                  <option value="high">HIGH — Production affected</option>
                  <option value="medium">MEDIUM — Preventive replacement</option>
                </select>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Factory name</label>
                  <input value={emFactory} onChange={(e) => setEmFactory(e.target.value)} />
                </div>
                <div className="field">
                  <label>Required by</label>
                  <input type="datetime-local" value={emRequiredBy} onChange={(e) => setEmRequiredBy(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label>Delivery address</label>
                <input value={emAddress} onChange={(e) => setEmAddress(e.target.value)} />
              </div>
              <div className="field">
                <label>Technical specifications</label>
                <textarea rows={2} value={emSpecs} onChange={(e) => setEmSpecs(e.target.value)} />
              </div>
              <div className="field">
                <label>Requirement Details &amp; Quantity</label>
                <textarea
                  required
                  rows={2}
                  placeholder="Additional problem description and MIDC plot details"
                  value={emDesc}
                  onChange={(e) => setEmDesc(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Attach Broken / Required Part Photo (Optional)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleAlertImageSelect}
                  disabled={uploadingEmImg}
                />
                <input
                  style={{ marginTop: 6 }}
                  placeholder="Or paste /parts/... or https://... image URL"
                  value={emImageUrl}
                  onChange={(e) => setEmImageUrl(e.target.value)}
                />
                {emImageUrl && (
                  <img
                    src={resolveWebAssetUrl(emImageUrl)}
                    alt="Part preview"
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
              <button type="submit" className="btn btn-primary" disabled={uploadingEmImg}>
                {uploadingEmImg ? 'Uploading photo...' : 'Send Requirement Alert (Nagpur MIDC)'}
              </button>
            </form>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {alerts.map((a) => (
              <div key={a.id} className="card">
                <div className="row-between">
                  <span className="badge badge-critical">{a.urgency.toUpperCase()}</span>
                  <span className="muted">
                    Elapsed:{' '}
                    {Math.max(1, Math.floor((Date.now() - new Date(a.createdAt).getTime()) / 60000))}{' '}
                    min
                  </span>
                  <span className="badge">{a.status}</span>
                </div>
                <h4 style={{ margin: '6px 0 4px' }}>{a.title}</h4>
                <div className="muted">
                  Machine: <strong>{a.machineModel}</strong> • Code: {a.partCode || 'N/A'} •{' '}
                  {a.city}
                  {a.distanceKm !== null && a.distanceKm !== undefined ? ` (${a.distanceKm} km)` : ''}
                </div>
                {a.imageUrl && (
                  <img
                    src={resolveWebAssetUrl(a.imageUrl)}
                    alt={a.title}
                    style={{
                      marginTop: 8,
                      width: 88,
                      height: 88,
                      objectFit: 'contain',
                      border: '1px solid var(--border)',
                      borderRadius: 4,
                      background: '#fff',
                    }}
                  />
                )}
                <p className="muted">{a.description}</p>
                <div className="muted">
                  Qty {a.requiredQuantity ?? 1}
                  {a.manufacturer ? ` · ${a.manufacturer}` : ''}
                  {a.factoryName ? ` · ${a.factoryName}` : ''}
                  {a.requiredBy ? ` · Required by ${new Date(a.requiredBy).toLocaleString()}` : ''}
                </div>
                {a.technicalSpecs && <div className="muted">Specs: {a.technicalSpecs}</div>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => loadResponses(a.id)}
                  >
                    Seller Reactions ({a.responseCount ?? 0})
                  </button>
                  {role === 'seller' && (a.status === 'open' || a.status === 'responded') && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        setActiveRespondAlertId(activeRespondAlertId === a.id ? null : a.id)
                      }
                    >
                      React to Requirement
                    </button>
                  )}
                  {(canRequest || role === 'admin') && a.status === 'accepted' && (
                    <button
                      type="button"
                      className="btn btn-blue btn-sm"
                      onClick={() => updateAlertStatus(a.id, 'resolved')}
                    >
                      Mark Resolved
                    </button>
                  )}
                  {(canRequest || role === 'admin') &&
                    (a.status === 'open' || a.status === 'responded') && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => updateAlertStatus(a.id, 'cancelled')}
                      >
                        Cancel Alert
                      </button>
                    )}
                </div>

                {activeRespondAlertId === a.id && (
                  <form
                    onSubmit={(e) => respondEmergency(e, a.id)}
                    style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}
                  >
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEmEtaMins('15');
                          setEmRespMsg('In stock at counter — pickup ready in 15 mins');
                        }}
                      >
                        Pickup Ready (15m)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEmEtaMins('35');
                          setEmRespMsg('In stock — dispatching rider immediately');
                        }}
                      >
                        Express Rider (35m)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEmEtaMins('90');
                          setEmRespMsg('Can arrange from store within 90 mins');
                        }}
                      >
                        Arrange (90m)
                      </button>
                    </div>
                    <div className="grid-2">
                      <div className="field">
                        <label>Quoted Price (INR)</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={emPriceRs}
                          onChange={(e) => setEmPriceRs(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>ETA (minutes)</label>
                        <input
                          type="number"
                          min={5}
                          required
                          value={emEtaMins}
                          onChange={(e) => setEmEtaMins(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label>Reaction Message</label>
                      <input
                        required
                        value={emRespMsg}
                        onChange={(e) => setEmRespMsg(e.target.value)}
                      />
                    </div>
                    <div className="grid-2">
                      <div className="field">
                        <label>Physically verified quantity (optional)</label>
                        <input type="number" min={0} value={emVerifiedQty} onChange={(e) => setEmVerifiedQty(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Stock condition</label>
                        <select value={emStockCondition} onChange={(e) => setEmStockCondition(e.target.value as typeof emStockCondition)}>
                          <option value="new">New</option>
                          <option value="surplus">Factory surplus</option>
                          <option value="refurbished">Refurbished</option>
                          <option value="used">Used</option>
                        </select>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 14, marginBottom: 10 }}>
                      <label className="muted"><input type="checkbox" checked={emAfterHours} onChange={(e) => setEmAfterHours(e.target.checked)} /> Available after hours</label>
                      <label className="muted"><input type="checkbox" checked={emPickup} onChange={(e) => setEmPickup(e.target.checked)} /> Pickup available</label>
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm">
                      Send Reaction
                    </button>
                  </form>
                )}

                {responsesByAlert[a.id] && (
                  <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    {responsesByAlert[a.id]!.length === 0 ? (
                      <div className="muted">No supplier responses yet.</div>
                    ) : (
                      responsesByAlert[a.id]!.map((r) => (
                        <div key={r.id} className="row-between" style={{ marginBottom: 6 }}>
                          <div>
                            <strong>{r.sellerName}</strong> ({r.etaMinutes} min ETA) —{' '}
                            {formatInr(r.quotedPricePaise)}
                            <div className="muted">{r.message}</div>
                            {r.verifiedQuantity !== null && r.verifiedQuantity !== undefined && (
                              <div className="muted">
                                Supplier verified {r.verifiedQuantity} unit(s)
                                {r.stockCondition ? ` · ${r.stockCondition}` : ''}
                                {r.afterHoursAvailable ? ' · after-hours' : ''}
                                {r.pickupAvailable ? ' · pickup' : ''}
                              </div>
                            )}
                          </div>
                          {canRequest && r.status === 'offered' && a.status !== 'accepted' && (
                            <button
                              type="button"
                              className="btn btn-blue btn-sm"
                              onClick={() => acceptEmergency(a.id, r.id)}
                            >
                              Accept
                            </button>
                          )}
                          {r.status === 'accepted' && (
                            <span className="badge badge-verified">Accepted</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Bulk Ordering &amp; RFQs</h2>
          {role === 'factory' && (
            <form className="card" style={{ marginBottom: 14 }} onSubmit={shareFactorySurplus}>
              <h3 style={{ marginTop: 0 }}>Share Unused Factory Store Stock (CSV / Excel)</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                Help nearby MIDC Nagpur factories restart stopped lines by listing spare bearings,
                sensors, belts, or valves sitting unused in your store.
              </p>
              <div className="field">
                <textarea
                  rows={3}
                  value={surplusCsv}
                  onChange={(e) => setSurplusCsv(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary btn-sm">
                Publish Surplus Store Stock
              </button>
            </form>
          )}
          {canRequest && (
            <form className="card" style={{ marginBottom: 14 }} onSubmit={createRfq}>
              <h3 style={{ marginTop: 0 }}>Create Request for Quote (RFQ)</h3>
              <div className="field">
                <label>RFQ Title</label>
                <input
                  required
                  placeholder="e.g. 200x SKF 6205-2RS1 Bearings"
                  value={rfqTitle}
                  onChange={(e) => setRfqTitle(e.target.value)}
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Quantity</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={rfqQty}
                    onChange={(e) => setRfqQty(Number(e.target.value) || 1)}
                  />
                </div>
                <div className="field">
                  <label>Needed By</label>
                  <input
                    type="date"
                    required
                    value={rfqDate}
                    onChange={(e) => setRfqDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label>Category</label>
                <select value={rfqCategory} onChange={(e) => setRfqCategory(e.target.value)}>
                  <option value="">Any Category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Technical Specifications &amp; Delivery Terms</label>
                <textarea
                  required
                  rows={2}
                  value={rfqSpecs}
                  onChange={(e) => setRfqSpecs(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-blue">
                Submit Bulk RFQ
              </button>
            </form>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {rfqs.map((r) => (
              <div key={r.id} className="card">
                <div className="row-between">
                  <strong>{r.title}</strong>
                  <span className="badge badge-blue">{r.status}</span>
                </div>
                <div className="muted">
                  Qty: <strong>{r.quantity}</strong> • City: {r.deliveryCity} • Needed by:{' '}
                  {r.neededByDate}
                </div>
                <p className="muted">{r.partSpecs}</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-sm" onClick={() => loadQuotes(r.id)}>
                    View Quotes ({r.quoteCount ?? 0})
                  </button>
                  {role === 'seller' && (r.status === 'open' || r.status === 'quoted') && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        setActiveQuoteRfqId(activeQuoteRfqId === r.id ? null : r.id)
                      }
                    >
                      Submit Quote
                    </button>
                  )}
                  {(canRequest || role === 'admin') &&
                    (r.status === 'open' || r.status === 'quoted') && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => cancelRfq(r.id)}
                      >
                        Cancel RFQ
                      </button>
                    )}
                </div>

                {activeQuoteRfqId === r.id && (
                  <form
                    onSubmit={(e) => submitQuote(e, r.id)}
                    style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}
                  >
                    <div className="grid-2">
                      <div className="field">
                        <label>Unit Price (INR)</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={quoteUnitRs}
                          onChange={(e) => setQuoteUnitRs(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>Lead Time (days)</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={quoteLeadDays}
                          onChange={(e) => setQuoteLeadDays(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label>Quote Notes</label>
                      <input
                        value={quoteNotes}
                        onChange={(e) => setQuoteNotes(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm">
                      Send Quote
                    </button>
                  </form>
                )}

                {quotesByRfq[r.id] && (
                  <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    {quotesByRfq[r.id]!.length === 0 ? (
                      <div className="muted">No quotes submitted yet.</div>
                    ) : (
                      quotesByRfq[r.id]!.map((q) => (
                        <div key={q.id} className="row-between" style={{ marginBottom: 6 }}>
                          <div>
                            <strong>{q.sellerName}</strong> — {formatInr(q.unitPricePaise)}/unit (Total{' '}
                            {formatInr(q.totalPricePaise)}) • {q.leadTimeDays}d lead
                          </div>
                          {canRequest && q.status === 'pending' && r.status !== 'awarded' && (
                            <button
                              type="button"
                              className="btn btn-blue btn-sm"
                              onClick={() => acceptQuote(r.id, q.id)}
                            >
                              Award &amp; Order
                            </button>
                          )}
                          {q.status === 'accepted' && (
                            <span className="badge badge-verified">Awarded</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
