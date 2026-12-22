-- Custom forms: where a form is used, and what changed in each published version (#254)
ALTER TABLE "forms" ADD COLUMN IF NOT EXISTS "placement" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "form_versions" ADD COLUMN IF NOT EXISTS "changes" JSONB;
ALTER TABLE "form_versions" ADD COLUMN IF NOT EXISTS "note" TEXT;
