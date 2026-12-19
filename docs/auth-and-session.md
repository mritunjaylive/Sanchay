# Authentication & Session Architecture

This document describes the authentication lifecycle, session persistence, profile hydration, and onboarding mechanisms in Sanchay.

---

## 1. Core Principles & ID Convention

### Profile ID = User ID
- In Supabase, `profiles.id` is a primary key that has a foreign key constraint referencing `auth.users(id)`.
- **Convention:** In client code and local Dexie storage, a profile row **must always** have `id === userId`.
- Never generate a random UUID (such as UUIDv7) for a profile's `id`.
- The repository layer (`profileRepo`) strictly enforces this:
  ```ts
  // profileRepo.ts
  const profile: Profile = {
    ...data,
    id: data.userId, // Mandatory: id must match auth userId
    userId: data.userId,
    // ...
  }
  ```
- Any legacy profile row where `id !== userId` is normalized by Dexie Version 2 migration and rejected by Supabase `sync_push` if mismatched.

---

## 2. Sign-In & Auth State Initialization

### Idempotent Initialization
The auth store (`authStore.ts`) provides an idempotent `initialize()` function guarded by module-level tracking to prevent duplicate subscription listeners during React StrictMode double-mounting or Vite HMR:
- Checks if URL contains auth callback tokens or error codes (`code`, `access_token`, `refresh_token`, etc.). If detected, it guarantees Supabase Auth client initialization runs immediately so OAuth and Magic Link exchanges succeed without delay.
- Subscribes to `supabase.auth.onAuthStateChange` to continuously synchronize session state across tabs.
- On `SIGNED_IN` or `TOKEN_REFRESHED`, it sets the session, hydrates the profile, and triggers an immediate sync via `syncEngine.triggerSync(true)`.

### Typed Error Classification
`signInWithEmail` returns a strongly typed result:
```ts
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'network'
  | 'rate_limited'
  | 'unknown'
```
The UI (`SignInScreen.tsx`) maps these error codes directly to localized strings (`auth.errors.*`), offering a resend confirmation link with a 30-second cooldown when an unverified email is detected.

---

## 3. Profile Hydration Flow

When a user signs in, the app initiates `hydrateProfile(userId)`:

```
                  ┌──────────────────────┐
                  │ hydrateProfile(user) │
                  └──────────┬───────────┘
                             │
            Does Dexie have local profile?
                    /                 \
                 YES                   NO
                 /                       \
    Set profile in store;            Is device online?
    Mark hydration 'ready'           /               \
                                   YES                NO
                                   /                    \
                     Single-row fetch from      Create local stub profile;
                     Supabase `profiles`        Mark hydration 'ready'
                         /           \
                      FOUND        NOT FOUND
                      /                 \
           Save to Dexie;          Run pullOnce()
           Mark 'ready'              /          \
                                  FOUND       NOT FOUND (New User)
                                  /                \
                       Save to Dexie;         Create starter profile
                       Mark 'ready'           with onboardedAt: null;
                                              Mark 'ready'
```

- While `hydrationStatus === 'loading'`, route guards (`RequireAuth`, `RequireOnboarded`) display a smooth loading skeleton rather than falsely bouncing the user to `/onboarding`.
- A Dexie `liveQuery` subscription automatically updates `authStore.profile` whenever the local profile record changes.

---

## 4. Onboarding Guard & Hints

To prevent onboarding flashes on cold starts:
1. **Per-user localStorage hint:** Upon onboarding completion, `localStorage.setItem('sanchay_onboarded_' + userId, '1')` is recorded.
2. **`RequireOnboarded` Guard:**
   - If profile exists and `profile.onboardedAt` is set, user enters the app.
   - If profile is still hydrating but `sanchay_onboarded_<userId>` exists in localStorage, the guard allows entry while hydration completes in the background.
3. **`RequireNotOnboarded` Guard:**
   - Prevents already onboarded users from navigating back into `/onboarding`.
4. **Idempotent Category Seeding:**
   - `OnboardingScreen` only seeds default categories if none already exist for that user (e.g. if sync pulled existing categories).

---

## 5. Sign-Out Safety

Before signing out, the application checks `db.outbox`:
- If pending, failed, or blocked outbox entries exist, a confirmation dialog warns the user that unsynced changes will remain locally and may be overwritten or delayed.
- Upon confirmed sign-out:
  - `sanchay_offline_session` is cleared.
  - Active session is invalidated via `supabase.auth.signOut()`.
  - Local Dexie data is preserved (offline-first design principle: never wipe local user data without explicit user request).

---

## 6. Verification & Welcome Emails (Brevo)

- **Supabase Auth Template:** Branded HTML verification template at `supabase/templates/confirm-signup.html` (and `supabase/templates/welcome.html`) displays the **Sanchay** name and logo (`{{ .SiteURL }}/icons/icon-192.png`).
- **Transactional Transport (`Brevo`):** Both `supabase/functions/send-welcome-email/index.ts` and `supabase/functions/auth-email-hook/index.ts` send via Brevo's REST API (`https://api.brevo.com/v3/smtp/email`) using `supabase/functions/_shared/brevo.ts`.
- **Required Edge Function Secrets (`supabase/.env.example`):**
  - `BREVO_API_KEY`: Brevo transactional API key (`api-key` header)
  - `BREVO_FROM_EMAIL`: Verified sender address (defaults to `noreply@sanchay.mritunjaylive.in`)
  - `BREVO_FROM_NAME`: Sender display name (defaults to `Sanchay`)
  - `APP_URL`: Canonical frontend origin for email CTA and logo links
  - `SEND_EMAIL_HOOK_SECRET`: Optional Standard Webhooks secret when enabling the Auth Send Email Hook

## 7. Local Data Vault

- On first use, the local vault requires a separate passphrase (minimum 12 characters). The passphrase derives a wrapping key with PBKDF2-HMAC-SHA-256 (600,000 iterations); AES-256-GCM encrypts local record contents.
- A randomly generated recovery key can decrypt the data key if the passphrase is forgotten. Users must download and securely store it; Sanchay does not retain either key. Recovery requires setting a replacement passphrase and saving a new recovery key.
- Existing local records are encrypted in resumable batches before the app opens. If migration is interrupted, the vault remains gated and migration can be retried after unlocking.
- Indexed fields (for example IDs, dates, types, and relation keys) remain available to IndexedDB for offline querying; those metadata values are not encrypted. The vault protects record contents, not a compromised running browser origin or device memory.
- The PIN app lock remains a privacy screen. It is not the vault key and removing it does not decrypt the database.

## 8. Native Auth Links

- Native auth redirects use `https://sanchay.mritunjaylive.in/auth/callback`. Configure this URL in the Supabase redirect allowlist and publish `/.well-known/assetlinks.json` with the app package and distribution signing-certificate fingerprints to enable Android App Link verification.
- The `sanchay://` scheme is reserved for non-sensitive in-app routes. Native auth callbacks reject credentials delivered through that unverified custom scheme.
