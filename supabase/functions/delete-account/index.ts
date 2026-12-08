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
    // 1. Delete user files from 'receipts' storage bucket
    try {
      const PAGE = 100
      for (let guard = 0; guard < 1000; guard++) {
        const { data: files, error: listError } = await adminClient.storage
          .from('receipts')
          .list(userId, { limit: PAGE })
        if (listError) throw listError
        if (!files || files.length === 0) break

        const filePaths = files.map((f) => `${userId}/${f.name}`)
        const { error: removeError } = await adminClient.storage.from('receipts').remove(filePaths)
        if (removeError) throw removeError
        if (files.length < PAGE) break
      }
    } catch (storageErr) {
      console.warn('Storage cleanup warning:', storageErr)
    }

    // 2. Delete all user rows atomically inside a single Postgres transaction
    const { error: rpcError } = await adminClient.rpc('delete_user_data', {
      p_user_id: userId,
    })
    if (rpcError) {
      throw new Error(`Atomic account wipe failed: ${rpcError.message}`)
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
