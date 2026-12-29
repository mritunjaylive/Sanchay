import {
  buildAuthActionEmailHtml,
  buildEmailChangedNoticeHtml,
  buildEmailChangeConfirmHtml,
  buildVerificationEmailHtml,
} from '../_shared/emailTemplates.ts'
import { sendBrevoEmail } from '../_shared/brevo.ts'
import {
  buildHookEmailPlan,
  checkEmailChangeAllowed,
  type SendEmailHookPayload,
} from './emailChange.ts'

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < maxLen; i++) {
    const ba = i < a.length ? a[i]! : 0
    const bb = i < b.length ? b[i]! : 0
    diff |= ba ^ bb
  }
  return diff === 0
}

function decodeBase64(b64: string): Uint8Array {
  const normalized = b64
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

export async function verifyStandardWebhook(
  rawBody: string,
  headers: Headers,
  rawSecret: string,
): Promise<boolean> {
  const msgId = headers.get('webhook-id') ?? ''
  const timestamp = headers.get('webhook-timestamp') ?? ''
  const sigHeader = headers.get('webhook-signature') ?? ''
  if (!msgId || !timestamp || !sigHeader || !rawSecret) return false

  const tsNum = Number(timestamp)
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false
  }

  const secretKeyPart = rawSecret
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^v1,whsec_/, '')
    .replace(/^whsec_/, '')

  let keyBytes: Uint8Array
  try {
    keyBytes = decodeBase64(secretKeyPart)
  } catch (err) {
    console.error('Invalid SEND_EMAIL_HOOK_SECRET format:', err)
    return false
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )

  const signedContent = new TextEncoder().encode(`${msgId}.${timestamp}.${rawBody}`)
  const expectedMac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, signedContent))

  for (const token of sigHeader.split(' ')) {
    const [version, sigB64] = token.split(',', 2)
    if (version !== 'v1' || !sigB64) continue
    try {
      const providedMac = decodeBase64(sigB64)
      if (constantTimeEqualBytes(expectedMac, providedMac)) {
        return true
      }
    } catch {
      // Ignore malformed signature entry
    }
  }
  return false
}

export function buildVerifyUrl(
  supabaseUrl: string,
  tokenHash: string,
  actionType: string,
  redirectTo: string,
): string {
  return `${supabaseUrl}/auth/v1/verify?token=${encodeURIComponent(
    tokenHash,
  )}&type=${encodeURIComponent(actionType)}&redirect_to=${encodeURIComponent(redirectTo)}`
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const hookSecret = Deno.env.get('SEND_EMAIL_HOOK_SECRET') ?? ''
  const brevoApiKey = Deno.env.get('BREVO_API_KEY') ?? ''
  const fromEmail = Deno.env.get('BREVO_FROM_EMAIL') || 'noreply@sanchay.mritunjaylive.in'
  const fromName = Deno.env.get('BREVO_FROM_NAME') || 'Sanchay'
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')

  if (!hookSecret || !brevoApiKey || !supabaseUrl) {
    return new Response(JSON.stringify({ error: 'Hook email secrets are not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const rawBody = await req.text()
  const isValid = await verifyStandardWebhook(rawBody, req.headers, hookSecret)
  if (!isValid) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const payload = JSON.parse(rawBody) as SendEmailHookPayload
  const plan = buildHookEmailPlan(payload)
  if (!plan.ok) {
    return new Response(JSON.stringify({ error: plan.error }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  // Defense-in-depth: for `email_change` ONLY, refuse to send confirmation
  // emails if the user already changed email within 365 days without an active
  // override. Fails closed if the check cannot run.
  if (payload.email_data?.email_action_type?.trim() === 'email_change') {
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const check = await checkEmailChangeAllowed({
      supabaseUrl,
      serviceRoleKey,
      userId: payload.user?.id?.trim() ?? '',
    })
    if (!check.allowed) {
      if (check.reason === 'cooldown') {
        return new Response(
          JSON.stringify({
            error: 'email_change_limit',
            nextEligibleAt: check.nextEligibleAt,
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }
      return new Response(JSON.stringify({ error: 'email_change_check_failed' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  }

  const redirectTo = payload.email_data?.redirect_to ?? ''
  const siteUrl =
    Deno.env.get('APP_URL') ||
    Deno.env.get('SITE_URL') ||
    payload.email_data?.site_url ||
    ''
  const meta = payload.user?.user_metadata ?? {}
  const displayName =
    typeof meta.full_name === 'string'
      ? meta.full_name
      : typeof meta.name === 'string'
        ? meta.name
        : typeof meta.display_name === 'string'
          ? meta.display_name
          : null

  for (const item of plan.emails) {
    let subject: string
    let html: string

    if (item.kind === 'email_changed_notification') {
      subject = item.subject
      html = buildEmailChangedNoticeHtml({
        siteUrl,
        oldEmail: item.toEmail,
        newEmail: item.newEmail,
        displayName,
      })
    } else if (item.kind === 'email_change_current' || item.kind === 'email_change_new') {
      const confirmationUrl = buildVerifyUrl(supabaseUrl, item.tokenHash, 'email_change', redirectTo)
      subject = item.subject
      html = buildEmailChangeConfirmHtml({
        confirmationUrl,
        siteUrl,
        target: item.kind === 'email_change_current' ? 'current' : 'new',
        token: item.token,
        displayName,
      })
    } else {
      const confirmationUrl = buildVerifyUrl(supabaseUrl, item.tokenHash, item.actionType, redirectTo)
      const isSignup = item.actionType === 'signup' || item.actionType === 'signup_confirmation'
      subject = isSignup
        ? 'Verify your Sanchay account'
        : item.actionType === 'recovery'
          ? 'Reset your Sanchay password'
          : 'Your Sanchay sign-in link'

      html = isSignup
        ? buildVerificationEmailHtml({
            confirmationUrl,
            siteUrl,
            displayName,
          })
        : buildAuthActionEmailHtml({
            actionType: item.actionType,
            actionUrl: confirmationUrl,
            siteUrl,
            displayName,
          })
    }

    const sendResult = await sendBrevoEmail({
      apiKey: brevoApiKey,
      fromEmail,
      fromName,
      toEmail: item.toEmail,
      toName: displayName,
      subject,
      html,
    })

    if (!sendResult.ok) {
      return new Response(JSON.stringify({ error: sendResult.error }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  }

  return new Response(JSON.stringify({}), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
