# Round 3 UI Fixes Walkthrough & Verification Report

Branch: `ui/mobile-polish`  
Round 3 Task Commits (`1` commit per numbered task): `0cd859d`, `88e364a`, `63e03bf`, `ccef087`, `8f53c41`, `91e76eb`, `b3f1db2`, `3c48a46`, `163e256`, plus this documentation, captures, and final E2E sync commit.

This document summarizes the Round 3 implementation across money color semantics, signed header/summary amounts, typography case and weight cleanup, the 4-tap Quick Add & Transaction Editor overhaul, Home Net Worth hierarchy, desktop/reminder/Settings deduplication, transaction list icons & view tabs, unified bottom sheets, conservative phone surface simplification, and final verification gates.

---

## Summary by Task

### Task 1 — Money Color Semantics & Secondary Text Contrast (`0cd859d`, `27` files changed)
- **Semantic `--color-expense` token:** Defined `--color-expense` in [index.css](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/index.css) (`0 82% 43%` light, `0 82% 65%` dark) and mapped `expense: 'text-expense'` in [Amount.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/Amount.tsx).
- **Cleaned raw money colors & undefined secondary class:** Replaced raw money palette utilities (`rose`, `red`, `emerald`, `green`, `blue-500/600`) and liability `tone="danger"` usages with semantic `text-income` / `text-expense` tokens across 25 source files, and replaced all `text-text-secondary` usages with `text-text-muted`.
- **Tests:** Added [Amount.test.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/__tests__/Amount.test.tsx) and [colorSemanticsGuard.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/__tests__/colorSemanticsGuard.test.ts).

### Task 2 — Signed Day Totals, Summary Strips & Accessible Labels (`88e364a`, `5` files changed)
- **Explicit `+` / `-` signs & screen-reader context:** Added `showSign={true}` and accessible `aria-label` wrappers (`Income`, `Expenses`, `Total`) across [DailyHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/DailyHeader.tsx), [TransactionListScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionListScreen.tsx), and [CalendarScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/calendar/screens/CalendarScreen.tsx).
- **Tests:** Added [dayTotalsSigns.test.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/__tests__/dayTotalsSigns.test.tsx) and E2E assertions in [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts).

### Task 3 — Typography Scale (`>=12px`), Sentence Case & Weight Guard (`63e03bf`, `58` files changed)
- **Cleaned legacy small/loud labels:** Removed sub-12px micro-text, uppercase tracking combinations (`uppercase tracking-*`), and extra heavy-weight headings across 58 files.
- **Static regression guard:** Expanded [typographyGuard.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/__tests__/typographyGuard.test.ts) with strict allowlists (`SMALL_FONT_ALLOWLIST` capped to `Avatar.tsx` `xs` + `NotificationCenter.tsx` dot badge, zero `uppercase + tracking-*`, `UPPERCASE_ALLOWLIST` limited to 2 items, and `HEAVY_FONT_ALLOWLIST` limited to 5 hero slots).

### Task 4 — Quick Add & Full Editor Overhaul (`ccef087`, `15` files changed)
- **90-day ranked quick category chips:** Added `rankQuickCategories` in [suggestions.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/domain/suggestions.ts) and created [QuickCategoryChips.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/QuickCategoryChips.tsx).
- **Streamlined 4-tap entry order & pinned Save bar:** Refactored [AmountSection.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/editor/AmountSection.tsx), [MoreOptionsPanel.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/editor/MoreOptionsPanel.tsx), [useTransactionForm.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/hooks/useTransactionForm.ts), [QuickAddModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/QuickAddModal.tsx), and [TransactionEditorScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionEditorScreen.tsx) to follow `type -> Amount -> Category chips (+All) -> Account -> More details expander -> pinned Save`, persisted `quickAddShowDetails` (`settingsStore` `version: 3`) in [settingsStore.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/stores/settingsStore.ts), added labeled `More` menu actions, and wired `visualViewport` + `footer` inset handling in [Modal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/Modal.tsx) alongside `Keyboard.resize: 'native'` in [capacitor.config.ts](file:///c:/Users/ptheg/Desktop/Sanchay/capacitor.config.ts).
- **Tests:** Added ranking specs in [suggestions.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/domain/__tests__/suggestions.test.ts) and a 4-tap `390px` E2E test in [transactions.spec.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/test/e2e/transactions.spec.ts).

### Task 5 — Home Net Worth Hierarchy & `twMerge` Token Fix (`8f53c41`, `7` files changed)
- **Root-cause fix in `cn()`:** Registered custom font-size utilities (`display`, `hero`, `title`, `heading`, `body`, `label`, `caption`, `money-card`, `money-hero`) in [cn.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/lib/cn.ts) so `tailwind-merge` no longer drops `.text-money-hero` / `.text-display` when paired with `text-text`.
- **Single hero figure hierarchy:** Updated [HomeScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/home/screens/HomeScreen.tsx) so `Total Net Worth` leads with `.text-money-hero`, `30d change` renders as one muted subordinate line below, `Net Savings` & `Safe to Spend` scale down visually, `Liabilities` uses `tone="expense"`, and toggling `hideBalances` (`data-testid="balance-toggle-btn"` in [AppHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/navigation/components/AppHeader.tsx)) produces zero vertical layout shift across `320px`/`360px`/`390px` EN+HI crore (`1,23,45,67,890.45`) viewports.

### Task 6 — Desktop Summary Deduplication, Reminder Chrome & Settings Top (`91e76eb`, `12` files changed)
- **Desktop right-rail deduplication:** Hid the redundant top summary strip at `xl+` (`xl:hidden`, `data-testid="daily-summary-strip"`) in [DailyHeader.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/DailyHeader.tsx) where the `SummaryPanel` already sits on the right column.
- **Slim backup banner + bell indicator:** Extracted [useActiveReminders.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/notifications/hooks/useActiveReminders.ts), narrowed [ReminderBanners.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/notifications/components/ReminderBanners.tsx) to a slim single-line backup banner shown only on `surface="home"` (`surface="list"` passed by [TransactionListScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/screens/TransactionListScreen.tsx)), and surfaced a warning bell dot (`notification-bell-dot`) plus actionable backup row inside [NotificationCenter.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/notifications/components/NotificationCenter.tsx) on non-Home routes.
- **Settings top cleanup:** Replaced the duplicate hero + `BasicSettings` profile card with a single compact profile bar + `Edit Profile` button and added a right-edge horizontal scroll fade/chevron hint (`settings-tabs-scroll-hint`) on the mobile tab strip in [SettingsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/screens/SettingsScreen.tsx) and [BasicSettings.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/components/BasicSettings.tsx).

### Task 7 — Transaction Row Icons, Neutral Transfers & View Tabs (`b3f1db2`, `4` files changed)
- **Category hues & 36px tiles:** Updated [CategoryIcon.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/CategoryIcon.tsx) (`deriveCategoryColor`) to preserve explicit hex colors for both expense and income categories while deriving deterministic fallback hues from category `id`/`name`, and sized row icons in [TransactionRow.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/TransactionRow.tsx) to `w-9 h-9` inside `min-h-[64px]` rows.
- **Neutral Transfer treatment & calmer tabs:** Replaced amber transfer styling in `CategoryIcon` (`kind="transfer"`) and `TransactionRow` (`transaction-transfer-icon`) with neutral slate styling (`bg-slate-500/12 border-slate-500/25`), and softened active tab chrome in [ActivityViewTabs.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/ActivityViewTabs.tsx).
- **Tests:** Added category hue preservation and neutral transfer icon tests in [TransactionRow.test.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/__tests__/TransactionRow.test.tsx).

### Task 8 — Unified Bottom Sheets & Pinned Action Bars (`3c48a46`, `17` files changed)
- **Shared sheet primitive & footer chrome:** Created [BottomSheet.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/BottomSheet.tsx) (`BottomSheet`, `SheetFooterActions`) exported from [ui/index.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/index.ts) atop [Modal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/Modal.tsx) (consistent drag handle, left title + 44x44 right close button, pinned safe-area footer, keyboard viewport inset, focus trap, and `useBackClose` stack).
- **Migrated hand-rolled overlay & form footers:** Rebuilt [BanAppealModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/auth/components/BanAppealModal.tsx) onto `BottomSheet` (removing it from [colorSemanticsGuard.test.ts](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/__tests__/colorSemanticsGuard.test.ts)), and moved Cancel/Confirm/Save rows into pinned `footer` slots across [ConfirmDialog.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/ConfirmDialog.tsx), [TransactionFilterModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/TransactionFilterModal.tsx), [AccountFormModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/accounts/components/AccountFormModal.tsx), [CategoryFormModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/categories/components/CategoryFormModal.tsx), [BulkEditModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/BulkEditModal.tsx), [BillsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/bills/screens/BillsScreen.tsx), [BudgetsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/budgets/screens/BudgetsScreen.tsx), and [GoalsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/goals/screens/GoalsScreen.tsx).
- **Intentionally distinct overlays kept as specialized views:** Left-edge navigation drawer in [DesktopSidebar.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/navigation/components/DesktopSidebar.tsx), top-anchored [CommandPalette.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/CommandPalette.tsx), full-screen lock screen [AppLockModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/auth/components/AppLockModal.tsx), and full-bleed dark media viewer [ReceiptLightboxModal.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/transactions/components/ReceiptLightboxModal.tsx).
- **Tests:** Extended [Modal.test.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/ui/__tests__/Modal.test.tsx) for `BottomSheet` close-button dimensions, Escape handling, and `form={id}` submission from the pinned footer.

### Task 9 — Conservative Phone Surface Cleanup (`163e256`, `8` files changed)
- **Removed nested inner card boxes on phones (`< sm`):** Replaced boxed inner containers inside outer `<Card>` shells with clean hairline separators on `<640px` while retaining `sm:` boxed desktop/tablet layouts across [HomeScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/home/screens/HomeScreen.tsx), [LoansScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/loans/screens/LoansScreen.tsx), [SettingsScreen.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/screens/SettingsScreen.tsx), [BasicSettings.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/components/BasicSettings.tsx), [AdvancedSettings.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/components/AdvancedSettings.tsx), [SecuritySettings.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/components/SecuritySettings.tsx), and [DataBackupSettings.tsx](file:///c:/Users/ptheg/Desktop/Sanchay/apps/web/src/features/settings/components/DataBackupSettings.tsx).

---

## Performance & Layout Measurements (`390×844` & `412×915`)

### 6,500-Row Daily List Scroll Smoothness (`24` Scroll Frames, `390×844`, 4× CPU Throttle)
| Profile | `avgFrameMs` BEFORE | `p95FrameMs` BEFORE | `maxFrameMs` BEFORE | `avgFrameMs` AFTER | `p95FrameMs` AFTER | `maxFrameMs` AFTER |
|---|---:|---:|---:|---:|---:|---:|
| Glass ON (`45%`, `20px` blur, `subtle`) | `71.8 ms` | `216.0 ms` | `220.8 ms` | `101.3 ms` | `224.1 ms` | `285.6 ms` |
| Glass OFF (disabled) | `105.3 ms` | `204.1 ms` | `244.3 ms` | `66.4 ms` | `122.2 ms` | `138.2 ms` |

### `412×915` Horizontal Overflow Check
Checked `/home`, `/transactions`, `/accounts`, `/budgets`, `/bills`, `/goals`, `/loans`, and `/settings`: **`0 px` horizontal overflow** across all 8 routes in both BEFORE and AFTER runs.

---

## Visual Captures (`docs/ui/screenshots-round3/`)

| Screen / Condition | Before | After |
|---|---|---|
| Home (`390×844` Light) | [home-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/home-390-light.png) | [home-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/home-390-light.png) |
| Daily (`390×844` Light) | [daily-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/daily-390-light.png) | [daily-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/daily-390-light.png) |
| Quick Add (`390×844` Light) | [quick-add-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/quick-add-390-light.png) | [quick-add-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/quick-add-390-light.png) |
| Accounts (`390×844` Light) | [accounts-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/accounts-390-light.png) | [accounts-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/accounts-390-light.png) |
| Budgets (`390×844` Light) | [budgets-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/budgets-390-light.png) | [budgets-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/budgets-390-light.png) |
| Bills (`390×844` Light) | [bills-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/bills-390-light.png) | [bills-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/bills-390-light.png) |
| Goals (`390×844` Light) | [goals-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/goals-390-light.png) | [goals-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/goals-390-light.png) |
| Loans (`390×844` Light) | [loans-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/loans-390-light.png) | [loans-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/loans-390-light.png) |
| Settings Top (`390×844` Light) | [settings-top-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/settings-top-390-light.png) | [settings-top-390-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/settings-top-390-light.png) |
| Home (`360×800` Light) | [home-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/home-360-light.png) | [home-360-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/home-360-light.png) |
| Home (`320×640` Dark Hindi `xlarge`) | [home-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/home-320-dark-hi-xlarge.png) | [home-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/home-320-dark-hi-xlarge.png) |
| Daily (`320×640` Dark Hindi `xlarge`) | [daily-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/daily-320-dark-hi-xlarge.png) | [daily-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/daily-320-dark-hi-xlarge.png) |
| Accounts (`320×640` Dark Hindi `xlarge`) | [accounts-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/accounts-320-dark-hi-xlarge.png) | [accounts-320-dark-hi-xlarge.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/accounts-320-dark-hi-xlarge.png) |
| Daily Tablet (`768×1024` Dark) | [daily-768-dark.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/daily-768-dark.png) | [daily-768-dark.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/daily-768-dark.png) |
| Daily Desktop (`1280×800` Light) | [daily-1280-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/before/daily-1280-light.png) | [daily-1280-light.png](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots-round3/after/daily-1280-light.png) |

---

## Automated Verification Results (Post-Final-Edits)

| Check | Scope & Outcome |
|---|---|
| `pnpm typecheck` | Passed across `packages/shared` and `apps/web` (`0` errors) |
| `pnpm --filter @sanchay/web check:i18n` | Passed (`1226` keys in `en.json` and `1226` keys in `hi.json`; `960` keys detected in code) |
| `pnpm lint` | Passed across `packages/shared` and `apps/web` (`0` errors, `0` warnings) |
| `pnpm test` | `packages/shared`: `1` file, `9` tests passed; `apps/web`: `67` files, `380` tests passed (`0` failed; includes `Amount.test.tsx`, `colorSemanticsGuard.test.ts`, `dayTotalsSigns.test.tsx`, `typographyGuard.test.ts`, `suggestions.test.ts`, `reminderBanners.test.tsx`, `TransactionRow.test.tsx`, `Modal.test.tsx`) |
| `pnpm --filter @sanchay/web exec playwright test --project=chromium --project=mobile-chrome` | `99` passed, `3` skipped (viewport/project-specific skip guards), `0` failed across all `chromium` + `mobile-chrome` E2E suites |
| `pnpm build` | Passed (`tsc --noEmit && vite build`) |
| `node scripts/check-bundle-secrets.mjs apps/web/dist` | Passed (`213` files scanned, `0` `service_role` secrets found) |
| `node scripts/measure-bundle.mjs apps/web/dist --check-budget` | Passed (`588.7 KB` raw / `189.0 KB` gzip <= `200.0 KB` budget: `index 81.5 KB`, `vendor 75.3 KB`, `db 32.1 KB` gzip) |
| `pnpm build:android` & `pnpm sync:android` | Passed (`cap sync android` synced 8 plugins in `10.514s`; pruned `cordova.js` & `cordova_plugins.js`) |

---

## Environment Gap & Manual Android Device Checklist

- **Local Gradle / APK Build Not Run:** This Windows environment has JDK `11` and no `ANDROID_HOME` / `ANDROID_SDK_ROOT` configured, so `./gradlew assembleDebug` / signed `.apk` compilation (requiring Java 21 + Android SDK) must run in GitHub Actions ([android-build.yml](file:///c:/Users/ptheg/Desktop/Sanchay/.github/workflows/android-build.yml)).
- **Owner On-Device Android Verification Checklist:**
  1. Download and install the CI-built Android APK via ADB and confirm clean launch with `0` uncaught Capacitor/WebView errors in `adb logcat`.
  2. Tap `+` (`Quick Add`) and confirm the soft keyboard (`Keyboard.resize: 'native'`) opens cleanly above the pinned `Cancel | Save & New | Save` footer with zero overlap and quick 4-tap entry.
  3. On `Home`, verify the single dominant Net Worth hero figure, 1-line `Scheduled backup due` bar (`Back up` -> `/export`), and bell warning dot when navigating to `Daily`.
  4. Open modals (`New Account`, `Filter Transactions`, `New Recurring Rule`, `Ban Appeal`), confirm uniform drag handles, `44x44` close buttons, pinned action footers, and clean dismissal via Android hardware Back (`useBackClose`).
  5. Open `Settings`, verify the single top Profile bar (`Edit Profile`), horizontal tab scroll cue, and unboxed clean rows on phones.
