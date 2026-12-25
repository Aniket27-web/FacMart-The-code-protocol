import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AppConfig } from './config/env.ts';
import { FacMartDatabase } from './db/database.ts';
import {
  applySecurityHeaders,
  HttpError,
  HttpRouter,
  parseJsonBody,
  sendJson,
  type RequestContext,
} from './http/router.ts';
import { BackgroundJobQueue } from './jobs/queue.ts';
import { registerAdminRoutes } from './modules/admin/adminRoutes.ts';
import { registerAuthRoutes } from './modules/auth/authRoutes.ts';
import { AuthService } from './modules/auth/authService.ts';
import { registerB2BRoutes } from './modules/b2b/b2bRoutes.ts';
import { EmergencyService } from './modules/b2b/emergencyService.ts';
import { RfqService } from './modules/b2b/rfqService.ts';
import { registerCatalogRoutes } from './modules/catalog/catalogRoutes.ts';
import { CatalogService } from './modules/catalog/catalogService.ts';
import { registerNotificationRoutes } from './modules/notifications/notificationRoutes.ts';
import { NotificationService } from './modules/notifications/notificationService.ts';
import { registerOrderRoutes } from './modules/orders/orderRoutes.ts';
import { OrderService } from './modules/orders/orderService.ts';
import { registerSellerTeamRoutes } from './modules/sellerTeam/sellerTeamRoutes.ts';
import { SellerTeamService } from './modules/sellerTeam/sellerTeamService.ts';
import { RateLimiter } from './security/rateLimit.ts';

export interface FacMartApp {
  server: http.Server;
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>;
  database: FacMartDatabase;
  config: AppConfig;
  queue: BackgroundJobQueue;
  close: () => Promise<void>;
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function serveStaticFile(
  res: http.ServerResponse,
  rootDir: string,
  relName: string,
  cacheControl = 'public, max-age=86400'
): boolean {
  const safePath = path.resolve(rootDir, relName.replace(/^\/+/, ''));
  if (!safePath.startsWith(rootDir + path.sep) || !fs.existsSync(safePath)) {
    return false;
  }
  const stat = fs.statSync(safePath);
  if (!stat.isFile()) return false;
  const ext = path.extname(safePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  fs.createReadStream(safePath).pipe(res);
  return true;
}

export async function createFacMartApp(config: AppConfig): Promise<FacMartApp> {
  const database = new FacMartDatabase(config);
  await database.init();
  const queue = new BackgroundJobQueue();
  const router = new HttpRouter();

  const generalLimiter = new RateLimiter(config.rateLimitWindowMs, config.rateLimitMaxRequests);
  const authLimiter = new RateLimiter(config.rateLimitWindowMs, config.authRateLimitMaxRequests);

  const notifications = new NotificationService(database, queue);
  const authService = new AuthService(database, config);
  const catalogService = new CatalogService(database);
  const orderService = new OrderService(database, config, notifications);
  const rfqService = new RfqService(database, notifications);
  const emergencyService = new EmergencyService(database, notifications);
  const sellerTeamService = new SellerTeamService(database, authService);

  router.get('/health', async () => {
    await database.get('SELECT 1 AS ok');
    return {
      status: 'ok',
      service: 'facmart-api',
      environment: config.nodeEnv,
      demoMode: config.nodeEnv !== 'production',
      googleMapsApiKey: config.googleMapsApiKey,
      database: database.dialect,
      pendingJobs: queue.getPendingCount(),
      timestamp: new Date().toISOString(),
    };
  });

  registerAuthRoutes(router, authService, authLimiter);
  registerCatalogRoutes(router, catalogService, config, database);
  registerOrderRoutes(router, orderService);
  registerB2BRoutes(router, rfqService, emergencyService);
  registerNotificationRoutes(router, notifications);
  registerAdminRoutes(router, database, notifications);
  registerSellerTeamRoutes(router, sellerTeamService);

  const moduleDir = import.meta?.dirname ?? process.cwd();
  const resolvedUploadRoot = path.resolve(config.uploadDir);
  const partsCandidates = [
    path.resolve(moduleDir, '../assets/parts'),
    path.resolve(process.cwd(), 'apps/api/assets/parts'),
  ];
  const resolvedPartsRoot =
    partsCandidates.find((p) => fs.existsSync(p)) ?? partsCandidates[0]!;
  const resolvedWebDist = path.resolve(moduleDir, '../../web/dist');

  const handler = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    try {
      applySecurityHeaders(req, res, config.corsOrigins);

      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      // Only trust X-Forwarded-For when explicitly running behind a trusted reverse proxy
      const forwardedIp = config.trustProxy
        ? (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim()
        : undefined;
      const clientIp = forwardedIp || req.socket.remoteAddress || 'unknown';

      const rateCheck = generalLimiter.check(`api:${clientIp}`);
      res.setHeader('X-RateLimit-Remaining', String(rateCheck.remaining));
      if (!rateCheck.allowed) {
        sendJson(res, 429, {
          error: {
            code: 'RATE_LIMITED',
            message: `Too many requests. Retry in ${rateCheck.resetInSeconds}s`,
          },
        });
        return;
      }

      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
        const safeName = path.basename(pathname);
        if (!serveStaticFile(res, resolvedUploadRoot, safeName)) {
          sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'File not found' } });
        }
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/parts/')) {
        const safeName = path.basename(pathname);
        if (!serveStaticFile(res, resolvedPartsRoot, safeName)) {
          sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Part image not found' } });
        }
        return;
      }

      const match = router.match(req.method ?? 'GET', pathname);
      if (!match) {
        // Single-server mode: serve built web application for non-API GET routes when dist exists
        if (
          req.method === 'GET' &&
          !pathname.startsWith('/api/') &&
          fs.existsSync(path.join(resolvedWebDist, 'index.html'))
        ) {
          res.setHeader(
            'Content-Security-Policy',
            "default-src 'self'; script-src 'self' https://maps.googleapis.com https://maps.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://maps.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https:; connect-src 'self' https://maps.googleapis.com https://*.googleapis.com;"
          );
          if (pathname !== '/') {
            const cachePolicy = pathname.startsWith('/assets/')
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=86400';
            if (serveStaticFile(res, resolvedWebDist, pathname, cachePolicy)) {
              return;
            }
          }
          if (serveStaticFile(res, resolvedWebDist, 'index.html', 'no-cache')) {
            return;
          }
        }
        if (req.method === 'GET' && pathname === '/') {
          sendJson(res, 200, { service: 'facmart-api', status: 'ok', health: '/health' });
          return;
        }
        sendJson(res, 404, {
          error: { code: 'NOT_FOUND', message: `Route ${req.method} ${pathname} not found` },
        });
        return;
      }

      const auth = await authService.resolveAuthContext(req.headers.authorization);
      let cachedJson: unknown;
      let hasReadJson = false;

      const ctx: RequestContext = {
        req,
        res,
        method: req.method ?? 'GET',
        pathname,
        query: url.searchParams,
        params: match.params,
        clientIp,
        auth,
        readJson: async <T = unknown>() => {
          if (!hasReadJson) {
            const largeJsonPaths =
              pathname === '/api/uploads/image' ||
              pathname === '/api/seller/inventory/import' ||
              pathname === '/api/factory/surplus/import';
            cachedJson = await parseJsonBody<T>(req, largeJsonPaths ? 4 * 1024 * 1024 : 256 * 1024);
            hasReadJson = true;
          }
          return cachedJson as T;
        },
      };

      const result = await match.handler(ctx);
      if (
        result &&
        typeof result === 'object' &&
        'rawBody' in result &&
        Buffer.isBuffer((result as { rawBody: unknown }).rawBody)
      ) {
        const rawRes = result as {
          status?: number;
          headers?: Record<string, string>;
          rawBody: Buffer;
        };
        res.statusCode = rawRes.status ?? 200;
        if (rawRes.headers) {
          for (const [k, v] of Object.entries(rawRes.headers)) {
            res.setHeader(k, v);
          }
        }
        res.setHeader('Content-Length', rawRes.rawBody.length);
        res.end(rawRes.rawBody);
      } else if (
        result &&
        typeof result === 'object' &&
        'status' in result &&
        'body' in result &&
        typeof (result as { status: unknown }).status === 'number'
      ) {
        const shaped = result as { status: number; body: unknown };
        sendJson(res, shaped.status, shaped.body, req);
      } else {
        sendJson(res, 200, result ?? { ok: true }, req);
      }
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, {
          error: {
            code: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        });
        return;
      }
      const errorRef = crypto.randomUUID().slice(0, 8);
      console.error(`[facmart-api] unhandled error (${errorRef}):`, err);
      sendJson(
        res,
        500,
        {
          error: {
            code: 'INTERNAL_ERROR',
            message:
              config.nodeEnv === 'production'
                ? `Unexpected server error (ref: ${errorRef})`
                : err instanceof Error
                  ? `${err.name}: ${err.message}`
                  : 'An unexpected server error occurred',
          },
        },
        req
      );
    }
  };

  const server = http.createServer(handler);

  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;

  return {
    server,
    handler,
    database,
    config,
    queue,
    close: async () => {
      if (server.listening) {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
      await database.close();
    },
  };
}
