-- Proposal revision versions (#239): every submission of a proposal is frozen as a
-- version, decisions and reviews record the version they were made on, and the
-- researcher answers each revision requirement when resubmitting.

-- CreateTable
CREATE TABLE "proposal_versions" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_REVIEW',
    "snapshot" JSONB NOT NULL,
    "changes" JSONB,
    "responses" JSONB,
    "decision" JSONB,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "proposal_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "proposal_versions_proposalId_versionNumber_key" ON "proposal_versions"("proposalId", "versionNumber");
CREATE INDEX "proposal_versions_proposalId_idx" ON "proposal_versions"("proposalId");

ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_proposalId_fkey"
    FOREIGN KEY ("proposalId") REFERENCES "proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN "revisionResponses" JSONB;
ALTER TABLE "proposal_reviews" ADD COLUMN "proposalVersion" INTEGER;
ALTER TABLE "proposal_stage_reviews" ADD COLUMN "proposalVersion" INTEGER;

-- Backfill: every proposal that has been submitted gets a v1 from its current state,
-- with the status it has today and its latest decision. Drafts get v1 when submitted.
WITH latest_review AS (
    SELECT DISTINCT ON (r."proposalId") r.*
    FROM "proposal_reviews" r
    ORDER BY r."proposalId", r."reviewDate" DESC, r."createdAt" DESC
),
src AS (
    SELECT p.*,
           t."startedAt" AS tracking_started,
           lr."decision" AS lr_decision,
           lr."revisionRequirements" AS lr_requirements,
           lr."overallComments" AS lr_comments,
           lr."rejectionReason" AS lr_reason,
           lr."reviewerId" AS lr_by_id,
           lr."reviewerName" AS lr_by_name,
           lr."reviewDate" AS lr_date,
           CASE p."status"
               WHEN 'REVISION_REQUESTED' THEN 'REVISION_REQUESTED'
               WHEN 'APPROVED' THEN 'APPROVED'
               WHEN 'REJECTED' THEN 'REJECTED'
               ELSE 'IN_REVIEW'
           END AS v_status
    FROM "proposals" p
    LEFT JOIN "proposal_review_tracking" t ON t."proposalId" = p."id"
    LEFT JOIN latest_review lr ON lr."proposalId" = p."id"
    WHERE p."status" <> 'DRAFT'
      AND NOT EXISTS (SELECT 1 FROM "proposal_versions" v WHERE v."proposalId" = p."id")
)
INSERT INTO "proposal_versions" (
    "id", "proposalId", "versionNumber", "status", "snapshot", "decision",
    "submittedAt", "decidedAt", "createdAt", "updatedAt"
)
SELECT
    'pv_' || md5(s."id" || clock_timestamp()::text),
    s."id", 1, s.v_status,
    jsonb_build_object(
        'title', s."title",
        'principalInvestigator', s."principalInvestigator",
        'coInvestigators', to_jsonb(s."coInvestigators"),
        'departments', to_jsonb(s."departments"),
        'startDate', to_char(s."startDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'endDate', to_char(s."endDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'researchAreas', to_jsonb(s."researchAreas"),
        'abstract', s."abstract",
        'researchObjectives', s."researchObjectives",
        'methodology', s."methodology",
        'milestones', to_jsonb(s."milestones"),
        'deliverables', to_jsonb(s."deliverables"),
        'fundingSource', s."fundingSource",
        'fundingInstitution', s."fundingInstitution",
        'grantNumber', s."grantNumber",
        'grantStartDate', to_char(s."grantStartDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'grantEndDate', to_char(s."grantEndDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'totalBudgetAmount', to_jsonb(s."totalBudgetAmount"),
        'budgetCurrency', s."budgetCurrency",
        'budgetDocuments', to_jsonb(s."budgetDocuments"),
        'ethicalConsiderationsOverview', s."ethicalConsiderationsOverview",
        'consentProcedures', s."consentProcedures",
        'dataSecurityMeasures', s."dataSecurityMeasures",
        'ethicsApprovalStatus', s."ethicsApprovalStatus",
        'ethicsApprovalReference', s."ethicsApprovalReference",
        'ethicsCommittee', s."ethicsCommittee",
        'ethicsDocuments', to_jsonb(s."ethicsDocuments"),
        'dataManagementPlan', to_jsonb(s."dataManagementPlan"),
        'publicationRelevance', s."publicationRelevance",
        'impactStatement', s."impactStatement",
        'disseminationPlan', s."disseminationPlan",
        'proposalDocument', s."proposalDocument",
        'customAnswers', s."customAnswers",
        'customQuestions', s."customQuestions",
        'submissionRoute', s."submissionRoute"
    ),
    CASE WHEN s.v_status <> 'IN_REVIEW' AND s.lr_decision IS NOT NULL THEN jsonb_build_object(
        'decision', lower(s.lr_decision),
        'requirements', COALESCE(s.lr_requirements, ''),
        'comments', COALESCE(s.lr_comments, ''),
        'reason', COALESCE(s.lr_reason, ''),
        'byId', s.lr_by_id,
        'byName', s.lr_by_name,
        'at', to_char(s.lr_date, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ) END,
    COALESCE(s.tracking_started, s."createdAt"),
    CASE WHEN s.v_status <> 'IN_REVIEW' THEN s.lr_date END,
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM src s;

-- Decisions and stage reviews made so far belong to v1.
UPDATE "proposal_reviews" r SET "proposalVersion" = 1
WHERE r."proposalVersion" IS NULL
  AND EXISTS (SELECT 1 FROM "proposal_versions" v WHERE v."proposalId" = r."proposalId");

UPDATE "proposal_stage_reviews" sr SET "proposalVersion" = 1
FROM "proposal_stage_progress" sp
JOIN "proposal_review_tracking" t ON t."id" = sp."trackingId"
WHERE sr."stageProgressId" = sp."id"
  AND sr."proposalVersion" IS NULL
  AND EXISTS (SELECT 1 FROM "proposal_versions" v WHERE v."proposalId" = t."proposalId");
