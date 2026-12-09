import {
  isPublicSkillId,
  publicSkillPath,
  skillCredentialName,
  skillLinkedInUrl,
  skillValidUntil,
} from '@/lib/skills/public-links'

describe('public skill links', () => {
  it('accepts only 12-character lowercase hex ids', () => {
    expect(isPublicSkillId('0123456789ab')).toBe(true)
    expect(isPublicSkillId('0123456789AB')).toBe(false)
    expect(isPublicSkillId('0123456789a')).toBe(false)
    expect(isPublicSkillId('cl1234567890abcdef')).toBe(false)
    expect(isPublicSkillId('../../etc/pa')).toBe(false)
  })

  it('makes verifications last 12 months', () => {
    expect(skillValidUntil('2026-03-15T10:00:00.000Z')).toBe('2027-03-15T10:00:00.000Z')
    expect(skillValidUntil(null)).toBeNull()
    expect(skillValidUntil('not a date')).toBeNull()
  })

  it('names the certification after the skill and its level', () => {
    expect(skillCredentialName('TypeScript', 'advanced')).toBe('TypeScript (Advanced)')
    expect(publicSkillPath('0123456789ab')).toBe('/v/0123456789ab')
  })

  it('fills in LinkedIn with the verified month, a 12-month expiry and the page URL', () => {
    const url = new URL(
      skillLinkedInUrl(
        {
          publicId: '0123456789ab',
          name: 'TypeScript',
          level: 'expert',
          verifiedAt: '2026-11-20T12:00:00.000Z',
        },
        'https://nexus.example/'
      )
    )
    expect(url.origin).toBe('https://www.linkedin.com')
    const p = url.searchParams
    expect(p.get('name')).toBe('TypeScript (Expert)')
    expect(p.get('organizationName')).toBe('Nexus')
    expect(p.get('certId')).toBe('0123456789ab')
    expect(p.get('certUrl')).toBe('https://nexus.example/v/0123456789ab')
    expect([p.get('issueYear'), p.get('issueMonth')]).toEqual(['2026', '11'])
    expect([p.get('expirationYear'), p.get('expirationMonth')]).toEqual(['2027', '11'])
  })
})
