-- Start a manuscript from a Word document (#270): the original file and the import report.
ALTER TABLE "manuscripts" ADD COLUMN "importSource" JSONB;

-- Storage modules for the original Word file and its figures.
ALTER TYPE "StoredFileModule" ADD VALUE IF NOT EXISTS 'MANUSCRIPT_DOCUMENT';
ALTER TYPE "StoredFileModule" ADD VALUE IF NOT EXISTS 'MANUSCRIPT_IMAGE';
