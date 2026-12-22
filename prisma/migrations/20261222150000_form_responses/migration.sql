-- Custom forms on proposals (#254, part 2): answers to a published form, tied to the
-- version they were given on, and where each institution's #228 questions went.

-- CreateTable
CREATE TABLE IF NOT EXISTS "form_responses" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "formVersionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "institutionId" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "submittedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_responses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "form_responses_formId_subjectType_subjectId_key" ON "form_responses"("formId", "subjectType", "subjectId");
CREATE INDEX IF NOT EXISTS "form_responses_subjectType_subjectId_idx" ON "form_responses"("subjectType", "subjectId");
CREATE INDEX IF NOT EXISTS "form_responses_institutionId_formId_idx" ON "form_responses"("institutionId", "formId");

-- AddForeignKey: a form or version with answers cannot be deleted (archive it instead)
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_formId_fkey" FOREIGN KEY ("formId") REFERENCES "forms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_formVersionId_fkey" FOREIGN KEY ("formVersionId") REFERENCES "form_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- #228 questions carried over to a form
ALTER TABLE "proposal_form_configs" ADD COLUMN IF NOT EXISTS "questionsFormId" TEXT;
