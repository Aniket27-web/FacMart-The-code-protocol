import crypto from 'node:crypto';
import {
  boundingBoxForRadiusKm,
  calculateDistanceKm,
  normalizePagination,
  parseImperfectInventoryCsv,
  rankSellerOffers,
  scorePartCompatibility,
  sortPartFinderResults,
  validateListingInput,
  validateProductInput,
  type Category,
  type InventoryImportSummary,
  type PaginatedResult,
  type PartFinderResult,
  type Product,
  type RankedSellerOffer,
  type SellerListing,
  type SellerProfile,
  type SellerType,
} from '@facmart/shared';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError } from '../../http/router.ts';
import { assertVerifiedSeller, mapSellerProfile } from '../auth/authService.ts';

interface ProductRow {
  id: string;
  sku: string;
  oem_code: string | null;
  name: string;
  brand: string;
  category_id: string;
  category_name?: string;
  description: string;
  unit: string;
  gst_rate_percent: number;
  compatible_machines_json: string;
  specs_json: string;
  image_url: string | null;
  location?: string;
  created_at: string;
}

interface ProductSummaryRow extends ProductRow {
  lowest_price_paise: number | null;
  offer_count: number | string;
}

interface ListingJoinedRow {
  id: string;
  product_id: string;
  seller_id: string;
  unit_price_paise: number;
  bulk_tiers_json: string;
  stock_qty: number;
  min_order_qty: number;
  dispatch_hours: number;
  warranty_months: number;
  is_active: number;
  updated_at: string;
  seller_name: string;
  seller_type: SellerType;
  seller_city: string;
  seller_rating: number;
  seller_verification_status: string;
  seller_lat: number;
  seller_lng: number;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    sku: row.sku,
    oemCode: row.oem_code,
    name: row.name,
    brand: row.brand,
    categoryId: row.category_id,
    categoryName: row.category_name,
    description: row.description,
    unit: row.unit,
    gstRatePercent: Number(row.gst_rate_percent),
    compatibleMachines: JSON.parse(row.compatible_machines_json) as string[],
    specs: JSON.parse(row.specs_json) as Product['specs'],
    imageUrl: row.image_url,
    location: row.location || 'Hingna MIDC, Nagpur',
    createdAt: row.created_at,
  };
}

function mapListing(row: ListingJoinedRow): SellerListing {
  return {
    id: row.id,
    productId: row.product_id,
    sellerId: row.seller_id,
    sellerName: row.seller_name,
    sellerType: row.seller_type,
    sellerCity: row.seller_city,
    sellerRating: Number(row.seller_rating),
    sellerVerified: row.seller_verification_status === 'verified',
    sellerLat: Number(row.seller_lat),
    sellerLng: Number(row.seller_lng),
    unitPricePaise: Number(row.unit_price_paise),
    bulkTiers: JSON.parse(row.bulk_tiers_json),
    stockQty: Number(row.stock_qty),
    minOrderQty: Number(row.min_order_qty),
    dispatchHours: Number(row.dispatch_hours),
    warrantyMonths: Number(row.warranty_months),
    isActive: Boolean(row.is_active),
    updatedAt: row.updated_at,
  };
}

export class CatalogService {
  private database: FacMartDatabase;

  constructor(database: FacMartDatabase) {
    this.database = database;
  }

  private async queryProductSummaries(opts: {
    whereClause?: string;
    havingClause?: string;
    args?: Array<string | number>;
    limit?: number;
    offset?: number;
  }): Promise<ProductSummaryRow[]> {
    const whereSql = opts.whereClause ?? '1=1';
    const havingSql = opts.havingClause ? `HAVING ${opts.havingClause}` : '';
    const limitSql =
      typeof opts.limit === 'number' && typeof opts.offset === 'number'
        ? 'LIMIT ? OFFSET ?'
        : '';
    const args = [...(opts.args ?? [])];
    if (limitSql) {
      args.push(opts.limit!, opts.offset!);
    }

    return this.database.all<ProductSummaryRow>(
      `SELECT p.*, c.name AS category_name,
              MIN(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified' THEN l.unit_price_paise END) AS lowest_price_paise,
              COUNT(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified' THEN l.id END) AS offer_count
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN seller_listings l ON l.product_id = p.id
       LEFT JOIN seller_profiles sp ON sp.id = l.seller_id
       WHERE ${whereSql}
       GROUP BY p.id, c.name
       ${havingSql}
       ORDER BY offer_count DESC, p.created_at DESC
       ${limitSql}`,
      args
    );
  }

  async listCategories(): Promise<Category[]> {
    return this.database.all<Category>(
      `SELECT id, name, slug, parent_id AS "parentId", description FROM categories ORDER BY name ASC`
    );
  }

  async searchProducts(params: {
    q?: string;
    categoryId?: string;
    brand?: string;
    location?: string;
    minPricePaise?: number;
    maxPricePaise?: number;
    lat?: number;
    lng?: number;
    radiusKm?: number;
    limit?: number;
    offset?: number;
  }): Promise<PaginatedResult<Product & { lowestPricePaise: number | null; offerCount: number }>> {
    const { limit, offset } = normalizePagination(params.limit, params.offset, 50);
    const conditions: string[] = ['1=1'];
    const having: string[] = [];
    const args: Array<string | number> = [];

    if (params.q && params.q.trim()) {
      const like = `%${params.q.trim()}%`;
      conditions.push(
        `(LOWER(p.name) LIKE LOWER(?) OR LOWER(p.brand) LIKE LOWER(?) OR LOWER(p.sku) LIKE LOWER(?) OR LOWER(COALESCE(p.oem_code, '')) LIKE LOWER(?) OR LOWER(p.description) LIKE LOWER(?))`
      );
      args.push(like, like, like, like, like);
    }
    if (params.categoryId) {
      conditions.push(`p.category_id = ?`);
      args.push(params.categoryId);
    }
    if (params.brand) {
      conditions.push(`LOWER(p.brand) = LOWER(?)`);
      args.push(params.brand.trim());
    }
    if (params.location && params.location.trim()) {
      conditions.push(`LOWER(p.location) LIKE LOWER(?)`);
      args.push(`%${params.location.trim()}%`);
    }

    const hasGeo =
      typeof params.lat === 'number' &&
      typeof params.lng === 'number' &&
      Number.isFinite(params.lat) &&
      Number.isFinite(params.lng);

    if (hasGeo) {
      const radius =
        params.radiusKm && Number.isFinite(params.radiusKm)
          ? Math.min(Math.max(params.radiusKm, 1), 500)
          : 50;
      const box = boundingBoxForRadiusKm(params.lat!, params.lng!, radius);
      const nearbyRows = await this.database.all<{ product_id: string; lat: number; lng: number }>(
        `SELECT DISTINCT l.product_id, sp.lat, sp.lng
         FROM seller_listings l
         JOIN seller_profiles sp ON sp.id = l.seller_id
         WHERE l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified'
           AND sp.lat BETWEEN ? AND ? AND sp.lng BETWEEN ? AND ?`,
        [box.minLat, box.maxLat, box.minLng, box.maxLng]
      );

      const eligibleIds = new Set<string>();
      for (const row of nearbyRows) {
        if (
          calculateDistanceKm({ lat: params.lat!, lng: params.lng! }, { lat: row.lat, lng: row.lng }) <=
          radius
        ) {
          eligibleIds.add(row.product_id);
        }
      }

      if (eligibleIds.size === 0) {
        return { items: [], total: 0, limit, offset };
      }
      const idList = [...eligibleIds];
      conditions.push(`p.id IN (${idList.map(() => '?').join(',')})`);
      args.push(...idList);
    }

    const havingArgs: number[] = [];
    if (typeof params.minPricePaise === 'number' && Number.isFinite(params.minPricePaise)) {
      having.push(
        `MIN(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified' THEN l.unit_price_paise END) IS NOT NULL AND MIN(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified' THEN l.unit_price_paise END) >= ?`
      );
      havingArgs.push(params.minPricePaise);
    }
    if (typeof params.maxPricePaise === 'number' && Number.isFinite(params.maxPricePaise)) {
      having.push(
        `MIN(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified' THEN l.unit_price_paise END) IS NOT NULL AND MIN(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 AND sp.verification_status = 'verified' THEN l.unit_price_paise END) <= ?`
      );
      havingArgs.push(params.maxPricePaise);
    }

    const whereClause = conditions.join(' AND ');
    const havingClause = having.join(' AND ');
    const allArgs = [...args, ...havingArgs];

    const rows = await this.queryProductSummaries({
      whereClause,
      havingClause: havingClause || undefined,
      args: allArgs,
      limit,
      offset,
    });

    let total = offset + rows.length;
    if (rows.length === limit || offset > 0) {
      const countRow = await this.database.get<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM (
           SELECT p.id
           FROM products p
           LEFT JOIN seller_listings l ON l.product_id = p.id
           LEFT JOIN seller_profiles sp ON sp.id = l.seller_id
           WHERE ${whereClause}
           GROUP BY p.id
           ${havingClause ? `HAVING ${havingClause}` : ''}
         ) AS sub`,
        allArgs
      );
      total = Number(countRow?.cnt ?? rows.length);
    }

    const lowestByProduct = new Map<string, { id: string; minOrderQty: number }>();
    if (rows.length > 0) {
      const productIds = rows.map((r) => r.id);
      const placeholders = productIds.map(() => '?').join(',');
      const listingRows = await this.database.all<{
        id: string;
        product_id: string;
        min_order_qty: number;
      }>(
        `SELECT l.id, l.product_id, l.min_order_qty
         FROM seller_listings l
         JOIN seller_profiles sp ON sp.id = l.seller_id
         WHERE l.product_id IN (${placeholders})
           AND l.is_active = 1
           AND l.stock_qty >= l.min_order_qty
           AND sp.verification_status = 'verified'
         ORDER BY l.unit_price_paise ASC, l.updated_at DESC`,
        productIds
      );
      for (const l of listingRows) {
        if (!lowestByProduct.has(l.product_id)) {
          lowestByProduct.set(l.product_id, {
            id: l.id,
            minOrderQty: Number(l.min_order_qty),
          });
        }
      }
    }

    return {
      items: rows.map((r) => {
        const best = lowestByProduct.get(r.id);
        return {
          ...mapProduct(r),
          lowestPricePaise: r.lowest_price_paise !== null ? Number(r.lowest_price_paise) : null,
          lowestListingId: best?.id ?? null,
          lowestMinOrderQty: best?.minOrderQty ?? null,
          offerCount: Number(r.offer_count ?? 0),
        };
      }),
      total,
      limit,
      offset,
    };
  }

  async getProductDetail(
    productId: string,
    opts: { qty?: number; lat?: number; lng?: number } = {}
  ): Promise<{ product: Product; offers: RankedSellerOffer[] }> {
    const productRow = await this.database.get<ProductRow>(
      `SELECT p.*, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.id = ?`,
      [productId]
    );

    if (!productRow) {
      throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    const listingRows = await this.database.all<ListingJoinedRow>(
      `SELECT l.*, sp.business_name AS seller_name, sp.seller_type, sp.city AS seller_city,
              sp.rating AS seller_rating, sp.verification_status AS seller_verification_status,
              sp.lat AS seller_lat, sp.lng AS seller_lng
       FROM seller_listings l
       JOIN seller_profiles sp ON sp.id = l.seller_id
       WHERE l.product_id = ? AND l.is_active = 1 AND sp.verification_status = 'verified'`,
      [productId]
    );

    const qty = opts.qty && opts.qty >= 1 ? Math.floor(opts.qty) : 1;
    const buyerCoords =
      typeof opts.lat === 'number' &&
      typeof opts.lng === 'number' &&
      Number.isFinite(opts.lat) &&
      Number.isFinite(opts.lng)
        ? { lat: opts.lat, lng: opts.lng }
        : null;

    const offers = rankSellerOffers(listingRows.map(mapListing), qty, buyerCoords);
    return { product: mapProduct(productRow), offers };
  }

  async partFinder(query: {
    machineModel?: string;
    oemCode?: string;
    keyword?: string;
    categoryId?: string;
  }): Promise<PartFinderResult[]> {
    const conditions: string[] = ['1=1'];
    const args: Array<string | number> = [];
    if (query.categoryId?.trim()) {
      conditions.push(`p.category_id = ?`);
      args.push(query.categoryId.trim());
    }

    const rows = await this.queryProductSummaries({
      whereClause: conditions.join(' AND '),
      args,
    });

    const hasQuery = Boolean(
      query.machineModel?.trim() ||
        query.oemCode?.trim() ||
        query.keyword?.trim() ||
        query.categoryId?.trim()
    );

    const results: PartFinderResult[] = [];
    for (const row of rows) {
      const product = mapProduct(row);
      const { score, matchedFields } = scorePartCompatibility(product, query);
      if (hasQuery && score <= 0) continue;
      results.push({
        product,
        matchScore: hasQuery ? score : 10,
        matchedFields,
        lowestPricePaise: row.lowest_price_paise !== null ? Number(row.lowest_price_paise) : null,
        offerCount: Number(row.offer_count ?? 0),
      });
    }

    return sortPartFinderResults(results).slice(0, 30);
  }

  async discoverNearbySuppliers(params: {
    lat: number;
    lng: number;
    radiusKm?: number;
    sellerType?: string;
    supportsEmergency?: boolean;
  }): Promise<Array<SellerProfile & { distanceKm: number; activeListingCount: number }>> {
    const radiusKm =
      params.radiusKm && Number.isFinite(params.radiusKm)
        ? Math.min(Math.max(params.radiusKm, 1), 500)
        : 50;
    const box = boundingBoxForRadiusKm(params.lat, params.lng, radiusKm);

    const rows = await this.database.all<
      Parameters<typeof mapSellerProfile>[0] & { active_listing_count: number | string }
    >(
      `SELECT sp.*,
              COUNT(CASE WHEN l.is_active = 1 AND l.stock_qty > 0 THEN l.id END) AS active_listing_count
       FROM seller_profiles sp
       LEFT JOIN seller_listings l ON l.seller_id = sp.id
       WHERE sp.verification_status = 'verified'
         AND sp.lat BETWEEN ? AND ?
         AND sp.lng BETWEEN ? AND ?
       GROUP BY sp.id`,
      [box.minLat, box.maxLat, box.minLng, box.maxLng]
    );

    return rows
      .map((row) => {
        const profile = mapSellerProfile(row);
        const distanceKm = calculateDistanceKm(
          { lat: params.lat, lng: params.lng },
          { lat: profile.lat, lng: profile.lng }
        );
        return {
          ...profile,
          distanceKm,
          activeListingCount: Number(row.active_listing_count ?? 0),
        };
      })
      .filter((s) => s.distanceKm <= radiusKm)
      .filter((s) => (!params.sellerType ? true : s.sellerType === params.sellerType))
      .filter((s) => (!params.supportsEmergency ? true : s.supportsEmergency))
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }

  async createProduct(
    rawInput: unknown,
    auth: { userId: string; role: string; sellerId: string | null }
  ): Promise<Product> {
    if (auth.role === 'seller') {
      await assertVerifiedSeller(this.database, auth.sellerId);
    }

    const validated = validateProductInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid product details', validated.errors);
    }
    const data = validated.data;

    const category = await this.database.get<{ id: string; name: string }>(
      `SELECT id, name FROM categories WHERE id = ?`,
      [data.categoryId]
    );
    if (!category) {
      throw new HttpError(400, 'INVALID_CATEGORY', 'Selected category does not exist');
    }

    const existingSku = await this.database.get<{ id: string }>(
      `SELECT id FROM products WHERE sku = ?`,
      [data.sku]
    );
    if (existingSku) {
      throw new HttpError(409, 'SKU_EXISTS', `Product with SKU ${data.sku} already exists`);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const resolvedImageUrl = data.imageUrl ?? '/parts/generic-part.png';
    const resolvedLocation = data.location || 'Hingna MIDC, Nagpur';
    await this.database.run(
      `INSERT INTO products (
        id, sku, oem_code, name, brand, category_id, description, unit, gst_rate_percent,
        compatible_machines_json, specs_json, image_url, location, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.sku,
        data.oemCode,
        data.name,
        data.brand,
        data.categoryId,
        data.description,
        data.unit,
        data.gstRatePercent,
        JSON.stringify(data.compatibleMachines),
        JSON.stringify(data.specs),
        resolvedImageUrl,
        resolvedLocation,
        auth.userId,
        now,
      ]
    );

    return {
      id,
      sku: data.sku,
      oemCode: data.oemCode,
      name: data.name,
      brand: data.brand,
      categoryId: data.categoryId,
      categoryName: category.name,
      description: data.description,
      unit: data.unit,
      gstRatePercent: data.gstRatePercent,
      compatibleMachines: data.compatibleMachines,
      specs: data.specs,
      imageUrl: resolvedImageUrl,
      location: resolvedLocation,
      createdAt: now,
    };
  }

  async getSellerListings(
    sellerId: string
  ): Promise<Array<SellerListing & { productName: string; sku: string }>> {
    const rows = await this.database.all<ListingJoinedRow & { product_name: string; sku: string }>(
      `SELECT l.*, p.name AS product_name, p.sku,
              sp.business_name AS seller_name, sp.seller_type, sp.city AS seller_city,
              sp.rating AS seller_rating, sp.verification_status AS seller_verification_status,
              sp.lat AS seller_lat, sp.lng AS seller_lng
       FROM seller_listings l
       JOIN products p ON p.id = l.product_id
       JOIN seller_profiles sp ON sp.id = l.seller_id
       WHERE l.seller_id = ?
       ORDER BY l.updated_at DESC`,
      [sellerId]
    );

    return rows.map((row) => ({
      ...mapListing(row),
      productName: row.product_name,
      sku: row.sku,
    }));
  }

  async upsertSellerListing(sellerId: string, rawInput: unknown): Promise<SellerListing> {
    await assertVerifiedSeller(this.database, sellerId);

    const validated = validateListingInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid listing details', validated.errors);
    }
    const data = validated.data;

    const productExists = await this.database.get<{ id: string }>(
      `SELECT id FROM products WHERE id = ?`,
      [data.productId]
    );
    if (!productExists) {
      throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    const existing = await this.database.get<{ id: string }>(
      `SELECT id FROM seller_listings WHERE product_id = ? AND seller_id = ?`,
      [data.productId, sellerId]
    );

    const now = new Date().toISOString();
    const id = existing?.id ?? crypto.randomUUID();

    if (existing) {
      await this.database.run(
        `UPDATE seller_listings
         SET unit_price_paise = ?, bulk_tiers_json = ?, stock_qty = ?, min_order_qty = ?,
             dispatch_hours = ?, warranty_months = ?, is_active = ?, updated_at = ?
         WHERE id = ? AND seller_id = ?`,
        [
          data.unitPricePaise,
          JSON.stringify(data.bulkTiers),
          data.stockQty,
          data.minOrderQty,
          data.dispatchHours,
          data.warrantyMonths,
          data.isActive ? 1 : 0,
          now,
          id,
          sellerId,
        ]
      );
    } else {
      await this.database.run(
        `INSERT INTO seller_listings (
          id, product_id, seller_id, unit_price_paise, bulk_tiers_json, stock_qty,
          min_order_qty, dispatch_hours, warranty_months, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          data.productId,
          sellerId,
          data.unitPricePaise,
          JSON.stringify(data.bulkTiers),
          data.stockQty,
          data.minOrderQty,
          data.dispatchHours,
          data.warrantyMonths,
          data.isActive ? 1 : 0,
          now,
        ]
      );
    }

    const joined = await this.database.get<ListingJoinedRow>(
      `SELECT l.*, sp.business_name AS seller_name, sp.seller_type, sp.city AS seller_city,
              sp.rating AS seller_rating, sp.verification_status AS seller_verification_status,
              sp.lat AS seller_lat, sp.lng AS seller_lng
       FROM seller_listings l
       JOIN seller_profiles sp ON sp.id = l.seller_id
       WHERE l.id = ?`,
      [id]
    );

    return mapListing(joined!);
  }

  /**
   * Imports CSV/spreadsheet product & stock rows for a verified seller or factory store.
   * Supports full product CSVs as well as imperfect 3-5 column stock sheets.
   */
  async importImperfectInventory(
    sellerId: string,
    csvText: string,
    actorUserId: string
  ): Promise<InventoryImportSummary> {
    await assertVerifiedSeller(this.database, sellerId);
    if (typeof csvText !== 'string' || !csvText.trim()) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'csvText content is required');
    }
    if (csvText.length > 2_000_000) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Import text must be under 2 MB');
    }

    const parsed = parseImperfectInventoryCsv(csvText);
    if (parsed.rows.length === 0) {
      throw new HttpError(
        400,
        'NO_VALID_ROWS',
        'No valid inventory rows found. Format: Part Name, Code (optional), Qty, Price INR'
      );
    }

    const existingProducts = (
      await this.database.all<ProductRow>(`SELECT * FROM products`)
    ).map(mapProduct);
    const categories = await this.database.all<{ id: string; name: string; slug: string }>(
      `SELECT id, name, slug FROM categories ORDER BY name ASC`
    );

    if (categories.length === 0) {
      throw new HttpError(400, 'NO_CATEGORY', 'At least one category must exist before importing');
    }
    const defaultCategory = categories[0]!;

    let matchedCatalogCount = 0;
    let createdCatalogCount = 0;
    const now = new Date().toISOString();

    await this.database.transaction(async (tx) => {
      const resolveOrCreateCategoryId = async (
        catCode: string | null,
        catName: string | null
      ): Promise<string> => {
        if (!catName && !catCode) return defaultCategory.id;
        const nameHint = (catName ?? catCode ?? '').trim();
        const needle = nameHint.toLowerCase();
        const slug = nameHint
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const codeId = catCode
          ? `cat-${catCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
          : '';

        const match = categories.find(
          (c) =>
            (codeId && c.id.toLowerCase() === codeId) ||
            c.id.toLowerCase() === needle ||
            c.slug.toLowerCase() === slug ||
            c.name.toLowerCase() === needle
        );
        if (match) return match.id;

        if (!catName) return defaultCategory.id;

        const newId = codeId || `cat-${slug.slice(0, 40) || crypto.randomUUID().slice(0, 8)}`;
        const uniqueSlug = categories.some((c) => c.slug === slug)
          ? `${slug}-${crypto.randomUUID().slice(0, 4)}`
          : slug || newId;

        await tx.run(
          `INSERT INTO categories (id, name, slug, parent_id, description)
           VALUES (?, ?, ?, NULL, ?)`,
          [newId, catName, uniqueSlug, `${catName} industrial supplies and spares`]
        );
        const created = { id: newId, name: catName, slug: uniqueSlug };
        categories.push(created);
        return created.id;
      };

      for (const row of parsed.rows) {
        let bestMatch: { product: Product; score: number } | null = null;
        for (const prod of existingProducts) {
          if (row.code && prod.sku.toLowerCase() === row.code.toLowerCase()) {
            bestMatch = { product: prod, score: 100 };
            break;
          }
          if (
            row.oemCode &&
            prod.oemCode &&
            prod.oemCode.toLowerCase() === row.oemCode.toLowerCase()
          ) {
            bestMatch = { product: prod, score: 95 };
            break;
          }
          if (!row.isExplicitCatalogSku) {
            const { score } = scorePartCompatibility(prod, {
              oemCode: row.oemCode ?? row.code ?? undefined,
              keyword: row.rawName,
            });
            if (score >= 30 && (!bestMatch || score > bestMatch.score)) {
              bestMatch = { product: prod, score };
            }
          }
        }

        let productId: string;
        if (bestMatch) {
          productId = bestMatch.product.id;
          matchedCatalogCount += 1;
          if (
            row.imageUrl &&
            (!bestMatch.product.imageUrl || bestMatch.product.imageUrl === '/parts/generic-part.png')
          ) {
            await tx.run(`UPDATE products SET image_url = ? WHERE id = ?`, [
              row.imageUrl,
              productId,
            ]);
            bestMatch.product.imageUrl = row.imageUrl;
          }
        } else {
          productId = crypto.randomUUID();
          const generatedSku = (row.code || `SURP-${crypto.randomUUID().slice(0, 8)}`)
            .toUpperCase()
            .replace(/[^A-Z0-9-]/g, '-')
            .slice(0, 60);

          const skuTaken = await tx.get<{ id: string }>(`SELECT id FROM products WHERE sku = ?`, [
            generatedSku,
          ]);
          const uniqueSku = skuTaken
            ? `${generatedSku.slice(0, 48)}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`
            : generatedSku;

          const categoryId = await resolveOrCreateCategoryId(row.categoryId, row.categoryName);
          const brand = row.brand || 'Generic / Industrial Standard';
          const oemCode = row.oemCode ?? row.code;
          const description =
            row.description || row.specsNote || `Imported from store stock sheet (${row.rawName})`;
          const unit = row.unit || 'piece';
          const gstRate = row.gstRatePercent ?? 18;
          const imageUrl = row.imageUrl || '/parts/generic-part.png';
          const location = row.location || 'Hingna MIDC, Nagpur';
          const specsObj: Record<string, string | number> = {};
          if (row.subcategory) specsObj.subcategory = row.subcategory;
          if (row.hsnCode) specsObj.hsnCode = row.hsnCode;
          specsObj.location = location;
          const specsJson = JSON.stringify(specsObj);

          await tx.run(
            `INSERT INTO products (
              id, sku, oem_code, name, brand, category_id, description, unit, gst_rate_percent,
              compatible_machines_json, specs_json, image_url, location, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`,
            [
              productId,
              uniqueSku,
              oemCode,
              row.rawName,
              brand,
              categoryId,
              description,
              unit,
              gstRate,
              specsJson,
              imageUrl,
              location,
              actorUserId,
              now,
            ]
          );

          existingProducts.push({
            id: productId,
            sku: uniqueSku,
            oemCode,
            name: row.rawName,
            brand,
            categoryId,
            description,
            unit,
            gstRatePercent: gstRate,
            compatibleMachines: [],
            specs: specsObj,
            imageUrl,
            location,
            createdAt: now,
          });
          createdCatalogCount += 1;
        }

        const existingListing = await tx.get<{ id: string }>(
          `SELECT id FROM seller_listings WHERE product_id = ? AND seller_id = ?`,
          [productId, sellerId]
        );

        if (existingListing) {
          await tx.run(
            `UPDATE seller_listings
             SET unit_price_paise = ?, stock_qty = ?, min_order_qty = ?, dispatch_hours = 2, is_active = 1, updated_at = ?
             WHERE id = ?`,
            [row.unitPricePaise, row.quantity, row.minOrderQty, now, existingListing.id]
          );
        } else {
          await tx.run(
            `INSERT INTO seller_listings (
              id, product_id, seller_id, unit_price_paise, bulk_tiers_json, stock_qty,
              min_order_qty, dispatch_hours, warranty_months, is_active, updated_at
            ) VALUES (?, ?, ?, ?, '[]', ?, ?, 2, 3, 1, ?)`,
            [
              crypto.randomUUID(),
              productId,
              sellerId,
              row.unitPricePaise,
              row.quantity,
              row.minOrderQty,
              now,
            ]
          );
        }
      }
    });

    return {
      importedCount: matchedCatalogCount + createdCatalogCount,
      matchedCatalogCount,
      createdCatalogCount,
      skippedRows: parsed.skippedRows,
    };
  }

  /** Allows verified factories in MIDC Nagpur to share unused store inventory as a factory_store. */
  async importFactorySurplus(userId: string, csvText: string): Promise<InventoryImportSummary> {
    const factory = await this.database.get<{
      id: string;
      company_name: string;
      gst_number: string | null;
      address: string;
      city: string;
      lat: number;
      lng: number;
      verification_status: string;
    }>(`SELECT * FROM factory_profiles WHERE user_id = ?`, [userId]);

    if (!factory || factory.verification_status !== 'verified') {
      throw new HttpError(403, 'FACTORY_NOT_VERIFIED', 'Verified factory profile required');
    }

    let seller = await this.database.get<{ id: string }>(
      `SELECT id FROM seller_profiles WHERE user_id = ?`,
      [userId]
    );

    if (!seller) {
      const sellerId = crypto.randomUUID();
      await this.database.run(
        `INSERT INTO seller_profiles (
          id, user_id, business_name, seller_type, gst_number, address, city, state, pincode,
          lat, lng, verification_status, rating, review_count, supports_emergency, created_at
        ) VALUES (?, ?, ?, 'factory_store', ?, ?, ?, 'Maharashtra', '440016', ?, ?, 'verified', 4.8, 1, 1, ?)`,
        [
          sellerId,
          userId,
          `${factory.company_name} (Surplus Store)`,
          factory.gst_number,
          factory.address,
          factory.city,
          factory.lat,
          factory.lng,
          new Date().toISOString(),
        ]
      );
      seller = { id: sellerId };
    }

    return this.importImperfectInventory(seller.id, csvText, userId);
  }
}
