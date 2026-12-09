'use client'

import { useState } from 'react'
import Button from '@/components/UI/Button'
import { useToast } from '@/components/UI/ToastProvider'
import { aiApi } from '@/lib/api'
import type { FollowUpAnswerResponse, FollowUpView } from '@/lib/api/ai'

const MAX_ANSWER_CHARS = 2000

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })

/**
 * The follow-up questions after a passing check (block 6, decision 5). The
 * skill shows as verified only once the answers fit the evidence.
 */
export default function FollowUpQuestions({
  followUp,
  skillName,
  onAnswered,
  className = '',
}: {
  followUp: FollowUpView
  skillName: string
  onAnswered: (result: FollowUpAnswerResponse['data']) => void
  className?: string
}) {
  const { addToast } = useToast()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  const complete = followUp.questions.every((q) => (answers[q.id] ?? '').trim().length > 0)

  const submit = async () => {
    if (!complete || submitting) return
    setSubmitting(true)
    try {
      const response = await aiApi.answerFollowUp(
        followUp.analysisId,
        followUp.questions.map((q) => ({ id: q.id, answer: (answers[q.id] ?? '').trim() }))
      )
      onAnswered(response.data)
      addToast({
        type: response.data.verified ? 'success' : 'info',
        title: response.data.verified ? 'Skill verified' : 'Not verified yet',
        message: response.data.verified
          ? `${skillName} now shows as verified on your profile.`
          : 'Your answers did not match the evidence closely enough. Add evidence and run a new check.',
      })
    } catch (error) {
      addToast({
        type: 'error',
        title: 'Answers not sent',
        message: error instanceof Error ? error.message : 'Try again in a moment.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (followUp.status === 'answered') {
    return (
      <div className={className}>
        <h3 className="text-sm font-normal text-ink-muted">Follow-up questions</h3>
        <p
          className={`mt-3 text-[0.9375rem] ${followUp.passed ? 'text-verified-ink' : 'text-ink'}`}
        >
          {followUp.passed
            ? 'Your answers matched the evidence.'
            : 'Your answers did not match the evidence closely enough.'}
        </p>
        {followUp.explanation && (
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-muted">
            {followUp.explanation}
          </p>
        )}
      </div>
    )
  }

  if (followUp.status === 'expired') {
    return (
      <div className={className}>
        <h3 className="text-sm font-normal text-ink-muted">Follow-up questions</h3>
        <p className="mt-3 text-[0.9375rem] text-ink-muted">
          These questions are closed: they were not answered within 7 days, or a newer check
          replaced them. Run a new check to verify {skillName}.
        </p>
      </div>
    )
  }

  return (
    <div className={className}>
      <h3 className="text-sm font-normal text-ink-muted">One last step</h3>
      <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink">
        Your evidence passed. Answer{' '}
        {followUp.questions.length === 1 ? 'this question' : 'these questions'} about your work by{' '}
        {formatDate(followUp.expiresAt)} and {skillName} shows as verified. A few sentences is
        enough.
      </p>
      <ol className="mt-6 space-y-6">
        {followUp.questions.map((q, index) => (
          <li key={q.id}>
            <label htmlFor={`follow-up-${q.id}`} className="metalab-label">
              {index + 1}. {q.question}
            </label>
            <textarea
              id={`follow-up-${q.id}`}
              value={answers[q.id] ?? ''}
              onChange={(event) =>
                setAnswers((prev) => ({
                  ...prev,
                  [q.id]: event.target.value.slice(0, MAX_ANSWER_CHARS),
                }))
              }
              rows={4}
              maxLength={MAX_ANSWER_CHARS}
              className="metalab-input leading-relaxed"
            />
          </li>
        ))}
      </ol>
      <Button className="mt-6" onClick={submit} isLoading={submitting} disabled={!complete}>
        {submitting ? 'Checking your answers' : 'Send answers'}
      </Button>
    </div>
  )
}
