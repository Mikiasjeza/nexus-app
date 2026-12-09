# Nexus feature plan, 8 December 2026

Read-only exploration of the live app (repo root). No code was changed while planning. The owner approved the plan on 8 December 2026; status and the defaults used for the open questions are in [feature-progress.md](feature-progress.md).

## What exists today (the short version)

- Next.js 16 App Router + TypeScript, Tailwind "Charcoal" tokens (docs/DESIGN.md), Prisma 5 on Neon Postgres (19 SQL migrations, additive style), Stripe (checkout, portal, webhooks with idempotent sync), Resend email, Sentry, two daily Vercel crons, Jest + GitHub Actions CI (lint, types, tests, prettier, migrations against Postgres, build).
- Pages are mostly client components calling `/api/*` route handlers (zod, cookie session, in-memory rate limits); public pages such as `/verify/[id]` are server-rendered. Every new top-level route must be registered in `lib/site-routes.ts`, `proxy.ts` and `lib/prelaunch.ts` (a test enforces it).
- Verification: `lib/ai/verify-skill.ts` is the single path. It stores an `AIAnalysis` (confidence, explanation, suggested level, improvements, model, cost) and flips `Skill.verified`. Skills have **no verified date and no expiry** today (assessment credentials `NX-…` do: 24 months).
- GitHub "Connect" OAuth already exists (`read:user` scope) and already checks whether the candidate owns or contributed to a repo before the AI sees it. LinkedIn "Add to profile" links already exist for assessment credentials (`lib/linkedin.ts`).
- Employers: Company, team roles (owner/admin/recruiter/viewer), jobs, talent search (only people with `publicProfile` and `discoverableByEmployers`), talent pools (an id array, no per-candidate rows), messaging, bell notifications. Candidates are **already notified** when an employer views their passport or saves them to a pool.
- Billing (`lib/plans.ts`): Free $0, Pro $9.99, Career+ $19.99 (the renamed "Enterprise"), Business **$49 per company per month**. There is no per-hire fee anywhere; a monthly employer plan with checkout, portal and limits (jobs, seats) is already live. Prices live in code, Stripe price ids in env vars, and the server refuses to sell when Stripe's amount differs from the page. docs/BILLING.md still says Business is $99 (stale).

## Block 1: shareable verified-skill pages (/v/{id}), first

- New: `app/v/[id]/page.tsx` (server-rendered, cached 5 minutes, refreshed the moment a skill is re-checked), `app/v/[id]/opengraph-image.tsx` (link-preview card), `app/v/[id]/badge.png/route.ts` (downloadable badge built from the Nexus mark), `app/api/v/[id]/view/route.ts` (view beacon).
- Public view: name, skill, level, verified date, valid-until, "Verified by Nexus" mark, link to the passport. Evidence and AI reasoning are hidden behind "Sign up to see the evidence and find similar candidates" (to `/auth/register?type=employer&next=/v/{id}`). Signed-in employers see them on the same page (block 6).
- Candidate side: `components/Skills/ShareSkillButtons.tsx` with "Copy link for your resume", "Download badge" and "Add to LinkedIn" (reuses `lib/linkedin.ts`: name = skill and level, issuer Nexus, issue month = verified date, expiry = 12 months later, URL = /v/{id}); shown on skill cards, the verification result and the dashboard, with "X employers viewed this".
- Views: new `SkillLinkView` table (skill, company when the viewer is an employer, date; no IP address, same rule as `PassportView`); one bell notification per company per day.
- Also touched: `lib/ai/verify-skill.ts` (sets the verified date, revalidates the page), `lib/skills-mapper.ts`, `lib/types`, `app/api/share/*` and `app/share/[id]` (link each verified skill), `lib/site-routes.ts`, `proxy.ts`, `lib/prelaunch.ts`, `types/lucide-react.d.ts`, docs/API.md.
- Migration `add_skill_public_ids`: `Skill.publicId` (short unique id so internal ids stay private), `Skill.verifiedAt`, `Skill.reminderSentAt`; new table `SkillLinkView`. Backfill: a publicId for every skill; a verifiedAt for already-verified skills from their last AI check (needs your OK, question 3).

## Block 2: employer monthly plans with configurable prices

- Keep the existing Business plan and add tiers (names and prices from you, for example Starter / Growth / Enterprise). Each new feature below is gated per tier: notes, alerts, employee invites, digest, evidence access, seats, jobs.
- Prices become Vercel **Config** values: `NEXT_PUBLIC_PLAN_PRICE_<TIER>_CENTS` plus `STRIPE_<TIER>_PRICE_ID`; code keeps defaults and the existing "Stripe amount must equal the page" safety check. To change a price: create the new Stripe Price, update the two values, redeploy. (Alternative: an admin-editable table at /admin/billing; more work, no redeploy. Say which you prefer.)
- Files: `lib/plans.ts`, `lib/billing/catalog.ts`, `lib/billing/company.ts`, `lib/billing/entitlements.ts` (new `companyCan(companyId, feature)`), `lib/integrations/stripe.ts` (checkout and plan-change portal for companies), `app/api/employer/billing/*`, `components/Employer/PlanPanel.tsx`, `app/pricing/page.tsx`, tests, docs/BILLING.md.
- No migration (`Subscription.plan` is free text). Existing Business subscribers are untouched.

## Block 3: talent-pool notes and saved-candidate alerts

- Migration `add_pool_candidates`: new `TalentPoolCandidate` (pool, candidate, note, who added it, dates; unique per pool and candidate), backfilled from `candidateIds`; `User.openToWork` (off by default; the candidate switches it on in Settings → Visibility; employers see it only where they may already see the person). The old array column stays until you approve dropping it.
- Alerts: when a saved candidate's skill is verified (hook in `verify-skill.ts`) or they switch on open-to-work, every team member gets a bell notification; emails go out in one daily batch with one-click unsubscribe (shared with block 5).
- Files: `app/api/employer/pools/[id]/route.ts` and `.../candidates/[userId]/route.ts`, `app/employer/pools/[id]/page.tsx` (note editor), `lib/employer/alerts.ts`, `app/api/auth/profile`, `app/settings/page.tsx`, `lib/notifications.ts`.

## Block 4: invite current employees to verify skills

- Migration `add_employee_invites`: `EmployeeInvite` (company, email, suggested skills, hashed token, expiry, accepted date) and `CompanyEmployee` (company to person, joined date). Accepting = consent to show that company the person's verified skills; it does not make them a team member or cost a seat.
- Files: `app/employer/employees/page.tsx` (invite form, progress per employee), `app/api/employer/employees/*`, `app/employee-invite/page.tsx` plus accept route (public route registration), email template, invite limit per tier.

## Block 5: monthly digest of newly verified candidates

- `lib/employer/digest.ts`: for each company with job posts, candidates verified in the last month (discoverable only) whose skills match the posts' skills; one email per opted-in team member with an unsubscribe link. Runs from the existing daily cron on the 1st (the free Vercel plan allows no extra crons), in chunks under the 60-second limit.
- Migration `add_email_preferences`: `EmailPreference` (per person: digest on/off, alert emails on/off, hashed unsubscribe token) and `CompanyMember.lastDigestAt`. Route `/api/email/unsubscribe` (public; same pattern as the job-alert unsubscribe).

## Block 6: harder to fake, easier to trust

- GitHub: deepen the existing check to count commits actually authored by the connected account (`listCommits({ author })`), their share and recency, fed to the AI as a platform fact. Private repos stay out (they need the `repo` scope the privacy audit removed).
- Follow-up questions: after a review that could verify, the AI writes 1 or 2 short questions about the evidence; the candidate answers on the verification page; the AI grades consistency; questions, answers and verdict are stored and shown to employers. Recommended rule: the skill shows "verified, pending your answers" until answered (7 days). Counts as one AI check against the quota. Migration `add_verification_follow_ups`: `VerificationFollowUp` (analysis, questions, answers, score, dates).
- Employer view: on `/v/{id}` and the passport, signed-in employers see confidence %, the AI's reasoning, the follow-up Q&A and links to the evidence (uploaded files through short-lived S3 links, never a public bucket URL). Only when the candidate's passport is public.
- Expiry: verifications last 12 months from `verifiedAt`. One helper decides "live" everywhere (passport, search, public page); the daily cron flips expired skills to unverified with a history entry and sends a reminder 30 days before and on the day (bell and email). Already-verified skills get a date from their last AI check (question 3).
- Files: `lib/integrations/github-evidence.ts`, `lib/ai/verification.ts` (follow-up prompt and schema), `lib/ai/client.ts` (one generic JSON call), `lib/ai/verify-skill.ts`, `lib/ai/follow-up.ts`, `app/api/ai/analyze/[id]/follow-up/route.ts`, `app/verification/page.tsx`, `lib/skills/expiry.ts`, cron route, tests.

## Block 7: evidence beyond code

- `lib/integrations/link-evidence.ts`: fetch public metadata for Figma (oEmbed), Behance and Dribbble (Open Graph), Kaggle (profile page) and published writing (Medium, Substack, blogs: title, author, text), handed to the AI the way GitHub repos are today. Ownership proof: the candidate pastes a short `nexus:<code>` into their bio on that platform; we read it back and record "owner confirmed" as a platform fact. Hosts allow-listed, timeouts and size caps, private addresses blocked.
- Migration `add_verified_profiles`: `VerifiedProfile` (person, platform, URL, code, confirmed date). UI: new evidence types Design, Data and Writing on the verification page; the per-pillar AI "lenses" already exist.

## Block 8: Open Badges 3.0 / W3C verifiable credentials

- Each verified skill (and each assessment credential) available as a signed OB 3.0 credential at `/v/{id}/credential.json`; issuer document at `/.well-known/did.json` (did:web on your domain) with an Ed25519 public key; proof as VC-JWT (part of the OB 3.0 spec, verifiable by third parties, no heavy JSON-LD canonicalization library). Signed with Node's built-in crypto, no new dependency. "Download Open Badge" button on `/v/{id}`. Checked by hand against the 1EdTech validator. No migration.

## Block 9: candidate notifications

- Already live for passport views and pool saves. Added: the per-skill-page views from block 1 and an optional daily email summary (uses the block 5 preferences).

## Order and size

Blocks run in the order above. Rough size in implementation sessions: 1 → 2, 2 → 1.5, 3 → 1, 4 → 1.5, 5 → 1, 6 → 3, 7 → 2, 8 → 1.5, 9 → 0.5; about 14 sessions, each ending with tests, build and a commit.

## Third-party setup you do yourself (each variable named with its Vercel type)

- Stripe, test mode first: one Product and monthly Price per employer tier; `STRIPE_<TIER>_PRICE_ID` (Config) and `NEXT_PUBLIC_PLAN_PRICE_<TIER>_CENTS` (Config). Live keys are never touched by me; `BILLING_LIVE_APPROVED` stays yours.
- GitHub OAuth app: already in the code; confirm `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (Secret) are set in Vercel with callback `<site>/api/auth/github/callback`, and add `GITHUB_TOKEN` (Secret, a token with no scopes) for rate limits.
- Resend: `RESEND_API_KEY` (Secret) and `EMAIL_FROM` (Config) on a verified sending domain; alerts and digests need this.
- Open Badges: `OB_ISSUER_PRIVATE_KEY` (Secret) and `OB_ISSUER_KEY_ID` (Config); I give you a one-line command to generate them.
- `NEXT_PUBLIC_APP_URL` (Config) must be the real public domain, or LinkedIn, badge and credential links point at the wrong place. LinkedIn, Figma oEmbed and Open Graph reads need no keys.
- Vercel: the current plan allows two daily crons (both used); Vercel Pro is needed before real charges and for a dedicated digest cron. Database migrations on Neon: you run `npx prisma migrate deploy` after a backup branch, as today.

## Risks, and what I would do differently

- Privacy: employers only ever see evidence of people with a public passport; files through expiring links; link previews show only name and skill (making the skill private hides the page). Rule 5 of docs/PRIVACY_AUDIT.md kept everywhere.
- Fetching candidate-supplied URLs (block 7) is the main security risk: strict allow-list, no private IPs, 8-second timeout, 1 MB cap, fetched text treated as untrusted in the prompt (as GitHub is today). Kaggle and Behance pages may change shape; treat them as supporting evidence.
- Costs: follow-up questions add a second AI call per verification; the monthly quotas cover both.
- Naming: your brief says "Enterprise $49.99"; the code sells Career+ at $19.99 and Business at $49.00. I will not change existing prices without your word.
- Deferred: private GitHub repos; instant alert emails (daily batch instead); dropping `TalentPool.candidateIds`; a Behance API key; search-engine indexing of /v/ pages until you decide.

## Open questions

1. Employer tiers: names, monthly prices and limits (jobs, seats, employee invites, which tier gets the digest)? Keep the current $49 Business as the first tier?
2. Price config: Vercel Config values (redeploy to change) or an admin screen?
3. Backfill dates for already-verified skills from their last AI check (otherwise they show no date and never expire)? Convert existing pool members into the new notes table (array kept)?
4. Should `/v/{id}` work when the whole passport is private, as long as that skill is public? Should Google index these pages?
5. Follow-up questions: hold the "verified" badge until answered (recommended), or verify at once and add answers afterwards?
6. "Open to work": a new explicit switch in Settings (recommended), or reuse the private career-profile answers?
7. Which Vercel plan are you on, and does Resend already send from your domain?
8. Alerts and digests: to every team member or only owners and admins? Digest on the 1st of each month?
9. Expiry reminders by bell and email at 30 days and on the day: fine? Leave assessment credentials at 24 months (my recommendation)?
10. Candidate notifications by email too, or bell only as today?
