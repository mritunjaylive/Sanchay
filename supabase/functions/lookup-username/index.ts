/**
 * supabase/functions/lookup-username/index.ts
 *
 * Exact-match username lookup Edge Function.
 *
 * Security invariants:
 * - Calls `public.lookup_username(p_username)` AS THE SIGNED-IN USER using the
 *   incoming Authorization header and anon key, so Postgres enforces auth,
 *   ban status, and the 20/hour rate limit identically to direct RPC calls.
 * - Keeps the `avatars` bucket strictly private: only after the user-scoped
 *   RPC returns `{ ok: true, found: true, hasAvatar: true }` does this function
 *   use the service role to mint a short-lived (5 minute) signed URL for that
 *   single avatar object.
 * - Never exposes `email`, `user_id`, or `avatar_path` in the response.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const SIGNED_URL_TTL_SECONDS = 300

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'method_not_allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return new Response(JSON.stringify({ ok: false, error: 'server_config_error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader || !/^Bearer\s+\S+/i.test(authHeader)) {
    return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const body = (await req.json().catch(() => ({}))) as { username?: unknown }
  const rawUsername = typeof body.username === 'string' ? body.username : ''
  const cleanUsername = rawUsername.trim().replace(/^@+/, '').toLowerCase()

  if (!cleanUsername) {
    return new Response(JSON.stringify({ ok: true, found: false }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Call `lookup_username` AS the signed-in user so RLS/auth/rate-limit apply.
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data, error } = await userClient.rpc('lookup_username', {
    p_username: cleanUsername,
  })

  if (error) {
    const code = String(error.code ?? '')
    const status = code === '42501' ? 401 : 400
    return new Response(JSON.stringify({ ok: false, error: status === 401 ? 'unauthorized' : 'lookup_failed' }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const result = (data ?? {}) as {
    ok?: boolean
    found?: boolean
    error?: string
    username?: string
    displayName?: string | null
    hasAvatar?: boolean
    avatarUpdatedAt?: string | null
  }

  if (result.ok === false) {
    const status = result.error === 'rate_limited' ? 429 : 400
    return new Response(JSON.stringify({ ok: false, error: result.error ?? 'lookup_failed' }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!result.found || !result.username) {
    return new Response(JSON.stringify({ ok: true, found: false }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Only mint a narrow, short-lived signed URL when the user-scoped RPC confirmed a match with an avatar.
  let avatarUrl: string | null = null
  if (result.hasAvatar) {
    const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: profileRow } = await adminClient
      .from('profiles')
      .select('avatar_path')
      .eq('username', result.username)
      .is('deleted_at', null)
      .maybeSingle()

    const avatarPath =
      profileRow && typeof profileRow.avatar_path === 'string' ? profileRow.avatar_path : null

    if (avatarPath) {
      const { data: signed } = await adminClient.storage
        .from('avatars')
        .createSignedUrl(avatarPath, SIGNED_URL_TTL_SECONDS)
      avatarUrl = signed?.signedUrl ?? null
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      found: true,
      username: result.username,
      displayName: result.displayName ?? null,
      avatarUrl,
      avatarUpdatedAt: result.avatarUpdatedAt ?? null,
    }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    },
  )
})
