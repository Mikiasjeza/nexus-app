/**
 * Camera proctoring stills are kept for SNAPSHOT_RETENTION_DAYS, long enough
 * for a review or an appeal, then deleted. Run daily from the cron.
 */

import { prisma } from '@/lib/db'
import { SNAPSHOT_RETENTION_DAYS } from './proctoring'

export function snapshotCutoff(now: Date): Date {
  return new Date(now.getTime() - SNAPSHOT_RETENTION_DAYS * 86_400_000)
}

export async function purgeOldSnapshots(now = new Date()): Promise<number> {
  const { count } = await prisma.proctorSnapshot.deleteMany({
    where: { takenAt: { lt: snapshotCutoff(now) } },
  })
  return count
}
