/**
 * GET /api/email/unsubscribe?list=alerts|digest|notifications&token=...
 * One-click unsubscribe from Nexus emails that carry an EmailPreference token
 * (saved-candidate alerts, the monthly digest). No sign-in needed: the link
 * itself is the proof. Turns that kind of email off and shows a short page.
 */

import { isEmailList, LIST_LABELS, unsubscribeFromList } from '@/lib/email/preferences'
import { rateLimit } from '@/lib/utils/rateLimit'

export const dynamic = 'force-dynamic'

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Nexus</title><style>body{font-family:system-ui,sans-serif;background:#171717;color:#f4f3ef;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}main{max-width:28rem}a{color:#f4f3ef}</style></head><body><main><h1>${title}</h1><p>${body}</p><p><a href="/">Back to Nexus</a></p></main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } }
  )

export async function GET(request: Request) {
  const ip = request.headers.get('x-forwarded-for') || 'unknown'
  if (!rateLimit(`email:unsub:${ip}`, { maxRequests: 20, windowMs: 60_000 }).allowed) {
    return page('Slow down', 'Too many requests. Try again in a minute.', 429)
  }
  const params = new URL(request.url).searchParams
  const list = params.get('list')
  const token = params.get('token') ?? ''
  if (!isEmailList(list)) {
    return page('Link not recognised', 'This unsubscribe link is incomplete.', 400)
  }
  const ok = await unsubscribeFromList(token, list).catch(() => false)
  return ok
    ? page('Unsubscribed', `You won’t get ${LIST_LABELS[list]} any more.`)
    : page(
        'Link expired',
        'This unsubscribe link is no longer valid. Each email carries a new link; use the one in the latest email.',
        400
      )
}
