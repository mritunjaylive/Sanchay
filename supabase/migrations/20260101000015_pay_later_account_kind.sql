-- Add `pay_later` to public.accounts.kind check constraint
do $$
declare
  c_name text;
begin
  select conname into c_name
  from pg_constraint
  where conrelid = 'public.accounts'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%other_liability%';
  if c_name is not null then
    execute format('alter table public.accounts drop constraint %I', c_name);
  end if;
end $$;

alter table public.accounts
  add constraint accounts_kind_check
  check (kind in (
    'cash','bank','wallet','savings','investment','other_asset',
    'credit_card','pay_later','loan','other_liability'
  ));
