-- Institution questions on project proposals (#228): each institution's question set,
-- and on each proposal the questions it was asked and the answers.

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN "customQuestions" JSONB,
ADD COLUMN "customAnswers" JSONB;

-- CreateTable
CREATE TABLE "proposal_form_configs" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "questions" JSONB NOT NULL DEFAULT '[]',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_form_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "proposal_form_configs_institutionId_key" ON "proposal_form_configs"("institutionId");
