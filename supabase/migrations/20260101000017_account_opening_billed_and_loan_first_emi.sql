-- Add opening_billed_minor to public.accounts (credit card & pay_later billed opening portion)
-- and first_emi_date to public.loan_terms (custom first EMI schedule anchor)
alter table public.accounts
  add column if not exists opening_billed_minor bigint not null default 0;

alter table public.loan_terms
  add column if not exists first_emi_date date null;
