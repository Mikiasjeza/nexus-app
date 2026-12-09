/**
 * Plan catalogue shared by the pricing page (client) and billing, quota and
 * entitlement code (server). Client-safe: no secrets, no Stripe SDK.
 *
 * `price` MUST equal the amount on the plan's Stripe Price. The server checks
 * that before it lets anyone buy (lib/billing/catalog.ts), so the pricing page
 * can never show one number while Stripe charges another.
 *
 * Paid prices can be changed without a code change: set the Vercel Config
 * value `NEXT_PUBLIC_PLAN_PRICE_<TIER>_CENTS` together with the matching
 * `STRIPE_<TIER>_PRICE_ID` (a new Stripe Price for the new amount) and
 * redeploy. Without a valid value the code default below (today's price) is
 * used, so nothing changes until both values are set.
 *
 * `features` lists only what the product does and enforces today. Planned
 * work goes in `comingSoon`, and a plan that isn't `available` is never sold.
 */

export type SubscriptionPlan = 'free' | 'pro' | 'career_plus' | 'business'

/** Plans that cost money, each with a Stripe price. */
export type PaidPlan = Exclude<SubscriptionPlan, 'free'>

/** Individual plans belong to a person; organization plans to a company. */
export type PlanAudience = 'individual' | 'organization'

/**
 * available: can be bought now. coming_soon: shown with a waitlist, not sold.
 * waitlist: shown with "contact sales" and a waitlist, not sold.
 */
export type PlanAvailability = 'available' | 'coming_soon' | 'waitlist'

/** Capabilities checked on the server (lib/billing/entitlements.ts). */
export type Entitlement =
  | 'advanced_feedback'
  | 'detailed_reports'
  | 'growth_analytics'
  | 'all_practice_challenges'
  | 'career_insights'
  | 'career_plan'
  | 'employer_assessments'

/** How each entitlement is described to the person who has (or lacks) it. */
export const ENTITLEMENT_LABELS: Record<Entitlement, string> = {
  advanced_feedback: 'The reason and evidence behind every assessment score',
  detailed_reports: 'Detailed assessment reports you can save as PDF',
  growth_analytics: 'Skill growth analytics across your assessments',
  all_practice_challenges: 'Every practice challenge for each skill',
  career_insights: 'The AI career coach and job matching',
  career_plan: 'Career+ roles, skill gaps, learning plans and passport insights',
  employer_assessments: 'Employer-sponsored candidate assessments',
}

export interface PlanLimits {
  /** Formal (credential-bearing) assessments per calendar month, UTC. */
  formalAssessments: number
  /** AI evidence verifications per calendar month. Enforced in /api/ai/analyze. */
  aiAnalyses: number
  /** -1 = unlimited. Not enforced anywhere: enforce in POST /api/skills before lowering. */
  skills: number
  evidenceUploads: number
  /** Organization plans: candidate assessments the organization sponsors per month. */
  sponsoredAssessments: number
  /** Company accounts: open job listings at once. -1 = unlimited. */
  openJobs: number
  /** Company accounts: people on the team, owner included, plus pending invites. */
  teamSeats: number
  /** Company accounts: employee invites waiting for an answer at once. -1 = unlimited. */
  employeeInvites: number
}

export interface PlanInfo {
  id: SubscriptionPlan
  name: string
  /** Monthly price in cents. */
  price: number
  audience: PlanAudience
  availability: PlanAvailability
  /** Highlighted on the pricing page. */
  recommended: boolean
  description: string
  features: string[]
  comingSoon: string[]
  entitlements: Entitlement[]
  limits: PlanLimits
}

/** Today's monthly prices in cents: used whenever no valid override is set. */
export const DEFAULT_PLAN_PRICES: Record<PaidPlan, number> = {
  pro: 999,
  career_plus: 1999,
  business: 4900,
}

/**
 * Price overrides from Vercel Config values. Each name is written out in full
 * so Next.js can inline it into the pricing page's browser code.
 */
const PRICE_OVERRIDES: Record<PaidPlan, string | undefined> = {
  pro: process.env.NEXT_PUBLIC_PLAN_PRICE_PRO_CENTS,
  career_plus: process.env.NEXT_PUBLIC_PLAN_PRICE_CAREER_PLUS_CENTS,
  business: process.env.NEXT_PUBLIC_PLAN_PRICE_BUSINESS_CENTS,
}

/** Stripe's smallest USD charge. */
const MIN_PRICE_CENTS = 50

/**
 * A configured price in whole cents, or `fallback` when the value is missing
 * or not a plain whole number of at least 50 cents (so a typo can't make a
 * plan free or show a broken price).
 */
export function configuredPrice(raw: string | undefined, fallback: number): number {
  const value = raw?.trim()
  if (!value || !/^\d{1,9}$/.test(value)) return fallback
  const cents = Number(value)
  return cents >= MIN_PRICE_CENTS ? cents : fallback
}

const priceOf = (plan: PaidPlan) =>
  configuredPrice(PRICE_OVERRIDES[plan], DEFAULT_PLAN_PRICES[plan])

const PRO_ENTITLEMENTS: Entitlement[] = [
  'advanced_feedback',
  'detailed_reports',
  'growth_analytics',
  'all_practice_challenges',
  'career_insights',
]

export const PLAN_INFO: Record<SubscriptionPlan, PlanInfo> = {
  free: {
    id: 'free',
    name: 'Free',
    price: 0,
    audience: 'individual',
    availability: 'available',
    recommended: false,
    description: 'Build your Skill Passport and earn credentials you keep.',
    features: [
      'Personal Skill Passport with a public profile link',
      '1 formal skill assessment per month',
      'Evidence-backed skill scores with basic AI feedback',
      'Verifiable skill credentials that stay valid without a subscription',
      'Practice rounds with one challenge per skill',
      'The full skill catalog',
      'Skill progress tracking and analytics',
      '10 AI evidence verifications per month',
    ],
    comingSoon: [],
    entitlements: [],
    limits: {
      formalAssessments: 1,
      aiAnalyses: 10,
      skills: -1,
      evidenceUploads: 10,
      sponsoredAssessments: 0,
      openJobs: 1,
      teamSeats: 2,
      employeeInvites: 25,
    },
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    price: priceOf('pro'),
    audience: 'individual',
    availability: 'available',
    recommended: true,
    description: 'For people actively proving their skills and planning their next move.',
    features: [
      'Everything in Free',
      '5 formal skill assessments per month',
      'Advanced AI feedback: the reason and evidence behind every score',
      'Detailed assessment reports you can save as PDF',
      'Skill growth analytics across your assessments',
      'Every practice challenge for each skill',
      'Career development insights from the AI career coach',
      '50 AI evidence verifications per month',
      'Priority email support',
    ],
    comingSoon: ['Personal Skill Passport customization'],
    entitlements: PRO_ENTITLEMENTS,
    limits: {
      formalAssessments: 5,
      aiAnalyses: 50,
      skills: -1,
      evidenceUploads: 100,
      sponsoredAssessments: 0,
      openJobs: 1,
      teamSeats: 2,
      employeeInvites: 25,
    },
  },
  career_plus: {
    id: 'career_plus',
    name: 'Career+',
    price: priceOf('career_plus'),
    audience: 'individual',
    availability: 'available',
    recommended: false,
    description:
      'Everything in Pro, plus a plan for your next role: where you fit, what to learn and who is looking.',
    features: [
      'Everything in Pro',
      '12 formal skill assessments per month',
      '100 AI evidence verifications per month',
      'Personalized career recommendations',
      'Skill gap analysis for any role',
      'Step-by-step learning plans with AI coaching',
      'Passport analytics: views and employer interest',
      'Skills employers are asking for, against yours',
    ],
    comingSoon: [],
    entitlements: [...PRO_ENTITLEMENTS, 'career_plan'],
    limits: {
      formalAssessments: 12,
      aiAnalyses: 100,
      skills: -1,
      evidenceUploads: 250,
      sponsoredAssessments: 0,
      openJobs: 1,
      teamSeats: 2,
      employeeInvites: 25,
    },
  },
  business: {
    id: 'business',
    name: 'Business',
    price: priceOf('business'),
    audience: 'organization',
    availability: 'available',
    recommended: false,
    description: 'For companies hiring on Nexus. Per company, per month.',
    features: [
      'Unlimited open job listings',
      'Up to 5 teammates',
      'Applicants, shortlists and messaging for every role',
      'Search candidates by verified skill',
    ],
    comingSoon: [
      '10 candidate assessment invitations per month',
      'Job-specific assessment requests',
      'Candidate assessment reports',
    ],
    entitlements: ['employer_assessments'],
    limits: {
      formalAssessments: 0,
      aiAnalyses: 0,
      skills: -1,
      evidenceUploads: 0,
      sponsoredAssessments: 10,
      openJobs: -1,
      teamSeats: 5,
      employeeInvites: 250,
    },
  },
}

/** Pricing-page order, which is also the upgrade order for individual plans. */
export const PLAN_ORDER: SubscriptionPlan[] = ['free', 'pro', 'career_plus', 'business']

export const PAID_PLANS = PLAN_ORDER.filter((plan) => PLAN_INFO[plan].price > 0)

export function isPlan(value: unknown): value is SubscriptionPlan {
  return typeof value === 'string' && value in PLAN_INFO
}

/** Reads a stored plan name, including retired ones; anything unknown is Free. */
export function normalizePlan(value: string | null | undefined): SubscriptionPlan {
  if (value === 'enterprise') return 'career_plus'
  if (value === 'professional') return 'pro'
  return isPlan(value) ? value : 'free'
}

export function hasEntitlement(plan: SubscriptionPlan, entitlement: Entitlement): boolean {
  return PLAN_INFO[plan].entitlements.includes(entitlement)
}

/** Positive when `to` is a higher individual plan than `from`. */
export function compareIndividualPlans(from: SubscriptionPlan, to: SubscriptionPlan): number {
  return PLAN_ORDER.indexOf(to) - PLAN_ORDER.indexOf(from)
}

/** The cheapest individual plan that includes an entitlement, for upgrade prompts. */
export function cheapestPlanWith(entitlement: Entitlement): SubscriptionPlan | null {
  return (
    PLAN_ORDER.find(
      (plan) =>
        PLAN_INFO[plan].audience === 'individual' &&
        PLAN_INFO[plan].entitlements.includes(entitlement)
    ) ?? null
  )
}

/** The cheapest individual plan with a larger monthly assessment allowance. */
export function nextPlanForAssessments(plan: SubscriptionPlan): SubscriptionPlan | null {
  const current = PLAN_INFO[plan].limits.formalAssessments
  return (
    PLAN_ORDER.find(
      (candidate) =>
        PLAN_INFO[candidate].audience === 'individual' &&
        PLAN_INFO[candidate].limits.formalAssessments > current
    ) ?? null
  )
}

/** Employer features a company plan can include, checked by `companyCan`. */
export type CompanyFeature =
  | 'talent_notes'
  | 'candidate_alerts'
  | 'employee_invites'
  | 'verified_digest'
  | 'evidence_view'

export const COMPANY_FEATURE_LABELS: Record<CompanyFeature, string> = {
  talent_notes: 'Notes on saved candidates',
  candidate_alerts: 'Alerts when saved candidates verify a skill or become open to work',
  employee_invites: 'Inviting your employees to verify their skills',
  verified_digest: 'The monthly digest of newly verified candidates',
  evidence_view: "Candidates' verification evidence and AI reasoning",
}

/**
 * Which company plans include each employer feature. 'all' means every
 * employer account, whatever its plan. For now every feature is open to all
 * (the owner's decision of 8 December 2026); to put one behind a tier later,
 * list the plans that include it here and nothing else needs to change.
 */
export const COMPANY_FEATURE_PLANS: Record<CompanyFeature, 'all' | SubscriptionPlan[]> = {
  talent_notes: 'all',
  candidate_alerts: 'all',
  employee_invites: 'all',
  verified_digest: 'all',
  evidence_view: 'all',
}

export function companyPlanHas(plan: SubscriptionPlan, feature: CompanyFeature): boolean {
  const plans = COMPANY_FEATURE_PLANS[feature]
  return plans === 'all' || plans.includes(plan)
}

/** The cheapest organization plan that includes an employer feature. */
export function cheapestCompanyPlanWith(feature: CompanyFeature): SubscriptionPlan | null {
  return (
    PLAN_ORDER.filter((plan) => PLAN_INFO[plan].audience === 'organization')
      .sort((a, b) => PLAN_INFO[a].price - PLAN_INFO[b].price)
      .find((plan) => companyPlanHas(plan, feature)) ?? null
  )
}

export function formatPlanPrice(cents: number): string {
  if (cents === 0) return '$0'
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, '')}`
}
