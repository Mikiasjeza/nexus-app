/**
 * GET /api/cron/billing-check — run daily by Vercel Cron (vercel.json).
 * Alerts (to Sentry) on AI spend against AI_MONTHLY_BUDGET_USD, failing
 * Stripe webhooks and mismatched prices, and frees lapsed promotion holds.
 * Also deletes camera proctoring stills older than 30 days, and ends skill
 * verifications after 12 months with reminders (lib/skills/expiry-job.ts),
 * and closes follow-up questions left unanswered for 7 days (lib/ai/follow-up.ts).
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; without the secret
 * configured, the check refuses to run.
 */

import { NextResponse } from 'next/server'
import { runBillingCheck } from '@/lib/billing/admin'
import { purgeOldSnapshots } from '@/lib/assessments/snapshot-retention'
import { runSkillExpiry } from '@/lib/skills/expiry-job'
import { expireFollowUps } from '@/lib/ai/follow-up'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET is not set' }, { status: 503 })
  }
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // Retention runs on its own, so a billing failure never keeps old photos.
  const snapshotsDeleted = await purgeOldSnapshots().catch((error) => {
    console.error('Snapshot cleanup failed:', error)
    return null
  })
  // Skill expiry also runs on its own, so neither job can stop the other.
  const skillExpiry = await runSkillExpiry().catch((error) => {
    console.error('Skill expiry failed:', error)
    return null
  })
  const followUpsExpired = await expireFollowUps().catch((error) => {
    console.error('Follow-up expiry failed:', error)
    return null
  })
  try {
    return NextResponse.json({
      ...(await runBillingCheck()),
      snapshotsDeleted,
      skillExpiry,
      followUpsExpired,
    })
  } catch (error) {
    console.error('Billing check failed:', error)
    return NextResponse.json({ error: 'Billing check failed' }, { status: 500 })
  }
}
