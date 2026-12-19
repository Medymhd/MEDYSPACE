-- Client-facing approved concept preview share links (token hash only).
ALTER TABLE "concept_projects"
    ADD COLUMN "share_token_hash" TEXT,
    ADD COLUMN "share_token_issued_at" TIMESTAMPTZ(6),
    ADD COLUMN "share_token_expires_at" TIMESTAMPTZ(6);

CREATE INDEX "concept_projects_share_token_hash_idx" ON "concept_projects"("share_token_hash");
