-- Allow 'transfer' categories and optional category_id on transfer transactions
do $$
declare
  c_name text;
begin
  select conname into c_name
  from pg_constraint
  where conrelid = 'public.categories'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%kind%';
  if c_name is not null then
    execute format('alter table public.categories drop constraint %I', c_name);
  end if;
end $$;

alter table public.categories
  add constraint categories_kind_check
  check (kind in ('income', 'expense', 'transfer'));

alter table public.transactions
  drop constraint if exists category_shape;

alter table public.transactions
  add constraint category_shape
  check ((type in ('income', 'expense', 'transfer')) or category_id is null);
