from __future__ import annotations

import html
import os
import re
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = Path(__file__).resolve().parent.parent
OUT_PDF = ROOT / "FacMart_Project_Deep_Dive.pdf"
LOGO_PATH = ROOT / "apps" / "web" / "public" / "facmart-icon.png"

NAVY = colors.HexColor("#102A43")
SLATE = colors.HexColor("#334E68")
MUTED = colors.HexColor("#627D98")
ORANGE = colors.HexColor("#EA580C")
LIGHT_BG = colors.HexColor("#F4F7FA")
BORDER = colors.HexColor("#D9E2EC")
CODE_BG = "#EDF2F7"


def fmt(text: str) -> str:
    """Escape XML entities once and convert markdown **bold** and `code` spans cleanly."""
    escaped = html.escape(text, quote=False)
    escaped = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", escaped)
    return re.sub(
        r"`([^`]+)`",
        r'<font name="Courier" size="8.4"><b>\1</b></font>',
        escaped,
    )


class NumberedDocTemplate(SimpleDocTemplate):
    """Adds running header and page X of Y footer cleanly after page 1."""

    def handle_pageBegin(self) -> None:
        super().handle_pageBegin()


def draw_cover_and_chrome(canvas, doc, total_pages_holder: dict[str, int]) -> None:
    page_num = canvas.getPageNumber()
    width, height = A4
    canvas.saveState()
    if page_num == 1:
        # Subtle top navy band and orange bar on cover
        canvas.setFillColor(NAVY)
        canvas.rect(0, height - 10 * mm, width, 10 * mm, fill=1, stroke=0)
        canvas.setFillColor(ORANGE)
        canvas.rect(0, height - 11.5 * mm, width, 1.5 * mm, fill=1, stroke=0)
        canvas.setStrokeColor(BORDER)
        canvas.line(16 * mm, 15 * mm, width - 16 * mm, 15 * mm)
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(MUTED)
        canvas.drawString(16 * mm, 10.5 * mm, "FACMART • Internal Technical & Commercial Deep Dive")
        canvas.drawRightString(width - 16 * mm, 10.5 * mm, "Page 1")
    else:
        # Header line
        canvas.setFont("Helvetica-Bold", 7.5)
        canvas.setFillColor(ORANGE)
        canvas.drawString(16 * mm, height - 11 * mm, "FACMART PROJECT DEEP DIVE")
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(MUTED)
        canvas.drawRightString(
            width - 16 * mm, height - 11 * mm, "Technical, Product, Operating & Commercial Report"
        )
        canvas.setStrokeColor(BORDER)
        canvas.setLineWidth(0.6)
        canvas.line(16 * mm, height - 13 * mm, width - 16 * mm, height - 13 * mm)

        # Footer line
        canvas.line(16 * mm, 13.5 * mm, width - 16 * mm, 13.5 * mm)
        canvas.drawString(16 * mm, 9.5 * mm, "FACMART • Grounded in D:/AVHACK (24 December 2026)")
        total = total_pages_holder.get("total")
        label = f"Page {page_num} of {total}" if total else f"Page {page_num}"
        canvas.drawRightString(width - 16 * mm, 9.5 * mm, label)
    canvas.restoreState()


def build_styles():
    base = getSampleStyleSheet()
    return {
        "eyebrow": ParagraphStyle(
            "Eyebrow",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8.5,
            textColor=ORANGE,
            spaceAfter=3,
        ),
        "cover_title": ParagraphStyle(
            "CoverTitle",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=24,
            leading=28,
            textColor=NAVY,
            alignment=TA_LEFT,
            spaceAfter=6,
        ),
        "cover_sub": ParagraphStyle(
            "CoverSub",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=12.5,
            leading=17,
            textColor=SLATE,
            spaceAfter=8,
        ),
        "part": ParagraphStyle(
            "Part",
            parent=base["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=13,
            leading=16,
            textColor=ORANGE,
            spaceBefore=12,
            spaceAfter=3,
            keepWithNext=True,
        ),
        "h2": ParagraphStyle(
            "H2",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=11.5,
            leading=14.5,
            textColor=NAVY,
            spaceBefore=8,
            spaceAfter=3,
            keepWithNext=True,
        ),
        "body": ParagraphStyle(
            "Body",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=9.2,
            leading=13.2,
            textColor=colors.HexColor("#1B2634"),
            spaceAfter=4.5,
        ),
        "bullet": ParagraphStyle(
            "Bullet",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=9.0,
            leading=12.8,
            leftIndent=10,
            firstLineIndent=-7,
            textColor=colors.HexColor("#1B2634"),
            spaceAfter=3,
        ),
        "callout": ParagraphStyle(
            "Callout",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9.0,
            leading=13,
            textColor=NAVY,
        ),
        "tbl_hdr": ParagraphStyle(
            "TblHdr",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8.3,
            leading=10.5,
            textColor=colors.white,
        ),
        "tbl_cell": ParagraphStyle(
            "TblCell",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.2,
            leading=11.0,
            textColor=colors.HexColor("#1B2634"),
        ),
    }


def make_table(rows: list[list[str]], col_widths: list[float], st: dict, repeat_rows=1) -> Table:
    formatted = []
    for r_idx, row in enumerate(rows):
        style_key = "tbl_hdr" if r_idx == 0 else "tbl_cell"
        formatted.append([Paragraph(fmt(cell), st[style_key]) for cell in row])
    tbl = Table(formatted, colWidths=col_widths, repeatRows=repeat_rows)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), NAVY),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT_BG]),
                ("BOX", (0, 0), (-1, -1), 0.6, BORDER),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return tbl


def make_callout(text: str, width: float, st: dict) -> Table:
    tbl = Table([[Paragraph(fmt(text), st["callout"])]], colWidths=[width])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), LIGHT_BG),
                ("LINEBEFORE", (0, 0), (0, -1), 3, ORANGE),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    return tbl


def build_story(st: dict, content_width: float) -> list:
    story: list = []

    def add_section(
        title: str,
        paragraphs: list[str],
        bullets: list[str] | None = None,
        part_title: str | None = None,
    ) -> None:
        header_block: list = []
        if part_title:
            header_block.append(Paragraph(fmt(part_title), st["part"]))
        header_block.extend(
            [
                Paragraph(fmt(title), st["h2"]),
                HRFlowable(width="100%", thickness=0.9, color=ORANGE, spaceBefore=0, spaceAfter=4),
            ]
        )
        if paragraphs:
            header_block.append(Paragraph(fmt(paragraphs[0]), st["body"]))
        story.append(KeepTogether(header_block))
        for p in paragraphs[1:]:
            story.append(Paragraph(fmt(p), st["body"]))
        if bullets:
            for b in bullets:
                story.append(Paragraph(f"• {fmt(b)}", st["bullet"]))

    # ---------------- COVER ----------------
    story.append(Spacer(1, 8 * mm))
    story.append(Paragraph("FULL PROJECT ANALYSIS • NAGPUR MIDC & INDUSTRIAL SUPPLY", st["eyebrow"]))
    story.append(Paragraph("FacMart: Technical, Product, Operating & Commercial Report", st["cover_title"]))
    story.append(
        Paragraph(
            "Multi-vendor hardware and industrial spare-parts marketplace connecting factories, buyers, local dealers and repair shops.",
            st["cover_sub"],
        )
    )
    story.append(HRFlowable(width=36 * mm, thickness=3, color=ORANGE, spaceBefore=2, spaceAfter=8))
    story.append(
        Paragraph(
            fmt(
                "Prepared from repository `D:/AVHACK` | Updated 24 December 2026 | Web, Android/iOS (Expo), Node.js API & SQLite/PostgreSQL"
            ),
            st["body"],
        )
    )
    story.append(
        Paragraph(
            "This report documents the codebase implemented in this repository, how its architecture, ranking, geospatial routing and security controls work, how sellers receive and respond to alerts, and the operational and financial requirements to run and scale the business. Infrastructure and staffing budgets are planning estimates rather than vendor quotes.",
            st["body"],
        )
    )
    story.append(Spacer(1, 4 * mm))
    story.append(
        make_table(
            [
                ["Dimension", "Verified Repository State (24 Dec 2026)"],
                ["Monorepo Workspaces", "4 packages: `@facmart/shared`, `@facmart/api`, `@facmart/web` (React 19/Vite 6), `@facmart/mobile` (Expo 53/RN 0.79)"],
                ["Catalog & Supply Seed", "514 master CSV industrial parts mapped to 4 Nagpur MIDC storefronts (Hingna, Butibori, MIHAN, Kalmeshwar) in both dev & prod"],
                ["Database & Migrations", "Dual-dialect `FacMartDatabase` (SQLite `node:sqlite` + PostgreSQL `pg`), 16 core tables, schema migrations v1–v7"],
                ["Maps & Live Tracking", "Nagpur-only Google Maps (`StrictBounds` 20.85–21.30°N, 78.80–79.28°E), shortest-path routing (`DirectionsService` + Nagpur road graph), distance ETA & Recenter"],
                ["Automated Verification", "Typecheck clean across all 4 workspaces; 18/18 tests passing (`@facmart/shared` 9/9, `@facmart/api` 9/9); Vite production bundle `229.46 kB`"],
            ],
            [44 * mm, content_width - 44 * mm],
            st,
        )
    )
    story.append(Spacer(1, 5 * mm))
    story.append(
        make_callout(
            "Evidence Classification: 'Implemented' = source code, schema and tests exist in repo. 'Demo / Simulated' = local payment confirmation or simulated GPS updates without third-party PSP/SMS gateways. 'Proposed' = recommended production hardening.",
            content_width,
            st,
        )
    )
    story.append(PageBreak())

    # ---------------- PART 1 ----------------
    add_section(
        "1. How to read this report & executive summary",
        [
            "Amounts appear in Indian rupees (`INR`); internal backend pricing stores integer paise to eliminate floating-point rounding bugs. Where earlier snapshots in `docs/*` (dated 18 December 2026) differ from current source files, this report follows the executable code.",
            "FacMart addresses industrial machine downtime—where a missing bearing, belt, sensor or valve halts factory output even when stock sits kilometers away in a neighboring MIDC dealer or repair shop. The codebase ships a shared TypeScript rules package, a custom Node.js 24 HTTP API, a React web storefront/dashboard, and an Expo mobile app with catalog, Part Finder, multi-seller offer comparison, cart/checkout, saved delivery addresses, GST invoices, RFQs, emergency alerts and Nagpur delivery tracking.",
            "Strongest implemented controls include paise arithmetic, atomic conditional inventory decrements, scrypt password hashing, HMAC access tokens with refresh-token replay revocation, seller verification gates, emergency coordinate redaction and Nagpur-bounded GPS tracking. Production gaps that remain before commercial launch are live PSP integration, SMS/push delivery, durable queues, distributed rate limiting and verified merchant operations.",
        ],
        part_title="PART 1 • PRODUCT VISION, ROLES & BOUNDARIES",
    )

    add_section(
        "2. Product opportunity, user roles & marketplace incentives",
        [
            "Industrial procurement often starts from a stamped OEM code, machine model, damaged part photo or handwritten store sheet rather than a standard retail name. Software alone does not create liquidity—value depends on stock accuracy, fast alert acknowledgement and trusted delivery.",
        ],
    )
    story.append(
        make_table(
            [
                ["Role / Subtype", "Primary Jobs in Code", "Core Incentives & Trust Needs"],
                ["Buyer / Customer", "Browse/search 514+ parts, compare Nagpur offers, Add to Cart / Buy Item, manage addresses, pay & track orders", "Part compatibility, transparent GST pricing, local stock availability, live ETA & tax invoices"],
                ["Seller (`local_shop`, `industrial_supplier`, `repair_shop`, `factory_store`)", "Publish inventory & bulk tiers (after `verified` gate), quote RFQs, respond to emergency alerts, update order status & rider GPS", "Zero-friction listing/CSV import, fair offer ranking, faster payouts, repeat MIDC demand"],
                ["Factory", "Bulk RFQ sourcing, factory surplus store listings, critical breakdown alerts with geo radius", "Minimal production downtime, GST records, supplier confidentiality until offer acceptance"],
                ["Admin", "Verify sellers, view marketplace metrics/GMV, oversee orders, alerts, categories and tracking", "Fraud/counterfeit prevention, SLA enforcement, dispute & audit visibility"],
            ],
            [44 * mm, 68 * mm, content_width - 112 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    add_section(
        "3. Current scope & capability boundaries",
        [],
    )
    story.append(
        make_table(
            [
                ["Status", "Capabilities Verified in Repository"],
                ["Implemented", "514-item CSV catalog & Nagpur MIDC listings, SQL pagination, Part Finder & fuzzy CSV parser, multi-seller ranking, cart/checkout, saved buyer addresses, GST invoices, RFQs, emergency alerts, OTP login/reset, upload magic-byte checks, `order_deliveries` Nagpur tracking & shortest-path ETA, Google Maps UI + ErrorBoundary diagnostics"],
                ["Demo / Dev-Only", "Instant `/api/payments/demo-confirm` (strictly `403 DISABLED_IN_PRODUCTION` in prod), `devOtp` echo in non-prod, seller-triggered `Update Rider GPS` step simulation, pre-seeded demo accounts in `NODE_ENV=development` only"],
                ["Roadmap (External)", "Live Razorpay/Stripe/UPI PSP integration, SMS/WhatsApp/push notifications, external durable job queue (BullMQ/SQS), courier telemetry from driver phone app, automated GST filing, multi-city expansion"],
            ],
            [32 * mm, content_width - 32 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    # ---------------- PART 2 ----------------
    add_section(
        "4. Repository map & technology stack",
        [
            "Built on Node.js 24 native TypeScript ES modules (`node:sqlite`, `node:test`, `node:crypto`, `node:zlib`) with zero heavy backend frameworks (no Express, NestJS or ORM). All SQL queries are hand-written and parameterized.",
        ],
        part_title="PART 2 • REPOSITORY ARCHITECTURE, STACK & DATA MODEL",
    )
    story.append(
        make_table(
            [
                ["Workspace / Path", "Stack & Key Responsibilities"],
                ["`packages/shared`", "TypeScript domain types (`types.ts`), validators (`validation.ts`), pricing/ranking/Part Finder/CSV/Nagpur road routing (`business.ts`), cached API client (`apiClient.ts`)"],
                ["`apps/api`", "Custom HTTP router (`router.ts` with gzip >= 1 KB), middleware (`app.ts`), env loader (`env.ts`), DB wrapper (`database.ts`, `schema.ts`, `masterCatalog.ts`), domain modules (`auth`, `catalog`, `orders`, `b2b`, `notifications`, `admin`)"],
                ["`apps/web`", "React 19 + Vite 6 storefront (`CatalogView`, `CartCheckoutView`, `OrdersView`, `NagpurLiveMap`, `PartFinderView`, `B2BView`, `SellerDashboard`, `AdminDashboard`, `ErrorBoundary`) with `React.lazy` route splitting"],
                ["`apps/mobile`", "Expo 53 + React Native 0.79 (Hermes + New Architecture) with 7 tabs: `Shop`, `Parts`, `Stores`, `Alerts`, `Orders`, `Cart`, `Account` + `MobileErrorBoundary`"],
                ["`api/`, `scripts/`, `docs/`", "Vercel serverless entrypoint (`api/index.ts`), unified local runner (`scripts/dev-all.mjs`), image tools, and 18 Dec 2026 security/architecture audit reports"],
            ],
            [40 * mm, content_width - 40 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    add_section(
        "5. Architecture, request lifecycle & dual-dialect persistence",
        [
            "The system follows a modular monolith: Web and Mobile both call the shared `FacMartApiClient`, which deduplicates concurrent identical `GET` requests, caches categories (5 min) and catalog searches (15 s), and clears cache on any mutation (`POST`/`PATCH`/`DELETE`).",
            "On arrival at `apps/api/src/app.ts`, requests receive security headers and strict origin CORS, honor `X-Forwarded-For` only when `TRUST_PROXY=true`, pass per-IP rate limits (`RateLimiter`), serve static `/parts/*`, `/uploads/*` and built `/assets/*` (with CSP allowing Google Maps), resolve optional Bearer JWT context, enforce payload caps (256 KB standard, 4 MB uploads/imports), execute service logic inside database transactions, and compress JSON responses (`gzip`).",
            "`FacMartDatabase` abstracts SQLite (WAL mode, `BEGIN IMMEDIATE` serialized writes) and PostgreSQL (`pg` pool with `toPgSql()` translating `?` placeholders to `$1, $2...`). Production deployments (`NODE_ENV=production`) must declare one authoritative PostgreSQL database, rehearse migrations (`v1`–`v7`), and back up regularly.",
        ],
    )

    add_section(
        "6. Core data model overview (16 tables)",
        [
            "Global catalog identity (`products`) is separated from supplier offers (`seller_listings`), enabling multiple verified Nagpur MIDC sellers to offer different prices, bulk tiers, stock quantities, dispatch times and warranties against one canonical spare part.",
        ],
    )
    story.append(
        make_table(
            [
                ["Domain Group", "Tables & Integrity Constraints"],
                ["Identity & Access", "`users` (unique email, role check), `seller_profiles`, `factory_profiles`, `refresh_tokens` (SHA-256 hash + revocation), `otp_challenges` (5-attempt lockout, TTL)"],
                ["Catalog & Supply", "`categories`, `products` (unique SKU, GST %, `image_url`, `location`), `seller_listings` (`UNIQUE(product_id, seller_id)`, `stock_qty >= 0`, `unit_price_paise >= 100`)"],
                ["Commerce & Logistics", "`cart_items` (`UNIQUE(user_id, listing_id)`), `buyer_addresses`, `payment_intents`, `orders`, `order_items`, `order_deliveries` (Nagpur GPS, driver, ETA)"],
                ["B2B & Messaging", "`rfqs`, `rfq_quotes` (`UNIQUE(rfq_id, seller_id)`), `emergency_alerts`, `emergency_responses` (`UNIQUE(alert_id, seller_id)`), `notifications`, `schema_migrations`"],
            ],
            [40 * mm, content_width - 40 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    # ---------------- PART 3 ----------------
    add_section(
        "7. Authentication, OTP & role-based authorization",
        [
            "Passwords use `crypto.scrypt` with random salts and timing-safe verification. Access tokens are HMAC-SHA256 signed (default 15 min TTL); refresh tokens (7 day TTL) are hashed in PostgreSQL/SQLite and rotated transactionally—reusing a rotated refresh token triggers family revocation for that user.",
            "Mobile OTP login and password reset enforce 6-digit hashed codes (`otp_challenges`), 5 wrong-attempt lockout (`429 OTP_MAX_ATTEMPTS`), and never return `devOtp` in `production`. Production config refuses weak/default secrets (< 32 chars) and wildcard (`*`) CORS origins.",
            "Seller catalog listings, CSV inventory imports, RFQ quoting and emergency alert responses require `assertVerifiedSeller` (`verification_status = 'verified'`). Buyers can only view/cancel their own pre-pack orders; sellers only see orders/tracking for their `sellerId`; `PATCH /api/orders/:id/tracking` rejects buyers and other sellers (`403`) and coordinates outside Nagpur (`400`).",
        ],
        part_title="PART 3 • SECURITY, ALGORITHMS & TRANSACTION LOGIC",
    )

    add_section(
        "8. Catalog search optimization, Part Finder & Seller Ranking",
        [
            "`CatalogService.searchProducts` pushes category, brand, Nagpur location, `LIKE` keyword and bounding-box geo filters into SQL pagination, skips redundant `COUNT(*)` when page 1 is incomplete, and resolves `lowestListingId` / `lowestMinOrderQty` in one flat batched `IN (...)` query.",
        ],
    )
    story.append(
        make_table(
            [
                ["Algorithm", "Implemented Scoring & Rules (packages/shared/src/business.ts)"],
                ["`scorePartCompatibility` (Part Finder)", "OEM/SKU exact (`+60`), normalized alphanumeric code (`+55`), partial code (`+35`), machine model exact/partial (`+35`/`+22`), category match (`+15`), keyword & dimension (`x`/`*`) token ratio (`+25` max), spec filter (`+15` each). Deterministic heuristic—advisory candidate matching."],
                ["`rankSellerOffers` (Offer Comparison)", "Effective unit price including bulk tiers (`0–45` pts vs cheapest), seller rating (`0–20`), stock >= qty (`+15`), dispatch speed (`0–10`), Haversine distance (`0–10` declining to 0 at 200 km; neutral `5` if no coords)."],
                ["`parseImperfectInventoryCsv`", "Auto-detects comma/tab/semicolon delimiters, maps messy dealer headers or headerless rows, preserves SKU/price/MOQ/location/image mappings, and captures per-line skip reasons."],
            ],
            [44 * mm, content_width - 44 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    add_section(
        "9. Nagpur geospatial routing, ETA clock, pricing & checkout",
        [
            "`calculateDistanceKm` uses great-circle Haversine (`R = 6,371 km`). For Nagpur deliveries, `findNagpurRoadPath` runs Dijkstra shortest path over 15 interconnected Nagpur industrial & ring/highway nodes (Hingna MIDC, Hingna T-Point, IC Chowk, Jaitala, Wadi, Kalmeshwar, Mankapur, Sitabuldi, Ajni, Airport/Wardha Rd, Chinchbhavan, MIHAN SEZ, Jamtha NH-44, Butibori NH-44, Butibori MIDC).",
            "`estimateNagpurDeliveryEta` calculates remaining shortest-road `distanceKm`, applies a ~28 km/h Nagpur industrial speed (`2.15 min/km`) plus status prep buffer (`pending_payment +20m`, `confirmed +12m`, `packed +6m`, `shipped +0m`), and outputs `etaMinutes` + `estimatedArrivalAt` wall-clock arrival time. On Web, Google Maps `DirectionsService` upgrades the path to live turn-by-turn street geometry and driving duration when enabled.",
            "Pricing computes bulk tier discounts + GST in integer paise (`calculateLinePricing`). Delivery is INR 79 per seller shipment, waived automatically at INR 2,000+ subtotal per seller. Checkout runs inside a DB transaction using conditional `stock_qty = stock_qty - ? WHERE stock_qty >= ?` to block overselling under concurrent load; cancellation restores stock atomically once (`WHERE status = ?`).",
        ],
    )
    story.append(Spacer(1, 3 * mm))

    # ---------------- PART 4 ----------------
    add_section(
        "10. B2B RFQs, Emergency Breakdown Alerts & Seller Response Loop",
        [
            "**RFQ workflow**: Factories/customers post custom specs, quantity, target price and needed-by date (`rfqs`). Up to 50 verified sellers receive in-app notifications; each seller can submit/revise one quote (`rfq_quotes`). Accepting one quote creates a linked order and rejects competing quotes.",
            "**Emergency alerts**: Buyers describe machine model, part code, optional broken-part photo, `high`/`critical` urgency, coordinates, radius and Nagpur area. Verified sellers within the request radius (or up to 150 km when `supports_emergency = 1`) receive queued notifications.",
            "**Location privacy & response**: Seller alert views redact the factory's raw GPS coordinates and requester name, displaying only city and Haversine distance. Sellers submit price + ETA in minutes (`emergency_responses`); accepting one response notifies that seller to dispatch and declines others. `AlertsRfqScreen` on mobile polls every 10 s; SMS, WhatsApp, email and native push remain external integrations.",
        ],
        part_title="PART 4 • ALERTS, APPS, SECURITY & OPERATIONS",
    )

    add_section(
        "11. Google Maps Nagpur live tracking, performance & crash diagnostics",
        [
            "On Web (`OrdersView` + `NagpurLiveMap`) and Mobile (`OrdersScreen`), buyers and sellers view live driver pins (`DRIVER • vehicleNumber`), remaining road `km`, ETA clock arrival, and one-tap **Recenter Driver / Fit Route** controls strictly bounded to Nagpur (`20.85–21.30°N, 78.80–79.28°E`). Active orders poll every 8 s and pause automatically once delivered/cancelled.",
            "Frontend hardening & performance: Web splits secondary routes via `React.lazy`, catches render/chunk crashes in `ErrorBoundary` + global `window` error/rejection listeners, and uses lazy-decoded thumbnails (`loading='lazy'`, `content-visibility: auto`). Mobile enables Hermes + New Architecture (`app.json`), 220 ms search debouncing, virtualized `FlatList` scrolling, and `MobileErrorBoundary`.",
        ],
    )

    add_section(
        "12. Security, reliability, deployment & verification snapshot",
        [],
    )
    story.append(
        make_table(
            [
                ["Area", "Implemented Controls & Known Production Gaps"],
                ["Security & Privacy", "Parameterized SQL, magic-byte PNG/JPEG/WebP validation, upload path confinement, emergency GPS redaction, production secret/CORS checks. Gap: Web tokens currently in `localStorage` (move refresh tokens to `HttpOnly` cookies and mobile tokens to `SecureStore` before launch)."],
                ["Reliability & Ops", "`/health` DB readiness, timeouts, SIGINT/SIGTERM cleanup, structured `500` error ref IDs. Gap: in-memory rate limiter & microtask job queue are process-local—back with Redis/outbox when scaling horizontally."],
                ["Deployment Modes", "Single-server `npm run dev` (Express-free HTTP + static `web/dist` + Expo LAN), Docker Compose (`postgres` + `api` + `web` Nginx), or split Vercel API (`api/index.ts`) + Vercel Web + Expo EAS + Neon PostgreSQL."],
                ["Latest Test & Build Run", "Verified on 24 Dec 2026: `npm run typecheck` passed (4/4 workspaces), `@facmart/shared` 9/9 passed, `@facmart/api` 9/9 passed (incl. CSV 514-item dev/prod backfill, Nagpur bounds validation & ETA tests), `vite build` clean (`229.46 kB`)."],
            ],
            [38 * mm, content_width - 38 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    # ---------------- PART 5 ----------------
    add_section(
        "13. Monetization, unit economics & illustrative Nagpur budget",
        [
            "Recommended revenue sequence: start with **0–2% introductory seller commission** during Nagpur MIDC supply onboarding, transition to a **3–5% transaction take rate** plus optional **urgent procurement / B2B subscription tiers** once repeat order liquidity is proven. Avoid pay-to-rank listings early so buyer trust in `rankSellerOffers` stays intact.",
        ],
        part_title="PART 5 • BUSINESS MODEL, ECONOMICS, RISK & ROADMAP",
    )
    story.append(
        make_table(
            [
                ["Scenario / Cost Category", "Illustrative Figures (Planning Estimates, INR)"],
                ["Contribution Example (AOV INR 10,000 @ 5% take)", "Gross revenue INR 500 − (~INR 200 PSP/UPI + support + messaging/ops) = INR 300 contribution before fixed team costs; at 2% take rate gross revenue is INR 200."],
                ["Monthly Infra (Staging → Modest Prod)", "Staging (Vercel + Neon free/starter tier): INR 2,000–15,000/mo. Modest Prod (managed PG, backups, monitoring, S3/R2 uploads, SMS/OTP gateway): INR 25,000–85,000/mo."],
                ["Pilot Launch Budget (0–6 Months, Nagpur MIDC)", "Security/PSP/SMS completion INR 2–6L; GST/legal INR 0.5–1.5L; catalog QA & shop onboarding INR 1–3L; field sales/concierge ops INR 1.5–4L; 20% contingency = ~INR 6–18L lean pilot (excl. founder salary)."],
            ],
            [52 * mm, content_width - 52 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    add_section(
        "14. Wedge strategy, risks & 0–12 month roadmap",
        [
            "**Nagpur MIDC Wedge**: Focus initial density on Hingna, Butibori, MIHAN and Kalmeshwar industrial clusters (bearings, belts, seals, pneumatics, switchgear). Even with 514 seeded catalog items and listings, real marketplace liquidity requires onboarding local shopkeepers, confirming live stock freshness, and backing in-app alerts with SMS/WhatsApp escalation.",
        ],
    )
    story.append(
        make_table(
            [
                ["Risk / Horizon", "Mitigation / Concrete Execution Milestones"],
                ["Key Operational Risks", "Stale stock → timestamped stock prompts; wrong-part fitment → OEM verification badges + human ops desk; missed alerts → acknowledgement SLA + SMS/call fallback; token/webhook risk → PSP signature + `HttpOnly` cookies."],
                ["0–90 Days (Pilot Readiness)", "Integrate live PSP (Razorpay/Cashfree) + webhook idempotency; wire SMS/push alerts for emergency & OTP; move web refresh tokens to cookies & mobile to SecureStore; onboard 15–25 verified Hingna/Butibori dealers."],
                ["3–12 Months (Scale)", "Add PostgreSQL trigram/`FTS5` search, durable job outbox & Redis rate-limiting, seller stock freshness SLA scoring, partial returns/credit notes, native APK/IPA release, and replicate playbook to the next industrial cluster."],
            ],
            [40 * mm, content_width - 40 * mm],
            st,
        )
    )
    story.append(Spacer(1, 3 * mm))

    add_section(
        "15. Key metrics, glossary & primary source map",
        [
            "**North-star metrics**: % of searches with live verified offers, median urgent-alert response time (target < 10 min), order fill rate (> 92%), 60-day factory repeat rate, and net contribution margin per fulfilled order.",
            "**Glossary**: `AOV` average order value • `GMV` gross merchandise value • `GST` Goods & Services Tax • `HMAC` keyed hash authentication • `MOQ` minimum order quantity • `OEM` original equipment manufacturer • `Paise` 1/100 INR • `PSP` payment service provider • `RBAC` role-based access control • `RFQ` request for quotation • `WAL` SQLite write-ahead log.",
            "**Primary source references**: `packages/shared/src/{types,business,validation,apiClient}.ts`, `apps/api/src/{app,server,config/env}.ts`, `apps/api/src/db/{database,schema,seedData,masterCatalog}.ts`, `apps/api/src/modules/*`, `apps/web/src/{App,components/*}.tsx`, `apps/mobile/{App,app.json,src/screens/*}`, `README.md` and `docs/*.md`.",
        ],
    )
    return story


def generate_pdf() -> None:
    st = build_styles()
    margin_x = 16 * mm
    content_width = A4[0] - 2 * margin_x

    # Two-pass build so "Page X of Y" knows the exact final page count
    holder: dict[str, int] = {}
    tmp_pdf = OUT_PDF.with_suffix(".tmp.pdf")

    for pass_idx in range(2):
        target = tmp_pdf if pass_idx == 0 else OUT_PDF
        doc = NumberedDocTemplate(
            str(target),
            pagesize=A4,
            leftMargin=margin_x,
            rightMargin=margin_x,
            topMargin=18 * mm,
            bottomMargin=17 * mm,
            title="FacMart Project Deep Dive",
            author="FacMart Engineering",
        )
        story = build_story(st, content_width)
        if LOGO_PATH.exists():
            # Keep cover clean and fast; logo path verified available
            pass
        doc.build(
            story,
            onFirstPage=lambda c, d: draw_cover_and_chrome(c, d, holder),
            onLaterPages=lambda c, d: draw_cover_and_chrome(c, d, holder),
        )
        holder["total"] = doc.page

    if tmp_pdf.exists():
        tmp_pdf.unlink()
    print(f"Generated {OUT_PDF} ({holder['total']} pages)")


if __name__ == "__main__":
    generate_pdf()
