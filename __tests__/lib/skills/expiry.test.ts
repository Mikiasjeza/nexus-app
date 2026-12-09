import {
  daysUntilExpiry,
  isReminderDue,
  isVerificationLive,
  liveVerifiedSince,
  liveVerifiedWhere,
  verificationExpiresAt,
  withLiveVerification,
} from '@/lib/skills/expiry'

const NOW = new Date('2026-12-09T12:00:00Z')

describe('verification expiry', () => {
  it('ends a verification 12 months after its verified date', () => {
    expect(verificationExpiresAt('2025-12-10T00:00:00Z')?.toISOString()).toBe(
      '2026-12-10T00:00:00.000Z'
    )
    expect(verificationExpiresAt(null)).toBeNull()
  })

  it('counts a verification only until it is 12 months old', () => {
    expect(isVerificationLive({ verified: true, verifiedAt: '2026-01-01T00:00:00Z' }, NOW)).toBe(
      true
    )
    expect(isVerificationLive({ verified: true, verifiedAt: '2025-12-09T11:00:00Z' }, NOW)).toBe(
      false
    )
    expect(isVerificationLive({ verified: false, verifiedAt: '2026-11-01T00:00:00Z' }, NOW)).toBe(
      false
    )
  })

  it('keeps counting a verified skill with no date until one is filled in', () => {
    expect(isVerificationLive({ verified: true, verifiedAt: null }, NOW)).toBe(true)
  })

  it('returns the same object when nothing changes, a copy marked unverified otherwise', () => {
    const live = { verified: true, verifiedAt: '2026-06-01T00:00:00Z', name: 'Go' }
    expect(withLiveVerification(live, NOW)).toBe(live)
    const old = { verified: true, verifiedAt: '2025-01-01T00:00:00Z', name: 'Go' }
    expect(withLiveVerification(old, NOW)).toEqual({ ...old, verified: false })
    expect(old.verified).toBe(true)
  })

  it('builds the matching database condition', () => {
    expect(liveVerifiedSince(NOW).toISOString()).toBe('2025-12-09T12:00:00.000Z')
    expect(liveVerifiedWhere(NOW)).toEqual({
      verified: true,
      OR: [{ verifiedAt: null }, { verifiedAt: { gt: new Date('2025-12-09T12:00:00Z') } }],
    })
  })

  it('counts days to the end', () => {
    expect(daysUntilExpiry('2026-01-08T12:00:00Z', NOW)).toBe(30)
    expect(daysUntilExpiry(null, NOW)).toBeNull()
  })
})

describe('isReminderDue', () => {
  const inWindow = '2026-01-01T00:00:00Z' // ends 1 January 2027, 23 days away

  it('is due once inside the last 30 days', () => {
    expect(isReminderDue({ verified: true, verifiedAt: inWindow }, NOW)).toBe(true)
    expect(isReminderDue({ verified: true, verifiedAt: '2026-03-01T00:00:00Z' }, NOW)).toBe(false)
  })

  it('is not sent twice for the same verification', () => {
    expect(
      isReminderDue(
        { verified: true, verifiedAt: inWindow, reminderSentAt: '2026-12-05T00:00:00Z' },
        NOW
      )
    ).toBe(false)
  })

  it('is due again after the skill is re-verified', () => {
    expect(
      isReminderDue(
        { verified: true, verifiedAt: inWindow, reminderSentAt: '2025-12-15T00:00:00Z' },
        NOW
      )
    ).toBe(true)
  })

  it('is never due for unverified, undated or already expired skills', () => {
    expect(isReminderDue({ verified: false, verifiedAt: inWindow }, NOW)).toBe(false)
    expect(isReminderDue({ verified: true, verifiedAt: null }, NOW)).toBe(false)
    expect(isReminderDue({ verified: true, verifiedAt: '2025-01-01T00:00:00Z' }, NOW)).toBe(false)
  })
})
