import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { buildWelcomeEmailHtml } from '../_shared/emailTemplates.ts'
import { sendBrevoEmail } from '../_shared/brevo.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0
    const cb = i < b.length ? b.charCodeAt(i) : 0
    diff |= ca ^ cb
  }
  return diff === 0
}

function sanitizeOrigin(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return parsed.origin
    }
  } catch {
    // ignore invalid URL
  }
  return ''
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const brevoApiKey = Deno.env.get('BREVO_API_KEY')
  const fromEmail = Deno.env.get('BREVO_FROM_EMAIL') || 'noreply@sanchay.mritunjaylive.in'
  const fromName = Deno.env.get('BREVO_FROM_NAME') || 'Sanchay'
  const webhookSecret = Deno.env.get('WELCOME_WEBHOOK_SECRET') ?? ''
  const defaultSiteUrl = sanitizeOrigin(Deno.env.get('APP_URL') ?? Deno.env.get('SITE_URL'))

  if (!supabaseUrl || !supabaseServiceKey) {
    return jsonResponse({ error: 'Server configuration error' }, 500)
  }

  const adminClient = createClient(supabaseUrl, supabaseServiceKey)
  const body = (await req.json().catch(() => ({}))) as {
    origin?: string
    record?: { id?: string }
    userId?: string
  }

  let user: {
    id: string
    email?: string
    email_confirmed_at?: string | null
    confirmed_at?: string | null
    user_metadata?: Record<string, unknown>
  } | null = null

  const reqWebhookSecret = req.headers.get('x-webhook-secret') ?? ''
  if (webhookSecret && reqWebhookSecret && constantTimeEqual(reqWebhookSecret, webhookSecret)) {
    const targetUserId = body.record?.id ?? body.userId
    if (!targetUserId) {
      return jsonResponse({ error: 'Missing user id in webhook payload' }, 400)
    }
    const { data, error } = await adminClient.auth.admin.getUserById(targetUserId)
    if (error || !data.user) {
      return jsonResponse({ error: 'User not found' }, 404)
    }
    user = data.user
  } else {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return jsonResponse({ error: 'Missing authorization header' }, 401)
    }
    const token = authHeader.replace(/^Bearer\s+/i, '')
    const { data, error } = await adminClient.auth.getUser(token)
    if (error || !data.user) {
      return jsonResponse({ error: 'Unauthorized' }, 401)
    }
    user = data.user
  }

  if (!user.email || (!user.email_confirmed_at && !user.confirmed_at)) {
    return jsonResponse({ error: 'Email address is not yet verified' }, 403)
  }

  const metadata = user.user_metadata ?? {}

  if (!brevoApiKey) {
    return jsonResponse({ ok: false, skipped: 'BREVO_API_KEY not configured' })
  }

  // Atomically claim the one-time welcome send slot without touching user_metadata
  const { data: claimed, error: claimError } = await adminClient.rpc(
    'claim_welcome_email_dispatch',
    { p_user_id: user.id },
  )

  if (claimError) {
    return jsonResponse({ error: `Failed to lock welcome email state: ${claimError.message}` }, 500)
  }

  if (!claimed) {
    return jsonResponse({ ok: true, alreadySent: true })
  }

  const siteUrl = sanitizeOrigin(body.origin) || defaultSiteUrl
  const displayName =
    typeof metadata.full_name === 'string'
      ? metadata.full_name
      : typeof metadata.name === 'string'
        ? metadata.name
        : typeof metadata.display_name === 'string'
          ? metadata.display_name
          : null

  const html = buildWelcomeEmailHtml({
    appUrl: siteUrl,
    siteUrl,
    displayName,
  })

  let sendResult: { ok: boolean; error?: string }
  try {
    sendResult = await sendBrevoEmail({
      apiKey: brevoApiKey,
      fromEmail,
      fromName,
      toEmail: user.email,
      toName: displayName,
      subject: 'Welcome to Sanchay — your account is verified',
      html,
    })
  } catch (err) {
    await adminClient
      .from('welcome_email_dispatches')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('user_id', user.id)
    return jsonResponse(
      { error: `Failed to send welcome email: ${err instanceof Error ? err.message : 'Network error'}` },
      502,
    )
  }

  if (!sendResult.ok) {
    // Mark failed so the next retry or cron reclaims it without getting stuck in 'sending'
    await adminClient
      .from('welcome_email_dispatches')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('user_id', user.id)
    return jsonResponse({ error: `Failed to send welcome email: ${sendResult.error}` }, 502)
  }

  await adminClient
    .from('welcome_email_dispatches')
    .update({ status: 'sent', updated_at: new Date().toISOString() })
    .eq('user_id', user.id)

  return jsonResponse({ ok: true, sentAt: new Date().toISOString() })
})