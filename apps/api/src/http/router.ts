import type http from 'node:http';
import zlib from 'node:zlib';
import type { UserRole } from '@facmart/shared';

export class HttpError extends Error {
  status: number;
  code: string;
  details?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: Record<string, string>) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface AuthUserContext {
  userId: string;
  role: UserRole;
  sellerId: string | null;
  factoryId: string | null;
  sellerTeamRole?: 'owner' | 'member' | null;
}

export interface RequestContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  method: string;
  pathname: string;
  query: URLSearchParams;
  params: Record<string, string>;
  clientIp: string;
  auth: AuthUserContext | null;
  readJson: <T = unknown>() => Promise<T>;
}

export type RouteHandler = (ctx: RequestContext) => Promise<unknown> | unknown;

interface RegisteredRoute {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export class HttpRouter {
  private routes: RegisteredRoute[] = [];

  add(method: string, pattern: string, handler: RouteHandler): void {
    const segments = pattern.split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), segments, handler });
  }

  get(pattern: string, handler: RouteHandler): void {
    this.add('GET', pattern, handler);
  }
  post(pattern: string, handler: RouteHandler): void {
    this.add('POST', pattern, handler);
  }
  patch(pattern: string, handler: RouteHandler): void {
    this.add('PATCH', pattern, handler);
  }
  delete(pattern: string, handler: RouteHandler): void {
    this.add('DELETE', pattern, handler);
  }

  match(
    method: string,
    pathname: string
  ): { handler: RouteHandler; params: Record<string, string> } | null {
    const pathSegs = pathname.split('/').filter(Boolean);
    const upper = method.toUpperCase();

    for (const route of this.routes) {
      if (route.method !== upper) continue;
      if (route.segments.length !== pathSegs.length) continue;

      const params: Record<string, string> = {};
      let matched = true;
      for (let i = 0; i < route.segments.length; i += 1) {
        const expected = route.segments[i]!;
        const actual = pathSegs[i]!;
        if (expected.startsWith(':')) {
          params[expected.slice(1)] = decodeURIComponent(actual);
        } else if (expected !== actual) {
          matched = false;
          break;
        }
      }
      if (matched) return { handler: route.handler, params };
    }
    return null;
  }
}

export async function parseJsonBody<T = unknown>(
  req: http.IncomingMessage,
  maxBytes = 256 * 1024
): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds maximum allowed size');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {} as T;
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Malformed JSON request body');
  }
}

export function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  req?: http.IncomingMessage
): void {
  const body = JSON.stringify(payload);
  const rawBuf = Buffer.from(body, 'utf8');
  const acceptEncoding = String(req?.headers['accept-encoding'] ?? '');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Origin, Accept-Encoding');

  if (rawBuf.length >= 1024 && /\bgzip\b/i.test(acceptEncoding)) {
    const gz = zlib.gzipSync(rawBuf, { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', gz.length);
    res.end(gz);
    return;
  }

  res.setHeader('Content-Length', rawBuf.length);
  res.end(rawBuf);
}

export function applySecurityHeaders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  corsOrigins: string[]
): void {
  const origin = req.headers.origin;
  if (origin && corsOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:;");
}
