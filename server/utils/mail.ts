import { APIError } from 'better-auth/api'

export const linkLifetime = 10 * 60

export function mailConfigured() {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() &&
    /^[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+$/.test(process.env.RESEND_FROM_EMAIL?.trim() ?? '')
  )
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

async function deliver(email: string, subject: string, text: string, content: string) {
  if (!mailConfigured())
    throw new APIError('SERVICE_UNAVAILABLE', { message: 'Email delivery is unavailable.' })
  const html = `<div style="background:#f6f6f9;padding:32px 14px;font:16px/1.55 Arial,sans-serif;color:#171622">
    <div style="max-width:440px;margin:auto;padding:32px;background:white;border-radius:18px">
      <strong style="font-size:20px;color:#cc2239">Switchlog</strong>
      <h1 style="font-size:24px;margin:24px 0 12px">${subject}</h1>
      ${content}
      <p style="color:#656473;font-size:14px">This request expires in 10 minutes. If you didn’t request it, you can ignore this email.</p>
    </div></div>`
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Bearer ' + process.env.RESEND_API_KEY!.trim(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: 'Switchlog <' + process.env.RESEND_FROM_EMAIL!.trim() + '>',
      to: [email],
      subject,
      html,
      text: text + '\n\nExpires in 10 minutes. If you didn’t request this, ignore this email.'
    })
  }).catch(() => null)
  if (!response?.ok) {
    console.error('Resend delivery failed', response?.status ?? 'unreachable')
    throw new APIError('SERVICE_UNAVAILABLE', { message: 'Unable to send email. Please try again later.' })
  }
}

export async function sendLogin({ email, url, code }: { email: string; url: string; code: string }) {
  const link = new URL(url)
  // Keep email destinations on the configured Switchlog origin.
  link.searchParams.set('callbackURL', '/')
  link.searchParams.delete('newUserCallbackURL')
  link.searchParams.set('errorCallbackURL', '/?link=invalid')
  await deliver(
    email,
    'Sign in to Switchlog',
    'Open this one-time link to sign in:\n' +
      link.href +
      '\n\nUsing the Home Screen app? Enter this code there instead:\n' +
      code,
    `<p>Use this one-time link to open your Switchlog account. If you’re new, it will create your account.</p>
    <p style="margin:26px 0"><a style="background:#d72339;color:white;font-weight:bold;text-decoration:none;padding:14px 20px;border-radius:10px" href="${escapeHtml(link.href)}">Sign in to Switchlog</a></p>
    <p style="margin-bottom:6px">Using the Home Screen app? Enter this code there instead:</p>
    <p style="font:bold 30px monospace;letter-spacing:5px;margin:0 0 26px">${code}</p>`
  )
}

export async function sendDeletionCode({ user, token }: { user: { email: string }; token: string }) {
  await deliver(
    user.email,
    'Confirm account deletion',
    'Enter this code in Switchlog to permanently delete your account and play history:\n' + token,
    `<p>Enter this code in Switchlog to permanently delete your account and play history.</p>
    <p style="font:16px monospace;overflow-wrap:anywhere">${escapeHtml(token)}</p>`
  )
}
