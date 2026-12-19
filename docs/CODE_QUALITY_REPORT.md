# FacMart Code Quality & Maintainability Report (Agent 2 Independent Review)

**Audit Date:** 2026-12-18  
**Scope:** `@facmart/shared`, `@facmart/api`, `@facmart/web`, `@facmart/mobile`.

---

## Issues Found & Changes Implemented

1. **Split Massive `b2bService.ts` (905 lines) into Focused Subdomain Services**
   - Removed `apps/api/src/modules/b2b/b2bService.ts` and separated into `apps/api/src/modules/b2b/rfqService.ts` (`RfqService`) and `apps/api/src/modules/b2b/emergencyService.ts` (`EmergencyService`).
   - Extracted a single `mapEmergencyResponse(row, alertCoords)` helper, eliminating 3 duplicated mapping blocks.
   - Added missing lifecycle transitions: `cancelRfq` (`POST /api/rfqs/:id/cancel`) and `updateAlertStatus` (`PATCH /api/emergency-alerts/:id/status`).

2. **Consolidated Shared Verification Guard**
   - Added `assertVerifiedSeller(database, sellerId)` in `apps/api/src/modules/auth/authService.ts` and reused it across `CatalogService`, `catalogRoutes`, `RfqService`, and `EmergencyService`.

3. **Eliminated Repeated SQL Queries in `OrderService` and `CatalogService`**
   - Extracted `OrderService.fetchOrderRows(whereClause, args, limitSql)` in `apps/api/src/modules/orders/orderService.ts` (eliminating 5 copies of the joined `orders` query).
   - Extracted `CatalogService.queryProductSummaries(...)` in `apps/api/src/modules/catalog/catalogService.ts` (shared between `searchProducts` and `partFinder`).

4. **Consolidated Geo City Presets Across Web & Mobile**
   - Exported `DEFAULT_CITY_PRESETS` and `boundingBoxForRadiusKm` from `packages/shared/src/business.ts` and imported them in both `apps/web/src/lib/api.ts` and `apps/mobile/src/lib/api.ts`.

5. **Replaced Inaccessible `window.prompt()` in Web UI**
   - Replaced `window.prompt()` in `apps/web/src/components/B2BView.tsx` with clean inline expandable forms for seller RFQ quoting and emergency dispatch offers, and added Cancel RFQ / Mark Resolved / Cancel Alert buttons.

## Remaining Quality Observations

- `OrderService` and `CatalogService` are clean and modular (~370–520 lines); if additional fulfillment/returns features are added later, consider splitting `CartService` out of `OrderService`.
- Mobile screens (`apps/mobile/src/screens/`) were typechecked via `tsc --noEmit` but not visually exercised on an Android/iOS emulator.
