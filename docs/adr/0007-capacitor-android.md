# ADR 0007: Capacitor Native Android Wrapper Architecture

## Context

Sanchay is an offline-first personal finance web application (`apps/web`) built on React, Vite, Dexie/IndexedDB, and Supabase Cloud Sync. Android users increasingly benefit from Play Store distribution and native OS integrations that cannot run reliably inside a browser PWA alone:

1. Background capture of UPI/bank debit/credit notifications without manual SMS paste.
2. Native Android Home Screen quick-add widget launching straight into expense entry.
3. Reliable offline local notifications (daily expense reminders, bill due alerts, loan EMI nudges) without Web Push service worker waking restrictions.

## Decision

Wrap the compiled `apps/web/dist` static bundle with **Capacitor** (`@capacitor/core` + `@capacitor/android`) under a dedicated `apps/android` (or root `android/`) native shell while keeping all financial domain logic (`apps/web/src/domain/`) 100% pure and browser-agnostic.

### 1. Runtime Isolation & Platform Adapters (`apps/web/src/lib/platform.ts`)

- All browser-only hooks are routed through `apps/web/src/lib/platform.ts`:
  - `getRuntimePlatform()` / `isNativeAndroid()` inspect `window.Capacitor?.getPlatform()` without bundling Capacitor plugins into pure-web builds.
  - `supportsServiceWorker()` disables PWA Service Worker registration inside Capacitor WebView (`apps/web/src/pwa/register.ts`), avoiding conflicts with bundled Android assets served from `capacitor://` / `https://localhost`.
  - `pushService.isSupported()` disables Web Push / `PushManager` on native shells (`apps/web/src/features/notifications/services/pushService.ts`) so native notifications take precedence.
  - `saveExportedFile()` (`exportService.ts`) provides a single override point (`__sanchayNativeSaveFile`) for Capacitor `@capacitor/filesystem` + `@capacitor/share` when exporting CSV, Excel, PDF, and `.sanchay.enc` backups on Android.

### 2. Automatic Bank & UPI Notification Capture

- Implement an Android Kotlin `NotificationListenerService` in the Capacitor Android project listening strictly to opt-in package IDs (SMS app, Google Pay, PhonePe, Paytm, BHIM, bank apps) with foreground notification disclosure.
- On notification post:
  1. Native service extracts title + body text locally on-device (never uploaded to any third-party server).
  2. When the app is active (or via an Android WorkManager / Headless JS bridge), raw notification text is passed into the existing pure parser `parseSmsOrUpiText()` (`apps/web/src/domain/smsParser.ts`).
  3. Matched drafts run through `applyCategorizationRules()` (`apps/web/src/domain/rules.ts`) and either write a local notification / pending confirmation draft or post via `transactionRepo.create()`.

### 3. Android Home Screen Quick-Add Widget

- Build a native **Jetpack Glance / `AppWidgetProvider`** widget offering one-tap actions (`+ Expense`, `+ Income`, `Transfer`).
- Each widget button triggers an Android deep link (`sanchay://transactions/new?type=expense`, etc.) handled by Capacitor `App.addListener('appUrlOpen', ...)` and navigated directly via `router.tsx` (which already supports `?type=`, `?accountId=`, and `?date=` query parameters in `useTransactionForm.ts`).

### 4. Offline Scheduled Reminders

- Replace Web `PushManager` subscriptions when `isNativeAndroid()` is true with `@capacitor/local-notifications`:
  - Daily evening reminder matching `settingsStore.dailyReminderTime` + `dailyReminderEnabled`.
  - Upcoming credit card due dates, recurring bills, and loan EMIs computed from `domain/forecast.ts` (`calculateSafeToSpend`).

### 5. Auth & OAuth Deep Links

- Auth and OAuth callbacks use the verified HTTPS App Link `https://sanchay.mritunjaylive.in/auth/callback`; the `sanchay://` scheme remains limited to non-sensitive in-app routes such as the Quick-Add widget.
- Publish `/.well-known/assetlinks.json` for `sanchay.mritunjaylive.in` with the Android package name and SHA-256 fingerprints of every signing certificate used for distribution. Until domain verification is configured, auth links safely continue in the browser rather than falling back to an unverified custom scheme.

## Consequences

- **Positive:** Single shared TypeScript domain (`apps/web/src/domain/`) and Dexie offline-first engine power both PWA and Android APK with zero duplicated accounting math; pure-web PWA tests, build, and bundle size remain unaffected.
- **Trade-offs:** Native SMS/notification listener permission requires explicit Google Play policy justification and user opt-in toggle in Settings.
