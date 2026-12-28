function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\u2014/g, '&mdash;')
    .replace(/\u2013/g, '&ndash;')
}

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin
    }
  } catch {
    // Fallback below
  }
  return ''
}

function renderEmailLayout(params: {
  title: string
  preheader: string
  siteUrl: string
  bodyHtml: string
  footerNote: string
}): string {
  const baseUrl = normalizeBaseUrl(params.siteUrl)
  const logoSrc = baseUrl ? `${baseUrl}/icons/icon-192.png` : ''
  const brandLink = baseUrl || '#'

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#0f766e 0%,#14b8a6 100%);background-color:#0f766e;padding:24px 28px;">
              <a href="${escapeHtml(brandLink)}" style="text-decoration:none;display:inline-block;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="vertical-align:middle;padding-right:12px;">
                      ${
                        logoSrc
                          ? `<img src="${escapeHtml(logoSrc)}" alt="Sanchay Logo" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:12px;background-color:#0f766e;border:1px solid rgba(255,255,255,0.28);color:#ffffff;font-weight:700;font-size:20px;line-height:44px;text-align:center;" />`
                          : `<div style="width:44px;height:44px;border-radius:12px;background-color:#0d9488;border:1px solid rgba(255,255,255,0.28);color:#ffffff;font-weight:800;font-size:22px;line-height:44px;text-align:center;">S</div>`
                      }
                    </td>
                    <td style="vertical-align:middle;">
                      <div style="font-size:21px;font-weight:800;letter-spacing:0.6px;color:#ffffff;line-height:1.2;">Sanchay</div>
                      <div style="font-size:12px;color:#ccfbf1;letter-spacing:0.2px;margin-top:2px;">Offline-First Personal Finance</div>
                    </td>
                  </tr>
                </table>
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 28px 24px 28px;">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#64748b;">
              <div>${escapeHtml(params.footerNote)}</div>
              <div style="margin-top:6px;color:#94a3b8;">Sanchay (&#2360;&#2306;&#2330;&#2351;) &bull; Private, offline-first personal finance manager</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export function buildVerificationEmailHtml(params: {
  confirmationUrl: string
  siteUrl: string
  displayName?: string | null
}): string {
  const safeName = params.displayName?.trim()
  const greeting = safeName ? `Hi ${escapeHtml(safeName)},` : 'Welcome to Sanchay,'
  const safeUrl = escapeHtml(params.confirmationUrl)

  return renderEmailLayout({
    title: 'Verify your Sanchay email address',
    preheader: 'Confirm your email address to activate your Sanchay account.',
    siteUrl: params.siteUrl,
    footerNote:
      'If you did not create a Sanchay account, you can safely ignore this email \u2014 your address will not be activated.',
    bodyHtml: `
      <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:700;color:#0f172a;line-height:1.3;">Verify your email address</h1>
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${greeting}</p>
      <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;">
        Thanks for signing up for <strong>Sanchay</strong>. Please confirm your email address using the button below to activate your account and enable encrypted cloud sync across devices.
      </p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px 0;">
        <tr>
          <td align="center" style="border-radius:10px;background-color:#0f766e;">
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">Verify Email Address</a>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;color:#64748b;">
        If the button above does not work, copy and paste this verification link into your browser:
      </p>
      <p style="margin:0;padding:12px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;line-height:1.5;color:#0f766e;word-break:break-all;">
        <a href="${safeUrl}" style="color:#0f766e;text-decoration:underline;">${safeUrl}</a>
      </p>
    `,
  })
}

export function buildWelcomeEmailHtml(params: {
  appUrl: string
  siteUrl: string
  displayName?: string | null
}): string {
  const safeName = params.displayName?.trim()
  const greeting = safeName ? `Hi ${escapeHtml(safeName)},` : 'Hello,'
  const safeAppUrl = escapeHtml(normalizeBaseUrl(params.appUrl) || '#')

  return renderEmailLayout({
    title: 'Welcome to Sanchay!',
    preheader: 'Your Sanchay account is verified and ready. Start tracking offline with full privacy.',
    siteUrl: params.siteUrl,
    footerNote:
      'You are receiving this confirmation because your Sanchay email address was verified and your account is active.',
    bodyHtml: `
      <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:700;color:#0f172a;line-height:1.3;">Welcome to Sanchay!</h1>
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${greeting}</p>
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#334155;">
        Your <strong>Sanchay</strong> account is verified and ready to go. Here is how to get the most out of your ledger:
      </p>
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 24px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
        <tr>
          <td style="padding:16px 18px;font-size:14px;line-height:1.65;color:#334155;">
            <div style="margin-bottom:8px;"><strong style="color:#0f766e;">1. Log offline, sync anywhere:</strong> Entries save instantly to your device and sync automatically when online.</div>
            <div style="margin-bottom:8px;"><strong style="color:#0f766e;">2. Track accounts &amp; cards:</strong> Separate billed credit card payables, loans, investments, budgets, and IOUs.</div>
            <div><strong style="color:#0f766e;">3. Own your backups:</strong> Export CSV, Excel, PDF, or 600k-PBKDF2 encrypted <code>.sanchay.enc</code> snapshots anytime.</div>
          </td>
        </tr>
      </table>
      <table role="presentation" cellpadding="0" cellspacing="0">
        <tr>
          <td align="center" style="border-radius:10px;background-color:#0f766e;">
            <a href="${safeAppUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">Open Sanchay</a>
          </td>
        </tr>
      </table>
    `,
  })
}

export function buildEmailChangeConfirmHtml(params: {
  confirmationUrl: string
  siteUrl: string
  target: 'current' | 'new'
  token?: string | null
  displayName?: string | null
}): string {
  const safeName = params.displayName?.trim()
  const greeting = safeName ? `Hi ${escapeHtml(safeName)},` : 'Hello,'
  const safeUrl = escapeHtml(params.confirmationUrl)
  const isCurrent = params.target === 'current'
  const heading = isCurrent
    ? 'Confirm your email change request'
    : 'Confirm your new email address'
  const bodyCopy = isCurrent
    ? 'We received a request to change the email address on your Sanchay account. Both your current and new addresses must confirm before the change takes effect. Click below to confirm from your current address.'
    : 'Please confirm this new email address for your Sanchay account. Your email will update only after both your current and new addresses are confirmed.'
  const buttonText = isCurrent ? 'Confirm Email Change' : 'Confirm New Email'
  const codeBlock = params.token
    ? `<p style="margin:0 0 18px 0;font-size:13px;line-height:1.5;color:#475569;">One-time code: <strong style="font-family:monospace;color:#0f172a;">${escapeHtml(params.token)}</strong></p>`
    : ''

  return renderEmailLayout({
    title: heading,
    preheader: bodyCopy,
    siteUrl: params.siteUrl,
    footerNote:
      'If you did not request an email change, ignore this email and change your Sanchay password immediately.',
    bodyHtml: `
      <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:700;color:#0f172a;line-height:1.3;">${heading}</h1>
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${greeting}</p>
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#334155;">${bodyCopy}</p>
      ${codeBlock}
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px 0;">
        <tr>
          <td align="center" style="border-radius:10px;background-color:#0f766e;">
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">${buttonText}</a>
          </td>
        </tr>
      </table>
      <p style="margin:0;padding:12px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;line-height:1.5;color:#0f766e;word-break:break-all;">
        <a href="${safeUrl}" style="color:#0f766e;text-decoration:underline;">${safeUrl}</a>
      </p>
    `,
  })
}

export function buildEmailChangedNoticeHtml(params: {
  siteUrl: string
  oldEmail: string
  newEmail?: string | null
  displayName?: string | null
}): string {
  const safeName = params.displayName?.trim()
  const greeting = safeName ? `Hi ${escapeHtml(safeName)},` : 'Hello,'
  const newLabel = params.newEmail?.trim()
    ? `<strong>${escapeHtml(params.newEmail.trim())}</strong>`
    : 'a new email address'

  return renderEmailLayout({
    title: 'Your Sanchay email address was changed',
    preheader: 'Security alert: the email address on your Sanchay account has been updated.',
    siteUrl: params.siteUrl,
    footerNote:
      'If you did not make this change, contact us immediately at sanchay@mritunjaylive.in.',
    bodyHtml: `
      <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:700;color:#0f172a;line-height:1.3;">Your email address was changed</h1>
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${greeting}</p>
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
        The email address on your <strong>Sanchay</strong> account was changed from <strong>${escapeHtml(params.oldEmail)}</strong> to ${newLabel}.
      </p>
      <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#334155;">
        You can only change your email once every 365 days. If you made this change, no further action is needed.
      </p>
      <p style="margin:0;padding:12px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.5;color:#991b1b;">
        Did not authorize this change? Email <strong>sanchay@mritunjaylive.in</strong> right away to secure your account.
      </p>
    `,
  })
}

export function buildAuthActionEmailHtml(params: {
  actionType: string
  actionUrl: string
  siteUrl: string
  displayName?: string | null
}): string {
  const safeName = params.displayName?.trim()
  const greeting = safeName ? `Hi ${escapeHtml(safeName)},` : 'Hello,'
  const safeUrl = escapeHtml(params.actionUrl)
  const isRecovery = params.actionType === 'recovery'
  const heading = isRecovery ? 'Reset your Sanchay password' : 'Sign in to Sanchay'
  const buttonText = isRecovery ? 'Reset Password' : 'Continue to Sanchay'
  const bodyCopy = isRecovery
    ? 'We received a request to reset the password for your Sanchay account. Use the button below to choose a new password.'
    : 'Use the secure one-time link below to sign in to your Sanchay account.'

  return renderEmailLayout({
    title: heading,
    preheader: bodyCopy,
    siteUrl: params.siteUrl,
    footerNote: 'If you did not request this email, you can safely ignore it.',
    bodyHtml: `
      <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:700;color:#0f172a;line-height:1.3;">${heading}</h1>
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${greeting}</p>
      <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;">${bodyCopy}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px 0;">
        <tr>
          <td align="center" style="border-radius:10px;background-color:#0f766e;">
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">${buttonText}</a>
          </td>
        </tr>
      </table>
      <p style="margin:0;padding:12px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;line-height:1.5;color:#0f766e;word-break:break-all;">
        <a href="${safeUrl}" style="color:#0f766e;text-decoration:underline;">${safeUrl}</a>
      </p>
    `,
  })
}
