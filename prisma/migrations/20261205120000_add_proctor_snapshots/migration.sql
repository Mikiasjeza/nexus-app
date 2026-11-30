-- CreateTable
CREATE TABLE "ProctorSnapshot" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "image" BYTEA NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProctorSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProctorSnapshot_attemptId_takenAt_idx" ON "ProctorSnapshot"("attemptId", "takenAt");

-- CreateIndex
CREATE INDEX "ProctorSnapshot_takenAt_idx" ON "ProctorSnapshot"("takenAt");

-- AddForeignKey
ALTER TABLE "ProctorSnapshot" ADD CONSTRAINT "ProctorSnapshot_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "AssessmentAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

