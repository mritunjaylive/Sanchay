-- ============================================================================
-- Sanchay: Self-transfer invariant & comprehensive same-user FK ownership
-- Migration 23 (S-10 / S-11 / SEC-01)
-- ============================================================================

-- 1. Self-transfer invariant (S-11): soft-delete any legacy self-transfers / null-dest transfers
--    rather than rewriting them to expenses (which would subtract from account balances),
--    and validate live rows cleanly via NOT VALID -> VALIDATE.
update public.transactions
set
  deleted_at = coalesce(deleted_at, now()),
  updated_at = now(),
  version = version + 1
where type = 'transfer'
  and deleted_at is null
  and (to_account_id is null or to_amount_minor is null or to_account_id = account_id);

alter table public.transactions drop constraint if exists transfer_shape;
alter table public.transactions add constraint transfer_shape check (
  deleted_at is not null
  or (
    (type = 'transfer') = (to_account_id is not null and to_amount_minor is not null)
    and (type <> 'transfer' or to_account_id <> account_id)
  )
) not valid;
alter table public.transactions validate constraint transfer_shape;

-- 2. Same-user relational ownership triggers across remaining synced tables (S-10 / SEC-01)

-- 2a. loan_terms (account_id -> accounts, interest_category_id -> categories)
create or replace function public.verify_loan_terms_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.account_id is not null and not exists (
    select 1 from public.accounts where id = new.account_id and user_id = new.user_id
  ) then
    raise exception 'loan_terms.account_id does not belong to user';
  end if;

  if new.interest_category_id is not null and not exists (
    select 1 from public.categories where id = new.interest_category_id and user_id = new.user_id
  ) then
    raise exception 'loan_terms.interest_category_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_loan_terms_refs_own_trg on public.loan_terms;
create trigger verify_loan_terms_refs_own_trg
  before insert or update on public.loan_terms
  for each row execute function public.verify_loan_terms_refs_own();

-- 2b. transaction_tags (transaction_id -> transactions, tag_id -> tags)
create or replace function public.verify_transaction_tags_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.transaction_id is not null and not exists (
    select 1 from public.transactions where id = new.transaction_id and user_id = new.user_id
  ) then
    raise exception 'transaction_tags.transaction_id does not belong to user';
  end if;

  if new.tag_id is not null and not exists (
    select 1 from public.tags where id = new.tag_id and user_id = new.user_id
  ) then
    raise exception 'transaction_tags.tag_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_transaction_tags_refs_own_trg on public.transaction_tags;
create trigger verify_transaction_tags_refs_own_trg
  before insert or update on public.transaction_tags
  for each row execute function public.verify_transaction_tags_refs_own();

-- 2c. transaction_splits (transaction_id -> transactions, category_id -> categories)
create or replace function public.verify_transaction_splits_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.transaction_id is not null and not exists (
    select 1 from public.transactions where id = new.transaction_id and user_id = new.user_id
  ) then
    raise exception 'transaction_splits.transaction_id does not belong to user';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and user_id = new.user_id
  ) then
    raise exception 'transaction_splits.category_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_transaction_splits_refs_own_trg on public.transaction_splits;
create trigger verify_transaction_splits_refs_own_trg
  before insert or update on public.transaction_splits
  for each row execute function public.verify_transaction_splits_refs_own();

-- 2d. attachments (transaction_id -> transactions)
create or replace function public.verify_attachments_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.transaction_id is not null and not exists (
    select 1 from public.transactions where id = new.transaction_id and user_id = new.user_id
  ) then
    raise exception 'attachments.transaction_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_attachments_refs_own_trg on public.attachments;
create trigger verify_attachments_refs_own_trg
  before insert or update on public.attachments
  for each row execute function public.verify_attachments_refs_own();

-- 2e. budgets (category_id -> categories)
create or replace function public.verify_budgets_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and user_id = new.user_id
  ) then
    raise exception 'budgets.category_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_budgets_refs_own_trg on public.budgets;
create trigger verify_budgets_refs_own_trg
  before insert or update on public.budgets
  for each row execute function public.verify_budgets_refs_own();

-- 2f. recurring_rules (account_id -> accounts, to_account_id -> accounts, category_id -> categories)
create or replace function public.verify_recurring_rules_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.account_id is not null and not exists (
    select 1 from public.accounts where id = new.account_id and user_id = new.user_id
  ) then
    raise exception 'recurring_rules.account_id does not belong to user';
  end if;

  if new.to_account_id is not null and not exists (
    select 1 from public.accounts where id = new.to_account_id and user_id = new.user_id
  ) then
    raise exception 'recurring_rules.to_account_id does not belong to user';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and user_id = new.user_id
  ) then
    raise exception 'recurring_rules.category_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_recurring_rules_refs_own_trg on public.recurring_rules;
create trigger verify_recurring_rules_refs_own_trg
  before insert or update on public.recurring_rules
  for each row execute function public.verify_recurring_rules_refs_own();

-- 2g. recurring_overrides (rule_id -> recurring_rules)
create or replace function public.verify_recurring_overrides_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.rule_id is not null and not exists (
    select 1 from public.recurring_rules where id = new.rule_id and user_id = new.user_id
  ) then
    raise exception 'recurring_overrides.rule_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_recurring_overrides_refs_own_trg on public.recurring_overrides;
create trigger verify_recurring_overrides_refs_own_trg
  before insert or update on public.recurring_overrides
  for each row execute function public.verify_recurring_overrides_refs_own();

-- 2h. goals (linked_account_id -> accounts)
create or replace function public.verify_goals_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.linked_account_id is not null and not exists (
    select 1 from public.accounts where id = new.linked_account_id and user_id = new.user_id
  ) then
    raise exception 'goals.linked_account_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_goals_refs_own_trg on public.goals;
create trigger verify_goals_refs_own_trg
  before insert or update on public.goals
  for each row execute function public.verify_goals_refs_own();

-- 2i. goal_contributions (goal_id -> goals)
create or replace function public.verify_goal_contributions_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.goal_id is not null and not exists (
    select 1 from public.goals where id = new.goal_id and user_id = new.user_id
  ) then
    raise exception 'goal_contributions.goal_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_goal_contributions_refs_own_trg on public.goal_contributions;
create trigger verify_goal_contributions_refs_own_trg
  before insert or update on public.goal_contributions
  for each row execute function public.verify_goal_contributions_refs_own();

-- 2j. categorization_rules (category_id -> categories, account_id -> accounts)
create or replace function public.verify_categorization_rules_refs_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and user_id = new.user_id
  ) then
    raise exception 'categorization_rules.category_id does not belong to user';
  end if;

  if new.account_id is not null and not exists (
    select 1 from public.accounts where id = new.account_id and user_id = new.user_id
  ) then
    raise exception 'categorization_rules.account_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_categorization_rules_refs_own_trg on public.categorization_rules;
create trigger verify_categorization_rules_refs_own_trg
  before insert or update on public.categorization_rules
  for each row execute function public.verify_categorization_rules_refs_own();
