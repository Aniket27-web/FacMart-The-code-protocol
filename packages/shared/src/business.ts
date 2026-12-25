import type {
  BulkPricingTier,
  GeoPoint,
  OrderStatus,
  ParsedInventoryRow,
  PartFinderResult,
  Product,
  RankedSellerOffer,
  SellerListing,
} from './types.ts';

const EARTH_RADIUS_KM = 6371;

export interface CityPreset {
  name: string;
  lat: number;
  lng: number;
}

export const DEFAULT_CITY_PRESETS: CityPreset[] = [
  { name: 'Hingna MIDC, Nagpur', lat: 21.1045, lng: 78.9835 },
  { name: 'Butibori MIDC, Nagpur', lat: 20.9318, lng: 78.9994 },
  { name: 'MIHAN SEZ, Nagpur', lat: 21.0597, lng: 79.0485 },
  { name: 'Kalmeshwar MIDC, Nagpur', lat: 21.2314, lng: 78.9182 },
  { name: 'Wadi / Transport Nagar, Nagpur', lat: 21.1526, lng: 78.9997 },
];

export function boundingBoxForRadiusKm(
  lat: number,
  lng: number,
  radiusKm: number
): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const latDelta = radiusKm / 111.0;
  const cosLat = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  const lngDelta = radiusKm / (111.0 * cosLat);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance in kilometers between two geographic coordinates. */
export function calculateDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * sinLng * sinLng;
  const km = 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  return Math.round(km * 10) / 10;
}

/** Formats integer paise to INR string, e.g. 125000 -> "₹1,250.00". */
export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Resolves applicable unit price in paise given base price, sorted bulk tiers, and quantity. */
export function resolveUnitPricePaise(
  basePricePaise: number,
  bulkTiers: BulkPricingTier[],
  quantity: number
): number {
  let effective = basePricePaise;
  for (const tier of bulkTiers) {
    if (quantity >= tier.minQty && tier.unitPricePaise < effective) {
      effective = tier.unitPricePaise;
    }
  }
  return effective;
}

export interface LinePricing {
  unitPricePaise: number;
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
}

export function calculateLinePricing(
  basePricePaise: number,
  bulkTiers: BulkPricingTier[],
  quantity: number,
  gstRatePercent: number
): LinePricing {
  const unitPricePaise = resolveUnitPricePaise(basePricePaise, bulkTiers, quantity);
  const subtotalPaise = unitPricePaise * quantity;
  const gstPaise = Math.round((subtotalPaise * gstRatePercent) / 100);
  return {
    unitPricePaise,
    subtotalPaise,
    gstPaise,
    totalPaise: subtotalPaise + gstPaise,
  };
}

/** Standard delivery fee rule shared between backend checkout and frontend cart preview. */
export function calculateDeliveryFeePaise(subtotalPaise: number, sellerCount: number): number {
  if (subtotalPaise <= 0 || sellerCount <= 0) return 0;
  // Free shipping per seller order above INR 2,000 (200,000 paise), else INR 79 per seller shipment.
  const freeThresholdPaise = 200_000 * sellerCount;
  if (subtotalPaise >= freeThresholdPaise) return 0;
  return 7_900 * sellerCount;
}

/** Ranks multiple seller offers for the same product based on price, stock, rating, speed, and proximity. */
export function rankSellerOffers(
  offers: SellerListing[],
  quantity = 1,
  buyerLocation?: GeoPoint | null
): RankedSellerOffer[] {
  if (offers.length === 0) return [];

  const withEffective = offers.map((offer) => {
    const effectiveUnitPricePaise = resolveUnitPricePaise(
      offer.unitPricePaise,
      offer.bulkTiers,
      quantity
    );
    const distanceKm =
      buyerLocation &&
      typeof offer.sellerLat === 'number' &&
      typeof offer.sellerLng === 'number'
        ? calculateDistanceKm(buyerLocation, { lat: offer.sellerLat, lng: offer.sellerLng })
        : null;
    return { offer, effectiveUnitPricePaise, distanceKm };
  });

  const minPrice = Math.min(...withEffective.map((item) => item.effectiveUnitPricePaise));

  return withEffective
    .map(({ offer, effectiveUnitPricePaise, distanceKm }) => {
      const priceScore = Math.max(0, 45 * (minPrice / Math.max(1, effectiveUnitPricePaise)));
      const ratingScore = ((offer.sellerRating ?? 4) / 5) * 20;
      const stockScore = offer.stockQty >= quantity ? 15 : 0;
      const speedScore = Math.max(0, 10 - offer.dispatchHours / 12);
      const distanceScore =
        distanceKm === null ? 5 : Math.max(0, 10 * (1 - Math.min(distanceKm, 200) / 200));
      const comparisonScore =
        Math.round((priceScore + ratingScore + stockScore + speedScore + distanceScore) * 10) / 10;

      return {
        ...offer,
        effectiveUnitPricePaise,
        distanceKm,
        comparisonScore,
      };
    })
    .sort((a, b) => b.comparisonScore - a.comparisonScore);
}

export interface PartFinderQuery {
  machineModel?: string;
  oemCode?: string;
  keyword?: string;
  categoryId?: string;
  specFilters?: Record<string, string>;
}

/** Normalizes part codes from paper/spreadsheets (strips spaces, dashes, dots, slashes). */
export function normalizePartCode(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Scores how closely a product matches a FacMart Part Finder technical query (tolerant of imperfect codes). */
export function scorePartCompatibility(
  product: Product,
  query: PartFinderQuery
): { score: number; matchedFields: string[] } {
  let score = 0;
  const matchedFields: string[] = [];

  const oemNeedle = (query.oemCode || '').trim().toLowerCase();
  if (oemNeedle) {
    const productOem = (product.oemCode || '').toLowerCase();
    const productSku = product.sku.toLowerCase();
    const normNeedle = normalizePartCode(oemNeedle);
    const normOem = normalizePartCode(productOem);
    const normSku = normalizePartCode(productSku);
    const normName = normalizePartCode(product.name);

    if (productOem === oemNeedle || productSku === oemNeedle) {
      score += 60;
      matchedFields.push('exact_code');
    } else if (
      normNeedle.length >= 3 &&
      (normOem === normNeedle || normSku === normNeedle)
    ) {
      score += 55;
      matchedFields.push('normalized_code');
    } else if (
      productOem.includes(oemNeedle) ||
      productSku.includes(oemNeedle) ||
      (normNeedle.length >= 3 &&
        (normOem.includes(normNeedle) || normSku.includes(normNeedle) || normName.includes(normNeedle)))
    ) {
      score += 35;
      matchedFields.push('fuzzy_code');
    }
  }

  const machineNeedle = (query.machineModel || '').trim().toLowerCase();
  if (machineNeedle) {
    const exactMachine = product.compatibleMachines.some(
      (m) => m.toLowerCase() === machineNeedle
    );
    const partialMachine = product.compatibleMachines.some((m) =>
      m.toLowerCase().includes(machineNeedle)
    );
    if (exactMachine) {
      score += 35;
      matchedFields.push('machine_exact');
    } else if (partialMachine) {
      score += 22;
      matchedFields.push('machine_partial');
    }
  }

  if (query.categoryId && product.categoryId === query.categoryId) {
    score += 15;
    matchedFields.push('category');
  }

  const kw = (query.keyword || '').trim().toLowerCase();
  if (kw) {
    const specValues = Object.values(product.specs).map((v) => String(v).toLowerCase());
    const haystack = `${product.name} ${product.brand} ${product.sku} ${product.oemCode ?? ''} ${
      product.description
    } ${JSON.stringify(product.specs)}`.toLowerCase();
    const normHaystack = normalizePartCode(haystack);

    // Support dimension expressions like "25x52x15" or "25*52*15"
    const rawTokens = kw.split(/[\s,;]+/).filter(Boolean);
    const tokens: string[] = [];
    for (const t of rawTokens) {
      if (/^\d+(\.\d+)?[x*×]\d+/.test(t)) {
        tokens.push(...t.split(/[x*×]/).filter(Boolean));
      } else {
        tokens.push(t);
      }
    }

    const hits = tokens.filter((t) => {
      const normT = normalizePartCode(t);
      return (
        haystack.includes(t) ||
        (normT.length >= 3 && normHaystack.includes(normT)) ||
        specValues.some((sv) => sv === t)
      );
    }).length;
    if (hits > 0) {
      score += Math.round((hits / Math.max(1, tokens.length)) * 25);
      matchedFields.push('keyword');
    }
  }

  if (query.specFilters) {
    for (const [specKey, specVal] of Object.entries(query.specFilters)) {
      const needle = specVal.trim().toLowerCase();
      if (!needle) continue;
      const actual = product.specs[specKey];
      if (actual !== undefined && String(actual).toLowerCase().includes(needle)) {
        score += 15;
        matchedFields.push(`spec:${specKey}`);
      }
    }
  }

  return { score, matchedFields };
}

function detectCsvDelimiter(line: string): string {
  let tabs = 0;
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === '\t') tabs += 1;
      else if (ch === ',') commas += 1;
      else if (ch === ';') semis += 1;
    }
  }
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

const CATEGORY_IMAGE_BY_CODE: Record<string, string> = {
  C01: '/parts/c01-plumbing-pipes.jpg',
  C02: '/parts/c02-electrical-switchgear.jpg',
  C03: '/parts/c03-fasteners.jpg',
  C04: '/parts/c04-bearings.jpg',
  C05: '/parts/c05-belts-transmission.png',
  C06: '/parts/c06-hand-tools.jpg',
  C07: '/parts/c07-power-tools.jpg',
  C08: '/parts/c08-welding.jpg',
  C09: '/parts/c09-pumps.jpg',
  C10: '/parts/c10-motors.jpg',
  C11: '/parts/c11-hydraulics.jpg',
  C12: '/parts/c12-pneumatics.jpg',
  C13: '/parts/c13-automation.jpg',
  C14: '/parts/c14-cnc-tools.jpg',
  C15: '/parts/c15-raw-metals.png',
  C16: '/parts/c16-material-handling.jpg',
  C17: '/parts/c17-hvac.png',
  C18: '/parts/c18-safety-ppe.png',
  C19: '/parts/c19-lubricants.jpg',
  C20: '/parts/c20-adhesives.jpg',
  C21: '/parts/c21-painting.jpg',
  C22: '/parts/c22-hardware.jpg',
  C23: '/parts/c23-cleaning.jpg',
  C24: '/parts/c24-packaging.png',
  C25: '/parts/c25-instrumentation.jpg',
  C26: '/parts/c26-fire-safety.jpg',
  C27: '/parts/c27-filtration.png',
};

function resolveDefaultPartImage(categoryId: string | null, categoryName: string | null): string {
  const code = (categoryId ?? '').toUpperCase();
  if (CATEGORY_IMAGE_BY_CODE[code]) return CATEGORY_IMAGE_BY_CODE[code]!;
  const cat = (categoryName ?? '').toLowerCase();
  if (cat.includes('plumbing') || cat.includes('pipe') || cat.includes('water')) return CATEGORY_IMAGE_BY_CODE.C01!;
  if (cat.includes('electrical') || cat.includes('switchgear')) return CATEGORY_IMAGE_BY_CODE.C02!;
  if (cat.includes('fastener')) return CATEGORY_IMAGE_BY_CODE.C03!;
  if (cat.includes('bearing')) return CATEGORY_IMAGE_BY_CODE.C04!;
  if (cat.includes('transmission') || cat.includes('belt')) return CATEGORY_IMAGE_BY_CODE.C05!;
  if (cat.includes('hand tool')) return CATEGORY_IMAGE_BY_CODE.C06!;
  if (cat.includes('power tool')) return CATEGORY_IMAGE_BY_CODE.C07!;
  if (cat.includes('welding')) return CATEGORY_IMAGE_BY_CODE.C08!;
  if (cat.includes('pump')) return CATEGORY_IMAGE_BY_CODE.C09!;
  if (cat.includes('motor')) return CATEGORY_IMAGE_BY_CODE.C10!;
  if (cat.includes('hydraulic')) return CATEGORY_IMAGE_BY_CODE.C11!;
  if (cat.includes('pneumatic')) return CATEGORY_IMAGE_BY_CODE.C12!;
  if (cat.includes('automation')) return CATEGORY_IMAGE_BY_CODE.C13!;
  if (cat.includes('cnc') || cat.includes('machine tool')) return CATEGORY_IMAGE_BY_CODE.C14!;
  if (cat.includes('metal') || cat.includes('raw material')) return CATEGORY_IMAGE_BY_CODE.C15!;
  if (cat.includes('conveyor') || cat.includes('handling')) return CATEGORY_IMAGE_BY_CODE.C16!;
  if (cat.includes('hvac') || cat.includes('refrigeration')) return CATEGORY_IMAGE_BY_CODE.C17!;
  if (cat.includes('safety') || cat.includes('ppe')) return CATEGORY_IMAGE_BY_CODE.C18!;
  if (cat.includes('lubricant') || cat.includes('chemical')) return CATEGORY_IMAGE_BY_CODE.C19!;
  if (cat.includes('adhesive') || cat.includes('sealant')) return CATEGORY_IMAGE_BY_CODE.C20!;
  if (cat.includes('paint')) return CATEGORY_IMAGE_BY_CODE.C21!;
  if (cat.includes('hardware') || cat.includes('building')) return CATEGORY_IMAGE_BY_CODE.C22!;
  if (cat.includes('clean')) return CATEGORY_IMAGE_BY_CODE.C23!;
  if (cat.includes('packag')) return CATEGORY_IMAGE_BY_CODE.C24!;
  if (cat.includes('measur') || cat.includes('instrument')) return CATEGORY_IMAGE_BY_CODE.C25!;
  if (cat.includes('fire')) return CATEGORY_IMAGE_BY_CODE.C26!;
  if (cat.includes('filter') || cat.includes('filtration')) return CATEGORY_IMAGE_BY_CODE.C27!;
  return '/parts/generic-part.png';
}

/**
 * Parses CSV/TSV/semicolon product & stock sheets.
 * Supports header-mapped columns (including FAC_MART_Industrial_Product_Master.csv and standard stock sheets)
 * as well as headerless 3-to-5 column messy factory stock lists.
 */
export function parseImperfectInventoryCsv(rawText: string): {
  rows: ParsedInventoryRow[];
  skippedRows: Array<{ lineNumber: number; reason: string }>;
} {
  const lines = rawText.split(/\r?\n/).slice(0, 5000);
  const rows: ParsedInventoryRow[] = [];
  const skippedRows: Array<{ lineNumber: number; reason: string }> = [];

  let headerMap: Record<string, number> | null = null;
  let headerColCount = 0;
  let headerDelimiter: string | null = null;
  let startIdx = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!.trim();
    if (!raw || raw.startsWith('#')) {
      startIdx = i + 1;
      continue;
    }
    const delimiter = detectCsvDelimiter(raw);
    const firstCells = splitCsvLine(raw, delimiter).map((c) => c.toLowerCase());
    if (
      firstCells.some((c) => /^(part|part_name|product|product_name|item|name|title)$/.test(c)) ||
      (firstCells.some((c) => /sku|code/.test(c)) &&
        firstCells.some((c) => /qty|quantity|stock|price|rate/.test(c)))
    ) {
      headerMap = {};
      headerColCount = firstCells.length;
      headerDelimiter = delimiter;
      firstCells.forEach((col, colIdx) => {
        const key = col.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        if (key) headerMap![key] = colIdx;
      });
      startIdx = i + 1;
    }
    break;
  }

  const pick = (cells: string[], keys: string[]): string => {
    if (!headerMap) return '';
    for (const k of keys) {
      const idx = headerMap[k];
      if (idx !== undefined && cells[idx] !== undefined) return cells[idx]!;
    }
    return '';
  };

  for (let idx = startIdx; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const raw = lines[idx]!.trim();
    if (!raw || raw.startsWith('#')) continue;

    const delimiter = headerDelimiter ?? detectCsvDelimiter(raw);
    const cells = splitCsvLine(raw, delimiter);

    let rawName = '';
    let code: string | null = null;
    let oemCode: string | null = null;
    let brand: string | null = null;
    let categoryId: string | null = null;
    let categoryName: string | null = null;
    let subcategory: string | null = null;
    let description: string | null = null;
    let unit: string | null = null;
    let gstRatePercent: number | null = null;
    let minOrderQty = 1;
    let hsnCode: string | null = null;
    let location: string | null = null;
    let imageUrl: string | null = null;
    let isExplicitCatalogSku = false;
    let qtyRaw = '';
    let hasQtyColumn = !headerMap;
    let priceRaw = '';
    let note = '';

    if (
      headerMap &&
      !(cells.length < headerColCount && cells.length >= 3 && /^\d+$/.test((cells[1] ?? '').replace(/\s+/g, '')))
    ) {
      rawName = pick(cells, ['name', 'part_name', 'product_name', 'part', 'item', 'title']).slice(0, 160);
      const skuVal = pick(cells, ['sku', 'product_id', 'code', 'part_code', 'part_no']).slice(0, 64);
      const oemVal = pick(cells, [
        'oem',
        'oem_code',
        'oem_no',
        'manufacturer_part_number',
      ]).slice(0, 64);
      isExplicitCatalogSku = Boolean(headerMap['sku'] !== undefined || headerMap['product_id'] !== undefined);
      code = skuVal.length >= 2 ? skuVal : oemVal.length >= 2 ? oemVal : null;
      oemCode = oemVal.length >= 2 ? oemVal : null;
      brand = pick(cells, ['brand', 'make', 'manufacturer']).slice(0, 80) || null;
      categoryId = pick(cells, ['category_id', 'cat_id']).slice(0, 32) || null;
      categoryName = pick(cells, ['category', 'category_name', 'cat']).slice(0, 80) || null;
      subcategory = pick(cells, ['subcategory', 'sub_category']).slice(0, 80) || null;
      const rawDesc = pick(cells, ['description', 'desc']).slice(0, 1000);
      const specsToCapture = pick(cells, ['specifications_to_capture', 'specs', 'specifications']).slice(0, 400);
      description =
        rawDesc ||
        [subcategory, specsToCapture ? `Specs: ${specsToCapture}` : ''].filter(Boolean).join(' — ') ||
        null;
      unit = pick(cells, ['unit', 'uom']).slice(0, 32) || null;
      const gstStr = pick(cells, ['gst', 'gst_rate', 'gst_percent', 'tax']);
      const parsedGst = gstStr ? Number(gstStr.replace(/[^0-9.]/g, '')) : NaN;
      gstRatePercent =
        Number.isFinite(parsedGst) && parsedGst >= 0 && parsedGst <= 28 ? parsedGst : null;
      const moqStr = pick(cells, ['minimum_order_quantity', 'moq', 'min_order_qty']);
      const parsedMoq = moqStr ? Math.floor(Number(moqStr.replace(/[^0-9]/g, ''))) : NaN;
      minOrderQty =
        Number.isFinite(parsedMoq) && parsedMoq >= 1 && parsedMoq <= 10_000 ? parsedMoq : 1;
      hsnCode = pick(cells, ['hsn_code', 'hsn']).slice(0, 32) || null;
      location = pick(cells, ['location', 'city', 'area', 'warehouse', 'zone', 'midc']).slice(0, 120) || null;
      const img = pick(cells, ['image_url', 'image', 'img', 'photo']).slice(0, 400);
      imageUrl =
        img && (img.startsWith('/parts/') || img.startsWith('/uploads/') || /^https?:\/\//.test(img))
          ? img
          : resolveDefaultPartImage(categoryId, categoryName);
      hasQtyColumn = ['qty', 'quantity', 'stock', 'stock_qty', 'count'].some(
        (k) => headerMap![k] !== undefined
      );
      qtyRaw = pick(cells, ['qty', 'quantity', 'stock', 'stock_qty', 'count']);
      priceRaw = pick(cells, ['price', 'price_inr', 'unit_price', 'rate', 'mrp']);
      note = (pick(cells, ['note', 'notes', 'remarks']) || specsToCapture).slice(0, 200);
    } else {
      rawName = (cells[0] ?? '').slice(0, 160);
      if (cells.length >= 3 && /^\d+$/.test((cells[1] ?? '').replace(/\s+/g, ''))) {
        qtyRaw = cells[1]!;
        priceRaw = cells[2]!;
        note = cells.slice(3).join(' ').slice(0, 200);
      } else {
        const rawCode = (cells[1] ?? '').slice(0, 64);
        code = rawCode.length >= 2 ? rawCode : null;
        qtyRaw = cells[2] ?? '';
        priceRaw = cells[3] ?? '';
        note = cells.slice(4).join(' ').slice(0, 200);
      }
    }

    if (rawName.length < 2) {
      skippedRows.push({ lineNumber, reason: 'Missing part name' });
      continue;
    }

    const defaultQty = hasQtyColumn ? '1' : '50';
    const qty = Math.floor(Number((qtyRaw || defaultQty).replace(/[^0-9.]/g, '')));
    if (!Number.isFinite(qty) || qty < 1 || qty > 1_000_000) {
      skippedRows.push({ lineNumber, reason: `Invalid quantity '${qtyRaw}'` });
      continue;
    }

    const cleanPriceStr = priceRaw.replace(/[^0-9.]/g, '');
    const priceInr = cleanPriceStr ? Number(cleanPriceStr) : 500;
    const unitPricePaise =
      Number.isFinite(priceInr) && priceInr >= 1 ? Math.round(priceInr * 100) : 50_000;

    rows.push({
      lineNumber,
      rawName,
      code,
      oemCode,
      brand,
      categoryId,
      categoryName,
      subcategory,
      description,
      unit,
      gstRatePercent,
      minOrderQty,
      hsnCode,
      location,
      imageUrl,
      isExplicitCatalogSku,
      quantity: qty,
      unitPricePaise,
      specsNote: note || description || '',
    });
  }

  return { rows, skippedRows };
}

export function sortPartFinderResults(results: PartFinderResult[]): PartFinderResult[] {
  return [...results].sort((a, b) => b.matchScore - a.matchScore);
}

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

/** Strict bounding box covering Nagpur City, Hingna MIDC, Butibori MIDC, MIHAN SEZ & Kalmeshwar MIDC. */
export const NAGPUR_MAP_BOUNDS = {
  minLat: 20.85,
  maxLat: 21.30,
  minLng: 78.80,
  maxLng: 79.28,
  centerLat: 21.08,
  centerLng: 79.02,
} as const;

export const NAGPUR_HUBS: Array<{ name: string; keywords: string[]; lat: number; lng: number }> = [
  { name: 'Hingna MIDC', keywords: ['hingna', '440016'], lat: 21.1045, lng: 78.9835 },
  { name: 'Butibori MIDC', keywords: ['butibori', '441122', 'five star'], lat: 20.9318, lng: 78.9994 },
  { name: 'MIHAN SEZ', keywords: ['mihan', '441108', 'wardha road'], lat: 21.0597, lng: 79.0485 },
  { name: 'Kalmeshwar MIDC', keywords: ['kalmeshwar', '441501'], lat: 21.2314, lng: 78.9182 },
  { name: 'Wadi / Amravati Rd', keywords: ['wadi', '440023', 'amravati'], lat: 21.1526, lng: 78.9997 },
  { name: 'Sitabuldi / Central Nagpur', keywords: ['sitabuldi', 'nagpur', '440012', '440001'], lat: 21.1458, lng: 79.0882 },
];

export function isWithinNagpurBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= NAGPUR_MAP_BOUNDS.minLat &&
    lat <= NAGPUR_MAP_BOUNDS.maxLat &&
    lng >= NAGPUR_MAP_BOUNDS.minLng &&
    lng <= NAGPUR_MAP_BOUNDS.maxLng
  );
}

export function clampToNagpurBounds(lat: number, lng: number): GeoPoint {
  return {
    lat: Math.min(NAGPUR_MAP_BOUNDS.maxLat, Math.max(NAGPUR_MAP_BOUNDS.minLat, Number.isFinite(lat) ? lat : NAGPUR_MAP_BOUNDS.centerLat)),
    lng: Math.min(NAGPUR_MAP_BOUNDS.maxLng, Math.max(NAGPUR_MAP_BOUNDS.minLng, Number.isFinite(lng) ? lng : NAGPUR_MAP_BOUNDS.centerLng)),
  };
}

export function resolveNagpurAddressCoords(address: string, pincode: string): GeoPoint {
  const haystack = `${address} ${pincode}`.toLowerCase();
  const matched = NAGPUR_HUBS.find((hub) => hub.keywords.some((kw) => haystack.includes(kw)));
  return matched ? { lat: matched.lat, lng: matched.lng } : { lat: 21.1458, lng: 79.0882 };
}

export function interpolateNagpurCoords(start: GeoPoint, end: GeoPoint, progress: number): GeoPoint {
  return pointAlongNagpurRoadPath(start, end, progress);
}

const NAGPUR_ROAD_NODES: Record<string, { lat: number; lng: number; edges: string[] }> = {
  hingna_midc: { lat: 21.1045, lng: 78.9835, edges: ['hingna_t_point', 'ic_chowk_ring', 'wadi_amravati'] },
  hingna_t_point: { lat: 21.1196, lng: 79.0138, edges: ['hingna_midc', 'ic_chowk_ring', 'sitabuldi', 'jaitala_ring'] },
  ic_chowk_ring: { lat: 21.1025, lng: 79.0195, edges: ['hingna_midc', 'hingna_t_point', 'jaitala_ring', 'wadi_amravati'] },
  jaitala_ring: { lat: 21.0972, lng: 79.0378, edges: ['ic_chowk_ring', 'hingna_t_point', 'airport_wardha'] },
  wadi_amravati: { lat: 21.1526, lng: 78.9997, edges: ['hingna_midc', 'ic_chowk_ring', 'kalmeshwar_midc', 'sitabuldi'] },
  kalmeshwar_midc: { lat: 21.2314, lng: 78.9182, edges: ['wadi_amravati', 'mankapur_ring'] },
  mankapur_ring: { lat: 21.1862, lng: 79.0764, edges: ['kalmeshwar_midc', 'sitabuldi'] },
  sitabuldi: { lat: 21.1458, lng: 79.0882, edges: ['hingna_t_point', 'wadi_amravati', 'mankapur_ring', 'ajni_wardha'] },
  ajni_wardha: { lat: 21.1245, lng: 79.0748, edges: ['sitabuldi', 'airport_wardha'] },
  airport_wardha: { lat: 21.0875, lng: 79.0628, edges: ['jaitala_ring', 'ajni_wardha', 'chinchbhavan_nh44'] },
  chinchbhavan_nh44: { lat: 21.0668, lng: 79.0558, edges: ['airport_wardha', 'mihan_sez', 'jamtha_nh44'] },
  mihan_sez: { lat: 21.0597, lng: 79.0485, edges: ['chinchbhavan_nh44', 'jamtha_nh44'] },
  jamtha_nh44: { lat: 21.0062, lng: 79.0342, edges: ['chinchbhavan_nh44', 'mihan_sez', 'butibori_nh44'] },
  butibori_nh44: { lat: 20.9428, lng: 79.0124, edges: ['jamtha_nh44', 'butibori_midc'] },
  butibori_midc: { lat: 20.9318, lng: 78.9994, edges: ['butibori_nh44'] },
};

function nearestNagpurRoadNode(pt: GeoPoint): string {
  let bestId = 'sitabuldi';
  let bestDist = Infinity;
  for (const [id, node] of Object.entries(NAGPUR_ROAD_NODES)) {
    const d = calculateDistanceKm(pt, node);
    if (d < bestDist) {
      bestDist = d;
      bestId = id;
    }
  }
  return bestId;
}

/** Shortest drivable Nagpur corridor polyline using Dijkstra across Nagpur MIDC & Ring/Wardha/Hingna roads. */
export function findNagpurRoadPath(startRaw: GeoPoint, endRaw: GeoPoint): GeoPoint[] {
  const start = clampToNagpurBounds(startRaw.lat, startRaw.lng);
  const end = clampToNagpurBounds(endRaw.lat, endRaw.lng);
  if (calculateDistanceKm(start, end) < 0.15) return [start, end];

  const startNode = nearestNagpurRoadNode(start);
  const endNode = nearestNagpurRoadNode(end);

  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const unvisited = new Set(Object.keys(NAGPUR_ROAD_NODES));
  for (const id of unvisited) {
    dist.set(id, id === startNode ? 0 : Infinity);
    prev.set(id, null);
  }

  while (unvisited.size > 0) {
    let current: string | null = null;
    let minVal = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < minVal) {
        minVal = d;
        current = id;
      }
    }
    if (!current || current === endNode || minVal === Infinity) break;
    unvisited.delete(current);

    const node = NAGPUR_ROAD_NODES[current]!;
    for (const neighbor of node.edges) {
      if (!unvisited.has(neighbor)) continue;
      const alt = minVal + calculateDistanceKm(node, NAGPUR_ROAD_NODES[neighbor]!);
      if (alt < (dist.get(neighbor) ?? Infinity)) {
        dist.set(neighbor, alt);
        prev.set(neighbor, current);
      }
    }
  }

  const nodePath: GeoPoint[] = [];
  let cursor: string | null = endNode;
  while (cursor) {
    const n = NAGPUR_ROAD_NODES[cursor]!;
    nodePath.unshift({ lat: n.lat, lng: n.lng });
    cursor = prev.get(cursor) ?? null;
  }

  const rawPoints = [start, ...nodePath, end];
  const deduped: GeoPoint[] = [];
  for (const pt of rawPoints) {
    const last = deduped[deduped.length - 1];
    if (!last || calculateDistanceKm(last, pt) >= 0.08) {
      deduped.push(pt);
    }
  }
  return deduped.length >= 2 ? deduped : [start, end];
}

export function calculatePathDistanceKm(points: GeoPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += calculateDistanceKm(points[i - 1]!, points[i]!);
  }
  return Math.round(total * 10) / 10;
}

export function pointAlongNagpurRoadPath(
  startRaw: GeoPoint,
  endRaw: GeoPoint,
  progress: number
): GeoPoint {
  const path = findNagpurRoadPath(startRaw, endRaw);
  const t = Math.min(1, Math.max(0, progress));
  if (t <= 0) return path[0]!;
  if (t >= 1) return path[path.length - 1]!;

  const segLengths: number[] = [];
  let totalLen = 0;
  for (let i = 1; i < path.length; i += 1) {
    const d = calculateDistanceKm(path[i - 1]!, path[i]!);
    segLengths.push(d);
    totalLen += d;
  }
  if (totalLen <= 0.01) return path[path.length - 1]!;

  let targetDist = totalLen * t;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i]!;
    if (targetDist <= segLen || i === segLengths.length - 1) {
      const ratio = segLen > 0 ? Math.min(1, targetDist / segLen) : 0;
      const a = path[i]!;
      const b = path[i + 1]!;
      return clampToNagpurBounds(
        Number((a.lat + (b.lat - a.lat) * ratio).toFixed(5)),
        Number((a.lng + (b.lng - a.lng) * ratio).toFixed(5))
      );
    }
    targetDist -= segLen;
  }
  return path[path.length - 1]!;
}

/** Calculates shortest Nagpur road distance remaining and arrival time from driver position to destination. */
export function estimateNagpurDeliveryEta(
  current: GeoPoint,
  dest: GeoPoint,
  status: OrderStatus,
  nowMs = Date.now()
): { distanceKm: number; etaMinutes: number; estimatedArrivalAt: string } {
  if (status === 'delivered' || status === 'cancelled') {
    return {
      distanceKm: 0,
      etaMinutes: 0,
      estimatedArrivalAt: new Date(nowMs).toISOString(),
    };
  }
  const roadPath = findNagpurRoadPath(current, dest);
  const distanceKm = Math.max(0.2, calculatePathDistanceKm(roadPath));
  const prepBuffer =
    status === 'pending_payment' ? 20 : status === 'confirmed' ? 12 : status === 'packed' ? 6 : 0;
  // ~28 km/h Nagpur industrial road speed (~2.15 min/km)
  const travelMinutes = Math.max(2, Math.round(distanceKm * 2.15));
  const etaMinutes = travelMinutes + prepBuffer;
  return {
    distanceKm,
    etaMinutes,
    estimatedArrivalAt: new Date(nowMs + etaMinutes * 60_000).toISOString(),
  };
}

export function formatArrivalClock(isoString?: string | null, fallbackMinutes = 0): string {
  const target = isoString
    ? new Date(isoString)
    : new Date(Date.now() + Math.max(0, fallbackMinutes) * 60_000);
  if (Number.isNaN(target.getTime())) return `${fallbackMinutes} min`;
  return target.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
