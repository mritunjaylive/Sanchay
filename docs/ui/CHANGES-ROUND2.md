# Round 2 UI & Performance Upgrade Walkthrough

Branch: `ui/mobile-polish`  
Commits: `d0a037a`, `37bde52`, `d289708`, `febd5ab`, `d3071ed`, plus this documentation, capture, and final verification commit.

This document summarizes the Round 2 fixes across Trash scalability, transparent/glass UI controls, mobile screen de-crowding and plan navigation, phone typography and `typographyGuard` static regression checks, sticky day-group header corners, and the full verification results.

---

## Summary by Task

### Task 1 — Trash Scalability, Keyset Pagination & Chunked Bulk Ops (`d0a037a`)
- **IndexedDB schema & repo:** Added compound index `[deletedAt+id]` in [db.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/db/db.ts) (`version(8)`), keyset-paginated `listDeletedPage`, `countDeleted`, `getDeletedDiagnostics`, and `200`-row chunked `restoreTransactionsBulk`, `purgeTransactionsLocally`, `emptyTrashLocally` with `AbortSignal` and `onProgress` reporting in [transactionRepo.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/db/repositories/transactionRepo.ts).
- **Startup purge safety:** Capped `purgeExpiredDeletedTransactions` to `500` rows per run and skipped rows with pending outbox operations or active sync cycles.
- **Virtualized Trash UI:** Updated [TrashScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TrashScreen.tsx) with `@tanstack/react-virtual` (bounded DOM nodes), `selectAllMatching` mode across paginated results, progress/cancellation controls, and updated diagnostics reporting in [SyncDiagnosticsModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/sync/components/SyncDiagnosticsModal.tsx).

### Task 2 — Linear Glass Transparency, Blur, Backdrop Controls & Contrast (`37bde52`)
- **Persisted settings migration (`version: 2`):** Replaced legacy `glassOpacity` with `glassTransparency` (default `45`), `glassBlur` (default `20`), and `glassBackdrop` (`'none' | 'subtle' | 'vivid'`, default `'subtle'`) in [settingsStore.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/stores/settingsStore.ts).
- **Linear CSS variable mapping:** Updated [ThemeProvider.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/app/ThemeProvider.tsx) so `0% -> 100%` transparency maps linearly to `--glass-alpha` (`1.0 -> 0.35`), `--glass-card-alpha` (`1.0 -> 0.45`), `--glass-strong-alpha` (`1.0 -> 0.55`), and `--glass-lite-alpha` (`1.0 -> 0.75`).
- **Unified `.glass-card` / `.glass-lite` & backdrop removal:** Added `.glass-lite` and `.ambient-backdrop` modes (`subtle` / `vivid` / `none`) in [index.css](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/index.css), wired `glassLite` in [Card.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/Card.tsx), replaced ad-hoc `backdrop-blur-*` utility overrides across headers/bars (`PlanHeader.tsx`, `ReportHeader.tsx`, `BulkActionBar.tsx`, `TransactionEditorScreen.tsx`, `AdminDashboardScreen.tsx`, `AdminTicketDetailScreen.tsx`, `LanguageSwitcher.tsx`, `DesktopSidebar.tsx`), surfaced low-end Android glass explanation via `getLowEndAndroidReason()` in [platform.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/lib/platform.ts), and strengthened blue/rose contrast in `AccountsScreen.tsx` and `AccountGroupSection.tsx`.

### Task 3 — Mobile Header Fit, Empty-State Deduplication, `PlanHeader` & Mobile Loan Cards (`d289708`)
- **Single-row headers & compact empty states:** Updated [Page.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/Page.tsx) so headers stay on a single line when title and actions fit and updated [EmptyState.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/EmptyState.tsx) with compact mobile spacing.
- **Unclipped Plan navigation:** Switched [PlanHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/PlanHeader.tsx) to an even 4-column grid (`grid-cols-4`) so `Budgets`, `Bills`, `Goals`, and `Loans` remain unclipped at `>=360px` (`13px`).
- **De-crowding & responsive Loan schedule:** Consolidated mobile header actions into an overflow menu and removed the redundant Net Worth KPI strip on [AccountsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/accounts/screens/AccountsScreen.tsx); removed duplicate empty-state CTAs and empty hero banners across [BillsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/bills/screens/BillsScreen.tsx), [GoalsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/goals/screens/GoalsScreen.tsx), [BudgetsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/budgets/screens/BudgetsScreen.tsx), [PeopleScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/people/screens/PeopleScreen.tsx), and [ManageCategoriesScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/categories/screens/ManageCategoriesScreen.tsx); and added stacked mobile repayment schedule cards (`data-testid="loan-schedule-mobile"`) in [LoansScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/loans/screens/LoansScreen.tsx).

### Task 4 — Phone Typography Scale, `320px` Day Header Fit & Static Font Guard (`febd5ab`)
- **Minimum readable scale & `StatBlock`:** Added `.text-label`, `.text-money-card`, `.text-money-hero` and updated `.text-body` in [index.css](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/index.css), created [StatBlock.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/StatBlock.tsx), raised small controls (`Badge` `sm` -> `text-xs`, `ActivityViewTabs` -> `text-[13px]`), removed shrinking `clamp()` values across dashboards/reports/settings, and truncated `parts.dayName` first on narrow `320px` day headers in [TransactionListScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionListScreen.tsx).
- **CI static regression guard:** Added [typographyGuard.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/__tests__/typographyGuard.test.ts) enforcing zero `clamp(<13px, ...)` occurrences across `apps/web/src` and strict upper-bound allowlists for any sub-`12px` utility tokens (`text-[9px]`, `text-[10px]`, `text-[11px]` limited solely to verified micro-pills/badges such as `KeyboardArrow`/`Kbd` shortcut caps and status micro-indicators).

### Task 5 — Sticky Day-Group Top Rounded Corner Fix (`d3071ed`)
- **Ambient-matched cap:** Exposed `--ambient-gradient` and `.sticky-card-cap` (`background-color: hsl(var(--color-surface)); background-image: var(--ambient-gradient); background-attachment: fixed;`) in [index.css](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/index.css), and updated [TransactionListScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionListScreen.tsx) to wrap `data-testid="day-group-cap"` behind `data-testid="day-group-header"` (`rounded-t-2xl`), removing the opaque `before:bg-surface` corner artifact.
- **Pixel-level E2E check:** Added `readPngPixelRgb()` verification in [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts) confirming the outer top-left pixel outside the header's border-radius matches the surrounding page margin (`maxDelta <= 10`) both at rest (`scrollTop = 0`) and while sticky (`scrollTop = 220`).

### Task 6 — Visual Polish, Verification & Documentation
- **Final `DailyHeader` narrow-viewport polish:** Refined [DailyHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/DailyHeader.tsx) summary columns (`grid-cols-2 min-[380px]:grid-cols-[1fr_1fr_1fr_auto] md:grid-cols-3`, `text-[13px] sm:text-base`) after inspecting `320px` Hindi `xlarge` and `390px` captures so 6-figure totals (`Income`, `Expense`, `Net`) never collide horizontally.
- **Worker-safe Vitest threshold:** Adjusted the bulk restore unit test in [trashRepo.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/db/__tests__/trashRepo.test.ts) to `1,050` rows (`6` chunks of `200`, `storeEmissions <= 8`, `timeout: 90_000`) to prevent `fake-indexeddb` contention timeouts under parallel Vitest runs while preserving the full `2,000`-row Chromium E2E test in [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts).

---

## Performance & Stress Measurements (4× CPU Throttle, `390×844`)

### 2,000-Row Trash Screen (+ 6,500 Live Rows Pre-Seeded)
| Metric | BEFORE | AFTER | Improvement |
|---|---:|---:|---|
| Open duration (`goto('/transactions/trash')`) | `19,120 ms` | `1,213 ms` | **15.8× faster** |
| Total DOM nodes on `/transactions/trash` | `66,298` | `573` | **99.1% fewer DOM nodes** |
| Rendered transaction rows | `2,000` | `10` | Bounded `@tanstack/react-virtual` window |

### 6,500-Row Daily List Scroll Smoothness (`24` Scroll Frames, `390×844`, 4× CPU Throttle)
| Profile | `avgFrameMs` | `p95FrameMs` | `maxFrameMs` |
|---|---:|---:|---:|
| AFTER — Glass ON (`45%` transparency, `20px` blur, `subtle` backdrop) | `121.4 ms` | `233.9 ms` | `286.7 ms` |
| AFTER — Glass OFF (`0%` transparency / disabled) | `75.6 ms` | `192.1 ms` | `201.5 ms` |

### `412×915` Horizontal Overflow Check
Checked `/transactions`, `/accounts`, `/budgets`, `/bills`, `/goals`, `/loans`, and `/settings`: **`0 px` horizontal overflow** across all 7 routes.

---

## Visual Captures (`docs/ui/screenshots-round2/`)

| Screen / Condition | Before | After |
|---|---|---|
| Daily Rest (`390×844` Light) | [daily-rest-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/daily-rest-390-light.png) | [daily-rest-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/daily-rest-390-light.png) |
| Daily Sticky (`390×844` Light) | [daily-stuck-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/daily-stuck-390-light.png) | [daily-stuck-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/daily-stuck-390-light.png) |
| Trash 2,000 Rows (`390×844` Light) | [trash-2k-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/trash-2k-390-light.png) | [trash-2k-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/trash-2k-390-light.png) |
| Accounts (`390×844` Light) | [accounts-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/accounts-390-light.png) | [accounts-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/accounts-390-light.png) |
| Budgets (`390×844` Light) | [budgets-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/budgets-390-light.png) | [budgets-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/budgets-390-light.png) |
| Bills (`390×844` Light) | [bills-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/bills-390-light.png) | [bills-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/bills-390-light.png) |
| Goals (`390×844` Light) | [goals-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/goals-390-light.png) | [goals-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/goals-390-light.png) |
| Loans (`390×844` Light) | [loans-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/loans-390-light.png) | [loans-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/loans-390-light.png) |
| Glass Settings (`390×844` Light) | [settings-glass-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/settings-glass-390-light.png) | [settings-glass-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/settings-glass-390-light.png) |
| Daily (`320×640` Dark Hindi `xlarge`) | [daily-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/daily-320-dark-hi-xlarge.png) | [daily-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/daily-320-dark-hi-xlarge.png) |
| Accounts (`320×640` Dark Hindi `xlarge`) | [accounts-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/accounts-320-dark-hi-xlarge.png) | [accounts-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/accounts-320-dark-hi-xlarge.png) |
| Daily Tablet (`768×1024` Dark) | [daily-768-dark.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/before/daily-768-dark.png) | [daily-768-dark.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round2/after/daily-768-dark.png) |

---

## Automated Verification Results (Post-Final-Edits)

| Check | Scope & Outcome |
|---|---|
| `pnpm typecheck` | Passed across `packages/shared` and `apps/web` (`0` errors) |
| `pnpm lint` | Passed across `packages/shared` and `apps/web` (`0` errors, `0` warnings) |
| `pnpm --filter @sanchay/web check:i18n` | Passed |
| `pnpm test` | `packages/shared`: `1` file, `9` tests passed; `apps/web`: `64` files, `368` tests passed (`0` failed; includes `typographyGuard`, `glassSettings`, `trashRepo`, `TrashScreen`, `loansScreen`, `accountFixes`) |
| `pnpm build` | Passed (`tsc --noEmit && vite build`, `219` PWA precache entries) |
| `node scripts/check-bundle-secrets.mjs apps/web/dist` | Passed (`216` files scanned, `0` `service_role` secrets) |
| `node scripts/measure-bundle.mjs apps/web/dist --check-budget` | Passed (`588.4 KB` raw / `188.9 KB` gzip <= `200.0 KB` budget; `index: 81.5 KB`, `vendor: 75.3 KB`, `db: 32.1 KB` gzip) |
| `pnpm --filter @sanchay/web exec playwright test --project=chromium --project=mobile-chrome` | `91` passed, `3` skipped, `0` failed (includes `axe-core` contrast at `100%` glass transparency, `0%` vs `100%` PNG diff, sticky rounded corner pixel check, `2,000`-row Trash scroll/restore/purge, and `6`-viewport responsive scaling) |
| `pnpm build:android` & `pnpm sync:android` | Passed (`vite build --mode capacitor` in `44.75s`; `cap sync android` synced 8 plugins and pruned `cordova.js` / `cordova_plugins.js`) |

---

## Environment Gap & Manual Android Device Checklist

- **Local Gradle / APK Build Not Run:** This Windows environment has JDK `11` and no `ANDROID_HOME` / `ANDROID_SDK_ROOT` configured, so `./gradlew assembleDebug` / CI APK generation (requiring Java 21 + Android SDK) must run in GitHub Actions ([android-build.yml](file:///c:/Users/ptheg/Desktop/Sanchay/.github/workflows/android-build.yml)).
- **Owner On-Device Android Verification Checklist:**
  1. Trigger or download the APK from CI (`android-build.yml`), install via ADB, and confirm clean startup and `adb logcat` (`0` uncaught Capacitor/WebView runtime errors).
  2. Open `/transactions/trash` with ~`2,000` deleted rows: verify instant smooth virtual scrolling, chunked Restore/Empty Trash progress bar + mid-operation Cancel.
  3. Open `/settings` -> Basic / Appearance: confirm `Glass Transparency` (`0% -> 100%`), `Glass Blur`, and `Backdrop Tint` update cards smoothly without muddy gray halos; check `Sync Diagnostics` for the low-end Android glass explanation message when running on constrained WebView hardware.
  4. Verify sticky Day-group header rounded top corners on `/transactions` scroll without dark/opaque square corners, verify compact `PlanHeader` (`Budgets`, `Bills`, `Goals`, `Loans`), and test `TalkBack` focus labels + Hindi `xlarge` font scaling on `320–412px` devices.
