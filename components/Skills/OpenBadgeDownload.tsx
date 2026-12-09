/**
 * "Download Open Badge" (block 8): the signed Open Badges 3.0 credential,
 * for badge wallets and other systems that check credentials themselves.
 * Only rendered when the issuer key is set up.
 */

type Props = {
  /** The path without its extension, e.g. /v/0123456789ab/credential */
  credentialPath: string
}

export default function OpenBadgeDownload({ credentialPath }: Props) {
  return (
    <section aria-labelledby="open-badge-heading" className="mt-12 border-t border-line pt-8">
      <h2 id="open-badge-heading" className="text-base font-medium">
        Open Badge
      </h2>
      <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-relaxed text-ink-muted">
        A signed Open Badges 3.0 credential. Badge wallets and hiring systems can check it
        themselves, without asking Nexus.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <a
          href={`${credentialPath}.jwt`}
          download
          className="button-base button-secondary inline-flex min-h-11 items-center px-5"
        >
          Download Open Badge
        </a>
        <a href={`${credentialPath}.json`} className="metalab-link text-sm">
          View as JSON
        </a>
      </div>
    </section>
  )
}
