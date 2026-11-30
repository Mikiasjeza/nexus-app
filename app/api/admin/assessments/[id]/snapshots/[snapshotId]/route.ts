/**
 * GET /api/admin/assessments/:id/snapshots/:snapshotId
 * One camera still from a proctored attempt, for reviewers only. Never cached.
 */

import { AssessmentError } from '@/lib/assessments/service'
import { assessmentDeps, handle, requireReviewer } from '@/lib/assessments/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string; snapshotId: string }> }

export async function GET(_request: Request, { params }: Params) {
  return handle('Proctoring snapshot', async () => {
    await requireReviewer()
    const { id, snapshotId } = await params
    const snapshot = await assessmentDeps().store.getSnapshot(snapshotId)
    if (!snapshot || snapshot.attemptId !== id) throw new AssessmentError('Not found', 404)
    return new Response(new Uint8Array(snapshot.image), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })
}
