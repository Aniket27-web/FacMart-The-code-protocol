# FacMart — Multi-Vendor Hardware & Industrial Spare-Parts Marketplace

FacMart connects **Customers**, **Local Hardware Shops**, **Industrial Suppliers**, **Factories/Businesses**, and **Platform Administrators** across **Web**, **Android**, and **iOS** using a single backend and shared TypeScript business logic.

## Monorepo Architecture

```text
facmart/
├── packages/
│   └── shared/          # Shared TypeScript types, input validation, pricing/distance/matching rules, and FacMartApiClient
├── apps/
│   ├── api/             # Node.js 24 + SQLite backend API (Auth, Catalog, Part Finder, Cart/Checkout, RFQs, Emergency Alerts, Admin)
│   ├── web/             # Responsive React + TypeScript + Vite marketplace web application
│   └── mobile/          # React Native + Expo (Android & iOS) mobile application
└── scripts/
    └── link-shared.mjs  # Windows-safe workspace linking helper
```

## Prerequisites

- **Node.js** `>= 24.0.0` (uses built-in `node:sqlite`, `node:test`, `node:crypto`, and native TypeScript execution)
- **npm** `>= 10`

## Environment Setup

Copy `.env.example` to `.env` and configure secrets before deploying:

```bash
cp .env.example .env
```

Key variables:
- `NODE_ENV` (`development` | `test` | `production`)
- `PORT` (default `4000`), `HOST` (default `127.0.0.1`)
- `DATABASE_PATH` (default `./data/facmart.db`)
- `UPLOAD_DIR` (default `./data/uploads`), `MAX_UPLOAD_BYTES` (default `2097152`)
- `AUTH_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `PAYMENT_WEBHOOK_SECRET` (must be >= 32 random chars in `production`)
- `CORS_ORIGINS` (comma-separated allowed origins; add the exact deployed web URL here when using a different frontend domain. The current Vercel frontend URL is allowed by default.)

On production startup, the API imports categories and products from `apps/api/data/FAC_MART_Industrial_Product_Master.csv` when the catalog is empty. This does not create demo accounts or seller offers; sellers must publish inventory to show prices and stock.

## Running Locally

1. Install workspace dependencies:
   ```bash
   npm install --install-links
   ```
2. Apply schema migrations and seed realistic development data (idempotent; auto-runs in `development` if DB is empty):
   ```bash
   npm run migrate
   npm run seed
   ```
3. Start the entire FacMart stack (API + Website + Mobile Expo app) with **one command**:
   ```bash
   npm run dev
   ```
   (Use `npm run dev -- --no-mobile` to start only the API and Website.)

   Or run individual apps separately:
   - API (`http://127.0.0.1:4000`): `npm run dev:api`
   - Website (`http://localhost:5173`): `npm run dev:web`
   - Android / iOS Mobile App (Expo): `npm run dev:mobile`

## Testing & Verification

```bash
npm test         # Runs @facmart/shared unit tests and @facmart/api integration/security tests
npm run typecheck
npm run build:web
```

## Demo Accounts (Development Seed Only)

| Role | Email | Password |
| :--- | :--- | :--- |
| Platform Admin | `admin@facmart.in` | `Admin@1234` |
| Customer | `customer@facmart.in` | `Demo@1234` |
| Local Hardware Shop | `localshop@facmart.in` | `Demo@1234` |
| Industrial Supplier | `supplier@facmart.in` | `Demo@1234` |
| Factory / Business | `factory@facmart.in` | `Demo@1234` |
