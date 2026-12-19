# FacMart Architecture & Security Notes

## Layered Design

1. **Shared Core (`@facmart/shared`)**
   - Single source of truth for validation (`validateRegisterInput`, `validateProductInput`, `validateListingInput`, `validateCheckoutInput`, `validateRfqInput`, `validateEmergencyAlertInput`), pricing (`calculateLinePricing`, `calculateDeliveryFeePaise`), Haversine distance (`calculateDistanceKm`), multi-seller comparison scoring (`rankSellerOffers`), Part Finder matching (`scorePartCompatibility`), order state transitions (`canTransitionOrder`), and `FacMartApiClient`.
   - Zero platform duplication across Backend, Web, and Mobile.

2. **Backend API (`@facmart/api`)**
   - **Database (`src/db/`)**: SQLite via `node:sqlite` (`WAL` mode, `PRAGMA foreign_keys = ON`, prepared parameterized statements, explicit `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` transactions).
   - **Security (`src/security/`)**:
     - `scrypt` password hashing with 16-byte random salt and `timingSafeEqual`.
     - HMAC-SHA256 signed short-lived access tokens + revocable refresh token hashes stored in `refresh_tokens`.
     - Sliding-window rate limiters for general API traffic and stricter buckets for `/api/auth/*`.
     - Magic-byte verification (`PNG`, `JPEG`, `WEBP`) and size caps for image uploads with random UUID filenames.
     - Security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, strict `CSP`, explicit `CORS_ORIGINS`).
     - Server-side price, GST, bulk-tier, and HMAC-signed payment verification (never trusts client totals).
     - Atomic conditional `UPDATE seller_listings SET stock_qty = stock_qty - ? WHERE id = ? AND is_active = 1 AND stock_qty >= ?` inside checkout transactions to prevent race-condition overselling.
   - **Background Jobs (`src/jobs/queue.ts`)**: Non-blocking microtask queue for batch notifications and emergency spare-part alert fan-out.

## Known Limitations & Production Readiness Checklist for Agent 2 Audit

- **Rate Limiter**: Currently in-memory per process; replace with Redis-backed rate limiting when scaling horizontally across multiple API instances.
- **Payment Gateway**: `/api/checkout` + `/api/payments/verify` implements HMAC-SHA256 signed payment intent verification; integrate a live PSP (Razorpay/Stripe) webhook handler using raw webhook signature verification before accepting real money.
- **File Storage**: Uploaded images are saved to local disk (`UPLOAD_DIR`); use S3/GCS object storage for multi-instance deployments.
- **Database**: SQLite WAL works well for single-node deployments and local/dev verification; migrate repository queries to PostgreSQL with connection pooling if scaling to multi-node high write concurrency.
- **Refresh Token Storage on Web/Mobile**: Web currently persists `AuthSession` in `localStorage` for convenience; for hardened production web deployment, move refresh tokens into `HttpOnly; Secure; SameSite=Strict` cookies and keep mobile tokens in `expo-secure-store`.
