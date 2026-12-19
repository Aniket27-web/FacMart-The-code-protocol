import type http from 'node:http';
import { loadConfig } from '../apps/api/src/config/env.ts';
import { createFacMartApp, type FacMartApp } from '../apps/api/src/app.ts';
import { seedDevelopmentDatabase } from '../apps/api/src/db/seedData.ts';

let appPromise: Promise<FacMartApp> | null = null;

async function getApp(): Promise<FacMartApp> {
  if (!appPromise) {
    appPromise = (async () => {
      const config = loadConfig();
      const app = await createFacMartApp(config);
      if (process.env.AUTO_SEED !== 'false') {
        await seedDevelopmentDatabase(app.database);
      }
      return app;
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  try {
    const app = await getApp();
    await app.handler(req, res);
  } catch (err) {
    console.error('[facmart-vercel] initialization error:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: {
          code: 'SERVER_INIT_ERROR',
          message: err instanceof Error ? err.message : 'Server initialization failed',
        },
      })
    );
  }
}
