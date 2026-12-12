import type { Metadata } from 'next'
import Link from 'next/link'
import AppPageShell from '@/components/Layout/AppPageShell'
import PageHeader from '@/components/Layout/PageHeader'
import SkillViewBeacon from '@/components/Skills/SkillViewBeacon'
import { loadPublicSkill, type PublicSkill } from '@/lib/skills/public-page'
import { openBadgesEnabled } from '@/lib/open-badges/keys'
import OpenBadgeDownload from '@/components/Skills/OpenBadgeDownload'
import { getSessionUserId } from '@/lib/auth/session'
import {
  EVIDENCE_LINK_SECONDS,
  loadEmployerEvidence,
  type EmployerEvidence,
  type EmployerEvidenceAccess,
} from '@/lib/skills/employer-evidence'
import { perRequest } from '@/lib/request-cache'
import { personPageRobots } from '@/lib/search-indexing'
import { startEarly } from '@/lib/utils/start-early'

// Read fresh on every visit, so making a skill or passport private hides the
// page at once and a re-check shows its new date straight away.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }> }

/** The skill, looked up once per request for both the page and its metadata. */
const load = perRequest(async (id: string): Promise<PublicSkill | null | 'error'> => {
  try {
    return await loadPublicSkill(decodeURIComponent(id))
  } catch (error) {
    console.error('Skill page lookup failed:', error)
    return 'error'
  }
})

/** The employer view for this visitor; any failure falls back to the public view. */
async function loadEvidenceAccess(
  publicId: string,
  viewerId: Promise<string | null>
): Promise<EmployerEvidenceAccess> {
  try {
    return await loadEmployerEvidence(publicId, await viewerId)
  } catch (error) {
    console.error('Employer evidence lookup failed:', error)
    return { status: 'not_employer' }
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const skill = await load(id)
  // Search engines may list the page only when its owner opted in, and never
  // before launch (decision 4, lib/search-indexing.ts).
  if (!skill || skill === 'error') return { title: 'Verified skill', robots: { index: false } }
  return {
    title: `${skill.holder.name}: ${skill.skillName}, verified by Nexus`,
    description: `${skill.holder.name} has a verified ${skill.levelLabel.toLowerCase()} ${skill.skillName} skill on Nexus.`,
    robots: personPageRobots(skill.holder.allowSearchIndexing),
  }
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export default async function PublicSkillPage({ params }: Props) {
  const { id } = await params
  // Who is looking is checked while the skill loads. It only decides whether
  // the evidence is shown, and goes unused when there is no skill to show.
  const viewerId = startEarly(getSessionUserId())
  const skill = await load(id)

  if (!skill || skill === 'error') {
    return (
      <AppPageShell>
        <div className="page-shell max-w-3xl">
          <PageHeader
            title={skill === 'error' ? 'Can’t check right now' : 'No such skill page'}
            description={
              skill === 'error'
                ? 'Nexus is unavailable. Try again in a few minutes.'
                : 'This link doesn’t lead to a verified skill. The owner may have made it private, or the link may be mistyped.'
            }
          />
          <Link href="/" className="metalab-link">
            Go to Nexus
          </Link>
        </div>
      </AppPageShell>
    )
  }

  const access = await loadEvidenceAccess(skill.publicId, viewerId)
  const expired = skill.validUntil !== null && new Date(skill.validUntil).getTime() < Date.now()
  const signUpHref = `/auth/register?type=employer&next=${encodeURIComponent(`/v/${skill.publicId}`)}`

  return (
    <AppPageShell>
      <SkillViewBeacon publicId={skill.publicId} />
      <div className="page-shell max-w-4xl">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-ink-muted">Verified by Nexus</span>
          <span
            className={`pill !h-7 ${expired ? 'bg-pill text-ink-muted' : 'bg-verified-wash text-verified-ink'}`}
          >
            {expired ? 'Expired' : 'Verified'}
          </span>
        </div>

        <h1 className="page-title mt-6">
          {skill.holder.name}
          <span className="title-rule" aria-hidden />
          <br />
          <span className="pl-[0.6em]">{skill.skillName}</span>
        </h1>
        <p className="mt-6 max-w-[36rem] text-base leading-relaxed text-ink-muted">
          Nexus checked the evidence behind this skill and verified it at the{' '}
          <span className="text-ink">{skill.levelLabel.toLowerCase()}</span> level.
        </p>
        {expired && (
          <p className="mt-4 text-sm text-caution">
            This verification has passed its end date. It was valid when issued.
          </p>
        )}

        <dl className="mt-12 grid gap-x-12 gap-y-6 border-t border-line pt-8 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-ink-faint">Level</dt>
            <dd className="mt-1 text-ink">{skill.levelLabel}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-faint">Verified</dt>
            <dd className="mt-1 text-ink">
              {skill.verifiedAt ? formatDate(skill.verifiedAt) : 'Before dates were recorded'}
            </dd>
          </div>
          {skill.validUntil && (
            <div>
              <dt className="text-sm text-ink-faint">{expired ? 'Expired' : 'Valid until'}</dt>
              <dd className="mt-1 text-ink">{formatDate(skill.validUntil)}</dd>
            </div>
          )}
        </dl>

        {/* Hidden until the issuer key is set up (block 8). */}
        {openBadgesEnabled() && skill.verifiedAt && (
          <OpenBadgeDownload credentialPath={`/v/${skill.publicId}/credential`} />
        )}

        <section aria-labelledby="evidence-heading" className="mt-12 border-t border-line pt-8">
          <h2 id="evidence-heading" className="text-base font-medium">
            The evidence
          </h2>
          {access.status === 'shown' ? (
            <EvidenceForEmployers evidence={access.evidence} />
          ) : access.status === 'not_discoverable' ? (
            <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-relaxed text-ink-muted">
              {skill.holder.name} hasn’t chosen to be discoverable by employers, so the evidence
              behind this skill isn’t shown.
            </p>
          ) : access.status === 'not_allowed' ? (
            <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-relaxed text-ink-muted">
              {access.reason}
            </p>
          ) : (
            <>
              <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-relaxed text-ink-muted">
                The work behind this skill and how Nexus judged it are shown to employers with a
                Nexus account.
              </p>
              <Link
                href={signUpHref}
                className="button-base button-accent mt-6 inline-flex min-h-11 items-center px-5"
              >
                Sign up to see the evidence and find similar candidates
              </Link>
            </>
          )}
          <div className="mt-8 flex flex-wrap gap-4 text-sm">
            {skill.holder.shareableId && (
              <Link href={`/share/${skill.holder.shareableId}`} className="metalab-link">
                {skill.holder.name}’s Skill Passport
              </Link>
            )}
            <Link href="/how-it-works" className="metalab-link">
              How Nexus verifies skills
            </Link>
          </div>
        </section>
      </div>
    </AppPageShell>
  )
}

function EvidenceForEmployers({ evidence }: { evidence: EmployerEvidence }) {
  return (
    <div className="mt-3">
      <p className="max-w-[40rem] text-sm text-ink-faint">
        Shown to you because you are signed in to an employer account. Uploaded files open through
        links that expire after {EVIDENCE_LINK_SECONDS / 60} minutes.
      </p>

      {evidence.confidencePercent !== null && (
        <div className="mt-8 flex items-end gap-4 border-b border-line pb-6">
          <p className="leading-none">
            <span className="display-number text-5xl">{evidence.confidencePercent}</span>
            <span className="display-number text-2xl text-ink-muted">%</span>
          </p>
          <p className="pb-1 text-sm text-ink-muted">
            AI confidence
            {evidence.checkedAt ? `, checked ${formatDate(evidence.checkedAt)}` : ''}
          </p>
        </div>
      )}

      {evidence.reasoning && (
        <>
          <h3 className="mt-8 text-sm font-normal text-ink-muted">How Nexus judged it</h3>
          <p className="mt-3 max-w-[44rem] text-[0.9375rem] leading-relaxed text-ink">
            {evidence.reasoning}
          </p>
        </>
      )}

      {evidence.followUp && evidence.followUp.length > 0 && (
        <>
          <h3 className="mt-8 text-sm font-normal text-ink-muted">Follow-up questions</h3>
          <dl className="ruled-list mt-3 border-y border-line">
            {evidence.followUp.map((pair) => (
              <div key={pair.question} className="py-4">
                <dt className="text-[0.9375rem] text-ink">{pair.question}</dt>
                <dd className="mt-2 whitespace-pre-line text-[0.9375rem] leading-relaxed text-ink-muted">
                  {pair.answer}
                </dd>
              </div>
            ))}
          </dl>
          {evidence.followUpExplanation && (
            <p className="mt-3 max-w-[44rem] text-sm text-ink-faint">
              {evidence.followUpExplanation}
            </p>
          )}
        </>
      )}

      <h3 className="mt-8 text-sm font-normal text-ink-muted">Submitted evidence</h3>
      {evidence.evidence.length === 0 ? (
        <p className="mt-3 text-[0.9375rem] text-ink-muted">
          The evidence was pasted into the check and not stored separately.
        </p>
      ) : (
        <ul className="ruled-list mt-3 border-y border-line">
          {evidence.evidence.map((item, index) => (
            <li key={`${item.addedAt}-${index}`} className="py-4">
              <p className="text-sm text-ink-faint">
                {item.type} · added {formatDate(item.addedAt)}
              </p>
              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  className="metalab-link mt-1 inline-block break-all"
                >
                  {item.url}
                </a>
              )}
              {item.fileName &&
                (item.fileLink ? (
                  <a
                    href={item.fileLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="metalab-link mt-1 inline-block break-all"
                  >
                    {item.fileName}
                  </a>
                ) : (
                  <p className="mt-1 break-all text-ink">{item.fileName}</p>
                ))}
              {item.description && (
                <p className="mt-2 max-w-[44rem] whitespace-pre-line text-[0.9375rem] leading-relaxed text-ink-muted">
                  {item.description}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
