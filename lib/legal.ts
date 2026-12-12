/**
 * Single source of truth for legal pages, the cookie banner, and the
 * third-party disclosure list. Update this file (not the pages) when a
 * vendor, contact address, or policy date changes.
 *
 * TODO: switch LEGAL_ENTITY to the company name once one is registered, add
 * POSTAL_ADDRESS when there is one to publish, and have counsel review the
 * policies.
 */

export const LEGAL = {
  productName: 'Nexus',
  LEGAL_ENTITY: 'Mikias Jeza', // the owner, until a company is registered
  POSTAL_ADDRESS: '', // shown on legal pages when set
  GOVERNING_LAW: 'the State of Delaware, United States',
  effectiveDate: 'November 23, 2026',
  contact: {
    privacy: 'founder@nexusverified.com',
    legal: 'founder@nexusverified.com',
    support: 'founder@nexusverified.com',
    /** Vulnerability reports (also published in /.well-known/security.txt). */
    security: 'founder@nexusverified.com',
    /** Copyright notices; register this address as the DMCA agent too. */
    copyright: 'founder@nexusverified.com',
  },
} as const

/** Bump when the set of cookie categories changes so visitors are re-asked. */
// 2: the optional category now also covers anonymous usage stats, so ask again.
export const CONSENT_VERSION = 2

export type CookieCategory = 'essential' | 'analytics'

export type StorageItem = {
  name: string
  kind: 'Cookie' | 'Local storage'
  category: CookieCategory
  purpose: string
  duration: string
}

/** Every cookie / browser-storage key the app sets. Keep this list exhaustive. */
export const STORAGE_ITEMS: StorageItem[] = [
  {
    name: 'nexus_session',
    kind: 'Cookie',
    category: 'essential',
    purpose: 'Keeps you signed in. HTTP-only, not readable by scripts.',
    duration: '7 days',
  },
  {
    name: 'nexus_guest_preview',
    kind: 'Cookie',
    category: 'essential',
    purpose: 'Remembers that you chose to explore the guest preview.',
    duration: '24 hours',
  },
  {
    name: 'nexus_device',
    kind: 'Cookie',
    category: 'essential',
    purpose:
      'Recognises a browser you have signed in from, so we can email you when your account is signed in to from a new one. HTTP-only.',
    duration: '1 year',
  },
  {
    name: 'nexus_oauth_state',
    kind: 'Cookie',
    category: 'essential',
    purpose:
      'Protects sign-in with Google, Microsoft or LinkedIn, and connecting GitHub, against forgery (CSRF).',
    duration: '10 minutes',
  },
  {
    name: 'nexus-cookie-consent',
    kind: 'Local storage',
    category: 'essential',
    purpose: 'Stores your cookie choice so we do not ask again on every page.',
    duration: '12 months',
  },
  {
    name: 'sentryReplaySession',
    kind: 'Local storage',
    category: 'analytics',
    purpose:
      'Only if you allow diagnostics and usage stats: lets Sentry stitch together a privacy-masked replay of the moments before an error.',
    duration: 'Until the tab is closed',
  },
]

export type Subprocessor = {
  name: string
  purpose: string
  data: string
  when: string
  policyUrl: string
}

/**
 * Third parties that receive personal data. All are called server-side except
 * Cloudflare Turnstile (the form check) and
 * Sentry, which also runs in the browser (see sentry/instrumentation configs).
 */
export const SUBPROCESSORS: Subprocessor[] = [
  {
    name: 'Vercel',
    purpose: 'Application hosting and delivery',
    data: 'IP address and request metadata (standard server logs). If you allow usage stats: anonymous page views (page address without query, referrer, country, browser and device type), no cookies.',
    when: 'Every request',
    policyUrl: 'https://vercel.com/legal/privacy-policy',
  },
  {
    name: 'Neon (PostgreSQL)',
    purpose: 'Database hosting: stores your account, skills, evidence and assessment records',
    data: 'All account data listed in this policy',
    when: 'While your account exists',
    policyUrl: 'https://neon.com/privacy-policy',
  },
  {
    name: 'Groq',
    purpose: 'AI verification, assessment grading, career chat and job matching',
    data: 'Evidence and assessment work you submit, your skill names/levels, chat messages you type, public job listings and, if you import one, the text of your resume (which may include your name and contact details; we don’t store it)',
    when: 'Only when you use an AI feature or take an assessment',
    policyUrl: 'https://console.groq.com/docs/your-data',
  },
  {
    name: 'Google (Gemini API)',
    purpose: 'Alternative AI provider for the same features (we use one provider at a time)',
    data: 'Same as above',
    when: 'Only when you use an AI feature',
    policyUrl: 'https://ai.google.dev/gemini-api/terms',
  },
  {
    name: 'OpenAI or Anthropic',
    purpose: 'Alternative AI providers for the same features (we use one provider at a time)',
    data: 'Same as above',
    when: 'Only when you use an AI feature',
    policyUrl: 'https://openai.com/policies/privacy-policy',
  },
  {
    name: 'Sentry',
    purpose: 'Error and performance monitoring',
    data: 'Error details, page URL and browser type. Your IP address, cookies and account details are not sent. A masked session replay (text and media hidden) is captured around errors only if you allow diagnostics.',
    when: 'When something breaks',
    policyUrl: 'https://sentry.io/privacy/',
  },
  {
    name: 'Stripe',
    purpose: 'Payments and subscription management',
    data: 'Name, email, and payment details (entered directly with Stripe — we never see card numbers)',
    when: 'Only if you start a paid plan',
    policyUrl: 'https://stripe.com/privacy',
  },
  {
    name: 'Amazon Web Services (S3)',
    purpose: 'Storage for evidence files you upload',
    data: 'Files you choose to upload',
    when: 'Only if you upload a file',
    policyUrl: 'https://aws.amazon.com/privacy/',
  },
  {
    name: 'Cloudflare (Turnstile)',
    purpose:
      'Checks that sign-up, contact and password-reset forms are sent by a person, not a bot',
    data: 'Your IP address and browser signals during the check; no cookies for tracking',
    when: 'When you fill in one of those forms',
    policyUrl: 'https://www.cloudflare.com/turnstile-privacy-policy/',
  },
  {
    name: 'Resend',
    purpose: 'Transactional email (email confirmation, sign-in alerts, password reset)',
    data: 'Email address and the message content',
    when: 'Only when we must email you',
    policyUrl: 'https://resend.com/legal/privacy-policy',
  },
  {
    name: 'Google (sign-in)',
    purpose: 'Optional "Continue with Google" sign-in',
    data: 'Google tells us your Google account ID, name and email address, and learns that you signed in to Nexus',
    when: 'Only if you choose Google sign-in',
    policyUrl: 'https://policies.google.com/privacy',
  },
  {
    name: 'Microsoft (sign-in)',
    purpose: 'Optional "Continue with Microsoft" sign-in',
    data: 'Microsoft tells us your Microsoft account ID, name and email address, and learns that you signed in to Nexus',
    when: 'Only if you choose Microsoft sign-in',
    policyUrl: 'https://www.microsoft.com/privacy/privacystatement',
  },
  {
    name: 'LinkedIn (sign-in)',
    purpose: 'Optional "Continue with LinkedIn" sign-in',
    data: 'LinkedIn tells us your LinkedIn member ID, name and email address, and learns that you signed in to Nexus',
    when: 'Only if you choose LinkedIn sign-in',
    policyUrl: 'https://www.linkedin.com/legal/privacy-policy',
  },
  {
    name: 'GitHub',
    purpose:
      'Optional: connect GitHub so repositories you submit as evidence can be confirmed as yours',
    data: 'GitHub tells us your GitHub user ID and username, and learns that you connected Nexus',
    when: 'Only if you connect GitHub in Settings',
    policyUrl:
      'https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement',
  },
  {
    name: 'GitHub Actions',
    purpose: 'Runs and stores our nightly database backups',
    data: 'An encrypted copy of the database; GitHub cannot read it without our passphrase',
    when: 'Nightly, kept for 30 days',
    policyUrl:
      'https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement',
  },
]
