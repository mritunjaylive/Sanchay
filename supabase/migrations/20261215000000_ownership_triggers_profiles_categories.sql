-- ============================================================================
-- Sanchay: Same-user FK ownership triggers for categories.parent_id and
-- profiles.default_account_id
-- Migration: 20261215000000_ownership_triggers_profiles_categories
-- ============================================================================

-- 1. categories (parent_id -> categories, non-self & same user)
create or replace function public.verify_categories_parent_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception 'categories.parent_id cannot reference self';
    end if;

    if not exists (
      select 1
      from public.categories
      where id = new.parent_id
        and user_id = new.user_id
    ) then
      raise exception 'categories.parent_id does not belong to user';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists verify_categories_parent_own_trg on public.categories;
create trigger verify_categories_parent_own_trg
  before insert or update on public.categories
  for each row execute function public.verify_categories_parent_own();

-- 2. profiles (default_account_id -> accounts, same user)
create or replace function public.verify_profiles_default_account_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.default_account_id is not null and not exists (
    select 1
    from public.accounts
    where id = new.default_account_id
      and user_id = new.user_id
  ) then
    raise exception 'profiles.default_account_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_profiles_default_account_own_trg on public.profiles;
create trigger verify_profiles_default_account_own_trg
  before insert or update on public.profiles
  for each row execute function public.verify_profiles_default_account_own();
