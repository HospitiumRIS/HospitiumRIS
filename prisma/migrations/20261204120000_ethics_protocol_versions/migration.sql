-- Ethics protocol versioning: every submission, resubmission, amendment, renewal and
-- uploaded letter becomes a frozen version of the protocol. Institutions configure
-- their own review routes and version policies.

CREATE TYPE "EthicsVersionKind" AS ENUM ('INITIAL', 'REVISION', 'AMENDMENT_MINOR', 'AMENDMENT_MAJOR', 'RENEWAL', 'EXTERNAL', 'EXTERNAL_RENEWAL', 'EXTERNAL_AMENDMENT');
CREATE TYPE "EthicsVersionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'AWAITING_VERIFICATION', 'RETURNED', 'APPROVED', 'REJECTED', 'WITHDRAWN');

CREATE TABLE "ethics_protocol_versions" (
    "id" TEXT NOT NULL,
    "ethicsApplicationId" TEXT NOT NULL,
    "versionMajor" INTEGER NOT NULL,
    "versionMinor" INTEGER NOT NULL,
    "renewalSeq" INTEGER NOT NULL DEFAULT 0,
    "kind" "EthicsVersionKind" NOT NULL,
    "status" "EthicsVersionStatus" NOT NULL DEFAULT 'IN_REVIEW',
    "baseVersionId" TEXT,
    "snapshot" JSONB NOT NULL,
    "changes" JSONB,
    "justification" TEXT,
    "progressReport" JSONB,
    "documents" JSONB[],
    "stages" JSONB NOT NULL,
    "currentStage" INTEGER NOT NULL DEFAULT 0,
    "decisionComment" TEXT,
    "requestedValidTo" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ethics_protocol_versions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ethics_protocol_versions_ethicsApplicationId_idx" ON "ethics_protocol_versions"("ethicsApplicationId");
CREATE INDEX "ethics_protocol_versions_status_idx" ON "ethics_protocol_versions"("status");
ALTER TABLE "ethics_protocol_versions" ADD CONSTRAINT "ethics_protocol_versions_ethicsApplicationId_fkey"
    FOREIGN KEY ("ethicsApplicationId") REFERENCES "ethics_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ethics_workflow_configs" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "routes" JSONB NOT NULL,
    "policies" JSONB NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ethics_workflow_configs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ethics_workflow_configs_institutionId_key" ON "ethics_workflow_configs"("institutionId");

ALTER TABLE "ethics_reviews" ADD COLUMN "versionId" TEXT;
CREATE INDEX "ethics_reviews_versionId_idx" ON "ethics_reviews"("versionId");
ALTER TABLE "ethics_reviews" ADD CONSTRAINT "ethics_reviews_versionId_fkey"
    FOREIGN KEY ("versionId") REFERENCES "ethics_protocol_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: every submitted application or uploaded clearance becomes v1.0, with the
-- status it has today. Drafts get their v1.0 when they are submitted.
WITH src AS (
    SELECT a.*,
           (a."source" = 'EXTERNAL_CERTIFICATE'
             OR EXISTS (SELECT 1 FROM unnest(a."documents") d
                        WHERE d->>'type' = 'Ethics Clearance Certificate' OR d->>'source' = 'EXTERNAL_CERTIFICATE')) AS is_external,
           CASE a."status"
               WHEN 'SUBMITTED' THEN 'IN_REVIEW'
               WHEN 'UNDER_REVIEW' THEN 'IN_REVIEW'
               WHEN 'APPROVED' THEN 'APPROVED'
               WHEN 'CONDITIONAL_APPROVAL' THEN 'APPROVED'
               WHEN 'EXPIRED' THEN 'APPROVED'
               WHEN 'REVISION_REQUESTED' THEN 'RETURNED'
               WHEN 'REJECTED' THEN 'REJECTED'
               ELSE 'WITHDRAWN'
           END AS v_status
    FROM "ethics_applications" a
    WHERE a."status" <> 'DRAFT'
      AND NOT EXISTS (SELECT 1 FROM "ethics_protocol_versions" v WHERE v."ethicsApplicationId" = a."id")
)
INSERT INTO "ethics_protocol_versions" (
    "id", "ethicsApplicationId", "versionMajor", "versionMinor", "renewalSeq", "kind", "status",
    "snapshot", "documents", "stages", "currentStage", "validTo", "submittedById", "submittedAt", "decidedAt",
    "createdAt", "updatedAt"
)
SELECT
    'epv_' || md5(s."id" || clock_timestamp()::text),
    s."id", 1, 0, 0,
    (CASE WHEN s.is_external THEN 'EXTERNAL' ELSE 'INITIAL' END)::"EthicsVersionKind",
    s.v_status::"EthicsVersionStatus",
    CASE WHEN s.is_external THEN jsonb_build_object(
        'title', s."title", 'principalInvestigator', s."principalInvestigator", 'committeeName', s."committeeName",
        'referenceNumber', s."referenceNumber", 'approvalDate', s."approvalDate", 'expiryDate', s."expiryDate")
    ELSE jsonb_build_object(
        'title', s."title", 'principalInvestigator', s."principalInvestigator", 'department', s."department",
        'researchType', s."researchType", 'studyDuration', s."studyDuration", 'researchSummary', s."researchSummary",
        'researchObjectives', s."researchObjectives", 'methodology', s."methodology",
        'participantPopulation', s."participantPopulation", 'participantCount', s."participantCount", 'ageRange', s."ageRange",
        'inclusionCriteria', s."inclusionCriteria", 'exclusionCriteria', s."exclusionCriteria", 'recruitmentMethod', s."recruitmentMethod",
        'vulnerablePopulations', s."vulnerablePopulations", 'vulnerablePopulationDesc', s."vulnerablePopulationDesc",
        'riskLevel', s."riskLevel", 'potentialRisks', s."potentialRisks", 'riskMitigation', s."riskMitigation",
        'potentialBenefits', s."potentialBenefits", 'riskBenefitRatio', s."riskBenefitRatio",
        'consentProcess', s."consentProcess", 'consentFormAttached', s."consentFormAttached",
        'informationSheetAttached', s."informationSheetAttached", 'consentWaiverRequested', s."consentWaiverRequested",
        'consentWaiverJustification', s."consentWaiverJustification", 'dataCollectionMethods', s."dataCollectionMethods",
        'dataStorageMethods', s."dataStorageMethods", 'dataSecurityMeasures', s."dataSecurityMeasures",
        'dataRetentionPeriod', s."dataRetentionPeriod", 'dataAnonymization', s."dataAnonymization",
        'dataSharingPlans', s."dataSharingPlans", 'committeeName', s."committeeName")
    END,
    COALESCE(s."documents", ARRAY[]::JSONB[]),
    jsonb_build_array(jsonb_build_object(
        'name', CASE WHEN s.is_external THEN 'Certificate verification' ELSE 'Committee decision' END,
        'role', 'Research office',
        'state', CASE s.v_status WHEN 'IN_REVIEW' THEN 'CURRENT' WHEN 'APPROVED' THEN 'DONE' WHEN 'RETURNED' THEN 'RETURNED'
                                 WHEN 'REJECTED' THEN 'REJECTED' ELSE 'PENDING' END,
        'decidedAt', CASE WHEN s.v_status IN ('APPROVED', 'RETURNED', 'REJECTED') THEN to_jsonb(COALESCE(s."approvalDate", s."reviewDate", s."updatedAt")) END,
        'decidedById', NULL, 'decidedByName', NULL, 'comment', NULL)),
    0,
    CASE WHEN s.v_status = 'APPROVED' THEN s."expiryDate" END,
    s."userId",
    COALESCE(s."submittedDate", s."createdAt"),
    CASE WHEN s.v_status IN ('APPROVED', 'RETURNED', 'REJECTED') THEN COALESCE(s."approvalDate", s."reviewDate", s."updatedAt") END,
    COALESCE(s."submittedDate", s."createdAt"),
    CURRENT_TIMESTAMP
FROM src s;

-- Existing reviews belong to that v1.0.
UPDATE "ethics_reviews" r
SET "versionId" = v."id"
FROM "ethics_protocol_versions" v
WHERE v."ethicsApplicationId" = r."ethicsApplicationId" AND r."versionId" IS NULL;
