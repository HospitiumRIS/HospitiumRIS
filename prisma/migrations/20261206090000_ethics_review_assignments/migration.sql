-- Ethics review by assigned reviewers and the Ethics Board (#218): reviewer assignments
-- with structured reviews, and the board verdict (meeting, minutes, letter) on ethics_reviews.

-- CreateEnum
CREATE TYPE "EthicsAssignmentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'SUBMITTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "ethics_reviews" ADD COLUMN     "decisionLetter" TEXT,
ADD COLUMN     "meetingDate" TIMESTAMP(3),
ADD COLUMN     "minutesReference" TEXT,
ADD COLUMN     "stageType" TEXT;

-- CreateTable
CREATE TABLE "ethics_review_assignments" (
    "id" TEXT NOT NULL,
    "ethicsApplicationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "assignedById" TEXT,
    "status" "EthicsAssignmentStatus" NOT NULL DEFAULT 'PENDING',
    "dueDate" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "declineReason" TEXT,
    "conflictOfInterest" BOOLEAN,
    "conflictDetails" TEXT,
    "ratings" JSONB,
    "sectionComments" JSONB,
    "recommendation" TEXT,
    "commentsToResearcher" TEXT,
    "confidentialComments" TEXT,
    "draftSavedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnById" TEXT,
    "withdrawReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ethics_review_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ethics_review_assignments_ethicsApplicationId_idx" ON "ethics_review_assignments"("ethicsApplicationId");

-- CreateIndex
CREATE INDEX "ethics_review_assignments_versionId_idx" ON "ethics_review_assignments"("versionId");

-- CreateIndex
CREATE INDEX "ethics_review_assignments_reviewerId_status_idx" ON "ethics_review_assignments"("reviewerId", "status");

-- AddForeignKey
ALTER TABLE "ethics_review_assignments" ADD CONSTRAINT "ethics_review_assignments_ethicsApplicationId_fkey" FOREIGN KEY ("ethicsApplicationId") REFERENCES "ethics_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ethics_review_assignments" ADD CONSTRAINT "ethics_review_assignments_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ethics_protocol_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ethics_review_assignments" ADD CONSTRAINT "ethics_review_assignments_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ethics_review_assignments" ADD CONSTRAINT "ethics_review_assignments_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

