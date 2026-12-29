-- ============================================================================
-- Sanchay: pgTAP tests verifying hardened EXECUTE grants on email-change RPCs
-- ============================================================================

begin;
select plan(8);

-- 1-3: Internal helper is strictly service_role only
select ok(
  not has_function_privilege('anon', 'public.has_active_email_change_override(uuid)', 'EXECUTE'),
  'anon cannot execute has_active_email_change_override(uuid)'
);
select ok(
  not has_function_privilege('authenticated', 'public.has_active_email_change_override(uuid)', 'EXECUTE'),
  'authenticated cannot execute has_active_email_change_override(uuid)'
);
select ok(
  has_function_privilege('service_role', 'public.has_active_email_change_override(uuid)', 'EXECUTE'),
  'service_role can execute has_active_email_change_override(uuid)'
);

-- 4-5: Self-service eligibility RPC is authenticated (not anon)
select ok(
  not has_function_privilege('anon', 'public.get_email_change_eligibility()', 'EXECUTE'),
  'anon cannot execute get_email_change_eligibility()'
);
select ok(
  has_function_privilege('authenticated', 'public.get_email_change_eligibility()', 'EXECUTE'),
  'authenticated can execute get_email_change_eligibility()'
);

-- 6-8: Admin override RPC is authenticated/service_role (not anon; JWT role check enforced inside)
select ok(
  not has_function_privilege('anon', 'public.admin_grant_email_change_override(uuid, text)', 'EXECUTE'),
  'anon cannot execute admin_grant_email_change_override(uuid, text)'
);
select ok(
  has_function_privilege('authenticated', 'public.admin_grant_email_change_override(uuid, text)', 'EXECUTE'),
  'authenticated can execute admin_grant_email_change_override(uuid, text) (admin JWT enforced inside)'
);
select ok(
  has_function_privilege('service_role', 'public.admin_grant_email_change_override(uuid, text)', 'EXECUTE'),
  'service_role can execute admin_grant_email_change_override(uuid, text)'
);

select * from finish();
rollback;
