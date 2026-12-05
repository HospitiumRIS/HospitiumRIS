-- Proposal to project (#230): award details, the project's original plan, who changed
-- what, and researchers' budget change requests.

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN "grantAwardedAmount" DECIMAL(15,2),
ADD COLUMN "projectBaseline" JSONB;

-- CreateTable
CREATE TABLE "project_changes" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "byId" TEXT,
    "byName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_budget_change_requests" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "changes" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_budget_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_changes_proposalId_createdAt_idx" ON "project_changes"("proposalId", "createdAt");

-- CreateIndex
CREATE INDEX "project_budget_change_requests_proposalId_status_idx" ON "project_budget_change_requests"("proposalId", "status");

-- AddForeignKey
ALTER TABLE "project_changes" ADD CONSTRAINT "project_changes_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_budget_change_requests" ADD CONSTRAINT "project_budget_change_requests_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
