-- Concept Studio revision workflow: stored copy per project plus version history.
ALTER TABLE "concept_projects"
    ADD COLUMN "copy_json" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "concept_revisions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "art_direction" TEXT NOT NULL,
    "signature_moment" TEXT NOT NULL,
    "tier" TEXT NOT NULL DEFAULT 'signature',
    "storyboard_json" JSONB NOT NULL DEFAULT '{}',
    "tokens_json" JSONB NOT NULL DEFAULT '{}',
    "copy_json" JSONB NOT NULL DEFAULT '{}',
    "model_routing_json" JSONB NOT NULL DEFAULT '{}',
    "memory_json" JSONB NOT NULL DEFAULT '{}',
    "similarity_json" JSONB NOT NULL DEFAULT '{}',
    "qa_json" JSONB NOT NULL DEFAULT '{}',
    "feedback_json" JSONB NOT NULL DEFAULT '{}',
    "preview_html" TEXT NOT NULL DEFAULT '',
    "instruction" TEXT,
    "reason" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "concept_revisions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "concept_revisions_project_id_version_key" ON "concept_revisions"("project_id", "version");
CREATE INDEX "concept_revisions_workspace_id_project_id_idx" ON "concept_revisions"("workspace_id", "project_id");
