import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const moduleDir = import.meta?.dirname ?? process.cwd();

function normalizeCorsOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '*') return '*';
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

// Load mode-specific env files first (apps/api -> cwd -> workspace root) without overriding explicit env vars
const isTestRunner = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
const runtimeEnv =
  (process.env.NODE_ENV ?? (isTestRunner ? 'test' : 'development')).trim() || 'development';
const envDirs = [
  path.resolve(moduleDir, '../..'),
  process.cwd(),
  path.resolve(moduleDir, '../../../..'),
];
const envFiles =
  runtimeEnv === 'test'
    ? ['.env.test.local', '.env.test']
    : [`.env.${runtimeEnv}.local`, `.env.${runtimeEnv}`, '.env.local', '.env'];
for (const dir of envDirs) {
  for (const file of envFiles) {
    loadDotEnv(path.resolve(dir, file));
  }
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  trustProxy: boolean;
  databaseUrl: string | null;
  databaseSsl: boolean;
  databasePath: string;
  uploadDir: string;
  maxUploadBytes: number;
  authTokenSecret: string;
  refreshTokenSecret: string;
  paymentWebhookSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  corsOrigins: string[];
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  authRateLimitMaxRequests: number;
  googleMapsApiKey: string | null;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv =
    overrides.nodeEnv ??
    process.env.NODE_ENV ??
    (process.env.NODE_TEST_CONTEXT ? 'test' : 'development');
  const authTokenSecret =
    overrides.authTokenSecret ??
    process.env.AUTH_TOKEN_SECRET ??
    'dev-only-change-me-access-secret-facmart-2026';
  const refreshTokenSecret =
    overrides.refreshTokenSecret ??
    process.env.REFRESH_TOKEN_SECRET ??
    'dev-only-change-me-refresh-secret-facmart-2026';
  const paymentWebhookSecret =
    overrides.paymentWebhookSecret ??
    process.env.PAYMENT_WEBHOOK_SECRET ??
    'dev-only-change-me-payment-secret-facmart-2026';

  const corsOrigins =
    overrides.corsOrigins ??
    Array.from(
      new Set([
        ...(process.env.CORS_ORIGINS ??
          'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8081')
          .split(',')
          .map(normalizeCorsOrigin)
          .filter((origin): origin is string => origin !== null),
        ...(process.env.FRONTEND_URL ?? '')
          .split(',')
          .map(normalizeCorsOrigin)
          .filter((origin): origin is string => origin !== null),
        // The production web app is hosted separately on Vercel from the API.
        'https://fac-mart-the-code-protocol-1-iizo.vercel.app',
      ])
    );

  if (nodeEnv === 'production') {
    for (const [name, val] of [
      ['AUTH_TOKEN_SECRET', authTokenSecret],
      ['REFRESH_TOKEN_SECRET', refreshTokenSecret],
      ['PAYMENT_WEBHOOK_SECRET', paymentWebhookSecret],
    ]) {
      if (!val || val.startsWith('dev-only-') || val.length < 32) {
        throw new Error(`${name} must be configured with a strong >=32 char secret in production`);
      }
    }
    if (corsOrigins.includes('*')) {
      throw new Error('Wildcard CORS_ORIGINS (*) is not permitted in production');
    }
  }

  const isVercel = process.env.VERCEL === '1';
  const rawGoogleMapsKey = (
    process.env.GOOGLE_MAPS_API_KEY ??
    process.env.VITE_GOOGLE_MAPS_API_KEY ??
    ''
  ).trim();
  const googleMapsApiKey =
    overrides.googleMapsApiKey !== undefined
      ? overrides.googleMapsApiKey
      : rawGoogleMapsKey.length > 0
        ? rawGoogleMapsKey
        : null;

  return {
    nodeEnv,
    port: overrides.port ?? Number(process.env.PORT ?? 4000),
    host: overrides.host ?? process.env.HOST ?? '127.0.0.1',
    trustProxy: overrides.trustProxy ?? (isVercel || process.env.TRUST_PROXY === 'true'),
    databaseUrl:
      overrides.databaseUrl !== undefined
        ? overrides.databaseUrl
        : overrides.databasePath !== undefined
          ? null
          : process.env.DATABASE_URL?.trim() || null,
    databaseSsl: overrides.databaseSsl ?? process.env.DATABASE_SSL === 'true',
    databasePath:
      overrides.databasePath ??
      process.env.DATABASE_PATH ??
      (isVercel ? '/tmp/facmart.db' : path.resolve(moduleDir, '../../data/facmart.db')),
    uploadDir:
      overrides.uploadDir ??
      process.env.UPLOAD_DIR ??
      (isVercel ? '/tmp/facmart-uploads' : path.resolve(moduleDir, '../../data/uploads')),
    maxUploadBytes: overrides.maxUploadBytes ?? Number(process.env.MAX_UPLOAD_BYTES ?? 2 * 1024 * 1024),
    authTokenSecret,
    refreshTokenSecret,
    paymentWebhookSecret,
    accessTokenTtlSeconds:
      overrides.accessTokenTtlSeconds ?? Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
    refreshTokenTtlSeconds:
      overrides.refreshTokenTtlSeconds ?? Number(process.env.REFRESH_TOKEN_TTL_SECONDS ?? 604800),
    corsOrigins,
    rateLimitWindowMs:
      overrides.rateLimitWindowMs ?? Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000),
    rateLimitMaxRequests:
      overrides.rateLimitMaxRequests ?? Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 120),
    authRateLimitMaxRequests:
      overrides.authRateLimitMaxRequests ?? Number(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS ?? 20),
    googleMapsApiKey,
  };
}
