-- Proposal upload route (#229): a proposal can be a document with a short form, and each
-- institution chooses which ways of submitting researchers may use.

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN "submissionRoute" TEXT NOT NULL DEFAULT 'FORM',
ADD COLUMN "proposalDocument" JSONB;

-- AlterTable
ALTER TABLE "proposal_form_configs" ADD COLUMN "routes" JSONB NOT NULL DEFAULT '{"form": true, "upload": true}';
