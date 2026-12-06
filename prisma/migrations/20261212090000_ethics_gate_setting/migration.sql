-- Ethics gate (#232): per institution, a missing or lapsed ethics approval either only
-- warns (WARN, default) or also blocks approving the proposal (BLOCK).
ALTER TABLE "proposal_form_configs" ADD COLUMN "ethicsGate" TEXT NOT NULL DEFAULT 'WARN';
