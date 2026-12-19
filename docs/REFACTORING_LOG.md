# FacMart Refactoring & Fix Log (Agent 2)

**Audit & Refactoring Date:** 2026-12-18

---

## Summary of Changes Implemented

1. **Security Hardening**
   - `apps/api/src/modules/orders/orderService.ts` & `orderRoutes.ts`: Removed HMAC signature exposure from `checkout()`; added trusted `POST /api/payments/webhook` (`X-FacMart-Signature`) and dev/test-only `POST /api/payments/demo-confirm` (blocked in `production`). Moved order status validation + update inside `database.transaction(...)` with conditional `WHERE id = ? AND status = ?`.
   - `apps/api/src/modules/auth/authService.ts`: Extracted shared `assertVerifiedSeller` helper; refactored `refresh()` to perform atomic rotation and commit user session family revocation (`TOKEN_REUSE_DETECTED`) outside error rollback when a revoked refresh token is replayed.
   - `apps/api/src/modules/catalog/catalogService.ts` & `catalogRoutes.ts`: Enforced `assertVerifiedSeller` on `createProduct` and seller image uploads.
   - `apps/api/src/modules/b2b/rfqService.ts` & `emergencyService.ts`: Enforced `assertVerifiedSeller` for seller access to RFQs/Emergency Alerts; redacted factory `lat`/`lng` (`null`) and `requesterName` on seller emergency views; added `cancelRfq` and `updateAlertStatus` lifecycle endpoints.
   - `apps/api/src/app.ts` & `config/env.ts`: Added `trustProxy` (default `false`) to prevent `X-Forwarded-For` rate-limit spoofing; blocked `*` in `CORS_ORIGINS` in production; enforced `path.sep` on upload path checks; configured server timeouts.

2. **Code Quality & Performance**
   - Split `b2bService.ts` into `rfqService.ts` and `emergencyService.ts`; removed 3x duplicated response mapping.
   - Consolidated `OrderService.fetchOrderRows` and eliminated N+1 `order_items` queries via `WHERE order_id IN (...)`.
   - Consolidated `CatalogService.queryProductSummaries`, pushed price/pagination into SQLite, and added `boundingBoxForRadiusKm` geo pre-filtering.
   - Consolidated `DEFAULT_CITY_PRESETS` in `@facmart/shared` across web and mobile.
   - Replaced `window.prompt()` in `apps/web/src/components/B2BView.tsx` with accessible inline forms and lifecycle action buttons.

3. **Deployment & Migrations**
   - Added `schema_migrations` ledger + `apps/api/src/db/migrate.ts` (`npm run migrate`), DB readiness check in `/health`, graceful shutdown in `apps/api/src/server.ts`, `Dockerfile`, `docker-compose.yml`, and `apps/web/nginx.conf`.

## Verification Results (Post-Final Edit)

- `npm run typecheck`: **Passed** (`@facmart/shared`, `@facmart/api`, `@facmart/mobile`, `@facmart/web` — 0 errors)
- `npm test`: **14/14 passed** (`@facmart/shared` 6/6 + `@facmart/api` 8/8 including concurrent oversell protection, concurrent cancellation protection, payment webhook verification, refresh-token replay revocation, `X-Forwarded-For` rate-limit test, seller verification enforcement, factory GPS redaction, and production mode guards)
- `npm run build:web`: **Passed** (`vite build` succeeded in 624ms)
- `npm run migrate`: **Passed** (`version: 1, name: 'initial_facmart_schema'`)
