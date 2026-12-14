-- ============================================================================
-- Sanchay: Migration 28 — Harden list_admin_users (strict filter + 100-char cap)
--
-- Preserves the public.list_admin_users(p_search, p_filter, p_page, p_page_size)
-- signature & return table while adding:
--   1. Strict invalid-filter rejection (SQLSTATE 22023) for unknown p_filter values.
--   2. 100-character search truncation (left(btrim(...), 100)) so huge queries
--      cannot bloat pattern matching.
-- ============================================================================

create or replace function public.list_admin_users(
  p_search text default null,
  p_filter text default 'all',
  p_page int default 1,
  p_page_size int default 50
)
returns table (
  id uuid,
  email text,
  full_name text,
  role text,
  email_confirmed_at timestamptz,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  is_banned boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_filter    text := coalesce(nullif(btrim(p_filter), ''), 'all');
  v_page      int  := greatest(1, coalesce(p_page, 1));
  v_page_size int  := least(100, greatest(1, coalesce(p_page_size, 50)));
  v_search    text := nullif(left(btrim(coalesce(p_search, '')), 100), '');
  v_pattern   text;
  v_now       timestamptz := now();
begin
  if v_filter not in ('all', 'verified', 'unverified', 'banned', 'admin') then
    raise exception 'Invalid user filter: %', v_filter using errcode = '22023';
  end if;

  if v_search is not null then
    -- Escape backslash first, then LIKE wildcards, so they match literally.
    v_pattern := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  with filtered as (
    select
      u.id,
      coalesce(u.email, '')::text as email,
      coalesce(
        nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
        nullif(trim(coalesce(u.raw_user_meta_data ->> 'name', '')), ''),
        nullif(trim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''),
        ''
      )::text as full_name,
      coalesce(nullif(u.raw_app_meta_data ->> 'role', ''), 'user')::text as role,
      u.email_confirmed_at,
      u.created_at,
      u.last_sign_in_at,
      case
        when u.banned_until is not null and u.banned_until > v_now then u.banned_until
        else null
      end as banned_until,
      (u.banned_until is not null and u.banned_until > v_now) as is_banned
    from auth.users u
    where (
      v_pattern is null
      or coalesce(u.email, '') ilike v_pattern escape '\'
      or coalesce(u.raw_user_meta_data ->> 'full_name', '') ilike v_pattern escape '\'
      or coalesce(u.raw_user_meta_data ->> 'name', '') ilike v_pattern escape '\'
      or coalesce(u.raw_user_meta_data ->> 'display_name', '') ilike v_pattern escape '\'
    )
    and (
      v_filter = 'all'
      or (v_filter = 'verified' and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= v_now))
      or (v_filter = 'unverified' and u.email_confirmed_at is null and (u.banned_until is null or u.banned_until <= v_now))
      or (v_filter = 'banned' and u.banned_until is not null and u.banned_until > v_now)
      or (v_filter = 'admin' and (u.raw_app_meta_data ->> 'role') = 'admin')
    )
  )
  select
    f.id,
    f.email,
    f.full_name,
    f.role,
    f.email_confirmed_at,
    f.created_at,
    f.last_sign_in_at,
    f.banned_until,
    f.is_banned,
    count(*) over() as total_count
  from filtered f
  order by f.created_at desc, f.id desc
  limit v_page_size
  offset (v_page - 1) * v_page_size;
end;
$$;

revoke all on function public.list_admin_users(text, text, int, int) from public, anon, authenticated;
grant execute on function public.list_admin_users(text, text, int, int) to service_role;

comment on function public.list_admin_users(text, text, int, int) is
  'Admin user directory: filtered, searched (<=100 chars), and paginated auth.users with filtered total_count. service_role only.';
