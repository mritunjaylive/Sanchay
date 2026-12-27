import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MAX_SIGN_IN_AGE_MS = 15 * 60 * 1000

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? supabaseServiceKey

  if (!supabaseUrl || !supabaseServiceKey) {
    return new Response(JSON.stringify({ error: 'Server configuration error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const body = (await req.json().catch(() => ({}))) as {
    confirmation?: string
    password?: string
  }

  if (String(body.confirmation ?? '').trim().toUpperCase() !== 'DELETE') {
    return new Response(
      JSON.stringify({ error: 'Confirmation phrase DELETE is required' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    )
  }

  const adminClient = createClient(supabaseUrl, supabaseServiceKey)
  const token = authHeader.replace(/^Bearer\s+/i, '')
  const {
    data: { user },
    error: authError,
  } = await adminClient.auth.getUser(token)

  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Enforce recent authentication OR explicit password re-verification
  const hasPassword = typeof body.password === 'string' && body.password.length > 0
  if (hasPassword) {
    if (!user.email) {
      return new Response(JSON.stringify({ error: 'Email required for password verification' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const verifyClient = createClient(supabaseUrl, supabaseAnonKey!)
    const { error: signInErr } = await verifyClient.auth.signInWithPassword({
      email: user.email,
      password: body.password!,
    })
    if (signInErr) {
      return new Response(JSON.stringify({ error: 'Current password is incorrect' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
  } else {
    const lastSignInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0
    const sessionTooOld = !lastSignInMs || Date.now() - lastSignInMs > MAX_SIGN_IN_AGE_MS
    if (sessionTooOld) {
      return new Response(
        JSON.stringify({
          error: 'reauth_required',
          message: 'Please enter your current password or sign in again before deleting your account.',
        }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      )
    }
  }

  const userId = user.id

  try {
    // Order matters: every step below is idempotent, so if one fails the caller can simply retry.
    //   1. wipe database rows atomically (single Postgres transaction)
    //   2. delete the user's receipt files; a failure here ABORTS (it used to be swallowed, which
    //      left files behind forever once the auth user was gone and nothing could retry)
    //   3. delete the auth user last, only once nothing else of theirs is left

    // 1. Delete all user rows atomically inside a single Postgres transaction
    const { error: rpcError } = await adminClient.rpc('delete_user_data', {
      p_user_id: userId,
    })
    if (rpcError) {
      throw new Error(`Atomic account wipe failed: ${rpcError.message}`)
    }

    // 2. Delete user files from 'receipts' and 'avatars' storage buckets
    const PAGE = 100
    for (const bucket of ['receipts', 'avatars'] as const) {
      for (let guard = 0; guard < 1000; guard++) {
        const { data: files, error: listError } = await adminClient.storage
          .from(bucket)
          .list(userId, { limit: PAGE })
        if (listError) throw new Error(`${bucket} cleanup failed: ${listError.message}`)
        if (!files || files.length === 0) break

        const filePaths = files.map((f) => `${userId}/${f.name}`)
        const { error: removeError } = await adminClient.storage.from(bucket).remove(filePaths)
        if (removeError) throw new Error(`${bucket} cleanup failed: ${removeError.message}`)
        if (files.length < PAGE) break
      }
    }

    // 3. Delete the auth user
    const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(userId)
    if (deleteUserError) {
      throw new Error(`Failed to delete auth user: ${deleteUserError.message}`)
    }

    return new Response(JSON.stringify({ success: true, deletedUserId: userId }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('Delete account error:', message)
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
