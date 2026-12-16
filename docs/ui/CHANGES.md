# UI & Mobile Navigation Fixes Walkthrough (`ui/mobile-polish`)

Branched from `main` / `perf/dexie-load-time` (`735b1d1`). All 11 tasks were committed individually (`4610ab2` through `9b870be`) while preserving Dexie performance optimizations (`transactionStore`, Daily windowing, virtualization, `homeSummaryCache`, R8/resource shrinking).

---

## Commit Summary & Changes by Task

### Task 1 (`4610ab2`) — Phone Transactions Top Bar Single-Row Layout
- **Root Cause:** In `DailyHeader.tsx`, the outer header action group wrapped onto a second line on 360px/320px viewports because `flex-wrap` allowed `[picker]` + explicit `min-w-[44px] min-h-[44px]` action buttons to exceed `328px` content width.
- **Fix:** Wrapped the month picker and action buttons in `data-testid="daily-top-row"` (`flex flex-nowrap items-center justify-between gap-1.5 w-full min-w-0 md:contents`), kept visual icons at `w-8 h-8` while preserving full `44×44px` tap targets via `before:-inset-1.5`, and truncated the month/year button cleanly. Added Playwright assertions at `360×800` and `320×568` (Hindi + `xlarge` font scale).

### Task 2 (`d8df014`) — Compact Phone Sticky Header, Filter Presets Modal & Overflow Menu
- **Changes:** Compacted `DailyHeader.tsx` (~52px mobile summary strip with `Month`/`Today` quick toggle, added `ChevronDown` on picker, active filter count badge, and `< lg` overflow menu modal with Bookmarks, Select, Export CSV, Duplicate Scanner, Recently deleted, and record count). Removed duplicate `month-jump-bar`. Moved quick date preset chips inside `TransactionFilterModal` on `< md`, switched container from `space-y-*` to `flex flex-col gap-*` so hidden bars add zero vertical spacing, and reduced `ActivityViewTabs` phone height.

### Task 3 (`839c056`) — Rounded Day Group Cards on Mobile & Tablet
- **Changes:** Removed full-bleed `-mx-4 sm:mx-0 rounded-none` overrides on both the `virtualGroups` day cards and `monthlyRollups` `Card` in `TransactionListScreen.tsx`. Applied `rounded-t-2xl` (with a `before:bg-surface` corner mask so scrolling rows do not peek at corners behind sticky headers), `rounded-b-2xl overflow-hidden` on rows containers (keeping swipe reveal clipping), and `pb-2.5` gap between groups.

### Task 4 (`00f38e9`) — "Recently deleted" Trash (`/transactions/trash`) & Local Retention
- **Phase A (Implemented):**
  - Added indexed soft-delete queries (`listDeleted()` via `deletedAt` index), `restoreTransactionsBulk()`, `purgeTransactionsLocally()`, `emptyTrashLocally()`, `purgeExpiredDeletedTransactions(90)`, and daily throttled cleanup `runDailyTrashCleanupIfDue(90)` invoked on idle after first paint in `App.tsx`.
  - Built `TrashScreen.tsx` with 90-day retention note, clear local-vs-cloud tombstone explanation, multi-select bulk restore/purge, "Empty Trash", and a fallback active-account modal when restoring transactions whose original account was deleted (deleted categories automatically restore as Uncategorized).
  - Accessible via Transactions overflow menu / desktop icon button, Settings -> Data & Sync, and Command Palette.
- **Phase B (Design Note Only):** See [TRASH-PHASE-B.md](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/TRASH-PHASE-B.md) for the proposed Supabase `purge_old_deleted_transactions(cutoff timestamptz)` RPC, RLS scoping, and `reset_required` pull cursor handling.

### Task 5 (`3465de1`) — Native Android Back Button Behavior & Exit Guard
- **Root Cause:** `useNativeBackButton.ts` treated every root tab identically (`minimizeApp()` on first Back from Accounts/Budget/Stats, bypassing Start Screen) and fell back to minimizing on cold-launched deep links (`canGoBack = false`). Checking raw `window.history.length > 1` also risked false positives across SPA auth transitions.
- **Fix & Design Decision:**
  - Updated `handleNativeBackPress` in `useNativeBackButton.ts` with 4 clear tiers: (1) close open overlays LIFO via `useBackClose`; (2) non-root route: `navigate(-1)` when `history.state.idx > 0`, otherwise `navigate('/', { replace: true })`; (3) non-start root tab (`/accounts`, `/budgets`, `/reports/summary`, `/home` when start is `daily`, etc.): return to `/` (`replace: true`); (4) start screen (`isStartScreenPath`): first press arms a shared `2000ms` window (`backExitArm.ts`, shared with PWA `useBackExitGuard.tsx`) and shows `"Press back again to exit"`, and second press within 2s calls `App.exitApp()`.
  - Chose explicit `App.exitApp()` on confirmed double-press (matching the toast message rather than leaving the user confused by an immediate `minimizeApp()`), while keeping `<NavLink replace>` on `MobileBottomNavigation.tsx` so switching dock tabs never inflates the back stack. Also verified `@capacitor/app` `AppPlugin.java` uses AndroidX `OnBackPressedCallback` safely with `targetSdkVersion = 37`.

### Task 6 (`432f527`) — Configurable Glassmorphism with Contrast Floor & Fallbacks
- **Changes:** Added `glassEnabled` (default `!isLowEndAndroidDevice()`), `glassOpacity` (`0–100`, default `70`), `glassBlur` (`0–40 px`, default `20`), and `resetGlass()` in `settingsStore.ts` + `BasicSettings.tsx` (ARIA sliders, switch, live preview, readability note). `ThemeProvider.tsx` writes `--glass-alpha` (`0.72–0.96`), `--glass-card-alpha` (`0.64–0.92`), `--glass-strong-alpha` (`0.82–0.97`), `--glass-blur`, and `data-glass` on `<html>`, enforcing WCAG AA `>= 4.5:1` contrast even at `0%` slider stop.
- Applied `.glass` / `.glass-strong` / `.glass-card` and `.ambient-backdrop` across bottom dock, `AppHeader`, `DesktopSidebar` mobile drawer, `DailyHeader`, `Modal`, `Toast`, and hero `Card`s—never on virtualized `TransactionRow` items. Added solid fallbacks for `[data-glass='off']`, `@supports not (backdrop-filter)`, `@media (prefers-reduced-transparency: reduce)`, and `@media (prefers-contrast: more)`.

### Task 7 (`a1d198c`) — Mobile Drawer Deduplication & Reachability Audit
- **Changes:** Added `useMediaQuery` (`MOBILE_DOCK_MEDIA_QUERY = '(max-width: 767px)'`). Below `md` (`< 768px`), the slide-over drawer hides the 4 dock tabs (`Daily`, `Stats`, `Budget`, `Accounts`), labels the top section `Overview` (`Home`, `People & IOUs`), and surfaces `Categories`, `Import Data`, `Recently deleted`, and `Help & Support` under `Tools` alongside `Export` and `Settings`. On tablet (`768–1023px`) where the bottom dock is hidden, the drawer keeps full `Workspace` + `Tools` links untouched.

### Task 8 (`cf84eed`) — Mobile Drawer "Home" First-Tap Fix & Header Affordance
- **Root Cause:** Reproducing `/accounts -> Home` in `mobile-chrome` showed an immediate redirect to `/transactions`: `HomeScreen.tsx` retained a legacy `useEffect` that checked `sessionStorage.getItem('sanchay_start_applied')` and redirected `/home` to `/transactions` whenever `startScreen === 'daily'`, which already happens at `/` via `<StartScreenIndex />` in `router.tsx`. Only a second tap worked once `sanchay_start_applied` had been set. In addition, closing `useBackClose` overlays simultaneously with navigation left a `overlayCloseSentinel` entry or could race async `window.history.back()`.
- **Fix:** Removed the obsolete start-screen redirect from `HomeScreen.tsx`, added `markNavigationOverlayClose()` + `pushedHref` guard in `useBackClose.ts`, and made `DesktopSidebar.tsx` drawer links replace the active overlay sentinel cleanly so Back after drawer navigation returns in 1 step. Improved `AppHeader.tsx` brand button hover/active feedback and dynamic start tooltip (`nav.goToStart`).

### Task 9 (`08dbda8`) — Move Support Tickets Out of Settings into `/help`
- **Changes:** Moved `HelpSupportSection` to `features/help/components/SupportTickets.tsx` and mounted it inside a `Support & Tickets` tab on `HelpScreen.tsx` (`?tab=support`). Removed the duplicate `help` tab from `SettingsScreen.tsx`, added `/settings?tab=help` -> `/help?tab=support` redirect, and added a concise `"Help & Guide"` link card inside Settings `About`.

### Task 10 (`18c9782`) — Scrub Internal Tech Stack Copy
- **Changes:** Removed internal implementation names (`Dexie`, `IndexedDB`, `Supabase`, `React`, `TypeScript`) from user-facing strings in `HelpScreen.tsx`, `SettingsScreen.tsx`, `SecuritySettings.tsx`, `en.json`, and `hi.json`, replacing them with plain language while preserving the honest unencrypted on-device storage disclosure for local PIN privacy lock. Added regression test in `helpAndAbout.test.tsx`.

### Task 11 (`9b870be`) — Final UI Polish
- **Changes:** Unified positive/income colors from `text-blue-500` to `text-income` / `border-income` across `DailyHeader`, `TransactionListScreen` (Monthly/Yearly), `CalendarScreen`, `CategoriesScreen`, `DescriptionReportScreen`, `TransactionEditorScreen`, `QuickAddModal`, and `AmountSection`; aligned Transactions loading skeleton with rounded day cards; added accessible `aria-label` prefixes + `320px` truncation on day header totals; added `lightTap()` haptics on mobile dock tabs; included `lastSyncAt` metadata & non-jumping width/tabular layout on `SyncStatusBadge`; moved tablet `DailyHeader` secondary action buttons (`Bookmarks`, `Select`, `Export`, `Trash`) into `More` below `lg` (`1024px`) and hid the header breadcrumb below `lg` so `768px` tablet viewports have zero right-edge clipping.

---

## Performance & Scroll Smoothness (6,500 Transactions, 4× CPU Throttle, `390×844`)

Measured on production `dist-perf` builds using `capture-ui.mjs`:

| Run | Frames | Avg Frame (ms) | Max Frame (ms) | Approx FPS | Frames > 32ms |
|---|---:|---:|---:|---:|---:|
| **Baseline (`before`, pre-changes)** | 46 | 67.7 ms | 283.1 ms | 14.8 fps | 28 |
| **Task 6 (`glassEnabled: true`, `70%` / `20px`)** | 42 | 92.2 ms | 231.5 ms | 10.8 fps | 32 |
| **Task 6 (`glassEnabled: false`, solid)** | 42 | 80.3 ms | 228.1 ms | 12.5 fps | 32 |
| **Final (`after`, Task 11 complete, glass ON)** | 42 | 62.9 ms | 155.3 ms | 15.9 fps | 33 |

Note: Glass effects are intentionally omitted on virtualized `TransactionRow` items and disabled by default (`!isLowEndAndroidDevice()`) on low-end Android devices.

---

## Visual Verification (Before vs. After Screenshots)

All captures live under `docs/ui/screenshots/before/` and `docs/ui/screenshots/after/`:

- **360×800 Light English (`Transactions`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/tx-360-light-en.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/tx-360-light-en.png)
- **360×800 Dark Hindi (`Transactions`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/tx-360-dark-hi.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/tx-360-dark-hi.png)
- **390×844 Light (`Transactions`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/tx-390-light.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/tx-390-light.png)
- **390×844 Dark (`Transactions`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/tx-390-dark.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/tx-390-dark.png)
- **390×844 Light (`Home`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/home-390-light.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/home-390-light.png)
- **390×844 Light (`Mobile Drawer`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/drawer-390-light.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/drawer-390-light.png)
- **390×844 Light (`Settings`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/settings-390-light.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/settings-390-light.png)
- **768×1024 Tablet (`Transactions`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/tx-768-light.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/tx-768-light.png)
- **1280×800 Desktop (`Transactions`):** [before](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/before/tx-1280-light.png) vs [after](file:///c:/Users/ptheg/Desktop/Sanchay/docs/ui/screenshots/after/tx-1280-light.png)

---

## Remaining Notes & Unverified Manual Hardware Checks
- Physical Android APK installation & hardware Back gesture verification on an Android 15/16+ device could not be executed in this headless Windows environment; back-button state machine transitions are covered by `useNativeBackButton.test.ts`.
