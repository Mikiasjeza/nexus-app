/**
 * Schema.org JSON-LD describing Nexus, rendered once in the root layout so
 * search engines and AI agents can read who we are and what the product is.
 * Facts only: no ratings, user counts or contact details we haven't published.
 */

export const SITE_DESCRIPTION =
  'Nexus verifies job skills with real work. Take a hands-on assessment or submit evidence you already have, get an explained verdict, and share verified skills on a Skill Passport matched to jobs.'

export const SITE_KEYWORDS = [
  'skill verification',
  'skill assessments',
  'Skill Passport',
  'verified skills',
  'job matching',
]

export function siteJsonLd(rawBaseUrl: string) {
  const baseUrl = rawBaseUrl.replace(/\/+$/, '')
  const url = `${baseUrl}/`
  const org = `${baseUrl}/#organization`
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': org,
        name: 'Nexus',
        alternateName: 'Nexus Verified',
        url,
        logo: `${baseUrl}/icon/512`,
        description: SITE_DESCRIPTION,
      },
      {
        '@type': 'WebSite',
        '@id': `${baseUrl}/#website`,
        name: 'Nexus',
        url,
        publisher: { '@id': org },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${baseUrl}/#app`,
        name: 'Nexus',
        url,
        description: SITE_DESCRIPTION,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        keywords: SITE_KEYWORDS.join(', '),
        publisher: { '@id': org },
        offers: {
          '@type': 'Offer',
          name: 'Free plan',
          price: '0',
          priceCurrency: 'USD',
        },
      },
    ],
  }
}

/** JSON for a <script type="application/ld+json">, safe to inline in HTML. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
}
