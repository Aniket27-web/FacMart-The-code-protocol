# FacMart Security Audit Report (Agent 2 Independent Review)

**Audit Date:** 2026-12-18  
**Scope:** `@facmart/shared`, `@facmart/api`, `@facmart/web`, `@facmart/mobile`, SQLite schema, auth, RBAC, e-commerce flows, Part Finder, RFQs, Emergency Alerts, and upload handling.

---

## Findings Summary & Remediation Status

| ID | Severity | Area | Status |
| :--- | :--- | :--- | :--- |
| SEC-01 | **High** | Payment Verification Bypass via Client-Exposed Signature | **Fixed & Verified** |
| SEC-02 | **High** | Factory GPS Location & RFQ Data Exposed to Unverified Sellers | **Fixed & Verified** |
| SEC-03 | **High** | IP Rate-Limit Bypass via Spoofable `X-Forwarded-For` Header | **Fixed & Verified** |
| SEC-04 | **Medium** | Race Condition in `updateOrderStatus` Stock Restoration | **Fixed & Verified** |
| SEC-05 | **Medium** | Unverified Sellers Allowed to Create Master Catalog Products | **Fixed & Verified** |
| SEC-06 | **Medium** | Missing Refresh Token Replay Detection & Atomic Rotation | **Fixed & Verified** |
| SEC-07 | **Medium** | Production Configuration Guards (`CORS_ORIGINS` wildcard) | **Fixed & Verified** |
| SEC-08 | **Low** | Upload Path Prefix Boundary & Missing Request Timeout | **Fixed & Verified** |

---

## Detailed Findings & Verified Fixes

### SEC-01 — [High] Payment Verification Bypass via Client-Exposed Signature
- **Affected Files:** `apps/api/src/modules/orders/orderService.ts`, `apps/api/src/modules/orders/orderRoutes.ts`, `packages/shared/src/apiClient.ts`, `apps/web/src/components/CartCheckoutView.tsx`, `apps/mobile/src/screens/CartOrdersScreen.tsx`
- **Fix Implemented:** Removed `signature` from `checkout()` responses. Added trusted `POST /api/payments/webhook` authenticated via `X-FacMart-Signature` HMAC-SHA256 verification using `PAYMENT_WEBHOOK_SECRET`, and moved demo confirmation to `POST /api/payments/demo-confirm` which strictly throws `403 DISABLED_IN_PRODUCTION` when `NODE_ENV === 'production'`.
- **Verification:** `api.test.ts` asserts `signature` is absent from `checkout()`, forged webhook headers fail with `403`, valid server-signed webhook succeeds, and `/api/payments/demo-confirm` returns `403` in production mode.

### SEC-02 — [High] Factory GPS Location & RFQ Data Exposed to Unverified Sellers
- **Affected Files:** `apps/api/src/modules/b2b/rfqService.ts`, `apps/api/src/modules/b2b/emergencyService.ts`, `packages/shared/src/types.ts`
- **Fix Implemented:** Enforced `assertVerifiedSeller` on `listRfqs`, `listRfqQuotes`, `listEmergencyAlerts`, and `listEmergencyResponses`. Redacted exact factory `lat`/`lng` (`null`) and `requesterName` (`undefined`) when emergency alerts are returned to sellers, while exposing only `city` and server-computed `distanceKm` scoped by alert radius.
- **Verification:** `api.test.ts` verifies `pending` sellers receive `403 SELLER_NOT_VERIFIED` on RFQs and emergency alerts, and `verified` sellers receive `lat: null, lng: null`.

### SEC-03 — [High] IP Rate-Limit Bypass via Spoofable `X-Forwarded-For` Header
- **Affected Files:** `apps/api/src/app.ts`, `apps/api/src/config/env.ts`
- **Fix Implemented:** Added `trustProxy` (default `false`); `app.ts` ignores `X-Forwarded-For` unless `config.trustProxy === true`.
- **Verification:** `api.test.ts` verifies rotating `X-Forwarded-For` headers still trigger `429 RATE_LIMITED` when `trustProxy: false`.

### SEC-04 — [Medium] Race Condition in `updateOrderStatus` Stock Restoration
- **Affected Files:** `apps/api/src/modules/orders/orderService.ts`
- **Fix Implemented:** Moved order read inside `database.transaction(...)` and enforced atomic `UPDATE orders SET ... WHERE id = ? AND status = ?` checking `changes === 1` before calling `restoreOrderStock()`.
- **Verification:** `api.test.ts` verifies concurrent `checkout()` never oversells and concurrent `cancelled` updates restore stock at most once.

### SEC-05 — [Medium] Unverified Sellers Allowed to Create Master Catalog Products
- **Affected Files:** `apps/api/src/modules/catalog/catalogService.ts`, `apps/api/src/modules/catalog/catalogRoutes.ts`
- **Fix Implemented:** Enforced `assertVerifiedSeller` in `createProduct()` and `/api/uploads/image` for `seller` callers.
- **Verification:** `api.test.ts` confirms pending sellers receive `403 SELLER_NOT_VERIFIED` on `POST /api/products`.

### SEC-06 — [Medium] Missing Refresh Token Replay Detection & Atomic Rotation
- **Affected Files:** `apps/api/src/modules/auth/authService.ts`
- **Fix Implemented:** Wrapped rotation inside `database.transaction(...)` with `WHERE id = ? AND revoked_at IS NULL`; if a previously revoked refresh token is presented, commits family revocation (`UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`) before throwing `401 TOKEN_REUSE_DETECTED`.
- **Verification:** `api.test.ts` confirms replaying a rotated refresh token returns `401` and invalidates the newly issued refresh token as well.

### SEC-07 & SEC-08 — [Medium / Low] Production Guards, Upload Prefix & Timeouts
- **Affected Files:** `apps/api/src/config/env.ts`, `apps/api/src/app.ts`
- **Fix Implemented:** Rejected `*` in `CORS_ORIGINS` when `NODE_ENV === 'production'`, enforced `resolvedUploadRoot + path.sep` prefix check, and added `server.requestTimeout = 30_000` and `server.headersTimeout = 10_000`.

---

## Remaining Security Risks / Pre-Production Conditions

1. **In-Memory Rate Limiter**: Replace `RateLimiter` with Redis-backed rate limiting before running multiple horizontal API replicas.
2. **Client Token Persistence**: Web stores tokens in `localStorage`; before live production launch, move refresh tokens to `HttpOnly; Secure; SameSite=Strict` cookies and store mobile tokens in `expo-secure-store`.
3. **Live PSP Webhook Integration**: Connect a real payment gateway (Razorpay/Stripe) to `POST /api/payments/webhook` using the provider's raw-body HMAC signature verification.
4. **Live Web/Mobile Runtime E2E**: Browser UI and native Android/iOS runtime flows were not executed interactively in this environment.
