import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseImperfectInventoryCsv } from '@facmart/shared';
import type { FacMartDatabase } from './database.ts';
import { hashPassword } from '../security/crypto.ts';

function loadMasterCsvText(): string {
  const moduleDir = import.meta?.dirname ?? process.cwd();
  const candidates = [
    path.resolve(moduleDir, '../../data/FAC_MART_Industrial_Product_Master.csv'),
    path.resolve(process.cwd(), 'apps/api/data/FAC_MART_Industrial_Product_Master.csv'),
    path.resolve(moduleDir, '../../../../FAC_MART_Industrial_Product_Master.csv'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const content = fs.readFileSync(candidate, 'utf8');
      if (content.trim().length > 0) return content;
    }
  }
  throw new Error('Master product CSV not found (expected FAC_MART_Industrial_Product_Master.csv)');
}

export async function seedDevelopmentDatabase(database: FacMartDatabase): Promise<void> {
  const existingUsers = await database.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM users`
  );
  if (Number(existingUsers?.cnt ?? 0) > 0) return;

  const now = new Date().toISOString();
  const csvText = loadMasterCsvText();
  const parsed = parseImperfectInventoryCsv(csvText);

  await database.transaction(async (tx) => {
    const userSql = `INSERT INTO users (id, name, email, phone, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`;

    const adminId = 'usr-admin-1';
    const customerId = 'usr-cust-1';
    const localShopUserId = 'usr-seller-local-1';
    const supplier1UserId = 'usr-seller-ind-1';
    const supplier2UserId = 'usr-seller-ind-2';
    const factoryUserId = 'usr-factory-1';
    const factory2UserId = 'usr-factory-2';

    const users: Array<[string, string, string, string, string, string]> = [
      [adminId, 'FacMart Nagpur Admin', 'admin@facmart.in', '+919800000001', hashPassword('Admin@1234'), 'admin'],
      [customerId, 'Arjun Deshpande (Maintenance Engg)', 'customer@facmart.in', '+919800000002', hashPassword('Demo@1234'), 'customer'],
      [localShopUserId, 'Ramesh Thakre', 'localshop@facmart.in', '+919822111222', hashPassword('Demo@1234'), 'seller'],
      [supplier1UserId, 'Vikram Joshi', 'supplier@facmart.in', '+919823333444', hashPassword('Demo@1234'), 'seller'],
      [supplier2UserId, 'Suresh Agrawal', 'mihan.spares@facmart.in', '+919821555666', hashPassword('Demo@1234'), 'seller'],
      [factoryUserId, 'Priya Kulkarni', 'factory@facmart.in', '+919822777888', hashPassword('Demo@1234'), 'factory'],
      [factory2UserId, 'Nitin Gadkari Works', 'kalmeshwar.factory@facmart.in', '+919823999000', hashPassword('Demo@1234'), 'factory'],
    ];
    for (const [id, name, email, phone, passwordHash, role] of users) {
      await tx.run(userSql, [id, name, email, phone, passwordHash, role, now]);
    }

    const sellerSql = `INSERT INTO seller_profiles (
        id, user_id, business_name, seller_type, gst_number, address, city, state, pincode,
        lat, lng, verification_status, rating, review_count, supports_emergency, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)`;

    const localShopId = 'sel-local-1';
    const supplier1Id = 'sel-ind-1';
    const supplier2Id = 'sel-ind-2';
    const factoryStoreId = 'sel-fac-store-1';

    const sellers: Array<[string, string, string, string, string, string, string, string, string, number, number, number, number, number]> = [
      [localShopId, localShopUserId, 'Vidarbha Motor & Hardware Works (Hingna MIDC)', 'repair_shop', '27AABCV1234A1Z5', 'Plot J-14, Hingna MIDC Industrial Estate', 'Nagpur', 'Maharashtra', '440016', 21.1045, 78.9835, 4.8, 142, 1],
      [supplier1Id, supplier1UserId, 'Orange City Industrial Spares & Valves (Butibori MIDC)', 'industrial_supplier', '27AADCO5678B1Z2', 'Plot B-42, Five Star Industrial Area, Butibori MIDC', 'Nagpur', 'Maharashtra', '441122', 20.9318, 78.9994, 4.9, 268, 1],
      [supplier2Id, supplier2UserId, 'MIHAN Hydraulics, Bearings & Filtration', 'local_shop', '27AAECM9012C1Z9', 'Unit 8, MIHAN SEZ Supply Hub, Wardha Road', 'Nagpur', 'Maharashtra', '441108', 21.0597, 79.0485, 4.7, 115, 1],
      [factoryStoreId, factory2UserId, 'Vidarbha Agro & Mill Supplies (Kalmeshwar MIDC)', 'factory_store', '27AAACV7788E1Z3', 'Plot C-19, Kalmeshwar MIDC', 'Nagpur', 'Maharashtra', '441501', 21.2314, 78.9182, 4.6, 34, 1],
    ];
    for (const s of sellers) {
      await tx.run(sellerSql, [...s, now]);
    }

    const factorySql = `INSERT INTO factory_profiles (
        id, user_id, company_name, industry_type, gst_number, address, city, lat, lng, verification_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?)`;

    await tx.run(factorySql, [
      'fac-1', factoryUserId, 'Nagpur Auto Ancillaries Pvt Ltd',
      'CNC & Precision Gears Manufacturing (Hingna MIDC)', '27AAACN4455D1Z8',
      'Plot E-24, Hingna MIDC', 'Nagpur', 21.1082, 78.9865, now,
    ]);
    await tx.run(factorySql, [
      'fac-2', factory2UserId, 'Vidarbha Agro & Dal Mill Equipments',
      'Agro Processing Machinery (Kalmeshwar MIDC)', '27AAACV7788E1Z3',
      'Plot C-19, Kalmeshwar MIDC', 'Nagpur', 21.2314, 78.9182, now,
    ]);

    const categoryMap = new Map<string, { id: string; slug: string }>();
    const seenSlugs = new Set<string>();
    const ensureCategory = async (catCode: string | null, catName: string | null): Promise<string> => {
      const name = (catName || 'General Industrial Supplies').trim();
      const key = (catCode || name).toLowerCase();
      const cached = categoryMap.get(key);
      if (cached) return cached.id;

      const baseId = catCode
        ? `cat-${catCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
        : `cat-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`;
      const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || baseId;
      const slug = seenSlugs.has(baseSlug) ? `${baseSlug}-${categoryMap.size + 1}` : baseSlug;
      seenSlugs.add(slug);

      await tx.run(
        `INSERT INTO categories (id, name, slug, parent_id, description)
         VALUES (?, ?, ?, NULL, ?)`,
        [baseId, name, slug, `${name} industrial supplies and spare parts`]
      );
      categoryMap.set(key, { id: baseId, slug });
      return baseId;
    };

    const resolveSellerForLocation = (loc: string | null): string => {
      const l = (loc || '').toLowerCase();
      if (l.includes('butibori')) return supplier1Id;
      if (l.includes('mihan')) return supplier2Id;
      if (l.includes('kalmeshwar')) return factoryStoreId;
      return localShopId;
    };

    const productSql = `INSERT INTO products (
        id, sku, oem_code, name, brand, category_id, description, unit, gst_rate_percent,
        compatible_machines_json, specs_json, image_url, location, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`;

    const listingSql = `INSERT INTO seller_listings (
        id, product_id, seller_id, unit_price_paise, bulk_tiers_json, stock_qty, min_order_qty,
        dispatch_hours, warranty_months, is_active, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 2, 12, 1, ?)`;

    const seenSkus = new Set<string>();
    for (let i = 0; i < parsed.rows.length; i += 1) {
      const row = parsed.rows[i]!;
      const rawSku = (row.code || `FM-${i + 1}`).toUpperCase();
      const sku = seenSkus.has(rawSku) ? `${rawSku}-${i + 1}` : rawSku;
      seenSkus.add(sku);

      const productId = sku.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      const categoryId = await ensureCategory(row.categoryId, row.categoryName);
      const specsObj: Record<string, string> = {};
      if (row.subcategory) specsObj.subcategory = row.subcategory;
      if (row.hsnCode) specsObj.hsnCode = row.hsnCode;
      if (row.location) specsObj.location = row.location;

      const location = row.location || 'Hingna MIDC, Nagpur';
      await tx.run(productSql, [
        productId,
        sku,
        row.oemCode ?? sku,
        row.rawName,
        row.brand || 'Industrial Standard',
        categoryId,
        row.description || row.specsNote || row.rawName,
        row.unit || 'piece',
        row.gstRatePercent ?? 18,
        JSON.stringify(specsObj),
        row.imageUrl || '/parts/generic-part.png',
        location,
        adminId,
        now,
      ]);

      const sellerId = resolveSellerForLocation(location);
      const bulkUnitPrice = Math.max(100, Math.round(row.unitPricePaise * 0.92));
      const bulkTiers = JSON.stringify([{ minQty: Math.max(10, row.minOrderQty * 5), unitPricePaise: bulkUnitPrice }]);

      await tx.run(listingSql, [
        `lst-${productId}`,
        productId,
        sellerId,
        row.unitPricePaise,
        bulkTiers,
        row.quantity,
        row.minOrderQty,
        now,
      ]);
    }

    const addressSql = `INSERT INTO buyer_addresses (
      id, user_id, label, recipient_name, phone, address_line, city, pincode, is_default, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    await tx.run(addressSql, [
      'addr-cust-1', customerId, 'Hingna MIDC Maintenance Gate', 'Arjun Deshpande',
      '+919800000002', 'Plot E-18, Hingna MIDC Industrial Estate', 'Nagpur', '440016', 1, now,
    ]);
    await tx.run(addressSql, [
      'addr-cust-2', customerId, 'Butibori Unit-2 Stores', 'Arjun Deshpande',
      '+919800000002', 'Plot B-14, Five Star Area, Butibori MIDC', 'Nagpur', '441122', 0, now,
    ]);
    await tx.run(addressSql, [
      'addr-fac-1', factoryUserId, 'Nagpur Auto Ancillaries Main Gate', 'Priya Kulkarni',
      '+919822777888', 'Plot E-24, Hingna MIDC', 'Nagpur', '440016', 1, now,
    ]);
  });
}
