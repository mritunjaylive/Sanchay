# ADR 0005: `pay_later` Account Kind

## Context
Users track Buy-Now-Pay-Later / PayLater credit lines (Simpl, Amazon Pay Later, Flipkart Pay Later, LazyPay) alongside traditional credit cards.

## Decision
Add `PAY_LATER: 'pay_later'` to `AccountKind` and `LIABILITY_KINDS` in `packages/shared/src/enums.ts`, and relax/update the `public.accounts` `kind` check constraint via Supabase migration `20260101000015_pay_later_account_kind.sql`. PayLater accounts share statement/due/credit-limit metadata and billing semantics with `credit_card` accounts.
