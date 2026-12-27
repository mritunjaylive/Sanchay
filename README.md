# Sanchay (संचय)

> **Offline-first, privacy-focused personal finance manager PWA**  
> Built with React 18, TypeScript (`strict`), Dexie.js (IndexedDB), Tailwind CSS, Zod, and Supabase.

---

## Overview

**Sanchay** (from Sanskrit *संचय* — accumulation or saving) is an offline-first, privacy-focused Progressive Web Application (PWA) for managing personal finances across mobile phones, tablets, and desktops.

Every read and write commits immediately to a versioned local IndexedDB database (`SanchayDB`, Dexie schema v7) so the UI never blocks on the network. When online and signed in, a single-tab background sync engine pushes queued outbox mutations and pulls sequence-paginated remote updates from Supabase PostgreSQL.

---

## Key Features

### 1. Offline-First Architecture & Atomic Sync Engine
- **Instant Local Reads/Writes:** All ledger, account, budget, loan, goal, and category updates execute locally against IndexedDB first.
- **Transactional Outbox:** Synced repository mutations update domain stores and `outbox` inside one atomic Dexie transaction across **18 synced tables** in topological parent-first order (`packages/shared/src/tables.ts`), with a `[table+rowId]` compound index for fast coalescing.
- **Single-Tab Sync Coordinator:** Uses Web Locks + `BroadcastChannel` for tab-coordinated sequence-paginated `sync_pull` and batched `sync_push` RPCs (automatically draining queues past the 500-row batch ceiling), plus an in-app **Sync Diagnostics** modal.
- **Conflict Resolution:** Last-Write-Wins (LWW) using updated timestamps and monotonic version tie-breakers.

### 2. Daily-First Ledger, 1-Screen Onboarding & Fast Entry
- **1-Screen Onboarding:** Pick display language (`English` or `हिन्दी`) and base currency once to seed starter `Cash` / `Bank` accounts and default categories, landing straight on the Daily ledger.
- **Adaptive Chrome & Hide-on-Scroll Headers:** Sticky sub-headers (`DailyHeader`, `PlanHeader`, `ReportHeader`, and the `Accounts` KPI strip) slide away cleanly when scrolling down and reveal immediately on scroll up.
- **Ledger Controls:** Month/year jump picker popover, `Daily | Calendar | Monthly | Yearly` sub-views, fluid non-truncating `Income | Expenses | Total` KPI strip, preset/custom filter bar, saved filter bookmarks, bulk multi-select actions, and swipe gestures on transaction rows (left swipe to delete with Undo snackbar; right swipe to edit or duplicate).
- **Ergonomic Entry & Splits:** Auto-focused amount input, `+50` / `+100` / `+500` quick chips, built-in calculator keypad (`+`, `-`, `*`, `/`) without `eval` or `new Function`, 1-tap bookmark pills, category splits (`transactionSplits` with largest-remainder minor-unit allocation), Material-style clock-dial time picker (`TimeInput`), payee/time-of-day suggestions, auto-categorization rules (`categorizationRules`), and global keyboard shortcuts (`Ctrl+Enter` / `Ctrl+Shift+Enter` save, `N`/`A` Quick Add, `Ctrl+K` / `Cmd+K` Command Palette).
- **Offline Bank SMS & OCR Parser:** Deterministic client-side parser for Indian bank & UPI SMS alerts (`smsParser.ts`) and pasted receipt text.

### 3. Accounts, Cards, Multi-Currency FX & Receipt Photos
- **7 Account Groups:** Organized across `Cash`, `Bank Accounts`, `Card`, `PayLater`, `Investments & Savings`, `Wallets / Prepaid`, and `Loans & Other Debt` — supporting credit-card billed payable vs. unbilled balance tracking, investment market-value net worth toggles, negative wallet balances, and 1-click balance reconciliation.
- **Multi-Currency FX:** Historical `fxRates` cache constrained to `date <= occurredOn` with a `1.0` guaranteed offline fallback and per-transaction manual FX override.
- **Receipt Attachments:** Client-side `<canvas>` compression (`maxWidth: 1200px`, WebP with JPEG fallback under 150 KB) queued in `pendingUploads`, fullscreen lightbox viewer, and optional cloud receipt sync (`syncReceiptPhotos`) with orphaned local-only attachment guards during export/restore.

### 4. Planning, People/IOUs & Financial Analytics
- **Budgets, Bills & Goals:** Monthly category budgets with rollover and non-blocking 80% / 100% entry alerts, recurring schedules with `byMonthDay` / `byWeekday` / month-end clamping (`Jan 31` -> `Feb 28`) and skip/move overrides, and savings goal contribution tracking.
- **Loans & Debt Payoff Simulator:** Fixed and reducing-balance EMI amortization schedules plus Snowball vs. Avalanche debt payoff comparison (handling overpaid loans safely).
- **People & IOUs (`people`, `person_entries`):** Dedicated counterparty ledger tracking lent/borrowed balances across tagged transactions and account-less IOU entries (`gave`/`got`) with running-balance detail timelines, overpayment guards, and CSV import.
- **8 Reports + Calendar Views:** `Summary`, `Categories`, `Description`, `Trends`, `Net Worth`, `Budget vs Actual`, `Forecast`, and `Cashback ROI`, alongside `Calendar` month schedule and year heatmap views with dark/light Recharts palettes and print support.

### 5. Imports, Multi-Format Exports, Auth & Security
- **100% Local Import & Web Share Target:** Client-side CSV and Money Manager SQLite (`.mmbak`, `.sqlite`) backup importer (`sql.js` WASM + `fflate`) with multi-account mapping, duplicate scanner/cleanup, batch undo, and `/share-target` PWA Share Target support.
- **Multi-Format Export & Encrypted Backups:** Export to **CSV**, **Excel (`.xlsx`)**, **PDF**, schema-validated **JSON**, or AES-256-GCM **`.sanchay.enc`** archives (600,000-iteration PBKDF2-HMAC-SHA-256, >= 12-character passphrase, bounded decryption iterations). Restores run inside a single atomic Dexie transaction and normalize account ownership.
- **Authentication:** Supabase Email/Password, Magic Link, OAuth callback handling, password reset completion (`/auth/update-password`), and in-app Change / Set Password modal (`10`-character shared password minimum).
- **Local Privacy & Hardening:** 310,000-iteration PBKDF2-HMAC-SHA-256 app-lock privacy screen (`4–6` numeric digits matched to stored `pinLength`, mutex-serialized unlock attempts, escalating lockout timer, optional WebAuthn biometrics — note that on-device IndexedDB data remains plaintext locally), balance masking (`hideBalances`), custom focus-trapped modals, strict pinned CSP/COOP/HSTS/no-cache headers (`apps/web/public/_headers`), and production gating of debug globals.
- **Localization, Scaling & PWA:** English (`en`) and Hindi (`hi`) localization with **1,062** synchronized keys, global Text Size scaling (`Normal` 100%, `Large` 106.25%, `Extra Large` 112.5%), 7 theme accents (plus custom hex picker), and Workbox 7 `injectManifest` offline precaching (`/` + `/index.html` navigation fallback via `createHandlerBoundToURL`).

---

## Technical Stack

| Tier | Technologies |
|---|---|
| **Frontend Framework** | React 18, TypeScript (`strict`, `exactOptionalPropertyTypes`), Vite 5 |
| **Styling & UI** | Tailwind CSS (HSL CSS-variable tokens), Radix UI primitives, Lucide icons, Recharts |
| **Local Storage** | Dexie.js 4 (IndexedDB schema v7), `fake-indexeddb` for tests |
| **PWA & Service Worker** | `vite-plugin-pwa`, Workbox 7 (`injectManifest`) |
| **Backend & Sync** | Supabase (PostgreSQL, Row Level Security, RPCs, Deno Edge Functions) |
| **Parsing & Validation** | Zod (`@sanchay/shared`), `sql.js` (WASM), `fflate` |
| **Testing & Quality** | Vitest, Testing Library, Playwright E2E, ESLint (`jsx-a11y`, `local-i18n`), `check-i18n`, `measure-bundle`, `check-bundle-secrets`, pgTAP |

---

## Project Structure

```text
Sanchay/
├── apps/
│   └── web/                     # React PWA frontend (@sanchay/web)
│       ├── public/              # Static assets, PWA icons, _headers (CSP/COOP/HSTS)
│       ├── scripts/             # check-i18n.mjs parity checker
│       └── src/
│           ├── app/             # AppShell, router, ThemeProvider, error boundaries
│           ├── db/              # Dexie schema (v1 -> v7), repositories, atomic outbox helper
│           ├── domain/          # Pure domain engines (money, loans, budgets, recurrence, forecast, smsParser, rules)
│           ├── features/        # 21 feature modules (accounts, auth, bills, budgets, categories, export, fx,
│           │                    # goals, help, home, import, loans, navigation, notifications, onboarding,
│           │                    # people, plan, reports, settings, sync, transactions)
│           ├── i18n/            # i18next config + en.json / hi.json (1,062 keys)
│           ├── lib/             # Shared utilities (money, crypto, backup, storage, dates)
│           ├── pwa/             # Service worker registration & Workbox sw.ts
│           ├── test/e2e/        # 11 Playwright E2E test suites
│           ├── ui/              # Shared accessible UI primitives (Button, Input, Modal, TimeInput, etc.)
│           └── workers/         # Web Workers (crypto.worker.ts, ocr.worker.ts)
├── packages/
│   └── shared/                  # Shared Zod schemas, TypeScript types, synced table order (@sanchay/shared)
├── supabase/
│   ├── functions/               # Deno Edge Functions (delete-account, export-data, fx-refresh, push-dispatch)
│   ├── migrations/              # 23 PostgreSQL migrations (schema, RLS policies, sync RPCs, audit hardening)
│   ├── tests/                   # 4 pgTAP suites (sync_push, sync_pull, RLS, sync columns)
│   └── seed.sql                 # Local database seed data
├── scripts/                     # measure-bundle.mjs, check-bundle-secrets.mjs, generate-icons.mjs, inspect-mmbak.mjs
├── docs/                        # auth-and-session.md, launch-checklist.md, sync.md & ADRs (0001–0007)
├── wrangler.jsonc               # Cloudflare static SPA asset deployment configuration
└── pnpm-workspace.yaml          # pnpm workspace definition
```

---

## Engineering Principles

1. **Integer Minor Units Only:** All currency math operates in integer minor units via `lib/money.ts` (`BigInt` / safe integer helpers) — zero floating-point drift.
2. **Local-First UI:** Components read/write Dexie IndexedDB directly; network sync runs asynchronously in `src/features/sync/`.
3. **Atomic Outbox Mutations:** Multi-store domain writes and outbox entries execute in a single Dexie read-write transaction.
4. **Calendar Dates as `YYYY-MM-DD`:** Transaction dates (`occurredOn`) stay timezone-agnostic local calendar strings without UTC day shifts.
5. **Pure Domain Logic:** Calculations in `src/domain/` are pure, deterministic, and framework-agnostic.
6. **Row Level Security & Zero Trackers:** Every synced PostgreSQL table enforces `auth.uid()` RLS isolation, `service_role` secrets stay strictly inside server-side Edge Functions, fonts are self-hosted, and zero analytics trackers exist.

---

## Getting Started

### Prerequisites
- **Node.js:** `>= 20`
- **pnpm:** `>= 9` (`packageManager: pnpm@9.15.4`)
- **Supabase CLI & Docker:** Optional, for running a local Supabase stack, Edge Functions, and `pgTAP` tests.

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/mritunjaylive/Sanchay.git
   cd Sanchay
   ```

2. Install workspace dependencies:
   ```bash
   pnpm install
   ```

3. Configure environment variables:
   ```bash
   cp apps/web/.env.example apps/web/.env
   ```
   Add your Supabase URL and anonymous key to `apps/web/.env` (and `apps/web/.env.production` for production builds):
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key-here
   ```

---

## Development & Verification Commands

```bash
# Start local development server (Vite)
pnpm dev

# Check i18n key parity across code, en.json, and hi.json
node apps/web/scripts/check-i18n.mjs

# Run TypeScript checks across all workspace packages
pnpm typecheck

# Run ESLint (react-hooks, jsx-a11y, local-i18n literal JSX check)
pnpm lint

# Run Vitest unit and component test suite
pnpm test

# Build production PWA bundle (dist/ + Workbox injectManifest sw.js)
pnpm build

# Enforce first-route JS gzip budget (<= 200.0 KB gzip)
node scripts/measure-bundle.mjs apps/web/dist --check-budget

# Scan built bundle to verify zero service_role secrets exist in dist/
node scripts/check-bundle-secrets.mjs apps/web/dist

# Run Playwright E2E tests (sets VITE_EXPOSE_E2E_DB=1 in playwright.config.ts)
pnpm test:e2e
```

### Local Supabase & Edge Functions (Optional)

```bash
supabase start
supabase db reset
supabase test db
supabase functions serve
```

### Production Hosting (`wrangler.jsonc`)

Static production assets from `apps/web/dist` are configured for SPA serving via `wrangler.jsonc` (`not_found_handling: "single-page-application"`).

---

## Quality & Performance Gates

- **Bundle Size Budget:** Initial first-route JS is **193.1 KB gzip** (`611.8 KB` raw), within the **200.0 KB gzip** budget (`<= 200.0 KB`).
- **Automated Test Coverage:**
  - **Vitest:** **38** unit/component test files (**248** tests).
  - **Playwright E2E:** **11** browser spec files covering onboarding, transactions, splits, SMS parsing, app lock, budgets, recurring rules/loans, import/export, offline/cross-tab sync, PWA updates, and multi-viewport scaling (`360×740`, `360×800`, `390×844`, `768×1024`, `1280×800`).
- **Offline Capability:** Core flows (onboarding, daily ledger, entries/splits, reports, imports/exports, backups, PIN privacy screen) work offline with zero network dependency.
- **Security Headers:** Strict CSP, HSTS, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy`, and `no-cache` directives for entry/service-worker assets are configured in `apps/web/public/_headers`.

---

## Architecture Decision Records & Docs

Key architectural and operational docs live under [`docs/`](docs/):
- [`docs/sync.md`](docs/sync.md) & [`docs/auth-and-session.md`](docs/auth-and-session.md)
- [`docs/launch-checklist.md`](docs/launch-checklist.md)
- [`docs/adr/0001-offline-first-architecture.md`](docs/adr/0001-offline-first-architecture.md) — Offline-first Dexie architecture & sync engine
- [`docs/adr/0002-fx-rate-provider.md`](docs/adr/0002-fx-rate-provider.md) — Daily FX rate caching, offline fallback & privacy model
- [`docs/adr/0003-sync-pull-pagination.md`](docs/adr/0003-sync-pull-pagination.md) — Sequence-based pull pagination, overlap windows & cursor guards
- [`docs/adr/0004-transaction-splits.md`](docs/adr/0004-transaction-splits.md) — Granular transaction category splits
- [`docs/adr/0005-pay-later-account-kind.md`](docs/adr/0005-pay-later-account-kind.md) — `PayLater` account kind support
- [`docs/adr/0006-transfer-categories.md`](docs/adr/0006-transfer-categories.md) — Transfer categorization support
- [`docs/adr/0007-capacitor-android.md`](docs/adr/0007-capacitor-android.md) — Capacitor Android packaging architecture

---

## Releasing

Versioning, changelogs, and GitHub Releases are automated with **Release Please** (`.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`). Both the web app (`__APP_VERSION__`) and Android (`versionCode` = `major * 10000 + minor * 100 + patch`, `versionName`) read from `package.json` as the single source of truth; Release Please keeps `package.json`, `apps/web/package.json`, and `packages/shared/package.json` in sync.

Use Conventional Commits on `main`:
- `feat:` — minor version bump (e.g. `1.1.0` -> `1.2.0`)
- `fix:` / `perf:` — patch version bump (e.g. `1.1.0` -> `1.1.1`)
- `feat!:` or `BREAKING CHANGE:` footer — major version bump (e.g. `1.1.0` -> `2.0.0`)
- `chore:`, `docs:`, `test:`, `refactor:`, `ci:` — no release bump on their own

When a Release Please PR is merged on `main`:
1. Release Please creates the GitHub Release and tag (`vX.Y.Z`).
2. `.github/workflows/release.yml` triggers `.github/workflows/android-build.yml` with `tag: vX.Y.Z`.
3. `android-build.yml` validates the tag matches `v$(package.json version)`, requires signing keystore secrets (refusing unsigned APKs), builds the release APK, and uploads `sanchay-vX.Y.Z.apk` plus `sanchay-vX.Y.Z.apk.sha256` to the GitHub Release.

> **Prerequisite:** Before merging the initial `ci/release-please` PR, create and push the `v1.1.0` tag matching `.release-please-manifest.json`. Always deploy database migrations and Edge Functions before merging a Release Please release PR.
