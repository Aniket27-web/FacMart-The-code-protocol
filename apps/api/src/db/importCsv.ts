import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config/env.ts';
import { FacMartDatabase } from './database.ts';
import { CatalogService } from '../modules/catalog/catalogService.ts';

async function main(): Promise<void> {
  const [, , fileArg, sellerEmailArg] = process.argv;
  if (!fileArg) {
    console.error('Usage: npm run import:csv -- <path-to-products.csv> [seller-email]');
    process.exit(1);
  }

  const moduleDir = import.meta?.dirname ?? process.cwd();
  const cwdCandidate = path.resolve(process.cwd(), fileArg);
  const rootCandidate = path.resolve(moduleDir, '../../../..', fileArg);
  const csvPath = fs.existsSync(cwdCandidate) ? cwdCandidate : rootCandidate;
  if (!fs.existsSync(csvPath)) {
    console.error(`CSV file not found: ${cwdCandidate}`);
    process.exit(1);
  }
  const csvText = fs.readFileSync(csvPath, 'utf8');

  const config = loadConfig();
  const database = new FacMartDatabase(config);
  await database.init();

  try {
    const seller = sellerEmailArg
      ? await database.get<{ seller_id: string; user_id: string; business_name: string }>(
          `SELECT sp.id AS seller_id, u.id AS user_id, sp.business_name
           FROM users u
           JOIN seller_profiles sp ON sp.user_id = u.id
           WHERE LOWER(u.email) = LOWER(?)`,
          [sellerEmailArg.trim()]
        )
      : await database.get<{ seller_id: string; user_id: string; business_name: string }>(
          `SELECT sp.id AS seller_id, sp.user_id, sp.business_name
           FROM seller_profiles sp
           WHERE sp.verification_status = 'verified'
           ORDER BY sp.created_at ASC
           LIMIT 1`
        );

    if (!seller) {
      throw new Error(
        sellerEmailArg
          ? `No seller profile found for ${sellerEmailArg}`
          : 'No verified seller found in database. Run seed or register & verify a seller first.'
      );
    }

    const catalogService = new CatalogService(database);
    const summary = await catalogService.importImperfectInventory(
      seller.seller_id,
      csvText,
      seller.user_id
    );

    console.log(
      `Imported CSV into ${database.dialect} for "${seller.business_name}":`,
      JSON.stringify(summary)
    );
  } finally {
    await database.close();
  }
}

main().catch((err) => {
  console.error('CSV import failed:', err);
  process.exit(1);
});
