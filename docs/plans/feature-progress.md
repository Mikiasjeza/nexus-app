# Feature plan: progress, decisions and rules

The owner approved [the feature plan](2026-12-08-feature-plan.md) on 8 December 2026 ("build the feature plan and add it to the site") and wants the work to continue while their computer is off. A cloud scheduled task, "Nexus: feature builder", picks up the next step every two hours; a local Claude session may also work on it while the owner's computer is on. Both follow this file.

## Status

| #   | Block                                               | Status | Pull request                                                                                                   | Notes                                                                                                                                                                                      |
| --- | --------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0   | Database changes for the whole plan (one migration) | merged | [#52](https://github.com/Mikiasjeza/nexus-app/pull/52)                                                         | Applied to the live database by the owner                                                                                                                                                  |
| 1   | Shareable verified-skill pages `/v/{id}`            | merged | [#53](https://github.com/Mikiasjeza/nexus-app/pull/53)                                                         | Built on block 0. No new variables                                                                                                                                                         |
| 2   | Employer plans with configurable prices             | merged | [#51](https://github.com/Mikiasjeza/nexus-app/pull/51)                                                         | No price changes (decision 1). No migration, no new required variables                                                                                                                     |
| 3   | Talent-pool notes and saved-candidate alerts        | merged | [#54](https://github.com/Mikiasjeza/nexus-app/pull/54)                                                         | No new variables. Alert emails need Resend (decision 7)                                                                                                                                    |
| 4   | Invite current employees to verify skills           | merged | [#55](https://github.com/Mikiasjeza/nexus-app/pull/55)                                                         | No new environment variables                                                                                                                                                               |
| 5   | Monthly digest of newly verified candidates         | merged | [#56](https://github.com/Mikiasjeza/nexus-app/pull/56)                                                         | Reuses block 3's unsubscribe link. No new variables, no new cron                                                                                                                           |
| 6   | Harder to fake, easier to trust                     | merged | [#57](https://github.com/Mikiasjeza/nexus-app/pull/57), [#58](https://github.com/Mikiasjeza/nexus-app/pull/58) | Part 1: 12-month expiry and GitHub commit history. Part 2: follow-up questions and the employer evidence view on `/v/{id}`. Signed links to uploaded evidence use the existing S3 settings |
| 7   | Evidence beyond code                                | merged | [#59](https://github.com/Mikiasjeza/nexus-app/pull/59)                                                         | Design, Data and Writing evidence; profile ownership codes. No new variables                                                                                                               |
| 8   | Open Badges 3.0 credentials                         | merged | [#60](https://github.com/Mikiasjeza/nexus-app/pull/60)                                                         | No migration. Hidden until the owner sets `OB_ISSUER_PRIVATE_KEY` (Secret) and `OB_ISSUER_KEY_ID` (Config); see docs/OPEN_BADGES.md                                                        |
| 9   | Candidate notifications                             | merged | [#61](https://github.com/Mikiasjeza/nexus-app/pull/61)                                                         | Skill-page view notifications and an opt-in daily email summary. No migration, no new variables                                                                                            |

Status values: not started, in progress, PR open, waiting on owner, merged.

## Why block 0 comes first

Most blocks add tables or columns, and production migrations are the owner's to run. So every database change in the plan goes into one additive migration on the branch `feat/plan-schema`, and the owner runs it once. Until block 0 is merged, blocks that need its tables branch from `feat/plan-schema` (their pull request base is still `main`). Their diffs then include the `prisma/` changes, so nothing merges them early; once block 0 is merged, their diffs shrink to code and they merge normally. Blocks that need no new tables (block 2) branch from `main`.

## Decisions (defaults until the owner says otherwise)

1. **Prices:** no price changes. Business stays $49 per company per month, Career+ $19.99 and Pro $9.99. Block 2 builds the configurable-price mechanism and one `companyCan(companyId, feature)` gate, with code defaults equal to today's prices. No new tiers until the owner names them and sets their prices. The new employer features (notes, alerts, employee invites, digest, evidence view) are open to every employer account for now, through that one gate, so tiers can be switched on later in one place. Today's job and seat limits stay as they are. **Decided 12 December 2026:** no new employer tiers until employers ask for one. The company plan panel, the pricing FAQ and the Business seat-limit message point employers who need more to the contact form, which `/contact?topic=bigger-plan` opens with the subject filled in.
2. **Price configuration:** Vercel Config values (`NEXT_PUBLIC_PLAN_PRICE_<TIER>_CENTS`, `STRIPE_<TIER>_PRICE_ID`). Changing a price means a new Stripe Price, two values and a redeploy. Existing variables keep working.
3. **Backfill:** already-verified skills get `verifiedAt` from their last AI check; existing talent-pool members are copied into the new notes table (the old array column stays).
4. **Public skill pages:** `/v/{id}` exists only when the person's passport is public and that skill is public. The pages carry `noindex` for now.
5. **Follow-up questions:** the "verified" badge waits until the candidate answers (7 days), as the plan recommends.
6. **Open to work:** a new switch in Settings, off by default.
7. **Email:** sent only when Resend is configured; without it, features fall back to bell notifications.
8. **Alerts and digest:** bell notifications go to every team member; alert and digest emails go to owners and admins only, each with one-click unsubscribe. The digest goes out on the 1st of the month from the existing daily cron.
9. **Expiry:** skill verifications last 12 months, with reminders by bell and email 30 days before and on the day. Assessment credentials stay at 24 months.
10. **Candidate notifications:** bell as today, plus an optional email summary that is off by default.
11. **Block 0 details:** `Skill.publicId` is set by the database (12 hex characters from a random UUID), so every existing row and every create path gets one without code changes. A verified skill with no AI check on record gets `verifiedAt` from its last update, so every verified skill has a date and expires like the rest. Pool members copied from `candidateIds` keep the array order, carry the pool's last update as their date and have no `addedBy`. `EmailPreference` already holds the candidate email-summary switch for block 9 (`notificationEmails`, off by default), so block 9 needs no migration.
12. **Between the migration and the code:** after the owner runs the block 0 migration, the live site keeps running today's code for a while. Until block 3 ships, pool saves go only to `TalentPool.candidateIds`; until a block sets `verifiedAt`, newly verified skills get none. So block 3 also reads ids that are in `candidateIds` but not yet in `TalentPoolCandidate` (and copies them in), and the first block that sets or reads `verifiedAt` fills it in code for verified skills that have none, from their last AI check. No second migration.

## Waiting on the owner

Every block (0 to 9) is merged into main. The final whole-site check ran on main at `d1a8df0` on 9 December 2026 (see the "Feature plan complete" issue). Nothing below blocks the site; each item only switches on an optional extra.

- Block 4 ([#55](https://github.com/Mikiasjeza/nexus-app/pull/55)) needs nothing new from you: no new variables. Invite emails go out only when `RESEND_API_KEY` (Secret) and `EMAIL_FROM` (Config) are set; without them, the employees page gives you a link to send each person yourself, and people who already have an account also see the invite under the bell.
- Block 5 ([#56](https://github.com/Mikiasjeza/nexus-app/pull/56)) needs nothing new from you: no new variables, no new cron (it runs inside the existing daily job), and its columns come with the block 0 migration. Digest emails need `RESEND_API_KEY` (Secret) and `EMAIL_FROM` (Config); without them, teams get one bell notification a month instead.
- Block 9 ([#61](https://github.com/Mikiasjeza/nexus-app/pull/61)) needs nothing new from you: no migration, no new variables, no new cron. Candidates switch the daily notification summary on in Settings (off by default); the emails need `RESEND_API_KEY` (Secret) and `EMAIL_FROM` (Config), and without them the bell works as before.
- Optional, only when you want to change a price (block 2): create a new Stripe Price, then set `NEXT_PUBLIC_PLAN_PRICE_<TIER>_CENTS` (Config) and `STRIPE_<TIER>_PRICE_ID` (Config) and redeploy (docs/BILLING.md, "Changing a price"). New employer tiers wait until you name them and set their prices.
- Block 8 (Open Badges, [#60](https://github.com/Mikiasjeza/nexus-app/pull/60)), whenever you want the "Download Open Badge" button: run this one command on your computer, then add the two printed values in Vercel and redeploy. `OB_ISSUER_PRIVATE_KEY` is type **Secret**, `OB_ISSUER_KEY_ID` is type **Config**. Until then the site works as now and the button is hidden. Details in `docs/OPEN_BADGES.md`.

  ```bash
  node -e "const c=require('crypto');const k=c.generateKeyPairSync('ed25519');console.log('OB_ISSUER_PRIVATE_KEY='+k.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'));console.log('OB_ISSUER_KEY_ID=key-'+new Date().toISOString().slice(0,7))"
  ```

## Rules for anyone building this

- One block per pull request (block 6 may be two). Branch names: `feat/plan-schema` for block 0, `feat/plan-b<N>-<short-name>` for the rest. The pull request base is always `main`. Merge commits only, never squash or rebase. Never push to `main`, never force-push.
- A `feat/plan-*` branch with a commit in the last 90 minutes belongs to another worker: leave it alone.
- Green means the GitHub Actions jobs quality-gates, migration-check and build all passed. GitHub's "Vercel" commit status stays "pending" on every commit, so ignore it.
- Merge a green pull request only when its diff has no `prisma/` changes. A pull request that changes `prisma/` waits until the owner has run its migration on the live database; the owner or the local session merges it.
- Database changes are additive only: no `DROP`, no column type changes, no data deletion. Never connect to the production database.
- Never change existing prices or Stripe price ids, never use or change live Stripe keys, never set or print secrets. List every new environment variable in the pull request with its Vercel type (Secret or Config), and add it under "Waiting on the owner".
- No new Vercel crons (both are in use): extend the existing daily cron. No paid services. Keep rule 5 of `docs/PRIVACY_AUDIT.md`.
- Follow the repo's conventions: register new top-level routes in `lib/site-routes.ts`, `proxy.ts` and `lib/prelaunch.ts`; declare new lucide icons in `types/lucide-react.d.ts`; put tests in `__tests__`; run prettier; follow `docs/DESIGN.md` for UI.
- Before a pull request is marked ready: lint, type-check, tests and `next build` pass (or CI passes, when the sandbox can't install packages).
- Update this file in every pull request.
