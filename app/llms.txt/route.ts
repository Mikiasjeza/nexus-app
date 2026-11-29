/**
 * GET /llms.txt — a Markdown guide for AI assistants (https://llmstxt.org).
 */

import { getAppUrl } from '@/lib/config/env'
import { llmsTxt } from '@/lib/llms-txt'
import { prelaunchEnabled } from '@/lib/prelaunch'

export const dynamic = 'force-static'

export function GET() {
  return new Response(llmsTxt(getAppUrl(), prelaunchEnabled()), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
