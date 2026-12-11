// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
//
// Privacy: no PII, URLs scrubbed (lib/sentry-scrub.ts), and Session Replay
// runs only after the visitor opts in to the "analytics" cookie category.
//
// Page weight: Session Replay (the rrweb recorder) is not part of the
// JavaScript every page downloads. It is loaded with a dynamic import, so it
// is a separate chunk on our own origin that the browser fetches only once the
// visitor has opted in (lib/sentry-replay-loader.ts holds the consent and
// loading guards). Keep Sentry.replayIntegration and Sentry.getReplay out of
// this file: using either here would put Replay back into every page.

import * as Sentry from '@sentry/nextjs'
import { sentryPrivacyOptions } from '@/lib/sentry-scrub'
import { createReplayLoader, followAnalyticsConsent } from '@/lib/sentry-replay-loader'
import type { Replay } from '@/lib/sentry-replay-integration'

Sentry.init({
  dsn: 'https://7a3e35930c4c317e018006f3fc868dbb@o4511005851910144.ingest.us.sentry.io/4511005858660352',

  // Report from the live site only. Local dev errors show in the terminal and
  // browser overlay; sending them too would email alerts for work in progress.
  enabled: process.env.NODE_ENV === 'production',

  ...sentryPrivacyOptions,

  // Only add tracing headers to our own API, never to third parties.
  tracePropagationTargets: ['localhost', /^\//],

  integrations: [
    Sentry.browserTracingIntegration({
      shouldCreateSpanForRequest: (url) => {
        // Exclude health checks and Sentry tunnel from spans
        return !url.match(/\/health\/?$/) && !url.match(/\/monitoring\/?/)
      },
    }),
  ],

  // 100% in dev, 10% in production. Adjust based on traffic volume.
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,

  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Never record whole sessions. With consent, keep a masked replay buffer and
  // send it only when an error happens.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1.0,
})

followAnalyticsConsent(
  createReplayLoader<Replay>({
    load: async () => {
      const { replayIntegration } = await import('@/lib/sentry-replay-integration')
      return () =>
        replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true })
    },
    register: Sentry.addIntegration,
    getRegistered: () => Sentry.getClient()?.getIntegrationByName<Replay>('Replay'),
  })
)

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
