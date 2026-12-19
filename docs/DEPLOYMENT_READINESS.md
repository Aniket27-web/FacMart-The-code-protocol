# FacMart Deployment & Production Readiness Report (Agent 2 Independent Review)

**Audit Date:** 2026-12-18

---

## Improvements Implemented

1. **Versioned Database Migrations**
   - Added `schema_migrations` table in `apps/api/src/db/schema.ts` and `npm run migrate` (`apps/api/src/db/migrate.ts`). Verified migration v1 (`initial_facmart_schema`) applies cleanly.
2. **Health & DB Readiness + Graceful Shutdown**
   - `/health` now executes `SELECT 1` against SQLite and reports `"database": "ready"`.
   - `apps/api/src/server.ts` handles `SIGINT` and `SIGTERM` to drain HTTP connections and close SQLite cleanly.
   - `apps/api/src/app.ts` sets `server.requestTimeout = 30_000` and `server.headersTimeout = 10_000`.
3. **Production Secret & CORS Enforcement**
   - `apps/api/src/config/env.ts` blocks `NODE_ENV=production` startup if `AUTH_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, or `PAYMENT_WEBHOOK_SECRET` are missing, shorter than 32 chars, or use `dev-only-` prefixes, or if `CORS_ORIGINS` contains `*`.
   - `POST /api/payments/demo-confirm` is strictly blocked (`403 DISABLED_IN_PRODUCTION`) when `NODE_ENV=production`.
   - Development seed data (`seedDevelopmentDatabase`) only auto-runs when `NODE_ENV === 'development'`.
4. **Container & Reverse-Proxy Deployment Config**
   - Added [Dockerfile](file:///d:/AVHACK/Dockerfile), [docker-compose.yml](file:///d:/AVHACK/docker-compose.yml), and [nginx.conf](file:///d:/AVHACK/apps/web/nginx.conf).

---

## Deployment Checklist & Remaining Conditions

- **Status:** **Ready for staging** (and **ready for production after satisfying the remaining documented conditions below**):
  1. **Live PSP Webhook Integration**: Configure a production payment gateway (Razorpay/Stripe) to call `POST /api/payments/webhook` with `X-FacMart-Signature`.
  2. **HTTPS Termination**: Terminate TLS at Nginx/load balancer and configure `TRUST_PROXY=true` only when strictly behind that trusted proxy.
  3. **Automated SQLite Backups**: Schedule periodic `sqlite3 .backup` or volume snapshots for `DATABASE_PATH` and `UPLOAD_DIR` (or migrate to managed PostgreSQL + S3 for multi-node HA).
  4. **Mobile & Container Runtime Verification**: Docker container build (`docker compose up`) and Expo Android/iOS native builds (`eas build`) were not executed in this Windows environment (Docker/Android SDK runtime not run).
  5. **Browser UI E2E**: `apps/web` builds cleanly and passes `tsc --noEmit`, while live browser interaction testing remains to be executed on staging.
