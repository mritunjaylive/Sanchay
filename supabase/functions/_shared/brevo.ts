export interface BrevoEmailPayload {
  apiKey: string
  fromEmail: string
  fromName: string
  toEmail: string
  toName?: string | null | undefined
  subject: string
  html: string
}

export async function sendBrevoEmail(
  payload: BrevoEmailPayload,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const recipientName = payload.toName?.trim() || payload.toEmail.split('@')[0] || 'Sanchay User'

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': payload.apiKey,
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: {
        name: payload.fromName,
        email: payload.fromEmail,
      },
      to: [
        {
          email: payload.toEmail,
          name: recipientName,
        },
      ],
      subject: payload.subject,
      htmlContent: payload.html,
    }),
  })

  if (!response.ok) {
    const errText = await response.text().catch(() => 'Brevo API failure')
    return { ok: false, status: response.status, error: errText }
  }

  return { ok: true }
}
