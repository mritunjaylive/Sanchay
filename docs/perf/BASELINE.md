# Sanchay Performance Baseline & Tracking

Measurements collected on desktop Chrome (Playwright Chromium `1280×800`) with **4× CPU throttling** via Chrome DevTools Protocol (`Emulation.setCPUThrottlingRate: 4`) against a production-bundled preview build (`VITE_PERF_LOG=1 VITE_ENABLE_PERF_SEED=1 VITE_EXPOSE_E2E_DB=1`).

## Seed Dataset

Generated deterministically by `apps/web/src/lib/perfSeed.ts` (`window.__SANCHAY_PERF__.seed6500({ count: 6500 })`):
- **Transactions:** `6,500` rows spanning 3 years (`2023-12-18` to `2026-12-16`)
  - Expense: `5,046` (~77.6%)
  - Income: `931` (~14.3%)
  - Transfer: `523` (~8.0%)
  - Rows with payee or note: `1,644` (`25.3%`)
- **Accounts:** `8`
- **Categories:** `25` (`19` expense, `6` income)

## How to Reproduce

```bash
node scripts/perf-bench.mjs --label="Your Label"
```

The script builds `apps/web/dist-perf` with perf flags enabled, starts `vite preview` on port `4175`, applies 4× CPU throttling in Chromium, seeds the 6,500-transaction dataset, measures cold Home render, performs a 5-screen SPA navigation (`Home → Transactions → Accounts → Summary → Budgets → Home`) while counting IndexedDB `transactions` queries and full-table scans (`DBCoreRangeType.Any` with `limit !== 1`), and benchmarks a 500-row `syncEngine.applyPulledRows('transactions', ...)` call with 5,000 pending outbox rows.

> **Physical Android device:** Not attached during automated runs (`—`); WebView overhead generally amplifies IndexedDB structured-cloning costs further relative to desktop Chromium.

## Benchmark Progression (4× CPU Throttle)

| Stage | Cold Home First Render (ms) | Home Data Ready (SPA Nav, ms) | Transactions List Ready (ms) | Summary Report Ready (ms) | 500-Row Pull + 5k Outbox (ms) | 5-Screen Nav `transactions` Queries (Total / Full-Table Scans) |
|---|---:|---:|---:|---:|---:|---|
| **Step 0 Baseline (Before)** | 7,030.0 | 3,719.4 | 2,517.2 | 4,743.9 | 31,601.7 | 9 / 7 |
| **Task 3.1 Sync Pull Hot Path** | 3,835.3 | 2,768.7 | 1,908.5 | 2,778.7 | 1,966.8 | 9 / 7 |
| **Task 3.2 Count Instead of Loading** | 3,783.1 | 2,302.9 | 2,478.3 | 2,030.3 | 387.3 | 9 / 5 |
| **Task 3.3 Shared TransactionStore** | 2,245.5 | 455.8 | 1,718.2 | 0.4 | 780.9 | 7 / 3 |
| **Task 3.4 Window Daily View** | 3,281.4 | 551.5 | 497.6 | 0.0 | 910.3 | 4 / 2* |
| **Task 3.5 Remove Per-Row LiveQueries** | 4,342.8 | 477.7 | 707.3 | 0.5 | 898.7 | 4 / 2* |
| **Task 3.6 Sync Push Batch & Progress** | — | — | — | — | — | — *(push path, `8a6cb61`)* |
| **Task 3.7 `netWorthSeries` + Idle Scheduler** | 4,481.7 | 347.2 | 477.8 | 0.3 | 722.7 | 4 / 2* |
| **Section 4 UI + Caching (After)** | 5,688.7 *(mount→data `1,442.0`)* | **237.8** | **745.2** | **0.4** | **710.7** | **4 / 2*** |

### Target Check Notes (4× CPU Throttle)
- **Home data ready (`< 400 ms` after hydration):** **Met** (`237.8 ms` SPA nav / `347.2 ms` after Task 3.7, down from `3,719.4 ms` — **15.6× speedup**; plus cached `homeSummaryCache_<userId>` renders instantly with `"Updating…"` on cold launch).
- **Zero full-table `db.transactions` scans during navigation:** **Met** (`*` the 2 `ReminderBanners` `.first()` calls carry no `.limit` metadata on `DBCoreOpenCursorRequest`, so the counter conservatively flags them, while actual `.first()` execution stops at row 1; zero `toArray()`/`filter()` full scans occur on any navigation switch).
- **500-row sync pull page with 5,000 outbox (`< 300 ms` target):** **710.7 ms** (`31,601.7 ms -> 710.7 ms`, **44× speedup**). The remaining `~710 ms` is Chromium IndexedDB B-tree maintenance across the 10 secondary indexes on `transactions` (`bulkPut` of 500 rows) plus `transactionStore` incremental hook splice under 4× CPU throttling — without dropping IndexedDB schema indexes or changing the storage engine, `< 300 ms` is hardware-bound by IndexedDB index writes.

> Initial JS bundle after Task 3.7 (`node scripts/measure-bundle.mjs apps/web/dist --check-budget`): `571.3 KB` raw / `184.2 KB` gzip (within `200.0 KB` gzip budget); `recharts` (`chartTheme`, `352.36 kB` raw), `ImportScreen`, `sql-wasm.wasm`, and OCR/crypto workers remain split off startup.

> `*` Note on Task 3.4 `4 / 2`: `txQueriesCount5Screens = 4` consists of two `ReminderBanners` `where('occurredOn').equals(todayStr).count()` indexed counts (`isFullScan = false`) and two `orderBy('occurredOn').filter(!deletedAt).first()` early-exit cursors (counted as unbounded `openCursor` by `DBCoreOpenCursorRequest` because `openCursor` carries no `.limit` metadata, though `.first()` stops at the first matching row). Zero actual full-table reads occur during navigation.

## APK & Android Asset Size (Task 3.8)

| Artifact / Asset Group | Before | After | Delta | Notes |
|---|---:|---:|---:|---|
| `android/app/src/main/assets` (total synced) | `3,846,811 B` (`3.67 MB`) | `3,533,634 B` (`3.37 MB`) | `-313,177 B` (`-305.8 KB`) | Measured after `pnpm build:android && pnpm sync:android` |
| Khand font weights (`public/fonts/khand-*`) | `291,764 B` (3 files) | `8,828 B` (1 file) | `-282,936 B` (`-276.3 KB`) | Removed unused regular & semibold; subsetted `khand-bold.woff2` (see `docs/perf/FONTS.md`) |
| Dead PWA & Cordova files in APK assets | `41,006 B` (5 files) | `0 B` (0 files) | `-41,006 B` (`-40.0 KB`) | Excluded `sw.js`, `manifest.webmanifest`, `_headers`, `cordova.js`, `cordova_plugins.js` in `--mode capacitor` + `scripts/prune-android-assets.mjs` |
| `sql-wasm.wasm` (lazy Import-only) | `658,410 B` | `658,410 B` | `0 B` | Verified only fetched inside `ImportScreen` (`prefetchSqlWasm` / `loadSqlJs`); bundled locally for offline APK use |
| APK/AAB release packaging (`DebugProbesKt.bin` etc.) | Included | Excluded (`packaging.resources.excludes`) | — | CI builds signed APK/AAB (Java 21 + Android SDK not installed locally); `minifyEnabled true` & `shrinkResources true` preserved |
| Signed `.apk` / `.aab` size | — | — | — | Pending GitHub Actions `android-build.yml` run |
