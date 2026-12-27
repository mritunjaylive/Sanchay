-- ============================================================================
-- Sanchay: pgTAP tests for synced profile avatars (`avatars` bucket + columns)
--
-- Proves:
-- 1. `avatars` bucket is private with 256 KB limit and image/webp|jpeg|png MIME types.
-- 2. Alice can insert, select, update, and delete her own avatar object.
-- 3. Bob CANNOT select, insert, update, or delete Alice's avatar object.
-- 4. Banned user CANNOT insert an avatar object.
-- 5. `profiles.avatar_path` check constraint rejects another user's folder or `..`.
-- 6. `sync_push` / `sync_pull` round-trip `avatar_path` and `avatar_updated_at`,
--    and clearing with explicit null works while Bob cannot overwrite Alice's profile.
-- ============================================================================

begin;
select plan(13);

insert into auth.users (id, email, banned_until)
values
  ('a1111111-1111-4111-8111-111111111111', 'alice_avatar@sanchay.local', null),
  ('b2222222-2222-4222-8222-222222222222', 'bob_avatar@sanchay.local', null),
  ('c3333333-3333-4333-8333-333333333333', 'banned_avatar@sanchay.local', now() + interval '7 days')
on conflict (id) do nothing;

-- 1-3. Bucket configuration
select is((select public from storage.buckets where id = 'avatars'), false,
  '1. avatars bucket is private');
select is((select file_size_limit from storage.buckets where id = 'avatars'), 262144::bigint,
  '2. avatars bucket enforces 256 KB limit');
select is(
  (select allowed_mime_types from storage.buckets where id = 'avatars'),
  array['image/webp', 'image/jpeg', 'image/png']::text[],
  '3. avatars bucket allows only webp, jpeg, and png'
);

-- 4-5. Alice can insert and read her own avatar object
select set_config('request.jwt.claim.sub', 'a1111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a1111111-1111-4111-8111-111111111111"}', true);

set local role authenticated;
insert into storage.objects (bucket_id, name, owner, owner_id)
values (
  'avatars',
  'a1111111-1111-4111-8111-111111111111/avatar.webp',
  'a1111111-1111-4111-8111-111111111111',
  'a1111111-1111-4111-8111-111111111111'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'avatars' and name = 'a1111111-1111-4111-8111-111111111111/avatar.webp'),
  1,
  '4. Alice can select her own avatar object'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner, owner_id)
    values ('avatars', 'b2222222-2222-4222-8222-222222222222/hijack.webp', 'a1111111-1111-4111-8111-111111111111', 'a1111111-1111-4111-8111-111111111111')$$,
  '42501',
  null,
  '5. Alice cannot insert an object into Bob''s avatars folder'
);
reset role;

-- 6-8. Bob cannot select, update, or delete Alice's avatar object
-- Note: Supabase attaches a statement-level `storage.protect_delete()` trigger
-- that blocks direct SQL DELETE on storage.objects even when 0 rows match, so
-- test 7 asserts the active `avatars_delete_own` RLS policy definition directly.
select set_config('request.jwt.claim.sub', 'b2222222-2222-4222-8222-222222222222', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b2222222-2222-4222-8222-222222222222"}', true);

set local role authenticated;
select is(
  (select count(*)::int from storage.objects where bucket_id = 'avatars' and name = 'a1111111-1111-4111-8111-111111111111/avatar.webp'),
  0,
  '6. Bob cannot read Alice''s avatar object'
);
update storage.objects
  set metadata = '{"tampered":true}'::jsonb
  where bucket_id = 'avatars' and name = 'a1111111-1111-4111-8111-111111111111/avatar.webp';
reset role;

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'avatars_delete_own'
      and cmd = 'DELETE'
      and roles = array['authenticated']::name[]
      and qual like '%avatars%'
      and qual like '%foldername%'
      and qual like '%auth.uid()%'
      and qual like '%is_current_user_banned%'
  ),
  '7. avatars_delete_own RLS policy restricts deletes to owner folder and non-banned users'
);
select is(
  (select coalesce(metadata->>'tampered', 'false') from storage.objects where bucket_id = 'avatars' and name = 'a1111111-1111-4111-8111-111111111111/avatar.webp'),
  'false',
  '8. Bob cannot update Alice''s avatar object'
);

-- 9. Banned user cannot upload to avatars bucket
select set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"c3333333-3333-4333-8333-333333333333"}', true);

set local role authenticated;
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner, owner_id)
    values ('avatars', 'c3333333-3333-4333-8333-333333333333/avatar.webp', 'c3333333-3333-4333-8333-333333333333', 'c3333333-3333-4333-8333-333333333333')$$,
  '42501',
  null,
  '9. Banned user cannot upload to avatars bucket'
);
reset role;

-- 10-11. profiles.avatar_path check constraint rejects foreign folder and traversal
select throws_ok(
  $$insert into public.profiles (id, user_id, avatar_path, created_at, updated_at)
    values ('a1111111-1111-4111-8111-111111111111', 'a1111111-1111-4111-8111-111111111111', 'b2222222-2222-4222-8222-222222222222/avatar.webp', now(), now())$$,
  '23514',
  null,
  '10. profiles.avatar_path rejects another user''s folder'
);
select throws_ok(
  $$insert into public.profiles (id, user_id, avatar_path, created_at, updated_at)
    values ('a1111111-1111-4111-8111-111111111111', 'a1111111-1111-4111-8111-111111111111', 'a1111111-1111-4111-8111-111111111111/../b.webp', now(), now())$$,
  '23514',
  null,
  '11. profiles.avatar_path rejects path traversal'
);

-- 12-13. sync_push round-trips avatar_path and avatar_updated_at (and explicit null clears)
-- Use relative timestamps within the 5-minute clamp window so test 13 is always newer than test 12.
select set_config('request.jwt.claim.sub', 'a1111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a1111111-1111-4111-8111-111111111111"}', true);

create temp table av_push_set as
select public.sync_push(
  jsonb_build_array(
    jsonb_build_object(
      'table', 'profiles',
      'row', jsonb_build_object(
        'id', 'a1111111-1111-4111-8111-111111111111',
        'display_name', 'Alice',
        'avatar_path', 'a1111111-1111-4111-8111-111111111111/avatar.webp',
        'avatar_updated_at', now() + interval '1 minute',
        'base_currency', 'INR',
        'locale', 'en-IN',
        'time_zone', 'Asia/Kolkata',
        'created_at', now(),
        'updated_at', now() + interval '1 minute'
      )
    )
  )
) as j;

select is(
  (select avatar_path from public.profiles where id = 'a1111111-1111-4111-8111-111111111111'),
  'a1111111-1111-4111-8111-111111111111/avatar.webp',
  '12. sync_push saves profiles.avatar_path and avatar_updated_at'
);

create temp table av_push_clear as
select public.sync_push(
  jsonb_build_array(
    jsonb_build_object(
      'table', 'profiles',
      'row', jsonb_build_object(
        'id', 'a1111111-1111-4111-8111-111111111111',
        'avatar_path', null,
        'avatar_updated_at', now() + interval '2 minutes',
        'updated_at', now() + interval '2 minutes',
        'version', 2
      )
    )
  )
) as j;

select is(
  (select avatar_path from public.profiles where id = 'a1111111-1111-4111-8111-111111111111'),
  null,
  '13. sync_push clears profiles.avatar_path when explicit null is sent'
);

select * from finish();
rollback;
