-- Concept Studio: measured UI/UX model scoreboard + project memory.
CREATE TABLE "concept_model_scores" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "ui_ux_score" INTEGER NOT NULL DEFAULT 0,
    "reliability_score" INTEGER NOT NULL DEFAULT 0,
    "accessibility_score" INTEGER NOT NULL DEFAULT 0,
    "performance_score" INTEGER NOT NULL DEFAULT 0,
    "responsiveness_score" INTEGER NOT NULL DEFAULT 0,
    "cost_per_concept" DOUBLE PRECISION,
    "latency_ms" INTEGER,
    "sample_count" INTEGER NOT NULL DEFAULT 0,
    "evaluator_version" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "concept_model_scores_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "concept_model_scores_workspace_id_task_provider_model_key" ON "concept_model_scores"("workspace_id", "task", "provider", "model");
CREATE INDEX "concept_model_scores_workspace_id_task_ui_ux_score_idx" ON "concept_model_scores"("workspace_id", "task", "ui_ux_score");

CREATE TABLE "concept_projects" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT,
    "business" TEXT NOT NULL,
    "category" TEXT,
    "city" TEXT,
    "title" TEXT NOT NULL,
    "art_direction" TEXT NOT NULL,
    "signature_moment" TEXT NOT NULL,
    "tier" TEXT NOT NULL DEFAULT 'signature',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "share_status" TEXT NOT NULL DEFAULT 'not_shared',
    "brief_json" JSONB NOT NULL DEFAULT '{}',
    "storyboard_json" JSONB NOT NULL DEFAULT '{}',
    "tokens_json" JSONB NOT NULL DEFAULT '{}',
    "model_routing_json" JSONB NOT NULL DEFAULT '{}',
    "memory_json" JSONB NOT NULL DEFAULT '{}',
    "similarity_json" JSONB NOT NULL DEFAULT '{}',
    "qa_json" JSONB NOT NULL DEFAULT '{}',
    "feedback_json" JSONB NOT NULL DEFAULT '{}',
    "preview_html" TEXT NOT NULL DEFAULT '',
    "approved_at" TIMESTAMPTZ(6),
    "approved_by" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "concept_projects_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "concept_projects_workspace_id_created_at_idx" ON "concept_projects"("workspace_id", "created_at");
CREATE INDEX "concept_projects_workspace_id_lead_id_idx" ON "concept_projects"("workspace_id", "lead_id");
CREATE INDEX "concept_projects_workspace_id_category_idx" ON "concept_projects"("workspace_id", "category");
