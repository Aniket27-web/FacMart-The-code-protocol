import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseImperfectInventoryCsv } from '@facmart/shared';
import { hashPassword } from '../security/crypto.ts';
import type { FacMartDatabase } from './database.ts';
import { seedDevelopmentDatabase } from './seedData.ts';

function loadMasterCsvText(): string {
  const moduleDir = import.meta?.dirname ?? process.cwd();
  const candidates = [
    path.resolve(moduleDir, '../../data/FAC_MART_Industrial_Product_Master.csv'),
    path.resolve(process.cwd(), 'apps/api/data/FAC_MART_Industrial_Product_Master.csv'),
    path.resolve(moduleDir, '../../../../FAC_MART_Industrial_Product_Master.csv'),
  ];
  const csvPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!csvPath) {
    throw new Error('Master product CSV not found (expected FAC_MART_Industrial_Product_Master.csv)');
  }
  return fs.readFileSync(csvPath, 'utf8');
}

const NAGPUR_PRODUCTION_HUBS: Array<{
  sellerId: string;
  userId: string;
  ownerName: string;
  email: string;
  phone: string;
  businessName: string;
  sellerType: 'repair_shop' | 'industrial_supplier' | 'local_shop' | 'factory_store';
  gstNumber: string;
  address: string;
  pincode: string;
  lat: number;
  lng: number;
  matchKeyword: string;
}> = [
  {
    sellerId: 'sel-hingna-hub',
    userId: 'usr-hub-hingna',
    ownerName: 'Hingna MIDC Dispatch Desk',
    email: 'hingna-hub@facmart.internal',
    phone: '+919822111001',
    businessName: 'Vidarbha Motor & Hardware Works (Hingna MIDC)',
    sellerType: 'repair_shop',
    gstNumber: '27AABCV1234A1Z5',
    address: 'Plot J-14, Hingna MIDC Industrial Estate',
    pincode: '440016',
    lat: 21.1045,
    lng: 78.9835,
    matchKeyword: 'hingna',
  },
  {
    sellerId: 'sel-butibori-hub',
    userId: 'usr-hub-butibori',
    ownerName: 'Butibori MIDC Dispatch Desk',
    email: 'butibori-hub@facmart.internal',
    phone: '+919823333002',
    businessName: 'Orange City Industrial Spares & Valves (Butibori MIDC)',
    sellerType: 'industrial_supplier',
    gstNumber: '27AADCO5678B1Z2',
    address: 'Plot B-42, Five Star Industrial Area, Butibori MIDC',
    pincode: '441122',
    lat: 20.9318,
    lng: 78.9994,
    matchKeyword: 'butibori',
  },
  {
    sellerId: 'sel-mihan-hub',
    userId: 'usr-hub-mihan',
    ownerName: 'MIHAN Supply Desk',
    email: 'mihan-hub@facmart.internal',
    phone: '+919821555003',
    businessName: 'MIHAN Hydraulics, Bearings & Filtration',
    sellerType: 'local_shop',
    gstNumber: '27AAECM9012C1Z9',
    address: 'Unit 8, MIHAN SEZ Supply Hub, Wardha Road',
    pincode: '441108',
    lat: 21.0597,
    lng: 79.0485,
    matchKeyword: 'mihan',
  },
  {
    sellerId: 'sel-kalmeshwar-hub',
    userId: 'usr-hub-kalmeshwar',
    ownerName: 'Kalmeshwar Surplus Desk',
    email: 'kalmeshwar-hub@facmart.internal',
    phone: '+919823999004',
    businessName: 'Vidarbha Agro & Mill Supplies (Kalmeshwar MIDC)',
    sellerType: 'factory_store',
    gstNumber: '27AAACV7788E1Z3',
    address: 'Plot C-19, Kalmeshwar MIDC',
    pincode: '441501',
    lat: 21.2314,
    lng: 78.9182,
    matchKeyword: 'kalmeshwar',
  },
];

/** Populate an empty production catalog & backfill any missing Nagpur MIDC listings from CSV without active demo logins. */
export async function seedMasterCatalogIfEmpty(database: FacMartDatabase): Promise<number> {
  const productCountRow = await database.get<{ count: number | string }>(
    `SELECT COUNT(*) AS count FROM products`
  );
  const missingListingRows = await database.all<{ id: string; sku: string }>(
    `SELECT p.id, p.sku
     FROM products p
     WHERE NOT EXISTS (SELECT 1 FROM seller_listings l WHERE l.product_id = p.id)`
  );
  const hasProducts = Number(productCountRow?.count ?? 0) > 0;
  if (hasProducts && missingListingRows.length === 0) return 0;

  const missingListingIds = new Set(missingListingRows.map((r) => r.id));

  const { rows } = parseImperfectInventoryCsv(loadMasterCsvText());
  if (rows.length === 0) throw new Error('Master product CSV contains no valid product rows');

  const now = new Date().toISOString();
  let insertedProducts = 0;
  let insertedListings = 0;

  await database.transaction(async (tx) => {
    const categories = await tx.all<{ id: string; name: string; slug: string }>(
      `SELECT id, name, slug FROM categories`
    );
    const categoryByKey = new Map<string, string>();
    for (const category of categories) {
      categoryByKey.set(category.id.toLowerCase(), category.id);
      categoryByKey.set(category.slug.toLowerCase(), category.id);
      categoryByKey.set(category.name.toLowerCase(), category.id);
    }
    const usedSlugs = new Set(categories.map((category) => category.slug.toLowerCase()));

    const resolveCategoryId = async (code: string | null, rawName: string | null): Promise<string> => {
      const name = rawName?.trim() || 'General Industrial Supplies';
      const codeKey = code?.trim().toLowerCase();
      const slugBase =
        name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
        'general-industrial-supplies';
      const id = codeKey
        ? `cat-${codeKey.replace(/[^a-z0-9]+/g, '-')}`
        : `cat-${slugBase.slice(0, 40)}`;
      const existing =
        categoryByKey.get(id.toLowerCase()) ??
        categoryByKey.get(slugBase) ??
        categoryByKey.get(name.toLowerCase());
      if (existing) return existing;

      const slug = usedSlugs.has(slugBase) ? `${slugBase}-${crypto.randomUUID().slice(0, 6)}` : slugBase;
      await tx.run(
        `INSERT INTO categories (id, name, slug, parent_id, description) VALUES (?, ?, ?, NULL, ?)`,
        [id, name, slug, `${name} industrial supplies and spare parts`]
      );
      categoryByKey.set(id.toLowerCase(), id);
      categoryByKey.set(slug.toLowerCase(), id);
      categoryByKey.set(name.toLowerCase(), id);
      usedSlugs.add(slug.toLowerCase());
      return id;
    };

    const existingProducts = await tx.all<{ id: string; sku: string }>(
      `SELECT id, sku FROM products`
    );
    const productIdBySku = new Map<string, string>();
    for (const p of existingProducts) {
      productIdBySku.set(p.sku.toUpperCase(), p.id);
    }

    const needListings = !hasProducts || missingListingIds.size > 0;
    if (needListings) {
      for (const hub of NAGPUR_PRODUCTION_HUBS) {
        const existingUser = await tx.get<{ id: string }>(`SELECT id FROM users WHERE id = ?`, [
          hub.userId,
        ]);
        if (!existingUser) {
          await tx.run(
            `INSERT INTO users (id, name, email, phone, password_hash, role, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, 'seller', 0, ?)`,
            [
              hub.userId,
              hub.ownerName,
              hub.email,
              hub.phone,
              hashPassword(crypto.randomBytes(32).toString('hex')),
              now,
            ]
          );
        }
        const existingSeller = await tx.get<{ id: string }>(
          `SELECT id FROM seller_profiles WHERE id = ?`,
          [hub.sellerId]
        );
        if (!existingSeller) {
          await tx.run(
            `INSERT INTO seller_profiles (
              id, user_id, business_name, seller_type, gst_number, address, city, state, pincode,
              lat, lng, verification_status, rating, review_count, supports_emergency, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'Nagpur', 'Maharashtra', ?, ?, ?, 'verified', 4.8, 120, 1, ?)`,
            [
              hub.sellerId,
              hub.userId,
              hub.businessName,
              hub.sellerType,
              hub.gstNumber,
              hub.address,
              hub.pincode,
              hub.lat,
              hub.lng,
              now,
            ]
          );
        }
      }
    }

    const resolveHubSellerId = (location: string | null): string => {
      const loc = (location || '').toLowerCase();
      return (
        NAGPUR_PRODUCTION_HUBS.find((hub) => loc.includes(hub.matchKeyword))?.sellerId ??
        NAGPUR_PRODUCTION_HUBS[0]!.sellerId
      );
    };

    const seenSkus = new Set<string>();
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]!;
      const baseSku = (row.code || `FM-${index + 1}`).trim().toUpperCase().slice(0, 60);
      const sku = seenSkus.has(baseSku) ? `${baseSku}-${index + 1}` : baseSku;
      seenSkus.add(sku);

      let productId = productIdBySku.get(sku);
      if (!productId && !hasProducts) {
        productId = crypto.randomUUID();
        const categoryId = await resolveCategoryId(row.categoryId, row.categoryName);
        const specs: Record<string, string> = {};
        if (row.subcategory) specs.subcategory = row.subcategory;
        if (row.hsnCode) specs.hsnCode = row.hsnCode;
        if (row.location) specs.location = row.location;

        await tx.run(
          `INSERT INTO products (
            id, sku, oem_code, name, brand, category_id, description, unit, gst_rate_percent,
            compatible_machines_json, specs_json, image_url, location, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, NULL, ?)`,
          [
            productId,
            sku,
            row.oemCode ?? sku,
            row.rawName,
            row.brand || 'Industrial Standard',
            categoryId,
            row.description || row.specsNote || row.rawName,
            row.unit || 'piece',
            row.gstRatePercent ?? 18,
            JSON.stringify(specs),
            row.imageUrl || '/parts/generic-part.png',
            row.location || 'Hingna MIDC, Nagpur',
            now,
          ]
        );
        productIdBySku.set(sku, productId);
        missingListingIds.add(productId);
        insertedProducts += 1;
      }

      if (productId && missingListingIds.has(productId)) {
        const sellerId = resolveHubSellerId(row.location);
        const bulkUnitPrice = Math.max(100, Math.round(row.unitPricePaise * 0.92));
        const bulkTiers = JSON.stringify([
          { minQty: Math.max(10, row.minOrderQty * 5), unitPricePaise: bulkUnitPrice },
        ]);
        await tx.run(
          `INSERT INTO seller_listings (
            id, product_id, seller_id, unit_price_paise, bulk_tiers_json, stock_qty, min_order_qty,
            dispatch_hours, warranty_months, is_active, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 2, 12, 1, ?)
          ON CONFLICT (product_id, seller_id) DO NOTHING`,
          [
            `lst-${sku.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`,
            productId,
            sellerId,
            row.unitPricePaise,
            bulkTiers,
            row.quantity,
            row.minOrderQty,
            now,
          ]
        );
        insertedListings += 1;
      }
    }
  });

  if (insertedProducts > 0 || insertedListings > 0) {
    console.log(
      `[facmart-api] CSV catalog sync: ${insertedProducts} products, ${insertedListings} Nagpur MIDC listings`
    );
  }
  return insertedProducts;
}

/** Populate an initial database safely according to the active runtime environment. */
export async function bootstrapDatabase(
  database: FacMartDatabase,
  nodeEnv: string,
  autoSeed = process.env.AUTO_SEED
): Promise<void> {
  if (autoSeed === 'false') return;
  if (nodeEnv === 'development') {
    await seedDevelopmentDatabase(database);
    await seedMasterCatalogIfEmpty(database);
  } else if (nodeEnv === 'production') {
    await seedMasterCatalogIfEmpty(database);
  }
}
