# ADR 0008: Account-less IOU Entries (`person_entries`)

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

Sanchay's People/IOU ledger previously derived balances solely from `transactions` rows carrying `person_id` and `iou_direction` (`lent` | `borrowed` | `settled`). Because every transaction requires a non-null `account_id`, personal dues that never moved money in a tracked account could not be recorded cleanly:

- Lending ₹500 via a tracked account and settling ₹700 (where the extra ₹200 covered an unrecorded older due) flipped the person's balance to `-₹200` ("You owe").
- Historical personal borrowing/lending logs (such as personal Khatabook history) could not be imported without fabricating account balances.

## Decision

Add a dedicated synced table **`public.person_entries`** (Dexie store **`personEntries`**, schema v9) storing account-less personal IOU entries:

- Fields: `id`, `user_id`, `person_id`, `direction` (`'gave' | 'got'`), `amount_minor` (positive integer in base currency only), `occurred_on`, optional `occurred_time`, `note`, `source` (`'manual' | 'import'`), `import_key`, `import_batch_id`, plus standard sync metadata (`created_at`, `updated_at`, `deleted_at`, `server_seq`, `version`).
- Sign convention matches the existing ledger: `gave` adds `+amount` (they owe you more), `got` adds `-amount` (they owe you less / you owe them more).
- Soft delete, RLS (including ban enforcement), ownership trigger verifying `person_id` belongs to `user_id`, and `sync_push` / `sync_pull` support mirror all other synced tables.
- Account balances, net worth, budgets, reports, transaction search, and transaction CSV exports never read `person_entries`. Full encrypted/JSON backups and the `export-data` Edge Function include it.

## Consequences

- **Positive:** Account-less entries are isolated from account balances, net worth, budgets, and reports by construction. Historical Khatabook entries can be imported via generic CSV with idempotency keys, cutoff dates, expected-balance verification, and batch undo.
- **Trade-off:** Adding a synced table requires keeping every hard-coded table list synchronized (`TABLES`, `sync_table_columns()`, `sync_push`, `sync_pull`, `purge_tombstones`, `delete_user_data`, `export-data`, and `supabase/tests/04_sync_columns.sql`).
- **Open question:** Whether IOU receivables/payables should optionally or by default be reflected in Net Worth remains undecided and is intentionally not implemented here.

## Display convention

Every row in a person's IOU history — whether an account-backed transaction or an account-less entry — shows the sign and colour of its effect on **that person's balance** (`LedgerRow.deltaMinor`), never the cash flow in the user's account:

- Green `+` (`income` tone) = they owe you more (`deltaMinor > 0`: lent transaction, settlement paid, entry `gave`).
- Red `−` (`expense` tone) = they owe you less (`deltaMinor < 0`: borrowed transaction, settlement received, entry `got`).
- Account cash movement stays visible as a subtitle caption (`Paid from {account}` / `Received in {account}`).
- Combined counts say `records` (not `entries`). Both `PeopleScreen` (expanded card) and `PersonDetailScreen` display an always-visible legend and accessible amount labels. Main Transactions, Daily, and Accounts screens are unchanged.

## Rejected Alternatives

1. **Nullable `transactions.account_id`:** Rejected because account-less rows would leak into balance calculations, reports, budgets, search results, and transaction exports unless every query added defensive filters.
2. **Hidden "virtual" account:** Rejected because it pollutes account selectors, net worth, transfer validation, and user-facing backups with synthetic balances.
