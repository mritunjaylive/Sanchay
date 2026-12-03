# 4. Granular Split Transactions (`transaction_splits`)

Date: 2026-12-04

## Status
Accepted

## Context
Users frequently record a single receipt or payment (for example, a supermarket checkout or card bill) that spans multiple spending categories (such as Groceries and Household). Storing multiple independent transactions breaks bank-statement reconciliation and balance-history matching against a single debit, while a JSON column inside `transactions` is opaque to indexed queries and partial per-split editing.

## Decision
1. **New Synced Child Table `transaction_splits`:** Add `public.transaction_splits` in Supabase, Dexie `version(4)` store `transactionSplits`, and Zod schema `transactionSplitSchema` in `@sanchay/shared` with columns:
   - `id`, `user_id`, `transaction_id` (FK → `transactions.id`), `category_id` (nullable FK → `categories.id`), `amount_minor` (`BIGINT > 0`), `note`, and standard sync columns (`created_at`, `updated_at`, `deleted_at`, `server_seq`, `version`).
2. **Parent Transaction Invariant:** The parent row in `transactions` retains the full `amount_minor` / `base_amount_minor` so account balances, transfers, and period income/expense totals remain unchanged and exact.
3. **Sync Protocol Integration:** Add `'transaction_splits'` right after `'transactions'` in `TABLES` dependency order and include it in `sync_push`, `sync_pull`, `purge_tombstones`, and row-level security policies (`user_id = auth.uid()`).
4. **Domain Attribution Without Double-Counting:** When a transaction has active (`deleted_at IS NULL`) split rows, category breakdowns and category budgets attribute each split's `amount_minor` (scaled proportionally by `base_amount_minor / amount_minor` for foreign-currency transactions) to `split.category_id` rather than attributing the parent transaction's `category_id`.

## Consequences
- Account balance and overall net cash-flow math stay single-pass and unaffected by splits.
- Category reports and category budgets accurately reflect itemized spending without double-counting.
- Requires applying migration `20260101000014_transaction_splits.sql` on Supabase so clients syncing split rows do not hit table whitelist errors.
