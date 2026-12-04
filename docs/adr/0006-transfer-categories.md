# ADR 0006: Transfer Categories (`CC Bill` & Transfer Classification)

## Context
Users frequently classify transfers—especially credit card and PayLater repayments (`CC Bill`), self transfers, wallet top-ups, investments, and loan EMIs—without wanting those repayments to count as Income or Expense in reports or budgets.

## Decision
1. Extend `CategoryKind` (`income`, `expense`, `transfer`) in `packages/shared/src/enums.ts` and `categorySchema` in `packages/shared/src/schemas/category.ts`.
2. Relax `transactionSchema` `category_shape` check in `packages/shared/src/schemas/transaction.ts` and Postgres `category_shape` / `categories_kind_check` in `supabase/migrations/20260101000016_add_transfer_categories.sql` so `transfer` transactions accept an optional `categoryId` (only `adjustment` rejects `categoryId`).
3. Keep `domain/reports.ts` and `domain/budgets.ts` filtering strictly on `type === 'expense' | 'income'` so transfer categories remain completely excluded from spending/budget totals.
