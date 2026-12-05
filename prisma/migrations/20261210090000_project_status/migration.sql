-- A running project's own status, separate from the proposal's review status.
-- Before this, the Project Status page wrote its choice into proposals.status (so a
-- researcher could mark their own proposal approved) and logged it in otherRelatedFiles.

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN "projectStatus" TEXT,
ADD COLUMN "projectStatusHistory" JSONB[] DEFAULT ARRAY[]::JSONB[];
