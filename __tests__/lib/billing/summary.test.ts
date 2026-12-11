/**
 * @jest-environment node
 *
 * The billing summary (Settings) and the signed-in part of the pricing page.
 */

import { billingSummary, viewerBilling } from '@/lib/billing/summary'
import { roundTrips } from '@/test-utils/db-round-trips'

jest.mock('@sentry/nextjs', () => ({ logger: { error: jest.fn() } }))
jest.mock('@/lib/billing/catalog', () => ({
  PURCHASE_BLOCK_MESSAGES: {},
  purchasability: jest.fn(),
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    subscription: { findUnique: jest.fn() },
    promotion: { findUnique: jest.fn(), findMany: jest.fn() },
    promotionRedemption: { findUnique: jest.fn(), count: jest.fn() },
    usagePeriod: { findUnique: jest.fn(), findMany: jest.fn() },
    waitlistEntry: { findMany: jest.fn() },
    aIAnalysis: { count: jest.fn() },
  },
}))

type Mock = jest.Mock
const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: Record<string, Record<string, Mock>>
}

const now = new Date('2026-12-10T12:00:00Z')
const subscription = {
  plan: 'pro',
  status: 'active',
  stripeSubscriptionId: 'sub_1',
  currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
  currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
  cancelAtPeriodEnd: false,
  canceledAt: null,
  promotionId: null,
  discountEndsAt: null,
  firstPaidAt: null,
}
const founding = {
  id: 'promo_founding_pro',
  code: 'founding-pro',
  name: 'Founding member',
  planId: 'pro',
  priceCents: 699,
  durationMonths: 12,
  maxRedemptions: 100,
  startsAt: null,
  endsAt: null,
  active: true,
  stripeCouponId: null,
}

let db: ReturnType<typeof roundTrips>
const answer = (query: string, value: unknown) => {
  const [model, method] = query.split('.')
  prisma[model][method].mockImplementation(db.answers(query, value))
}
const fail = (query: string) => {
  const [model, method] = query.split('.')
  prisma[model][method].mockImplementation(db.fails(query, new Error(`${query} failed`)))
}

beforeEach(() => {
  jest.clearAllMocks()
  db = roundTrips()
  answer('subscription.findUnique', subscription)
  answer('promotion.findMany', [])
  answer('promotionRedemption.findUnique', null)
  answer('promotionRedemption.count', 10)
  answer('usagePeriod.findUnique', { formalUsed: 2 })
  answer('usagePeriod.findMany', [])
  answer('waitlistEntry.findMany', [{ plan: 'career_plus' }])
  answer('aIAnalysis.count', 3)
})

describe('billingSummary', () => {
  it('reads the plan, allowance, offer, waitlist and usage at the same time', async () => {
    const summary = await billingSummary('u1', now)
    expect(summary).toMatchObject({
      plan: 'pro',
      subscription: { plan: 'pro', status: 'active', hasStripeSubscription: true },
      allowance: { plan: 'pro', used: 2 },
      promotion: null,
      waitlist: ['career_plus'],
      aiVerifications: { used: 3 },
    })
    expect(db.elapsed()).toBe(1)
  })

  it('checks a running offer in its own chain, beside the rest', async () => {
    answer('promotion.findMany', [founding])
    answer('subscription.findUnique', null)
    const summary = await billingSummary('u1', now)
    expect(summary.promotion).toEqual({ eligible: true, reason: null })
    // offers (1), places taken (1), this person's use of it (1), places again (1)
    expect(db.elapsed()).toBe(4)
  })

  it('fails as before when the subscription cannot be read', async () => {
    fail('subscription.findUnique')
    await expect(billingSummary('u1', now)).rejects.toThrow('subscription.findUnique failed')
  })

  it('fails as before when the usage count cannot be read', async () => {
    fail('aIAnalysis.count')
    await expect(billingSummary('u1', now)).rejects.toThrow('aIAnalysis.count failed')
  })

  it('leaves out the parts that fail on their own, as before', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    fail('usagePeriod.findUnique')
    fail('promotion.findMany')
    fail('waitlistEntry.findMany')
    fail('usagePeriod.findMany')
    const summary = await billingSummary('u1', now)
    expect(summary).toMatchObject({
      plan: 'pro',
      allowance: null,
      promotion: null,
      waitlist: [],
      history: [],
    })
  })
})

describe('viewerBilling', () => {
  it('answers in one round trip when no offer is running', async () => {
    expect(await viewerBilling('u1', now)).toMatchObject({ plan: 'pro', waitlist: ['career_plus'] })
    expect(db.elapsed()).toBe(1)
  })

  it('shows the discounted price while a promotion applies', async () => {
    answer('subscription.findUnique', {
      ...subscription,
      promotionId: 'promo_founding_pro',
      discountEndsAt: new Date('2027-06-01T00:00:00Z'),
    })
    answer('promotion.findUnique', { name: 'Founding member', priceCents: 699 })
    const viewer = await viewerBilling('u1', now)
    expect(viewer.subscription).toMatchObject({ priceCents: 699 })
    expect(db.elapsed()).toBe(2) // subscription, then its promotion
  })
})
