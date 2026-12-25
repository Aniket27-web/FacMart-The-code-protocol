import type { OrderInvoice } from '@facmart/shared';

function formatRs(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pdfEsc(input: string): string {
  // Strip non-ASCII chars outside Latin-1 / printable ASCII cleanly for PDF Type1 Helvetica
  const ascii = input.replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.slice(0, maxChars);
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w.slice(0, maxChars);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Generates a valid, self-contained single-page A4 GST Tax Invoice PDF buffer with zero external dependencies. */
export function buildInvoicePdf(invoice: OrderInvoice): Buffer {
  const cmds: string[] = [];
  const PAGE_W = 595;
  const PAGE_H = 842;
  const LEFT = 42;
  const RIGHT = PAGE_W - 42;

  const drawText = (x: number, y: number, text: string, size = 10, bold = false) => {
    const font = bold ? '/F2' : '/F1';
    cmds.push(`BT ${font} ${size} Tf ${x} ${y} Td (${pdfEsc(text)}) Tj ET`);
  };

  const drawRect = (x: number, y: number, w: number, h: number, r: number, g: number, b: number) => {
    cmds.push(`${r} ${g} ${b} rg ${x} ${y} ${w} ${h} re f 0 0 0 rg`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, width = 0.7) => {
    cmds.push(`${width} w 0.8 0.84 0.88 RG ${x1} ${y1} m ${x2} ${y2} l S 0 0 0 RG`);
  };

  // Header Banner
  drawRect(0, PAGE_H - 68, PAGE_W, 68, 0.067, 0.094, 0.153);
  drawRect(0, PAGE_H - 72, PAGE_W, 4, 0.918, 0.345, 0.047);
  cmds.push('1 1 1 rg');
  drawText(LEFT, PAGE_H - 34, 'FACMART - TAX INVOICE', 16, true);
  drawText(LEFT, PAGE_H - 52, 'Industrial Spare Parts & Hardware Marketplace (MIDC Nagpur)', 9, false);
  drawText(RIGHT - 175, PAGE_H - 34, `Invoice: ${invoice.invoiceNumber}`, 10, true);
  drawText(RIGHT - 175, PAGE_H - 50, `Order: ${invoice.orderNumber}`, 9, false);
  cmds.push('0 0 0 rg');

  let y = PAGE_H - 100;
  const dateStr = new Date(invoice.issuedAt).toISOString().slice(0, 10);
  drawText(LEFT, y, `Issued Date: ${dateStr}`, 9.5, false);
  drawText(
    RIGHT - 205,
    y,
    `Status: ${invoice.status.toUpperCase()} | Payment: ${invoice.paymentStatus.toUpperCase()}`,
    9.5,
    true
  );

  y -= 14;
  drawLine(LEFT, y, RIGHT, y);
  y -= 18;

  // Seller & Buyer Columns
  drawText(LEFT, y, 'SOLD BY', 8.5, true);
  drawText(310, y, 'BILLED & SHIPPED TO', 8.5, true);
  y -= 15;

  const sellerLines = [
    invoice.sellerName,
    ...wrapText(`${invoice.sellerAddress}, ${invoice.sellerCity} - ${invoice.sellerPincode}`, 44),
    `GSTIN: ${invoice.sellerGstNumber ?? 'Unregistered'}`,
  ];
  const buyerLines = [
    invoice.buyerName,
    ...wrapText(`${invoice.shippingAddress}, ${invoice.shippingCity} - ${invoice.shippingPincode}`, 44),
    `Phone: ${invoice.buyerPhone}`,
    `Email: ${invoice.buyerEmail}`,
  ];

  const partyRows = Math.max(sellerLines.length, buyerLines.length);
  for (let i = 0; i < partyRows; i += 1) {
    if (sellerLines[i]) drawText(LEFT, y, sellerLines[i]!, i === 0 ? 10 : 9, i === 0);
    if (buyerLines[i]) drawText(310, y, buyerLines[i]!, i === 0 ? 10 : 9, i === 0);
    y -= 13;
  }

  y -= 10;
  // Items Table Header
  drawRect(LEFT, y - 4, RIGHT - LEFT, 20, 0.945, 0.961, 0.976);
  drawText(LEFT + 6, y + 2, 'SKU', 9, true);
  drawText(135, y + 2, 'Item Description', 9, true);
  drawText(360, y + 2, 'Qty', 9, true);
  drawText(400, y + 2, 'Unit Rate', 9, true);
  drawText(470, y + 2, 'GST', 9, true);
  drawText(505, y + 2, 'Total', 9, true);
  y -= 20;

  for (const item of invoice.items) {
    if (y < 155) break;
    const nameLines = wrapText(item.productName, 36);
    drawText(LEFT + 6, y, item.sku.slice(0, 14), 8.5, false);
    drawText(135, y, nameLines[0]!, 9, false);
    drawText(360, y, String(item.quantity), 9, false);
    drawText(400, y, formatRs(item.unitPricePaise), 8.5, false);
    drawText(470, y, `${item.gstRatePercent}%`, 8.5, false);
    drawText(505, y, formatRs(item.lineTotalPaise), 8.5, true);
    y -= 13;
    for (let k = 1; k < nameLines.length && k < 2; k += 1) {
      drawText(135, y, nameLines[k]!, 8.5, false);
      y -= 12;
    }
    drawLine(LEFT, y + 4, RIGHT, y + 4, 0.4);
    y -= 6;
  }

  // Totals Summary Box
  y -= 10;
  const boxX = 335;
  drawRect(boxX, y - 92, RIGHT - boxX, 102, 0.973, 0.98, 0.988);
  drawText(boxX + 10, y - 4, 'Taxable Subtotal:', 9.5, false);
  drawText(boxX + 135, y - 4, formatRs(invoice.subtotalPaise), 9.5, false);

  drawText(boxX + 10, y - 20, 'CGST (9%):', 9.5, false);
  drawText(boxX + 135, y - 20, formatRs(invoice.cgstPaise), 9.5, false);

  drawText(boxX + 10, y - 36, 'SGST (9%):', 9.5, false);
  drawText(boxX + 135, y - 36, formatRs(invoice.sgstPaise), 9.5, false);

  drawText(boxX + 10, y - 52, 'Delivery Charges:', 9.5, false);
  drawText(boxX + 135, y - 52, formatRs(invoice.deliveryFeePaise), 9.5, false);

  drawLine(boxX + 8, y - 62, RIGHT - 8, y - 62, 0.8);
  drawText(boxX + 10, y - 78, 'Grand Total:', 11, true);
  drawText(boxX + 125, y - 78, formatRs(invoice.totalPaise), 11, true);

  if (invoice.paymentReference) {
    drawText(LEFT, y - 20, `Payment Reference: ${invoice.paymentReference}`, 8.5, false);
  }
  drawText(LEFT, y - 36, 'Generated electronically by FacMart Industrial Marketplace.', 8.5, false);

  drawLine(LEFT, 48, RIGHT, 48, 0.5);
  drawText(LEFT, 32, 'FacMart Nagpur MIDC • Computer-generated Tax Invoice (No signature required)', 8, false);

  const streamContent = cmds.join('\n');
  const streamBytes = Buffer.byteLength(streamContent, 'utf8');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n', 'binary')];
  const offsets: number[] = [0];
  let bytePos = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(bytePos);
    const buf = Buffer.from(obj, 'utf8');
    chunks.push(buf);
    bytePos += buf.length;
  }

  const xrefOffset = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref + trailer, 'utf8'));

  return Buffer.concat(chunks);
}
