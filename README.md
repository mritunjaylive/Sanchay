# Sanchay (संचय)

> **Offline-first, privacy-focused personal finance manager PWA**  
> Built with React 18, TypeScript (`strict`), Dexie.js (IndexedDB), Tailwind CSS, and Supabase.

---

## Overview

**Sanchay** (from Sanskrit *संचय* — accumulation or saving) is an offline-first, privacy-focused Progressive Web Application (PWA) for managing personal finances across mobile and desktop.

Every read and write operates immediately against a local, versioned IndexedDB database via Dexie so the UI never waits on a network response. When online and signed in, background synchronization pushes queued mutations from an atomic outbox and pulls remote sequence updates from Supabase.

---

## Key Features

### 1. Offline-First Architecture & Background Sync
- **Instant Local Reads/Writes:** Every transaction, account edit, and budget change commits directly to IndexedDB first.
- **Transactional Outbox:** Synced writes update domain tables and the `outbox` table inside a single atomic Dexie transaction.
- **Single-Tab Sync Leader:** Uses Web Locks + `BroadcastChannel` for tab-coordinated sequence-paginated pulls and outbox pushes, plus manual **Sync Diagnostics** inspection in Settings.
- **Conflict Resolution:** Last-Write-Wins (LWW) with timestamps and version tie-breakers.

### 2. Daily-First Ledger, 1-Screen Setup & Fast Entry
- **1-Screen Onboarding:** Choose language (`English` or `हिन्दी`) and base currency once to seed starter `Cash` and `Bank` accounts and default categories, landing straight on the Daily ledger.
- **Sticky Daily Ledger Header:** Month/year jump picker popover, Income / Expenses / Total strip, filter presets, saved bookmarks, bulk selection, and swipe gestures on transaction rows (left swipe to Delete with 8-second Undo toast; right swipe for Edit or Duplicate).
- **Keyboard & Ergonomic Editor:** Auto-focused amount field, `+50` / `+100` / `+500` quick-increment chips, built-in calculator keypad (`+`, `-`, `*`, `/`) without `eval` or `new Function`, 3-column category and grouped account pickers, `Ctrl+Enter` / `Ctrl+Shift+Enter` save actions, and global shortcuts (`N`/`A` Quick Add, `Ctrl+K` / `Cmd+K` Command Palette — guarded while typing in inputs).
- **Time-of-Day & Payee Suggestions + SMS Parser:** Local rule-based category suggestions by payee and time of day, plus an offline bank SMS / UPI paste parser.

### 3. Local-Only Receipt Photos & Financial Analytics
- **Client-Side Receipt Compression:** Attached receipt images are resized on `<canvas>` (`maxWidth: 1200px`) and compressed to WebP (with JPEG fallback) under 150 KB, stored strictly locally in IndexedDB (`attachments` and `pendingUploads`) without bloating sync payloads, and viewable in a fullscreen lightbox modal.
- **Comprehensive Reports:** Summary, Category breakdown, Spending Trends, Net Worth, Budget vs Actual, interactive **Description & Notes** grouping with tap-to-expand matching transactions, and Calendar heatmap/schedule views with full light/dark theme support.

### 4. Accounts, Cards, Budgets, Bills & Loans
- **Grouped Account Ledger:** Organized by `Cash`, `Bank Accounts`, `Card`, `PayLater`, `Investments & Savings`, `Wallets / Prepaid`, and `Loans & Other Debt`, with multi-currency FX conversion (`1.0` guaranteed offline fallback + per-transaction FX override), negative balance handling, and 1-click statement reconciliation.
- **Planning Tools:** Monthly category budgets with 80% / 100% entry alerts, recurring bills with month-end clamping (`Jan 31` -> `Feb 28`), loan EMI amortization schedules, credit card billed-vs-unbilled tracking, and savings goals.

### 5. Imports, Multi-Format Exports, Reminders & Security
- **100% Local Data Import & Multi-Format Export:** Client-side CSV and SQLite (`.mmbak`, `.sqlite`) backup importer with duplicate cleanup and batch undo, paired with a dedicated Export center supporting **CSV**, **Excel (`.xlsx`)**, **PDF**, plain **JSON**, and AES-256-GCM encrypted **`.sanchay.enc`** snapshots.
- **Backup & Daily Logging Reminders:** Overdue local backup reminders and optional daily evening logging reminders (Web Push when permitted, with an in-app nudge banner fallback).
- **Security & Privacy:** 310,000-iteration PBKDF2-HMAC-SHA-256 device privacy screen PIN lock (supports 4–6 digits with escalating lockouts and optional WebAuthn biometrics — note that local IndexedDB storage remains plaintext on-device), privacy balance-masking toggle, custom confirmation dialogs (no native browser popups), 600,000-iteration AES-256-GCM `.sanchay.enc` backup encryption, and pinned CSP.
- **Internationalization & PWA:** Full English (`en`) and Hindi (`hi`) localization (`820` synced translation keys), Workbox `injectManifest` offline precaching, and responsive mobile bottom-tabs + desktop sidebar navigation.

---

## Technical Stack

| Tier | Technologies |
|---|---|
| **Frontend Framework** | React 18, TypeScript (`strict`, `exactOptionalPropertyTypes`), Vite 5 |
| **Styling & UI** | Tailwind CSS (CSS-variable design tokens), Radix UI primitives, Lucide icons, Recharts |
| **Local Storage** | Dexie.js 4 (IndexedDB), `fake-indexeddb` for tests |
| **PWA & Service Worker** | `vite-plugin-pwa`, Workbox 7 (`injectManifest`) |
| **Backend & Sync** | Supabase (PostgreSQL 15, Row Level Security, Edge Functions) |
| **Parsing & Validation** | Zod (`@sanchay/shared`), `sql.js` (WASM), `fflate` |
| **Testing & Quality** | Vitest, Testing Library, Playwright E2E, ESLint (`jsx-a11y`), `check-i18n`, `measure-bundle`, pgTAP |

---

## Project Structure

```text
Sanchay/
├── apps/
│   └── web/                     # React PWA frontend (@sanchay/web)
│       ├── public/              # Static assets, PWA icons, _headers (CSP)
│       ├── scripts/             # Translation parity check (check-i18n.mjs)
│       └── src/
│           ├── app/             # Application shell, router, providers
│           ├── db/              # Dexie schema, repositories, outbox helper
│           ├── domain/          # Pure financial domain logic (money, loans, budgets, reports, suggestions)
│           ├── features/        # Modular features (accounts, transactions, settings, reports, sync, notifications, export, import)
│           ├── i18n/            # Locale configuration & en.json / hi.json bundles
│           ├── lib/             # Utilities (money math, crypto, backup, Supabase)
│           ├── pwa/             # Service worker registration & Workbox sw.ts
│           ├── test/            # Playwright E2E specs
│           └── ui/              # Shared accessible design-system components
├── packages/
│   └── shared/                  # Shared Zod schemas, TypeScript types, constants (@sanchay/shared)
├── supabase/
│   ├── functions/               # Edge Functions (fx-refresh, push-dispatch, delete-account, export-data)
│   ├── migrations/              # Versioned PostgreSQL migrations, RLS policies, RPCs
│   ├── tests/                   # pgTAP database tests
│   └── seed.sql                 # Local database seed data
├── scripts/                     # Bundle budget check (measure-bundle.mjs), secret audit
├── docs/                        # Architecture Decision Records (ADRs) & launch docs
├── AGENTS.md                    # Engineering rules & quality gates
└── pnpm-workspace.yaml          # pnpm workspace definition
```

---

## Engineering Principles

1. **Integer Minor Units Only:** All currency math uses integer minor units via `lib/money.ts` — never floating-point arithmetic.
2. **Local-First UI:** Components read/write Dexie IndexedDB directly; remote sync runs asynchronously in `src/features/sync/` and Edge Functions.
3. **Atomic Outbox Mutations:** Synced writes update the local table and `outbox` inside one Dexie transaction; large local receipt blobs stay out of `outbox` / `sync_push`.
4. **Calendar Dates as `YYYY-MM-DD`:** `occurredOn` is stored as a local calendar date string without UTC day-shift conversions.
5. **Pure Domain Modules:** Functions in `src/domain/` stay pure and framework-agnostic.
6. **Row Level Security & Zero Trackers:** Strict Supabase RLS on all synced tables, no `service_role` keys in client code, self-hosted fonts, and zero third-party telemetry.

---

## Getting Started

### Prerequisites
- **Node.js:** `>= 20.0.0`
- **pnpm:** `>= 9.0.0`
- **Supabase CLI & Docker:** Optional, for running a local Supabase stack and `pgTAP` tests.

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/mritunjaylive/Sanchay.git
   cd Sanchay
   ```

2. Install monorepo dependencies:
   ```bash
   pnpm install
   ```

3. Configure environment variables:
   ```bash
   cp apps/web/.env.example apps/web/.env
   ```
   Fill in your Supabase project credentials in `apps/web/.env`:
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```

---

## Development & Verification Commands

```bash
# Start local development server (Vite)
pnpm --filter @sanchay/web dev

# Check translation parity across code, en.json, and hi.json
node apps/web/scripts/check-i18n.mjs

# Run TypeScript checks across all workspace packages
pnpm -r typecheck

# Run ESLint (including react-hooks and jsx-a11y checks)
pnpm --filter @sanchay/web lint

# Run Vitest unit and integration test suite
pnpm --filter @sanchay/web test

# Build production PWA bundle (dist/ + Workbox service worker)
pnpm --filter @sanchay/web build

# Enforce first-route JS gzip budget (<= 200.0 KB gzip)
node scripts/measure-bundle.mjs apps/web/dist --check-budget

# Run Playwright end-to-end tests
pnpm --filter @sanchay/web exec playwright test --project=chromium

# Security scan: verify no service_role secrets exist in dist/
node scripts/check-bundle-secrets.mjs apps/web/dist
```

### Local Supabase Backend (Optional)

```bash
supabase start
supabase db reset
supabase test db
supabase functions serve
```

---

## Quality & Performance Gates

- **Bundle Size Budget:** Initial route JS is **199.0 KB gzip** (enforced under **<= 200.0 KB gzip**).
- **Accessibility:** Keyboard-navigable controls, custom focus-trapped modals, accessible labels, and responsive layouts tested across `390x844`, `1280x800`, and up to `150%` root font scaling.
- **Offline Capability:** Core flows (daily ledger, transactions, reports, imports/exports, PIN lock) function offline with zero network dependency.
- **Security:** Content Security Policy configured in `apps/web/public/_headers` (`_headers`).

---

## Architecture Decision Records (ADRs)

Key architectural decisions are documented under [`docs/adr/`](docs/adr/):
- [`0001-offline-first-architecture.md`](docs/adr/0001-offline-first-architecture.md) — Offline-first Dexie architecture and sync engine.
- [`0002-fx-rate-provider.md`](docs/adr/0002-fx-rate-provider.md) — Daily FX rate caching, offline fallback, and privacy model.
- [`0003-sync-pull-pagination.md`](docs/adr/0003-sync-pull-pagination.md) — Sequence-based pull pagination, overlap windows, and cursor guards.

---

## License

This project is licensed under the [MIT License](LICENSE).
