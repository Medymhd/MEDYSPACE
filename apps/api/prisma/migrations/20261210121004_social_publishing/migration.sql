-- CreateTable
CREATE TABLE "social_accounts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "handle" TEXT,
    "external_id" TEXT,
    "access_token" TEXT,
    "token_expiry" TIMESTAMPTZ,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "social_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_posts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "media_url" TEXT,
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduled_at" TIMESTAMPTZ,
    "published_at" TIMESTAMPTZ,
    "results" JSONB NOT NULL DEFAULT '{}',
    "created_by" TEXT,
    "approved_by" TEXT,
    "approved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "social_posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "social_accounts_workspace_id_idx" ON "social_accounts"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_accounts_workspace_id_platform_handle_key" ON "social_accounts"("workspace_id", "platform", "handle");

-- CreateIndex
CREATE INDEX "social_posts_workspace_id_status_idx" ON "social_posts"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "social_posts_status_scheduled_at_idx" ON "social_posts"("status", "scheduled_at");
