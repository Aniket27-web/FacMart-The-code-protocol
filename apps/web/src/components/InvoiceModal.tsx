import { useState } from 'react';
import { formatInr, type FacMartApiClient, type OrderInvoice } from '@facmart/shared';
import { triggerInvoicePdfDownload } from '../lib/invoiceDownload.ts';

interface InvoiceModalProps {
  api?: FacMartApiClient;
  invoice: OrderInvoice;
  onClose: () => void;
}

export function InvoiceModal({ api, invoice, onClose }: InvoiceModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [dlError, setDlError] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    if (!api) {
      window.print();
      return;
    }
    setDlError(null);
    setDownloading(true);
    try {
      await triggerInvoicePdfDownload(api, invoice.orderId, invoice.invoiceNumber);
    } catch (err) {
      setDlError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Tax Invoice">
      <div className="modal-panel" style={{ maxWidth: 720 }}>
        <div className="row-between no-print" style={{ marginBottom: 12 }}>
          <strong>Tax Invoice</strong>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={downloading}
              onClick={handleDownloadPdf}
            >
              {downloading ? 'Preparing PDF...' : 'Download PDF'}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => window.print()}>
              Print
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        {dlError && <div className="alert alert-error no-print">{dlError}</div>}

        <div style={{ border: '1px solid #cbd5e1', padding: 16, borderRadius: 4 }}>
          <div className="row-between" style={{ borderBottom: '1px solid #cbd5e1', paddingBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img
                src="/facmart-icon.png"
                alt="FacMart"
                width="36"
                height="36"
                style={{ objectFit: 'contain' }}
              />
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem' }}>TAX INVOICE</h2>
                <div className="muted">FacMart Industrial Marketplace — MIDC Nagpur</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div>
                Invoice No: <strong>{invoice.invoiceNumber}</strong>
              </div>
              <div className="muted">Order: {invoice.orderNumber}</div>
              <div className="muted">Date: {new Date(invoice.issuedAt).toLocaleDateString()}</div>
            </div>
          </div>

          <div className="grid-2" style={{ margin: '12px 0' }}>
            <div>
              <div className="muted" style={{ fontWeight: 700 }}>
                Sold By
              </div>
              <div>
                <strong>{invoice.sellerName}</strong>
              </div>
              <div className="muted">
                {invoice.sellerAddress}, {invoice.sellerCity} - {invoice.sellerPincode}
              </div>
              <div className="muted">GSTIN: {invoice.sellerGstNumber ?? 'Unregistered'}</div>
            </div>
            <div>
              <div className="muted" style={{ fontWeight: 700 }}>
                Billed &amp; Shipped To
              </div>
              <div>
                <strong>{invoice.buyerName}</strong>
              </div>
              <div className="muted">
                {invoice.shippingAddress}, {invoice.shippingCity} - {invoice.shippingPincode}
              </div>
              <div className="muted">
                Phone: {invoice.buyerPhone} • {invoice.buyerEmail}
              </div>
            </div>
          </div>

          <table className="data-table" style={{ marginBottom: 12 }}>
            <thead>
              <tr>
                <th>Item / SKU</th>
                <th>Qty</th>
                <th>Rate</th>
                <th>GST %</th>
                <th style={{ textAlign: 'right' }}>Line Total</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div>{item.productName}</div>
                    <div className="muted">{item.sku}</div>
                  </td>
                  <td>{item.quantity}</td>
                  <td>{formatInr(item.unitPricePaise)}</td>
                  <td>{item.gstRatePercent}%</td>
                  <td style={{ textAlign: 'right' }}>{formatInr(item.lineTotalPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <div style={{ minWidth: 260 }}>
              <div className="row-between">
                <span className="muted">Taxable Subtotal</span>
                <span>{formatInr(invoice.subtotalPaise)}</span>
              </div>
              <div className="row-between">
                <span className="muted">CGST (9%)</span>
                <span>{formatInr(invoice.cgstPaise)}</span>
              </div>
              <div className="row-between">
                <span className="muted">SGST (9%)</span>
                <span>{formatInr(invoice.sgstPaise)}</span>
              </div>
              <div className="row-between">
                <span className="muted">Delivery Charges</span>
                <span>{formatInr(invoice.deliveryFeePaise)}</span>
              </div>
              <hr />
              <div className="row-between">
                <strong>Grand Total</strong>
                <strong className="price">{formatInr(invoice.totalPaise)}</strong>
              </div>
              <div className="muted" style={{ marginTop: 6 }}>
                Payment Status: <strong>{invoice.paymentStatus.toUpperCase()}</strong>
                {invoice.paymentReference ? ` (Ref: ${invoice.paymentReference})` : ''}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
