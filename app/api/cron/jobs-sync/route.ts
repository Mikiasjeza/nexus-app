/**
 * GET /api/cron/jobs-sync: run daily by Vercel Cron (vercel.json).
 * Pulls real listings from USAJOBS, Greenhouse and Lever into ExternalJob,
 * then emails due job alerts, the daily saved-candidate alert emails, the
 * candidates' daily notification summaries (opt-in) and, early in each month,
 * the monthly digest of newly verified candidates (one cron, since the free
 * Vercel plan limits crons).
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; without it, refuses.
 */

import { NextResponse } from 'next/server'
import { syncJobs } from '@/lib/jobs/sync'
import { sendDueAlerts } from '@/lib/jobs/alerts'
import { sendDailyAlertEmails } from '@/lib/employer/alerts'
import { sendMonthlyDigest, type DigestReport } from '@/lib/employer/digest'
import { sendNotificationSummaries, type SummaryReport } from '@/lib/email/notification-summary'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const startedAt = Date.now()
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET is not set' }, { status: 503 })
  }
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const report = await syncJobs()
    console.log('Job sync:', JSON.stringify(report))
    let alerts: { sent: number; skipped: number } | { error: string }
    try {
      alerts = await sendDueAlerts()
    } catch (error) {
      console.error('Job alerts failed:', error)
      alerts = { error: 'alerts failed' }
    }
    let notificationSummaries: SummaryReport | { error: string }
    try {
      // Before the alert emails, which refresh the same preference rows that
      // stop a second summary in one hour. Stops early enough to leave the
      // digest its share of the time limit.
      notificationSummaries = await sendNotificationSummaries(new Date(), startedAt + 40_000)
    } catch (error) {
      console.error('Notification summaries failed:', error)
      notificationSummaries = { error: 'notification summaries failed' }
    }
    let candidateAlerts: { sent: number; skipped: number } | { error: string }
    try {
      candidateAlerts = await sendDailyAlertEmails()
    } catch (error) {
      console.error('Saved-candidate alert emails failed:', error)
      candidateAlerts = { error: 'candidate alerts failed' }
    }
    let digest: DigestReport | { error: string }
    try {
      // Leave a margin under the 60-second limit; what is left runs tomorrow.
      digest = await sendMonthlyDigest(new Date(), startedAt + 50_000)
    } catch (error) {
      console.error('Monthly digest failed:', error)
      digest = { error: 'digest failed' }
    }
    return NextResponse.json({
      ...report,
      alerts,
      candidateAlerts,
      notificationSummaries,
      digest,
    })
  } catch (error) {
    console.error('Job sync failed:', error)
    return NextResponse.json({ error: 'Job sync failed' }, { status: 500 })
  }
}
