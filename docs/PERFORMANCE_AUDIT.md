# FacMart Performance & Scalability Audit (Agent 2 Independent Review)

**Audit Date:** 2026-12-18

---

## Optimizations Implemented

1. **Eliminated N+1 Queries in `OrderService.hydrateOrders`**
   - **File:** `apps/api/src/modules/orders/orderService.ts`
   - **Change:** Replaced per-order `order_items` loop queries with a single batch `WHERE order_id IN (...)` query indexed by `idx_order_items_order`.

2. **SQL Pagination & Price Filter Pushdown in `CatalogService.searchProducts`**
   - **File:** `apps/api/src/modules/catalog/catalogService.ts`
   - **Change:** Pushed `minPricePaise` and `maxPricePaise` filters into SQL `HAVING` clauses and pushed `LIMIT ? OFFSET ?` into SQLite rather than loading and slicing all catalog rows in Node.js memory.

3. **Geographic Bounding-Box Pre-Filtering (`boundingBoxForRadiusKm`)**
   - **Files:** `packages/shared/src/business.ts`, `apps/api/src/modules/catalog/catalogService.ts`
   - **Change:** Applied SQL `sp.lat BETWEEN ? AND ? AND sp.lng BETWEEN ? AND ?` using `idx_seller_profiles_geo` before computing exact Haversine distances in `searchProducts` and `discoverNearbySuppliers`.

4. **SQL Category Pre-Filtering in `partFinder`**
   - **File:** `apps/api/src/modules/catalog/catalogService.ts`
   - **Change:** Applied `WHERE p.category_id = ?` in SQL when `categoryId` is specified.

5. **Added Missing Secondary Indexes**
   - **File:** `apps/api/src/db/schema.ts`
   - **Indexes Added:** `idx_order_items_order`, `idx_rfq_quotes_rfq`, `idx_emergency_responses_alert`, `idx_refresh_tokens_user`.

## Remaining Scalability Notes

- **Database Engine:** SQLite WAL handles single-node read/write workloads efficiently; when scaling horizontally across multiple API nodes, migrate `FacMartDatabase` to PostgreSQL with connection pooling.
- **Full-Text Search:** Catalog search currently uses parameterized `LIKE` queries; for 100k+ parts, add SQLite FTS5 or PostgreSQL GIN trigram indexes.
- **Image Optimization:** Validated uploads are stored as raw PNG/JPEG/WEBP (capped at 2 MB); add server-side resizing/CDN caching when serving large seller catalogs.
