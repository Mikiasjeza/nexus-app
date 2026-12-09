/**
 * Which paths the site actually serves, by their first segment. Anything
 * else gets a real 404 instead of a redirect to the login or Coming Soon page,
 * so people and agents probing a made-up URL are told it doesn't exist.
 *
 * Keep in step with the folders and metadata files in app/ (a test checks).
 */
export const KNOWN_TOP_SEGMENTS = new Set([
  // app/ folders
  'about',
  'accessibility',
  'admin',
  'ai',
  'analytics',
  'api',
  'assessments',
  'auth',
  'career',
  'coming-soon',
  'company',
  'contact',
  'cookies',
  'copyright',
  'dashboard',
  'employee-invite',
  'employer',
  'employers',
  'how-it-works',
  'llms.txt',
  'marketplace',
  'messages',
  'onboarding',
  'pricing',
  'privacy',
  'security',
  'settings',
  'share',
  'skills',
  'status',
  'terms',
  'v',
  'verification',
  'verify',
  // app/ metadata files
  'apple-icon',
  'icon',
  'manifest.webmanifest',
  'robots.txt',
  'sitemap.xml',
  // served outside app/
  '.well-known', // app/.well-known (security.txt, did.json for Open Badges)
  'monitoring', // Sentry tunnel
  '_vercel', // Vercel Web Analytics
  '_next', // Next.js assets
])

/** True when the path's first segment is one the site serves. */
export function isKnownPath(pathname: string): boolean {
  if (pathname === '/') return true
  const first = pathname.split('/')[1] ?? ''
  return KNOWN_TOP_SEGMENTS.has(first)
}

/** A short Markdown explanation for agents that ask for text/markdown. */
export function notFoundMarkdown(pathname: string, baseUrl: string): string {
  return [
    '# 404: page not found',
    '',
    `There is no page at \`${pathname.replace(/[`\n\r]/g, '')}\` on Nexus.`,
    '',
    `- Homepage: ${baseUrl}/`,
    `- All public pages: ${baseUrl}/sitemap.xml`,
    `- What Nexus is and when to use it: ${baseUrl}/llms.txt`,
    '',
  ].join('\n')
}
