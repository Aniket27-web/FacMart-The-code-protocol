import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseImperfectInventoryCsv } from '@facmart/shared';
import type { FacMartDatabase } from './database.ts';

function loadMasterCsvText(): string {
  const moduleDir = import.meta?.dirname ?? process.cwd();
  const candidates = [
    path.resolve(moduleDir, '../../data/FAC_MART_Industrial_Product_Master.csv'),
    path.resolve(process.cwd(), 'apps/api/data/FAC_MART_Industrial_Product_Master.csv'),
  ];
  const csvPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!csvPath) {
    throw new Error('Master product CSV not found (expected FAC_MART_Industrial_Product_Master.csv)');
  }
  return fs.readFileSync(csvPath, 'utf8');
}

/** Populate an empty production catalog from the checked-in master CSV, without demo accounts. */
export async function seedMasterCatalogIfEmpty(database: FacMartDatabase): Promise<number> {
  const productCount = await database.get<{ count: number | string }>(
    `SELECT COUNT(*) AS count FROM products`
  );
  if (Number(productCount?.count ?? 0) > 0) return 0;

  const { rows } = parseImperfectInventoryCsv(loadMasterCsvText());
  if (rows.length === 0) throw new Error('Master product CSV contains no valid product rows');

  const now = new Date().toISOString();
  let inserted = 0;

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
      const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general-industrial-supplies';
      const id = codeKey ? `cat-${codeKey.replace(/[^a-z0-9]+/g, '-')}` : `cat-${slugBase.slice(0, 40)}`;
      const existing = categoryByKey.get(id.toLowerCase()) ?? categoryByKey.get(slugBase) ?? categoryByKey.get(name.toLowerCase());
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

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]!;
      const sku = (row.code || `FM-${index + 1}`).trim().toUpperCase().slice(0, 60);
      const existing = await tx.get<{ id: string }>(`SELECT id FROM products WHERE sku = ?`, [sku]);
      if (existing) continue;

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
          crypto.randomUUID(),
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
      inserted += 1;
    }
  });

  console.log(`[facmart-api] Imported ${inserted} master catalog products from CSV`);
  return inserted;
}
