/**
 * Sentry Session Replay, in a module of its own so instrumentation-client.ts
 * can load it with a dynamic import(): the bundler then ships Replay (the
 * rrweb recorder) as a separate chunk that only visitors who allow analytics
 * download. Import it only that way; a static import would put Replay back
 * into every page.
 *
 * It re-exports from @sentry/nextjs rather than importing @sentry/replay
 * directly, so it is always the copy the rest of Sentry uses: no extra
 * dependency to keep in step, and no chance of shipping Sentry twice. The
 * Sentry packages are marked side-effect free, so the bundler follows the
 * re-export and the chunk holds only the Replay package.
 */

import { replayIntegration } from '@sentry/nextjs'

export { replayIntegration }

export type Replay = ReturnType<typeof replayIntegration>
