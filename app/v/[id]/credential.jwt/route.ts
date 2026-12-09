import { credentialResponse } from '@/lib/open-badges/issue'

export const dynamic = 'force-dynamic'

/** GET /v/{id}/credential.jwt: the same credential signed as a VC-JWT (the Open Badge download). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return credentialResponse(id, 'jwt')
}
