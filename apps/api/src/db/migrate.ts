import { loadConfig } from '../config/env.ts';
import { FacMartDatabase } from './database.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const database = new FacMartDatabase(config);
  await database.init();
  const rows = await database.all(
    `SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC`
  );
  await database.close();
  console.log(`FacMart migrations applied (${database.dialect}):`, rows);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
