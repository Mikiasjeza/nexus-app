/**
 * The one place that decides what someone's plan lets them do. Every paid
 * feature asks here on the server; the pricing page and dashboards only
 * display what these functions decide.
 *
 * Denials explain themselves and name the plan to upgrade to. Nothing here
 * ever charges anyone or starts a checkout.
 */

import { prisma } from '@/lib/db'
import {
  COMPANY_FEATURE_LABELS,
  PLAN_INFO,
  cheapestCompanyPlanWith,
  cheapestPlanWith,
  companyPlanHas,
  hasEntitlement,
  type CompanyFeature,
  type Entitlement,
  type PlanLimits,
  type SubscriptionPlan,
} from '@/lib/plans'
import { getEffectivePlan } from '@/lib/plan-usage'
import { companyPlan } from './company'
import { effectivePlan } from './status'
import { usageWindow } from './period'
import { getAllowanceSummary, type AllowanceSummary } from './usage'

export interface EntitlementSnapshot {
  plan: SubscriptionPlan
  limits: PlanLimits
  entitlements: Entitlement[]
}

export async function getEntitlements(userId: string): Promise<EntitlementSnapshot> {
  const plan = await getEffectivePlan(userId)
  return { plan, limits: PLAN_INFO[plan].limits, entitlements: PLAN_INFO[plan].entitlements }
}

export type AccessDecision =
  | { allowed: true; plan: SubscriptionPlan }
  | { allowed: false; plan: SubscriptionPlan; reason: string; upgradeTo: SubscriptionPlan | null }

const DENIED: Record<Entitlement, string> = {
  advanced_feedback: 'The reasons and evidence behind each score are part of Pro.',
  detailed_reports: 'Detailed assessment reports are part of Pro.',
  growth_analytics: 'Skill growth analytics are part of Pro.',
  all_practice_challenges: 'Every practice challenge is part of Pro.',
  career_insights: 'The AI career coach and job matching are part of Pro.',
  career_plan: 'Career recommendations, skill gaps and learning plans are part of Career+.',
  employer_assessments: 'Employer assessments are part of Business.',
}

export function decideFor(plan: SubscriptionPlan, entitlement: Entitlement): AccessDecision {
  if (hasEntitlement(plan, entitlement)) return { allowed: true, plan }
  return {
    allowed: false,
    plan,
    reason: DENIED[entitlement],
    upgradeTo: cheapestPlanWith(entitlement),
  }
}

async function decide(userId: string, entitlement: Entitlement): Promise<AccessDecision> {
  return decideFor(await getEffectivePlan(userId), entitlement)
}

export const canAccessAdvancedFeedback = (userId: string) => decide(userId, 'advanced_feedback')
export const canExportDetailedReport = (userId: string) => decide(userId, 'detailed_reports')
export const canAccessGrowthAnalytics = (userId: string) => decide(userId, 'growth_analytics')
export const canAccessCareerInsights = (userId: string) => decide(userId, 'career_insights')
export const canAccessCareerPlan = (userId: string) => decide(userId, 'career_plan')

/** Practice is open to guests, who get the Free pool. */
export async function canUseAllPracticeChallenges(userId: string | null): Promise<boolean> {
  if (!userId) return false
  return (await decide(userId, 'all_practice_challenges')).allowed
}

export type AssessmentDecision =
  | { allowed: true; plan: SubscriptionPlan; allowance: AllowanceSummary }
  | {
      allowed: false
      plan: SubscriptionPlan
      reason: string
      upgradeTo: SubscriptionPlan | null
      allowance: AllowanceSummary
    }

/** Whether this person can start another formal assessment this month. */
export async function canStartFormalAssessment(userId: string): Promise<AssessmentDecision> {
  const allowance = await getAllowanceSummary(userId)
  if (allowance.remaining > 0) return { allowed: true, plan: allowance.plan, allowance }
  return {
    allowed: false,
    plan: allowance.plan,
    reason: `You've used all ${allowance.limit} of this month's formal assessments.`,
    upgradeTo: allowance.upgradeTo,
    allowance,
  }
}

/**
 * Employer-sponsored assessments are still being built and validated. Business
 * is on sale for hiring (jobs, applicants, team), but this stays off until the
 * feature is ready: flip it then, and move it from comingSoon to features.
 */
export const EMPLOYER_ASSESSMENTS_READY = false

/**
 * Whether an organization can sponsor another candidate assessment: it needs
 * an active Business plan, the feature must be ready, and this month's
 * allowance must have room.
 */
export async function canCreateEmployerAssessment(companyId: string): Promise<AccessDecision> {
  const subscription = await prisma.subscription.findUnique({
    where: { companyId },
    select: { plan: true, status: true, currentPeriodStart: true },
  })
  const plan = effectivePlan(subscription)
  const decision = decideFor(plan, 'employer_assessments')
  if (!decision.allowed) return decision
  if (!EMPLOYER_ASSESSMENTS_READY) {
    return {
      allowed: false,
      plan,
      reason: "Employer assessments aren't available yet.",
      upgradeTo: null,
    }
  }
  const period = await prisma.usagePeriod.findUnique({
    where: { companyId_periodStart: { companyId, periodStart: usageWindow().start } },
    select: { formalUsed: true },
  })
  const limit = PLAN_INFO[plan].limits.sponsoredAssessments
  if ((period?.formalUsed ?? 0) >= limit) {
    return {
      allowed: false,
      plan,
      reason: `Your organization has used its ${limit} candidate assessments for this month.`,
      upgradeTo: null,
    }
  }
  return { allowed: true, plan }
}

/** Whether a company on `plan` may use an employer feature. */
export function decideCompanyFeature(
  plan: SubscriptionPlan,
  feature: CompanyFeature
): AccessDecision {
  if (companyPlanHas(plan, feature)) return { allowed: true, plan }
  const upgradeTo = cheapestCompanyPlanWith(feature)
  const label = COMPANY_FEATURE_LABELS[feature]
  return {
    allowed: false,
    plan,
    reason: upgradeTo
      ? `${label}: part of the ${PLAN_INFO[upgradeTo].name} plan.`
      : `${label}: not available on your plan.`,
    upgradeTo,
  }
}

/**
 * The one gate for employer features (notes, alerts, employee invites, the
 * digest, evidence). Every route that offers one of them asks here, so tiers
 * can be switched on later in COMPANY_FEATURE_PLANS alone.
 */
export async function companyCan(
  companyId: string,
  feature: CompanyFeature
): Promise<AccessDecision> {
  return decideCompanyFeature(await companyPlan(companyId), feature)
}

/** The JSON body for a denied request, so every route answers the same way. */
export function upgradeRequiredBody(decision: Extract<AccessDecision, { allowed: false }>) {
  return {
    error: decision.reason,
    code: 'upgrade_required',
    plan: decision.plan,
    upgradeTo: decision.upgradeTo,
  }
}
