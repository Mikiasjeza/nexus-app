-- Feature plan, block 0: every database change the plan needs, in one migration
-- (docs/plans/2026-12-08-feature-plan.md and docs/plans/feature-progress.md).
-- Additive only: new nullable or defaulted columns, new tables and two backfills.
-- No DROP, no type changes, no data deletion; TalentPool.candidateIds stays.
--
--   Block 1: Skill.publicId (set by the database, so existing rows and every create
--            path get one), Skill.verifiedAt, Skill.reminderSentAt; SkillLinkView.
--   Block 3: TalentPoolCandidate (copied from TalentPool.candidateIds); User.openToWork.
--   Block 4: EmployeeInvite, CompanyEmployee.
--   Block 5: EmailPreference; CompanyMember.lastDigestAt.
--   Block 6: VerificationFollowUp; verifiedAt backfill for already-verified skills.
--   Block 7: VerifiedProfile.
--
-- Safe to apply while the current code is live: it never reads the new columns, and
-- Skill inserts get their publicId from the database. Adding publicId rewrites the
-- Skill table once (a volatile default is computed per row), under a short lock.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "openToWork" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Skill" ADD COLUMN     "publicId" TEXT NOT NULL DEFAULT substr(replace((gen_random_uuid())::text, '-'::text, ''::text), 1, 12),
ADD COLUMN     "reminderSentAt" TIMESTAMP(3),
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CompanyMember" ADD COLUMN     "lastDigestAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "VerifiedProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerifiedProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationFollowUp" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "answers" JSONB,
    "score" DOUBLE PRECISION,
    "explanation" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentPoolCandidate" (
    "id" TEXT NOT NULL,
    "poolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT,
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TalentPoolCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeInvite" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "suggestedSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "message" TEXT,
    "tokenHash" TEXT NOT NULL,
    "invitedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),

    CONSTRAINT "EmployeeInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyEmployee" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "inviteId" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyEmployee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "digestEmails" BOOLEAN NOT NULL DEFAULT true,
    "alertEmails" BOOLEAN NOT NULL DEFAULT true,
    "notificationEmails" BOOLEAN NOT NULL DEFAULT false,
    "unsubscribeTokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkillLinkView" (
    "id" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkillLinkView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerifiedProfile_userId_idx" ON "VerifiedProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "VerifiedProfile_userId_url_key" ON "VerifiedProfile"("userId", "url");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationFollowUp_analysisId_key" ON "VerificationFollowUp"("analysisId");

-- CreateIndex
CREATE INDEX "VerificationFollowUp_skillId_idx" ON "VerificationFollowUp"("skillId");

-- CreateIndex
CREATE INDEX "VerificationFollowUp_userId_status_idx" ON "VerificationFollowUp"("userId", "status");

-- CreateIndex
CREATE INDEX "VerificationFollowUp_status_expiresAt_idx" ON "VerificationFollowUp"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "TalentPoolCandidate_userId_idx" ON "TalentPoolCandidate"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TalentPoolCandidate_poolId_userId_key" ON "TalentPoolCandidate"("poolId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeInvite_tokenHash_key" ON "EmployeeInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "EmployeeInvite_companyId_idx" ON "EmployeeInvite"("companyId");

-- CreateIndex
CREATE INDEX "EmployeeInvite_email_idx" ON "EmployeeInvite"("email");

-- CreateIndex
CREATE INDEX "CompanyEmployee_userId_idx" ON "CompanyEmployee"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyEmployee_companyId_userId_key" ON "CompanyEmployee"("companyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailPreference_userId_key" ON "EmailPreference"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailPreference_unsubscribeTokenHash_key" ON "EmailPreference"("unsubscribeTokenHash");

-- CreateIndex
CREATE INDEX "SkillLinkView_skillId_createdAt_idx" ON "SkillLinkView"("skillId", "createdAt");

-- CreateIndex
CREATE INDEX "SkillLinkView_companyId_createdAt_idx" ON "SkillLinkView"("companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Skill_publicId_key" ON "Skill"("publicId");

-- CreateIndex
CREATE INDEX "Skill_verifiedAt_idx" ON "Skill"("verifiedAt");

-- AddForeignKey
ALTER TABLE "VerifiedProfile" ADD CONSTRAINT "VerifiedProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationFollowUp" ADD CONSTRAINT "VerificationFollowUp_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "AIAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationFollowUp" ADD CONSTRAINT "VerificationFollowUp_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationFollowUp" ADD CONSTRAINT "VerificationFollowUp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentPoolCandidate" ADD CONSTRAINT "TalentPoolCandidate_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "TalentPool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentPoolCandidate" ADD CONSTRAINT "TalentPoolCandidate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeInvite" ADD CONSTRAINT "EmployeeInvite_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEmployee" ADD CONSTRAINT "CompanyEmployee_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEmployee" ADD CONSTRAINT "CompanyEmployee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEmployee" ADD CONSTRAINT "CompanyEmployee_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "EmployeeInvite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailPreference" ADD CONSTRAINT "EmailPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillLinkView" ADD CONSTRAINT "SkillLinkView_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill 1 (feature-progress.md, decision 3): already-verified skills get verifiedAt
-- from their last AI check, which is what decided their current status. A verified
-- skill with no AI check on record (seeded or set by hand) gets its last update time
-- instead, so every verified skill has a date and the 12-month expiry covers them all.
UPDATE "Skill" s
SET "verifiedAt" = COALESCE(
    (SELECT MAX(a."createdAt") FROM "AIAnalysis" a WHERE a."skillId" = s."id"),
    s."updatedAt"
)
WHERE s."verified" = true AND s."verifiedAt" IS NULL;

-- Backfill 2 (decision 3): copy every saved candidate from TalentPool.candidateIds
-- into TalentPoolCandidate. Ids of people who no longer exist are skipped (the JOIN),
-- repeated ids collapse (ON CONFLICT), and the array order is kept through createdAt.
-- The exact save dates were never stored, so the pool's last update stands in.
-- addedBy stays NULL for copied rows. The array column is left untouched.
INSERT INTO "TalentPoolCandidate" ("id", "poolId", "userId", "createdAt", "updatedAt")
SELECT
    'tpc_' || md5(p."id" || ':' || u."id"),
    p."id",
    u."id",
    p."updatedAt" + (c.ord - 1) * INTERVAL '1 millisecond',
    p."updatedAt" + (c.ord - 1) * INTERVAL '1 millisecond'
FROM "TalentPool" p
CROSS JOIN LATERAL unnest(p."candidateIds") WITH ORDINALITY AS c("userId", ord)
JOIN "User" u ON u."id" = c."userId"
ON CONFLICT ("poolId", "userId") DO NOTHING;
