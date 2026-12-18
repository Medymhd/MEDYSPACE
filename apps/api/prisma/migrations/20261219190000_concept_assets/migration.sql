-- Client assets for asset-aware concept previews.
CREATE TABLE "concept_assets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT,
    "project_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'photo',
    "filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL DEFAULT 'image/webp',
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "data" BYTEA NOT NULL,
    "validation_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "concept_assets_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "concept_assets_workspace_id_lead_id_idx" ON "concept_assets"("workspace_id", "lead_id");
CREATE INDEX "concept_assets_workspace_id_created_at_idx" ON "concept_assets"("workspace_id", "created_at");
