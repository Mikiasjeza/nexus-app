/**
 * @jest-environment node
 */

const mockDb = {
  subscription: { findUnique: jest.fn() },
}

jest.mock('@/lib/db', () => ({
  get prisma() {
    return mockDb
  },
}))
jest.mock('@/lib/plan-usage', () => ({ getEffectivePlan: jest.fn() }))
jest.mock('@/lib/billing/usage', () => ({ getAllowanceSummary: jest.fn() }))

import { companyCan, decideCompanyFeature } from '@/lib/billing/entitlements'
import {
  COMPANY_FEATURE_LABELS,
  COMPANY_FEATURE_PLANS,
  cheapestCompanyPlanWith,
  companyPlanHas,
  type CompanyFeature,
} from '@/lib/plans'

const FEATURES = Object.keys(COMPANY_FEATURE_PLANS) as CompanyFeature[]

beforeEach(() => {
  jest.clearAllMocks()
  mockDb.subscription.findUnique.mockResolvedValue(null)
})

describe('employer feature gate', () => {
  it('labels every feature', () => {
    for (const feature of FEATURES) expect(COMPANY_FEATURE_LABELS[feature]).toBeTruthy()
  })

  it('opens every employer feature to every company for now (decision 1)', async () => {
    for (const feature of FEATURES) {
      expect(COMPANY_FEATURE_PLANS[feature]).toBe('all')
      await expect(companyCan('co_1', feature)).resolves.toEqual({
        allowed: true,
        plan: 'free',
      })
    }
    expect(mockDb.subscription.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 'co_1' } })
    )
  })

  it('reads the company plan from its subscription', async () => {
    mockDb.subscription.findUnique.mockResolvedValue({
      plan: 'business',
      status: 'active',
      currentPeriodStart: new Date(),
    })
    await expect(companyCan('co_2', 'talent_notes')).resolves.toEqual({
      allowed: true,
      plan: 'business',
    })
  })

  describe('when a feature is limited to a tier', () => {
    const original = COMPANY_FEATURE_PLANS.verified_digest
    beforeEach(() => {
      COMPANY_FEATURE_PLANS.verified_digest = ['business']
    })
    afterEach(() => {
      COMPANY_FEATURE_PLANS.verified_digest = original
    })

    it('allows only that tier and names it as the upgrade', () => {
      expect(companyPlanHas('business', 'verified_digest')).toBe(true)
      expect(companyPlanHas('free', 'verified_digest')).toBe(false)
      expect(cheapestCompanyPlanWith('verified_digest')).toBe('business')
      const decision = decideCompanyFeature('free', 'verified_digest')
      expect(decision).toMatchObject({ allowed: false, plan: 'free', upgradeTo: 'business' })
      expect(decision.allowed === false && decision.reason).toContain('Business')
    })

    it('denies a free company through companyCan', async () => {
      await expect(companyCan('co_3', 'verified_digest')).resolves.toMatchObject({
        allowed: false,
        upgradeTo: 'business',
      })
    })
  })
})
