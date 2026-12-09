/**
 * API Route: follow-up questions for one AI check (block 6, decision 5).
 *
 * GET  /api/ai/analyze/{analysisId}/follow-up  the questions and their state
 * POST /api/ai/analyze/{analysisId}/follow-up  send answers: { answers: [{ id, answer }] }
 *
 * Only the person who ran the check can read or answer. Grading is one more AI
 * call that does not count as a new check against the monthly quota.
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { getSessionUserId } from '@/lib/auth/session'
import { rateLimit } from '@/lib/utils/rateLimit'
import { dbErrorResponse } from '@/lib/db-error'
import { aiClient } from '@/lib/ai/client'
import { MAX_ANSWER_CHARS, answerFollowUp, toFollowUpView } from '@/lib/ai/follow-up'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Context = { params: Promise<{ id: string }> }

const answerSchema = z.object({
  answers: z
    .array(
      z.object({
        id: z.string().min(1).max(20),
        answer: z.string().max(MAX_ANSWER_CHARS + 500),
      })
    )
    .min(1)
    .max(5),
})

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    const { id } = await params
    const row = await prisma.verificationFollowUp.findFirst({ where: { analysisId: id, userId } })
    if (!row) return NextResponse.json({ error: 'No follow-up questions' }, { status: 404 })
    return NextResponse.json({ data: toFollowUpView(row) })
  } catch (e) {
    console.error('Follow-up lookup error:', e)
    const dbErr = dbErrorResponse(e)
    if (dbErr) return dbErr
    return NextResponse.json({ error: 'Failed to load the questions' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

    const rl = rateLimit(`ai-follow-up:${userId}`, { maxRequests: 5, windowMs: 60000 })
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 })
    }

    const parsed = answerSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Answer every question' }, { status: 400 })
    }
    const { id } = await params

    const outcome = await answerFollowUp({
      userId,
      analysisId: id,
      answers: parsed.data.answers,
      grade: (system, prompt) => aiClient.completeJson(system, prompt, 1500),
    })

    if (outcome.status === 'not_found') {
      return NextResponse.json({ error: 'No follow-up questions' }, { status: 404 })
    }
    if (outcome.status === 'incomplete') {
      return NextResponse.json({ error: 'Answer every question' }, { status: 400 })
    }
    if (outcome.status === 'closed') {
      return NextResponse.json(
        {
          error:
            outcome.followUp.status === 'answered'
              ? 'These questions are already answered'
              : 'These questions are closed. Run a new check.',
          data: outcome.followUp,
        },
        { status: 409 }
      )
    }
    return NextResponse.json({
      success: true,
      data: {
        followUp: outcome.followUp,
        verified: outcome.verified,
        verifiedChanged: outcome.verifiedChanged,
      },
    })
  } catch (e) {
    console.error('Follow-up answer error:', e)
    const dbErr = dbErrorResponse(e)
    if (dbErr) return dbErr
    return NextResponse.json(
      { error: 'Your answers could not be checked. Try again in a moment.' },
      { status: 502 }
    )
  }
}
