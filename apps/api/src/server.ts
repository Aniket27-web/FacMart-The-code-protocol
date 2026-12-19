import { loadConfig } from './config/env.ts';
import { createFacMartApp } from './app.ts';
import { seedDevelopmentDatabase } from './db/seedData.ts';
import { seedMasterCatalogIfEmpty } from './db/masterCatalog.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await createFacMartApp(config);

  if (config.nodeEnv === 'development') {
    await seedDevelopmentDatabase(app.database);
  } else if (config.nodeEnv === 'production') {
    await seedMasterCatalogIfEmpty(app.database);
  }

  app.server.on('error', async (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${config.port} on ${config.host} is already in use. Stop the conflicting process or set PORT=<other>.`
      );
    } else {
      console.error('FacMart API server error:', err);
    }
    await app.database.close();
    process.exit(1);
  });

  app.server.listen(config.port, config.host, () => {
    console.log(
      `FacMart API (${app.database.dialect}) listening on http://${config.host}:${config.port} (${config.nodeEnv})`
    );
  });

  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down FacMart API...`);
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      console.error('Error during shutdown:', err);
      process.exit(1);
    }
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start FacMart API:', err);
  process.exit(1);
});
