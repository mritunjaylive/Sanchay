# Round 4 UI Fixes, Quick Add Polish & Tombstone Prevention Report

Branch: `ui/round4` (branched from `main` at `3d3a709`)  
Round 4 Task Commits (`1` commit per numbered task): `658417a`, `377c1ac`, `120b364`, `fb16c83`, `6d76ee3`, plus this documentation and screenshot capture commit.

This document summarizes the Round 4 implementation across the single-row Daily summary strip, unboxed sticky headers and fade-masked tabs, Stats mobile title/chrome streamlining, compact Quick Add / Transaction Editor inputs, and soft-delete tombstone root-cause fixes + batched cloud Trash purge.

---

## Summary by Task

### Task 1 — Daily Single-Row Summary Strip (`658417a`, `4` files changed)
- **Single compact row from `320px` upward:** Updated [DailyHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/DailyHeader.tsx) (`daily-summary-strip`) to render `Income`, `Expenses`, and `Total` in a 3-column horizontal strip with compact padding and tabular numeric formatting across `320px`/`360px` EN and Hindi viewports while preserving full signed values (`+`/`-`) and screen-reader labels.
- **Matching list header adjustments & tests:** Updated [TransactionListScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionListScreen.tsx), [dayTotalsSigns.test.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/__tests__/dayTotalsSigns.test.tsx), and [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts) (`<= 64px` summary strip height assertion on `360x800` EN and HI).

### Task 2 — Unbox Sticky Headers & Fade-Masked Report Tabs (`377c1ac`, `6` files changed)
- **Hairline sticky bar token:** Added `.glass-bar` (hairline bottom divider instead of nested bordered cards) in [index.css](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/index.css).
- **Sticky headers & dynamic scroll-edge fades:** Applied `.glass-bar` to [DailyHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/DailyHeader.tsx), [PlanHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/plan/components/PlanHeader.tsx) (`plan-sticky-header`), and [ReportHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/components/ReportHeader.tsx) (`report-sticky-header`), added horizontal fade masks and active-tab `scrollIntoView` to `report-tabs-track`, extracted `ReportPrintButton`, adjusted [SummaryScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/SummaryScreen.tsx), and added layout coverage in [responsive-scaling.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/responsive-scaling.spec.ts).

### Task 3 — Remove Duplicate Phone Titles & Streamline Stats Chrome (`120b364`, `12` files changed)
- **Accessible heading deduplication:** Unified report headings to `sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight` (with `hidden md:block` subtitles) across all 9 report screens: [BudgetReportScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/BudgetReportScreen.tsx), [CalendarScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/CalendarScreen.tsx), [CashbackRoiScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/CashbackRoiScreen.tsx), [CategoriesScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/CategoriesScreen.tsx), [DescriptionReportScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/DescriptionReportScreen.tsx), [ForecastScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/ForecastScreen.tsx), [NetWorthScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/NetWorthScreen.tsx), [SummaryScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/SummaryScreen.tsx), and [TrendsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/reports/screens/TrendsScreen.tsx).
- **Compact charts, legends & print triggers:** Consolidated controls with `ReportPrintButton`, tightened chart card padding and legend rows (`Limit`/`Spent` on Budget, compact bar/area chart heights such as `104px` single-bar Budget and `h-52` charts), added `accounts.addAccount`, `budgets.limitLabel`, and `budgets.noBudgetsTitle` in [en.json](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/i18n/locales/en.json) and [hi.json](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/i18n/locales/hi.json), and added a `360x800` Stats compact E2E check in [responsive-scaling.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/responsive-scaling.spec.ts).

### Task 4 — Single-Row Category Strip, Collapsed MRU Account Picker & Compact Quick Add (`fb16c83`, `11` files changed)
- **MRU account ranking:** Added `rankQuickAccounts` in [suggestions.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/domain/suggestions.ts) and unit coverage in [suggestions.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/domain/__tests__/suggestions.test.ts).
- **Single-row scrollable categories:** Refactored [QuickCategoryChips.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/QuickCategoryChips.tsx) to a single horizontally scrollable row (`flex-nowrap overflow-x-auto no-scrollbar`, `h-11 sm:h-9`) with dynamic CSS `maskImage` edge fades, active chip `scrollIntoView`, `title`/`aria-label`, and `All` placed last.
- **Collapsed MRU account picker & modern grid:** Updated [AccountGridPicker.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/AccountGridPicker.tsx), [useTransactionForm.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/hooks/useTransactionForm.ts), and [TransactionEditorScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionEditorScreen.tsx) so `isAccountGridOpen` defaults to `false`, the collapsed header shows selected account + balance + `Change` toggle (`account-change-toggle`) + a 1-line MRU strip (`<= 4` chips), and the expanded picker uses `p-1.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5` rounded buttons.
- **Compact Quick Add modal:** Updated [QuickAddModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/QuickAddModal.tsx), [Modal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/Modal.tsx) (`headerClassName`/`footerClassName`), and [en.json](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/i18n/locales/en.json)/[hi.json](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/i18n/locales/hi.json) (`common.change`), plus `360x800` Editor & `1024x768` Quick Add E2E assertions in [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts).

---

## Task 5 — Tombstone Root-Cause Audit, Prevention, Cloud Purge & Trash Grouping (`6d76ee3`, `17` files changed)

### Root-Cause Findings (Why Thousands of `deleted` / Tombstone Rows Accumulated)
1. **Import undo & duplicate cleanup generated mass local Trash + outbox tombstones:** `undoImportBatch` in [mmbakParser.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/import/services/mmbakParser.ts) and `removeExcessCsvDuplicates` / `purgeAllImportedTransactions` in [csvImporter.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/import/services/csvImporter.ts) called `bulkSoftDeleteWithOutbox` unconditionally without checking `serverSeq` or pending outbox creates, turning 3,000+ unsynced local rows into `deletedAt != null` Trash records and `'delete'` outbox tombstones.
2. **Unsynced manual deletes still queued cloud tombstones:** `transactionRepo.delete()` / `bulkDelete()` queued `'delete'` outbox entries to Supabase even when `serverSeq === null` and the record's `'upsert'` was still unsynced in `db.outbox`.
3. **CSV batch import allowed duplicates by default:** `importCsvBatch` defaulted `skipDuplicates = false`.
4. **No user-accessible immediate cloud purge RPC:** `purge_tombstones()` in [20261213160000_hardening_fixes_v2.sql](file:///c:/Users/ptheg/Desktop/Sanchay/supabase/migrations/20261213160000_hardening_fixes_v2.sql) was restricted from `authenticated` and only purged tombstones older than `90` days, while initial `sync_pull` pulled historical tombstones down to fresh installs.
5. **Flat Trash UI with no large-Trash guidance:** [TrashScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TrashScreen.tsx) showed flat ungrouped rows, and Settings / Sync Diagnostics had no nudge when deleted rows exceeded `1,000`.

### Implemented Fixes & Contracts
- **Outbox & repository cancellation / hard-delete for unsynced creations:**
  - Updated [outboxHelper.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/db/outboxHelper.ts) (`softDeleteWithOutbox` option `cancelPendingCreateIfUnsynced` cancels pending `'upsert'` outbox rows while retaining local Trash + Undo recovery; added `smartDeleteBatchWithOutbox` scanning `where('table').equals(serverTableName)` for `> 32` IDs and hard-deleting never-synced rows with `serverSeq === null && outbox.op === 'upsert'`).
  - Added `smartDeleteImportedTransactions` (short-circuiting empty child tables) in [transactionRepo.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/db/repositories/transactionRepo.ts), wired `undoImportBatch`, `removeExcessCsvDuplicates`, and `purgeAllImportedTransactions` through it, and changed `importCsvBatch` default `skipDuplicates = true`.
- **Delivered Supabase SQL Migration + Paired Rollback (NOT applied to production):**
  - Forward migration: [20261217000000_purge_deleted_transactions_and_watermark.sql](file:///c:/Users/ptheg/Desktop/Sanchay/supabase/migrations/20261217000000_purge_deleted_transactions_and_watermark.sql)
  - Paired rollback: [20261217000000_purge_deleted_transactions_and_watermark.down.sql](file:///c:/Users/ptheg/Desktop/Sanchay/supabase/migrations/rollbacks/20261217000000_purge_deleted_transactions_and_watermark.down.sql)
  - Adds `public.purge_old_deleted_transactions(p_older_than_days int default 0, p_ids uuid[] default null, p_batch_limit int default 1000)` (`security definer`, `auth.uid()`, ban check, `pg_advisory_xact_lock`, deletes child `transaction_tags`/`transaction_splits`/`attachments` and returns `attachment_paths`, deletes `transactions`, updates `public.sync_purge_state.purged_through_seq`, granted to `authenticated`).
  - Updates `public.sync_push` to return accepted no-op (`server_seq: null`) for absent deleted rows (`deleted_at is not null` and (`server_seq is not null` or `version > 1`)) instead of resurrecting or failing, and recreates `public.sync_pull(..., p_include_deleted boolean default true)` to skip tombstones when `p_cursor = 0 and not p_include_deleted`.
- **Sync client, Trash UI & Diagnostics:**
  - Updated [syncEngine.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/sync/services/syncEngine.ts) (`server_seq: number | null` handling; `p_include_deleted: false` on initial empty local `transactions` pull) and `ServerPurgeError` / `purgeTransactionsEverywhere` in [transactionRepo.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/db/repositories/transactionRepo.ts).
  - Updated [TrashScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TrashScreen.tsx) with same-minute/source batch headers (`trash-batch-header` for `>= 3` items: Restore batch / Delete batch / Collapse toggle) and signed-in `"Empty trash everywhere"` (`empty-trash-everywhere`) / `"Delete permanently everywhere"` (`purge-selected-everywhere`) flows behind multi-device confirmation warnings.
  - Added dismissible `> 1,000` deleted rows nudge (`trash-large-nudge` / `sync-trash-large-nudge` backed by `localStorage` `'sanchay_dismissed_trash_nudge_count'`) in [DataBackupSettings.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/components/DataBackupSettings.tsx), [SettingsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/screens/SettingsScreen.tsx), and [SyncDiagnosticsModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/sync/components/SyncDiagnosticsModal.tsx), plus i18n keys in [en.json](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/i18n/locales/en.json)/[hi.json](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/i18n/locales/hi.json).
  - Added unit, SQL/sync contract, UI, and E2E tests in [csvImporter.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/import/__tests__/csvImporter.test.ts) (8 passed, including 3,000-row import+undo reproduction -> 0 tombstones & 0 outbox deletes), [syncBugfixes.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/sync/__tests__/syncBugfixes.test.ts) (18 passed), [TrashScreen.test.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/__tests__/TrashScreen.test.tsx) (2 passed), and [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts).

---

## Visual Captures (`docs/ui/screenshots-round4/`)

Captured `15` BEFORE (`3d3a709` baseline) and `15` AFTER (`6d76ee3`) screens across compact phones (`360×800`, `320×640`), tablet (`768×1024`), light/dark themes, and English/Hindi `xlarge` font scale:

| Screen / Condition | Before | After |
|---|---|---|
| Daily (`360×800` Light) | [daily-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/daily-360-light.png) | [daily-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/daily-360-light.png) |
| Daily (`320×640` Light) | [daily-320-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/daily-320-light.png) | [daily-320-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/daily-320-light.png) |
| Daily (`360×800` Dark Hindi `xlarge`) | [daily-360-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/daily-360-dark-hi-xlarge.png) | [daily-360-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/daily-360-dark-hi-xlarge.png) |
| Quick Add / New Tx (`360×800` Light) | [quick-add-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/quick-add-360-light.png) | [quick-add-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/quick-add-360-light.png) |
| Plan Budgets (`360×800` Light) | [plan-budgets-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/plan-budgets-360-light.png) | [plan-budgets-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/plan-budgets-360-light.png) |
| Stats Summary (`360×800` Light) | [stats-summary-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-summary-360-light.png) | [stats-summary-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-summary-360-light.png) |
| Stats Budget (`360×800` Light) | [stats-budget-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-budget-360-light.png) | [stats-budget-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-budget-360-light.png) |
| Stats Budget (`768×1024` Dark) | [stats-budget-768-dark.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-budget-768-dark.png) | [stats-budget-768-dark.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-budget-768-dark.png) |
| Stats Categories (`360×800` Light) | [stats-categories-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-categories-360-light.png) | [stats-categories-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-categories-360-light.png) |
| Stats Trends (`360×800` Light) | [stats-trends-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-trends-360-light.png) | [stats-trends-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-trends-360-light.png) |
| Stats Net Worth (`360×800` Light) | [stats-net-worth-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-net-worth-360-light.png) | [stats-net-worth-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-net-worth-360-light.png) |
| Stats Forecast (`360×800` Light) | [stats-forecast-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-forecast-360-light.png) | [stats-forecast-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-forecast-360-light.png) |
| Stats Cashback ROI (`360×800` Light) | [stats-cashback-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-cashback-360-light.png) | [stats-cashback-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-cashback-360-light.png) |
| Stats Description (`360×800` Light) | [stats-description-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/stats-description-360-light.png) | [stats-description-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/stats-description-360-light.png) |
| Trash Grouped (`360×800` Light) | [trash-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/before/trash-360-light.png) | [trash-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round4/after/trash-360-light.png) |

**Visual inspection note (pre-existing out-of-scope):** In both `before/daily-320-light.png` and `after/daily-320-light.png`, the fixed `AppHeader` privacy eye button crowds/overlaps the `SANCHAY` wordmark at `320px` width; this is pre-existing from earlier rounds and left untouched outside Round 4 scope.

---

## Automated Verification Results (Post-Final-Edits at `6d76ee3`)

| Check | Scope & Outcome |
|---|---|
| `pnpm typecheck` | Passed (`packages/shared` + `apps/web`, `0` errors) |
| `pnpm --filter @sanchay/web check:i18n` | Passed (`1242` keys in `en.json` and `1242` keys in `hi.json`; `974` statically detected in code) |
| `pnpm lint` | Passed (`packages/shared` + `apps/web`) |
| `pnpm test` | `packages/shared`: `1` file, `9` tests passed (`1.82s`); `apps/web`: `67` files, `388` tests passed (`226.56s`, `0` failed; existing `syncEngine.test.ts` error-path specs print expected stderr logs) |
| `pnpm --filter @sanchay/web exec playwright test --project=chromium --project=mobile-chrome` | `107` passed, `3` skipped, `0` failed (`11.8m`). Exact 3 skipped cases are `chromium` project skips on mobile-only specs (`desktop-sidebar.spec.ts:92` `mobile drawer navigation`, `transactions.spec.ts:237` `narrow phone top header row`, and `transactions.spec.ts:310` `phone header height budget`) — all 3 ran and passed on `mobile-chrome`. |
| `pnpm build` | Passed (`53.09s`) |
| `node scripts/check-bundle-secrets.mjs apps/web/dist` | Passed (`scanned 213 files in apps/web/dist, no service_role secrets found`) |
| `node scripts/measure-bundle.mjs apps/web/dist --check-budget` | Passed (`594.7 KB` raw / `190.7 KB` gzip `<= 200.0 KB` budget: `index` `83.2 KB`, `vendor` `75.3 KB`, `db` `32.1 KB` gzip) |
| `pnpm build:android` & `pnpm sync:android` | Passed (`cap sync android` synced `8` Capacitor plugins; pruned `cordova.js` & `cordova_plugins.js`) |

---

## Supabase Migration Status, Staging Verification & Owner Checklist

> [!IMPORTANT]
> **Production Database Untouched:** [20261217000000_purge_deleted_transactions_and_watermark.sql](file:///c:/Users/ptheg/Desktop/Sanchay/supabase/migrations/20261217000000_purge_deleted_transactions_and_watermark.sql) and [20261217000000_purge_deleted_transactions_and_watermark.down.sql](file:///c:/Users/ptheg/Desktop/Sanchay/supabase/migrations/rollbacks/20261217000000_purge_deleted_transactions_and_watermark.down.sql) were **NOT** executed against any live or production Supabase project.

### Staging Supabase Deployment & Rollback Verification Steps
1. Apply `supabase/migrations/20261217000000_purge_deleted_transactions_and_watermark.sql` in a **staging** Supabase project (`supabase db push` or SQL Editor).
2. Sign in with a test account that has deleted transaction tombstones and verify:
   - Calling `purge_old_deleted_transactions(p_older_than_days := 0, p_batch_limit := 1000)` deletes batches cleanly and returns deleted IDs + any `attachment_paths`.
   - `sync_push` accepts a delete mutation for an already-purged row (`server_seq: null`) without resurrection or constraint errors.
   - A fresh device / cleared browser session calling `sync_pull(..., p_include_deleted := false)` at cursor `0` receives only non-deleted transactions while advancing its cursor.
3. Verify reversibility in staging if needed by running `supabase/migrations/rollbacks/20261217000000_purge_deleted_transactions_and_watermark.down.sql`.

### Owner On-Device Android Verification Checklist
1. Build & install the Android APK via GitHub Actions (`android-build.yml`, since this local environment only checks web assets + `cap sync android`).
2. Verify on a physical phone (`~360px` width):
   - Daily summary strip fits cleanly on 1 compact row with `.glass-bar` hairline dividers and unboxed sticky headers across Daily, Plan, and Stats.
   - Stats sub-screens show compact tabs with horizontal fade masks, no duplicate phone page title, and clean legends (`<= 2` lines on Budget).
   - Quick Add modal and `/transactions/new` show the 1-row scrollable Category strip, collapsed MRU Account strip (`Change` toggle opens full group grid), and level sticky bottom actions above the Android keyboard.
   - Batch-importing and undoing an import produces zero Trash rows or pending cloud tombstones, while manual single deletes can still be restored from Trash and signed-in accounts can trigger `"Empty trash everywhere"` after staging migration deployment.
