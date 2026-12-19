import { loadConfig } from '../config/env.ts';
import { FacMartDatabase } from './database.ts';
import { seedDevelopmentDatabase } from './seedData.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const target = config.databaseUrl ? 'DATABASE_URL (PostgreSQL)' : config.databasePath;
  const database = new FacMartDatabase(config);
  await database.init();
  await seedDevelopmentDatabase(database);
  await database.close();
  console.log(`Seeded FacMart database at ${target}`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
