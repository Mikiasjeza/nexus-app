/**
 * Email templates for transactional emails.
 */

import { escapeHtml } from '@/lib/utils/sanitize'

const baseUrl = () => process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

export function verificationEmailHtml(email: string, token: string): string {
  const url = `${baseUrl()}/auth/verify-email?token=${encodeURIComponent(token)}`
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:40px auto;padding:40px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
    <h1 style="margin:0 0 24px;font-size:24px;color:#111;">Verify your email</h1>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">
      Hi, please verify your email address by clicking the button below.
    </p>
    <a href="${url}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">
      Verify email
    </a>
    <p style="margin:24px 0 0;font-size:14px;color:#888;">
      This link expires in 24 hours. If you didn't create an account, you can ignore this email.
    </p>
    <p style="margin:16px 0 0;font-size:12px;color:#999;">
      <a href="${url}" style="color:#666;word-break:break-all;">${url}</a>
    </p>
  </div>
</body>
</html>
`
}

export function passwordResetEmailHtml(email: string, token: string): string {
  const url = `${baseUrl()}/auth/reset-password?token=${encodeURIComponent(token)}`
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your password</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:40px auto;padding:40px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
    <h1 style="margin:0 0 24px;font-size:24px;color:#111;">Reset your password</h1>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">
      You requested a password reset. Click the button below to choose a new password.
    </p>
    <a href="${url}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">
      Reset password
    </a>
    <p style="margin:24px 0 0;font-size:14px;color:#888;">
      This link expires in 1 hour. If you didn't request this, please ignore this email.
    </p>
    <p style="margin:16px 0 0;font-size:12px;color:#999;">
      <a href="${url}" style="color:#666;word-break:break-all;">${url}</a>
    </p>
  </div>
</body>
</html>
`
}

export type LoginAlertDetails = { name: string; device: string; when: string }

/** "New sign-in" alert. Every value is escaped: the device comes from a request header. */
export function loginAlertEmailHtml({ name, device, when }: LoginAlertDetails): string {
  const resetUrl = `${baseUrl()}/auth/forgot-password`
  const greeting = name ? `Hi ${escapeHtml(name)},` : 'Hi,'
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New sign-in to your Nexus account</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:40px auto;padding:40px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
    <h1 style="margin:0 0 24px;font-size:24px;color:#111;">New sign-in to your account</h1>
    <p style="margin:0 0 16px;font-size:16px;color:#444;line-height:1.6;">${greeting}</p>
    <p style="margin:0 0 16px;font-size:16px;color:#444;line-height:1.6;">
      Your Nexus account was just signed in to from a browser we haven&#39;t seen before.
    </p>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">
      <strong>Device:</strong> ${escapeHtml(device)}<br>
      <strong>Time:</strong> ${escapeHtml(when)}
    </p>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">
      If this was you, there&#39;s nothing to do. If it wasn&#39;t, reset your password now.
    </p>
    <a href="${resetUrl}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">
      Reset my password
    </a>
  </div>
</body>
</html>
`
}

export function loginAlertEmailText({ name, device, when }: LoginAlertDetails): string {
  return [
    name ? `Hi ${name},` : 'Hi,',
    '',
    "Your Nexus account was just signed in to from a browser we haven't seen before.",
    `Device: ${device}`,
    `Time: ${when}`,
    '',
    "If this was you, there's nothing to do. If it wasn't, reset your password:",
    `${baseUrl()}/auth/forgot-password`,
  ].join('\n')
}

export type InviteDetails = {
  companyName: string
  inviterName: string
  role: string
  url: string
  days: number
}

/** Team invite. Names are escaped: people choose their own and their company's. */
export function inviteEmailHtml({
  companyName,
  inviterName,
  role,
  url,
  days,
}: InviteDetails): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Join ${escapeHtml(companyName)} on Nexus</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:40px auto;padding:40px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
    <h1 style="margin:0 0 24px;font-size:24px;color:#111;">Join ${escapeHtml(companyName)} on Nexus</h1>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">
      ${escapeHtml(inviterName)} invited you to hire with ${escapeHtml(companyName)} on Nexus, as ${escapeHtml(role)}.
    </p>
    <a href="${url}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">
      Accept invite
    </a>
    <p style="margin:24px 0 0;font-size:14px;color:#888;">
      This invite expires in ${days} days. If you weren&#39;t expecting it, you can ignore this email.
    </p>
  </div>
</body>
</html>
`
}

export function inviteEmailText({
  companyName,
  inviterName,
  role,
  url,
  days,
}: InviteDetails): string {
  return [
    `${inviterName} invited you to hire with ${companyName} on Nexus, as ${role}.`,
    '',
    `Accept the invite: ${url}`,
    '',
    `It expires in ${days} days. If you weren't expecting it, you can ignore this email.`,
  ].join('\n')
}

export type EmployeeInviteDetails = {
  companyName: string
  inviterName: string
  skills: string[]
  message?: string | null
  url: string
  days: number
}

/**
 * Employee invite: the person's employer asks them to verify their skills.
 * Everything a company or person typed is escaped.
 */
export function employeeInviteEmailHtml({
  companyName,
  inviterName,
  skills,
  message,
  url,
  days,
}: EmployeeInviteDetails): string {
  const skillLine = skills.length
    ? `<p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">Skills they suggest: ${skills
        .map(escapeHtml)
        .join(', ')}</p>`
    : ''
  const note = message
    ? `<p style="margin:0 0 24px;padding:12px 16px;border-left:3px solid #ddd;font-size:15px;color:#444;line-height:1.6;white-space:pre-line;">${escapeHtml(message)}</p>`
    : ''
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(companyName)} invited you to verify your skills</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:40px auto;padding:40px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
    <h1 style="margin:0 0 24px;font-size:24px;color:#111;">Verify your skills with ${escapeHtml(companyName)}</h1>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">
      ${escapeHtml(inviterName)} at ${escapeHtml(companyName)} invited you to verify your skills on Nexus. If you accept, ${escapeHtml(companyName)} can see your verified skills while your passport is public. It doesn&#39;t give them access to anything else.
    </p>
    ${skillLine}
    ${note}
    <a href="${url}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">
      See the invite
    </a>
    <p style="margin:24px 0 0;font-size:14px;color:#888;">
      This invite expires in ${days} days. If you weren&#39;t expecting it, you can ignore this email.
    </p>
  </div>
</body>
</html>
`
}

export function employeeInviteEmailText({
  companyName,
  inviterName,
  skills,
  message,
  url,
  days,
}: EmployeeInviteDetails): string {
  return [
    `${inviterName} at ${companyName} invited you to verify your skills on Nexus.`,
    `If you accept, ${companyName} can see your verified skills while your passport is public. It doesn't give them access to anything else.`,
    ...(skills.length ? ['', `Skills they suggest: ${skills.join(', ')}`] : []),
    ...(message ? ['', message] : []),
    '',
    `See the invite: ${url}`,
    '',
    `It expires in ${days} days. If you weren't expecting it, you can ignore this email.`,
  ].join('\n')
}
