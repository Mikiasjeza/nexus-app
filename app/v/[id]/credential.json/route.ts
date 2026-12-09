import { credentialResponse } from '@/lib/open-badges/issue'

// Read fresh every time, so making a skill or passport private removes it at once.
export const dynamic = 'force-dynamic'

/** GET /v/{id}/credential.json: the Open Badges 3.0 credential, readable JSON. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return credentialResponse(id, 'json')
}
