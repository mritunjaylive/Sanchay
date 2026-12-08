-- Investment manual valuation tracking columns on public.accounts

alter table public.accounts
  add column if not exists current_value_minor bigint null,
  add column if not exists valued_at date null;
