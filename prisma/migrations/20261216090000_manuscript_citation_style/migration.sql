-- The manuscript's citation style (editor menu); null means APA
ALTER TABLE "manuscripts" ADD COLUMN IF NOT EXISTS "citationStyle" TEXT;
