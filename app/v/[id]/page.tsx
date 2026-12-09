import type { Metadata } from 'next'
import Link from 'next/link'
import AppPageShell from '@/components/Layout/AppPageShell'
import PageHeader from '@/components/Layout/PageHeader'
import SkillViewBeacon from '@/components/Skills/SkillViewBeacon'
import { loadPublicSkill, type PublicSkill } from '@/lib/skills/public-page'
import { openBadgesEnabled } from '@/lib/open-badges/keys'
import OpenBadgeDownload from '@/components/Skills/OpenBadgeDownload'

// Read fresh on every visit, so making a skill or passport private hides the
// page at once and a re-check shows its new date straight away.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }> }

async function load(id: string): Promise<PublicSkill | null | 'error'> {
  try {
    return await loadPublicSkill(decodeURIComponent(id))
  } catch (error) {
    console.error('Skill page lookup failed:', error)
    return 'error'
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const skill = await load(id)
  // Not indexed by search engines for now (decision 4).
  if (!skill || skill === 'error') return { title: 'Verified skill', robots: { index: false } }
  return {
    title: `${skill.holder.name}: ${skill.skillName}, verified by Nexus`,
    description: `${skill.holder.name} has a verified ${skill.levelLabel.toLowerCase()} ${skill.skillName} skill on Nexus.`,
    robots: { index: false, follow: false },
  }
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export default async function PublicSkillPage({ params }: Props) {
  const { id } = await params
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
          <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-relaxed text-ink-muted">
            The work behind this skill and how Nexus judged it are shown to employers with a Nexus
            account.
          </p>
          <Link
            href={signUpHref}
            className="button-base button-accent mt-6 inline-flex min-h-11 items-center px-5"
          >
            Sign up to see the evidence and find similar candidates
          </Link>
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
