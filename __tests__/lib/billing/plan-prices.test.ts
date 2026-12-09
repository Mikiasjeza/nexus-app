/**
 * @jest-environment node
 */

const PRICE_VARS = [
  'NEXT_PUBLIC_PLAN_PRICE_PRO_CENTS',
  'NEXT_PUBLIC_PLAN_PRICE_CAREER_PLUS_CENTS',
  'NEXT_PUBLIC_PLAN_PRICE_BUSINESS_CENTS',
]

function loadPlans(env: Record<string, string>) {
  const saved = { ...process.env }
  for (const name of PRICE_VARS) delete process.env[name]
  Object.assign(process.env, env)
  let plans: typeof import('@/lib/plans') | undefined
  jest.isolateModules(() => {
    plans = require('@/lib/plans')
  })
  process.env = saved
  return plans!
}

describe('configurable plan prices', () => {
  it("keeps today's prices when nothing is configured", () => {
    const { PLAN_INFO, DEFAULT_PLAN_PRICES } = loadPlans({})
    expect(DEFAULT_PLAN_PRICES).toEqual({ pro: 999, career_plus: 1999, business: 4900 })
    expect(PLAN_INFO.free.price).toBe(0)
    expect(PLAN_INFO.pro.price).toBe(999)
    expect(PLAN_INFO.career_plus.price).toBe(1999)
    expect(PLAN_INFO.business.price).toBe(4900)
  })

  it('uses a configured price for each tier', () => {
    const { PLAN_INFO } = loadPlans({
      NEXT_PUBLIC_PLAN_PRICE_PRO_CENTS: '1299',
      NEXT_PUBLIC_PLAN_PRICE_CAREER_PLUS_CENTS: ' 2499 ',
      NEXT_PUBLIC_PLAN_PRICE_BUSINESS_CENTS: '7900',
    })
    expect(PLAN_INFO.pro.price).toBe(1299)
    expect(PLAN_INFO.career_plus.price).toBe(2499)
    expect(PLAN_INFO.business.price).toBe(7900)
  })

  it.each(['', 'abc', '49.99', '-100', '0', '49', '1e4', '1234567890'])(
    'ignores the invalid value %p and keeps the default',
    (value) => {
      const { PLAN_INFO } = loadPlans({ NEXT_PUBLIC_PLAN_PRICE_BUSINESS_CENTS: value })
      expect(PLAN_INFO.business.price).toBe(4900)
    }
  )

  it('keeps every paid plan paid', () => {
    const { PAID_PLANS } = loadPlans({ NEXT_PUBLIC_PLAN_PRICE_PRO_CENTS: '0' })
    expect(PAID_PLANS).toEqual(['pro', 'career_plus', 'business'])
  })

  it('configuredPrice accepts whole cents of at least 50', () => {
    const { configuredPrice } = loadPlans({})
    expect(configuredPrice('50', 1)).toBe(50)
    expect(configuredPrice(undefined, 7)).toBe(7)
    expect(configuredPrice('4900', 1)).toBe(4900)
  })
})
