-- CreateTable
CREATE TABLE "workspace_facts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "source" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "workspace_facts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_notes" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workspace_facts_workspace_id_kind_idx" ON "workspace_facts"("workspace_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_facts_workspace_id_kind_title_key" ON "workspace_facts"("workspace_id", "kind", "title");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_notes_workspace_id_day_key" ON "workspace_notes"("workspace_id", "day");
